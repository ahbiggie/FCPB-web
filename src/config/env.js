import dotenv from 'dotenv';

// quiet: dotenv otherwise prints a banner on every start (phase C0, quiet by default).
dotenv.config({ quiet: true });

const env = process.env.NODE_ENV || 'development';
const isProduction = env === 'production';
const isTest = env === 'test';

const sessionSecret = process.env.SESSION_SECRET || (isProduction
    ? null
    : 'fcpb-dev-session-secret-change-in-production-123456');

if (isProduction && !sessionSecret) {
    throw new Error('FATAL: SESSION_SECRET must be configured in production environment');
}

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
};
