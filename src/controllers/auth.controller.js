import defaultApiClient, { ApiError } from '../services/apiClient.js';
import { encryptToken } from '../utils/crypto.js';
import { generateCsrfToken } from '../middleware/csrf.js';
import { getSessionToken } from '../middleware/auth.js';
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
                const result = await apiClient.auth.login(phone.trim(), password);

                if (!result || !result.data || !result.data.accessToken || !result.data.user) {
                    throw new ApiError('Unexpected login response format from API', 502);
                }

                // Symmetrically encrypt the token at rest (PRD Section 9, ADR-003)
                // Zero plaintext API token exposure to client-side cookie header
                req.session.encryptedToken = encryptToken(result.data.accessToken);
                req.session.user = result.data.user;
                req.session.rememberedPhone = phone.trim();

                // Rotate CSRF token on successful authentication (OWASP privilege transition hygiene)
                req.session.csrfToken = generateCsrfToken();

                // Validate return destination to prevent open redirect attacks (CWE-601)
                const rawDest = req.session.returnTo;
                delete req.session.returnTo;

                const destination = (typeof rawDest === 'string' && rawDest.startsWith('/') && !rawDest.startsWith('//') && !rawDest.startsWith('/\\'))
                    ? rawDest
                    : '/';

                return res.redirect(destination);
            } catch (err) {
                const statusCode = (err instanceof ApiError && err.statusCode) ? err.statusCode : 500;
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
                await apiClient.auth.logout(token).catch((err) => {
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
