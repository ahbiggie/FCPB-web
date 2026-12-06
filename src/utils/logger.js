/**
 * The one logger for the web server (phase C0). Same code as the API repo's
 * src/utils/logger.js: the two repos share no package, so keep them in step by hand.
 * A thin wrapper over process.stdout / process.stderr: no dependency, one JSON
 * line per entry.
 *
 * Levels: error < warn < info < debug. The threshold comes from LOG_LEVEL
 * (default `info`, or `warn` under NODE_ENV=test or inside `node --test`, so test
 * output stays readable).
 *
 * Privacy (PRD Section 10 and Section 11 "Logging"): values under keys that look
 * like secrets are replaced, and phone numbers are cut to their last 4 digits.
 * Callers should still pass ids, not whole records.
 */

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

// Keys whose values must never reach a log line (tokens, passwords, OTP codes, cookies).
// `^otp` and `^code` are anchored so keys like statusCode or errorCode stay visible.
const SECRET_KEY = /pass(word)?|token|secret|authorization|cookie|apikey|api_key|devotp|otpcode|^otp|^code(hash)?$/i;
const PHONE_KEY = /phone|recipient/i;
// Identifier keys (id, requestId, userId, voucherId...) hold UUIDs or numbers, not
// free text; masking digit runs inside a UUID would break log correlation.
const ID_KEY = /^id$|Id$/;
// Phone-like runs of 10 to 14 digits, optionally split by single spaces or hyphens
// ("+234 803 123 4567", "0803-123-4567"). It also masks other long digit runs; that
// over-masking is harmless, while missing a phone would leak PII (PRD Section 11).
const PHONE_VALUE = /\+?\d(?:[ -]?\d){9,13}/g;

/**
 * Keeps the last 4 digits of every phone-like number in a string.
 * @param {string} text
 * @returns {string}
 */
export function maskPhones(text) {
    return String(text).replace(PHONE_VALUE, (match) => `***${match.replace(/[ -]/g, '').slice(-4)}`);
}

/**
 * Returns the threshold level for an environment.
 * Test runs default to `warn`: under NODE_ENV=test, or when the process runs
 * inside `node --test` (which sets NODE_TEST_CONTEXT), since `npm test` does not
 * set NODE_ENV and .env says development.
 * @param {string|undefined} requested - LOG_LEVEL value
 * @param {string} nodeEnv
 * @param {boolean} [underTestRunner]
 * @returns {'error'|'warn'|'info'|'debug'}
 */
export function resolveLevel(requested, nodeEnv, underTestRunner = Boolean(process.env.NODE_TEST_CONTEXT)) {
    const value = String(requested || '').toLowerCase();
    if (Object.hasOwn(LEVELS, value)) {
        return value;
    }
    return nodeEnv === 'test' || underTestRunner ? 'warn' : 'info';
}

function serializeError(err, includeStack) {
    const out = { name: err.name, message: maskPhones(err.message) };
    if (err.code) out.code = err.code;
    if (err.statusCode) out.statusCode = err.statusCode;
    if (includeStack && err.stack) out.stack = maskPhones(err.stack);
    return out;
}

// Depth 4 and 50 array items are far more than any log context here needs (a few
// ids and an error); the limits only stop a circular or huge object from stalling
// the process or flooding the log.
const MAX_DEPTH = 4;
const MAX_ARRAY_ITEMS = 50;

/**
 * Copies a context object, redacting secrets and masking phones.
 */
export function sanitize(value, includeStack = false, depth = 0) {
    if (value instanceof Error) return serializeError(value, includeStack);
    if (value === null || typeof value !== 'object') {
        return typeof value === 'string' ? maskPhones(value) : value;
    }
    if (value instanceof Date) return value.toISOString();
    if (depth >= MAX_DEPTH) return '[truncated]';
    if (Array.isArray(value)) return value.slice(0, MAX_ARRAY_ITEMS).map((v) => sanitize(v, includeStack, depth + 1));

    const out = {};
    for (const [key, v] of Object.entries(value)) {
        if (SECRET_KEY.test(key)) {
            out[key] = '[redacted]';
        } else if (ID_KEY.test(key) && (typeof v === 'string' || typeof v === 'number')) {
            out[key] = v;
        } else if (PHONE_KEY.test(key) && v != null) {
            out[key] = maskPhones(v);
        } else {
            out[key] = sanitize(v, includeStack, depth + 1);
        }
    }
    return out;
}

/**
 * Builds a logger writing to the given streams. Exported for tests; the app uses
 * the default instance below.
 * @param {object} [options]
 * @param {string} [options.level]
 * @param {{ write: Function }} [options.out] - info/debug stream
 * @param {{ write: Function }} [options.err] - error/warn stream
 * @param {() => Date} [options.now]
 */
export function createLogger({
    level = resolveLevel(process.env.LOG_LEVEL, process.env.NODE_ENV || 'development'),
    out = process.stdout,
    err = process.stderr,
    now = () => new Date(),
} = {}) {
    const threshold = LEVELS[level];

    function write(entryLevel, msg, context = {}) {
        if (LEVELS[entryLevel] > threshold) return;
        // Context first, so a context key named time, level or msg cannot overwrite them.
        const entry = {
            ...sanitize(context, entryLevel === 'error'),
            time: now().toISOString(),
            level: entryLevel,
            msg: maskPhones(msg),
        };
        const stream = LEVELS[entryLevel] <= LEVELS.warn ? err : out;
        stream.write(`${JSON.stringify(entry)}\n`);
    }

    return {
        level,
        isLevelEnabled: (l) => LEVELS[l] <= threshold,
        error: (msg, context) => write('error', msg, context),
        warn: (msg, context) => write('warn', msg, context),
        info: (msg, context) => write('info', msg, context),
        debug: (msg, context) => write('debug', msg, context),
    };
}

const logger = createLogger();

export default logger;
