import crypto from 'node:crypto';
import logger from '../utils/logger.js';

// A caller-supplied id is reused only if it is a plain UUID, so a client cannot
// inject arbitrary text into log lines through this header.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Gives every request an id (req.id, echoed as X-Request-Id) so log lines from
 * one request can be joined (PRD Section 11, Logging). Same rule as the API repo's
 * requestContext.js.
 */
export function requestId(req, res, next) {
    const incoming = req.get('x-request-id');
    req.id = incoming && UUID.test(incoming) ? incoming : crypto.randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
}

/**
 * One info line per finished request, only when LOG_HTTP=true (mounted in app.js).
 * Logs the path without its query string and never the body: queries carry
 * search terms such as phone numbers, and bodies carry passwords and OTPs.
 * Differs from the API repo's version in two ways: the user comes from the web
 * session, and the logger is injectable so tests can capture the line.
 *
 * @param {{ info: Function }} [log]
 */
export function createHttpLogger(log = logger) {
    return function httpLogger(req, res, next) {
        const startedAt = process.hrtime.bigint();
        res.on('finish', () => {
            log.info('http', {
                requestId: req.id,
                method: req.method,
                path: req.originalUrl.split('?')[0],
                status: res.statusCode,
                durationMs: Number((process.hrtime.bigint() - startedAt) / 1000000n),
                userId: req.session?.user?.id ?? null,
            });
        });
        next();
    };
}
