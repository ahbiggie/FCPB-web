import express from 'express';
import defaultProspectController from '../controllers/prospect.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createProspectRouter(prospectController = defaultProspectController) {
    const router = express.Router();

    const requireProspectStaff = [
        requireAuth,
        requireRole('supervisor', 'manager', 'admin'),
    ];

    // Pipeline Directory (PRD F9-AC4)
    router.get('/', requireProspectStaff, (req, res) => prospectController.listProspects(req, res));

    // Register Prospect Form (PRD F9-AC1)
    router.get('/new', requireProspectStaff, (req, res) => prospectController.showCreateForm(req, res));
    router.post('/new', requireProspectStaff, (req, res) => prospectController.handleCreateProspect(req, res));
    router.post('/', requireProspectStaff, (req, res) => prospectController.handleCreateProspect(req, res));

    // Prospect Detail & Timeline (PRD F9-AC3, Section 9)
    router.get('/:id', requireProspectStaff, (req, res) => prospectController.showProspectDetail(req, res));

    // Update Stage (PRD F9-AC2)
    router.post('/:id/stage', requireProspectStaff, (req, res) => prospectController.handleUpdateStage(req, res));

    // Log Activity (PRD F9-AC3)
    router.post('/:id/activities', requireProspectStaff, (req, res) => prospectController.handleAddActivity(req, res));

    // Convert to Active Fleet Account (PRD F9-AC5)
    router.post('/:id/convert', requireProspectStaff, (req, res) => prospectController.handleConvertProspect(req, res));

    return router;
}

export const defaultProspectRouter = createProspectRouter();
export default defaultProspectRouter;