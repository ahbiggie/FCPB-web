import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import sessionMiddleware from './middleware/session.js';
import csrfProtection from './middleware/csrf.js';
import { loadUser } from './middleware/auth.js';
import { createStationContextMiddleware } from './middleware/stationContext.js';
import { createMainRouter } from './routes/index.js';
import defaultApiClient from './services/apiClient.js';
import config from './config/env.js';
import securityHeaders from './middleware/securityHeaders.js';
import { wantsHtml } from './utils/requestType.js';
import logger from './utils/logger.js';
import { requestId, createHttpLogger } from './middleware/requestContext.js';
import { renderServiceWorker } from './utils/serviceWorker.js';
import { validateAssetVersion } from './utils/assetVersion.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

export function createApp(options = {}) {
    const app = express();
    const apiClient = options.apiClient || defaultApiClient;

    // View engine setup (EJS with auto-escaping)
    app.set('view engine', 'ejs');
    app.set('views', path.join(rootDir, 'views'));

    // Trust reverse proxy (Nginx, ALB, Cloudflare) in production for HTTPS detection (PRD Section 10)
    if (config.isProduction || options.trustProxy) {
        app.set('trust proxy', 1);
    }

    // Disable x-powered-by header and apply security headers (PRD Section 10)
    app.disable('x-powered-by');
    app.use(requestId);
    // options.logHttp / options.httpLog let tests switch request logging on and capture it.
    if (options.logHttp ?? config.logHttp) {
        app.use(createHttpLogger(options.httpLog));
    }
    app.use(securityHeaders());

    // Body parsing middleware (enforcing PRD Section 10 line 550 limit: 100kb)
    app.use(express.urlencoded({ extended: true, limit: '100kb' }));
    app.use(express.json({ limit: '100kb' }));

    // Immutable release asset version for static URLs (?v=...) and SW cache naming (Fix v1.6.1)
    const assetVersion = validateAssetVersion(options.assetVersion ?? config.assetVersion, 'service worker assetVersion');
    const renderedSwScript = renderServiceWorker(assetVersion);
    app.locals.assetVersion = assetVersion;

    // Serve versioned service worker before express.static with no-cache so browsers
    // always detect new releases and evict stale caches on activate.
    app.get('/sw.js', (req, res) => {
        res.set('Content-Type', 'application/javascript; charset=utf-8');
        res.set('Cache-Control', 'no-cache');
        res.send(renderedSwScript);
    });

    // Static assets
    app.use(express.static(path.join(rootDir, 'public')));

    // Session management (httpOnly, SameSite=Lax cookie per ADR-003)
    app.use(sessionMiddleware);

    // CSRF protection on all form submissions and API state-changing routes
    app.use(csrfProtection);

    // Load user session profile into view locals
    app.use(loadUser);

    // Load station context (Admin switcher list + station readingsEnabled) for HTML pages
    const stationContextMiddleware = createStationContextMiddleware(apiClient, {
        cacheTtlMs: options.stationContextCacheTtlMs,
    });
    app.locals.invalidateStationContextCache = stationContextMiddleware.invalidateCache;
    app.use(stationContextMiddleware);

    // Mount application routes
    const mainRouter = options.router || createMainRouter(apiClient);
    app.use('/', mainRouter);

    // 404 Handler
    app.use((req, res) => {
        if (wantsHtml(req)) {
            return res.status(404).render('error', {
                title: 'Page Not Found',
                message: `The requested page (${req.originalUrl}) could not be found.`,
                statusCode: 404,
            });
        }
        return res.status(404).json({
            success: false,
            error: 'Endpoint not found',
        });
    });

    // Central Error Handler
    app.use((err, req, res, next) => {
        const statusCode = err.status || err.statusCode || 500;
        const message = err.message || 'An unexpected internal server error occurred';

        if (statusCode >= 500) {
            logger.error('unhandled request error', {
                requestId: req.id,
                method: req.method,
                path: req.originalUrl.split('?')[0],
                userId: req.session?.user?.id ?? null,
                err,
            });
        }

        if (err.type === 'entity.too.large' || statusCode === 413) {
            if (wantsHtml(req)) {
                return res.status(413).render('error', {
                    title: 'Payload Too Large',
                    message: 'Request payload exceeds 100kb limit',
                    statusCode: 413,
                });
            }
            return res.status(413).json({
                success: false,
                error: 'Request payload exceeds 100kb limit',
            });
        }

        const displayMessage = (statusCode >= 500 && config.isProduction)
            ? 'An unexpected internal server error occurred. Please contact technical support.'
            : message;

        if (wantsHtml(req)) {
            return res.status(statusCode).render('error', {
                title: statusCode === 403 ? 'Access Forbidden' : 'Application Error',
                message: displayMessage,
                statusCode,
            });
        }

        return res.status(statusCode).json({
            success: false,
            error: displayMessage,
            code: err.code || null,
        });
    });

    return app;
}

export const defaultApp = createApp();
export default defaultApp;
