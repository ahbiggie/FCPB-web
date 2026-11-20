import express from 'express';
import { createAuthRouter } from './auth.routes.js';
import { createAuthController } from '../controllers/auth.controller.js';
import { createHomeRouter } from './home.routes.js';
import { createHomeController } from '../controllers/home.controller.js';
import defaultApiClient from '../services/apiClient.js';

export function createMainRouter(apiClient = defaultApiClient) {
    const router = express.Router();

    // Public health check endpoint
    router.get('/health', async (req, res) => {
        let apiHealthy = false;
        try {
            const apiRes = await apiClient.health();
            apiHealthy = Boolean(apiRes && (apiRes.success || apiRes.status === 'ok'));
        } catch (err) {
            // eslint-disable-next-line no-console
            console.warn('[FCPB-web] API health check unreachable:', err.message);
            apiHealthy = false;
        }

        return res.status(200).json({
            success: true,
            status: 'ok',
            service: 'fcpb-web',
            apiConnected: apiHealthy,
            timestamp: new Date().toISOString(),
        });
    });

    const authController = createAuthController(apiClient);
    const authRouter = createAuthRouter(authController);
    const homeController = createHomeController(apiClient);
    const homeRouter = createHomeRouter(homeController);

    // Mount Auth and Home routes
    router.use('/', authRouter);
    router.use('/', homeRouter);

    return router;
}

export const defaultMainRouter = createMainRouter();
export default defaultMainRouter;
