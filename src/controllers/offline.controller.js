import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import { adminStationQuery, apiRequestOptions } from '../utils/stationContext.js';
import logger from '../utils/logger.js';

export function createOfflineController(apiClient = defaultApiClient) {
    return {
        /**
         * Offline Sticker Cache Proxy (PRD F15-AC1, D13)
         * GET /offline/sticker-cache
         * Forwards ETag and supports HTTP 304 conditional responses.
         */
        async getStickerCache(req, res) {
            const token = getSessionToken(req);
            const ifNoneMatch = req.headers['if-none-match'] || null;

            try {
                const apiRes = await apiClient.offline.getStickerCache(token, ifNoneMatch, apiRequestOptions(req));

                // If API returned 304 Not Modified
                if (apiRes?.notModified || apiRes?.status === 304) {
                    if (apiRes.etag) {
                        res.setHeader('ETag', apiRes.etag);
                    }
                    res.setHeader('Cache-Control', 'private, must-revalidate');
                    return res.status(304).end();
                }

                if (apiRes?.etag) {
                    res.setHeader('ETag', apiRes.etag);
                }
                res.setHeader('Cache-Control', 'private, must-revalidate');

                const payload = apiRes?.data;
                const data = (payload && typeof payload === 'object' && payload.data) ? payload.data : (payload || {});
                return res.status(200).json({
                    success: true,
                    data,
                });
            } catch (err) {
                if (err.statusCode === 304) {
                    return res.status(304).end();
                }
                const statusCode = err.statusCode || 500;
                if (statusCode >= 500) {
                    logger.warn('offline.getStickerCache: upstream API failure', { requestId: req.id, statusCode, err });
                }
                return res.status(statusCode).json({
                    success: false,
                    error: err.message || 'Failed to retrieve offline sticker cache.',
                });
            }
        },

        /**
         * Offline Purchases Batch Sync Proxy (PRD F15-AC3..AC6, D13)
         * POST /sync
         * Synchronizes up to 50 queued offline fills to API.
         */
        async syncPurchases(req, res) {
            const token = getSessionToken(req);
            const items = req.body?.items;

            if (!Array.isArray(items) || items.length === 0) {
                return res.status(400).json({
                    success: false,
                    error: 'Items array is required and must not be empty.',
                });
            }

            if (items.length > 50) {
                return res.status(400).json({
                    success: false,
                    error: 'Batch size exceeds maximum limit of 50 offline items (PRD F15).',
                });
            }

            const hasInvalidItem = items.some((item) => !item || typeof item !== 'object' || typeof item.clientUuid !== 'string' || !item.clientUuid.trim());
            if (hasInvalidItem) {
                return res.status(400).json({
                    success: false,
                    error: 'Each item in the sync batch must be an object with a valid clientUuid string.',
                });
            }

            try {
                const apiRes = await apiClient.purchases.syncPurchases(
                    token,
                    { items },
                    adminStationQuery(req),
                    apiRequestOptions(req),
                );
                const result = apiRes?.data || apiRes || {};

                return res.status(200).json({
                    success: true,
                    data: result,
                });
            } catch (err) {
                const statusCode = err.statusCode || 500;
                if (statusCode >= 500) {
                    logger.warn('offline.syncPurchases: upstream API failure', { requestId: req.id, statusCode, err });
                }
                return res.status(statusCode).json({
                    success: false,
                    error: err.message || 'Failed to synchronize offline purchases.',
                });
            }
        },
    };
}

export const defaultOfflineController = createOfflineController();
export default defaultOfflineController;
