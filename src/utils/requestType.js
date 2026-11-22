/**
 * True when the request is a page navigation rather than a background fetch.
 *
 * Browsers send `text/html` in Accept for navigations; scripts such as
 * public/offline.js send `*\/*`. `req.accepts('html')` is true for `*\/*`, so it
 * cannot tell the two apart, and a background fetch would get an HTML page or a
 * login redirect instead of JSON. A missing Accept header counts as a page
 * (plain links, curl, tests).
 *
 * Accepted limits: an `application/xhtml+xml`-only request is treated as a fetch,
 * and `text/html;q=0` as a page. No browser this app supports sends either.
 *
 * @param {import('express').Request} req
 * @returns {boolean}
 */
export function wantsHtml(req) {
    const accept = req.get('accept');
    if (!accept) {
        return true;
    }
    return /\btext\/html\b/i.test(accept);
}
