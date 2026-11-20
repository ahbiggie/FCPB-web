import express from 'express';
import defaultSettingsController from '../controllers/settings.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export function createSettingsRouter(settingsController = defaultSettingsController) {
    const router = express.Router();

    const requireManagerStaff = [
        requireAuth,
        requireRole('manager', 'admin'),
    ];

    const requireAdminStaff = [
        requireAuth,
        requireRole('admin'),
    ];

    // Settings Hub (Prices, Assets, Loyalty, Stickers, Audit)
    router.get('/', requireManagerStaff, (req, res) => settingsController.showSettings(req, res));

    // Retail Prices (Manager+)
    router.post('/prices', requireManagerStaff, (req, res) => settingsController.handleUpdatePrice(req, res));

    // Confidential Dealer Costs (Admin only - PRD F5-AC2)
    router.post('/costs', requireAdminStaff, (req, res) => settingsController.handleUpdateCost(req, res));

    // Forecourt Hardware & Attendants (Manager+)
    router.post('/pumps', requireManagerStaff, (req, res) => settingsController.handleAddPump(req, res));
    router.post('/tanks', requireManagerStaff, (req, res) => settingsController.handleAddTank(req, res));
    router.post('/attendants', requireManagerStaff, (req, res) => settingsController.handleAddAttendant(req, res));

    // Loyalty Rule Engine (Admin only - PRD F6-AC1)
    router.post('/loyalty-rules', requireAdminStaff, (req, res) => settingsController.handleUpdateLoyaltyRule(req, res));

    // Sticker Batches (Admin only - PRD F3-AC1)
    router.post('/stickers/ranges', requireAdminStaff, (req, res) => settingsController.handleRegisterStickerRange(req, res));

    // Sticker Status Management (Manager+ - PRD F3-AC4)
    router.post('/stickers/:number/status', requireManagerStaff, (req, res) => settingsController.handleUpdateStickerStatus(req, res));

    return router;
}

export const defaultSettingsRouter = createSettingsRouter();
export default defaultSettingsRouter;
