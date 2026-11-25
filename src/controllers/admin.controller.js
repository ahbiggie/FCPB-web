import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import {
    parsePositiveIntId,
    adminStationQuery,
    apiRequestOptions,
} from '../utils/stationContext.js';
import { cleanString, handleApiFailure } from '../utils/controllerHelpers.js';

const STAFF_ROLES = ['supervisor', 'manager', 'admin'];
const MAX_NAIRA_PER_LITRE_LIMIT = 100000;
const MAX_PERCENT_LIMIT = 20;

function parseDecimalString(raw) {
    if (raw === undefined || raw === null) return null;
    if (typeof raw !== 'string' && typeof raw !== 'number') return NaN;
    const trimmed = String(raw).trim();
    if (!trimmed) return null;
    if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return NaN;
    return trimmed;
}

export function createAdminController(apiClient = defaultApiClient) {
    async function loadStationsList(token, req) {
        const res = await apiClient.stations.list(token, apiRequestOptions(req));
        return Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);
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

        /** GET /stations/new — New station form (PRD D15 / F13-AC0: readingsEnabled off by default) */
        showNewStation(req, res) {
            return res.render('admin/station-form', {
                title: 'Add Station | Fuel Fleet Loyalty',
                mode: 'create',
                station: {
                    name: '',
                    address: '',
                    readingsEnabled: false,
                    maxNairaPerLitre: '20.00',
                    maxPercent: '2.00',
                    isActive: true,
                },
            });
        },

        /** POST /stations — Create a station (PRD F19-AC1) */
        async createStation(req, res) {
            const token = getSessionToken(req);
            const body = req.body || {};
            const name = cleanString(body.name);
            const address = cleanString(body.address);
            const readingsEnabled = body.readingsEnabled === 'true' || body.readingsEnabled === 'on' || body.readingsEnabled === true;
            const maxNairaRaw = parseDecimalString(body.maxNairaPerLitre);
            const maxPercentRaw = parseDecimalString(body.maxPercent);

            const formStation = {
                name,
                address,
                readingsEnabled,
                maxNairaPerLitre: typeof body.maxNairaPerLitre === 'string' ? body.maxNairaPerLitre : '20.00',
                maxPercent: typeof body.maxPercent === 'string' ? body.maxPercent : '2.00',
                isActive: true,
            };

            const errors = [];
            if (!name || name.length > 120) errors.push('Station name is required (1 to 120 characters).');
            if (address.length > 255) errors.push('Address must be at most 255 characters.');
            if (Number.isNaN(maxNairaRaw) || (maxNairaRaw !== null && Number(maxNairaRaw) > MAX_NAIRA_PER_LITRE_LIMIT)) {
                errors.push(`Manager ₦/L limit must be between 0 and ${MAX_NAIRA_PER_LITRE_LIMIT}.`);
            }
            if (Number.isNaN(maxPercentRaw) || (maxPercentRaw !== null && Number(maxPercentRaw) > MAX_PERCENT_LIMIT)) {
                errors.push(`Manager % limit must be between 0 and ${MAX_PERCENT_LIMIT}.`);
            }

            if (errors.length > 0) {
                return res.status(400).render('admin/station-form', {
                    title: 'Add Station | Fuel Fleet Loyalty',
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

            try {
                await apiClient.stations.create(token, payload, apiRequestOptions(req));
                req.app?.locals?.invalidateStationContextCache?.();
                req.session.flashSuccess = `Station "${name}" created.`;
                return res.redirect('/stations');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'admin.createStation')) return undefined;
                return res.status(err.statusCode || 500).render('admin/station-form', {
                    title: 'Add Station | Fuel Fleet Loyalty',
                    mode: 'create',
                    station: formStation,
                    errorMessage: err.message || 'Failed to create station.',
                });
            }
        },

        /** GET /stations/:id/edit — Edit station form */
        async showEditStation(req, res) {
            const stationId = parsePositiveIntId(req.params.id);
            if (!stationId) {
                req.session.flashError = 'Invalid station ID.';
                return res.redirect('/stations');
            }
            const token = getSessionToken(req);
            try {
                const apiRes = await apiClient.stations.getById(token, stationId, apiRequestOptions(req));
                const station = apiRes?.data || apiRes;
                if (!station || !station.id) {
                    req.session.flashError = 'Station not found.';
                    return res.redirect('/stations');
                }
                return res.render('admin/station-form', {
                    title: `Edit ${station.name} | Fuel Fleet Loyalty`,
                    mode: 'edit',
                    station,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'admin.showEditStation')) return undefined;
                req.session.flashError = err.message || 'Could not load station.';
                return res.redirect('/stations');
            }
        },

        /** POST /stations/:id/edit — Update station settings or deactivate (never delete, F19-AC5) */
        async updateStation(req, res) {
            const stationId = parsePositiveIntId(req.params.id);
            if (!stationId) {
                req.session.flashError = 'Invalid station ID.';
                return res.redirect('/stations');
            }
            const token = getSessionToken(req);
            const body = req.body || {};
            const name = cleanString(body.name);
            const address = cleanString(body.address);
            const readingsEnabled = body.readingsEnabled === 'true' || body.readingsEnabled === 'on' || body.readingsEnabled === true;
            const isActive = body.isActive === 'true' || body.isActive === 'on' || body.isActive === true;
            const maxNairaRaw = parseDecimalString(body.maxNairaPerLitre);
            const maxPercentRaw = parseDecimalString(body.maxPercent);

            const formStation = {
                id: stationId,
                name,
                address,
                readingsEnabled,
                isActive,
                maxNairaPerLitre: typeof body.maxNairaPerLitre === 'string' ? body.maxNairaPerLitre : '',
                maxPercent: typeof body.maxPercent === 'string' ? body.maxPercent : '',
            };

            const errors = [];
            if (!name || name.length > 120) errors.push('Station name is required (1 to 120 characters).');
            if (address.length > 255) errors.push('Address must be at most 255 characters.');
            if (Number.isNaN(maxNairaRaw) || (maxNairaRaw !== null && Number(maxNairaRaw) > MAX_NAIRA_PER_LITRE_LIMIT)) {
                errors.push(`Manager ₦/L limit must be between 0 and ${MAX_NAIRA_PER_LITRE_LIMIT}.`);
            }
            if (Number.isNaN(maxPercentRaw) || (maxPercentRaw !== null && Number(maxPercentRaw) > MAX_PERCENT_LIMIT)) {
                errors.push(`Manager % limit must be between 0 and ${MAX_PERCENT_LIMIT}.`);
            }

            if (errors.length > 0) {
                return res.status(400).render('admin/station-form', {
                    title: 'Edit Station | Fuel Fleet Loyalty',
                    mode: 'edit',
                    station: formStation,
                    errorMessage: errors.join(' '),
                });
            }

            const payload = {
                name,
                address: address || null,
                readingsEnabled,
                isActive,
                ...(maxNairaRaw !== null ? { maxNairaPerLitre: maxNairaRaw } : {}),
                ...(maxPercentRaw !== null ? { maxPercent: maxPercentRaw } : {}),
            };

            try {
                await apiClient.stations.update(token, stationId, payload, apiRequestOptions(req));
                req.app?.locals?.invalidateStationContextCache?.();
                req.session.flashSuccess = `Station "${name}" updated.`;
                return res.redirect('/stations');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'admin.updateStation')) return undefined;
                return res.status(err.statusCode || 500).render('admin/station-form', {
                    title: 'Edit Station | Fuel Fleet Loyalty',
                    mode: 'edit',
                    station: formStation,
                    errorMessage: err.message || 'Failed to update station.',
                });
            }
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
