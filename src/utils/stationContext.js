import { isAdminOrAbove } from './roles.js';

// Matches PostgreSQL INT4 primary keys (1..2147483647) and the API's validatePositiveInt ceiling.
const MAX_PG_INT4 = 2147483647;

function hasControlCharOrBackslash(str) {
    for (let i = 0; i < str.length; i += 1) {
        const code = str.charCodeAt(i);
        // Reject ASCII control characters (0x00-0x1F including \t, \r, \n), DEL (0x7F), and backslash (\)
        if (code <= 0x1f || code === 0x7f || code === 0x5c) {
            return true;
        }
    }
    return false;
}

/**
 * Parses a positive 32-bit integer ID (matching PostgreSQL INT4 primary keys), or returns null.
 * Accepts only string or number primitives so array/object payloads from urlencoded
 * extended parsing (e.g. `stationId[0]=2`) cannot coerce into a valid ID.
 * @param {*} raw
 * @returns {number|null}
 */
export function parsePositiveIntId(raw) {
    if (typeof raw !== 'string' && typeof raw !== 'number') {
        return null;
    }
    const str = String(raw).trim();
    if (!/^\d+$/.test(str)) {
        return null;
    }
    const num = Number(str);
    if (!Number.isSafeInteger(num) || num < 1 || num > MAX_PG_INT4) {
        return null;
    }
    return num;
}

export const parsePositiveStationId = parsePositiveIntId;

/**
 * Returns the Admin's currently selected stationId from session, or null for Network view.
 * DEV-1 / ADR-007: strictly returns null for non-Admin roles so the web app NEVER sends
 * `?stationId=` for a Manager or Supervisor (whose station is derived from their token).
 *
 * @param {object} req
 * @returns {number|null}
 */
export function getAdminStationId(req) {
    if (!isAdminOrAbove(req?.session?.user?.role)) {
        return null;
    }
    return parsePositiveStationId(req.session?.activeStationId);
}

/**
 * Returns true when the current user is an Admin or Super Admin viewing All Stations (Network view),
 * i.e. no single station is selected in the header switcher.
 * @param {object} req
 * @returns {boolean}
 */
export function isAdminInNetworkView(req) {
    return isAdminOrAbove(req?.session?.user?.role) && getAdminStationId(req) === null;
}

/**
 * Builds a query object for station-scoped API calls.
 * - For Admin: the header station switcher (`req.session.activeStationId`, PRD F19-AC2)
 *   is the single source of truth across all pages and reports, avoiding conflicting
 *   per-page station selectors; includes `stationId` when a station is selected and omits
 *   it in Network view.
 * - For Manager / Supervisor (DEV-1): NEVER includes `stationId` (strips it if present).
 *
 * @param {object} req
 * @param {object} [baseQuery={}]
 * @returns {object}
 */
export function adminStationQuery(req, baseQuery = {}) {
    const out = { ...(baseQuery || {}) };
    delete out.stationId;
    const adminStationId = getAdminStationId(req);
    if (adminStationId !== null) {
        out.stationId = adminStationId;
    }
    return out;
}

/**
 * Returns standard ApiClient options forwarding the current web request's X-Request-Id.
 * @param {object} req
 * @param {object} [extra={}]
 * @returns {object}
 */
export function apiRequestOptions(req, extra = {}) {
    return {
        ...(extra || {}),
        requestId: req?.id || null,
    };
}

/**
 * Clears station-bound cached form/lookup state from the cookie-session whenever an
 * Admin switches active stations (or switches to Network view), preventing cross-station
 * form leakage and reclaiming cookie-session bytes (V15-BASE-01).
 * @param {object} session
 */
export function clearStationSessionState(session) {
    if (!session) return;
    delete session.currentLookupCard;
    delete session.currentStationData;
    delete session.lastAttendantByPump;
    delete session.formReadings;
    delete session.formSettings;
}

/**
 * Clears expired auth credentials and station/receipt session state on a 401 from the API,
 * preventing stale user or receipt PII from lingering on a shared forecourt device.
 * @param {object} session
 */
export function clearExpiredSession(session) {
    if (!session) return;
    delete session.encryptedToken;
    delete session.accessToken;
    delete session.user;
    delete session.activeStationId;
    delete session.lastReceipt;
    delete session.onboarding;
    delete session.onboardingSummary;
    delete session.vehicleFormData;
    delete session.recentLookups;
    delete session.flashSuccess;
    delete session.flashError;
    delete session.superadminSessionStartedAt;
    delete session.superadminLastActivityAt;
    delete session.otpChallenge;
    delete session.tempPasswordOnce;
    delete session.createdStationNotice;
    delete session.returnTo;
    clearStationSessionState(session);
    session.loginError = 'Your session has expired. Please log in again.';
}

/**
 * Validates that a redirect target is a safe same-origin relative path (CWE-601).
 * Blocks protocol-relative URLs (`//evil.com`), backslashes (`/\evil.com`), ASCII control
 * characters (`/\t/evil.com`, CR/LF), and dot-segment normalization bypasses (`/.//evil.com`,
 * `/..//evil.com` which URL-normalize to `//evil.com`), verifying both origin and normalized
 * pathname via the URL parser.
 *
 * @param {*} rawUrl
 * @param {string|null} [fallback='/']
 * @returns {string|null}
 */
export function safeLocalRedirect(rawUrl, fallback = '/') {
    if (typeof rawUrl !== 'string') return fallback;
    const trimmed = rawUrl.trim();
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || hasControlCharOrBackslash(trimmed)) {
        return fallback;
    }
    try {
        const parsed = new URL(trimmed, 'http://localhost');
        if (
            parsed.origin !== 'http://localhost'
            || !parsed.pathname.startsWith('/')
            || parsed.pathname.startsWith('//')
        ) {
            return fallback;
        }
        return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
        return fallback;
    }
}

/**
 * Formats a `stationsFilledAt` array from API reports (`[{ stationId, stationName }]` or strings)
 * defensively without crashing on null entries or missing names (Rule 2 & Rule 4).
 *
 * @param {Array} stations
 * @param {string} [separator=', ']
 * @returns {string}
 */
export function formatStationsList(stations, separator = ', ') {
    if (!Array.isArray(stations) || stations.length === 0) {
        return '';
    }
    return stations
        .map((s) => {
            if (s && typeof s === 'object') {
                const name = s.stationName || s.name;
                if (name) return String(name).trim();
                const id = s.stationId ?? s.id;
                return id != null ? `Station #${id}` : '';
            }
            return typeof s === 'string' || typeof s === 'number' ? String(s).trim() : '';
        })
        .filter(Boolean)
        .join(separator);
}
