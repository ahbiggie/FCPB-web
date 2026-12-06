import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';
import fs from 'node:fs';
import path from 'node:path';

function extractCsrf(html) {
    return html.match(/name="_csrf" value="([^"]+)"/)?.[1];
}

describe('Forecourt Offline Cache, Queue & Sync Tests (Layer W4 - PRD F15, D13, D17, D23)', () => {
    const supervisorUser = {
        id: 11,
        fullName: 'Ibrahim Forecourt Supervisor',
        phone: '+2348033221100',
        role: 'supervisor',
        stationId: 1,
    };

    const managerUser = {
        id: 12,
        fullName: 'Amina Station Manager',
        phone: '+2348022113344',
        role: 'manager',
        stationId: 1,
    };

    const attendantUser = {
        id: 99,
        fullName: 'Sunday Attendant',
        phone: '+2348033000000',
        role: 'attendant',
        stationId: 1,
    };

    const mockStickerCache = {
        stickers: [
            {
                stickerNumber: 23,
                formattedNumber: '023',
                vehicleId: 55,
                plateNumber: 'KJA-892-XA',
                plateConfirmChars: '2XA',
                defaultProduct: 'AGO',
                tankCapacityLitres: 70,
                fleetName: 'Arewa Commercial Transit Ltd',
                status: 'active',
            },
            {
                stickerNumber: 45,
                formattedNumber: '045',
                vehicleId: 67,
                plateNumber: 'ABC-123-DE',
                plateConfirmChars: '3DE',
                defaultProduct: 'PMS',
                tankCapacityLitres: 50,
                fleetName: 'Kano Express Haulage',
                status: 'active',
            },
        ],
        stationId: 1,
        generatedAt: '2026-11-20T10:00:00.000Z',
    };

    const mockSyncResults = {
        processed: 2,
        succeeded: 1,
        duplicates: 1,
        reviewRequired: 0,
        results: [
            {
                clientUuid: '11111111-1111-4111-8111-111111111111',
                status: 'success',
                purchaseId: 701,
            },
            {
                clientUuid: '22222222-2222-4222-8222-222222222222',
                status: 'duplicate',
                purchaseId: 650,
            },
        ],
    };

    function setupMockApp(options = {}) {
        const mockApiClient = new ApiClient({
            fetch: async (url, opts) => {
                if (url.includes('/auth/login')) {
                    const reqBody = JSON.parse(opts.body);
                    let user = supervisorUser;
                    if (reqBody.phone === attendantUser.phone) {
                        user = attendantUser;
                    } else if (reqBody.phone === managerUser.phone) {
                        user = managerUser;
                    }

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

                // Default sticker cache handler
                if (url.includes('/offline/sticker-cache')) {
                    const ifNoneMatch = opts.headers?.['if-none-match'] || opts.headers?.['If-None-Match'];
                    const etag = '"etag-sticker-cache-v1"';

                    if (ifNoneMatch === etag) {
                        return {
                            ok: true,
                            status: 304,
                            headers: new Headers({ etag }),
                            text: async () => '',
                            json: async () => ({}),
                        };
                    }

                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({
                            'content-type': 'application/json',
                            etag,
                        }),
                        text: async () => JSON.stringify({ success: true, data: mockStickerCache }),
                        json: async () => ({
                            success: true,
                            data: mockStickerCache,
                        }),
                    };
                }

                // Default purchases sync handler
                if (url.endsWith('/purchases/sync') && opts.method === 'POST') {
                    const body = JSON.parse(opts.body);
                    if (!body.items || body.items.length === 0) {
                        return {
                            ok: false,
                            status: 400,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ error: 'No items provided for sync' }),
                        };
                    }

                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: mockSyncResults,
                        }),
                    };
                }

                return { ok: false, status: 404, headers: new Headers(), json: async () => ({}) };
            },
        });

        return createApp({ apiClient: mockApiClient });
    }

    async function loginAsSupervisor(app) {
        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        const csrfToken = extractCsrf(loginPage.text);

        await agent
            .post('/login')
            .send({ _csrf: csrfToken, phone: supervisorUser.phone, password: 'SuperPassword' });

        return agent;
    }

    async function loginAsManager(app) {
        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        const csrfToken = extractCsrf(loginPage.text);

        await agent
            .post('/login')
            .send({ _csrf: csrfToken, phone: managerUser.phone, password: 'ManagerPassword' });

        return agent;
    }

    async function loginAsAttendant(app) {
        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        const csrfToken = extractCsrf(loginPage.text);

        await agent
            .post('/login')
            .send({ _csrf: csrfToken, phone: attendantUser.phone, password: 'AttendantPassword' });

        return agent;
    }

    describe('GET /offline/sticker-cache', () => {
        it('redirects unauthenticated requests to /login', async () => {
            const app = setupMockApp();
            const res = await request(app).get('/offline/sticker-cache');
            assert.equal(res.status, 302);
            assert.match(res.headers.location, /\/login/);
        });

        it('returns 401 JSON to background fetches and does not hijack the post-login redirect', async () => {
            const app = setupMockApp();
            const agent = request.agent(app);

            // public/offline.js runs on the login page and fetches with Accept: */*
            const bg = await agent.get('/offline/sticker-cache').set('Accept', '*/*');
            assert.equal(bg.status, 401);
            assert.equal(bg.body.success, false);

            const loginPage = await agent.get('/login');
            const login = await agent
                .post('/login')
                .send({ _csrf: extractCsrf(loginPage.text), phone: supervisorUser.phone, password: 'SuperPassword' });
            assert.equal(login.status, 302);
            assert.equal(login.headers.location, '/');
        });

        it('returns 403 JSON, not an HTML page, to a background fetch from a role without access', async () => {
            const app = setupMockApp();
            const agent = await loginAsAttendant(app);

            const res = await agent.get('/offline/sticker-cache').set('Accept', '*/*');
            assert.equal(res.status, 403);
            assert.match(res.headers['content-type'], /application\/json/);
            assert.equal(res.body.success, false);
        });

        it('still remembers a real page navigation as the post-login destination', async () => {
            const app = setupMockApp();
            const agent = request.agent(app);

            const nav = await agent.get('/lookup').set('Accept', 'text/html,application/xhtml+xml,*/*;q=0.8');
            assert.equal(nav.status, 302);

            const loginPage = await agent.get('/login');
            const login = await agent
                .post('/login')
                .send({ _csrf: extractCsrf(loginPage.text), phone: supervisorUser.phone, password: 'SuperPassword' });
            assert.equal(login.headers.location, '/lookup');
        });

        it('blocks attendants with HTTP 403 Forbidden', async () => {
            const app = setupMockApp();
            const agent = await loginAsAttendant(app);
            const res = await agent.get('/offline/sticker-cache');
            assert.equal(res.status, 403);
        });

        it('returns active sticker cache with ETag for supervisors', async () => {
            const app = setupMockApp();
            const agent = await loginAsSupervisor(app);
            const res = await agent.get('/offline/sticker-cache');

            assert.equal(res.status, 200);
            assert.equal(res.headers['etag'], '"etag-sticker-cache-v1"');
            assert.equal(res.headers['cache-control'], 'private, must-revalidate');
            assert.equal(res.body.success, true);
            assert.equal(Array.isArray(res.body.data.stickers), true);
            assert.equal(res.body.data.stickers.length, 2);
            assert.equal(res.body.data.stickers[0].stickerNumber, 23);
            assert.equal(res.body.data.stickers[0].plateNumber, 'KJA-892-XA');
        });

        it('returns active sticker cache for managers', async () => {
            const app = setupMockApp();
            const agent = await loginAsManager(app);
            const res = await agent.get('/offline/sticker-cache');

            assert.equal(res.status, 200);
            assert.equal(res.body.success, true);
            assert.equal(res.body.data.stickers.length, 2);
        });

        it('returns HTTP 304 Not Modified when If-None-Match matches ETag', async () => {
            const app = setupMockApp();
            const agent = await loginAsSupervisor(app);
            const res = await agent
                .get('/offline/sticker-cache')
                .set('If-None-Match', '"etag-sticker-cache-v1"');

            assert.equal(res.status, 304);
            assert.equal(res.headers['etag'], '"etag-sticker-cache-v1"');
            assert.equal(res.text, '');
        });

        it('handles upstream API errors gracefully with status code and error message', async () => {
            const app = setupMockApp({
                customFetch: async (url) => {
                    if (url.includes('/offline/sticker-cache')) {
                        return {
                            ok: false,
                            status: 503,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ error: 'Station offline cache service temporarily unavailable' }),
                        };
                    }
                    return null;
                },
            });

            const agent = await loginAsSupervisor(app);
            const res = await agent.get('/offline/sticker-cache');

            assert.equal(res.status, 503);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /unavailable/i);
        });
    });

    describe('POST /sync', () => {
        it('redirects unauthenticated requests to /login', async () => {
            const app = setupMockApp();
            const unauthenticatedAgent = request.agent(app);
            const loginPage = await unauthenticatedAgent.get('/login');
            const csrfToken = extractCsrf(loginPage.text);

            const res = await unauthenticatedAgent
                .post('/sync')
                .set('X-CSRF-Token', csrfToken)
                .send({ _csrf: csrfToken, items: [] });
            assert.equal(res.status, 302);
            assert.match(res.headers.location, /\/login/);
        });

        it('rejects POST /sync without CSRF token with HTTP 403 Forbidden', async () => {
            const app = setupMockApp();
            const res = await request(app)
                .post('/sync')
                .send({ items: [] });
            assert.equal(res.status, 403);
        });

        it('blocks attendants with HTTP 403 Forbidden', async () => {
            const app = setupMockApp();
            const agent = await loginAsAttendant(app);
            const homePage = await agent.get('/');
            const csrfToken = extractCsrf(homePage.text);

            const res = await agent
                .post('/sync')
                .set('X-CSRF-Token', csrfToken)
                .send({ _csrf: csrfToken, items: [] });
            assert.equal(res.status, 403);
        });

        it('rejects missing or empty items array with HTTP 400', async () => {
            const app = setupMockApp();
            const agent = await loginAsSupervisor(app);
            const homePage = await agent.get('/');
            const csrfToken = extractCsrf(homePage.text);

            const resEmpty = await agent
                .post('/sync')
                .set('X-CSRF-Token', csrfToken)
                .send({ _csrf: csrfToken, items: [] });

            assert.equal(resEmpty.status, 400);
            assert.equal(resEmpty.body.success, false);
            assert.match(resEmpty.body.error, /must not be empty/i);

            const resNonArray = await agent
                .post('/sync')
                .set('X-CSRF-Token', csrfToken)
                .send({ _csrf: csrfToken, items: 'invalid' });

            assert.equal(resNonArray.status, 400);
            assert.equal(resNonArray.body.success, false);
        });

        it('rejects batch items without valid clientUuid string with HTTP 400', async () => {
            const app = setupMockApp();
            const agent = await loginAsSupervisor(app);
            const homePage = await agent.get('/');
            const csrfToken = extractCsrf(homePage.text);

            const invalidBatch = [
                { stickerNumber: 23, litres: 20 }, // missing clientUuid
            ];

            const res = await agent
                .post('/sync')
                .set('X-CSRF-Token', csrfToken)
                .send({ _csrf: csrfToken, items: invalidBatch });

            assert.equal(res.status, 400);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /clientUuid/i);
        });

        it('rejects batch size exceeding 50 items with HTTP 400 (PRD F15 limit)', async () => {
            const app = setupMockApp();
            const agent = await loginAsSupervisor(app);
            const homePage = await agent.get('/');
            const csrfToken = extractCsrf(homePage.text);

            const oversizedBatch = Array.from({ length: 51 }, (_, i) => ({
                clientUuid: `00000000-0000-0000-0000-${String(i).padStart(12, '0')}`,
                stickerNumber: 23,
                litres: 20,
            }));

            const res = await agent
                .post('/sync')
                .set('X-CSRF-Token', csrfToken)
                .send({ _csrf: csrfToken, items: oversizedBatch });

            assert.equal(res.status, 400);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /exceeds maximum limit of 50/i);
        });

        it('successfully synchronizes valid batch of offline fills', async () => {
            const app = setupMockApp();
            const agent = await loginAsSupervisor(app);
            const homePage = await agent.get('/');
            const csrfToken = extractCsrf(homePage.text);

            const validBatch = [
                {
                    clientUuid: '11111111-1111-4111-8111-111111111111',
                    stickerNumber: 23,
                    plateConfirm: '2XA',
                    product: 'AGO',
                    litres: 45,
                    pumpNumber: 1,
                    attendantId: 101,
                    capturedAt: '2026-11-20T10:15:00.000Z',
                },
                {
                    clientUuid: '22222222-2222-4222-8222-222222222222',
                    stickerNumber: 45,
                    plateConfirm: '3DE',
                    product: 'PMS',
                    litres: 30,
                    pumpNumber: 2,
                    attendantId: 102,
                    capturedAt: '2026-11-20T10:20:00.000Z',
                },
            ];

            const res = await agent
                .post('/sync')
                .set('X-CSRF-Token', csrfToken)
                .send({ _csrf: csrfToken, items: validBatch });

            assert.equal(res.status, 200);
            assert.equal(res.body.success, true);
            assert.equal(res.body.data.processed, 2);
            assert.equal(res.body.data.succeeded, 1);
            assert.equal(res.body.data.duplicates, 1);
            assert.equal(res.body.data.results.length, 2);
            assert.equal(res.body.data.results[0].status, 'success');
            assert.equal(res.body.data.results[1].status, 'duplicate');
        });

        it('handles upstream sync error and forwards error status', async () => {
            const app = setupMockApp({
                customFetch: async (url) => {
                    if (url.endsWith('/purchases/sync')) {
                        return {
                            ok: false,
                            status: 500,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ error: 'Database transaction deadlock during sync' }),
                        };
                    }
                    return null;
                },
            });

            const agent = await loginAsSupervisor(app);
            const homePage = await agent.get('/');
            const csrfToken = extractCsrf(homePage.text);

            const res = await agent
                .post('/sync')
                .set('X-CSRF-Token', csrfToken)
                .send({
                    _csrf: csrfToken,
                    items: [{ clientUuid: '33333333-3333-4333-8333-333333333333', stickerNumber: 23, litres: 10 }],
                });

            assert.equal(res.status, 500);
            assert.equal(res.body.success, false);
            assert.match(res.body.error, /deadlock/i);
        });
    });

    describe('Offline Static Assets and Layout Integration', () => {
        it('serves service worker /sw.js with correct MIME type, versioned cache name, no-cache header, and /icons.svg', async () => {
            const app = setupMockApp();
            const res = await request(app).get('/sw.js');
            assert.equal(res.status, 200);
            assert.match(res.headers['content-type'], /javascript/);
            assert.match(res.headers['cache-control'] || '', /no-cache/i);
            assert.match(res.text, /const CACHE_NAME = 'fcpb-[A-Za-z0-9._-]+';/);
            assert.doesNotMatch(res.text, /__ASSET_VERSION__/);
            assert.match(res.text, /\/icons\.svg/);
        });

        it('serves vendored SVG sprite /icons.svg with image/svg+xml MIME type', async () => {
            const app = setupMockApp();
            const res = await request(app).get('/icons.svg');
            assert.equal(res.status, 200);
            assert.match(res.headers['content-type'], /image\/svg\+xml/);
            const svgText = Buffer.isBuffer(res.body) ? res.body.toString('utf8') : String(res.text || '');
            assert.match(svgText, /<symbol id="gas-station"/);
        });

        it('serves offline queue script /offline.js with correct MIME type', async () => {
            const app = setupMockApp();
            const res = await request(app).get('/offline.js');
            assert.equal(res.status, 200);
            assert.match(res.headers['content-type'], /javascript/);
            assert.match(res.text, /FuelFleetOfflineDB/);
        });

        it('verifies footer renders versioned offline.js script tag', async () => {
            const footerPath = path.resolve(process.cwd(), 'views/partials/footer.ejs');
            const content = fs.readFileSync(footerPath, 'utf8');
            assert.match(content, /<script src="\/offline\.js\?v=<%= assetVersion %>" defer><\/script>/);
        });

        it('verifies header renders forecourt offline status banner', async () => {
            const headerPath = path.resolve(process.cwd(), 'views/partials/header.ejs');
            const content = fs.readFileSync(headerPath, 'utf8');
            assert.match(content, /id="forecourt-offline-bar"/);
            assert.match(content, /role="status"/);
            assert.match(content, /aria-live="polite"/);
            assert.match(content, /Working Offline/);
        });

        it('verifies lookup.ejs embeds offline fill and receipt containers without full page navigation', async () => {
            const lookupPath = path.resolve(process.cwd(), 'views/fill/lookup.ejs');
            const content = fs.readFileSync(lookupPath, 'utf8');
            assert.match(content, /id="offline-fill-section"/);
            assert.match(content, /id="offline-receipt-section"/);
            assert.match(content, /id="offProductAgo"/);
            assert.match(content, /id="offProductPms"/);
            assert.match(content, /id="offPlateConfirm"/);
        });

        it('verifies fill-form.ejs renders read-only discount-preview-section with no applyVoucher toggle (PRD D17, ADR-006)', async () => {
            const fillFormPath = path.resolve(process.cwd(), 'views/fill/fill-form.ejs');
            const content = fs.readFileSync(fillFormPath, 'utf8');
            assert.match(content, /id="discount-preview-section"/);
            assert.doesNotMatch(content, /name="applyVoucher"/);
        });
    });

    describe('Architectural & Policy Compliance (ADR-003, D17, D23)', () => {
        it('strictly prohibits odometer capture anywhere in offline scripts (PRD D23)', () => {
            const offlineJsPath = path.resolve(process.cwd(), 'public/offline.js');
            const content = fs.readFileSync(offlineJsPath, 'utf8');
            assert.doesNotMatch(content, /odometer/i, 'PRD D23: odometer must never appear in offline.js');

            const controllerPath = path.resolve(process.cwd(), 'src/controllers/offline.controller.js');
            const controllerContent = fs.readFileSync(controllerPath, 'utf8');
            assert.doesNotMatch(controllerContent, /odometer/i, 'PRD D23: odometer must never appear in offline.controller.js');
        });

        it('ensures zero client-side API token exposure in offline.js (ADR-003, D13)', () => {
            const offlineJsPath = path.resolve(process.cwd(), 'public/offline.js');
            const content = fs.readFileSync(offlineJsPath, 'utf8');
            assert.doesNotMatch(content, /accessToken/i, 'ADR-003: client script must never handle accessToken');
            assert.doesNotMatch(content, /Bearer/i, 'ADR-003: client script must never construct Bearer tokens');
            assert.match(content, /\/sync/, 'ADR-003: client must post to proxy /sync');
            assert.match(content, /\/offline\/sticker-cache/, 'ADR-003: client must fetch proxy cache');
        });

        it('hides server discount preview when offline, never references applyVoucher, omits fabricated 50 L tank fallback, and never sends stationId in queued fills (PRD D17, D27, ADR-006, ADR-007)', () => {
            const offlineJsPath = path.resolve(process.cwd(), 'public/offline.js');
            const content = fs.readFileSync(offlineJsPath, 'utf8');
            assert.doesNotMatch(content, /applyVoucher/, 'ADR-006 / DEV-4: offline.js must never reference applyVoucher');
            assert.match(content, /discount-preview-section/);
            assert.match(content, /style\.display = on \? '' : 'none'/);
            assert.doesNotMatch(content, /tankCapacityLitres \|\| 50/, 'D27: offline.js must not fabricate a 50 L tank capacity');
            assert.match(content, /Tank: Not recorded/);
            assert.doesNotMatch(content, /stationId\s*:/, 'ADR-007: offline queued fills must not fabricate stationId in payload');
        });

        it('tracks client lookup duration in offline fill payloads (PRD F15-AC2)', () => {
            const offlineJsPath = path.resolve(process.cwd(), 'public/offline.js');
            const content = fs.readFileSync(offlineJsPath, 'utf8');
            assert.match(content, /lookupDurationMs/);
            assert.match(content, /lookedUpAt/);
        });

        it('auto-synchronizes subsequent batches when queue backlog > 50 (PRD F15-AC3)', () => {
            const offlineJsPath = path.resolve(process.cwd(), 'public/offline.js');
            const content = fs.readFileSync(offlineJsPath, 'utf8');
            assert.match(content, /fills\.length > 50/);
        });

        it('ensures bundle budget target: offline.js is < 15 kb', () => {
            const offlineJsPath = path.resolve(process.cwd(), 'public/offline.js');
            const stats = fs.statSync(offlineJsPath);
            const sizeKb = stats.size / 1024;
            assert.ok(sizeKb < 15, `offline.js is ${sizeKb.toFixed(2)} kb, which exceeds the 15 kb budget target`);
        });
    });
});
