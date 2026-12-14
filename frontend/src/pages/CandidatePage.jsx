import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { resumeFields } from '../lib/upload.js';
import PublicPage from '../PublicPage.jsx';

const saved = (key) => { try { return JSON.parse(localStorage[key] || '[]'); } catch { return []; } };

// Answers typed here are kept on this device until they are sent.
function useDraft(key) {
  const [values, setValues] = useState(() => saved(key));
  const set = (i, value) => setValues((old) => {
    const next = [...old];
    next[i] = value;
    try { localStorage[key] = JSON.stringify(next); } catch { /* private browsing */ }
    return next;
  });
  return [values, set];
}

export default function CandidatePage({ token }) {
  const [page, setPage] = useState(undefined);
  const [answers, setAnswer] = useDraft('know-' + token);
  const [story, setStory] = useDraft('talk-' + token);
  const [file, setFile] = useState(null);
  const [link, setLink] = useState('');
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState('');
  const [deleted, setDeleted] = useState(false);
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
    if (file && file.size > 5 * 1024 * 1024) throw new Error('Resume must be smaller than 5 MB.');
    await api('POST', url + '/resume', await resumeFields(file, link.trim()));
  });
  const send = () => run('answers', async () => {
    const all = page.knowledge.map((_, i) => answers[i] || '');
    const missing = all.findIndex((a) => a.trim().length < 2);
    if (missing >= 0) throw new Error('Please answer question ' + (missing + 1) + '.');
    await api('POST', url + '/knowledge', { answers: all });
    localStorage.removeItem('know-' + token);
  });
  const tell = () => run('story', async () => {
    await api('POST', url + '/talk', { answers: page.talk.questions.map((_, i) => story[i] || '') });
    localStorage.removeItem('talk-' + token);
  });
  const submit = () => run('task', () => api('POST', url, { answers: task }));
  const ask = () => run('question', async () => {
    if (question.trim().length < 5) throw new Error('Please write your question.');
    await api('POST', url + '/question', { q: question.trim() });
    setQuestion('');
  });
  const withdraw = async () => {
    if (!window.confirm('Withdraw your application and erase your data?')) return;
    await api('DELETE', url);
    setDeleted(true);
  };

  if (deleted) return <PublicPage privacy={false}><p>Your data has been deleted.</p></PublicPage>;
  if (page === undefined) return <PublicPage privacy={false}>Loading…</PublicPage>;
  if (page === null) return <PublicPage privacy={false}>Link not found.</PublicPage>;
  const talk = page.talk || { questions: [] };
  const count = (i) => (story[i] || '').trim().length;
  return (
    <PublicPage privacy={false}>
      <h2>{page.role} at {page.company}</h2>
      <p className="m">Hi {page.name}. Current stage: <b>{page.stage}</b></p>
      {talk.questions.length > 0 && !talk.done && (
        <section className="talk">
          <h3>Tell us who you are, beyond the resume</h3>
          <p>Our hiring team reads every answer. Resumes show titles; we want to know how you work. Real examples help most: what you did, what changed, what you learned. Freshers: college projects, internships, competitions and side projects count just as much.</p>
          <p className="m">About 10 minutes · {talk.questions.filter((q) => q.required).length} short questions</p>
          {talk.questions.map((q, i) => (
            <div key={q.q}>
              <label htmlFor={'t' + i}>{i + 1}. {q.q}{!q.required && <span className="m"> (optional)</span>}</label>
              <textarea id={'t' + i} rows={4} value={story[i] || ''} onChange={(e) => setStory(i, e.target.value)} />
              <div className="m cnt">{count(i) ? (count(i) < 40 ? `${count(i)} characters · a few more sentences please` : '✓ Saved on this device') : ''}</div>
            </div>
          ))}
          <button className="p" onClick={tell} disabled={busy === 'story'}>{busy === 'story' ? 'Sending…' : 'Share with the hiring team'}</button>
          <p className="err" role="alert">{errors.story}</p>
        </section>
      )}
      {talk.done && <section className="talk done"><h3>Thank you for sharing your story</h3><p>Our hiring team is reading your answers. We will get back to you here and by email.</p></section>}
      {page.interviews?.length > 0 && (
        <section className="talk done">
          <h3>Your interview</h3>
          {page.interviews.map((iv, i) => (
            <p key={i}><b>{iv.when}</b> · {iv.mode === 'online' ? (iv.link ? <>online · <a href={iv.link} target="_blank" rel="noopener noreferrer">Join the call</a></> : 'online, link coming soon') : 'in person in Hyderabad (address shared separately)'}</p>
          ))}
          <p className="m">Need another time? Reply to our WhatsApp or email.</p>
        </section>
      )}
      {!page.hasResume && <section className="talk"><h3>Step 1: upload your resume</h3><p>We cannot review your application without it. Scroll to <a href="#cv">Resume</a> below: attach a file or paste a link. It takes a minute.</p></section>}
      {page.knowledge.length > 0 && (
        <section className="talk">
          <h3>{page.hasResume ? 'Step 1' : 'Step 2'}: a few questions from the hiring team</h3>
          <p>We care most about real knowledge and drive, so please answer in your own words. Certifications are a plus, never a must. About 10 minutes.</p>
          {page.knowledge.map((q, i) => (
            <div key={q}>
              <label htmlFor={'k' + i}>{i + 1}. {q}</label>
              <textarea id={'k' + i} rows={3} value={answers[i] || ''} onChange={(e) => setAnswer(i, e.target.value)} />
            </div>
          ))}
          <button className="p" onClick={send} disabled={busy === 'answers'}>{busy === 'answers' ? 'Sending…' : 'Send my answers'}</button>
          <p className="err" role="alert">{errors.answers}</p>
        </section>
      )}
      {page.knowledgeDone && <section className="talk done"><h3>Thank you for your answers</h3><p>The hiring team has them.</p></section>}
      {page.jd && (
        <details className="faq" open={!page.hasResume}>
          <summary>The job: {page.role} (read before you continue)</summary>
          <pre>{page.jd}</pre>
          <p><a href={page.jobUrl} target="_blank" rel="noopener noreferrer">Open the full job page</a></p>
        </details>
      )}
      {page.assignment && !page.assignment.submitted && (
        <section>
          <h3>Assignment</h3>
          <p className="m">Please submit within {page.assignment.dueDays} days.</p>
          {page.assignment.questions.map((q) => (
            <div key={q.id}>
              <label htmlFor={q.id}><b>{q.q}</b></label>
              <textarea id={q.id} rows={5} value={task[q.id] || ''} onChange={(e) => setTask((old) => ({ ...old, [q.id]: e.target.value }))} />
            </div>
          ))}
          <button className="p" onClick={submit} disabled={busy === 'task'}>Submit assignment</button>
          <p className="err" role="alert">{errors.task}</p>
        </section>
      )}
      {page.assignment?.submitted && <p>Your assignment was submitted. Thank you.</p>}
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
      <p className="m">Ask anything: the work, the team, pay, the process. Answers to everyone's questions appear here for all applicants.</p>
      {page.mine.map((q, i) => <div key={i} className="qa"><b>You asked:</b> {q.q}<br />{q.a || <span className="m">Waiting for an answer.</span>}</div>)}
      <section>
        <textarea aria-label="Your question" rows={3} placeholder="Your question" value={question} onChange={(e) => setQuestion(e.target.value)} />
        <button onClick={ask} disabled={busy === 'question'}>Ask</button>
        <p className="err" role="alert">{errors.question}</p>
      </section>
      {page.faq.length > 0 && <h4>Answered ({page.faq.length})</h4>}
      {page.faq.map((q) => <div key={q.q} className="qa"><b>{q.q}</b><br />{q.a}</div>)}
      <p style={{ marginTop: 30 }}><button className="d" onClick={withdraw}>Withdraw and delete my data</button></p>
    </PublicPage>
  );
}
