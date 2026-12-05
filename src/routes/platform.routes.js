import express from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { createPlatformAuthController } from '../controllers/platformAuth.controller.js';
import defaultApiClient from '../services/apiClient.js';

export function createPlatformRouter(apiClient = defaultApiClient, controllers = {}) {
    const router = express.Router();
    const authController = controllers.auth || createPlatformAuthController(apiClient);

    // PRD v1.6 PA1-AC4 & D34: Every /platform route requires authenticated `superadmin`.
    router.use(requireAuth, requireRole('superadmin'));

    // Re-auth page (D31)
    router.get('/reauth', (req, res) => authController.showReauth(req, res));
    router.post('/reauth', (req, res) => authController.handleReauth(req, res));

    return router;
}

export const defaultPlatformRouter = createPlatformRouter();
export default defaultPlatformRouter;
