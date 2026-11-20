import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { encryptToken, decryptToken } from '../../src/utils/crypto.js';

describe('Crypto Utility Unit Tests (ADR-003 Token Encryption)', () => {
    it('encrypts and decrypts bearer tokens deterministically and reversibly', () => {
        const rawToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0';
        const encrypted = encryptToken(rawToken);

        assert.ok(encrypted, 'Encrypted token must be non-null');
        assert.notEqual(encrypted, rawToken, 'Ciphertext must differ from plaintext');
        assert.equal(encrypted.includes(rawToken), false, 'Plaintext must not appear in encrypted payload');

        const parts = encrypted.split(':');
        assert.equal(parts.length, 3, 'Payload format must be iv:authTag:ciphertext');

        const decrypted = decryptToken(encrypted);
        assert.equal(decrypted, rawToken, 'Decrypted token must exactly match raw token');
    });

    it('returns null on invalid or tampered payloads', () => {
        assert.equal(decryptToken(null), null);
        assert.equal(decryptToken(''), null);
        assert.equal(decryptToken('invalid-payload'), null);

        // Tamper with ciphertext
        const rawToken = 'secret-token';
        const encrypted = encryptToken(rawToken);
        const [iv, authTag, ciphertext] = encrypted.split(':');
        const tampered = `${iv}:${authTag}:${ciphertext.slice(0, -2)}aa`;

        assert.equal(decryptToken(tampered), null, 'Tampered ciphertext must fail authentication and return null');
    });
});
