import express from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createPlatformAuthController } from '../controllers/platformAuth.controller.js';
import { createPlatformOpsController } from '../controllers/platformOps.controller.js';
import { createPlatformUsersController } from '../controllers/platformUsers.controller.js';
import { createPlatformHealthSecurityController } from '../controllers/platformHealthSecurity.controller.js';
import { createAdminController } from '../controllers/admin.controller.js';
import defaultApiClient from '../services/apiClient.js';

export function createPlatformRouter(apiClient = defaultApiClient, controllers = {}) {
    const router = express.Router();
    const authController = controllers.auth || createPlatformAuthController(apiClient);
    const opsController = controllers.ops || createPlatformOpsController(apiClient);
    const usersController = controllers.users || createPlatformUsersController(apiClient);
    const healthSecurityController = controllers.healthSecurity || createPlatformHealthSecurityController(apiClient);
    const adminController = controllers.admin || createAdminController(apiClient);

    // PRD v1.6 PA1-AC4, PA2-AC3 & D34: Every /platform route requires authenticated `superadmin`,
    // and responses must never be cached by browsers/proxies (protects one-time passwords and sensitive ops data).
    router.use(requireAuth, requireRole('superadmin'), (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        res.set('Pragma', 'no-cache');
        next();
    });

    // Overview & Live Fills (PA4-AC1, AC3)
    router.get('/', (req, res) => opsController.showOverview(req, res));

    // Re-auth page (D31)
    router.get('/reauth', (req, res) => authController.showReauth(req, res));
    router.post('/reauth', (req, res) => authController.handleReauth(req, res));

    // Stations list, create/edit (reusing adminController per Bug 2), status & read-only station view (PA3, PA4-AC2, D32)
    router.get('/stations', (req, res) => opsController.showStations(req, res));
    router.get('/stations/new', (req, res) => adminController.showNewStation(req, res, { isPlatform: true }));
    router.post('/stations', (req, res) => adminController.createStation(req, res, { isPlatform: true }));
    router.get('/stations/:id/edit', (req, res) => adminController.showEditStation(req, res, { isPlatform: true }));
    router.post('/stations/:id/edit', (req, res) => adminController.updateStation(req, res, { isPlatform: true }));
    router.post('/stations/:id/status', (req, res) => opsController.handleStationStatus(req, res));
    router.get('/stations/:id/view', (req, res) => opsController.showStationView(req, res));
    router.all('/stations/:id/view', (req, res) => opsController.rejectStationViewWrite(req, res));

    // Users & access (PA2, D29, D31)
    router.get('/users', (req, res) => usersController.showUsers(req, res));
    router.get('/users/new', (req, res) => usersController.showNewUser(req, res));
    router.post('/users/new', (req, res) => usersController.handleCreateUser(req, res));
    router.get('/users/:id', (req, res) => usersController.showUserDetail(req, res));
    router.post('/users/:id/role-station', (req, res) => usersController.handleUpdateRoleStation(req, res));
    router.post('/users/:id/status', (req, res) => usersController.handleUserStatus(req, res));
    router.post('/users/:id/reset-password', (req, res) => usersController.handleResetPassword(req, res));
    router.post('/users/:id/force-logout', (req, res) => usersController.handleForceLogout(req, res));
    router.post('/users/:id/unlock', (req, res) => usersController.handleUnlockUser(req, res));

    // System health, jobs, SMS delivery/retry, offline aging, 5xx errors & non-secret config (PA5)
    router.get('/health', (req, res) => healthSecurityController.showHealth(req, res));
    router.post('/health/sms/:id/retry', (req, res) => healthSecurityController.handleRetrySms(req, res));

    // Security, audit search/CSV export, 30d login activity & risk signals (PA6)
    router.get('/security', (req, res) => healthSecurityController.showSecurity(req, res));
    router.get('/security/audit/export', (req, res) => healthSecurityController.handleExportAuditCsv(req, res));

    // Platform settings (PA7, D31)
    router.get('/settings', (req, res) => healthSecurityController.showSettings(req, res));
    router.post('/settings', (req, res) => healthSecurityController.handleUpdateSettings(req, res));

    return router;
}

export const defaultPlatformRouter = createPlatformRouter();
export default defaultPlatformRouter;
