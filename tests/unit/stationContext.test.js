import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { ApiClient } from '../../src/services/apiClient.js';
import {
    parsePositiveStationId,
    getAdminStationId,
    adminStationQuery,
    apiRequestOptions,
    clearStationSessionState,
    safeLocalRedirect,
} from '../../src/utils/stationContext.js';
import { createStationContextMiddleware } from '../../src/middleware/stationContext.js';
import { createApp } from '../../src/app.js';
import logger from '../../src/utils/logger.js';

function createCapturingFetch(responseBody = { success: true, data: [] }, status = 200) {
    const calls = [];
    const fetchMock = async (url, init) => {
        calls.push({ url, init });
        return {
            ok: status >= 200 && status < 300,
            status,
            headers: new Map([['content-type', 'application/json']]),
            json: async () => responseBody,
            text: async () => JSON.stringify(responseBody),
        };
    };
    return { fetchMock, calls };
}

function makeMockApiClient({ user, stations = null, stationProfile = null, onRequest = null } = {}) {
    const defaultStations = stations ?? [
        { id: 1, name: 'Ikeja Flagship', readingsEnabled: true, isActive: true },
        { id: 2, name: 'Lekki Express', readingsEnabled: false, isActive: true },
    ];
    const fetchMock = async (url, init) => {
        const parsed = new URL(url);
        const pathWithQuery = `${parsed.pathname}${parsed.search}`;
        if (onRequest) {
            const custom = await onRequest({ url, pathname: parsed.pathname, search: parsed.search, init });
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
                json: async () => ({
                    success: true,
                    data: { accessToken: 'tok-test', user },
                }),
            };
        }
        if (parsed.pathname.endsWith('/health')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, status: 'ok' }),
            };
        }
        if (/\/stations\/\d+$/.test(parsed.pathname)) {
            const id = Number(parsed.pathname.split('/').pop());
            const found = defaultStations.find((s) => s.id === id);
            if (!found) {
                return {
                    ok: false,
                    status: 404,
                    headers: new Map([['content-type', 'application/json']]),
                    json: async () => ({ success: false, message: 'Station not found' }),
                };
            }
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: found }),
            };
        }
        if (parsed.pathname.endsWith('/stations')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: defaultStations }),
            };
        }
        if (parsed.pathname.endsWith('/station')) {
            const profile = stationProfile ?? defaultStations[0];
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: profile }),
            };
        }
        if (parsed.pathname.endsWith('/reports/volume-watch/badge')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: { uncontacted48hCount: 0 } }),
            };
        }
        if (parsed.pathname.endsWith('/purchases/review')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: [], meta: { total: 0 } }),
            };
        }
        return {
            ok: false,
            status: 404,
            headers: new Map([['content-type', 'application/json']]),
            json: async () => ({ success: false, message: `Not mocked: ${pathWithQuery}` }),
        };
    };
    return new ApiClient({ baseUrl: 'http://api.test/api/v1', fetch: fetchMock });
}

async function loginAs(app, phone = '+2348010000001') {
    const loginPage = await request(app).get('/login');
    const loginCsrf = loginPage.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const loginRes = await request(app)
        .post('/login')
        .set('Cookie', loginPage.headers['set-cookie'])
        .send({ _csrf: loginCsrf, phone, password: 'Password123!' });
    assert.equal(loginRes.status, 302);
    const cookies = loginRes.headers['set-cookie'];
    const home = await request(app).get('/').set('Cookie', cookies);
    const csrf = home.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    return { cookies, csrf, home };
}

