import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageHeader } from '../ui.jsx';
import { SECTIONS } from './fields.js';

// New role when there is no id, otherwise the role's requirements.
export default function RoleForm({ id, go, changed, embedded = false }) {
  const [values, setValues] = useState(id ? null : {});
  const [status, setStatus] = useState('open');
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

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

  if (!values) return <p className="err">{error}</p>;
  return (
    <>
      {!embedded && <PageHeader crumbs={<><span>Roles</span><span>/</span><b>{id ? title : 'New role'}</b></>} title={id ? title : 'New role: hiring manager form'} />}
      {SECTIONS.map(([heading, hint, fields]) => (
        <section key={heading} className="card sect">
          <h2>{heading}</h2>
          <p className="hint">{hint}</p>
          <div className="fields">
            {fields.map(([name, label, help, kind, span, rows = 3]) => {
              const props = { id: 'f_' + name, value: values[name] || '', onChange: (e) => setValues((old) => ({ ...old, [name]: e.target.value })) };
              return (
                <div key={name} className={'f' + span}>
                  <label htmlFor={'f_' + name}>{label}</label>
                  {kind === 't' ? <textarea rows={rows} {...props} /> : <input {...props} />}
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
