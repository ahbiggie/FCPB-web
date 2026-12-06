import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { ApiClient, ApiError } from '../../src/services/apiClient.js';
import { createApp } from '../../src/app.js';
import {
    setWebAuthClock,
    resetWebAuthClock,
    SUPERADMIN_IDLE_TIMEOUT_MS,
    SUPERADMIN_ABSOLUTE_TIMEOUT_MS,
} from '../../src/middleware/auth.js';
import {
    safePlatformReturnTo,
    handlePlatformApiError,
    formatLagosDateTime,
    formatDecimal,
    formatInt,
} from '../../src/utils/platformHelpers.js';
import { sanitize as sanitizeLog } from '../../src/utils/logger.js';

function extractCsrf(html) {
    const match = html.match(/name="_csrf"\s+value="([^"]+)"/);
    return match ? match[1] : '';
}

function createTestHarness({ onRequest = null } = {}) {
    const recorded = [];
    const fetchMock = async (url, init = {}) => {
        const parsed = new URL(url);
        const body = init.body ? JSON.parse(init.body) : null;
        recorded.push({
            method: init.method || 'GET',
            pathname: parsed.pathname,
            search: parsed.search,
            body,
            headers: init.headers || {},
        });

        if (onRequest) {
            const custom = await onRequest({
                method: init.method || 'GET',
                pathname: parsed.pathname,
                search: parsed.search,
                body,
                headers: init.headers || {},
            });
            if (custom) {
                const ct = custom.contentType || 'application/json';
                const headersMap = new Map([['content-type', ct], ...(custom.headers || [])]);
                return {
                    ok: custom.status >= 200 && custom.status < 300,
                    status: custom.status,
                    headers: headersMap,
                    json: async () => custom.body,
                    text: async () => (typeof custom.body === 'string' ? custom.body : JSON.stringify(custom.body)),
                };
            }
        }

        return {
            ok: true,
            status: 200,
            headers: new Map([['content-type', 'application/json']]),
            json: async () => ({ success: true, data: {} }),
            text: async () => JSON.stringify({ success: true, data: {} }),
        };
    };

    const apiClient = new ApiClient({ baseUrl: 'http://api.local/api/v1', fetch: fetchMock });
    const app = createApp({ apiClient, stationContextCacheTtlMs: 0 });
    return { app, apiClient, recorded };
}

