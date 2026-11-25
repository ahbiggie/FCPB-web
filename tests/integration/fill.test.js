import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';
import { SESSION_COOKIE_BUDGET_BYTES } from '../../src/utils/sessionBudget.js';

const json = (data) => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ success: true, data }) });

function extractCsrf(html) {
    return html.match(/name="_csrf" value="([^"]+)"/)?.[1];
}

describe('Sticker Lookup, Fill Logging & Receipt Tests (Layer W3 Batch 3)', () => {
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

    const mockCard = {
        session: {
            id: 'c1111111-2222-3333-4444-555555555555',
            startedAt: new Date(Date.now() - 15000).toISOString(),
            expiresAt: new Date(Date.now() + 585000).toISOString(),
        },
        sticker: {
            number: 23,
            formattedNumber: '023',
            status: 'active',
            batchLabel: 'Batch-1',
        },
        vehicle: {
            id: 55,
            plateNumber: 'KJA-892-XA',
            plateConfirmChars: '2XA',
            make: 'Toyota HiAce',
            colour: 'White',
            vehicleType: 'bus',
            usageCategory: 'road_transport',
            poolLevel: 'vehicle',
            defaultProduct: 'AGO',
            tankCapacityLitres: 70,
        },
        fleet: {
            id: 12,
            companyName: 'Arewa Commercial Transit Ltd',
            ownerName: 'Alhaji Musa Danladi',
            ownerPhone: '+2348022223333',
            ownerType: 'company',
            operatingPattern: 'daily',
        },
        drivers: [
            { id: 71, fullName: 'Garba Driver', phone: '+2348077778888' },
            { id: 72, fullName: 'Usman Driver', phone: '+2348077779999' },
        ],
        loyalty: {
            poolLevel: 'vehicle',
            openVouchers: [
                { id: 901, product: 'AGO', litresOff: 5, expiresAt: new Date(Date.now() + 864000000).toISOString() },
            ],
        },
    };

    const mockPrices = [
        { product: 'AGO', pricePerLitre: '1100.00' },
        { product: 'PMS', pricePerLitre: '650.00' },
    ];

    const mockPumps = [
        { id: 1, pumpNumber: 1, product: 'AGO', isActive: true },
        { id: 2, pumpNumber: 2, product: 'PMS', isActive: true },
        { id: 3, pumpNumber: 3, product: 'AGO', isActive: true },
    ];

    const mockAttendants = [
        { id: 101, fullName: 'Sunday Pump Attendant', isActive: true },
        { id: 102, fullName: 'Blessing Attendant', isActive: true },
    ];

    function setupMockApp(options = {}) {
        const mockApiClient = new ApiClient({
            fetch: async (url, opts) => {
                if (url.includes('/auth/login')) {
                    const reqBody = JSON.parse(opts.body);
                    const isAttendant = reqBody.phone === attendantUser.phone;
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                user: isAttendant ? attendantUser : supervisorUser,
                                accessToken: isAttendant ? 'test-token-attendant-123' : 'test-token-fill-123',
                            },
                        }),
                    };
                }

                if (options.customFetch) {
                    const customRes = await options.customFetch(url, opts);
                    if (customRes) return customRes;
                }

                // Reference station endpoints
                if (url.endsWith('/station/prices')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ status: 'success', data: mockPrices }),
                    };
                }

                if (url.endsWith('/station/pumps')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ status: 'success', data: mockPumps }),
                    };
                }

                if (url.endsWith('/station/attendants')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ status: 'success', data: mockAttendants }),
                    };
                }

                // Sticker lookup
                if (url.includes('/lookup/023') || url.includes('/lookup/23')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: true, data: mockCard }),
                    };
                }

                if (url.includes('/lookup/999')) {
                    return {
                        ok: false,
                        status: 404,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ error: 'Active sticker number 999 not found' }),
                    };
                }

                // Purchases
                if (url.endsWith('/purchases') && opts.method === 'POST') {
                    const body = JSON.parse(opts.body);

                    if (body.plateConfirm !== '2XA') {
                        return {
                            ok: false,
                            status: 422,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ error: 'Plate confirmation mismatch: expected 2XA' }),
                        };
                    }

                    if (Number(body.litres) > 75 && !body.overrideReason) {
                        return {
                            ok: false,
                            status: 422,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({ error: 'Fill volume exceeds tank capacity cap (73.5 L). Manager override reason required.' }),
                        };
                    }

                    // PRD v1.5 ADR-006 / DEV-4: client must NEVER send applyVoucher
                    assert.equal('applyVoucher' in body, false, 'POST /purchases must never receive applyVoucher from web app');

                    const litres = Number(body.litres);
                    const unitPrice = 1100;
                    // Server selects the best discount automatically (5 L open voucher wins here)
                    const discountLitres = 5;
                    const paidLitres = litres - discountLitres;
                    const grossAmount = litres * unitPrice;
                    const discountAmount = discountLitres * unitPrice;
                    const netAmount = paidLitres * unitPrice;

                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                purchaseId: 888,
                                litres,
                                discountLitres,
                                paidLitres,
                                unitPrice: '1100.00',
                                grossAmount: grossAmount.toFixed(2),
                                discountAmount: discountAmount.toFixed(2),
                                discountType: 'voucher',
                                netAmount: netAmount.toFixed(2),
                                lookupDurationMs: 14200,
                                progress: {
                                    AGO: {
                                        litres: 450,
                                        threshold: 500,
                                    },
                                },
                                voucherIssued: litres >= 50 ? {
                                    id: 9991,
                                    product: 'AGO',
                                    litresOff: 5,
                                    expiresAt: new Date(Date.now() + 2592000000).toISOString(),
                                } : null,
                                voucherRedeemed: { id: 901, litresOff: 5 },
                            },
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

    async function loginAsAttendant(app) {
        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        const csrfToken = extractCsrf(loginPage.text);

        await agent
            .post('/login')
            .send({ _csrf: csrfToken, phone: attendantUser.phone, password: 'AttendantPassword' });

        return agent;
    }

    it('requires authentication for /lookup and /fill routes', async () => {
        const app = setupMockApp();

        const r1 = await request(app).get('/lookup');
        assert.equal(r1.status, 302);
        assert.equal(r1.headers.location, '/login');

        const r2 = await request(app).get('/lookup/023');
        assert.equal(r2.status, 302);
        assert.equal(r2.headers.location, '/login');

        const loginPage = await request(app).get('/login');
        const csrfToken = extractCsrf(loginPage.text);
        const cookies = loginPage.headers['set-cookie'];

        const r3 = await request(app)
            .post('/fill')
            .set('Cookie', cookies)
            .send({ _csrf: csrfToken, litres: 40 });
        assert.equal(r3.status, 302);
        assert.equal(r3.headers.location, '/login');

        const r4 = await request(app).get('/fill/success');
        assert.equal(r4.status, 302);
        assert.equal(r4.headers.location, '/login');
    });

    it('blocks attendant role with HTTP 403 Forbidden on forecourt routes (RBAC protection)', async () => {
        const app = setupMockApp();
        const agent = await loginAsAttendant(app);

        const r1 = await agent.get('/lookup');
        assert.equal(r1.status, 403);
        assert.match(r1.text, /Access Denied/);

        const r2 = await agent.get('/lookup/023');
        assert.equal(r2.status, 403);
        assert.match(r2.text, /Access Denied/);

        const homePage = await agent.get('/');
        const csrfToken = extractCsrf(homePage.text);

        const r3 = await agent.post('/fill').send({ _csrf: csrfToken, litres: 40 });
        assert.equal(r3.status, 403);
        assert.match(r3.text, /Access Denied/);

        const r4 = await agent.get('/fill/success');
        assert.equal(r4.status, 403);
        assert.match(r4.text, /Access Denied/);
    });

    it('renders forecourt numeric keypad on /lookup and handles keypad submission', async () => {
        const app = setupMockApp();
        const agent = await loginAsSupervisor(app);

        // Render keypad
        const res = await agent.get('/lookup');
        assert.equal(res.status, 200);
        assert.match(res.text, /Forecourt Sticker Lookup/);
        assert.match(res.text, /id="sticker-display"/);
        assert.match(res.text, /data-key="1"/);
        assert.match(res.text, /data-key="0"/);
        assert.match(res.text, /data-key="C"/);
        assert.match(res.text, /data-key="BACKSPACE"/);

        // Pre-filled from query parameter
        const prefillRes = await agent.get('/lookup?sticker=044');
        assert.equal(prefillRes.status, 200);
        assert.match(prefillRes.text, /value="044"/);

        // Empty submission validation
        const csrfToken = extractCsrf(res.text);
        const badSubmit = await agent.post('/lookup').send({ _csrf: csrfToken, stickerNumber: '' });
        assert.equal(badSubmit.status, 400);
        assert.match(badSubmit.text, /Please enter a sticker number/);

        // Non-numeric submission validation
        const badNonNumeric = await agent.post('/lookup').send({ _csrf: csrfToken, stickerNumber: 'ABC-!!' });
        assert.equal(badNonNumeric.status, 400);
        assert.match(badNonNumeric.text, /must be numeric digits only/);

        // Valid keypad submission redirects to /lookup/:stickerNumber
        const goodSubmit = await agent.post('/lookup').send({ _csrf: csrfToken, stickerNumber: '023' });
        assert.equal(goodSubmit.status, 302);
        assert.equal(goodSubmit.headers.location, '/lookup/023');
    });

    it('handles non-existent or inactive sticker with clear 404 message without crashing', async () => {
        const app = setupMockApp();
        const agent = await loginAsSupervisor(app);

        const res = await agent.get('/lookup/999');
        assert.equal(res.status, 404);
        assert.match(res.text, /Active sticker number 999 not found/);
        assert.match(res.text, /Forecourt Sticker Lookup/);
    });

    it('renders read-only card and fill form with zero odometer input and generic plate placeholder (D11, D22, D23)', async () => {
        const app = setupMockApp();
        const agent = await loginAsSupervisor(app);

        const res = await agent.get('/lookup/023');
        assert.equal(res.status, 200);

        // D11: Read-only vehicle & customer details
        assert.match(res.text, /KJA-892-XA/);
        assert.match(res.text, /#023/);
        assert.match(res.text, /Arewa Commercial Transit Ltd/);
        assert.match(res.text, /70 Litres/);
        assert.match(res.text, /Vehicle-Level/);

        // D22: Plate confirmation input (maxlength 3, placeholder generic hint, no challenge answer leak)
        assert.match(res.text, /id="plateConfirm"/);
        assert.match(res.text, /maxlength="3"/);
        assert.match(res.text, /placeholder="e\.g\. 2XA"/);
        assert.doesNotMatch(res.text, /placeholder="2XA"/);

        // Active prices & pumps
        assert.match(res.text, /AGO \(Diesel\)/);
        assert.match(res.text, /₦1,100 \/ Litre/);
        assert.match(res.text, /Sunday Pump Attendant/);

        // Inputmode decimal for mobile touch
        assert.match(res.text, /inputmode="decimal"/);

        // Server-owned automatic discount preview shown with zero applyVoucher toggle (ADR-006, DEV-4)
        assert.match(res.text, /Automatic Discount Available/);
        assert.match(res.text, /5 L Reward Voucher/);
        assert.doesNotMatch(res.text, /name="applyVoucher"/);

        // D23: Zero odometer capture anywhere on page
        assert.doesNotMatch(res.text, /odometer/i);
        assert.doesNotMatch(res.text, /mileage/i);
    });

    it('fails loudly when station metadata API is unavailable without fabricating fake pumps or attendants', async () => {
        const app = setupMockApp({
            customFetch: async (url) => {
                if (url.endsWith('/station/pumps')) {
                    return {
                        ok: false,
                        status: 503,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ error: 'Pump controller connection timed out' }),
                    };
                }
                return null;
            },
        });
        const agent = await loginAsSupervisor(app);

        const res = await agent.get('/lookup/023');
        assert.equal(res.status, 503);
        assert.match(res.text, /Forecourt pump service unavailable/);
        assert.doesNotMatch(res.text, /Standard Attendant/);
        assert.doesNotMatch(res.text, /Pump #4/);
    });

    it('preserves selected driver and omits applyVoucher toggle on form validation error (ADR-006)', async () => {
        const app = setupMockApp();
        const agent = await loginAsSupervisor(app);

        const formPage = await agent.get('/lookup/023');
        const csrfToken = extractCsrf(formPage.text);

        const reRenderRes = await agent.post('/fill').send({
            _csrf: csrfToken,
            lookupSessionId: mockCard.session.id,
            stickerNumber: '023',
            plateNumber: 'KJA-892-XA',
            plateConfirm: '2XA',
            product: 'AGO',
            litres: '-10', // invalid
            pumpNumber: '1',
            attendantId: '101',
            driverId: '72',
        });

        assert.equal(reRenderRes.status, 400);
        assert.match(reRenderRes.text, /Litres dispensed must be a valid number/);

        // No applyVoucher checkbox anywhere (ADR-006)
        assert.doesNotMatch(reRenderRes.text, /name="applyVoucher"/);

        // Driver #72 must still be selected
        assert.match(reRenderRes.text, /value="72"\s+selected/);
    });

    it('handles missing session card gracefully on /fill POST without crashing or throwing TypeError', async () => {
        const app = setupMockApp();
        const agent = await loginAsSupervisor(app);

        const homePage = await agent.get('/');
        const csrfToken = extractCsrf(homePage.text);

        // Direct POST without prior /lookup/:sticker (missing session card)
        const res = await agent.post('/fill').send({
            _csrf: csrfToken,
            lookupSessionId: 'expired-or-missing-id',
            stickerNumber: '023',
            plateNumber: 'KJA-892-XA',
            plateConfirm: '2XA',
            product: 'AGO',
            litres: '40',
            pumpNumber: '1',
            attendantId: '101',
        });

        assert.equal(res.status, 400);
        assert.match(res.text, /Lookup session expired or invalid/);
        assert.match(res.text, /Forecourt Sticker Lookup/);
    });

    it('executes full fill logging workflow, plate confirmation, and renders receipt with PRD 8.1 progress bar', async () => {
        const app = setupMockApp();
        const agent = await loginAsSupervisor(app);

        const formPage = await agent.get('/lookup/023');
        const csrfToken = extractCsrf(formPage.text);

        // Submit with plate mismatch -> 422
        const mismatchRes = await agent.post('/fill').send({
            _csrf: csrfToken,
            lookupSessionId: mockCard.session.id,
            stickerNumber: '023',
            plateNumber: 'KJA-892-XA',
            plateConfirm: 'WRONG',
            product: 'AGO',
            litres: '40',
            pumpNumber: '1',
            attendantId: '101',
        });
        assert.equal(mismatchRes.status, 422);
        assert.match(mismatchRes.text, /Plate confirmation mismatch/);

        // Submit valid fill with plate confirmation "2XA" (server automatically applies best discount per ADR-006)
        const successPost = await agent.post('/fill').send({
            _csrf: csrfToken,
            lookupSessionId: mockCard.session.id,
            stickerNumber: '023',
            plateNumber: 'KJA-892-XA',
            plateConfirm: '2XA',
            product: 'AGO',
            litres: '50',
            pumpNumber: '1',
            attendantId: '101',
            driverId: '71',
        });

        assert.equal(successPost.status, 302);
        assert.equal(successPost.headers.location, '/fill/success');

        // View Receipt
        const receiptPage = await agent.get('/fill/success');
        assert.equal(receiptPage.status, 200);
        assert.match(receiptPage.text, /Fuel Fill Recorded/);
        assert.match(receiptPage.text, /KJA-892-XA/);
        assert.match(receiptPage.text, /#023/);
        assert.match(receiptPage.text, /50\.00 Litres/);
        assert.match(receiptPage.text, /5 L Voucher Applied/);
        assert.match(receiptPage.text, /49,500\.00/); // Net amount (45 * 1100 = 49,500)
        assert.match(receiptPage.text, /Sunday Pump Attendant/);

        // Loyalty Progress Bar verification (PRD 8.1 schema)
        assert.match(receiptPage.text, /Loyalty Progress \(AGO\)/);
        assert.match(receiptPage.text, /450 \/ 500 L/);
        assert.match(receiptPage.text, /style="width: 90%;"/);
        assert.match(receiptPage.text, /MILESTONE REWARD VOUCHER ISSUED/);
        assert.match(receiptPage.text, /href="\/lookup"/);

        // Returning to /lookup now shows recent lookups
        const recentPage = await agent.get('/lookup');
        assert.equal(recentPage.status, 200);
        assert.match(recentPage.text, /Recent Lookups/);
        assert.match(recentPage.text, /#023/);
    });

    it('keeps the session cookie under the 4 KB browser limit after a lookup with verbose API payloads', async () => {
        // Shapes mirror the real API: pumps embed their tank, attendants carry phones and timestamps.
        const ts = new Date().toISOString();
        const bulkyPumps = [1, 2, 3, 4, 5, 6].map((n) => ({
            id: n, stationId: 1, pumpNumber: n, product: n % 2 ? 'AGO' : 'PMS', tankId: n, isActive: true, createdAt: ts, updatedAt: ts,
            tank: { id: n, stationId: 1, name: `Underground Tank ${n}`, product: n % 2 ? 'AGO' : 'PMS', capacityLitres: '33000.00', isActive: true, createdAt: ts, updatedAt: ts },
        }));
        const bulkyAttendants = [1, 2, 3, 4, 5, 6].map((n) => ({
            id: 200 + n, stationId: 1, fullName: `Attendant Number ${n}`, phone: `+23480555000${n}0`, isActive: true, createdAt: ts, updatedAt: ts,
        }));
        const app = setupMockApp({
            customFetch: async (url) => {
                if (url.endsWith('/station/pumps')) return json(bulkyPumps);
                if (url.endsWith('/station/attendants')) return json(bulkyAttendants);
                return null;
            },
        });
        const agent = await loginAsSupervisor(app);

        const res = await agent.get('/lookup/023');
        assert.equal(res.status, 200);
        const sessionCookie = (res.headers['set-cookie'] || []).find((c) => c.startsWith('fcpb_session='));
        assert.ok(sessionCookie, 'lookup should update the session cookie');
        const nameAndValue = sessionCookie.split(';')[0];
        // 3500 leaves room under the 4096-byte browser limit for the cookie attributes
        // and the separate fcpb_session.sig cookie's share of the Cookie header.
        assert.ok(nameAndValue.length < 3500, `fcpb_session is ${nameAndValue.length} bytes; browsers drop cookies over ~4096`);

        // The trimmed session data must still re-render the form after a validation error.
        const bad = await agent.post('/fill').send({
            _csrf: extractCsrf(res.text),
            lookupSessionId: mockCard.session.id,
            stickerNumber: '23',
            plateNumber: 'KJA-892-XA',
            plateConfirm: 'ZZZ',
            product: 'AGO',
            litres: 30,
            pumpNumber: 1,
            attendantId: 201,
        });
        assert.equal(bad.status, 422);
        assert.match(bad.text, /Plate confirmation mismatch/);
        assert.match(bad.text, /Pump #6 \(PMS\)/);
        assert.match(bad.text, /Attendant Number 6/);
        assert.match(bad.text, /Garba Driver \(\+2348077778888\)/);
        assert.match(bad.text, /Automatic Discount Available/);
        assert.doesNotMatch(bad.text, /name="applyVoucher"/);
        assert.match(bad.text, /Arewa Commercial Transit Ltd/);
    });

    function cardWithDrivers(count) {
        return {
            ...mockCard,
            drivers: Array.from({ length: count }, (_, i) => ({
                id: 900 + i, fullName: `Driver With A Long Name ${i + 1}`, phone: `+2348030000${String(i).padStart(3, '0')}`, isDefault: i === 0,
            })),
        };
    }

    function lookupReturning(card) {
        return async (url) => (url.includes('/lookup/023') ? json(card) : null);
    }

    it('fits a realistic large card (10 drivers + 5 long-named campaigns + 2 open vouchers) in the session cookie and still renders the form', async () => {
        const heavyCard = {
            ...cardWithDrivers(10),
            loyalty: {
                poolLevel: 'fleet',
                openVouchers: [
                    { id: 1, product: 'AGO', litresOff: 10 },
                    { id: 2, product: 'PMS', litresOff: 5 },
                ],
                activeCampaigns: Array.from({ length: 6 }, (_, i) => ({
                    id: 100 + i,
                    name: `Seasonal Highway Commercial Fleet Bonus Campaign Extended Title Number ${i + 1} Extra Text`,
                    rewardType: i % 2 === 0 ? 'naira_per_litre' : 'percent_off',
                    value: i % 2 === 0 ? '20.00' : '2.00',
                    product: 'both',
                })),
            },
        };
        const app = setupMockApp({ customFetch: lookupReturning(heavyCard) });
        const agent = await loginAsSupervisor(app);

        const res = await agent.get('/lookup/023');
        assert.equal(res.status, 200);
        assert.match(res.text, /Driver With A Long Name 10/);
        assert.match(res.text, /10 L Reward Voucher/);
        const sessionCookie = (res.headers['set-cookie'] || []).find((c) => c.startsWith('fcpb_session='));
        assert.ok(sessionCookie.split(';')[0].length < SESSION_COOKIE_BUDGET_BYTES);
    });

    it('renders dynamic voucher litre label on receipt for configurable v1.5 milestone vouchers', async () => {
        const app = setupMockApp({
            customFetch: async (url, init) => {
                if (url.includes('/purchases') && init?.method === 'POST') {
                    return json({
                        id: 555,
                        product: 'AGO',
                        litres: '100.00',
                        paidLitres: '90.00',
                        discountLitres: '10.00',
                        unitPrice: '1100.00',
                        grossAmount: '110000.00',
                        discountAmount: '11000.00',
                        discountType: 'voucher',
                        netAmount: '99000.00',
                        voucherRedeemed: { id: 902, litresOff: 10 },
                        progress: { AGO: { litres: 90, threshold: 500 } },
                    }, 201);
                }
                return null;
            },
        });
        const agent = await loginAsSupervisor(app);
        const form = await agent.get('/lookup/023');
        const postRes = await agent.post('/fill').send({
            _csrf: extractCsrf(form.text),
            lookupSessionId: mockCard.session.id,
            stickerNumber: '023',
            plateNumber: 'KJA-892-XA',
            plateConfirm: '2XA',
            product: 'AGO',
            litres: 100,
            pumpNumber: 1,
            attendantId: 201,
        });
        assert.equal(postRes.status, 302);
        const receipt = await agent.get(postRes.headers.location);
        assert.equal(receipt.status, 200);
        assert.match(receipt.text, /10 L Voucher Applied:/);
        assert.doesNotMatch(receipt.text, /5 L Voucher Applied:/);
    });

    it('fails visibly instead of silently dropping the session when a card is too large', async () => {
        const app = setupMockApp({ customFetch: lookupReturning(cardWithDrivers(200)) });
        const agent = await loginAsSupervisor(app);

        // Capture the logger's stderr line for this one request (warn goes to stderr).
        const written = [];
        const originalWrite = process.stderr.write;
        process.stderr.write = (chunk, ...rest) => {
            written.push(String(chunk));
            return originalWrite.call(process.stderr, chunk, ...rest);
        };
        let res;
        try {
            res = await agent.get('/lookup/023');
        } finally {
            process.stderr.write = originalWrite;
        }
        assert.equal(res.status, 500);
        assert.match(res.text, /too much data to keep in your login session/);
        const warning = written.map((l) => { try { return JSON.parse(l); } catch { return null; } })
            .find((e) => e && e.msg === 'lookup: card too large for the session cookie');
        assert.ok(warning, 'operators see the oversized card in the log');
        assert.equal(warning.stickerNumber, '023');
        assert.ok(warning.sessionBytes > 3800);
        assert.ok(!JSON.stringify(warning).includes('+2348030000'), 'no driver phones in the log');

        // The user is still logged in: the oversized card was never written to the cookie.
        const home = await agent.get('/');
        assert.equal(home.status, 200);
    });
});
