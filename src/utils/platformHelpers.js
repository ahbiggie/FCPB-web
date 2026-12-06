import { ApiError } from '../services/apiClient.js';
import { safeLocalRedirect, clearExpiredSession } from './stationContext.js';
import { formatLagosDateTime } from './dates.js';
import logger from './logger.js';

/**
 * Restricts a post-reauth redirect target strictly to `/platform` or `/platform/...`
 * (excluding `/platform/reauth` self-loops) and guards against open redirects (CWE-601).
 *
 * @param {unknown} raw
 * @param {string} [fallback='/platform']
 * @returns {string}
 */
export function safePlatformReturnTo(raw, fallback = '/platform') {
    const candidate = safeLocalRedirect(raw, fallback);
    if (!candidate) return fallback;
    const pathOnly = candidate.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
    if (pathOnly === '/platform/reauth') {
        return fallback;
    }
    if (pathOnly === '/platform' || pathOnly.startsWith('/platform/')) {
        return candidate;
    }
    return fallback;
}

/**
 * Handles upstream API errors uniformly across `/platform/*` controllers:
 * - `401 REAUTH_REQUIRED`: redirects to `/platform/reauth?returnTo=...` (D31)
 * - Other `401`: clears expired session and redirects to `/login`
 * - `423`: clears locked/revoked session and redirects to `/login` (matches API session revocation)
 * - `403 PASSWORD_CHANGE_REQUIRED`: redirects to `/change-password`
 * - Otherwise returns `{ handled: false, statusCode, message }` so the caller can render or flash.
 *
 * @param {Error} err
 * @param {object} req
 * @param {object} res
 * @param {string} [returnToFallback='/platform']
 * @returns {{ handled: boolean, statusCode?: number, message?: string }}
 */
export function handlePlatformApiError(err, req, res, returnToFallback = '/platform') {
    if (err instanceof ApiError) {
        if (err.statusCode === 401 && err.code === 'REAUTH_REQUIRED') {
            const safeReturn = safePlatformReturnTo(returnToFallback, '/platform');
            req.session.flashError = 'Please confirm your password to authorize this sensitive action (valid for 5 minutes).';
            res.redirect(`/platform/reauth?returnTo=${encodeURIComponent(safeReturn)}`);
            return { handled: true };
        }
        if (err.statusCode === 401) {
            clearExpiredSession(req.session);
            res.redirect('/login');
            return { handled: true };
        }
        if (err.statusCode === 423) {
            clearExpiredSession(req.session);
            req.session.loginError = err.message || 'Account locked and session revoked after repeated failed attempts.';
            res.redirect('/login');
            return { handled: true };
        }
        if (err.statusCode === 403 && err.code === 'PASSWORD_CHANGE_REQUIRED') {
            if (req.session?.user) {
                req.session.user.mustChangePassword = true;
            }
            res.redirect('/change-password');
            return { handled: true };
        }
        if (err.statusCode >= 500) {
            logger.warn('platform: upstream API failure', {
                requestId: req.id,
                path: req.path,
                statusCode: err.statusCode,
                err,
            });
        }
        return {
            handled: false,
            statusCode: err.statusCode,
            message: err.statusCode < 500
                ? err.message
                : 'Platform service is temporarily unavailable. Please try again shortly.',
        };
    }

    logger.error('platform: unexpected controller error', {
        requestId: req.id,
        path: req.path,
        err,
    });
    return {
        handled: false,
        statusCode: 500,
        message: 'An unexpected error occurred while contacting the platform API.',
    };
}

/**
 * Formats a numeric value cleanly with 2 decimals and thousands separators.
 * Returns `fallback` (`'-'` by default) for null/undefined/blank/NaN so degraded/unmeasured
 * monitoring fields never masquerade as `0.00` (Rule 3).
 *
 * @param {number|string|null|undefined} value
 * @param {string} [fallback='-']
 * @returns {string}
 */
export function formatDecimal(value, fallback = '-') {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return n.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Formats an integer count cleanly with thousands separators.
 * Returns `fallback` (`'-'` by default) for null/undefined/blank/NaN so missing
 * monitoring fields never masquerade as `0` (Rule 3).
 *
 * @param {number|string|null|undefined} value
 * @param {string} [fallback='-']
 * @returns {string}
 */
export function formatInt(value, fallback = '-') {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.round(n).toLocaleString('en-NG');
}

export const MIN_REASON_LENGTH = 10;
export const MAX_REASON_LENGTH = 500;

/**
 * Validates a D31 written audit reason locally before calling the platform API.
 * Mirrors API bounds (10..500 characters) so obvious errors fail fast without a round-trip.
 *
 * @param {string} reason
 * @returns {string|null} Error message when invalid, or `null` when valid
 */
export function validateD31Reason(reason) {
    if (typeof reason !== 'string' || reason.length < MIN_REASON_LENGTH) {
        return `Please provide a written reason of at least ${MIN_REASON_LENGTH} characters.`;
    }
    if (reason.length > MAX_REASON_LENGTH) {
        return `Written reason must not exceed ${MAX_REASON_LENGTH} characters.`;
    }
    return null;
}

export function parseNonNegativeIntOrNull(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

export { formatLagosDateTime };

export const platformViewHelpers = Object.freeze({
    formatLagosDateTime,
    formatDecimal,
    formatInt,
});
