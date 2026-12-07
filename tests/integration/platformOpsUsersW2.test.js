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

const SAMPLE_OVERVIEW = {
    range: 'today',
    window: { startDate: '2026-12-04', endDate: '2026-12-04' },
    totals: {
        activeStationsCount: 2,
        totalStationsCount: 2,
        litresByProduct: { PMS: 450.5, AGO: 120, total: 570.5 },
        fillsCount: 14,
        discountNairaByType: { voucher: 5000, naira_per_litre: 2000, percent_off: 500, total: 7500 },
        activeFleetsCount: 18,
        vouchersIssuedCount: 3,
        vouchersRedeemedCount: 1,
        offlinePendingReviewCount: 2,
        openReconciliationFlagsCount: 1,
        volumeWatchUncontacted48hCount: 4,
    },
    byStation: [
        {
            stationId: 1,
            stationName: 'Ikeja Main',
            isActive: true,
            readingsEnabled: true,
            litresByProduct: { PMS: 300.5, AGO: 80, total: 380.5 },
            fillsCount: 10,
            discountNairaByType: { voucher: 5000, naira_per_litre: 1000, percent_off: 0, total: 6000 },
            activeFleetsCount: 12,
            vouchersIssuedCount: 2,
            vouchersRedeemedCount: 1,
            offlinePendingReviewCount: 2,
            openReconciliationFlagsCount: 1,
            volumeWatchUncontacted48hCount: 3,
        },
        {
            stationId: 2,
            stationName: 'Lekki Express',
            isActive: true,
            readingsEnabled: false,
            litresByProduct: { PMS: 150, AGO: 40, total: 190 },
            fillsCount: 4,
            discountNairaByType: { voucher: 0, naira_per_litre: 1000, percent_off: 500, total: 1500 },
            activeFleetsCount: 6,
            vouchersIssuedCount: 1,
            vouchersRedeemedCount: 0,
            offlinePendingReviewCount: 0,
            openReconciliationFlagsCount: 0,
            volumeWatchUncontacted48hCount: 1,
        },
    ],
};

const SAMPLE_FILLS = {
    limit: 50,
    count: 1,
    fills: [
        {
            id: 501,
            stationId: 1,
            stationName: 'Ikeja Main',
            purchasedAt: '2026-12-04T11:30:00.000Z',
            stickerNumber: '1234',
            plateNumber: 'KJA-123AA',
            fleetCompanyName: 'Alpha Logistics',
            product: 'PMS',
            litres: 50.25,
            discountType: 'naira_per_litre',
            discountAmount: 1000,
            netAmount: 44000,
            status: 'valid',
            reviewStatus: 'none',
            staffName: 'Tunde Supervisor',
        },
    ],
};

const SAMPLE_STATIONS = {
    evaluatedAt: '2026-12-04T12:00:00.000Z',
    thresholds: {
        openingHourStart: 6,
        openingHourEnd: 22,
        stationHealthGreenMaxHours: 4,
        stationHealthAmberMaxHours: 12,
        reviewQueueAmberHours: 24,
    },
    stations: [
        {
            id: 1,
            name: 'Ikeja Main',
            address: '10 Allen Ave',
            isActive: true,
            readingsEnabled: true,
            health: {
                status: 'green',
                openingHoursSinceLastFill: 1.5,
                lastFillAt: '2026-12-04T11:30:00.000Z',
                pendingReviewCount: 0,
                reasons: [],
            },
        },
        {
            id: 2,
            name: 'Lekki Express',
            address: 'Km 14 Lekki',
            isActive: false,
            readingsEnabled: false,
            health: {
                status: 'red',
                openingHoursSinceLastFill: null,
                lastFillAt: null,
                pendingReviewCount: 2,
                reasons: ['Station is deactivated'],
            },
        },
    ],
};

