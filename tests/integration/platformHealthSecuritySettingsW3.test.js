import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { ApiClient } from '../../src/services/apiClient.js';
import { createApp } from '../../src/app.js';

function extractCsrf(html) {
    const match = html.match(/name="_csrf"\s+value="([^"]+)"/);
    return match ? match[1] : '';
}

function assertZeroClientJs(html, label) {
    assert.ok(!/<script\b/i.test(html), `${label} must contain zero <script> tags (D34)`);
    assert.ok(!/\son(?:click|change|submit|input|load|focus|blur)\s*=/i.test(html), `${label} must contain zero inline JS event handlers (D34)`);
}

const SAMPLE_HEALTH = {
    timestamp: '2026-12-04T12:00:00.000Z',
    system: { uptimeSeconds: 7200, version: '1.6.0', gitCommit: 'f418562', nodeVersion: 'v22.0.0' },
    database: { connected: true, latencyMs: 3.45 },
    migrations: {
        readable: true,
        latestMigration: '20261204000004-add-risk-signal-indexes.js',
        appliedCount: 16,
        pendingMigrations: [],
    },
    jobs: [
        {
            jobName: 'voucher_expiry_job',
            isDaily: true,
            overdue: true,
            failuresLast7Days: 2,
            lastRun: { startedAt: '2026-12-02T01:00:00.000Z', status: 'failed', errorMessage: 'SMTP gateway down' },
        },
        {
            jobName: 'monitoring_cleanup_job',
            isDaily: true,
            overdue: false,
            failuresLast7Days: 0,
            lastRun: { startedAt: '2026-12-04T02:00:00.000Z', status: 'succeeded', errorMessage: null },
        },
    ],
    errors: {
        totalLast24Hours: 3,
        windowMs: 86400000,
        hourly: [
            { hourStart: '2026-12-04T10:00:00.000Z', count: 1 },
            { hourStart: '2026-12-04T11:00:00.000Z', count: 2 },
        ],
        latest: [
            {
                id: 77,
                requestId: 'req-500-abc',
                route: '/api/v1/purchases',
                method: 'POST',
                status: 500,
                errorName: 'DatabaseError',
                message: 'Transient deadlock',
                stationId: 1,
                staffUserId: 4,
                occurredAt: '2026-12-04T11:45:00.000Z',
            },
        ],
    },
};

const SAMPLE_SMS = {
    evaluatedAt: '2026-12-04T12:00:00.000Z',
    today: { sent: 18, liveSent: 18, dryRun: 0, failed: 2, queued: 1, total: 21, failureRatePct: 9.52 },
    last7Days: { sent: 140, liveSent: 140, dryRun: 0, failed: 5, queued: 2, total: 147, failureRatePct: 3.4 },
    latestFailures: [
        {
            id: 41,
            stationId: 1,
            stationName: 'Ikeja Main',
            recipient: '08055551234',
            template: 'voucher_issued',
            attempts: 3,
            canRetry: true,
            errorMessage: 'Provider timeout',
            createdAt: '2026-12-04T10:30:00.000Z',
        },
        {
            id: 42,
            stationId: null,
            stationName: null,
            recipient: '08099990001',
            template: 'superadmin_otp',
            attempts: 6,
            canRetry: false,
            errorMessage: 'Max attempts reached',
            createdAt: '2026-12-04T09:15:00.000Z',
        },
    ],
};

const SAMPLE_OFFLINE = {
    evaluatedAt: '2026-12-04T12:00:00.000Z',
    totals: {
        totalPendingReviewCount: 3,
        stationsWithPendingCount: 1,
        oldestPendingAt: '2026-12-03T10:00:00.000Z',
        oldestAgeHours: 26,
    },
    byStation: [
        {
            stationId: 1,
            stationName: 'Ikeja Main',
            isActive: true,
            pendingReviewCount: 3,
            oldestPendingAt: '2026-12-03T10:00:00.000Z',
            oldestAgeHours: 26,
        },
    ],
};

