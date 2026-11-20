import config from '../config/env.js';

export class ApiError extends Error {
    constructor(message, statusCode, details = null, raw = null) {
        super(message);
        this.name = 'ApiError';
        this.statusCode = statusCode;
        this.details = details;
        this.raw = raw;
    }

    get isNotFound() {
        return this.statusCode === 404;
    }

    get isUnauthorized() {
        return this.statusCode === 401;
    }

    get isForbidden() {
        return this.statusCode === 403;
    }

    get isConflict() {
        return this.statusCode === 409;
    }

    get isValidationError() {
        return this.statusCode === 400 || this.statusCode === 422;
    }
}

export class ApiClient {
    constructor(options = {}) {
        this.baseUrl = (options.baseUrl || config.apiBaseUrl).replace(/\/+$/, '');
        this.timeoutMs = options.timeoutMs || config.apiTimeoutMs;
        // Injected fetch function (useful for mocking in unit tests)
        this._fetch = options.fetch || globalThis.fetch;
    }

    async request(endpoint, options = {}) {
        const {
            method = 'GET',
            data = null,
            token = null,
            query = null,
            headers = {},
            timeout = this.timeoutMs,
        } = options;

        let url = `${this.baseUrl}${endpoint.startsWith('/') ? endpoint : `/${endpoint}`}`;

        if (query && Object.keys(query).length > 0) {
            const searchParams = new URLSearchParams();
            for (const [key, val] of Object.entries(query)) {
                if (val !== undefined && val !== null && val !== '') {
                    searchParams.append(key, String(val));
                }
            }
            const qs = searchParams.toString();
            if (qs) {
                url += (url.includes('?') ? '&' : '?') + qs;
            }
        }

        const requestHeaders = {
            Accept: 'application/json',
            ...headers,
        };

        if (token) {
            requestHeaders.Authorization = `Bearer ${token}`;
        }

        let body = null;
        if (data !== null && data !== undefined) {
            if (typeof data === 'object') {
                requestHeaders['Content-Type'] = 'application/json';
                body = JSON.stringify(data);
            } else {
                body = String(data);
            }
        }

        // Use native AbortSignal.timeout (PRD Section 9, Rule 7: 10s ceiling on cellular forecourt 3G)
        const signal = AbortSignal.timeout(timeout);

        try {
            const response = await this._fetch(url, {
                method,
                headers: requestHeaders,
                body,
                signal,
            });

            const etag = response.headers?.get?.('etag') || response.headers?.get?.('ETag') || null;

            if (response.status === 304) {
                if (options.withMeta) {
                    return { notModified: true, status: 304, etag, data: null };
                }
                throw new ApiError('Not Modified', 304);
            }

            const contentType = response.headers?.get?.('content-type') || '';
            let responseData = null;

            if (contentType.includes('application/json')) {
                responseData = await response.json().catch(() => null);
            } else if (typeof response.text === 'function') {
                responseData = await response.text().catch(() => null);
            }

            if (!response.ok) {
                const message = (responseData && typeof responseData === 'object' && (responseData.message || responseData.error))
                    ? (responseData.message || responseData.error)
                    : `API request failed with status ${response.status}`;

                const details = (responseData && typeof responseData === 'object' && (responseData.details || responseData.errors))
                    || null;

                throw new ApiError(message, response.status, details, responseData);
            }

            if (options.withMeta) {
                return {
                    data: responseData,
                    etag,
                    status: response.status,
                    notModified: false,
                };
            }

            return responseData;
        } catch (err) {
            // Check for both AbortError and native Node TimeoutError
            if (err.name === 'AbortError' || err.name === 'TimeoutError' || err.code === 23) {
                throw new ApiError(`API request timed out after ${timeout}ms`, 504);
            }
            if (err instanceof ApiError) {
                throw err;
            }
            throw new ApiError(`Network or connection error: ${err.message}`, 503, null, err);
        }
    }

    get(endpoint, options = {}) {
        return this.request(endpoint, { ...options, method: 'GET' });
    }

    post(endpoint, data = null, options = {}) {
        return this.request(endpoint, { ...options, method: 'POST', data });
    }

    patch(endpoint, data = null, options = {}) {
        return this.request(endpoint, { ...options, method: 'PATCH', data });
    }

    put(endpoint, data = null, options = {}) {
        return this.request(endpoint, { ...options, method: 'PUT', data });
    }

    delete(endpoint, options = {}) {
        return this.request(endpoint, { ...options, method: 'DELETE' });
    }

    // High-level service methods
    get auth() {
        return {
            login: (phone, password) => this.post('/auth/login', { phone, password }),
            me: (token) => this.get('/auth/me', { token }),
            refresh: (refreshToken) => this.post('/auth/refresh', {}, {
                headers: { Cookie: `refreshToken=${refreshToken}` },
            }),
            logout: (token) => this.post('/auth/logout', {}, { token }),
        };
    }

    get health() {
        return () => this.get('/health');
    }