describe('stationContext utilities (DEV-1 & CWE-601)', () => {
    it('parsePositiveStationId accepts valid INT4 strings/numbers and rejects arrays, objects, and out-of-range values', () => {
        assert.equal(parsePositiveStationId('1'), 1);
        assert.equal(parsePositiveStationId(42), 42);
        assert.equal(parsePositiveStationId(' 2147483647 '), 2147483647);
        assert.equal(parsePositiveStationId(''), null);
        assert.equal(parsePositiveStationId(null), null);
        assert.equal(parsePositiveStationId(undefined), null);
        assert.equal(parsePositiveStationId(true), null);
        assert.equal(parsePositiveStationId('0'), null);
        assert.equal(parsePositiveStationId('-5'), null);
        assert.equal(parsePositiveStationId('2147483648'), null);
        assert.equal(parsePositiveStationId('12abc'), null);
        assert.equal(parsePositiveStationId('1.5'), null);
        assert.equal(parsePositiveStationId(['2']), null);
        assert.equal(parsePositiveStationId({ toString: () => '2' }), null);
    });

    it('adminStationQuery enforces DEV-1: NEVER includes stationId for Manager or Supervisor', () => {
        const managerReq = {
            session: { user: { id: 2, role: 'manager', stationId: 1 }, activeStationId: 2 },
        };
        const supervisorReq = {
            session: { user: { id: 3, role: 'supervisor', stationId: 1 }, activeStationId: 2 },
        };

        assert.equal(getAdminStationId(managerReq), null);
        assert.deepEqual(adminStationQuery(managerReq, { date: '2026-06-01', stationId: 99 }), { date: '2026-06-01' });
        assert.deepEqual(adminStationQuery(supervisorReq, { period: 30, stationId: 1 }), { period: 30 });

        const adminStationReq = {
            session: { user: { id: 1, role: 'admin', stationId: 1 }, activeStationId: 2 },
        };
        assert.equal(getAdminStationId(adminStationReq), 2);
        assert.deepEqual(adminStationQuery(adminStationReq, { date: '2026-06-01' }), { date: '2026-06-01', stationId: 2 });

        const adminNetworkReq = {
            session: { user: { id: 1, role: 'admin', stationId: 1 } },
        };
        assert.equal(getAdminStationId(adminNetworkReq), null);
        assert.deepEqual(adminStationQuery(adminNetworkReq, { date: '2026-06-01', stationId: 2 }), { date: '2026-06-01' });
    });

    it('safeLocalRedirect allows local paths with query/hash and blocks protocol-relative, backslash, and control-char bypasses', () => {
        assert.equal(safeLocalRedirect('/today?date=2026-06-01#summary'), '/today?date=2026-06-01#summary');
        assert.equal(safeLocalRedirect('/campaigns/3'), '/campaigns/3');
        assert.equal(safeLocalRedirect('https://evil.example/'), '/');
        assert.equal(safeLocalRedirect('//evil.example/path'), '/');
        assert.equal(safeLocalRedirect('/\\evil.example'), '/');
        assert.equal(safeLocalRedirect('/\t/evil.com'), '/');
        assert.equal(safeLocalRedirect('/\x0b/evil.com'), '/');
        assert.equal(safeLocalRedirect('/.//evil.com'), '/');
        assert.equal(safeLocalRedirect('/..//evil.com'), '/');
        assert.equal(safeLocalRedirect('/today\r\nLocation: https://evil.example'), '/');
        assert.equal(safeLocalRedirect('javascript:alert(1)'), '/');
        assert.equal(safeLocalRedirect(null, '/today'), '/today');
        assert.equal(safeLocalRedirect('//evil.example', null), null);
    });

    it('apiRequestOptions forwards req.id and clearStationSessionState wipes station-bound caches', () => {
        assert.deepEqual(apiRequestOptions({ id: 'req-abc' }, { timeout: 2000 }), {
            timeout: 2000,
            requestId: 'req-abc',
        });
        const session = {
            user: { id: 1, role: 'admin' },
            currentLookupCard: { stickerNumber: 1 },
            currentStationData: { prices: {} },
            lastAttendantByPump: { 1: 2 },
            formReadings: { date: '2026-06-01' },
            formSettings: { type: 'price' },
        };
        clearStationSessionState(session);
        assert.deepEqual(Object.keys(session), ['user']);
    });
});

