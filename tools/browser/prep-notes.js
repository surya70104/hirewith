// Paste into the console on https://hirewith.whhoohh.com while signed in as the client company.
// Builds one Google Calendar "eventedit" URL per candidate interview: a PRIVATE prep note 10 minutes before
// the interview, no guests (ADR-0007). Open each URL in a tab signed in to the interview calendar and Save.
// Usage: await prepNotes(['c_xxx', 'c_yyy'])  → [{name, url}]
window.prepNotes = async (ids, extra = {}) => {
  const roles = await (await fetch('/api/roles')).json();
  const list = Array.isArray(roles) ? roles : roles.roles;
  const all = {};
  for (const r of list) {
    const d = await (await fetch('/api/roles/' + r.id)).json();
    for (const c of d.candidates || []) if (ids.includes(c.id)) all[c.id] = { ...c, roleTitle: r.title };
  }
  const Q = {
    ux: 'Ask: 1) Design an order ticket: market vs limit vs SL-M, show margin needed and F&O expiry. 2) What does an option chain show, what are Greeks? 3) NISM VIII/Series I passed? If not, clear in 60 days? 4) Contract first, in office? Expected CTC?',
    content: 'Ask: 1) Walk through 2 published pieces: research, sources, edits, results. 2) Explain delta and theta to a beginner in 3 lines. 3) NISM VIII/Series I passed? 4) Contract first, in office? Expected CTC? Next: 30-min writing task.',
    desk: 'Ask: 1) Pre-trade RMS checks before an order goes out. 2) Square-off timings, MTM loss handling, freak trade. 3) NISM VIII passed? 4) Contract first, in office? Expected CTC?',
  };
  const fmt = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ist = (d) => new Date(d.getTime() + 5.5 * 3600e3).toISOString().slice(11, 16);
  const reasons = (c) => (typeof c.reasons === 'string' ? c.reasons : (c.reasons || []).join('; '));
  return ids.filter((id) => all[id]).map((id) => {
    const c = all[id];
    const iv = (c.interviews || []).slice(-1)[0];
    if (!iv) return { name: c.name, url: null, note: 'no interview recorded' };
    const at = new Date(iv.at), st = new Date(at - 10 * 60e3), r = reasons(c);
    const k = /design|ui/i.test(c.roleTitle) ? 'ux' : /content|writer/i.test(c.roleTitle) ? 'content' : 'desk';
    const det = 'PRIVATE interviewer notes (candidate is not invited to this event)\n'
      + `Interview: ${at.toISOString().slice(0, 10)} ${ist(at)} IST, ${iv.mode} ${iv.link || ''}\nRole: ${c.roleTitle}\n`
      + `Resume (log in to Hirewith): ${location.origin}/api/candidates/${id}/resume\n\n`
      + `${c.name}: ${c.title || ''}, ${c.location || ''}, ${c.years || '?'}y, notice ${c.notice || '?'}. Score ${c.score}.\n`
      + `${/missing requirement: NISM/.test(r) ? 'NO NISM on file' : 'NISM on file'}; ${(r.match(/knowledge[^;]*/) || [''])[0]}\n`
      + `${extra[id] || ''}\nSummary: ${(c.text || '').slice(0, 200)}\n\n${Q[k]}`;
    return { name: c.name, url: 'https://calendar.google.com/calendar/u/0/r/eventedit?text='
      + encodeURIComponent('Prep (private): ' + c.name + ' at ' + ist(at)) + '&dates=' + fmt(st) + '/' + fmt(at)
      + '&details=' + encodeURIComponent(det) + '&ctz=Asia/Kolkata' };
  });
};
