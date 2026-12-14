import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Icon } from '../../ui.jsx';
import { waNum } from './common.jsx';

// A message marked "not sent" can be sent from the recruiter's own app.
function Action({ m }) {
  if (m.status !== 'dry-run') return '—';
  if (m.channel === 'whatsapp' && waNum(m.to)) return <a className="btn" href={`https://wa.me/${waNum(m.to)}?text=${encodeURIComponent(m.body)}`} target="_blank" rel="noopener noreferrer">Send on WhatsApp</a>;
  if (m.channel === 'email' && m.to) return <a className="btn" href={`mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.subject || '')}&body=${encodeURIComponent(m.body)}`}>Send by email</a>;
  return '—';
}
const status = (m) => (m.status === 'dry-run' ? <span className="pill v-maybe">not sent</span> : <span className={'pill ' + (/^sent/.test(m.status) ? 'v-fit' : '')}>{m.status}</span>);

export default function Messages({ people }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('GET', '/outbox').then(setList).catch((e) => setError(e.message)); }, []);
  if (!list) return <p className="err">{error}</p>;
  const names = Object.fromEntries(people.map((c) => [c.id, c.name]));
  const mine = list.filter((m) => m.candidateId in names);
  return (
    <>
      {mine.some((m) => m.status === 'dry-run') && <div className="note"><Icon name="info" /><span>Messages marked <b>not sent</b> were only recorded, because WhatsApp and email are not connected to Hirewith. Use the buttons to send them from your own WhatsApp or email.</span></div>}
      <div className="card table-card">
        <div className="scroll-x">
          <table className="tbl applicants" style={{ borderTop: 0 }}>
            <thead><tr><th>When</th><th>Candidate</th><th>Channel</th><th>Status</th><th>Message</th><th>Action</th></tr></thead>
            <tbody>
              {mine.map((m) => (
                <tr key={m.id} style={{ cursor: 'default' }}>
                  <td>{new Date(m.ts).toLocaleString()}</td>
                  <td><b>{names[m.candidateId]}</b><div className="hint">{m.to}</div></td>
                  <td><span className={'pill ' + (m.channel === 'whatsapp' ? 'ch-wa' : '')}>{m.channel === 'whatsapp' ? 'WhatsApp' : m.channel === 'email' ? 'Email' : m.channel}</span></td>
                  <td>{status(m)}</td>
                  <td style={{ minWidth: 260 }}>{m.body}</td>
                  <td><Action m={m} /></td>
                </tr>
              ))}
              {!mine.length && <tr><td colSpan={6}>No messages yet</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
