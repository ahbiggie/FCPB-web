import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createLogger, resolveLevel, maskPhones, sanitize } from '../../src/utils/logger.js';

function capture() {
    const lines = [];
    return { lines, write: (chunk) => lines.push(JSON.parse(chunk)) };
}

describe('C0 logger (src/utils/logger.js)', () => {
    it('C0 defaults to info, or warn under tests, and honours LOG_LEVEL', () => {
        assert.equal(resolveLevel(undefined, 'development', false), 'info');
        assert.equal(resolveLevel(undefined, 'development', true), 'warn', 'inside node --test');
        assert.equal(resolveLevel(undefined, 'test'), 'warn');
        assert.equal(resolveLevel('DEBUG', 'test'), 'debug');
        assert.equal(resolveLevel('verbose', 'production', false), 'info', 'unknown values fall back to the default');
    });

    it('C0 writes one JSON line per entry, errors and warnings to stderr, the rest to stdout', () => {
        const out = capture();
        const err = capture();
        const logger = createLogger({ level: 'debug', out, err, now: () => new Date('2026-11-22T00:00:00Z') });

        logger.info('api started', { port: 3000 });
        logger.debug('sql', { sql: 'SELECT 1' });
        logger.warn('slow');
        logger.error('boom', { requestId: 'r1' });

        assert.deepEqual(out.lines.map((l) => l.msg), ['api started', 'sql']);
        assert.deepEqual(err.lines.map((l) => l.msg), ['slow', 'boom']);
        assert.deepEqual(out.lines[0], { time: '2026-11-22T00:00:00.000Z', level: 'info', msg: 'api started', port: 3000 });
        assert.equal(err.lines[1].requestId, 'r1');

        logger.info('real message', { msg: 'spoof', level: 'error' });
        assert.equal(out.lines[2].msg, 'real message', 'context cannot overwrite core fields');
        assert.equal(out.lines[2].level, 'info');
    });

    it('C0 drops entries below the threshold', () => {
        const out = capture();
        const err = capture();
        const logger = createLogger({ level: 'warn', out, err });
        logger.info('hidden');
        logger.debug('hidden');
        logger.warn('shown');
        assert.equal(out.lines.length, 0);
        assert.equal(err.lines.length, 1);
    });

    it('C0 never logs tokens, passwords or OTPs, and keeps only the last 4 digits of phones', () => {
        const clean = sanitize({
            password: 'hunter2',
            accessToken: 'eyJabc',
            refreshToken: 'r',
            otp: '123456',
            codeHash: 'x',
            authorization: 'Bearer eyJabc',
            phone: '+2348031234567',
            nested: { ownerPhone: '08031234567', note: 'call +2348031234567 now' },
        });
        assert.equal(clean.password, '[redacted]');
        assert.equal(clean.accessToken, '[redacted]');
        assert.equal(clean.refreshToken, '[redacted]');
        assert.equal(clean.otp, '[redacted]');
        assert.equal(clean.codeHash, '[redacted]');
        assert.equal(clean.authorization, '[redacted]');
        assert.equal(clean.phone, '***4567');
        assert.equal(clean.nested.ownerPhone, '***4567');
        assert.equal(clean.nested.note, 'call ***4567 now');
        assert.equal(sanitize({ statusCode: 503 }).statusCode, 503, 'status codes are not secrets');
        assert.equal(maskPhones('call +234 803 123 4567 or 0803-123-4567'), 'call ***4567 or ***4567');
        const uuid = '12345678-1234-4123-8123-123456789012';
        assert.equal(sanitize({ requestId: uuid }).requestId, uuid, 'identifiers are never masked');
        assert.deepEqual(Object.keys(sanitize({ msg: 'x' })), ['msg']);
    });

    it('C0 serialises errors with a stack only at error level, and masks phones in messages', () => {
        const err = new Error('SMS to +2348031234567 failed');
        assert.deepEqual(Object.keys(sanitize(err)), ['name', 'message']);
        assert.ok(sanitize(err, true).stack);
        assert.equal(sanitize(err).message, 'SMS to ***4567 failed');
        assert.equal(maskPhones('ids 42 and 2026'), 'ids 42 and 2026', 'short numbers are not phones');
    });

    it('C0 stops at a fixed depth instead of walking a circular object', () => {
        const loop = { a: {} };
        loop.a.b = loop;
        assert.doesNotThrow(() => sanitize(loop));
    });
});
