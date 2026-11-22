import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { createApp } from '../../src/app.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

async function freePort() {
    const server = net.createServer();
    await new Promise((resolve) => server.listen(0, resolve));
    const { port } = server.address();
    await new Promise((resolve) => server.close(resolve));
    return port;
}

describe('C0 web logging and browser-file quiet mode (CHANGE_PROMPT 3a)', () => {
    it('C0 development boot prints exactly one JSON info line (no dotenv banner, no console text)', async () => {
        const port = await freePort();
        // Blank strings so a developer's .env cannot switch logging on for this check.
        const env = { ...process.env, NODE_ENV: 'development', PORT: String(port), LOG_LEVEL: '', LOG_HTTP: '' };
        delete env.NODE_TEST_CONTEXT;
        const child = spawn(process.execPath, ['server.js'], { cwd: repoRoot, env });
        let output = '';
        child.stdout.on('data', (chunk) => { output += chunk; });
        child.stderr.on('data', (chunk) => { output += chunk; });
        try {
            // 15 s: a cold start normally takes well under 1 s.
            const deadline = Date.now() + 15000;
            while (!output.includes('"web started"')) {
                if (Date.now() > deadline || child.exitCode !== null) {
                    throw new Error(`web server did not start; output:\n${output}`);
                }
                await new Promise((resolve) => setTimeout(resolve, 50));
            }
            await new Promise((resolve) => setTimeout(resolve, 200));
        } finally {
            child.kill();
        }
        const lines = output.split('\n').filter(Boolean);
        assert.equal(lines.length, 1, `expected one line, got:\n${output}`);
        const start = JSON.parse(lines[0]);
        assert.equal(start.level, 'info');
        assert.equal(start.msg, 'web started');
    });

    it('C0 gives every response an X-Request-Id, reusing a caller id only if it is a UUID', async () => {
        const app = createApp();
        const fresh = await request(app).get('/login');
        assert.match(fresh.headers['x-request-id'], /^[0-9a-f-]{36}$/);

        const uuid = '0b6f3c1e-8a2d-4c5e-9f10-123456789abc';
        const kept = await request(app).get('/login').set('X-Request-Id', uuid);
        assert.equal(kept.headers['x-request-id'], uuid);

        const injected = await request(app).get('/login').set('X-Request-Id', 'abc" level=error forged');
        assert.notEqual(injected.headers['x-request-id'], 'abc" level=error forged');
        assert.match(injected.headers['x-request-id'], /^[0-9a-f-]{36}$/, 'non-UUID ids are replaced');
    });

    it('C0 logs one request line only when LOG_HTTP is on, without the query string or body', async () => {
        const lines = [];
        const httpLog = { info: (msg, context) => lines.push({ msg, ...context }) };

        await request(createApp({ logHttp: false, httpLog })).get('/login?phone=08031234567');
        assert.equal(lines.length, 0, 'off by default');

        const res = await request(createApp({ logHttp: true, httpLog })).get('/login?phone=08031234567');
        assert.equal(lines.length, 1);
        assert.equal(lines[0].msg, 'http');
        assert.equal(lines[0].path, '/login');
        assert.equal(lines[0].status, 200);
        assert.equal(lines[0].requestId, res.headers['x-request-id']);
        assert.ok(!JSON.stringify(lines[0]).includes('0803'), 'no query string');
        assert.equal(lines[0].body, undefined);
    });

    it('C0 public/offline.js stays under the 15 kb budget (PRD Section 11, D13: no minifier)', () => {
        const bytes = fs.statSync(path.join(repoRoot, 'public', 'offline.js')).size;
        // 15,000, the stricter reading of "< 15 kb".
        assert.ok(bytes < 15000, `offline.js is ${bytes} bytes`);
    });

    it('C0 browser files only call console behind their DEBUG flag', () => {
        for (const file of ['offline.js', 'sw.js']) {
            const source = fs.readFileSync(path.join(repoRoot, 'public', file), 'utf8');
            const lines = source.split(/\r?\n/);
            lines.forEach((line, i) => {
                if (/console\./.test(line)) {
                    const context = lines.slice(Math.max(0, i - 2), i + 1).join('\n');
                    assert.match(context, /\bDEBUG\b/, `${file}:${i + 1} calls console outside a DEBUG guard`);
                }
            });
        }
    });

    it('C0 the login page and the shared header carry the #sync-status region that offline.js fills when a sync fails', async () => {
        const res = await request(createApp()).get('/login');
        assert.equal(res.status, 200);
        const header = fs.readFileSync(path.join(repoRoot, 'views', 'partials', 'header.ejs'), 'utf8');
        assert.match(header, /id="sync-status"/);
        assert.match(res.text, /<div id="sync-status" class="sync-status hidden" role="status" aria-live="polite"><\/div>/);
        const offline = fs.readFileSync(path.join(repoRoot, 'public', 'offline.js'), 'utf8');
        assert.match(offline, /showSyncProblem\('Sync failed\./, 'a failed sync must be shown in the page');
    });
});
