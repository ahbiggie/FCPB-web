import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { ApiClient } from '../../src/services/apiClient.js';
import { createApp } from '../../src/app.js';
import { toLagosDateInputValue } from '../../src/utils/dates.js';

function createCampaignsMockApp({ user, onCampaignCreate = null, onRequest = null }) {
    const stations = [
        { id: 1, name: 'Ikeja Flagship', readingsEnabled: true, maxNairaPerLitre: '20.00', maxPercent: '2.00', isActive: true },
        { id: 2, name: 'Lekki Express', readingsEnabled: false, maxNairaPerLitre: '15.00', maxPercent: '1.50', isActive: true },
    ];
    const campaigns = [
        {
            id: 10,
            name: 'Ikeja Diesel Promo',
            scope: 'station',
            stationId: 1,
            station: { id: 1, name: 'Ikeja Flagship' },
            rewardType: 'naira_per_litre',
            value: '20.00',
            product: 'AGO',
            // 2026-06-01T00:00:00+01:00 stored in UTC as 2026-05-31T23:00:00.000Z
            startAt: '2026-05-31T23:00:00.000Z',
            endAt: '2026-06-30T22:59:59.000Z',
            status: 'active',
        },
        {
            id: 11,
            name: 'Network Milestone 500L',
            scope: 'network',
            stationId: null,
            rewardType: 'milestone_free_litres',
            value: '5.00',
            thresholdLitres: '500.00',
            voucherExpiryDays: 30,
            windowMonths: 12,
            product: 'PMS',
            startAt: '2025-12-31T23:00:00.000Z',
            endAt: null,
            status: 'active',
        },
    ];
    const recorded = [];

    const fetchMock = async (url, init) => {
        const parsed = new URL(url);
        const body = init.body ? JSON.parse(init.body) : null;
        recorded.push({ method: init.method, pathname: parsed.pathname, search: parsed.search, body });

        if (onRequest) {
            const custom = await onRequest({ method: init.method, pathname: parsed.pathname, search: parsed.search, body });
            if (custom) {
                return {
                    ok: custom.status >= 200 && custom.status < 300,
                    status: custom.status,
                    headers: new Map([['content-type', 'application/json']]),
                    json: async () => custom.body,
                };
            }
        }

        if (parsed.pathname.endsWith('/auth/login')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: { accessToken: 'tok-camp', user } }),
            };
        }
        if (parsed.pathname.endsWith('/stations')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: stations }),
            };
        }
        if (/\/stations\/\d+$/.test(parsed.pathname)) {
            const id = Number(parsed.pathname.split('/').pop());
            const found = stations.find((s) => s.id === id);
            return {
                ok: Boolean(found),
                status: found ? 200 : 404,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: Boolean(found), data: found }),
            };
        }
        if (parsed.pathname.endsWith('/station')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: stations[0] }),
            };
        }
        if (parsed.pathname.endsWith('/campaigns') && init.method === 'GET') {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: campaigns }),
            };
        }
        if (parsed.pathname.endsWith('/campaigns') && init.method === 'POST') {
            if (onCampaignCreate) {
                const custom = onCampaignCreate(body, parsed.search);
                if (custom) {
                    return {
                        ok: custom.status >= 200 && custom.status < 300,
                        status: custom.status,
                        headers: new Map([['content-type', 'application/json']]),
                        json: async () => custom.body,
                    };
                }
            }
            const created = { id: 12, ...body };
            campaigns.push(created);
            return {
                ok: true,
                status: 201,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: created }),
            };
        }
        if (/\/campaigns\/\d+\/summary$/.test(parsed.pathname)) {
            const id = Number(parsed.pathname.split('/')[4]);
            const camp = campaigns.find((c) => c.id === id);
            return {
                ok: Boolean(camp),
                status: camp ? 200 : 404,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({
                    success: true,
                    data: {
                        campaign: camp,
                        totals: { fills: 12, litres: 1200, discountAmount: 24000 },
                        byStation: [{ stationId: 1, stationName: 'Ikeja Flagship', fills: 12, litres: 1200, discountAmount: 24000 }],
                    },
                }),
            };
        }
        if (/\/campaigns\/\d+$/.test(parsed.pathname) && init.method === 'GET') {
            const id = Number(parsed.pathname.split('/').pop());
            const camp = campaigns.find((c) => c.id === id);
            return {
                ok: Boolean(camp),
                status: camp ? 200 : 404,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: camp }),
            };
        }
        if (/\/campaigns\/\d+$/.test(parsed.pathname) && init.method === 'PATCH') {
            const id = Number(parsed.pathname.split('/').pop());
            const idx = campaigns.findIndex((c) => c.id === id);
            campaigns[idx] = { ...campaigns[idx], ...body };
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: campaigns[idx] }),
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
    const app = createApp({ apiClient, stationContextCacheTtlMs: 0 });
    return { app, recorded };
}