// Matches live `platformHealthService.getNonSecretConfig()` and OpenAPI contract (apiRateLimit is an integer).
const SAMPLE_CONFIG = {
    runtime: {
        nodeEnv: 'production',
        logLevel: 'info',
        logHttp: true,
        dbLogSql: false,
        smsDryRun: false,
        apiRateLimit: 120,
        jwtAccessExpiry: '15m',
        jwtRefreshExpiryDays: 7,
    },
    platformSettings: {
        openingHourStart: 6,
        openingHourEnd: 22,
        stationHealthGreenMaxHours: 2,
        stationHealthAmberMaxHours: 6,
        reviewQueueAmberHours: 24,
        riskMaxOverridesPerDay: 3,
        riskMaxPlateFailsPerDay: 5,
        riskMaxVoidRatePct: 2.0,
        riskMaxFailedLoginsPerDay: 10,
        monitoringRetentionDays: 90,
    },
    stations: [
        { id: 1, name: 'Ikeja Main', isActive: true, readingsEnabled: true, maxNairaPerLitre: 50, maxPercent: 10 },
    ],
};

const SAMPLE_SIGNALS = {
    window: { days: 7, startDate: '2026-11-28', endDate: '2026-12-04' },
    thresholds: { riskMaxOverridesPerDay: 3, riskMaxPlateFailsPerDay: 5, riskMaxVoidRatePct: 2, riskMaxFailedLoginsPerDay: 10, openingHourStart: 6, openingHourEnd: 22 },
    totalSignals: 1,
    signals: [
        {
            rule: 'EXCESSIVE_FAILED_LOGINS',
            severity: 'high',
            summary: 'Tunde Supervisor had 12 failed logins on 2026-12-04 (limit 10/day)',
            observedValue: 12,
            threshold: 10,
            day: '2026-12-04',
            stationId: 1,
            stationName: 'Ikeja Main',
            staffUserId: 4,
            staffName: 'Tunde Supervisor',
            auditFilter: { actorId: 4, action: 'STAFF_LOGIN_FAILED', from: '2026-12-04', to: '2026-12-04' },
            auditQueryString: 'actorId=4&action=STAFF_LOGIN_FAILED&from=2026-12-04&to=2026-12-04',
        },
    ],
};

const SAMPLE_LOGINS = {
    days: 30,
    window: { startDate: '2026-11-05', endDate: '2026-12-04' },
    totals: { successfulLogins: 40, failedLogins: 12, lockouts: 1, otpFailures: 2 },
    byStation: [
        { stationId: null, stationName: 'Platform / Network', successfulLogins: 5, failedLogins: 0, lockouts: 0, otpFailures: 2 },
        { stationId: 1, stationName: 'Ikeja Main', successfulLogins: 35, failedLogins: 12, lockouts: 1, otpFailures: 0 },
    ],
    byUser: [
        {
            staffUserId: 4,
            fullName: 'Tunde Supervisor',
            phone: '08033330001',
            role: 'supervisor',
            stationId: 1,
            stationName: 'Ikeja Main',
            successfulLogins: 15,
            failedLogins: 12,
            lockouts: 1,
            otpFailures: 0,
            lastEventAt: '2026-12-04T11:00:00.000Z',
        },
    ],
};

const SAMPLE_AUDIT = {
    total: 100,
    page: 1,
    limit: 50,
    offset: 0,
    filters: {},
    logs: [
        {
            id: 901,
            actorId: 4,
            actor: { id: 4, fullName: 'Tunde Supervisor', role: 'supervisor', stationId: 1, stationName: 'Ikeja Main', maskedPhone: '***0001' },
            action: 'STAFF_LOGIN_FAILED',
            entity: 'StaffUser',
            entityId: '4',
            reason: null,
            ip: '10.0.0.5',
            createdAt: '2026-12-04T11:00:00.000Z',
        },
    ],
};

const SAMPLE_SETTINGS = {
    openingHourStart: 6,
    openingHourEnd: 22,
    stationHealthGreenMaxHours: 2,
    stationHealthAmberMaxHours: 6,
    reviewQueueAmberHours: 24,
    riskMaxOverridesPerDay: 3,
    riskMaxPlateFailsPerDay: 5,
    riskMaxVoidRatePct: 2.5,
    riskMaxFailedLoginsPerDay: 10,
    monitoringRetentionDays: 90,
    updatedBy: 99,
    updatedAt: '2026-12-04T09:00:00.000Z',
};

