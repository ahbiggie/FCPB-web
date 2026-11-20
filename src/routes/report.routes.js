import express from 'express';
import defaultReportController from '../controllers/report.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createReportRouter(reportController = defaultReportController) {
    const router = express.Router();

    const requireReportingStaff = [
        requireAuth,
        requireRole('supervisor', 'manager', 'admin'),
    ];

    // Top Customers report and CSV export (PRD F8-AC1..F8-AC3, Section 9)
    router.get('/top-customers', requireReportingStaff, (req, res) => reportController.showTopCustomers(req, res));

    return router;
}

export const defaultReportRouter = createReportRouter();
export default defaultReportRouter;