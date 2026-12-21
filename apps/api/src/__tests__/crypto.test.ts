import { randomBytes, scryptSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../core/auth/crypto';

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
});
