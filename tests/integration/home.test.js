import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';

function extractCsrfAndCookies(res) {
    const cookies = res.headers['set-cookie'];
    const csrfToken = res.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    return { cookies, csrfToken };
}

describe('Home Dashboard & Navigation Badges Tests (Layer W3 Batch 1)', () => {
    it('Manager home dashboard fetches and displays live counts for Volume Watch and Review Queue', async () => {
        let volumeWatchCalled = false;
        let reviewQueueCalled = false;

        const managerUser = {
            id: 2,
            fullName: 'Kabir Station Manager',
            phone: '+2348022334455',
            role: 'manager',
            stationId: 1,
        };

        const mockApiClient = new ApiClient({
            fetch: async (url, opts) => {
                if (url.includes('/auth/login')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                user: managerUser,
                                accessToken: 'mgr-token-xyz',
                            },
                        }),
                    };
                }
                if (url.includes('/reports/volume-watch/badge')) {
                    volumeWatchCalled = true;
                    assert.equal(opts.headers.Authorization, 'Bearer mgr-token-xyz');
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ uncontacted48hCount: 9 }),
                    };
                }
                if (url.includes('/purchases/review')) {
                    reviewQueueCalled = true;
                    assert.equal(opts.headers.Authorization, 'Bearer mgr-token-xyz');
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, count: 1, total: 6, data: [] }),
                    };
                }
                return { ok: false, status: 404 };
            },
        });

        const app = createApp({ apiClient: mockApiClient });
        const loginPage = await request(app).get('/login');
        const { cookies, csrfToken } = extractCsrfAndCookies(loginPage);

        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348022334455', password: 'ManagerPassword' });

        const authCookies = loginRes.headers['set-cookie'];
        const homeRes = await request(app).get('/').set('Cookie', authCookies);

        assert.equal(homeRes.status, 200);
        assert.equal(volumeWatchCalled, true, 'Must call Volume Watch badge endpoint for manager');
        assert.equal(reviewQueueCalled, true, 'Must call Review Queue endpoint for manager');

        // Check badge counts in HTML
        assert.match(homeRes.text, /<span class="badge-count">9<\/span>[\s\S]*?Volume Watch/);
        assert.match(homeRes.text, /<span class="badge-count">6<\/span>[\s\S]*?Fills Pending Review/);

        // Check quick links
        assert.match(homeRes.text, /href="\/fleets\/new"/);
        assert.match(homeRes.text, /href="\/prospects"/);
        assert.match(homeRes.text, /href="\/reports\/top-customers"/);
        assert.match(homeRes.text, /href="\/today"/);
        assert.match(homeRes.text, /href="\/readings\/daily"/);
        assert.match(homeRes.text, /href="\/settings"/);
    });

    it('Supervisor home dashboard omits manager badges and does not call manager API endpoints', async () => {
        let volumeWatchCalled = false;
        let reviewQueueCalled = false;

        const supervisorUser = {
            id: 3,
            fullName: 'Umar Attendant',
            phone: '+2348033445566',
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
                                user: supervisorUser,
                                accessToken: 'sup-token-123',
                            },
                        }),
                    };
                }
                if (url.includes('/reports/volume-watch/badge')) {
                    volumeWatchCalled = true;
                }
                if (url.includes('/purchases/review')) {
                    reviewQueueCalled = true;
                }
                return { ok: false, status: 404 };
            },
        });

        const app = createApp({ apiClient: mockApiClient });
        const loginPage = await request(app).get('/login');
        const { cookies, csrfToken } = extractCsrfAndCookies(loginPage);

        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348033445566', password: 'SupPassword' });

        const authCookies = loginRes.headers['set-cookie'];
        const homeRes = await request(app).get('/').set('Cookie', authCookies);

        assert.equal(homeRes.status, 200);
        assert.equal(volumeWatchCalled, false, 'Must NOT call Volume Watch badge endpoint for supervisor');
        assert.equal(reviewQueueCalled, false, 'Must NOT call Review Queue endpoint for supervisor');

        // Supervisor must NOT see manager attention section
        assert.equal(homeRes.text.includes('Forecourt Attention'), false);
        assert.equal(homeRes.text.includes('Volume Watch (Not Contacted)'), false);
        assert.equal(homeRes.text.includes('Fills Pending Review'), false);

        // Supervisor sees general quick links but not manager-only Today
        assert.match(homeRes.text, /href="\/fleets\/new"/);
        assert.equal(homeRes.text.includes('href="/today"'), false, 'Supervisor must not see Today quick link');
        assert.equal(homeRes.text.includes('href="/settings"'), false, 'Supervisor must not see Settings quick link');
    });

    it('C0 shows manager badges as unavailable (not a misleading 0) when the badge API calls fail', async () => {
        const managerUser = {
            id: 2,
            fullName: 'Manager On Offline Backend',
            phone: '+2348022334455',
            role: 'manager',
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
                                user: managerUser,
                                accessToken: 'mgr-token-xyz',
                            },
                        }),
                    };
                }
                // Both badge endpoints fail with 500 error
                if (url.includes('/reports/volume-watch/badge') || url.includes('/purchases/review')) {
                    return {
                        ok: false,
                        status: 500,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ message: 'Server database busy' }),
                    };
                }
                return { ok: false, status: 404 };
            },
        });

        const app = createApp({ apiClient: mockApiClient });
        const loginPage = await request(app).get('/login');
        const { cookies, csrfToken } = extractCsrfAndCookies(loginPage);

        const loginRes = await request(app)
            .post('/login')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, phone: '+2348022334455', password: 'Pass' });

        const authCookies = loginRes.headers['set-cookie'];
        const homeRes = await request(app).get('/').set('Cookie', authCookies);

        // The page still renders (no 500), and says the counts could not be loaded
        assert.equal(homeRes.status, 200);
        assert.match(homeRes.text, /<span class="badge-count">unavailable<\/span>[\s\S]*?Volume Watch/);
        assert.match(homeRes.text, /<span class="badge-count">unavailable<\/span>[\s\S]*?Fills Pending Review/);
        assert.doesNotMatch(homeRes.text, /<span class="badge-count">0<\/span>/);
    });
});
