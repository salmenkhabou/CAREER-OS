import { z } from 'zod';

const label = z.string().trim().min(1).max(100);
const tags = z.array(label).max(100);
const date = z.union([z.literal(''), z.iso.date()]);
const workMode = z.enum(['Any', 'On-site', 'Hybrid', 'Remote']);
const timezone = z.string().max(80).refine(value => {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true; }
  catch { return false; }
}, 'Use an IANA time zone.');

export const profileSchema = z.strictObject({
  name: label, skills: tags, languages: tags, locations: tags, roles: tags,
  startDate: date, months: z.int().min(0).max(60), needsSponsorship: z.boolean(),
  paidOnly: z.boolean(), workMode, education: z.string().max(4000),
  experience: z.string().max(20000), timezone,
});
export type Profile = z.infer<typeof profileSchema>;

export function readProfile(input: unknown): Profile {
  return {
    name: '', skills: [], languages: [], locations: [], roles: [], startDate: '',
    months: 0, needsSponsorship: false, paidOnly: false, workMode: 'Any',
    education: '', experience: '', timezone: 'UTC',
    ...(input as Partial<Profile>),
  };
}

const url = z.union([z.literal(''), z.string().max(2048).refine(value => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password;
  } catch { return false; }
}, 'Use an HTTPS link.')]);
const jobSchema = z.strictObject({
  company: z.string().trim().min(1).max(200), role: z.string().trim().min(1).max(200),
  location: z.string().max(200), url, description: z.string().max(30000),
  pay: z.enum(['Paid', 'Unpaid', 'Unknown']), sponsorship: z.enum(['Yes', 'No', 'Unknown']), workMode,
});
export type Job = z.infer<typeof jobSchema>;
const draftKey = z.string().regex(/^[A-Za-z0-9 _:-]{1,60}$/)
  .refine(key => !['__proto__', 'prototype', 'constructor'].includes(key));
const applicationSchema = jobSchema.extend({
  stage: z.enum(['Saved', 'Applied', 'Interview', 'Offer', 'Rejected', 'Closed']),
  notes: z.string().max(10000), contact: z.string().max(400),
  followUp: date, applied: date, interview: date, reply: date,
  drafts: z.record(draftKey, z.string().max(30000))
    .refine(drafts => Object.keys(drafts).length <= 24, 'Save up to 24 drafts.'),
});
export const patchSchema = applicationSchema.partial();
export const createSchema = patchSchema.required({ company: true, role: true });
