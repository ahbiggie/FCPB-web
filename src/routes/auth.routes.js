import express from 'express';
import defaultAuthController from '../controllers/auth.controller.js';
import { requireAuth, redirectIfAuthenticated } from '../middleware/auth.js';

export function createAuthRouter(authController = defaultAuthController) {
    const router = express.Router();
    const noStore = (req, res, next) => {
        res.set('Cache-Control', 'no-store');
        res.set('Pragma', 'no-cache');
        next();
    };

    router.get('/login', redirectIfAuthenticated, (req, res) => authController.showLogin(req, res));
    router.post('/login', redirectIfAuthenticated, (req, res) => authController.handleLogin(req, res));
    router.get('/login/otp', noStore, redirectIfAuthenticated, (req, res) => authController.showSuperAdminOtp(req, res));
    router.post('/login/otp', noStore, redirectIfAuthenticated, (req, res) => authController.handleSuperAdminOtp(req, res));
    router.get('/change-password', noStore, requireAuth, (req, res) => authController.showChangePassword(req, res));
    router.post('/change-password', noStore, requireAuth, (req, res) => authController.handleChangePassword(req, res));
    router.post('/logout', requireAuth, (req, res) => authController.handleLogout(req, res));

    return router;
}

export const defaultAuthRouter = createAuthRouter();
export default defaultAuthRouter;
