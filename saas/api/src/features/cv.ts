import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { z } from 'zod';
import { parse } from '../input';
import type { Profile } from '../models';
import { mentions, normalize } from './matching';

const limit = 2 * 1024 * 1024;
const cvSchema = z.union([
  z.strictObject({ text: z.string().trim().min(1).max(50_000) }),
  z.strictObject({ pdf: z.string().max(Math.ceil(limit / 3) * 4).base64() }),
]);
const tags = [
  'React', 'Vue', 'Angular', 'TypeScript', 'JavaScript', 'Node.js', 'NestJS', 'Next.js',
  'Java', 'Spring', 'Python', 'Flask', 'Django', 'C++', 'C#', '.NET', 'PHP', 'Rust', 'SQL',
  'PostgreSQL', 'Docker', 'Linux', 'Git', 'Nginx', 'CI/CD', 'MongoDB', 'Kubernetes', 'AWS',
  'Azure', 'GCP', 'Terraform', 'Flutter', 'Figma', 'Excel', 'Tableau', 'Power BI', 'Salesforce',
  'SEO', 'Marketing', 'Machine learning', 'PyTorch', 'TensorFlow', 'Data analysis', 'UX',
];
const languages = ['English', 'French', 'German', 'Spanish', 'Polish', 'Arabic', 'Italian',
  'Portuguese', 'Dutch', 'Chinese', 'Japanese', 'Anglais', 'Français', 'Allemand', 'Espagnol', 'Arabe'];

// Return editable suggestions only. Never persist the PDF or send it to an external service.
export function suggestions(text: string): Partial<Profile> {
  const clean = text.replaceAll('\0', '').trim();
  if (!clean) throw new BadRequestException('No readable text. Paste the CV text instead.');
  const result: Partial<Profile> = {};
  const skills = tags.filter(tag => mentions(clean, tag));
  if (skills.length) result.skills = skills;
  const spoken = languages.filter(lang => mentions(clean, lang));
  if (spoken.length) result.languages = spoken;
  let section = '';
  const edu: string[] = [], work: string[] = [];
  for (const raw of clean.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.includes('@') || /\d[\d ()+-]{8,}\d/.test(line)) continue;
    const heading = normalize(line).replace(/\s*[:|]$/, '');
    if (/^(education|formation|formations|academic background|etudes|degrees)$/.test(heading)) section = 'education';
    else if (/^((professional |work )?experience(s)?( professionnelles?)?|employment( history)?|projects|projets)$/.test(heading)) section = 'work';
    else if (/^(languages|skills|langues|competences|hobbies|interests|references|contact|technical skills|certifications)$/.test(heading)) section = '';
    else if (section === 'education') edu.push(line);
    else if (section === 'work') work.push(line);
  }
  if (edu.length) result.education = edu.join('\n').slice(0, 4000);
  if (work.length) result.experience = work.join('\n').slice(0, 20000);
  if (!Object.keys(result).length) throw new BadRequestException('No recognizable sections or skills. Add your details manually.');
  return result;
}

let active = 0;
async function pdfText(payload: string) {
  const bytes = Buffer.from(payload, 'base64');
  if (bytes.length > limit || bytes.toString('ascii', 0, 5) !== '%PDF-') throw new BadRequestException('Use a PDF of 2 MiB or less.');
  if (active >= 2) throw new ServiceUnavailableException('PDF reader is busy. Please retry shortly.');
  active++;
  try {
    return await new Promise<string>((resolve, reject) => {
      const flags = ['-enc', 'UTF-8', '-l', '10', '-nopgbrk', '-', '-'];
      const linux = existsSync('/usr/bin/prlimit');
      const reader = execFile(linux ? '/usr/bin/prlimit' : 'pdftotext',
        linux ? ['--as=268435456', '--cpu=4', '--', 'pdftotext', ...flags] : flags,
        { timeout: 5000, killSignal: 'SIGKILL', maxBuffer: 256_000, env: { PATH: '/usr/bin:/usr/local/bin' } },
        (error, stdout) => error ? reject(new BadRequestException('Unable to read PDF. Paste plain text instead.')) : resolve(stdout));
      reader.stdin?.on('error', () => { /* An invalid PDF can close stdin before the write completes. */ });
      reader.stdin?.end(bytes);
    });
  } finally { active--; }
}

export async function importCv(body: unknown) {
  const parsed = parse(cvSchema, body);
  return suggestions('text' in parsed ? parsed.text : (await pdfText(parsed.pdf)).slice(0, 50000));
}
