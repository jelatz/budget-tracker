import { randomBytes, scryptSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from '../core/auth/crypto';

describe('password hashing (scrypt)', () => {
  it('hashes with hardened 5-part format (N=32768, r=8, p=1) and verifies round-trip', async () => {
    const hash = await hashPassword('correct-horse-battery-staple');
    expect(hash.startsWith('scrypt$32768$8$1$')).toBe(true);
    expect(hash.split('$')).toHaveLength(6);
    expect(await verifyPassword('correct-horse-battery-staple', hash)).toBe(true);
    expect(await verifyPassword('wrong-password', hash)).toBe(false);
  });

  it('remains compatible with legacy 3-part scrypt$salt$hash hashes', async () => {
    const salt = randomBytes(16).toString('hex');
    const derived = scryptSync('legacy-pass', salt, 64).toString('hex');
    const legacyHash = `scrypt$${salt}$${derived}`;
    expect(await verifyPassword('legacy-pass', legacyHash)).toBe(true);
    expect(await verifyPassword('wrong-pass', legacyHash)).toBe(false);
  });

  it('rejects malformed or DoS-cost scrypt parameters safely', async () => {
    const salt = '00'.repeat(16);
    const key = '11'.repeat(64);
    expect(await verifyPassword('pw', `scrypt$1048576$8$1$${salt}$${key}`)).toBe(false);
    expect(await verifyPassword('pw', `scrypt$12345$8$1$${salt}$${key}`)).toBe(false);
    expect(await verifyPassword('pw', `scrypt$32768$32$1$${salt}$${key}`)).toBe(false);
    expect(await verifyPassword('pw', `scrypt$32768$8$9$${salt}$${key}`)).toBe(false);
    expect(await verifyPassword('pw', 'invalid-hash')).toBe(false);
  });

  it('uses hardened N=32768 parameters for DUMMY_PASSWORD_HASH and detects legacy hashes for rehash', async () => {
    expect(DUMMY_PASSWORD_HASH.startsWith('scrypt$32768$8$1$')).toBe(true);
    expect(DUMMY_PASSWORD_HASH.split('$')).toHaveLength(6);
    expect(await verifyPassword('wrong-password', DUMMY_PASSWORD_HASH)).toBe(false);
    expect(needsPasswordRehash(`scrypt$${'00'.repeat(16)}$${'11'.repeat(64)}`)).toBe(true);
    expect(needsPasswordRehash(`scrypt$16384$8$1$${'00'.repeat(16)}$${'11'.repeat(64)}`)).toBe(true);
    const currentHash = await hashPassword('fresh-password-123');
    expect(needsPasswordRehash(currentHash)).toBe(false);
  });
});
