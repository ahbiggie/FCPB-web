import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';

function extractCsrf(html) {
    return html.match(/name="_csrf" value="([^"]+)"/)?.[1];
}

describe('Fleet Detail & Top Customers Report Tests (Layer W3 Batch 4)', () => {
    const supervisorUser = {
        id: 11,
        fullName: 'Ibrahim Forecourt Supervisor',
        phone: '+2348033221100',
        role: 'supervisor',
        stationId: 1,
    };

    const adminUser = {
        id: 1,
        fullName: 'Alhaji Station Owner',
        phone: '+2348033001122',
        role: 'admin',
        stationId: 1,
    };

    const attendantUser = {
        id: 99,
        fullName: 'Sunday Attendant',
        phone: '+2348033000000',
        role: 'attendant',
        stationId: 1,
    };

    const mockFleet = {
        id: 12,
        companyName: 'Arewa Commercial Transit Ltd',
        ownerName: 'Alhaji Musa Danladi',
        ownerPhone: '+2348022223333',
        ownerType: 'company',
        operatingPattern: 'daily',
        phoneVerified: true,
        consentSignedAt: new Date(Date.now() - 86400000).toISOString(),
        consentVersion: '1.0',
        status: 'active',
        createdAt: new Date(Date.now() - 30 * 86400000).toISOString(),
        vehicles: [
            {
                id: 55,
                plateNumber: 'KJA-892-XA',
                vehicleType: 'bus',
                make: 'Toyota HiAce',
                usageCategory: 'road_transport',
                tankCapacityLitres: 70,
                defaultProduct: 'AGO',
                poolLevel: 'vehicle',
                stickers: [
                    { id: 101, number: 23, formattedNumber: '023', status: 'active' },
                ],
            },
            {
                id: 56,
                plateNumber: 'ABJ-104-TR',
                vehicleType: 'truck',
                make: 'Mack',
                usageCategory: 'haulage',
                tankCapacityLitres: 350,
                defaultProduct: 'AGO',
                poolLevel: 'vehicle',
                stickers: [
                    { id: 102, number: 24, formattedNumber: '024', status: 'active' },
                ],
            },
        ],
        drivers: [
            { id: 71, fullName: 'Garba Driver', phone: '+2348077778888' },
            { id: 72, fullName: 'Usman Driver', phone: '+2348077779999' },
        ],
        vouchers: [
            { id: 901, product: 'AGO', litresOff: 5, status: 'open', expiresAt: new Date(Date.now() + 864000000).toISOString() },
        ],
    };

    const mockRecentFills = [
        {
            id: 888,
            purchasedAt: new Date(Date.now() - 3600000).toISOString(),
            plateNumber: 'KJA-892-XA',
            product: 'AGO',
            litres: '50.00',
            netAmount: '49500.00',
            pumpNumber: 1,
            attendantId: 101,
        },
        {
            id: 887,
            purchasedAt: new Date(Date.now() - 86400000).toISOString(),
            plateNumber: 'ABJ-104-TR',
            product: 'AGO',
            litres: '120.00',
            netAmount: '132000.00',
            pumpNumber: 3,
            attendantId: 102,
        },
    ];

    const mockTopCustomersData = {
        period: 30,
        product: 'all',
        groupBy: 'fleet',
        asOfDate: '2026-11-20',
        totalCustomers: 2,
        customers: [
            {
                rank: 1,
                id: 12,
                name: 'Arewa Commercial Transit Ltd',
                ownerPhone: '+2348022223333',
                litres: 2450.0,
                spend: 2695000.0,
                fills: 38,
                lastFillDate: '2026-11-20',
                changePct: 14.5,
                netMargin: 367500.0,
            },
            {
                rank: 2,
                id: 15,
                name: 'Danladi Agro Express',
                ownerPhone: '+2348099887766',
                litres: 1200.0,
                spend: 1320000.0,
                fills: 16,
                lastFillDate: '2026-11-18',
                changePct: -5.2,
                netMargin: 180000.0,
            },
        ],
    };

    function setupMockApp(options = {}) {
        const mockApiClient = new ApiClient({
            fetch: async (url, opts) => {
                if (url.includes('/auth/login')) {
                    const body = JSON.parse(opts.body);
                    let user = supervisorUser;
                    if (body.phone === adminUser.phone) user = adminUser;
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

                // Fleet endpoints
                if (url.includes('/fleets/12')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: mockFleet }),
                    };
                }

                if (url.includes('/fleets/999')) {
                    return {
                        ok: false,
                        status: 404,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ message: 'Fleet account 999 not found' }),
                    };
                }

                if (url.endsWith('/fleets') || url.includes('/fleets?')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                fleets: [mockFleet],
                                total: 1,
                                page: 1,
                                pages: 1,
                            },
                        }),
                    };
                }

                // Purchases endpoint: PRD Section 7 requires Manager+ role
                if (url.includes('/purchases')) {
                    const authHeader = opts.headers?.Authorization || '';
                    if (authHeader.includes('supervisor')) {
                        return {
                            ok: false,
                            status: 403,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ message: 'Access denied: requires Manager or Admin role' }),
                        };
                    }
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: mockRecentFills }),
                    };
                }

                // Top customers endpoint
                if (url.includes('/reports/top-customers')) {
                    if (url.includes('format=csv')) {
                        const authHeader = opts.headers?.Authorization || '';
                        const isAdmin = authHeader.includes('admin');
                        const csvText = isAdmin
                            ? 'Rank,Name,Phone,Litres,Spend (NGN),Fills,Last Fill Date,Change (%),Net Margin (NGN)\n' +
                              '1,"Arewa Commercial Transit Ltd","+2348022223333",2450.00,2695000.00,38,2026-11-20,14.5%,367500.00\n' +
                              '2,"Danladi Agro Express","+2348099887766",1200.00,1320000.00,16,2026-11-18,-5.2%,180000.00'
                            : 'Rank,Name,Phone,Litres,Spend (NGN),Fills,Last Fill Date,Change (%)\n' +
                              '1,"Arewa Commercial Transit Ltd","+2348022223333",2450.00,2695000.00,38,2026-11-20,14.5%\n' +
                              '2,"Danladi Agro Express","+2348099887766",1200.00,1320000.00,16,2026-11-18,-5.2%';
                        return {
                            ok: true,
                            status: 200,
                            headers: new Headers({ 'content-type': 'text/csv' }),
                            text: async () => csvText,
                        };
                    }

                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: mockTopCustomersData }),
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
        const csrfToken = extractCsrf(loginPage.text);

        await agent
            .post('/login')
            .send({ _csrf: csrfToken, phone: user.phone, password: 'ValidPassword123' });

        return agent;
    }

    it('requires authentication for /fleets/:id and /reports/top-customers routes', async () => {
        const app = setupMockApp();

        const r1 = await request(app).get('/fleets/12');
        assert.equal(r1.status, 302);
        assert.equal(r1.headers.location, '/login');

        const r2 = await request(app).get('/reports/top-customers');
        assert.equal(r2.status, 302);
        assert.equal(r2.headers.location, '/login');
    });

    it('blocks attendant role with HTTP 403 Forbidden on fleet detail and top customers (RBAC)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, attendantUser);

        const r1 = await agent.get('/fleets/12');
        assert.equal(r1.status, 403);
        assert.match(r1.text, /Access Denied/);

        const r2 = await agent.get('/reports/top-customers');
        assert.equal(r2.status, 403);
        assert.match(r2.text, /Access Denied/);
    });

    it('renders fleet detail page under admin/manager with vehicles, drivers, stickers, pooling badges, recent fills, and zero odometer (D2, D11, D23)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, adminUser);

        const res = await agent.get('/fleets/12');
        assert.equal(res.status, 200);

        // Fleet info
        assert.match(res.text, /Arewa Commercial Transit Ltd/);
        assert.match(res.text, /Alhaji Musa Danladi/);
        assert.match(res.text, /\+2348022223333/);
        assert.match(res.text, /Corporate Company/);
        assert.match(res.text, /DAILY/);

        // Vehicles & stickers (PRD F3-AC2 3-digit zero-padded)
        assert.match(res.text, /KJA-892-XA/);
        assert.match(res.text, /ABJ-104-TR/);
        assert.match(res.text, /#023/);
        assert.match(res.text, /#024/);
        assert.match(res.text, /Vehicle-Level/);

        // Drivers
        assert.match(res.text, /Garba Driver/);
        assert.match(res.text, /Usman Driver/);

        // Recent fills
        assert.match(res.text, /50\.00 L/);
        assert.match(res.text, /120\.00 L/);
        assert.match(res.text, /49,500\.00/);

        // Zero odometer verification (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('renders fleet detail under supervisor role without 403 crash, hiding manager-only fill logs', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const res = await agent.get('/fleets/12');
        assert.equal(res.status, 200);

        // Fleet details rendered successfully
        assert.match(res.text, /Arewa Commercial Transit Ltd/);
        assert.match(res.text, /KJA-892-XA/);

        // Manager-only fill logs are not fetched and restricted message is shown
        assert.match(res.text, /Dispensation transaction log is restricted to Manager and Admin roles/);
        assert.doesNotMatch(res.text, /49,500\.00/);
    });

    it('handles non-existent fleet with HTTP 404 friendly error page without crashing', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const r1 = await agent.get('/fleets/999');
        assert.equal(r1.status, 404);
        assert.match(r1.text, /Fleet Not Found/);

        const r2 = await agent.get('/fleets/invalid-id');
        assert.equal(r2.status, 404);
        assert.match(r2.text, /Invalid fleet account identifier/);
    });

    it('renders fleet directory on /fleets with search bar and fleet cards', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const res = await agent.get('/fleets');
        assert.equal(res.status, 200);
        assert.match(res.text, /Commercial Fleet Accounts/);
        assert.match(res.text, /Arewa Commercial Transit Ltd/);
        assert.match(res.text, /href="\/fleets\/12"/);
        assert.match(res.text, /name="search"/);
    });

    it('renders top customers report with filters, summary cards, and rankings', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const res = await agent.get('/reports/top-customers?period=30&product=all&groupBy=fleet');
        assert.equal(res.status, 200);

        // Title and filters
        assert.match(res.text, /Top Customers Report/);
        assert.match(res.text, /Last 30 Days \(Standard\)/);
        assert.match(res.text, /All Fuel Products/);
        assert.match(res.text, /Fleet Accounts \(Default\)/);

        // Summary Cards
        assert.match(res.text, /3,650\.00 L/); // 2450 + 1200
        assert.match(res.text, /4,015,000\.00/); // 2695000 + 1320000

        // Table Rows
        assert.match(res.text, /Arewa Commercial Transit Ltd/);
        assert.match(res.text, /Danladi Agro Express/);
        assert.match(res.text, /2,450\.00/);
        assert.match(res.text, /14\.5%/);
        assert.match(res.text, /-5\.2%/);

        // Link to fleet detail
        assert.match(res.text, /href="\/fleets\/12"/);

        // Zero odometer verification (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('strictly omits confidential net margin for supervisor/manager (PRD F5-AC2, F8-AC2)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const res = await agent.get('/reports/top-customers');
        assert.equal(res.status, 200);

        // Net margin must NOT appear anywhere in supervisor view
        assert.doesNotMatch(res.text, /Net Margin/i);
        assert.doesNotMatch(res.text, /367,500/);
    });

    it('renders confidential net margin for admin user (PRD F5-AC2, F8-AC2)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, adminUser);

        const res = await agent.get('/reports/top-customers');
        assert.equal(res.status, 200);

        // Net margin column and summary must appear in admin view
        assert.match(res.text, /Net Margin \(Admin Only\)/);
        assert.match(res.text, /Net Margin \(₦\)/);
        assert.match(res.text, /367,500\.00/);
        assert.match(res.text, /180,000\.00/);
    });

    it('exports top customers CSV with attachment header and role-appropriate columns (F8-AC3)', async () => {
        const app = setupMockApp();

        // Supervisor CSV export (strictly omits Net Margin)
        const supervisorAgent = await loginAs(app, supervisorUser);
        const supervisorCsv = await supervisorAgent.get('/reports/top-customers?period=30&groupBy=fleet&format=csv');
        assert.equal(supervisorCsv.status, 200);
        assert.match(supervisorCsv.headers['content-type'], /text\/csv/);
        assert.match(supervisorCsv.headers['content-disposition'], /attachment; filename="top-customers-fleet-30d/);
        assert.match(supervisorCsv.text, /Rank,Name,Phone,Litres,Spend \(NGN\),Fills,Last Fill Date,Change \(%\)/);
        assert.doesNotMatch(supervisorCsv.text, /Net Margin/);

        // Admin CSV export (strictly includes Net Margin and values)
        const adminAgent = await loginAs(app, adminUser);
        const adminCsv = await adminAgent.get('/reports/top-customers?period=30&groupBy=fleet&format=csv');
        assert.equal(adminCsv.status, 200);
        assert.match(adminCsv.headers['content-type'], /text\/csv/);
        assert.match(adminCsv.headers['content-disposition'], /attachment; filename="top-customers-fleet-30d/);
        assert.match(adminCsv.text, /Net Margin \(NGN\)/);
        assert.match(adminCsv.text, /367500\.00/);
        assert.match(adminCsv.text, /180000\.00/);
    });

    it('handles empty customer list gracefully with friendly empty state alert', async () => {
        const app = setupMockApp({
            customFetch: async (url) => {
                if (url.includes('/reports/top-customers')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: { customers: [], totalCustomers: 0 },
                        }),
                    };
                }
                return null;
            },
        });

        const agent = await loginAs(app, supervisorUser);
        const res = await agent.get('/reports/top-customers');
        assert.equal(res.status, 200);
        assert.match(res.text, /No Customer Activity Found/);
        assert.match(res.text, /Reset Filters/);
    });
});