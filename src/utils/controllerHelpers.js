import { clearExpiredSession } from './stationContext.js';
import logger from './logger.js';

/**
 * Extracts a trimmed string only when the value is actually a string primitive,
 * preventing array/object coercion from `express.urlencoded({ extended: true })`.
 * @param {*} raw
 * @returns {string}
 */
export function cleanString(raw) {
    return typeof raw === 'string' ? raw.trim() : '';
}

/**
 * Shared API failure handler for web controllers (Rule 2 & Rule 3):
 * - On 401 (expired access token): clears session credentials/PII, sends redirect to `/login`,
 *   and returns `true` so callers stop immediately without writing a second response.
 * - On 5xx or network/timeout errors: logs `logger.warn` with `{ requestId, statusCode, err }`
 *   and returns `false`.
 * @returns {boolean} true if a 401 redirect response was already sent
 */
export function handleApiFailure(req, res, err, contextLabel) {
    if (err?.statusCode === 401) {
        clearExpiredSession(req.session);
        res.redirect('/login');
        return true;
    }
    if (!err?.statusCode || err.statusCode >= 500) {
        logger.warn(`${contextLabel}: upstream API failure`, {
            requestId: req.id,
            statusCode: err?.statusCode ?? null,
            err,
        });
    }
    return false;
}
