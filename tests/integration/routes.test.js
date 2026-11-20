import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';
import { requireRole } from '../../src/middleware/auth.js';
import { createMainRouter } from '../../src/routes/index.js';

// Helper to extract session cookies and CSRF token from HTML response
function extractCsrfAndCookies(res) {
    const cookies = res.headers['set-cookie'];
    const html = res.text || '';
    const match = html.match(/name="_csrf"\s+value="([a-f0-9]+)"/i)
        || html.match(/value="([a-f0-9]+)"\s+name="_csrf"/i);
    const csrfToken = match ? match[1] : null;
    return { cookies, csrfToken };
}

describe('Web Application Scaffolding & Route Tests (Layer W1)', () => {
    it('GET /health returns 200 with service status and API health', async () => {
        const mockApiClient = new ApiClient({
            fetch: async () => ({
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({ success: true, message: 'Service is healthy' }),
            }),
        });

        const app = createApp({ apiClient: mockApiClient });
        const res = await request(app).get('/health');

        assert.equal(res.status, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.service, 'fcpb-web');
        assert.equal(res.body.apiConnected, true);
    });

    it('GET /login renders the HTML sign-in form with CSRF token and sets session cookie', async () => {
        const app = createApp();
        const res = await request(app).get('/login');

        assert.equal(res.status, 200);
        assert.match(res.headers['content-type'], /text\/html/);
        assert.match(res.text, /Staff Sign In/);
        assert.match(res.text, /name="phone"/);
        assert.match(res.text, /name="password"/);

        const { cookies, csrfToken } = extractCsrfAndCookies(res);
        assert.ok(cookies, 'Must set session cookie');
        assert.ok(csrfToken, 'Must generate and render CSRF token in form');
    });

    it('POST /login rejects submissions without a CSRF token with HTTP 403', async () => {
        const app = createApp();
        const res = await request(app)
            .post('/login')
            .send({ phone: '+2348011223344', password: 'SecretPassword' });

        assert.equal(res.status, 403);
        assert.match(res.text, /CSRF Validation Failed/);
    });

    it('POST /login returns 400 when phone or password is empty', async () => {
        const app = createApp();

        const initialRes = await request(app).get('/login');
        const { cookies, csrfToken } = extractCsrfAndCookies(initialRes);

        const res = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348011223344', password: '' });

        assert.equal(res.status, 400);
        assert.match(res.text, /Phone number and password are required/);
    });

    it('POST /login returns 401 when API rejects credentials', async () => {
        const mockApiClient = new ApiClient({
            fetch: async () => ({
                ok: false,
                status: 401,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({ message: 'Invalid phone number or password' }),
            }),
        });

        const app = createApp({ apiClient: mockApiClient });
        const initialRes = await request(app).get('/login');
        const { cookies, csrfToken } = extractCsrfAndCookies(initialRes);

        const res = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348011223344', password: 'WrongPassword' });

        assert.equal(res.status, 401);
        assert.match(res.text, /Invalid phone number or password/);
    });

    it('POST /login returns 500 and user-friendly error when API encounters server error (no 401 masking)', async () => {
        const mockApiClient = new ApiClient({
            fetch: async () => ({
                ok: false,
                status: 500,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({ message: 'Database connection failed' }),
            }),
        });

        const app = createApp({ apiClient: mockApiClient });
        const initialRes = await request(app).get('/login');
        const { cookies, csrfToken } = extractCsrfAndCookies(initialRes);

        const res = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348011223344', password: 'AnyPassword' });

        assert.equal(res.status, 500);
        assert.match(res.text, /Unable to connect to authentication service/);
    });

    it('POST /login logs in user, sets encrypted session, rotates CSRF, and redirects to /', async () => {
        const rawSecretToken = 'jwt.super.secret.token.do.not.leak';
        const mockUser = {
            id: 1,
            fullName: 'Ibrahim Attendant',
            phone: '+2348011223344',
            role: 'supervisor',
            stationId: 1,
        };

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
                                user: mockUser,
                                accessToken: rawSecretToken,
                            },
                        }),
                    };
                }
                return { ok: false, status: 404 };
            },
        });

        const app = createApp({ apiClient: mockApiClient });
        const initialRes = await request(app).get('/login');
        const { cookies, csrfToken: initialCsrf } = extractCsrfAndCookies(initialRes);

        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: initialCsrf, phone: '+2348011223344', password: 'CorrectPassword' });

        assert.equal(loginRes.status, 302);
        assert.equal(loginRes.headers.location, '/');

        // Verify ADR-003 & PRD Section 9: raw token must NOT be exposed in cookie string
        const authCookies = loginRes.headers['set-cookie'];
        const cookieStr = authCookies.join(';');
        assert.equal(cookieStr.includes(rawSecretToken), false, 'Raw API access token must not be in client cookie');

        // Verify session allows accessing protected GET /
        const homeRes = await request(app)
            .get('/')
            .set('Cookie', authCookies);

        assert.equal(homeRes.status, 200);
        assert.match(homeRes.text, /Ibrahim Attendant/);
        assert.match(homeRes.text, /LOG FILL/);
        assert.match(homeRes.text, /SUPERVISOR/);

        // Verify CSRF token was rotated
        const { csrfToken: rotatedCsrf } = extractCsrfAndCookies(homeRes);
        assert.notEqual(rotatedCsrf, initialCsrf, 'CSRF token must be rotated upon authentication transition');
    });

    it('Defends against Open Redirect attacks post-login (CWE-601)', async () => {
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
                                user: { id: 1, fullName: 'Staff', role: 'supervisor' },
                                accessToken: 'jwt.token',
                            },
                        }),
                    };
                }
                return { ok: false, status: 404 };
            },
        });

        // Create router with a route that attempts to set an open redirect attack path in returnTo
        const router = createMainRouter(mockApiClient);
        router.get('/simulate-phish', (req, res) => {
            req.session.returnTo = '//attacker.com/malicious-phish';
            res.redirect('/login');
        });

        const app = createApp({ apiClient: mockApiClient, router });

        const attackRes = await request(app).get('/simulate-phish');
        assert.equal(attackRes.status, 302);
        assert.equal(attackRes.headers.location, '/login');
        const attackCookies = attackRes.headers['set-cookie'];

        const loginPageRes = await request(app)
            .get('/login')
            .set('Cookie', attackCookies);
        const { csrfToken } = extractCsrfAndCookies(loginPageRes);
        const cookies = loginPageRes.headers['set-cookie'] || attackCookies;

        // Complete login
        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348011223344', password: 'Pass' });

        // Must redirect to safe local root '/', NEVER to external '//attacker.com'
        assert.equal(loginRes.status, 302);
        assert.equal(loginRes.headers.location, '/');
    });

    it('GET / redirects unauthenticated users to /login', async () => {
        const app = createApp();
        const res = await request(app).get('/');

        assert.equal(res.status, 302);
        assert.equal(res.headers.location, '/login');
    });

    it('Authenticated manager sees Volume Watch and Review attention badges on Home', async () => {
        const managerUser = {
            id: 2,
            fullName: 'Station Manager',
            phone: '+2348022334455',
            role: 'manager',
            stationId: 1,
        };

        const mockApiClient = new ApiClient({
            fetch: async () => ({
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({
                    success: true,
                    data: {
                        user: managerUser,
                        accessToken: 'jwt.manager.token',
                    },
                }),
            }),
        });

        const app = createApp({ apiClient: mockApiClient });
        const initialRes = await request(app).get('/login');
        const { cookies, csrfToken } = extractCsrfAndCookies(initialRes);

        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348022334455', password: 'ManagerPassword' });

        const authCookies = loginRes.headers['set-cookie'];
        const homeRes = await request(app)
            .get('/')
            .set('Cookie', authCookies);

        assert.equal(homeRes.status, 200);
        assert.match(homeRes.text, /Station Manager/);
        assert.match(homeRes.text, /MANAGER/);
        assert.match(homeRes.text, /Volume Watch \(Not Contacted\)/);
        assert.match(homeRes.text, /Fills Pending Review/);
        assert.match(homeRes.text, /Today's Summary/);
        assert.match(homeRes.text, /Daily Meter Close/);
    });

    it('requireRole middleware blocks unauthorized roles with HTTP 403', async () => {
        const supervisorUser = {
            id: 3,
            fullName: 'Forecourt Supervisor',
            phone: '+2348033445566',
            role: 'supervisor',
            stationId: 1,
        };

        const mockApiClient = new ApiClient({
            fetch: async () => ({
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({
                    success: true,
                    data: {
                        user: supervisorUser,
                        accessToken: 'jwt.sup.token',
                    },
                }),
            }),
        });

        const router = createMainRouter(mockApiClient);
        router.get('/admin-only-test', requireRole('admin'), (req, res) => {
            res.send('Admin secret area');
        });

        const app = createApp({ apiClient: mockApiClient, router });

        const initialRes = await request(app).get('/login');
        const { cookies, csrfToken } = extractCsrfAndCookies(initialRes);

        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348033445566', password: 'SupPassword' });

        const authCookies = loginRes.headers['set-cookie'];

        const rbacRes = await request(app)
            .get('/admin-only-test')
            .set('Cookie', authCookies);

        assert.equal(rbacRes.status, 403);
        assert.match(rbacRes.text, /Access Denied/);
        assert.match(rbacRes.text, /supervisor/);
    });

    it('POST /logout destroys user session, retains remembered phone, and redirects to /login', async () => {
        let logoutCalled = false;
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
                                user: { id: 1, fullName: 'Test', role: 'supervisor' },
                                accessToken: 'jwt.tok',
                            },
                        }),
                    };
                }
                if (url.includes('/auth/logout')) {
                    logoutCalled = true;
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true }),
                    };
                }
                return { ok: false, status: 404 };
            },
        });

        const app = createApp({ apiClient: mockApiClient });
        const initialRes = await request(app).get('/login');
        const { cookies, csrfToken } = extractCsrfAndCookies(initialRes);

        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348011223344', password: 'Pass' });

        const authCookies = loginRes.headers['set-cookie'];

        const homeRes = await request(app)
            .get('/')
            .set('Cookie', authCookies);
        const { csrfToken: logoutCsrf } = extractCsrfAndCookies(homeRes);

        const logoutRes = await request(app)
            .post('/logout')
            .set('Cookie', authCookies)
            .send({ _csrf: logoutCsrf });

        assert.equal(logoutRes.status, 302);
        assert.equal(logoutRes.headers.location, '/login?logout=1');
        assert.equal(logoutCalled, true);

        // Verify phone is still remembered on /login (PRD Section 9 requirement)
        const postLogoutCookies = logoutRes.headers['set-cookie'];
        const loginPageRes = await request(app)
            .get('/login')
            .set('Cookie', postLogoutCookies);

        assert.equal(loginPageRes.status, 200);
        assert.match(loginPageRes.text, /value="\+2348011223344"/, 'Remembered phone must persist in form after logout');
    });

    it('GET non-existent page returns 404 with friendly error page', async () => {
        const app = createApp();
        const res = await request(app).get('/this-page-does-not-exist');

        assert.equal(res.status, 404);
        assert.match(res.text, /Page Not Found/);
    });
});
