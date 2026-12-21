'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowRight, BookOpen, Bookmark, Check, ChevronRight, Clipboard, Download,
  ExternalLink, FileText, Inbox, MapPin, Paperclip, Printer, RefreshCw, Save,
  Search, ShieldCheck, Sparkles, Upload, Wallet,
} from 'lucide-react';
import { api } from './api';
import { Outlook } from './outlook';
import type { Application, Match, Me, PanelProps, Profile, Stage } from './types';
import './panels.css';

type Notice = { text: string; error?: boolean };
function Feedback({ value }: { value?: Notice }) {
  return value ? <p className={value.error ? 'message error' : 'message'}
    role={value.error ? 'alert' : 'status'}>{value.text}</p> : null;
}

function useTask() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>();
  async function run(fn: () => Promise<string | void>) {
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      const text = await fn();
      if (text) setNotice({ text });
    } catch (e) {
      setNotice({ error: true, text: e instanceof Error ? e.message : 'Something went wrong. Please retry.' });
    } finally {
      setBusy(false);
    }
  }
  return { busy, run, notice, setNotice };
}

function useResource<T>(path: string) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Notice>();
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    setError(undefined);
    setLoading(true);
    api<T>(path).then(value => {
      if (current) setData(value);
    }).catch(e => {
      if (current) setError({ error: true, text: e.message });
    }).finally(() => {
      if (current) setLoading(false);
    });
    return () => { current = false; };
  }, [path, revision]);
  return { data, error, loading, refresh: () => setRevision(x => x + 1) };
}

const listFields = [
  ['roles', 'Target roles', 'Product designer, Data analyst'],
  ['locations', 'Preferred locations', 'Lisbon, Portugal, Brussels'],
  ['skills', 'Skills', 'SQL, Python, Tableau'],
  ['languages', 'Languages', 'English, French'],
] as const;

function cleanList(items: string[]) {
  return [...new Set(items.map(item => item.trim()).filter(Boolean))];
}

function pdfContent(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Could not read the file. Try another PDF.'));
    reader.readAsDataURL(file);
  });
}

