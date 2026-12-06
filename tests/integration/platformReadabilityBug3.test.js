import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { ApiClient } from '../../src/services/apiClient.js';
import { createApp } from '../../src/app.js';
import * as helpers from '../../src/utils/platformHelpers.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '../..');
const viewsRoot = path.join(webRoot, 'views');

function extractCsrf(html) {
    const match = html.match(/name="_csrf"\s+value="([^"]+)"/);
    return match ? match[1] : '';
}

function walkEjs(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkEjs(full, out);
        else if (full.endsWith('.ejs')) out.push(full);
    }
    return out;
}

function createReadabilityHarness() {
    const fetchMock = async (url) => {
        const parsed = new URL(url);
        const ok = (data) => ({
            ok: true,
            status: 200,
            headers: new Map([['content-type', 'application/json']]),
            json: async () => ({ success: true, data }),
            text: async () => JSON.stringify({ success: true, data }),
        });

        if (parsed.pathname.endsWith('/auth/login')) {
            return ok({ status: 'otp_required', otpRequired: true, challengeToken: 'ch-1', maskedPhone: '***0001' });
        }
        if (parsed.pathname.endsWith('/auth/superadmin/verify-otp')) {
            return ok({
                user: { id: 99, fullName: 'Platform Owner', phone: '+2348099990001', role: 'superadmin', stationId: null },
                accessToken: 'tok-superadmin',
                mustChangePassword: false,
            });
        }
        if (parsed.pathname.endsWith('/platform/overview')) {
            return ok({
                range: 'today',
                window: { startDate: '2026-12-06', endDate: '2026-12-06' },
                totals: {
                    activeStationsCount: 2,
                    totalStationsCount: 2,
                    litresByProduct: { PMS: 300.5, AGO: 120, total: 420.5 },
                    fillsCount: 8,
                    discountNairaByType: { voucher: 1250, naira_per_litre: 500, percent_off: 250, total: 2000 },
                    activeFleetsCount: 5,
                    vouchersIssuedCount: 3,
                    vouchersRedeemedCount: 1,
                    offlinePendingReviewCount: 2,
                    openReconciliationFlagsCount: 1,
                    volumeWatchUncontacted48hCount: 2,
                },
                byStation: [
                    {
                        stationId: 1,
                        stationName: 'TotalEnergies Lekki',
                        isActive: true,
                        readingsEnabled: true,
                        litresByProduct: { PMS: 300.5, AGO: 120, total: 420.5 },
                        fillsCount: 8,
                        discountNairaByType: { voucher: 1250, naira_per_litre: 500, percent_off: 250, total: 2000 },
                        activeFleetsCount: 5,
                        vouchersIssuedCount: 3,
                        vouchersRedeemedCount: 1,
                        offlinePendingReviewCount: 2,
                        openReconciliationFlagsCount: 1,
                        volumeWatchUncontacted48hCount: 2,
                    },
                ],
            });
        }
        if (parsed.pathname.endsWith('/platform/fills/live')) {
            return ok({
                limit: 50,
                count: 1,
                fills: [
                    {
                        id: 101,
                        stationId: 1,
                        stationName: 'TotalEnergies Lekki',
                        purchasedAt: '2026-11-22T14:35:00.000Z',
                        stickerNumber: '1001',
                        plateNumber: 'KJA-111AA',
                        fleetCompanyName: 'Alpha Fleet',
                        product: 'PMS',
                        litres: 50,
                        discountType: 'naira_per_litre',
                        discountAmount: 1250,
                        netAmount: 45000,
                        status: 'valid',
                        reviewStatus: 'none',
                        staffName: 'Tunde',
                    },
                ],
            });
        }
        if (/\/platform\/stations\/\d+\/view$/.test(parsed.pathname)) {
            return ok({
                date: '2026-12-06',
                station: {
                    id: 1,
                    name: 'TotalEnergies Lekki',
                    isActive: true,
                    readingsEnabled: true,
                    health: {
                        status: 'red',
                        openingHoursSinceLastFill: 224.68,
                        reasons: ['No fill for over 8 opening hours (224.68h)'],
                    },
                },
                todaySummary: {
                    fleetLitres: { PMS: 300.5, AGO: 120 },
                    fillsCount: 8,
                    discountCard: { totalDiscountAmount: 2000 },
                    vouchers: { issued: { count: 3 }, redeemed: { count: 1 } },
                    offlinePendingReviewCount: 2,
                },
                readingsStatus: {
                    readingsEnabled: true,
                    readingsOverdue: false,
                    latestPumpReadingDate: '2026-12-05',
                    latestTankReadingDate: '2026-12-05',
                    openReconciliationFlagsCount: 0,
                    openReconciliationFlags: [],
                },
                recentFills: [
                    {
                        purchasedAt: '2026-11-22T14:35:00.000Z',
                        stickerNumber: '1001',
                        plateNumber: 'KJA-111AA',
                        fleetCompanyName: 'Alpha Fleet',
                        product: 'PMS',
                        litres: 50,
                        discountAmount: 1250,
                        staffName: 'Tunde',
                        status: 'valid',
                        reviewStatus: 'none',
                    },
                ],
                reviewQueue: [
                    {
                        purchasedAt: '2026-11-22T14:35:00.000Z',
                        plateNumber: 'KJA-111AA',
                        product: 'PMS',
                        litres: 40,
                        staffName: 'Tunde',
                        reviewReason: 'Plate mismatch',
                    },
                ],
                campaigns: [],
                volumeWatch: { rows: [] },
            });
        }
        if (parsed.pathname.endsWith('/platform/stations')) {
            return ok({
                evaluatedAt: '2026-12-06T14:35:00.000Z',
                thresholds: { openingHourStart: 6, openingHourEnd: 22, stationHealthGreenMaxHours: 4, stationHealthAmberMaxHours: 8, reviewQueueAmberHours: 24 },
                stations: [
                    {
                        id: 1,
                        name: 'TotalEnergies Lekki',
                        address: 'Km 14 Lekki-Epe Expressway',
                        isActive: true,
                        readingsEnabled: true,
                        health: {
                            status: 'red',
                            lastFillAt: '2026-11-22T14:35:00.000Z',
                            openingHoursSinceLastFill: 224.68,
                            pendingReviewCount: 2,
                            oldestPendingReviewAt: '2025-11-28T06:00:00.000Z',
                            readingsOverdue: true,
                            reasons: [
                                'No fill for over 8 opening hours (224.68h)',
                                'Offline review queue item older than 24h (8959.7h)',
                                'Daily meter readings overdue',
                            ],
                        },
                    },
                    {
                        id: 2,
                        name: 'Ikeja Airport Road',
                        address: '55 Mobolaji Bank Anthony Way',
                        isActive: true,
                        readingsEnabled: false,
                        health: {
                            status: 'amber',
                            lastFillAt: '2026-12-06T09:15:00.000Z',
                            openingHoursSinceLastFill: 5.33,
                            pendingReviewCount: 0,
                            oldestPendingReviewAt: null,
                            readingsOverdue: false,
                            reasons: ['No fill for 5.33 opening hours (threshold 4h)'],
                        },
                    },
                ],
            });
        }
        if (parsed.pathname.endsWith('/platform/health/sms')) {
            return ok({
                today: { sent: 1, failed: 0, queued: 0, dryRun: 1, failureRatePct: 0 },
                last7Days: { sent: 10, failed: 0, queued: 0, total: 10, failureRatePct: 0 },
                latestFailures: [],
            });
        }
        if (parsed.pathname.endsWith('/platform/health/offline')) {
            return ok({
                totals: { totalPendingReviewCount: 2, stationsWithPendingCount: 1, oldestAgeHours: 8959.7 },
                byStation: [
                    {
                        stationId: 1,
                        stationName: 'TotalEnergies Lekki',
                        isActive: true,
                        pendingReviewCount: 2,
                        oldestPendingAt: '2025-11-28T06:00:00.000Z',
                        oldestAgeHours: 8959.7,
                    },
                ],
            });
        }
        if (parsed.pathname.endsWith('/platform/health/config')) {
            return ok({
                runtime: { nodeEnv: 'development', logLevel: 'info', logHttp: false, dbLogSql: false, smsDryRun: true, jwtAccessExpiry: '15m', jwtRefreshExpiryDays: 7, apiRateLimit: 120 },
                platformSettings: { openingHourStart: 6, openingHourEnd: 22, stationHealthGreenMaxHours: 4, stationHealthAmberMaxHours: 8, reviewQueueAmberHours: 24, riskMaxOverridesPerDay: 3, riskMaxPlateFailsPerDay: 5, riskMaxFailedLoginsPerDay: 10, riskMaxVoidRatePct: 2, monitoringRetentionDays: 30 },
                stations: [{ name: 'TotalEnergies Lekki', isActive: true, readingsEnabled: true, maxNairaPerLitre: '20.00', maxPercent: '2.00' }],
            });
        }
        if (parsed.pathname.endsWith('/platform/health')) {
            return ok({
                timestamp: '2026-12-06T14:35:00.000Z',
                database: { connected: true, latencyMs: 4 },
                system: { version: '1.6.1', gitCommit: 'abc1234', nodeVersion: 'v22.22.0', uptimeSeconds: 90060 },
                migrations: { readable: true, appliedCount: 12, pendingMigrations: [], latestMigration: '20261204000004' },
                errors: { totalLast24Hours: 0, hourly: [], latest: [] },
                jobs: [],
            });
        }
        if (parsed.pathname.endsWith('/platform/security/risk-signals')) {
            return ok({
                window: { startDate: '2026-11-30', endDate: '2026-12-06' },
                totalSignals: 1,
                signals: [
                    {
                        severity: 'medium',
                        rule: 'HIGH_FAILED_LOGINS',
                        day: '2026-12-05',
                        summary: '12 failed login attempts for user #10',
                        observedValue: 12,
                        threshold: 10,
                        auditQueryString: 'action=STAFF_LOGIN_FAILED&actorId=10',
                    },
                ],
            });
        }
        if (parsed.pathname.endsWith('/platform/security/logins')) {
            return ok({
                totals: { successfulLogins: 2, failedLogins: 1, lockouts: 0, otpFailures: 0 },
                byStation: [{ stationName: 'TotalEnergies Lekki', successfulLogins: 2, failedLogins: 1, lockouts: 0, otpFailures: 0 }],
                byUser: [
                    {
                        staffUserId: 10,
                        fullName: 'Amina Manager',
                        role: 'manager',
                        stationName: 'TotalEnergies Lekki',
                        successfulLogins: 2,
                        failedLogins: 1,
                        lockouts: 0,
                        otpFailures: 0,
                        lastEventAt: '2026-11-22T14:35:00.000Z',
                    },
                ],
            });
        }
        if (parsed.pathname.endsWith('/platform/security/audit')) {
            return ok({
                total: 1,
                page: 1,
                limit: 25,
                logs: [
                    {
                        id: 501,
                        createdAt: '2026-11-22T14:35:00.000Z',
                        action: 'STATION_UPDATED',
                        entity: 'Station',
                        entityId: '1',
                        actor: { fullName: 'Platform Owner', role: 'superadmin', stationName: null },
                        reason: 'Routine address update',
                        ip: '127.0.0.1',
                    },
                ],
            });
        }
        if (/\/platform\/users\/\d+$/.test(parsed.pathname)) {
            return ok({
                user: {
                    id: 10,
                    fullName: 'Amina Manager',
                    phone: '08022220010',
                    role: 'manager',
                    stationId: 1,
                    stationName: 'TotalEnergies Lekki',
                    isActive: true,
                    activeSessionsCount: 1,
                    lastLoginAt: '2026-11-22T14:35:00.000Z',
                    failedLoginCount: 1,
                    otpFailedCount: 0,
                    isLocked: true,
                    lockedUntil: '2026-11-22T14:35:00.000Z',
                },
            });
        }
        if (parsed.pathname.endsWith('/platform/users')) {
            return ok({
                total: 1,
                page: 1,
                limit: 25,
                users: [
                    {
                        id: 10,
                        fullName: 'Amina Manager',
                        phone: '08022220010',
                        role: 'manager',
                        stationId: 1,
                        stationName: 'TotalEnergies Lekki',
                        isActive: true,
                        lastLoginAt: '2026-11-22T14:35:00.000Z',
                        failedLoginCount: 1,
                        isLocked: true,
                        lockedUntil: '2026-11-22T14:35:00.000Z',
                    },
                ],
            });
        }
        if (parsed.pathname.endsWith('/platform/settings')) {
            return ok({
                settings: {
                    updatedAt: '2026-11-22T14:35:00.000Z',
                    openingHourStart: 6,
                    openingHourEnd: 22,
                    stationHealthGreenMaxHours: 4,
                    stationHealthAmberMaxHours: 8,
                    reviewQueueAmberHours: 24,
                    riskMaxOverridesPerDay: 3,
                    riskMaxPlateFailsPerDay: 5,
                    riskMaxVoidRatePct: 2,
                    riskMaxFailedLoginsPerDay: 10,
                    monitoringRetentionDays: 30,
                },
            });
        }
        return ok({});
    };

    const apiClient = new ApiClient({ baseUrl: 'http://api.local/api/v1', fetch: fetchMock });
    return createApp({ apiClient, stationContextCacheTtlMs: 0 });
}

