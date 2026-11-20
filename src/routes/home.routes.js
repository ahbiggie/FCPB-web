import express from 'express';
import defaultHomeController from '../controllers/home.controller.js';
import { requireAuth } from '../middleware/auth.js';

export function createHomeRouter(homeController = defaultHomeController) {
    const router = express.Router();

    router.get('/', requireAuth, (req, res) => homeController.showHome(req, res));

    return router;
}

export const defaultHomeRouter = createHomeRouter();
export default defaultHomeRouter;
