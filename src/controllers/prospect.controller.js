import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import {
    parsePositiveIntId,
    adminStationQuery,
    apiRequestOptions,
    isAdminInNetworkView,
} from '../utils/stationContext.js';
import { getTodayLagosDate } from '../utils/dates.js';
import { handleApiFailure } from '../utils/controllerHelpers.js';

export const VALID_STAGES = ['New', 'Contacted', 'Interested', 'Onboarded', 'Lost'];
export const VALID_INDUSTRY_SEGMENTS = ['logistics', 'haulage', 'passenger_transport', 'construction', 'agriculture', 'other'];
export const VALID_ACTIVITY_TYPES = ['call', 'visit', 'sms', 'meeting', 'note', 'stage_change', 'other'];
export const VALID_PRODUCTS = ['PMS', 'AGO'];

const NETWORK_PROSPECT_MSG = 'Select a specific station in the header switcher before viewing or managing station prospects.';

/**
 * Normalizes stage string to TitleCase for standard display (e.g. 'new' -> 'New').
 * PRD F9-AC2 / F9-AC4
 */
export function normalizeStage(s) {
    if (!s) return 'New';
    const str = String(s).trim().toLowerCase();
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function isValidPositiveIntId(rawId) {
    return parsePositiveIntId(rawId) !== null;
}

function normalizeDateOnly(dateStr) {
    if (!dateStr || typeof dateStr !== 'string') return null;
    const trimmed = dateStr.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return trimmed;
    }
    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) {
        return d.toISOString().split('T')[0];
    }
    return null;
}

