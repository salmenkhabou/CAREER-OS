import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import type { OAuth2Client } from 'google-auth-library';

export const metadataScope = 'https://www.googleapis.com/auth/gmail.metadata';

export function gmailKey(): Buffer | undefined {
  const key = Buffer.from(process.env.GMAIL_TOKEN_KEY || '', 'base64');
  return key.length === 32 ? key : undefined;
}

// A token copied between user rows must fail authentication.
export function seal(token: string, key: Buffer, uid: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(uid));
  const content = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), content]).toString('base64');
}

export function unseal(value: string, key: Buffer, uid: string) {
  const bytes = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(uid));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
}

type Lead = Pick<import('../generated/prisma/client').Application, 'id' | 'stage' | 'applied' | 'company' | 'role'>;
type Message = {
  internalDate?: string;
  payload?: {headers?: {name?: string, value?: string}[]};
};

const normalize = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const signals = [
  {pattern: /\b(rejection|unsuccessful|not selected|not moving forward|candidature non retenue|refus)\b/, stage: 'Rejected', reason: 'Possible rejection'},
  {pattern: /\b(offer letter|job offer|internship offer|proposition d embauche|promesse d embauche)\b/, stage: 'Offer', reason: 'Possible offer'},
  {pattern: /\b(interview|entretien)\b/, stage: 'Interview', reason: 'Possible interview invitation'},
  {pattern: /\b(application received|received your application|thank you for applying|candidature recue)\b/, stage: 'Applied', reason: 'Possible application receipt'},
] as const;

export function suggest(applications: Lead[], messages: Message[]) {
  const found = new Set<string>();
  const suggestions = [];
  const leads = applications.map(app => ({...app, org: normalize(app.company), title: normalize(app.role)}));
  for (const message of [...messages].sort((a,b) => Number(b.internalDate) - Number(a.internalDate))) {
    const header = (name: string) => message.payload?.headers?.find(h => h.name?.toLowerCase() === name)?.value || '';
    const subject = normalize(header('subject'));
    const signal = signals.find(rule => rule.pattern.test(subject));
    const received = new Date(Number(message.internalDate));
    if (!signal || !Number.isFinite(received.getTime())) continue;
    const date = received.toISOString().slice(0, 10);
    const line = ' ' + subject + ' ' + normalize(header('from')) + ' ';
    const candidates = leads.filter(item => item.org.length >= 3 && line.includes(' ' + item.org + ' '));
    const matches = candidates.length > 1
      ? candidates.filter(item => item.title && line.includes(' ' + item.title + ' '))
      : candidates;
    if (matches.length !== 1) continue;
    const [lead] = matches;
    if (found.has(lead.id) || lead.applied > date || ['Closed', 'Rejected', 'Offer'].includes(lead.stage)) continue;
    found.add(lead.id);
    if (lead.stage === signal.stage || (signal.stage === 'Applied' && lead.stage !== 'Saved')) continue;
    suggestions.push({applicationId: lead.id, date, stage: signal.stage, reason: signal.reason + ' · sender or subject matches company'});
  }
  return suggestions;
}

export async function readHeaders(client: OAuth2Client): Promise<Message[]> {
  const url = 'https://gmail.googleapis.com/gmail/v1/users/me/messages';
  const recent = await client.request<{messages?: {id: string}[]}>({
    url: url + '?labelIds=INBOX&maxResults=20&fields=messages(id)', timeout: 8000, retry: false,
  });
  const messages = recent.data.messages || [];
  const results: Message[] = [];
  // Respect Gmail's simultaneous request limits. Never retrieve a body or snippet.
  for (let i = 0; i < messages.length; i += 5) {
    results.push(...await Promise.all(messages.slice(i, i + 5).map(async ({id}) => {
      const path = '/' + encodeURIComponent(id) + '?format=metadata&metadataHeaders=From&metadataHeaders=Subject&fields=internalDate,payload(headers)';
      return (await client.request<Message>({url: url + path, timeout: 5000, retry: false})).data;
    })));
  }
  return results;
}
