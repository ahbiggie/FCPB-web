import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import {
    parsePositiveIntId,
    getAdminStationId,
    adminStationQuery,
    apiRequestOptions,
} from '../utils/stationContext.js';
import { getTodayLagosDate, isValidDateString, toLagosDateInputValue } from '../utils/dates.js';
import { cleanString, handleApiFailure } from '../utils/controllerHelpers.js';
import { isAdminOrAbove } from '../utils/roles.js';

const VALID_STATUS_FILTERS = new Set(['all', 'draft', 'active', 'paused', 'ended']);
const VALID_PRODUCTS = new Set(['PMS', 'AGO', 'both']);
const MILESTONE_PRODUCTS = new Set(['PMS', 'AGO']);
const VALID_REWARD_TYPES = new Set(['naira_per_litre', 'percent_off', 'milestone_free_litres']);
const VALID_TRANSITION_STATUSES = new Set(['active', 'paused', 'ended']);
const POSITIVE_DEC2_RE = /^\d+(\.\d{1,2})?$/;

function toIsoStartOfDay(dateStr) {
    const trimmed = cleanString(dateStr);
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return `${trimmed}T00:00:00+01:00`;
    }
    return trimmed;
}

function toIsoEndOfDay(dateStr) {
    const trimmed = cleanString(dateStr);
    if (!trimmed) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
        return `${trimmed}T23:59:59+01:00`;
    }
    return trimmed;
}

function formatRewardLabel(campaign) {
    if (campaign.rewardType === 'naira_per_litre') {
        return `₦${Number(campaign.value || 0).toFixed(2)} / L`;
    }
    if (campaign.rewardType === 'percent_off') {
        return `${Number(campaign.value || 0).toFixed(2)}% off`;
    }
    const fmt = (n) => Number(n || 0).toFixed(2).replace(/\.00$/, '');
    return `${fmt(campaign.value)} L voucher / ${fmt(campaign.thresholdLitres)} L`;
}

function canMutateCampaign(user, campaign) {
    if (!user || !campaign) return false;
    if (isAdminOrAbove(user.role)) return true;
    return (
        user.role === 'manager'
        && campaign.scope === 'station'
        && Number(campaign.stationId) === Number(user.stationId)
    );
}

function parseOptionalIntRange(raw, min, max, label, errors) {
    const str = cleanString(raw);
    if (!str) return null;
    if (!/^\d+$/.test(str)) {
        errors.push(`${label} must be a whole number between ${min} and ${max}.`);
        return null;
    }
    const num = Number(str);
    if (num < min || num > max) {
        errors.push(`${label} must be between ${min} and ${max}.`);
        return null;
    }
    return num;
}

