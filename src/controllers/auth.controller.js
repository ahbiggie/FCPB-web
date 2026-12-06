import defaultApiClient, { ApiError } from '../services/apiClient.js';
import config from '../config/env.js';
import { encryptToken, decryptToken } from '../utils/crypto.js';
import { generateCsrfToken } from '../middleware/csrf.js';
import { getSessionToken, getWebAuthNowMs } from '../middleware/auth.js';
import { safeLocalRedirect, apiRequestOptions, clearExpiredSession } from '../utils/stationContext.js';
import { safePlatformReturnTo } from '../utils/platformHelpers.js';
import logger from '../utils/logger.js';

// Matches API `OTP_CHALLENGE_EXPIRY_SECONDS` (10 minutes) for Super Admin step-2 SMS OTP.
const OTP_CHALLENGE_TTL_MS = 10 * 60 * 1000;
// Matches API `passwordService.MIN_PASSWORD_LENGTH` (8 chars; bcrypt 72-byte ceiling enforced server-side).
const MIN_PASSWORD_LENGTH = 8;
// Explicit fail-closed allowlist for displaying SMS dry-run devOtpCode (never staging/production/typos).
const DEV_OTP_ENVS = new Set(['development', 'test']);

function isDevOtpAllowed() {
    const runtimeEnv = process.env.NODE_ENV || 'development';
    return DEV_OTP_ENVS.has(config.env) && DEV_OTP_ENVS.has(runtimeEnv);
}

function getActiveOtpChallenge(session) {
    const challenge = session?.otpChallenge;
    if (!challenge || getWebAuthNowMs() >= Number(challenge.expiresAt || 0)) {
        return null;
    }
    return challenge;
}

function getDecryptedChallengeToken(session) {
    const challenge = getActiveOtpChallenge(session);
    if (!challenge?.encryptedChallengeToken) {
        return null;
    }
    return decryptToken(challenge.encryptedChallengeToken);
}

function getDecryptedDevOtpCode(session) {
    if (!isDevOtpAllowed()) {
        return null;
    }
    const challenge = getActiveOtpChallenge(session);
    if (!challenge?.encryptedDevOtpCode) {
        return null;
    }
    const decrypted = decryptToken(challenge.encryptedDevOtpCode);
    return decrypted && /^\d{6}$/.test(decrypted) ? decrypted : null;
}

