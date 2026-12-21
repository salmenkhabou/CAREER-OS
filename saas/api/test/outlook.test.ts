import 'reflect-metadata';
import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import type { Response as ExpressResponse } from 'express';
import type { AccountRequest } from '../src/security';
import type { Db } from '../src/db';
import { OutlookController, outlookMessages } from '../src/integrations/outlook';

test('Outlook uses one-time consent and returns only suggestions for the signed-in user', async t => {
  process.env.OUTLOOK_CLIENT_ID = 'mock';
  process.env.OUTLOOK_CLIENT_SECRET = randomBytes(32).toString('hex');
  const states = new Set<string>();
  const db = {
    oAuthState: {
      create: ({data}: {data: {id: string}}) => states.add(data.id),
      deleteMany: ({where}: {where: {id: string}}) => ({count: Number(states.delete(where.id))}),
    },
    application: {findMany: ({where}: {where: {userId: string}}) => {
      assert.equal(where.userId, 'alice');
      return [{id:'item', company:'Company', role:'Engineer', stage:'Applied', applied:'2026-02-02'}];
    }},
  } as unknown as Db;
  const controller = new OutlookController(db);
  let cookies = '', redirect = '';
  const res = {
    cookie: (key:string, value:string) => { cookies = key + '=' + value; },
    clearCookie() {}, setHeader() {}, redirect(path: string) { redirect = path; },
  } as unknown as ExpressResponse;
  const req = {digest:'sess', userId:'alice', headers:{}, query:{}} as unknown as AccountRequest;
  const auth = new URL((await controller.check(req,res)).url);
  assert.equal(auth.searchParams.get('scope'), 'https://graph.microsoft.com/Mail.ReadBasic');
  assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
  const network = t.mock.method(globalThis, 'fetch', async (input:URL|string, init:RequestInit) => {
    const url = new URL(input);
    if (url.hostname === 'login.microsoftonline.com') {
      assert.equal(init.method, 'POST');
      return Response.json({scope:'Mail.ReadBasic', access_token:'sample-credential'});
    }
    assert.equal(url.pathname, '/v1.0/me/mailFolders/inbox/messages');
    assert.equal(url.searchParams.get('$select'), 'from,subject,receivedDateTime');
    assert.equal(url.searchParams.get('$top'), '20');
    return Response.json({value:[{subject:'Company interview confidential', receivedDateTime:'2026-03-08T02:00:00Z'}]});
  });
  req.headers.cookie = cookies;
  req.query = {state:auth.searchParams.get('state')!, code:'code'};
  await controller.callback({...req,digest:'other'} as AccountRequest,res);
  assert.equal(network.mock.calls.length, 0);
  await controller.callback(req,res);
  assert.equal(network.mock.calls.length, 2);
  assert.equal(redirect,'/?integration=outlook');
  assert.doesNotMatch(cookies, /credential|confidential/);
  req.headers.cookie = cookies;
  const data = await controller.results(req,res);
  assert.equal(data.suggestions[0].stage, 'Interview');
  assert.doesNotMatch(JSON.stringify(data), /credential|confidential/);
  await assert.rejects(controller.results(req,res), {status:400});
});

test('unexpected Outlook scopes are refused before reading any messages', async t => {
  process.env.OUTLOOK_CLIENT_ID = 'mock';
  process.env.OUTLOOK_CLIENT_SECRET = randomBytes(32).toString('hex');
  const network = t.mock.method(globalThis, 'fetch', async () => Response.json({scope:'Mail.Read', access_token:'mock'}));
  await assert.rejects(outlookMessages('mock', 'mock'), /permissions/);
  assert.equal(network.mock.calls.length, 1);
});
