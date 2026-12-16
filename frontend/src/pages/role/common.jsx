// What the candidate list, the pipeline and the review screen share. Carried over from the old app.
import { api } from '../../api.js';

export const FILTERS = [['all', 'All'], ['applied', 'Applications'], ['fit', 'Verified fit'], ['maybe', 'Maybe'], ['sourced', 'Sourced'], ['approval', 'Need approval'],
  ['liacc', 'LinkedIn: to greet'], ['liinv', 'LinkedIn: invited'], ['notfit', 'Not a fit']];
export const SORTS = [['score', 'Best score'], ['newest', 'Newest'], ['stage', 'Furthest stage'], ['name', 'Name']];
const VERDICT = { fit: ['verified fit', 'v-fit'], maybe: ['maybe', 'v-maybe'], 'not-fit': ['not a fit', 'v-no'] };
const LI_TXT = { invited: 'LinkedIn: invited', accepted: 'LinkedIn: accepted, greet', greeted: 'LinkedIn: greeted', replied: 'LinkedIn: replied', declined: 'LinkedIn: not interested', withdrawn: 'LinkedIn: withdrawn' };

export const isApp = (c) => !c.sourced;
export const stageName = (journey, id) => journey.find((s) => s.id === id)?.name || id;
export const ago = (t) => { const d = Math.floor((Date.now() - new Date(t)) / 864e5); return d < 1 ? 'today' : d + 'd'; };
export const fmtPhone = (p) => { const m = /^\+91(\d{5})(\d{5})$/.exec(String(p || '').replace(/\s/g, '')); return m ? `+91 ${m[1]} ${m[2]}` : String(p || ''); };
export const waNum = (p) => { let d = String(p || '').replace(/\D/g, '').replace(/^0+/, ''); if (d.length === 10) d = '91' + d; return d.length >= 11 ? d : ''; };
export const openTab = (url) => window.open(url, '_blank', 'noopener');
export const copy = (text) => navigator.clipboard.writeText(text).catch(() => window.alert('Could not copy.'));

export const startView = (people) => ({ filter: people.some(isApp) ? 'applied' : 'all', q: '', sort: 'score', hideNotFit: true, kw: [] });

const haystack = (c) => [c.name, c.headline, c.title, c.location, c.verdictNote, (c.skills || []).join(' '), (c.keywords || []).join(' '), c.text, c.resumeText].join(' ').toLowerCase();

export function visible(people, view, journey) {
  const q = view.q.toLowerCase();
  const rank = (c) => journey.findIndex((s) => s.id === c.stageId);
  const by = { score: (a, b) => b.score - a.score, newest: (a, b) => new Date(b.createdAt) - new Date(a.createdAt), name: (a, b) => a.name.localeCompare(b.name), stage: (a, b) => rank(b) - rank(a) };
  const test = {
    applied: isApp, sourced: (c) => !isApp(c), fit: (c) => c.verdict === 'fit', maybe: (c) => c.verdict === 'maybe', notfit: (c) => c.verdict === 'not-fit',
    approval: (c) => c.sourced && !c.outreachOk, liacc: (c) => c.li?.state === 'accepted', liinv: (c) => c.li?.state === 'invited', assignment: (c) => !!c.assignment?.answers,
  }[view.filter];
  return people.filter((c) => {
    if (view.hideNotFit && c.verdict === 'not-fit' && view.filter !== 'notfit') return false;
    if (test && !test(c)) return false;
    if (view.kw.length && !view.kw.every((k) => (c.keywords || []).some((x) => x.toLowerCase() === k))) return false;
    return !q || q.split(/\s+/).every((w) => haystack(c).includes(w));
  }).sort(by[view.sort] || by.score);
}

export function savedKeywords(people) {
  const all = {};
  people.forEach((c) => (c.keywords || []).forEach((k) => { const l = k.toLowerCase(); all[l] = all[l] || { k, n: 0 }; all[l].n += 1; }));
  return Object.entries(all).sort((a, b) => b[1].n - a[1].n);
}

