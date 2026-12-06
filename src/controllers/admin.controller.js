import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import {
    parsePositiveIntId,
    adminStationQuery,
    apiRequestOptions,
} from '../utils/stationContext.js';
import { cleanString, handleApiFailure } from '../utils/controllerHelpers.js';
import { handlePlatformApiError, platformViewHelpers } from '../utils/platformHelpers.js';
import logger from '../utils/logger.js';

const STAFF_ROLES = ['supervisor', 'manager', 'admin'];
// Mirrors fuel-customer-insight-api/src/services/stationService.js bounds (Rule 7):
// 100,000 NGN/L is a typo guard well above any pump price; 20% is the F18-AC2 hard cap.
const MAX_NAIRA_PER_LITRE_LIMIT = 100000;
const MAX_PERCENT_LIMIT = 20;
// Web form typo guard for PMS/AGO retail pump prices (matches MAX_NAIRA_PER_LITRE_LIMIT ceiling
// and stays safely inside Postgres DECIMAL(10, 2)).
const MAX_RETAIL_PRICE_NAIRA = 100000;

function parseDecimalString(raw) {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'string' && typeof raw !== 'number') return NaN;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return NaN;
    return trimmed;
}

function parsePositivePriceString(raw) {
    const parsed = parseDecimalString(raw);
    if (parsed === null || Number.isNaN(parsed)) return parsed;
    const numeric = Number(parsed);
    if (!Number.isFinite(numeric) || numeric <= 0 || numeric > MAX_RETAIL_PRICE_NAIRA) {
        return NaN;
    }
    return parsed;
}

function formatPriceKey(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const num = Number(raw);
    return Number.isFinite(num) ? num.toFixed(2) : null;
}

/**
 * Shared station form parser and validator used by both `createStation` and `updateStation` (Rule 2 DRY).
 */
function parseStationFormInput(body, { mode, stationId = null }) {
    const safeBody = body || {};
    const name = cleanString(safeBody.name);
    const address = cleanString(safeBody.address);
    const readingsEnabled = safeBody.readingsEnabled === 'true' || safeBody.readingsEnabled === 'on' || safeBody.readingsEnabled === true;
    const isActive = safeBody.isActive === 'true' || safeBody.isActive === 'on' || safeBody.isActive === true;
    const pmsPriceRaw = parsePositivePriceString(safeBody.pmsPrice);
    const agoPriceRaw = parsePositivePriceString(safeBody.agoPrice);
    const maxNairaRaw = parseDecimalString(safeBody.maxNairaPerLitre);
    const maxPercentRaw = parseDecimalString(safeBody.maxPercent);

    const formStation = {
        ...(stationId !== null ? { id: stationId } : {}),
        name,
        address,
        pmsPrice: typeof safeBody.pmsPrice === 'string' ? safeBody.pmsPrice : '',
        agoPrice: typeof safeBody.agoPrice === 'string' ? safeBody.agoPrice : '',
        readingsEnabled,
        isActive: mode === 'edit' ? isActive : true,
        maxNairaPerLitre: typeof safeBody.maxNairaPerLitre === 'string'
            ? safeBody.maxNairaPerLitre
            : (mode === 'create' ? '20.00' : ''),
        maxPercent: typeof safeBody.maxPercent === 'string'
            ? safeBody.maxPercent
            : (mode === 'create' ? '2.00' : ''),
    };

    const errors = [];
    if (!name || name.length > 120) errors.push('Station name is required (1 to 120 characters).');
    if (address.length > 255) errors.push('Address must be at most 255 characters.');
    if (Number.isNaN(pmsPriceRaw)) {
        errors.push(`PMS retail price must be greater than 0 and at most ${MAX_RETAIL_PRICE_NAIRA} (up to 2 decimal places).`);
    }
    if (Number.isNaN(agoPriceRaw)) {
        errors.push(`AGO retail price must be greater than 0 and at most ${MAX_RETAIL_PRICE_NAIRA} (up to 2 decimal places).`);
    }
    if (Number.isNaN(maxNairaRaw) || (maxNairaRaw !== null && Number(maxNairaRaw) > MAX_NAIRA_PER_LITRE_LIMIT)) {
        errors.push(`Manager ₦/L limit must be between 0 and ${MAX_NAIRA_PER_LITRE_LIMIT}.`);
    }
    if (Number.isNaN(maxPercentRaw) || (maxPercentRaw !== null && Number(maxPercentRaw) > MAX_PERCENT_LIMIT)) {
        errors.push(`Manager % limit must be between 0 and ${MAX_PERCENT_LIMIT}.`);
    }

    return {
        name,
        address,
        readingsEnabled,
        isActive,
        pmsPriceRaw,
        agoPriceRaw,
        maxNairaRaw,
        maxPercentRaw,
        formStation,
        errors,
    };
}

