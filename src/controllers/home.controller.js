import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';
import { adminStationQuery, apiRequestOptions, clearExpiredSession } from '../utils/stationContext.js';
import logger from '../utils/logger.js';
import { isManagerOrAbove } from '../utils/roles.js';

export function createHomeController(apiClient = defaultApiClient) {
    return {
        async showHome(req, res) {
            const user = req.session?.user || null;
            if (user?.role === 'superadmin') {
                // PRD v1.6 D32 & D34: Super Admin operates from /platform, never the green forecourt screen.
                return res.redirect('/platform');
            }
            const token = getSessionToken(req);

            // null means "could not load": the page shows "unavailable" rather than a
            // misleading 0, and still renders (documented default, Rule 3).
            let volumeWatchUncontacted = 0;
            let fillsToReview = 0;
            const offlineQueuedFills = 0; // Populated client-side from IndexedDB in offline.js (PRD F15)

            // Managers and Admins monitor Volume Watch and pending offline review queue (PRD Section 9, F14-AC5, F15-AC4)
            if (user && isManagerOrAbove(user.role) && token) {
                const scopeQuery = adminStationQuery(req);
                const reqOpts = apiRequestOptions(req);
                try {
                    const [vwResult, reviewResult] = await Promise.allSettled([
                        apiClient.reports.getVolumeWatchBadge(token, scopeQuery, reqOpts),
                        apiClient.purchases.getReviewQueue(token, { ...scopeQuery, limit: 1 }, reqOpts),
                    ]);

                    // Never mask 401 token expiry as "unavailable" when stationContext cache is warm
                    if (
                        (vwResult.status === 'rejected' && vwResult.reason?.statusCode === 401)
                        || (reviewResult.status === 'rejected' && reviewResult.reason?.statusCode === 401)
                    ) {
                        clearExpiredSession(req.session);
                        return res.redirect('/login');
                    }

                    if (vwResult.status === 'fulfilled' && vwResult.value) {
                        volumeWatchUncontacted = Math.max(0, Number(vwResult.value.uncontacted48hCount) || 0);
                    } else if (vwResult.status === 'rejected') {
                        volumeWatchUncontacted = null;
                        logger.warn('home: Volume Watch badge unavailable', { requestId: req.id, err: vwResult.reason });
                    }

                    if (reviewResult.status === 'fulfilled' && reviewResult.value) {
                        const totalFills = reviewResult.value.total !== undefined
                            ? Number(reviewResult.value.total) || 0
                            : (Number(reviewResult.value.count) || 0);
                        fillsToReview = Math.max(0, totalFills);
                    } else if (reviewResult.status === 'rejected') {
                        fillsToReview = null;
                        logger.warn('home: review queue badge unavailable', { requestId: req.id, err: reviewResult.reason });
                    }
                } catch (err) {
                    // Only a bug in the result handling above can land here (allSettled never rejects).
                    volumeWatchUncontacted = null;
                    fillsToReview = null;
                    logger.error('home: badge handling failed', { requestId: req.id, err });
                }
            }

            res.render('home', {
                title: 'Forecourt Dashboard | Fuel Fleet Loyalty',
                user,
                badges: {
                    volumeWatchUncontacted,
                    fillsToReview,
                    offlineQueuedFills,
                },
            });
        },
    };
}

export const defaultHomeController = createHomeController();
export default defaultHomeController;
