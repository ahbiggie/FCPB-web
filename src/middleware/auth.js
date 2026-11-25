import { wantsHtml } from '../utils/requestType.js';
import { decryptToken } from '../utils/crypto.js';
import { safeLocalRedirect } from '../utils/stationContext.js';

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

export function loadUser(req, res, next) {
    res.locals.user = req.session?.user || null;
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
    const token = getSessionToken(req);

    if (req.session && req.session.user && token) {
        req.accessToken = token;
        return next();
    }

    if (req.method === 'GET' && !req.path.startsWith('/health') && wantsHtml(req)) {
        req.session = req.session || {};
        const safeReturn = safeLocalRedirect(req.originalUrl, null);
        if (safeReturn) {
            req.session.returnTo = safeReturn;
        }
    }

    if (wantsHtml(req)) {
        return res.redirect('/login');
    }

    return res.status(401).json({
        success: false,
        error: 'Authentication required. Please log in.',
    });
}

export function requireRole(...allowedRoles) {
    return (req, res, next) => {
        const token = getSessionToken(req);

        if (!req.session || !req.session.user || !token) {
            if (wantsHtml(req)) {
                return res.redirect('/login');
            }
            return res.status(401).json({
                success: false,
                error: 'Authentication required',
            });
        }

        const userRole = req.session.user.role;
        if (!allowedRoles.includes(userRole)) {
            if (wantsHtml(req)) {
                return res.status(403).render('error', {
                    title: 'Access Denied',
                    message: `Your role (${userRole}) is not authorized to access this resource. Required role: ${allowedRoles.join(' or ')}.`,
                    statusCode: 403,
                });
            }
            return res.status(403).json({
                success: false,
                error: `Access denied. Requires one of [${allowedRoles.join(', ')}]`,
            });
        }

        req.accessToken = token;
        return next();
    };
}

export function redirectIfAuthenticated(req, res, next) {
    const token = getSessionToken(req);
    if (req.session && req.session.user && token) {
        return res.redirect('/');
    }
    return next();
}
