import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { jdPayload } from '../lib/jd.js';
import { PageHeader } from '../ui.jsx';
import { SECTIONS } from './fields.js';

// New role when there is no id, otherwise the role's requirements.
export default function RoleForm({ id, go, changed, embedded = false }) {
  const [values, setValues] = useState(id ? null : {});
  const [status, setStatus] = useState('open');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [filled, setFilled] = useState([]); // fields the uploaded document filled
  const [note, setNote] = useState('');

  useEffect(() => {
    if (!id) return;
    api('GET', '/roles/' + id)
      .then(({ role }) => { setValues({ ...role.form, title: role.title }); setTitle(role.title); setStatus(role.status); })
      .catch((e) => setError(e.message));
  }, [id]);

  const run = async (action) => {
    setError(''); setSaving(true);
    try { await action(); await changed(); go('roles'); } catch (e) { setError(e.message); setSaving(false); }
  };
  const save = () => {
    const { title: name = '', ...form } = values;
    return run(() => api(id ? 'PUT' : 'POST', id ? '/roles/' + id : '/roles', { title: name, form }));
  };
  const toggle = () => run(() => api('PUT', '/roles/' + id, { status: status === 'open' ? 'closed' : 'open' }));
  const remove = () => window.confirm('Delete this role and its candidates? This cannot be undone.') && run(() => api('DELETE', '/roles/' + id));

  // "Upload": the chosen job description fills the form; nothing is saved until the manager creates the role
  const upload = async (event) => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    setNote('Reading…');
    try {
      const reply = await api('POST', '/roles/from-jd', await jdPayload(file));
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
              const props = { id: 'f_' + name, value: values[name] || '', onChange: (e) => setValues((old) => ({ ...old, [name]: e.target.value })), className: filled.includes(name) ? 'was-filled' : undefined };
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
        <p className="err" role="alert">{error}</p>
        {id && <button className="d" onClick={remove} disabled={saving}>Delete role</button>}
        {id && <button onClick={toggle} disabled={saving}>{status === 'open' ? 'Close role' : 'Reopen role'}</button>}
        <button onClick={() => go('roles')}>Cancel</button>
        <button className="p" onClick={save} disabled={saving}>{id ? 'Save changes' : 'Create role'}</button>
      </div>
    </>
  );
}
