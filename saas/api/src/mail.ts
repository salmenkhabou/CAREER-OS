import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { createHmac, randomInt } from 'node:crypto';
import type { Db } from './db';
import { limit, origin } from './security';

type Purpose = 'register' | 'reset';

export function mailStatus(appOrigin = origin) {
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(appOrigin).hostname);
  const { RESEND_API_KEY, RESEND_FROM, EMAIL_CODE_SECRET } = process.env;
  const configured = !!(RESEND_API_KEY && RESEND_FROM && EMAIL_CODE_SECRET && EMAIL_CODE_SECRET.length >= 32);
  return { enabled: configured || local, verification: configured, recovery: configured };
}

export function requireMail() {
  if (!mailStatus().verification) throw new ServiceUnavailableException('Email verification is unavailable.');
}

function key(purpose: Purpose, email: string, version: string) {
  const mac = (input: string) => createHmac('sha256', process.env.EMAIL_CODE_SECRET!).update(input).digest('hex');
  const scope = mac(JSON.stringify([origin, purpose, email, version]));
  const prefix = 'mail:' + scope + ':';
  return { prefix, digest: (code: string) => prefix + mac(scope + ':' + code) };
}

export async function sendCode(db: Db, ip: string | undefined, purpose: Purpose, email: string) {
  requireMail();
  limit('mail-ip:' + ip, 5);
  limit('mail-to:' + email, 1);
  limit('mail-total', 60);
  // A reset code is bound to the current password revision. Never issue an actionable
  // reset code for a future account or convert a Google login to password authentication.
  const owner = purpose === 'reset'
    ? await db.user.findUnique({ where: { email }, select: { passwordHash: true } }) : null;
  const version = owner?.passwordHash || '';
  const code = String(randomInt(10000000, 100000000));
  const scope = key(purpose, email, version);
  const id = scope.digest(code);
  const expiresAt = new Date(Date.now() + 15 * 60000);
  await db.$transaction([
    db.oAuthState.deleteMany({ where: { OR: [{ id: { startsWith: scope.prefix } }, { expiresAt: { lte: new Date() } }] } }),
    db.oAuthState.create({ data: { id, expiresAt } }),
  ]);
  const action = purpose === 'register' ? 'verify your email' : 'reset your password';
  // The endpoint returns the same response regardless of account existence.
  const text = purpose === 'reset' && !version
    ? 'No password account exists for this address. Sign in with Google if you used it, or create a new account.'
    : `Enter ${code} to ${action} on ${origin}. This code expires in 15 minutes. Never share it.`;
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
      headers: { Authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: process.env.RESEND_FROM, to: [email],
        subject: purpose === 'register' ? 'Verify your email' : 'Password reset request',
        text: text + '\n\nIf you did not request this, you can ignore this message.',
      }),
    });
    if (!response.ok) throw new Error();
  } catch {
    await db.oAuthState.deleteMany({ where: { id } });
    throw new ServiceUnavailableException('Could not send email. Try again in a minute.');
  }
  return { ok: true };
}

export async function consumeCode(db: Db, purpose: Purpose, email: string, code: string, version = '') {
  requireMail();
  limit('mail-attempt:' + email, 5);
  const id = key(purpose, email, version).digest(code);
  const { count } = await db.oAuthState.deleteMany({ where: { id, expiresAt: { gt: new Date() } } });
  if (!count || (purpose === 'reset' && !version)) throw new BadRequestException('Invalid or expired email code.');
}
