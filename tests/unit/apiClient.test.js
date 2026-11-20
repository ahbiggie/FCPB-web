import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ApiClient, ApiError } from '../../src/services/apiClient.js';

describe('ApiClient Unit Tests', () => {
    it('initializes with default base URL and timeout', () => {
        const client = new ApiClient({ baseUrl: 'http://example.com/api/v1', timeoutMs: 5000 });
        assert.equal(client.baseUrl, 'http://example.com/api/v1');
        assert.equal(client.timeoutMs, 5000);
    });

    it('strips trailing slashes from base URL', () => {
        const client = new ApiClient({ baseUrl: 'http://example.com/api/v1///' });
        assert.equal(client.baseUrl, 'http://example.com/api/v1');
    });

    it('serializes query parameters correctly', async () => {
        let requestedUrl = null;
        const mockFetch = async (url) => {
            requestedUrl = url;
            return {
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({ success: true }),
            };
        };

        const client = new ApiClient({ baseUrl: 'http://test.api', fetch: mockFetch });
        await client.get('/items', { query: { page: 1, filter: 'active', empty: '' } });

        assert.equal(requestedUrl, 'http://test.api/items?page=1&filter=active');
    });

    it('injects Bearer token into Authorization header', async () => {
        let requestedHeaders = null;
        const mockFetch = async (url, options) => {
            requestedHeaders = options.headers;
            return {
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({ success: true }),
            };
        };

        const client = new ApiClient({ baseUrl: 'http://test.api', fetch: mockFetch });
        await client.get('/protected', { token: 'jwt.token.abc' });

        assert.equal(requestedHeaders.Authorization, 'Bearer jwt.token.abc');
    });

    it('serializes JSON data payload on POST requests', async () => {
        let sentBody = null;
        let sentHeaders = null;
        const mockFetch = async (url, options) => {
            sentBody = options.body;
            sentHeaders = options.headers;
            return {
                ok: true,
                status: 201,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({ success: true, id: 10 }),
            };
        };

        const client = new ApiClient({ baseUrl: 'http://test.api', fetch: mockFetch });
        const res = await client.post('/items', { name: 'Fuel', litres: 50 });

        assert.equal(sentHeaders['Content-Type'], 'application/json');
        assert.deepEqual(JSON.parse(sentBody), { name: 'Fuel', litres: 50 });
        assert.equal(res.id, 10);
    });

    it('transforms non-200 HTTP responses into typed ApiError with status and details', async () => {
        const mockFetch = async () => ({
            ok: false,
            status: 422,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({
                success: false,
                message: 'Closing meter cannot be less than opening meter',
                details: [{ field: 'closingMeter', error: 'Too low' }],
            }),
        });

        const client = new ApiClient({ baseUrl: 'http://test.api', fetch: mockFetch });

        await assert.rejects(
            async () => client.post('/readings', {}),
            (err) => {
                assert.ok(err instanceof ApiError);
                assert.equal(err.statusCode, 422);
                assert.equal(err.message, 'Closing meter cannot be less than opening meter');
                assert.equal(err.isValidationError, true);
                assert.deepEqual(err.details, [{ field: 'closingMeter', error: 'Too low' }]);
                return true;
            }
        );
    });

    it('handles 401 Unauthenticated correctly', async () => {
        const mockFetch = async () => ({
            ok: false,
            status: 401,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({ message: 'Invalid credentials' }),
        });

        const client = new ApiClient({ baseUrl: 'http://test.api', fetch: mockFetch });

        await assert.rejects(
            async () => client.auth.login('+2348011223344', 'badpass'),
            (err) => {
                assert.ok(err instanceof ApiError);
                assert.equal(err.statusCode, 401);
                assert.equal(err.isUnauthorized, true);
                assert.equal(err.message, 'Invalid credentials');
                return true;
            }
        );
    });

    it('handles 403 Forbidden correctly', async () => {
        const mockFetch = async () => ({
            ok: false,
            status: 403,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: async () => ({ message: 'Admin role required' }),
        });

        const client = new ApiClient({ baseUrl: 'http://test.api', fetch: mockFetch });

        await assert.rejects(
            async () => client.get('/admin/costs', { token: 'supervisor-token' }),
            (err) => {
                assert.ok(err instanceof ApiError);
                assert.equal(err.statusCode, 403);
                assert.equal(err.isForbidden, true);
                return true;
            }
        );
    });

    it('handles request timeout by aborting with 504 error on AbortError', async () => {
        const mockFetch = async () => {
            const abortErr = new Error('The operation was aborted');
            abortErr.name = 'AbortError';
            throw abortErr;
        };

        const client = new ApiClient({ baseUrl: 'http://test.api', timeoutMs: 50, fetch: mockFetch });

        await assert.rejects(
            async () => client.get('/slow-endpoint'),
            (err) => {
                assert.ok(err instanceof ApiError);
                assert.equal(err.statusCode, 504);
                assert.match(err.message, /timed out/);
                return true;
            }
        );
    });

    it('handles native Node TimeoutError with 504 status code', async () => {
        const mockFetch = async () => {
            const timeoutErr = new Error('The operation was aborted due to timeout');
            timeoutErr.name = 'TimeoutError';
            throw timeoutErr;
        };

        const client = new ApiClient({ baseUrl: 'http://test.api', timeoutMs: 50, fetch: mockFetch });

        await assert.rejects(
            async () => client.get('/timeout-endpoint'),
            (err) => {
                assert.ok(err instanceof ApiError);
                assert.equal(err.statusCode, 504);
                assert.match(err.message, /timed out/);
                return true;
            }
        );
    });

    it('reports and purchases service methods inject Bearer token and format endpoints correctly', async () => {
        const calls = [];
        const mockFetch = async (url, opts) => {
            calls.push({ url, opts });
            return {
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({ success: true }),
            };
        };

        const client = new ApiClient({ baseUrl: 'http://test.api', fetch: mockFetch });

        await client.reports.getVolumeWatchBadge('test-token');
        assert.equal(calls[0].url, 'http://test.api/reports/volume-watch/badge');
        assert.equal(calls[0].opts.headers.Authorization, 'Bearer test-token');

        await client.purchases.getReviewQueue('test-token', { limit: 10, page: 2 });
        assert.equal(calls[1].url, 'http://test.api/purchases/review?limit=10&page=2');
        assert.equal(calls[1].opts.headers.Authorization, 'Bearer test-token');

        await client.purchases.reviewPurchase('test-token', 42, { action: 'approve', reason: 'Verified' });
        assert.equal(calls[2].url, 'http://test.api/purchases/42/review');
        assert.equal(calls[2].opts.method, 'POST');
        assert.match(calls[2].opts.body, /"action":"approve"/);

        await client.purchases.voidPurchase('test-token', 42, { reason: 'Wrong pump' });
        assert.equal(calls[3].url, 'http://test.api/purchases/42/void');
        assert.equal(calls[3].opts.method, 'POST');
        assert.match(calls[3].opts.body, /"reason":"Wrong pump"/);

        await client.purchases.listPurchases('test-token', { fleetAccountId: 12, limit: 10 });
        assert.equal(calls[4].url, 'http://test.api/purchases?fleetAccountId=12&limit=10');
        assert.equal(calls[4].opts.method, 'GET');

        await client.reports.getTopCustomers('test-token', { period: 30, groupBy: 'fleet' });
        assert.equal(calls[5].url, 'http://test.api/reports/top-customers?period=30&groupBy=fleet');
        assert.equal(calls[5].opts.headers.Authorization, 'Bearer test-token');
        assert.equal(calls[5].opts.method, 'GET');
    });

    it('fleets, stickers, and prospects service methods format endpoints and inject token correctly', async () => {
        const calls = [];
        const mockFetch = async (url, opts) => {
            calls.push({ url, opts });
            return {
                ok: true,
                status: 200,
                headers: new Headers({ 'content-type': 'application/json' }),
                json: async () => ({ success: true, data: {} }),
            };
        };

        const client = new ApiClient({ baseUrl: 'http://test.api', fetch: mockFetch });

        // Fleets
        await client.fleets.create('tok-1', { companyName: 'Acme Logistics' });
        assert.equal(calls[0].url, 'http://test.api/fleets');
        assert.equal(calls[0].opts.method, 'POST');
        assert.equal(calls[0].opts.headers.Authorization, 'Bearer tok-1');

        await client.fleets.sendOtp('tok-1', 12);
        assert.equal(calls[1].url, 'http://test.api/fleets/12/otp/send');
        assert.equal(calls[1].opts.method, 'POST');

        await client.fleets.verifyOtp('tok-1', 12, { code: '123456' });
        assert.equal(calls[2].url, 'http://test.api/fleets/12/otp/verify');
        assert.equal(calls[2].opts.method, 'POST');

        await client.fleets.recordConsent('tok-1', 12, { consentVersion: '1.0' });
        assert.equal(calls[3].url, 'http://test.api/fleets/12/consent');
        assert.equal(calls[3].opts.method, 'POST');

        await client.fleets.addVehicle('tok-1', 12, { plateNumber: 'LAG-123-XY' });
        assert.equal(calls[4].url, 'http://test.api/fleets/12/vehicles');
        assert.equal(calls[4].opts.method, 'POST');

        await client.fleets.addDriver('tok-1', 12, { fullName: 'Bello Dan', phone: '+2348011112233' });
        assert.equal(calls[5].url, 'http://test.api/fleets/12/drivers');
        assert.equal(calls[5].opts.method, 'POST');

        // Stickers
        await client.stickers.bind('tok-1', '023', { vehicleId: 44 });
        assert.equal(calls[6].url, 'http://test.api/stickers/023/bind');
        assert.equal(calls[6].opts.method, 'POST');

        // Prospects
        await client.prospects.getById('tok-1', 99);
        assert.equal(calls[7].url, 'http://test.api/prospects/99');
        assert.equal(calls[7].opts.method, 'GET');

        await client.prospects.list('tok-1', { stage: 'New' });
        assert.equal(calls[8].url, 'http://test.api/prospects?stage=New');
        assert.equal(calls[8].opts.method, 'GET');

        await client.prospects.create('tok-1', { companyName: 'Transit Ltd' });
        assert.equal(calls[9].url, 'http://test.api/prospects');
        assert.equal(calls[9].opts.method, 'POST');

        await client.prospects.update('tok-1', 99, { stage: 'Contacted' });
        assert.equal(calls[10].url, 'http://test.api/prospects/99');
        assert.equal(calls[10].opts.method, 'PATCH');

        await client.prospects.addActivity('tok-1', 99, { type: 'call', note: 'Discussed' });
        assert.equal(calls[11].url, 'http://test.api/prospects/99/activities');
        assert.equal(calls[11].opts.method, 'POST');

        await client.prospects.convert('tok-1', 99, {});
        assert.equal(calls[12].url, 'http://test.api/prospects/99/convert');
        assert.equal(calls[12].opts.method, 'POST');

        // Lookup
        await client.lookup.lookupSticker('tok-1', '023');
        assert.equal(calls[13].url, 'http://test.api/lookup/023');
        assert.equal(calls[13].opts.method, 'GET');

        await client.lookup.verifyPlateConfirm('tok-1', { sessionId: 'uuid-1', plateConfirm: '2XA' });
        assert.equal(calls[14].url, 'http://test.api/lookup/plate-confirm');
        assert.equal(calls[14].opts.method, 'POST');

        // Station
        await client.station.getPrices('tok-1');
        assert.equal(calls[15].url, 'http://test.api/station/prices');
        assert.equal(calls[15].opts.method, 'GET');

        await client.station.setPrice('tok-1', { product: 'PMS', pricePerLitre: 650 });
        assert.equal(calls[16].url, 'http://test.api/station/prices');
        assert.equal(calls[16].opts.method, 'PUT');

        await client.station.setCost('tok-1', { product: 'PMS', costPerLitre: 610 });
        assert.equal(calls[17].url, 'http://test.api/station/costs');
        assert.equal(calls[17].opts.method, 'PUT');

        await client.station.getPumps('tok-1');
        assert.equal(calls[18].url, 'http://test.api/station/pumps');
        assert.equal(calls[18].opts.method, 'GET');

        await client.station.createPump('tok-1', { pumpNumber: 3, product: 'PMS' });
        assert.equal(calls[19].url, 'http://test.api/station/pumps');
        assert.equal(calls[19].opts.method, 'POST');

        await client.station.getTanks('tok-1');
        assert.equal(calls[20].url, 'http://test.api/station/tanks');
        assert.equal(calls[20].opts.method, 'GET');

        await client.station.createTank('tok-1', { name: 'Tank 3', product: 'PMS', capacityLitres: 33000 });
        assert.equal(calls[21].url, 'http://test.api/station/tanks');
        assert.equal(calls[21].opts.method, 'POST');

        await client.station.getAttendants('tok-1');
        assert.equal(calls[22].url, 'http://test.api/station/attendants');
        assert.equal(calls[22].opts.method, 'GET');

        await client.station.createAttendant('tok-1', { fullName: 'Musa Attendant', phone: '+2348011223344' });
        assert.equal(calls[23].url, 'http://test.api/station/attendants');
        assert.equal(calls[23].opts.method, 'POST');

        // Loyalty Rules & Audit Logs
        await client.loyaltyRules.getRules('tok-1');
        assert.equal(calls[24].url, 'http://test.api/loyalty-rules');
        assert.equal(calls[24].opts.method, 'GET');

        await client.loyaltyRules.updateRule('tok-1', { product: 'PMS', thresholdLitres: 100, voucherLitres: 5 });
        assert.equal(calls[25].url, 'http://test.api/loyalty-rules');
        assert.equal(calls[25].opts.method, 'PUT');

        await client.auditLogs.list('tok-1', { limit: 20 });
        assert.equal(calls[26].url, 'http://test.api/audit-logs?limit=20');
        assert.equal(calls[26].opts.method, 'GET');

        // Stickers Ranges & Status
        await client.stickers.registerRanges('tok-1', { startNumber: 100, endNumber: 200, batchLabel: 'Batch 1' });
        assert.equal(calls[27].url, 'http://test.api/stickers/ranges');
        assert.equal(calls[27].opts.method, 'POST');

        await client.stickers.updateStatus('tok-1', '042', { status: 'void', reason: 'Damaged' });
        assert.equal(calls[28].url, 'http://test.api/stickers/042/status');
        assert.equal(calls[28].opts.method, 'PATCH');

        // Readings
        await client.readings.getDaily('tok-1', { date: '2026-11-20' });
        assert.equal(calls[29].url, 'http://test.api/readings?date=2026-11-20');
        assert.equal(calls[29].opts.method, 'GET');

        await client.readings.recordDaily('tok-1', { date: '2026-11-20', pumpReadings: [] });
        assert.equal(calls[30].url, 'http://test.api/readings/daily');
        assert.equal(calls[30].opts.method, 'POST');

        await client.readings.updateOpening('tok-1', 'pump', 1, { openingMeter: 12000, reason: 'Calibration' });
        assert.equal(calls[31].url, 'http://test.api/readings/pump/1');
        assert.equal(calls[31].opts.method, 'PATCH');

        // Offline
        await client.offline.getStickerCache('tok-1', '"etag-123"');
        assert.equal(calls[32].url, 'http://test.api/offline/sticker-cache');
        assert.equal(calls[32].opts.method, 'GET');
        assert.equal(calls[32].opts.headers['If-None-Match'], '"etag-123"');
    });

    it('handles withMeta: true on 200 and conditional 304 responses (Layer W4)', async () => {
        let returnStatus = 200;
        let returnHeaders = new Headers({ 'content-type': 'application/json', etag: '"etag-meta-test"' });

        const client = new ApiClient({
            baseUrl: 'http://test.api',
            fetch: async () => ({
                ok: returnStatus === 200,
                status: returnStatus,
                headers: returnHeaders,
                text: async () => JSON.stringify({ success: true, count: 5 }),
                json: async () => ({ success: true, count: 5 }),
            }),
        });

        // 1. 200 with withMeta: true returns data, etag, status, and notModified: false
        const res200 = await client.get('/offline/sticker-cache', { withMeta: true });
        assert.equal(res200.notModified, false);
        assert.equal(res200.status, 200);
        assert.equal(res200.etag, '"etag-meta-test"');
        assert.equal(res200.data.count, 5);

        // 2. 304 with withMeta: true returns notModified: true, status: 304, and etag
        returnStatus = 304;
        returnHeaders = new Headers({ etag: '"etag-meta-test"' });
        const res304 = await client.get('/offline/sticker-cache', { withMeta: true });
        assert.equal(res304.notModified, true);
        assert.equal(res304.status, 304);
        assert.equal(res304.etag, '"etag-meta-test"');
        assert.equal(res304.data, null);

        // 3. 304 without withMeta throws ApiError with status 304
        await assert.rejects(
            async () => client.get('/offline/sticker-cache'),
            (err) => err.statusCode === 304 && err.message === 'Not Modified'
        );
    });
});
