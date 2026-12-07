import defaultApiClient from '../services/apiClient.js';
import { parsePositiveIntId, apiRequestOptions } from '../utils/stationContext.js';
import { cleanString } from '../utils/controllerHelpers.js';
import { encryptToken, decryptToken } from '../utils/crypto.js';
import {
    handlePlatformApiError,
    platformViewHelpers,
    validateD31Reason,
    parseNonNegativeIntOrNull,
} from '../utils/platformHelpers.js';

const VALID_ROLES = new Set(['supervisor', 'manager', 'admin', 'superadmin']);
const VALID_STATUSES = new Set(['active', 'inactive']);
const VALID_LOCKED = new Set(['true', 'false']);
const MIN_PASSWORD_LENGTH = 8;
const TEMP_PASSWORD_TTL_MS = 2 * 60 * 1000;

function consumeOneTimePassword(session, targetUserId) {
    const entry = session?.tempPasswordOnce;
    if (!entry) return null;
    if (entry.expiresAt && Date.now() > Number(entry.expiresAt)) {
        delete session.tempPasswordOnce;
        return null;
    }
    if (Number(entry.userId) !== Number(targetUserId)) return null;
    delete session.tempPasswordOnce;
    const decrypted = entry.encryptedPassword ? decryptToken(entry.encryptedPassword) : null;
    if (!decrypted) return null;
    return {
        temporaryPassword: decrypted,
        smsDelivered: Boolean(entry.smsDelivered),
    };
}

