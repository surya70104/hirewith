import { useEffect, useState } from 'react';
import { api } from '../../api.js';

// A message marked "not sent" can be sent from the recruiter's own app.
function sendLink(m) {
  if (m.status !== 'dry-run' || !m.to) return null;
  if (m.channel === 'email') return { href: `mailto:${encodeURIComponent(m.to)}?subject=${encodeURIComponent(m.subject || '')}&body=${encodeURIComponent(m.body)}`, label: 'Send by email' };
  let d = m.to.replace(/\D/g, '');
  if (d.length === 10) d = '91' + d;
  return { href: `https://wa.me/${d}?text=${encodeURIComponent(m.body)}`, label: 'Send on WhatsApp' };
}

export default function Messages({ people }) {
  const [list, setList] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('GET', '/outbox').then(setList).catch((e) => setError(e.message)); }, []);
  if (!list) return <p className="err">{error}</p>;
  const names = Object.fromEntries(people.map((c) => [c.id, c.name]));
  const mine = list.filter((m) => names[m.candidateId]);
  if (!mine.length) return <div className="card blank"><h3>No messages yet.</h3></div>;
  return (
    <>
      <div className="note">Messages marked <b>&nbsp;not sent&nbsp;</b> were only recorded, because email and WhatsApp are not connected yet. Use the buttons to send them yourself.</div>
      <div className="card table-card">
        <div className="scroll-x">
          <table className="tbl applicants">
            <thead><tr><th>When</th><th>To</th><th>Channel</th><th>Message</th><th>Status</th></tr></thead>
            <tbody>
              {mine.map((m) => {
                const link = sendLink(m);
                return (
                  <tr key={m.id}>
                    <td className="hint">{new Date(m.ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</td>
                    <td>{names[m.candidateId]}</td>
                    <td>{m.channel}</td>
                    <td><details><summary>{m.subject}</summary><pre className="intro">{m.body}</pre></details></td>
                    <td>
                      {m.status === 'dry-run' ? 'not sent' : m.status}
                      {link && <div><a className="btn" href={link.href} target="_blank" rel="noopener noreferrer">{link.label}</a></div>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
