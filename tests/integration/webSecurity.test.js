import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execSync } from 'node:child_process';
import { createApp } from '../../src/app.js';
import { buildCsp } from '../../src/middleware/securityHeaders.js';

describe('Web Server Security & Production Hardening Tests (Layer W5 - PRD Section 10)', () => {
    let server;
    let baseUrl;
    let app;

    before(async () => {
        app = createApp();
        await new Promise((resolve) => {
            server = http.createServer(app);
            server.listen(0, '127.0.0.1', () => {
                const port = server.address().port;
                baseUrl = `http://127.0.0.1:${port}`;
                resolve();
            });
        });
    });

    after(async () => {
        if (server) {
            await new Promise((resolve) => server.close(resolve));
        }
    });

    describe('Helmet Security Headers (PRD Section 10)', () => {
        it('sets all required security headers and strips X-Powered-By', async () => {
            const res = await fetch(`${baseUrl}/login`);
            assert.equal(res.status, 200);

            // Verify X-Powered-By is stripped
            assert.equal(res.headers.get('x-powered-by'), null);

            // Verify standard headers
            assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
            assert.equal(res.headers.get('x-frame-options'), 'DENY');
            assert.equal(res.headers.get('x-xss-protection'), '0');
            assert.equal(res.headers.get('cross-origin-opener-policy'), 'same-origin');
            assert.equal(res.headers.get('cross-origin-resource-policy'), 'same-origin');
            assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
            assert.equal(res.headers.get('origin-agent-cluster'), '?1');
            assert.equal(res.headers.get('x-dns-prefetch-control'), 'off');
            assert.equal(res.headers.get('x-download-options'), 'noopen');
            assert.equal(res.headers.get('x-permitted-cross-domain-policies'), 'none');

            // Verify Content-Security-Policy includes unsafe-inline for forecourt keypad
            const csp = res.headers.get('content-security-policy');
            assert.ok(csp, 'CSP header should be present');
            assert.ok(csp.includes("default-src 'self'"));
            assert.ok(csp.includes("script-src 'self' 'unsafe-inline'"));
            assert.ok(csp.includes("worker-src 'self'"));
            assert.ok(csp.includes("object-src 'none'"));
            assert.ok(csp.includes("frame-ancestors 'none'"));
        });

        it('buildCsp adds upgrade-insecure-requests in production mode', () => {
            const devCsp = buildCsp(false);
            const prodCsp = buildCsp(true);

            assert.equal(devCsp.includes('upgrade-insecure-requests'), false);
            assert.equal(prodCsp.includes('upgrade-insecure-requests'), true);
        });
    });

    describe('Payload Limits (PRD Section 10: 100kb limit)', () => {
        it('rejects oversized JSON payload (>100kb) with HTTP 413', async () => {
            const largeData = 'B'.repeat(110 * 1024);
            const res = await fetch(`${baseUrl}/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                },
                body: JSON.stringify({ phone: '+2348011223344', padding: largeData }),
            });

            assert.equal(res.status, 413);
            const body = await res.json();
            assert.equal(body.success, false);
            assert.ok(body.error.includes('100kb'));
        });

        it('rejects oversized URL-encoded form payload (>100kb) with HTTP 413', async () => {
            const largeData = 'padding=' + 'C'.repeat(110 * 1024);
            const res = await fetch(`${baseUrl}/login`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Accept: 'text/html',
                },
                body: largeData,
            });

            assert.equal(res.status, 413);
            const html = await res.text();
            assert.ok(html.includes('100kb') || html.includes('Payload Too Large'));
        });
    });

    describe('Production Session Security Configuration (ADR-003 & PRD Section 10)', () => {
        it('sets session cookie with httpOnly and sameSite=lax on wire response', async () => {
            const res = await fetch(`${baseUrl}/login`);
            assert.equal(res.status, 200);

            const setCookie = res.headers.get('set-cookie') || '';
            assert.ok(setCookie.includes('fcpb_session='), 'Session cookie must be set');
            assert.ok(setCookie.toLowerCase().includes('httponly'), 'Session cookie must be httpOnly');
            assert.ok(setCookie.toLowerCase().includes('samesite=lax'), 'Session cookie must have sameSite=lax');
        });

        it('recognizes HTTPS behind TLS reverse proxy when trust proxy is active', async () => {
            const proxyApp = createApp({ trustProxy: true });
            const proxyServer = http.createServer(proxyApp);
            await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
            const proxyPort = proxyServer.address().port;

            try {
                const res = await fetch(`http://127.0.0.1:${proxyPort}/login`, {
                    headers: {
                        'X-Forwarded-Proto': 'https',
                    },
                });
                assert.equal(res.status, 200);
                assert.ok(res.headers.get('strict-transport-security'), 'HSTS header must be set when connection is secure');
            } finally {
                await new Promise((resolve) => proxyServer.close(resolve));
            }
        });

        it('fails startup fast if SESSION_SECRET is unset in production environment', () => {
            assert.throws(() => {
                execSync('node -e "process.env.NODE_ENV=\'production\'; delete process.env.SESSION_SECRET; import(\'./src/config/env.js\')"', {
                    cwd: process.cwd(),
                    stdio: 'pipe',
                });
            }, /SESSION_SECRET must be configured in production/);
        });

        it('static assets and offline files are served with proper security headers', async () => {
            const swRes = await fetch(`${baseUrl}/sw.js`);
            assert.equal(swRes.status, 200);
            assert.equal(swRes.headers.get('x-content-type-options'), 'nosniff');
            assert.ok(swRes.headers.get('content-security-policy'));

            const offlineRes = await fetch(`${baseUrl}/offline.js`);
            assert.equal(offlineRes.status, 200);
            assert.equal(offlineRes.headers.get('x-content-type-options'), 'nosniff');

            const cssRes = await fetch(`${baseUrl}/css/style.css`);
            assert.equal(cssRes.status, 200);
            assert.equal(cssRes.headers.get('x-content-type-options'), 'nosniff');
        });
    });
});
