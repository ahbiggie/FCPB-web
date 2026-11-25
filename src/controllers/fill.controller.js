import crypto from 'crypto';
import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import { assertSessionFitsCookie } from '../utils/sessionBudget.js';
import { getAdminStationId, adminStationQuery, apiRequestOptions } from '../utils/stationContext.js';
import { handleApiFailure } from '../utils/controllerHelpers.js';
import logger from '../utils/logger.js';

const VALID_PRODUCTS = ['PMS', 'AGO'];
// Bound preview arrays stored in the signed session cookie (3,800 B budget, Rule 6 & Rule 7):
// 5 campaigns (~90 B each) + 5 vouchers (~35 B each) <= ~625 B JSON (~835 B base64), leaving
// ample headroom for 10+ drivers and station metadata while rendering a "+N more" indicator.
const MAX_SESSION_PREVIEW_CAMPAIGNS = 5;
const MAX_SESSION_PREVIEW_VOUCHERS = 5;
const MAX_SESSION_CAMPAIGN_NAME_LEN = 60;

function getSafeCard(card, lookupSessionId, stickerNumber, plateNumber) {
    if (card && card.fleet && card.vehicle && card.sticker) {
        return card;
    }
    return {
        session: { id: lookupSessionId || '' },
        sticker: {
            number: stickerNumber || '',
            formattedNumber: String(stickerNumber || '').padStart(3, '0'),
        },
        vehicle: {
            plateNumber: plateNumber || (card?.vehicle?.plateNumber) || 'COMMERCIAL',
            vehicleType: (card?.vehicle?.vehicleType) || 'commercial',
            make: (card?.vehicle?.make) || 'Commercial',
            colour: (card?.vehicle?.colour) || '',
            poolLevel: (card?.vehicle?.poolLevel) || 'vehicle',
            tankCapacityLitres: (card?.vehicle?.tankCapacityLitres) || null,
        },
        fleet: {
            companyName: (card?.fleet?.companyName) || 'Commercial Fleet',
            ownerPhone: (card?.fleet?.ownerPhone) || '',
        },
        drivers: card?.drivers || [],
        loyalty: card?.loyalty || { poolLevel: 'vehicle', openVouchers: [] },
    };
}

/**
 * The session is a signed cookie (cookie-session), which browsers silently drop
 * above ~4 KB (see utils/sessionBudget.js). Keep only the fields that
 * views/fill/fill-form.ejs and the receipt need, never whole API payloads
 * (nested tanks, timestamps, full fleet/vehicle rows). The receipt reads
 * drivers[].fullName/phone and the station data's attendants[].fullName.
 * Drivers are not capped: the PRD sets no maximum per vehicle, so an oversized
 * card is caught by assertSessionFitsCookie instead of being silently truncated.
 */
function toSessionCard(card) {
    if (!card) {
        return null;
    }
    const vehicle = card.vehicle || {};
    const fleet = card.fleet || {};
    const loyalty = card.loyalty || {};
    return {
        session: { id: card.session?.id || '' },
        sticker: {
            number: card.sticker?.number ?? '',
            formattedNumber: card.sticker?.formattedNumber || '',
        },
        vehicle: {
            plateNumber: vehicle.plateNumber || '',
            vehicleType: vehicle.vehicleType || '',
            make: vehicle.make || '',
            poolLevel: vehicle.poolLevel || '',
            defaultProduct: vehicle.defaultProduct || '',
            tankCapacityLitres: vehicle.tankCapacityLitres ?? null,
        },
        fleet: {
            companyName: fleet.companyName || '',
            ownerPhone: fleet.ownerPhone || '',
        },
        drivers: Array.isArray(card.drivers)
            ? card.drivers.map((d) => ({ id: d.id, fullName: d.fullName, phone: d.phone }))
            : [],
        loyalty: {
            poolLevel: loyalty.poolLevel || '',
            openVouchers: Array.isArray(loyalty.openVouchers)
                ? loyalty.openVouchers.slice(0, MAX_SESSION_PREVIEW_VOUCHERS).map((v) => ({
                    product: v.product || '',
                    litresOff: v.litresOff ?? null,
                }))
                : [],
            moreVouchersCount: Array.isArray(loyalty.openVouchers)
                ? Math.max(0, loyalty.openVouchers.length - MAX_SESSION_PREVIEW_VOUCHERS)
                : 0,
            activeCampaigns: Array.isArray(loyalty.activeCampaigns)
                ? loyalty.activeCampaigns.slice(0, MAX_SESSION_PREVIEW_CAMPAIGNS).map((c) => {
                    const rawName = String(c.name || '');
                    return {
                        name: rawName.length > MAX_SESSION_CAMPAIGN_NAME_LEN
                            ? `${rawName.slice(0, MAX_SESSION_CAMPAIGN_NAME_LEN - 1)}…`
                            : rawName,
                        rewardType: c.rewardType || '',
                        value: c.value ?? '',
                        product: c.product || '',
                    };
                })
                : [],
            moreCampaignsCount: Array.isArray(loyalty.activeCampaigns)
                ? Math.max(0, loyalty.activeCampaigns.length - MAX_SESSION_PREVIEW_CAMPAIGNS)
                : 0,
        },
    };
}

