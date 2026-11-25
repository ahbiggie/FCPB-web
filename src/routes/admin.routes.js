import express from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createAdminRouter(adminController) {
    const router = express.Router();
    const adminOnly = [requireAuth, requireRole('admin')];

    // Admin Stations management (PRD F19-AC1, F19-AC5)
    router.get('/stations', ...adminOnly, adminController.listStations);
    router.get('/stations/new', ...adminOnly, adminController.showNewStation);
    router.post('/stations', ...adminOnly, adminController.createStation);
    router.get('/stations/:id/edit', ...adminOnly, adminController.showEditStation);
    router.post('/stations/:id/edit', ...adminOnly, adminController.updateStation);

    // Admin Staff accounts management (PRD F19-AC2)
    router.get('/staff', ...adminOnly, adminController.listStaff);
    router.get('/staff/new', ...adminOnly, adminController.showNewStaff);
    router.post('/staff', ...adminOnly, adminController.createStaff);
    router.get('/staff/:id/edit', ...adminOnly, adminController.showEditStaff);
    router.post('/staff/:id/edit', ...adminOnly, adminController.updateStaff);

    return router;
}
