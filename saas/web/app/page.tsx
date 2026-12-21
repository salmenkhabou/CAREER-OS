'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Bell, BriefcaseBusiness, Compass, FileText, LayoutDashboard, LogOut, Menu, Plus, Settings, UserRound, X } from 'lucide-react';
import { api, ApiError } from './api';
import { Landing, Logo, type AuthView } from './landing';
import { DiscoverPanel, DocumentsPanel, ProfilePanel, SettingsPanel } from './panels';
import { Board, Editor, Overview, reminders, todayFor } from './tracker';
import type { Application, Me, PanelProps } from './types';

function Auth({ initial, note, close, complete }: {
  initial: AuthView; note: string; close: () => void; complete: (me: Me, newUser: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<AuthView | 'reset'>(initial);
  const [error, setError] = useState(note);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [google, setGoogle] = useState(false);
  const [email, setEmail] = useState('');
  const [config, setConfig] = useState<{enabled:boolean;verification:boolean;recovery:boolean}>();
  const signup = view === 'register';
  const reset = view === 'reset';
  const showCode = reset || (signup && config?.verification);
  useEffect(() => {
    ref.current?.showModal();
    api<{enabled:boolean}>('/auth/google').then(r => setGoogle(r.enabled)).catch(() => {});
    api<NonNullable<typeof config>>('/auth/email').then(setConfig).catch(() => setConfig({enabled:false,verification:false,recovery:false}));
  }, []);
  function switchTo(next: typeof view) {
    setView(next); setError(''); setNotice('');
  }
  async function submit(action: 'code' | 'google' | HTMLFormElement) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (action === 'google') {
        const { url } = await api<{url:string}>('/auth/google', 'POST');
        window.location.assign(url);
        return;
      }
      if (action === 'code') {
        const input = ref.current?.querySelector<HTMLInputElement>('input[name=email]');
        if (!input?.reportValidity()) return;
        await api(reset ? '/auth/forgot' : '/auth/email/code', 'POST', {email});
        setNotice('If this address is eligible, your code will arrive by email. It expires in 15 minutes.');
        return;
      }
      const fields = Object.fromEntries(new FormData(action));
      if (reset) {
        await api('/auth/reset', 'POST', fields);
        switchTo('login');
        setNotice('Password reset. Sign in with your new password.');
        return;
      }
      const me = await api<Me>(signup ? '/auth/register' : '/auth/login', 'POST', fields);
      complete(me, signup);
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  }
  return <dialog ref={ref} className="auth" aria-labelledby="auth-title" onCancel={e => { if (busy) e.preventDefault(); else close(); }}>
    <div className="apart"><Logo/><button className="quiet" aria-label="Close" disabled={busy} onClick={close}><X size={20}/></button></div>
    <h2 id="auth-title">{signup ? 'Create your account' : reset ? 'Reset your password' : 'Welcome back'}</h2>
    <form className="stack" key={view} onSubmit={e => {e.preventDefault(); void submit(e.currentTarget);}}>
      {google && !reset && <button className="btn" type="button" disabled={busy} onClick={() => submit('google')}>Continue with Google</button>}
      {signup && !config?.enabled ? <p className="muted">{config ? 'Email registration is currently unavailable.' : 'Checking signup options…'}</p> : <>
        {signup && <label>Name<input name="name" autoComplete="name" required maxLength={100} /></label>}
        <label>Email<input name="email" type="email" autoComplete="email" required maxLength={254} value={email} onChange={e => setEmail(e.target.value)}/></label>
        {showCode && <>
          <button type="button" className="btn" disabled={busy} onClick={() => submit('code')}>Send email code</button>
          <label>8-digit code<input name="code" autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{8}" required maxLength={8}/></label>
        </>}
        {notice && <div role="status" className="message">{notice}</div>}
        <label>{reset ? 'New password' : 'Password'}<input name="password" type="password" autoComplete={signup || reset ? 'new-password' : 'current-password'} required minLength={signup || reset ? 12 : 1} maxLength={128}/>
          {(signup || reset) && <small>Use at least 12 characters.</small>}
        </label>
        {view === 'login' && config?.recovery && <button type="button" className="quiet" disabled={busy} onClick={() => switchTo('reset')}>Forgot password?</button>}
        <button className="btn primary large" disabled={busy}>{busy ? 'Please wait…' : signup ? 'Create account' : reset ? 'Reset password' : 'Sign in'}<ArrowRight size={18}/></button>
      </>}
      {error && <div role="alert" className="message error">{error}</div>}
    </form>
    <button className="quiet switch-auth" disabled={busy} onClick={() => switchTo(view === 'login' ? 'register' : 'login')}>
      {signup ? 'Already have an account? Sign in' : reset ? 'Back to sign in' : 'New here? Create an account'}
    </button>
  </dialog>;
}

const navigation = {
  Overview: LayoutDashboard, Applications: BriefcaseBusiness, Discover: Compass,
  Documents: FileText, Profile: UserRound, Settings,
};
type Tab = keyof typeof navigation;

function Workspace({ user, newUser, signOut }: { user: Me; newUser: boolean; signOut: () => void }) {
  const [me, setMe] = useState(user);
  const [apps, setApps] = useState<Application[]>([]);
  const [onboarding, setOnboarding] = useState(newUser);
  const [tab, setTab] = useState<Tab>(() => {
    const params = new URLSearchParams(location.search);
    if (params.has('integration') || params.has('billing')) return 'Settings';
    return newUser ? 'Profile' : 'Overview';
  });
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState('');
  const [menu, setMenu] = useState(false);
  const [editor, setEditor] = useState<Application | 'new' | null>(null);
  const [selectedId, setSelectedId] = useState<string>();
  const [error, setError] = useState('');
  const [today, setToday] = useState(() => todayFor(me.profile.timezone));
  const [generation, reload] = useState(0);
  useEffect(() => {
    const update = () => setToday(todayFor(me.profile.timezone));
    update();
    const id = setInterval(update, 60000);
    return () => clearInterval(id);
  }, [me.profile.timezone]);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setFailure('');
    api<Application[]>('/applications')
      .then(items => { if (current) setApps(items); })
      .catch(e => { if (current) setFailure(e.message); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, [generation]);
  function go(next: string, appId?: string) {
    if (!Object.hasOwn(navigation,next)) return;
    setTab(next as Tab);
    setMenu(false);
    setOnboarding(false);
    setSelectedId(appId);
    window.scrollTo(0, 0);
  }
  function update(app: Application) {
    setApps(items => [app, ...items.filter(a => a.id !== app.id)]);
  }
  async function logout() {
    try { await api('/auth/logout', 'POST'); signOut(); }
    catch (e) { setError((e as Error).message); }
  }
  const panel: PanelProps = {
    me, apps, onMe: value => {setMe(value); if (onboarding) go('Overview');},
    onApp: update, onLogout: signOut, onboarding, go, selectedId,
  };
  const shared = { apps, today, edit: setEditor, go, update };
  const due = reminders(apps).filter(item => item.date <= today).length;
  const name = me.profile.name || me.email;
  const initials = name.trim().split(/\s+/).slice(0,2).map(s => s[0]).join('').toUpperCase();
  return <div className="shell">
    <aside className={menu ? 'sidebar expanded' : 'sidebar'}>
      <div className="apart">
        <button className="quiet" onClick={() => go('Overview')}><Logo/></button>
        <button className="quiet menu-toggle" aria-label="Navigation" aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X/> : <Menu/>}</button>
      </div>
      <nav aria-label="Workspace">{Object.entries(navigation).map(([label,Icon]) =>
        <button key={label} aria-current={label === tab ? 'page' : undefined} onClick={() => go(label)}><Icon size={19}/>{label}</button>
      )}</nav>
      <div className="identity">
        <button className="quiet account" onClick={() => go('Profile')}><span className="avatar">{initials}</span><span>{name}<small>{me.plan} plan</small></span></button>
        <button className="quiet" aria-label="Sign out" title="Sign out" onClick={logout}><LogOut size={18}/></button>
      </div>
    </aside>
    <main className="workspace">
      <header className="workspace-top apart">
        <div>
          <div className="date-label">{new Date(today + 'T12:00:00').toLocaleDateString('en-GB',{weekday:'long', day:'numeric', month:'long'})}</div>
          <h1>{onboarding ? 'Build your profile' : tab === 'Overview' ? 'Welcome, ' + name.split(' ')[0] : tab}</h1>
        </div>
        {onboarding ? <button className="btn" onClick={() => go('Overview')}>Skip for now</button> :
          <div className="row">
            <button type="button" className="btn alerts" aria-label={due + ' reminders due. Open reminders'} onClick={() => {
              go('Overview');
              requestAnimationFrame(() => document.getElementById('reminders')?.scrollIntoView());
            }}><Bell size={18}/>{due > 0 && <span>{due}</span>}</button>
            {(tab === 'Applications' || tab === 'Overview') && <button className="btn primary" disabled={loading || !!failure} onClick={() => setEditor('new')}><Plus size={18}/>Add application</button>}
          </div>}
      </header>
      {error && <div className="message error apart" role="alert">{error}<button className="quiet" onClick={() => setError('')}>Dismiss</button></div>}
      {loading ? <p role="status">Loading your workspace…</p> : failure ? <div role="alert" className="message error apart">{failure}<button className="btn" onClick={() => reload(generation+1)}>Retry</button></div> :
        <>
          {tab === 'Overview' && <Overview {...shared}/>}
          {tab === 'Applications' && <Board {...shared}/>}
          {tab === 'Discover' && <DiscoverPanel {...panel}/>}
          {tab === 'Profile' && <ProfilePanel {...panel}/>}
          {tab === 'Documents' && <DocumentsPanel {...panel}/>}
          {tab === 'Settings' && <SettingsPanel {...panel}/>}
        </>}
    </main>
    {editor && <Editor item={editor === 'new' ? null : editor} today={today} close={() => setEditor(null)} save={update}
      remove={id => setApps(items => items.filter(a => a.id !== id))} documents={id => {setEditor(null);go('Documents', id);}}/>}
  </div>;
}

export default function Page() {
  const [session, setSession] = useState<{me:Me;newUser:boolean}>();
  const [auth, setAuth] = useState<AuthView>();
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(location.search);
    const callback = params.get('auth');
    if (callback === 'signed') {
      history.replaceState(null, '', location.pathname);
      try { localStorage.setItem('career-session', String(Date.now())); } catch { /* Storage is optional. */ }
    } else if (callback) {
      setAuth('login');
      setError(callback === 'existing' ? 'Use the sign-in method you registered with.' : 'Google sign-in failed. Try again or use your password.');
      history.replaceState(null, '', location.pathname);
    }
    api<Me>('/me').then(me => {
      if (active) setSession(old => old ?? {me, newUser:false});
    }).catch(e => {
      if (active && (!(e instanceof ApiError) || e.status !== 401)) setOffline(true);
    });
    function ended() {
      if (!active) return;
      setSession(undefined);
      setAuth('login');
      setError('Your session ended. Please sign in again.');
    }
    function changed(e: StorageEvent) { if (e.key === 'career-session') location.reload(); }
    function restored(e: PageTransitionEvent) { if (e.persisted) location.reload(); }
    window.addEventListener('storage', changed);
    window.addEventListener('pageshow', restored);
    window.addEventListener('session-ended', ended);
    return () => {
      active = false;
      window.removeEventListener('session-ended', ended);
      window.removeEventListener('storage', changed);
      window.removeEventListener('pageshow', restored);
    };
  }, []);
  function changed() {
    try { localStorage.setItem('career-session', String(Date.now())); } catch { /* Storage is optional. */ }
    history.replaceState(null, '', location.pathname);
    setOffline(false);
    setAuth(undefined);
    setError('');
  }
  if (session) return <Workspace user={session.me} newUser={session.newUser} signOut={() => {changed(); setSession(undefined);}}/>;
  return <>
    {offline && <div className="message error apart" role="alert">Cannot reach your workspace.<button className="btn" onClick={() => location.reload()}>Retry</button></div>}
    <Landing enter={view => {setError('');setAuth(view);}}/>
    {auth && <Auth initial={auth} note={error} close={() => setAuth(undefined)} complete={(me, newUser) => {changed();setSession({me, newUser});}}/>}
  </>;
}
