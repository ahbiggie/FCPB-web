import express from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createCampaignsRouter(campaignsController) {
    const router = express.Router();
    const managerPlus = [requireAuth, requireRole('manager', 'admin')];

    router.get('/', ...managerPlus, campaignsController.listCampaigns);
    router.get('/new', ...managerPlus, campaignsController.showNewCampaign);
    router.post('/', ...managerPlus, campaignsController.createCampaign);
    router.get('/:id', ...managerPlus, campaignsController.showCampaignDetail);
    router.get('/:id/edit', ...managerPlus, campaignsController.showEditCampaign);
    router.post('/:id/edit', ...managerPlus, campaignsController.updateCampaign);
    router.post('/:id/status', ...managerPlus, campaignsController.transitionStatus);

    return router;
}
