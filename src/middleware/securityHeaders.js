/**
 * Web Application Security Headers and Content Security Policy (CSP).
 * PRD Section 10 & Phase 8 Layer W5.
 */

import config from '../config/env.js';

export const buildCsp = (isProduction = false) => {
    const directives = [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "connect-src 'self'",
        "worker-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ];

    if (isProduction) {
        directives.push('upgrade-insecure-requests');
    }

    return directives.join('; ');
};

/**
 * Returns Express middleware setting standard Helmet-equivalent security headers.
 *
 * @param {object} [options]
 * @param {string} [options.csp] - Custom CSP directive
 * @returns {Function} Express middleware
 */
export function securityHeaders(options = {}) {
    const csp = options.csp || buildCsp(config.isProduction);

    return (req, res, next) => {
        // Strip X-Powered-By
        res.removeHeader('X-Powered-By');

        // Standard security headers
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'DENY');
        res.setHeader('X-XSS-Protection', '0');
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.setHeader('Origin-Agent-Cluster', '?1');
        res.setHeader('X-DNS-Prefetch-Control', 'off');
        res.setHeader('X-Download-Options', 'noopen');
        res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');

        // HSTS header only in production or when connection is secure
        if (config.isProduction || req.secure) {
            res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
        }

        // Content Security Policy
        res.setHeader('Content-Security-Policy', csp);

        next();
    };
}

export const helmet = securityHeaders;
export default securityHeaders;
