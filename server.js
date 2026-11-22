import defaultApp from './src/app.js';
import config from './src/config/env.js';
import logger from './src/utils/logger.js';

const server = defaultApp.listen(config.port, () => {
    logger.info('web started', { port: config.port, env: config.env, apiBaseUrl: config.apiBaseUrl });
});

function gracefulShutdown(signal) {
    logger.info('web shutting down', { signal });
    server.close(() => {
        process.exit(0);
    });

    // 5 s lets in-flight requests (each bounded by API_TIMEOUT_MS) finish before a forced exit.
    setTimeout(() => {
        logger.error('web forced shutdown after timeout', { signal });
        process.exit(1);
    }, 5000).unref();
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));
