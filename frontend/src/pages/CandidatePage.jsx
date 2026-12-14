import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { resumeFields } from '../lib/upload.js';
import PublicPage from '../PublicPage.jsx';

export default function CandidatePage({ token }) {
  const [page, setPage] = useState(undefined);
  const [answers, setAnswers] = useState([]);
  const [file, setFile] = useState(null);
  const [link, setLink] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState('');
  const [deleted, setDeleted] = useState(false);
  const url = '/public/cand/' + token;

  const load = useCallback(() => api('GET', url).then(setPage).catch(() => setPage(null)), [url]);
  useEffect(() => { load(); }, [load]);

  const run = async (kind, action) => {
    setErrors({}); setBusy(kind);
    try { await action(); await load(); } catch (e) { setErrors({ [kind]: e.message }); }
    setBusy('');
  };
  const upload = () => run('resume', async () => {
    if (!file && !/^https:\/\//.test(link.trim())) throw new Error('Choose a file or paste a https:// link.');
    await api('POST', url + '/resume', await resumeFields(file, link.trim()));
  });
  const send = () => run('answers', async () => {
    const all = page.knowledge.map((_, i) => answers[i] || '');
    const missing = all.findIndex((a) => a.trim().length < 2);
    if (missing >= 0) throw new Error('Please answer question ' + (missing + 1) + '.');
    await api('POST', url + '/knowledge', { answers: all });
  });
  const withdraw = async () => {
    if (!window.confirm('Withdraw your application and erase your data?')) return;
    await api('DELETE', url);
    setDeleted(true);
  };

  if (deleted) return <PublicPage><p>Your data has been deleted.</p></PublicPage>;
  if (page === undefined) return <PublicPage>Loading…</PublicPage>;
  if (page === null) return <PublicPage>Link not found.</PublicPage>;
  return (
    <PublicPage>
      <h2>{page.role} at {page.company}</h2>
      <p className="m">Hi {page.name}. Current stage: <b>{page.stage}</b></p>
      {page.knowledge.length > 0 && (
        <section className="talk">
          <h3>A few questions from the hiring team</h3>
          <p>We care most about real knowledge and drive, so please answer in your own words.</p>
          {page.knowledge.map((q, i) => (
            <div key={q}>
              <label htmlFor={'k' + i}>{i + 1}. {q}</label>
              <textarea id={'k' + i} rows={3} value={answers[i] || ''} onChange={(e) => { const next = [...answers]; next[i] = e.target.value; setAnswers(next); }} />
            </div>
          ))}
          <button className="p" onClick={send} disabled={busy === 'answers'}>Send my answers</button>
          <p className="err" role="alert">{errors.answers}</p>
        </section>
      )}
      {page.knowledgeDone && <section className="talk done"><h3>Thank you for your answers</h3><p>The hiring team has them.</p></section>}
      {page.jd && (
        <details className="faq" open={!page.hasResume}>
          <summary>The job: {page.role}</summary>
          <pre>{page.jd}</pre>
          <p><a href={page.jobUrl} target="_blank" rel="noopener noreferrer">Open the full job page</a></p>
        </details>
      )}
      <h3>Resume</h3>
      <p>{page.hasResume ? `Received${page.resumeName ? ': ' + page.resumeName : ''}. You can replace it below.` : 'Please upload your resume so the team can review your application.'}</p>
      <section>
        <label htmlFor="cv">Resume file (PDF, DOC or DOCX, up to 5 MB)</label>
        <input id="cv" type="file" accept=".pdf,.doc,.docx" onChange={(e) => setFile(e.target.files[0] || null)} />
        <label htmlFor="cvl">Or a link to it</label>
        <input id="cvl" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} />
        <button className="p" onClick={upload} disabled={busy === 'resume'}>{busy === 'resume' ? 'Uploading…' : 'Upload resume'}</button>
        <p className="err" role="alert">{errors.resume}</p>
      </section>
      <p style={{ marginTop: 30 }}><button className="d" onClick={withdraw}>Withdraw and delete my data</button></p>
    </PublicPage>
  );
}
