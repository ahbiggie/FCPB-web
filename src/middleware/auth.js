import { wantsHtml } from '../utils/requestType.js';
import { decryptToken } from '../utils/crypto.js';
import { safeLocalRedirect, clearExpiredSession } from '../utils/stationContext.js';
import { roleSatisfies, isAdminOrAbove } from '../utils/roles.js';

// PRD v1.6 D30: Super Admin session timeouts (15m idle, 8h absolute ceiling).
// OPEN-Q: FCPB-web keeps v1.5's single encrypted-access-token cookie-session model (no refresh-cookie
// proxying in cookie-session); both D30 timeouts are enforced locally here and server-side on the API.
export const SUPERADMIN_IDLE_TIMEOUT_MS = 15 * 60 * 1000;
export const SUPERADMIN_ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000;

let webAuthClockFn = () => Date.now();

export function setWebAuthClock(fn) {
    if (typeof fn !== 'function') {
        throw new TypeError('setWebAuthClock expects a function returning epoch milliseconds');
    }
    webAuthClockFn = fn;
}

export function resetWebAuthClock() {
    webAuthClockFn = () => Date.now();
}

export function getWebAuthNowMs() {
    return Number(webAuthClockFn());
}

export function getSessionToken(req) {
    if (!req.session) {
        return null;
    }
    // Backward compatibility if plaintext was set in test, or decrypt from encryptedToken
    if (req.session.encryptedToken) {
        return decryptToken(req.session.encryptedToken);
    }
    if (req.session.accessToken) {
        return req.session.accessToken;
    }
    return null;
}

/**
 * Enforces PRD v1.6 D30 idle (15m) and absolute (8h) timeouts on Super Admin sessions,
 * aligned with API `>=` boundary semantics (`authService.js`).
 * Updates `superadminLastActivityAt` on valid requests.
 *
 * @param {object} req
 * @returns {{ expired: boolean, reason: string|null }}
 */
function checkSuperAdminTimeouts(req) {
    const user = req.session?.user;
    if (!user || user.role !== 'superadmin') {
        return { expired: false, reason: null };
    }

    const nowMs = getWebAuthNowMs();
    const startedAt = Number(req.session.superadminSessionStartedAt || 0);
    const lastActivityAt = Number(req.session.superadminLastActivityAt || 0);

    if (startedAt > 0 && (nowMs - startedAt) >= SUPERADMIN_ABSOLUTE_TIMEOUT_MS) {
        return { expired: true, reason: 'Your Super Admin session reached the 8-hour limit. Please sign in again.' };
    }
    if (lastActivityAt > 0 && (nowMs - lastActivityAt) >= SUPERADMIN_IDLE_TIMEOUT_MS) {
        return { expired: true, reason: 'Your Super Admin session timed out after 15 minutes of inactivity. Please sign in again.' };
    }

    if (!startedAt) {
        req.session.superadminSessionStartedAt = nowMs;
    }
    req.session.superadminLastActivityAt = nowMs;
    return { expired: false, reason: null };
}

function isPasswordChangeBypassPath(req) {
    const fullPath = String(req.originalUrl || req.path || '').split('?')[0].replace(/\/+$/, '') || '/';
    return fullPath === '/change-password' || fullPath === '/logout';
}

/**
 * Shared authentication, D30 Super Admin timeout, and `mustChangePassword` verifier used by both
 * `requireAuth` and `requireRole` (Rule 2 DRY; guarded by `req._authVerified` so stacked
 * `[requireAuth, requireRole(...)]` runs the checks once per request).
 *
 * @returns {boolean} true if the request is authenticated and may continue; false if response was sent.
 */
function verifyAuthenticatedSession(req, res, { unauthenticatedMessage = 'Authentication required. Please log in.' } = {}) {
    if (req._authVerified && req.accessToken && req.session?.user) {
        return true;
    }

    const token = getSessionToken(req);
    if (!req.session || !req.session.user || !token) {
        if (req.method === 'GET' && !req.path.startsWith('/health') && wantsHtml(req)) {
            req.session = req.session || {};
            const safeReturn = safeLocalRedirect(req.originalUrl, null);
            if (safeReturn) {
                req.session.returnTo = safeReturn;
            }
        }

        if (wantsHtml(req)) {
            res.redirect('/login');
            return false;
        }
        res.status(401).json({
            success: false,
            error: unauthenticatedMessage,
        });
        return false;
    }

    const timeout = checkSuperAdminTimeouts(req);
    if (timeout.expired) {
        clearExpiredSession(req.session);
        req.session.loginError = timeout.reason;
        if (wantsHtml(req)) {
            res.redirect('/login');
            return false;
        }
        res.status(401).json({
            success: false,
            error: timeout.reason,
        });
        return false;
    }

    if (req.session.user.mustChangePassword === true && !isPasswordChangeBypassPath(req)) {
        if (wantsHtml(req)) {
            res.redirect('/change-password');
            return false;
        }
        res.status(403).json({
            success: false,
            code: 'PASSWORD_CHANGE_REQUIRED',
            error: 'You must change your temporary password before continuing.',
        });
        return false;
    }

    req.accessToken = token;
    req._authVerified = true;
    return true;
}

export function loadUser(req, res, next) {
    res.locals.user = req.session?.user || null;
    res.locals.isAdminOrAbove = isAdminOrAbove(req.session?.user?.role);
    res.locals.stationId = req.session?.user?.stationId || null;
    res.locals.currentPath = req.path;
    res.locals.currentUrl = req.method === 'GET' ? safeLocalRedirect(req.originalUrl, '/') : req.path;
    res.locals.successMessage = req.session?.flashSuccess || null;
    res.locals.errorMessage = req.session?.flashError || null;
    if (req.session?.flashSuccess) {
        delete req.session.flashSuccess;
    }
    if (req.session?.flashError) {
        delete req.session.flashError;
    }
    next();
}

export function requireAuth(req, res, next) {
    if (!verifyAuthenticatedSession(req, res)) {
        return undefined;
    }
    return next();
}

export function requireRole(...allowedRoles) {
    const allowed = allowedRoles.flat();

    return (req, res, next) => {
        if (!verifyAuthenticatedSession(req, res, { unauthenticatedMessage: 'Authentication required' })) {
            return undefined;
        }

        const userRole = req.session.user.role;
        if (!roleSatisfies(userRole, allowed)) {
            if (wantsHtml(req)) {
                return res.status(403).render('error', {
                    title: 'Access Denied',
                    message: `Your role (${userRole}) is not authorized to access this resource. Required role: ${allowed.join(' or ')}.`,
                    statusCode: 403,
                });
            }
            return res.status(403).json({
                success: false,
                error: `Access denied. Requires one of [${allowed.join(', ')}]`,
            });
        }

        return next();
    };
}

export function redirectIfAuthenticated(req, res, next) {
    const token = getSessionToken(req);
    if (req.session && req.session.user && token) {
        const timeout = checkSuperAdminTimeouts(req);
        if (timeout.expired) {
            clearExpiredSession(req.session);
            return next();
        }
        if (req.session.user.mustChangePassword === true) {
            return res.redirect('/change-password');
        }
        return res.redirect(req.session.user.role === 'superadmin' ? '/platform' : '/');
    }
    return next();
}
