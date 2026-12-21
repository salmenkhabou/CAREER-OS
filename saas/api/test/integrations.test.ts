import 'reflect-metadata';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import type { Request, Response } from 'express';
import type { RawBodyRequest } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import Stripe from 'stripe';
import type { Db } from '../src/db';
import { metadataScope, readHeaders, seal, suggest, unseal } from '../src/integrations/gmail';
import { GoogleController } from '../src/integrations/google';
import { BillingController, subscriptionPlan } from '../src/integrations/billing';

test('Gmail tokens can only be opened by the original account with an intact ciphertext', () => {
  const key = randomBytes(32);
  const token = randomBytes(32).toString('hex');
  const stored = seal(token, key, 'alice');
  assert.equal(unseal(stored, key, 'alice'), token);
  assert.throws(() => unseal(stored, key, 'bob'));
  const damaged = Buffer.from(stored, 'base64');
  damaged[damaged.length - 1] ^= 1;
  assert.throws(() => unseal(damaged.toString('base64'), key, 'alice'));
});

test('Gmail sync only requests selected headers and never retrieves content', async () => {
  const calls: string[] = [];
  await readHeaders({request: async ({url}: {url: string}) => {
    calls.push(url);
    return {data: {messages: [{id: 'abc'}]}};
  }} as unknown as OAuth2Client);
  assert.equal(calls.length, 2);
  assert.match(calls[0], /labelIds=INBOX&maxResults=20/);
  const query = new URL(calls[1]).searchParams;
  assert.equal(query.get('format'), 'metadata');
  assert.deepEqual(query.getAll('metadataHeaders'), ['From', 'Subject']);
  assert.equal(query.get('fields'), 'internalDate,payload(headers)');
});

test('Gmail suggestions omit ambiguous, stale and regressive updates and disclose no raw headers', () => {
  const lead = {id: 'id-1', company: 'Example', role: 'Developer', stage: 'Applied', applied: '2026-03-04'};
  const other = {...lead, id: 'id-2', role: 'Accountant'};
  const message = (subject: string) => ({
    internalDate: Date.parse('2026-03-07').toString(),
    payload: {headers: [{name: 'From', value: 'person@example.test'}, {name: 'Subject', value: subject}]},
  });
  const messages = [message('Invitation à un entretien')];
  assert.deepEqual(suggest([lead, other], messages), []);
  assert.deepEqual(suggest([{...lead, stage: 'Offer'}], messages), []);
  assert.deepEqual(suggest([{...lead, applied: '2026-04-01'}], messages), []);
  assert.deepEqual(suggest([lead], [message('Application received')]), []);
  const suggestions = suggest([lead, other], [message('Developer interview — confidential')]);
  assert.equal(suggestions.length, 1);
  assert.equal(suggestions[0].applicationId, lead.id);
  assert.equal(suggestions[0].stage, 'Interview');
  assert.doesNotMatch(JSON.stringify(suggestions), /confidential|person@example/);
});

test('OAuth callbacks are bound to an account and browser, single-use, and PKCE protected', async t => {
  process.env.GOOGLE_CLIENT_ID = 'mock';
  process.env.GOOGLE_CLIENT_SECRET = randomBytes(24).toString('hex');
  process.env.GMAIL_TOKEN_KEY = randomBytes(32).toString('base64');
  const states = new Set<string>();
  const db = {
    oAuthState: {
      create: ({data}: {data: {id: string}}) => states.add(data.id),
      deleteMany: ({where}: {where: {id: string}}) => ({count: Number(states.delete(where.id))}),
    },
    user: {update: async () => ({})},
  } as unknown as Db;
  const controller = new GoogleController(db);
  let cookie = '', destination = '';
  const res = {
    cookie: (name: string, value: string) => { cookie = name + '=' + value; },
    setHeader() {}, clearCookie() {}, redirect(path: string) { destination = path; },
  } as unknown as Response;
  const login = new URL((await controller.login(res)).url);
  assert.equal(login.searchParams.get('scope')?.includes('gmail'), false);
  const grant = new URL((await controller.connect('alice', res)).url);
  assert.equal(grant.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(grant.searchParams.get('scope')?.includes(metadataScope));
  const req = {headers: {cookie}, query: {code: 'code', state: grant.searchParams.get('state')}} as unknown as Request;
  const exchange = t.mock.method(OAuth2Client.prototype, 'getToken', async () => ({
    tokens: {refresh_token: 'mock', id_token: 'mock', scope: metadataScope},
  }));
  t.mock.method(OAuth2Client.prototype, 'verifyIdToken', async () => ({
    getPayload: () => ({email_verified: true, email: 'mock@example.test', sub: 'google-id', nonce: grant.searchParams.get('nonce')}),
  }));
  await controller.connected(req, res, 'bob');
  assert.equal(destination, '/?integration=failed');
  assert.equal(exchange.mock.calls.length, 0);
  await controller.connected(req, res, 'alice');
  assert.equal(destination, '/?integration=connected');
  await controller.connected(req, res, 'alice');
  assert.equal(destination, '/?integration=failed');
  assert.equal(exchange.mock.calls.length, 1);
});

test('Stripe requires a valid raw signature and ignores unmapped customers', async () => {
  const secret = randomBytes(24).toString('hex');
  const key = randomBytes(24).toString('hex');
  Object.assign(process.env, {
    STRIPE_SECRET_KEY: key, STRIPE_WEBHOOK_SECRET: secret,
    STRIPE_PRO_PRICE_ID: 'lower', STRIPE_PREMIUM_PRICE_ID: 'higher',
  });
  assert.equal(subscriptionPlan('trialing', 'lower'), 'pro');
  assert.equal(subscriptionPlan('active', 'higher'), 'premium');
  assert.equal(subscriptionPlan('past_due', 'higher'), 'free');
  assert.equal(subscriptionPlan('active', 'unknown'), 'free');
  let queries = 0;
  const tx = {$queryRaw: () => {}, user: {findUnique: () => { queries++; return null; }}};
  const controller = new BillingController({$transaction: (fn: Function) => fn(tx)} as unknown as Db);
  const payload = JSON.stringify({type: 'customer.subscription.updated', data: {object: {customer: 'other'}}});
  const header = new Stripe(key).webhooks.generateTestHeaderString({payload, secret});
  const request = (body: string) => ({get: () => header, rawBody: Buffer.from(body)}) as unknown as RawBodyRequest<Request>;
  await assert.rejects(controller.webhook(request(payload + ' ')), {status: 400});
  assert.equal(queries, 0);
  assert.deepEqual(await controller.webhook(request(payload)), {received: true});
  assert.equal(queries, 1);
});