export function ProfilePanel({ me, onMe, onboarding, go }: PanelProps) {
  const [p, setProfile] = useState(() => onboarding ? {
    ...me.profile, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || me.profile.timezone,
  } : me.profile);
  const [file, setFile] = useState<File>();
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState<Partial<Profile>>();
  const save = useTask();
  const cv = useTask();
  const edit = (values: Partial<Profile>) => {
    save.setNotice(undefined);
    setProfile(previous => ({ ...previous, ...values }));
  };
  function submit(e: FormEvent) {
    e.preventDefault();
    save.run(async () => {
      const next = { ...p };
      for (const [key] of listFields) next[key] = cleanList(next[key]);
      const updated = await api<Me>('/me', 'PATCH', next);
      setProfile(updated.profile);
      onMe(updated);
      if (onboarding) go?.('Discover');
      return 'Profile saved. Your next search will use these preferences.';
    });
  }
  function preview() {
    cv.run(async () => {
      if (file && file.size > 2 * 1024 * 1024) throw new Error('Choose a file up to 2 MB.');
      const body = file && /\.pdf$/i.test(file.name)
        ? { pdf: await pdfContent(file) } : { text: file ? await file.text() : text };
      if (body.text && body.text.length > 50000) throw new Error('Use 50,000 characters or fewer.');
      const proposed = await api<Partial<Profile>>('/cv', 'POST', body);
      setSuggestions(proposed);
    });
  }
  function applySuggestions() {
    if (!suggestions) return;
    edit({
      skills: cleanList([...p.skills, ...(suggestions.skills || [])]),
      languages: cleanList([...p.languages, ...(suggestions.languages || [])]),
      education: suggestions.education || p.education,
      experience: suggestions.experience || p.experience,
    });
    setSuggestions(undefined);
    cv.setNotice({ text: 'Suggestions added to the form. Review your details before saving.' });
  }

  return <div className="cp cp-split">
    <form className="stack" onSubmit={submit}>
      <section className="panel stack">
        <h2>Search preferences</h2>
        <label className="field">Full name
          <input required maxLength={100} autoComplete="name" value={p.name}
            onChange={e => edit({ name: e.target.value })} />
        </label>
        <div className="grid2">
          {listFields.map(([key, label, placeholder]) => <label className="field" key={key}>{label}
            <input value={p[key].join(',')} placeholder={placeholder}
              onChange={e => edit({ [key]: e.target.value.split(',') })} />
          </label>)}
        </div>
        <p className="muted">Separate multiple roles, places, skills or languages with commas.</p>
        <div className="grid2">
          <label className="field">Available from
            <input type="date" value={p.startDate} onChange={e => edit({ startDate: e.target.value })} />
          </label>
          <label className="field">Duration in months
            <input type="number" min="0" max="60" placeholder="Flexible" value={p.months || ''}
              onChange={e => edit({ months: Number(e.target.value) })} />
          </label>
          <label className="field">Work arrangement
            <select value={p.workMode} onChange={e => edit({ workMode: e.target.value as Profile['workMode'] })}>
              {['Any', 'On-site', 'Hybrid', 'Remote'].map(mode => <option key={mode}>{mode}</option>)}
            </select>
          </label>
          <label className="field">Time zone
            <input list="cp-zones" required value={p.timezone} onChange={e => edit({ timezone: e.target.value })} />
            <datalist id="cp-zones">
              {['UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])].map(z => <option key={z}>{z}</option>)}
            </datalist>
          </label>
        </div>
        <label className="cp-check">
          <input type="checkbox" checked={p.needsSponsorship} onChange={e => edit({ needsSponsorship: e.target.checked })} />
          I need employer sponsorship
        </label>
        <label className="cp-check">
          <input type="checkbox" checked={p.paidOnly} onChange={e => edit({ paidOnly: e.target.checked })} />
          I’m looking for paid roles only
        </label>
      </section>
      <section className="panel stack">
        <h2>Background for your drafts</h2>
        <label className="field">Education
          <textarea rows={3} maxLength={4000} value={p.education} placeholder="Course, university, expected graduation"
            onChange={e => edit({ education: e.target.value })} />
        </label>
        <label className="field">Experience and projects
          <textarea rows={7} maxLength={20000} value={p.experience} placeholder="What have you built or improved? Include the outcome."
            onChange={e => edit({ experience: e.target.value })} />
        </label>
        <Feedback value={save.notice} />
        <div className="row">
          <button className="btn primary" disabled={save.busy || cv.busy}>
            <Save size={16} />{save.busy ? 'Saving…' : onboarding ? 'Save and find roles' : 'Save profile'}
          </button>
          {!onboarding && <button className="btn" type="button" onClick={() => edit(me.profile)}>Reset edits</button>}
        </div>
      </section>
    </form>
    <section className="panel stack cp-source">
      <div className="cp-heading">
        <span className="cp-icon"><Upload size={19} /></span>
        <h2>Import your CV</h2>
      </div>
      <p className="muted">Choose a text PDF up to 2 MB or paste up to 50,000 characters. TXT files also work. Review the suggestions before saving.</p>
      <input className="cp-file" type="file" accept=".pdf,.txt" aria-label="CV file" disabled={cv.busy}
        onChange={e => { setFile(e.target.files?.[0]); setSuggestions(undefined); cv.setNotice(undefined); }} />
      {!file && <textarea aria-label="CV text" maxLength={50000} rows={6} placeholder="Or paste your CV here…" value={text}
        disabled={cv.busy} onChange={e => { setText(e.target.value); setSuggestions(undefined); }} />}
      <button className="btn" disabled={cv.busy || (!file && !text.trim())} onClick={preview}>
        <Paperclip size={16} />{cv.busy ? 'Reading CV…' : 'Preview suggestions'}
      </button>
      <Feedback value={cv.notice} />
      {suggestions && <div className="cp-note stack">
        <b>Review suggestions</b>
        <div className="cp-copy">{[suggestions.skills?.join(', '), suggestions.languages?.join(', '),
          suggestions.education, suggestions.experience].filter(Boolean).join('\n\n') || 'No details identified. Try pasting the CV text.'}</div>
        <p>Skills and languages will be merged. Suggested education and experience will replace those fields.</p>
        <button className="btn" onClick={applySuggestions}>Use in form <ArrowRight size={16} /></button>
      </div>}
    </section>
  </div>;
}

type Listing = Match & { checkedAt?: string };
export function DiscoverPanel({ me, apps, onApp, go }: PanelProps) {
  const feed = useResource<{ matches: Listing[]; warnings: string[] }>('/discover');
  const save = useTask();
  const [query, setQuery] = useState('');
  const [paid, setPaid] = useState(me.profile.paidOnly);
  const [visa, setVisa] = useState(false);
  const [mode, setMode] = useState('Any');
  const [limit, setLimit] = useState(10);
  const saved = new Set(apps.map(app => app.url).filter(Boolean));
  const profile = me.profile;
  const hasCriteria = profile.roles.length || profile.locations.length || profile.skills.length ||
    profile.languages.length || profile.paidOnly || profile.needsSponsorship || profile.months ||
    profile.startDate || profile.workMode !== 'Any';
  const jobs = (feed.data?.matches || []).filter(job =>
    (!paid || job.pay === 'Paid') && (!visa || job.sponsorship === 'Yes') &&
    (mode === 'Any' || mode === job.workMode) &&
    [job.company, job.role, job.location, job.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  function track(job: Match) {
    save.run(async () => {
      const { company, role, location, url, description, pay, sponsorship, workMode } = job;
      const app = await api<Application>('/applications', 'POST',
        { company, role, location, url, description, pay, sponsorship, workMode, stage: 'Saved' });
      onApp(app);
      return 'Saved to your board. Apply through the employer’s website.';
    });
  }
  return <div className="cp stack">
    <section className="panel stack">
      <div className="row cp-between">
        <h2>Internships and early-career roles</h2>
        <div className="row">
          <button className="btn" onClick={() => go?.('Profile')}>Edit preferences</button>
          <button className="btn" onClick={feed.refresh} disabled={feed.loading}>
            <RefreshCw size={16} />{feed.loading ? 'Checking…' : 'Refresh'}
          </button>
        </div>
      </div>
      <div className="row">
        <input type="search" className="cp-search" aria-label="Search listings"
          placeholder="Role, company, skill or city" value={query} onChange={e => setQuery(e.target.value)} />
        <select aria-label="Work arrangement" value={mode} onChange={e => setMode(e.target.value)} style={{ width: 'auto' }}>
          <option value="Any">All arrangements</option><option>On-site</option><option>Hybrid</option><option>Remote</option>
        </select>
      </div>
      <div className="row">
        <label className="cp-check"><input type="checkbox" checked={paid} onChange={e => setPaid(e.target.checked)} />Paid only</label>
        <label className="cp-check"><input type="checkbox" checked={visa} onChange={e => setVisa(e.target.checked)} />Sponsorship mentioned</label>
      </div>
      <p className="muted">{hasCriteria
        ? 'Ranking uses your profile and the listing text. Check eligibility, dates and pay with the employer.'
        : 'Add your search preferences to see match scores. You can still browse and save roles.'}</p>
    </section>
    <Feedback value={feed.error} />
    <Feedback value={save.notice} />
    {!!feed.data?.warnings.length && <div className="cp-note" role="status">{feed.data.warnings.join(' · ')}</div>}
    {feed.loading && <p role="status">Checking employer listings…</p>}
    {feed.data && <div className="row cp-between">
      <b>{jobs.length} {jobs.length === 1 ? 'role' : 'roles'}</b>
      <button className="btn" onClick={() => go?.('Applications')}>Open board <ChevronRight size={16} /></button>
    </div>}
    {feed.data && !jobs.length && <div className="panel empty">
      <Search size={26} />
      <h3>No matching openings</h3>
      <p>Try clearing the filters or save a listing manually from your board.</p>
      <button className="btn" onClick={() => { setPaid(false); setVisa(false); setMode('Any'); setQuery(''); }}>Clear filters</button>
    </div>}
    {jobs.slice(0, limit).map(job => <article className="panel stack" key={job.url}>
      <div className="row cp-between">
        <div>
          <p className="muted">{job.company}</p>
          <h2>{job.role}</h2>
        </div>
        {!!hasCriteria && <span className="cp-score"><strong>{job.score}</strong> / 100</span>}
      </div>
      <div className="row cp-tags">
        <span className="row"><MapPin size={15} />{job.location || 'Location unknown'}</span>
        {job.workMode !== 'Any' && <span className="pill">{job.workMode}</span>}
        <span className={'pill ' + (job.pay === 'Paid' ? 'cp-good' : 'cp-warning')}>
          {job.pay === 'Unknown' ? 'Pay unknown' : job.pay}
        </span>
        <span className={'pill ' + (job.sponsorship === 'Yes' ? 'cp-good' : 'cp-warning')}>
          Sponsorship · {job.sponsorship}
        </span>
      </div>
      {job.reasons.length > 0 && <p>{job.reasons.join(' · ')}</p>}
      <details>
        <summary>Review details and open questions</summary>
        <div className="stack">
          {!!job.checks.length && <div className="cp-note">{job.checks.join(' · ')}</div>}
          <div className="cp-copy">{job.description || 'See the employer’s website for details.'}</div>
          <p className="muted">{job.source}{job.checkedAt && ' · Checked ' + new Date(job.checkedAt).toLocaleString()}</p>
        </div>
      </details>
      <div className="row">
        <button className="btn primary" disabled={save.busy || saved.has(job.url)} onClick={() => track(job)}>
          {saved.has(job.url) ? <><Check size={16} />Saved</> : <><Bookmark size={16} />Save to board</>}
        </button>
        {/^https:\/\//i.test(job.url) && <a className="btn" href={job.url} rel="noreferrer" target="_blank">
          Employer listing <ExternalLink size={15} />
        </a>}
      </div>
    </article>)}
    {jobs.length > limit && <button className="btn" onClick={() => setLimit(limit + 10)}>Load more roles</button>}
  </div>;
}

type Usage = { ai: boolean; used: number; limit: number };
const kinds = ['Cover letter', 'CV', 'Email', 'LinkedIn', 'Follow-up', 'Interview'];
export function DocumentsPanel({ apps, onApp, selectedId, go }: PanelProps) {
  const features = useResource<Usage>('/features');
  const [id, setId] = useState(selectedId || '');
  const [language, setLanguage] = useState('en');
  const [kind, setKind] = useState(kinds[0]);
  const [ai, setAI] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const task = useTask();
  const app = apps.find(a => a.id === id) || apps[0];
  const key = kind + ':' + language;
  const localKey = app?.id + ':' + key;
  const original = app?.drafts[key] ?? '';
  const text = edits[localKey] ?? original;
  const unsaved = text !== original;
  const quota = features.data;
  const aiAvailable = quota?.ai && quota.used < quota.limit;
  const isPractice = kind === 'Interview';
  function edit(value: string) {
    setEdits(previous => ({ ...previous, [localKey]: value }));
    task.setNotice(undefined);
  }
  function generate() {
    if (text.trim() && !window.confirm('Replace this text with a new draft? Your saved version stays available until you save again.')) return;
    task.run(async () => {
      const result = await api<{ text: string; ai: boolean }>('/draft', 'POST',
        { applicationId: app.id, kind, language, ai: Boolean(ai && aiAvailable) });
      edit(result.text);
      if (result.ai) features.refresh();
      return result.ai ? 'AI draft ready. Check each claim before saving.' : 'Template ready. Personalize the text before sharing.';
    });
  }
  function save() {
    task.run(async () => {
      const updated = await api<Application>('/applications/' + app.id, 'PATCH', {
        drafts: { ...app.drafts, [key]: text },
      });
      onApp(updated);
      setEdits(previous => {
        const next = { ...previous };
        delete next[localKey];
        return next;
      });
      return 'Saved with ' + app.company + ' · ' + app.role;
    });
  }
  if (!app) return <div className="panel empty">
    <FileText size={30} /><h2>Choose a role first</h2>
    <p>Save a listing or add an application to start drafting documents and interview questions.</p>
    <div className="row">
      <button className="btn primary" onClick={() => go?.('Discover')}>Find roles</button>
      <button className="btn" onClick={() => go?.('Applications')}>Open board</button>
    </div>
  </div>;
  return <div className="cp stack">
    <section className="panel stack">
      <div className="row cp-between">
        <h2>{isPractice ? 'Interview practice' : 'Draft a document'}</h2>
        <button className="btn" onClick={() => go?.('Profile')}>Edit profile</button>
      </div>
      <label className="field">Application
        <select value={app.id} disabled={task.busy} onChange={e => { setId(e.target.value); setAI(false); task.setNotice(undefined); }}>
          {apps.map(a => <option value={a.id} key={a.id}>{a.company} · {a.role}</option>)}
        </select>
      </label>
      <div className="grid2">
        <label className="field">Document type
          <select value={kind} disabled={task.busy} onChange={e => { setKind(e.target.value); task.setNotice(undefined); }}>
            {kinds.map(k => <option key={k}>{k}</option>)}
          </select>
        </label>
        <label className="field">Language
          <select value={language} disabled={task.busy} onChange={e => { setLanguage(e.target.value); task.setNotice(undefined); }}>
            <option value="en">English</option><option value="fr">Français</option>
          </select>
        </label>
      </div>
      <Feedback value={features.error} />
      {quota?.ai && <div className="cp-note">
        <label className="cp-check">
          <input type="checkbox" checked={Boolean(ai && aiAvailable)} disabled={!aiAvailable || task.busy} onChange={e => setAI(e.target.checked)} />
          Use AI · {quota.used} of {quota.limit} drafts used this month
        </label>
        <p>With AI enabled, generating sends your name, education, experience, skills, languages, availability and job details to OpenAI.</p>
      </div>}
      <div className="row">
        <button className="btn primary" disabled={task.busy} onClick={generate}>
          {ai && aiAvailable ? <Sparkles size={16} /> : isPractice ? <BookOpen size={16} /> : <FileText size={16} />}
          {isPractice ? 'Generate questions' : ai && aiAvailable ? 'Generate AI draft' : 'Create from template'}
        </button>
        {isPractice && <p className="muted">Add your answers below each question and save for practice.</p>}
      </div>
    </section>
    <section className="panel stack">
      <div className="row cp-between">
        <h3>{app.company} · {kind}</h3>
        <span className="muted">{unsaved ? 'Unsaved edits' : original ? 'Saved' : 'New draft'}</span>
      </div>
      <textarea className="cp-draft" maxLength={30000} value={text} readOnly={task.busy} aria-label="Draft text"
        placeholder="Create a draft above or write your own here." onChange={e => edit(e.target.value)} />
      <Feedback value={task.notice} />
      <div className="row">
        <button className="btn primary" disabled={task.busy || !unsaved} onClick={save}><Save size={16} />Save draft</button>
        <button className="btn" disabled={task.busy || !text} onClick={() => task.run(async () => {
          await navigator.clipboard.writeText(text);
          return 'Copied to clipboard.';
        })}><Clipboard size={16} />Copy</button>
        <button className="btn" disabled={!text} onClick={() => window.print()}><Printer size={16} />Print / PDF</button>
        {unsaved && <button className="btn" disabled={task.busy} onClick={() => edit(original)}>Undo edits</button>}
      </div>
      <div className="cp-print">{text}</div>
    </section>
  </div>;
}

type Connection = {
  outlook: boolean;
  billing: boolean; google: boolean; connected: boolean; canManage: boolean;
  gmailAddress: string | null; billingStatus: string | null;
};
type Suggestion = { applicationId: string; stage: Stage; date: string; reason: string };

export function SettingsPanel({ me, apps, onApp, onLogout }: PanelProps) {
  const links = useResource<Connection>('/integrations');
  const usage = useResource<Usage>('/features');
  const gmail = useTask();
  const billing = useTask();
  const account = useTask();
  const [updates, setUpdates] = useState<Suggestion[]>([]);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [flash] = useState<Notice | undefined>(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('integration') === 'failed') return { error: true, text: 'Gmail connection failed. Try connecting again.' };
    if (params.get('integration') === 'connected') return { text: 'Returned from Google. Check your connected account below.' };
    if (params.get('billing') === 'cancelled') return { text: 'Checkout cancelled.' };
    if (params.get('billing') === 'returned') return { text: 'Your plan may take a moment to update. Refresh the page to check.' };
  });
  const session = links.data;
  const google = me.auth === 'google';
  useEffect(() => {
    if (flash) history.replaceState(null, '', location.pathname);
  }, [flash]);
  async function redirect(path: string, body: object = {}) {
    const result = await api<{ url: string }>(path, 'POST', body);
    const url = new URL(result.url);
    const hosts = path === '/gmail/connect' ? ['accounts.google.com'] : ['checkout.stripe.com', 'billing.stripe.com'];
    if (url.protocol !== 'https:' || !hosts.includes(url.host)) throw new Error('Unexpected redirect. Try again later.');
    location.assign(url.href);
  }
  function dismiss(item: Suggestion) {
    setUpdates(active => active.filter(x => x !== item));
  }
  function sync() {
    gmail.run(async () => {
      const result = await api<{ suggestions: Suggestion[] }>('/gmail/sync', 'POST');
      setUpdates(result.suggestions);
      return result.suggestions.length ? 'Review these suggestions before changing your board.' : 'No new status changes found.';
    });
  }
  function download() {
    account.run(async () => {
      const data = await api('/export');
      const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const anchor = document.createElement('a');
      anchor.download = 'career-export.json';
      anchor.href = objectUrl;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
    });
  }
  function remove(e: FormEvent) {
    e.preventDefault();
    account.run(async () => {
      await api('/me', 'DELETE', { password });
      onLogout();
    });
  }
  return <div className="cp stack">
    <Feedback value={flash} />
    <Feedback value={links.error} />
    {links.error && <button className="btn" onClick={links.refresh} disabled={links.loading}>Retry connections</button>}
    <div className="grid2">
      <section className="panel stack">
        <div className="cp-heading">
          <span className="cp-icon"><Inbox size={20} /></span>
          <div><h2>Gmail updates</h2><p className="muted">{session?.connected ? session.gmailAddress : 'Optional connection'}</p></div>
        </div>
        <p>Check the sender and subject of your 20 most recent inbox messages for application updates. You approve each change.</p>
        <p className="muted">Checks run on demand. The connection stores your linked email and an encrypted token. Message bodies stay in Gmail.</p>
        {session?.connected ? <div className="row">
          {session.google && <button className="btn primary" disabled={gmail.busy} onClick={sync}><RefreshCw size={16} />Check inbox</button>}
          <button className="btn" disabled={gmail.busy} onClick={() => gmail.run(async () => {
            const { revoked } = await api<{ revoked: boolean }>('/gmail/disconnect', 'POST');
            setUpdates([]);
            links.refresh();
            return revoked ? 'Disconnected from Gmail.' : 'Disconnected locally. Remove access in your Google account to finish revoking permission.';
          })}>Disconnect</button>
        </div> : session?.google ? <button className="btn" disabled={gmail.busy}
          onClick={() => gmail.run(() => redirect('/gmail/connect'))}>Connect Gmail <ExternalLink size={16} /></button>
          : session && <p className="cp-note">Gmail sync is unavailable on this installation.</p>}
        <Feedback value={gmail.notice} />
        <Outlook enabled={session?.outlook} review={setUpdates} />
        {updates.map(item => {
          const app = apps.find(a => a.id === item.applicationId);
          if (!app) return null;
          return <div key={app.id} className="cp-note stack">
            <div>
              <b>{app.company} · {app.role}</b>
              <p>{item.reason} · {item.date}</p>
              <p>{app.stage} → {item.stage}</p>
            </div>
            <div className="row">
              <button className="btn" disabled={gmail.busy} onClick={() => gmail.run(async () => {
                const updated = await api<Application>('/applications/' + app.id, 'PATCH', { stage: item.stage });
                onApp(updated);
                dismiss(item);
                return 'Status updated.';
              })}>Update status</button>
              <button className="btn" disabled={gmail.busy} onClick={() => dismiss(item)}>Dismiss</button>
            </div>
          </div>;
        })}
      </section>
      <section className="panel stack">
        <div className="cp-heading">
          <span className="cp-icon"><Wallet size={20} /></span>
          <h2>Plan and usage</h2>
        </div>
        <h3>{me.plan.charAt(0).toUpperCase() + me.plan.slice(1)} plan</h3>
        <Feedback value={usage.error} />
        {usage.data && <p>{usage.data.ai
          ? usage.data.used + ' of ' + usage.data.limit + ' AI drafts used this month.'
          : 'Document templates are available. AI drafting is currently disabled.'}</p>}
        {session && (session.billing ? session.canManage ? <button className="btn" disabled={billing.busy}
          onClick={() => billing.run(() => redirect('/billing/portal'))}>Manage billing <ExternalLink size={16} /></button>
          : !usage.data?.ai ? <p className="cp-note">Upgrades are paused until AI drafting is enabled.</p> : <>
            <p className="muted">Review the current price and recurring terms at Stripe checkout before subscribing.</p>
            {session.billingStatus === 'checkout_pending' && <p className="cp-note">Resume checkout by choosing your plan again. Choosing another plan replaces the pending checkout.</p>}
            <div className="row">
              {(['pro', 'premium'] as const).map(plan => <button key={plan} className="btn"
                disabled={billing.busy} onClick={() => billing.run(() => redirect('/billing/checkout', { plan }))}>
                {plan === 'pro' ? 'Pro · 50 drafts' : 'Premium · 150 drafts'} <ExternalLink size={16} />
              </button>)}
            </div>
          </> : <p className="cp-note">Billing is unavailable on this installation.</p>)}
        <Feedback value={billing.notice} />
      </section>
    </div>
    <section className="panel stack">
      <div className="cp-heading">
        <span className="cp-icon"><ShieldCheck size={20} /></span>
        <div><h2>Account and privacy</h2><p className="muted">{me.email}</p></div>
      </div>
      <p>Download your profile, applications, drafts and usage history as a private JSON file.</p>
      <div className="row">
        <button className="btn" disabled={account.busy} onClick={download}><Download size={16} />Export my data</button>
        {!deleting && <button className="btn cp-danger" onClick={() => setDeleting(true)}>Delete account</button>}
      </div>
      {deleting && <form className="cp-note stack" onSubmit={remove}>
        <strong>Deleting your account permanently removes your profile, applications and drafts.</strong>
        {session?.connected && <p>Disconnect Gmail first if you want to revoke the connection.</p>}
        {google && <p>Confirm within five minutes of signing in with Google.</p>}
        <label className="field">{google ? 'Type your account email to confirm' : 'Confirm your password'}
          <input type={google ? 'email' : 'password'} required maxLength={google ? 254 : 128} value={password}
            autoComplete={google ? 'off' : 'current-password'} onChange={e => setPassword(e.target.value)} />
        </label>
        <div className="row">
          <button className="btn cp-danger-fill" disabled={account.busy || !password || (google && password !== me.email)}>Permanently delete my account</button>
          <button type="button" className="btn" disabled={account.busy} onClick={() => { setDeleting(false); setPassword(''); account.setNotice(undefined); }}>Cancel</button>
        </div>
      </form>}
      <Feedback value={account.notice} />
    </section>
  </div>;
}
