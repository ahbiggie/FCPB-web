import defaultApiClient from '../services/apiClient.js';
import { parsePositiveIntId, apiRequestOptions } from '../utils/stationContext.js';
import { cleanString } from '../utils/controllerHelpers.js';
import {
    handlePlatformApiError,
    platformViewHelpers,
    validateD31Reason,
} from '../utils/platformHelpers.js';
import { isValidDateString } from '../utils/dates.js';
import { wantsHtml } from '../utils/requestType.js';

const VALID_RANGES = new Set(['today', '7d', '30d']);
const VALID_PRODUCTS = new Set(['PMS', 'AGO']);
const VALID_DISCOUNT_TYPES = new Set(['none', 'voucher', 'naira_per_litre', 'percent_off', 'campaign']);

export function createPlatformOpsController(apiClient = defaultApiClient) {
    return {
        async showOverview(req, res) {
            const rawRange = cleanString(req.query?.range).toLowerCase();
            const range = VALID_RANGES.has(rawRange) ? rawRange : 'today';

            const rawStationId = cleanString(req.query?.stationId);
            const parsedStationId = rawStationId ? parsePositiveIntId(rawStationId) : null;
            const rawProduct = cleanString(req.query?.product).toUpperCase();
            const product = VALID_PRODUCTS.has(rawProduct) ? rawProduct : '';
            const rawDiscount = cleanString(req.query?.discountType).toLowerCase();
            const discountType = VALID_DISCOUNT_TYPES.has(rawDiscount) ? rawDiscount : '';
            const rawFrom = cleanString(req.query?.from);
            const rawTo = cleanString(req.query?.to);

            let fillsError = null;
            if (rawStationId && !parsedStationId) {
                fillsError = 'Station filter must be a valid station ID.';
            }
            const fromValid = !rawFrom || isValidDateString(rawFrom);
            const toValid = !rawTo || isValidDateString(rawTo);
            const from = fromValid ? rawFrom : '';
            const to = toValid ? rawTo : '';

            if (!fillsError && (!fromValid || !toValid)) {
                fillsError = 'Invalid date in live fills filter. Please use a valid YYYY-MM-DD calendar date.';
            } else if (!fillsError && from && to && from > to) {
                fillsError = 'Live fills "From" date cannot be after "To" date.';
            }

            const filters = {
                range,
                stationId: parsedStationId ? String(parsedStationId) : '',
                product,
                discountType,
                from,
                to,
            };

            const fillFilters = {
                ...(parsedStationId ? { stationId: parsedStationId } : {}),
                ...(product ? { product } : {}),
                ...(discountType ? { discountType } : {}),
                ...(from ? { from } : {}),
                ...(to ? { to } : {}),
                limit: 50,
            };

            const opts = apiRequestOptions(req);
            // Isolate live fills errors from overview KPIs so a bad fill filter never blanks the network summary.
            const [overviewOutcome, fillsOutcome] = await Promise.allSettled([
                apiClient.platform.getOverview(req.accessToken, { range }, opts),
                fillsError
                    ? Promise.resolve(null)
                    : apiClient.platform.getLiveFills(req.accessToken, fillFilters, opts),
            ]);

            if (overviewOutcome.status === 'rejected') {
                const handled = handlePlatformApiError(overviewOutcome.reason, req, res, '/platform');
                if (handled.handled) return undefined;

                return res.status(handled.statusCode).render('platform/overview', {
                    title: 'Network Overview | Platform',
                    autoRefreshSeconds: 0,
                    overview: null,
                    fills: [],
                    fillsError,
                    filters,
                    error: handled.message,
                    helpers: platformViewHelpers,
                });
            }

            const overview = overviewOutcome.value?.data || null;
            if (!overview) {
                return res.status(502).render('platform/overview', {
                    title: 'Network Overview | Platform',
                    autoRefreshSeconds: 0,
                    overview: null,
                    fills: [],
                    fillsError,
                    filters,
                    error: 'Network overview could not be loaded from the API.',
                    helpers: platformViewHelpers,
                });
            }
            let fills = [];
            let statusCode = 200;

            if (fillsOutcome.status === 'rejected') {
                const handled = handlePlatformApiError(fillsOutcome.reason, req, res, '/platform');
                if (handled.handled) return undefined;
                fillsError = handled.message;
                statusCode = handled.statusCode;
            } else if (fillsOutcome.value) {
                const fillsData = fillsOutcome.value?.data || { fills: [] };
                fills = Array.isArray(fillsData.fills) ? fillsData.fills : [];
            } else if (fillsError) {
                statusCode = 400;
            }

            return res.status(statusCode).render('platform/overview', {
                title: 'Network Overview | Platform',
                autoRefreshSeconds: fillsError ? 0 : 60,
                overview,
                fills,
                fillsError,
                filters,
                helpers: platformViewHelpers,
            });
        },

        async showStations(req, res) {
            const createdStationNotice = req.session?.createdStationNotice || null;
            if (req.session?.createdStationNotice) {
                delete req.session.createdStationNotice;
            }
            try {
                const stationsRes = await apiClient.platform.listStations(req.accessToken, apiRequestOptions(req));
                const data = stationsRes?.data || { stations: [], thresholds: null, evaluatedAt: null };

                // D34 UX trade-off: Stations & Health has inline D31 reason forms, so omit meta-refresh
                // to avoid wiping text mid-typing; provide a manual Refresh Health link instead.
                return res.render('platform/stations', {
                    title: 'Stations & Health | Platform',
                    autoRefreshSeconds: 0,
                    stations: Array.isArray(data.stations) ? data.stations : [],
                    thresholds: data.thresholds || null,
                    evaluatedAt: data.evaluatedAt || null,
                    createdStationNotice,
                    helpers: platformViewHelpers,
                });
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, '/platform/stations');
                if (handled.handled) return undefined;

                return res.status(handled.statusCode).render('platform/stations', {
                    title: 'Stations & Health | Platform',
                    autoRefreshSeconds: 0,
                    stations: [],
                    thresholds: null,
                    evaluatedAt: null,
                    createdStationNotice,
                    error: handled.message,
                    helpers: platformViewHelpers,
                });
            }
        },

        async handleStationStatus(req, res) {
            const stationId = parsePositiveIntId(req.params?.id);
            if (!stationId) {
                req.session.flashError = 'Invalid station ID.';
                return res.redirect('/platform/stations');
            }

            const rawActive = cleanString(req.body?.isActive).toLowerCase();
            if (rawActive !== 'true' && rawActive !== 'false') {
                req.session.flashError = 'Invalid station status value.';
                return res.redirect('/platform/stations');
            }
            const isActive = rawActive === 'true';
            const reason = cleanString(req.body?.reason);
            const reasonError = validateD31Reason(reason);
            if (reasonError) {
                req.session.flashError = reasonError;
                return res.redirect('/platform/stations');
            }

            try {
                const result = await apiClient.platform.setStationStatus(
                    req.accessToken,
                    stationId,
                    { isActive, reason },
                    apiRequestOptions(req),
                );
                // Keep in-process Admin station switcher cache consistent immediately after status change.
                req.app?.locals?.invalidateStationContextCache?.();
                const revoked = Number(result?.data?.revokedStaffSessions || 0);
                req.session.flashSuccess = isActive
                    ? 'Station reactivated successfully.'
                    : `Station deactivated. ${revoked} staff session(s) revoked.`;
                return res.redirect('/platform/stations');
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, '/platform/stations');
                if (handled.handled) return undefined;

                req.session.flashError = handled.message;
                return res.redirect('/platform/stations');
            }
        },

        async showStationView(req, res) {
            const stationId = parsePositiveIntId(req.params?.id);
            if (!stationId) {
                return res.status(400).render('platform/station-view', {
                    title: 'Station View | Platform',
                    view: null,
                    selectedDate: '',
                    error: 'Invalid station ID.',
                    helpers: platformViewHelpers,
                });
            }

            const rawDate = cleanString(req.query?.date);
            if (rawDate && !isValidDateString(rawDate)) {
                return res.status(400).render('platform/station-view', {
                    title: 'Station View (Read-Only) | Platform',
                    view: null,
                    selectedDate: '',
                    error: 'Invalid summary date. Please use a valid YYYY-MM-DD calendar date.',
                    helpers: platformViewHelpers,
                });
            }

            const selectedDate = rawDate || '';
            const query = selectedDate ? { date: selectedDate } : null;

            try {
                const viewRes = await apiClient.platform.getStationView(
                    req.accessToken,
                    stationId,
                    query,
                    apiRequestOptions(req),
                );
                const view = viewRes?.data || null;
                if (!view || !view.station) {
                    return res.status(502).render('platform/station-view', {
                        title: 'Station View (Read-Only) | Platform',
                        view: null,
                        selectedDate,
                        error: 'Station view data could not be loaded from the API.',
                        helpers: platformViewHelpers,
                    });
                }

                return res.render('platform/station-view', {
                    title: `${view?.station?.name || `Station #${stationId}`} (Read-Only) | Platform`,
                    view,
                    selectedDate: selectedDate || view?.date || '',
                    helpers: platformViewHelpers,
                });
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, `/platform/stations/${stationId}/view`);
                if (handled.handled) return undefined;

                return res.status(handled.statusCode).render('platform/station-view', {
                    title: 'Station View (Read-Only) | Platform',
                    view: null,
                    selectedDate,
                    error: handled.message,
                    helpers: platformViewHelpers,
                });
            }
        },

        rejectStationViewWrite(req, res) {
            const message = 'Write operations are not permitted from the read-only station view (PRD v1.6 D32).';
            if (wantsHtml(req)) {
                return res.status(403).render('error', {
                    title: 'Read-Only View',
                    message,
                    statusCode: 403,
                });
            }
            return res.status(403).json({
                success: false,
                code: 'READ_ONLY_VIEW',
                error: message,
            });
        },
    };
}

export const defaultPlatformOpsController = createPlatformOpsController();
export default defaultPlatformOpsController;
