import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';

describe('Station Settings & Admin Tests (Layer W3 Batch 7)', () => {
    const adminUser = {
        id: 1,
        phone: '+2348011223344',
        role: 'admin',
        fullName: 'Ibrahim Admin',
        stationId: 1,
    };

    const managerUser = {
        id: 2,
        phone: '+2348022334455',
        role: 'manager',
        fullName: 'Bello Manager',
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

    const mockPrices = [
        {
            id: 1,
            stationId: 1,
            product: 'PMS',
            pricePerLitre: 650.0,
            costPerLitre: 610.0,
            effectiveFrom: '2026-11-01T00:00:00.000Z',
        },
        {
            id: 2,
            stationId: 1,
            product: 'AGO',
            pricePerLitre: 1200.0,
            costPerLitre: 1120.0,
            effectiveFrom: '2026-11-01T00:00:00.000Z',
        },
    ];

    const mockPumps = [
        { id: 1, pumpNumber: 1, product: 'PMS', tankId: 1, isActive: true, tank: { name: 'Tank 1 (PMS)' } },
        { id: 2, pumpNumber: 2, product: 'AGO', tankId: 2, isActive: true, tank: { name: 'Tank 2 (AGO)' } },
    ];

    const mockTanks = [
        { id: 1, name: 'Tank 1 (PMS)', product: 'PMS', capacityLitres: 33000, isActive: true },
        { id: 2, name: 'Tank 2 (AGO)', product: 'AGO', capacityLitres: 45000, isActive: true },
    ];

    const mockAttendants = [
        { id: 1, fullName: 'Garba Attendant', phone: '+2348011112222', isActive: true },
        { id: 2, fullName: 'Sani Attendant', phone: '+2348033334444', isActive: true },
    ];

    const mockRules = [
        { id: 1, product: 'PMS', thresholdLitres: 100, voucherLitres: 5, expiryDays: 30, windowMonths: 12, isActive: true },
        { id: 2, product: 'AGO', thresholdLitres: 200, voucherLitres: 10, expiryDays: 30, windowMonths: 12, isActive: true },
    ];

    const mockStickers = [
        { id: 1, stickerNumber: '001', status: 'active', batchLabel: 'Batch 1', vehicle: { plateNumber: 'KRD-882-XA' } },
        { id: 2, stickerNumber: '002', status: 'unassigned', batchLabel: 'Batch 1', vehicle: null },
    ];

    const mockAuditLogs = [
        {
            id: 1,
            action: 'set_price',
            entity: 'StationPrice',
            entityId: 1,
            actor: { fullName: 'Ibrahim Admin', role: 'admin' },
            createdAt: '2026-11-20T10:15:00.000Z',
            ip: '192.168.1.50',
        },
    ];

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

                // Station list / detail for Admin station context switcher (PRD v1.5 F19-AC2)
                if (url.endsWith('/stations')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: [{ id: 1, name: 'Ikeja Flagship', readingsEnabled: true, isActive: true }],
                        }),
                    };
                }
                if (/\/stations\/1$/.test(url)) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: { id: 1, name: 'Ikeja Flagship', readingsEnabled: true, isActive: true },
                        }),
                    };
                }

                // Station prices
                if (url.includes('/station/prices')) {
                    if (opts.method === 'PUT') {
                        const body = JSON.parse(opts.body);
                        return {
                            ok: true,
                            status: 200,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ success: true, data: { ...body } }),
                        };
                    }
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            status: 'success',
                            data: JSON.parse(JSON.stringify(mockPrices)),
                        }),
                    };
                }

                // Station costs
                if (url.includes('/station/costs') && opts.method === 'PUT') {
                    const body = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: { ...body } }),
                    };
                }

                // Forecourt pumps
                if (url.includes('/station/pumps')) {
                    if (opts.method === 'POST') {
                        const body = JSON.parse(opts.body);
                        return {
                            ok: true,
                            status: 201,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ success: true, data: { id: 3, ...body } }),
                        };
                    }
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: JSON.parse(JSON.stringify(mockPumps)) }),
                    };
                }

                // Forecourt tanks
                if (url.includes('/station/tanks')) {
                    if (opts.method === 'POST') {
                        const body = JSON.parse(opts.body);
                        return {
                            ok: true,
                            status: 201,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ success: true, data: { id: 3, ...body } }),
                        };
                    }
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: JSON.parse(JSON.stringify(mockTanks)) }),
                    };
                }

                // Forecourt attendants
                if (url.includes('/station/attendants')) {
                    if (opts.method === 'POST') {
                        const body = JSON.parse(opts.body);
                        return {
                            ok: true,
                            status: 201,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ success: true, data: { id: 3, ...body } }),
                        };
                    }
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: JSON.parse(JSON.stringify(mockAttendants)) }),
                    };
                }

                // Loyalty rules
                if (url.includes('/loyalty-rules')) {
                    if (opts.method === 'PUT') {
                        const body = JSON.parse(opts.body);
                        return {
                            ok: true,
                            status: 200,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ success: true, rule: { ...body } }),
                        };
                    }
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, rules: JSON.parse(JSON.stringify(mockRules)) }),
                    };
                }

                // Stickers
                if (url.includes('/stickers/ranges') && opts.method === 'POST') {
                    const body = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: { createdCount: body.endNumber - body.startNumber + 1 } }),
                    };
                }

                if (url.includes('/stickers/') && url.includes('/status') && opts.method === 'PATCH') {
                    const match = url.match(/\/stickers\/([^/]+)\/status/);
                    const stickerNum = match ? match[1] : '';
                    if (stickerNum === '999') {
                        return {
                            ok: false,
                            status: 404,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ message: `Sticker #${stickerNum} not found` }),
                        };
                    }
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true }),
                    };
                }

                if (url.includes('/stickers') && opts.method === 'GET') {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                stickers: JSON.parse(JSON.stringify(mockStickers)),
                                total: mockStickers.length,
                                page: 1,
                                pages: 1,
                            },
                        }),
                    };
                }

                // Audit logs
                if (url.includes('/audit-logs') && opts.method === 'GET') {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            total: mockAuditLogs.length,
                            limit: 50,
                            offset: 0,
                            logs: JSON.parse(JSON.stringify(mockAuditLogs)),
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

        // PRD v1.5: Admin starts in Network view; select Station 1 via header switcher for single-station settings tabs
        if (user.role === 'admin') {
            const homeRes = await agent.get('/');
            const swCsrf = extractCsrf(homeRes.text);
            await agent
                .post('/station-context')
                .send({ _csrf: swCsrf, stationId: '1', returnTo: '/settings' });
        }

        return agent;
    }

    function extractCsrf(html) {
        const match = html.match(/name="_csrf"\s+value="([^"]+)"/);
        return match ? match[1] : '';
    }

    it('requires authentication for /settings routes and redirects to /login', async () => {
        const app = setupMockApp();
        const client = request(app);

        const res = await client.get('/settings');
        assert.equal(res.status, 302);
        assert.equal(res.headers.location, '/login');
    });

    it('blocks supervisor and attendant roles with HTTP 403 Forbidden (RBAC)', async () => {
        const app = setupMockApp();
        const supervisorAgent = await loginAs(app, supervisorUser);
        const attendantAgent = await loginAs(app, attendantUser);

        const supRes = await supervisorAgent.get('/settings');
        assert.equal(supRes.status, 403);
        assert.match(supRes.text, /Access Denied/i);

        const attRes = await attendantAgent.get('/settings');
        assert.equal(attRes.status, 403);
        assert.match(attRes.text, /Access Denied/i);
    });

    it('strictly hides confidential dealer cost from manager role on prices tab (PRD F5-AC2)', async () => {
        const app = setupMockApp();
        const managerAgent = await loginAs(app, managerUser);

        const res = await managerAgent.get('/settings?tab=prices');
        assert.equal(res.status, 200);

        // Retail prices shown
        assert.match(res.text, /650\.00/);
        assert.match(res.text, /1,200\.00/);

        // Confidential dealer costs strictly omitted
        assert.doesNotMatch(res.text, /610\.00/);
        assert.doesNotMatch(res.text, /1,120\.00/);
        assert.doesNotMatch(res.text, /Dealer Cost \(Confidential\)/);
        assert.doesNotMatch(res.text, /CONFIDENTIAL · ADMIN ONLY/);
        assert.doesNotMatch(res.text, /action="\/settings\/costs"/);

        // Zero odometer (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('renders confidential dealer cost and cost update form for admin role (PRD F5-AC2)', async () => {
        const app = setupMockApp();
        const adminAgent = await loginAs(app, adminUser);

        const res = await adminAgent.get('/settings?tab=prices');
        assert.equal(res.status, 200);

        // Retail prices shown
        assert.match(res.text, /650\.00/);
        assert.match(res.text, /1,200\.00/);

        // Confidential dealer costs and form rendered
        assert.match(res.text, /610\.00/);
        assert.match(res.text, /1,120\.00/);
        assert.match(res.text, /CONFIDENTIAL · ADMIN ONLY/);
        assert.match(res.text, /action="\/settings\/costs"/);
    });

    it('allows manager to update retail prices (PRD F5-AC1)', async () => {
        let capturedPayload = null;
        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/station/prices') && opts.method === 'PUT') {
                    capturedPayload = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: capturedPayload }),
                    };
                }
                return null;
            },
        });
        const managerAgent = await loginAs(app, managerUser);
        const page = await managerAgent.get('/settings?tab=prices');
        const csrfToken = extractCsrf(page.text);

        const res = await managerAgent.post('/settings/prices').send({
            _csrf: csrfToken,
            product: 'PMS',
            pricePerLitre: '670.50',
            effectiveFrom: '2026-11-21',
        });

        assert.equal(res.status, 302);
        assert.equal(res.headers.location, '/settings?tab=prices');
        assert.equal(capturedPayload?.product, 'PMS');
        assert.equal(capturedPayload?.pricePerLitre, 670.5);
    });

    it('blocks manager from updating confidential dealer costs with HTTP 403 Forbidden', async () => {
        const app = setupMockApp();
        const managerAgent = await loginAs(app, managerUser);
        const page = await managerAgent.get('/settings?tab=prices');
        const csrfToken = extractCsrf(page.text);

        const res = await managerAgent.post('/settings/costs').send({
            _csrf: csrfToken,
            product: 'PMS',
            costPerLitre: '620.00',
        });

        assert.equal(res.status, 403);
        assert.match(res.text, /Access Denied|Admin Privileges Required/i);
    });

    it('allows admin to update confidential dealer costs (PRD F5-AC2)', async () => {
        let capturedCostPayload = null;
        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/station/costs') && opts.method === 'PUT') {
                    capturedCostPayload = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: capturedCostPayload }),
                    };
                }
                return null;
            },
        });
        const adminAgent = await loginAs(app, adminUser);
        const page = await adminAgent.get('/settings?tab=prices');
        const csrfToken = extractCsrf(page.text);

        const res = await adminAgent.post('/settings/costs').send({
            _csrf: csrfToken,
            product: 'AGO',
            costPerLitre: '1135.00',
            effectiveFrom: '2026-11-22',
        });

        assert.equal(res.status, 302);
        assert.equal(res.headers.location, '/settings?tab=prices');
        assert.equal(capturedCostPayload?.product, 'AGO');
        assert.equal(capturedCostPayload?.costPerLitre, 1135.0);
    });

    it('renders forecourt hardware assets and handles pump, tank, and attendant creation (PRD Section 3.1 & 8)', async () => {
        let addedPump = null;
        let addedTank = null;
        let addedAttendant = null;

        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/station/pumps') && opts.method === 'POST') {
                    addedPump = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: { id: 5, ...addedPump } }),
                    };
                }
                if (url.includes('/station/tanks') && opts.method === 'POST') {
                    addedTank = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: { id: 5, ...addedTank } }),
                    };
                }
                if (url.includes('/station/attendants') && opts.method === 'POST') {
                    addedAttendant = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: { id: 5, ...addedAttendant } }),
                    };
                }
                return null;
            },
        });
        const managerAgent = await loginAs(app, managerUser);

        // View forecourt tab
        const page = await managerAgent.get('/settings?tab=forecourt');
        assert.equal(page.status, 200);
        assert.match(page.text, /Pump #1/);
        assert.match(page.text, /Tank 1 \(PMS\)/);
        assert.match(page.text, /Garba Attendant/);

        const csrfToken = extractCsrf(page.text);

        // 1. Add Pump
        const pumpRes = await managerAgent.post('/settings/pumps').send({
            _csrf: csrfToken,
            pumpNumber: '3',
            product: 'PMS',
            tankId: '1',
        });
        assert.equal(pumpRes.status, 302);
        assert.equal(pumpRes.headers.location, '/settings?tab=forecourt');
        assert.equal(addedPump?.pumpNumber, 3);
        assert.equal(addedPump?.product, 'PMS');
        assert.equal(addedPump?.tankId, 1);

        // 2. Add Tank
        const tankRes = await managerAgent.post('/settings/tanks').send({
            _csrf: csrfToken,
            name: 'Tank 3 (PMS Commercial)',
            product: 'PMS',
            capacityLitres: '45000',
        });
        assert.equal(tankRes.status, 302);
        assert.equal(tankRes.headers.location, '/settings?tab=forecourt');
        assert.equal(addedTank?.name, 'Tank 3 (PMS Commercial)');
        assert.equal(addedTank?.capacityLitres, 45000);

        // 3. Add Attendant
        const attendantRes = await managerAgent.post('/settings/attendants').send({
            _csrf: csrfToken,
            fullName: 'Kabiru Attendant',
            phone: '08099887766',
        });
        assert.equal(attendantRes.status, 302);
        assert.equal(attendantRes.headers.location, '/settings?tab=forecourt');
        assert.equal(addedAttendant?.fullName, 'Kabiru Attendant');
        assert.equal(addedAttendant?.phone, '08099887766');
    });

    it('blocks manager from accessing loyalty rules and audit log tabs with HTTP 403 Forbidden', async () => {
        const app = setupMockApp();
        const managerAgent = await loginAs(app, managerUser);

        const loyaltyRes = await managerAgent.get('/settings?tab=loyalty');
        assert.equal(loyaltyRes.status, 403);
        assert.match(loyaltyRes.text, /Admin Privileges Required/i);

        const auditRes = await managerAgent.get('/settings?tab=audit');
        assert.equal(auditRes.status, 403);
        assert.match(auditRes.text, /Admin Privileges Required/i);
    });

    it('renders loyalty rules configuration for admin and handles updates (PRD F6-AC1)', async () => {
        let updatedRule = null;
        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/loyalty-rules') && opts.method === 'PUT') {
                    updatedRule = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, rule: updatedRule }),
                    };
                }
                return null;
            },
        });
        const adminAgent = await loginAs(app, adminUser);

        const page = await adminAgent.get('/settings?tab=loyalty');
        assert.equal(page.status, 200);
        assert.match(page.text, /Loyalty Reward Rule Engine/);
        assert.match(page.text, /100 L/);
        assert.match(page.text, /5 L free fuel/);

        const csrfToken = extractCsrf(page.text);
        const res = await adminAgent.post('/settings/loyalty-rules').send({
            _csrf: csrfToken,
            product: 'PMS',
            thresholdLitres: '150',
            voucherLitres: '7.5',
            expiryDays: '30',
        });

        assert.equal(res.status, 302);
        assert.equal(res.headers.location, '/settings?tab=loyalty');
        assert.equal(updatedRule?.product, 'PMS');
        assert.equal(updatedRule?.thresholdLitres, 150);
        assert.equal(updatedRule?.voucherLitres, 7.5);
    });

    it('renders sticker batches, registers printed range for admin, and marks sticker void (PRD F3-AC1, F3-AC4)', async () => {
        let registeredRange = null;
        let voidedNumber = null;
        let voidBody = null;

        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/stickers/ranges') && opts.method === 'POST') {
                    registeredRange = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: { createdCount: 100 } }),
                    };
                }
                if (url.includes('/stickers/') && url.includes('/status') && opts.method === 'PATCH') {
                    const match = url.match(/\/stickers\/([^/]+)\/status/);
                    voidedNumber = match ? match[1] : '';
                    voidBody = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true }),
                    };
                }
                return null;
            },
        });
        const adminAgent = await loginAs(app, adminUser);

        const page = await adminAgent.get('/settings?tab=stickers');
        assert.equal(page.status, 200);
        assert.match(page.text, /Numbered Sticker Inventory/);
        assert.match(page.text, /#001/);
        assert.match(page.text, /Register Printed Sticker Range/);

        const csrfToken = extractCsrf(page.text);

        // 1. Register Range
        const rangeRes = await adminAgent.post('/settings/stickers/ranges').send({
            _csrf: csrfToken,
            startNumber: '101',
            endNumber: '200',
            batchLabel: 'Batch 2 (Roll 5)',
            generateTokens: 'on',
        });
        assert.equal(rangeRes.status, 302);
        assert.equal(rangeRes.headers.location, '/settings?tab=stickers');
        assert.equal(registeredRange?.startNumber, 101);
        assert.equal(registeredRange?.endNumber, 200);
        assert.equal(registeredRange?.batchLabel, 'Batch 2 (Roll 5)');

        // 2. Mark Sticker Void with required reason
        const voidRes = await adminAgent.post('/settings/stickers/002/status').send({
            _csrf: csrfToken,
            status: 'void',
            reason: 'Torn during application on windshield',
        });
        assert.equal(voidRes.status, 302);
        assert.equal(voidRes.headers.location, '/settings?tab=stickers');
        assert.equal(voidedNumber, '002');
        assert.equal(voidBody?.status, 'void');
        assert.equal(voidBody?.reason, 'Torn during application on windshield');
    });

    it('handles non-existent sticker status update with friendly HTTP 404 page', async () => {
        const app = setupMockApp();
        const managerAgent = await loginAs(app, managerUser);
        const page = await managerAgent.get('/settings?tab=stickers');
        const csrfToken = extractCsrf(page.text);

        const res = await managerAgent.post('/settings/stickers/999/status').send({
            _csrf: csrfToken,
            status: 'void',
            reason: 'Testing non-existent sticker',
        });

        assert.equal(res.status, 404);
        assert.match(res.text, /Sticker Not Found/i);
    });

    it('renders station audit log trail for admin with filters (PRD F12)', async () => {
        const app = setupMockApp();
        const adminAgent = await loginAs(app, adminUser);

        const res = await adminAgent.get('/settings?tab=audit&entity=StationPrice&action=set_price');
        assert.equal(res.status, 200);

        assert.match(res.text, /Station Immutable Audit Log/);
        assert.match(res.text, /set_price/);
        assert.match(res.text, /StationPrice/);
        assert.match(res.text, /Ibrahim Admin/);
        assert.match(res.text, /192\.168\.1\.50/);

        // Zero odometer (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('preserves form inputs across redirect on validation error', async () => {
        const app = setupMockApp();
        const managerAgent = await loginAs(app, managerUser);
        const page = await managerAgent.get('/settings?tab=prices');
        const csrfToken = extractCsrf(page.text);

        // Invalid price (negative number)
        const postRes = await managerAgent.post('/settings/prices').send({
            _csrf: csrfToken,
            product: 'PMS',
            pricePerLitre: '-50',
            effectiveFrom: '2026-11-25',
        });
        assert.equal(postRes.status, 302);
        assert.equal(postRes.headers.location, '/settings?tab=prices');

        // Following redirect re-renders preserved values
        const redirected = await managerAgent.get('/settings?tab=prices');
        assert.equal(redirected.status, 200);
        assert.match(redirected.text, /Retail price per litre must be a positive number/);
        assert.match(redirected.text, /value="-50"/);
        assert.match(redirected.text, /value="2026-11-25"/);
    });

    it('enforces required batchLabel when registering sticker range (PRD F3-AC1)', async () => {
        const app = setupMockApp();
        const adminAgent = await loginAs(app, adminUser);
        const page = await adminAgent.get('/settings?tab=stickers');
        const csrfToken = extractCsrf(page.text);

        const res = await adminAgent.post('/settings/stickers/ranges').send({
            _csrf: csrfToken,
            startNumber: '101',
            endNumber: '200',
            batchLabel: '   ', // Blank label
        });

        assert.equal(res.status, 302);
        assert.equal(res.headers.location, '/settings?tab=stickers');

        const redirected = await adminAgent.get('/settings?tab=stickers');
        assert.equal(redirected.status, 200);
        assert.match(redirected.text, /Batch label is required/);
    });

    it('surfaces backend API failures without silent error swallowing (Rule 3)', async () => {
        const app = setupMockApp({
            customFetch: async (url) => {
                if (url.includes('/station/pumps')) {
                    return {
                        ok: false,
                        status: 500,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ message: 'Database connection failed' }),
                    };
                }
                return null;
            },
        });
        const managerAgent = await loginAs(app, managerUser);

        const res = await managerAgent.get('/settings?tab=forecourt');
        assert.equal(res.status, 500);
        assert.match(res.text, /Database connection failed|Failed to load station settings/);
    });

    it('preserves dropdown selections across redirect on forecourt validation error', async () => {
        const app = setupMockApp();
        const managerAgent = await loginAs(app, managerUser);
        const page = await managerAgent.get('/settings?tab=forecourt');
        const csrfToken = extractCsrf(page.text);

        // Invalid pump number (e.g. non-positive)
        const res = await managerAgent.post('/settings/pumps').send({
            _csrf: csrfToken,
            pumpNumber: '-1',
            product: 'AGO',
            tankId: '2',
        });

        assert.equal(res.status, 302);
        assert.equal(res.headers.location, '/settings?tab=forecourt');

        const redirected = await managerAgent.get('/settings?tab=forecourt');
        assert.equal(redirected.status, 200);
        assert.match(redirected.text, /Pump number must be a positive integer/);
        // Verify AGO and Tank 2 are selected
        assert.match(redirected.text, /value="AGO"\s+selected/);
        assert.match(redirected.text, /value="2"\s+selected/);
    });
});
