import defaultApiClient from '../services/apiClient.js';
import { getSessionToken } from '../middleware/auth.js';

export function createHomeController(apiClient = defaultApiClient) {
    return {
        async showHome(req, res) {
            const user = req.session?.user || null;
            const token = getSessionToken(req);

            let volumeWatchUncontacted = 0;
            let fillsToReview = 0;
            const offlineQueuedFills = 0; // Populated client-side from IndexedDB in offline.js (PRD F15)

            // Managers and Admins monitor Volume Watch and pending offline review queue (PRD Section 9, F14-AC5, F15-AC4)
            if (user && (user.role === 'manager' || user.role === 'admin') && token) {
                try {
                    const [vwResult, reviewResult] = await Promise.allSettled([
                        apiClient.reports.getVolumeWatchBadge(token),
                        apiClient.purchases.getReviewQueue(token, { limit: 1 }),
                    ]);

                    if (vwResult.status === 'fulfilled' && vwResult.value) {
                        volumeWatchUncontacted = Math.max(0, Number(vwResult.value.uncontacted48hCount) || 0);
                    } else if (vwResult.status === 'rejected') {
                        // eslint-disable-next-line no-console
                        console.warn('[FCPB-web] Failed to fetch Volume Watch badge count:', vwResult.reason?.message);
                    }

                    if (reviewResult.status === 'fulfilled' && reviewResult.value) {
                        const totalFills = reviewResult.value.total !== undefined
                            ? Number(reviewResult.value.total) || 0
                            : (Number(reviewResult.value.count) || 0);
                        fillsToReview = Math.max(0, totalFills);
                    } else if (reviewResult.status === 'rejected') {
                        // eslint-disable-next-line no-console
                        console.warn('[FCPB-web] Failed to fetch Review Queue badge count:', reviewResult.reason?.message);
                    }
                } catch (err) {
                    // eslint-disable-next-line no-console
                    console.warn('[FCPB-web] Unexpected error fetching manager dashboard badges:', err.message);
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
