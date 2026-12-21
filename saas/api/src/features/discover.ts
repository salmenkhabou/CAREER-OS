import { z } from 'zod';
import type { Job, Profile } from '../models';
import { match, payStatus, sponsorship } from './matching';

type Feed = { source: 'Greenhouse' | 'Ashby', company: string, slug: string };
type Listing = Job & { source: string, checkedAt: string };
type FeedResults = { jobs: Listing[], warnings: string[] };

// Public employer boards only. No submitted URLs are fetched, and no search profile leaves the server.
const feeds: Feed[] = [
  { source: 'Ashby', company: 'Qonto', slug: 'Qonto' },
  { source: 'Ashby', company: 'Alan', slug: 'Alan' },
  { source: 'Greenhouse', company: 'Datadog', slug: 'datadog' },
  { source: 'Greenhouse', company: 'HelloFresh', slug: 'hellofresh' },
  { source: 'Greenhouse', company: 'Deliveroo', slug: 'deliveroo' },
  { source: 'Greenhouse', company: 'Stripe', slug: 'stripe' },
];

const jobSchema = z.object({
  title: z.string().trim().min(1), location: z.union([z.string(), z.object({ name: z.string() })]),
  isListed: z.boolean().optional(), jobUrl: z.string().optional(), absolute_url: z.string().optional(),
  employmentType: z.string().nullish(), application_deadline: z.string().nullish(),
  descriptionPlain: z.string().nullish(), content: z.string().nullish(), workplaceType: z.string().nullish(),
  isRemote: z.boolean().nullish(), compensation: z.object({ compensationTierSummary: z.string().nullish() }).nullish(),
});

function plain(html: string) {
  return html.replaceAll('&amp;', '&').replaceAll('&lt;', '<').replaceAll('&gt;', '>')
    .replaceAll('&nbsp;', ' ').replaceAll('&#39;', "'").replaceAll('&quot;', '"')
    .replace(/<[^<>]{1,2048}>/g, ' ').replace(/\s+/g, ' ').trim();
}

export function parseJobs(feed: Feed, data: unknown, checkedAt: string): Listing[] {
  const { jobs } = z.object({ jobs: z.array(z.unknown()) }).parse(data);
  const items: Listing[] = [];
  for (const raw of jobs) {
    const j = jobSchema.safeParse(raw).data;
    if (!j || j.isListed === false || (j.application_deadline && Date.parse(j.application_deadline) < Date.now())) continue;
    if (j.employmentType !== 'Intern' && !/\b(interns?|internships?|stages?|stagiaire|alternance|werkstudent|praktikum|trainee|graduate|working student|junior|new grad)\b/i.test(j.title)) continue;
    const url = j.jobUrl || j.absolute_url;
    if (!url || url.length > 2000 || !URL.canParse(url)) continue;
    const link = new URL(url);
    if (link.protocol !== 'https:' || link.username || link.password) continue;
    const text = (j.descriptionPlain || plain(j.content || '')).trim();
    const salary = j.compensation?.compensationTierSummary;
    const pay = payStatus(j.title + ' ' + text);
    items.push({
      company: feed.company, role: j.title.slice(0, 120), source: feed.source, url, checkedAt,
      location: (typeof j.location === 'string' ? j.location : j.location.name).slice(0, 120),
      description: (salary ? salary + '\n' + text : text).slice(0, 6000),
      pay: pay === 'Unknown' && salary && /[€£$]\s?\d/.test(salary) ? 'Paid' : pay,
      sponsorship: sponsorship(text),
      workMode: j.workplaceType === 'Hybrid' ? 'Hybrid' : j.workplaceType === 'OnSite' ? 'On-site'
        : j.workplaceType === 'Remote' || j.isRemote ? 'Remote' : 'Any',
    });
  }
  return items;
}

async function load(feed: Feed) {
  const url = feed.source === 'Ashby'
    ? 'https://api.ashbyhq.com/posting-api/job-board/' + feed.slug + '?includeCompensation=true'
    : 'https://boards-api.greenhouse.io/v1/boards/' + feed.slug + '/jobs?content=true';
  const response = await fetch(url, { signal: AbortSignal.timeout(9000), redirect: 'error' });
  if (!response.ok || !response.body) throw new Error('Feed unavailable');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > 10 * 1024 * 1024) throw new Error('Feed too large');
    chunks.push(chunk);
  }
  return parseJobs(feed, JSON.parse(Buffer.concat(chunks).toString('utf8')), new Date().toISOString());
}

async function refresh(): Promise<FeedResults> {
  const results = await Promise.allSettled(feeds.map(load));
  const jobs = new Map<string, Listing>();
  const warnings: string[] = [];
  results.forEach((result, i) => {
    if (result.status === 'rejected') warnings.push(feeds[i].company + ' listings unavailable.');
    else for (const job of result.value) jobs.set(job.url, job);
  });
  return { jobs: [...jobs.values()], warnings };
}

// Cache only shared public data. A single in-flight fetch is reused across simultaneous requests.
let cached: Promise<FeedResults> | undefined;
let expires = 0;
export async function discover(profile: Profile) {
  if (!cached || Date.now() >= expires) {
    expires = Date.now() + 15 * 60_000;
    cached = refresh().then(result => {
      if (result.warnings.length) expires = Date.now() + 60_000;
      return result;
    });
  }
  const { jobs, warnings } = await cached;
  const matches = jobs
    .filter(j => !(profile.paidOnly && j.pay === 'Unpaid') && !(profile.needsSponsorship && j.sponsorship === 'No'))
    .map(job => ({ ...job, ...match(job, profile) }))
    .sort((a, b) => b.score - a.score).slice(0, 100);
  return { matches, warnings };
}
