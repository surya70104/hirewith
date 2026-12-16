import { useState } from 'react';
import { api } from '../../api.js';
import { FILTERS, IntroButton, LiPill, ProfileLink, ResumeHit, SORTS, SrcPill, DupePill, TalkPill, VPill, savedKeywords, stageName, visible } from './common.jsx';

function InviteBox({ roleId, close, reload }) {
  const [preview, setPreview] = useState(null);
  const [message, setMessage] = useState({ text: '', ok: true });
  const [busy, setBusy] = useState(false);
  if (!preview) {
    api('POST', `/roles/${roleId}/invite-talk`, { preview: true }).then(setPreview).catch((e) => setMessage({ text: e.message, ok: false }));
    return <div className="card"><p className={message.ok ? 'hint' : 'err'}>{message.text || 'Loading…'}</p></div>;
  }
  const send = async () => {
    setBusy(true);
    setMessage({ text: `Sending… (about ${Math.ceil(preview.count * 0.6)} s)`, ok: true });
    try {
      const r = await api('POST', `/roles/${roleId}/invite-talk`, {});
      setMessage({ text: `Sent ${r.sent}${r.failed ? `, failed ${r.failed} (see Messages)` : ''}.`, ok: true });
      await reload();
    } catch (e) { setMessage({ text: e.message, ok: false }); setBusy(false); }
  };
  return (
    <div className="card">
      <h3>Invite applicants to the hiring-team conversation</h3>
      <p>{preview.count} applicant(s) haven't shared their story and haven't been invited: {preview.strong} get the "next step" email, {preview.count - preview.strong} (score under 40) get an honest, kind note that still invites them. Sent from your connected mailbox, one by one; each is logged in Messages.</p>
      {preview.samples.map((x) => (
        <details key={x.name}><summary>Example for {x.name} (score {x.score}): {x.subject}</summary><pre className="intro">{x.body}</pre></details>
      ))}
      <div className="row"><button className="n" onClick={close}>Cancel</button><button className="p n" disabled={busy || !preview.count} onClick={send}>Send {preview.count} email(s)</button></div>
      <p className={message.ok ? 'ok' : 'err'} role="status">{message.text}</p>
    </div>
  );
}