export function createPlatformUsersController(apiClient = defaultApiClient) {
    return {
        async showUsers(req, res) {
            const rawRole = cleanString(req.query?.role).toLowerCase();
            const role = VALID_ROLES.has(rawRole) ? rawRole : '';
            const rawStationId = cleanString(req.query?.stationId);
            const stationId = rawStationId.toLowerCase() === 'none'
                ? 'none'
                : (parsePositiveIntId(rawStationId) ? String(parsePositiveIntId(rawStationId)) : '');
            const rawStatus = cleanString(req.query?.status).toLowerCase();
            const status = VALID_STATUSES.has(rawStatus) ? rawStatus : '';
            const rawLocked = cleanString(req.query?.locked).toLowerCase();
            const locked = VALID_LOCKED.has(rawLocked) ? rawLocked : '';
            const q = cleanString(req.query?.q).slice(0, 100);
            const page = parsePositiveIntId(req.query?.page) || 1;
            const limit = 25;

            const query = {
                ...(role ? { role } : {}),
                ...(stationId ? { stationId } : {}),
                ...(status ? { status } : {}),
                ...(locked ? { locked } : {}),
                ...(q ? { q } : {}),
                page,
                limit,
            };

            const opts = apiRequestOptions(req);
            // Isolate listStations failure so user management stays usable if station health degrades.
            const [usersOut, stationsOut] = await Promise.allSettled([
                apiClient.platform.listUsers(req.accessToken, query, opts),
                apiClient.platform.listStations(req.accessToken, opts),
            ]);

            if (usersOut.status === 'rejected') {
                const handled = handlePlatformApiError(usersOut.reason, req, res, '/platform/users');
                if (handled.handled) return undefined;

                return res.status(handled.statusCode).render('platform/users', {
                    title: 'Users & Access | Platform',
                    users: [],
                    stations: [],
                    total: null,
                    page: 1,
                    totalPages: 1,
                    filters: { role, stationId, status, locked, q },
                    stationsError: null,
                    error: handled.message,
                    helpers: platformViewHelpers,
                });
            }

            let stations = [];
            let stationsError = null;
            if (stationsOut.status === 'rejected') {
                const handled = handlePlatformApiError(stationsOut.reason, req, res, '/platform/users');
                if (handled.handled) return undefined;
                stationsError = handled.message;
            } else if (Array.isArray(stationsOut.value?.data?.stations)) {
                stations = stationsOut.value.data.stations;
            }

            const usersData = usersOut.value?.data;
            if (!usersData || !Array.isArray(usersData.users)) {
                return res.status(502).render('platform/users', {
                    title: 'Users & Access | Platform',
                    users: [],
                    stations,
                    total: null,
                    page: 1,
                    totalPages: 1,
                    filters: { role, stationId, status, locked, q },
                    stationsError,
                    error: 'Staff user list could not be loaded from the API.',
                    helpers: platformViewHelpers,
                });
            }

            const total = parseNonNegativeIntOrNull(usersData.total);
            const totalPages = total !== null ? Math.max(1, Math.ceil(total / limit)) : 1;

            return res.render('platform/users', {
                title: 'Users & Access | Platform',
                users: usersData.users,
                stations,
                total,
                page,
                totalPages,
                filters: { role, stationId, status, locked, q },
                stationsError,
                helpers: platformViewHelpers,
            });
        },

        async showNewUser(req, res) {
            const preselectedStationId = parsePositiveIntId(req.query?.stationId);
            const initialForm = {
                fullName: '',
                phone: '',
                role: preselectedStationId ? 'manager' : 'supervisor',
                stationId: preselectedStationId ? String(preselectedStationId) : '',
                reason: '',
                mustChangePassword: true,
            };
            try {
                const stationsRes = await apiClient.platform.listStations(req.accessToken, apiRequestOptions(req));
                const stations = Array.isArray(stationsRes?.data?.stations) ? stationsRes.data.stations : [];
                return res.render('platform/user-new', {
                    title: 'Add Staff User | Platform',
                    stations,
                    form: initialForm,
                    error: null,
                    helpers: platformViewHelpers,
                });
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, '/platform/users/new');
                if (handled.handled) return undefined;

                return res.status(handled.statusCode).render('platform/user-new', {
                    title: 'Add Staff User | Platform',
                    stations: [],
                    form: initialForm,
                    error: handled.message,
                    helpers: platformViewHelpers,
                });
            }
        },

        async handleCreateUser(req, res) {
            const fullName = cleanString(req.body?.fullName);
            const phone = cleanString(req.body?.phone);
            const password = typeof req.body?.password === 'string' ? req.body.password : '';
            const role = cleanString(req.body?.role).toLowerCase();
            const rawStationId = cleanString(req.body?.stationId);
            const reason = cleanString(req.body?.reason);
            const mustChangePassword = Boolean(req.body?.mustChangePassword);
            const form = { fullName, phone, role, stationId: rawStationId, reason, mustChangePassword };

            const renderFormError = async (statusCode, errorMessage) => {
                let stations = [];
                let finalError = errorMessage;
                try {
                    const stRes = await apiClient.platform.listStations(req.accessToken, apiRequestOptions(req));
                    stations = Array.isArray(stRes?.data?.stations) ? stRes.data.stations : [];
                } catch (stErr) {
                    const handled = handlePlatformApiError(stErr, req, res, '/platform/users/new');
                    if (handled.handled) return undefined;
                    finalError = `${errorMessage} (Station list could not be loaded: ${handled.message})`;
                }
                return res.status(statusCode).render('platform/user-new', {
                    title: 'Add Staff User | Platform',
                    stations,
                    form,
                    error: finalError,
                    helpers: platformViewHelpers,
                });
            };

            if (!fullName || !phone || !password || !VALID_ROLES.has(role)) {
                return renderFormError(400, 'Full name, phone, password, and a valid role are required.');
            }
            if (password.length < MIN_PASSWORD_LENGTH) {
                return renderFormError(400, `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
            }
            if (role === 'superadmin') {
                const reasonError = validateD31Reason(reason);
                if (reasonError) {
                    return renderFormError(422, `Creating a Super Admin requires a written reason. ${reasonError}`);
                }
            }

            let stationId = null;
            if (role === 'supervisor' || role === 'manager') {
                stationId = parsePositiveIntId(rawStationId);
                if (!stationId) {
                    return renderFormError(400, `Choose a station for this ${role}.`);
                }
            } else if (rawStationId) {
                return renderFormError(400, `${role === 'superadmin' ? 'Super Admins' : 'Admins'} cover every station. Set Station to "No station".`);
            }

            const payload = {
                fullName,
                phone,
                password,
                role,
                stationId,
                mustChangePassword,
                ...(role === 'superadmin' ? { reason } : {}),
            };

            try {
                const created = await apiClient.platform.createUser(req.accessToken, payload, apiRequestOptions(req));
                const newUserId = created?.data?.user?.id;
                req.session.flashSuccess = `Created ${platformViewHelpers.roleLabel(role)} account for ${fullName}.`;
                return res.redirect(newUserId ? `/platform/users/${newUserId}` : '/platform/users');
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, '/platform/users/new');
                if (handled.handled) return undefined;
                return renderFormError(handled.statusCode, handled.message);
            }
        },

        async showUserDetail(req, res) {
            const userId = parsePositiveIntId(req.params?.id);
            if (!userId) {
                req.session.flashError = 'Invalid user ID.';
                return res.redirect('/platform/users');
            }

            const opts = apiRequestOptions(req);
            // Isolate listStations failure so user profile, one-time temp password, and urgent
            // force-logout/deactivate controls remain accessible even if station health degrades.
            const [userOut, stationsOut] = await Promise.allSettled([
                apiClient.platform.getUser(req.accessToken, userId, opts),
                apiClient.platform.listStations(req.accessToken, opts),
            ]);

            if (userOut.status === 'rejected') {
                const handled = handlePlatformApiError(userOut.reason, req, res, `/platform/users/${userId}`);
                if (handled.handled) return undefined;

                return res.status(handled.statusCode).render('platform/user-detail', {
                    title: 'User Detail | Platform',
                    targetUser: null,
                    stations: [],
                    isSelf: false,
                    tempPasswordInfo: null,
                    stationsError: null,
                    error: handled.message,
                    helpers: platformViewHelpers,
                });
            }

            let stations = [];
            let stationsError = null;
            if (stationsOut.status === 'rejected') {
                const handled = handlePlatformApiError(stationsOut.reason, req, res, `/platform/users/${userId}`);
                if (handled.handled) return undefined;
                stationsError = handled.message;
            } else if (Array.isArray(stationsOut.value?.data?.stations)) {
                stations = stationsOut.value.data.stations;
            }

            const targetUser = userOut.value?.data?.user || null;
            const tempPasswordInfo = consumeOneTimePassword(req.session, userId);

            if (!targetUser) {
                return res.status(502).render('platform/user-detail', {
                    title: 'User Detail | Platform',
                    targetUser: null,
                    stations,
                    isSelf: false,
                    tempPasswordInfo,
                    stationsError,
                    error: 'User profile could not be loaded from the API.',
                    helpers: platformViewHelpers,
                });
            }

            return res.render('platform/user-detail', {
                title: `${targetUser.fullName || `User #${userId}`} | Platform`,
                targetUser,
                stations,
                isSelf: Number(req.session?.user?.id) === Number(userId),
                tempPasswordInfo,
                stationsError,
                helpers: platformViewHelpers,
            });
        },

        async handleUpdateRoleStation(req, res) {
            const userId = parsePositiveIntId(req.params?.id);
            if (!userId) {
                req.session.flashError = 'Invalid user ID.';
                return res.redirect('/platform/users');
            }
            const returnTo = `/platform/users/${userId}`;
            const role = cleanString(req.body?.role).toLowerCase();
            const rawStationId = cleanString(req.body?.stationId);
            const reason = cleanString(req.body?.reason);

            if (!VALID_ROLES.has(role)) {
                req.session.flashError = 'Select a valid role.';
                return res.redirect(returnTo);
            }
            const reasonError = validateD31Reason(reason);
            if (reasonError) {
                req.session.flashError = reasonError;
                return res.redirect(returnTo);
            }

            // No-JS UX (D34): when promoting a station-bound user to network role (`admin`/`superadmin`),
            // the pre-selected station <select> cannot dynamically clear in the browser, so coerce stationId -> null.
            let stationId = null;
            if (role === 'supervisor' || role === 'manager') {
                stationId = parsePositiveIntId(rawStationId);
                if (!stationId) {
                    req.session.flashError = `A ${role} must be assigned to a station.`;
                    return res.redirect(returnTo);
                }
            }

            try {
                await apiClient.platform.updateUserRoleStation(
                    req.accessToken,
                    userId,
                    { role, stationId, reason },
                    apiRequestOptions(req),
                );
                req.session.flashSuccess = 'Role and station updated. Active sessions revoked.';
                return res.redirect(returnTo);
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, returnTo);
                if (handled.handled) return undefined;
                req.session.flashError = handled.message;
                return res.redirect(returnTo);
            }
        },

        async handleUserStatus(req, res) {
            const userId = parsePositiveIntId(req.params?.id);
            if (!userId) {
                req.session.flashError = 'Invalid user ID.';
                return res.redirect('/platform/users');
            }
            const returnTo = `/platform/users/${userId}`;
            const rawActive = cleanString(req.body?.isActive).toLowerCase();
            const reason = cleanString(req.body?.reason);

            if (rawActive !== 'true' && rawActive !== 'false') {
                req.session.flashError = 'Invalid user status value.';
                return res.redirect(returnTo);
            }
            const reasonError = validateD31Reason(reason);
            if (reasonError) {
                req.session.flashError = reasonError;
                return res.redirect(returnTo);
            }

            try {
                const isActive = rawActive === 'true';
                await apiClient.platform.setUserStatus(
                    req.accessToken,
                    userId,
                    { isActive, reason },
                    apiRequestOptions(req),
                );
                req.session.flashSuccess = isActive ? 'User reactivated.' : 'User deactivated and sessions revoked.';
                return res.redirect(returnTo);
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, returnTo);
                if (handled.handled) return undefined;
                req.session.flashError = handled.message;
                return res.redirect(returnTo);
            }
        },

        async handleResetPassword(req, res) {
            const userId = parsePositiveIntId(req.params?.id);
            if (!userId) {
                req.session.flashError = 'Invalid user ID.';
                return res.redirect('/platform/users');
            }
            const returnTo = `/platform/users/${userId}`;
            const reason = cleanString(req.body?.reason);
            const reasonError = validateD31Reason(reason);
            if (reasonError) {
                req.session.flashError = reasonError;
                return res.redirect(returnTo);
            }

            try {
                const result = await apiClient.platform.resetUserPassword(
                    req.accessToken,
                    userId,
                    { reason },
                    apiRequestOptions(req),
                );
                const tempPw = result?.data?.temporaryPassword;
                if (tempPw) {
                    // Encrypt the one-time password inside cookie-session (ADR-003) with a short 2m TTL
                    // and delete immediately on first render (PA2-AC3).
                    req.session.tempPasswordOnce = {
                        userId,
                        encryptedPassword: encryptToken(tempPw),
                        smsDelivered: Boolean(result?.data?.smsDelivered),
                        expiresAt: Date.now() + TEMP_PASSWORD_TTL_MS,
                    };
                }
                req.session.flashSuccess = 'Temporary password generated. User must change it on next login.';
                return res.redirect(returnTo);
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, returnTo);
                if (handled.handled) return undefined;
                req.session.flashError = handled.message;
                return res.redirect(returnTo);
            }
        },

        async handleForceLogout(req, res) {
            const userId = parsePositiveIntId(req.params?.id);
            if (!userId) {
                req.session.flashError = 'Invalid user ID.';
                return res.redirect('/platform/users');
            }
            const returnTo = `/platform/users/${userId}`;
            const reason = cleanString(req.body?.reason);
            const reasonError = validateD31Reason(reason);
            if (reasonError) {
                req.session.flashError = reasonError;
                return res.redirect(returnTo);
            }

            try {
                const result = await apiClient.platform.forceLogoutUser(
                    req.accessToken,
                    userId,
                    { reason },
                    apiRequestOptions(req),
                );
                const count = Number(result?.data?.revokedSessionsCount || 0);
                req.session.flashSuccess = `Force-logout complete. ${count} active session(s) revoked.`;
                return res.redirect(returnTo);
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, returnTo);
                if (handled.handled) return undefined;
                req.session.flashError = handled.message;
                return res.redirect(returnTo);
            }
        },

        async handleUnlockUser(req, res) {
            const userId = parsePositiveIntId(req.params?.id);
            if (!userId) {
                req.session.flashError = 'Invalid user ID.';
                return res.redirect('/platform/users');
            }
            const returnTo = `/platform/users/${userId}`;
            const reason = cleanString(req.body?.reason);
            const reasonError = validateD31Reason(reason);
            if (reasonError) {
                req.session.flashError = reasonError;
                return res.redirect(returnTo);
            }

            try {
                await apiClient.platform.unlockUser(
                    req.accessToken,
                    userId,
                    { reason },
                    apiRequestOptions(req),
                );
                req.session.flashSuccess = 'User lockout cleared.';
                return res.redirect(returnTo);
            } catch (err) {
                const handled = handlePlatformApiError(err, req, res, returnTo);
                if (handled.handled) return undefined;
                req.session.flashError = handled.message;
                return res.redirect(returnTo);
            }
        },
    };
}

export const defaultPlatformUsersController = createPlatformUsersController();
export default defaultPlatformUsersController;
