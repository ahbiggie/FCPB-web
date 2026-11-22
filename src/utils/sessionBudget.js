/**
 * cookie-session stores the whole session as base64-encoded JSON in one cookie.
 * Browsers drop a cookie above 4096 bytes (name + value + attributes) without any
 * error, which logs the user out mid-fill. 3800 bytes leaves room for the cookie
 * name, the `; path=/; expires=...; samesite=lax; secure; httponly` attributes
 * (about 120 bytes) and a small margin.
 */
export const SESSION_COOKIE_BUDGET_BYTES = 3800;

/**
 * Bytes the session will occupy as a cookie value (base64 of its JSON), the same
 * encoding cookie-session uses.
 * @param {object} session
 * @returns {number}
 */
export function encodedSessionBytes(session) {
    return Buffer.from(JSON.stringify(session)).toString('base64').length;
}

/**
 * Fails loudly instead of letting the browser silently drop the session cookie.
 * @param {object} session
 * @throws {Error} statusCode 500 when the session would exceed the budget
 */
export function assertSessionFitsCookie(session) {
    const bytes = encodedSessionBytes(session);
    if (bytes > SESSION_COOKIE_BUDGET_BYTES) {
        const err = new Error(
            'This vehicle has too much data to keep in your login session. Please ask the Manager to remove unused drivers, then look it up again.',
        );
        // 500, not 422: the request was valid; the limit is this app's session storage, not the input.
        err.statusCode = 500;
        err.sessionBytes = bytes;
        throw err;
    }
}
