import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { ApiClient } from '../../src/services/apiClient.js';
import { createApp } from '../../src/app.js';

const STAFF_PATCH_ALLOWED = new Set(['fullName', 'role', 'stationId', 'isActive', 'password']);

function createMockApp({ user, stations = null, staff = null, onRequest = null }) {
    const stationRows = stations ? [...stations] : [
        { id: 1, name: 'Ikeja Flagship', address: '12 Allen Ave', readingsEnabled: true, maxNairaPerLitre: '20.00', maxPercent: '2.00', isActive: true },
        { id: 2, name: 'Lekki Express', address: '14 Admiralty Way', readingsEnabled: false, maxNairaPerLitre: '15.00', maxPercent: '1.50', isActive: true },
    ];
    const staffRows = staff ? [...staff] : [
        { id: 1, fullName: 'Admin User', phone: '+2348010000001', role: 'admin', stationId: null, isActive: true },
        { id: 2, fullName: 'Ikeja Manager', phone: '+2348010000002', role: 'manager', stationId: 1, isActive: true },
        { id: 3, fullName: 'Lekki Supervisor', phone: '+2348010000003', role: 'supervisor', stationId: 2, isActive: true },
    ];
    const recorded = [];

    const fetchMock = async (url, init) => {
        const parsed = new URL(url);
        const body = init.body ? JSON.parse(init.body) : null;
        recorded.push({ method: init.method, pathname: parsed.pathname, search: parsed.search, body, headers: init.headers });

        if (onRequest) {
            const custom = await onRequest({ method: init.method, pathname: parsed.pathname, search: parsed.search, body });
            if (custom) {
                return {
                    ok: custom.status >= 200 && custom.status < 300,
                    status: custom.status,
                    headers: new Map([['content-type', 'application/json']]),
                    json: async () => custom.body,
                    text: async () => JSON.stringify(custom.body),
                };
            }
        }

        if (parsed.pathname.endsWith('/auth/login')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: { accessToken: 'tok-admin', user } }),
            };
        }
        if (parsed.pathname.endsWith('/stations') && init.method === 'GET') {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: stationRows }),
            };
        }
        if (parsed.pathname.endsWith('/stations') && init.method === 'POST') {
            const created = { id: stationRows.length + 1, ...body, isActive: true };
            stationRows.push(created);
            return {
                ok: true,
                status: 201,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: created }),
            };
        }
        if (/\/stations\/\d+$/.test(parsed.pathname) && init.method === 'GET') {
            const id = Number(parsed.pathname.split('/').pop());
            const found = stationRows.find((s) => s.id === id);
            return {
                ok: Boolean(found),
                status: found ? 200 : 404,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => (found ? { success: true, data: found } : { success: false, message: 'Station not found' }),
            };
        }
        if (/\/stations\/\d+$/.test(parsed.pathname) && init.method === 'PATCH') {
            const id = Number(parsed.pathname.split('/').pop());
            const idx = stationRows.findIndex((s) => s.id === id);
            stationRows[idx] = { ...stationRows[idx], ...body };
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: stationRows[idx] }),
            };
        }
        if (parsed.pathname.endsWith('/staff') && init.method === 'GET') {
            const filterStation = parsed.searchParams.get('stationId');
            const filtered = filterStation ? staffRows.filter((u) => String(u.stationId) === filterStation) : staffRows;
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: filtered }),
            };
        }
        if (parsed.pathname.endsWith('/staff') && init.method === 'POST') {
            const created = { id: staffRows.length + 1, ...body, isActive: true };
            staffRows.push(created);
            return {
                ok: true,
                status: 201,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: created }),
            };
        }
        if (/\/staff\/\d+$/.test(parsed.pathname) && init.method === 'PATCH') {
            // Mirror real API staffService.js whitelist: unknown fields (like phone) return 400
            for (const key of Object.keys(body || {})) {
                if (!STAFF_PATCH_ALLOWED.has(key)) {
                    return {
                        ok: false,
                        status: 400,
                        headers: new Map([['content-type', 'application/json']]),
                        json: async () => ({ success: false, message: `Unknown staff field: ${key}` }),
                    };
                }
            }
            const id = Number(parsed.pathname.split('/').pop());
            const idx = staffRows.findIndex((u) => u.id === id);
            staffRows[idx] = { ...staffRows[idx], ...body };
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: staffRows[idx] }),
            };
        }
        if (parsed.pathname.endsWith('/station')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: stationRows[0] }),
            };
        }
        return {
            ok: true,
            status: 200,
            headers: new Map([['content-type', 'application/json']]),
            json: async () => ({ success: true, data: {} }),
        };
    };

    const apiClient = new ApiClient({ baseUrl: 'http://api.test/api/v1', fetch: fetchMock });
    const app = createApp({ apiClient, stationContextCacheTtlMs: 30000 });
    return { app, recorded };
}

