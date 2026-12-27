import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from 'node:crypto';

const KEY_LENGTH = 64;
const SCRYPT_N = 32_768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_MAXMEM = 64 * 1024 * 1024;

const MIN_SCRYPT_N = 16_384;
const MAX_SCRYPT_N = 65_536;
const MIN_SCRYPT_R = 1;
const MAX_SCRYPT_R = 16;
const MIN_SCRYPT_P = 1;
const MAX_SCRYPT_P = 4;

// Precomputed valid hardened scrypt format string used solely to equalize login timing on unknown emails.
export const DUMMY_PASSWORD_HASH = `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${'0'.repeat(32)}$${'0'.repeat(KEY_LENGTH * 2)}`;

/**
 * Returns true when a stored password hash uses the legacy 3-part format or a
 * weaker scrypt cost parameter than the current default.
 */
export function needsPasswordRehash(storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length === 3 && parts[0] === 'scrypt') {
    return true;
  }
  if (parts.length === 6 && parts[0] === 'scrypt') {
    const n = Number(parts[1]);
    return !Number.isInteger(n) || n < SCRYPT_N;
  }
  return false;
}

function deriveScrypt(
  password: string,
  salt: string,
  keyLength: number,
  options: ScryptOptions,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, keyLength, options, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

const HEX_PATTERN = /^[0-9a-f]+$/i;

function isPowerOfTwo(n: number): boolean {
  return Number.isInteger(n) && n > 0 && (n & (n - 1)) === 0;
}

export async function hashPassword(password: string): Promise<string> {
  const saltHex = randomBytes(16).toString('hex');
  const derived = await deriveScrypt(password, saltHex, KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${saltHex}$${derived.toString('hex')}`;
}

export async function verifyPassword(
  password: string,
  storedHash: string,
): Promise<boolean> {
  const parts = storedHash.split('$');

  let saltHex: string;
  let keyHex: string;
  let options: ScryptOptions;

  if (parts.length === 6 && parts[0] === 'scrypt') {
    const [, rawN, rawR, rawP, s, k] = parts;
    const n = Number(rawN);
    const r = Number(rawR);
    const p = Number(rawP);
    if (
      !isPowerOfTwo(n) ||
      n < MIN_SCRYPT_N ||
      n > MAX_SCRYPT_N ||
      !Number.isInteger(r) ||
      r < MIN_SCRYPT_R ||
      r > MAX_SCRYPT_R ||
      !Number.isInteger(p) ||
      p < MIN_SCRYPT_P ||
      p > MAX_SCRYPT_P ||
      !s ||
      !k ||
      !HEX_PATTERN.test(s) ||
      !HEX_PATTERN.test(k) ||
      k.length !== KEY_LENGTH * 2
    ) {
      return false;
    }
    const requiredBytes = 128 * n * r + 128 * r * p;
    if (requiredBytes >= SCRYPT_MAXMEM) {
      return false;
    }
    saltHex = s;
    keyHex = k;
    options = { N: n, r, p, maxmem: SCRYPT_MAXMEM };
  } else if (parts.length === 3 && parts[0] === 'scrypt') {
    // Legacy Node default scrypt format (N=16384, r=8, p=1)
    const [, s, k] = parts;
    if (
      !s ||
      !k ||
      !HEX_PATTERN.test(s) ||
      !HEX_PATTERN.test(k) ||
      k.length !== KEY_LENGTH * 2
    ) {
      return false;
    }
    saltHex = s;
    keyHex = k;
    options = { N: 16_384, r: 8, p: 1, maxmem: SCRYPT_MAXMEM };
  } else {
    return false;
  }

  const expectedBuffer = Buffer.from(keyHex, 'hex');
  if (expectedBuffer.length !== KEY_LENGTH) {
    return false;
  }

  let derivedBuffer: Buffer;
  try {
    derivedBuffer = await deriveScrypt(password, saltHex, KEY_LENGTH, options);
  } catch (error: unknown) {
    const code = (error as { code?: string })?.code;
    if (code === 'ERR_OSSL_EVP_MEMORY_LIMIT_EXCEEDED' || code === 'ERR_CRYPTO_INVALID_SCRYPT_PARAMS') {
      return false;
    }
    throw error;
  }
  if (derivedBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(derivedBuffer, expectedBuffer);
}

export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
