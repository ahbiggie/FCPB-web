import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { ApiClient, ApiError } from '../../src/services/apiClient.js';
import { createApp } from '../../src/app.js';
import { roleSatisfies, isAdminOrAbove, isManagerOrAbove } from '../../src/utils/roles.js';
import { handleApiFailure } from '../../src/utils/controllerHelpers.js';

function extractCsrf(html) {
    const match = html.match(/name="_csrf"\s+value="([^"]+)"/);
    return match ? match[1] : '';
}

function assertZeroClientJs(html, label) {
    assert.ok(!/<script\b/i.test(html), `${label} must contain zero <script> tags (D34)`);
    assert.ok(!/\son(?:click|change|submit|input|load|focus|blur)\s*=/i.test(html), `${label} must contain zero inline JS event handlers (D34)`);
}

function createBug2Harness({ failSetPrice = false } = {}) {
    const stations = [
        {
            id: 1,
            name: 'Ikeja Flagship',
            address: '12 Allen Ave',
            readingsEnabled: true,
            maxNairaPerLitre: '20.00',
            maxPercent: '2.00',
            isActive: true,
        },
    ];
    const stationPrices = new Map([
        [1, [{ product: 'PMS', pricePerLitre: '920.00' }, { product: 'AGO', pricePerLitre: '1120.00' }]],
    ]);
    const staff = [
        { id: 1, fullName: 'Admin User', phone: '+2348010000001', role: 'admin', stationId: null, isActive: true },
        { id: 2, fullName: 'Ikeja Manager', phone: '+2348010000002', role: 'manager', stationId: 1, isActive: true },
        { id: 3, fullName: 'Ikeja Supervisor', phone: '+2348010000003', role: 'supervisor', stationId: 1, isActive: true },
    ];
    const recorded = [];

    const fetchMock = async (url, init = {}) => {
        const parsed = new URL(url);
        const method = init.method || 'GET';
        const body = init.body ? JSON.parse(init.body) : null;
        const authHeader = String(init.headers?.Authorization || '');
        const isSuperAdminCaller = authHeader.includes('tok-superadmin');
        recorded.push({ method, pathname: parsed.pathname, search: parsed.search, body });

        const okJson = (data, status = 200) => ({
            ok: true,
            status,
            headers: new Map([['content-type', 'application/json']]),
            json: async () => ({ success: true, data }),
            text: async () => JSON.stringify({ success: true, data }),
        });

        const errJson = (status, message, code = null) => ({
            ok: false,
            status,
            headers: new Map([['content-type', 'application/json']]),
            json: async () => ({ success: false, message, ...(code ? { code } : {}) }),
            text: async () => JSON.stringify({ success: false, message, ...(code ? { code } : {}) }),
        });

        if (parsed.pathname.endsWith('/auth/login')) {
            if (body.phone === '08099990001') {
                return okJson({ status: 'otp_required', otpRequired: true, challengeToken: 'ch-1', maskedPhone: '***0001' });
            }
            const found = staff.find((u) => u.phone === body.phone || u.phone === `+234${body.phone.slice(1)}`);
            if (found) {
                return okJson({ user: found, accessToken: `tok-${found.role}-${found.id}`, mustChangePassword: false });
            }
            return errJson(401, 'Invalid credentials');
        }

        if (parsed.pathname.endsWith('/auth/superadmin/verify-otp')) {
            return okJson({
                user: { id: 99, fullName: 'Platform Owner', phone: '+2348099990001', role: 'superadmin', stationId: null },
                accessToken: 'tok-superadmin',
                mustChangePassword: false,
            });
        }

        if (parsed.pathname.endsWith('/platform/stations') && method === 'GET') {
            return okJson({
                evaluatedAt: '2026-12-06T12:00:00.000Z',
                thresholds: { openingHourStart: 6, openingHourEnd: 22, stationHealthGreenMaxHours: 4, stationHealthAmberMaxHours: 8, reviewQueueAmberHours: 24 },
                stations: stations.map((s) => ({
                    ...s,
                    health: { status: 'green', lastFillAt: '2026-12-06T11:30:00.000Z', openingHoursSinceLastFill: 0.5, pendingReviewCount: 0, reasons: [] },
                })),
            });
        }

        if (parsed.pathname.endsWith('/platform/users') && method === 'POST') {
            const newUser = {
                id: staff.length + 10,
                fullName: body.fullName,
                phone: body.phone.startsWith('0') ? `+234${body.phone.slice(1)}` : body.phone,
                role: body.role,
                stationId: body.stationId ?? null,
                isActive: true,
            };
            staff.push(newUser);
            return okJson({ user: newUser }, 201);
        }

        if (/\/platform\/users\/\d+$/.test(parsed.pathname) && method === 'GET') {
            const id = Number(parsed.pathname.split('/').pop());
            const u = staff.find((s) => s.id === id);
            return okJson({ user: u });
        }

        if (parsed.pathname.endsWith('/stations') && method === 'GET') {
            return okJson(stations);
        }

        if (parsed.pathname.endsWith('/stations') && method === 'POST') {
            const created = {
                id: stations.length + 1,
                name: body.name,
                address: body.address ?? null,
                readingsEnabled: Boolean(body.readingsEnabled),
                maxNairaPerLitre: body.maxNairaPerLitre ?? '20.00',
                maxPercent: body.maxPercent ?? '2.00',
                isActive: true,
            };
            stations.push(created);
            stationPrices.set(created.id, []);
            return okJson(created, 201);
        }

        if (/\/stations\/\d+$/.test(parsed.pathname) && method === 'GET') {
            const id = Number(parsed.pathname.split('/').pop());
            const found = stations.find((s) => s.id === id);
            if (!found) return errJson(404, 'Not found');
            return okJson(found);
        }

        if (/\/stations\/\d+$/.test(parsed.pathname) && method === 'PATCH') {
            // Mirror real API stations.routes.js:18 D31 gate for superadmin isActive mutations
            if (isSuperAdminCaller && body?.isActive !== undefined) {
                return errJson(401, 'Re-authentication required', 'REAUTH_REQUIRED');
            }
            const id = Number(parsed.pathname.split('/').pop());
            const idx = stations.findIndex((s) => s.id === id);
            stations[idx] = { ...stations[idx], ...body };
            return okJson(stations[idx]);
        }

        if (parsed.pathname.endsWith('/station/prices') && method === 'GET') {
            const stId = Number(parsed.searchParams.get('stationId') || 1);
            return okJson(stationPrices.get(stId) || []);
        }

        if (parsed.pathname.endsWith('/station/prices') && method === 'PUT') {
            if (failSetPrice) {
                return errJson(503, 'Price store unavailable');
            }
            const stId = Number(parsed.searchParams.get('stationId'));
            const list = (stationPrices.get(stId) || []).filter((p) => p.product !== body.product);
            list.push({ product: body.product, pricePerLitre: String(body.pricePerLitre) });
            stationPrices.set(stId, list);
            return okJson({ stationId: stId, product: body.product, pricePerLitre: String(body.pricePerLitre) });
        }

        if (parsed.pathname.endsWith('/station') && method === 'GET') {
            const match = authHeader.match(/tok-\w+-(\d+)/);
            const caller = match ? staff.find((u) => u.id === Number(match[1])) : null;
            const st = caller?.stationId ? stations.find((s) => s.id === caller.stationId) : stations[0];
            return okJson(st || stations[0]);
        }

        if (parsed.pathname.endsWith('/staff') && method === 'GET') {
            return okJson(staff);
        }

        if (parsed.pathname.endsWith('/staff') && method === 'POST') {
            const created = { id: staff.length + 10, ...body, isActive: true };
            staff.push(created);
            return okJson(created, 201);
        }

        if (/\/staff\/\d+$/.test(parsed.pathname) && method === 'PATCH') {
            // Mirror real API stations.routes.js:29 D31 gate for superadmin staff mutations
            if (isSuperAdminCaller) {
                return errJson(401, 'Re-authentication required', 'REAUTH_REQUIRED');
            }
            const id = Number(parsed.pathname.split('/').pop());
            const idx = staff.findIndex((u) => u.id === id);
            staff[idx] = { ...staff[idx], ...body };
            return okJson(staff[idx]);
        }

        if (parsed.pathname.endsWith('/reports/daily')) {
            return okJson({
                date: '2026-12-06',
                totalFills: 0,
                totalLitres: 0,
                totalGrossNaira: 0,
                totalDiscountNaira: 0,
                totalNetNaira: 0,
                byProduct: {},
                recentFills: [],
            });
        }

        if (parsed.pathname.endsWith('/reports/volume-watch/badge')) {
            return okJson({ count: 0 });
        }

        return okJson({});
    };

    const apiClient = new ApiClient({ baseUrl: 'http://api.local/api/v1', fetch: fetchMock });
    const app = createApp({ apiClient, stationContextCacheTtlMs: 0 });
    return { app, stations, stationPrices, staff, recorded };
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

async function loginStandard(app, phone) {
    const agent = request.agent(app);
    const loginPage = await agent.get('/login');
    await agent.post('/login').type('form').send({
        _csrf: extractCsrf(loginPage.text),
        phone,
        password: 'StaffPassword123!',
    });
    return agent;
}

describe('Fix v1.6.1 Bug 2: Super Admin role inheritance & platform station create/edit', () => {
    it('allows Super Admin on every admin.routes.js route and POST /station-context while refusing Manager and Supervisor on all GET and POST routes', async () => {
        const { app, recorded } = createBug2Harness();
        const superAgent = await loginSuperAdmin(app);
        const managerAgent = await loginStandard(app, '+2348010000002');
        const supervisorAgent = await loginStandard(app, '+2348010000003');

        // Every GET admin route: Super Admin passes (200, or 302 -> /platform/users/:id for staff edit D31), Manager & Supervisor get 403
        for (const path of ['/stations', '/stations/new', '/stations/1/edit', '/staff', '/staff/new']) {
            const saRes = await superAgent.get(path);
            assert.equal(saRes.status, 200, `Super Admin must be allowed on GET ${path} (got ${saRes.status})`);

            const mgrRes = await managerAgent.get(path);
            assert.equal(mgrRes.status, 403, `Manager must be refused on GET ${path}`);

            const supRes = await supervisorAgent.get(path);
            assert.equal(supRes.status, 403, `Supervisor must be refused on GET ${path}`);
        }

        // /stations/1/edit for Super Admin shows header station switcher & hides isActive checkbox
        const saEditView = await superAgent.get('/stations/1/edit');
        assert.match(saEditView.text, /id="header-station-select"/);
        assert.doesNotMatch(saEditView.text, /type="checkbox" name="isActive"/);

        // /staff/2/edit redirects Super Admin cleanly to /platform/users/2 (D31 re-auth + reason), while refusing Manager & Supervisor
        const saStaffEditGet = await superAgent.get('/staff/2/edit');
        assert.equal(saStaffEditGet.status, 302);
        assert.equal(saStaffEditGet.headers.location, '/platform/users/2');
        assert.equal((await managerAgent.get('/staff/2/edit')).status, 403);
        assert.equal((await supervisorAgent.get('/staff/2/edit')).status, 403);

        // POST admin routes: Super Admin succeeds without triggering D31 logout
        const stForm = await superAgent.get('/stations/new');
        const csrf = extractCsrf(stForm.text);

        const saPostStation = await superAgent.post('/stations').type('form').send({
            _csrf: csrf,
            name: 'Admin Route Station',
            address: '1 Admin Way',
        });
        assert.equal(saPostStation.status, 302);
        assert.equal(saPostStation.headers.location, '/stations');

        // Even if isActive is posted on /stations/1/edit, Super Admin PATCH omits isActive so real API D31 gate is NOT triggered
        const saEditStation = await superAgent.post('/stations/1/edit').type('form').send({
            _csrf: csrf,
            name: 'Ikeja Flagship Updated',
            address: '12 Allen Ave',
            isActive: 'false',
        });
        assert.equal(saEditStation.status, 302);
        assert.equal(saEditStation.headers.location, '/stations');
        const stPatch = recorded.find((r) => r.method === 'PATCH' && r.pathname.endsWith('/stations/1'));
        assert.equal(stPatch.body.isActive, undefined, 'Super Admin PATCH /stations/1 must omit isActive');

        const saPostStaff = await superAgent.post('/staff').type('form').send({
            _csrf: csrf,
            fullName: 'New Sup',
            phone: '08055512345',
            role: 'supervisor',
            stationId: '1',
            password: 'Password123!',
        });
        assert.equal(saPostStaff.status, 302);
        assert.equal(saPostStaff.headers.location, '/staff');

        const saEditStaff = await superAgent.post('/staff/2/edit').type('form').send({
            _csrf: csrf,
            fullName: 'Ikeja Manager Updated',
            role: 'manager',
            stationId: '1',
            isActive: 'true',
        });
        assert.equal(saEditStaff.status, 302);
        assert.equal(saEditStaff.headers.location, '/platform/users/2');

        const saCtx = await superAgent.post('/station-context').type('form').send({
            _csrf: csrf,
            stationId: '1',
            returnTo: '/stations',
        });
        assert.equal(saCtx.status, 302);
        assert.equal(saCtx.headers.location, '/stations');

        // BOTH Manager and Supervisor must be refused (403) across ALL 5 admin POST routes
        const mgrCsrf = extractCsrf((await managerAgent.get('/')).text);
        const supCsrf = extractCsrf((await supervisorAgent.get('/')).text);
        const adminPosts = [
            ['/stations', { name: 'Blocked' }],
            ['/stations/1/edit', { name: 'Blocked' }],
            ['/staff', { fullName: 'Blocked', phone: '08012345678', role: 'supervisor', stationId: '1', password: 'Password123!' }],
            ['/staff/2/edit', { fullName: 'Blocked', role: 'manager', stationId: '1' }],
            ['/station-context', { stationId: '1' }],
        ];
        for (const [postPath, payload] of adminPosts) {
            const mRes = await managerAgent.post(postPath).type('form').send({ _csrf: mgrCsrf, ...payload });
            assert.equal(mRes.status, 403, `Manager must get 403 on POST ${postPath}`);
            const sRes = await supervisorAgent.post(postPath).type('form').send({ _csrf: supCsrf, ...payload });
            assert.equal(sRes.status, 403, `Supervisor must get 403 on POST ${postPath}`);
        }
    });

    it('supports full platform flow: Super Admin creates station with prices, edits it without duplicate price writes, creates its Manager, and Manager logs in scoped to that station', async () => {
        const { app, recorded } = createBug2Harness();
        const superAgent = await loginSuperAdmin(app);

        // 1. /platform/stations shows Add Station and Edit links
        const listRes = await superAgent.get('/platform/stations');
        assert.equal(listRes.status, 200);
        assertZeroClientJs(listRes.text, '/platform/stations');
        assert.match(listRes.text, /href="\/platform\/stations\/new"/);
        assert.match(listRes.text, /href="\/platform\/stations\/1\/edit"/);

        // 2. GET /platform/stations/new uses platform layout (zero JS) with all required fields
        const newFormRes = await superAgent.get('/platform/stations/new');
        assert.equal(newFormRes.status, 200);
        assertZeroClientJs(newFormRes.text, '/platform/stations/new');
        assert.match(newFormRes.text, /class="platform-body"/);
        assert.match(newFormRes.text, /action="\/platform\/stations"/);
        assert.match(newFormRes.text, /name="name"/);
        assert.match(newFormRes.text, /name="address"/);
        assert.match(newFormRes.text, /name="pmsPrice"/);
        assert.match(newFormRes.text, /name="agoPrice"/);
        assert.match(newFormRes.text, /name="readingsEnabled"/);
        assert.match(newFormRes.text, /name="maxNairaPerLitre"/);
        assert.match(newFormRes.text, /name="maxPercent"/);

        // 3. POST /platform/stations creates station + sets PMS/AGO prices (no D31 re-auth)
        const createRes = await superAgent.post('/platform/stations').type('form').send({
            _csrf: extractCsrf(newFormRes.text),
            name: 'Lekki Phase 2 Hub',
            address: '88 Chevron Drive, Lekki',
            pmsPrice: '955.50',
            agoPrice: '1175.00',
            maxNairaPerLitre: '25.00',
            maxPercent: '3.50',
        });
        assert.equal(createRes.status, 302);
        assert.equal(createRes.headers.location, '/platform/stations');

        const createPriceCalls = recorded.filter((r) => r.method === 'PUT' && r.pathname.endsWith('/station/prices') && r.search === '?stationId=2');
        assert.equal(createPriceCalls.length, 2);
        assert.deepEqual(createPriceCalls.find((c) => c.body.product === 'PMS')?.body, { product: 'PMS', pricePerLitre: '955.50' });
        assert.deepEqual(createPriceCalls.find((c) => c.body.product === 'AGO')?.body, { product: 'AGO', pricePerLitre: '1175.00' });

        // 4. Redirected /platform/stations displays link "Add staff for this station" -> /platform/users/new?stationId=2
        const afterCreateRes = await superAgent.get('/platform/stations');
        assert.equal(afterCreateRes.status, 200);
        assert.match(afterCreateRes.text, /Add staff for this station/i);
        assert.match(afterCreateRes.text, /href="\/platform\/users\/new\?stationId=2"/);

        // 5. Edit station from platform panel: unchanged AGO price is NOT rewritten; changed PMS price IS updated
        const editFormRes = await superAgent.get('/platform/stations/2/edit');
        assert.equal(editFormRes.status, 200);
        assertZeroClientJs(editFormRes.text, '/platform/stations/2/edit');
        assert.match(editFormRes.text, /class="platform-body"/);
        assert.match(editFormRes.text, /value="955\.50"/);
        assert.match(editFormRes.text, /value="1175\.00"/);
        assert.doesNotMatch(editFormRes.text, /type="checkbox" name="isActive"/);
        assert.match(editFormRes.text, /action="\/platform\/stations\/\d+\/status"/, 'Deactivate control lives on the station edit page');

        const putCountBefore = recorded.filter((r) => r.method === 'PUT' && r.pathname.endsWith('/station/prices')).length;
        const editPostRes = await superAgent.post('/platform/stations/2/edit').type('form').send({
            _csrf: extractCsrf(editFormRes.text),
            name: 'Lekki Phase 2 Flagship',
            address: '90 Chevron Drive, Lekki',
            pmsPrice: '965.00',
            agoPrice: '1175.00',
            maxNairaPerLitre: '30.00',
            maxPercent: '4.00',
        });
        assert.equal(editPostRes.status, 302);
        assert.equal(editPostRes.headers.location, '/platform/stations');

        const newPricePuts = recorded.filter((r) => r.method === 'PUT' && r.pathname.endsWith('/station/prices')).slice(putCountBefore);
        assert.equal(newPricePuts.length, 1, 'unchanged AGO price must not emit duplicate PUT /station/prices');
        assert.deepEqual(newPricePuts[0].body, { product: 'PMS', pricePerLitre: '965.00' });

        const patchCall = recorded.find((r) => r.method === 'PATCH' && r.pathname.endsWith('/stations/2'));
        assert.equal(patchCall.body.isActive, undefined, 'platform edit PATCH must not send isActive');

        // 6. Follow "Add staff for this station": /platform/users/new?stationId=2 preselects station 2
        const newUserForm = await superAgent.get('/platform/users/new?stationId=2');
        assert.equal(newUserForm.status, 200);
        assert.match(newUserForm.text, /<option value="2"\s+selected>/);

        const createMgrRes = await superAgent.post('/platform/users/new').type('form').send({
            _csrf: extractCsrf(newUserForm.text),
            fullName: 'Chinedu Lekki Manager',
            phone: '08077700222',
            password: 'ManagerPassword#2026',
            role: 'manager',
            stationId: '2',
        });
        assert.equal(createMgrRes.status, 302);

        // 7. New Manager logs in and sees only their assigned station
        const mgrAgent = await loginStandard(app, '08077700222');
        const mgrHome = await mgrAgent.get('/');
        assert.equal(mgrHome.status, 200);
        assert.doesNotMatch(mgrHome.text, /id="header-station-select"/);
        assert.equal((await mgrAgent.get('/stations')).status, 403);
        assert.equal((await mgrAgent.get('/platform/stations')).status, 403);
    });

    it('validates shared roleSatisfies helper, rejects invalid prices, handles partial price save errors, and preserves session on REAUTH_REQUIRED', async () => {
        assert.equal(roleSatisfies('superadmin', ['admin']), true);
        assert.equal(roleSatisfies('superadmin', ['manager', 'admin']), true);
        assert.equal(roleSatisfies('superadmin', ['superadmin']), true);
        assert.equal(roleSatisfies('admin', ['superadmin']), false);
        assert.equal(roleSatisfies('manager', ['admin']), false);
        assert.equal(roleSatisfies('supervisor', ['admin']), false);
        assert.equal(roleSatisfies(null, ['admin']), false);
        assert.equal(isAdminOrAbove('superadmin'), true);
        assert.equal(isAdminOrAbove('admin'), true);
        assert.equal(isAdminOrAbove('manager'), false);
        assert.equal(isManagerOrAbove('superadmin'), true);

        // handleApiFailure redirects 401 REAUTH_REQUIRED to /platform/reauth without wiping session
        const mockSession = { user: { id: 99, role: 'superadmin' }, encryptedToken: 'keep-me' };
        let redirectedTo = null;
        const handled = handleApiFailure(
            { originalUrl: '/stations/1/edit', session: mockSession, id: 'req-1' },
            { redirect: (url) => { redirectedTo = url; } },
            new ApiError('Re-authentication required', 401, null, { code: 'REAUTH_REQUIRED' }),
            'test.reauth',
        );
        assert.equal(handled, true);
        assert.equal(redirectedTo, '/platform/reauth?returnTo=%2Fstations%2F1%2Fedit');
        assert.equal(mockSession.user.id, 99, 'REAUTH_REQUIRED must NOT destroy session');
        assert.equal(mockSession.encryptedToken, 'keep-me');

        // Validation error on negative/zero prices
        const { app } = createBug2Harness();
        const superAgent = await loginSuperAdmin(app);
        const formRes = await superAgent.get('/platform/stations/new');
        const badPriceRes = await superAgent.post('/platform/stations').type('form').send({
            _csrf: extractCsrf(formRes.text),
            name: 'Bad Price Station',
            pmsPrice: '-50',
            agoPrice: '0',
        });
        assert.equal(badPriceRes.status, 400);
        assert.match(badPriceRes.text, /PMS retail price must be greater than 0/);
        assert.match(badPriceRes.text, /AGO retail price must be greater than 0/);

        // Partial-save failure on update: station details saved, price update failed -> redirects to edit with clear flashError
        const { app: failPriceApp } = createBug2Harness({ failSetPrice: true });
        const saFail = await loginSuperAdmin(failPriceApp);
        const editPage = await saFail.get('/platform/stations/1/edit');
        const partialRes = await saFail.post('/platform/stations/1/edit').type('form').send({
            _csrf: extractCsrf(editPage.text),
            name: 'Ikeja Flagship Renamed',
            pmsPrice: '999.00',
        });
        assert.equal(partialRes.status, 302);
        assert.equal(partialRes.headers.location, '/platform/stations/1/edit');
        const afterPartial = await saFail.get('/platform/stations/1/edit');
        assert.match(afterPartial.text, /details were saved, but updating retail prices failed/i);
    });
});
