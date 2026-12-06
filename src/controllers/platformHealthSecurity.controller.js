import defaultApiClient from '../services/apiClient.js';
import { parsePositiveIntId, apiRequestOptions } from '../utils/stationContext.js';
import { cleanString } from '../utils/controllerHelpers.js';
import {
    handlePlatformApiError,
    platformViewHelpers,
    validateD31Reason,
} from '../utils/platformHelpers.js';
import { isValidDateString } from '../utils/dates.js';
import logger from '../utils/logger.js';

const LOGIN_ACTIVITY_MIN_DAYS = 1;
const LOGIN_ACTIVITY_MAX_DAYS = 90;
const LOGIN_ACTIVITY_DEFAULT_DAYS = 30;
const AUDIT_PAGE_LIMIT = 50;

// Mirrors `fuel-customer-insight-api/src/models/PlatformSetting.js` bounds for fast client-facing validation.
const SETTING_INT_BOUNDS = Object.freeze({
    openingHourStart: { label: 'Opening Hour Start (WAT)', min: 0, max: 23 },
    openingHourEnd: { label: 'Opening Hour End (WAT)', min: 1, max: 24 },
    stationHealthGreenMaxHours: { label: 'Station Health Green Max Hours', min: 1, max: 72 },
    stationHealthAmberMaxHours: { label: 'Station Health Amber Max Hours', min: 2, max: 168 },
    reviewQueueAmberHours: { label: 'Review Queue Amber Hours', min: 1, max: 720 },
    riskMaxOverridesPerDay: { label: 'Risk Max Overrides / Day', min: 1, max: 1000 },
    riskMaxPlateFailsPerDay: { label: 'Risk Max Plate Fails / Day', min: 1, max: 1000 },
    riskMaxFailedLoginsPerDay: { label: 'Risk Max Failed Logins / Day', min: 1, max: 1000 },
    monitoringRetentionDays: { label: 'Monitoring Retention Days', min: 7, max: 3650 },
});

// Strict filename allowlist (no leading dot, no `..`, no path separators or CRLF).
const SAFE_CSV_FILENAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*\.csv$/;

function parseAuditFilters(rawQuery = {}) {
    const rawActorId = cleanString(rawQuery.actorId);
    const rawStationId = cleanString(rawQuery.stationId);
    const action = cleanString(rawQuery.action).slice(0, 120);
    const entity = cleanString(rawQuery.entity).slice(0, 120);
    const rawFrom = cleanString(rawQuery.from);
    const rawTo = cleanString(rawQuery.to);
    const page = parsePositiveIntId(rawQuery.page) || 1;

    let filterError = null;
    const actorId = rawActorId ? parsePositiveIntId(rawActorId) : null;
    if (rawActorId && !actorId) {
        filterError = 'Actor ID must be a positive integer.';
    }

    const stationId = rawStationId ? parsePositiveIntId(rawStationId) : null;
    if (!filterError && rawStationId && !stationId) {
        filterError = 'Station filter must be a valid station ID.';
    }

    const fromValid = !rawFrom || isValidDateString(rawFrom);
    const toValid = !rawTo || isValidDateString(rawTo);
    const from = fromValid ? rawFrom : '';
    const to = toValid ? rawTo : '';
    if (!filterError && (!fromValid || !toValid)) {
        filterError = 'Invalid date in audit filter. Please use a valid YYYY-MM-DD calendar date.';
    } else if (!filterError && from && to && from > to) {
        filterError = 'Audit "From" date cannot be after "To" date.';
    }

    const filters = {
        actorId: actorId ? String(actorId) : (rawActorId && filterError ? rawActorId : ''),
        action,
        entity,
        stationId: stationId ? String(stationId) : '',
        from,
        to,
    };

    const apiQuery = {
        ...(actorId ? { actorId } : {}),
        ...(action ? { action } : {}),
        ...(entity ? { entity } : {}),
        ...(stationId ? { stationId } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
    };

    return { filters, apiQuery, page, filterError };
}

function parseLoginDays(rawDays) {
    const parsed = parsePositiveIntId(rawDays);
    if (!parsed) return LOGIN_ACTIVITY_DEFAULT_DAYS;
    if (parsed < LOGIN_ACTIVITY_MIN_DAYS || parsed > LOGIN_ACTIVITY_MAX_DAYS) {
        return LOGIN_ACTIVITY_DEFAULT_DAYS;
    }
    return parsed;
}

function readHeader(headers, name) {
    if (!headers) return undefined;
    if (typeof headers.get === 'function') {
        const val = headers.get(name);
        return val === null ? undefined : val;
    }
    return headers[name] ?? headers[name.toLowerCase()];
}

function sanitizeExportDisposition(rawHeader) {
    if (typeof rawHeader === 'string') {
        const match = /filename="?([^";\r\n]+)"?/i.exec(rawHeader);
        if (match && SAFE_CSV_FILENAME_RE.test(match[1])) {
            return `attachment; filename="${match[1]}"`;
        }
    }
    return 'attachment; filename="audit-logs.csv"';
}

