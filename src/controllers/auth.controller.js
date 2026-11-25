import defaultApiClient, { ApiError } from '../services/apiClient.js';
import { encryptToken } from '../utils/crypto.js';
import { generateCsrfToken } from '../middleware/csrf.js';
import { getSessionToken } from '../middleware/auth.js';
import { safeLocalRedirect, apiRequestOptions } from '../utils/stationContext.js';
import logger from '../utils/logger.js';

export function createAuthController(apiClient = defaultApiClient) {
    return {
        showLogin(req, res) {
            const rememberedPhone = req.session?.rememberedPhone || '';
            const error = req.session?.loginError || null;
            if (req.session?.loginError) {
                delete req.session.loginError;
            }

            res.render('login', {
                title: 'Staff Login | Fuel Fleet Loyalty',
                phone: rememberedPhone,
                error,
            });
        },

        async handleLogin(req, res) {
            const { phone, password } = req.body || {};

            if (!phone || !password) {
                return res.status(400).render('login', {
                    title: 'Staff Login | Fuel Fleet Loyalty',
                    phone: phone || '',
                    error: 'Phone number and password are required',
                });
            }

            try {
                const result = await apiClient.auth.login(phone.trim(), password, apiRequestOptions(req));

                if (!result || !result.data || !result.data.accessToken || !result.data.user) {
                    throw new ApiError('Unexpected login response format from API', 502);
                }

                // Validate return destination to prevent open redirect attacks (CWE-601)
                const rawDest = req.session?.returnTo;
                const destination = safeLocalRedirect(rawDest, '/');

                // Replace the entire session object on login so no prior staff member's
                // onboarding PII, OTPs, receipts, or form drafts can survive on a shared phone
                // (Rule 4 & Rule 6). Token is encrypted at rest and CSRF token is rotated.
                req.session = {
                    encryptedToken: encryptToken(result.data.accessToken),
                    user: result.data.user,
                    rememberedPhone: phone.trim(),
                    csrfToken: generateCsrfToken(),
                };

                return res.redirect(destination);
            } catch (err) {
                const statusCode = (err instanceof ApiError && err.statusCode) ? err.statusCode : 500;
                if (statusCode >= 500) {
                    logger.warn('auth.handleLogin: upstream API failure', {
                        requestId: req.id,
                        statusCode,
                        err,
                    });
                }
                const errorMessage = (err instanceof ApiError && err.statusCode < 500)
                    ? err.message
                    : 'Unable to connect to authentication service. Please try again shortly or contact your manager.';

                return res.status(statusCode).render('login', {
                    title: 'Staff Login | Fuel Fleet Loyalty',
                    phone: phone || '',
                    error: errorMessage,
                });
            }
        },

        async handleLogout(req, res) {
            const token = getSessionToken(req);

            if (token) {
                // Documented default (Rule 3): the local session is cleared below whatever the API
                // says, so the user is logged out of this browser. If revocation failed, the API
                // refresh token simply expires on its own (7 days, F1-AC2); the warning lets an
                // operator see a pattern of failures.
                await apiClient.auth.logout(token, apiRequestOptions(req)).catch((err) => {
                    logger.warn('logout: API token revocation failed', { requestId: req.id, err });
                });
            }

            // Correctly retain the remembered phone when destroying user session tokens
            const rememberedPhone = req.session?.rememberedPhone || null;
            req.session = rememberedPhone ? { rememberedPhone } : null;

            if (req.session) {
                // Rotate CSRF token on logout
                req.session.csrfToken = generateCsrfToken();
            }

            return res.redirect('/login?logout=1');
        },
    };
}

export const defaultAuthController = createAuthController();
export default defaultAuthController;
