import crypto from 'crypto';
import { wantsHtml } from '../utils/requestType.js';

export function generateCsrfToken() {
    return crypto.randomBytes(32).toString('hex');
}

export function csrfProtection(req, res, next) {
    if (!req.session) {
        return next(new Error('Session middleware must be mounted before CSRF middleware'));
    }

    // Ensure session has a cryptographically secure CSRF token
    if (!req.session.csrfToken) {
        req.session.csrfToken = generateCsrfToken();
    }

    // Expose token to all views and templates
    res.locals.csrfToken = req.session.csrfToken;

    // Safe HTTP methods do not mutate state
    const safeMethods = ['GET', 'HEAD', 'OPTIONS'];
    if (safeMethods.includes(req.method)) {
        return next();
    }

    // Validate token on state-changing requests using constant-time comparison
    const clientToken = req.body?._csrf
        || req.headers['x-csrf-token']
        || req.headers['x-xsrf-token'];

    const clientBuf = Buffer.from(String(clientToken || ''));
    const sessionBuf = Buffer.from(String(req.session.csrfToken || ''));

    if (clientBuf.length === 0 || clientBuf.length !== sessionBuf.length || !crypto.timingSafeEqual(clientBuf, sessionBuf)) {
        const error = new Error('Invalid or missing CSRF token. Please refresh the page and try again.');
        error.status = 403;
        error.code = 'EBADCSRFTOKEN';

        if (wantsHtml(req)) {
            return res.status(403).render('error', {
                title: 'Forbidden - CSRF Validation Failed',
                message: 'Your form submission failed security verification. Please return, refresh, and resubmit.',
                statusCode: 403,
            });
        }

        return res.status(403).json({
            success: false,
            error: 'Invalid or missing CSRF token',
        });
    }

    return next();
}

export default csrfProtection;
