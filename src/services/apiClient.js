import config from '../config/env.js';

const enc = (val) => encodeURIComponent(String(val));

export class ApiError extends Error {
    constructor(message, statusCode, details = null, raw = null) {
        super(message);
        this.name = 'ApiError';
        this.statusCode = statusCode;
        this.details = details;
        this.raw = raw;
    }

    get code() {
        return (this.raw && typeof this.raw === 'object' && this.raw.code) ? this.raw.code : null;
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
            requestId = null,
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

        if (requestId) {
            requestHeaders['X-Request-Id'] = String(requestId);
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
                    headers: response.headers || null,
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
            login: (phone, password, opts = {}) => this.post('/auth/login', { phone, password }, opts),
            verifySuperAdminOtp: (challengeToken, otp, opts = {}) => this.post('/auth/superadmin/verify-otp', { challengeToken, otp }, opts),
            changePassword: (token, data, opts = {}) => this.post('/auth/change-password', data, { ...opts, token }),
            me: (token, opts = {}) => this.get('/auth/me', { ...opts, token }),
            refresh: (refreshToken, opts = {}) => this.post('/auth/refresh', {}, {
                ...opts,
                headers: { ...(opts?.headers || {}), Cookie: `refreshToken=${refreshToken}` },
            }),
            logout: (token, opts = {}) => this.post('/auth/logout', {}, { ...opts, token }),
        };
    }

    get health() {
        return (opts = {}) => this.get('/health', opts);
    }

    get stations() {
        return {
            list: (token, opts = {}) => this.get('/stations', { ...opts, token }),
            getById: (token, id, opts = {}) => this.get(`/stations/${enc(id)}`, { ...opts, token }),
            create: (token, data, opts = {}) => this.post('/stations', data, { ...opts, token }),
            update: (token, id, data, opts = {}) => this.patch(`/stations/${enc(id)}`, data, { ...opts, token }),
        };
    }

    get staff() {
        return {
            list: (token, query = null, opts = {}) => this.get('/staff', { ...opts, token, query }),
            create: (token, data, opts = {}) => this.post('/staff', data, { ...opts, token }),
            update: (token, id, data, opts = {}) => this.patch(`/staff/${enc(id)}`, data, { ...opts, token }),
        };
    }

    get campaigns() {
        return {
            list: (token, query = null, opts = {}) => this.get('/campaigns', { ...opts, token, query }),
            getById: (token, id, query = null, opts = {}) => this.get(`/campaigns/${enc(id)}`, { ...opts, token, query }),
            create: (token, data, query = null, opts = {}) => this.post('/campaigns', data, { ...opts, token, query }),
            update: (token, id, data, query = null, opts = {}) => this.patch(`/campaigns/${enc(id)}`, data, { ...opts, token, query }),
            getSummary: (token, id, query = null, opts = {}) => this.get(`/campaigns/${enc(id)}/summary`, { ...opts, token, query }),
        };
    }

    get reports() {
        return {
            getVolumeWatchBadge: (token, query = null, opts = {}) => this.get('/reports/volume-watch/badge', { ...opts, token, query }),
            getVolumeWatch: (token, query = null, opts = {}) => this.get('/reports/volume-watch', { ...opts, token, query }),
            getTopCustomers: (token, query = null, opts = {}) => this.get('/reports/top-customers', { ...opts, token, query }),
            getDailySummary: (token, query = null, opts = {}) => this.get('/reports/daily', { ...opts, token, query }),
            getVolumeVsBaseline: (token, query = null, opts = {}) => this.get('/reports/volume-vs-baseline', { ...opts, token, query }),
        };
    }

    get purchases() {
        return {
            getReviewQueue: (token, query = null, opts = {}) => this.get('/purchases/review', { ...opts, token, query }),
            reviewPurchase: (token, id, data, query = null, opts = {}) => this.post(`/purchases/${enc(id)}/review`, data, { ...opts, token, query }),
            voidPurchase: (token, id, data, query = null, opts = {}) => this.post(`/purchases/${enc(id)}/void`, data, { ...opts, token, query }),
            createPurchase: (token, data, query = null, opts = {}) => this.post('/purchases', data, { ...opts, token, query }),
            syncPurchases: (token, data, query = null, opts = {}) => this.post('/purchases/sync', data, { ...opts, token, query }),
            listPurchases: (token, query = null, opts = {}) => this.get('/purchases', { ...opts, token, query }),
        };
    }

