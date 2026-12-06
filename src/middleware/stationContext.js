import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from './auth.js';
import { wantsHtml } from '../utils/requestType.js';
import { getAdminStationId, apiRequestOptions, clearExpiredSession } from '../utils/stationContext.js';
import { isAdminOrAbove } from '../utils/roles.js';
import logger from '../utils/logger.js';

// Short bounded timeout (2s vs ApiClient's 10s default) so slow header metadata never
// stalls forecourt page loads like GET /lookup (PRD Section 11: p95 < 300 ms on 3G).
const CONTEXT_TIMEOUT_MS = 2000;
// Short in-process TTL cache (30s) avoids an extra serial API round-trip on every forecourt
// page navigation while still picking up station setting edits promptly (and invalidated
// immediately via invalidateCache() on Admin station create/update).
const DEFAULT_CACHE_TTL_MS = 30000;

function shouldSkipPath(req) {
    const p = req.path || '';
    if (
        p === '/health'
        || p === '/login'
        || p === '/login/otp'
        || p === '/change-password'
        || p === '/logout'
        || p === '/station-context'
    ) {
        return true;
    }
    if (p === '/platform' || p.startsWith('/platform/')) {
        return true;
    }
    if (p === '/offline' || p.startsWith('/offline/') || p === '/sync') {
        return true;
    }
    if (req.query?.format === 'csv') {
        return true;
    }
    return false;
}

/**
 * Populates station context view locals for authenticated HTML pages without storing
 * station lists inside the 4 KB signed cookie-session (ADR-003, V15-BASE-01):
 * - Admin: loads active station list for the header station switcher (F19-AC2), resolves
 *   `activeStationId` / `activeStation`, and sets `readingsEnabled`.
 *   In single-station mode, `readingsEnabled` reflects that station (governs Daily Close
 *   and reports). In Network view (`activeStationId === null`), `readingsEnabled` is true
 *   when at least one active station has readings enabled (for network reports; Daily Close
 *   nav requires a single station).
 * - Manager: loads their own station's `readingsEnabled` flag and limits from `GET /station`
 *   (F13-AC0 / D15, D25) without passing `?stationId=` (DEV-1).
 * - Supervisor: sets `activeStationId` from session with zero API calls (Supervisors do not
 *   access Daily Close, Today, or station settings, keeping forecourt lookup latency minimal).
 * - Other/unknown roles: no upstream call (prevents doomed 403 requests).
 *
 * Uses a per-instance short-TTL cache and 2s timeout so header metadata stays fast.
 * Redirects to `/login` on 401 (expired token), logs `warn` on 400/403/422/5xx/network
 * errors while degrading softly (`readingsEnabled: null`), and logs `404` at `debug`
 * (legacy test stubs that do not mock `/station` or `/stations`).
 */
