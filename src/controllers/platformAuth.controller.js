import defaultApiClient from '../services/apiClient.js';
import { apiRequestOptions } from '../utils/stationContext.js';
import {
    safePlatformReturnTo,
    handlePlatformApiError,
    platformViewHelpers,
} from '../utils/platformHelpers.js';

export function createPlatformAuthController(apiClient = defaultApiClient) {
    return {
        showReauth(req, res) {
            const returnTo = safePlatformReturnTo(req.query?.returnTo, '/platform');
            return res.render('platform/reauth', {
                title: 'Confirm Password | Platform',
                returnTo,
                error: null,
                helpers: platformViewHelpers,
            });
        },

        async handleReauth(req, res) {
            const returnTo = safePlatformReturnTo(req.body?.returnTo, '/platform');
            const password = typeof req.body?.password === 'string' ? req.body.password : '';

            if (!password) {
                return res.status(400).render('platform/reauth', {
                    title: 'Confirm Password | Platform',
                    returnTo,
                    error: 'Current password is required to authorize sensitive actions.',
                    helpers: platformViewHelpers,
                });
            }

            try {
                await apiClient.platform.reauth(req.accessToken, password, apiRequestOptions(req));
                req.session.flashSuccess = 'Password confirmed. Sensitive actions are unlocked for 5 minutes.';
                return res.redirect(returnTo);
            } catch (err) {
                if (err?.statusCode === 401 && /invalid password/i.test(err.message || '')) {
                    return res.status(401).render('platform/reauth', {
                        title: 'Confirm Password | Platform',
                        returnTo,
                        error: err.message || 'Invalid password.',
                        helpers: platformViewHelpers,
                    });
                }
                const handled = handlePlatformApiError(err, req, res, returnTo);
                if (handled.handled) return undefined;

                return res.status(handled.statusCode).render('platform/reauth', {
                    title: 'Confirm Password | Platform',
                    returnTo,
                    error: handled.message,
                    helpers: platformViewHelpers,
                });
            }
        },
    };
}

export const defaultPlatformAuthController = createPlatformAuthController();
export default defaultPlatformAuthController;
