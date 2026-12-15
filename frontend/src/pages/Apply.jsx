import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { questionsIn, resumeFields } from '../lib/upload.js';
import PublicPage from '../PublicPage.jsx';

const CODES = [['+91', 'India'], ['+971', 'UAE'], ['+966', 'Saudi Arabia'], ['+974', 'Qatar'], ['+965', 'Kuwait'], ['+968', 'Oman'],
  ['+973', 'Bahrain'], ['+977', 'Nepal'], ['+880', 'Bangladesh'], ['+94', 'Sri Lanka'], ['+65', 'Singapore'], ['+60', 'Malaysia'],
  ['+44', 'UK'], ['+1', 'USA / Canada'], ['+61', 'Australia'], ['+49', 'Germany']];

function fullPhone(code, typed) {
  const p = typed.trim();
  if (!p || p.startsWith('+')) return p;
  return code + ' ' + p.replace(/^0+/, '').replace(new RegExp('^' + code.slice(1) + '(?=\\d{10}$)'), '');
}

export default function Apply({ slug, preview }) {
  const [loaded, setRole] = useState(undefined);
  const role = preview || loaded;
  const [form, setForm] = useState({ name: '', email: '', code: '+91', phone: '', link: '', title: '', notice: 'Immediate (0 days)', years: '', location: '', skills: '', about: '', consent: false });
  const [answers, setAnswers] = useState([]);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => { if (slug) api('GET', '/public/role/' + slug).then(setRole).catch(() => setRole(null)); }, [slug]);

  if (role === undefined) return <PublicPage>Loading…</PublicPage>;
  if (role === null) return <PublicPage>This role is not open.</PublicPage>;
  const questions = questionsIn(role.screeningQuestion);
  const bind = (name) => ({ id: name, value: form[name], onChange: (e) => setForm((f) => ({ ...f, [name]: e.target.value })) });

  const submit = async (e) => {
    e.preventDefault();
    if (preview) return undefined;
    setError('');
    const link = form.link.trim();
    if (!form.name.trim()) return setError('Please enter your full name.');
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return setError('Please enter a valid email address.');
    if (!form.consent) return setError('Please tick the consent box so the employer can contact you.');
    if (!file && !/^https:\/\//.test(link)) return setError('Please attach your resume, or paste a https:// link to it.');
    const missing = questions.findIndex((_, i) => (answers[i] || '').trim().length < 2);
    if (missing >= 0) return setError('Please answer: ' + questions[missing]);
    if (file && file.size > 5 * 1024 * 1024) return setError('Resume must be smaller than 5 MB.');
    if (file && !/\.(pdf|docx?)$/i.test(file.name)) return setError('Resume must be a PDF, DOC or DOCX file.');
    setSending(true);
    try {
      const reply = await api('POST', '/public/apply/' + slug, {
        ...(await resumeFields(file, link)),
        name: form.name, email: form.email, phone: fullPhone(form.code, form.phone), title: form.title, notice: form.notice,
        years: form.years, location: form.location, skills: form.skills, about: form.about, consent: form.consent,
        screening: questions.map((_, i) => answers[i] || ''), src: new URLSearchParams(window.location.search).get('src') || '',
      });
      setDone(reply);
    } catch (err) {
      setError(err instanceof TypeError ? 'Could not send your application (network problem). Please check your connection and try again.' : err.message);
      setSending(false);
    }
  };

  if (done) {
    return (
      <PublicPage>
        <h2>Thank you, {form.name.trim().split(' ')[0]}</h2>
        <p>Your application for <b>{role.title}</b> is in. A real person reads every application, and you will hear from us on WhatsApp or email.</p>
        {done.link && (
          <>
            <p><a className="btn p" href={done.link}>Open your application page</a></p>
            <p className="m">Next: a short conversation with our hiring team there (about 10 minutes), so we know you beyond your resume. You can also ask questions about the job and see your status.</p>
          </>
        )}
      </PublicPage>
    );
  }
  return (
    <PublicPage bare={!!preview}>
      <h2>{role.title}</h2>
      <p className="m">{role.company} · {role.location} {role.workMode}</p>
      <pre>{role.description}</pre>
      {role.faq?.length > 0 && (
        <details className="faq">
          <summary>Questions applicants asked ({role.faq.length})</summary>
          {role.faq.map((x) => <p key={x.q}><b>{x.q}</b><br />{x.a}</p>)}
        </details>
      )}
      <form onSubmit={submit} noValidate>
        <fieldset className="plain" disabled={!!preview}>
        <label htmlFor="name">Full name *</label><input autoComplete="name" {...bind('name')} />
        <label htmlFor="email">Email *</label><input type="email" autoComplete="email" {...bind('email')} />
        <label htmlFor="phone">WhatsApp / phone</label>
        <div className="phone">
          <select aria-label="Country code" {...bind('code')}>{CODES.map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}</select>
          <input type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" {...bind('phone')} />
        </div>
        <label htmlFor="cv">Resume (PDF, DOC or DOCX, up to 5 MB) *</label>
        <input id="cv" type="file" accept=".pdf,.doc,.docx" onChange={(e) => setFile(e.target.files[0] || null)} />
        <label htmlFor="link">No file handy? Link to your resume instead (Google Drive, Dropbox, portfolio)</label>
        <input placeholder="https://" {...bind('link')} />
        {questions.length > 0 && <h3>A few questions from the hiring team</h3>}
        {questions.map((q, i) => (
          <div key={q}>
            <label htmlFor={'sq' + i}>{q} *</label>
            <textarea id={'sq' + i} rows={3} value={answers[i] || ''} onChange={(e) => { const next = [...answers]; next[i] = e.target.value; setAnswers(next); }} />
          </div>
        ))}
        <label htmlFor="title">Current title</label><input {...bind('title')} />
        <label htmlFor="notice">Notice period</label>
        <select {...bind('notice')}>{['Immediate (0 days)', 'Up to 15 days', '30 days', '60+ days'].map((n) => <option key={n}>{n}</option>)}</select>
        <label htmlFor="years">Years of experience</label><input type="number" min="0" {...bind('years')} />
        <label htmlFor="location">Location</label><input {...bind('location')} />
        <label htmlFor="skills">Key skills (comma separated)</label><input {...bind('skills')} />
        <label htmlFor="about">Tell us about your relevant experience</label><textarea rows={6} {...bind('about')} />
        <label className="check">
          <input type="checkbox" checked={form.consent} onChange={(e) => setForm((f) => ({ ...f, consent: e.target.checked }))} />
          {' '}I agree to {role.company} contacting me by email and WhatsApp about this role and storing my details and resume for the hiring process. I can ask for deletion at any time.
        </label>
        <p className="err" role="alert">{error}</p>
        <button className="p wide" disabled={sending}>{sending ? 'Submitting…' : 'Submit application'}</button>
        </fieldset>
      </form>
    </PublicPage>
  );
}