async function login(app, phone = '+2348010000002') {
    const lp = await request(app).get('/login');
    const lcsrf = lp.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const auth = await request(app)
        .post('/login')
        .set('Cookie', lp.headers['set-cookie'])
        .send({ _csrf: lcsrf, phone, password: 'Password123!' });
    const cookies = auth.headers['set-cookie'];
    const home = await request(app).get('/').set('Cookie', cookies);
    const csrf = home.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    return { cookies, csrf };
}

describe('Campaigns Web UI (Phase C5 Batch W3: PRD F18, D25, DEV-1)', () => {
    it('toLagosDateInputValue converts UTC midnight-1h timestamps into exact Africa/Lagos YYYY-MM-DD', () => {
        assert.equal(toLagosDateInputValue('2026-06-04T23:00:00.000Z'), '2026-06-05');
        assert.equal(toLagosDateInputValue('2026-06-05'), '2026-06-05');
        assert.equal(toLagosDateInputValue(null), '');
    });

    it('Manager lists/creates/views/edits station campaigns with ZERO stationId (DEV-1), keeps limits on 422, and ignores forged currentStatus', async () => {
        const { app, recorded } = createCampaignsMockApp({
            user: { id: 2, fullName: 'Ikeja Manager', role: 'manager', stationId: 1 },
            onCampaignCreate: (body) => {
                if (Number(body.value) > 20) {
                    return { status: 422, body: { success: false, message: 'Exceeds station Manager limit of NGN 20.00/L' } };
                }
                return null;
            },
        });
        const { cookies, csrf } = await login(app);

        // 1. List campaigns (DEV-1: no ?stationId= sent) and renders Lagos start date 2026-06-01 (not 2026-05-31)
        const listRes = await request(app).get('/campaigns').set('Cookie', cookies);
        assert.equal(listRes.status, 200);
        assert.match(listRes.text, /Ikeja Diesel Promo/);
        assert.match(listRes.text, /2026-06-01/);
        const listCall = recorded.find((r) => r.method === 'GET' && r.pathname.endsWith('/campaigns'));
        assert.equal(listCall.search, '');

        // 2. Create form displays station Manager limits (₦20.00/L, 2.00%) and hides milestone_free_litres
        const newForm = await request(app).get('/campaigns/new').set('Cookie', cookies);
        assert.equal(newForm.status, 200);
        assert.match(newForm.text, /20\.00\/L/);
        assert.match(newForm.text, /2\.00%/);
        assert.doesNotMatch(newForm.text, /milestone_free_litres/);

        // 3. Manager exceeding limit gets 422 message AND still sees station limits banner on POST re-render
        const overLimit = await request(app)
            .post('/campaigns')
            .set('Cookie', cookies)
            .send({
                _csrf: csrf,
                name: 'Too High Promo',
                rewardType: 'naira_per_litre',
                value: '35.00',
                product: 'AGO',
                startAt: '2026-06-05',
                endAt: '2026-06-30',
                status: 'active',
            });
        assert.equal(overLimit.status, 422);
        assert.match(overLimit.text, /Exceeds station Manager limit/i);
        assert.match(overLimit.text, /Too High Promo/);
        assert.match(overLimit.text, /20\.00\/L/);

        // 4. Valid ₦20/L campaign succeeds with ZERO stationId in query or body
        const created = await request(app)
            .post('/campaigns')
            .set('Cookie', cookies)
            .send({
                _csrf: csrf,
                name: 'Valid 20 Naira Promo',
                rewardType: 'naira_per_litre',
                value: '20.00',
                product: 'AGO',
                startAt: '2026-06-05',
                endAt: '2026-06-30',
                status: 'active',
            });
        assert.equal(created.status, 302);
        const createCalls = recorded.filter((r) => r.method === 'POST' && r.pathname.endsWith('/campaigns'));
        const validCall = createCalls[createCalls.length - 1];
        assert.equal(validCall.search, '');
        assert.equal('stationId' in validCall.body, false);
        assert.equal(validCall.body.scope, 'station');

        // 5. Campaign detail shows F18-AC6 totals, station name badge, and breakdown
        const detail = await request(app).get('/campaigns/10').set('Cookie', cookies);
        assert.equal(detail.status, 200);
        assert.match(detail.text, /24,000\.00/);
        assert.match(detail.text, /Station: Ikeja Flagship/);

        // 6. Forging currentStatus='draft' on active campaign #10 is ignored (authoritative API load enforces F18-AC5!)
        const editRes = await request(app)
            .post('/campaigns/10/edit')
            .set('Cookie', cookies)
            .send({
                _csrf: csrf,
                currentStatus: 'draft', // FORGED by client!
                name: 'Ikeja Diesel Promo Renamed',
                value: '99.00', // MUST be stripped because server record is active
                product: 'PMS', // MUST be stripped because server record is active
                endAt: '2026-07-15',
                status: 'paused',
            });
        assert.equal(editRes.status, 302);
        const patchCall = recorded.find((r) => r.method === 'PATCH' && r.pathname.endsWith('/campaigns/10'));
        assert.deepEqual(Object.keys(patchCall.body).sort(), ['endAt', 'name', 'status']);

        // 7. Manager cannot edit network campaign #11
        const netEdit = await request(app).get('/campaigns/11/edit').set('Cookie', cookies);
        assert.equal(netEdit.status, 302);
        assert.equal(netEdit.headers.location, '/campaigns/11');
    });

    it('Admin creates network milestone_free_litres campaign, transitions status, and Supervisor/CSRF are blocked with 403', async () => {
        const { app: adminApp, recorded } = createCampaignsMockApp({
            user: { id: 1, fullName: 'Admin', role: 'admin', stationId: null },
        });
        const { cookies: adminCookies, csrf: adminCsrf } = await login(adminApp, '+2348010000001');

        // Admin creates network milestone_free_litres campaign (no endAt required)
        const milestoneRes = await request(adminApp)
            .post('/campaigns')
            .set('Cookie', adminCookies)
            .send({
                _csrf: adminCsrf,
                name: 'AGO 600L Milestone',
                scope: 'network',
                rewardType: 'milestone_free_litres',
                value: '5.00',
                product: 'AGO',
                startAt: '2026-06-01',
                thresholdLitres: '600',
                voucherExpiryDays: '30',
                windowMonths: '12',
                status: 'active',
            });
        assert.equal(milestoneRes.status, 302);
        const mPost = recorded.find((r) => r.method === 'POST' && r.pathname.endsWith('/campaigns'));
        assert.equal(mPost.body.rewardType, 'milestone_free_litres');
        assert.equal(mPost.body.scope, 'network');
        assert.equal(mPost.body.thresholdLitres, '600');
        assert.equal(mPost.body.voucherExpiryDays, 30);
        assert.equal(mPost.body.windowMonths, 12);
        assert.equal(mPost.search, '');

        // Status transition endpoint POST /campaigns/10/status
        const statusRes = await request(adminApp)
            .post('/campaigns/10/status')
            .set('Cookie', adminCookies)
            .send({ _csrf: adminCsrf, status: 'paused' });
        assert.equal(statusRes.status, 302);
        assert.equal(statusRes.headers.location, '/campaigns/10');
        const statusPatch = recorded.find((r) => r.method === 'PATCH' && r.pathname.endsWith('/campaigns/10'));
        assert.deepEqual(statusPatch.body, { status: 'paused' });

        // Supervisor blocked with 403
        const { app: supApp } = createCampaignsMockApp({
            user: { id: 3, fullName: 'Supervisor', role: 'supervisor', stationId: 1 },
        });
        const { cookies: supCookies } = await login(supApp, '+2348010000003');
        assert.equal((await request(supApp).get('/campaigns').set('Cookie', supCookies)).status, 403);

        // Missing CSRF rejected with 403
        const noCsrf = await request(adminApp)
            .post('/campaigns')
            .set('Cookie', adminCookies)
            .send({ name: 'No CSRF' });
        assert.equal(noCsrf.status, 403);
    });
});
