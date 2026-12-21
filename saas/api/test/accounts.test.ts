import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createSchema, patchSchema, profileSchema, readProfile } from '../src/models';
import { hashPassword, matchesPassword } from '../src/password';
import { limit } from '../src/security';

test('new accounts get independent, empty profiles', () => {
  const profile = readProfile({ name: 'Student' });
  assert.equal(profileSchema.safeParse(profile).success, true);
  profile.skills.push('TypeScript');
  assert.deepEqual(readProfile({}).skills, []);
  assert.equal(profileSchema.partial().safeParse({ plan: 'premium' }).success, false);
  assert.equal(profileSchema.partial().safeParse({ timezone: 'Unknown' }).success, false);
});

test('applications require a role and company and reject uneditable fields', () => {
  const job = { company: 'Example', role: 'Intern' };
  assert.deepEqual(createSchema.parse(job), job);
  assert.equal(createSchema.safeParse({ company: 'Example' }).success, false);
  for (const change of [{ id: 'foreign' }, { userId: 'foreign' }, { createdAt: '2026-01-01' },
    { applied: '2026-02-31' }, { role: ' ' }, { url: 'http://example.org' }]) {
    assert.equal(patchSchema.safeParse(change).success, false);
  }
  assert.equal(patchSchema.safeParse({ url: 'https://example.org/job', drafts: { 'CV:fr': 'draft' } }).success, true);
});

test('password verification handles existing and unknown credentials', async () => {
  const phrase = randomBytes(20).toString('hex');
  const hash = await hashPassword(phrase);
  assert.equal(await matchesPassword(phrase, hash), true);
  assert.equal(await matchesPassword(phrase, null), false);
});

test('limits are enforced independently per bucket', () => {
  limit('one', 1);
  assert.throws(() => limit('one', 1), { status: 429 });
  assert.doesNotThrow(() => limit('two', 1));
});

test('beta invitations support exact normalized addresses only', async t => {
  const {checkInvitation} = await import('../src/security.js');
  const previous = process.env.BETA_EMAILS;
  t.after(() => {
    if (previous === undefined) delete process.env.BETA_EMAILS;
    else process.env.BETA_EMAILS = previous;
  });
  process.env.BETA_EMAILS = 'a@example.org, B@example.org';
  checkInvitation('b@example.org');
  assert.throws(() => checkInvitation('student+b@example.org'));
  process.env.BETA_EMAILS = '';
  checkInvitation('student@example.org');
});