async function login(app, phone = '+2348010000001') {
    const lp = await request(app).get('/login');
    const lcsrf = lp.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const auth = await request(app)
        .post('/login')
        .set('Cookie', lp.headers['set-cookie'])
        .send({ _csrf: lcsrf, phone, password: 'Password123!' });
    const cookies = auth.headers['set-cookie'];
    const home = await request(app).get('/').set('Cookie', cookies);
    const csrf = home.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    return { cookies, csrf, home };
}

describe('Admin Header Station Switcher, Stations & Staff Pages (Phase C5 Batch W3)', () => {
    it('renders header station switcher (with query-preserving returnTo) and Stations/Staff nav for Admin, hidden from Manager/Supervisor', async () => {
        const { app: adminApp } = createMockApp({ user: { id: 1, fullName: 'Admin', role: 'admin', stationId: null } });
        const { cookies: adminCookies, home: adminHome } = await login(adminApp);
        assert.match(adminHome.text, /action="\/station-context"/);
        assert.match(adminHome.text, /All Stations \(Network\)/);
        assert.match(adminHome.text, /Ikeja Flagship/);
        assert.match(adminHome.text, /href="\/stations"/);
        assert.match(adminHome.text, /href="\/staff"/);
        assert.match(adminHome.text, /href="\/campaigns"/);

        const filteredPage = await request(adminApp).get('/campaigns?status=paused').set('Cookie', adminCookies);
        assert.match(filteredPage.text, /name="returnTo" value="\/campaigns\?status=paused"/);

        const { app: mgrApp } = createMockApp({ user: { id: 2, fullName: 'Manager', role: 'manager', stationId: 1 } });
        const { home: mgrHome } = await login(mgrApp, '+2348010000002');
        assert.doesNotMatch(mgrHome.text, /action="\/station-context"/);
        assert.doesNotMatch(mgrHome.text, /href="\/stations"/);
        assert.doesNotMatch(mgrHome.text, /href="\/staff"/);
        assert.match(mgrHome.text, /href="\/campaigns"/);

        const { app: supApp } = createMockApp({ user: { id: 3, fullName: 'Supervisor', role: 'supervisor', stationId: 1 } });
        const { home: supHome } = await login(supApp, '+2348010000003');
        assert.doesNotMatch(supHome.text, /action="\/station-context"/);
        assert.doesNotMatch(supHome.text, /href="\/campaigns"/);
    });

    it('supports Admin station list, D15 readingsEnabled=false default on new form, create with cache invalidation, and edit/deactivate', async () => {
        const { app, recorded } = createMockApp({ user: { id: 1, fullName: 'Admin', role: 'admin', stationId: null } });
        const { cookies, csrf } = await login(app);

        const newForm = await request(app).get('/stations/new').set('Cookie', cookies);
        assert.equal(newForm.status, 200);
        // D15 / F13-AC0: readingsEnabled must be unchecked by default on Add Station
        assert.match(newForm.text, /name="readingsEnabled" value="true"\s*>/);

        // Validation failure keeps Admin header station switcher populated on POST error re-render
        const badCreate = await request(app)
            .post('/stations')
            .set('Cookie', cookies)
            .send({ _csrf: csrf, name: '', maxNairaPerLitre: '200000' });
        assert.equal(badCreate.status, 400);
        assert.match(badCreate.text, /Ikeja Flagship/);
        assert.match(badCreate.text, /between 0 and 100000/);

        // Create Station C with readings off
        const createRes = await request(app)
            .post('/stations')
            .set('Cookie', cookies)
            .send({
                _csrf: csrf,
                name: 'Abuja Central',
                address: '5 Wuse Rd',
                maxNairaPerLitre: '25.00',
                maxPercent: '3.00',
            });
        assert.equal(createRes.status, 302);
        assert.equal(createRes.headers.location, '/stations');
        const postCall = recorded.find((r) => r.method === 'POST' && r.pathname.endsWith('/stations'));
        assert.equal(postCall.body.name, 'Abuja Central');
        assert.equal(postCall.body.readingsEnabled, false);
        assert.equal(postCall.body.maxNairaPerLitre, '25.00');

        // Header station switcher immediately reflects new station because cache was invalidated
        const refreshed = await request(app).get('/stations').set('Cookie', createRes.headers['set-cookie'] || cookies);
        assert.match(refreshed.text, /Abuja Central/);

        // Edit & deactivate station 2
        const editPage = await request(app).get('/stations/2/edit').set('Cookie', cookies);
        assert.equal(editPage.status, 200);
        assert.match(editPage.text, /Lekki Express/);

        const updateRes = await request(app)
            .post('/stations/2/edit')
            .set('Cookie', cookies)
            .send({
                _csrf: csrf,
                name: 'Lekki Express Updated',
                address: '14 Admiralty Way',
                maxNairaPerLitre: '10.00',
                maxPercent: '1.00',
                readingsEnabled: 'true',
                // isActive omitted -> false (deactivate)
            });
        assert.equal(updateRes.status, 302);
        const patchCall = recorded.find((r) => r.method === 'PATCH' && r.pathname.endsWith('/stations/2'));
        assert.equal(patchCall.body.isActive, false);
        assert.equal(patchCall.body.readingsEnabled, true);
    });

    it('supports Admin staff list, create, and edit honoring PATCH whitelist (no phone, no blank password)', async () => {
        const { app, recorded } = createMockApp({ user: { id: 1, fullName: 'Admin', role: 'admin', stationId: null } });
        const { cookies, csrf } = await login(app);

        const staffList = await request(app).get('/staff').set('Cookie', cookies);
        assert.equal(staffList.status, 200);
        assert.match(staffList.text, /Ikeja Manager/);
        assert.match(staffList.text, /Lekki Supervisor/);

        // Create Manager at Station 2
        const createStaff = await request(app)
            .post('/staff')
            .set('Cookie', cookies)
            .send({
                _csrf: csrf,
                fullName: 'New Lekki Mgr',
                phone: '+2348099990001',
                role: 'manager',
                stationId: '2',
                password: 'StrongPassword1!',
            });
        assert.equal(createStaff.status, 302);
        const postStaff = recorded.find((r) => r.method === 'POST' && r.pathname.endsWith('/staff'));
        assert.equal(postStaff.body.stationId, 2);

        // Edit staff 2: PATCH mock enforces real API whitelist -> phone & blank password must NOT be sent
        const editPage = await request(app).get('/staff/2/edit').set('Cookie', cookies);
        assert.equal(editPage.status, 200);
        assert.match(editPage.text, /disabled/);

        const editRes = await request(app)
            .post('/staff/2/edit')
            .set('Cookie', cookies)
            .send({
                _csrf: csrf,
                fullName: 'Ikeja Manager Renamed',
                phone: '+2348010000002', // even if tampered in POST, must NOT be sent to PATCH /staff/2
                displayPhone: '+2348010000002',
                role: 'manager',
                stationId: '1',
                isActive: 'true',
                password: '',
            });
        assert.equal(editRes.status, 302);
        const patchStaff = recorded.find((r) => r.method === 'PATCH' && r.pathname.endsWith('/staff/2'));
        assert.equal(patchStaff.body.fullName, 'Ikeja Manager Renamed');
        assert.equal('phone' in patchStaff.body, false);
        assert.equal('password' in patchStaff.body, false);

        // Switch header to station 2 -> GET /staff sends ?stationId=2
        const sw = await request(app)
            .post('/station-context')
            .set('Cookie', cookies)
            .send({ _csrf: csrf, stationId: '2', returnTo: '/staff' });
        const scopedCookies = sw.headers['set-cookie'] || cookies;
        const scopedStaff = await request(app).get('/staff').set('Cookie', scopedCookies);
        assert.equal(scopedStaff.status, 200);
        assert.match(scopedStaff.text, /Lekki Supervisor/);
        assert.doesNotMatch(scopedStaff.text, /Ikeja Manager Renamed/);
    });

    it('enforces RBAC (Manager 403, Supervisor 403), CSRF 403 on admin POSTs, and 401 session-clear redirect', async () => {
        const { app: mgrApp } = createMockApp({ user: { id: 2, fullName: 'Manager', role: 'manager', stationId: 1 } });
        const { cookies: mgrCookies } = await login(mgrApp, '+2348010000002');
        assert.equal((await request(mgrApp).get('/stations').set('Cookie', mgrCookies)).status, 403);
        assert.equal((await request(mgrApp).get('/staff').set('Cookie', mgrCookies)).status, 403);

        const { app: supApp } = createMockApp({ user: { id: 3, fullName: 'Supervisor', role: 'supervisor', stationId: 1 } });
        const { cookies: supCookies } = await login(supApp, '+2348010000003');
        assert.equal((await request(supApp).get('/stations').set('Cookie', supCookies)).status, 403);
        assert.equal((await request(supApp).get('/staff').set('Cookie', supCookies)).status, 403);

        const { app: adminApp } = createMockApp({ user: { id: 1, fullName: 'Admin', role: 'admin', stationId: null } });
        const { cookies: adminCookies } = await login(adminApp);
        assert.equal((await request(adminApp).post('/stations').set('Cookie', adminCookies).send({ name: 'No CSRF' })).status, 403);
        assert.equal((await request(adminApp).post('/staff').set('Cookie', adminCookies).send({ fullName: 'No CSRF' })).status, 403);

        // 401 from API redirects to /login and clears session
        let fail401 = false;
        const { app: expApp } = createMockApp({
            user: { id: 1, fullName: 'Admin', role: 'admin', stationId: null },
            onRequest: ({ pathname }) => (fail401 && pathname.endsWith('/stations') ? { status: 401, body: { message: 'Expired' } } : null),
        });
        const { cookies: expCookies } = await login(expApp);
        fail401 = true;
        const expRes = await request(expApp).get('/stations').set('Cookie', expCookies);
        assert.equal(expRes.status, 302);
        assert.equal(expRes.headers.location, '/login');
    });
});
