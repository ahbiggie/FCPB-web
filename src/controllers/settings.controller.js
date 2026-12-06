import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import { adminStationQuery, apiRequestOptions, isAdminInNetworkView } from '../utils/stationContext.js';
import { handleApiFailure } from '../utils/controllerHelpers.js';
import { isAdminOrAbove } from '../utils/roles.js';

const STATION_SCOPED_TABS = new Set(['prices', 'forecourt', 'loyalty']);
const NETWORK_SELECT_STATION_MSG = 'Select a specific station in the header switcher before managing station settings.';

function isValidPositiveNumber(val) {
    if (val === null || val === undefined || val === '') return false;
    const num = Number(val);
    return Number.isFinite(num) && num > 0;
}

function isValidPositiveInt(val) {
    if (val === null || val === undefined || val === '') return false;
    const num = Number(val);
    return !isNaN(num) && Number.isInteger(num) && num > 0;
}

const VALID_PRODUCTS = ['PMS', 'AGO'];
const VALID_TABS = ['prices', 'forecourt', 'loyalty', 'stickers', 'audit'];

export function createSettingsController(apiClient = defaultApiClient) {
    return {
        /**
         * Settings Hub View (PRD F5, F6, F3, F12, Section 9)
         * GET /settings?tab=prices|forecourt|loyalty|stickers|audit
         */
        async showSettings(req, res) {
            const token = getSessionToken(req);
            const user = req.session?.user || {};
            const isAdmin = isAdminOrAbove(user.role);
            const requestedTab = String(req.query.tab || 'prices').toLowerCase();
            const tab = VALID_TABS.includes(requestedTab) ? requestedTab : 'prices';

            // RBAC boundary: Loyalty rules and Audit logs are strictly Admin only (PRD F6, F12, Section 3.1)
            if (!isAdmin && (tab === 'loyalty' || tab === 'audit')) {
                return res.status(403).render('error', {
                    title: 'Admin Privileges Required',
                    message: 'Access to loyalty rules configuration and audit trail logs is strictly restricted to administrators.',
                    statusCode: 403,
                });
            }

            // Restore preserved form inputs if previous POST failed validation
            const formSettings = req.session?.formSettings || null;
            if (req.session?.formSettings) {
                delete req.session.formSettings;
            }

            let prices = { PMS: null, AGO: null };
            let pumps = [];
            let tanks = [];
            let attendants = [];
            let rules = [];
            let stickers = [];
            let auditLogs = [];
            let auditTotal = 0;

            const scopeQuery = adminStationQuery(req);
            const reqOpts = apiRequestOptions(req);

            // Admin in Network view must choose a station before viewing/editing station-scoped tabs
            // (Prices, Forecourt Assets, Loyalty Rules). Network-wide Stickers & Audit Log remain accessible.
            if (isAdminInNetworkView(req) && STATION_SCOPED_TABS.has(tab)) {
                return res.render('settings/index', {
                    title: 'Station Settings & Administration | Fuel Fleet Loyalty',
                    tab,
                    isAdmin,
                    user,
                    prices,
                    pumps,
                    tanks,
                    attendants,
                    rules,
                    stickers,
                    auditLogs,
                    auditTotal,
                    query: req.query,
                    formSettings: null,
                    networkSelectStationRequired: true,
                    csrfToken: req.session?.csrfToken || res.locals?.csrfToken || '',
                });
            }

            try {
                if (tab === 'prices') {
                    const pricesRes = await apiClient.station.getPrices(token, scopeQuery, reqOpts);
                    const rawPrices = Array.isArray(pricesRes?.data) ? pricesRes.data : (Array.isArray(pricesRes) ? pricesRes : []);
                    rawPrices.forEach((p) => {
                        if (p && p.product) {
                            const prodKey = String(p.product).toUpperCase();
                            const cleanP = { ...p };
                            // Defense-in-depth: dealer cost is strictly admin only (PRD F5-AC2)
                            if (!isAdmin) {
                                delete cleanP.costPerLitre;
                            }
                            prices[prodKey] = cleanP;
                        }
                    });
                } else if (tab === 'forecourt') {
                    const [pumpsRes, tanksRes, attendantsRes] = await Promise.all([
                        apiClient.station.getPumps(token, scopeQuery, reqOpts),
                        apiClient.station.getTanks(token, scopeQuery, reqOpts),
                        apiClient.station.getAttendants(token, scopeQuery, reqOpts),
                    ]);
                    pumps = Array.isArray(pumpsRes?.data) ? pumpsRes.data : [];
                    tanks = Array.isArray(tanksRes?.data) ? tanksRes.data : [];
                    attendants = Array.isArray(attendantsRes?.data) ? attendantsRes.data : [];
                } else if (tab === 'loyalty') {
                    const rulesRes = await apiClient.loyaltyRules.getRules(token, scopeQuery, reqOpts);
                    rules = Array.isArray(rulesRes?.rules) ? rulesRes.rules : [];
                } else if (tab === 'stickers') {
                    const stickersRes = await apiClient.stickers.list(token, {
                        ...scopeQuery,
                        limit: 50,
                        status: req.query.status || undefined,
                        search: req.query.search || undefined,
                    }, reqOpts);
                    const rawStickers = stickersRes?.data?.stickers
                        || stickersRes?.data?.rows
                        || (Array.isArray(stickersRes?.data) ? stickersRes.data : []);
                    stickers = Array.isArray(rawStickers) ? rawStickers : [];
                } else if (tab === 'audit') {
                    const auditRes = await apiClient.auditLogs.list(token, {
                        ...scopeQuery,
                        limit: 50,
                        entity: req.query.entity || undefined,
                        action: req.query.action || undefined,
                        from: req.query.from || undefined,
                        to: req.query.to || undefined,
                    }, reqOpts);
                    auditLogs = Array.isArray(auditRes?.logs) ? auditRes.logs : [];
                    auditTotal = auditRes?.total || auditLogs.length;
                }

                return res.render('settings/index', {
                    title: 'Station Settings & Administration | Fuel Fleet Loyalty',
                    tab,
                    isAdmin,
                    user,
                    prices,
                    pumps,
                    tanks,
                    attendants,
                    rules,
                    stickers,
                    auditLogs,
                    auditTotal,
                    query: req.query,
                    formSettings,
                    csrfToken: req.session?.csrfToken || res.locals?.csrfToken || '',
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'settings.showSettings')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('settings/index', {
                    title: 'Station Settings & Administration | Fuel Fleet Loyalty',
                    tab,
                    isAdmin,
                    user,
                    prices,
                    pumps,
                    tanks,
                    attendants,
                    rules,
                    stickers,
                    auditLogs,
                    auditTotal,
                    query: req.query,
                    formSettings,
                    csrfToken: req.session?.csrfToken || res.locals?.csrfToken || '',
                    errorMessage: err.message || 'Failed to load station settings.',
                });
            }
        },

        /**
         * Update Retail Price per Litre (PRD F5-AC1)
         * POST /settings/prices (Manager+)
         */
        async handleUpdatePrice(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_SELECT_STATION_MSG;
                return res.redirect('/settings?tab=prices');
            }
            const token = getSessionToken(req);
            const { product, pricePerLitre, effectiveFrom } = req.body;

            const normProduct = String(product || '').toUpperCase().trim();
            if (!VALID_PRODUCTS.includes(normProduct)) {
                req.session.formSettings = { type: 'price', ...req.body };
                req.session.flashError = `Product must be one of: ${VALID_PRODUCTS.join(', ')}.`;
                return res.redirect('/settings?tab=prices');
            }

            if (!isValidPositiveNumber(pricePerLitre)) {
                req.session.formSettings = { type: 'price', ...req.body };
                req.session.flashError = 'Retail price per litre must be a positive number (₦).';
                return res.redirect('/settings?tab=prices');
            }

            try {
                await apiClient.station.setPrice(
                    token,
                    {
                        product: normProduct,
                        pricePerLitre: Number(pricePerLitre),
                        effectiveFrom: effectiveFrom ? String(effectiveFrom).trim() : null,
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Retail price for ${normProduct} updated to ₦${Number(pricePerLitre).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per litre.`;
                return res.redirect('/settings?tab=prices');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'settings.handleUpdatePrice')) return undefined;
                req.session.formSettings = { type: 'price', ...req.body };
                req.session.flashError = err.message || 'Failed to update retail price.';
                return res.redirect('/settings?tab=prices');
            }
        },

        /**
         * Update Confidential Dealer Cost per Litre (PRD F5-AC2)
         * POST /settings/costs (Admin only)
         */
        async handleUpdateCost(req, res) {
            const user = req.session?.user || {};
            if (!isAdminOrAbove(user.role)) {
                return res.status(403).render('error', {
                    title: 'Admin Privileges Required',
                    message: 'Setting dealer cost per litre is restricted to station administrators.',
                    statusCode: 403,
                });
            }

            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_SELECT_STATION_MSG;
                return res.redirect('/settings?tab=prices');
            }

            const token = getSessionToken(req);
            const { product, costPerLitre, effectiveFrom } = req.body;

            const normProduct = String(product || '').toUpperCase().trim();
            if (!VALID_PRODUCTS.includes(normProduct)) {
                req.session.formSettings = { type: 'cost', ...req.body };
                req.session.flashError = `Product must be one of: ${VALID_PRODUCTS.join(', ')}.`;
                return res.redirect('/settings?tab=prices');
            }

            if (!isValidPositiveNumber(costPerLitre)) {
                req.session.formSettings = { type: 'cost', ...req.body };
                req.session.flashError = 'Dealer cost per litre must be a positive number (₦).';
                return res.redirect('/settings?tab=prices');
            }

            try {
                await apiClient.station.setCost(
                    token,
                    {
                        product: normProduct,
                        costPerLitre: Number(costPerLitre),
                        effectiveFrom: effectiveFrom ? String(effectiveFrom).trim() : null,
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Confidential dealer cost for ${normProduct} updated to ₦${Number(costPerLitre).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} per litre.`;
                return res.redirect('/settings?tab=prices');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'settings.handleUpdateCost')) return undefined;
                req.session.formSettings = { type: 'cost', ...req.body };
                req.session.flashError = err.message || 'Failed to update dealer cost.';
                return res.redirect('/settings?tab=prices');
            }
        },

        /**
         * Create Forecourt Pump (PRD Section 3.1 & Section 8)
         * POST /settings/pumps (Manager+)
         */
        async handleAddPump(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_SELECT_STATION_MSG;
                return res.redirect('/settings?tab=forecourt');
            }
            const token = getSessionToken(req);
            const { pumpNumber, product, tankId } = req.body;

            if (!isValidPositiveInt(pumpNumber)) {
                req.session.formSettings = { type: 'pump', ...req.body };
                req.session.flashError = 'Pump number must be a positive integer.';
                return res.redirect('/settings?tab=forecourt');
            }

            const normProduct = String(product || '').toUpperCase().trim();
            if (!VALID_PRODUCTS.includes(normProduct)) {
                req.session.formSettings = { type: 'pump', ...req.body };
                req.session.flashError = `Product must be one of: ${VALID_PRODUCTS.join(', ')}.`;
                return res.redirect('/settings?tab=forecourt');
            }

            let parsedTankId = null;
            if (tankId && String(tankId).trim()) {
                if (!isValidPositiveInt(tankId)) {
                    req.session.formSettings = { type: 'pump', ...req.body };
                    req.session.flashError = 'Tank ID must be a positive integer.';
                    return res.redirect('/settings?tab=forecourt');
                }
                parsedTankId = Number(tankId);
            }

            try {
                await apiClient.station.createPump(
                    token,
                    {
                        pumpNumber: Number(pumpNumber),
                        product: normProduct,
                        tankId: parsedTankId,
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Pump #${pumpNumber} (${normProduct}) configured successfully.`;
                return res.redirect('/settings?tab=forecourt');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'settings.handleAddPump')) return undefined;
                req.session.formSettings = { type: 'pump', ...req.body };
                req.session.flashError = err.message || 'Failed to configure pump.';
                return res.redirect('/settings?tab=forecourt');
            }
        },

        /**
         * Create Underground Fuel Tank (PRD Section 3.1 & Section 8)
         * POST /settings/tanks (Manager+)
         */
        async handleAddTank(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_SELECT_STATION_MSG;
                return res.redirect('/settings?tab=forecourt');
            }
            const token = getSessionToken(req);
            const { name, product, capacityLitres } = req.body;

            const cleanName = String(name || '').trim();
            if (!cleanName) {
                req.session.formSettings = { type: 'tank', ...req.body };
                req.session.flashError = 'Tank name or identifier is required.';
                return res.redirect('/settings?tab=forecourt');
            }

            const normProduct = String(product || '').toUpperCase().trim();
            if (!VALID_PRODUCTS.includes(normProduct)) {
                req.session.formSettings = { type: 'tank', ...req.body };
                req.session.flashError = `Product must be one of: ${VALID_PRODUCTS.join(', ')}.`;
                return res.redirect('/settings?tab=forecourt');
            }

            if (!isValidPositiveNumber(capacityLitres)) {
                req.session.formSettings = { type: 'tank', ...req.body };
                req.session.flashError = 'Tank capacity must be a positive number of litres.';
                return res.redirect('/settings?tab=forecourt');
            }

            try {
                await apiClient.station.createTank(
                    token,
                    {
                        name: cleanName,
                        product: normProduct,
                        capacityLitres: Number(capacityLitres),
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Tank "${cleanName}" (${Number(capacityLitres).toLocaleString()} L ${normProduct}) registered successfully.`;
                return res.redirect('/settings?tab=forecourt');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'settings.handleAddTank')) return undefined;
                req.session.formSettings = { type: 'tank', ...req.body };
                req.session.flashError = err.message || 'Failed to register tank.';
                return res.redirect('/settings?tab=forecourt');
            }
        },

        /**
         * Create Pump Attendant (PRD Section 3.1 & Section 8)
         * POST /settings/attendants (Manager+)
         */
        async handleAddAttendant(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_SELECT_STATION_MSG;
                return res.redirect('/settings?tab=forecourt');
            }
            const token = getSessionToken(req);
            const { fullName, phone } = req.body;

            const cleanName = String(fullName || '').trim();
            if (!cleanName) {
                req.session.formSettings = { type: 'attendant', ...req.body };
                req.session.flashError = 'Attendant full name is required.';
                return res.redirect('/settings?tab=forecourt');
            }

            try {
                await apiClient.station.createAttendant(
                    token,
                    {
                        fullName: cleanName,
                        phone: phone ? String(phone).trim() : null,
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Pump attendant "${cleanName}" added to forecourt roster.`;
                return res.redirect('/settings?tab=forecourt');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'settings.handleAddAttendant')) return undefined;
                req.session.formSettings = { type: 'attendant', ...req.body };
                req.session.flashError = err.message || 'Failed to add pump attendant.';
                return res.redirect('/settings?tab=forecourt');
            }
        },

        /**
         * Update Loyalty Rule Configuration (PRD F6-AC1)
         * POST /settings/loyalty-rules (Admin only)
         */
        async handleUpdateLoyaltyRule(req, res) {
            const user = req.session?.user || {};
            if (!isAdminOrAbove(user.role)) {
                return res.status(403).render('error', {
                    title: 'Admin Privileges Required',
                    message: 'Configuring loyalty rules is strictly restricted to station administrators.',
                    statusCode: 403,
                });
            }

            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_SELECT_STATION_MSG;
                return res.redirect('/settings?tab=loyalty');
            }

            const token = getSessionToken(req);
            const { product, thresholdLitres, voucherLitres, expiryDays, windowMonths } = req.body;

            const normProduct = String(product || '').toUpperCase().trim();
            if (!VALID_PRODUCTS.includes(normProduct)) {
                req.session.formSettings = { type: 'loyalty', ...req.body };
                req.session.flashError = `Product must be one of: ${VALID_PRODUCTS.join(', ')}.`;
                return res.redirect('/settings?tab=loyalty');
            }

            if (!isValidPositiveNumber(thresholdLitres)) {
                req.session.formSettings = { type: 'loyalty', ...req.body };
                req.session.flashError = 'Threshold litres must be a positive number.';
                return res.redirect('/settings?tab=loyalty');
            }

            if (!isValidPositiveNumber(voucherLitres)) {
                req.session.formSettings = { type: 'loyalty', ...req.body };
                req.session.flashError = 'Voucher reward litres must be a positive number.';
                return res.redirect('/settings?tab=loyalty');
            }

            const safeExpiryDays = isValidPositiveInt(expiryDays) ? Number(expiryDays) : 30;
            const safeWindowMonths = isValidPositiveInt(windowMonths) ? Number(windowMonths) : 12;

            try {
                await apiClient.loyaltyRules.updateRule(
                    token,
                    {
                        product: normProduct,
                        thresholdLitres: Number(thresholdLitres),
                        voucherLitres: Number(voucherLitres),
                        expiryDays: safeExpiryDays,
                        windowMonths: safeWindowMonths,
                        isActive: true,
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Loyalty rule for ${normProduct} updated: ${voucherLitres}L voucher per ${thresholdLitres}L accumulated (${safeExpiryDays}-day validity).`;
                return res.redirect('/settings?tab=loyalty');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'settings.handleUpdateLoyaltyRule')) return undefined;
                req.session.formSettings = { type: 'loyalty', ...req.body };
                req.session.flashError = err.message || 'Failed to update loyalty rule.';
                return res.redirect('/settings?tab=loyalty');
            }
        },

        /**
         * Register Printed Sticker Range (PRD F3-AC1)
         * POST /settings/stickers/ranges (Admin only)
         */
        async handleRegisterStickerRange(req, res) {
            const user = req.session?.user || {};
            if (!isAdminOrAbove(user.role)) {
                return res.status(403).render('error', {
                    title: 'Admin Privileges Required',
                    message: 'Registering printed sticker number ranges is strictly restricted to station administrators.',
                    statusCode: 403,
                });
            }

            const token = getSessionToken(req);
            const { startNumber, endNumber, batchLabel, generateTokens } = req.body;

            if (!isValidPositiveInt(startNumber)) {
                req.session.formSettings = { type: 'sticker_range', ...req.body };
                req.session.flashError = 'Start number must be a positive integer.';
                return res.redirect('/settings?tab=stickers');
            }

            if (!isValidPositiveInt(endNumber)) {
                req.session.formSettings = { type: 'sticker_range', ...req.body };
                req.session.flashError = 'End number must be a positive integer.';
                return res.redirect('/settings?tab=stickers');
            }

            const start = Number(startNumber);
            const end = Number(endNumber);
            if (end < start) {
                req.session.formSettings = { type: 'sticker_range', ...req.body };
                req.session.flashError = 'End number must be greater than or equal to start number.';
                return res.redirect('/settings?tab=stickers');
            }

            const cleanLabel = String(batchLabel || '').trim();
            if (!cleanLabel) {
                req.session.formSettings = { type: 'sticker_range', ...req.body };
                req.session.flashError = 'Batch label is required (PRD F3-AC1).';
                return res.redirect('/settings?tab=stickers');
            }

            try {
                const apiRes = await apiClient.stickers.registerRanges(
                    token,
                    {
                        startNumber: start,
                        endNumber: end,
                        batchLabel: cleanLabel,
                        generateTokens: generateTokens === 'on' || generateTokens === true || generateTokens === 'true',
                    },
                    apiRequestOptions(req),
                );

                const createdCount = apiRes?.data?.createdCount || (end - start + 1);
                req.session.flashSuccess = `Registered ${createdCount} stickers in range #${start} to #${end} successfully.`;
                return res.redirect('/settings?tab=stickers');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'settings.handleRegisterStickerRange')) return undefined;
                req.session.formSettings = { type: 'sticker_range', ...req.body };
                req.session.flashError = err.message || 'Failed to register sticker range.';
                return res.redirect('/settings?tab=stickers');
            }
        },

        /**
         * Update Sticker Status (Void/Lost) (PRD F3-AC4)
         * POST /settings/stickers/:number/status (Manager+)
         */
        async handleUpdateStickerStatus(req, res) {
            const token = getSessionToken(req);
            const { number } = req.params;
            const { status, reason } = req.body;

            const cleanNumber = String(number || '').trim();
            if (!cleanNumber || !isValidPositiveInt(cleanNumber)) {
                return res.status(404).render('error', {
                    title: 'Sticker Not Found',
                    message: 'Sticker number must be a valid positive integer.',
                    statusCode: 404,
                });
            }

            const normStatus = String(status || '').toLowerCase().trim();
            if (!['void', 'lost'].includes(normStatus)) {
                req.session.flashError = 'Invalid sticker status. Must be void or lost (PRD F3-AC4).';
                return res.redirect('/settings?tab=stickers');
            }

            const cleanReason = String(reason || '').trim();
            if (!cleanReason) {
                req.session.flashError = 'A reason is required when marking a sticker as void or lost.';
                return res.redirect('/settings?tab=stickers');
            }

            try {
                await apiClient.stickers.updateStatus(
                    token,
                    cleanNumber,
                    {
                        status: normStatus,
                        reason: cleanReason,
                    },
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Sticker #${cleanNumber} marked as ${normStatus}.`;
                return res.redirect('/settings?tab=stickers');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'settings.handleUpdateStickerStatus')) return undefined;
                if (err.statusCode === 404) {
                    return res.status(404).render('error', {
                        title: 'Sticker Not Found',
                        message: err.message || `Sticker #${cleanNumber} not found.`,
                        statusCode: 404,
                    });
                }
                req.session.flashError = err.message || 'Failed to update sticker status.';
                return res.redirect('/settings?tab=stickers');
            }
        },
    };
}

export const defaultSettingsController = createSettingsController();
export default defaultSettingsController;