function createHarness(onRequest) {
    const recorded = [];
    const fetchMock = async (url, init = {}) => {
        const parsed = new URL(url);
        const body = init.body ? JSON.parse(init.body) : null;
        const entry = {
            method: init.method || 'GET',
            pathname: parsed.pathname,
            search: parsed.search,
            body,
            headers: init.headers || {},
        };
        recorded.push(entry);

        const custom = onRequest ? await onRequest(entry) : null;
        if (custom) {
            const ct = custom.contentType || 'application/json';
            // Use real Fetch Headers (case-insensitive) to match Node fetch runtime faithfully.
            const fetchHeaders = new Headers({ 'Content-Type': ct });
            for (const [k, v] of (custom.headers || [])) {
                fetchHeaders.set(k, v);
            }
            return {
                ok: custom.status >= 200 && custom.status < 300,
                status: custom.status,
                headers: fetchHeaders,
                json: async () => custom.body,
                text: async () => (custom.body === null ? null : (typeof custom.body === 'string' ? custom.body : JSON.stringify(custom.body))),
            };
        }

        return {
            ok: true,
            status: 200,
            headers: new Headers({ 'Content-Type': 'application/json' }),
            json: async () => ({ success: true, data: {} }),
            text: async () => JSON.stringify({ success: true, data: {} }),
        };
    };

    const apiClient = new ApiClient({ baseUrl: 'http://api.local/api/v1', fetch: fetchMock });
    const app = createApp({ apiClient, stationContextCacheTtlMs: 0 });
    return { app, recorded };
}

function baseAuthRouter({ pathname, body }) {
    if (pathname.endsWith('/auth/login')) {
        if (body.phone === '08099990001') {
            return { status: 200, body: { success: true, data: { status: 'otp_required', otpRequired: true, challengeToken: 'ch-w3', maskedPhone: '***0001' } } };
        }
        const roleMap = {
            '08011110001': { id: 2, fullName: 'Admin User', phone: '+2348011110001', role: 'admin', stationId: null },
            '08022220001': { id: 3, fullName: 'Manager User', phone: '+2348022220001', role: 'manager', stationId: 1 },
            '08033330001': { id: 4, fullName: 'Supervisor User', phone: '+2348033330001', role: 'supervisor', stationId: 1 },
        };
        const user = roleMap[body.phone];
        if (user) return { status: 200, body: { success: true, data: { user, accessToken: `${user.role}-jwt` } } };
    }
    if (pathname.endsWith('/auth/superadmin/verify-otp')) {
        return {
            status: 200,
            body: {
                success: true,
                data: {
                    user: { id: 99, fullName: 'Platform Owner', phone: '+2348099990001', role: 'superadmin', stationId: null },
                    accessToken: 'sa-jwt',
                },
            },
        };
    }
    return null;
}

async function loginSuperAdmin(app) {
    const agent = request.agent(app);
    const loginPage = await agent.get('/login');
    await agent.post('/login').type('form').send({ _csrf: extractCsrf(loginPage.text), phone: '08099990001', password: 'OwnerPassword123!' });
    const otpPage = await agent.get('/login/otp');
    await agent.post('/login/otp').type('form').send({ _csrf: extractCsrf(otpPage.text), otp: '123456' });
    return agent;
}

async function loginRole(app, phone) {
    const agent = request.agent(app);
    const loginPage = await agent.get('/login');
    await agent.post('/login').type('form').send({ _csrf: extractCsrf(loginPage.text), phone, password: 'StaffPassword123!' });
    return agent;
}

