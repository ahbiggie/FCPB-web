/**
 * Role hierarchy helpers (PRD Section 3.1, v1.6 D28 & D33; Fix v1.6.1).
 * `superadmin` sits above `admin` on company/station capabilities while `/platform/*`
 * routes check `role === 'superadmin'` strictly via `requireRole('superadmin')`.
 * Kept byte-identical between `fuel-customer-insight-api/src/utils/roles.js`
 * and `FCPB-web/src/utils/roles.js`.
 */

export function isAdminOrAbove(role) {
    return role === 'admin' || role === 'superadmin';
}

export function isManagerOrAbove(role) {
    return role === 'manager' || role === 'admin' || role === 'superadmin';
}

export function roleSatisfies(userRole, allowedRoles) {
    if (typeof userRole !== 'string' || !userRole) return false;
    const allowed = Array.isArray(allowedRoles) ? allowedRoles : [allowedRoles];
    return allowed.includes(userRole)
        || (userRole === 'superadmin' && allowed.includes('admin'));
}
