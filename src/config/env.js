import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFileSync } from 'child_process';
import dotenv from 'dotenv';
import { validateAssetVersion } from '../utils/assetVersion.js';

// quiet: dotenv otherwise prints a banner on every start (phase C0, quiet by default).
dotenv.config({ quiet: true });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

/**
 * Resolve the immutable startup asset version used for static asset query params
 * (`?v=<assetVersion>`) and Service Worker cache naming (`fcpb-<assetVersion>`).
 * Precedence: explicit env var (`ASSET_VERSION` / `BUILD_VERSION`) -> `<pkgVersion>-<shortGitSha>` -> `<pkgVersion>`.
 */
export function resolveAssetVersion({ envVars = process.env, pkgVersion, gitSha } = {}) {
    if (envVars.ASSET_VERSION !== undefined && envVars.ASSET_VERSION !== '') {
        return validateAssetVersion(String(envVars.ASSET_VERSION), 'ASSET_VERSION');
    }
    if (envVars.BUILD_VERSION !== undefined && envVars.BUILD_VERSION !== '') {
        return validateAssetVersion(String(envVars.BUILD_VERSION), 'BUILD_VERSION');
    }

    const version = pkgVersion !== undefined ? pkgVersion : readPackageVersion();
    const sha = gitSha !== undefined ? gitSha : readShortGitHash();
    const combined = sha ? `${version}-${sha}` : version;

    return validateAssetVersion(combined, 'derived assetVersion');
}

function readPackageVersion() {
    const pkgPath = path.join(rootDir, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (typeof pkg.version !== 'string' || pkg.version.trim() === '') {
        throw new Error('FATAL: package.json is missing a non-empty "version" string');
    }
    return pkg.version.trim();
}

function readShortGitHash() {
    // Container/tarball releases may deploy without .git or the git binary;
    // falling back to package.json version (or ASSET_VERSION) is documented and deterministic.
    // 1000ms ceiling guarantees a slow or stalled git subprocess cannot block server startup.
    try {
        return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
            cwd: rootDir,
            timeout: 1000,
            stdio: ['ignore', 'pipe', 'ignore'],
            encoding: 'utf8',
        }).trim();
    } catch {
        return '';
    }
}

const env = process.env.NODE_ENV || 'development';
const isProduction = env === 'production';
const isTest = env === 'test';

const sessionSecret = process.env.SESSION_SECRET || (isProduction
    ? null
    : 'fcpb-dev-session-secret-change-in-production-123456');

if (isProduction && !sessionSecret) {
    throw new Error('FATAL: SESSION_SECRET must be configured in production environment');
}

const assetVersion = resolveAssetVersion();

export default {
    env,
    isProduction,
    isTest,
    port: parseInt(process.env.PORT || '4000', 10),
    apiBaseUrl: process.env.API_BASE_URL || 'http://localhost:3000/api/v1',
    sessionSecret,
    apiTimeoutMs: parseInt(process.env.API_TIMEOUT_MS || '10000', 10),
    // Phase C0: one line per request only when LOG_HTTP=true.
    logHttp: process.env.LOG_HTTP === 'true',
    assetVersion,
};