export function createCampaignsController(apiClient = defaultApiClient) {
    return {
        /** GET /campaigns — List station & network campaigns (PRD F18) */
        async listCampaigns(req, res) {
            const token = getSessionToken(req);
            const rawStatus = cleanString(req.query.status).toLowerCase() || 'all';
            const statusFilter = VALID_STATUS_FILTERS.has(rawStatus) ? rawStatus : 'all';
            const baseQuery = statusFilter === 'all' ? {} : { status: statusFilter };

            try {
                const apiRes = await apiClient.campaigns.list(
                    token,
                    adminStationQuery(req, baseQuery),
                    apiRequestOptions(req),
                );
                const campaigns = Array.isArray(apiRes?.data)
                    ? apiRes.data
                    : (Array.isArray(apiRes) ? apiRes : []);

                return res.render('campaigns/index', {
                    title: 'Campaigns | Fuel Fleet Loyalty',
                    campaigns,
                    statusFilter,
                    isAdmin: isAdminOrAbove(req.session?.user?.role),
                    formatRewardLabel,
                    toDateInputValue: toLagosDateInputValue,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'campaigns.listCampaigns')) return undefined;
                return res.status(err.statusCode || 500).render('campaigns/index', {
                    title: 'Campaigns | Fuel Fleet Loyalty',
                    campaigns: [],
                    statusFilter,
                    isAdmin: isAdminOrAbove(req.session?.user?.role),
                    formatRewardLabel,
                    toDateInputValue: toLagosDateInputValue,
                    errorMessage: err.message || 'Unable to load campaigns.',
                });
            }
        },

        /** GET /campaigns/new — Create campaign form (PRD F18-AC1..AC4, D25) */
        showNewCampaign(req, res) {
            const isAdmin = isAdminOrAbove(req.session?.user?.role);
            const defaultScope = isAdmin && !res.locals.activeStationId ? 'network' : 'station';
            return res.render('campaigns/new', {
                title: 'New Campaign | Fuel Fleet Loyalty',
                isAdmin,
                formData: {
                    name: '',
                    scope: defaultScope,
                    rewardType: 'naira_per_litre',
                    value: '',
                    product: 'PMS',
                    startAt: getTodayLagosDate(),
                    endAt: '',
                    minLitresPerFill: '',
                    thresholdLitres: '500',
                    voucherExpiryDays: '30',
                    windowMonths: '12',
                    status: 'active',
                },
            });
        },

        /** POST /campaigns — Submit new campaign (DEV-1: no stationId for Manager, never in body) */
        async createCampaign(req, res) {
            const token = getSessionToken(req);
            const isAdmin = isAdminOrAbove(req.session?.user?.role);
            const body = req.body || {};

            const name = cleanString(body.name);
            const scope = isAdmin ? (cleanString(body.scope) || 'station') : 'station';
            const rewardType = cleanString(body.rewardType);
            const product = cleanString(body.product);
            const value = cleanString(body.value);
            const startAt = cleanString(body.startAt);
            const endAt = cleanString(body.endAt);
            const minLitresPerFill = cleanString(body.minLitresPerFill);
            const thresholdLitres = cleanString(body.thresholdLitres);
            const voucherExpiryDays = cleanString(body.voucherExpiryDays);
            const windowMonths = cleanString(body.windowMonths);
            const status = body.status === 'draft' ? 'draft' : 'active';
            const isMilestone = rewardType === 'milestone_free_litres';

            const formData = {
                name,
                scope,
                rewardType,
                value,
                product,
                startAt,
                endAt,
                minLitresPerFill,
                thresholdLitres,
                voucherExpiryDays,
                windowMonths,
                status,
            };

            const errors = [];
            if (!name || name.length > 120) errors.push('Campaign name is required (1 to 120 characters).');
            if (!VALID_REWARD_TYPES.has(rewardType)) errors.push('Select a valid reward type.');
            if (!isAdmin && isMilestone) {
                errors.push('Only Admin can create milestone free-litres campaigns.');
            }
            if (isAdmin && scope !== 'station' && scope !== 'network') {
                errors.push('Scope must be station or network.');
            }
            if (isMilestone && scope !== 'network') {
                errors.push('Milestone free-litres campaigns must have network scope (PRD D3, F18-AC1).');
            }
            if (isMilestone) {
                if (!MILESTONE_PRODUCTS.has(product)) {
                    errors.push('Milestone campaigns must target a single product: PMS or AGO (PRD D6).');
                }
            } else if (!VALID_PRODUCTS.has(product)) {
                errors.push('Select PMS, AGO, or both.');
            }
            if (!value || !POSITIVE_DEC2_RE.test(value) || Number(value) <= 0) {
                errors.push('Discount value must be a positive number (up to 2 decimal places).');
            } else if (rewardType === 'percent_off' && Number(value) > 20) {
                errors.push('Percentage discount cannot exceed 20.00% (PRD F18-AC2).');
            }
            if (!isValidDateString(startAt)) {
                errors.push('Start date is required (YYYY-MM-DD).');
            }
            if (!isMilestone && !endAt) {
                errors.push('End date is required for ₦/L and percentage campaigns (PRD F18-AC1).');
            }
            if (endAt && !isValidDateString(endAt)) {
                errors.push('End date must be a valid date (YYYY-MM-DD).');
            } else if (isValidDateString(startAt) && isValidDateString(endAt) && endAt < startAt) {
                errors.push('End date cannot be earlier than start date.');
            }
            if (minLitresPerFill && (!POSITIVE_DEC2_RE.test(minLitresPerFill) || Number(minLitresPerFill) <= 0)) {
                errors.push('Minimum litres per fill must be a positive number.');
            }

            let parsedExpiryDays = null;
            let parsedWindowMonths = null;
            if (isMilestone) {
                if (!thresholdLitres || !POSITIVE_DEC2_RE.test(thresholdLitres) || Number(thresholdLitres) < 1) {
                    errors.push('Milestone threshold litres must be at least 1.');
                }
                parsedExpiryDays = parseOptionalIntRange(voucherExpiryDays, 1, 365, 'Voucher expiry days', errors);
                parsedWindowMonths = parseOptionalIntRange(windowMonths, 1, 36, 'Rolling window months', errors);
            }

            if (isAdmin && scope === 'station' && !getAdminStationId(req)) {
                errors.push('Select a specific station in the header switcher before creating a station campaign.');
            }

            if (errors.length > 0) {
                return res.status(400).render('campaigns/new', {
                    title: 'New Campaign | Fuel Fleet Loyalty',
                    isAdmin,
                    formData,
                    errorMessage: errors.join(' '),
                });
            }

            // Never include stationId in body (API rejectBodyStationId); Admin station scope
            // travels via query param from adminStationQuery(req) only when scope === 'station'.
            const payload = {
                name,
                scope,
                rewardType,
                value,
                product,
                startAt: toIsoStartOfDay(startAt),
                endAt: endAt ? toIsoEndOfDay(endAt) : null,
                status,
                ...(minLitresPerFill ? { minLitresPerFill } : {}),
            };
            if (isMilestone) {
                payload.thresholdLitres = thresholdLitres;
                if (parsedExpiryDays !== null) payload.voucherExpiryDays = parsedExpiryDays;
                if (parsedWindowMonths !== null) payload.windowMonths = parsedWindowMonths;
            }

            const query = scope === 'network' ? {} : adminStationQuery(req);

            try {
                const apiRes = await apiClient.campaigns.create(token, payload, query, apiRequestOptions(req));
                const created = apiRes?.data || apiRes;
                req.session.flashSuccess = `Campaign "${name}" created.`;
                return res.redirect(created?.id ? `/campaigns/${created.id}` : '/campaigns');
            } catch (err) {
                if (handleApiFailure(req, res, err, 'campaigns.createCampaign')) return undefined;
                return res.status(err.statusCode || 500).render('campaigns/new', {
                    title: 'New Campaign | Fuel Fleet Loyalty',
                    isAdmin,
                    formData,
                    errorMessage: err.message || 'Failed to create campaign.',
                });
            }
        },

        /** GET /campaigns/:id — Campaign detail and performance summary (PRD F18-AC6) */
        async showCampaignDetail(req, res) {
            const campaignId = parsePositiveIntId(req.params.id);
            if (!campaignId) {
                req.session.flashError = 'Invalid campaign ID.';
                return res.redirect('/campaigns');
            }
            const token = getSessionToken(req);
            try {
                const apiRes = await apiClient.campaigns.getSummary(
                    token,
                    campaignId,
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                const summaryData = apiRes?.data || apiRes || {};
                const campaign = summaryData.campaign || summaryData;
                if (!campaign || !campaign.id) {
                    req.session.flashError = 'Campaign not found.';
                    return res.redirect('/campaigns');
                }
                return res.render('campaigns/detail', {
                    title: `${campaign.name} | Campaigns`,
                    campaign,
                    totals: summaryData.totals || { fills: 0, litres: 0, discountAmount: 0 },
                    byStation: Array.isArray(summaryData.byStation) ? summaryData.byStation : [],
                    canMutate: canMutateCampaign(req.session?.user, campaign),
                    formatRewardLabel,
                    toDateInputValue: toLagosDateInputValue,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'campaigns.showCampaignDetail')) return undefined;
                req.session.flashError = err.message || 'Could not load campaign details.';
                return res.redirect('/campaigns');
            }
        },

        /** GET /campaigns/:id/edit — Edit campaign form (enforces F18-AC5 field locks) */
        async showEditCampaign(req, res) {
            const campaignId = parsePositiveIntId(req.params.id);
            if (!campaignId) {
                req.session.flashError = 'Invalid campaign ID.';
                return res.redirect('/campaigns');
            }
            const token = getSessionToken(req);
            try {
                const apiRes = await apiClient.campaigns.getById(
                    token,
                    campaignId,
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                const campaign = apiRes?.data || apiRes;
                if (!campaign || !campaign.id) {
                    req.session.flashError = 'Campaign not found.';
                    return res.redirect('/campaigns');
                }
                if (!canMutateCampaign(req.session?.user, campaign)) {
                    req.session.flashError = 'You do not have permission to edit this campaign.';
                    return res.redirect(`/campaigns/${campaignId}`);
                }
                if (campaign.status === 'ended') {
                    req.session.flashError = 'Ended campaigns cannot be edited.';
                    return res.redirect(`/campaigns/${campaignId}`);
                }
                return res.render('campaigns/edit', {
                    title: `Edit ${campaign.name} | Campaigns`,
                    campaign,
                    isDraft: campaign.status === 'draft',
                    isMilestone: campaign.rewardType === 'milestone_free_litres',
                    formatRewardLabel,
                    toDateInputValue: toLagosDateInputValue,
                });
            } catch (err) {
                if (handleApiFailure(req, res, err, 'campaigns.showEditCampaign')) return undefined;
                req.session.flashError = err.message || 'Could not load campaign for editing.';
                return res.redirect('/campaigns');
            }
        },

        /**
         * POST /campaigns/:id/edit — Patch campaign (F18-AC5: only name/endAt/status once active).
         * Always loads the authoritative campaign from the API first so client-supplied form fields
         * can never forge `draft` status on an active/paused campaign.
         * Note (Rule 7): Forwarding `adminStationQuery(req)` intentionally enforces the Admin's
         * currently selected header station context (preventing edits to Station B while scoped to A).
         */
        async updateCampaign(req, res) {
            const campaignId = parsePositiveIntId(req.params.id);
            if (!campaignId) {
                req.session.flashError = 'Invalid campaign ID.';
                return res.redirect('/campaigns');
            }
            const token = getSessionToken(req);
            const scopeQuery = adminStationQuery(req);
            const opts = apiRequestOptions(req);

            let existing;
            try {
                const existingRes = await apiClient.campaigns.getById(token, campaignId, scopeQuery, opts);
                existing = existingRes?.data || existingRes;
            } catch (err) {
                if (handleApiFailure(req, res, err, 'campaigns.updateCampaign.load')) return undefined;
                req.session.flashError = err.message || 'Could not load campaign for update.';
                return res.redirect('/campaigns');
            }

            if (!existing || !existing.id) {
                req.session.flashError = 'Campaign not found.';
                return res.redirect('/campaigns');
            }
            if (!canMutateCampaign(req.session?.user, existing)) {
                req.session.flashError = 'You do not have permission to edit this campaign.';
                return res.redirect(`/campaigns/${campaignId}`);
            }
            if (existing.status === 'ended') {
                req.session.flashError = 'Ended campaigns cannot be edited.';
                return res.redirect(`/campaigns/${campaignId}`);
            }

            const isDraft = existing.status === 'draft';
            const isMilestone = existing.rewardType === 'milestone_free_litres';
            const body = req.body || {};
            const name = cleanString(body.name);
            const endAt = cleanString(body.endAt);
            const nextStatus = cleanString(body.status);

            const errors = [];
            if (!name || name.length > 120) errors.push('Campaign name is required (1 to 120 characters).');
            if (!isMilestone && !endAt) {
                errors.push('End date is required for ₦/L and percentage campaigns (PRD F18-AC1).');
            }
            if (endAt && !isValidDateString(endAt)) {
                errors.push('End date must be a valid date (YYYY-MM-DD).');
            }

            const payload = {
                name,
                endAt: endAt ? toIsoEndOfDay(endAt) : null,
            };

            const mergedCampaign = {
                ...existing,
                name,
                endAt: endAt || null,
            };

            if (isDraft) {
                const value = cleanString(body.value);
                const product = cleanString(body.product);
                const startAt = cleanString(body.startAt);
                const minLitresPerFill = cleanString(body.minLitresPerFill);

                if (value) {
                    if (!POSITIVE_DEC2_RE.test(value) || Number(value) <= 0) {
                        errors.push('Discount value must be a positive number (up to 2 decimal places).');
                    } else if (existing.rewardType === 'percent_off' && Number(value) > 20) {
                        errors.push('Percentage discount cannot exceed 20.00% (PRD F18-AC2).');
                    } else {
                        payload.value = value;
                    }
                    mergedCampaign.value = value;
                }
                if (product) {
                    const allowedProds = isMilestone ? MILESTONE_PRODUCTS : VALID_PRODUCTS;
                    if (!allowedProds.has(product)) {
                        errors.push(isMilestone ? 'Milestone campaigns must target PMS or AGO.' : 'Select PMS, AGO, or both.');
                    } else {
                        payload.product = product;
                    }
                    mergedCampaign.product = product;
                }
                if (startAt) {
                    if (!isValidDateString(startAt)) {
                        errors.push('Start date must be a valid date (YYYY-MM-DD).');
                    } else {
                        payload.startAt = toIsoStartOfDay(startAt);
                        if (isValidDateString(endAt) && endAt < startAt) {
                            errors.push('End date cannot be earlier than start date.');
                        }
                    }
                    mergedCampaign.startAt = startAt;
                }
                if (body.minLitresPerFill !== undefined) {
                    if (minLitresPerFill && (!POSITIVE_DEC2_RE.test(minLitresPerFill) || Number(minLitresPerFill) <= 0)) {
                        errors.push('Minimum litres per fill must be a positive number.');
                    } else {
                        payload.minLitresPerFill = minLitresPerFill ? minLitresPerFill : null;
                    }
                    mergedCampaign.minLitresPerFill = minLitresPerFill || null;
                }
                if (isMilestone) {
                    const thresholdLitres = cleanString(body.thresholdLitres);
                    if (thresholdLitres) {
                        if (!POSITIVE_DEC2_RE.test(thresholdLitres) || Number(thresholdLitres) < 1) {
                            errors.push('Milestone threshold litres must be at least 1.');
                        } else {
                            payload.thresholdLitres = thresholdLitres;
                        }
                        mergedCampaign.thresholdLitres = thresholdLitres;
                    }
                    const parsedExp = parseOptionalIntRange(body.voucherExpiryDays, 1, 365, 'Voucher expiry days', errors);
                    if (parsedExp !== null) {
                        payload.voucherExpiryDays = parsedExp;
                        mergedCampaign.voucherExpiryDays = parsedExp;
                    }
                    const parsedWin = parseOptionalIntRange(body.windowMonths, 1, 36, 'Rolling window months', errors);
                    if (parsedWin !== null) {
                        payload.windowMonths = parsedWin;
                        mergedCampaign.windowMonths = parsedWin;
                    }
                }
            } else {
                const existingStart = toLagosDateInputValue(existing.startAt);
                if (isValidDateString(endAt) && existingStart && endAt < existingStart) {
                    errors.push('End date cannot be earlier than start date.');
                }
            }

            if (nextStatus && VALID_TRANSITION_STATUSES.has(nextStatus)) {
                payload.status = nextStatus;
            }

            if (errors.length > 0) {
                return res.status(400).render('campaigns/edit', {
                    title: `Edit ${existing.name} | Campaigns`,
                    campaign: mergedCampaign,
                    isDraft,
                    isMilestone,
                    formatRewardLabel,
                    toDateInputValue: toLagosDateInputValue,
                    errorMessage: errors.join(' '),
                });
            }

            try {
                await apiClient.campaigns.update(token, campaignId, payload, scopeQuery, opts);
                req.session.flashSuccess = `Campaign "${name}" updated.`;
                return res.redirect(`/campaigns/${campaignId}`);
            } catch (err) {
                if (handleApiFailure(req, res, err, 'campaigns.updateCampaign')) return undefined;
                return res.status(err.statusCode || 500).render('campaigns/edit', {
                    title: `Edit ${existing.name} | Campaigns`,
                    campaign: mergedCampaign,
                    isDraft,
                    isMilestone,
                    formatRewardLabel,
                    toDateInputValue: toLagosDateInputValue,
                    errorMessage: err.message || 'Failed to update campaign.',
                });
            }
        },

        /** POST /campaigns/:id/status — Quick activate/pause/end transition */
        async transitionStatus(req, res) {
            const campaignId = parsePositiveIntId(req.params.id);
            if (!campaignId) {
                req.session.flashError = 'Invalid campaign ID.';
                return res.redirect('/campaigns');
            }
            const nextStatus = cleanString(req.body?.status);
            if (!VALID_TRANSITION_STATUSES.has(nextStatus)) {
                req.session.flashError = 'Invalid campaign status transition.';
                return res.redirect(`/campaigns/${campaignId}`);
            }
            const token = getSessionToken(req);
            try {
                await apiClient.campaigns.update(
                    token,
                    campaignId,
                    { status: nextStatus },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                req.session.flashSuccess = `Campaign status updated to ${nextStatus}.`;
                return res.redirect(`/campaigns/${campaignId}`);
            } catch (err) {
                if (handleApiFailure(req, res, err, 'campaigns.transitionStatus')) return undefined;
                req.session.flashError = err.message || 'Failed to update campaign status.';
                return res.redirect(`/campaigns/${campaignId}`);
            }
        },
    };
}
