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
 * Strictly coerces only finite numbers or non-blank numeric strings (Rule 3 & Rule 4).
 * Rejects booleans, whitespace-only strings, arrays, objects, NaN, and Infinity so
 * malformed upstream payloads never masquerade as `0`.
 */
function toFiniteNumber(value) {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) return null;
        const n = Number(trimmed);
        return Number.isFinite(n) ? n : null;
    }
    return null;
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
    const n = toFiniteNumber(value);
    if (n === null) return fallback;
    const normalized = Object.is(n, -0) ? 0 : n;
    return normalized.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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
    const n = toFiniteNumber(value);
    if (n === null) return fallback;
    const rounded = Math.round(n);
    return (Object.is(rounded, -0) ? 0 : rounded).toLocaleString('en-NG');
}

/**
 * Single web currency formatter using the Naira symbol (`₦1,250.00`, `-₦1,250.00`).
 * DEV-2 (`NGN`) applies to GSM-7 SMS only; web views always use `₦` (Fix v1.6.1 Bug 3).
 * Returns `fallback` (`'-'`) for missing/invalid values (Rule 3).
 *
 * @param {number|string|null|undefined} value
 * @param {string} [fallback='-']
 * @returns {string}
 */
export function formatNaira(value, fallback = '-') {
    const n = toFiniteNumber(value);
    if (n === null) return fallback;
    if (n < 0) return `-₦${formatDecimal(Math.abs(n))}`;
    return `₦${formatDecimal(Object.is(n, -0) ? 0 : n)}`;
}

const DISCOUNT_TYPE_LABELS = Object.freeze({
    voucher: 'Voucher',
    naira_per_litre: 'Per-litre',
    percent_off: 'Percent',
    none: 'None',
});

export function formatDiscountType(type) {
    if (typeof type !== 'string' || !type.trim()) return '-';
    return DISCOUNT_TYPE_LABELS[type.trim().toLowerCase()] || type.trim();
}

const HOURS_PER_DAY = 24;
const HOURS_PER_YEAR = 365 * HOURS_PER_DAY;

function plural(count, singular, pluralForm) {
    return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Formats an elapsed hour value into plain language (Fix v1.6.1 Bug 3):
 * - `>= 8760` hrs -> `"over 1 year"`
 * - `>= 24` hrs -> `"9 days 8 hrs"` (or `"3 days"` when remaining hours = 0; uses 24h day units per prompt)
 * - `>= 1` hr -> `"1 hr 30 mins"` (or `"6 hrs"` when remaining mins = 0)
 * - `< 1` hr -> `"30 mins"` / `"0 mins"`
 * Returns `fallback` (`'-'`) for null/undefined/blank/NaN/negative values (Rule 3).
 *
 * @param {number|string|null|undefined} rawHours
 * @param {string} [fallback='-']
 * @returns {string}
 */
export function formatDurationHours(rawHours, fallback = '-') {
    const hours = toFiniteNumber(rawHours);
    if (hours === null || hours < 0) return fallback;
    if (hours >= HOURS_PER_YEAR) return 'over 1 year';

    if (hours >= HOURS_PER_DAY) {
        const days = Math.floor(hours / HOURS_PER_DAY);
        const remHours = Math.floor(hours % HOURS_PER_DAY);
        return remHours > 0
            ? `${plural(days, 'day', 'days')} ${plural(remHours, 'hr', 'hrs')}`
            : plural(days, 'day', 'days');
    }

    const totalMinutes = Math.round(hours * 60);
    if (totalMinutes < 60) {
        return plural(totalMinutes, 'min', 'mins');
    }
    const wholeHours = Math.floor(totalMinutes / 60);
    const remMins = totalMinutes % 60;
    if (wholeHours >= HOURS_PER_DAY) {
        return '1 day';
    }
    return remMins > 0
        ? `${plural(wholeHours, 'hr', 'hrs')} ${plural(remMins, 'min', 'mins')}`
        : plural(wholeHours, 'hr', 'hrs');
}

/**
 * Formats a duration in seconds (e.g. API uptime) into plain language using `formatDurationHours`.
 * Rounds sub-minute values before the `< 60` check so `59.6` renders as `"1 min"`, never `"60 secs"`.
 *
 * @param {number|string|null|undefined} rawSeconds
 * @param {string} [fallback='-']
 * @returns {string}
 */
export function formatDurationSeconds(rawSeconds, fallback = '-') {
    const seconds = toFiniteNumber(rawSeconds);
    if (seconds === null || seconds < 0) return fallback;
    const roundedSecs = Math.round(seconds);
    if (roundedSecs < 60) return plural(roundedSecs, 'sec', 'secs');
    return formatDurationHours(roundedSecs / 3600, fallback);
}

/**
 * Replaces raw hour numbers (e.g. `224.68h`, `8959.7h`, `24h`, `5.33 opening hours`) inside
 * API health signal text with plain-language durations from `formatDurationHours`.
 *
 * @param {string} reason
 * @returns {string}
 */
export function formatHealthReason(reason) {
    if (typeof reason !== 'string' || !reason.trim()) return '';
    return reason
        .replace(/\b(\d+(?:\.\d+)?)\s+opening\s+hours\b/gi, (_match, numStr) => formatDurationHours(Number(numStr)))
        .replace(/\b(\d+(?:\.\d+)?)h\b/g, (_match, numStr) => formatDurationHours(Number(numStr)));
}

/**
 * Produces a concise plain-language caption to pair alongside every RED/AMBER/GREEN health badge
 * so health status never relies on colour alone (Fix v1.6.1 Bug 3 Item 6).
 *
 * @param {object|null|undefined} health
 * @returns {string}
 */
export function summarizeHealthReason(health) {
    if (!health || typeof health !== 'object') return 'Status unavailable';
    const status = String(health.status || '').toLowerCase();
    const openingDuration = formatDurationHours(health.openingHoursSinceLastFill, null);
    if (status === 'green') {
        return openingDuration !== null
            ? `Active (${openingDuration} since last fill)`
            : 'Active and healthy';
    }
    if (health.reasons && Array.isArray(health.reasons) && health.reasons.length > 0) {
        if (openingDuration !== null && /^No fill/i.test(health.reasons[0])) {
            return `No fill for ${openingDuration}`;
        }
        return formatHealthReason(health.reasons[0]);
    }
    return status === 'amber' ? 'Needs attention' : 'Action required';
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

const ROLE_LABELS = Object.freeze({
    supervisor: 'Supervisor',
    manager: 'Manager',
    admin: 'Admin',
    superadmin: 'Super Admin',
});

/** Human-readable role name for display ("superadmin" -> "Super Admin"). */
export function roleLabel(role) {
    const key = String(role || '').toLowerCase();
    return ROLE_LABELS[key] || (key ? key.charAt(0).toUpperCase() + key.slice(1) : '-');
}

export const platformViewHelpers = Object.freeze({
    formatLagosDateTime,
    formatDecimal,
    formatInt,
    formatNaira,
    formatDiscountType,
    formatDurationHours,
    formatDurationSeconds,
    formatHealthReason,
    summarizeHealthReason,
    roleLabel,
});