describe('ApiClient v1.5 extensions, path encoding & X-Request-Id forwarding', () => {
    it('forwards X-Request-Id, encodes path parameters, tolerates null opts, and calls v1.5 routes', async () => {
        const { fetchMock, calls } = createCapturingFetch({ success: true, data: {} });
        const client = new ApiClient({ baseUrl: 'http://api.test/api/v1', fetch: fetchMock });

        await client.stations.list('tok-1', { requestId: '11111111-1111-4111-8111-111111111111' });
        await client.stations.getById('tok-1', '../admin');
        await client.stations.create('tok-1', { name: 'Station B' }, { requestId: 'req-2' });
        await client.stations.update('tok-1', 2, { readingsEnabled: false });
        await client.staff.list('tok-1', { stationId: 2 });
        await client.staff.create('tok-1', { fullName: 'Ada', role: 'manager', stationId: 2 });
        await client.staff.update('tok-1', 5, { isActive: false });
        await client.campaigns.list('tok-1', { status: 'active' });
        await client.campaigns.getSummary('tok-1', '1?stationId=2');
        await client.station.getOwn('tok-1', null, { requestId: 'req-3' });
        await client.fleets.sendWinBackSms('tok-1', 10, {}, { stationId: 2 });
        await client.auth.refresh('ref-tok', null);
        await client.offline.getStickerCache('tok-1', '"etag-1"', null);

        assert.equal(calls[0].url, 'http://api.test/api/v1/stations');
        assert.equal(calls[0].init.headers['X-Request-Id'], '11111111-1111-4111-8111-111111111111');
        assert.equal(calls[1].url, 'http://api.test/api/v1/stations/..%2Fadmin');
        assert.equal(calls[2].init.method, 'POST');
        assert.equal(calls[2].init.headers['X-Request-Id'], 'req-2');
        assert.equal(calls[3].url, 'http://api.test/api/v1/stations/2');
        assert.equal(calls[3].init.method, 'PATCH');
        assert.equal(calls[4].url, 'http://api.test/api/v1/staff?stationId=2');
        assert.equal(calls[5].url, 'http://api.test/api/v1/staff');
        assert.equal(calls[6].url, 'http://api.test/api/v1/staff/5');
        assert.equal(calls[7].url, 'http://api.test/api/v1/campaigns?status=active');
        assert.equal(calls[8].url, 'http://api.test/api/v1/campaigns/1%3FstationId%3D2/summary');
        assert.equal(calls[9].url, 'http://api.test/api/v1/station');
        assert.equal(calls[9].init.headers['X-Request-Id'], 'req-3');
        assert.equal(calls[10].url, 'http://api.test/api/v1/fleets/10/win-back-sms?stationId=2');
        assert.equal(calls[11].init.headers.Cookie, 'refreshToken=ref-tok');
        assert.equal(calls[12].init.headers['If-None-Match'], '"etag-1"');
    });
});