function stationFormViewContext({ isPlatform = false, mode, stationId = null, stationName = null, canToggleActive = false }) {
    const base = isPlatform ? '/platform/stations' : '/stations';
    const suffix = isPlatform ? 'Platform' : 'Fuel Fleet Loyalty';
    const title = mode === 'edit'
        ? (stationName ? `Edit ${stationName} | ${suffix}` : `Edit Station | ${suffix}`)
        : `Add Station | ${suffix}`;
    return {
        view: isPlatform ? 'platform/station-form' : 'admin/station-form',
        title,
        formAction: mode === 'edit' ? `${base}/${stationId}/edit` : base,
        cancelUrl: base,
        listUrl: base,
        isPlatformLayout: isPlatform,
        canToggleActive,
        ...(isPlatform ? { helpers: platformViewHelpers } : {}),
    };
}

export function createAdminController(apiClient = defaultApiClient) {
    async function loadStationsList(token, req) {
        const res = await apiClient.stations.list(token, apiRequestOptions(req));
        return Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
    }

    async function loadStationPrices(token, stationId, req) {
        if (typeof apiClient.station?.getPrices !== 'function') {
            return { pmsPrice: '', agoPrice: '', warning: null };
        }
        try {
            const pricesRes = await apiClient.station.getPrices(token, { stationId }, apiRequestOptions(req));
            const rows = Array.isArray(pricesRes?.data) ? pricesRes.data : (Array.isArray(pricesRes) ? pricesRes : []);
            const pms = rows.find((p) => p.product === 'PMS');
            const ago = rows.find((p) => p.product === 'AGO');
            return {
                pmsPrice: pms?.pricePerLitre !== undefined && pms?.pricePerLitre !== null ? String(pms.pricePerLitre) : '',
                agoPrice: ago?.pricePerLitre !== undefined && ago?.pricePerLitre !== null ? String(ago.pricePerLitre) : '',
                warning: null,
            };
        } catch (err) {
            if (
                err.statusCode === 401
                || err.statusCode === 423
                || (err.statusCode === 403 && err.code === 'PASSWORD_CHANGE_REQUIRED')
            ) {
                throw err;
            }
            if (err.statusCode === 404) return { pmsPrice: '', agoPrice: '', warning: null };
            if (!err.statusCode || err.statusCode >= 500) {
                logger.warn('admin.loadStationPrices: upstream API failure', {
                    requestId: req.id,
                    stationId,
                    statusCode: err.statusCode ?? null,
                    err,
                });
            }
            const safeReason = err.statusCode && err.statusCode < 500 && err.message
                ? err.message
                : 'price service temporarily unavailable';
            return {
                pmsPrice: '',
                agoPrice: '',
                warning: `Current retail prices could not be loaded (${safeReason}). Leave blank to keep existing prices.`,
            };
        }
    }

    async function saveStationPrices(token, stationId, { pmsPrice, agoPrice }, req, { skipUnchanged = false } = {}) {
        if (pmsPrice === null && agoPrice === null) {
            return;
        }
        if (typeof apiClient.station?.setPrice !== 'function') {
            throw new Error('Retail price update client is not available');
        }
        let currentPmsKey = null;
        let currentAgoKey = null;
        if (skipUnchanged && typeof apiClient.station?.getPrices === 'function') {
            const current = await loadStationPrices(token, stationId, req);
            currentPmsKey = formatPriceKey(current.pmsPrice);
            currentAgoKey = formatPriceKey(current.agoPrice);
        }
        const opts = apiRequestOptions(req);
        if (pmsPrice !== null && (!skipUnchanged || formatPriceKey(pmsPrice) !== currentPmsKey)) {
            await apiClient.station.setPrice(token, { product: 'PMS', pricePerLitre: pmsPrice }, { stationId }, opts);
        }
        if (agoPrice !== null && (!skipUnchanged || formatPriceKey(agoPrice) !== currentAgoKey)) {
            await apiClient.station.setPrice(token, { product: 'AGO', pricePerLitre: agoPrice }, { stationId }, opts);
        }
    }

    function handleStationRouteError(err, req, res, isPlatform, returnTo, logTag) {
        if (isPlatform) {
            return handlePlatformApiError(err, req, res, returnTo);
        }
        if (handleApiFailure(req, res, err, logTag)) {
            return { handled: true, statusCode: err.statusCode || 500, message: err.message };
        }
        return { handled: false, statusCode: err.statusCode || 500, message: err.message };
    }

    async function renderStaffFormError(req, res, { statusCode, mode, staffMember, errorMessage, keepStationId = null }) {
        const token = getSessionToken(req);
        try {
            const allStations = await loadStationsList(token, req);
            const stations = allStations.filter(
                (s) => s.isActive !== false || (keepStationId !== null && Number(s.id) === Number(keepStationId)),
            );
            return res.status(statusCode).render('admin/staff-form', {
                title: mode === 'edit' ? 'Edit Staff Account | Fuel Fleet Loyalty' : 'Add Staff Account | Fuel Fleet Loyalty',
                mode,
                staffMember,
                stations,
                errorMessage,
            });
        } catch (loadErr) {
            if (handleApiFailure(req, res, loadErr, 'admin.loadStationsForForm')) return undefined;
            req.session.flashError = `${errorMessage} (Also unable to reload station list; please retry.)`;
            return res.redirect('/staff');
        }
    }

    return {
        /** GET /stations — Admin list of all stations (PRD F19-AC1, F19-AC5) */
        async listStations(req, res) {
            const token = getSessionToken(req);
            try {
                const stations = await loadStationsList(token, req);
                return res.render('admin/stations', {
                    title: 'Stations | Fuel Fleet Loyalty',
                    stations,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'admin.listStations')) return undefined;
                return res.status(err.statusCode || 500).render('admin/stations', {
                    title: 'Stations | Fuel Fleet Loyalty',
                    stations: [],
                    errorMessage: err.message || 'Unable to load stations.',
                });
            }
        },

        /** GET /stations/new or /platform/stations/new — New station form (PRD D15 / F13-AC0: readingsEnabled off by default) */
        showNewStation(req, res, { isPlatform = false } = {}) {
            const ctx = stationFormViewContext({ isPlatform, mode: 'create' });
            return res.render(ctx.view, {
                ...ctx,
                mode: 'create',
                station: {
                    name: '',
                    address: '',
                    pmsPrice: '',
                    agoPrice: '',
                    readingsEnabled: false,
                    maxNairaPerLitre: '20.00',
                    maxPercent: '2.00',
                    isActive: true,
                },
            });
        },

        /** POST /stations or /platform/stations — Create a station (PRD F19-AC1, Fix v1.6.1 Bug 2) */
        async createStation(req, res, { isPlatform = false } = {}) {
            const token = getSessionToken(req);
            const ctx = stationFormViewContext({ isPlatform, mode: 'create' });
            const {
                name,
                address,
                readingsEnabled,
                pmsPriceRaw,
                agoPriceRaw,
                maxNairaRaw,
                maxPercentRaw,
                formStation,
                errors,
            } = parseStationFormInput(req.body, { mode: 'create' });

            if (errors.length > 0) {
                return res.status(400).render(ctx.view, {
                    ...ctx,
                    mode: 'create',
                    station: formStation,
                    errorMessage: errors.join(' '),
                });
            }

            const payload = {
                name,
                address: address || null,
                readingsEnabled,
                ...(maxNairaRaw !== null ? { maxNairaPerLitre: maxNairaRaw } : {}),
                ...(maxPercentRaw !== null ? { maxPercent: maxPercentRaw } : {}),
            };

            let createdId;
            try {
                const createdRes = await apiClient.stations.create(token, payload, apiRequestOptions(req));
                const createdStation = createdRes?.data || createdRes;
                createdId = parsePositiveIntId(createdStation?.id);
                if (!createdId) {
                    const invalidErr = new Error('Station API returned an invalid response without a station ID.');
                    invalidErr.statusCode = 502;
                    throw invalidErr;
                }
                req.app?.locals?.invalidateStationContextCache?.();
            } catch (err) {
                const handled = handleStationRouteError(err, req, res, isPlatform, `${ctx.listUrl}/new`, 'admin.createStation');
                if (handled.handled) return undefined;
                return res.status(handled.statusCode || 500).render(ctx.view, {
                    ...ctx,
                    mode: 'create',
                    station: formStation,
                    errorMessage: handled.message || 'Failed to create station.',
                });
            }

            if (pmsPriceRaw !== null || agoPriceRaw !== null) {
                try {
                    await saveStationPrices(token, createdId, { pmsPrice: pmsPriceRaw, agoPrice: agoPriceRaw }, req);
                } catch (priceErr) {
                    const handled = handleStationRouteError(
                        priceErr,
                        req,
                        res,
                        isPlatform,
                        `${ctx.listUrl}/${createdId}/edit`,
                        'admin.createStation.setPrices',
                    );
                    if (handled.handled) return undefined;
                    req.session.flashError = `Station "${name}" was created, but setting initial retail prices failed: ${handled.message || 'API error'}. Please update prices below.`;
                    return res.redirect(`${ctx.listUrl}/${createdId}/edit`);
                }
            }

            if (isPlatform) {
                req.session.createdStationNotice = { id: createdId, name };
            } else {
                req.session.flashSuccess = `Station "${name}" created.`;
            }
            return res.redirect(ctx.listUrl);
        },

        /** GET /stations/:id/edit or /platform/stations/:id/edit — Edit station form */
        async showEditStation(req, res, { isPlatform = false } = {}) {
            const listUrl = isPlatform ? '/platform/stations' : '/stations';
            const stationId = parsePositiveIntId(req.params.id);
            if (!stationId) {
                req.session.flashError = 'Invalid station ID.';
                return res.redirect(listUrl);
            }
            const token = getSessionToken(req);
            const canToggleActive = !isPlatform && req.session?.user?.role !== 'superadmin';
            try {
                const apiRes = await apiClient.stations.getById(token, stationId, apiRequestOptions(req));
                const station = apiRes?.data || apiRes;
                if (!station || !station.id) {
                    req.session.flashError = 'Station not found.';
                    return res.redirect(listUrl);
                }
                const priceInfo = await loadStationPrices(token, stationId, req);
                const ctx = stationFormViewContext({
                    isPlatform,
                    mode: 'edit',
                    stationId: station.id,
                    stationName: station.name,
                    canToggleActive,
                });
                return res.render(ctx.view, {
                    ...ctx,
                    mode: 'edit',
                    station: {
                        ...station,
                        pmsPrice: priceInfo.pmsPrice,
                        agoPrice: priceInfo.agoPrice,
                    },
                    ...(priceInfo.warning ? { errorMessage: priceInfo.warning } : {}),
                });
            } catch (err) {
                const handled = handleStationRouteError(err, req, res, isPlatform, `${listUrl}/${stationId}/edit`, 'admin.showEditStation');
                if (handled.handled) return undefined;
                req.session.flashError = handled.message || 'Could not load station.';
                return res.redirect(listUrl);
            }
        },

        /** POST /stations/:id/edit or /platform/stations/:id/edit — Update station settings (never delete, F19-AC5) */
        async updateStation(req, res, { isPlatform = false } = {}) {
            const listUrl = isPlatform ? '/platform/stations' : '/stations';
            const stationId = parsePositiveIntId(req.params.id);
            if (!stationId) {
                req.session.flashError = 'Invalid station ID.';
                return res.redirect(listUrl);
            }
            const canToggleActive = !isPlatform && req.session?.user?.role !== 'superadmin';
            const ctx = stationFormViewContext({ isPlatform, mode: 'edit', stationId, canToggleActive });
            const token = getSessionToken(req);
            const {
                name,
                address,
                readingsEnabled,
                isActive,
                pmsPriceRaw,
                agoPriceRaw,
                maxNairaRaw,
                maxPercentRaw,
                formStation,
                errors,
            } = parseStationFormInput(req.body, { mode: 'edit', stationId });

            if (errors.length > 0) {
                return res.status(400).render(ctx.view, {
                    ...ctx,
                    mode: 'edit',
                    station: formStation,
                    errorMessage: errors.join(' '),
                });
            }

            // Omit isActive whenever the caller is Super Admin or on the platform panel so
            // deactivation/reactivation stays strictly behind D31 re-auth + written reason on
            // POST /platform/stations/:id/status (stations.routes.js:18 enforces D31 on isActive).
            const payload = {
                name,
                address: address || null,
                readingsEnabled,
                ...(canToggleActive ? { isActive } : {}),
                ...(maxNairaRaw !== null ? { maxNairaPerLitre: maxNairaRaw } : {}),
                ...(maxPercentRaw !== null ? { maxPercent: maxPercentRaw } : {}),
            };

            try {
                await apiClient.stations.update(token, stationId, payload, apiRequestOptions(req));
                req.app?.locals?.invalidateStationContextCache?.();
            } catch (err) {
                const handled = handleStationRouteError(err, req, res, isPlatform, `${listUrl}/${stationId}/edit`, 'admin.updateStation');
                if (handled.handled) return undefined;
                return res.status(handled.statusCode || 500).render(ctx.view, {
                    ...ctx,
                    mode: 'edit',
                    station: formStation,
                    errorMessage: handled.message || 'Failed to update station.',
                });
            }

            if (pmsPriceRaw !== null || agoPriceRaw !== null) {
                try {
                    await saveStationPrices(
                        token,
                        stationId,
                        { pmsPrice: pmsPriceRaw, agoPrice: agoPriceRaw },
                        req,
                        { skipUnchanged: true },
                    );
                } catch (priceErr) {
                    const handled = handleStationRouteError(
                        priceErr,
                        req,
                        res,
                        isPlatform,
                        `${listUrl}/${stationId}/edit`,
                        'admin.updateStation.setPrices',
                    );
                    if (handled.handled) return undefined;
                    req.session.flashError = `Station "${name}" details were saved, but updating retail prices failed: ${handled.message || 'API error'}.`;
                    return res.redirect(`${listUrl}/${stationId}/edit`);
                }
            }

            req.session.flashSuccess = `Station "${name}" updated.`;
            return res.redirect(listUrl);
        },

        /** GET /staff — Admin list of staff accounts (scoped to active station or whole network) */
        async listStaff(req, res) {
            const token = getSessionToken(req);
            try {
                const [staffRes, stations] = await Promise.all([
                    apiClient.staff.list(token, adminStationQuery(req), apiRequestOptions(req)),
                    loadStationsList(token, req),
                ]);
                const staffList = Array.isArray(staffRes?.data)
                    ? staffRes.data
                    : (Array.isArray(staffRes) ? staffRes : []);
                const stationById = new Map(stations.map((s) => [Number(s.id), s.name]));
                const enriched = staffList.map((u) => ({
                    ...u,
                    stationName: u.stationId ? (stationById.get(Number(u.stationId)) || `Station #${u.stationId}`) : 'All Stations (Admin)',
                }));

                return res.render('admin/staff', {
                    title: 'Staff Accounts | Fuel Fleet Loyalty',
                    staffList: enriched,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'admin.listStaff')) return undefined;
                return res.status(err.statusCode || 500).render('admin/staff', {
                    title: 'Staff Accounts | Fuel Fleet Loyalty',
                    staffList: [],
                    errorMessage: err.message || 'Unable to load staff accounts.',
                });
            }
        },

        /** GET /staff/new — Create staff form */
        async showNewStaff(req, res) {
            const token = getSessionToken(req);
            try {
                const stations = await loadStationsList(token, req);
                return res.render('admin/staff-form', {
                    title: 'Add Staff Account | Fuel Fleet Loyalty',
                    mode: 'create',
                    staffMember: {
                        fullName: '',
                        phone: '',
                        role: 'supervisor',
                        stationId: res.locals.activeStationId || '',
                        isActive: true,
                    },
                    stations: stations.filter((s) => s.isActive !== false),
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'admin.showNewStaff')) return undefined;
                req.session.flashError = err.message || 'Could not load stations for staff form.';
                return res.redirect('/staff');
            }
        },

        /** POST /staff — Create staff account (PRD F19-AC2) */
        async createStaff(req, res) {
            const token = getSessionToken(req);
            const body = req.body || {};
            const fullName = cleanString(body.fullName);
            const phone = cleanString(body.phone);
            const role = cleanString(body.role);
            const password = typeof body.password === 'string' ? body.password : '';
            const parsedStationId = role === 'admin' ? null : parsePositiveIntId(body.stationId);

            const formMember = { fullName, phone, role, stationId: parsedStationId || '', isActive: true };
            const errors = [];
            if (!fullName || fullName.length > 120) errors.push('Full name is required (1 to 120 characters).');
            if (!phone) errors.push('Phone number is required.');
            if (!STAFF_ROLES.includes(role)) errors.push('Role must be supervisor, manager, or admin.');
            if (role !== 'admin' && parsedStationId === null) errors.push('Select an active station for Manager or Supervisor accounts.');
            if (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
                errors.push('Password must be 8 to 72 bytes.');
            }

            if (errors.length > 0) {
                return renderStaffFormError(req, res, {
                    statusCode: 400,
                    mode: 'create',
                    staffMember: formMember,
                    errorMessage: errors.join(' '),
                });
            }

            try {
                await apiClient.staff.create(token, {
                    fullName,
                    phone,
                    role,
                    stationId: parsedStationId,
                    password,
                }, apiRequestOptions(req));
                req.session.flashSuccess = `Staff account for "${fullName}" created.`;
                return res.redirect('/staff');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'admin.createStaff')) return undefined;
                return renderStaffFormError(req, res, {
                    statusCode: err.statusCode || 500,
                    mode: 'create',
                    staffMember: formMember,
                    errorMessage: err.message || 'Failed to create staff account.',
                });
            }
        },

        /**
         * GET /staff/:id/edit — Edit staff form.
         * Note (Rule 7): The v1.5 API exposes `GET /staff` without `GET /staff/:id`; staff rosters
         * across a multi-station dealer network are small (~5-100 rows), so we load `GET /staff`
         * and find by ID. Add `GET /staff/:id` + pagination if roster size exceeds ~200.
         */
        async showEditStaff(req, res) {
            const staffId = parsePositiveIntId(req.params.id);
            if (!staffId) {
                req.session.flashError = 'Invalid staff ID.';
                return res.redirect('/staff');
            }
            // D31: Super Admin staff edits require step-up re-auth + written reason on /platform/users/:id.
            if (req.session?.user?.role === 'superadmin') {
                return res.redirect(`/platform/users/${staffId}`);
            }
            const token = getSessionToken(req);
            try {
                const [staffRes, stations] = await Promise.all([
                    apiClient.staff.list(token, null, apiRequestOptions(req)),
                    loadStationsList(token, req),
                ]);
                const staffList = Array.isArray(staffRes?.data)
                    ? staffRes.data
                    : (Array.isArray(staffRes) ? staffRes : []);
                const staffMember = staffList.find((u) => Number(u.id) === staffId);
                if (!staffMember) {
                    req.session.flashError = 'Staff account not found.';
                    return res.redirect('/staff');
                }
                return res.render('admin/staff-form', {
                    title: `Edit ${staffMember.fullName} | Fuel Fleet Loyalty`,
                    mode: 'edit',
                    staffMember,
                    stations: stations.filter((s) => s.isActive !== false || Number(s.id) === Number(staffMember.stationId)),
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'admin.showEditStaff')) return undefined;
                req.session.flashError = err.message || 'Could not load staff account.';
                return res.redirect('/staff');
            }
        },

        /**
         * POST /staff/:id/edit — Update staff account (PRD F19-AC2).
         * API contract (`staffService.js`): only `fullName`, `role`, `stationId`, `isActive`, and
         * optional `password` are accepted by `PATCH /staff/:id` (`phone` is immutable after create).
         */
        async updateStaff(req, res) {
            const staffId = parsePositiveIntId(req.params.id);
            if (!staffId) {
                req.session.flashError = 'Invalid staff ID.';
                return res.redirect('/staff');
            }
            // D31: Super Admin staff edits require step-up re-auth + written reason on /platform/users/:id.
            if (req.session?.user?.role === 'superadmin') {
                req.session.flashError = 'Manage staff changes from the Platform Users page (requires D31 re-auth and a written reason).';
                return res.redirect(`/platform/users/${staffId}`);
            }
            const token = getSessionToken(req);
            const body = req.body || {};
            const fullName = cleanString(body.fullName);
            const displayPhone = cleanString(body.displayPhone);
            const role = cleanString(body.role);
            const isActive = body.isActive === 'true' || body.isActive === 'on' || body.isActive === true;
            const password = typeof body.password === 'string' ? body.password : '';
            const parsedStationId = role === 'admin' ? null : parsePositiveIntId(body.stationId);

            const formMember = {
                id: staffId,
                fullName,
                phone: displayPhone,
                role,
                stationId: parsedStationId || '',
                isActive,
            };

            const errors = [];
            if (!fullName || fullName.length > 120) errors.push('Full name is required (1 to 120 characters).');
            if (!STAFF_ROLES.includes(role)) errors.push('Role must be supervisor, manager, or admin.');
            if (role !== 'admin' && parsedStationId === null) errors.push('Select an active station for Manager or Supervisor accounts.');
            if (password !== '' && (password.length < 8 || Buffer.byteLength(password, 'utf8') > 72)) {
                errors.push('New password must be 8 to 72 bytes.');
            }

            if (errors.length > 0) {
                return renderStaffFormError(req, res, {
                    statusCode: 400,
                    mode: 'edit',
                    staffMember: formMember,
                    errorMessage: errors.join(' '),
                    keepStationId: parsedStationId,
                });
            }

            const payload = {
                fullName,
                role,
                stationId: parsedStationId,
                isActive,
                ...(password !== '' ? { password } : {}),
            };

            try {
                await apiClient.staff.update(token, staffId, payload, apiRequestOptions(req));
                req.session.flashSuccess = `Staff account for "${fullName}" updated.`;
                return res.redirect('/staff');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'admin.updateStaff')) return undefined;
                return renderStaffFormError(req, res, {
                    statusCode: err.statusCode || 500,
                    mode: 'edit',
                    staffMember: formMember,
                    errorMessage: err.message || 'Failed to update staff account.',
                    keepStationId: parsedStationId,
                });
            }
        },
    };
}
