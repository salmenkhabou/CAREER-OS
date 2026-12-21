import { useState, useRef, useEffect } from 'react';
import { ArrowRight, CalendarDays, CalendarPlus, Check, Compass, ContactRound, ExternalLink, FileText, GripVertical, List, Columns3, Trash2, X } from 'lucide-react';
import { api } from './api';
import type { Application, Stage } from './types';

const stages: Stage[] = ['Saved', 'Applied', 'Interview', 'Offer', 'Rejected', 'Closed'];
const shortDate = (date: string) => new Date(date+'T12:00:00').toLocaleDateString('en-GB',{day:'numeric', month:'short', year:'numeric'});

export function todayFor(zone: string) {
  return new Date().toLocaleDateString('sv-SE', {timeZone: zone || 'UTC'});
}
export function reminders(apps: Application[]) {
  return apps.flatMap(app => {
    if (['Closed','Rejected'].includes(app.stage)) return [];
    const tasks = [];
    if (app.followUp) tasks.push({app, date: app.followUp, kind:'Follow up'});
    if (app.interview && app.stage === 'Interview') tasks.push({app, date: app.interview, kind:'Interview'});
    return tasks;
  }).sort((a,b) => a.date.localeCompare(b.date));
}

// RFC 5545 TEXT values. Fold by UTF-8 bytes without splitting a code point.
function calendarText(value: string) {
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n');
}
function foldLine(line: string) {
  const encoder = new TextEncoder();
  let bytes = 0, out = '';
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) { out += '\r\n '; bytes = 1; }
    out += char;
    bytes += size;
  }
  return out;
}
export function reminderCalendar(items: ReturnType<typeof reminders>) {
  const stamp = new Date().toISOString().replace(/[-:]|\.\d{3}/g, '');
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//CareerOS//Reminders//EN'];
  for (const {app, date, kind} of items) {
    // Keep the user's selected calendar day even if a calendar imports it in another time zone.
    lines.push('BEGIN:VEVENT', 'UID:'+calendarText(app.id)+'-'+(kind === 'Interview' ? 'interview' : 'followup')+'@careeros.local',
      'DTSTAMP:'+stamp, 'DTSTART;VALUE=DATE:'+date.replaceAll('-', ''), 'DURATION:P1D',
      'CLASS:PRIVATE', 'TRANSP:TRANSPARENT',
      'SUMMARY:'+calendarText(kind+' · '+app.company+' · '+app.role), 'END:VEVENT');
  }
  return [...lines,'END:VCALENDAR',''].map(foldLine).join('\r\n');
}
function downloadCalendar(items: ReturnType<typeof reminders>) {
  const data = new Blob([reminderCalendar(items)], {type:'text/calendar;charset=utf-8'});
  const link = document.createElement('a');
  const url = URL.createObjectURL(data);
  link.href = url;
  link.download = 'career-reminders.ics';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

type Shared = {
  apps:Application[];
  today:string;
  edit:(value: Application|'new')=>void;
  go:(tab:string,id?:string)=>void;
  update:(app: Application)=>void;
};

function usePatch(update: Shared['update']) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function patch(id:string, body:Partial<Application>) {
    if (busy) return;
    setError('');
    setBusy(true);
    try { update(await api<Application>('/applications/'+id,'PATCH',body)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return {patch,busy,error};
}

export function Overview({apps,today,edit,go,update}:Shared) {
  const {patch,busy,error} = usePatch(update);
  const submitted = apps.filter(a => a.applied || !['Saved','Closed'].includes(a.stage));
  const replies = submitted.filter(a => a.reply).length;
  const stats = [
    ['Applications', submitted.length],
    ['Reply rate', submitted.length ? Math.round(100*replies/submitted.length)+'%' : '—'],
    ['Interviews', submitted.filter(a => a.interview || a.stage === 'Interview').length],
    ['Offers', submitted.filter(a => a.stage === 'Offer').length],
  ];
  const pending = reminders(apps);
  return <div className="stack">
    {!apps.length && <section className="first-step">
      <h2>Start your shortlist</h2>
      <p>Find an internship or add one you already have in mind. Set a follow-up date to see it in your reminders.</p>
      <div className="row">
        <button className="btn primary" onClick={() => go('Discover')}><Compass size={17}/>Discover roles</button>
        <button className="btn" onClick={() => edit('new')}>Add manually</button>
      </div>
    </section>}
    <div className="stats">
      {stats.map(([label, value]) => <div key={label} className="panel"><div className="muted">{label}</div><strong>{value}</strong></div>)}
    </div>
    <div className="grid2 dashboard">
      <section id="reminders" className="panel">
        <div className="apart">
          <h2 className="row"><CalendarDays size={20}/>Reminders</h2>
          {!!pending.length && <button className="quiet" title="Download all reminders as all-day events" onClick={() => downloadCalendar(pending)}>
            <CalendarPlus size={17}/>Export calendar
          </button>}
        </div>
        {error && <p role="alert" className="message error">{error}</p>}
        {pending.length === 0 && <p className="empty">No follow-ups or interviews scheduled.</p>}
        {pending.map(({app,date,kind}) => <div key={app.id+kind} className="reminder">
          <button className="task" onClick={() => edit(app)}>
            <span className={date < today ? 'overdue' : 'when'}>{kind} · {date === today ? 'Today' : (date < today ? 'Overdue · ' : '') + shortDate(date)}</span>
            <strong>{app.company}</strong>
            <small>{app.role}</small>
          </button>
          {kind === 'Follow up' && <button className="btn" disabled={busy} onClick={() => patch(app.id,{followUp:''})} aria-label={'Complete follow-up for '+app.company}><Check size={16}/>Done</button>}
        </div>)}
      </section>
      <section className="panel stack">
        <div className="apart"><h2>Pipeline</h2><button className="quiet" onClick={() => go('Applications')}>View board <ArrowRight size={16}/></button></div>
        {stages.map((s,i) => {
          const count = apps.filter(a => a.stage === s).length;
          return <div key={s} className={'measure stage-'+i}><span>{s}</span><progress max={apps.length || 1} value={count} aria-label={s}/><b>{count}</b></div>;
        })}
        <small>Reply rate counts applications with a first reply date. Add the date when you hear back.</small>
      </section>
    </div>
  </div>;
}

function Contacts({items, edit}: {items:Application[]; edit:Shared['edit']}) {
  const groups = new Map<string,Application[]>();
  for (const app of items) {
    const key = app.contact.trim().toLowerCase();
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(app);
  }
  if (!groups.size) return <div className="panel empty">No contacts in this view. Open an application to add recruiter details.</div>;
  return <section className="panel contacts">
    <div className="apart"><h2>Recruiter contacts</h2><span className="pill">{groups.size} {groups.size === 1 ? 'contact' : 'contacts'}</span></div>
    {[...groups.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([key, jobs]) =>
      <div key={key} className="contact-group">
        <h3>{jobs[0].contact.trim()}</h3>
        <div>{jobs.map(job =>
          <button key={job.id} className="contact-link" onClick={() => edit(job)}>
            <span>{job.company} · {job.role}
              {job.followUp && !['Closed','Rejected'].includes(job.stage) && <small>Follow up · {shortDate(job.followUp)}</small>}
            </span>
            <span className="pill">{job.stage}</span><ArrowRight size={16}/>
          </button>)}</div>
      </div>)}
  </section>;
}

export function Board({apps,today,edit,go,update}:Shared) {
  const [query, setQuery] = useState('');
  const [list, setList] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width:719px)').matches);
  const [contacts, setContacts] = useState(false);
  const [stage, setStage] = useState('');
  const [hover, setHover] = useState('');
  const {patch,busy,error} = usePatch(update);
  const shown = apps.filter(a => (!stage || a.stage === stage) &&
    [a.company,a.role,a.location,a.contact].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  function move(a:Application, stage: Stage) {
    if (!busy && a.stage !== stage) {
      void patch(a.id, stage === 'Applied' && !a.applied ? {stage, applied:today} : {stage});
    }
  }
  function card(a:Application) {
    return <article key={a.id} className="job" draggable={!list && !busy}
      onDragStart={e => {e.dataTransfer.effectAllowed = 'move';e.dataTransfer.setData('application/x-career',a.id);}}
      onDragEnd={() => setHover('')}>
      <button className="task" disabled={busy} onClick={() => edit(a)}>
        <span className="job-company">{!list && <GripVertical size={15}/>}{a.company}</span>
        <strong>{a.role}</strong>
        {a.location && <small>{a.location}</small>}
        {a.followUp && <small className={a.followUp < today ? 'overdue' : ''}>Follow up · {shortDate(a.followUp)}</small>}
      </button>
      <div className="job-actions">
        <select value={a.stage} disabled={busy} aria-label={'Stage at '+a.company} onChange={e => move(a,e.target.value as Stage)}>
          {stages.map(s => <option key={s}>{s}</option>)}
        </select>
        <button className="quiet" onClick={() => go('Documents',a.id)} aria-label={'Documents for '+a.company} title="Documents"><FileText size={17}/></button>
      </div>
    </article>;
  }
  return <div className="stack">
    <div className="row filters">
      <input type="search" aria-label="Search applications" placeholder="Search companies, roles or contacts" value={query} onChange={e => setQuery(e.target.value)}/>
      <select aria-label="Filter by stage" value={stage} onChange={e => setStage(e.target.value)}><option value="">All stages</option>{stages.map(s => <option key={s}>{s}</option>)}</select>
      {!contacts && <button className="btn" onClick={() => setList(!list)}>{list ? <><Columns3 size={17}/>Board</> : <><List size={17}/>List</>}</button>}
      <button className="btn" aria-pressed={contacts} onClick={() => setContacts(!contacts)}><ContactRound size={17}/>Contacts</button>
    </div>
    {error && <p role="alert" className="message error">{error}</p>}
    {!shown.length ? <section className="panel empty stack">
      <h2>{apps.length ? 'No matching applications' : 'Your board is ready'}</h2>
      <div>{apps.length ? <button className="btn" onClick={() => {setStage('');setQuery('');}}>Clear filters</button> :
        <button className="btn" onClick={() => go('Discover')}>Find your first role <ArrowRight size={16}/></button>}</div>
    </section> : contacts ? <Contacts items={shown} edit={edit}/> : list ? <div className="job-list">{shown.map(card)}</div> :
      <>
        <small>Drag cards or use the stage menu. Moving to Applied records today if the application date is blank.</small>
        <div className="lanes">
          {stages.filter(s => !stage || stage === s).map(s => {
            const subset = shown.filter(a => a.stage === s);
            return <section className={'lane stage-'+stages.indexOf(s)+(hover === s ? ' highlight' : '')} key={s}
              onDragOver={e => {e.preventDefault();setHover(s);}}
              onDrop={e => {
                e.preventDefault();
                const id = e.dataTransfer.getData('application/x-career');
                const found = shown.find(a => a.id === id);
                setHover('');
                if (found) move(found,s);
              }}>
              <h2 className="sample-label"><i/>{s}<span>{subset.length}</span></h2>
              {subset.map(card)}
            </section>;
          })}
        </div>
      </>}
  </div>;
}

type EditorProps = {
  item:Application|null;
  today:string;
  save:(a:Application)=>void;
  remove:(id:string)=>void;
  close:()=>void;
  documents:(id:string)=>void;
};
export function Editor({item,today,save,remove,close,documents}:EditorProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy,setBusy] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const [error,setError] = useState('');
  const [dirty,setDirty] = useState(false);
  useEffect(() => {ref.current?.showModal();},[]);
  const path = '/applications'+(item ? '/'+item.id : '');
  async function submit(form?: HTMLFormElement) {
    setError('');
    setBusy(true);
    try {
      if (form) {
        const data = Object.fromEntries(new FormData(form));
        if (data.stage === 'Applied' && !data.applied && !item?.applied) data.applied = today;
        save(await api<Application>(path,item ? 'PATCH' : 'POST',data));
      } else if (item) {
        await api(path,'DELETE');
        remove(item.id);
      }
      close();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  function field(key:keyof Application, title:string, max=200, required=false, type='text') {
    return <label>{title}<input type={type} name={key} maxLength={max} required={required} defaultValue={String(item?.[key] || '')}/></label>;
  }
  function select(key:'stage'|'pay'|'workMode'|'sponsorship', title:string, choices:string[]) {
    return <label>{title}<select name={key} defaultValue={item?.[key] || choices[0]}>{choices.map(s => <option key={s}>{s}</option>)}</select></label>;
  }
  function leave() { if (!dirty || window.confirm('Discard your changes?')) close(); }
  return <dialog ref={ref} className="editor" aria-labelledby="editor-heading" onCancel={e => {e.preventDefault();if (!busy) leave();}}>
    <div className="apart">
      <h2 id="editor-heading">{item ? 'Edit application' : 'Add application'}</h2>
      <button className="quiet" disabled={busy} aria-label="Close" onClick={leave}><X size={20}/></button>
    </div>
    <form className="stack" onChange={() => {setDirty(true);setConfirm(false);}} onSubmit={e => {e.preventDefault();void submit(e.currentTarget);}}>
      <div className="grid2">
        {field('company','Company',200,true)}{field('role','Role',200,true)}
        {select('stage','Stage',stages)}{field('location','Location')}
        {field('applied','Application date',10,false,'date')}{field('followUp','Next follow-up',10,false,'date')}
        {field('reply','First reply',10,false,'date')}{field('interview','Interview date',10,false,'date')}
      </div>
      <small>Applied uses today’s date if you have no date recorded. Set an interview reminder by choosing Interview and a date.</small>
      {field('contact','Recruiter or contact details',400)}
      <label>Notes<textarea name="notes" rows={3} defaultValue={item?.notes} maxLength={10000}/></label>
      <details>
        <summary>Listing, requirements and compensation</summary>
        <div className="stack">
          {field('url','Original listing (HTTPS)',2048,false,'url')}
          {item?.url && <a className="row" href={item.url} target="_blank" rel="noopener noreferrer">Open saved listing <ExternalLink size={16}/></a>}
          <div className="grid2">
            {select('workMode','Work arrangement',['Any','On-site','Hybrid','Remote'])}
            {select('pay','Compensation',['Unknown','Paid','Unpaid'])}
            {select('sponsorship','Sponsorship',['Unknown','Yes','No'])}
          </div>
          <label>Job description<textarea name="description" rows={5} defaultValue={item?.description} maxLength={30000}/></label>
        </div>
      </details>
      {error && <p role="alert" className="message error">{error}</p>}
      {confirm ? <div className="message error stack"><strong>Delete this application and all saved drafts?</strong><div className="row">
        <button type="button" className="btn danger" disabled={busy} onClick={() => submit()}>Delete permanently</button>
        <button type="button" className="btn" onClick={() => setConfirm(false)}>Keep</button>
      </div></div> :
        <div className="apart">
          <div className="row">{item && <>
            <button type="button" className="quiet danger" disabled={busy} onClick={() => setConfirm(true)}><Trash2 size={16}/>Delete</button>
            <button type="button" className="quiet" disabled={busy || dirty} onClick={() => documents(item.id)}>Documents</button>
          </>}</div>
          <button className="btn primary" disabled={busy}>{busy ? 'Saving…' : item ? 'Save changes' : 'Save application'}</button>
        </div>}
    </form>
  </dialog>;
}
