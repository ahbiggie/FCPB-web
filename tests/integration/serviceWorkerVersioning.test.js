import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import request from 'supertest';
import { ApiClient } from '../../src/services/apiClient.js';
import { createApp } from '../../src/app.js';
import config, { resolveAssetVersion } from '../../src/config/env.js';
import { ASSET_VERSION_RE } from '../../src/utils/assetVersion.js';
import { renderServiceWorker } from '../../src/utils/serviceWorker.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const viewsRoot = path.resolve(__dirname, '../../views');

function extractCsrf(html) {
    const match = html.match(/name="_csrf"\s+value="([^"]+)"/);
    return match ? match[1] : '';
}

function createPlatformMockApiClient() {
    const fetchMock = async (url) => {
        const parsed = new URL(url);
        let data = {};
        if (parsed.pathname.endsWith('/auth/login')) {
            data = { status: 'otp_required', otpRequired: true, challengeToken: 'ch-1', maskedPhone: '***0001' };
        } else if (parsed.pathname.endsWith('/auth/superadmin/verify-otp')) {
            data = {
                user: { id: 99, fullName: 'Platform Owner', phone: '+2348099990001', role: 'superadmin', stationId: null },
                accessToken: 'superadmin-jwt',
                mustChangePassword: false,
            };
        } else if (parsed.pathname.endsWith('/platform/overview')) {
            data = {
                range: 'today',
                window: { startDate: '2026-12-06', endDate: '2026-12-06' },
                totals: {
                    activeStationsCount: 1,
                    totalStationsCount: 1,
                    litresByProduct: { PMS: 100, AGO: 50, total: 150 },
                    fillsCount: 3,
                    discountNairaByType: { voucher: 0, naira_per_litre: 0, percent_off: 0, total: 0 },
                    activeFleetsCount: 2,
                    vouchersIssuedCount: 0,
                    vouchersRedeemedCount: 0,
                    offlinePendingReviewCount: 0,
                    openReconciliationFlagsCount: 0,
                    volumeWatchUncontacted48hCount: 0,
                },
                byStation: [],
            };
        } else if (parsed.pathname.endsWith('/platform/fills/recent')) {
            data = { limit: 50, count: 0, fills: [] };
        } else if (parsed.pathname.endsWith('/platform/health')) {
            data = { overall: 'GREEN', checkedAt: '2026-12-06T12:00:00.000Z', subsystems: {} };
        }
        return {
            ok: true,
            status: 200,
            headers: new Map([['content-type', 'application/json']]),
            json: async () => ({ success: true, data }),
            text: async () => JSON.stringify({ success: true, data }),
        };
    };
    return new ApiClient({ baseUrl: 'http://api.local/api/v1', fetch: fetchMock });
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

function normalizeCacheKey(req) {
    const key = typeof req === 'string' ? req : req.url;
    if (key.startsWith('http')) {
        const parsed = new URL(key);
        return `${parsed.pathname}${parsed.search}`;
    }
    return key;
}

/**
 * Runs a served /sw.js script inside an isolated VM context with an in-memory
 * CacheStorage + Fetch mock and spy console so we can verify install, activate
 * (old cache eviction), SWR, network-first, no-store/platform bypass, and DEBUG gating.
 */
function runServiceWorkerScript(scriptSource, { existingCaches = {}, fetchImpl, putThrows = false, swUrl = 'http://localhost:4000/sw.js' } = {}) {
    const store = new Map();
    for (const [cacheName, entries] of Object.entries(existingCaches)) {
        store.set(cacheName, new Map(Object.entries(entries)));
    }

    const listeners = new Map();
    const consoleCalls = [];
    let skipWaitingCalled = false;
    let clientsClaimCalled = false;

    const makeCacheObj = (name) => ({
        add: async (url) => {
            const res = await fetchImpl(url);
            if (!store.has(name)) store.set(name, new Map());
            store.get(name).set(normalizeCacheKey(url), res);
        },
        put: async (req, res) => {
            if (putThrows) {
                throw new Error('QuotaExceededError');
            }
            if (!store.has(name)) store.set(name, new Map());
            store.get(name).set(normalizeCacheKey(req), res);
        },
        match: async (req) => {
            const entries = store.get(name);
            if (!entries) return undefined;
            return entries.get(normalizeCacheKey(req));
        },
    });

    const cachesMock = {
        open: async (name) => {
            if (!store.has(name)) store.set(name, new Map());
            return makeCacheObj(name);
        },
        keys: async () => [...store.keys()],
        delete: async (name) => store.delete(name),
        match: async (req) => {
            const lookup = normalizeCacheKey(req);
            for (const entries of store.values()) {
                if (entries.has(lookup)) return entries.get(lookup);
            }
            return undefined;
        },
    };

    const selfMock = {
        location: { href: swUrl },
        addEventListener: (type, fn) => listeners.set(type, fn),
        skipWaiting: async () => { skipWaitingCalled = true; },
        clients: { claim: async () => { clientsClaimCalled = true; } },
    };

    const spyConsole = {
        warn: (...args) => consoleCalls.push(['warn', ...args]),
        log: (...args) => consoleCalls.push(['log', ...args]),
        error: (...args) => consoleCalls.push(['error', ...args]),
    };

    const context = vm.createContext({
        self: selfMock,
        caches: cachesMock,
        fetch: fetchImpl,
        URL,
        Promise,
        console: spyConsole,
    });
    vm.runInContext(scriptSource, context);

    return {
        store,
        listeners,
        consoleCalls,
        get skipWaitingCalled() { return skipWaitingCalled; },
        get clientsClaimCalled() { return clientsClaimCalled; },
    };
}

function makeResponse(body, { status = 200, headers = {} } = {}) {
    const normalized = new Map(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])
    );
    return {
        status,
        body,
        headers: { get: (name) => normalized.get(String(name).toLowerCase()) || null },
        clone() { return makeResponse(this.body, { status: this.status, headers }); },
    };
}

