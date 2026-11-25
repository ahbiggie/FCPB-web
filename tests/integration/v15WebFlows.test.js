import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { ApiClient } from '../../src/services/apiClient.js';
import { createApp } from '../../src/app.js';

function createV15MockApp({
    user,
    readingsEnabled = true,
    isNetwork = false,
    apiCsvResponse = null,
    failStatus = null,
    failPath = null,
}) {
    const stations = [
        { id: 1, name: 'Ikeja Flagship', readingsEnabled: true, maxNairaPerLitre: '20.00', maxPercent: '2.00', isActive: true },
        { id: 2, name: 'Lekki Express', readingsEnabled: false, maxNairaPerLitre: '15.00', maxPercent: '1.50', isActive: true },
    ];
    const recorded = [];

    const fetchMock = async (url, init) => {
        const parsed = new URL(url);
        recorded.push({
            method: init.method,
            pathname: parsed.pathname,
            search: parsed.search,
            headers: init.headers || {},
        });

        if (failPath && parsed.pathname.includes(failPath) && failStatus) {
            return {
                ok: false,
                status: failStatus,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: false, message: `Simulated ${failStatus}` }),
            };
        }

        if (parsed.pathname.endsWith('/auth/login')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: { accessToken: 'tok-v15', user } }),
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
            const st = stations.find((s) => s.id === id);
            return {
                ok: Boolean(st),
                status: st ? 200 : 404,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => (st ? { success: true, data: st } : { success: false, message: 'Not found' }),
            };
        }
        if (parsed.pathname.endsWith('/station')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({
                    success: true,
                    data: { id: user.stationId || 1, name: readingsEnabled ? 'Ikeja Flagship' : 'Lekki Express', readingsEnabled },
                }),
            };
        }
        if (parsed.pathname.endsWith('/reports/daily')) {
            // Exact API schema from fuel-customer-insight-api/src/services/reportingService.js
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({
                    success: true,
                    data: {
                        date: '2026-06-15',
                        isNetwork,
                        readingsEnabled,
                        loyaltyShareStatus: readingsEnabled ? 'available' : 'not_tracked',
                        fillsCount: 15,
                        fleetLitres: { PMS: 500, AGO: 1000, total: 1500 },
                        fleetsOnboardedCount: 2,
                        overridesCount: 0,
                        offlinePendingReviewCount: 0,
                        discountCard: {
                            totalDiscountAmount: 18500,
                            totalFills: 8,
                            totalLitres: 650,
                            byType: {
                                voucher: { fills: 2, litres: 10, discountAmount: 11000 },
                                naira_per_litre: { fills: 5, litres: 500, discountAmount: 6000 },
                                percent_off: { fills: 1, litres: 140, discountAmount: 1500 },
                            },
                            byCampaign: [
                                {
                                    campaignId: 10,
                                    campaignName: 'Ikeja Diesel Boost',
                                    discountType: 'naira_per_litre',
                                    fills: 5,
                                    litres: 500,
                                    discountAmount: 6000,
                                },
                            ],
                        },
                        vouchers: { issued: { count: 1, litres: 5 }, redeemed: { count: 2, litres: 10, nairaValue: 11000 }, expired: { count: 0 } },
                        pumpThroughput: readingsEnabled ? { PMS: 2000, AGO: 4000 } : { PMS: null, AGO: null },
                        loyaltySharePct: readingsEnabled ? { PMS: 25, AGO: 25 } : { PMS: null, AGO: null },
                        reconciliationFlags: readingsEnabled ? [] : [{ type: 'should_not_render', product: 'PMS', expected: 10, actual: 20 }],
                        netLoyaltyMargin: 120000,
                        voucherCostAtCostPrice: 9500,
                        discountCostAtCostPrice: 17000,
                        byStation: [
                            { stationId: 1, stationName: 'Ikeja Flagship', fillsCount: 10, fleetLitres: { total: 1000 }, discountCard: { totalDiscountAmount: 12000 }, readingsEnabled: true },
                            { stationId: 2, stationName: 'Lekki Express', fillsCount: 5, fleetLitres: { total: 500 }, discountCard: { totalDiscountAmount: 6500 }, readingsEnabled: false },
                        ],
                    },
                }),
            };
        }
        if (parsed.pathname.endsWith('/reports/volume-vs-baseline')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({
                    success: true,
                    data: {
                        status: readingsEnabled ? 'available' : 'not_tracked',
                        readingsEnabled,
                        baselineWeeklyAverage: { PMS: 0, AGO: 0 },
                        weeks: [],
                    },
                }),
            };
        }
        if (parsed.pathname.endsWith('/reports/top-customers')) {
            if (apiCsvResponse && parsed.searchParams.get('format') === 'csv') {
                return {
                    ok: true,
                    status: 200,
                    headers: new Map([['content-type', 'text/csv; charset=utf-8']]),
                    text: async () => apiCsvResponse,
                };
            }
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({
                    success: true,
                    data: {
                        customers: [
                            {
                                rank: 1,
                                id: 5,
                                name: ' =SUM(1,2) Logistics, Ltd',
                                ownerPhone: '\t+2348011112222',
                                litres: 2400,
                                spend: 2640000,
                                fills: 12,
                                lastFillDate: '2026-06-14',
                                changePct: 12.5,
                                // Exact API object shape + null resilience test
                                stationsFilledAt: [
                                    { stationId: 1, stationName: 'Ikeja Flagship' },
                                    null,
                                    { stationId: 2, stationName: 'Lekki Express' },
                                ],
                                netMargin: 99000,
                            },
                        ],
                    },
                }),
            };
        }
        if (parsed.pathname.endsWith('/reports/volume-watch')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({
                    success: true,
                    data: {
                        asOfDate: '2026-06-15',
                        totalNeedingAttention: 1,
                        uncontacted48hCount: 1,
                        rows: [
                            {
                                fleetAccountId: 5,
                                companyName: 'Dangote Haulage',
                                ownerName: 'Alhaji Musa',
                                ownerPhone: '+2348011112222',
                                vehicleCount: 4,
                                trigger: 'volume_drop',
                                dropPct: 45,
                                litresLast14d: 500,
                                expected14d: 1000,
                                lastFillDate: '2026-06-10',
                                daysSinceLastFill: 5,
                                needsContact: true,
                                stationsFilledAt: [
                                    { stationId: 1, stationName: 'Ikeja Flagship' },
                                    null,
                                    { stationId: 2, stationName: 'Lekki Express' },
                                ],
                            },
                        ],
                    },
                }),
            };
        }
        if (parsed.pathname.endsWith('/fleets') && init.method === 'POST') {
            return {
                ok: true,
                status: 201,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({
                    success: true,
                    data: {
                        fleet: { id: 55, companyName: 'Lekki Freight', ownerPhone: '+2348030001111', ownerType: 'company', operatingPattern: 'daily' },
                        otp: { code: '123456' },
                    },
                }),
            };
        }
        if (parsed.pathname.endsWith('/prospects')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: [] }),
            };
        }
        if (parsed.pathname.endsWith('/readings')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: { pumps: [], tanks: [], notes: [] } }),
            };
        }
        if (parsed.pathname.includes('/lookup/')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({
                    success: true,
                    data: {
                        session: { id: 'sess-v15' },
                        sticker: { number: 23, formattedNumber: '023' },
                        vehicle: { id: 1, plateNumber: 'KJA-111-AA', vehicleType: 'bus', defaultProduct: 'AGO', poolLevel: 'fleet' },
                        fleet: { id: 1, companyName: 'Test Fleet', ownerPhone: '+2348011112222' },
                        drivers: [],
                        loyalty: { poolLevel: 'fleet', openVouchers: [], activeCampaigns: [] },
                    },
                }),
            };
        }
        if (parsed.pathname.endsWith('/station/prices')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: [{ product: 'AGO', pricePerLitre: 1100 }] }),
            };
        }
        if (parsed.pathname.endsWith('/station/pumps')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: [{ id: 1, pumpNumber: 1, product: 'AGO', isActive: true }] }),
            };
        }
        if (parsed.pathname.endsWith('/station/attendants')) {
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: [{ id: 1, fullName: 'Musa', isActive: true }] }),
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
    return { app: createApp({ apiClient, stationContextCacheTtlMs: 0 }), recorded };
}