    get reports() {
        return {
            getVolumeWatchBadge: (token) => this.get('/reports/volume-watch/badge', { token }),
            getVolumeWatch: (token, query) => this.get('/reports/volume-watch', { token, query }),
            getTopCustomers: (token, query) => this.get('/reports/top-customers', { token, query }),
            getDailySummary: (token, query) => this.get('/reports/daily', { token, query }),
            getVolumeVsBaseline: (token, query) => this.get('/reports/volume-vs-baseline', { token, query }),
        };
    }

    get purchases() {
        return {
            getReviewQueue: (token, query) => this.get('/purchases/review', { token, query }),
            reviewPurchase: (token, id, data) => this.post(`/purchases/${id}/review`, data, { token }),
            voidPurchase: (token, id, data) => this.post(`/purchases/${id}/void`, data, { token }),
            createPurchase: (token, data) => this.post('/purchases', data, { token }),
            syncPurchases: (token, data) => this.post('/purchases/sync', data, { token }),
            listPurchases: (token, query) => this.get('/purchases', { token, query }),
        };
    }

    get fleets() {
        return {
            create: (token, data) => this.post('/fleets', data, { token }),
            list: (token, query) => this.get('/fleets', { token, query }),
            getById: (token, id) => this.get(`/fleets/${id}`, { token }),
            sendOtp: (token, id) => this.post(`/fleets/${id}/otp/send`, {}, { token }),
            verifyOtp: (token, id, data) => this.post(`/fleets/${id}/otp/verify`, data, { token }),
            recordConsent: (token, id, data) => this.post(`/fleets/${id}/consent`, data, { token }),
            addVehicle: (token, id, data) => this.post(`/fleets/${id}/vehicles`, data, { token }),
            addDriver: (token, id, data) => this.post(`/fleets/${id}/drivers`, data, { token }),
            listContacts: (token, id) => this.get(`/fleets/${id}/contacts`, { token }),
            logContact: (token, id, data) => this.post(`/fleets/${id}/contacts`, data, { token }),
        };
    }

    get stickers() {
        return {
            bind: (token, number, data) => this.post(`/stickers/${number}/bind`, data, { token }),
            getByNumber: (token, number) => this.get(`/stickers/${number}`, { token }),
            list: (token, query) => this.get('/stickers', { token, query }),
            registerRanges: (token, data) => this.post('/stickers/ranges', data, { token }),
            updateStatus: (token, number, data) => this.patch(`/stickers/${number}/status`, data, { token }),
        };
    }

    get loyaltyRules() {
        return {
            getRules: (token) => this.get('/loyalty-rules', { token }),
            updateRule: (token, data) => this.put('/loyalty-rules', data, { token }),
        };
    }

    get auditLogs() {
        return {
            list: (token, query) => this.get('/audit-logs', { token, query }),
        };
    }

    get prospects() {
        return {
            list: (token, query) => this.get('/prospects', { token, query }),
            getById: (token, id) => this.get(`/prospects/${id}`, { token }),
            create: (token, data) => this.post('/prospects', data, { token }),
            update: (token, id, data) => this.patch(`/prospects/${id}`, data, { token }),
            addActivity: (token, id, data) => this.post(`/prospects/${id}/activities`, data, { token }),
            convert: (token, id, data) => this.post(`/prospects/${id}/convert`, data, { token }),
        };
    }

    get lookup() {
        return {
            lookupSticker: (token, stickerNumber) => this.get(`/lookup/${stickerNumber}`, { token }),
            lookupByQr: (token, qrToken) => this.get(`/lookup/qr/${qrToken}`, { token }),
            verifyPlateConfirm: (token, data) => this.post('/lookup/plate-confirm', data, { token }),
        };
    }

    get station() {
        return {
            getPrices: (token) => this.get('/station/prices', { token }),
            setPrice: (token, data) => this.put('/station/prices', data, { token }),
            setCost: (token, data) => this.put('/station/costs', data, { token }),
            getPumps: (token) => this.get('/station/pumps', { token }),
            createPump: (token, data) => this.post('/station/pumps', data, { token }),
            getAttendants: (token) => this.get('/station/attendants', { token }),
            createAttendant: (token, data) => this.post('/station/attendants', data, { token }),
            getTanks: (token) => this.get('/station/tanks', { token }),
            createTank: (token, data) => this.post('/station/tanks', data, { token }),
        };
    }

    get readings() {
        return {
            getDaily: (token, query) => this.get('/readings', { token, query }),
            recordDaily: (token, data) => this.post('/readings/daily', data, { token }),
            updateOpening: (token, type, id, data) => this.patch(`/readings/${type}/${id}`, data, { token }),
        };
    }

    get offline() {
        return {
            getStickerCache: (token, ifNoneMatch = null) => this.get('/offline/sticker-cache', {
                token,
                headers: ifNoneMatch ? { 'If-None-Match': ifNoneMatch } : {},
                withMeta: true,
            }),
        };
    }
}

export const defaultApiClient = new ApiClient();
export default defaultApiClient;
