import { useState } from 'react';
import { ArrowRight, ArrowUpRight, CircleCheck, Earth, FileText, MapPin, RotateCcw, Sparkles } from 'lucide-react';

export function Logo() {
  return <span className="brand">
    <svg aria-hidden="true" width="36" height="36" viewBox="0 0 40 40">
      <rect x="1" y="1" width="38" height="38" rx="12" fill="currentColor" />
      <path d="M9 21 16 28 31 12M9 13l7 7 7-8" stroke="white" fill="none" strokeWidth="3.2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
    CareerOS
  </span>;
}

const samples = [
  ['Orbit', 'Data analyst', 'Berlin'],
  ['Olio', 'Brand designer', 'Milan'],
  ['Forma', 'Product designer', 'Paris'],
  ['Cirrus', 'DevOps intern', 'Madrid'],
  ['Layer', 'Software engineer', 'Vienna'],
] as const;
const initial = [0, 0, 1, 1, 2];
const names = ['Saved', 'Applied', 'Interview'];

function Demo() {
  const [positions, setPositions] = useState(initial);
  const [hint, setHint] = useState('Select a card to move it to the next stage.');
  function move(i: number) {
    const next = (positions[i] + 1) % names.length;
    setPositions(positions.map((p, index) => i === index ? next : p));
    setHint(samples[i][0] + ' moved to ' + names[next] + '.');
  }
  return <div className="demo-deck" id="demo">
    <div className="sample-board">
      <div className="sample-top">
        <span className="row"><i aria-hidden="true" /> Interactive demo</span>
        <button type="button" className="quiet" onClick={() => { setPositions(initial); setHint('Board reset. Try moving a card.'); }}><RotateCcw size={14} /> Reset</button>
      </div>
      <h2>Application board</h2>
      <div className="sample-columns">
        {names.map((stage, index) => <div key={stage} className={'sample-col stage-' + index}>
          <div className="sample-label"><i />{stage}<span>{positions.filter(p => p === index).length}</span></div>
          {samples.map(([company, title, city], i) => positions[i] === index &&
            <button type="button" key={company} className="sample-job" onClick={() => move(i)} aria-label={'Move ' + company + ' to ' + names[(index + 1) % names.length]}>
              <span className="sample-company"><b className={'co co-' + i}>{company[0]}</b>{company}</span>
              <strong>{title}</strong>
              <span className="sample-place"><MapPin size={13} />{city}<ArrowUpRight size={14} /></span>
            </button>
          )}
        </div>)}
      </div>
      <div className="sample-hint" aria-live="polite">{hint}</div>
    </div>
  </div>;
}

export type AuthView = 'login' | 'register';
export function Landing({ enter }: { enter: (view: AuthView) => void }) {
  return <main className="landing">
    <header className="home-header wide">
      <Logo />
      <nav aria-label="Home"><a href="#features">Features</a><a href="#faq">FAQ</a></nav>
      <div className="row">
        <button className="quiet" onClick={() => enter('login')}>Sign in</button>
        <button className="btn primary" onClick={() => enter('register')}>Get started <ArrowUpRight size={18}/></button>
      </div>
    </header>
    <div className="hero wide">
      <div className="pitch">
        <div className="eyebrow"><Earth size={16}/> For international students</div>
        <h1>Your internship<br/>search, <span>sorted.</span></h1>
        <p>Find roles that fit your plans, tailor your application and keep every follow-up in sight.</p>
        <div className="row">
          <button className="btn primary large" onClick={() => enter('register')}>Create free account <ArrowRight size={20}/></button>
        </div>
        <small>Start with a private workspace. No card required.</small>
      </div>
      <Demo />
    </div>
    <section className="wide features" id="features" aria-label="Features">
      <article><Sparkles/><h2>Know what fits</h2><p>Compare your skills and availability with each listing. See what still needs confirmation before you apply.</p></article>
      <article><FileText/><h2>Make it personal</h2><p>Turn your experience into a draft for a specific role, in English or French. Review and edit every word.</p></article>
      <article><CircleCheck/><h2>Stay on schedule</h2><p>Save opportunities, track conversations and see exactly which applications need a follow-up today.</p></article>
    </section>
    <section className="wide faq" id="faq">
      <h2>Questions</h2>
      <div>
        <details><summary>Can I use CareerOS without a university account?</summary><p>Yes. Use an enabled sign-in option. A private beta may require an invitation for your email address.</p></details>
        <details><summary>Does a match confirm work eligibility?</summary><p>A match compares your preferences with available listing information. Check work authorization, pay and dates with the employer before you commit.</p></details>
        <details><summary>What happens to my data?</summary>
          <p>We use your account, profile and saved applications to run your workspace. CV import extracts suggestions and discards the original file. You choose which suggestions to save. You can export your workspace or delete your account in Settings.</p>
          <p>When enabled, Resend delivers account codes. Google or Microsoft can check your inbox with your permission. The app reads sender, subject and date information for up to 20 messages. Disconnect Gmail in Settings to remove its saved access.</p>
          <p>AI drafts share selected profile and job details with OpenAI only when you choose AI generation. Stripe handles optional payments. These services may retain their own records.</p>
        </details>
        <details><summary>Does CareerOS send applications?</summary><p>You decide when and where to apply. Use the employer’s own application process, then update the status on your board.</p></details>
      </div>
    </section>
    <footer className="wide row"><Logo/><button className="quiet" onClick={() => enter('login')}>Sign in <ArrowRight size={16}/></button></footer>
  </main>;
}
