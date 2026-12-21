import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Db } from '../src/db';
import { consumeCode, mailStatus, sendCode } from '../src/mail';

test('registration defaults to loopback only, then requires single-use verified mail', async t => {
  const prior = process.env;
  process.env = { ...prior, RESEND_API_KEY: '', EMAIL_CODE_SECRET: '', RESEND_FROM: '' };
  t.after(() => { process.env = prior; });
  assert.equal(mailStatus('https://career.example.org').enabled, false);
  assert.deepEqual(mailStatus('http://127.0.0.1:3000'), { enabled: true, verification: false, recovery: false });
  Object.assign(process.env, {
    RESEND_API_KEY: 'test', RESEND_FROM: 'accounts@example.org', EMAIL_CODE_SECRET: randomBytes(32).toString('hex'),
  });
  assert.deepEqual(mailStatus('https://career.example.org'), { enabled: true, verification: true, recovery: true });

  const records = new Map<string, Date>();
  const db = {
    user: { findUnique: async () => ({ passwordHash: 'revision' }) },
    oAuthState: {
      create: async ({ data }: any) => records.set(data.id, data.expiresAt),
      deleteMany: async ({ where }: any) => {
        if (!where.id || !records.has(where.id)) return { count: 0 };
        if (where.expiresAt && records.get(where.id)! <= where.expiresAt.gt) return { count: 0 };
        return { count: Number(records.delete(where.id)) };
      },
    },
    $transaction: (operations: Promise<unknown>[]) => Promise.all(operations),
  } as unknown as Db;
  let code = '';
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    code = JSON.parse(String(init.body)).text.match(/\b\d{8}\b/)[0];
    return new Response('{}', { status: 200 });
  });
  const email = 'student@example.org';
  await sendCode(db, 'test', 'register', email);
  assert.match(code, /^\d{8}$/);
  await assert.rejects(consumeCode(db, 'reset', email, code, 'revision'));
  await assert.rejects(consumeCode(db, 'register', 'different@example.org', code));
  await consumeCode(db, 'register', email, code);
  await assert.rejects(consumeCode(db, 'register', email, code));

  const recovery = 'recovery@example.org';
  await sendCode(db, 'test', 'reset', recovery);
  await assert.rejects(consumeCode(db, 'reset', recovery, code, 'changed'));
  await consumeCode(db, 'reset', recovery, code, 'revision');
  await sendCode(db, 'test', 'register', 'expired@example.org');
  for (const id of records.keys()) records.set(id, new Date(0));
  await assert.rejects(consumeCode(db, 'register', 'expired@example.org', code));
});
