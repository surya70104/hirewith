// Classify a LinkedIn Connections.csv export into a hiring shortlist for the Levrox roles.
// Usage: node classify-connections.js <Connections.csv> <out.csv>
const fs = require('fs');
const [, , inFile, outFile] = process.argv;
let raw = fs.readFileSync(inFile, 'utf8').replace(/^﻿/, '');
// LinkedIn puts a few "Notes:" lines above the header.
const lines = raw.split(/\r?\n/);
const hi = lines.findIndex((l) => /^First Name,/i.test(l));
raw = lines.slice(hi).join('\n');

function parseCSV(s) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
const rows = parseCSV(raw);
const head = rows.shift().map((h) => h.trim());
const col = (r, n) => (r[head.indexOf(n)] || '').trim();

const brokers = /zerodha|upstox|groww|angel (one|broking)|dhan\b|fyers|5paisa|kotak sec|icici sec|icicidirect|hdfc sec|motilal|sharekhan|iifl|edelweiss|nuvama|paytm money|smallcase|choice (international|broking)|anand rathi|geojit|axis sec|sbi cap|sbicap sec|religare|nse\b|bse\b|mcx|cdsl|nsdl|finvasia|shoonya|dhani|indmoney|kuvera|sensibull|streak|tradingview|stockedge|tickertape|moneycontrol|economic times|et markets|livemint|business standard|bloombergquint|ndtv profit|cnbc/i;
const mkt = /broking|broker|securities|stock|nism|invest|wealth|fintech|amc|mutual fund|capital market|trading|equity|derivativ|cfa|frm|commodit|forex|portfolio|markets/i;
const senior = /\b(ceo|cto|coo|cfo|cmo|cpto|cxo|founder|co-founder|cofounder|director|head|vp|vice president|president|chief|partner|managing|avp|svp|evp|general manager|principal|professor|chairman|owner|proprietor|board|senior manager|chief manager)\b/i;
const notFit = /recruit|talent acq|\bhr\b|human resources|software|developer|engineer\b|data scien|doctor|lawyer|advocate|audit|\btax\b|accountant|teacher|student/i;

const out = [];
for (const r of rows) {
  const first = col(r, 'First Name'), last = col(r, 'Last Name');
  if (!first) continue;
  const pos = col(r, 'Position'), comp = col(r, 'Company'), url = col(r, 'URL'), on = col(r, 'Connected On');
  const text = `${pos} ${comp}`;
  if (senior.test(pos)) continue;
  let role = '', why = '';
  if (/\b(ui|ux)\b|ui\/ux|product designer|interaction designer|visual designer|design/i.test(pos) && !notFit.test(pos)) {
    role = 'UI/UX'; why = mkt.test(text) || brokers.test(comp) ? 'fintech designer' : 'designer';
  } else if (/content|writer|journalist|reporter|editor|copywrit|blogger|correspondent/i.test(pos) && (mkt.test(text) || brokers.test(comp))) {
    role = 'Content'; why = 'markets writer';
  } else if (/dealer|trader|trading|derivativ|options|f&o|research analyst|equity research|technical analyst|market analyst|nism|arbitrage|risk analyst/i.test(pos) || (brokers.test(comp) && /analyst|associate|executive|officer|specialist/i.test(pos) && !notFit.test(pos))) {
    role = 'Content / Dealing desk'; why = brokers.test(comp) ? 'at a broker/market firm' : 'hands-on markets';
  } else if (/marketing|growth|brand|relationship manager|business development|acquisition|crm|social media|partnership|sales/i.test(pos) && (mkt.test(text) || brokers.test(comp)) && !notFit.test(pos)) {
    role = 'Marketing'; why = brokers.test(comp) ? 'broker / investing app' : 'markets';
  }
  if (!role) continue;
  const priority = (brokers.test(comp) ? 2 : 0) + (/nism/i.test(text) ? 2 : 0) + (why === 'fintech designer' ? 1 : 0);
  out.push({ name: `${first} ${last}`.trim(), role, why, position: pos, company: comp, connected: on, url, priority });
}
out.sort((a, b) => b.priority - a.priority || a.role.localeCompare(b.role));
const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
fs.writeFileSync(outFile, ['Name,Role,Why,Position,Company,Connected On,Profile,Priority', ...out.map((o) => [o.name, o.role, o.why, o.position, o.company, o.connected, o.url, o.priority].map(esc).join(','))].join('\r\n'));
const by = out.reduce((a, o) => ((a[o.role] = (a[o.role] || 0) + 1), a), {});
console.log(JSON.stringify({ total: rows.length, shortlisted: out.length, byRole: by, top: out.slice(0, 15).map((o) => `${o.role}: ${o.name}, ${o.position} @ ${o.company}`) }, null, 1));