export default function Candidates({ role, people, view, setView, reload, review }) {
  const [inviting, setInviting] = useState(false);
  const [indexing, setIndexing] = useState('');
  const [exported, setExported] = useState({});
  const sheets = async () => {
    setExported({ busy: true });
    try {
      const r = await api('POST', `/roles/${role.id}/export/sheets`, {});
      setExported({ url: r.url });
      window.open(r.url, '_blank', 'noopener');
      await reload();
    } catch (e) { setExported({ error: e.message }); }
  };
  const shown = visible(people, view, role.journey);
  const keywords = savedKeywords(people);
  const unindexed = people.filter((c) => c.resume?.kind === 'pdf' && !c.resumeText);
  const set = (fields) => setView((v) => ({ ...v, ...fields }));
  const toggle = (k) => set({ kw: view.kw.includes(k) ? view.kw.filter((x) => x !== k) : [...view.kw, k] });
  const index = async () => {
    let n = 0;
    for (const c of unindexed) {
      n += 1;
      setIndexing(`Reading ${n} of ${unindexed.length}…`);
      try { await window.ResumeViewer.indexPdf(c.id); } catch { /* left unsearchable */ }
    }
    setIndexing('');
    await reload();
  };
  return (
    <>
      {inviting && <InviteBox roleId={role.id} close={() => setInviting(false)} reload={reload} />}
      <div className="card table-card">
        <div className="table-head">
          {(exported.url || exported.error) && <p className={exported.error ? 'err' : 'ok'} role="status">{exported.error || <>Exported to Google Sheets. <a href={exported.url} target="_blank" rel="noopener noreferrer">Open the sheet</a></>}</p>}
          <div className="toolbar">
            <input placeholder="Search name, skill, location or anything in resumes" value={view.q} onChange={(e) => set({ q: e.target.value })} />
            <span className="sp" />
            <button className="p" title="Applicant list, resume tabs and side-by-side compare" onClick={() => review((shown.find((c) => c.resume) || shown[0])?.id)}>Review resumes</button>
            <button title="Email applicants an invitation to the hiring-team conversation" onClick={() => setInviting(true)}>✉ Invite to conversation</button>
            <a className="btn" href={`/api/roles/${role.id}/export.csv`} title="Download every candidate of this role as a file you can open in Excel">⬇ Download CSV</a>
            <button disabled={!!exported.busy} title="Send every candidate of this role to a new Google Sheet in your Drive" onClick={sheets}>{exported.busy ? 'Exporting…' : 'Export to Google Sheets'}</button>
          </div>
          <div className="filters">
            <div className="chips">{FILTERS.map(([key, label]) => <button key={key} className={'chip ' + (view.filter === key ? 'on' : '')} onClick={() => set({ filter: key })}>{label}</button>)}</div>
            <select aria-label="Sort" value={view.sort} onChange={(e) => set({ sort: e.target.value })}>{SORTS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
          </div>
          {keywords.length > 0 && (
            <div className="kwbar">
              <span className="hint">Saved keywords:</span>
              {keywords.map(([l, o]) => <button key={l} className={'chip ' + (view.kw.includes(l) ? 'on' : '')} onClick={() => toggle(l)}>{o.k} <small>{o.n}</small></button>)}
              {view.kw.length > 0 && <button className="chip" onClick={() => set({ kw: [] })}>Clear</button>}
            </div>
          )}
          {unindexed.length > 0 && (
            <p className="hint">{unindexed.length} PDF resume{unindexed.length > 1 ? 's are' : ' is'} not searchable yet. <button onClick={index} disabled={!!indexing}>{indexing || 'Make them searchable'}</button></p>
          )}
        </div>
        {shown.length > 0 ? (
          <div className="scroll-x">
            <table className="tbl applicants">
              <thead><tr><th>Candidate</th><th>Score</th><th>Status</th><th>Stage</th><th>Notice</th><th>Intro</th><th /></tr></thead>
              <tbody>
                {shown.map((c) => (
                  <tr key={c.id} className={c.verdict === 'not-fit' ? 'dim' : ''} onClick={() => review(c.id)}>
                    <td>
                      <div className="who">
                        <span className="avatar">{(c.name || '?').trim().charAt(0)}</span>
                        <div>
                          <div className="nm">{c.name}</div>
                          <div className="hd clamp1">{[c.headline || c.title, c.location].filter(Boolean).join(' · ')}</div>
                          {c.keywords?.length > 0 && (
                            <div className="kw">{c.keywords.slice(0, 4).map((k) => <span key={k} className="chip kwc">{k}</span>)}{c.keywords.length > 4 && <span className="hint">+{c.keywords.length - 4}</span>}</div>
                          )}
                          <ResumeHit c={c} q={view.q} />
                        </div>
                      </div>
                    </td>
                    <td><div className="score">{c.score}<div className="scbar"><span style={{ width: Math.max(4, c.score) + '%' }} /></div></div></td>
                    <td><SrcPill c={c} /> <VPill c={c} /> <DupePill c={c} /> <LiPill c={c} /> <TalkPill c={c} />{c.sourced && !c.outreachOk && <> <span className="pill">needs approval</span></>}{c.outreachSent && <> <span className="pill contacted">contacted</span></>}{(c.resume || c.resumeUrl) && <> <span className="pill">CV</span></>}</td>
                    <td><span className="stage-dot">{stageName(role.journey, c.stageId)}</span>{c.assignment?.answers && <div className="hint">assignment in</div>}</td>
                    <td>{c.notice}</td>
                    <td><IntroButton c={c} roleTitle={role.title} reload={reload} /></td>
                    <td><ProfileLink c={c} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty">{view.filter === 'applied' ? <>No applications yet. Share the apply link above, or see <b>Post & Share</b>.</> : 'No candidates match.'}</div>
        )}
      </div>
      <p className="hint">{shown.length} shown of {people.length}. {view.hideNotFit && view.filter !== 'notfit' ? '"Not a fit" is hidden.' : ''}</p>
    </>
  );
}