async function loginSuperAdmin(app) {
    const agent = request.agent(app);
    const loginPage = await agent.get('/login');
    await agent.post('/login').type('form').send({
        _csrf: extractCsrf(loginPage.text),
        phone: '08099990001',
        password: 'OwnerPassword123!',
    });
    const otpPage = await agent.get('/login/otp');
    await agent.post('/login/otp').type('form').send({
        _csrf: extractCsrf(otpPage.text),
        otp: '123456',
    });
    return agent;
}

describe('Fix v1.6.1 Bug 3: Platform panel readability, contrast, desktop width, and human formatting', () => {
    it('enforces .btn-outline is ONLY used inside header partials across all views', () => {
        const headerPartials = new Set([
            path.join('partials', 'header.ejs'),
            path.join('platform', 'partials', 'header.ejs'),
        ]);
        const violations = [];
        for (const file of walkEjs(viewsRoot)) {
            const rel = path.relative(viewsRoot, file);
            if (headerPartials.has(rel)) continue;
            const content = fs.readFileSync(file, 'utf8');
            if (/\bbtn-outline\b/.test(content)) {
                violations.push(rel);
            }
        }
        assert.deepEqual(violations, [], `.btn-outline must only appear inside header partials; found in: ${violations.join(', ')}`);
    });

    it('defines body .btn-secondary, tablet 100% + desktop 1200px .platform-main, and >=768px table wrapping under 50 kb', () => {
        const cssPath = path.join(webRoot, 'public', 'css', 'style.css');
        const css = fs.readFileSync(cssPath, 'utf8');
        assert.ok(Buffer.byteLength(css, 'utf8') < 50 * 1024, 'style.css must stay strictly < 50 kb');
        assert.match(css, /\.btn-secondary\s*\{[^}]*background-color:\s*#ffffff[^}]*color:\s*var\(--color-primary\)/s);
        assert.doesNotMatch(css, /\.btn-outline-primary\b/, 'unused .btn-outline-primary rule should be removed');
        assert.match(css, /@media\s*\(min-width:\s*768px\)[^{]*\{[\s\S]*?\.platform-main[\s\S]*?max-width:\s*100%/);
        assert.match(css, /@media\s*\(min-width:\s*768px\)[^{]*\{[\s\S]*?\.platform-table-wrap\s*\{[^}]*overflow-x:\s*visible/);
        assert.match(css, /@media\s*\(min-width:\s*1024px\)[^{]*\{[\s\S]*?\.platform-main[\s\S]*?\{[^}]*max-width:\s*1200px/);
        assert.match(css, /\.platform-table\s+\.platform-code-mono\s*\{[^}]*overflow-wrap:\s*anywhere/);
    });

    it('formats durations, dates, Naira, discount types, and health reasons safely without Rule 3 error masking', () => {
        // Duration hours
        assert.equal(helpers.formatDurationHours(224.68), '9 days 8 hrs');
        assert.equal(helpers.formatDurationHours(8959.7), 'over 1 year');
        assert.equal(helpers.formatDurationHours(5.33), '5 hrs 20 mins');
        assert.equal(helpers.formatDurationHours(1.5), '1 hr 30 mins');
        assert.equal(helpers.formatDurationHours(0.5), '30 mins');
        assert.equal(helpers.formatDurationHours(0), '0 mins');
        assert.equal(helpers.formatDurationHours(23.999), '1 day');
        assert.equal(helpers.formatDurationHours(-5), '-');
        assert.equal(helpers.formatDurationHours(null), '-');
        assert.equal(helpers.formatDurationHours('   '), '-');
        assert.equal(helpers.formatDurationHours(false), '-');
        assert.equal(helpers.formatDurationHours([]), '-');

        // Duration seconds (rounds before < 60 check)
        assert.equal(helpers.formatDurationSeconds(45), '45 secs');
        assert.equal(helpers.formatDurationSeconds(59.6), '1 min');
        assert.equal(helpers.formatDurationSeconds(90060), '1 day 1 hr');
        assert.equal(helpers.formatDurationSeconds('   '), '-');
        assert.equal(helpers.formatDurationSeconds(false), '-');
        assert.equal(helpers.formatDurationSeconds(null), '-');

        // Health reasons (RED & AMBER) and safe summaries
        assert.equal(
            helpers.formatHealthReason('Offline review queue item older than 24h (8959.7h)'),
            'Offline review queue item older than 1 day (over 1 year)'
        );
        assert.equal(
            helpers.formatHealthReason('No fill for 5.33 opening hours (threshold 4h)'),
            'No fill for 5 hrs 20 mins (threshold 4 hrs)'
        );
        assert.equal(
            helpers.summarizeHealthReason({ status: 'red', openingHoursSinceLastFill: 224.68, reasons: ['No fill for over 8 opening hours (224.68h)'] }),
            'No fill for 9 days 8 hrs'
        );
        assert.equal(
            helpers.summarizeHealthReason({ status: 'amber', openingHoursSinceLastFill: 5.33, reasons: ['No fill for 5.33 opening hours (threshold 4h)'] }),
            'No fill for 5 hrs 20 mins'
        );
        assert.equal(
            helpers.summarizeHealthReason({ status: 'green', openingHoursSinceLastFill: 1.5, reasons: [] }),
            'Active (1 hr 30 mins since last fill)'
        );
        assert.equal(
            helpers.summarizeHealthReason({ status: 'green', openingHoursSinceLastFill: Number.NaN, reasons: [] }),
            'Active and healthy'
        );
        assert.equal(
            helpers.summarizeHealthReason({ status: 'red', openingHoursSinceLastFill: '   ', reasons: ['No fill for over 8 opening hours (224.68h)'] }),
            'No fill for over 8 hrs (9 days 8 hrs)'
        );

        // Naira & numeric boundary guards
        assert.equal(helpers.formatNaira(1250), '₦1,250.00');
        assert.equal(helpers.formatNaira(-1250), '-₦1,250.00');
        assert.equal(helpers.formatNaira(-0), '₦0.00');
        assert.equal(helpers.formatNaira(0), '₦0.00');
        assert.equal(helpers.formatNaira('   '), '-');
        assert.equal(helpers.formatNaira(false), '-');
        assert.equal(helpers.formatNaira([]), '-');
        assert.equal(helpers.formatNaira(null), '-');
        assert.equal(helpers.formatDecimal('  '), '-');
        assert.equal(helpers.formatInt(false), '-');
        assert.equal(helpers.formatDiscountType('naira_per_litre'), 'Per-litre');
        assert.equal(helpers.formatDiscountType('percent_off'), 'Percent');
        assert.equal(helpers.formatDiscountType('voucher'), 'Voucher');

        // Compact Lagos date boundary guards
        assert.equal(helpers.formatLagosDateTime('2026-11-22T14:35:00.000Z'), '22 Nov, 15:35');
        assert.equal(helpers.formatLagosDateTime(true), '-');
        assert.equal(helpers.formatLagosDateTime(null), '-');
    });

    it('renders readable, accessible, zero-JS platform pages with populated rows across Overview, Stations, Station View, Users, Health, Security, Settings, and Reauth', async () => {
        const app = createReadabilityHarness();
        const agent = await loginSuperAdmin(app);

        // Overview: ₦ currency, labelled discount lines, Per-litre live fill label, Issued / Redeemed, compact dates
        const overviewRes = await agent.get('/platform');
        assert.equal(overviewRes.status, 200);
        assert.match(overviewRes.text, /₦2,000\.00/);
        assert.match(overviewRes.text, /Vouchers ₦1,250\.00/);
        assert.match(overviewRes.text, /Per-litre ₦500\.00/);
        assert.match(overviewRes.text, /Percent ₦250\.00/);
        assert.match(overviewRes.text, /₦1,250\.00 \(Per-litre\)/);
        assert.match(overviewRes.text, /Issued \/ Redeemed/);
        assert.match(overviewRes.text, /22 Nov, 15:35/);
        assert.doesNotMatch(overviewRes.text, /\bNGN\b/);
        assert.doesNotMatch(overviewRes.text, /V:\s*[\d,]+/);
        assert.doesNotMatch(overviewRes.text, /Iss\s*\/\s*Red/i);
        assert.doesNotMatch(overviewRes.text, /naira_per_litre\)/);

        // Stations: RED ("9 days 8 hrs", "over 1 year") + AMBER ("5 hrs 20 mins"), paired health badge + reason text
        const stationsRes = await agent.get('/platform/stations');
        assert.equal(stationsRes.status, 200);
        assert.match(stationsRes.text, /9 days 8 hrs/);
        assert.match(stationsRes.text, /over 1 year/);
        assert.match(stationsRes.text, /5 hrs 20 mins/);
        assert.match(stationsRes.text, /22 Nov, 15:35/);
        assert.doesNotMatch(stationsRes.text, /224\.68h/);
        assert.doesNotMatch(stationsRes.text, /8959\.7h/);
        assert.doesNotMatch(stationsRes.text, /5\.33 opening hours/);
        assert.match(stationsRes.text, /health-badge-group/);

        // Read-Only Station View: paired health badge + reason text, ₦ currency, Issued / Redeemed, compact dates
        const viewRes = await agent.get('/platform/stations/1/view');
        assert.equal(viewRes.status, 200);
        assert.match(viewRes.text, /No fill for 9 days 8 hrs/);
        assert.match(viewRes.text, /₦2,000\.00/);
        assert.match(viewRes.text, /₦1,250\.00/);
        assert.match(viewRes.text, /Issued \/ Redeemed/);
        assert.match(viewRes.text, /22 Nov, 15:35/);

        // Health: human-readable oldest pending age ("over 1 year") & uptime ("1 day 1 hr"), ₦ for station limits
        const healthRes = await agent.get('/platform/health');
        assert.equal(healthRes.status, 200);
        assert.match(healthRes.text, /over 1 year/);
        assert.match(healthRes.text, /1 day 1 hr/);
        assert.match(healthRes.text, /₦20\.00/);
        assert.doesNotMatch(healthRes.text, /8959\.7\s*h/);

        // Security: populated signal (.btn-secondary Inspect Audit), login activity, and audit log with compact dates
        const secRes = await agent.get('/platform/security');
        assert.equal(secRes.status, 200);
        assert.match(secRes.text, /class="btn btn-secondary btn-sm">Inspect Audit<\/a>/);
        assert.match(secRes.text, /22 Nov, 15:35/);
        assert.match(secRes.text, /OTP Failures/);

        // Users & User Detail: populated rows with compact dates & nowrap locked pill
        const usersRes = await agent.get('/platform/users');
        assert.equal(usersRes.status, 200);
        assert.match(usersRes.text, /Amina Manager/);
        assert.match(usersRes.text, /22 Nov, 15:35/);
        assert.match(usersRes.text, /<td class="platform-nowrap">\s*<span class="health-pill health-red">22 Nov, 15:35<\/span>/);

        const userDetailRes = await agent.get('/platform/users/10');
        assert.equal(userDetailRes.status, 200);
        assert.match(userDetailRes.text, /22 Nov, 15:35/);

        // Settings: compact updatedAt date
        const settingsRes = await agent.get('/platform/settings');
        assert.equal(settingsRes.status, 200);
        assert.match(settingsRes.text, /22 Nov, 15:35/);

        // Accessibility + zero-JS + zero-NGN audit across every platform route
        const allPlatformRoutes = [
            '/platform',
            '/platform/stations',
            '/platform/stations/new',
            '/platform/stations/1/view',
            '/platform/users',
            '/platform/users/new',
            '/platform/users/10',
            '/platform/health',
            '/platform/security',
            '/platform/settings',
            '/platform/reauth',
        ];
        for (const route of allPlatformRoutes) {
            const res = await agent.get(route);
            assert.equal(res.status, 200, `${route} must render 200`);
            assert.doesNotMatch(res.text, /\bNGN\b/, `${route} must not use NGN`);
            assert.doesNotMatch(res.text, /<script\b/i, `${route} must remain zero JS (D34)`);
            const buttonRe = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
            let btnMatch;
            while ((btnMatch = buttonRe.exec(res.text)) !== null) {
                const attrs = btnMatch[1];
                const text = btnMatch[2].replace(/<[^>]+>/g, '').trim();
                assert.ok(text.length > 0 || /aria-label="[^"]+"/.test(attrs), `${route} has an unlabelled button`);
            }
        }
    });
});
