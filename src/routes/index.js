import express from 'express';
import logger from '../utils/logger.js';
import { requireRole } from '../middleware/auth.js';
import {
    parsePositiveStationId,
    safeLocalRedirect,
    apiRequestOptions,
    clearStationSessionState,
    clearExpiredSession,
} from '../utils/stationContext.js';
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
import { createSettingsRouter } from './settings.routes.js';
import { createSettingsController } from '../controllers/settings.controller.js';
import { createOfflineRouter } from './offline.routes.js';
import { createOfflineController } from '../controllers/offline.controller.js';
import { createAdminRouter } from './admin.routes.js';
import { createAdminController } from '../controllers/admin.controller.js';
import { createCampaignsRouter } from './campaigns.routes.js';
import { createCampaignsController } from '../controllers/campaigns.controller.js';
import { createPlatformRouter } from './platform.routes.js';
import defaultApiClient from '../services/apiClient.js';

export function createMainRouter(apiClient = defaultApiClient) {
    const router = express.Router();

    // Public health check endpoint
    router.get('/health', async (req, res) => {
        let apiHealthy = false;
        try {
            const apiRes = await apiClient.health(apiRequestOptions(req));
            apiHealthy = Boolean(apiRes && (apiRes.success || apiRes.status === 'ok'));
        } catch (err) {
            // apiConnected: false is the documented answer; the web server itself is up.
            // One warn per probe while the API is down is intended: an outage should be
            // loud. Throttle here if a frequent uptime probe makes it too noisy.
            logger.warn('health: API unreachable', { requestId: req.id, err });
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
    const settingsController = createSettingsController(apiClient);
    const settingsRouter = createSettingsRouter(settingsController);
    const offlineController = createOfflineController(apiClient);
    const offlineRouter = createOfflineRouter(offlineController);
    const adminController = createAdminController(apiClient);
    const adminRouter = createAdminRouter(adminController);
    const campaignsController = createCampaignsController(apiClient);
    const campaignsRouter = createCampaignsRouter(campaignsController);
    const platformRouter = createPlatformRouter(apiClient);

    // Admin header station switcher (PRD F19-AC2): stores only activeStationId (deleted for
    // Network view) in session, keeping cookie-session tiny (V15-BASE-01). Validates existence
    // before mutating session and clears station-bound cached form/lookup state on switch.
    router.post('/station-context', requireRole('admin'), async (req, res) => {
        const redirectTarget = safeLocalRedirect(req.body?.returnTo, '/');
        const rawStation = req.body?.stationId;

        if (rawStation === '' || rawStation === 'network' || rawStation === null || rawStation === undefined) {
            delete req.session.activeStationId;
            clearStationSessionState(req.session);
            return res.redirect(redirectTarget);
        }

        const parsedId = parsePositiveStationId(rawStation);
        if (parsedId === null) {
            req.session.flashError = 'Invalid station selection.';
            return res.redirect(redirectTarget);
        }

        if (typeof apiClient.stations?.getById === 'function') {
            try {
                await apiClient.stations.getById(req.accessToken, parsedId, apiRequestOptions(req));
            } catch (err) {
                if (err.statusCode === 401) {
                    clearExpiredSession(req.session);
                    return res.redirect('/login');
                }
                if (err.statusCode === 404 || err.statusCode === 400) {
                    req.session.flashError = 'Selected station was not found.';
                    return res.redirect(redirectTarget);
                }
                logger.warn('stationContext: failed to verify station on switch', {
                    requestId: req.id,
                    stationId: parsedId,
                    err,
                });
                req.session.flashError = 'Could not verify station right now. Please try again.';
                return res.redirect(redirectTarget);
            }
        }

        req.session.activeStationId = parsedId;
        clearStationSessionState(req.session);
        return res.redirect(redirectTarget);
    });

    // Mount Auth, Home, Fleet, Fill, Report, Prospect, Manager, Settings, and Offline routes
    router.use('/', authRouter);
    router.use('/', homeRouter);
    router.use('/', fillRouter);
    router.use('/', managerRouter);
    router.use('/', offlineRouter);
    router.use('/', adminRouter);
    router.use('/campaigns', campaignsRouter);
    router.use('/fleets', fleetRouter);
    router.use('/reports', reportRouter);
    router.use('/prospects', prospectRouter);
    router.use('/settings', settingsRouter);
    router.use('/platform', platformRouter);

    return router;
}

export const defaultMainRouter = createMainRouter();
export default defaultMainRouter;