describe('Phase S6 Batch W1: Super Admin OTP login, forced password change, D30 timeouts, re-auth, and ApiClient', () => {
    afterEach(() => {
        resetWebAuthClock();
    });

    it('completes 2-step SMS OTP login for superadmin, validates OTP form errors, and renders zero <script> tags', async () => {
        const saUser = { id: 99, fullName: 'Platform Owner', phone: '+2348099990001', role: 'superadmin', stationId: null };
        const { app, recorded } = createTestHarness({
            onRequest: ({ pathname, body }) => {
                if (pathname.endsWith('/auth/login')) {
                    return {
                        status: 200,
                        body: {
                            success: true,
                            data: {
                                status: 'otp_required',
                                otpRequired: true,
                                challengeToken: 'chal-tok-1',
                                maskedPhone: '***0001',
                            },
                        },
                    };
                }
                if (pathname.endsWith('/auth/superadmin/verify-otp')) {
                    if (body.otp === '654321') {
                        return {
                            status: 200,
                            body: {
                                success: true,
                                data: { user: saUser, accessToken: 'sa-jwt-1', mustChangePassword: false },
                            },
                        };
                    }
                    return { status: 401, body: { success: false, message: 'Invalid verification code' } };
                }
                return null;
            },
        });

        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        assert.equal(loginPage.status, 200);
        const csrf1 = extractCsrf(loginPage.text);

        // Step 1: password -> redirects to /login/otp
        const step1 = await agent
            .post('/login')
            .type('form')
            .send({ _csrf: csrf1, phone: '08099990001', password: 'OwnerPassword123!' });
        assert.equal(step1.status, 302);
        assert.equal(step1.headers.location, '/login/otp');

        // Step 2: GET /login/otp renders masked phone, Cache-Control: no-store, and ZERO <script> tags
        const otpPage = await agent.get('/login/otp');
        assert.equal(otpPage.status, 200);
        assert.ok(otpPage.headers['cache-control']?.includes('no-store'), '/login/otp must set Cache-Control: no-store');
        assert.ok(otpPage.text.includes('***0001'));
        assert.ok(!/<script\b/i.test(otpPage.text), 'OTP page must not contain any <script> tag');
        const csrf2 = extractCsrf(otpPage.text);

        // Malformed OTP -> 400 validation error on form
        const badFormat = await agent
            .post('/login/otp')
            .type('form')
            .send({ _csrf: csrf2, otp: 'abc' });
        assert.equal(badFormat.status, 400);
        assert.ok(badFormat.text.includes('6-digit'));

        // Wrong OTP -> 401 message rendered
        const wrongOtp = await agent
            .post('/login/otp')
            .type('form')
            .send({ _csrf: csrf2, otp: '111111' });
        assert.equal(wrongOtp.status, 401);
        assert.ok(wrongOtp.text.includes('Invalid verification code'));

        // Valid OTP -> sends `otp` field (OpenAPI v1.6 contract) and redirects to /platform
        const okOtp = await agent
            .post('/login/otp')
            .type('form')
            .send({ _csrf: csrf2, otp: '654321' });
        assert.equal(okOtp.status, 302);
        assert.equal(okOtp.headers.location, '/platform');

        const verifyCall = recorded.find((r) => r.pathname.endsWith('/auth/superadmin/verify-otp') && r.body?.otp === '654321');
        assert.ok(verifyCall);
        assert.equal(verifyCall.body.challengeToken, 'chal-tok-1');
        assert.equal(verifyCall.body.otp, '654321');
    });

    it('enforces forced temporary password change and clears session after update', async () => {
        const tempUser = {
            id: 5,
            fullName: 'Reset Supervisor',
            phone: '+2348088880001',
            role: 'supervisor',
            stationId: 1,
            mustChangePassword: true,
        };
        const { app, recorded } = createTestHarness({
            onRequest: ({ pathname }) => {
                if (pathname.endsWith('/auth/login')) {
                    return {
                        status: 200,
                        body: {
                            success: true,
                            data: { user: tempUser, accessToken: 'temp-jwt', mustChangePassword: true },
                        },
                    };
                }
                if (pathname.endsWith('/auth/change-password')) {
                    return {
                        status: 200,
                        body: { success: true, message: 'Password updated successfully', data: { user: { ...tempUser, mustChangePassword: false } } },
                    };
                }
                return null;
            },
        });

        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        const loginRes = await agent
            .post('/login')
            .type('form')
            .send({ _csrf: extractCsrf(loginPage.text), phone: '08088880001', password: 'TempPassword123' });
        assert.equal(loginRes.status, 302);
        assert.equal(loginRes.headers.location, '/change-password');

        // Accessing another page while mustChangePassword=true redirects to /change-password
        const blocked = await agent.get('/').set('Accept', 'text/html');
        assert.equal(blocked.status, 302);
        assert.equal(blocked.headers.location, '/change-password');

        const cpPage = await agent.get('/change-password');
        assert.equal(cpPage.status, 200);
        assert.ok(cpPage.headers['cache-control']?.includes('no-store'), '/change-password must set Cache-Control: no-store');
        assert.ok(!/<script\b/i.test(cpPage.text), 'change-password page must not contain any <script> tag');
        const cpCsrf = extractCsrf(cpPage.text);

        // Mismatched confirmPassword -> 400
        const mismatch = await agent
            .post('/change-password')
            .type('form')
            .send({ _csrf: cpCsrf, currentPassword: 'TempPassword123', newPassword: 'NewPassword99!', confirmPassword: 'DifferentPassword!' });
        assert.equal(mismatch.status, 400);
        assert.ok(mismatch.text.includes('do not match'));

        // Valid change -> calls /auth/change-password AND /auth/logout and redirects to /login with success flash
        const okChange = await agent
            .post('/change-password')
            .type('form')
            .send({ _csrf: cpCsrf, currentPassword: 'TempPassword123', newPassword: 'NewPassword99!', confirmPassword: 'NewPassword99!' });
        assert.equal(okChange.status, 302);
        assert.equal(okChange.headers.location, '/login');
        assert.ok(recorded.some((r) => r.pathname.endsWith('/auth/change-password')));
        assert.ok(recorded.some((r) => r.pathname.endsWith('/auth/logout')), 'must revoke API sid after password change');

        const afterLogin = await agent.get('/login');
        assert.ok(afterLogin.text.includes('Password updated successfully'));
    });

    it('enforces D30 15m idle and 8h absolute timeouts, D31 re-auth page, role 403 for non-superadmin, and zero <script>', async () => {
        let nowMs = Date.parse('2026-12-04T10:00:00.000Z');
        setWebAuthClock(() => nowMs);

        const saUser = { id: 99, fullName: 'Platform Owner', phone: '+2348099990001', role: 'superadmin', stationId: null };
        const adminUser = { id: 2, fullName: 'Company Admin', phone: '+2348011110002', role: 'admin', stationId: null };

        const { app } = createTestHarness({
            onRequest: ({ pathname, body }) => {
                if (pathname.endsWith('/auth/login')) {
                    if (body.phone === '08011110002') {
                        return { status: 200, body: { success: true, data: { user: adminUser, accessToken: 'admin-jwt' } } };
                    }
                    return {
                        status: 200,
                        body: { success: true, data: { status: 'otp_required', otpRequired: true, challengeToken: 'c2', maskedPhone: '***0001' } },
                    };
                }
                if (pathname.endsWith('/auth/superadmin/verify-otp')) {
                    return { status: 200, body: { success: true, data: { user: saUser, accessToken: 'sa-jwt-2' } } };
                }
                if (pathname.endsWith('/platform/reauth')) {
                    if (body.password === 'OwnerPassword123!') {
                        return { status: 200, body: { success: true, data: { reauthValidUntil: '2026-12-04T10:05:00.000Z' } } };
                    }
                    return { status: 401, body: { success: false, message: 'Invalid password' } };
                }
                return null;
            },
        });

        // 1. Admin gets 403 on /platform/reauth
        const adminAgent = request.agent(app);
        const aLogin = await adminAgent.get('/login');
        await adminAgent.post('/login').type('form').send({ _csrf: extractCsrf(aLogin.text), phone: '08011110002', password: 'AdminPassword1!' });
        const adminDenied = await adminAgent.get('/platform/reauth').set('Accept', 'text/html');
        assert.equal(adminDenied.status, 403);

        // 2. Super Admin logs in via OTP and visits /platform/reauth
        const saAgent = request.agent(app);
        const sLogin = await saAgent.get('/login');
        await saAgent.post('/login').type('form').send({ _csrf: extractCsrf(sLogin.text), phone: '08099990001', password: 'OwnerPassword123!' });
        const sOtp = await saAgent.get('/login/otp');
        await saAgent.post('/login/otp').type('form').send({ _csrf: extractCsrf(sOtp.text), otp: '123456' });

        // Open-redirect guard on returnTo
        const reauthPage = await saAgent.get('/platform/reauth?returnTo=//evil.com/phish').set('Accept', 'text/html');
        assert.equal(reauthPage.status, 200);
        assert.ok(reauthPage.text.includes('platform-header'), 'Platform pages must use distinct platform-header');
        assert.ok(reauthPage.text.includes('Platform'), 'Platform header must display Platform label');
        assert.ok(!/<script\b/i.test(reauthPage.text), '/platform/reauth must contain zero <script> tags');
        assert.ok(!reauthPage.text.includes('evil.com'), 'Open redirect must be neutralized to /platform');

        const rCsrf = extractCsrf(reauthPage.text);
        const emptyPw = await saAgent.post('/platform/reauth').type('form').send({ _csrf: rCsrf, password: '', returnTo: '/platform/users' });
        assert.equal(emptyPw.status, 400);

        const wrongPw = await saAgent.post('/platform/reauth').type('form').send({ _csrf: rCsrf, password: 'wrong', returnTo: '/platform/users' });
        assert.equal(wrongPw.status, 401);
        assert.ok(wrongPw.text.includes('Invalid password'));

        const okReauth = await saAgent.post('/platform/reauth').type('form').send({ _csrf: rCsrf, password: 'OwnerPassword123!', returnTo: '/platform/users' });
        assert.equal(okReauth.status, 302);
        assert.equal(okReauth.headers.location, '/platform/users');

        // 3. Advance clock past 15m idle -> expires to /login
        nowMs += SUPERADMIN_IDLE_TIMEOUT_MS + 1000;
        const idleExpired = await saAgent.get('/platform/reauth').set('Accept', 'text/html');
        assert.equal(idleExpired.status, 302);
        assert.equal(idleExpired.headers.location, '/login');

        // 4. Fresh login + periodic activity exceeding 8h absolute ceiling -> expires to /login
        const sLogin2 = await saAgent.get('/login');
        await saAgent.post('/login').type('form').send({ _csrf: extractCsrf(sLogin2.text), phone: '08099990001', password: 'OwnerPassword123!' });
        const sOtp2 = await saAgent.get('/login/otp');
        await saAgent.post('/login/otp').type('form').send({ _csrf: extractCsrf(sOtp2.text), otp: '123456' });

        // Keep touching every 10 minutes up to 7h50m (470m < 8h), then exact 8h (480m) expires
        for (let step = 0; step < 47; step += 1) {
            nowMs += 10 * 60 * 1000;
            const ping = await saAgent.get('/platform/reauth').set('Accept', 'text/html');
            assert.equal(ping.status, 200);
        }
        nowMs += 10 * 60 * 1000; // exact 8h boundary (>= SUPERADMIN_ABSOLUTE_TIMEOUT_MS)
        assert.ok(SUPERADMIN_ABSOLUTE_TIMEOUT_MS === 8 * 60 * 60 * 1000);
        const absExpired = await saAgent.get('/platform/reauth').set('Accept', 'text/html');
        assert.equal(absExpired.status, 302);
        assert.equal(absExpired.headers.location, '/login');
    });

    it('ApiClient.platform sends X-Platform-View: readonly on getStationView and Accept: text/csv on exportAuditCsv', async () => {
        const { apiClient, recorded } = createTestHarness({
            onRequest: ({ pathname }) => {
                if (pathname.endsWith('/platform/security/audit/export')) {
                    return {
                        status: 200,
                        contentType: 'text/csv; charset=utf-8',
                        headers: [['x-export-row-count', '5']],
                        body: 'id,action\r\n1,STAFF_LOGIN\r\n',
                    };
                }
                return null;
            },
        });

        await apiClient.platform.getStationView('tok', 7, { date: '2026-12-04' });
        const csvMeta = await apiClient.platform.exportAuditCsv('tok', { action: 'STAFF_LOGIN' });

        assert.equal(recorded[0].pathname, '/api/v1/platform/stations/7/view');
        assert.equal(recorded[0].headers['X-Platform-View'], 'readonly');
        assert.equal(recorded[1].pathname, '/api/v1/platform/security/audit/export');
        assert.equal(recorded[1].headers.Accept, 'text/csv');
        assert.ok(csvMeta.data.includes('STAFF_LOGIN'));
    });

    it('covers Round 1 hardening: 423 lockouts, manager/supervisor 403, JSON timeout/password gates, array phone 400, returnTo restriction, and platformHelpers', async () => {
        // 1. Unit tests for platformHelpers formatters & safePlatformReturnTo
        assert.equal(formatDecimal(null), '-');
        assert.equal(formatDecimal(undefined), '-');
        assert.equal(formatDecimal(''), '-');
        assert.equal(formatDecimal(0), '0.00');
        assert.equal(formatInt(null), '-');
        assert.equal(formatInt(undefined), '-');
        assert.equal(formatInt(''), '-');
        assert.equal(formatInt(0), '0');
        assert.equal(formatLagosDateTime(null), '-');
        assert.equal(formatLagosDateTime('2026-12-04T13:00:00.000Z'), '2026-12-04 14:00 WAT');

        assert.equal(safePlatformReturnTo('/platform/users?page=2'), '/platform/users?page=2');
        assert.equal(safePlatformReturnTo('/platform/reauth'), '/platform');
        assert.equal(safePlatformReturnTo('/lookup'), '/platform');
        assert.equal(safePlatformReturnTo('//evil.com'), '/platform');

        // 2. Unit tests for handlePlatformApiError across all branches
        const mockRes = () => {
            const out = { redirectedTo: null };
            out.redirect = (dest) => { out.redirectedTo = dest; };
            return out;
        };

        const r1 = mockRes();
        const req1 = { session: { encryptedToken: 'x', user: { id: 1 } }, id: 'r1', path: '/platform/users' };
        assert.equal(handlePlatformApiError(new ApiError('Reauth', 401, null, { code: 'REAUTH_REQUIRED' }), req1, r1, '/platform/users').handled, true);
        assert.equal(r1.redirectedTo, '/platform/reauth?returnTo=%2Fplatform%2Fusers');

        const r2 = mockRes();
        const req2 = { session: { encryptedToken: 'x', user: { id: 1 } }, id: 'r2', path: '/platform/users' };
        assert.equal(handlePlatformApiError(new ApiError('Expired', 401), req2, r2).handled, true);
        assert.equal(r2.redirectedTo, '/login');
        assert.equal(req2.session.encryptedToken, undefined);

        const r3 = mockRes();
        const req3 = { session: { encryptedToken: 'x', user: { id: 1 } }, id: 'r3', path: '/platform/reauth' };
        assert.equal(handlePlatformApiError(new ApiError('Locked out', 423), req3, r3).handled, true);
        assert.equal(r3.redirectedTo, '/login');
        assert.equal(req3.session.encryptedToken, undefined);
        assert.ok(req3.session.loginError.includes('Locked out'));

        const r4 = mockRes();
        const req4 = { session: { user: { id: 1 } }, id: 'r4', path: '/platform/users' };
        assert.equal(handlePlatformApiError(new ApiError('Change pw', 403, null, { code: 'PASSWORD_CHANGE_REQUIRED' }), req4, r4).handled, true);
        assert.equal(r4.redirectedTo, '/change-password');

        const r5 = mockRes();
        const out5 = handlePlatformApiError(new ApiError('Boom', 503), { session: {}, id: 'r5', path: '/platform/health' }, r5);
        assert.equal(out5.handled, false);
        assert.equal(out5.statusCode, 503);

        const r6 = mockRes();
        const out6 = handlePlatformApiError(new TypeError('unexpected'), { session: {}, id: 'r6', path: '/platform/health' }, r6);
        assert.equal(out6.handled, false);
        assert.equal(out6.statusCode, 500);

        // 3. Integration: manager & supervisor get 403 on /platform/reauth; array phone returns 400; 423 lockouts wipe sessions;
        //    superadmin GET / redirects to /platform; JSON requests get 401 timeout & 403 PASSWORD_CHANGE_REQUIRED
        let nowMs = Date.parse('2026-12-04T12:00:00.000Z');
        setWebAuthClock(() => nowMs);

        const saUser = { id: 99, fullName: 'Owner', phone: '+2348099990001', role: 'superadmin', stationId: null };
        const managerUser = { id: 3, fullName: 'Mgr', phone: '+2348022220001', role: 'manager', stationId: 1 };
        const supUser = { id: 4, fullName: 'Sup', phone: '+2348033330001', role: 'supervisor', stationId: 1 };
        const supForcedUser = { id: 5, fullName: 'Sup Forced', phone: '+2348033330002', role: 'supervisor', stationId: 1, mustChangePassword: true };

        const { app } = createTestHarness({
            onRequest: ({ pathname, body }) => {
                if (pathname.endsWith('/auth/login')) {
                    if (body.phone === '08022220001') return { status: 200, body: { success: true, data: { user: managerUser, accessToken: 'm-jwt' } } };
                    if (body.phone === '08033330001') return { status: 200, body: { success: true, data: { user: supUser, accessToken: 's-jwt' } } };
                    if (body.phone === '08033330002') return { status: 200, body: { success: true, data: { user: supForcedUser, accessToken: 'sf-jwt', mustChangePassword: true } } };
                    return { status: 200, body: { success: true, data: { status: 'otp_required', otpRequired: true, challengeToken: 'c-lock', maskedPhone: '***0001' } } };
                }
                if (pathname.endsWith('/auth/superadmin/verify-otp')) {
                    if (body.otp === '999999') return { status: 423, body: { success: false, message: 'OTP locked for 15 minutes' } };
                    return { status: 200, body: { success: true, data: { user: saUser, accessToken: 'sa-jwt-lock' } } };
                }
                if (pathname.endsWith('/platform/reauth')) {
                    return { status: 423, body: { success: false, message: 'Account locked and session revoked' } };
                }
                return null;
            },
        });

        // Array phone payload on POST /login -> 400 (never 500)
        const anon = request.agent(app);
        const lg = await anon.get('/login');
        const arrPhone = await anon.post('/login').type('form').send(`_csrf=${encodeURIComponent(extractCsrf(lg.text))}&phone[]=0801&phone[]=0802&password=abc`);
        assert.equal(arrPhone.status, 400);

        // Manager and Supervisor get 403 on /platform/reauth
        const mgrAgent = request.agent(app);
        const mLg = await mgrAgent.get('/login');
        await mgrAgent.post('/login').type('form').send({ _csrf: extractCsrf(mLg.text), phone: '08022220001', password: 'Password1!' });
        assert.equal((await mgrAgent.get('/platform/reauth').set('Accept', 'text/html')).status, 403);

        const supAgent = request.agent(app);
        const sLg = await supAgent.get('/login');
        await supAgent.post('/login').type('form').send({ _csrf: extractCsrf(sLg.text), phone: '08033330001', password: 'Password1!' });
        assert.equal((await supAgent.get('/platform/reauth').set('Accept', 'text/html')).status, 403);

        // User with mustChangePassword=true gets 403 JSON PASSWORD_CHANGE_REQUIRED on JSON route
        const forcedAgent = request.agent(app);
        const fLg = await forcedAgent.get('/login');
        await forcedAgent.post('/login').type('form').send({ _csrf: extractCsrf(fLg.text), phone: '08033330002', password: 'Password1!' });
        const jsonPwGate = await forcedAgent.get('/platform/reauth').set('Accept', 'application/json');
        assert.equal(jsonPwGate.status, 403);
        assert.equal(jsonPwGate.body.code, 'PASSWORD_CHANGE_REQUIRED');

        // 423 lockout on /login/otp clears challenge and redirects to /login
        const lockOtpAgent = request.agent(app);
        const l1 = await lockOtpAgent.get('/login');
        await lockOtpAgent.post('/login').type('form').send({ _csrf: extractCsrf(l1.text), phone: '08099990001', password: 'Password1!' });
        const otpP = await lockOtpAgent.get('/login/otp');
        const lockOtpRes = await lockOtpAgent.post('/login/otp').type('form').send({ _csrf: extractCsrf(otpP.text), otp: '999999' });
        assert.equal(lockOtpRes.status, 302);
        assert.equal(lockOtpRes.headers.location, '/login');

        // Super Admin: GET / redirects to /platform; returnTo=/lookup & /platform/reauth neutralized; 423 on reauth wipes session
        const saAgent = request.agent(app);
        const l2 = await saAgent.get('/login');
        await saAgent.post('/login').type('form').send({ _csrf: extractCsrf(l2.text), phone: '08099990001', password: 'Password1!' });
        const otpP2 = await saAgent.get('/login/otp');
        await saAgent.post('/login/otp').type('form').send({ _csrf: extractCsrf(otpP2.text), otp: '123456' });

        const homeRedir = await saAgent.get('/').set('Accept', 'text/html');
        assert.equal(homeRedir.status, 302);
        assert.equal(homeRedir.headers.location, '/platform');

        const rPage = await saAgent.get('/platform/reauth?returnTo=/lookup').set('Accept', 'text/html');
        assert.equal(rPage.status, 200);
        assert.ok(rPage.text.includes('value="/platform"'));

        // 423 lockout on /platform/reauth wipes web session and redirects to /login
        const lockReauth = await saAgent.post('/platform/reauth').type('form').send({
            _csrf: extractCsrf(rPage.text),
            password: 'wrong',
            returnTo: '/platform/users',
        });
        assert.equal(lockReauth.status, 302);
        assert.equal(lockReauth.headers.location, '/login');
        // Subsequent access proves session is gone
        const afterLock = await saAgent.get('/platform/reauth').set('Accept', 'text/html');
        assert.equal(afterLock.status, 302);
        assert.equal(afterLock.headers.location, '/login');

        // JSON 401 timeout at exact 15m boundary (`>=`)
        const saAgent3 = request.agent(app);
        const l3 = await saAgent3.get('/login');
        await saAgent3.post('/login').type('form').send({ _csrf: extractCsrf(l3.text), phone: '08099990001', password: 'Password1!' });
        const otpP3 = await saAgent3.get('/login/otp');
        await saAgent3.post('/login/otp').type('form').send({ _csrf: extractCsrf(otpP3.text), otp: '123456' });
        nowMs += SUPERADMIN_IDLE_TIMEOUT_MS; // exact boundary >= 15m
        const jsonTimeout = await saAgent3.get('/platform/reauth').set('Accept', 'application/json');
        assert.equal(jsonTimeout.status, 401);
    });

    it('role-scopes post-login returnTo, clears stale otpChallenge on GET /login, and avoids 401 REAUTH_REQUIRED redirect loop on POST /platform/reauth', async () => {
        const saUser = { id: 99, fullName: 'Owner', phone: '+2348099990001', role: 'superadmin', stationId: null };
        const supUser = { id: 4, fullName: 'Sup', phone: '+2348033330001', role: 'supervisor', stationId: 1 };
        const { app } = createTestHarness({
            onRequest: ({ pathname, body }) => {
                if (pathname.endsWith('/auth/login')) {
                    if (body.phone === '08033330001') {
                        return { status: 200, body: { success: true, data: { user: supUser, accessToken: 'sup-jwt' } } };
                    }
                    return { status: 200, body: { success: true, data: { status: 'otp_required', otpRequired: true, challengeToken: 'ch-rt', maskedPhone: '***0001' } } };
                }
                if (pathname.endsWith('/auth/superadmin/verify-otp')) {
                    return { status: 200, body: { success: true, data: { user: saUser, accessToken: 'sa-jwt-rt' } } };
                }
                if (pathname.endsWith('/platform/reauth')) {
                    return { status: 401, body: { success: false, code: 'REAUTH_REQUIRED', message: 'Missing sid' } };
                }
                return null;
            },
        });

        // 1. Unauth visit to /platform/users sets returnTo=/platform/users; supervisor logging in must land on '/' (not /platform/users)
        const supAgent = request.agent(app);
        await supAgent.get('/platform/users').set('Accept', 'text/html');
        const supLogin = await supAgent.get('/login');
        const supPost = await supAgent.post('/login').type('form').send({
            _csrf: extractCsrf(supLogin.text),
            phone: '08033330001',
            password: 'Password1!',
        });
        assert.equal(supPost.status, 302);
        assert.equal(supPost.headers.location, '/');

        // 2. Unauth visit to /today sets returnTo=/today; superadmin OTP login must land on '/platform' (not /today)
        const saAgent = request.agent(app);
        await saAgent.get('/today').set('Accept', 'text/html');
        const saLogin = await saAgent.get('/login');
        await saAgent.post('/login').type('form').send({
            _csrf: extractCsrf(saLogin.text),
            phone: '08099990001',
            password: 'OwnerPassword123!',
        });
        // Visiting GET /login clears stale otpChallenge so /login/otp redirects back to /login
        await saAgent.get('/login');
        const clearedOtp = await saAgent.get('/login/otp');
        assert.equal(clearedOtp.status, 302);
        assert.equal(clearedOtp.headers.location, '/login');

        // Fresh login after /today -> lands on /platform
        await saAgent.get('/today').set('Accept', 'text/html');
        const saLogin2 = await saAgent.get('/login');
        await saAgent.post('/login').type('form').send({
            _csrf: extractCsrf(saLogin2.text),
            phone: '08099990001',
            password: 'OwnerPassword123!',
        });
        const otpPage = await saAgent.get('/login/otp');
        const otpOk = await saAgent.post('/login/otp').type('form').send({
            _csrf: extractCsrf(otpPage.text),
            otp: '123456',
        });
        assert.equal(otpOk.status, 302);
        assert.equal(otpOk.headers.location, '/platform');

        // 3. POST /platform/reauth receiving 401 REAUTH_REQUIRED (non-invalid-password) clears session and redirects to /login (not /platform/reauth)
        const rPage = await saAgent.get('/platform/reauth');
        const rPost = await saAgent.post('/platform/reauth').type('form').send({
            _csrf: extractCsrf(rPage.text),
            password: 'OwnerPassword123!',
            returnTo: '/platform/users',
        });
        assert.equal(rPost.status, 302);
        assert.equal(rPost.headers.location, '/login');
    });

    it('renders encrypted devOtpCode banner on /login/otp in development/test dry-run mode and fails closed on staging/production/malformed/expired', async () => {
        // 0. Logger sanitizer MUST redact devOtpCode and encryptedDevOtpCode
        const sanitized = sanitizeLog({ devOtpCode: '654321', encryptedDevOtpCode: 'enc', statusCode: 400 });
        assert.equal(sanitized.devOtpCode, '[redacted]');
        assert.equal(sanitized.encryptedDevOtpCode, '[redacted]');
        assert.equal(sanitized.statusCode, 400);

        let nowMs = Date.parse('2026-12-06T10:00:00.000Z');
        setWebAuthClock(() => nowMs);

        let returnedDevOtp = '654321';
        const saUser = { id: 99, fullName: 'Platform Owner', phone: '+2348099990001', role: 'superadmin', stationId: null };
        const { app } = createTestHarness({
            onRequest: ({ pathname, body }) => {
                if (pathname.endsWith('/auth/login')) {
                    return {
                        status: 200,
                        body: {
                            success: true,
                            data: {
                                status: 'otp_required',
                                otpRequired: true,
                                challengeToken: 'chal-dry-1',
                                maskedPhone: '***0001',
                                devOtpCode: returnedDevOtp,
                            },
                        },
                    };
                }
                if (pathname.endsWith('/auth/superadmin/verify-otp') && body.otp === '654321') {
                    return { status: 200, body: { success: true, data: { user: saUser, accessToken: 'sa-dry-jwt' } } };
                }
                return null;
            },
        });

        // 1. Development/test: encrypted in cookie, rendered in banner with no-store & zero <script>, preserved on bad input
        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        const step1 = await agent.post('/login').type('form').send({
            _csrf: extractCsrf(loginPage.text),
            phone: '08099990001',
            password: 'OwnerPassword123!',
        });
        assert.equal(step1.status, 302);
        assert.equal(step1.headers.location, '/login/otp');
        const cookies = (step1.headers['set-cookie'] || []).join(';');
        assert.ok(!cookies.includes('654321'), 'devOtpCode must be AES-encrypted in session cookie, never plaintext');

        const otpPage = await agent.get('/login/otp');
        assert.equal(otpPage.status, 200);
        assert.ok(otpPage.headers['cache-control']?.includes('no-store'));
        assert.ok(otpPage.text.includes('SMS Dry-Run (Development Only)'));
        assert.ok(otpPage.text.includes('TERMII_SENDER_ID'));
        assert.ok(otpPage.text.includes('654321'));
        assert.ok(!/<script\b/i.test(otpPage.text));

        // Validation error keeps banner visible AND retains Cache-Control: no-store
        const badOtp = await agent.post('/login/otp').type('form').send({
            _csrf: extractCsrf(otpPage.text),
            otp: 'abc',
        });
        assert.equal(badOtp.status, 400);
        assert.ok(badOtp.headers['cache-control']?.includes('no-store'));
        assert.ok(badOtp.text.includes('654321'));

        // Submitting the dev code signs in cleanly
        const okOtp = await agent.post('/login/otp').type('form').send({
            _csrf: extractCsrf(badOtp.text),
            otp: '654321',
        });
        assert.equal(okOtp.status, 302);
        assert.equal(okOtp.headers.location, '/platform');

        // 2. Malformed / non-6-digit devOtpCode from upstream is strictly dropped before encryption/rendering
        for (const badVal of ['12345', '<script>alert(1)</script>', 654321]) {
            returnedDevOtp = badVal;
            const badAgent = request.agent(app);
            const lg = await badAgent.get('/login');
            await badAgent.post('/login').type('form').send({
                _csrf: extractCsrf(lg.text),
                phone: '08099990001',
                password: 'OwnerPassword123!',
            });
            const otpRes = await badAgent.get('/login/otp');
            assert.equal(otpRes.status, 200);
            assert.ok(!otpRes.text.includes('SMS Dry-Run'), `Malformed devOtpCode (${String(badVal)}) must be dropped`);
        }
        returnedDevOtp = '654321';

        // 3. Challenge expiration (10m) clears otpChallenge (incl. encryptedDevOtpCode) and redirects to /login
        const expAgent = request.agent(app);
        const expLg = await expAgent.get('/login');
        await expAgent.post('/login').type('form').send({
            _csrf: extractCsrf(expLg.text),
            phone: '08099990001',
            password: 'OwnerPassword123!',
        });
        nowMs += 10 * 60 * 1000;
        const expiredOtp = await expAgent.get('/login/otp');
        assert.equal(expiredOtp.status, 302);
        assert.equal(expiredOtp.headers.location, '/login');

        // 4. Staging / production / typos MUST fail closed and never store or render devOtpCode
        const origEnv = process.env.NODE_ENV;
        try {
            for (const blockedEnv of ['staging', 'production', 'prod']) {
                process.env.NODE_ENV = blockedEnv;
                const blockedAgent = request.agent(app);
                const pLogin = await blockedAgent.get('/login');
                await blockedAgent.post('/login').type('form').send({
                    _csrf: extractCsrf(pLogin.text),
                    phone: '08099990001',
                    password: 'OwnerPassword123!',
                });
                const pOtp = await blockedAgent.get('/login/otp');
                assert.equal(pOtp.status, 200);
                assert.ok(!pOtp.text.includes('654321'), `NODE_ENV=${blockedEnv} must never render devOtpCode`);
                assert.ok(!pOtp.text.includes('SMS Dry-Run'));
            }
        } finally {
            if (origEnv === undefined) {
                delete process.env.NODE_ENV;
            } else {
                process.env.NODE_ENV = origEnv;
            }
        }
    });
});