function toSessionStationData(prices, pumps, attendants) {
    return {
        prices,
        pumps: pumps.map((p) => ({ pumpNumber: p.pumpNumber, product: p.product })),
        attendants: attendants.map((a) => ({ id: a.id, fullName: a.fullName })),
    };
}

export function createFillController(apiClient = defaultApiClient) {
    return {
        /**
         * Step 1: Forecourt numeric keypad sticker lookup entry (PRD F4-AC1, Section 9)
         */
        showLookupKeypad(req, res) {
            const stickerNumber = req.query.sticker || '';
            const recentLookups = Array.isArray(req.session?.recentLookups) ? req.session.recentLookups : [];
            return res.render('fill/lookup', {
                title: 'Forecourt Sticker Lookup | Fuel Fleet Loyalty',
                stickerNumber,
                recentLookups,
            });
        },

        /**
         * Handle sticker keypad submission
         */
        handleLookupSubmit(req, res) {
            const { stickerNumber } = req.body;
            if (!stickerNumber || !String(stickerNumber).trim()) {
                return res.status(400).render('fill/lookup', {
                    title: 'Forecourt Sticker Lookup | Fuel Fleet Loyalty',
                    errorMessage: 'Please enter a sticker number using the forecourt keypad.',
                    stickerNumber: '',
                    recentLookups: req.session?.recentLookups || [],
                });
            }

            const cleanSticker = String(stickerNumber).trim().replace(/^#/, '');
            if (!/^\d{1,6}$/.test(cleanSticker)) {
                return res.status(400).render('fill/lookup', {
                    title: 'Forecourt Sticker Lookup | Fuel Fleet Loyalty',
                    errorMessage: 'Sticker number must be numeric digits only (1 to 6 digits, e.g. 023).',
                    stickerNumber,
                    recentLookups: req.session?.recentLookups || [],
                });
            }

            return res.redirect(`/lookup/${cleanSticker}`);
        },

        /**
         * Step 2: Show read-only identification card and fill logging form (PRD F4-AC1..F4-AC4, D11, D18, D22, D23)
         */
        async showFillForm(req, res) {
            const token = getSessionToken(req);
            const rawSticker = req.params.stickerNumber || req.query.sticker;

            if (!rawSticker) {
                return res.redirect('/lookup');
            }

            const cleanSticker = String(rawSticker).trim().replace(/^#/, '');
            if (!/^\d{1,6}$/.test(cleanSticker)) {
                return res.status(400).render('fill/lookup', {
                    title: 'Forecourt Sticker Lookup | Fuel Fleet Loyalty',
                    errorMessage: 'Invalid sticker number format.',
                    stickerNumber: rawSticker,
                    recentLookups: req.session?.recentLookups || [],
                });
            }

            // Admin in Network view must choose a station before logging a forecourt fill
            if (req.session?.user?.role === 'admin' && getAdminStationId(req) === null) {
                return res.status(400).render('fill/lookup', {
                    title: 'Forecourt Sticker Lookup | Fuel Fleet Loyalty',
                    errorMessage: 'Select a specific station in the header switcher before logging a fill.',
                    stickerNumber: cleanSticker,
                    recentLookups: req.session?.recentLookups || [],
                });
            }

            const scopeQuery = adminStationQuery(req);
            const reqOpts = apiRequestOptions(req);

            const unwrapStationRejection = (reason, prefix, fallbackMsg) => {
                if (reason?.statusCode === 401) {
                    return reason;
                }
                const wrapped = new Error(`${prefix}: ${reason?.message || fallbackMsg}`);
                wrapped.statusCode = reason?.statusCode || 503;
                return wrapped;
            };

            try {
                // 1. Fetch sticker details and create a LookupSession on the server (PRD F4-AC1, D18)
                const lookupRes = await apiClient.lookup.lookupSticker(token, cleanSticker, scopeQuery, reqOpts);
                const card = lookupRes?.data || lookupRes;

                // 2. Fetch active prices, pumps, and attendants in parallel (strictly no error masking)
                const [pricesRes, pumpsRes, attendantsRes] = await Promise.allSettled([
                    apiClient.station.getPrices(token, scopeQuery, reqOpts),
                    apiClient.station.getPumps(token, scopeQuery, reqOpts),
                    apiClient.station.getAttendants(token, scopeQuery, reqOpts),
                ]);

                if (pricesRes.status === 'rejected') {
                    throw unwrapStationRejection(pricesRes.reason, 'Station pricing service unavailable', 'Failed to retrieve active fuel prices');
                }
                if (pumpsRes.status === 'rejected') {
                    throw unwrapStationRejection(pumpsRes.reason, 'Forecourt pump service unavailable', 'Failed to retrieve forecourt pumps');
                }
                if (attendantsRes.status === 'rejected') {
                    throw unwrapStationRejection(attendantsRes.reason, 'Forecourt attendant service unavailable', 'Failed to retrieve active attendants');
                }

                const prices = {};
                const priceList = Array.isArray(pricesRes.value?.data)
                    ? pricesRes.value.data
                    : (Array.isArray(pricesRes.value) ? pricesRes.value : []);
                priceList.forEach((p) => {
                    if (p.product) prices[p.product] = Number(p.pricePerLitre) || 0;
                });

                const rawPumps = (pumpsRes.value?.data || pumpsRes.value) || [];
                const pumps = Array.isArray(rawPumps) ? rawPumps.filter((p) => p.isActive !== false) : [];

                const rawAttendants = (attendantsRes.value?.data || attendantsRes.value) || [];
                const attendants = Array.isArray(rawAttendants) ? rawAttendants.filter((a) => a.isActive !== false) : [];

                if (pumps.length === 0) {
                    return res.status(422).render('fill/lookup', {
                        title: 'Forecourt Sticker Lookup | Fuel Fleet Loyalty',
                        errorMessage: 'No active forecourt pumps configured for this station. Please notify station management.',
                        stickerNumber: cleanSticker,
                        recentLookups: req.session?.recentLookups || [],
                    });
                }

                if (attendants.length === 0) {
                    return res.status(422).render('fill/lookup', {
                        title: 'Forecourt Sticker Lookup | Fuel Fleet Loyalty',
                        errorMessage: 'No active pump attendants registered for this station. Please notify station management.',
                        stickerNumber: cleanSticker,
                        recentLookups: req.session?.recentLookups || [],
                    });
                }

                // Update recent lookups in session (PRD Section 9 convenience)
                const recents = Array.isArray(req.session?.recentLookups) ? req.session.recentLookups : [];
                if (!recents.includes(cleanSticker)) {
                    req.session.recentLookups = [cleanSticker, ...recents].slice(0, 5);
                }

                // Store a trimmed card for form re-rendering on validation error (see toSessionCard).
                // Check the size on a copy first: once assigned, cookie-session writes the cookie
                // even if we then fail, and the browser would drop it and log the user out.
                const sessionCard = toSessionCard(card);
                const sessionStationData = toSessionStationData(prices, pumps, attendants);
                assertSessionFitsCookie({
                    ...req.session,
                    currentLookupCard: sessionCard,
                    currentStationData: sessionStationData,
                });
                req.session.currentLookupCard = sessionCard;
                req.session.currentStationData = sessionStationData;

                return res.render('fill/fill-form', {
                    title: `Log Fill: #${card.sticker.formattedNumber || cleanSticker} | Fuel Fleet Loyalty`,
                    card,
                    prices,
                    pumps,
                    attendants,
                    formData: null,
                    user: req.session?.user || null,
                    lastAttendantByPump: req.session?.lastAttendantByPump || {},
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fill.showFillForm')) return undefined;
                if (err.sessionBytes) {
                    // Resolves the V15-BASE-01 deferred Minor: operators see oversized cards.
                    logger.warn('lookup: card too large for the session cookie', {
                        requestId: req.id, stickerNumber: cleanSticker, sessionBytes: err.sessionBytes,
                    });
                }
                const statusCode = err.statusCode || 404;
                return res.status(statusCode).render('fill/lookup', {
                    title: 'Forecourt Sticker Lookup | Fuel Fleet Loyalty',
                    errorMessage: err.message || `Active sticker #${cleanSticker} not found. Please verify the physical sticker number.`,
                    stickerNumber: cleanSticker,
                    recentLookups: req.session?.recentLookups || [],
                });
            }
        },

        /**
         * Step 3: Record fuel dispensation purchase (PRD F4-AC2..F4-AC9, D18, D22, D23)
         */
        async handleFillSubmit(req, res) {
            const token = getSessionToken(req);
            const {
                lookupSessionId,
                stickerNumber,
                plateNumber,
                plateConfirm,
                product,
                litres,
                pumpNumber,
                attendantId,
                driverId,
                overrideReason,
            } = req.body;

            const card = getSafeCard(req.session?.currentLookupCard, lookupSessionId, stickerNumber, plateNumber);
            const stationData = req.session?.currentStationData || { prices: {}, pumps: [], attendants: [] };

            // Validate session presence to prevent unhandled TypeError and ensure active forecourt context
            if (!lookupSessionId || !req.session?.currentLookupCard) {
                return res.status(400).render('fill/lookup', {
                    title: 'Forecourt Sticker Lookup | Fuel Fleet Loyalty',
                    errorMessage: 'Lookup session expired or invalid. Please look up the vehicle sticker again.',
                    stickerNumber: stickerNumber || '',
                    recentLookups: req.session?.recentLookups || [],
                });
            }

            if (!plateConfirm || !String(plateConfirm).trim()) {
                return res.status(400).render('fill/fill-form', {
                    title: `Log Fill: #${stickerNumber} | Fuel Fleet Loyalty`,
                    errorMessage: 'Plate confirmation (last 3 characters) is required to verify vehicle identity.',
                    card,
                    prices: stationData.prices,
                    pumps: stationData.pumps,
                    attendants: stationData.attendants,
                    formData: req.body,
                    user: req.session?.user || null,
                    lastAttendantByPump: req.session?.lastAttendantByPump || {},
                });
            }

            if (!product || !VALID_PRODUCTS.includes(product)) {
                return res.status(400).render('fill/fill-form', {
                    title: `Log Fill: #${stickerNumber} | Fuel Fleet Loyalty`,
                    errorMessage: `Invalid fuel product: ${product}. Allowed: ${VALID_PRODUCTS.join(', ')}`,
                    card,
                    prices: stationData.prices,
                    pumps: stationData.pumps,
                    attendants: stationData.attendants,
                    formData: req.body,
                    user: req.session?.user || null,
                    lastAttendantByPump: req.session?.lastAttendantByPump || {},
                });
            }

            const parsedLitres = Number(litres);
            if (!litres || isNaN(parsedLitres) || parsedLitres <= 0) {
                return res.status(400).render('fill/fill-form', {
                    title: `Log Fill: #${stickerNumber} | Fuel Fleet Loyalty`,
                    errorMessage: 'Litres dispensed must be a valid number greater than 0.',
                    card,
                    prices: stationData.prices,
                    pumps: stationData.pumps,
                    attendants: stationData.attendants,
                    formData: req.body,
                    user: req.session?.user || null,
                    lastAttendantByPump: req.session?.lastAttendantByPump || {},
                });
            }

            if (!pumpNumber || isNaN(Number(pumpNumber)) || Number(pumpNumber) <= 0) {
                return res.status(400).render('fill/fill-form', {
                    title: `Log Fill: #${stickerNumber} | Fuel Fleet Loyalty`,
                    errorMessage: 'Please select a valid forecourt pump number.',
                    card,
                    prices: stationData.prices,
                    pumps: stationData.pumps,
                    attendants: stationData.attendants,
                    formData: req.body,
                    user: req.session?.user || null,
                    lastAttendantByPump: req.session?.lastAttendantByPump || {},
                });
            }

            if (!attendantId || isNaN(Number(attendantId)) || Number(attendantId) <= 0) {
                return res.status(400).render('fill/fill-form', {
                    title: `Log Fill: #${stickerNumber} | Fuel Fleet Loyalty`,
                    errorMessage: 'Please select the forecourt pump attendant who dispensed the fuel.',
                    card,
                    prices: stationData.prices,
                    pumps: stationData.pumps,
                    attendants: stationData.attendants,
                    formData: req.body,
                    user: req.session?.user || null,
                    lastAttendantByPump: req.session?.lastAttendantByPump || {},
                });
            }

            const clientUuid = crypto.randomUUID();

            // ADR-006 / DEV-4 / Q8: the server owns every discount decision. Never send
            // applyVoucher, campaignId, or discount fields from the web app.
            try {
                const apiRes = await apiClient.purchases.createPurchase(
                    token,
                    {
                        lookupSessionId,
                        plateConfirm: String(plateConfirm).trim().toUpperCase(),
                        product,
                        litres: parsedLitres,
                        pumpNumber: Number(pumpNumber),
                        attendantId: Number(attendantId),
                        driverId: driverId ? Number(driverId) : null,
                        overrideReason: overrideReason ? String(overrideReason).trim() : null,
                        clientUuid,
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                const data = apiRes?.data || apiRes;

                // Resolve names for receipt display
                const attendantObj = stationData.attendants.find((a) => Number(a.id) === Number(attendantId));
                const driverObj = card?.drivers?.find((d) => Number(d.id) === Number(driverId));

                // Remember attendant per pump (PRD Section 9 convenience)
                req.session.lastAttendantByPump = req.session.lastAttendantByPump || {};
                req.session.lastAttendantByPump[pumpNumber] = Number(attendantId);

                req.session.lastReceipt = {
                    purchaseId: data.purchaseId,
                    plateNumber: plateNumber || card?.vehicle?.plateNumber,
                    stickerNumber: stickerNumber || card?.sticker?.number,
                    product,
                    litres: data.litres || parsedLitres,
                    discountLitres: data.discountLitres || 0,
                    paidLitres: data.paidLitres || parsedLitres,
                    unitPrice: data.unitPrice,
                    grossAmount: data.grossAmount,
                    discountAmount: data.discountAmount || 0,
                    discountType: data.discountType || (data.voucherRedeemed ? 'voucher' : 'none'),
                    campaignId: data.campaignId || null,
                    netAmount: data.netAmount,
                    pumpNumber,
                    attendantName: attendantObj?.fullName || `Attendant #${attendantId}`,
                    driverName: driverObj?.fullName || null,
                    driverPhone: driverObj?.phone || null,
                    lookupDurationMs: data.lookupDurationMs || 0,
                    progress: data.progress || null,
                    voucherIssued: data.voucherIssued || null,
                    voucherRedeemed: data.voucherRedeemed || null,
                };

                // Clean temporary lookup session data
                delete req.session.currentLookupCard;
                delete req.session.currentStationData;

                return res.redirect('/fill/success');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'fill.handleFillSubmit')) return undefined;
                const statusCode = err.statusCode || 422;
                return res.status(statusCode).render('fill/fill-form', {
                    title: `Log Fill: #${stickerNumber} | Fuel Fleet Loyalty`,
                    errorMessage: err.message || 'Failed to record fuel fill. Please verify inputs.',
                    card,
                    prices: stationData.prices,
                    pumps: stationData.pumps,
                    attendants: stationData.attendants,
                    formData: req.body,
                    user: req.session?.user || null,
                    lastAttendantByPump: req.session?.lastAttendantByPump || {},
                });
            }
        },

        /**
         * Receipt Confirmation Screen (PRD F4-AC2..F4-AC4, Section 9)
         */
        showFillSuccess(req, res) {
            const receipt = req.session?.lastReceipt;
            if (!receipt) {
                return res.redirect('/lookup');
            }

            return res.render('fill/success', {
                title: 'Fill Logged Successfully | Fuel Fleet Loyalty',
                receipt,
            });
        },
    };
}

export const defaultFillController = createFillController();
export default defaultFillController;
