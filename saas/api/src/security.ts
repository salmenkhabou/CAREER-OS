import {
  CanActivate, ExecutionContext, ForbiddenException, HttpException, Injectable,
  SetMetadata, UnauthorizedException, createParamDecorator,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash, randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import { Db } from './db';

const access = Symbol('access');
export const Public = () => SetMetadata(access, 'public');
// Only for webhook handlers that independently verify the provider's signature.
export const SignedWebhook = () => SetMetadata(access, 'signedWebhook');
export type AccountRequest = Request & { userId: string; digest: string; signedInAt: Date };
export const UserId = createParamDecorator((_data, ctx: ExecutionContext) =>
  ctx.switchToHttp().getRequest<AccountRequest>().userId);

export const origin = new URL(process.env.APP_ORIGIN || 'http://localhost:3000').origin;
const secure = origin.startsWith('https://');
const cookieName = secure ? '__Host-career' : 'career';
const options = { httpOnly: true, sameSite: 'lax' as const, path: '/', secure };
const ttl = 7 * 86400000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function startSession(db: Db, res: Response, userId: string) {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + ttl);
  await db.$transaction([
    db.session.deleteMany({ where: { expiresAt: { lte: new Date() } } }),
    db.session.create({ data: { userId, digest: digest(token), expiresAt } }),
  ]);
  res.cookie(cookieName, token, { ...options, maxAge: ttl });
}

export function clearSession(res: Response) { res.clearCookie(cookieName, options); }

// One process per beta API. Use a shared limiter before scaling to multiple replicas.
const counters = new Map<string, number>();
let minute = 0;
export function limit(key: string, maximum: number) {
  const now = Math.floor(Date.now() / 60000);
  if (minute !== now) {
    counters.clear();
    minute = now;
  }
  const count = counters.get(key) || 0;
  if (count >= maximum || (!count && counters.size >= 50000)) {
    throw new HttpException('Too many requests. Try again in a minute.', 429);
  }
  counters.set(key, count + 1);
}

// A blank allowlist opens registration to all verified students. Existing accounts keep their access.
export function checkInvitation(email: string) {
  const permitted = (process.env.BETA_EMAILS || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  if (permitted.length && !permitted.includes(email.toLowerCase())) {
    throw new ForbiddenException('This beta is currently open to invited email addresses only.');
  }
}

@Injectable()
export class AccountGuard implements CanActivate {
  constructor(private readonly db: Db, private readonly reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AccountRequest>();
    const route = this.reflector.get<string>(access, ctx.getHandler());
    limit('ip:' + req.ip, 300);
    if (route === 'signedWebhook') return true;
    if (!['GET', 'HEAD'].includes(req.method) &&
        (req.headers.origin !== origin || !req.is('application/json'))) {
      throw new ForbiddenException('Send JSON from the application origin.');
    }
    if (route === 'public') return true;
    const token = req.headers.cookie?.split(';')
      .map(value => value.trim()).find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new UnauthorizedException('Sign in to continue.');
    const session = await this.db.session.findUnique({ where: { digest: digest(token) } });
    if (!session || session.expiresAt <= new Date()) throw new UnauthorizedException('Please sign in again.');
    req.userId = session.userId;
    req.digest = session.digest;
    req.signedInAt = session.createdAt;
    limit('account:' + session.userId, 180);
    return true;
  }
}