describe('loadStationContext middleware behavior', () => {
    function buildProbeApp(apiClient, sessionRef, { cacheTtlMs = 0 } = {}) {
        const app = express();
        app.use((req, _res, next) => {
            req.id = 'probe-req-id';
            req.session = sessionRef;
            next();
        });
        app.use(createStationContextMiddleware(apiClient, { cacheTtlMs }));
        app.get('/probe', (_req, res) => {
            res.json({
                stations: res.locals.stations,
                activeStationId: res.locals.activeStationId,
                activeStation: res.locals.activeStation,
                readingsEnabled: res.locals.readingsEnabled,
            });
        });
        app.get('/health', (_req, res) => res.json({ ok: true }));
        app.get('/login', (_req, res) => res.json({ ok: true }));
        app.get('/offline/sticker-cache', (_req, res) => res.json({ ok: true }));
        return app;
    }

    it('populates Admin Network vs single-station locals, ignores inactive stations, and clears stale activeStationId', async () => {
        const stations = [
            { id: 1, name: 'Inactive Readings', readingsEnabled: true, isActive: false },
            { id: 2, name: 'Active No Readings', readingsEnabled: false, isActive: true },
        ];
        const session = { user: { id: 1, role: 'admin', stationId: 1 }, accessToken: 'tok' };
        const client = makeMockApiClient({ user: session.user, stations });
        const app = buildProbeApp(client, session);

        // Network view: inactive station with readingsEnabled=true must NOT flip readingsEnabled to true
        const resNet = await request(app).get('/probe').set('Accept', 'text/html');
        assert.equal(resNet.status, 200);
        assert.equal(resNet.body.stations.length, 2);
        assert.equal(resNet.body.activeStationId, null);
        assert.equal(resNet.body.readingsEnabled, false);

        // Single station selected
        session.activeStationId = 2;
        const resSingle = await request(app).get('/probe').set('Accept', 'text/html');
        assert.equal(resSingle.body.activeStationId, 2);
        assert.equal(resSingle.body.activeStation.name, 'Active No Readings');
        assert.equal(resSingle.body.readingsEnabled, false);

        // Stale nonexistent activeStationId gets cleared from session
        session.activeStationId = 999;
        const resStale = await request(app).get('/probe').set('Accept', 'text/html');
        assert.equal(resStale.body.activeStationId, null);
        assert.equal(resStale.body.activeStation, null);
        assert.equal(session.activeStationId, undefined);
    });

    it('calls GET /station without ?stationId= for Manager (DEV-1) with X-Request-Id, and makes 0 calls for Supervisor or Attendant', async () => {
        const seen = [];
        const managerSession = { user: { id: 2, role: 'manager', stationId: 1 }, accessToken: 'tok', activeStationId: 99 };
        const client = makeMockApiClient({
            user: managerSession.user,
            stationProfile: { id: 1, name: 'Ikeja', readingsEnabled: false },
            onRequest: (reqInfo) => {
                seen.push(reqInfo);
                return null;
            },
        });

        const mgrApp = buildProbeApp(client, managerSession);
        const mgrRes = await request(mgrApp).get('/probe').set('Accept', 'text/html');
        assert.equal(mgrRes.status, 200);
        assert.equal(mgrRes.body.readingsEnabled, false);
        assert.equal(mgrRes.body.activeStationId, 1);
        assert.equal(seen.length, 1);
        assert.equal(seen[0].pathname, '/api/v1/station');
        assert.equal(seen[0].search, '');
        assert.equal(seen[0].init.headers['X-Request-Id'], 'probe-req-id');

        // Supervisor makes 0 upstream API calls (keeps forecourt lookup latency minimal)
        seen.length = 0;
        const supSession = { user: { id: 3, role: 'supervisor', stationId: 1 }, accessToken: 'tok' };
        const supApp = buildProbeApp(client, supSession);
        const supRes = await request(supApp).get('/probe').set('Accept', 'text/html');
        assert.equal(supRes.body.activeStationId, 1);
        assert.equal(seen.length, 0);

        // Unknown role (e.g. attendant) makes 0 upstream API calls
        const attSession = { user: { id: 4, role: 'attendant', stationId: 1 }, accessToken: 'tok' };
        const attApp = buildProbeApp(client, attSession);
        await request(attApp).get('/probe').set('Accept', 'text/html');
        assert.equal(seen.length, 0);
    });

    it('skips /health, /login, /offline/*, CSV exports, and non-HTML requests', async () => {
        const seen = [];
        const session = { user: { id: 1, role: 'admin' }, accessToken: 'tok' };
        const client = makeMockApiClient({
            user: session.user,
            onRequest: (reqInfo) => {
                seen.push(reqInfo);
                return null;
            },
        });
        const app = buildProbeApp(client, session);

        await request(app).get('/health');
        await request(app).get('/login').set('Accept', 'text/html');
        await request(app).get('/offline/sticker-cache');
        await request(app).get('/probe?format=csv').set('Accept', 'text/html');
        await request(app).get('/probe').set('Accept', 'application/json');

        assert.equal(seen.length, 0);
    });

    it('caches station list, refreshes once on stale-cache miss for newly added station, and supports invalidateCache()', async () => {
        let stationListCalls = 0;
        const dynamicStations = [
            { id: 1, name: 'Ikeja Flagship', readingsEnabled: true, isActive: true },
        ];
        const session = { user: { id: 1, role: 'admin', stationId: 1 }, accessToken: 'tok' };
        const client = makeMockApiClient({
            user: session.user,
            onRequest: (reqInfo) => {
                if (reqInfo.pathname.endsWith('/stations')) {
                    stationListCalls += 1;
                    return { status: 200, body: { success: true, data: [...dynamicStations] } };
                }
                return null;
            },
        });
        const middleware = createStationContextMiddleware(client, { cacheTtlMs: 30000 });
        const app = express();
        app.use((req, _res, next) => {
            req.id = 'cache-test-id';
            req.session = session;
            next();
        });
        app.use(middleware);
        app.get('/probe', (_req, res) => res.json({
            activeStationId: res.locals.activeStationId,
            activeStation: res.locals.activeStation,
            stationsCount: res.locals.stations.length,
        }));

        // 1. Cold call populates cache (1 API call)
        const r1 = await request(app).get('/probe').set('Accept', 'text/html');
        assert.equal(r1.body.stationsCount, 1);
        assert.equal(stationListCalls, 1);

        // 2. Warm call hits cache (still 1 API call)
        const r2 = await request(app).get('/probe').set('Accept', 'text/html');
        assert.equal(r2.body.stationsCount, 1);
        assert.equal(stationListCalls, 1);

        // 3. New station 3 is added and selected while cache is still warm -> refreshes once, keeps station 3!
        dynamicStations.push({ id: 3, name: 'Victoria Island', readingsEnabled: false, isActive: true });
        session.activeStationId = 3;
        const r3 = await request(app).get('/probe').set('Accept', 'text/html');
        assert.equal(stationListCalls, 2);
        assert.equal(r3.body.activeStationId, 3);
        assert.equal(r3.body.activeStation.name, 'Victoria Island');
        assert.equal(session.activeStationId, 3);

        // 4. Explicit invalidateCache() forces a fresh API fetch
        middleware.invalidateCache();
        await request(app).get('/probe').set('Accept', 'text/html');
        assert.equal(stationListCalls, 3);
    });

    it('redirects to /login and clears session (including lastReceipt) on 401; logs warn on 403 and 500 while degrading softly', async () => {
        // 401 clears session and redirects to /login
        const session401 = {
            user: { id: 2, role: 'manager', stationId: 1 },
            accessToken: 'expired',
            lastReceipt: { driverName: 'Musa' },
            currentLookupCard: { stickerNumber: 1 },
        };
        const client401 = makeMockApiClient({
            user: session401.user,
            onRequest: () => ({ status: 401, body: { success: false, message: 'Token expired' } }),
        });
        const app401 = buildProbeApp(client401, session401);
        const res401 = await request(app401).get('/probe').set('Accept', 'text/html');
        assert.equal(res401.status, 302);
        assert.equal(res401.headers.location, '/login');
        assert.equal(session401.user, undefined);
        assert.equal(session401.accessToken, undefined);
        assert.equal(session401.lastReceipt, undefined);
        assert.equal(session401.currentLookupCard, undefined);

        // 403 and 500 log warnings and degrade softly
        const warnings = [];
        const origWarn = logger.warn;
        logger.warn = (msg, meta) => warnings.push({ msg, meta });
        try {
            const session403 = { user: { id: 2, role: 'manager', stationId: 1 }, accessToken: 'tok' };
            const client403 = makeMockApiClient({
                user: session403.user,
                onRequest: () => ({ status: 403, body: { success: false, message: 'Forbidden' } }),
            });
            const res403 = await request(buildProbeApp(client403, session403)).get('/probe').set('Accept', 'text/html');
            assert.equal(res403.status, 200);
            assert.equal(res403.body.readingsEnabled, null);

            const session500 = { user: { id: 1, role: 'admin' }, accessToken: 'tok' };
            const client500 = makeMockApiClient({
                user: session500.user,
                onRequest: () => ({ status: 500, body: { success: false, message: 'Server error' } }),
            });
            const res500 = await request(buildProbeApp(client500, session500)).get('/probe').set('Accept', 'text/html');
            assert.equal(res500.status, 200);
            assert.equal(res500.body.readingsEnabled, null);
        } finally {
            logger.warn = origWarn;
        }
        assert.equal(warnings.length, 2);
        assert.equal(warnings[0].meta.statusCode, 403);
        assert.equal(warnings[1].meta.statusCode, 500);
    });
});

