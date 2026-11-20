import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from '../../src/app.js';
import { ApiClient } from '../../src/services/apiClient.js';

function extractCsrf(html) {
    return html.match(/name="_csrf" value="([^"]+)"/)?.[1];
}

describe('Quality Pass: Accessibility, Page Weights & Performance Audits (Layer W5 - PRD Section 11, D13, D23)', () => {
    const adminUser = {
        id: 1,
        fullName: 'Bello Admin Officer',
        phone: '+2348011223344',
        role: 'admin',
        stationId: 1,
    };

    const managerUser = {
        id: 12,
        fullName: 'Amina Station Manager',
        phone: '+2348022113344',
        role: 'manager',
        stationId: 1,
    };

    function setupApp() {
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
                                user: adminUser,
                                accessToken: 'test-token-admin-w5',
                            },
                        }),
                    };
                }

                // Generic mock responses for all administrative, fleet, report, prospect, and settings endpoints
                if (url.includes('/volume-watch') || url.includes('/purchases/review-queue') || url.includes('/reports/daily')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                count: 0,
                                items: [],
                                totalLitres: 1250,
                                targetLitres: 2000,
                                percentage: 62.5,
                                fleetLitres: { AGO: 750, PMS: 500 },
                                pumpThroughput: { AGO: 1200, PMS: 800 },
                                share: { AGO: 62.5, PMS: 62.5, overall: 62.5 },
                                reconciliationAvailable: true,
                                netLoyaltyMargin: 125000,
                            },
                        }),
                    };
                }

                if (url.includes('/reports/top-customers')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                customers: [
                                    { rank: 1, fleetId: 10, companyName: 'Transit Fleet', totalLitres: 5000, purchaseCount: 40, activeVehicles: 6, netMargin: 125000 },
                                ],
                                summary: { totalLitres: 5000, totalPurchases: 40, activeFleets: 1, totalNetMargin: 125000 },
                            },
                        }),
                    };
                }

                if (url.includes('/fleets')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: { fleets: [], total: 0, page: 1, pages: 1 },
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
                            data: { prospects: [], total: 0 },
                        }),
                    };
                }

                if (url.includes('/station/prices') || url.includes('/station/pumps') || url.includes('/station/tanks') || url.includes('/station/attendants') || url.includes('/loyalty/rules') || url.includes('/stickers') || url.includes('/audit-logs')) {
                    return {
                        ok: true,
                        status: 200,
                        headers: new Headers({ 'content-type': 'application/json' }),
                        json: async () => ({
                            success: true,
                            data: {
                                prices: [{ product: 'AGO', pricePerLitre: 1100, costPerLitre: 1020 }, { product: 'PMS', pricePerLitre: 650, costPerLitre: 600 }],
                                pumps: [{ id: 1, pumpNumber: 1, product: 'AGO', isActive: true }],
                                tanks: [{ id: 1, tankNumber: 1, product: 'AGO', capacityLitres: 33000, currentDipLitres: 20000 }],
                                attendants: [{ id: 1, fullName: 'Blessing Sunday', isActive: true }],
                                rules: [{ id: 1, product: 'AGO', thresholdLitres: 1000, rewardLitres: 5, rewardPercent: 0.5, validityDays: 30 }],
                                batches: [{ batchLabel: 'Batch-1', startNumber: 1, endNumber: 50, count: 50, activeCount: 48 }],
                                stickers: [{ id: 1, stickerNumber: 1, formattedNumber: '001', status: 'active', batchLabel: 'Batch-1' }],
                                logs: [{ id: 1, action: 'PRICES_UPDATED', staffName: 'Admin', timestamp: new Date().toISOString() }],
                            },
                        }),
                    };
                }

                return {
                    ok: true,
                    status: 200,
                    headers: new Headers({ 'content-type': 'application/json' }),
                    json: async () => ({ success: true, data: {} }),
                };
            },
        });

        return createApp({ apiClient: mockApiClient });
    }

    async function loginAsAdmin(app) {
        const agent = request.agent(app);
        const loginPage = await agent.get('/login');
        const csrfToken = extractCsrf(loginPage.text);

        await agent
            .post('/login')
            .send({ _csrf: csrfToken, phone: adminUser.phone, password: 'AdminPassword123' });

        return agent;
    }

    describe('Page Payload Size Budget Verification (< 100 kb per page per PRD Section 11 line 559)', () => {
        it('verifies /login HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const res = await request(app).get('/login');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/login payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Home Dashboard (/) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `Dashboard payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Forecourt Keypad (/lookup) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/lookup');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/lookup payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Fleet Onboarding Wizard (/fleets/new) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/fleets/new');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/fleets/new payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Fleet Directory (/fleets) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/fleets');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/fleets payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Manager Today Dashboard (/today) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/today');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/today payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Volume Watch (/volume-watch) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/volume-watch');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/volume-watch payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Review Queue (/review-queue) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/review-queue');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/review-queue payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Top Customers Report (/reports/top-customers) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/reports/top-customers');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/reports/top-customers payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Prospects Pipeline (/prospects) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/prospects');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/prospects payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });

        it('verifies Station Settings (/settings) HTML payload is strictly < 100 kb', async () => {
            const app = setupApp();
            const agent = await loginAsAdmin(app);
            const res = await agent.get('/settings');
            assert.equal(res.status, 200);
            const sizeKb = Buffer.byteLength(res.text, 'utf8') / 1024;
            assert.ok(sizeKb < 100, `/settings payload is ${sizeKb.toFixed(2)} kb, which exceeds 100 kb`);
        });
    });

    describe('Browser Client Asset Budgets (PRD Section 11 line 559)', () => {
        it('verifies public/offline.js file size is strictly < 15 kb target', () => {
            const filePath = path.resolve(process.cwd(), 'public/offline.js');
            const stats = fs.statSync(filePath);
            const sizeKb = stats.size / 1024;
            assert.ok(sizeKb < 15, `offline.js is ${sizeKb.toFixed(2)} kb, exceeding the 15 kb target`);
        });

        it('verifies public/sw.js file size is strictly < 5 kb', () => {
            const filePath = path.resolve(process.cwd(), 'public/sw.js');
            const stats = fs.statSync(filePath);
            const sizeKb = stats.size / 1024;
            assert.ok(sizeKb < 5, `sw.js is ${sizeKb.toFixed(2)} kb, exceeding 5 kb`);
        });

        it('verifies public/css/style.css file size is strictly < 50 kb', () => {
            const filePath = path.resolve(process.cwd(), 'public/css/style.css');
            const stats = fs.statSync(filePath);
            const sizeKb = stats.size / 1024;
            assert.ok(sizeKb < 50, `style.css is ${sizeKb.toFixed(2)} kb, exceeding 50 kb`);
        });
    });

    describe('Accessibility & WCAG Compliance (WCAG 2.1 AA / PRD Section 9)', () => {
        it('enforces interactive touch target standard --touch-min >= 48px', () => {
            const cssPath = path.resolve(process.cwd(), 'public/css/style.css');
            const css = fs.readFileSync(cssPath, 'utf8');
            assert.match(css, /--touch-min:\s*48px/, 'Must declare --touch-min: 48px');
            assert.match(css, /min-height:\s*var\(--touch-min\)|min-height:\s*48px/, 'Touch target standard must be applied to interactive controls');
        });

        it('declares high-contrast :focus-visible outline for outdoor sunlight use (WCAG 2.4.7)', () => {
            const cssPath = path.resolve(process.cwd(), 'public/css/style.css');
            const css = fs.readFileSync(cssPath, 'utf8');
            assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*3px\s+solid/, ':focus-visible must provide clear 3px outline');
        });

        it('respects prefers-reduced-motion media query (WCAG 2.3.3)', () => {
            const cssPath = path.resolve(process.cwd(), 'public/css/style.css');
            const css = fs.readFileSync(cssPath, 'utf8');
            assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)/, 'Must include prefers-reduced-motion support');
        });

        it('verifies responsive viewport meta tag in head partial', () => {
            const headPath = path.resolve(process.cwd(), 'views/partials/head.ejs');
            const head = fs.readFileSync(headPath, 'utf8');
            assert.match(head, /<meta name="viewport" content="width=device-width, initial-scale=1\.0/);
        });

        it('verifies forecourt status indicators use proper ARIA roles and live regions', () => {
            const headerPath = path.resolve(process.cwd(), 'views/partials/header.ejs');
            const header = fs.readFileSync(headerPath, 'utf8');
            assert.match(header, /id="forecourt-offline-bar"[^>]*role="status"[^>]*aria-live="polite"/);
            assert.match(header, /role="alert"/);
        });

        it('verifies view templates do not contain inline sub-48px heights on buttons or interactive controls', () => {
            const viewsDir = path.resolve(process.cwd(), 'views');
            const files = fs.readdirSync(viewsDir, { recursive: true });
            const sub48Regex = /<(button|a\s+[^>]*class="[^"]*\bbtn\b[^"]*"|input(?!\s+[^>]*type="(checkbox|radio)")|select|textarea)[^>]*style="[^"]*(?<!line-)\b(height|min-height):\s*([1-3]?[0-9]|4[0-7])px/i;
            for (const file of files) {
                const fullPath = path.join(viewsDir, file);
                if (fs.statSync(fullPath).isFile() && file.endsWith('.ejs')) {
                    const content = fs.readFileSync(fullPath, 'utf8');
                    assert.doesNotMatch(content, sub48Regex, `Sub-48px touch target found in ${file}`);
                }
            }
        });
    });

    describe('Security, Token & Odometer Prohibitions (ADR-003, PRD D13, D23)', () => {
        it('strictly forbids odometer capture across all view templates (PRD D23)', () => {
            const viewsDir = path.resolve(process.cwd(), 'views');
            const files = fs.readdirSync(viewsDir, { recursive: true });
            for (const file of files) {
                const fullPath = path.join(viewsDir, file);
                if (fs.statSync(fullPath).isFile() && file.endsWith('.ejs')) {
                    const content = fs.readFileSync(fullPath, 'utf8');
                    assert.doesNotMatch(content, /odometer/i, `Forbidden odometer found in ${file}`);
                }
            }
        });

        it('ensures zero client token exposure across all public static files (ADR-003, PRD D13)', () => {
            const publicDir = path.resolve(process.cwd(), 'public');
            const files = fs.readdirSync(publicDir, { recursive: true });
            for (const file of files) {
                const fullPath = path.join(publicDir, file);
                if (fs.statSync(fullPath).isFile() && file.endsWith('.js')) {
                    const content = fs.readFileSync(fullPath, 'utf8');
                    assert.doesNotMatch(content, /accessToken/i, `Forbidden token exposure in ${file}`);
                    assert.doesNotMatch(content, /Bearer\s+/i, `Forbidden Bearer token construction in ${file}`);
                }
            }
        });

        it('verifies session cookies are configured with httpOnly and sameSite=lax on wire', async () => {
            const app = setupApp();
            const res = await request(app).get('/login');
            const cookies = (res.headers['set-cookie'] || []).join('; ');
            assert.match(cookies, /httponly/i, 'Cookie must have httpOnly flag');
            assert.match(cookies, /samesite=lax/i, 'Cookie must have SameSite=Lax');
        });
    });
});