    get fleets() {
        return {
            create: (token, data, query = null, opts = {}) => this.post('/fleets', data, { ...opts, token, query }),
            list: (token, query = null, opts = {}) => this.get('/fleets', { ...opts, token, query }),
            getById: (token, id, opts = {}) => this.get(`/fleets/${enc(id)}`, { ...opts, token }),
            sendOtp: (token, id, opts = {}) => this.post(`/fleets/${enc(id)}/otp/send`, {}, { ...opts, token }),
            verifyOtp: (token, id, data, opts = {}) => this.post(`/fleets/${enc(id)}/otp/verify`, data, { ...opts, token }),
            recordConsent: (token, id, data, opts = {}) => this.post(`/fleets/${enc(id)}/consent`, data, { ...opts, token }),
            addVehicle: (token, id, data, opts = {}) => this.post(`/fleets/${enc(id)}/vehicles`, data, { ...opts, token }),
            addDriver: (token, id, data, opts = {}) => this.post(`/fleets/${enc(id)}/drivers`, data, { ...opts, token }),
            listContacts: (token, id, opts = {}) => this.get(`/fleets/${enc(id)}/contacts`, { ...opts, token }),
            logContact: (token, id, data, query = null, opts = {}) => this.post(`/fleets/${enc(id)}/contacts`, data, { ...opts, token, query }),
            sendWinBackSms: (token, id, data = {}, query = null, opts = {}) => this.post(`/fleets/${enc(id)}/win-back-sms`, data, { ...opts, token, query }),
        };
    }

    get stickers() {
        return {
            bind: (token, number, data, opts = {}) => this.post(`/stickers/${enc(number)}/bind`, data, { ...opts, token }),
            getByNumber: (token, number, opts = {}) => this.get(`/stickers/${enc(number)}`, { ...opts, token }),
            list: (token, query = null, opts = {}) => this.get('/stickers', { ...opts, token, query }),
            registerRanges: (token, data, opts = {}) => this.post('/stickers/ranges', data, { ...opts, token }),
            updateStatus: (token, number, data, opts = {}) => this.patch(`/stickers/${enc(number)}/status`, data, { ...opts, token }),
        };
    }

    get loyaltyRules() {
        return {
            getRules: (token, query = null, opts = {}) => this.get('/loyalty-rules', { ...opts, token, query }),
            updateRule: (token, data, query = null, opts = {}) => this.put('/loyalty-rules', data, { ...opts, token, query }),
        };
    }

    get auditLogs() {
        return {
            list: (token, query = null, opts = {}) => this.get('/audit-logs', { ...opts, token, query }),
        };
    }

    get prospects() {
        return {
            list: (token, query = null, opts = {}) => this.get('/prospects', { ...opts, token, query }),
            getById: (token, id, query = null, opts = {}) => this.get(`/prospects/${enc(id)}`, { ...opts, token, query }),
            create: (token, data, query = null, opts = {}) => this.post('/prospects', data, { ...opts, token, query }),
            update: (token, id, data, query = null, opts = {}) => this.patch(`/prospects/${enc(id)}`, data, { ...opts, token, query }),
            addActivity: (token, id, data, query = null, opts = {}) => this.post(`/prospects/${enc(id)}/activities`, data, { ...opts, token, query }),
            convert: (token, id, data, query = null, opts = {}) => this.post(`/prospects/${enc(id)}/convert`, data, { ...opts, token, query }),
        };
    }

    get lookup() {
        return {
            lookupSticker: (token, stickerNumber, query = null, opts = {}) => this.get(`/lookup/${enc(stickerNumber)}`, { ...opts, token, query }),
            lookupByQr: (token, qrToken, query = null, opts = {}) => this.get(`/lookup/qr/${enc(qrToken)}`, { ...opts, token, query }),
            verifyPlateConfirm: (token, data, opts = {}) => this.post('/lookup/plate-confirm', data, { ...opts, token }),
        };
    }

    get station() {
        return {
            getOwn: (token, query = null, opts = {}) => this.get('/station', { ...opts, token, query }),
            getPrices: (token, query = null, opts = {}) => this.get('/station/prices', { ...opts, token, query }),
            setPrice: (token, data, query = null, opts = {}) => this.put('/station/prices', data, { ...opts, token, query }),
            setCost: (token, data, query = null, opts = {}) => this.put('/station/costs', data, { ...opts, token, query }),
            getPumps: (token, query = null, opts = {}) => this.get('/station/pumps', { ...opts, token, query }),
            createPump: (token, data, query = null, opts = {}) => this.post('/station/pumps', data, { ...opts, token, query }),
            getAttendants: (token, query = null, opts = {}) => this.get('/station/attendants', { ...opts, token, query }),
            createAttendant: (token, data, query = null, opts = {}) => this.post('/station/attendants', data, { ...opts, token, query }),
            getTanks: (token, query = null, opts = {}) => this.get('/station/tanks', { ...opts, token, query }),
            createTank: (token, data, query = null, opts = {}) => this.post('/station/tanks', data, { ...opts, token, query }),
        };
    }

