import { BadRequestException, Controller, Get, Inject, Post, Req, Res, ServiceUnavailableException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { CodeChallengeMethod, OAuth2Client } from 'google-auth-library';
import { createHash, randomBytes } from 'node:crypto';
import { Db } from '../db';
import { readProfile } from '../models';
import { checkInvitation, limit, origin, Public, startSession, UserId } from '../security';
import { gmailKey, metadataScope, readHeaders, seal, suggest, unseal } from './gmail';

const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const callback = (mail: boolean) => mail ? '/api/gmail/callback' : '/api/auth/google/callback';
const cookie = 'career_oauth';
const ttl = 10 * 60 * 1000;

export function googleEnabled(mail = false) {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET && (!mail || gmailKey()));
}

function oauth(mail: boolean) {
  if (!googleEnabled(mail)) throw new ServiceUnavailableException('Google integration is disabled.');
  return new OAuth2Client({
    clientId: process.env.GOOGLE_CLIENT_ID, clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri: origin + callback(mail),
  });
}

@Controller()
export class GoogleController {
  constructor(@Inject(Db) private db: Db) {}

  @Get('auth/google') @Public()
  status() { return {enabled: googleEnabled()}; }

  @Post('auth/google') @Public()
  login(@Res({passthrough: true}) res: Response) { return this.begin(res); }

  @Post('gmail/connect')
  connect(@UserId() id: string, @Res({passthrough: true}) res: Response) { return this.begin(res, id); }

  private async begin(res: Response, uid = '') {
    const mail = !!uid;
    const client = oauth(mail);
    const {codeVerifier, codeChallenge} = await client.generateCodeVerifierAsync();
    const state = randomBytes(32).toString('hex');
    // Bind state to this browser, flow and initiating account. Store only a one-use digest.
    const id = digest([uid, state, codeVerifier].join(':'));
    await this.db.oAuthState.deleteMany({where: {expiresAt: {lt: new Date()}}});
    await this.db.oAuthState.create({data: {id, expiresAt: new Date(Date.now() + ttl)}});
    const url = new URL(client.generateAuthUrl({
      state, code_challenge_method: CodeChallengeMethod.S256, code_challenge: codeChallenge,
      scope: mail ? ['openid', 'email', metadataScope] : ['openid', 'email', 'profile'],
      access_type: mail ? 'offline' : 'online', prompt: mail ? 'consent select_account' : 'select_account',
    }));
    url.searchParams.set('nonce', digest('nonce:' + id));
    res.cookie(cookie, codeVerifier, {
      path: callback(mail), httpOnly: true, sameSite: 'lax', secure: origin.startsWith('https:'), maxAge: ttl,
    });
    return {url: url.toString()};
  }

  @Get('auth/google/callback') @Public()
  loginDone(@Req() req: Request, @Res() res: Response) { return this.finish(req, res); }

  @Get('gmail/callback')
  connected(@Req() req: Request, @Res() res: Response, @UserId() uid: string) { return this.finish(req, res, uid); }

  private async finish(req: Request, res: Response, uid = '') {
    const mail = !!uid;
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.clearCookie(cookie, {path: callback(mail)});
    const failure = () => res.redirect(mail ? '/?integration=failed' : '/?auth=failed');
    const {state, code} = req.query;
    const codeVerifier = req.headers.cookie?.split(/;\s*/).find(x => x.startsWith(cookie + '='))?.slice(cookie.length + 1);
    if (!codeVerifier || typeof state !== 'string' || typeof code !== 'string') return failure();
    try {
      const id = digest([uid, state, codeVerifier].join(':'));
      const used = await this.db.oAuthState.deleteMany({where: {id, expiresAt: {gt: new Date()}}});
      if (used.count !== 1) return failure();
      const client = oauth(mail);
      const {tokens} = await client.getToken({code, codeVerifier});
      if (!tokens.id_token) return failure();
      const ticket = await client.verifyIdToken({idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID});
      const claim = ticket.getPayload();
      if (!claim?.sub || !claim.email_verified || !claim.email || !('nonce' in claim)
        || claim.nonce !== digest('nonce:' + id)) return failure();
      const email = claim.email.trim().toLowerCase();
      if (mail) {
        const key = gmailKey();
        if (!key || !tokens.refresh_token || !tokens.scope?.split(' ').includes(metadataScope)) return failure();
        await this.db.user.update({where: {id: uid}, data: {
          gmailToken: seal(tokens.refresh_token, key, uid), gmailAddress: email,
        }});
        return res.redirect('/?integration=connected');
      }
      // Never link accounts by an email match. Only a verified subject can resume a Google session.
      const googleSubject = claim.sub;
      let user = await this.db.user.findUnique({where: {googleSubject}, select: {id: true}});
      if (!user) {
        checkInvitation(email);
        if (await this.db.user.findUnique({where: {email}, select: {id: true}})) return res.redirect('/?auth=existing');
        const name = (claim.name || email.split('@')[0]).slice(0, 80);
        user = await this.db.user.create({data: {googleSubject, email, name, profile: readProfile({name})}, select: {id: true}});
      }
      await startSession(this.db, res, user.id);
      res.redirect('/?auth=signed');
    } catch { failure(); } // Never log Google's token response or authorization code.
  }

  @Post('gmail/sync')
  async sync(@UserId() id: string) {
    limit('gmail:' + id, 4);
    const key = gmailKey();
    const client = oauth(true);
    const {gmailToken} = await this.db.user.findUniqueOrThrow({where: {id}, select: {gmailToken: true}});
    if (!key || !gmailToken) throw new BadRequestException('Connect Gmail before checking for updates.');
    const apps = await this.db.application.findMany({where: {userId: id},
      select: {id: true, company: true, role: true, stage: true, applied: true}});
    if (!apps.length) return {suggestions: []};
    try {
      client.setCredentials({refresh_token: unseal(gmailToken, key, id)});
      return {suggestions: suggest(apps, await readHeaders(client))};
    } catch {
      throw new ServiceUnavailableException('Could not read Gmail headers. Reconnect Gmail or try again later.');
    }
  }

  @Post('gmail/disconnect')
  async disconnect(@UserId() id: string) {
    const {gmailToken} = await this.db.user.findUniqueOrThrow({where: {id}, select: {gmailToken: true}});
    await this.db.user.update({where: {id}, data: {gmailToken: null, gmailAddress: null}});
    if (!gmailToken) return {disconnected: true, revoked: true};
    try {
      const key = gmailKey();
      if (key) {
        await oauth(true).revokeToken(unseal(gmailToken, key, id));
        return {disconnected: true, revoked: true};
      }
    } catch { /* Local access is removed even if Google is unreachable. */ }
    return {disconnected: true, revoked: false};
  }
}
