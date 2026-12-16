// The review screen: applicant list | resume tabs (side by side to compare) | details.
import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import CandidatePanel from './CandidatePanel.jsx';
import { DupePill, FILTERS, IntroButton, LiPill, ResumeHit, SORTS, TalkPill, savedKeywords, stageName, visible } from './common.jsx';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function Resume({ c, stage, shared, active, focus, q, keyword, askForResume }) {
  const box = useRef(null);
  const viewer = useRef(null);
  const save = useRef(keyword);
  save.current = keyword;
  const has = !!(c.resume && window.ResumeViewer);
  useEffect(() => {
    if (!has) return undefined;
    viewer.current = window.ResumeViewer.mount(box.current, c, { esc, saveKeyword: (w) => save.current(c.id, w) });
    return () => { viewer.current.destroy(); viewer.current = null; };
    // one viewer for each candidate, kept while it stays on screen
  }, [c.id, has]);
  useEffect(() => { viewer.current?.setKeywords(c.keywords || []); }, [c.keywords]);
  useEffect(() => { viewer.current?.find(q); }, [q]);
  return (
    <section className={'wcol ' + (active && shared ? 'on' : '')} onMouseDown={focus}>
      {shared && <div className="wc-h"><b>{c.name}</b><span className="sc">{c.score}</span><span className="pill">{stage}</span></div>}
      {has ? <div className="rv" ref={box} /> : (
        <div className="rv">
          <div className="ws-empty">
            <div>
              <h3>{c.name}</h3>
              {c.resumeUrl
                ? <><p>The resume is a link.</p><a className="btn p" href={c.resumeUrl} target="_blank" rel="noopener noreferrer">Open resume ↗</a></>
                : <><p className="hint">No resume yet.</p><button className="p n" onClick={askForResume}>Ask for resume</button></>}
              {c.text && <div className="rv-doc">{c.text}</div>}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export default function Review({ role, people, me, desk, view, setView, reload, start, close }) {
  const [ws, setWs] = useState(() => ({
    tabs: start ? [start] : [], active: start || null, mru: start ? [start] : [], split: false,
    rail: window.innerWidth >= 760, info: window.innerWidth >= 1100, before: null,
  }));
  const [selected, setSelected] = useState([]);
  const [ask, setAsk] = useState('');
  const by = (id) => people.find((c) => c.id === id);
  const list = visible(people, view, role.journey);
  const set = (fields) => setView((v) => ({ ...v, ...fields }));

  const tabs = ws.tabs.filter(by);
  const mru = ws.mru.filter(by);
  const active = by(ws.active) ? ws.active : mru[0] || tabs[0] || null;
  const split = ws.split && tabs.length > 1;
  const shown = split ? mru.filter((id) => tabs.includes(id)).slice(0, 3).sort((a, b) => tabs.indexOf(a) - tabs.indexOf(b)) : [active].filter(Boolean);

  const focus = (s, id) => ({ ...s, active: id, mru: [id, ...s.mru.filter((x) => x !== id && s.tabs.includes(x))] });
  const open = (id) => setWs((s) => {
    let next = s.tabs;
    if (!next.includes(id)) {
      next = [...next, id];
      if (next.length > 8) { const drop = next.find((t) => t !== id && !s.mru.slice(0, 3).includes(t)); next = next.filter((t) => t !== drop); }
    }
    return focus({ ...s, tabs: next }, id);
  });
  const closeTab = (id) => setWs((s) => {
    const next = s.tabs.filter((t) => t !== id);
    const recent = s.mru.filter((t) => t !== id);
    return { ...s, tabs: next, mru: recent, active: s.active === id ? recent[0] || next[0] || null : s.active };
  });
  // Compare gives the resumes the room: the details panel tucks away and comes back when Compare ends
  const compare = (on) => setWs((s) => (on === s.split ? s : on ? { ...s, split: true, before: s.info, info: false } : { ...s, split: false, info: s.before ?? s.info, before: null }));

  const removeSelected = async () => {
    const names = selected.map((id) => by(id)?.name).filter(Boolean);
    const shownNames = names.slice(0, 5).join(', ') + (names.length > 5 ? ` and ${names.length - 5} more` : '');
    if (!window.confirm(`Delete ${names.length} candidate${names.length === 1 ? '' : 's'} (${shownNames}) with their messages and interviews? This cannot be undone.`)) return;
    try {
      const gone = (await api('POST', '/candidates/delete', { ids: selected })).deleted;
      gone.forEach(closeTab);
      setSelected([]);
      await reload();
    } catch (e) { window.alert(e.message); }
  };

  const keyword = async (id, add, remove) => {
    const reply = await api('POST', `/candidates/${id}/keywords`, { add, remove });
    await reload();
    return reply.keywords;
  };

  useEffect(() => {
    document.body.classList.add('ws-on');
    return () => document.body.classList.remove('ws-on');
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
      if (e.key === 'Escape') { if (typing) document.activeElement.blur(); else close(); return; }
      if (typing) return;
      if (['ArrowDown', 'ArrowUp', 'j', 'k'].includes(e.key)) {
        const ids = list.map((c) => c.id);
        const next = ids[ids.indexOf(active) + (e.key === 'ArrowDown' || e.key === 'j' ? 1 : -1)];
        if (next) { e.preventDefault(); open(next); document.querySelector(`.ws-rail [data-c="${next}"]`)?.scrollIntoView({ block: 'nearest' }); }
      }
      if (e.key === 'x' && active) closeTab(active);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  const current = by(active);
  const classes = [ws.rail ? '' : 'no-rail', ws.info && active ? '' : 'no-info', split ? 'split' : ''].join(' ');
  return (
    <div id="ws" className={classes}>
      <header className="ws-top">
        <button className="n" title="Back to the list (Esc)" onClick={close}>← {role.title}</button>
        <span className="hint">{list.length} of {people.length} applicants</span>
        <span className="sp" />
        <div className="seg">
          <button className={'n ' + (ws.rail ? 'on' : '')} title="Applicant list" onClick={() => setWs({ ...ws, rail: !ws.rail })}>☰ Applicants</button>
          <button className={'n ' + (split ? 'on' : '')} disabled={tabs.length < 2} title={tabs.length < 2 ? 'Open two or more resumes to compare them' : 'Show 2–3 open resumes side by side'} onClick={() => compare(!split)}>⧉ Compare</button>
          <button className={'n ' + (ws.info ? 'on' : '')} title="Details panel" onClick={() => setWs({ ...ws, info: !ws.info })}>ⓘ Details</button>
        </div>
      </header>
      <aside className="ws-rail">
        <div className="wr-head">
          <input placeholder="Search names, skills, resumes" value={view.q} onChange={(e) => set({ q: e.target.value })} />
          <div className="row">
            <select aria-label="Filter" value={view.filter} onChange={(e) => set({ filter: e.target.value, hideNotFit: e.target.value !== 'notfit' })}>{FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <select aria-label="Sort" value={view.sort} onChange={(e) => set({ sort: e.target.value })}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </div>
          {savedKeywords(people).length > 0 && (
            <div className="kwbar">{savedKeywords(people).map(([l, o]) => <button key={l} className={'chip ' + (view.kw.includes(l) ? 'on' : '')} onClick={() => set({ kw: view.kw.includes(l) ? view.kw.filter((x) => x !== l) : [...view.kw, l] })}>{o.k} <small>{o.n}</small></button>)}</div>
          )}
        </div>
        <div className="wr-list">
          {list.map((c) => (
            <div key={c.id} data-c={c.id} className={`wr ${c.id === active ? 'on' : ''} ${tabs.includes(c.id) ? 'open' : ''} ${c.verdict === 'not-fit' ? 'dim' : ''}`} onClick={() => open(c.id)}>
              <input type="checkbox" title="Select to compare" aria-label={`Select ${c.name} to compare`} checked={selected.includes(c.id)} onClick={(e) => e.stopPropagation()}
                onChange={(e) => setSelected((s) => (e.target.checked ? [...s.filter((x) => x !== c.id), c.id].slice(-3) : s.filter((x) => x !== c.id)))} />
              <div className="wr-b">
                <div className="wr-t"><b>{c.name}</b><span className="sc">{c.score}</span></div>
                <div className="hint clamp1">{c.headline || c.title}{c.location && ' · ' + c.location}</div>
                <div className="wr-m">
                  <span className="pill">{stageName(role.journey, c.stageId)}</span><DupePill c={c} /><TalkPill c={c} /><LiPill c={c} />
                  {c.resume ? <span className="pill v-fit">CV</span> : c.resumeUrl ? <span className="pill">CV link</span> : <span className="pill">no CV</span>}
                  {(c.keywords || []).slice(0, 3).map((k) => <span key={k} className="chip kwc">{k}</span>)}
                  <IntroButton c={c} roleTitle={role.title} reload={reload} className="wr-intro" />
                </div>
                <ResumeHit c={c} q={view.q} />
              </div>
            </div>
          ))}
          {!list.length && <p className="hint" style={{ padding: 14 }}>No applicants match.</p>}
        </div>
        <div className={'wr-foot ' + (selected.length ? '' : 'hide')}>
          <span>{selected.length} selected</span>
          <button className="p n" disabled={selected.length < 2} onClick={() => {
            setWs((s) => ({ ...s, tabs: [...s.tabs, ...selected.filter((id) => !s.tabs.includes(id))], mru: [...selected, ...s.mru.filter((x) => !selected.includes(x))], active: selected[0], split: true, before: s.split ? s.before : s.info, info: false }));
            setSelected([]);
          }}>Compare side by side</button>
          <button className="d n" onClick={removeSelected}>Delete</button>
          <button className="n" onClick={() => setSelected([])}>Clear</button>
        </div>
      </aside>
      <main className="ws-main">
        <nav className="ws-tabs">
          {tabs.map((id) => {
            const c = by(id);
            return (
              <div key={id} className={`wt ${id === active ? 'on' : ''} ${shown.includes(id) ? 'vis' : ''}`} title={c.name} onClick={() => setWs((s) => focus(s, id))}>
                <span className="clamp1">{c.name}</span><small>{c.score}</small>
                <button className="wtx" title="Close tab (x)" onClick={(e) => { e.stopPropagation(); closeTab(id); }}>×</button>
              </div>
            );
          })}
          {!tabs.length && <span className="hint" style={{ padding: '10px 4px' }}>Click an applicant on the left to open their resume here. Tick two or three to compare.</span>}
        </nav>
        <div className="ws-cols" style={{ gridTemplateColumns: `repeat(${Math.max(1, shown.length)},minmax(0,1fr))` }}>
          {shown.map((id) => (
            <Resume key={id} c={by(id)} stage={stageName(role.journey, by(id).stageId)} shared={shown.length > 1} active={id === active} q={view.q} keyword={keyword}
              focus={() => { if (active !== id) setWs((s) => focus(s, id)); }} askForResume={() => { setWs((s) => ({ ...focus(s, id), info: true })); setAsk(id); }} />
          ))}
          {!shown.length && (
            <div className="ws-empty"><div><h3>Review applicants</h3><p className="hint">Click a name on the left to open the resume. Open several to get tabs; tick two or three and press <b>Compare side by side</b>.<br />Select text in a resume to save it as a keyword. ↑ ↓ move through the list, Esc goes back.</p></div></div>
          )}
        </div>
      </main>
      <aside className="ws-info">
        {current && <CandidatePanel key={current.id + (ask === current.id ? ':ask' : '')} c={current} role={role} me={me} desk={desk} reload={reload} keyword={keyword} closeTab={closeTab} ask={ask === current.id} />}
      </aside>
    </div>
  );
}