function walkEjsFiles(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkEjsFiles(full, out);
        else if (full.endsWith('.ejs')) out.push(full);
    }
    return out;
}

describe('Fix v1.6.1 Bug 1: Versioned static assets & service worker cache invalidation', () => {
    it('exposes a validated non-empty assetVersion in config', () => {
        assert.equal(typeof config.assetVersion, 'string');
        assert.match(config.assetVersion, ASSET_VERSION_RE);
    });

    it('renders versioned CSS, JS, and SVG sprite URLs in standard and platform layouts and across all views', async () => {
        const mockApi = createPlatformMockApiClient();
        const app = createApp({ apiClient: mockApi, assetVersion: '1.6.1-abc1234' });

        const loginRes = await request(app).get('/login');
        assert.equal(loginRes.status, 200);
        assert.match(loginRes.text, /href="\/css\/style\.css\?v=1\.6\.1-abc1234"/);
        assert.match(loginRes.text, /src="\/offline\.js\?v=1\.6\.1-abc1234"/);
        assert.match(loginRes.text, /href="\/icons\.svg\?v=1\.6\.1-abc1234#gas-station"/);

        const agent = await loginSuperAdmin(app);
        const platformRes = await agent.get('/platform');
        assert.equal(platformRes.status, 200);
        assert.match(platformRes.text, /href="\/css\/style\.css\?v=1\.6\.1-abc1234"/);

        // Recursive scan across all views: zero unversioned style.css, offline.js, or icons.svg links
        const unversioned = [];
        for (const file of walkEjsFiles(viewsRoot)) {
            const rel = path.relative(viewsRoot, file);
            const src = fs.readFileSync(file, 'utf8');
            if (/href="\/css\/style\.css"/.test(src)) unversioned.push(`${rel}: unversioned style.css`);
            if (/src="\/offline\.js"/.test(src)) unversioned.push(`${rel}: unversioned offline.js`);
            if (/href="\/icons\.svg#/.test(src)) unversioned.push(`${rel}: unversioned icons.svg`);
        }
        assert.deepEqual(unversioned, []);
    });

    it('serves /sw.js under 5 kb with versioned cache name fcpb-<assetVersion> and Cache-Control: no-cache', async () => {
        const app = createApp({ assetVersion: '1.6.1-abc1234' });
        const res = await request(app).get('/sw.js');
        assert.equal(res.status, 200);
        assert.match(res.headers['content-type'], /javascript/);
        assert.match(res.headers['cache-control'] || '', /no-cache/i);
        assert.match(res.text, /fcpb-1\.6\.1-abc1234/);
        assert.match(res.text, /\/icons\.svg\?v=\$\{ASSET_VERSION\}/);
        assert.doesNotMatch(res.text, /fcpb-forecourt-v3/);
        assert.doesNotMatch(res.text, /__ASSET_VERSION__/);
        assert.ok(Buffer.byteLength(res.text, 'utf8') < 5 * 1024, 'rendered /sw.js must stay strictly < 5 kb');
    });

    it('service worker activate event deletes stale caches (including fcpb-forecourt-v3) and keeps current cache', async () => {
        const app = createApp({ assetVersion: '1.6.1-newver' });
        const swRes = await request(app).get('/sw.js');
        assert.equal(swRes.status, 200);

        const sw = runServiceWorkerScript(swRes.text, {
            existingCaches: {
                'fcpb-forecourt-v3': { '/css/style.css': makeResponse('/* old v1.5 css */') },
                'fcpb-1.6.0-old': { '/css/style.css?v=1.6.0-old': makeResponse('/* old v1.6.0 css */') },
            },
            fetchImpl: async (req) => makeResponse(`/* fresh ${typeof req === 'string' ? req : req.url} */`),
        });

        const waitPromises = [];
        sw.listeners.get('install')({ waitUntil: (p) => waitPromises.push(p) });
        await Promise.all(waitPromises);
        assert.equal(sw.skipWaitingCalled, true);
        assert.ok(sw.store.has('fcpb-1.6.1-newver'), 'new versioned cache must be created on install');

        const activatePromises = [];
        sw.listeners.get('activate')({ waitUntil: (p) => activatePromises.push(p) });
        await Promise.all(activatePromises);
        assert.equal(sw.clientsClaimCalled, true);
        assert.equal(sw.store.has('fcpb-forecourt-v3'), false, 'stale fcpb-forecourt-v3 cache must be deleted');
        assert.equal(sw.store.has('fcpb-1.6.0-old'), false, 'older versioned cache must be deleted');
        assert.equal(sw.store.has('fcpb-1.6.1-newver'), true, 'active cache must be retained');
    });

    it('uses stale-while-revalidate scoped to CACHE_NAME for CSS/JS/SVG and network-first for forecourt navigations', async () => {
        const app = createApp({ assetVersion: '1.6.1-swr' });
        const swRes = await request(app).get('/sw.js');
        assert.equal(swRes.status, 200);

        let cssFetches = 0;
        const sw = runServiceWorkerScript(swRes.text, {
            existingCaches: {
                'fcpb-forecourt-v3': {
                    '/css/style.css?v=1.6.1-swr': makeResponse('/* wrong-stale-cache */'),
                },
                'fcpb-1.6.1-swr': {
                    '/css/style.css?v=1.6.1-swr': makeResponse('/* cached-v1 */'),
                    '/lookup': makeResponse('<html>cached-lookup</html>'),
                },
            },
            fetchImpl: async (req) => {
                const url = typeof req === 'string' ? req : req.url;
                if (url.includes('/css/style.css')) {
                    cssFetches += 1;
                    return makeResponse('/* fresh-v2 */');
                }
                return makeResponse('<html>fresh-lookup</html>');
            },
        });

        // 1. Stale-while-revalidate on CSS: returns active-cache copy immediately, updates cache in background
        let responded;
        const bgPromises = [];
        sw.listeners.get('fetch')({
            request: {
                method: 'GET',
                url: 'http://localhost:4000/css/style.css?v=1.6.1-swr',
                mode: 'no-cors',
                headers: { get: () => '' },
            },
            respondWith: (p) => { responded = p; },
            waitUntil: (p) => { bgPromises.push(p); },
        });
        const firstRes = await responded;
        assert.equal(firstRes.body, '/* cached-v1 */', 'must serve cached asset from active CACHE_NAME');
        await Promise.all(bgPromises);
        assert.equal(cssFetches, 1, 'must trigger background network refresh');
        assert.equal(
            sw.store.get('fcpb-1.6.1-swr').get('/css/style.css?v=1.6.1-swr').body,
            '/* fresh-v2 */',
            'background fetch must update cached asset'
        );

        // 2. Forecourt navigation (/lookup) remains network-first and updates cache via waitUntil
        let navResponded;
        const navBg = [];
        sw.listeners.get('fetch')({
            request: {
                method: 'GET',
                url: 'http://localhost:4000/lookup',
                mode: 'navigate',
                headers: { get: (h) => (h.toLowerCase() === 'accept' ? 'text/html' : '') },
            },
            respondWith: (p) => { navResponded = p; },
            waitUntil: (p) => { navBg.push(p); },
        });
        const navRes = await navResponded;
        await Promise.all(navBg);
        assert.equal(navRes.body, '<html>fresh-lookup</html>', 'forecourt navigations must remain network-first');
        assert.equal(sw.store.get('fcpb-1.6.1-swr').get('/lookup').body, '<html>fresh-lookup</html>');
    });

    it('bypasses /platform/*, /login/otp, /change-password, cross-origin requests, and never caches Cache-Control: no-store', async () => {
        const app = createApp({ assetVersion: '1.6.1-sec' });
        const swRes = await request(app).get('/sw.js');

        const sw = runServiceWorkerScript(swRes.text, {
            existingCaches: {},
            fetchImpl: async () => makeResponse('<html>secret-no-store</html>', {
                status: 200,
                headers: { 'cache-control': 'no-store' },
            }),
        });

        for (const bypassedUrl of [
            'http://localhost:4000/platform',
            'http://localhost:4000/platform/users/1',
            'http://localhost:4000/login/otp',
            'http://localhost:4000/change-password',
            'http://localhost:4000/sw.js',
            'https://cdn.example.com/css/evil.css',
        ]) {
            let intercepted = false;
            sw.listeners.get('fetch')({
                request: {
                    method: 'GET',
                    url: bypassedUrl,
                    mode: 'navigate',
                    headers: { get: () => 'text/html' },
                },
                respondWith: () => { intercepted = true; },
                waitUntil: () => {},
            });
            assert.equal(intercepted, false, `SW must bypass ${bypassedUrl}`);
        }

        // Any other HTML page carrying Cache-Control: no-store must never be written to CacheStorage
        let navResponded;
        const navBg = [];
        sw.listeners.get('fetch')({
            request: {
                method: 'GET',
                url: 'http://localhost:4000/settings',
                mode: 'navigate',
                headers: { get: (h) => (h.toLowerCase() === 'accept' ? 'text/html' : '') },
            },
            respondWith: (p) => { navResponded = p; },
            waitUntil: (p) => { navBg.push(p); },
        });
        const res = await navResponded;
        await Promise.all(navBg);
        assert.equal(res.body, '<html>secret-no-store</html>');
        assert.equal(sw.store.get('fcpb-1.6.1-sec')?.has('/settings') || false, false, 'no-store response must never be cached');
    });

    it('handles offline cache hits quietly (DEBUG=false), isolates cache.put errors on miss, and does not poison cache on 500', async () => {
        const app = createApp({ assetVersion: '1.6.1-resilience' });
        const swRes = await request(app).get('/sw.js');

        // 1. Offline cache hit with DEBUG=false emits zero console warnings
        const swOffline = runServiceWorkerScript(swRes.text, {
            existingCaches: {
                'fcpb-1.6.1-resilience': {
                    '/icons.svg?v=1.6.1-resilience': makeResponse('<svg>cached-icons</svg>'),
                },
            },
            fetchImpl: async () => { throw new Error('network down'); },
        });
        let offlineResponded;
        const offlineBg = [];
        swOffline.listeners.get('fetch')({
            request: {
                method: 'GET',
                url: 'http://localhost:4000/icons.svg?v=1.6.1-resilience',
                mode: 'no-cors',
                headers: { get: () => '' },
            },
            respondWith: (p) => { offlineResponded = p; },
            waitUntil: (p) => { offlineBg.push(p); },
        });
        const offlineRes = await offlineResponded;
        assert.equal(offlineRes.body, '<svg>cached-icons</svg>');
        await Promise.all(offlineBg);
        assert.deepEqual(swOffline.consoleCalls, [], 'DEBUG=false must emit zero console calls');

        // 2. Non-200 background response (500) must not overwrite cached asset
        const sw500 = runServiceWorkerScript(swRes.text, {
            existingCaches: {
                'fcpb-1.6.1-resilience': {
                    '/css/style.css?v=1.6.1-resilience': makeResponse('/* good-css */'),
                },
            },
            fetchImpl: async () => makeResponse('Internal Server Error', { status: 500 }),
        });
        let r500;
        const bg500 = [];
        sw500.listeners.get('fetch')({
            request: {
                method: 'GET',
                url: 'http://localhost:4000/css/style.css?v=1.6.1-resilience',
                mode: 'no-cors',
                headers: { get: () => '' },
            },
            respondWith: (p) => { r500 = p; },
            waitUntil: (p) => { bg500.push(p); },
        });
        await r500;
        await Promise.all(bg500);
        assert.equal(
            sw500.store.get('fcpb-1.6.1-resilience').get('/css/style.css?v=1.6.1-resilience').body,
            '/* good-css */',
            '500 response must not poison CacheStorage'
        );

        // 3. Cache write failure (QuotaExceededError) on cache miss still returns the network 200 response
        const swQuota = runServiceWorkerScript(swRes.text, {
            existingCaches: {},
            putThrows: true,
            fetchImpl: async () => makeResponse('/* fetched-css */'),
        });
        let quotaResponded;
        swQuota.listeners.get('fetch')({
            request: {
                method: 'GET',
                url: 'http://localhost:4000/css/style.css?v=1.6.1-resilience',
                mode: 'no-cors',
                headers: { get: () => '' },
            },
            respondWith: (p) => { quotaResponded = p; },
            waitUntil: () => {},
        });
        const quotaRes = await quotaResponded;
        assert.equal(quotaRes.body, '/* fetched-css */');
    });

    it('validates ASSET_VERSION, BUILD_VERSION, createApp override, and SW placeholder strictly', () => {
        assert.throws(
            () => resolveAssetVersion({ envVars: { ASSET_VERSION: '1.0"; alert(1);//' } }),
            /Invalid ASSET_VERSION/
        );
        assert.throws(
            () => resolveAssetVersion({ envVars: { BUILD_VERSION: 'bad build!' } }),
            /Invalid BUILD_VERSION/
        );
        assert.equal(
            resolveAssetVersion({ envVars: { ASSET_VERSION: '1.6.1-rc1', BUILD_VERSION: 'ignored' } }),
            '1.6.1-rc1'
        );
        assert.equal(
            resolveAssetVersion({ envVars: { BUILD_VERSION: '1.6.1-ci42' } }),
            '1.6.1-ci42'
        );
        assert.equal(
            resolveAssetVersion({ envVars: {}, pkgVersion: '1.6.1', gitSha: '' }),
            '1.6.1'
        );
        assert.throws(
            () => renderServiceWorker('bad version with spaces'),
            /Invalid service worker assetVersion/
        );
        assert.throws(
            () => renderServiceWorker('1.6.1', 'const CACHE_NAME = "static";'),
            /missing required placeholder/
        );
        assert.throws(
            () => createApp({ assetVersion: 'bad version' }),
            /Invalid service worker assetVersion/
        );
    });
});
