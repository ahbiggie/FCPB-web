import defaultApp from './src/app.js';
import config from './src/config/env.js';

const server = defaultApp.listen(config.port, () => {
    // eslint-disable-next-line no-console
    console.log(`[FCPB-web] Server listening on http://localhost:${config.port} (${config.env})`);
    // eslint-disable-next-line no-console
    console.log(`[FCPB-web] Connecting to API backend at: ${config.apiBaseUrl}`);
});

function gracefulShutdown(signal) {
    // eslint-disable-next-line no-console
    console.log(`[FCPB-web] Received ${signal}. Shutting down gracefully...`);
    server.close(() => {
        // eslint-disable-next-line no-console
        console.log('[FCPB-web] HTTP server closed.');
        process.exit(0);
    });

    setTimeout(() => {
        // eslint-disable-next-line no-console
        console.error('[FCPB-web] Forceful shutdown after timeout.');
        process.exit(1);
    }, 5000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
