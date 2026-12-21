import type { Job, Profile } from '../models';

export function normalize(value: string) {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/gu, ' ').trim();
}

// Match complete phrases, including C++, C# and .NET. User input is never a regex.
export function mentions(text: string, value: string): boolean {
  return contains(normalize(text), value);
}

function contains(haystack: string, value: string): boolean {
  const needle = normalize(value);
  if (!needle) return false;
  let start = 0;
  while ((start = haystack.indexOf(needle, start)) >= 0) {
    const end = start + needle.length;
    if (!/[\p{L}\d+#]/u.test(haystack[start - 1] || '') &&
        !/[\p{L}\d+#]/u.test(haystack[end] || '')) return true;
    start++;
  }
  return false;
}

export function payStatus(text: string): Job['pay'] {
  const s = normalize(text);
  if (/\bunpaid\b(?! (?:leave|time off|holiday))|\bnot (?:a )?paid\b|\bnon[- ]remunere|sans remuneration|no compensation/.test(s)) return 'Unpaid';
  if (/\bpaid (internship|position|placement)|\binternship is paid|\bstage remunere|\b(?:monthly |annual )?(salary|stipend)\s*(?:of|is|range|:)?\s*(?:€|£|\$|\d)|[€£$]\s?\d[\d,. ]{0,14}\s*(?:per|\/)\s*(month|year|hour|mois|an|h)\b/.test(s)) return 'Paid';
  return 'Unknown';
}

export function sponsorship(text: string): Job['sponsorship'] {
  const s = normalize(text);
  if (/(?:no |without |cannot |not |unable |won't |don't |do not )[\w -]{0,40}(?:sponsor|work visa)|(?:visa sponsorship|work visa) (?:is )?(?:not|unavailable)|must (?:already )?have (?:the )?right to work/.test(s)) return 'No';
  if (/\bwe (?:offer|provide) (?:work )?visa sponsorship\b|\bvisa sponsorship (?:is )?available\b/.test(s)) return 'Yes';
  return 'Unknown';
}

export function match(job: Job, profile: Profile) {
  const reasons: string[] = [], checks: string[] = [];
  let weight = 0, points = 0;
  const add = (value: number, earned: number, yes: string, verify: string) => {
    weight += value;
    points += earned * value;
    if (earned) reasons.push(yes);
    if (earned < 1 && verify) checks.push(verify);
  };
  const corpus = normalize(job.role + ' ' + job.description);
  const skills = profile.skills.filter(s => contains(corpus, s));
  const terms = profile.roles.flatMap(role => normalize(role).split(/[^\p{L}\d+#.]+/u))
    .filter(word => word.length > 1 && !/^(?:intern(ship)?|stage|junior|the|of|de|en)$/.test(word));
  if (terms.length) {
    const fit = terms.some(term => mentions(job.role, term));
    add(20, Number(fit), 'Target role keyword', 'Review the role title');
  }
  if (profile.skills.length) add(30, Math.min(1, skills.length / Math.min(3, profile.skills.length)),
    'Skills mentioned · ' + skills.slice(0, 5).join(', '), 'Review skill requirements');
  if (profile.locations.length) add(15, Number(profile.locations.some(loc => mentions(job.location, loc))),
    'Preferred location', 'Check the location');
  if (profile.languages.length) {
    const languages = profile.languages.filter(s => contains(corpus, s));
    add(5, Number(languages.length > 0), 'Language mentioned · ' + languages.join(', '), 'Confirm language requirements');
  }
  if (profile.workMode !== 'Any') add(10, Number(job.workMode === profile.workMode), 'Preferred work mode', 'Verify work mode');
  if (profile.needsSponsorship) add(20, Number(job.sponsorship === 'Yes'), 'Sponsorship mentioned', 'Confirm sponsorship with the employer');
  if (profile.paidOnly) add(15, Number(job.pay === 'Paid'), 'Pay mentioned', 'Confirm compensation');
  if (profile.months) {
    const duration = [profile.months + ' months', profile.months + ' month', profile.months + ' mois'];
    add(5, Number(duration.some(x => mentions(corpus.replaceAll('-', ' '), x))), 'Duration mentioned',
      'Confirm duration (' + profile.months + ' months)');
  }
  if (profile.startDate) {
    const day = new Date(profile.startDate + 'T00:00:00Z');
    const dates = ['en-GB', 'en-US', 'fr-FR'].map(lang =>
      day.toLocaleDateString(lang, { dateStyle: 'long', timeZone: 'UTC' }));
    add(5, Number([...dates, profile.startDate].some(x => mentions(corpus, x))), 'Start date mentioned',
      'Confirm start date (' + profile.startDate + ')');
  }
  if (!weight) checks.push('Add search preferences to personalize scores');
  return { score: weight ? Math.round(points * 100 / weight) : 0, reasons, checks };
}
