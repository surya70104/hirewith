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
  const [story, setStory] = useState([]);
  const [task, setTask] = useState({});
  const [question, setQuestion] = useState('');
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
  const tell = () => run('story', () => api('POST', url + '/talk', { answers: page.talk.questions.map((_, i) => story[i] || '') }));
  const submit = () => run('task', () => api('POST', url, { answers: task }));
  const ask = () => run('question', async () => { await api('POST', url + '/question', { q: question }); setQuestion(''); });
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
      {!page.talk.done && (
        <section className="talk">
          <h3>Tell us who you are, beyond the resume</h3>
          <p>Resumes show titles; we want to know how you work. Real examples help most. Freshers: college projects, internships and side projects count just as much.</p>
          {page.talk.questions.map((q, i) => (
            <div key={q.q}>
              <label htmlFor={'t' + i}>{i + 1}. {q.q}{!q.required && <span className="m"> (optional)</span>}</label>
              <textarea id={'t' + i} rows={4} value={story[i] || ''} onChange={(e) => { const next = [...story]; next[i] = e.target.value; setStory(next); }} />
            </div>
          ))}
          <button className="p" onClick={tell} disabled={busy === 'story'}>Share with the hiring team</button>
          <p className="err" role="alert">{errors.story}</p>
        </section>
      )}
      {page.talk.done && <section className="talk done"><h3>Thank you for sharing your story</h3><p>Our hiring team is reading your answers.</p></section>}
      {page.assignment && !page.assignment.submitted && (
        <section className="talk">
          <h3>Assignment</h3>
          <p className="m">Please submit within {page.assignment.dueDays} days.</p>
          {page.assignment.questions.map((q) => (
            <div key={q.id}>
              <label htmlFor={q.id}>{q.q}</label>
              <textarea id={q.id} rows={5} value={task[q.id] || ''} onChange={(e) => setTask((old) => ({ ...old, [q.id]: e.target.value }))} />
            </div>
          ))}
          <button className="p" onClick={submit} disabled={busy === 'task'}>Submit assignment</button>
          <p className="err" role="alert">{errors.task}</p>
        </section>
      )}
      {page.assignment?.submitted && <p>Your assignment was submitted. Thank you.</p>}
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
      <h3>Questions about this job</h3>
      <p className="m">Ask anything: the work, the team, the process.</p>
      {page.mine.map((q, i) => <div key={i} className="qa"><b>You asked:</b> {q.q}<br />{q.a || <span className="m">Waiting for an answer.</span>}</div>)}
      <section>
        <textarea aria-label="Your question" rows={3} placeholder="Your question" value={question} onChange={(e) => setQuestion(e.target.value)} />
        <button onClick={ask} disabled={busy === 'question'}>Ask</button>
        <p className="err" role="alert">{errors.question}</p>
      </section>
      {page.faq.length > 0 && <h3>Answered ({page.faq.length})</h3>}
      {page.faq.map((q) => <div key={q.q} className="qa"><b>{q.q}</b><br />{q.a}</div>)}
      <p style={{ marginTop: 30 }}><button className="d" onClick={withdraw}>Withdraw and delete my data</button></p>
    </PublicPage>
  );
}
