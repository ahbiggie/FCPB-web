import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';

describe('Manager Screens Tests (Layer W3 Batch 6)', () => {
    const managerUser = {
        id: 2,
        phone: '+2348022334455',
        role: 'manager',
        fullName: 'Bello Manager',
        stationId: 1,
    };

    const adminUser = {
        id: 1,
        phone: '+2348011223344',
        role: 'admin',
        fullName: 'Ibrahim Admin',
        stationId: 1,
    };

    const supervisorUser = {
        id: 3,
        phone: '+2348033445566',
        role: 'supervisor',
        fullName: 'Aliyu Supervisor',
        stationId: 1,
    };

    const attendantUser = {
        id: 4,
        phone: '+2348044556677',
        role: 'attendant',
        fullName: 'Musa Attendant',
        stationId: 1,
    };

    const mockDailyReadingsData = {
        date: '2026-11-20',
        pumps: [
            {
                pumpId: 1,
                pumpNumber: 1,
                product: 'PMS',
                tankId: 1,
                openingMeter: 12500.5,
                closingMeter: null,
                throughputLitres: null,
                isRecorded: false,
                isMeterReset: false,
                resetReason: null,
            },
            {
                pumpId: 2,
                pumpNumber: 2,
                product: 'AGO',
                tankId: 2,
                openingMeter: 8400.0,
                closingMeter: null,
                throughputLitres: null,
                isRecorded: false,
                isMeterReset: false,
                resetReason: null,
            },
        ],
        tanks: [
            {
                id: 1,
                tankId: 1,
                product: 'PMS',
                capacityLitres: 33000,
                openingDipLitres: null,
                closingDipLitres: null,
                deliveredLitres: 0,
            },
            {
                id: 2,
                tankId: 2,
                product: 'AGO',
                capacityLitres: 33000,
                openingDipLitres: null,
                closingDipLitres: null,
                deliveredLitres: 0,
            },
        ],
        notes: [],
    };

    const mockDailySummaryData = {
        date: '2026-11-20',
        stationId: 1,
        fleetLitres: { PMS: 450.0, AGO: 1200.0, total: 1650.0 },
        fillsCount: 14,
        fleetsOnboardedCount: 2,
        overridesCount: 1,
        offlinePendingReviewCount: 3,
        vouchers: {
            issued: { count: 3, litres: 15.0, nairaValue: 12500.0 },
            redeemed: { count: 2, litres: 10.0, nairaValue: 8400.0 },
            expired: { count: 1, litres: 5.0 },
        },
        pumpThroughput: {
            PMS: 1800.0,
            AGO: 2400.0,
        },
        loyaltySharePct: {
            PMS: 25.0,
            AGO: 50.0,
        },
        reconciliationFlags: [
            {
                id: 10,
                type: 'FLEET_EXCEEDS_PUMP',
                product: 'PMS',
                expected: 1500,
                actual: 1800,
                status: 'open',
                explanation: 'Shift handoff discrepancy',
            },
        ],
        netLoyaltyMargin: 124500.5,
        voucherCostAtCostPrice: 7200.0,
    };

    const mockVolumeWatchData = {
        asOfDate: '2026-11-20',
        stationId: 1,
        totalNeedingAttention: 2,
        uncontacted48hCount: 1,
        rows: [
            {
                entityType: 'fleet',
                fleetAccountId: 12,
                companyName: 'Dangote Haulage Hub',
                ownerName: 'Musa Dangote',
                ownerPhone: '+2348039988776',
                operatingPattern: 'haulage_trips',
                vehicleCount: 24,
                lastFillDate: '2026-11-12',
                daysSinceLastFill: 8,
                allowedGapDays: 14,
                litresLast14d: 1400.0,
                expected14d: 3200.0,
                dropPct: 56.25,
                trigger: 'volume_drop',
                openVoucher: { id: 7, product: 'AGO', litresOff: 5, expiresAt: '2026-11-28' },
                lastContact: null,
                needsContact: true,
            },
            {
                entityType: 'fleet',
                fleetAccountId: 15,
                companyName: 'Kano Transit Express',
                ownerName: 'Garba Express',
                ownerPhone: '+2348021122334',
                operatingPattern: 'daily',
                vehicleCount: 10,
                lastFillDate: '2026-11-15',
                daysSinceLastFill: 5,
                allowedGapDays: 3,
                litresLast14d: 800.0,
                expected14d: 900.0,
                dropPct: 11.11,
                trigger: 'no_fill',
                openVoucher: null,
                lastContact: {
                    id: 4,
                    type: 'call',
                    trigger: 'no_fill',
                    outcome: 'resolved',
                    note: 'Spoke with transport manager; buses resumed operation.',
                    createdAt: '2026-11-19T10:00:00.000Z',
                    contactedBy: 'Bello Manager',
                },
                needsContact: false,
            },
        ],
    };

    const mockReviewQueueData = [
        {
            id: 81,
            stationId: 1,
            fleetAccountId: 12,
            companyName: 'Dangote Haulage Hub',
            vehicle: { plateNumber: 'KRD-882-XA' },
            stickerNumber: '042',
            product: 'AGO',
            litres: 120.0,
            netAmount: 144000.0,
            purchasedAt: '2026-11-20T08:15:00.000Z',
            reviewStatus: 'pending_review',
            reviewReason: 'Offline fill queued during forecourt network blackout',
            overrideReason: null,
        },
        {
            id: 82,
            stationId: 1,
            fleetAccountId: 15,
            companyName: 'Kano Transit Express',
            vehicle: { plateNumber: 'ABJ-313-TR' },
            stickerNumber: '018',
            product: 'PMS',
            litres: 80.0,
            netAmount: 76000.0,
            purchasedAt: '2026-11-20T09:30:00.000Z',
            reviewStatus: 'flagged',
            reviewReason: 'Litre cap exceeded standard limit without pre-authorization',
            overrideReason: 'Forecourt supervisor emergency manual entry',
        },
    ];

    const mockVolumeVsBaselineData = {
        stationId: 1,
        from: '2026-09-25',
        to: '2026-11-20',
        baselineWeeklyAverage: {
            PMS: 12000.0,
            AGO: 18500.0,
        },
        weeks: [
            {
                weekNumber: 1,
                weekStart: '2026-10-01',
                weekEnd: '2026-10-07',
                litres: { PMS: 13500.0, AGO: 20200.0, total: 33700.0 },
                diffVsBaselinePct: { PMS: 12.5, AGO: 9.19 },
                missingReadings: false,
                missingDaysCount: 0,
                notes: [{ date: '2026-10-04', category: 'competitor_price', note: 'Nearby station increased PMS by ₦50' }],
            },
            {
                weekNumber: 2,
                weekStart: '2026-10-08',
                weekEnd: '2026-10-14',
                litres: { PMS: 10800.0, AGO: 17100.0, total: 27900.0 },
                diffVsBaselinePct: { PMS: -10.0, AGO: -7.57 },
                missingReadings: true,
                missingDaysCount: 1,
                notes: [{ date: '2026-10-11', category: 'power_outage', note: 'Transformer fire in industrial zone' }],
            },
        ],
        netLoyaltyMargin: 450200.0,
    };

    function setupMockApp(options = {}) {
        const mockApiClient = new ApiClient({
            fetch: async (url, opts) => {
                if (url.includes('/auth/login')) {
                    const body = JSON.parse(opts.body);
                    let user = managerUser;
                    if (body.phone === adminUser.phone) user = adminUser;
                    else if (body.phone === supervisorUser.phone) user = supervisorUser;
                    else if (body.phone === attendantUser.phone) user = attendantUser;

                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                user,
                                accessToken: `test-token-${user.role}-123`,
                            },
                        }),
                    };
                }

                if (options.customFetch) {
                    const customRes = await options.customFetch(url, opts);
                    if (customRes) return customRes;
                }

                // Readings endpoints
                if (url.includes('/readings/daily') && opts.method === 'POST') {
                    const body = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            summary: { flagsRaised: 0 },
                            reconciliation: { flagCount: 0, flags: [] },
                        }),
                    };
                }

                if (url.includes('/readings')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: mockDailyReadingsData,
                        }),
                    };
                }

                // Reports endpoints
                if (url.includes('/reports/daily')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: JSON.parse(JSON.stringify(mockDailySummaryData)),
                        }),
                    };
                }

                if (url.includes('/reports/volume-watch/badge')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ uncontacted48hCount: 1 }),
                    };
                }

                if (url.includes('/reports/volume-watch')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: mockVolumeWatchData,
                        }),
                    };
                }

                if (url.includes('/reports/volume-vs-baseline')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: JSON.parse(JSON.stringify(mockVolumeVsBaselineData)),
                        }),
                    };
                }

                // Purchases / Review Queue endpoints
                if (url.includes('/purchases/review') && opts.method === 'GET') {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            count: mockReviewQueueData.length,
                            total: mockReviewQueueData.length,
                            data: mockReviewQueueData,
                        }),
                    };
                }

                if (url.includes('/purchases/') && url.includes('/review') && opts.method === 'POST') {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: { id: 81, reviewStatus: 'approved' },
                        }),
                    };
                }

                // Fleets contacts endpoint
                if (url.includes('/fleets/') && url.includes('/contacts') && opts.method === 'POST') {
                    const body = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: { id: 99, ...body },
                        }),
                    };
                }

                return { ok: false, status: 404, headers: new Headers(), json: async () => ({}) };
            },
        });

        return createApp({ apiClient: mockApiClient });
    }

    async function loginAs(app, user) {
        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        const match = loginPage.text.match(/name="_csrf"\s+value="([^"]+)"/);
        const csrfToken = match ? match[1] : '';

        await agent
            .post('/login')
            .send({ _csrf: csrfToken, phone: user.phone, password: 'ValidPassword123' });

        return agent;
    }

    function extractCsrf(html) {
        const match = html.match(/name="_csrf"\s+value="([^"]+)"/);
        return match ? match[1] : '';
    }

    it('requires authentication for all manager routes', async () => {
        const app = setupMockApp();
        const client = request(app);

        const routes = [
            '/readings/daily',
            '/today',
            '/volume-watch',
            '/review-queue',
            '/reports/volume-vs-baseline',
        ];

        for (const r of routes) {
            const res = await client.get(r);
            assert.equal(res.status, 302);
            assert.equal(res.headers.location, '/login');
        }
    });

    it('blocks attendant and supervisor roles with HTTP 403 Forbidden (RBAC)', async () => {
        const app = setupMockApp();

        // 1. Attendant blocked
        const attendantAgent = await loginAs(app, attendantUser);
        const r1 = await attendantAgent.get('/today');
        assert.equal(r1.status, 403);
        assert.match(r1.text, /Access Denied/i);

        // 2. Supervisor blocked from Manager screens
        const supervisorAgent = await loginAs(app, supervisorUser);
        const r2 = await supervisorAgent.get('/readings/daily');
        assert.equal(r2.status, 403);
        assert.match(r2.text, /Access Denied/i);

        const rToday = await supervisorAgent.get('/today');
        assert.equal(rToday.status, 403);
        assert.match(rToday.text, /Access Denied/i);

        const r3 = await supervisorAgent.get('/volume-watch');
        assert.equal(r3.status, 403);

        const r4 = await supervisorAgent.get('/review-queue');
        assert.equal(r4.status, 403);

        const r5 = await supervisorAgent.get('/reports/volume-vs-baseline');
        assert.equal(r5.status, 403);
    });

    it('renders daily meter close sheet with prefilled opening meters and zero odometer (PRD F13-AC1, D15, D23)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, managerUser);

        const res = await agent.get('/readings/daily?date=2026-11-20');
        assert.equal(res.status, 200);

        // Headers and titles
        assert.match(res.text, /Daily Meter Close & Forecourt Readings/);
        assert.match(res.text, /Pump #1/);
        assert.match(res.text, /PMS/);
        assert.match(res.text, /Pump #2/);
        assert.match(res.text, /AGO/);

        // Opening meters prefilled
        assert.match(res.text, /value="12500.5"/);
        assert.match(res.text, /value="8400"/);

        // Closing meter input fields
        assert.match(res.text, /name="pumps\[1\]\[closingMeter\]"/);
        assert.match(res.text, /name="pumps\[2\]\[closingMeter\]"/);

        // Meter reset option
        assert.match(res.text, /name="pumps\[1\]\[isMeterReset\]"/);
        assert.match(res.text, /name="pumps\[1\]\[resetReason\]"/);

        // Optional tank dips (PRD D15)
        assert.match(res.text, /Optional Tank Dips & Deliveries/);
        assert.match(res.text, /name="tanks\[1\]\[openingDipLitres\]"/);

        // Market notes
        assert.match(res.text, /Daily Station & Market Event Notes/);

        // Strictly NO odometer (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('handles daily meter close submission and enforces closing >= opening unless reset (PRD F13-AC1..AC4)', async () => {
        let capturedPayload = null;
        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/readings/daily') && opts.method === 'POST') {
                    capturedPayload = JSON.parse(opts.body);
                }
                return null;
            },
        });
        const agent = await loginAs(app, managerUser);

        const sheet = await agent.get('/readings/daily?date=2026-11-20');
        const csrfToken = extractCsrf(sheet.text);

        // Invalid 1: closing < opening without meter reset checked
        const invalidRes = await agent.post('/readings/daily').send({
            _csrf: csrfToken,
            date: '2026-11-20',
            pumps: {
                1: {
                    openingMeter: '12500.5',
                    closingMeter: '12000.0', // Less than opening!
                    isMeterReset: 'false',
                },
            },
        });
        assert.equal(invalidRes.status, 302);
        assert.equal(invalidRes.headers.location, '/readings/daily?date=2026-11-20');

        // Invalid 2: meter reset checked but missing reset reason (PRD F13-AC2 boundary contract)
        const missingReasonRes = await agent.post('/readings/daily').send({
            _csrf: csrfToken,
            date: '2026-11-20',
            pumps: {
                1: {
                    openingMeter: '12500.5',
                    closingMeter: '12000.0',
                    isMeterReset: 'true',
                    resetReason: '', // Empty reason!
                },
            },
        });
        assert.equal(missingReasonRes.status, 302);
        assert.equal(missingReasonRes.headers.location, '/readings/daily?date=2026-11-20');

        // Valid submission
        const validRes = await agent.post('/readings/daily').send({
            _csrf: csrfToken,
            date: '2026-11-20',
            pumps: {
                1: {
                    openingMeter: '12500.5',
                    closingMeter: '13100.0',
                    isMeterReset: 'false',
                },
                2: {
                    openingMeter: '8400.0',
                    closingMeter: '8950.0',
                    isMeterReset: 'false',
                },
            },
            tanks: {
                1: {
                    openingDipLitres: '25000',
                    closingDipLitres: '24400',
                    deliveredLitres: '0',
                },
            },
            note: 'Normal forecourt operations; stable grid power.',
            noteCategory: 'general',
        });

        assert.equal(validRes.status, 302);
        assert.equal(validRes.headers.location, '/today?date=2026-11-20');
        assert.equal(capturedPayload?.date, '2026-11-20');
        assert.equal(capturedPayload?.pumpReadings?.length, 2);
        assert.equal(capturedPayload?.pumpReadings[0].closingMeter, 13100.0);
        assert.equal(capturedPayload?.tankReadings?.length, 1);
        assert.equal(capturedPayload?.note, 'Normal forecourt operations; stable grid power.');
    });

    it('preserves entered pump readings, tank dips, and notes on validation error (PRD Section 9)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, managerUser);

        const sheet = await agent.get('/readings/daily?date=2026-11-20');
        const csrfToken = extractCsrf(sheet.text);

        // Submit form with an error (pump 1 closing < opening without reset) but valid pump 2, tank dip, and note
        const failRes = await agent.post('/readings/daily').send({
            _csrf: csrfToken,
            date: '2026-11-20',
            pumps: {
                1: {
                    openingMeter: '12500.5',
                    closingMeter: '11000.0', // Error
                    isMeterReset: 'false',
                },
                2: {
                    openingMeter: '8400.0',
                    closingMeter: '9200.0', // Valid
                    isMeterReset: 'false',
                },
            },
            tanks: {
                1: {
                    openingDipLitres: '26500',
                    closingDipLitres: '25800',
                    deliveredLitres: '10000',
                },
            },
            note: 'Temporary generator test during shift',
            noteCategory: 'generator_downtime',
        });
        assert.equal(failRes.status, 302);

        // Follow redirect to GET /readings/daily?date=2026-11-20
        const reloaded = await agent.get('/readings/daily?date=2026-11-20');
        assert.equal(reloaded.status, 200);

        // Assert preserved inputs
        assert.match(reloaded.text, /value="11000\.0"/);
        assert.match(reloaded.text, /value="9200\.0"/);
        assert.match(reloaded.text, /value="26500"/);
        assert.match(reloaded.text, /value="25800"/);
        assert.match(reloaded.text, /value="10000"/);
        assert.match(reloaded.text, /Temporary generator test during shift/);
    });

    it('renders Today summary with loyalty share %, flags, and zero odometer (PRD F10-AC1..AC4, D23)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, managerUser);

        const res = await agent.get('/today?date=2026-11-20');
        assert.equal(res.status, 200);

        // Core operational metrics
        assert.match(res.text, /Today Forecourt & Loyalty Summary/);
        assert.match(res.text, /14/); // Verified Fills
        assert.match(res.text, /1,650/); // Total Fleet Litres
        assert.match(res.text, /2/); // Fleets onboarded
        assert.match(res.text, /3/); // Offline pending review

        // Loyalty share % (PRD F10-AC2)
        assert.match(res.text, /Loyalty Share % of Forecourt Throughput/);
        assert.match(res.text, /25%/); // PMS
        assert.match(res.text, /50%/); // AGO

        // Vouchers lifecycle (PRD F10-AC1)
        assert.match(res.text, /Reward Voucher Lifecycle/);
        assert.match(res.text, /3 vouchers/); // Issued
        assert.match(res.text, /2 vouchers/); // Redeemed

        // Reconciliation flags (PRD F10-AC4)
        assert.match(res.text, /Reconciliation Flag\(s\) Raised/);
        assert.match(res.text, /FLEET_EXCEEDS_PUMP/);

        // Strictly NO odometer (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('displays loyalty share as "Not available" when pump readings are absent without error (PRD F10-AC2)', async () => {
        const app = setupMockApp({
            customFetch: async (url) => {
                if (url.includes('/reports/daily')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                ...mockDailySummaryData,
                                pumpThroughput: { PMS: null, AGO: null },
                                loyaltySharePct: { PMS: null, AGO: null }, // Null per F10-AC2
                            },
                        }),
                    };
                }
                return null;
            },
        });
        const agent = await loginAs(app, managerUser);

        const res = await agent.get('/today?date=2026-11-20');
        assert.equal(res.status, 200);
        assert.match(res.text, /Not available/);
    });

    it('strictly hides confidential net loyalty margin from manager role (PRD F5-AC2, F10-AC3)', async () => {
        const app = setupMockApp();
        const managerAgent = await loginAs(app, managerUser);

        const res = await managerAgent.get('/today?date=2026-11-20');
        assert.equal(res.status, 200);
        assert.doesNotMatch(res.text, /Net Loyalty Margin/);
        assert.doesNotMatch(res.text, /124,500/);
        assert.doesNotMatch(res.text, /CONFIDENTIAL · ADMIN ONLY/);
    });

    it('renders confidential net loyalty margin for admin role (PRD F5-AC2, F10-AC3)', async () => {
        const app = setupMockApp();
        const adminAgent = await loginAs(app, adminUser);

        const res = await adminAgent.get('/today?date=2026-11-20');
        assert.equal(res.status, 200);
        assert.match(res.text, /Net Loyalty Margin/);
        assert.match(res.text, /124,500\.50/);
        assert.match(res.text, /CONFIDENTIAL · ADMIN ONLY/);
    });

    it('renders Volume Watch dashboard and handles proactive contact logging (PRD F14-AC1..AC5, D16)', async () => {
        let loggedContactPayload = null;
        let loggedFleetId = null;
        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/fleets/') && url.includes('/contacts') && opts.method === 'POST') {
                    const match = url.match(/\/fleets\/(\d+)\/contacts/);
                    loggedFleetId = match ? match[1] : null;
                    loggedContactPayload = JSON.parse(opts.body);
                }
                return null;
            },
        });
        const agent = await loginAs(app, managerUser);

        const res = await agent.get('/volume-watch');
        assert.equal(res.status, 200);

        // Header & badges
        assert.match(res.text, /Volume Watch Proactive Outreach/);
        assert.match(res.text, /1 uncontacted in 48h/);

        // Accounts list
        assert.match(res.text, /Dangote Haulage Hub/);
        assert.match(res.text, /Volume Drop: -56.25%/);
        assert.match(res.text, /\+2348039988776/);
        assert.match(res.text, /Log Proactive Fleet Contact/);

        // Zero odometer (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);

        // Log proactive outreach
        const csrfToken = extractCsrf(res.text);
        const contactRes = await agent.post('/volume-watch/contact').send({
            _csrf: csrfToken,
            fleetAccountId: '12',
            trigger: 'volume_drop',
            type: 'call',
            outcome: 'owner_reached',
            note: 'Discussed trip schedule with transport manager. Dispatch expected on Friday.',
            followUpAt: '2026-11-27',
        });

        assert.equal(contactRes.status, 302);
        assert.equal(contactRes.headers.location, '/volume-watch');
        assert.equal(loggedFleetId, '12');
        assert.equal(loggedContactPayload?.type, 'call');
        assert.equal(loggedContactPayload?.trigger, 'volume_drop');
        assert.equal(loggedContactPayload?.note, 'Discussed trip schedule with transport manager. Dispatch expected on Friday.');
    });

    it('renders Review Queue, approves fill, and rejects fill with required reason (PRD F15-AC4)', async () => {
        let lastReviewId = null;
        let lastReviewBody = null;
        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/purchases/') && url.includes('/review') && opts.method === 'POST') {
                    const match = url.match(/\/purchases\/(\d+)\/review/);
                    lastReviewId = match ? match[1] : null;
                    lastReviewBody = JSON.parse(opts.body);
                }
                return null;
            },
        });
        const agent = await loginAs(app, managerUser);

        const res = await agent.get('/review-queue');
        assert.equal(res.status, 200);

        // Content verification
        assert.match(res.text, /Offline & Flagged Review Queue/);
        assert.match(res.text, /2 pending review/);
        assert.match(res.text, /Dangote Haulage Hub/);
        assert.match(res.text, /#042/);
        assert.match(res.text, /Offline fill queued during forecourt network blackout/);

        // Zero odometer (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);

        const csrfToken = extractCsrf(res.text);

        // 1. Approve purchase #81
        const approveRes = await agent.post('/review-queue/81').send({
            _csrf: csrfToken,
            decision: 'approve',
            reason: 'Confirmed offline paper manifest matches fill.',
        });
        assert.equal(approveRes.status, 302);
        assert.equal(approveRes.headers.location, '/review-queue');
        assert.equal(lastReviewId, '81');
        assert.equal(lastReviewBody?.decision, 'approve');

        // 2. Reject purchase #82 without reason -> rejected and redirected
        const badReject = await agent.post('/review-queue/82').send({
            _csrf: csrfToken,
            decision: 'reject',
            reason: '',
        });
        assert.equal(badReject.status, 302);
        assert.equal(badReject.headers.location, '/review-queue');

        // 3. Reject purchase #82 with reason -> succeeds
        const goodReject = await agent.post('/review-queue/82').send({
            _csrf: csrfToken,
            decision: 'reject',
            reason: 'Plate mismatch on supervisor paper log.',
        });
        assert.equal(goodReject.status, 302);
        assert.equal(goodReject.headers.location, '/review-queue');
        assert.equal(lastReviewId, '82');
        assert.equal(lastReviewBody?.decision, 'reject');
        assert.equal(lastReviewBody?.reason, 'Plate mismatch on supervisor paper log.');
    });

    it('renders Volume vs Baseline comparison report with weekly shifts and notes (PRD F13-AC7)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, managerUser);

        const res = await agent.get('/reports/volume-vs-baseline?from=2026-10-01&to=2026-10-31');
        assert.equal(res.status, 200);

        // Headers and benchmark averages
        assert.match(res.text, /Weekly Volume vs 8-Week Baseline/);
        assert.match(res.text, /12,000/); // PMS benchmark
        assert.match(res.text, /18,500/); // AGO benchmark

        // Weekly table content
        assert.match(res.text, /Week #1/);
        assert.match(res.text, /\+12\.5%/); // PMS diff
        assert.match(res.text, /\+9\.19%/); // AGO diff

        assert.match(res.text, /Week #2/);
        assert.match(res.text, /-10%/); // PMS negative diff
        assert.match(res.text, /1 missing day\(s\)/); // Missing day indicator

        // Market notes
        assert.match(res.text, /Nearby station increased PMS by ₦50/);
        assert.match(res.text, /Transformer fire in industrial zone/);

        // Strictly hides confidential net loyalty margin from manager role (PRD F5-AC2, F10-AC3, F13-AC7)
        assert.doesNotMatch(res.text, /Net Loyalty Margin Analysis/);
        assert.doesNotMatch(res.text, /450,200/);
        assert.doesNotMatch(res.text, /CONFIDENTIAL · ADMIN ONLY/);

        // Zero odometer (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('renders confidential net loyalty margin on Volume vs Baseline report for admin role (PRD F5-AC2, F13-AC7)', async () => {
        const app = setupMockApp();
        const adminAgent = await loginAs(app, adminUser);

        const res = await adminAgent.get('/reports/volume-vs-baseline?from=2026-10-01&to=2026-10-31');
        assert.equal(res.status, 200);

        assert.match(res.text, /Net Loyalty Margin Analysis/);
        assert.match(res.text, /450,200\.00/);
        assert.match(res.text, /CONFIDENTIAL · ADMIN ONLY/);
    });

    it('handles non-existent or invalid entity IDs with HTTP 404 friendly error page without crashing', async () => {
        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/purchases/999/review') && opts.method === 'POST') {
                    return {
                        ok: false,
                        status: 404,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: false,
                            message: 'Purchase #999 not found',
                        }),
                    };
                }
                if (url.includes('/fleets/999/contacts') && opts.method === 'POST') {
                    return {
                        ok: false,
                        status: 404,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: false,
                            message: 'Fleet account #999 not found',
                        }),
                    };
                }
                return null;
            },
        });
        const agent = await loginAs(app, managerUser);
        const reviewPage = await agent.get('/review-queue');
        const csrfToken = extractCsrf(reviewPage.text);

        // 1. Invalid purchase ID (non-numeric) -> 404
        const invRes = await agent.post('/review-queue/invalid-id').send({
            _csrf: csrfToken,
            decision: 'approve',
            reason: 'Checked log',
        });
        assert.equal(invRes.status, 404);
        assert.match(invRes.text, /Purchase Not Found/i);

        // 2. Non-existent purchase ID from backend API -> 404
        const notFoundRes = await agent.post('/review-queue/999').send({
            _csrf: csrfToken,
            decision: 'approve',
            reason: 'Checked log',
        });
        assert.equal(notFoundRes.status, 404);
        assert.match(notFoundRes.text, /Purchase Not Found/i);

        // 3. Invalid fleet ID on contact logging -> 404
        const invFleetRes = await agent.post('/volume-watch/contact').send({
            _csrf: csrfToken,
            fleetAccountId: 'invalid',
            note: 'Tried calling fleet manager',
        });
        assert.equal(invFleetRes.status, 404);
        assert.match(invFleetRes.text, /Fleet Account Not Found/i);

        // 4. Non-existent fleet ID on contact logging -> 404
        const notFoundFleetRes = await agent.post('/volume-watch/contact').send({
            _csrf: csrfToken,
            fleetAccountId: '999',
            note: 'Tried calling fleet manager',
        });
        assert.equal(notFoundFleetRes.status, 404);
        assert.match(notFoundFleetRes.text, /Fleet Account Not Found/i);
    });
});
