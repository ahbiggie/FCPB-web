import cookieSession from 'cookie-session';
import config from '../config/env.js';

export const sessionMiddleware = cookieSession({
    name: 'fcpb_session',
    keys: [config.sessionSecret],
    maxAge: 24 * 60 * 60 * 1000, // 24 hours
    httpOnly: true, // Prevents client-side JS access to session cookie
    sameSite: 'lax', // Protects against cross-site request forgery
    secure: config.isProduction, // HTTPS required in production (PRD Section 9, ADR-003)
});

export default sessionMiddleware;
