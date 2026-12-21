import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readProfile, type Job } from '../src/models';
import { importCv } from '../src/features/cv';
import { match, mentions, payStatus, sponsorship } from '../src/features/matching';
import { parseJobs } from '../src/features/discover';
import { aiDraft, localDraft } from '../src/features/draft';

const job: Job = {
  company: 'Example', role: 'Data intern', description: 'Python, SQL and French', location: 'Tunis',
  url: '', pay: 'Unknown', sponsorship: 'Unknown', workMode: 'Any',
};

test('pay and visa labels distinguish negative and uncertain language', () => {
  assert.equal(payStatus('Stage non rémunéré'), 'Unpaid');
  assert.equal(payStatus('unpaid internship'), 'Unpaid');
  assert.equal(payStatus('Stage rémunéré à Paris'), 'Paid');
  assert.equal(payStatus('Paid holidays and paid medical leave'), 'Unknown');
  assert.equal(sponsorship('We do not offer visa sponsorship'), 'No');
  assert.equal(sponsorship('Visa sponsorship is not available'), 'No');
  assert.equal(sponsorship('We offer visa sponsorship'), 'Yes');
  assert.equal(sponsorship('Do you require visa sponsorship?'), 'Unknown');
});

test('match whole words and explicit locations with punctuation and accents', () => {
  assert.equal(mentions('JavaScript', 'Java'), false);
  assert.equal(mentions('C++, C#, React', 'C++'), true);
  assert.equal(mentions('C++, C#, React', 'C'), false);
  assert.equal(mentions('Développement', 'developpement'), true);
  const p = readProfile({ locations: ['Paris', '[City]'] });
  assert.equal(match(job, p).score, 0);
  assert.equal(match({ ...job, location: 'Paris, France' }, p).score, 100);
  assert.equal(match(job, readProfile({ skills: ['Python', 'SQL'], languages: ['French'] })).score, 100);
  assert.equal(match(job, readProfile({ skills: ['Java'], needsSponsorship: true })).score, 0);
});

test('normalize Greenhouse markup and reject expired, unlisted, unrelated or non-HTTPS jobs', () => {
  const green = { source: 'Greenhouse' as const, company: 'Example', slug: 'example' };
  const entry = { title: 'Stage informatique', absolute_url: 'https://example.org/stage', location: { name: 'Paris' },
    content: '&lt;p&gt;Stage non rémunéré&lt;/p&gt;' };
  const jobs = parseJobs(green, { jobs: [
    entry, { ...entry, application_deadline: '2021-01-01' }, { ...entry, absolute_url: 'http://example.org' },
    { ...entry, title: 'Internal analyst' }, { ...entry, isListed: false },
  ] }, '2026-01-01');
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].pay, 'Unpaid');
  assert.equal(jobs[0].description, 'Stage non rémunéré');
  assert.equal(jobs[0].location, 'Paris');
});

test('Ashby published internship with salary and hybrid mode', () => {
  const [listing] = parseJobs({ source: 'Ashby', company: 'Example', slug: 'example' }, { jobs: [{
    employmentType: 'Intern', title: 'Designer', jobUrl: 'https://example.org/design',
    location: 'Berlin', workplaceType: 'Hybrid', isListed: true, compensation: { compensationTierSummary: '€1000' },
  }] }, '2026-01-01');
  assert.equal(listing.workMode, 'Hybrid');
  assert.equal(listing.pay, 'Paid');
});

test('CV parsing suggests candidate facts without importing the entire file', async () => {
  const profile = await importCv({ text: 'SAMPLE\nJavaScript and C++\nFormation\nUniversité\nExpériences professionnelles\nAnalyste\nLangues\nFrançais' });
  assert.deepEqual(profile.skills, ['JavaScript', 'C++']);
  assert.deepEqual(profile.languages, ['Français']);
  assert.equal(profile.education, 'Université');
  assert.equal(profile.experience, 'Analyste');
  await assert.rejects(importCv({ pdf: Buffer.from('not PDF').toString('base64') }));
  await assert.rejects(importCv({ text: 'X'.repeat(50001) }));
});

test('templates use only the user’s skills and dates, with French interview prompts', () => {
  const p = readProfile({ name: 'Alex', skills: ['Python', 'Excel'], startDate: '2028-04-04' });
  const cv = localDraft(p, job, { language: 'en', kind: 'CV' });
  assert.match(cv, /4 April 2028/);
  assert.match(cv, /Python · Excel/);
  assert.doesNotMatch(cv, /SQL|French/);
  assert.match(localDraft(p, job, { language: 'fr', kind: 'Interview' }), /Pourquoi souhaitez-vous rejoindre Example/);
});

test('AI sends selected fields only and does not request response storage', async t => {
  t.mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    assert.equal(body.store, false);
    assert.doesNotMatch(body.input, /PRIVATE/);
    return Response.json({ status: 'completed', output: [
      { type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: 'My draft' }] },
    ] });
  });
  const application = { ...job, notes: 'PRIVATE', contact: 'PRIVATE' };
  const text = await aiDraft(readProfile({}), application, { language: 'en', kind: 'Email' });
  assert.equal(text, 'My draft');
});
