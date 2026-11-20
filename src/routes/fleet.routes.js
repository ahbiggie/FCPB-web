import express from 'express';
import defaultFleetController from '../controllers/fleet.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createFleetRouter(fleetController = defaultFleetController) {
    const router = express.Router();

    // All fleet onboarding routes require authenticated supervisor, manager, or admin
    router.use(requireAuth);
    router.use(requireRole('supervisor', 'manager', 'admin'));

    // Step 1: Fleet Account Info
    router.get('/new', (req, res) => fleetController.showWizardStep1(req, res));
    router.get('/new/step-1', (req, res) => res.redirect('/fleets/new'));
    router.post('/new/step-1', (req, res) => fleetController.handleWizardStep1(req, res));

    // Step 2: Owner OTP Verification
    router.get('/new/step-2', (req, res) => fleetController.showWizardStep2(req, res));
    router.post('/new/step-2', (req, res) => fleetController.handleWizardStep2(req, res));
    router.post('/new/step-2/resend', (req, res) => fleetController.handleResendOtp(req, res));

    // Step 3: NDPA Consent
    router.get('/new/step-3', (req, res) => fleetController.showWizardStep3(req, res));
    router.post('/new/step-3', (req, res) => fleetController.handleWizardStep3(req, res));

    // Step 4: First Vehicle Registration
    router.get('/new/step-4', (req, res) => fleetController.showWizardStep4(req, res));
    router.post('/new/step-4', (req, res) => fleetController.handleWizardStep4(req, res));

    // Step 5: Driver Assignment & Sticker Binding
    router.get('/new/step-5', (req, res) => fleetController.showWizardStep5(req, res));
    router.post('/new/step-5', (req, res) => fleetController.handleWizardStep5(req, res));

    // Completion Success
    router.get('/new/success', (req, res) => fleetController.showWizardSuccess(req, res));

    // Fleet Directory and Detail (PRD Section 9, F8, D2, D11, D23)
    router.get('/', (req, res) => fleetController.listFleets(req, res));
    router.get('/:id', (req, res) => fleetController.showFleetDetail(req, res));

    return router;
}

export const defaultFleetRouter = createFleetRouter();
export default defaultFleetRouter;
