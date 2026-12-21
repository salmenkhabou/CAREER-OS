import { BadRequestException, Controller, Get, Inject, Post, Req, Res, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import type { Response } from 'express';
import { z } from 'zod';
import { Db } from '../db';
import { type AccountRequest, limit, origin } from '../security';
import { seal, suggest, unseal } from './gmail';

const microsoft = 'https://login.microsoftonline.com/common/oauth2/v2.0/';
const scope = 'https://graph.microsoft.com/Mail.ReadBasic';
const path = '/api/outlook/';
const redirect = origin + path + 'callback';
const options = {path, secure: origin.startsWith('https:'), httpOnly: true, sameSite: 'lax' as const};
const digest = (s: string) => createHash('sha256').update(s).digest('base64url');
const read = (req: AccountRequest, key: string) =>
  req.headers.cookie?.split(/;\s*/).find(x => x.startsWith(key + '='))?.slice(key.length + 1);

export const outlookEnabled = () => !!(process.env.OUTLOOK_CLIENT_ID && process.env.OUTLOOK_CLIENT_SECRET);
function settings() {
  if (!outlookEnabled()) throw new ServiceUnavailableException('Outlook checks are disabled.');
  const client_secret = process.env.OUTLOOK_CLIENT_SECRET!;
  return {
    client_id: process.env.OUTLOOK_CLIENT_ID!, client_secret,
    key: createHash('sha256').update('career-outlook-review-v1:' + client_secret).digest(),
  };
}

const responseSchema = z.object({value: z.array(z.object({
  subject: z.string().nullish(), receivedDateTime: z.string(),
  from: z.object({emailAddress: z.object({name: z.string().nullish(), address: z.string().nullish()})}).nullish(),
})).max(20)});

export async function outlookMessages(code: string, verifier: string) {
  const {client_id, client_secret} = settings();
  const exchange = await fetch(microsoft + 'token', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({client_id, client_secret, code, code_verifier: verifier,
      grant_type: 'authorization_code', redirect_uri: redirect, scope}),
  });
  if (!exchange.ok) throw new Error('Outlook authorization failed');
  const grant = z.object({access_token: z.string().min(1), scope: z.string()}).parse(await exchange.json());
  if (![scope, 'Mail.ReadBasic'].includes(grant.scope.trim())) throw new Error('Unexpected Outlook permissions');
  const url = new URL('https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages');
  url.search = new URLSearchParams({
    $top: '20', $select: 'from,subject,receivedDateTime', $orderby: 'receivedDateTime desc',
  }).toString();
  const response = await fetch(url, {
    headers: {Authorization: 'Bearer ' + grant.access_token}, redirect: 'error', signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error('Outlook check failed');
  return responseSchema.parse(await response.json()).value.map(message => {
    const sender = message.from?.emailAddress;
    return {internalDate: String(Date.parse(message.receivedDateTime)), payload: {headers: [
      {name: 'From', value: [sender?.name, sender?.address].join(' ')},
      {name: 'Subject', value: message.subject || ''},
    ]}};
  });
}

@Controller('outlook')
export class OutlookController {
  constructor(@Inject(Db) private db: Db) {}

  private async remember(id: string, ttl: number) {
    await this.db.oAuthState.create({data: {id, expiresAt: new Date(Date.now() + ttl)}});
  }

  private async consume(id: string) {
    return (await this.db.oAuthState.deleteMany({where: {id, expiresAt: {gt: new Date()}}})).count === 1;
  }

  @Post('check')
  async check(@Req() req: AccountRequest, @Res({passthrough: true}) res: Response) {
    limit('outlook:' + req.userId, 4);
    const {client_id} = settings();
    const verifier = randomBytes(48).toString('base64url');
    const state = randomBytes(32).toString('hex');
    const ttl = 600000;
    await this.db.oAuthState.deleteMany({where: {expiresAt: {lt: new Date()}}});
    await this.remember(digest(['outlook', req.digest, state, verifier].join(':')), ttl);
    res.cookie('outlook_pkce', verifier, {...options, maxAge: ttl});
    const params = new URLSearchParams({client_id, redirect_uri: redirect, response_type: 'code',
      response_mode: 'query', prompt: 'select_account', scope, state,
      code_challenge_method: 'S256', code_challenge: digest(verifier)});
    return {url: microsoft + 'authorize?' + params};
  }

  @Get('callback')
  async callback(@Req() req: AccountRequest, @Res() res: Response) {
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.clearCookie('outlook_pkce', options);
    const {state, code} = req.query;
    const verifier = read(req, 'outlook_pkce');
    const fail = () => res.redirect('/?integration=outlook-failed');
    try {
      if (!verifier || typeof code !== 'string' || typeof state !== 'string' ||
          !await this.consume(digest(['outlook', req.digest, state, verifier].join(':')))) return fail();
      const leads = await this.db.application.findMany({where: {userId: req.userId},
        select: {id: true, company: true, role: true, stage: true, applied: true}});
      const proposals = suggest(leads, await outlookMessages(code, verifier));
      // Keep only compact suggestions for the redirect, never Microsoft credentials or headers.
      const compact = proposals.map(p => [p.applicationId, p.stage, p.date]);
      const value = Buffer.from(seal(JSON.stringify(compact), settings().key, req.digest), 'base64').toString('base64url');
      await this.remember(digest('outlook-review:' + req.digest + ':' + value), 120000);
      res.cookie('outlook_review', value, {...options, maxAge: 120000});
      return res.redirect('/?integration=outlook');
    } catch { return fail(); }
  }

  @Post('results')
  async results(@Req() req: AccountRequest, @Res({passthrough: true}) res: Response) {
    const value = read(req, 'outlook_review');
    res.clearCookie('outlook_review', options);
    if (!value || !await this.consume(digest('outlook-review:' + req.digest + ':' + value))) {
      throw new BadRequestException('Outlook results expired. Check again.');
    }
    const items: [string, string, string][] = JSON.parse(unseal(value, settings().key, req.digest));
    return {suggestions: items.map(([applicationId, stage, date]) => ({
      applicationId, stage, date, reason: 'Outlook · sender or subject matches company',
    }))};
  }
}
