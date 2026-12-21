import {
  BadRequestException, Body, ConflictException, Controller, Delete, Get, HttpCode, Patch, Post,
  Req, Res, UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Db } from './db';
import type { User } from './generated/prisma/client';
import { parse } from './input';
import { consumeCode, mailStatus, requireMail, sendCode } from './mail';
import { profileSchema, readProfile } from './models';
import { hashPassword, matchesPassword } from './password';
import { type AccountRequest, checkInvitation, clearSession, limit, Public, startSession, UserId } from './security';

const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(12).max(128),
});
const codeSchema = z.string().regex(/^[0-9]{8}$/, 'Enter the eight-digit email code.');
const address = credentials.pick({ email: true });
const signup = credentials.extend({ name: profileSchema.shape.name, code: codeSchema.optional() });
const reset = credentials.extend({ code: codeSchema });
const patch = profileSchema.partial();

function me(user: User) {
  // Explicit allowlist. OAuth tokens, session digests and billing IDs never leave the API.
  return {
    email: user.email, profile: readProfile({ name: user.name, ...(user.profile as object) }),
    plan: user.plan, auth: user.passwordHash ? 'password' : 'google',
  };
}

@Controller()
export class Accounts {
  constructor(private readonly db: Db) {}

  @Public() @Get('health')
  async health() {
    await this.db.$queryRaw`SELECT 1`;
    return { ok: true };
  }

  @Public() @Get('auth/email')
  emailOptions() { return mailStatus(); }

  @Public() @Post('auth/email/code') @HttpCode(200)
  verifyEmail(@Req() req: Request, @Body() body: unknown) {
    const { email } = parse(address, body);
    checkInvitation(email);
    return sendCode(this.db, req.ip, 'register', email);
  }

  @Public() @Post('auth/forgot') @HttpCode(200)
  forgot(@Req() req: Request, @Body() body: unknown) {
    return sendCode(this.db, req.ip, 'reset', parse(address, body).email);
  }

  @Public() @Post('auth/reset') @HttpCode(200)
  async resetPassword(@Req() req: Request, @Body() body: unknown) {
    requireMail();
    limit('reset:' + req.ip, 10);
    const { email, code, password } = parse(reset, body);
    const user = await this.db.user.findUnique({ where: { email }, select: { id: true, passwordHash: true } });
    await consumeCode(this.db, 'reset', email, code, user?.passwordHash || '');
    if (!user?.passwordHash) throw new BadRequestException('Invalid or expired email code.');
    await this.db.$transaction([
      this.db.user.update({
        where: { id: user.id, passwordHash: user.passwordHash }, data: { passwordHash: await hashPassword(password) },
      }),
      this.db.session.deleteMany({ where: { userId: user.id } }),
    ]);
    return { ok: true };
  }

  @Public() @Post('auth/register')
  async register(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    limit('signup:' + req.ip, 10);
    const status = mailStatus();
    if (!status.enabled) requireMail();
    const { email, password, name, code } = parse(signup, body);
    checkInvitation(email);
    if (status.verification) {
      if (!code) throw new BadRequestException('Verify your email first.');
      await consumeCode(this.db, 'register', email, code);
    }
    const user = await this.db.user.create({
      data: { email, name, passwordHash: await hashPassword(password), profile: readProfile({ name }) },
    });
    await startSession(this.db, res, user.id);
    return me(user);
  }

  @Public() @Post('auth/login') @HttpCode(200)
  async login(@Req() req: Request, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    limit('login:' + req.ip, 20);
    const { email, password } = parse(credentials, body);
    limit('email:' + email, 10);
    const user = await this.db.user.findUnique({ where: { email } });
    if (!await matchesPassword(password, user?.passwordHash) || !user) {
      throw new UnauthorizedException('Email or password is incorrect.');
    }
    await startSession(this.db, res, user.id);
    return me(user);
  }

  @Post('auth/logout') @HttpCode(200)
  async logout(@Req() req: AccountRequest, @Res({ passthrough: true }) res: Response) {
    await this.db.session.deleteMany({ where: { digest: req.digest, userId: req.userId } });
    clearSession(res);
    return { ok: true };
  }

  @Get('me')
  async getProfile(@UserId() id: string) {
    return me(await this.db.user.findUniqueOrThrow({ where: { id } }));
  }

  @Patch('me')
  async updateProfile(@UserId() id: string, @Body() body: unknown) {
    const changes = parse(patch, body);
    const { profile } = await this.getProfile(id);
    return me(await this.db.user.update({
      where: { id }, data: { name: changes.name, profile: { ...profile, ...changes } },
    }));
  }

  @Get('export')
  async download(@UserId() id: string, @Res({ passthrough: true }) res: Response) {
    limit('export:' + id, 5);
    const user = await this.db.user.findUniqueOrThrow({
      where: { id },
      include: { applications: { omit: { userId: true } }, usage: { omit: { userId: true } } },
    });
    res.setHeader('Content-Disposition', 'attachment; filename="career-export.json"');
    return {
      ...me(user), createdAt: user.createdAt, gmailAddress: user.gmailAddress,
      applications: user.applications, usage: user.usage,
    };
  }

  @Delete('me')
  async deleteAccount(@Req() req: AccountRequest, @Body() body: unknown,
                      @Res({ passthrough: true }) res: Response) {
    const id = req.userId;
    limit('delete:' + id, 5);
    const { password } = parse(z.strictObject({ password: z.string().min(1).max(254) }), body);
    const user = await this.db.user.findUniqueOrThrow({ where: { id } });
    if (user.passwordHash) {
      if (!await matchesPassword(password, user.passwordHash)) {
        throw new UnauthorizedException('Incorrect password.');
      }
    } else if (!user.googleSubject || password !== user.email ||
               Date.now() - req.signedInAt.getTime() > 5 * 60000) {
      throw new UnauthorizedException('Sign in again with Google and confirm your email within five minutes.');
    }
    // Recheck billing in the delete statement so a concurrent checkout cannot orphan a subscription.
    const result = await this.db.user.deleteMany({
      where: {
        id, stripeSubscriptionId: null,
        OR: [{ billingStatus: null }, { billingStatus: { not: 'checkout_pending' } }],
      },
    });
    if (!result.count) throw new ConflictException('Wait for your subscription or pending checkout to end.');
    clearSession(res);
    return { ok: true };
  }
}
