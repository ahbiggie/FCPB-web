import express from 'express';
import defaultManagerController from '../controllers/manager.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createManagerRouter(managerController = defaultManagerController) {
    const router = express.Router();

    const requireManagerStaff = [
        requireAuth,
        requireRole('manager', 'admin'),
    ];

    // Manager Daily Meter Close (PRD F13-AC1..AC4, D15)
    router.get('/readings/daily', requireManagerStaff, (req, res) => managerController.showDailyReadings(req, res));
    router.post('/readings/daily', requireManagerStaff, (req, res) => managerController.handleRecordDailyReadings(req, res));

    // Today Forecourt Summary (PRD F10-AC1..AC4)
    router.get('/today', requireManagerStaff, (req, res) => managerController.showTodaySummary(req, res));

    // Volume Watch Outreach Dashboard & Contact Logging (PRD F14-AC1..AC5, D16)
    router.get('/volume-watch', requireManagerStaff, (req, res) => managerController.showVolumeWatch(req, res));
    router.post('/volume-watch/contact', requireManagerStaff, (req, res) => managerController.handleLogFleetContact(req, res));

    // Offline & Flagged Purchases Review Queue (PRD F15-AC4)
    router.get('/review-queue', requireManagerStaff, (req, res) => managerController.showReviewQueue(req, res));
    router.post('/review-queue/:id', requireManagerStaff, (req, res) => managerController.handleReviewPurchase(req, res));

    // Volume vs Baseline Comparison Report (PRD F13-AC7)
    router.get('/reports/volume-vs-baseline', requireManagerStaff, (req, res) => managerController.showVolumeVsBaseline(req, res));

    return router;
}

export const defaultManagerRouter = createManagerRouter();
export default defaultManagerRouter;
