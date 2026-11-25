import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';

function extractCsrf(html) {
    return html.match(/name="_csrf" value="([^"]+)"/)?.[1];
}

describe('Multi-Step Fleet Onboarding Wizard Tests (Layer W3 Batch 2)', () => {
    const supervisorUser = {
        id: 10,
        fullName: 'Amina Supervisor',
        phone: '+2348011223344',
        role: 'supervisor',
        stationId: 1,
    };

    const attendantUser = {
        id: 20,
        fullName: 'Sunday Attendant',
        phone: '+2348099887766',
        role: 'attendant',
        stationId: 1,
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
                                accessToken: 'test-access-token-123',
                            },
                        }),
                    };
                }

                if (options.customFetch) {
                    const customRes = await options.customFetch(url, opts);
                    if (customRes) return customRes;
                }

                // Default mock handlers
                if (url.endsWith('/prospects/42')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            data: {
                                id: 42,
                                companyName: 'Kano Express Haulage',
                                contactName: 'Malam Garba',
                                phone: '+2348033334455',
                                fleetSize: 8,
                                products: ['AGO'],
                            },
                        }),
                    };
                }

                if (url.endsWith('/fleets') && opts.method === 'POST') {
                    const body = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            status: 'success',
                            data: {
                                fleet: {
                                    id: 101,
                                    companyName: body.companyName,
                                    ownerName: body.ownerName,
                                    ownerPhone: body.ownerPhone,
                                    ownerType: body.ownerType,
                                    operatingPattern: body.operatingPattern,
                                    status: 'pending',
                                },
                                otp: {
                                    phone: body.ownerPhone,
                                    code: '123456',
                                },
                            },
                        }),
                    };
                }

                if (url.includes('/fleets/101/otp/send')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            status: 'success',
                            data: {
                                phone: '+2348011112222',
                                code: '654321',
                            },
                        }),
                    };
                }

                if (url.includes('/fleets/101/otp/verify')) {
                    const body = JSON.parse(opts.body);
                    if (body.code === '123456' || body.code === '654321') {
                        return {
                            ok: true,
                            status: 200,
                            headers: new Headers({ 'content-type': 'application/json' }),
                            json: async () => ({
                                status: 'success',
                                message: 'Phone verified successfully',
                                data: { id: 101, phoneVerifiedAt: new Date().toISOString() },
                            }),
                        };
                    }
                    return {
                        ok: false,
                        status: 400,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ error: 'Invalid or expired OTP code' }),
                    };
                }

                if (url.includes('/fleets/101/consent')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            status: 'success',
                            message: 'NDPA consent recorded',
                            data: { id: 101, status: 'active', consentVersion: '1.0' },
                        }),
                    };
                }

                if (url.includes('/fleets/101/vehicles')) {
                    const body = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            status: 'success',
                            data: {
                                vehicleJson: {
                                    id: 202,
                                    fleetAccountId: 101,
                                    plateNumber: body.plateNumber,
                                    vehicleType: body.vehicleType,
                                    usageCategory: body.usageCategory,
                                    poolLevel: (body.usageCategory === 'road_transport' || body.usageCategory === 'haulage')
                                        ? 'vehicle'
                                        : 'fleet',
                                },
                            },
                        }),
                    };
                }

                if (url.includes('/fleets/101/drivers')) {
                    const body = JSON.parse(opts.body);
                    return {
                        ok: true,
                        status: 201,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            status: 'success',
                            data: {
                                id: 303,
                                fullName: body.fullName,
                                phone: body.phone,
                            },
                        }),
                    };
                }

                if (url.includes('/stickers/023/bind') || url.includes('/stickers/23/bind')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                stickerNumber: 23,
                                vehicleId: 202,
                                status: 'active',
                            },
                        }),
                    };
                }

                return { ok: false, status: 404, headers: new Headers(), json: async () => ({}) };
            },
        });

        return createApp({ apiClient: mockApiClient });
    }

    async function loginAs(app, phone = supervisorUser.phone) {
        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        const csrfToken = extractCsrf(loginPage.text);

        await agent
            .post('/login')
            .send({ _csrf: csrfToken, phone, password: 'SecretPassword' });

        return agent;
    }

    it('requires authentication and redirects unauthenticated users to /login', async () => {
        const app = setupMockApp();
        const res = await request(app).get('/fleets/new');
        assert.equal(res.status, 302);
        assert.equal(res.headers.location, '/login');
    });

    it('blocks attendant role with HTTP 403 Forbidden', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app, attendantUser.phone);
        const res = await agent.get('/fleets/new');
        assert.equal(res.status, 403);
        assert.match(res.text, /Access Denied/);
    });

    it('renders Step 1 with stepper and pre-fills prospect information when ?prospectId is provided', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app);

        const res = await agent.get('/fleets/new?prospectId=42');
        assert.equal(res.status, 200);
        assert.match(res.text, /Step 1: Fleet Account & Profile/);
        assert.match(res.text, /Kano Express Haulage/);
        assert.match(res.text, /Malam Garba/);
        assert.match(res.text, /\+2348033334455/);
        assert.match(res.text, /class="stepper-step is-active"/);
    });

    it('C0 opens Step 1 blank with a visible note when the prospect prefill call fails', async () => {
        const app = setupMockApp({
            customFetch: async (url) => {
                if (url.endsWith('/prospects/42')) {
                    return {
                        ok: false,
                        status: 500,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ success: false, message: 'Internal server error' }),
                    };
                }
                return null;
            },
        });
        const agent = await loginAs(app);

        const res = await agent.get('/fleets/new?prospectId=42');
        assert.equal(res.status, 200, 'the wizard still opens');
        assert.match(res.text, /Could not load the prospect details\. Please enter them below\./);
        assert.doesNotMatch(res.text, /Kano Express Haulage/);
    });

    it('validates required fields in Step 1 and preserves form inputs on error', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app);

        const step1Page = await agent.get('/fleets/new');
        const csrfToken = extractCsrf(step1Page.text);

        const res = await agent
            .post('/fleets/new/step-1')
            .send({
                _csrf: csrfToken,
                companyName: '',
                ownerName: 'Musa',
                ownerPhone: '+2348012345678',
            });

        assert.equal(res.status, 400);
        assert.match(res.text, /Fleet or company name is required/);
        assert.match(res.text, /value="Musa"/);

        // Submitting with empty fuel products
        const noProductRes = await agent
            .post('/fleets/new/step-1')
            .send({
                _csrf: csrfToken,
                companyName: 'Acme Logistics',
                ownerName: 'Musa',
                ownerPhone: '+2348012345678',
                ownerType: 'company',
                operatingPattern: 'daily',
                productsUsed: [],
            });

        assert.equal(noProductRes.status, 400);
        assert.match(noProductRes.text, /At least one fuel product \(PMS or AGO\) must be selected/);
    });

    it('handles Step 1 API rejection (e.g. 409 duplicate phone) without crashing', async () => {
        const app = setupMockApp({
            customFetch: async (url) => {
                if (url.endsWith('/fleets')) {
                    return {
                        ok: false,
                        status: 409,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ error: 'Owner phone already registered to another fleet' }),
                    };
                }
                return null;
            },
        });

        const agent = await loginAs(app);
        const step1Page = await agent.get('/fleets/new');
        const csrfToken = extractCsrf(step1Page.text);

        const res = await agent
            .post('/fleets/new/step-1')
            .send({
                _csrf: csrfToken,
                companyName: 'Duplicate Motors',
                ownerName: 'Danladi',
                ownerPhone: '+2348011119999',
                ownerType: 'company',
                operatingPattern: 'daily',
                productsUsed: ['PMS', 'AGO'],
            });

        assert.equal(res.status, 409);
        assert.match(res.text, /Owner phone already registered to another fleet/);
    });

    it('executes full end-to-end 5-step onboarding wizard successfully', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app);

        // ----------------------------------------------------
        // Step 1: Submit Company Information
        // ----------------------------------------------------
        const step1Page = await agent.get('/fleets/new');
        let csrfToken = extractCsrf(step1Page.text);

        const step1Res = await agent
            .post('/fleets/new/step-1')
            .send({
                _csrf: csrfToken,
                companyName: 'Sahara Logistics Ltd',
                ownerName: 'Alhaji Bello',
                ownerPhone: '+2348012345678',
                ownerType: 'company',
                operatingPattern: 'haulage_trips',
                vehicleCountDeclared: 5,
                productsUsed: ['PMS', 'AGO'],
            });

        assert.equal(step1Res.status, 302);
        assert.equal(step1Res.headers.location, '/fleets/new/step-2');

        // ----------------------------------------------------
        // Step 2: View and verify OTP
        // ----------------------------------------------------
        const step2Page = await agent.get('/fleets/new/step-2');
        assert.equal(step2Page.status, 200);
        assert.match(step2Page.text, /Step 2: Owner Phone Verification/);
        assert.match(step2Page.text, /\+2348012345678/);
        assert.match(step2Page.text, /123456/); // Dev code displayed

        // Test invalid OTP rejection
        csrfToken = extractCsrf(step2Page.text);
        const badOtpRes = await agent
            .post('/fleets/new/step-2')
            .send({ _csrf: csrfToken, code: '999999' });

        assert.equal(badOtpRes.status, 400);
        assert.match(badOtpRes.text, /Invalid or expired OTP code/);

        // Test resend OTP (PRG pattern)
        const resendRes = await agent
            .post('/fleets/new/step-2/resend')
            .send({ _csrf: csrfToken });
        assert.equal(resendRes.status, 302);
        assert.equal(resendRes.headers.location, '/fleets/new/step-2');

        const step2ResendPage = await agent.get('/fleets/new/step-2');
        assert.equal(step2ResendPage.status, 200);
        assert.match(step2ResendPage.text, /A new 6-digit verification code has been sent/);
        assert.match(step2ResendPage.text, /654321/); // New dev code

        // Submit valid OTP
        csrfToken = extractCsrf(step2ResendPage.text);
        const goodOtpRes = await agent
            .post('/fleets/new/step-2')
            .send({ _csrf: csrfToken, code: '654321' });

        assert.equal(goodOtpRes.status, 302);
        assert.equal(goodOtpRes.headers.location, '/fleets/new/step-3');

        // ----------------------------------------------------
        // Step 3: NDPA 2023 Statutory Consent
        // ----------------------------------------------------
        const step3Page = await agent.get('/fleets/new/step-3');
        assert.equal(step3Page.status, 200);
        assert.match(step3Page.text, /NIGERIA DATA PROTECTION ACT \(NDPA\) 2023/);

        // Test unconfirmed consent rejection
        csrfToken = extractCsrf(step3Page.text);
        const noConsentRes = await agent
            .post('/fleets/new/step-3')
            .send({ _csrf: csrfToken });

        assert.equal(noConsentRes.status, 400);
        assert.match(noConsentRes.text, /NDPA statutory privacy consent must be confirmed/);

        // Confirm consent
        const consentRes = await agent
            .post('/fleets/new/step-3')
            .send({ _csrf: csrfToken, consentGiven: 'yes' });

        assert.equal(consentRes.status, 302);
        assert.equal(consentRes.headers.location, '/fleets/new/step-4');

        // ----------------------------------------------------
        // Step 4: First Vehicle Registration & Tank Capacity
        // ----------------------------------------------------
        const step4Page = await agent.get('/fleets/new/step-4');
        assert.equal(step4Page.status, 200);
        assert.match(step4Page.text, /Step 4: Register First Vehicle/);
        assert.match(step4Page.text, /Company Fleet Pooling Rule/);

        csrfToken = extractCsrf(step4Page.text);

        // PRD v1.5 D27: tank capacity is optional for trucks & tankers, but invalid range (> 60000) is rejected
        const badCapacityRes = await agent
            .post('/fleets/new/step-4')
            .send({
                _csrf: csrfToken,
                plateNumber: 'KJA-101-XA',
                vehicleType: 'truck',
                usageCategory: 'haulage',
                defaultProduct: 'AGO',
                tankCapacityLitres: '70000',
            });

        assert.equal(badCapacityRes.status, 400);
        assert.match(badCapacityRes.text, /between 1 and 60,000 L/);

        // Truck saved WITHOUT tank capacity succeeds (PRD v1.5 D27 / F2-AC6)
        const truckNoCapRes = await agent
            .post('/fleets/new/step-4')
            .send({
                _csrf: csrfToken,
                plateNumber: 'KJA-101-XA',
                vehicleType: 'truck',
                usageCategory: 'haulage',
                defaultProduct: 'AGO',
                tankCapacityLitres: '',
                make: 'Mack Titan',
                colour: 'Blue',
            });

        assert.equal(truckNoCapRes.status, 302);
        assert.equal(truckNoCapRes.headers.location, '/fleets/new/step-5');

        // Test Back to Step 4 retains previously entered vehicle form data
        const backToStep4 = await agent.get('/fleets/new/step-4');
        assert.equal(backToStep4.status, 200);
        assert.match(backToStep4.text, /value="KJA-101-XA"/);
        assert.match(backToStep4.text, /value="Mack Titan"/);

        // ----------------------------------------------------
        // Step 5: Assign Driver & Bind Sticker
        // ----------------------------------------------------
        const step5Page = await agent.get('/fleets/new/step-5');
        assert.equal(step5Page.status, 200);
        assert.match(step5Page.text, /Step 5: Driver & Sticker Binding/);
        assert.match(step5Page.text, /KJA-101-XA/);
        assert.match(step5Page.text, /Vehicle-Level/); // Evaluated pool level

        csrfToken = extractCsrf(step5Page.text);

        // Missing sticker number validation
        const missingStickerRes = await agent
            .post('/fleets/new/step-5')
            .send({
                _csrf: csrfToken,
                driverName: 'Sani Abba',
                driverPhone: '+2348099998888',
                stickerNumber: '',
            });

        assert.equal(missingStickerRes.status, 400);
        assert.match(missingStickerRes.text, /Physical sticker number is required/);

        // Submit driver and bind sticker #023
        const bindRes = await agent
            .post('/fleets/new/step-5')
            .send({
                _csrf: csrfToken,
                driverName: 'Sani Abba',
                driverPhone: '+2348099998888',
                stickerNumber: '023',
            });

        assert.equal(bindRes.status, 302);
        assert.equal(bindRes.headers.location, '/fleets/new/success');

        // ----------------------------------------------------
        // Success Screen
        // ----------------------------------------------------
        const successPage = await agent.get('/fleets/new/success');
        assert.equal(successPage.status, 200);
        assert.match(successPage.text, /Fleet Onboarded Successfully/);
        assert.match(successPage.text, /Sahara Logistics Ltd/);
        assert.match(successPage.text, /KJA-101-XA/);
        assert.match(successPage.text, /#023/);
        assert.match(successPage.text, /Vehicle-Level Pooling/);
        assert.match(successPage.text, /Sani Abba/);
        assert.match(successPage.text, /href="\/lookup\?sticker=023"/);
    });

    it('enforces session step guards and prevents skipping steps', async () => {
        const app = setupMockApp();
        const agent = await loginAs(app);

        // Direct access to Step 2 without session redirects to /fleets/new
        const step2Res = await agent.get('/fleets/new/step-2');
        assert.equal(step2Res.status, 302);
        assert.equal(step2Res.headers.location, '/fleets/new');

        // Direct access to Step 3 redirects to /fleets/new
        const step3Res = await agent.get('/fleets/new/step-3');
        assert.equal(step3Res.status, 302);
        assert.equal(step3Res.headers.location, '/fleets/new');

        // Direct access to Step 4 redirects to /fleets/new
        const step4Res = await agent.get('/fleets/new/step-4');
        assert.equal(step4Res.status, 302);
        assert.equal(step4Res.headers.location, '/fleets/new');

        // Direct access to Step 5 redirects to /fleets/new
        const step5Res = await agent.get('/fleets/new/step-5');
        assert.equal(step5Res.status, 302);
        assert.equal(step5Res.headers.location, '/fleets/new');

        // Direct access to Success redirects to /fleets/new
        const successRes = await agent.get('/fleets/new/success');
        assert.equal(successRes.status, 302);
        assert.equal(successRes.headers.location, '/fleets/new');
    });

    it('handles sticker binding failure gracefully in Step 5', async () => {
        const app = setupMockApp({
            customFetch: async (url) => {
                if (url.includes('/stickers/999/bind')) {
                    return {
                        ok: false,
                        status: 409,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({ error: 'Sticker 999 is already bound to another vehicle' }),
                    };
                }
                return null;
            },
        });

        const agent = await loginAs(app);

        // Rapidly advance through Steps 1 to 4
        const s1 = await agent.get('/fleets/new');
        await agent.post('/fleets/new/step-1').send({
            _csrf: extractCsrf(s1.text),
            companyName: 'Rapid Transit',
            ownerName: 'Chidi',
            ownerPhone: '+2348077776666',
            ownerType: 'individual',
            operatingPattern: 'daily',
            productsUsed: ['PMS', 'AGO'],
        });

        const s2 = await agent.get('/fleets/new/step-2');
        await agent.post('/fleets/new/step-2').send({ _csrf: extractCsrf(s2.text), code: '123456' });

        const s3 = await agent.get('/fleets/new/step-3');
        await agent.post('/fleets/new/step-3').send({ _csrf: extractCsrf(s3.text), consentGiven: 'yes' });

        const s4 = await agent.get('/fleets/new/step-4');
        await agent.post('/fleets/new/step-4').send({
            _csrf: extractCsrf(s4.text),
            plateNumber: 'ABJ-333-XY',
            vehicleType: 'car',
            usageCategory: 'road_transport',
            defaultProduct: 'PMS',
        });

        // Step 5: Try binding already-bound sticker 999
        const s5 = await agent.get('/fleets/new/step-5');
        const failRes = await agent.post('/fleets/new/step-5').send({
            _csrf: extractCsrf(s5.text),
            driverName: 'Emeka',
            driverPhone: '+2348055554444',
            stickerNumber: '999',
        });

        assert.equal(failRes.status, 409);
        assert.match(failRes.text, /Sticker 999 is already bound to another vehicle/);
    });
});