// Matches OpenAPI `DailySummaryReport` and `ReadOnlyStationViewResponse` exactly.
const SAMPLE_STATION_VIEW = {
    readOnly: true,
    date: '2026-12-04',
    station: SAMPLE_STATIONS.stations[0],
    todaySummary: {
        date: '2026-12-04',
        fleetLitres: { PMS: 300.5, AGO: 80, total: 380.5 },
        fillsCount: 10,
        discountCard: { totalDiscountAmount: 6000 },
        vouchers: {
            issued: { count: 2, litres: 50 },
            redeemed: { count: 1, litres: 25, nairaValue: 5000 },
            expired: { count: 0, litres: 0 },
        },
        offlinePendingReviewCount: 1,
    },
    recentFills: SAMPLE_FILLS.fills,
    reviewQueue: [
        {
            id: 502,
            purchasedAt: '2026-12-04T08:00:00.000Z',
            plateNumber: 'LSD-999BB',
            product: 'AGO',
            litres: 40,
            staffName: 'Tunde Supervisor',
            reviewReason: 'Offline sync backdated 6h',
        },
    ],
    readingsStatus: {
        readingsEnabled: true,
        latestPumpReadingDate: '2026-12-01',
        latestTankReadingDate: '2026-12-01',
        readingsOverdue: true,
        openReconciliationFlagsCount: 1,
        openReconciliationFlags: [
            {
                id: 88,
                date: '2026-12-01',
                product: 'PMS',
                type: 'pump_vs_tank_variance',
                expected: 1200,
                actual: 1120,
                status: 'open',
                explanation: '80L variance pending meter audit',
            },
        ],
    },
    campaigns: [{ id: 10, name: 'December Bonus', product: 'PMS', rewardType: 'naira_per_litre', status: 'active' }],
    volumeWatch: {
        rows: [
            { fleetAccountId: 7, companyName: 'Beta Haulage', ownerName: 'Chidi', ownerPhone: '08055551234', dropPct: 42.5, needsContact: true },
        ],
    },
};

const SAMPLE_USERS = [
    {
        id: 10,
        fullName: 'Amina Manager',
        phone: '08022220010',
        role: 'manager',
        stationId: 1,
        stationName: 'Ikeja Main',
        isActive: true,
        mustChangePassword: false,
        lastLoginAt: '2026-12-04T09:00:00.000Z',
        failedLoginCount: 1,
        otpFailedCount: 0,
        lockedUntil: null,
        isLocked: false,
        activeSessionsCount: 2,
    },
    {
        id: 99,
        fullName: 'Platform Owner',
        phone: '08099990001',
        role: 'superadmin',
        stationId: null,
        stationName: null,
        isActive: true,
        mustChangePassword: false,
        lastLoginAt: '2026-12-04T11:00:00.000Z',
        failedLoginCount: 0,
        otpFailedCount: 0,
        lockedUntil: null,
        isLocked: false,
        activeSessionsCount: 1,
    },
];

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
            return {
                ok: custom.status >= 200 && custom.status < 300,
                status: custom.status,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => custom.body,
                text: async () => JSON.stringify(custom.body),
            };
        }

        return {
            ok: true,
            status: 200,
            headers: new Map([['content-type', 'application/json']]),
            json: async () => ({ success: true, data: {} }),
            text: async () => JSON.stringify({ success: true, data: {} }),
        };
    };

    const apiClient = new ApiClient({ baseUrl: 'http://api.local/api/v1', fetch: fetchMock });
    const app = createApp({ apiClient, stationContextCacheTtlMs: 0 });
    return { app, recorded };
}

async function loginSuperAdmin(app) {
    const agent = request.agent(app);
    const loginPage = await agent.get('/login');
    await agent.post('/login').type('form').send({
        _csrf: extractCsrf(loginPage.text),
        phone: '08099990001',
        password: 'OwnerPassword123!',
    });
    const otpPage = await agent.get('/login/otp');
    await agent.post('/login/otp').type('form').send({
        _csrf: extractCsrf(otpPage.text),
        otp: '123456',
    });
    return agent;
}

async function loginRole(app, phone) {
    const agent = request.agent(app);
    const loginPage = await agent.get('/login');
    await agent.post('/login').type('form').send({
        _csrf: extractCsrf(loginPage.text),
        phone,
        password: 'StaffPassword123!',
    });
    return agent;
}