function parseNonNegativeIntOrNull(raw) {
    if (raw === null || raw === undefined || raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

function parseIntSetting(raw, { label, min, max }) {
    const str = cleanString(raw);
    if (!/^\d+$/.test(str)) {
        return { error: `${label} must be a whole number between ${min} and ${max}.` };
    }
    const num = Number(str);
    if (!Number.isSafeInteger(num) || num < min || num > max) {
        return { error: `${label} must be between ${min} and ${max}.` };
    }
    return { value: num };
}

function parseDecimalVoidRate(raw) {
    const str = cleanString(raw);
    if (!/^\d+(?:\.\d{1,2})?$/.test(str)) {
        return { error: 'Risk Max Void Rate (%) must be a positive number up to 100 with at most 2 decimals.' };
    }
    const num = Number(str);
    if (!Number.isFinite(num) || num <= 0 || num > 100) {
        return { error: 'Risk Max Void Rate (%) must be greater than 0 and at most 100.' };
    }
    return { value: num };
}

export function createPlatformHealthSecurityController(apiClient = defaultApiClient) {
    return {
        async showHealth(req, res) {
            const opts = apiRequestOptions(req);
            const [healthOut, smsOut, offlineOut, configOut] = await Promise.allSettled([
                apiClient.platform.getHealth(req.accessToken, opts),
                apiClient.platform.getSmsHealth(req.accessToken, opts),
                apiClient.platform.getOfflineHealth(req.accessToken, opts),
                apiClient.platform.getConfig(req.accessToken, opts),
            ]);

            const outcomes = [
                { key: 'health', outcome: healthOut },
                { key: 'sms', outcome: smsOut },
                { key: 'offline', outcome: offlineOut },
                { key: 'config', outcome: configOut },
            ];

            // Auth/lockout/password-change redirects take precedence over partial degradation.
            const sectionErrors = {};
            let worstStatus = 200;
            for (const { key, outcome } of outcomes) {
                if (outcome.status === 'rejected') {
                    const handled = handlePlatformApiError(outcome.reason, req, res, '/platform/health');
                    if (handled.handled) return undefined;
                    sectionErrors[key] = handled.message;
                    if (handled.statusCode > worstStatus) worstStatus = handled.statusCode;
                }
            }

            const hasErrors = Object.keys(sectionErrors).length > 0;
            return res.status(hasErrors ? worstStatus : 200).render('platform/health', {
                title: 'System Health & Monitoring | Platform',
                autoRefreshSeconds: hasErrors ? 0 : 60,
                health: healthOut.status === 'fulfilled' ? (healthOut.value?.data || null) : null,
                sms: smsOut.status === 'fulfilled' ? (smsOut.value?.data || null) : null,
                offline: offlineOut.status === 'fulfilled' ? (offlineOut.value?.data || null) : null,
                configData: configOut.status === 'fulfilled' ? (configOut.value?.data || null) : null,
                sectionErrors,
                helpers: platformViewHelpers,
            });
        },

        async handleRetrySms(req, res) {
            const smsId = parsePositiveIntId(req.params?.id);
            if (!smsId) {
                req.session.flashError = 'Invalid SMS log ID.';
                return res.redirect('/platform/health#sms-health');
            }

            try {
                const result = await apiClient.platform.retrySms(
                    req.accessToken,
                    smsId,
                    apiRequestOptions(req),
                );
                const status = cleanString(result?.data?.status) || 'unknown';
                const attempts = result?.data?.attempts;
                const attemptsNote = attempts !== undefined && attempts !== null ? ` (attempts: ${attempts})` : '';
                if (status === 'failed') {
                    const errDetail = cleanString(result?.data?.errorMessage) || 'Provider delivery failed';
                    req.session.flashError = `SMS #${smsId} retry failed${attemptsNote}: ${errDetail}`;
                } else {
                    req.session.flashSuccess = `SMS #${smsId} retry completed (status: ${status}${attemptsNote ? `, attempts: ${attempts}` : ''}).`;
                }
                return res.redirect('/platform/health#sms-health');
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, '/platform/health');
                if (handled.handled) return undefined;

                req.session.flashError = handled.message;
                return res.redirect('/platform/health#sms-health');
            }
        },

        async showSecurity(req, res) {
            const { filters, apiQuery, page, filterError } = parseAuditFilters(req.query);
            const days = parseLoginDays(req.query?.days);
            const opts = apiRequestOptions(req);

            const [auditOut, loginsOut, signalsOut, stationsOut] = await Promise.allSettled([
                filterError
                    ? Promise.resolve(null)
                    : apiClient.platform.searchAudit(req.accessToken, { ...apiQuery, page, limit: AUDIT_PAGE_LIMIT }, opts),
                apiClient.platform.getLoginActivity(req.accessToken, { days }, opts),
                apiClient.platform.getRiskSignals(req.accessToken, opts),
                apiClient.platform.listStations(req.accessToken, opts),
            ]);

            const outcomes = [
                { key: 'audit', outcome: auditOut },
                { key: 'logins', outcome: loginsOut },
                { key: 'signals', outcome: signalsOut },
                { key: 'stations', outcome: stationsOut },
            ];

            const sectionErrors = {};
            let worstStatus = filterError ? 400 : 200;
            if (filterError) {
                sectionErrors.audit = filterError;
            }

            for (const { key, outcome } of outcomes) {
                if (outcome.status === 'rejected') {
                    const handled = handlePlatformApiError(outcome.reason, req, res, '/platform/security');
                    if (handled.handled) return undefined;
                    sectionErrors[key] = handled.message;
                    if (handled.statusCode > worstStatus) worstStatus = handled.statusCode;
                }
            }

            const auditData = auditOut.status === 'fulfilled' && auditOut.value?.data
                ? auditOut.value.data
                : null;
            const auditTotal = parseNonNegativeIntOrNull(auditData?.total);
            const rawLimit = Number(auditData?.limit);
            const auditLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.floor(rawLimit) : AUDIT_PAGE_LIMIT;
            const auditTotalPages = auditTotal !== null ? Math.max(1, Math.ceil(auditTotal / auditLimit)) : 1;

            const exportParams = new URLSearchParams();
            for (const [k, v] of Object.entries(apiQuery)) {
                exportParams.set(k, String(v));
            }
            const exportQueryString = exportParams.toString();

            return res.status(worstStatus).render('platform/security', {
                title: 'Security, Audit & Risk Signals | Platform',
                audit: {
                    logs: Array.isArray(auditData?.logs) ? auditData.logs : [],
                    total: auditTotal,
                    page,
                    totalPages: auditTotalPages,
                },
                logins: loginsOut.status === 'fulfilled' ? (loginsOut.value?.data || null) : null,
                signalsData: signalsOut.status === 'fulfilled' ? (signalsOut.value?.data || null) : null,
                stations: stationsOut.status === 'fulfilled' && Array.isArray(stationsOut.value?.data?.stations)
                    ? stationsOut.value.data.stations
                    : [],
                filters,
                days,
                exportUrl: sectionErrors.audit
                    ? null
                    : (exportQueryString
                        ? `/platform/security/audit/export?${exportQueryString}`
                        : '/platform/security/audit/export'),
                sectionErrors,
                helpers: platformViewHelpers,
            });
        },

        async handleExportAuditCsv(req, res) {
            const { apiQuery, filterError } = parseAuditFilters(req.query);
            if (filterError) {
                req.session.flashError = filterError;
                return res.redirect('/platform/security#audit-search');
            }

            try {
                const result = await apiClient.platform.exportAuditCsv(
                    req.accessToken,
                    apiQuery,
                    apiRequestOptions(req),
                );
                const upstreamHeaders = result?.headers || null;
                const upstreamContentType = readHeader(upstreamHeaders, 'content-type');
                const csvBody = result?.data;

                if (
                    typeof csvBody !== 'string'
                    || csvBody.length === 0
                    || (upstreamContentType && !String(upstreamContentType).toLowerCase().includes('text/csv'))
                ) {
                    logger.warn('platform: unexpected non-CSV response on audit export', {
                        requestId: req.id,
                        contentType: upstreamContentType || null,
                    });
                    req.session.flashError = 'Audit CSV export returned an invalid response. Please try again.';
                    return res.redirect('/platform/security#audit-search');
                }

                const disposition = sanitizeExportDisposition(readHeader(upstreamHeaders, 'content-disposition'));

                res.set('Content-Type', 'text/csv; charset=utf-8');
                res.set('Content-Disposition', disposition);
                res.set('Cache-Control', 'no-store');
                const rawRowCount = readHeader(upstreamHeaders, 'x-export-row-count');
                if (rawRowCount !== undefined && /^\d+$/.test(String(rawRowCount).trim())) {
                    res.set('X-Export-Row-Count', String(rawRowCount).trim());
                }
                const rawTruncated = readHeader(upstreamHeaders, 'x-export-truncated');
                if (rawTruncated === 'true' || rawTruncated === 'false') {
                    res.set('X-Export-Truncated', rawTruncated);
                }
                return res.status(200).send(csvBody);
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, '/platform/security');
                if (handled.handled) return undefined;

                req.session.flashError = handled.message;
                return res.redirect('/platform/security#audit-search');
            }
        },

        async showSettings(req, res) {
            try {
                const settingsRes = await apiClient.platform.getSettings(req.accessToken, apiRequestOptions(req));
                const settings = settingsRes?.data?.settings || null;
                if (!settings) {
                    return res.status(502).render('platform/settings', {
                        title: 'Platform Settings | Platform',
                        settings: null,
                        form: null,
                        error: 'Platform settings could not be loaded from the API.',
                        helpers: platformViewHelpers,
                    });
                }
                return res.render('platform/settings', {
                    title: 'Platform Settings | Platform',
                    settings,
                    form: { ...settings, reason: '' },
                    error: null,
                    helpers: platformViewHelpers,
                });
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, '/platform/settings');
                if (handled.handled) return undefined;

                return res.status(handled.statusCode).render('platform/settings', {
                    title: 'Platform Settings | Platform',
                    settings: null,
                    form: null,
                    error: handled.message,
                    helpers: platformViewHelpers,
                });
            }
        },

        async handleUpdateSettings(req, res) {
            const rawForm = {
                openingHourStart: cleanString(req.body?.openingHourStart),
                openingHourEnd: cleanString(req.body?.openingHourEnd),
                stationHealthGreenMaxHours: cleanString(req.body?.stationHealthGreenMaxHours),
                stationHealthAmberMaxHours: cleanString(req.body?.stationHealthAmberMaxHours),
                reviewQueueAmberHours: cleanString(req.body?.reviewQueueAmberHours),
                riskMaxOverridesPerDay: cleanString(req.body?.riskMaxOverridesPerDay),
                riskMaxPlateFailsPerDay: cleanString(req.body?.riskMaxPlateFailsPerDay),
                riskMaxVoidRatePct: cleanString(req.body?.riskMaxVoidRatePct),
                riskMaxFailedLoginsPerDay: cleanString(req.body?.riskMaxFailedLoginsPerDay),
                monitoringRetentionDays: cleanString(req.body?.monitoringRetentionDays),
                reason: cleanString(req.body?.reason),
            };

            const renderFormError = (statusCode, errorMessage) => res.status(statusCode).render('platform/settings', {
                title: 'Platform Settings | Platform',
                settings: null,
                form: rawForm,
                error: errorMessage,
                helpers: platformViewHelpers,
            });

            const reasonError = validateD31Reason(rawForm.reason);
            if (reasonError) {
                return renderFormError(422, reasonError);
            }

            const payload = {};
            for (const [key, bounds] of Object.entries(SETTING_INT_BOUNDS)) {
                const parsed = parseIntSetting(rawForm[key], bounds);
                if (parsed.error) {
                    return renderFormError(400, parsed.error);
                }
                payload[key] = parsed.value;
            }

            const voidRate = parseDecimalVoidRate(rawForm.riskMaxVoidRatePct);
            if (voidRate.error) {
                return renderFormError(400, voidRate.error);
            }
            payload.riskMaxVoidRatePct = voidRate.value;

            if (payload.openingHourEnd <= payload.openingHourStart) {
                return renderFormError(400, 'Opening Hour End must be greater than Opening Hour Start.');
            }
            if (payload.stationHealthAmberMaxHours <= payload.stationHealthGreenMaxHours) {
                return renderFormError(400, 'Station Health Amber Max Hours must be greater than Green Max Hours.');
            }

            try {
                await apiClient.platform.updateSettings(
                    req.accessToken,
                    { ...payload, reason: rawForm.reason },
                    apiRequestOptions(req),
                );
                req.session.flashSuccess = 'Platform settings updated and recorded in the audit log.';
                return res.redirect('/platform/settings');
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, '/platform/settings');
                if (handled.handled) return undefined;
                return renderFormError(handled.statusCode, handled.message);
            }
        },
    };
}

export const defaultPlatformHealthSecurityController = createPlatformHealthSecurityController();
export default defaultPlatformHealthSecurityController;
