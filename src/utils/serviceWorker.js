import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { validateAssetVersion } from './assetVersion.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const swTemplatePath = path.resolve(__dirname, '../../public/sw.js');

const VERSION_PLACEHOLDER = '__ASSET_VERSION__';

const defaultTemplate = fs.readFileSync(swTemplatePath, 'utf8');

/**
 * Injects the validated startup assetVersion into the Service Worker script
 * so every release gets a distinct cache name (`fcpb-<assetVersion>`) and
 * pre-caches versioned asset URLs.
 */
export function renderServiceWorker(assetVersion, template = defaultTemplate) {
    const version = validateAssetVersion(assetVersion, 'service worker assetVersion');
    if (!template.includes(VERSION_PLACEHOLDER)) {
        throw new Error(`Service worker template is missing required placeholder ${VERSION_PLACEHOLDER}`);
    }
    return template.replaceAll(VERSION_PLACEHOLDER, version);
}