describe('POST /station-context (Admin station switcher)', () => {
    it('validates station existence, persists selection across requests, blocks open redirects, and clears to Network', async () => {
        const seen = [];
        const adminClient = makeMockApiClient({
            user: { id: 1, fullName: 'Admin', role: 'admin', stationId: 1 },
            onRequest: (reqInfo) => {
                seen.push(reqInfo);
                return null;
            },
        });
        const adminApp = createApp({ apiClient: adminClient, stationContextCacheTtlMs: 0 });
        const { cookies, csrf } = await loginAs(adminApp);

        // Switch to valid station 2
        const switchRes = await request(adminApp)
            .post('/station-context')
            .set('Cookie', cookies)
            .send({ _csrf: csrf, stationId: '2', returnTo: '/today' });
        assert.equal(switchRes.status, 302);
        assert.equal(switchRes.headers.location, '/today');
        const updatedCookies = switchRes.headers['set-cookie'] || cookies;
        assert.ok(seen.some((r) => r.pathname === '/api/v1/stations/2'));

        // Nonexistent station 999 rejected with flash error (does not overwrite station 2)
        const missingRes = await request(adminApp)
            .post('/station-context')
            .set('Cookie', updatedCookies)
            .send({ _csrf: csrf, stationId: '999', returnTo: '/today' });
        assert.equal(missingRes.status, 302);
        const afterMissingHome = await request(adminApp).get('/').set('Cookie', missingRes.headers['set-cookie'] || updatedCookies);
        assert.match(afterMissingHome.text, /Selected station was not found/i);

        // Invalid stationId ('abc') rejected with flash error
        const badIdRes = await request(adminApp)
            .post('/station-context')
            .set('Cookie', updatedCookies)
            .send({ _csrf: csrf, stationId: 'abc', returnTo: '/today' });
        assert.equal(badIdRes.status, 302);
        const afterBadHome = await request(adminApp).get('/').set('Cookie', badIdRes.headers['set-cookie'] || updatedCookies);
        assert.match(afterBadHome.text, /Invalid station selection/i);

        // Open-redirect bypass with ASCII tab is blocked -> falls back to '/'
        const tabRedirRes = await request(adminApp)
            .post('/station-context')
            .set('Cookie', updatedCookies)
            .send({ _csrf: csrf, stationId: 'network', returnTo: '/\t/evil.com' });
        assert.equal(tabRedirRes.status, 302);
        assert.equal(tabRedirRes.headers.location, '/');

        // Missing CSRF token rejected with 403
        const noCsrfRes = await request(adminApp)
            .post('/station-context')
            .set('Cookie', updatedCookies)
            .send({ stationId: '2' });
        assert.equal(noCsrfRes.status, 403);
    });

    it('enforces RBAC (Manager 403, Supervisor 403, unauthenticated 302/401) and forwards X-Request-Id on /health', async () => {
        const healthHeaders = [];
        const mgrClient = makeMockApiClient({
            user: { id: 2, fullName: 'Manager', role: 'manager', stationId: 1 },
            onRequest: (reqInfo) => {
                if (reqInfo.pathname.endsWith('/health')) {
                    healthHeaders.push(reqInfo.init.headers['X-Request-Id']);
                }
                return null;
            },
        });
        const mgrApp = createApp({ apiClient: mgrClient, stationContextCacheTtlMs: 0 });
        const { cookies: mgrCookies, csrf: mgrCsrf } = await loginAs(mgrApp, '+2348010000002');

        const mgrSwitch = await request(mgrApp)
            .post('/station-context')
            .set('Cookie', mgrCookies)
            .send({ _csrf: mgrCsrf, stationId: '2' });
        assert.equal(mgrSwitch.status, 403);

        // Supervisor rejected with 403
        const supApp = createApp({
            apiClient: makeMockApiClient({ user: { id: 3, fullName: 'Supervisor', role: 'supervisor', stationId: 1 } }),
            stationContextCacheTtlMs: 0,
        });
        const { cookies: supCookies, csrf: supCsrf } = await loginAs(supApp, '+2348010000003');
        const supSwitch = await request(supApp)
            .post('/station-context')
            .set('Cookie', supCookies)
            .send({ _csrf: supCsrf, stationId: '2' });
        assert.equal(supSwitch.status, 403);

        // Unauthenticated HTML (with valid CSRF from login page) -> 302 /login; JSON -> 401
        const anonLogin = await request(mgrApp).get('/login');
        const anonCsrf = anonLogin.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
        const anonHtml = await request(mgrApp)
            .post('/station-context')
            .set('Cookie', anonLogin.headers['set-cookie'])
            .set('Accept', 'text/html')
            .send({ _csrf: anonCsrf, stationId: '2' });
        assert.equal(anonHtml.status, 302);
        assert.equal(anonHtml.headers.location, '/login');

        const anonJson = await request(mgrApp)
            .post('/station-context')
            .set('Cookie', anonLogin.headers['set-cookie'])
            .set('Accept', 'application/json')
            .send({ _csrf: anonCsrf, stationId: '2' });
        assert.equal(anonJson.status, 401);

        // /health forwards X-Request-Id
        const healthRes = await request(mgrApp)
            .get('/health')
            .set('X-Request-Id', '22222222-2222-4222-8222-222222222222');
        assert.equal(healthRes.status, 200);
        assert.equal(healthHeaders[0], '22222222-2222-4222-8222-222222222222');
    });
});
