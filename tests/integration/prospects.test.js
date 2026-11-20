import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';

function extractCsrf(html) {
    return html.match(/name="_csrf" value="([^"]+)"/)?.[1];
}

describe('Prospects Pipeline & Activity Logging Tests (Layer W3 Batch 5)', () => {
    const supervisorUser = {
        id: 11,
        fullName: 'Ibrahim Forecourt Supervisor',
        phone: '+2348033221100',
        role: 'supervisor',
        stationId: 1,
    };

    const attendantUser = {
        id: 99,
        fullName: 'Sunday Attendant',
        phone: '+2348033000000',
        role: 'attendant',
        stationId: 1,
    };

    const mockProspect = {
        id: 45,
        stationId: 1,
        companyName: 'Dantata Commercial Haulage Ltd',
        contactName: 'Alhaji Garba Sani',
        phone: '+2348031234567',
        fleetSize: 18,
        estMonthlyLitres: 6500,
        products: ['AGO', 'PMS'],
        industrySegment: 'haulage',
        corridor: 'Kaduna–Abuja Expressway',
        stage: 'interested',
        nextFollowUpAt: '2026-11-20',
        convertedFleetId: null,
        createdAt: '2026-11-10T12:00:00.000Z',
        activities: [
            {
                id: 101,
                prospectId: 45,
                type: 'call',
                outcome: 'interested',
                note: 'Spoke with fleet director. Very interested in 5 L discount voucher milestones.',
                createdAt: '2026-11-15T14:30:00.000Z',
            },
            {
                id: 102,
                prospectId: 45,
                type: 'visit',
                outcome: 'meeting_scheduled',
                note: 'Visited transit yard at Tafa depot. Inspected 18 heavy trucks.',
                createdAt: '2026-11-18T10:00:00.000Z',
            },
        ],
    };

    function setupMockApp(options = {}) {
        const mockApiClient = new ApiClient({
            fetch: async (url, opts) => {
                if (url.includes('/auth/login')) {
                    const body = JSON.parse(opts.body);
                    const user = body.phone === attendantUser.phone ? attendantUser : supervisorUser;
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

                // Prospects endpoints
                if (url.includes('/prospects/45/activities') && opts.method === 'POST') {
                    const body = JSON.parse(opts.body);
                    const validActivities = ['call', 'visit', 'sms', 'meeting', 'note', 'stage_change', 'other'];
                    if (!validActivities.includes(body.type)) {
                        return {
                            ok: false,
                            status: 400,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({
                                success: false,
                                message: `type must be one of [${validActivities.join(', ')}]`,
                            }),
                        };
                    }
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: { id: 103, prospectId: 45, ...body, createdAt: new Date().toISOString() },
                        }),
                    };
                }

                if (url.includes('/prospects/45/convert') && opts.method === 'POST') {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            message: 'Prospect converted to fleet account successfully',
                            fleetAccount: { id: 88, companyName: mockProspect.companyName },
                            prospect: { ...mockProspect, stage: 'Onboarded', convertedFleetId: 88 },
                        }),
                    };
                }

                if (url.includes('/prospects/45') && opts.method === 'PATCH') {
                    const body = JSON.parse(opts.body);
                    if (body.stage === 'lost' && (!body.lostReason || !body.lostReason.trim())) {
                        return {
                            ok: false,
                            status: 400,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({
                                success: false,
                                message: 'lostReason is required when moving prospect to lost stage',
                            }),
                        };
                    }
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: { ...mockProspect, ...body },
                        }),
                    };
                }

                if (url.includes('/prospects/45')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: mockProspect }),
                    };
                }

                if (url.includes('/prospects/999')) {
                    return {
                        ok: false,
                        status: 404,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ message: 'Prospect 999 not found' }),
                    };
                }

                if (url.endsWith('/prospects') && opts.method === 'POST') {
                    const body = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: { id: 46, ...body, stage: 'New', createdAt: new Date().toISOString() },
                        }),
                    };
                }

                if (url.includes('/prospects')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: [mockProspect],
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
        const csrfToken = extractCsrf(loginPage.text);

        await agent
            .post('/login')
            .send({ _csrf: csrfToken, phone: user.phone, password: 'ValidPassword123' });

        return agent;
    }

    it('requires authentication for /prospects routes', async () => {
        const app = setupMockApp();

        const r1 = await request(app).get('/prospects');
        assert.equal(r1.status, 302);
        assert.equal(r1.headers.location, '/login');

        const r2 = await request(app).get('/prospects/new');
        assert.equal(r2.status, 302);
        assert.equal(r2.headers.location, '/login');

        const r3 = await request(app).get('/prospects/45');
        assert.equal(r3.status, 302);
        assert.equal(r3.headers.location, '/login');
    });

    it('blocks attendant role with HTTP 403 Forbidden on prospect routes (RBAC)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, attendantUser);

        const r1 = await agent.get('/prospects');
        assert.equal(r1.status, 403);
        assert.match(r1.text, /Access Denied/);

        const r2 = await agent.get('/prospects/new');
        assert.equal(r2.status, 403);
        assert.match(r2.text, /Access Denied/);

        const r3 = await agent.get('/prospects/45');
        assert.equal(r3.status, 403);
        assert.match(r3.text, /Access Denied/);
    });

    it('renders prospects directory with stage filters, badges, and overdue follow-ups (PRD F9-AC4)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const res = await agent.get('/prospects');
        assert.equal(res.status, 200);

        // Header & Register button
        assert.match(res.text, /Commercial Prospects Pipeline/);
        assert.match(res.text, /Register New Prospect/);

        // Stage tabs
        assert.match(res.text, /All Prospects/);
        assert.match(res.text, /Interested/);
        assert.match(res.text, /Due \/ Overdue Follow-ups/);

        // Table content
        assert.match(res.text, /Dantata Commercial Haulage Ltd/);
        assert.match(res.text, /Alhaji Garba Sani/);
        assert.match(res.text, /\+2348031234567/);
        assert.match(res.text, /18 vehicles/);
        assert.match(res.text, /Kaduna–Abuja Expressway/);
        assert.match(res.text, /href="\/prospects\/45"/);

        // Search bar
        assert.match(res.text, /name="search"/);
    });

    it('renders new prospect form with required fields and zero odometer (PRD F9-AC1, D23)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const res = await agent.get('/prospects/new');
        assert.equal(res.status, 200);
        assert.match(res.text, /Register Target Prospect/);
        assert.match(res.text, /name="companyName"/);
        assert.match(res.text, /name="contactName"/);
        assert.match(res.text, /name="phone"/);
        assert.match(res.text, /name="fleetSize"/);
        assert.match(res.text, /name="industrySegment"/);
        assert.match(res.text, /name="corridor"/);

        // Zero odometer verification (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('validates required fields on prospect registration and preserves inputs on error', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const formPage = await agent.get('/prospects/new');
        const csrfToken = extractCsrf(formPage.text);

        // Missing companyName
        const res = await agent.post('/prospects/new').send({
            _csrf: csrfToken,
            companyName: '',
            contactName: 'Musa Driver',
            phone: '+2348031234567',
        });
        assert.equal(res.status, 400);
        assert.match(res.text, /Company or commercial fleet name is required/);
        assert.match(res.text, /value="Musa Driver"/);
    });

    it('creates a new prospect successfully and redirects to prospect detail', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const formPage = await agent.get('/prospects/new');
        const csrfToken = extractCsrf(formPage.text);

        const res = await agent.post('/prospects/new').send({
            _csrf: csrfToken,
            companyName: 'New Kano Transit Ltd',
            contactName: 'Alhaji Kano',
            phone: '+2348022221111',
            fleetSize: 12,
            industrySegment: 'logistics',
            corridor: 'Kano–Zaria Corridor',
            products: ['AGO'],
        });

        assert.equal(res.status, 302);
        assert.match(res.headers.location, /\/prospects\/46/);
    });

    it('renders prospect detail view with stage, corridor, timeline, and zero odometer (PRD F9-AC3, D23)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const res = await agent.get('/prospects/45');
        assert.equal(res.status, 200);

        // Header & info
        assert.match(res.text, /Dantata Commercial Haulage Ltd/);
        assert.match(res.text, /Alhaji Garba Sani/);
        assert.match(res.text, /\+2348031234567/);
        assert.match(res.text, /18 vehicles/);
        assert.match(res.text, /Stage: Interested/);
        assert.match(res.text, /Kaduna–Abuja Expressway/);

        // Stage transition form
        assert.match(res.text, /action="\/prospects\/45\/stage"/);

        // Log Activity form
        assert.match(res.text, /action="\/prospects\/45\/activities"/);

        // Timeline items
        assert.match(res.text, /Spoke with fleet director/);
        assert.match(res.text, /Visited transit yard at Tafa depot/);

        // Convert action button
        assert.match(res.text, /Convert to Active Fleet Account/);

        // Zero odometer verification (PRD D23)
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('handles non-existent prospect with HTTP 404 friendly error page without crashing', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const r1 = await agent.get('/prospects/999');
        assert.equal(r1.status, 404);
        assert.match(r1.text, /Prospect Not Found/);

        const r2 = await agent.get('/prospects/bad-id');
        assert.equal(r2.status, 404);
        assert.match(r2.text, /Invalid prospect identifier/);
    });

    it('updates prospect stage and enforces required loss reason on Lost (PRD F9-AC2)', async () => {
        let capturedPatch = null;
        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/prospects/45') && opts.method === 'PATCH') {
                    capturedPatch = JSON.parse(opts.body);
                }
                return null;
            },
        });
        const agent = await loginAs(app, supervisorUser);

        const page = await agent.get('/prospects/45');
        const csrfToken = extractCsrf(page.text);

        // Stage 'Lost' without lossReason -> rejected and redirected
        const badLost = await agent.post('/prospects/45/stage').send({
            _csrf: csrfToken,
            stage: 'Lost',
            lossReason: '',
        });
        assert.equal(badLost.status, 302);
        assert.equal(badLost.headers.location, '/prospects/45');

        // Valid transition to 'Lost' with reason -> succeeds and sends lostReason to API
        const goodLost = await agent.post('/prospects/45/stage').send({
            _csrf: csrfToken,
            stage: 'Lost',
            lossReason: 'Signed exclusive contract with another retail brand',
        });
        assert.equal(goodLost.status, 302);
        assert.equal(goodLost.headers.location, '/prospects/45');
        assert.equal(capturedPatch?.stage, 'lost');
        assert.equal(capturedPatch?.lostReason, 'Signed exclusive contract with another retail brand');

        // Valid stage update to Contacted
        const goodUpdate = await agent.post('/prospects/45/stage').send({
            _csrf: csrfToken,
            stage: 'Contacted',
            note: 'Confirmed follow-up call next Monday',
        });
        assert.equal(goodUpdate.status, 302);
        assert.equal(goodUpdate.headers.location, '/prospects/45');
        assert.equal(capturedPatch?.stage, 'contacted');
    });

    it('logs outreach activity touchpoints and appends to timeline (PRD F9-AC3)', async () => {
        let capturedActivity = null;
        const app = setupMockApp({
            customFetch: async (url, opts) => {
                if (url.includes('/prospects/45/activities') && opts.method === 'POST') {
                    capturedActivity = JSON.parse(opts.body);
                }
                return null;
            },
        });
        const agent = await loginAs(app, supervisorUser);

        const page = await agent.get('/prospects/45');
        const csrfToken = extractCsrf(page.text);

        // Missing note
        const badActivity = await agent.post('/prospects/45/activities').send({
            _csrf: csrfToken,
            type: 'call',
            outcome: 'reached',
            note: '',
        });
        assert.equal(badActivity.status, 302);
        assert.equal(badActivity.headers.location, '/prospects/45');

        // Valid meeting activity submission
        const goodActivity = await agent.post('/prospects/45/activities').send({
            _csrf: csrfToken,
            type: 'meeting',
            outcome: 'interested',
            note: 'Presented the 5 L milestone program. Decision maker requested fleet vehicle onboarding.',
            nextFollowUpAt: '2026-11-25',
        });
        assert.equal(goodActivity.status, 302);
        assert.equal(goodActivity.headers.location, '/prospects/45');
        assert.equal(capturedActivity?.type, 'meeting');

        // Valid SMS activity submission (ensures lowercase 'sms' normalization)
        const smsActivity = await agent.post('/prospects/45/activities').send({
            _csrf: csrfToken,
            type: 'SMS',
            outcome: 'reached',
            note: 'Followed up via SMS with voucher details.',
            nextFollowUpAt: '2026-11-28',
        });
        assert.equal(smsActivity.status, 302);
        assert.equal(smsActivity.headers.location, '/prospects/45');
        assert.equal(capturedActivity?.type, 'sms');
        assert.equal(capturedActivity?.nextFollowUpAt, '2026-11-28');
    });

    it('converts prospect to active fleet account (PRD F9-AC5)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const page = await agent.get('/prospects/45');
        const csrfToken = extractCsrf(page.text);

        const convertRes = await agent.post('/prospects/45/convert').send({
            _csrf: csrfToken,
        });

        assert.equal(convertRes.status, 302);
        assert.equal(convertRes.headers.location, '/fleets/88');
    });

    it('displays Prospects navigation link for supervisor role in header (PRD Section 3.1)', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, supervisorUser);

        const res = await agent.get('/prospects');
        assert.equal(res.status, 200);
        assert.match(res.text, /<a href="\/prospects" class="nav-link active"/);
    });
});