    get readings() {
        return {
            getDaily: (token, query = null, opts = {}) => this.get('/readings', { ...opts, token, query }),
            recordDaily: (token, data, query = null, opts = {}) => this.post('/readings/daily', data, { ...opts, token, query }),
            updateOpening: (token, type, id, data, query = null, opts = {}) => this.patch(`/readings/${enc(type)}/${enc(id)}`, data, { ...opts, token, query }),
        };
    }

    get offline() {
        return {
            getStickerCache: (token, ifNoneMatch = null, opts = {}) => this.get('/offline/sticker-cache', {
                ...opts,
                token,
                headers: { ...(opts?.headers || {}), ...(ifNoneMatch ? { 'If-None-Match': ifNoneMatch } : {}) },
                withMeta: true,
            }),
        };
    }

    get platform() {
        return {
            me: (token, opts = {}) => this.get('/platform/me', { ...opts, token }),
            reauth: (token, password, opts = {}) => this.post('/platform/reauth', { password }, { ...opts, token }),
            getHealth: (token, opts = {}) => this.get('/platform/health', { ...opts, token }),
            getSmsHealth: (token, opts = {}) => this.get('/platform/health/sms', { ...opts, token }),
            retrySms: (token, id, opts = {}) => this.post(`/platform/health/sms/${enc(id)}/retry`, {}, { ...opts, token }),
            getOfflineHealth: (token, opts = {}) => this.get('/platform/health/offline', { ...opts, token }),
            getConfig: (token, opts = {}) => this.get('/platform/health/config', { ...opts, token }),
            listUsers: (token, query = null, opts = {}) => this.get('/platform/users', { ...opts, token, query }),
            getUser: (token, id, opts = {}) => this.get(`/platform/users/${enc(id)}`, { ...opts, token }),
            createUser: (token, data, opts = {}) => this.post('/platform/users', data, { ...opts, token }),
            updateUserRoleStation: (token, id, data, opts = {}) => this.patch(`/platform/users/${enc(id)}/role-station`, data, { ...opts, token }),
            setUserStatus: (token, id, data, opts = {}) => this.post(`/platform/users/${enc(id)}/status`, data, { ...opts, token }),
            resetUserPassword: (token, id, data, opts = {}) => this.post(`/platform/users/${enc(id)}/reset-password`, data, { ...opts, token }),
            forceLogoutUser: (token, id, data, opts = {}) => this.post(`/platform/users/${enc(id)}/force-logout`, data, { ...opts, token }),
            unlockUser: (token, id, data, opts = {}) => this.post(`/platform/users/${enc(id)}/unlock`, data, { ...opts, token }),
            listStations: (token, opts = {}) => this.get('/platform/stations', { ...opts, token }),
            setStationStatus: (token, id, data, opts = {}) => this.post(`/platform/stations/${enc(id)}/status`, data, { ...opts, token }),
            getStationView: (token, id, query = null, opts = {}) => this.get(`/platform/stations/${enc(id)}/view`, {
                ...opts,
                token,
                query,
                headers: { ...(opts?.headers || {}), 'X-Platform-View': 'readonly' },
            }),
            getOverview: (token, query = null, opts = {}) => this.get('/platform/overview', { ...opts, token, query }),
            getLiveFills: (token, query = null, opts = {}) => this.get('/platform/fills/live', { ...opts, token, query }),
            searchAudit: (token, query = null, opts = {}) => this.get('/platform/security/audit', { ...opts, token, query }),
            exportAuditCsv: (token, query = null, opts = {}) => this.get('/platform/security/audit/export', {
                // 30s timeout for up to 10,000 joined & sanitized audit rows (PA6-AC1).
                timeout: 30000,
                ...opts,
                token,
                query,
                headers: { ...(opts?.headers || {}), Accept: 'text/csv' },
                withMeta: true,
            }),
            getLoginActivity: (token, query = null, opts = {}) => this.get('/platform/security/logins', { ...opts, token, query }),
            getRiskSignals: (token, opts = {}) => this.get('/platform/security/risk-signals', { ...opts, token }),
            getSettings: (token, opts = {}) => this.get('/platform/settings', { ...opts, token }),
            updateSettings: (token, data, opts = {}) => this.patch('/platform/settings', data, { ...opts, token }),
        };
    }
}

export const defaultApiClient = new ApiClient();
export default defaultApiClient;
