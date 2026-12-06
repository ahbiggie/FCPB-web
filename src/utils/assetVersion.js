/**
 * Shared validation for the immutable startup asset version (`?v=<assetVersion>`
 * and Service Worker cache name `fcpb-<assetVersion>`).
 */
export const ASSET_VERSION_RE = /^[A-Za-z0-9._-]{1,64}$/;

export function validateAssetVersion(value, label = 'assetVersion') {
    const trimmed = typeof value === 'string' ? value.trim() : '';
    if (!ASSET_VERSION_RE.test(trimmed)) {
        throw new Error(`Invalid ${label} "${String(value ?? '')}": must match ${ASSET_VERSION_RE}`);
    }
    return trimmed;
}
