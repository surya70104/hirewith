import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { jdPayload } from '../lib/jd.js';
import { PageHeader } from '../ui.jsx';
import { SECTIONS } from './fields.js';
import RolePreview from './RolePreview.jsx';

// The unfinished new role is kept in this browser, one for each company.
const readDraft = (key) => { try { return JSON.parse(localStorage[key]) || {}; } catch { return {}; } };
const typed = (values) => Object.entries(values).some(([k, v]) => !['introDetails', 'introTemplate'].includes(k) && String(v).trim());

// New role when there is no id, otherwise the role's requirements.
export default function RoleForm({ id, go, changed, saved, company }) {
  const embedded = !!id;
  const draftKey = 'role-draft-' + (company?.id || '');
  const [draft] = useState(() => (id ? {} : readDraft(draftKey)));
  const [values, setValues] = useState(id ? null : draft.values || {});
  const [preview, setPreview] = useState(false);
  const [templates, setTemplates] = useState([]);
  const [template, setTemplate] = useState('');
  const touched = useRef(!!draft.touched); // once the manager edits the details to ask for, leave them alone
  const [status, setStatus] = useState('open');
  const [title, setTitle] = useState('');
  const [journey, setJourney] = useState(undefined);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [filled, setFilled] = useState([]); // fields the uploaded document filled
  const [note, setNote] = useState(draft.values ? 'Your unfinished draft is back. Use Clear to start again.' : '');

  // saved as you type
  useEffect(() => {
    if (id) return;
    try {
      if (typed(values)) localStorage[draftKey] = JSON.stringify({ values, touched: touched.current });
      else localStorage.removeItem(draftKey);
    } catch { /* private browsing: no draft */ }
  }, [id, draftKey, values]);
  const clear = () => {
    if (!window.confirm(id ? 'Clear every field? Nothing is saved until you press Save changes.' : 'Clear everything you entered?')) return;
    touched.current = false;
    setValues({}); setTemplate(''); setFilled([]); setError('');
    setNote(id ? 'Form cleared, nothing saved yet. Reload the page or switch tabs to get the saved details back.' : '');
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    if (!id) return;
    api('GET', '/roles/' + id)
      .then(({ role }) => { setValues({ ...role.form, title: role.title }); setTitle(role.title); setStatus(role.status); setJourney(role.journey); })
      .catch((e) => setError(e.message));
  }, [id]);

  useEffect(() => { if (!id) api('GET', '/role-templates').then(setTemplates).catch(() => {}); }, [id]);
  // a template fills the job description, must-haves, knowledge questions and answer rubric
  const useTemplate = async (value) => {
    setTemplate(value);
    if (!value) return;
    const t = await api('GET', '/role-templates/' + value);
    setValues((old) => ({ ...old, ...t.form, title: t.title }));
    touched.current = true;
  };
  const inputs = ['title', 'mustHave', 'niceToHave', 'locations', 'workMode', 'excludeTerms'].map((k) => values?.[k] || '').join('|');
  useEffect(() => {
    if (id || touched.current) return undefined;
    const timer = setTimeout(async () => {
      try {
        const reply = await api('POST', '/intro/suggest', { title: values.title || '', form: values });
        if (!touched.current) setValues((old) => ({ ...old, introDetails: reply.introDetails, introTemplate: old.introTemplate || reply.introTemplate }));
      } catch { /* the server fills them in when the role is created */ }
    }, 600);
    return () => clearTimeout(timer);
    // only the fields the suggestion is worked out from
  }, [inputs]);

  const run = async (action, after) => {
    setError(''); setSaving(true);
    try { const reply = await action(); await after(reply); } catch (e) { setError(e.message); setSaving(false); }
  };
  const save = () => {
    const { title: name = '', ...form } = values;
    // a cleared form must not be saved over the role by one stray click
    if (id && !name.trim()) return setError('Give the job a title before saving.');
    if (id) return run(() => api('PUT', '/roles/' + id, { title: name, form }), saved);
    return run(() => api('POST', '/roles', { title: name, form }), async (role) => { localStorage.removeItem(draftKey); await changed(); go('role', role.id, undefined, true); });
  };
  const toggle = () => run(() => api('PUT', '/roles/' + id, { status: status === 'open' ? 'closed' : 'open' }), saved);
  const remove = () => window.confirm('Delete this role and all its candidates?') && run(() => api('DELETE', '/roles/' + id), async () => { await changed(); go('roles', undefined, undefined, true); });

  // "Upload": the chosen job description fills the form; nothing is saved until the manager creates the role
  const upload = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setNote('Reading…');
    try {
      const reply = await api('POST', '/roles/from-jd', await jdPayload(file));
      if (reply.form.introDetails) touched.current = true;
      setValues((old) => ({ ...old, ...reply.form, ...(reply.title ? { title: reply.title } : {}) }));
      setFilled(reply.filled);
      setNote([reply.filled.length ? `Filled ${reply.filled.length} field${reply.filled.length > 1 ? 's' : ''} (outlined in blue). Check them before creating the role.` : 'Nothing could be filled.', ...reply.notes].join(' '));
    } catch (e) { setNote(e.message); }
  };
  const chooseOnMap = async () => {
    const picked = await window.MapPicker.open(values.officeLocation || '');
    if (picked) setValues((old) => ({ ...old, officeLocation: picked.value, locations: old.locations?.trim() ? old.locations : picked.city }));
  };

  if (!values) return <p className="err">{error}</p>;
  return (
    <>
      {!embedded && <PageHeader crumbs={<><span>Roles</span><span>/</span><b>{id ? title : 'New role'}</b></>} title={id ? title : 'New role: hiring manager form'} />}
      {!id && templates.length > 0 && (
        <div className="card">
          <label htmlFor="tpl">Start from a template</label>
          <select id="tpl" value={template} onChange={(e) => useTemplate(e.target.value)}>
            <option value="">Blank form</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
          <p className="hint">Fills the job description, must-haves, knowledge questions and answer rubric. Edit anything before creating the role.</p>
        </div>
      )}
      {SECTIONS.map(([heading, hint, fields], section) => (
        <section key={heading} className="card sect">
          <div className="row">
            <h2>{heading}</h2>
            {!id && section === 0 && (
              <>
                <label className="btn p" title="Upload a job description (PDF, Word, Excel, CSV or text, up to 5 MB) to fill the form">
                  Upload<input type="file" accept=".pdf,.docx,.xlsx,.csv,.txt" hidden onChange={upload} />
                </label>
                <details className="menu">
                  <summary className="btn">File format</summary>
                  <div>
                    {[['docx', 'Word (.docx)'], ['xlsx', 'Excel (.xlsx)'], ['pdf', 'PDF (.pdf)']].map(([ext, label]) => (
                      <a key={ext} href={'/templates/job-description-template.' + ext} download onClick={(e) => { e.target.closest('details').open = false; }}>{label}</a>
                    ))}
                  </div>
                </details>
              </>
            )}
          </div>
          <p className="hint">{hint}</p>
          {section === 0 && note && <p className="hint" role="status">{note}</p>}
          <div className="fields">
            {fields.map(([name, label, help, kind, span, rows = 3]) => {
              const props = { id: 'f_' + name, value: values[name] || '', onChange: (e) => { if (name === 'introDetails') touched.current = true; setValues((old) => ({ ...old, [name]: e.target.value })); }, className: filled.includes(name) ? 'was-filled' : undefined };
              return (
                <div key={name} className={'f' + span}>
                  <label htmlFor={'f_' + name}>{label}</label>
                  {name === 'officeLocation'
                    ? <div className="withbtn"><input {...props} /><button type="button" onClick={chooseOnMap}>Choose on map</button></div>
                    : kind === 't' ? <textarea rows={rows} {...props} /> : <input {...props} />}
                  {help && <span className="help">{help}</span>}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      <div className="sticky-bar">
        {id && <span className="hint grow">Saving re-scores every candidate.</span>}
        <p className="err" role="alert">{error}</p>
        {id && <button className="d" onClick={remove} disabled={saving}>Delete role</button>}
        {id && <button onClick={toggle} disabled={saving}>{status === 'open' ? 'Close role' : 'Reopen role'}</button>}
        {!id && <span className="hint grow">{typed(values) ? 'Draft saved in this browser.' : ''}</span>}
        <button onClick={clear} disabled={saving}>Clear</button>
        <button onClick={() => setPreview(true)}>Preview</button>
        {!id && <button onClick={() => go('roles')}>Cancel</button>}
        <button className="p" onClick={save} disabled={saving}>{id ? 'Save changes' : 'Create role'}</button>
      </div>
      {preview && <RolePreview values={values} companyName={company?.name || ''} journey={journey} close={() => setPreview(false)} />}
    </>
  );
}
