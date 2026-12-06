import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import {
    parsePositiveIntId,
    getAdminStationId,
    adminStationQuery,
    apiRequestOptions,
    formatStationsList,
    isAdminInNetworkView,
} from '../utils/stationContext.js';
import { getTodayLagosDate, isValidDateString, toLagosDateInputValue } from '../utils/dates.js';
import { handleApiFailure } from '../utils/controllerHelpers.js';
import { isAdminOrAbove } from '../utils/roles.js';

function isValidPositiveIntId(rawId) {
    return parsePositiveIntId(rawId) !== null;
}

export function createManagerController(apiClient = defaultApiClient) {
    return {
        /**
         * Manager Daily Meter Close Sheet (PRD F13-AC1..AC4, D15)
         * GET /readings/daily?date=YYYY-MM-DD
         */
        async showDailyReadings(req, res) {
            const token = getSessionToken(req);
            const date = isValidDateString(req.query.date) ? req.query.date.trim() : getTodayLagosDate();
            const isAdmin = isAdminOrAbove(req.session?.user?.role);

            // Clear any stashed validation formReadings on every GET /readings/daily entry so
            // cookie-session budget is never leaked when readings are disabled or in Network view.
            const formReadings = req.session?.formReadings || null;
            if (req.session?.formReadings) {
                delete req.session.formReadings;
            }

            // Admin in Network view must choose a station before entering daily readings
            if (isAdmin && getAdminStationId(req) === null) {
                return res.render('readings/daily', {
                    title: `Daily Forecourt Readings (${date}) | Fuel Fleet Loyalty`,
                    date,
                    pumps: [],
                    tanks: [],
                    notes: [],
                    enteredNote: '',
                    enteredNoteCategory: 'general',
                    todayStr: getTodayLagosDate(),
                    user: req.session?.user || null,
                    readingsDisabled: false,
                    networkSelectStationRequired: true,
                });
            }

            // PRD F13-AC0 / D15: if readingsEnabled is explicitly false, hide the readings form
            if (res.locals.readingsEnabled === false) {
                return res.render('readings/daily', {
                    title: `Daily Forecourt Readings (${date}) | Fuel Fleet Loyalty`,
                    date,
                    pumps: [],
                    tanks: [],
                    notes: [],
                    enteredNote: '',
                    enteredNoteCategory: 'general',
                    todayStr: getTodayLagosDate(),
                    user: req.session?.user || null,
                    readingsDisabled: true,
                    networkSelectStationRequired: false,
                });
            }

            try {
                const apiRes = await apiClient.readings.getDaily(
                    token,
                    adminStationQuery(req, { date }),
                    apiRequestOptions(req),
                );
                const data = apiRes?.data || apiRes || {};

                const rawPumps = Array.isArray(data.pumps) ? data.pumps : [];
                const rawTanks = Array.isArray(data.tanks) ? data.tanks : [];

                // Merge previously entered values on validation failure
                const pumps = rawPumps.map((p) => {
                    const entered = formReadings?.pumps?.[p.pumpId];
                    if (entered) {
                        return {
                            ...p,
                            closingMeter: entered.closingMeter !== undefined && entered.closingMeter !== '' ? entered.closingMeter : p.closingMeter,
                            isMeterReset: entered.isMeterReset === 'true' || entered.isMeterReset === true || entered.isMeterReset === 'on',
                            resetReason: entered.resetReason !== undefined ? entered.resetReason : p.resetReason,
                        };
                    }
                    return p;
                });

                const tanks = rawTanks.map((t) => {
                    const tId = t.id || t.tankId;
                    const entered = formReadings?.tanks?.[tId];
                    if (entered) {
                        return {
                            ...t,
                            openingDipLitres: entered.openingDipLitres !== undefined && entered.openingDipLitres !== '' ? entered.openingDipLitres : t.openingDipLitres,
                            closingDipLitres: entered.closingDipLitres !== undefined && entered.closingDipLitres !== '' ? entered.closingDipLitres : t.closingDipLitres,
                            deliveredLitres: entered.deliveredLitres !== undefined && entered.deliveredLitres !== '' ? entered.deliveredLitres : t.deliveredLitres,
                        };
                    }
                    return t;
                });

                const enteredNote = formReadings?.note !== undefined ? formReadings.note : '';
                const enteredNoteCategory = formReadings?.noteCategory || 'general';

                return res.render('readings/daily', {
                    title: `Daily Forecourt Readings (${date}) | Fuel Fleet Loyalty`,
                    date,
                    pumps,
                    tanks,
                    notes: Array.isArray(data.notes) ? data.notes : [],
                    enteredNote,
                    enteredNoteCategory,
                    todayStr: getTodayLagosDate(),
                    user: req.session?.user || null,
                    readingsDisabled: false,
                    networkSelectStationRequired: false,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'manager.showDailyReadings')) return undefined;
                const statusCode = err.statusCode || 500;
                const isDisabled = statusCode === 422 && /readings/i.test(err.message || '');
                return res.status(isDisabled ? 200 : statusCode).render('readings/daily', {
                    title: `Daily Forecourt Readings (${date}) | Fuel Fleet Loyalty`,
                    date,
                    pumps: [],
                    tanks: [],
                    notes: [],
                    enteredNote: '',
                    enteredNoteCategory: 'general',
                    todayStr: getTodayLagosDate(),
                    user: req.session?.user || null,
                    readingsDisabled: isDisabled,
                    networkSelectStationRequired: false,
                    errorMessage: isDisabled ? null : (err.message || 'Failed to retrieve forecourt readings sheet.'),
                });
            }
        },

        /**
         * Handle Daily Meter Close Submission (PRD F13-AC1..AC4, D15)
         * POST /readings/daily
         */
        async handleRecordDailyReadings(req, res) {
            const token = getSessionToken(req);
            const { date, pumps = {}, tanks = {}, note = '', noteCategory = 'general' } = req.body;

            const readingDate = isValidDateString(date) ? date.trim() : getTodayLagosDate();
            const isAdmin = isAdminOrAbove(req.session?.user?.role);

            // Enforce the same Network-view and readings-off guards on POST (PRD F13-AC0, Rule 4 & 6)
            // without saving req.body to req.session.formReadings.
            if (isAdmin && getAdminStationId(req) === null) {
                req.session.flashError = 'Select a specific station in the header switcher before recording daily readings.';
                return res.redirect(`/readings/daily?date=${readingDate}`);
            }
            if (res.locals.readingsEnabled === false) {
                req.session.flashError = 'Daily meter readings are turned off for this station.';
                return res.redirect(`/readings/daily?date=${readingDate}`);
            }

            // Transform pump readings from form key-value map
            const pumpReadings = [];
            const pumpErrors = [];

            if (pumps && typeof pumps === 'object') {
                for (const [pumpIdStr, pData] of Object.entries(pumps)) {
                    const pumpId = Number(pumpIdStr);
                    if (!pumpId || isNaN(pumpId)) continue;

                    const closingMeterStr = String(pData.closingMeter || '').trim();
                    if (!closingMeterStr) continue; // Skip unentered pumps

                    const closingMeter = Number(closingMeterStr);
                    const openingMeter = pData.openingMeter !== undefined ? Number(pData.openingMeter) : 0;
                    const isMeterReset = pData.isMeterReset === 'true' || pData.isMeterReset === true || pData.isMeterReset === 'on';
                    const resetReason = pData.resetReason ? String(pData.resetReason).trim() : null;

                    if (isNaN(closingMeter) || closingMeter < 0) {
                        pumpErrors.push(`Pump #${pumpId}: Closing meter reading must be a valid positive number.`);
                        continue;
                    }

                    // Enforce meter reset reason boundary contract (PRD F13-AC2)
                    if (isMeterReset && !resetReason) {
                        pumpErrors.push(`Pump #${pumpId}: An explanation reason is required when recording a meter reset.`);
                        continue;
                    }

                    if (!isMeterReset && closingMeter < openingMeter) {
                        pumpErrors.push(`Pump #${pumpId}: Closing meter (${closingMeter}) cannot be less than opening meter (${openingMeter}) without checking Meter Reset.`);
                        continue;
                    }

                    pumpReadings.push({
                        pumpId,
                        closingMeter,
                        openingMeter,
                        isMeterReset,
                        resetReason,
                    });
                }
            }

            // Transform optional tank readings with boundary validation
            const tankReadings = [];
            if (tanks && typeof tanks === 'object') {
                for (const [tankIdStr, tData] of Object.entries(tanks)) {
                    const tankId = Number(tankIdStr);
                    if (!tankId || isNaN(tankId)) continue;

                    let openingDip = null;
                    if (tData.openingDipLitres !== undefined && String(tData.openingDipLitres).trim() !== '') {
                        openingDip = Number(tData.openingDipLitres);
                        if (isNaN(openingDip) || openingDip < 0) {
                            pumpErrors.push(`Tank #${tankId}: Opening dip must be a valid non-negative number.`);
                        }
                    }

                    let closingDip = null;
                    if (tData.closingDipLitres !== undefined && String(tData.closingDipLitres).trim() !== '') {
                        closingDip = Number(tData.closingDipLitres);
                        if (isNaN(closingDip) || closingDip < 0) {
                            pumpErrors.push(`Tank #${tankId}: Closing dip must be a valid non-negative number.`);
                        }
                    }

                    let delivered = 0;
                    if (tData.deliveredLitres !== undefined && String(tData.deliveredLitres).trim() !== '') {
                        delivered = Number(tData.deliveredLitres);
                        if (isNaN(delivered) || delivered < 0) {
                            pumpErrors.push(`Tank #${tankId}: Delivered litres must be a valid non-negative number.`);
                        }
                    }

                    if (openingDip !== null || closingDip !== null || delivered > 0) {
                        tankReadings.push({
                            tankId,
                            openingDipLitres: openingDip,
                            closingDipLitres: closingDip,
                            deliveredLitres: delivered,
                        });
                    }
                }
            }

            if (pumpErrors.length > 0) {
                req.session.formReadings = req.body;
                req.session.flashError = pumpErrors.join(' ');
                return res.redirect(`/readings/daily?date=${readingDate}`);
            }

            const cleanNote = note && String(note).trim() ? String(note).trim() : null;

            const payload = {
                date: readingDate,
                pumpReadings,
                tankReadings,
                note: cleanNote,
                notes: cleanNote ? [{ note: cleanNote, category: noteCategory }] : [],
            };

            try {
                const apiRes = await apiClient.readings.recordDaily(
                    token,
                    payload,
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                const flagCount = apiRes?.reconciliation?.flagCount || apiRes?.summary?.flagsRaised || 0;

                let successMsg = `Daily forecourt meter close recorded for ${readingDate}.`;
                if (flagCount > 0) {
                    successMsg += ` Warning: ${flagCount} reconciliation flag(s) raised — inspect Today summary.`;
                }

                req.session.flashSuccess = successMsg;
                return res.redirect(`/today?date=${readingDate}`);
            } catch (err) {
                if (handleApiFailure(req, res, err, 'manager.handleRecordDailyReadings')) return undefined;
                req.session.formReadings = req.body;
                req.session.flashError = err.message || 'Failed to record daily readings.';
                return res.redirect(`/readings/daily?date=${readingDate}`);
            }
        },

        /**
         * Today Summary Screen (PRD F10-AC1..AC4, F10-AC1b, F13-AC0, F17-AC1)
         * GET /today?date=YYYY-MM-DD
         */
        async showTodaySummary(req, res) {
            const token = getSessionToken(req);
            const date = isValidDateString(req.query.date) ? req.query.date.trim() : getTodayLagosDate();
            const isAdmin = isAdminOrAbove(req.session?.user?.role);

            try {
                const apiRes = await apiClient.reports.getDailySummary(
                    token,
                    adminStationQuery(req, { date }),
                    apiRequestOptions(req),
                );
                const rawSummary = apiRes?.data || apiRes || {};
                const summary = { ...rawSummary };

                // Defend confidential dealer margins/costs and network breakdown: strictly admin only (PRD F5-AC2, F10-AC3)
                if (!isAdmin) {
                    delete summary.netLoyaltyMargin;
                    delete summary.voucherCostAtCostPrice;
                    delete summary.discountCostAtCostPrice;
                    delete summary.byStation;
                    delete summary.isNetwork;
                }

                return res.render('manager/today', {
                    title: `Daily Forecourt Summary (${date}) | Fuel Fleet Loyalty`,
                    date,
                    summary,
                    isAdmin,
                    todayStr: getTodayLagosDate(),
                    user: req.session?.user || null,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'manager.showTodaySummary')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('manager/today', {
                    title: `Daily Forecourt Summary (${date}) | Fuel Fleet Loyalty`,
                    date,
                    summary: {
                        date,
                        fleetLitres: { PMS: 0, AGO: 0, total: 0 },
                        fillsCount: 0,
                        fleetsOnboardedCount: 0,
                        overridesCount: 0,
                        offlinePendingReviewCount: 0,
                        vouchers: { issued: { count: 0, litres: 0 }, redeemed: { count: 0, litres: 0 }, expired: { count: 0 } },
                        pumpThroughput: { PMS: null, AGO: null },
                        loyaltySharePct: { PMS: null, AGO: null },
                        reconciliationFlags: [],
                    },
                    isAdmin,
                    todayStr: getTodayLagosDate(),
                    user: req.session?.user || null,
                    errorMessage: err.message || 'Failed to retrieve daily summary.',
                });
            }
        },

        /**
         * Volume Watch Outreach Dashboard (PRD F14-AC1..AC5, D16)
         * GET /volume-watch
         */
        async showVolumeWatch(req, res) {
            const token = getSessionToken(req);
            const { filter = 'uncontacted' } = req.query;

            try {
                const apiRes = await apiClient.reports.getVolumeWatch(
                    token,
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                const data = apiRes?.data || apiRes || {};

                const allRows = Array.isArray(data.rows) ? data.rows : [];
                const filteredRows = filter === 'uncontacted'
                    ? allRows.filter((r) => r.needsContact)
                    : allRows;

                return res.render('manager/volume-watch', {
                    title: 'Volume Watch Proactive Outreach | Fuel Fleet Loyalty',
                    asOfDate: data.asOfDate || getTodayLagosDate(),
                    totalNeedingAttention: data.totalNeedingAttention || allRows.length,
                    uncontacted48hCount: data.uncontacted48hCount || 0,
                    rows: filteredRows,
                    currentFilter: filter,
                    user: req.session?.user || null,
                    formatStationsList,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'manager.showVolumeWatch')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('manager/volume-watch', {
                    title: 'Volume Watch Proactive Outreach | Fuel Fleet Loyalty',
                    asOfDate: getTodayLagosDate(),
                    totalNeedingAttention: 0,
                    uncontacted48hCount: 0,
                    rows: [],
                    currentFilter: filter,
                    user: req.session?.user || null,
                    formatStationsList,
                    errorMessage: err.message || 'Failed to retrieve Volume Watch accounts.',
                });
            }
        },

        /**
         * Log Proactive Fleet Outreach Contact (PRD F14-AC4)
         * POST /volume-watch/contact
         */
        async handleLogFleetContact(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = 'Select a specific station in the header switcher before logging an outreach contact.';
                return res.redirect('/volume-watch');
            }
            const token = getSessionToken(req);
            const rawFleetId = req.body?.fleetAccountId;

            if (!isValidPositiveIntId(rawFleetId)) {
                return res.status(404).render('error', {
                    title: 'Fleet Account Not Found',
                    message: 'Fleet account ID must be a positive integer.',
                    statusCode: 404,
                });
            }
            const fleetAccountId = Number(rawFleetId);

            const {
                type = 'call',
                trigger = 'other',
                outcome,
                note,
                followUpAt,
            } = req.body;

            const cleanNote = note ? String(note).trim() : '';
            if (!cleanNote) {
                req.session.flashError = 'Contact notes and discussion details are required.';
                return res.redirect('/volume-watch');
            }

            const validTypes = ['call', 'visit', 'meeting', 'note', 'sms', 'other'];
            const normType = validTypes.includes(type.toLowerCase()) ? type.toLowerCase() : 'call';

            const payload = {
                type: normType,
                trigger: ['volume_drop', 'no_fill', 'other'].includes(trigger) ? trigger : 'other',
                outcome: outcome ? String(outcome).trim() : null,
                note: cleanNote,
                followUpAt: isValidDateString(followUpAt) ? followUpAt.trim() : null,
            };

            try {
                await apiClient.fleets.logContact(
                    token,
                    fleetAccountId,
                    payload,
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                req.session.flashSuccess = `Proactive outreach (${normType.toUpperCase()}) logged successfully.`;
                return res.redirect('/volume-watch');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'manager.handleLogFleetContact')) return undefined;
                if (err.statusCode === 404) {
                    return res.status(404).render('error', {
                        title: 'Fleet Account Not Found',
                        message: err.message || `Fleet account #${fleetAccountId} could not be found.`,
                        statusCode: 404,
                    });
                }
                req.session.flashError = err.message || 'Failed to log fleet contact.';
                return res.redirect('/volume-watch');
            }
        },

        /**
         * Offline & Flagged Purchases Review Queue (PRD F15-AC4)
         * GET /review-queue
         */
        async showReviewQueue(req, res) {
            const token = getSessionToken(req);

            try {
                const apiRes = await apiClient.purchases.getReviewQueue(
                    token,
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                const purchasesList = Array.isArray(apiRes?.data)
                    ? apiRes.data
                    : (Array.isArray(apiRes) ? apiRes : []);

                return res.render('manager/review-queue', {
                    title: 'Offline & Flagged Review Queue | Fuel Fleet Loyalty',
                    purchases: purchasesList,
                    totalCount: apiRes?.total || purchasesList.length,
                    user: req.session?.user || null,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'manager.showReviewQueue')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('manager/review-queue', {
                    title: 'Offline & Flagged Review Queue | Fuel Fleet Loyalty',
                    purchases: [],
                    totalCount: 0,
                    user: req.session?.user || null,
                    errorMessage: err.message || 'Failed to retrieve purchases review queue.',
                });
            }
        },

        /**
         * Approve or Reject Pending Purchase (PRD F15-AC4)
         * POST /review-queue/:id
         */
        async handleReviewPurchase(req, res) {
            const token = getSessionToken(req);
            const rawId = req.params.id;

            if (!isValidPositiveIntId(rawId)) {
                return res.status(404).render('error', {
                    title: 'Purchase Not Found',
                    message: 'Purchase ID must be a positive integer.',
                    statusCode: 404,
                });
            }
            const purchaseId = Number(rawId);
            const { decision, reason } = req.body;

            const normDecision = String(decision || '').trim().toLowerCase();
            if (!['approve', 'reject'].includes(normDecision)) {
                req.session.flashError = 'Invalid decision. Must be approve or reject.';
                return res.redirect('/review-queue');
            }

            const cleanReason = reason ? String(reason).trim() : '';
            if (normDecision === 'reject' && !cleanReason) {
                req.session.flashError = 'A reason is required when rejecting a purchase.';
                return res.redirect('/review-queue');
            }

            try {
                await apiClient.purchases.reviewPurchase(
                    token,
                    purchaseId,
                    {
                        decision: normDecision,
                        reason: cleanReason || 'Manager review completed.',
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Purchase #${purchaseId} ${normDecision === 'approve' ? 'approved ✓' : 'rejected ✗'}.`;
                return res.redirect('/review-queue');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'manager.handleReviewPurchase')) return undefined;
                if (err.statusCode === 404) {
                    return res.status(404).render('error', {
                        title: 'Purchase Not Found',
                        message: err.message || `Purchase #${purchaseId} could not be found.`,
                        statusCode: 404,
                    });
                }
                req.session.flashError = err.message || 'Failed to process purchase review.';
                return res.redirect('/review-queue');
            }
        },

        /**
         * Volume vs Baseline Comparison Report (PRD F13-AC7)
         * GET /reports/volume-vs-baseline?from=YYYY-MM-DD&to=YYYY-MM-DD
         */
        async showVolumeVsBaseline(req, res) {
            const token = getSessionToken(req);
            const isAdmin = isAdminOrAbove(req.session?.user?.role);

            // Defaults: last 8 weeks to today in Africa/Lagos (PRD Section 11)
            const todayStr = getTodayLagosDate();
            const eightWeeksAgo = new Date(Date.now() - 56 * 24 * 60 * 60 * 1000);

            const from = isValidDateString(req.query.from) ? req.query.from.trim() : toLagosDateInputValue(eightWeeksAgo);
            const to = isValidDateString(req.query.to) ? req.query.to.trim() : todayStr;

            try {
                const apiRes = await apiClient.reports.getVolumeVsBaseline(
                    token,
                    adminStationQuery(req, { from, to }),
                    apiRequestOptions(req),
                );
                const rawReport = apiRes?.data || apiRes || {};
                const report = { ...rawReport };

                // Defense-in-depth: Net loyalty margin is confidential and strictly Admin-only (PRD F5-AC2, F10-AC3, F13-AC7)
                if (!isAdmin) {
                    delete report.netLoyaltyMargin;
                }

                return res.render('reports/volume-vs-baseline', {
                    title: 'Volume vs Baseline Pilot Performance | Fuel Fleet Loyalty',
                    report,
                    from,
                    to,
                    isAdmin,
                    todayStr: getTodayLagosDate(),
                    user: req.session?.user || null,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'manager.showVolumeVsBaseline')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('reports/volume-vs-baseline', {
                    title: 'Volume vs Baseline Pilot Performance | Fuel Fleet Loyalty',
                    report: {
                        from,
                        to,
                        baselineWeeklyAverage: { PMS: 0, AGO: 0 },
                        weeks: [],
                    },
                    from,
                    to,
                    isAdmin,
                    todayStr: getTodayLagosDate(),
                    user: req.session?.user || null,
                    errorMessage: err.message || 'Failed to retrieve volume vs baseline report.',
                });
            }
        },
    };
}

export const defaultManagerController = createManagerController();
export default defaultManagerController;
