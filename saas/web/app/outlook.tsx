'use client';

import { useEffect, useRef, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { api } from './api';
import type { Stage } from './types';

type Proposal = {applicationId: string; stage: Stage; date: string; reason: string};

export function Outlook({enabled, review}: {enabled?: boolean; review: (items: Proposal[]) => void}) {
  const started = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (started.current) return;
    const result = new URLSearchParams(location.search).get('integration');
    if (result !== 'outlook' && result !== 'outlook-failed') return;
    started.current = true;
    history.replaceState(null, '', location.pathname);
    if (result === 'outlook-failed') {
      setMessage('Outlook check could not finish. Choose your account and try again.');
      return;
    }
    setBusy(true);
    api<{suggestions: Proposal[]}>('/outlook/results', 'POST').then(({suggestions}) => {
      review(suggestions);
      setMessage(suggestions.length ? 'Review these suggestions before changing your board.' : 'No new Outlook status changes found.');
    }).catch(err => setMessage(err.message)).finally(() => setBusy(false));
  }, [review]);

  async function check() {
    setBusy(true);
    setMessage('');
    try {
      const {url} = await api<{url: string}>('/outlook/check', 'POST');
      if (new URL(url).origin !== 'https://login.microsoftonline.com') throw new Error('Unexpected sign-in address.');
      location.assign(url);
    } catch (error) {
      setMessage((error as Error).message);
      setBusy(false);
    }
  }

  return <div className="stack">
    <h3>Outlook updates</h3>
    {enabled ? <>
      <p className="muted">Choose a Microsoft account for a one-time check of the latest 20 inbox senders, subjects and dates. Message bodies stay in Outlook. You approve each change.</p>
      <div className="row"><button className="btn" onClick={check} disabled={busy}>
        {busy ? 'Checking…' : 'Check Outlook'} <ExternalLink size={16}/>
      </button></div>
    </> : enabled === false && <p className="cp-note">Outlook checks are unavailable on this installation.</p>}
    {message && <p className="message" role="status">{message}</p>}
  </div>;
}
