import express from 'express';
import { createAuthRouter } from './auth.routes.js';
import { createAuthController } from '../controllers/auth.controller.js';
import { createHomeRouter } from './home.routes.js';
import { createHomeController } from '../controllers/home.controller.js';
import { createFleetRouter } from './fleet.routes.js';
import { createFleetController } from '../controllers/fleet.controller.js';
import { createFillRouter } from './fill.routes.js';
import { createFillController } from '../controllers/fill.controller.js';
import { createReportRouter } from './report.routes.js';
import { createReportController } from '../controllers/report.controller.js';
import { createProspectRouter } from './prospect.routes.js';
import { createProspectController } from '../controllers/prospect.controller.js';
import { createManagerRouter } from './manager.routes.js';
import { createManagerController } from '../controllers/manager.controller.js';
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
    const fleetController = createFleetController(apiClient);
    const fleetRouter = createFleetRouter(fleetController);
    const fillController = createFillController(apiClient);
    const fillRouter = createFillRouter(fillController);
    const reportController = createReportController(apiClient);
    const reportRouter = createReportRouter(reportController);
    const prospectController = createProspectController(apiClient);
    const prospectRouter = createProspectRouter(prospectController);
    const managerController = createManagerController(apiClient);
    const managerRouter = createManagerRouter(managerController);

    // Mount Auth, Home, Fleet, Fill, Report, Prospect, and Manager routes
    router.use('/', authRouter);
    router.use('/', homeRouter);
    router.use('/', fillRouter);
    router.use('/', managerRouter);
    router.use('/fleets', fleetRouter);
    router.use('/reports', reportRouter);
    router.use('/prospects', prospectRouter);

    return router;
}

export const defaultMainRouter = createMainRouter();
export default defaultMainRouter;
