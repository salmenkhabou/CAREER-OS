import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

// Keep a versioned encoding so credentials can be upgraded independently.
const format = 'scrypt-131072-8-1';
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 },
      (err, key) => err ? reject(err) : resolve(key));
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return [format, salt, (await derive(password, salt)).toString('hex')].join('$');
}

export async function matchesPassword(password: string, stored?: string | null) {
  // Always derive a key, including for an unknown account.
  const [version, salt, key] = (stored || '').split('$');
  const actual = await derive(password, salt || randomBytes(16).toString('hex'));
  const expected = Buffer.from(key || '', 'hex');
  return version === format && actual.length === expected.length && timingSafeEqual(actual, expected);
}