export function createProspectController(apiClient = defaultApiClient) {
    return {
        /**
         * Prospects Pipeline Directory & Board (PRD F9-AC4, Section 9)
         */
        async listProspects(req, res) {
            const token = getSessionToken(req);
            const {
                stage = 'all',
                dueFollowUpsOnly = 'false',
                search = '',
            } = req.query;

            const isDueOnly = dueFollowUpsOnly === 'true' || dueFollowUpsOnly === true || dueFollowUpsOnly === '1';

            if (isAdminInNetworkView(req)) {
                return res.render('prospects/index', {
                    title: 'Target Prospects Pipeline | Fuel Fleet Loyalty',
                    prospects: [],
                    selectedStage: stage,
                    dueFollowUpsOnly: isDueOnly,
                    search,
                    stageCounts: { all: 0, New: 0, Contacted: 0, Interested: 0, Onboarded: 0, Lost: 0, dueFollowUps: 0 },
                    todayStr: getTodayLagosDate(),
                    networkSelectStationRequired: true,
                    user: req.session?.user || null,
                });
            }

            try {
                const apiRes = await apiClient.prospects.list(
                    token,
                    adminStationQuery(req, {
                        stage: stage === 'all' ? null : stage.toLowerCase(),
                        dueFollowUpsOnly: isDueOnly,
                        search: search.trim() || null,
                    }),
                    apiRequestOptions(req),
                );

                const rawList = Array.isArray(apiRes?.data)
                    ? apiRes.data
                    : (Array.isArray(apiRes) ? apiRes : []);

                // Compute counts by stage for tab badges with defensive stage normalization
                const stageCounts = {
                    all: rawList.length,
                    New: 0,
                    Contacted: 0,
                    Interested: 0,
                    Onboarded: 0,
                    Lost: 0,
                    dueFollowUps: 0,
                };

                const todayStr = getTodayLagosDate();

                const prospectsList = rawList.map((p) => {
                    const normStage = normalizeStage(p.stage);
                    if (stageCounts[normStage] !== undefined) {
                        stageCounts[normStage]++;
                    }
                    const stageLower = normStage.toLowerCase();
                    if (p.nextFollowUpAt && p.nextFollowUpAt.split('T')[0] <= todayStr && stageLower !== 'onboarded' && stageLower !== 'lost') {
                        stageCounts.dueFollowUps++;
                    }
                    return {
                        ...p,
                        stage: normStage,
                    };
                });

                return res.render('prospects/index', {
                    title: 'Target Prospects Pipeline | Fuel Fleet Loyalty',
                    prospects: prospectsList,
                    selectedStage: stage,
                    dueFollowUpsOnly: isDueOnly,
                    search,
                    stageCounts,
                    todayStr,
                    user: req.session?.user || null,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'prospect.listProspects')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('prospects/index', {
                    title: 'Target Prospects Pipeline | Fuel Fleet Loyalty',
                    prospects: [],
                    selectedStage: stage,
                    dueFollowUpsOnly: isDueOnly,
                    search,
                    stageCounts: { all: 0, New: 0, Contacted: 0, Interested: 0, Onboarded: 0, Lost: 0, dueFollowUps: 0 },
                    todayStr: getTodayLagosDate(),
                    errorMessage: err.message || 'Failed to retrieve prospects pipeline.',
                    user: req.session?.user || null,
                });
            }
        },

        /**
         * Show Register Prospect Form (PRD F9-AC1)
         */
        showCreateForm(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_PROSPECT_MSG;
                return res.redirect('/prospects');
            }
            return res.render('prospects/new', {
                title: 'Register New Prospect | Fuel Fleet Loyalty',
                formData: {},
                errorMessage: null,
                user: req.session?.user || null,
            });
        },

        /**
         * Handle Create Prospect Form Submission (PRD F9-AC1, F9-AC2)
         */
        async handleCreateProspect(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_PROSPECT_MSG;
                return res.redirect('/prospects');
            }
            const token = getSessionToken(req);
            const {
                companyName,
                contactName,
                phone,
                fleetSize,
                estMonthlyLitres,
                products,
                industrySegment,
                corridor,
                nextFollowUpAt,
            } = req.body;

            // Form Validation
            if (!companyName || !companyName.trim()) {
                return res.status(400).render('prospects/new', {
                    title: 'Register New Prospect | Fuel Fleet Loyalty',
                    errorMessage: 'Company or commercial fleet name is required.',
                    formData: req.body,
                    user: req.session?.user || null,
                });
            }

            if (!contactName || !contactName.trim()) {
                return res.status(400).render('prospects/new', {
                    title: 'Register New Prospect | Fuel Fleet Loyalty',
                    errorMessage: 'Contact person or fleet manager name is required.',
                    formData: req.body,
                    user: req.session?.user || null,
                });
            }

            if (!phone || !phone.trim()) {
                return res.status(400).render('prospects/new', {
                    title: 'Register New Prospect | Fuel Fleet Loyalty',
                    errorMessage: 'Valid contact phone number is required.',
                    formData: req.body,
                    user: req.session?.user || null,
                });
            }

            const parsedFleetSize = Number(fleetSize);
            if (fleetSize && (isNaN(parsedFleetSize) || parsedFleetSize <= 0)) {
                return res.status(400).render('prospects/new', {
                    title: 'Register New Prospect | Fuel Fleet Loyalty',
                    errorMessage: 'Fleet size must be a positive number.',
                    formData: req.body,
                    user: req.session?.user || null,
                });
            }

            const parsedProducts = Array.isArray(products)
                ? products.filter((p) => VALID_PRODUCTS.includes(p))
                : (typeof products === 'string' && VALID_PRODUCTS.includes(products) ? [products] : ['AGO', 'PMS']);

            const payload = {
                companyName: companyName.trim(),
                contactName: contactName.trim(),
                phone: phone.trim(),
                fleetSize: parsedFleetSize > 0 ? parsedFleetSize : 1,
                estMonthlyLitres: estMonthlyLitres ? Number(estMonthlyLitres) : null,
                products: parsedProducts,
                industrySegment: VALID_INDUSTRY_SEGMENTS.includes(industrySegment) ? industrySegment : 'other',
                corridor: corridor ? corridor.trim() : null,
                nextFollowUpAt: normalizeDateOnly(nextFollowUpAt),
            };

            try {
                const apiRes = await apiClient.prospects.create(
                    token,
                    payload,
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                const prospect = apiRes?.data || apiRes;

                req.session.flashSuccess = `Prospect "${payload.companyName}" registered in acquisition pipeline.`;
                return res.redirect(`/prospects/${prospect.id}`);
            } catch (err) {
                if (handleApiFailure(req, res, err, 'prospect.handleCreateProspect')) return undefined;
                const statusCode = err.statusCode || 400;
                return res.status(statusCode).render('prospects/new', {
                    title: 'Register New Prospect | Fuel Fleet Loyalty',
                    errorMessage: err.message || 'Failed to register prospect.',
                    formData: req.body,
                    user: req.session?.user || null,
                });
            }
        },

        /**
         * Prospect Detail & Activity Log (PRD F9-AC3, Section 9)
         */
        async showProspectDetail(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_PROSPECT_MSG;
                return res.redirect('/prospects');
            }
            const token = getSessionToken(req);
            const rawId = req.params.id;

            if (!isValidPositiveIntId(rawId)) {
                return res.status(404).render('error', {
                    title: 'Prospect Not Found',
                    message: 'Invalid prospect identifier.',
                    statusCode: 404,
                });
            }
            const prospectId = Number(rawId);

            try {
                const apiRes = await apiClient.prospects.getById(
                    token,
                    prospectId,
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                const prospect = apiRes?.data || apiRes;

                if (!prospect || !prospect.id) {
                    return res.status(404).render('error', {
                        title: 'Prospect Not Found',
                        message: `Prospect #${prospectId} does not exist.`,
                        statusCode: 404,
                    });
                }

                // Normalize stage for display
                prospect.stage = normalizeStage(prospect.stage);

                return res.render('prospects/detail', {
                    title: `${prospect.companyName} | Prospect Pipeline`,
                    prospect,
                    activities: Array.isArray(prospect.activities) ? prospect.activities : [],
                    todayStr: getTodayLagosDate(),
                    user: req.session?.user || null,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'prospect.showProspectDetail')) return undefined;
                const statusCode = err.statusCode || 500;
                return res.status(statusCode).render('error', {
                    title: statusCode === 404 ? 'Prospect Not Found' : 'Error Retrieving Prospect',
                    message: err.message || `Prospect #${prospectId} could not be retrieved.`,
                    statusCode,
                });
            }
        },

        /**
         * Update Prospect Stage (PRD F9-AC2)
         * "Lost requires a reason"
         */
        async handleUpdateStage(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_PROSPECT_MSG;
                return res.redirect('/prospects');
            }
            const token = getSessionToken(req);
            const rawId = req.params.id;

            if (!isValidPositiveIntId(rawId)) {
                return res.status(404).render('error', {
                    title: 'Prospect Not Found',
                    message: 'Prospect ID must be a positive integer.',
                    statusCode: 404,
                });
            }
            const prospectId = Number(rawId);
            const { stage, lossReason, note } = req.body;

            const normStage = normalizeStage(stage);
            if (!VALID_STAGES.includes(normStage)) {
                req.session.flashError = `Invalid stage: ${stage}. Allowed: ${VALID_STAGES.join(', ')}`;
                return res.redirect(`/prospects/${prospectId}`);
            }

            const cleanReason = (lossReason || '').trim();
            // Lost requires a reason (PRD F9-AC2)
            if (normStage === 'Lost' && !cleanReason) {
                req.session.flashError = 'A reason is required when marking a prospect as Lost.';
                return res.redirect(`/prospects/${prospectId}`);
            }

            try {
                // Send lostReason matching API backend and database model schema
                await apiClient.prospects.update(
                    token,
                    prospectId,
                    {
                        stage: normStage.toLowerCase(),
                        lostReason: normStage === 'Lost' ? cleanReason : null,
                        lossReason: normStage === 'Lost' ? cleanReason : null,
                        stageNotes: note ? note.trim() : null,
                        note: note ? note.trim() : null,
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Prospect stage updated to "${normStage}".`;
                return res.redirect(`/prospects/${prospectId}`);
            } catch (err) {
                if (handleApiFailure(req, res, err, 'prospect.handleUpdateStage')) return undefined;
                req.session.flashError = err.message || 'Failed to update prospect stage.';
                return res.redirect(`/prospects/${prospectId}`);
            }
        },

        /**
         * Log an outreach touchpoint (PRD F9-AC3)
         */
        async handleAddActivity(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_PROSPECT_MSG;
                return res.redirect('/prospects');
            }
            const token = getSessionToken(req);
            const rawId = req.params.id;

            if (!isValidPositiveIntId(rawId)) {
                return res.status(404).render('error', {
                    title: 'Prospect Not Found',
                    message: 'Prospect ID must be a positive integer.',
                    statusCode: 404,
                });
            }
            const prospectId = Number(rawId);
            const { type, outcome, note, nextFollowUpAt } = req.body;

            const normType = String(type || '').trim().toLowerCase();
            if (!normType || !VALID_ACTIVITY_TYPES.includes(normType)) {
                req.session.flashError = `Invalid activity type. Allowed: ${VALID_ACTIVITY_TYPES.join(', ')}`;
                return res.redirect(`/prospects/${prospectId}`);
            }

            if (!note || !note.trim()) {
                req.session.flashError = 'Activity notes or outcome details are required.';
                return res.redirect(`/prospects/${prospectId}`);
            }

            try {
                await apiClient.prospects.addActivity(
                    token,
                    prospectId,
                    {
                        type: normType,
                        outcome: outcome ? outcome.trim() : 'other',
                        note: note.trim(),
                        nextFollowUpAt: normalizeDateOnly(nextFollowUpAt),
                    },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );

                req.session.flashSuccess = `Outreach ${normType.toUpperCase()} activity logged.`;
                return res.redirect(`/prospects/${prospectId}`);
            } catch (err) {
                if (handleApiFailure(req, res, err, 'prospect.handleAddActivity')) return undefined;
                req.session.flashError = err.message || 'Failed to log prospect activity.';
                return res.redirect(`/prospects/${prospectId}`);
            }
        },

        /**
         * Convert Prospect to Active Fleet Account (PRD F9-AC5)
         * Creates a fleet pre-filled from prospect, sets stage Onboarded and links convertedFleetId.
         */
        async handleConvertProspect(req, res) {
            if (isAdminInNetworkView(req)) {
                req.session.flashError = NETWORK_PROSPECT_MSG;
                return res.redirect('/prospects');
            }
            const token = getSessionToken(req);
            const rawId = req.params.id;

            if (!isValidPositiveIntId(rawId)) {
                return res.status(404).render('error', {
                    title: 'Prospect Not Found',
                    message: 'Prospect ID must be a positive integer.',
                    statusCode: 404,
                });
            }
            const prospectId = Number(rawId);

            try {
                const apiRes = await apiClient.prospects.convert(
                    token,
                    prospectId,
                    {},
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                const result = apiRes?.data || apiRes;
                const fleetId = result?.fleetAccount?.id || result?.convertedFleetId;

                req.session.flashSuccess = 'Prospect converted to active fleet account! Complete vehicle onboarding.';
                if (fleetId) {
                    return res.redirect(`/fleets/${fleetId}`);
                }
                return res.redirect('/fleets/new?prospectId=' + prospectId);
            } catch (err) {
                if (handleApiFailure(req, res, err, 'prospect.handleConvertProspect')) return undefined;
                req.session.flashError = err.message || 'Failed to convert prospect to fleet account.';
                return res.redirect(`/prospects/${prospectId}`);
            }
        },
    };
}

export const defaultProspectController = createProspectController();
export default defaultProspectController;