export function createAuthController(apiClient = defaultApiClient) {
    return {
        showLogin(req, res) {
            const rememberedPhone = req.session?.rememberedPhone || '';
            const error = req.session?.loginError || null;
            const success = req.session?.loginSuccess || null;
            if (req.session?.loginError) {
                delete req.session.loginError;
            }
            if (req.session?.loginSuccess) {
                delete req.session.loginSuccess;
            }
            if (req.session?.otpChallenge) {
                delete req.session.otpChallenge;
            }

            res.render('login', {
                title: 'Staff Login | Fuel Fleet Loyalty',
                phone: rememberedPhone,
                error,
                success,
            });
        },

        async handleLogin(req, res) {
            const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
            const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

            if (!rawPhone || !rawPassword) {
                return res.status(400).render('login', {
                    title: 'Staff Login | Fuel Fleet Loyalty',
                    phone: rawPhone,
                    error: 'Phone number and password are required',
                });
            }

            try {
                const result = await apiClient.auth.login(rawPhone, rawPassword, apiRequestOptions(req));

                // PRD v1.6 D30 / PA1-AC3: Super Admin step-1 returns otp_required + challengeToken.
                // Encrypt challengeToken at rest inside cookie-session (ADR-003).
                if (result?.data && (result.data.otpRequired === true || result.data.status === 'otp_required') && result.data.challengeToken) {
                    const returnTo = safePlatformReturnTo(req.session?.returnTo, '/platform');
                    const rawDevOtp = isDevOtpAllowed()
                        && typeof result.data.devOtpCode === 'string'
                        && /^\d{6}$/.test(result.data.devOtpCode)
                        ? result.data.devOtpCode
                        : null;
                    req.session = {
                        rememberedPhone: rawPhone,
                        csrfToken: generateCsrfToken(),
                        returnTo,
                        otpChallenge: {
                            encryptedChallengeToken: encryptToken(result.data.challengeToken),
                            ...(rawDevOtp ? { encryptedDevOtpCode: encryptToken(rawDevOtp) } : {}),
                            maskedPhone: result.data.maskedPhone || 'your registered phone',
                            expiresAt: getWebAuthNowMs() + OTP_CHALLENGE_TTL_MS,
                        },
                    };
                    return res.redirect('/login/otp');
                }

                if (!result || !result.data || !result.data.accessToken || !result.data.user) {
                    throw new ApiError('Unexpected login response format from API', 502);
                }

                const loggedInUser = {
                    ...result.data.user,
                    mustChangePassword: Boolean(result.data.mustChangePassword ?? result.data.user.mustChangePassword),
                };

                // Validate return destination to prevent open redirects (CWE-601) and cross-role 403s
                const rawDest = req.session?.returnTo;
                let safeDest;
                if (loggedInUser.role === 'superadmin') {
                    safeDest = safePlatformReturnTo(rawDest, '/platform');
                } else {
                    const candidate = safeLocalRedirect(rawDest, '/');
                    const pathOnly = candidate.split('?')[0].split('#')[0].replace(/\/+$/, '') || '/';
                    safeDest = (pathOnly === '/platform' || pathOnly.startsWith('/platform/')) ? '/' : candidate;
                }
                const destination = loggedInUser.mustChangePassword
                    ? '/change-password'
                    : safeDest;

                // Replace the entire session object on login so no prior staff member's
                // onboarding PII, OTPs, receipts, or form drafts can survive on a shared phone
                // (Rule 4 & Rule 6). Token is encrypted at rest and CSRF token is rotated.
                const nowMs = getWebAuthNowMs();
                req.session = {
                    encryptedToken: encryptToken(result.data.accessToken),
                    user: loggedInUser,
                    rememberedPhone: rawPhone,
                    csrfToken: generateCsrfToken(),
                    ...(loggedInUser.role === 'superadmin'
                        ? { superadminSessionStartedAt: nowMs, superadminLastActivityAt: nowMs }
                        : {}),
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
                    phone: rawPhone,
                    error: errorMessage,
                });
            }
        },

        showSuperAdminOtp(req, res) {
            const challengeToken = getDecryptedChallengeToken(req.session);
            if (!challengeToken) {
                if (req.session) {
                    delete req.session.otpChallenge;
                    req.session.loginError = 'Your verification session expired. Please sign in again.';
                }
                return res.redirect('/login');
            }

            return res.render('auth/superadmin-otp', {
                title: 'Super Admin Verification | Platform',
                maskedPhone: req.session.otpChallenge.maskedPhone || 'your registered phone',
                devOtpCode: getDecryptedDevOtpCode(req.session),
                error: null,
            });
        },

        async handleSuperAdminOtp(req, res) {
            const challengeToken = getDecryptedChallengeToken(req.session);
            if (!challengeToken) {
                if (req.session) {
                    delete req.session.otpChallenge;
                    req.session.loginError = 'Your verification session expired. Please sign in again.';
                }
                return res.redirect('/login');
            }

            const maskedPhone = req.session.otpChallenge.maskedPhone || 'your registered phone';
            const devOtpCode = getDecryptedDevOtpCode(req.session);
            const otp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
            if (!/^\d{6}$/.test(otp)) {
                return res.status(400).render('auth/superadmin-otp', {
                    title: 'Super Admin Verification | Platform',
                    maskedPhone,
                    devOtpCode,
                    error: 'Enter the 6-digit verification code sent by SMS.',
                });
            }

            try {
                const result = await apiClient.auth.verifySuperAdminOtp(
                    challengeToken,
                    otp,
                    apiRequestOptions(req),
                );

                if (!result?.data?.accessToken || !result?.data?.user) {
                    throw new ApiError('Unexpected OTP verification response from API', 502);
                }

                const verifiedUser = {
                    ...result.data.user,
                    mustChangePassword: Boolean(result.data.mustChangePassword ?? result.data.user.mustChangePassword),
                };

                const rawDest = req.session?.returnTo;
                const rememberedPhone = req.session?.rememberedPhone || '';
                const destination = verifiedUser.mustChangePassword
                    ? '/change-password'
                    : safePlatformReturnTo(rawDest, '/platform');

                const nowMs = getWebAuthNowMs();
                req.session = {
                    encryptedToken: encryptToken(result.data.accessToken),
                    user: verifiedUser,
                    rememberedPhone,
                    csrfToken: generateCsrfToken(),
                    superadminSessionStartedAt: nowMs,
                    superadminLastActivityAt: nowMs,
                };

                return res.redirect(destination);
            } catch (err) {
                const statusCode = (err instanceof ApiError && err.statusCode) ? err.statusCode : 500;
                if (statusCode === 423) {
                    delete req.session.otpChallenge;
                    req.session.loginError = err.message || 'Account locked after repeated failed verification attempts.';
                    return res.redirect('/login');
                }
                if (statusCode >= 500) {
                    logger.warn('auth.handleSuperAdminOtp: upstream API failure', {
                        requestId: req.id,
                        statusCode,
                        err,
                    });
                }
                const errorMessage = (err instanceof ApiError && err.statusCode < 500)
                    ? err.message
                    : 'Unable to verify code right now. Please try again.';

                return res.status(statusCode).render('auth/superadmin-otp', {
                    title: 'Super Admin Verification | Platform',
                    maskedPhone,
                    devOtpCode,
                    error: errorMessage,
                });
            }
        },

        showChangePassword(req, res) {
            return res.render('auth/change-password', {
                title: 'Change Password | Fuel Fleet Loyalty',
                forced: Boolean(req.session?.user?.mustChangePassword),
                isPlatformUser: req.session?.user?.role === 'superadmin',
                error: null,
            });
        },

        async handleChangePassword(req, res) {
            const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
            const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
            const confirmPassword = typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';
            const forced = Boolean(req.session?.user?.mustChangePassword);
            const isPlatformUser = req.session?.user?.role === 'superadmin';

            if (!currentPassword || !newPassword || !confirmPassword) {
                return res.status(400).render('auth/change-password', {
                    title: 'Change Password | Fuel Fleet Loyalty',
                    forced,
                    isPlatformUser,
                    error: 'Current password, new password, and confirmation are all required.',
                });
            }
            if (newPassword.length < MIN_PASSWORD_LENGTH) {
                return res.status(400).render('auth/change-password', {
                    title: 'Change Password | Fuel Fleet Loyalty',
                    forced,
                    isPlatformUser,
                    error: `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
                });
            }
            if (newPassword !== confirmPassword) {
                return res.status(400).render('auth/change-password', {
                    title: 'Change Password | Fuel Fleet Loyalty',
                    forced,
                    isPlatformUser,
                    error: 'New password and confirmation do not match.',
                });
            }

            try {
                await apiClient.auth.changePassword(
                    req.accessToken,
                    { currentPassword, newPassword },
                    apiRequestOptions(req),
                );

                // Revoke the current API session (`sid`, including any active Super Admin re-auth window)
                // before clearing the local browser session so the user signs in cleanly with a fresh JWT.
                if (typeof apiClient.auth?.logout === 'function') {
                    await apiClient.auth.logout(req.accessToken, apiRequestOptions(req)).catch((logoutErr) => {
                        logger.warn('auth.handleChangePassword: post-change API logout failed', {
                            requestId: req.id,
                            err: logoutErr,
                        });
                    });
                }

                const rememberedPhone = req.session?.rememberedPhone || '';
                req.session = {
                    rememberedPhone,
                    csrfToken: generateCsrfToken(),
                    loginSuccess: 'Password updated successfully. Please sign in with your new password.',
                };
                return res.redirect('/login');
            } catch (err) {
                if (err instanceof ApiError) {
                    if (err.statusCode === 401) {
                        const isWrongCurrentPassword = (
                            err.code === 'INVALID_PASSWORD'
                            || /current password/i.test(err.message || '')
                        );
                        if (!isWrongCurrentPassword) {
                            clearExpiredSession(req.session);
                            return res.redirect('/login');
                        }
                    }
                    if (err.statusCode >= 500) {
                        logger.warn('auth.handleChangePassword: upstream API failure', {
                            requestId: req.id,
                            statusCode: err.statusCode,
                            err,
                        });
                    }
                    const errorMessage = err.statusCode < 500
                        ? err.message
                        : 'Unable to update password right now. Please try again.';
                    return res.status(err.statusCode).render('auth/change-password', {
                        title: 'Change Password | Fuel Fleet Loyalty',
                        forced,
                        isPlatformUser,
                        error: errorMessage,
                    });
                }

                logger.error('auth.handleChangePassword: unexpected error', {
                    requestId: req.id,
                    err,
                });
                return res.status(500).render('auth/change-password', {
                    title: 'Change Password | Fuel Fleet Loyalty',
                    forced,
                    isPlatformUser,
                    error: 'Unable to update password right now. Please try again.',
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