function baseAuthRouter({ pathname, body }) {
    if (pathname.endsWith('/auth/login')) {
        if (body.phone === '08099990001') {
            return {
                status: 200,
                body: { success: true, data: { status: 'otp_required', otpRequired: true, challengeToken: 'ch-1', maskedPhone: '***0001' } },
            };
        }
        const roleMap = {
            '08011110001': { id: 2, fullName: 'Admin User', phone: '+2348011110001', role: 'admin', stationId: null },
            '08022220001': { id: 3, fullName: 'Manager User', phone: '+2348022220001', role: 'manager', stationId: 1 },
            '08033330001': { id: 4, fullName: 'Supervisor User', phone: '+2348033330001', role: 'supervisor', stationId: 1 },
        };
        const user = roleMap[body.phone];
        if (user) {
            return { status: 200, body: { success: true, data: { user, accessToken: `${user.role}-jwt` } } };
        }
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

describe('Phase S6 Batch W2: Platform Overview, Stations & Health, Read-Only Station View, and User Management', () => {
    it('enforces unauthenticated 302 redirect, non-superadmin 403 on GET & POST, and CSRF 403', async () => {
        const { app } = createHarness((req) => baseAuthRouter(req));
        const getRoutes = ['/platform', '/platform/stations', '/platform/stations/1/view', '/platform/users', '/platform/users/new', '/platform/users/10'];
        const postRoutes = [
            '/platform/stations/1/status',
            '/platform/users/new',
            '/platform/users/10/role-station',
            '/platform/users/10/status',
            '/platform/users/10/reset-password',
            '/platform/users/10/force-logout',
            '/platform/users/10/unlock',
        ];

        // Unauthenticated -> 302 /login
        for (const route of getRoutes) {
            const unauth = await request(app).get(route).set('Accept', 'text/html');
            assert.equal(unauth.status, 302, `Expected 302 for unauth on ${route}`);
            assert.equal(unauth.headers.location, '/login');
        }

        // Admin, Manager, Supervisor -> 403 on all W2 GET and POST routes
        for (const phone of ['08011110001', '08022220001', '08033330001']) {
            const agent = await loginRole(app, phone);
            const seed = await agent.get('/login');
            const csrf = extractCsrf(seed.text);
            for (const route of getRoutes) {
                const res = await agent.get(route).set('Accept', 'text/html');
                assert.equal(res.status, 403, `Expected 403 for ${phone} on GET ${route}`);
            }
            for (const route of postRoutes) {
                const res = await agent.post(route).type('form').send({ _csrf: csrf, reason: 'Valid length audit reason' });
                assert.equal(res.status, 403, `Expected 403 for ${phone} on POST ${route}`);
            }
        }

        // Missing CSRF token on POST -> 403 even for Super Admin
        const saAgent = await loginSuperAdmin(app);
        const noCsrf = await saAgent.post('/platform/stations/1/status').type('form').send({
            isActive: 'false',
            reason: 'Missing CSRF should be blocked',
        });
        assert.equal(noCsrf.status, 403);
    });

    it('renders Overview (/platform) with 60s refresh, per-station discount breakdown, isolated date errors, degraded 500 (no refresh), and zero JS', async () => {
        let failOverview500 = false;
        const { app, recorded } = createHarness((req) => {
            const auth = baseAuthRouter(req);
            if (auth) return auth;
            if (req.pathname.endsWith('/platform/overview')) {
                if (failOverview500) {
                    return { status: 500, body: { success: false, message: 'DB failure' } };
                }
                return { status: 200, body: { success: true, data: SAMPLE_OVERVIEW } };
            }
            if (req.pathname.endsWith('/platform/fills/live')) {
                return { status: 200, body: { success: true, data: SAMPLE_FILLS } };
            }
            return null;
        });

        const agent = await loginSuperAdmin(app);
        const res = await agent.get('/platform?range=7d&stationId=1&product=PMS&discountType=campaign&from=2026-12-01&to=2026-12-04');
        assert.equal(res.status, 200);
        assert.ok(res.headers['cache-control']?.includes('no-store'));
        assert.ok(res.text.includes('http-equiv="refresh" content="60"'));
        assert.ok(res.text.includes('Ikeja Main'));
        assert.ok(res.text.includes('Vouchers ₦5,000.00'));
        assert.ok(res.text.includes('Alpha Logistics'));
        assert.ok(res.text.includes('KJA-123AA'));
        assertZeroClientJs(res.text, '/platform');

        const overviewCall = recorded.find((r) => r.pathname.endsWith('/platform/overview'));
        assert.equal(overviewCall.search, '?range=7d');
        const fillsCall = recorded.find((r) => r.pathname.endsWith('/platform/fills/live'));
        assert.ok(fillsCall.search.includes('stationId=1'));
        assert.ok(fillsCall.search.includes('product=PMS'));
        assert.ok(fillsCall.search.includes('discountType=campaign'));

        // Reversed dates & invalid calendar date (2026-02-30) preserve overview + stationId, show inline fillsError, and disable meta-refresh
        const reversed = await agent.get('/platform?range=7d&stationId=1&from=2026-12-10&to=2026-12-01');
        assert.equal(reversed.status, 400);
        assert.ok(reversed.text.includes('Ikeja Main'), 'Overview must remain intact when live fills date filter is reversed');
        assert.ok(reversed.text.includes('option value="1" selected'), 'stationId filter must be preserved');
        assert.ok(reversed.text.includes('cannot be after'));
        assert.ok(!reversed.text.includes('http-equiv="refresh"'), 'Error render must not auto-refresh');

        const invalidCal = await agent.get('/platform?from=2026-02-30');
        assert.equal(invalidCal.status, 400);
        assert.ok(invalidCal.text.includes('Invalid date'));

        // Array query payloads must not crash
        const arrQuery = await agent.get('/platform?stationId[]=1&stationId[]=2&product[]=PMS&from[]=2026-12-01');
        assert.equal(arrQuery.status, 200);

        // Upstream 500 renders degraded error cleanly with zero meta-refresh
        failOverview500 = true;
        const degraded = await agent.get('/platform');
        assert.equal(degraded.status, 500);
        assert.ok(degraded.text.includes('temporarily unavailable'));
        assert.ok(!degraded.text.includes('http-equiv="refresh"'));
    });

    it('renders Stations & Health without mid-typing refresh, invalidates station context cache, and enforces D31 reason + REAUTH_REQUIRED', async () => {
        let requireReauth = true;
        let cacheInvalidatedCount = 0;
        const { app, recorded } = createHarness((req) => {
            const auth = baseAuthRouter(req);
            if (auth) return auth;
            if (req.pathname.endsWith('/platform/stations') && req.method === 'GET') {
                return { status: 200, body: { success: true, data: SAMPLE_STATIONS } };
            }
            if (req.pathname.endsWith('/platform/stations/1/status') && req.method === 'POST') {
                if (requireReauth) {
                    return { status: 401, body: { success: false, code: 'REAUTH_REQUIRED', message: 'Recent password confirmation required' } };
                }
                return { status: 200, body: { success: true, data: { station: { id: 1, isActive: false }, revokedStaffSessions: 3 } } };
            }
            return null;
        });

        const origInvalidate = app.locals.invalidateStationContextCache;
        app.locals.invalidateStationContextCache = () => {
            cacheInvalidatedCount += 1;
            origInvalidate?.();
        };

        const agent = await loginSuperAdmin(app);
        const page = await agent.get('/platform/stations');
        assert.equal(page.status, 200);
        assert.ok(!page.text.includes('http-equiv="refresh"'), 'Stations page with inline forms must not auto-refresh mid-typing');
        assert.ok(page.text.includes('Refresh Health'));
        assert.ok(page.text.includes('health-green'));
        assert.ok(page.text.includes('health-red'));
        assert.ok(page.text.includes('Station is deactivated'));
        assertZeroClientJs(page.text, '/platform/stations');

        const csrf = extractCsrf(page.text);

        // Invalid station ID
        const badId = await agent.post('/platform/stations/abc/status').type('form').send({
            _csrf: csrf,
            isActive: 'false',
            reason: 'Valid length audit reason here',
        });
        assert.equal(badId.status, 302);
        assert.equal(badId.headers.location, '/platform/stations');

        // Short reason rejected before hitting API
        const shortRes = await agent.post('/platform/stations/1/status').type('form').send({
            _csrf: csrf,
            isActive: 'false',
            reason: 'too short',
        });
        assert.equal(shortRes.status, 302);
        assert.equal(shortRes.headers.location, '/platform/stations');
        assert.ok(!recorded.some((r) => r.pathname.endsWith('/platform/stations/1/status')));

        // REAUTH_REQUIRED redirects to /platform/reauth?returnTo=%2Fplatform%2Fstations
        const reauthRes = await agent.post('/platform/stations/1/status').type('form').send({
            _csrf: csrf,
            isActive: 'false',
            reason: 'Planned pump maintenance shutdown for 2 days',
        });
        assert.equal(reauthRes.status, 302);
        assert.equal(reauthRes.headers.location, '/platform/reauth?returnTo=%2Fplatform%2Fstations');

        // Success after reauth invalidates Admin station context cache
        requireReauth = false;
        const okRes = await agent.post('/platform/stations/1/status').type('form').send({
            _csrf: csrf,
            isActive: 'false',
            reason: 'Planned pump maintenance shutdown for 2 days',
        });
        assert.equal(okRes.status, 302);
        assert.equal(okRes.headers.location, '/platform/stations');
        assert.equal(cacheInvalidatedCount, 1);
        const afterPage = await agent.get('/platform/stations');
        assert.ok(afterPage.text.includes('3 staff session(s) revoked'));
    });

    it('renders Read-Only Station View (D32) with exact OpenAPI summary fields, overdue/flags, zero POST forms, and HTML + JSON 403 on write attempts', async () => {
        const { app, recorded } = createHarness((req) => {
            const auth = baseAuthRouter(req);
            if (auth) return auth;
            if (req.pathname.endsWith('/platform/stations/1/view')) {
                return { status: 200, body: { success: true, data: SAMPLE_STATION_VIEW } };
            }
            return null;
        });

        const agent = await loginSuperAdmin(app);
        const page = await agent.get('/platform/stations/1/view?date=2026-12-04');
        assert.equal(page.status, 200);
        assert.ok(page.text.includes('Read-Only Station View'));
        assert.ok(page.text.includes('₦6,000.00'), 'Must render todaySummary.discountCard.totalDiscountAmount');
        assert.ok(page.text.includes('2 / 1'), 'Must render vouchers.issued.count / vouchers.redeemed.count');
        assert.ok(page.text.includes('Overdue'), 'Must render readingsOverdue status');
        assert.ok(page.text.includes('80L variance pending meter audit'), 'Must render openReconciliationFlags');
        assert.ok(page.text.includes('December Bonus'));
        assert.ok(page.text.includes('Beta Haulage'));
        assert.ok(page.text.includes('Offline sync backdated 6h'));
        assertZeroClientJs(page.text, '/platform/stations/1/view');

        // Confirm zero operational POST forms inside <main>
        const mainSection = page.text.split('<main')[1] || '';
        assert.ok(!/method="POST"/i.test(mainSection), 'Read-only station view main content must contain zero POST forms (D32)');

        const viewCall = recorded.find((r) => r.pathname.endsWith('/platform/stations/1/view'));
        assert.equal(viewCall.headers['X-Platform-View'], 'readonly');

        // Invalid ID & invalid calendar date return 400
        assert.equal((await agent.get('/platform/stations/bad-id/view')).status, 400);
        assert.equal((await agent.get('/platform/stations/1/view?date=2026-02-30')).status, 400);

        // Attempting a POST directly against /platform/stations/1/view returns 403 for both JSON and HTML
        // and HTML error renders Platform layout with ZERO <script> tags (D34)
        const csrf = extractCsrf(page.text);
        const writeJson = await agent
            .post('/platform/stations/1/view')
            .set('Accept', 'application/json')
            .type('form')
            .send({ _csrf: csrf, action: 'approve' });
        assert.equal(writeJson.status, 403);
        assert.equal(writeJson.body.code, 'READ_ONLY_VIEW');

        const writeHtml = await agent
            .post('/platform/stations/1/view')
            .set('Accept', 'text/html')
            .type('form')
            .send({ _csrf: csrf, action: 'approve' });
        assert.equal(writeHtml.status, 403);
        assert.ok(writeHtml.text.includes('Read-Only View'));
        assert.ok(writeHtml.text.includes('platform-header'), 'Platform errors must render Platform layout');
        assert.ok(writeHtml.text.includes('Return to Platform'));
        assertZeroClientJs(writeHtml.text, 'POST /platform/stations/1/view 403 HTML');

        // Invalid stationId on Overview returns 400 inline fillsError (not silent coercion) and omits auto-refresh subtitle
        const badStOverview = await agent.get('/platform?stationId=abc');
        assert.equal(badStOverview.status, 400);
        assert.ok(badStOverview.text.includes('Station filter must be a valid station ID'));
        assert.ok(!badStOverview.text.includes('Auto-refreshes every'));
    });

    it('renders Users pagination + filter preservation, Add Staff User validation + REAUTH_REQUIRED, one-time temp password (no-store & encrypted cookie), and PA2-AC4 self-guard', async () => {
        let reauthOnCreateSa = true;
        let reauthOnUserStatus = true;
        const { app, recorded } = createHarness((req) => {
            const auth = baseAuthRouter(req);
            if (auth) return auth;
            if (req.pathname.endsWith('/platform/users') && req.method === 'GET') {
                return { status: 200, body: { success: true, data: { users: SAMPLE_USERS, total: 50, page: 1, limit: 25 } } };
            }
            if (req.pathname.endsWith('/platform/stations') && req.method === 'GET') {
                return { status: 200, body: { success: true, data: SAMPLE_STATIONS } };
            }
            if (req.pathname.endsWith('/platform/users') && req.method === 'POST') {
                if (req.body.role === 'superadmin' && reauthOnCreateSa) {
                    return { status: 401, body: { success: false, code: 'REAUTH_REQUIRED', message: 'Re-auth required' } };
                }
                return { status: 201, body: { success: true, data: { user: { id: 10, fullName: req.body.fullName, role: req.body.role } } } };
            }
            if (req.pathname.endsWith('/platform/users/10') && req.method === 'GET') {
                return { status: 200, body: { success: true, data: { user: SAMPLE_USERS[0] } } };
            }
            if (req.pathname.endsWith('/platform/users/99') && req.method === 'GET') {
                return { status: 200, body: { success: true, data: { user: SAMPLE_USERS[1] } } };
            }
            if (req.pathname.endsWith('/platform/users/10/role-station') && req.method === 'PATCH') {
                return { status: 200, body: { success: true, data: { user: { ...SAMPLE_USERS[0], role: 'admin', stationId: null } } } };
            }
            if (req.pathname.endsWith('/platform/users/10/status') && req.method === 'POST') {
                if (reauthOnUserStatus) {
                    return { status: 401, body: { success: false, code: 'REAUTH_REQUIRED', message: 'Re-auth required' } };
                }
                return { status: 200, body: { success: true, data: { user: { ...SAMPLE_USERS[0], isActive: false } } } };
            }
            if (req.pathname.endsWith('/platform/users/10/reset-password') && req.method === 'POST') {
                return { status: 200, body: { success: true, data: { temporaryPassword: 'TempPass94Xy', smsDelivered: true } } };
            }
            if (req.pathname.endsWith('/platform/users/10/force-logout') && req.method === 'POST') {
                return { status: 200, body: { success: true, data: { revokedSessionsCount: 2 } } };
            }
            if (req.pathname.endsWith('/platform/users/10/unlock') && req.method === 'POST') {
                return { status: 200, body: { success: true, data: { user: SAMPLE_USERS[0] } } };
            }
            return null;
        });

        const agent = await loginSuperAdmin(app);

        // 1. Users list pagination preserves active filters & clamps out-of-range page=50 back to page=2
        const listPage = await agent.get('/platform/users?role=manager&q=Amina');
        assert.equal(listPage.status, 200);
        assert.ok(listPage.text.includes('Amina Manager'));
        assert.ok(listPage.text.includes('08022220010'));
        assert.ok(listPage.text.includes('q=Amina&amp;role=manager&amp;page=2'), 'Next link must preserve active filters');
        assertZeroClientJs(listPage.text, '/platform/users');

        const outOfRange = await agent.get('/platform/users?role=manager&page=50');
        assert.equal(outOfRange.status, 200);
        assert.ok(outOfRange.text.includes('role=manager&amp;page=2'), 'Out-of-range page must clamp Previous link to totalPages');

        // 2. Add Staff User validation, array body hardening, REAUTH_REQUIRED on superadmin, & creation
        const newPage = await agent.get('/platform/users/new');
        assert.equal(newPage.status, 200);
        assertZeroClientJs(newPage.text, '/platform/users/new');
        const newCsrf = extractCsrf(newPage.text);

        // Array payload on role must return 400 (never 500)
        const arrRole = await agent.post('/platform/users/new').type('form').send(
            `_csrf=${encodeURIComponent(newCsrf)}&fullName=Test&phone=08012345678&password=StrongPassword9!&role[]=admin&role[]=superadmin`,
        );
        assert.equal(arrRole.status, 400);

        // Admin with a stationId selected -> 400 mismatch
        const adminWithStation = await agent.post('/platform/users/new').type('form').send({
            _csrf: newCsrf,
            fullName: 'Bad Admin',
            phone: '08099990003',
            password: 'StrongPassword9!',
            role: 'admin',
            stationId: '1',
        });
        assert.equal(adminWithStation.status, 400);
        assert.ok(!adminWithStation.text.includes('StrongPassword9!'));

        // Super Admin creation without 10-char reason -> 422
        const saShortReason = await agent.post('/platform/users/new').type('form').send({
            _csrf: newCsrf,
            fullName: 'Second Owner',
            phone: '08099990002',
            password: 'StrongPassword9!',
            role: 'superadmin',
            stationId: '',
            reason: 'short',
        });
        assert.equal(saShortReason.status, 422);
        assert.ok(!saShortReason.text.includes('StrongPassword9!'), 'Password must never be re-populated in form');

        // Super Admin creation with REAUTH_REQUIRED -> redirects to /platform/reauth?returnTo=%2Fplatform%2Fusers%2Fnew
        const saReauth = await agent.post('/platform/users/new').type('form').send({
            _csrf: newCsrf,
            fullName: 'Second Owner',
            phone: '08099990002',
            password: 'StrongPassword9!',
            role: 'superadmin',
            stationId: '',
            reason: 'Adding backup business owner per D29 quorum policy',
        });
        assert.equal(saReauth.status, 302);
        assert.equal(saReauth.headers.location, '/platform/reauth?returnTo=%2Fplatform%2Fusers%2Fnew');
        reauthOnCreateSa = false;

        // Valid manager creation -> redirects to /platform/users/10
        const okCreate = await agent.post('/platform/users/new').type('form').send({
            _csrf: newCsrf,
            fullName: 'Amina Manager',
            phone: '08022220010',
            password: 'StrongPassword9!',
            role: 'manager',
            stationId: '1',
            mustChangePassword: '1',
        });
        assert.equal(okCreate.status, 302);
        assert.equal(okCreate.headers.location, '/platform/users/10');
        const createCalls = recorded.filter((r) => r.method === 'POST' && r.body?.fullName === 'Amina Manager');
        assert.equal(createCalls.at(-1).body.mustChangePassword, true, 'Ticked box forces a password change at first sign-in');

        // Unticked box sends mustChangePassword: false
        await agent.post('/platform/users/new').type('form').send({
            _csrf: newCsrf,
            fullName: 'Kemi Supervisor',
            phone: '08022220011',
            password: 'StrongPassword9!',
            role: 'supervisor',
            stationId: '1',
        });
        const untickedCall = recorded.filter((r) => r.method === 'POST' && r.body?.fullName === 'Kemi Supervisor').at(-1);
        assert.equal(untickedCall.body.mustChangePassword, false);

        // 3. User Detail & Reset Password one-time display (no-store + encrypted cookie)
        const detail1 = await agent.get('/platform/users/10');
        assert.equal(detail1.status, 200);
        assert.ok(detail1.text.includes('Amina Manager'));
        assert.ok(detail1.text.includes('(Inactive)'));
        assert.ok(detail1.text.includes('/platform/users/10/reset-password'));
        assertZeroClientJs(detail1.text, '/platform/users/10');
        const dCsrf = extractCsrf(detail1.text);

        const resetRes = await agent.post('/platform/users/10/reset-password').type('form').send({
            _csrf: dCsrf,
            reason: 'User forgot password after device swap',
        });
        assert.equal(resetRes.status, 302);
        assert.equal(resetRes.headers.location, '/platform/users/10');
        const setCookies = (resetRes.headers['set-cookie'] || []).join(';');
        assert.ok(!setCookies.includes('TempPass94Xy'), 'Temporary password must be AES-encrypted in session cookie, never plaintext');

        // First render displays temp password with Cache-Control: no-store; second render MUST NOT
        const afterReset1 = await agent.get('/platform/users/10');
        assert.equal(afterReset1.status, 200);
        assert.ok(afterReset1.headers['cache-control']?.includes('no-store'), 'One-time password response must set Cache-Control: no-store');
        assert.ok(afterReset1.text.includes('TempPass94Xy'), 'Temporary password must appear once');
        const afterReset2 = await agent.get('/platform/users/10');
        assert.ok(!afterReset2.text.includes('TempPass94Xy'), 'Temporary password must be deleted after first render');

        // 4. D31 actions + REAUTH_REQUIRED redirect on /users/:id/status
        const stReauth = await agent.post('/platform/users/10/status').type('form').send({
            _csrf: dCsrf,
            isActive: 'false',
            reason: 'Staff on extended administrative leave',
        });
        assert.equal(stReauth.status, 302);
        assert.equal(stReauth.headers.location, '/platform/reauth?returnTo=%2Fplatform%2Fusers%2F10');

        reauthOnUserStatus = false;
        const stRes = await agent.post('/platform/users/10/status').type('form').send({
            _csrf: dCsrf,
            isActive: 'false',
            reason: 'Staff on extended administrative leave',
        });
        assert.equal(stRes.status, 302);
        assert.ok(recorded.some((r) => r.pathname.endsWith('/platform/users/10/status') && r.body.isActive === false));

        const rsRes = await agent.post('/platform/users/10/role-station').type('form').send({
            _csrf: dCsrf,
            role: 'admin',
            stationId: '1', // intentionally coerced to null on no-JS promotion to network role
            reason: 'Promoted to company admin across network',
        });
        assert.equal(rsRes.status, 302);
        assert.ok(recorded.some((r) => r.pathname.endsWith('/platform/users/10/role-station') && r.body.role === 'admin' && r.body.stationId === null));

        const flRes = await agent.post('/platform/users/10/force-logout').type('form').send({
            _csrf: dCsrf,
            reason: 'Suspected unattended terminal at station',
        });
        assert.equal(flRes.status, 302);
        assert.ok(recorded.some((r) => r.pathname.endsWith('/platform/users/10/force-logout')));

        const ulRes = await agent.post('/platform/users/10/unlock').type('form').send({
            _csrf: dCsrf,
            reason: 'Verified identity over phone with manager',
        });
        assert.equal(ulRes.status, 302);
        assert.ok(recorded.some((r) => r.pathname.endsWith('/platform/users/10/unlock')));

        // 5. Self-view hides ALL mutating forms (role-station, status, reset-password, force-logout, unlock) per PA2-AC4
        const selfDetail = await agent.get('/platform/users/99');
        assert.equal(selfDetail.status, 200);
        assert.ok(selfDetail.text.includes("You can't change your own role"));
        assert.ok(!selfDetail.text.includes('/platform/users/99/role-station'));
        assert.ok(!selfDetail.text.includes('/platform/users/99/status'));
        assert.ok(!selfDetail.text.includes('/platform/users/99/reset-password'));
        assert.ok(!selfDetail.text.includes('/platform/users/99/force-logout'));
        assert.ok(!selfDetail.text.includes('/platform/users/99/unlock'));
    });

    it('isolates listStations failures on /platform/users and /platform/users/:id so temp password and controls remain accessible', async () => {
        const { app } = createHarness((req) => {
            const auth = baseAuthRouter(req);
            if (auth) return auth;
            if (req.pathname.endsWith('/platform/stations')) {
                return { status: 503, body: { success: false, message: 'Stations service timeout' } };
            }
            if (req.pathname.endsWith('/platform/users') && req.method === 'GET') {
                return { status: 200, body: { success: true, data: { users: SAMPLE_USERS, total: 2, page: 1, limit: 25 } } };
            }
            if (req.pathname.endsWith('/platform/users/10') && req.method === 'GET') {
                return { status: 200, body: { success: true, data: { user: SAMPLE_USERS[0] } } };
            }
            if (req.pathname.endsWith('/platform/users/10/reset-password') && req.method === 'POST') {
                return { status: 200, body: { success: true, data: { temporaryPassword: 'IsoTempPw88', smsDelivered: false } } };
            }
            return null;
        });

        const agent = await loginSuperAdmin(app);
        const listRes = await agent.get('/platform/users');
        assert.equal(listRes.status, 200);
        assert.ok(listRes.text.includes('Amina Manager'));
        assert.ok(listRes.text.includes('Station filter list unavailable'));

        const detRes = await agent.get('/platform/users/10');
        assert.equal(detRes.status, 200);
        assert.ok(detRes.text.includes("Couldn't load the station list"));
        const csrf = extractCsrf(detRes.text);

        await agent.post('/platform/users/10/reset-password').type('form').send({
            _csrf: csrf,
            reason: 'Emergency reset while stations health is degraded',
        });
        const afterReset = await agent.get('/platform/users/10');
        assert.equal(afterReset.status, 200);
        assert.ok(afterReset.text.includes('IsoTempPw88'), 'One-time temp password must render even when listStations fails');
    });
});