async function login(app, phone = '+2348010000002') {
    const lp = await request(app).get('/login');
    const csrf = lp.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
    const auth = await request(app)
        .post('/login')
        .set('Cookie', lp.headers['set-cookie'])
        .send({ _csrf: csrf, phone, password: 'Password123!' });
    return auth.headers['set-cookie'];
}

async function getCsrf(app, cookies, path = '/') {
    const res = await request(app).get(path).set('Cookie', cookies);
    return {
        csrf: res.text.match(/name="_csrf" value="([^"]+)"/)?.[1],
        cookies: res.headers['set-cookie'] || cookies,
    };
}

describe('Phase C5 Batch W4: Today Discount Card, Readings-Off Gating, Cross-Station Reports, CSV Security & DEV-1', () => {
    it('renders Discount Value Card FIRST using real API field names, strips Admin fields for Manager, blocks POST /readings/daily when readings off, and sends zero ?stationId= (DEV-1)', async () => {
        const { app, recorded } = createV15MockApp({
            user: { id: 2, fullName: 'Manager', role: 'manager', stationId: 2 },
            readingsEnabled: false,
        });
        const cookies = await login(app);

        // Home hides Daily Meter Close when readingsEnabled === false (F13-AC0)
        const home = await request(app).get('/').set('Cookie', cookies);
        assert.equal(home.status, 200);
        assert.doesNotMatch(home.text, /Daily Meter Close/);

        // /today renders Discount Value Card BEFORE Verified Fills with real API discountCard fields
        const today = await request(app).get('/today').set('Cookie', cookies);
        assert.equal(today.status, 200);
        const discountCardPos = today.text.indexOf('id="discount-value-card"');
        const verifiedFillsPos = today.text.indexOf('Verified Fills');
        assert.ok(discountCardPos > 0 && discountCardPos < verifiedFillsPos, 'Discount card must appear FIRST on Today page (F10-AC1b)');
        assert.match(today.text, /18,500\.00/);
        assert.match(today.text, /8 discounted fill\(s\)/);
        assert.match(today.text, /650\.00 L affected/);
        assert.match(today.text, /6,000\.00/);
        assert.match(today.text, /Ikeja Diesel Boost/);
        assert.match(today.text, /Not tracked/);
        assert.doesNotMatch(today.text, /Enter Meter Readings/);
        assert.doesNotMatch(today.text, /should_not_render/);
        // F5-AC2: Manager never sees confidential dealer margins/costs or network byStation table
        assert.doesNotMatch(today.text, /Total Discount Cost/);
        assert.doesNotMatch(today.text, /17,000\.00/);
        assert.doesNotMatch(today.text, /Stations Side-by-Side/);
        // DEV-1 + X-Request-Id forwarding
        const dailyCall = recorded.find((r) => r.pathname.endsWith('/reports/daily'));
        assert.doesNotMatch(dailyCall.search, /stationId=/);
        assert.ok(dailyCall.headers['X-Request-Id'], 'Must forward X-Request-Id to API');

        // /readings/daily GET shows disabled notice instead of form
        const readingsPage = await request(app).get('/readings/daily').set('Cookie', cookies);
        assert.equal(readingsPage.status, 200);
        assert.match(readingsPage.text, /Daily Meter Readings Turned Off/);
        assert.doesNotMatch(readingsPage.text, /Save Forecourt Meter Close/);

        // POST /readings/daily is blocked cleanly without hitting API or leaking formReadings into cookie
        const { csrf, cookies: c2 } = await getCsrf(app, cookies, '/today');
        const postReadings = await request(app)
            .post('/readings/daily')
            .set('Cookie', c2)
            .send({ _csrf: csrf, date: '2026-06-15', pumps: { 1: { closingMeter: 99999 } } });
        assert.equal(postReadings.status, 302);
        assert.match(postReadings.headers.location, /\/readings\/daily/);
        assert.equal(recorded.some((r) => r.pathname.endsWith('/readings/daily')), false, 'POST /readings/daily must not hit API when readings are off');

        // /reports/volume-vs-baseline shows Not Tracked notice
        const vvb = await request(app).get('/reports/volume-vs-baseline').set('Cookie', cookies);
        assert.equal(vvb.status, 200);
        assert.match(vvb.text, /Not Tracked/);
    });

    it('renders Admin Network side-by-side stations table, discountCostAtCostPrice, and handles object + null stationsFilledAt with CWE-1236 formula neutralization', async () => {
        const { app } = createV15MockApp({
            user: { id: 1, fullName: 'Admin', role: 'admin', stationId: null },
            readingsEnabled: true,
            isNetwork: true,
        });
        const cookies = await login(app, '+2348010000001');

        const today = await request(app).get('/today').set('Cookie', cookies);
        assert.equal(today.status, 200);
        assert.match(today.text, /Stations Side-by-Side/);
        assert.match(today.text, /Ikeja Flagship/);
        assert.match(today.text, /Lekki Express/);
        assert.match(today.text, /12,000\.00/);
        assert.match(today.text, /6,500\.00/);
        assert.match(today.text, /Total Discount Cost/);
        assert.match(today.text, /17,000\.00/);

        // Admin in Network view is prompted to choose a station before logging a fill
        const networkFill = await request(app).get('/lookup/023').set('Cookie', cookies);
        assert.equal(networkFill.status, 400);
        assert.match(networkFill.text, /Select a specific station in the header switcher/);

        // Top Customers shows stationsFilledAt (null-safe) and neutralizes leading-space/leading-tab formulas in CSV
        const topCust = await request(app).get('/reports/top-customers').set('Cookie', cookies);
        assert.equal(topCust.status, 200);
        assert.match(topCust.text, /Ikeja Flagship, Lekki Express/);

        const topCsv = await request(app).get('/reports/top-customers?format=csv').set('Cookie', cookies);
        assert.equal(topCsv.status, 200);
        const csvLines = topCsv.text.split('\n');
        assert.equal(
            csvLines[0],
            'Rank,Name,Phone,Litres,Spend (NGN),Fills,Last Fill Date,Change (%),Net Margin (NGN),Stations',
        );
        assert.match(csvLines[1], /"' =SUM\(1,2\) Logistics, Ltd"/);
        assert.match(csvLines[1], /"'\t\+2348011112222"/);
        assert.match(csvLines[1], /Ikeja Flagship; Lekki Express/);

        // Volume Watch shows stationsFilledAt safely even with null entry
        const vw = await request(app).get('/volume-watch').set('Cookie', cookies);
        assert.equal(vw.status, 200);
        assert.match(vw.text, /Ikeja Flagship, Lekki Express/);
    });

    it('strips confidential Net Margin column from non-Admin API CSV even when quoted fields contain commas (CWE-1236 & F5-AC2)', async () => {
        const quotedApiCsv = [
            'Rank,Name,Phone,Litres,Spend (NGN),Fills,Last Fill Date,Change (%),Net Margin (NGN),Stations',
            '1,"Acme Logistics, Ltd","+2348011112222",2400.00,2640000.00,12,2026-06-14,12.5%,99887.50,"Ikeja, Main; Lekki"',
        ].join('\n');

        const { app } = createV15MockApp({
            user: { id: 2, fullName: 'Manager', role: 'manager', stationId: 1 },
            apiCsvResponse: quotedApiCsv,
        });
        const cookies = await login(app);

        const res = await request(app).get('/reports/top-customers?format=csv').set('Cookie', cookies);
        assert.equal(res.status, 200);
        assert.doesNotMatch(res.text, /Net Margin/);
        assert.doesNotMatch(res.text, /99887\.50/, 'Confidential Net Margin value MUST NOT leak when Name contains a quoted comma');
        assert.match(res.text, /"Acme Logistics, Ltd"/);
        assert.match(res.text, /12\.5%/);
        assert.match(res.text, /"Ikeja, Main; Lekki"/);
    });

    it('forwards Admin selected ?stationId=2 and X-Request-Id across settings, fleets, prospects, reports, and fill lookup', async () => {
        const { app, recorded } = createV15MockApp({
            user: { id: 1, fullName: 'Admin', role: 'admin', stationId: null },
            readingsEnabled: true,
        });
        const cookies = await login(app, '+2348010000001');
        const { csrf, cookies: c1 } = await getCsrf(app, cookies, '/today');

        // Switch Admin station context to Station 2
        const sw = await request(app)
            .post('/station-context')
            .set('Cookie', c1)
            .send({ _csrf: csrf, stationId: '2', returnTo: '/today' });
        assert.equal(sw.status, 302);
        const scopedCookies = sw.headers['set-cookie'];

        const { csrf: csrf2 } = await getCsrf(app, scopedCookies, '/today');

        // POST /settings/costs forwards ?stationId=2
        const costRes = await request(app)
            .post('/settings/costs')
            .set('Cookie', scopedCookies)
            .send({ _csrf: csrf2, product: 'AGO', costPerLitre: '950' });
        assert.equal(costRes.status, 302);
        const costCall = recorded.find((r) => r.pathname.endsWith('/station/costs') && r.method === 'PUT');
        assert.equal(costCall.search, '?stationId=2');
        assert.ok(costCall.headers['X-Request-Id']);

        // POST /fleets/new/step-1 forwards ?stationId=2
        const fleetRes = await request(app)
            .post('/fleets/new/step-1')
            .set('Cookie', scopedCookies)
            .send({
                _csrf: csrf2,
                companyName: 'Lekki Freight',
                ownerName: 'Chidi',
                ownerPhone: '+2348030001111',
                ownerType: 'company',
                operatingPattern: 'daily',
                productsUsed: ['AGO'],
            });
        assert.equal(fleetRes.status, 302);
        const fleetCall = recorded.find((r) => r.pathname.endsWith('/fleets') && r.method === 'POST');
        assert.equal(fleetCall.search, '?stationId=2');
        assert.ok(fleetCall.headers['X-Request-Id']);

        // GET /prospects, /today, /readings/daily, /reports/top-customers, /volume-watch, /lookup/023 forward ?stationId=2
        await request(app).get('/prospects').set('Cookie', scopedCookies);
        await request(app).get('/today').set('Cookie', scopedCookies);
        await request(app).get('/reports/top-customers').set('Cookie', scopedCookies);
        await request(app).get('/volume-watch').set('Cookie', scopedCookies);
        await request(app).get('/lookup/023').set('Cookie', scopedCookies);

        for (const pathSuffix of ['/prospects', '/reports/daily', '/reports/top-customers', '/reports/volume-watch', '/station/prices']) {
            const call = [...recorded].reverse().find((r) => r.pathname.endsWith(pathSuffix));
            assert.ok(call, `Expected API call for ${pathSuffix}`);
            assert.match(call.search, /stationId=2/, `${pathSuffix} must include stationId=2 for Admin`);
            assert.ok(call.headers['X-Request-Id'], `${pathSuffix} must forward X-Request-Id`);
        }
    });

    it('redirects to /login on 401 from parallel station fetch in showFillForm and logs 5xx upstream failures', async () => {
        const { app: app401 } = createV15MockApp({
            user: { id: 3, fullName: 'Sup', role: 'supervisor', stationId: 1 },
            failPath: '/station/prices',
            failStatus: 401,
        });
        const cookies401 = await login(app401);
        const res401 = await request(app401).get('/lookup/023').set('Cookie', cookies401);
        assert.equal(res401.status, 302);
        assert.equal(res401.headers.location, '/login');

        const { app: app500 } = createV15MockApp({
            user: { id: 2, fullName: 'Mgr', role: 'manager', stationId: 1 },
            failPath: '/reports/daily',
            failStatus: 503,
        });
        const cookies500 = await login(app500);
        const stderrLines = [];
        const origWrite = process.stderr.write;
        process.stderr.write = (chunk, ...args) => {
            stderrLines.push(String(chunk));
            return origWrite.call(process.stderr, chunk, ...args);
        };
        let res500;
        try {
            res500 = await request(app500).get('/today').set('Cookie', cookies500);
        } finally {
            process.stderr.write = origWrite;
        }
        assert.equal(res500.status, 503);
        assert.ok(
            stderrLines.some((l) => l.includes('manager.showTodaySummary: upstream API failure')),
            '5xx upstream error must emit structured logger.warn',
        );
    });

    it('isolates shared-device session PII/OTP across 401 expiry and subsequent login, and forwards X-Request-Id on login/logout', async () => {
        let shouldFail401 = false;
        let currentUser = { id: 2, fullName: 'Manager A', role: 'manager', stationId: 1 };
        const recorded = [];

        const fetchMock = async (url, init) => {
            const parsed = new URL(url);
            recorded.push({ method: init.method, pathname: parsed.pathname, headers: init.headers || {} });

            if (parsed.pathname.endsWith('/auth/login')) {
                return {
                    ok: true,
                    status: 200,
                    headers: new Map([['content-type', 'application/json']]),
                    json: async () => ({ success: true, data: { accessToken: 'tok-shared', user: currentUser } }),
                };
            }
            if (parsed.pathname.endsWith('/auth/logout')) {
                return {
                    ok: true,
                    status: 200,
                    headers: new Map([['content-type', 'application/json']]),
                    json: async () => ({ success: true }),
                };
            }
            if (shouldFail401) {
                return {
                    ok: false,
                    status: 401,
                    headers: new Map([['content-type', 'application/json']]),
                    json: async () => ({ success: false, message: 'Token expired' }),
                };
            }
            if (parsed.pathname.endsWith('/fleets') && init.method === 'POST') {
                return {
                    ok: true,
                    status: 201,
                    headers: new Map([['content-type', 'application/json']]),
                    json: async () => ({
                        success: true,
                        data: {
                            fleet: { id: 88, companyName: 'User A Private Fleet', ownerPhone: '+2348099998888', ownerType: 'company', operatingPattern: 'daily' },
                            otp: { code: '654321' },
                        },
                    }),
                };
            }
            return {
                ok: true,
                status: 200,
                headers: new Map([['content-type', 'application/json']]),
                json: async () => ({ success: true, data: { id: 1, name: 'Ikeja', readingsEnabled: true } }),
            };
        };

        const apiClient = new ApiClient({ baseUrl: 'http://api.test/api/v1', fetch: fetchMock });
        const app = createApp({ apiClient, stationContextCacheTtlMs: 30000 });
        const agent = request.agent(app);

        // User A logs in and starts onboarding (sets session.onboarding with ownerPhone + devOtpCode)
        const lp1 = await agent.get('/login');
        const csrf1 = lp1.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
        await agent.post('/login').send({ _csrf: csrf1, phone: '+2348010000002', password: 'Password123!' });
        assert.ok(recorded.find((r) => r.pathname.endsWith('/auth/login'))?.headers['X-Request-Id'], 'login must forward X-Request-Id');

        const step1 = await agent.get('/fleets/new');
        const csrfStep1 = step1.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
        const postStep1 = await agent.post('/fleets/new/step-1').send({
            _csrf: csrfStep1,
            companyName: 'User A Private Fleet',
            ownerName: 'Owner A',
            ownerPhone: '+2348099998888',
            ownerType: 'company',
            operatingPattern: 'daily',
            productsUsed: ['AGO'],
        });
        assert.equal(postStep1.status, 302);
        const step2Before = await agent.get('/fleets/new/step-2');
        assert.match(step2Before.text, /654321/);

        // Token expires while stationContext cache is warm -> GET / must NOT mask 401 as unavailable
        shouldFail401 = true;
        const homeExpired = await agent.get('/');
        assert.equal(homeExpired.status, 302);
        assert.equal(homeExpired.headers.location, '/login');

        // User B logs in on the same shared phone -> must NOT inherit User A's onboarding OTP/PII
        shouldFail401 = false;
        currentUser = { id: 3, fullName: 'Supervisor B', role: 'supervisor', stationId: 1 };
        const lp2 = await agent.get('/login');
        const csrf2 = lp2.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
        await agent.post('/login').send({ _csrf: csrf2, phone: '+2348010000003', password: 'Password123!' });

        const step2After = await agent.get('/fleets/new/step-2');
        assert.equal(step2After.status, 302);
        assert.equal(step2After.headers.location, '/fleets/new', 'User B must not inherit User A onboarding state');

        // Logout forwards X-Request-Id
        const homeB = await agent.get('/');
        const csrfOut = homeB.text.match(/name="_csrf" value="([^"]+)"/)?.[1];
        await agent.post('/logout').send({ _csrf: csrfOut });
        assert.ok(recorded.find((r) => r.pathname.endsWith('/auth/logout'))?.headers['X-Request-Id'], 'logout must forward X-Request-Id');
    });

    it('guards Admin Network view cleanly on single-station Settings, Prospects, Fleet onboarding, and Volume Watch contact routes', async () => {
        const { app, recorded } = createV15MockApp({
            user: { id: 1, fullName: 'Admin', role: 'admin', stationId: null },
            isNetwork: true,
        });
        const cookies = await login(app, '+2348010000001');

        // Single-station Settings tabs prompt station selection without calling station API
        const settingsPrices = await request(app).get('/settings?tab=prices').set('Cookie', cookies);
        assert.equal(settingsPrices.status, 200);
        assert.match(settingsPrices.text, /Select a Station to Manage Settings/);
        assert.equal(recorded.some((r) => r.pathname.endsWith('/station/prices')), false);

        // Network-wide Audit tab still works in Network view
        const settingsAudit = await request(app).get('/settings?tab=audit').set('Cookie', cookies);
        assert.equal(settingsAudit.status, 200);
        assert.doesNotMatch(settingsAudit.text, /Select a Station to Manage Settings/);

        // Prospects prompts station selection without hitting /prospects
        const prospectsPage = await request(app).get('/prospects').set('Cookie', cookies);
        assert.equal(prospectsPage.status, 200);
        assert.match(prospectsPage.text, /Select a Station to View Prospects/);
        assert.equal(recorded.some((r) => r.pathname.endsWith('/prospects')), false);

        // POST /fleets/new/step-1 & POST /volume-watch/contact blocked cleanly before hitting API
        const { csrf, cookies: c1 } = await getCsrf(app, cookies, '/today');
        const fleetPost = await request(app)
            .post('/fleets/new/step-1')
            .set('Cookie', c1)
            .send({
                _csrf: csrf,
                companyName: 'Net Fleet',
                ownerName: 'Owner',
                ownerPhone: '+2348012345678',
                ownerType: 'company',
                operatingPattern: 'daily',
                productsUsed: ['AGO'],
            });
        assert.equal(fleetPost.status, 400);
        assert.match(fleetPost.text, /Select a specific station in the header switcher/);
        assert.equal(recorded.some((r) => r.pathname.endsWith('/fleets') && r.method === 'POST'), false);

        const contactPost = await request(app)
            .post('/volume-watch/contact')
            .set('Cookie', c1)
            .send({ _csrf: csrf, fleetAccountId: '5', type: 'call', note: 'Follow up' });
        assert.equal(contactPost.status, 302);
        assert.equal(contactPost.headers.location, '/volume-watch');
        assert.equal(recorded.some((r) => r.pathname.includes('/contacts')), false);
    });
});
