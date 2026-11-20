import crypto from 'crypto';
import config from '../config/env.js';

// Derive a deterministic 32-byte encryption key from session secret via scrypt
const SALT = 'fcpb-token-encryption-salt-v1';
const KEY = crypto.scryptSync(config.sessionSecret, SALT, 32);
const ALGORITHM = 'aes-256-gcm';

/**
 * Encrypts sensitive bearer tokens before placing them in session cookies.
 * Format: iv:authTag:encryptedHex
 * PRD Section 9 & ADR-003: Zero token exposure to client-side storage.
 */
export function encryptToken(plainText) {
    if (!plainText || typeof plainText !== 'string') {
        return null;
    }

    const iv = crypto.randomBytes(12); // 96-bit IV recommended for GCM
    const cipher = crypto.createCipheriv(ALGORITHM, KEY, iv);

    let encrypted = cipher.update(plainText, 'utf8', 'hex');
    encrypted += cipher.final('hex');

    const authTag = cipher.getAuthTag();

    return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

/**
 * Decrypts encrypted tokens retrieved from server-side session.
 * Throws or returns null if tampered or invalid.
 */
export function decryptToken(encryptedPayload) {
    if (!encryptedPayload || typeof encryptedPayload !== 'string') {
        return null;
    }

    const parts = encryptedPayload.split(':');
    if (parts.length !== 3) {
        return null;
    }

    const [ivHex, authTagHex, encryptedText] = parts;

    try {
        const iv = Buffer.from(ivHex, 'hex');
        const authTag = Buffer.from(authTagHex, 'hex');

        if (iv.length !== 12 || authTag.length !== 16) {
            return null;
        }

        const decipher = crypto.createDecipheriv(ALGORITHM, KEY, iv);
        decipher.setAuthTag(authTag);

        let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
        decrypted += decipher.final('utf8');

        return decrypted;
    } catch {
        // Return null on decryption/tampering failure without leaking crypto internals
        return null;
    }
}
