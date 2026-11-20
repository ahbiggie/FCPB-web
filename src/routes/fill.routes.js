import express from 'express';
import defaultFillController from '../controllers/fill.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createFillRouter(fillController = defaultFillController) {
    const router = express.Router();

    const requireForecourtStaff = [
        requireAuth,
        requireRole('supervisor', 'manager', 'admin'),
    ];

    // Forecourt sticker lookup keypad (PRD F4-AC1, Section 9)
    router.get('/lookup', requireForecourtStaff, (req, res) => fillController.showLookupKeypad(req, res));
    router.post('/lookup', requireForecourtStaff, (req, res) => fillController.handleLookupSubmit(req, res));

    // Vehicle fill logging form with lookup card (PRD F4-AC1..F4-AC4, D11, D18, D22, D23)
    router.get('/lookup/:stickerNumber', requireForecourtStaff, (req, res) => fillController.showFillForm(req, res));

    // Fill dispensation submission and receipt confirmation (PRD F4-AC2..F4-AC9, Section 9)
    router.get('/fill', requireForecourtStaff, (req, res) => res.redirect('/lookup'));
    router.post('/fill', requireForecourtStaff, (req, res) => fillController.handleFillSubmit(req, res));
    router.get('/fill/success', requireForecourtStaff, (req, res) => fillController.showFillSuccess(req, res));

    return router;
}

export const defaultFillRouter = createFillRouter();
export default defaultFillRouter;