// where the search matched, when it is only inside the resume
export function ResumeHit({ c, q: query }) {
  const q = query.trim().toLowerCase();
  if (!q || !c.resumeText || [c.name, c.headline, c.title, c.location].join(' ').toLowerCase().includes(q)) return null;
  const t = c.resumeText;
  const i = t.toLowerCase().indexOf(q);
  if (i < 0) return null;
  const a = Math.max(0, i - 40);
  const b = Math.min(t.length, i + q.length + 40);
  return <div className="match">in resume: {a ? '…' : ''}{t.slice(a, i)}<mark>{t.slice(i, i + q.length)}</mark>{t.slice(i + q.length, b)}{b < t.length ? '…' : ''}</div>;
}

export const SrcPill = ({ c }) => (isApp(c) ? <span className="pill src-app">applied</span> : <span className="pill">sourced</span>);
export const DupePill = ({ c }) => (c.dupes?.length ? (
  <span className="pill v-maybe" title={c.dupes.map((d) => `${d.name}: ${d.role} (${d.stage}), same ${d.by.join(' and ')}`).join('\n')}>
    also applied ×{c.dupes.length}
  </span>
) : null);
export const VPill = ({ c }) => (VERDICT[c.verdict] ? <span className={'pill ' + VERDICT[c.verdict][1]}>{VERDICT[c.verdict][0]}</span> : null);
export function LiPill({ c }) {
  const l = c.li || {};
  if (!c.liProfile || !l.state || l.state === 'none') return null;
  const t = l[l.state + 'At'];
  return <span className={'pill li-' + l.state} title={t ? new Date(t).toLocaleString() : ''}>{LI_TXT[l.state]}{l.state === 'invited' && t ? ' ' + ago(t) : ''}</span>;
}
export const TalkPill = ({ c }) => (c.brief ? <span className="pill v-fit">brief</span> : c.talk?.submittedAt ? <span className="pill story">story in</span> : null);
export const ProfileLink = ({ c }) => (/^https?:\/\//.test(c.profileUrl || '') ? <a href={c.profileUrl} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()}>profile ↗</a> : null);

// One click: open the recruiter's own WhatsApp (or email) with this applicant's intro filled in, then record it.
export async function sendIntro(c, channel, roleTitle, reload) {
  if (!c.intro) return;
  if (c.introSentAt && !window.confirm(`Intro already sent to ${c.name} on ${new Date(c.introSentAt).toLocaleDateString()}. Send again?`)) return;
  if (channel === 'whatsapp') openTab(`https://wa.me/${c.waNumber}?text=${encodeURIComponent(c.intro)}`);
  else window.open(`mailto:${encodeURIComponent(c.email)}?subject=${encodeURIComponent(roleTitle)}&body=${encodeURIComponent(c.intro)}`, '_blank');
  try { await api('POST', `/candidates/${c.id}/intro`, { channel }); await reload(); } catch (e) { window.alert(e.message); }
}

export function IntroButton({ c, roleTitle, reload, className = '' }) {
  if (!c.intro) return c.sourced && !c.outreachOk ? <span className="hint">approve first</span> : null;
  const channel = c.waNumber ? 'whatsapp' : c.email ? 'email' : '';
  if (!channel) return <span className="hint">no phone or email</span>;
  const title = c.introSentAt ? `Intro sent ${new Date(c.introSentAt).toLocaleString()}. Click to send again.` : `Open your own ${channel === 'whatsapp' ? 'WhatsApp' : 'email'} with the intro filled in`;
  return (
    <button className={`n ${c.introSentAt ? '' : 'p'} ${className}`} title={title} onClick={(e) => { e.stopPropagation(); sendIntro(c, channel, roleTitle, reload); }}>
      {c.introSentAt ? '✓ Intro sent' : channel === 'whatsapp' ? 'WhatsApp intro' : 'Email intro'}
    </button>
  );
}
