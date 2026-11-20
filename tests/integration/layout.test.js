import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';
import { createMainRouter } from '../../src/routes/index.js';

describe('Layout, Mobile CSS & Navigation Tests (Layer W2)', () => {
    it('GET /css/style.css serves valid stylesheet with touch and color tokens', async () => {
        const app = createApp();
        const res = await request(app).get('/css/style.css');

        assert.equal(res.status, 200);
        assert.match(res.headers['content-type'], /text\/css/);
        
        // Mandatory PRD Section 9 tokens & forecourt CSS components
        assert.match(res.text, /--touch-min:\s*48px/, 'Must define --touch-min: 48px');
        assert.match(res.text, /--color-primary:/, 'Must define primary forecourt color');
        assert.match(res.text, /\.btn\s*\{[^}]*min-height:\s*var\(--touch-min\)/, '.btn must enforce 48px touch minimum');
        assert.match(res.text, /\.nav-link\s*\{[^}]*min-height:\s*var\(--touch-min\)/, '.nav-link must enforce 48px touch minimum');
        assert.match(res.text, /\.keypad-btn/, 'Must include numeric keypad styles for sticker lookup');
        assert.match(res.text, /\.license-plate-display/, 'Must include license plate confirmation styling');
        assert.match(res.text, /\.radio-card/, 'Must include accessible forecourt radio cards');
        assert.match(res.text, /\.offline-banner/, 'Must include offline banner styles');
        assert.match(res.text, /\.progress-bar-fill/, 'Must include progress bar styles');
        assert.match(res.text, /\.table-responsive/, 'Must include responsive table container styles');
    });

    it('Renders mobile-first responsive viewport meta in head', async () => {
        const app = createApp();
        const res = await request(app).get('/login');

        assert.equal(res.status, 200);
        assert.match(res.text, /<meta name="viewport" content="width=device-width, initial-scale=1\.0/);
    });

    it('Unauthenticated user does not see navigation bar', async () => {
        const app = createApp();
        const res = await request(app).get('/login');

        assert.equal(res.status, 200);
        assert.equal(res.text.includes('<nav class="site-nav"'), false, 'Nav bar must not render for unauthenticated guests');
    });

    it('Supervisor sees standard forecourt navigation tabs without manager-only links', async () => {
        const mockApiClient = new ApiClient({
            fetch: async (url) => {
                if (url.includes('/auth/login')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                user: { id: 2, fullName: 'Aliyu Supervisor', role: 'supervisor', stationId: 1 },
                                accessToken: 'sup-jwt-token',
                            },
                        }),
                    };
                }
                return { ok: false, status: 404 };
            },
        });

        const app = createApp({ apiClient: mockApiClient });
        const loginPage = await request(app).get('/login');
        const csrfToken = loginPage.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
        const cookies = loginPage.headers['set-cookie'];

        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348011223344', password: 'ValidPassword' });

        const authCookies = loginRes.headers['set-cookie'];
        const homeRes = await request(app).get('/').set('Cookie', authCookies);

        assert.equal(homeRes.status, 200);
        // Header info
        assert.match(homeRes.text, /Aliyu Supervisor/);
        assert.match(homeRes.text, /badge-supervisor/);

        // Forecourt Navigation tabs
        assert.match(homeRes.text, /<nav class="site-nav"/);
        assert.match(homeRes.text, /href="\/lookup"/, 'Must include Log Fill link');
        assert.match(homeRes.text, /href="\/fleets\/new"/, 'Must include New Fleet link');

        // Home link must be marked active on /
        assert.match(homeRes.text, /class="nav-link active"/);
        assert.match(homeRes.text, /aria-current="page"/);

        // Must NOT include Manager/Admin tabs (including Today summary)
        assert.equal(homeRes.text.includes('href="/today"'), false, 'Supervisor must not see Today tab');
        assert.equal(homeRes.text.includes('href="/volume-watch"'), false, 'Supervisor must not see Volume Watch tab');
        assert.equal(homeRes.text.includes('href="/review-queue"'), false, 'Supervisor must not see Review Queue tab');
        assert.equal(homeRes.text.includes('href="/settings"'), false, 'Supervisor must not see Settings tab');
    });

    it('Manager sees administrative navigation tabs', async () => {
        const mockApiClient = new ApiClient({
            fetch: async (url) => {
                if (url.includes('/auth/login')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                user: { id: 1, fullName: 'Fatima Manager', role: 'manager', stationId: 1 },
                                accessToken: 'mgr-jwt-token',
                            },
                        }),
                    };
                }
                return { ok: false, status: 404 };
            },
        });

        const app = createApp({ apiClient: mockApiClient });
        const loginPage = await request(app).get('/login');
        const csrfToken = loginPage.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
        const cookies = loginPage.headers['set-cookie'];

        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348099887766', password: 'ValidPassword' });

        const authCookies = loginRes.headers['set-cookie'];
        const homeRes = await request(app).get('/').set('Cookie', authCookies);

        assert.equal(homeRes.status, 200);
        // Header info
        assert.match(homeRes.text, /Fatima Manager/);
        assert.match(homeRes.text, /badge-manager/);

        // Manager administrative tabs
        assert.match(homeRes.text, /href="\/today"/, 'Manager must see Today link');
        assert.match(homeRes.text, /href="\/volume-watch"/, 'Manager must see Volume Watch link');
        assert.match(homeRes.text, /href="\/review-queue"/, 'Manager must see Review Queue link');
        assert.match(homeRes.text, /href="\/reports\/top-customers"/, 'Manager must see Top Customers link');
        assert.match(homeRes.text, /href="\/prospects"/, 'Manager must see Prospects link');
        assert.match(homeRes.text, /href="\/settings"/, 'Manager must see Settings link');
    });

    it('Renders and clears flash success and error banners', async () => {
        const router = createMainRouter();
        router.get('/test-set-flash', (req, res) => {
            req.session.flashSuccess = 'Fleet account created successfully';
            req.session.flashError = 'Warning: Tank Dip reading is missing';
            res.redirect('/error-demo');
        });

        router.get('/error-demo', (req, res) => {
            res.render('error', { statusCode: 200, title: 'Demo Title', message: 'Demo message' });
        });

        const app = createApp({ router });

        const flashSetRes = await request(app).get('/test-set-flash');
        const sessionCookies = flashSetRes.headers['set-cookie'];

        const flashRenderRes = await request(app)
            .get('/error-demo')
            .set('Cookie', sessionCookies);

        assert.equal(flashRenderRes.status, 200);
        assert.match(flashRenderRes.text, /Fleet account created successfully/);
        assert.match(flashRenderRes.text, /Warning: Tank Dip reading is missing/);

        // Second request must not render the flashed messages (consumed)
        const secondReqRes = await request(app)
            .get('/error-demo')
            .set('Cookie', flashRenderRes.headers['set-cookie'] || sessionCookies);

        assert.equal(secondReqRes.status, 200);
        assert.equal(secondReqRes.text.includes('Fleet account created successfully'), false);
        assert.equal(secondReqRes.text.includes('Warning: Tank Dip reading is missing'), false);
    });
});