describe('Phase S6 Batch W3: Platform Health, Security/Audit/CSV/Risk Signals, and Settings (PA5-PA7)', () => {
    it('enforces unauth 302, non-superadmin 403 across all W3 GET & POST routes, and missing-CSRF 403 on all POSTs', async () => {
        const { app } = createHarness((req) => baseAuthRouter(req));
        const getRoutes = ['/platform/health', '/platform/security', '/platform/security/audit/export', '/platform/settings'];
        const postRoutes = ['/platform/health/sms/41/retry', '/platform/settings'];

        for (const route of getRoutes) {
            const unauth = await request(app).get(route).set('Accept', 'text/html');
            assert.equal(unauth.status, 302, `Expected 302 for unauth on ${route}`);
            assert.equal(unauth.headers.location, '/login');
        }

        for (const phone of ['08011110001', '08022220001', '08033330001']) {
            const agent = await loginRole(app, phone);
            const seed = await agent.get('/login');
            const csrf = extractCsrf(seed.text);
            for (const route of getRoutes) {
                const res = await agent.get(route).set('Accept', 'text/html');
                assert.equal(res.status, 403, `Expected 403 for ${phone} on GET ${route}`);
            }
            for (const route of postRoutes) {
                const res = await agent.post(route).type('form').send({ _csrf: csrf });
                assert.equal(res.status, 403, `Expected 403 for ${phone} on POST ${route}`);
            }
        }

        const saAgent = await loginSuperAdmin(app);
        for (const route of postRoutes) {
            const noCsrf = await saAgent.post(route).type('form').send({});
            assert.equal(noCsrf.status, 403, `Missing CSRF must return 403 on POST ${route}`);
        }
    });

    it('renders System Health (/platform/health) with queued SMS, integer apiRateLimit, platformSettings, retry failure flash, degraded DB, and partial degradation isolation', async () => {
        let failSms = false;
        let retryShouldFail = false;
        let dbDisconnected = false;
        const { app, recorded } = createHarness((req) => {
            const auth = baseAuthRouter(req);
            if (auth) return auth;
            if (req.pathname.endsWith('/platform/health')) {
                if (dbDisconnected) {
                    return {
                        status: 200,
                        body: {
                            success: true,
                            data: {
                                ...SAMPLE_HEALTH,
                                database: { connected: false, latencyMs: null },
                                migrations: { readable: false, latestMigration: null, appliedCount: null, pendingMigrations: null },
                                errors: { totalLast24Hours: null, windowMs: 86400000, hourly: [], latest: [] },
                            },
                        },
                    };
                }
                return { status: 200, body: { success: true, data: SAMPLE_HEALTH } };
            }
            if (req.pathname.endsWith('/platform/health/sms')) {
                if (failSms) return { status: 503, body: { success: false, message: 'SMS store timeout' } };
                return { status: 200, body: { success: true, data: SAMPLE_SMS } };
            }
            if (req.pathname.endsWith('/platform/health/offline')) return { status: 200, body: { success: true, data: SAMPLE_OFFLINE } };
            if (req.pathname.endsWith('/platform/health/config')) return { status: 200, body: { success: true, data: SAMPLE_CONFIG } };
            if (req.pathname.endsWith('/platform/health/sms/41/retry') && req.method === 'POST') {
                if (retryShouldFail) {
                    return { status: 200, body: { success: true, data: { id: 41, status: 'failed', attempts: 4, canRetry: true, errorMessage: 'Termii unreachable' } } };
                }
                return { status: 200, body: { success: true, data: { id: 41, status: 'sent', attempts: 4, canRetry: false } } };
            }
            return null;
        });

        const agent = await loginSuperAdmin(app);
        const page = await agent.get('/platform/health');
        assert.equal(page.status, 200);
        assert.ok(page.headers['cache-control']?.includes('no-store'));
        assert.ok(page.text.includes('http-equiv="refresh" content="60"'));
        assert.ok(page.text.includes('3.45 ms'));
        assert.ok(page.text.includes('OVERDUE'));
        assert.ok(page.text.includes('voucher_expiry_job'));
        assert.ok(page.text.includes('18 / 2 / 1'), 'Must display today sent / failed / queued (PA5-AC3)');
        assert.ok(page.text.includes('140 / 5 / 2'), 'Must display 7d sent / failed / queued (PA5-AC3)');
        assert.ok(page.text.includes('/platform/health/sms/41/retry'));
        assert.ok(page.text.includes('Not retryable'));
        assert.ok(page.text.includes('1 day 2 hrs'));
        assert.ok(page.text.includes('Transient deadlock'));
        assert.ok(page.text.includes('platform-bar-fill'));
        assert.ok(page.text.includes('120 req / min'), 'Must render integer apiRateLimit from live API contract');
        assert.ok(page.text.includes('90 days'), 'Must render read-only platformSettings in config view');
        assert.ok(page.text.includes('50.00'));
        assertZeroClientJs(page.text, '/platform/health');

        // Retry SMS POST succeeds and flashes green banner
        const csrf = extractCsrf(page.text);
        const retryRes = await agent.post('/platform/health/sms/41/retry').type('form').send({ _csrf: csrf });
        assert.equal(retryRes.status, 302);
        assert.equal(retryRes.headers.location, '/platform/health#sms-health');
        assert.ok(recorded.some((r) => r.pathname.endsWith('/platform/health/sms/41/retry') && r.method === 'POST'));
        const afterOkRetry = await agent.get('/platform/health');
        assert.ok(afterOkRetry.text.includes('alert-success'));

        // Retry SMS returning HTTP 200 with status: 'failed' flashes red error with errorMessage (Rule 3)
        retryShouldFail = true;
        const failedRetry = await agent.post('/platform/health/sms/41/retry').type('form').send({ _csrf: csrf });
        assert.equal(failedRetry.status, 302);
        const afterFailRetry = await agent.get('/platform/health');
        assert.ok(afterFailRetry.text.includes('alert-danger'));
        assert.ok(afterFailRetry.text.includes('Termii unreachable'));

        // Invalid SMS ID redirects safely without calling API
        const badRetry = await agent.post('/platform/health/sms/not-an-id/retry').type('form').send({ _csrf: csrf });
        assert.equal(badRetry.status, 302);
        assert.equal(badRetry.headers.location, '/platform/health#sms-health');

        // Degraded DB (`connected: false`, `latencyMs: null`, `totalLast24Hours: null`) renders Disconnected and '-'
        dbDisconnected = true;
        const dbDown = await agent.get('/platform/health');
        assert.equal(dbDown.status, 200);
        assert.ok(dbDown.text.includes('Disconnected'));
        assert.ok(dbDown.text.includes('Unreadable'));
        assert.ok(dbDown.text.includes('Latency: -'));
        dbDisconnected = false;

        // Partial degradation isolates SMS failure, keeps core health intact, and disables meta-refresh
        failSms = true;
        const degraded = await agent.get('/platform/health');
        assert.equal(degraded.status, 503);
        assert.ok(degraded.text.includes('voucher_expiry_job'), 'Core health must remain rendered when SMS sub-view degrades');
        assert.ok(degraded.text.includes('SMS health unavailable'));
        assert.ok(!degraded.text.includes('http-equiv="refresh"'), 'Degraded health page must not auto-refresh');
    });

    it('renders Security (/platform/security) with risk signals, login activity, pagination, partial degradation, and hardened CSV export', async () => {
        let exportMode = 'ok';
        let failStations = false;
        const { app, recorded } = createHarness((req) => {
            const auth = baseAuthRouter(req);
            if (auth) return auth;
            if (req.pathname.endsWith('/platform/security/audit')) return { status: 200, body: { success: true, data: SAMPLE_AUDIT } };
            if (req.pathname.endsWith('/platform/security/logins')) return { status: 200, body: { success: true, data: SAMPLE_LOGINS } };
            if (req.pathname.endsWith('/platform/security/risk-signals')) return { status: 200, body: { success: true, data: SAMPLE_SIGNALS } };
            if (req.pathname.endsWith('/platform/stations')) {
                if (failStations) return { status: 503, body: { success: false, message: 'Stations list down' } };
                return { status: 200, body: { success: true, data: { stations: [{ id: 1, name: 'Ikeja Main' }] } } };
            }
            if (req.pathname.endsWith('/platform/security/audit/export')) {
                if (exportMode === 'non-csv') {
                    return { status: 200, contentType: 'application/json', body: { unexpected: true } };
                }
                if (exportMode === 'dotdot') {
                    return {
                        status: 200,
                        contentType: 'text/csv; charset=utf-8',
                        headers: [
                            ['Content-Disposition', 'attachment; filename="..csv"'],
                            ['X-Export-Row-Count', 'not-a-number'],
                            ['X-Export-Truncated', 'invalid'],
                        ],
                        body: 'id,action\r\n901,STAFF_LOGIN_FAILED\r\n',
                    };
                }
                return {
                    status: 200,
                    contentType: 'text/csv; charset=utf-8',
                    headers: [
                        ['Content-Disposition', 'attachment; filename="audit-logs-2026-12-04.csv"'],
                        ['X-Export-Row-Count', '1'],
                        ['X-Export-Truncated', 'false'],
                    ],
                    body: 'id,action\r\n901,STAFF_LOGIN_FAILED\r\n',
                };
            }
            return null;
        });

        const agent = await loginSuperAdmin(app);
        const page = await agent.get('/platform/security?action=STAFF_LOGIN_FAILED&days=7');
        assert.equal(page.status, 200);
        assert.ok(page.text.includes('EXCESSIVE_FAILED_LOGINS'));
        assert.ok(page.text.includes('/platform/security?actorId=4&amp;action=STAFF_LOGIN_FAILED&amp;from=2026-12-04&amp;to=2026-12-04#audit-search'));
        assert.ok(page.text.includes('/platform/security/audit/export?action=STAFF_LOGIN_FAILED'));
        assert.ok(page.text.includes('Tunde Supervisor'));
        assert.ok(page.text.includes('days=7&amp;action=STAFF_LOGIN_FAILED&amp;page=2'), 'Audit pagination must preserve active filters');
        assertZeroClientJs(page.text, '/platform/security');

        // Out-of-range page clamping (?page=50 -> Previous points to page=2)
        const clamped = await agent.get('/platform/security?action=STAFF_LOGIN_FAILED&page=50');
        assert.equal(clamped.status, 200);
        assert.ok(clamped.text.includes('action=STAFF_LOGIN_FAILED&amp;page=2'));

        // Array query payloads must not crash
        const arrQuery = await agent.get('/platform/security?action[]=A&action[]=B&actorId[]=1&from[]=2026-12-01');
        assert.equal(arrQuery.status, 200);

        // Reversed date in audit search returns 400, hides Export CSV, omits pagination when total is null, and keeps Risk Signals
        const reversed = await agent.get('/platform/security?from=2026-12-10&to=2026-12-01&page=5');
        assert.equal(reversed.status, 400);
        assert.ok(reversed.text.includes('EXCESSIVE_FAILED_LOGINS'), 'Risk signals must remain rendered on bad audit date');
        assert.ok(reversed.text.includes('cannot be after'));
        assert.ok(reversed.text.includes('Fix filter errors to export CSV'));
        assert.ok(!reversed.text.includes('Page 5 of'), 'Pagination must not render when audit total is null');

        // Partial degradation when listStations fails surfaces visible error in #audit-search
        failStations = true;
        const degradedStations = await agent.get('/platform/security');
        assert.equal(degradedStations.status, 503);
        assert.ok(degradedStations.text.includes('Station filter list unavailable'));
        failStations = false;

        // CSV Export proxies mixed-case Fetch Headers, Cache-Control: no-store, and CSV body
        const csvRes = await agent.get('/platform/security/audit/export?action=STAFF_LOGIN_FAILED');
        assert.equal(csvRes.status, 200);
        assert.ok(csvRes.headers['content-type'].includes('text/csv'));
        assert.equal(csvRes.headers['content-disposition'], 'attachment; filename="audit-logs-2026-12-04.csv"');
        assert.ok(csvRes.headers['cache-control'].includes('no-store'));
        assert.equal(csvRes.headers['x-export-row-count'], '1');
        assert.equal(csvRes.headers['x-export-truncated'], 'false');
        assert.ok(csvRes.text.includes('901,STAFF_LOGIN_FAILED'));
        const expCall = recorded.find((r) => r.pathname.endsWith('/platform/security/audit/export'));
        assert.equal(expCall.headers.Accept, 'text/csv');

        // `..csv` filename falls back to `audit-logs.csv` and invalid X-Export-* headers are dropped
        exportMode = 'dotdot';
        const safeFallback = await agent.get('/platform/security/audit/export');
        assert.equal(safeFallback.status, 200);
        assert.equal(safeFallback.headers['content-disposition'], 'attachment; filename="audit-logs.csv"');
        assert.equal(safeFallback.headers['x-export-row-count'], undefined);
        assert.equal(safeFallback.headers['x-export-truncated'], undefined);

        // Non-CSV upstream response flashes error instead of returning an empty 200 CSV (Rule 3)
        exportMode = 'non-csv';
        const nonCsv = await agent.get('/platform/security/audit/export');
        assert.equal(nonCsv.status, 302);
        assert.equal(nonCsv.headers.location, '/platform/security#audit-search');

        // Invalid calendar date on export redirects safely back to /platform/security#audit-search
        const badExport = await agent.get('/platform/security/audit/export?from=2026-02-30');
        assert.equal(badExport.status, 302);
        assert.equal(badExport.headers.location, '/platform/security#audit-search');
    });

    it('renders Platform Settings (PA7), handles GET 500, validates numeric/cross-field bounds & D31 reason, handles REAUTH_REQUIRED, and updates settings', async () => {
        let requireReauth = true;
        let failGet500 = false;
        const { app, recorded } = createHarness((req) => {
            const auth = baseAuthRouter(req);
            if (auth) return auth;
            if (req.pathname.endsWith('/platform/settings') && req.method === 'GET') {
                if (failGet500) return { status: 500, body: { success: false, message: 'Settings DB error' } };
                return { status: 200, body: { success: true, data: { settings: SAMPLE_SETTINGS } } };
            }
            if (req.pathname.endsWith('/platform/settings') && req.method === 'PATCH') {
                if (requireReauth) {
                    return { status: 401, body: { success: false, code: 'REAUTH_REQUIRED', message: 'Confirm password' } };
                }
                return { status: 200, body: { success: true, data: { settings: { ...SAMPLE_SETTINGS, ...req.body } } } };
            }
            return null;
        });

        const agent = await loginSuperAdmin(app);

        // Degraded GET 500 renders cleanly without crashing
        failGet500 = true;
        const errPage = await agent.get('/platform/settings');
        assert.equal(errPage.status, 500);
        assert.ok(errPage.text.includes('temporarily unavailable'));
        failGet500 = false;

        const page = await agent.get('/platform/settings');
        assert.equal(page.status, 200);
        assert.ok(page.text.includes('value="2.5"'));
        assert.ok(page.text.includes('value="90"'));
        assertZeroClientJs(page.text, '/platform/settings');

        const csrf = extractCsrf(page.text);
        const validPayload = {
            _csrf: csrf,
            openingHourStart: '6',
            openingHourEnd: '22',
            stationHealthGreenMaxHours: '3',
            stationHealthAmberMaxHours: '8',
            reviewQueueAmberHours: '24',
            riskMaxOverridesPerDay: '4',
            riskMaxPlateFailsPerDay: '6',
            riskMaxVoidRatePct: '2.75',
            riskMaxFailedLoginsPerDay: '12',
            monitoringRetentionDays: '120',
            reason: 'Quarterly review of station health and risk thresholds',
        };

        // Short reason -> 422 preserving entered values
        const shortReason = await agent.post('/platform/settings').type('form').send({ ...validPayload, reason: 'short' });
        assert.equal(shortReason.status, 422);
        assert.ok(shortReason.text.includes('value="120"'));

        // Cross-field openingHourEnd <= openingHourStart -> 400
        const badHours = await agent.post('/platform/settings').type('form').send({ ...validPayload, openingHourStart: '22', openingHourEnd: '6' });
        assert.equal(badHours.status, 400);
        assert.ok(badHours.text.includes('greater than Opening Hour Start'));

        // Cross-field amber <= green -> 400
        const badHealth = await agent.post('/platform/settings').type('form').send({ ...validPayload, stationHealthGreenMaxHours: '10', stationHealthAmberMaxHours: '6' });
        assert.equal(badHealth.status, 400);
        assert.ok(badHealth.text.includes('greater than Green Max Hours'));

        // Array payload -> 400 (never 500)
        const arrPost = await agent.post('/platform/settings').type('form').send(
            `_csrf=${encodeURIComponent(csrf)}&openingHourStart[]=6&openingHourStart[]=7&reason=Valid+audit+reason+string`,
        );
        assert.equal(arrPost.status, 400);

        // REAUTH_REQUIRED -> redirects to /platform/reauth?returnTo=%2Fplatform%2Fsettings
        const reauthRes = await agent.post('/platform/settings').type('form').send(validPayload);
        assert.equal(reauthRes.status, 302);
        assert.equal(reauthRes.headers.location, '/platform/reauth?returnTo=%2Fplatform%2Fsettings');

        // Success after reauth -> sends numeric PATCH body and redirects with success flash
        requireReauth = false;
        const okRes = await agent.post('/platform/settings').type('form').send(validPayload);
        assert.equal(okRes.status, 302);
        assert.equal(okRes.headers.location, '/platform/settings');
        const patchCall = recorded.find((r) => r.pathname.endsWith('/platform/settings') && r.method === 'PATCH');
        assert.equal(patchCall.body.monitoringRetentionDays, 120);
        assert.equal(patchCall.body.riskMaxVoidRatePct, 2.75);
        assert.equal(patchCall.body.reason, 'Quarterly review of station health and risk thresholds');
    });
});
