import express from 'express';
import defaultOfflineController from '../controllers/offline.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createOfflineRouter(offlineController = defaultOfflineController) {
    const router = express.Router();

    const requireSupervisorStaff = [
        requireAuth,
        requireRole('supervisor', 'manager', 'admin'),
    ];

    // Minimal active sticker cache with ETag (PRD F15-AC1, D13)
    router.get('/offline/sticker-cache', requireSupervisorStaff, (req, res) => offlineController.getStickerCache(req, res));

    // Batch sync of offline fills (PRD F15-AC3..AC6, D13)
    router.post('/sync', requireSupervisorStaff, (req, res) => offlineController.syncPurchases(req, res));

    return router;
}

export const defaultOfflineRouter = createOfflineRouter();
export default defaultOfflineRouter;