export function createStationContextMiddleware(apiClient = defaultApiClient, options = {}) {
    const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    const timeoutMs = options.timeoutMs ?? CONTEXT_TIMEOUT_MS;
    const cache = new Map();

    function getCached(key) {
        if (cacheTtlMs <= 0) return undefined;
        const entry = cache.get(key);
        if (!entry) return undefined;
        if (Date.now() >= entry.expiresAt) {
            cache.delete(key);
            return undefined;
        }
        return entry.value;
    }

    function setCached(key, value) {
        if (cacheTtlMs <= 0) return;
        cache.set(key, { value, expiresAt: Date.now() + cacheTtlMs });
    }

    async function loadStationContext(req, res, next) {
        res.locals.stations = [];
        res.locals.activeStationId = null;
        res.locals.activeStation = null;
        res.locals.readingsEnabled = null;

        const user = req.session?.user;
        const token = getSessionToken(req);

        // Load station context for authenticated HTML GET and POST page requests (reusing
        // the short-TTL cache) so POST validation error re-renders keep the Admin header
        // station switcher and Manager station limits intact.
        if (!user || !token || (req.method !== 'GET' && req.method !== 'POST') || !wantsHtml(req) || shouldSkipPath(req)) {
            return next();
        }

        const opts = apiRequestOptions(req, { timeout: timeoutMs });

        if (isAdminOrAbove(user.role)) {
            const activeStationId = getAdminStationId(req);
            res.locals.activeStationId = activeStationId;

            if (typeof apiClient.stations?.list === 'function') {
                try {
                    let list = getCached('admin:stations');
                    let fromCache = list !== undefined;
                    if (!fromCache) {
                        const stationsRes = await apiClient.stations.list(token, opts);
                        list = Array.isArray(stationsRes?.data)
                            ? stationsRes.data
                            : (Array.isArray(stationsRes) ? stationsRes : []);
                        setCached('admin:stations', list);
                    }

                    let matched = activeStationId !== null
                        ? (list.find((s) => Number(s.id) === activeStationId) || null)
                        : null;

                    // If a cached station list does not contain activeStationId (e.g. station was
                    // just created and selected via POST /station-context), refresh once before
                    // treating activeStationId as stale.
                    if (activeStationId !== null && !matched && fromCache) {
                        const freshRes = await apiClient.stations.list(token, opts);
                        list = Array.isArray(freshRes?.data)
                            ? freshRes.data
                            : (Array.isArray(freshRes) ? freshRes : []);
                        setCached('admin:stations', list);
                        fromCache = false;
                        matched = list.find((s) => Number(s.id) === activeStationId) || null;
                    }

                    res.locals.stations = list;
                    const activeStations = list.filter((s) => s.isActive !== false);

                    if (activeStationId !== null) {
                        if (matched) {
                            res.locals.activeStation = matched;
                            res.locals.readingsEnabled = Boolean(matched.readingsEnabled);
                        } else {
                            // Clear stale session activeStationId when station no longer exists
                            delete req.session.activeStationId;
                            res.locals.activeStationId = null;
                            res.locals.activeStation = null;
                            res.locals.readingsEnabled = activeStations.some((s) => Boolean(s.readingsEnabled));
                        }
                    } else {
                        res.locals.readingsEnabled = activeStations.some((s) => Boolean(s.readingsEnabled));
                    }
                } catch (err) {
                    if (err.statusCode === 401) {
                        clearExpiredSession(req.session);
                        return res.redirect('/login');
                    }
                    if (err.statusCode === 404) {
                        // Legacy test stubs may not mock GET /stations; keep readingsEnabled null.
                        logger.debug('stationContext: GET /stations returned 404', { requestId: req.id });
                    } else {
                        logger.warn('stationContext: failed to load station list for Admin', {
                            requestId: req.id,
                            statusCode: err.statusCode ?? null,
                            err,
                        });
                    }
                }
            }
            return next();
        }

        if (user.role === 'manager') {
            res.locals.activeStationId = user.stationId ?? null;
            if (typeof apiClient.station?.getOwn === 'function') {
                const cacheKey = `station:${user.stationId ?? 'own'}`;
                try {
                    let station = getCached(cacheKey);
                    if (station === undefined) {
                        const stationRes = await apiClient.station.getOwn(token, null, opts);
                        station = stationRes?.data || (stationRes?.id ? stationRes : null);
                        if (station) {
                            setCached(cacheKey, station);
                        }
                    }
                    if (station) {
                        res.locals.activeStation = station;
                        res.locals.activeStationId = station.id ?? user.stationId ?? null;
                        if (typeof station.readingsEnabled === 'boolean') {
                            res.locals.readingsEnabled = station.readingsEnabled;
                        }
                    }
                } catch (err) {
                    if (err.statusCode === 401) {
                        clearExpiredSession(req.session);
                        return res.redirect('/login');
                    }
                    if (err.statusCode === 404) {
                        // Legacy test stubs may not mock GET /station; keep readingsEnabled null.
                        logger.debug('stationContext: GET /station returned 404', { requestId: req.id });
                    } else {
                        logger.warn('stationContext: failed to load station profile', {
                            requestId: req.id,
                            statusCode: err.statusCode ?? null,
                            err,
                        });
                    }
                }
            }
            return next();
        }

        if (user.role === 'supervisor') {
            res.locals.activeStationId = user.stationId ?? null;
        }

        return next();
    }

    loadStationContext.invalidateCache = () => {
        cache.clear();
    };

    return loadStationContext;
}
