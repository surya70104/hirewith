// Paste into the console on web.whatsapp.com (owner's WhatsApp Business) with the candidate's chat OPEN.
// Sends one message only if the open chat's header contains the expected number. ADR-0006.
// Usage: waSend('7498038751', 'Hi Prem, ...')   (digits only, any formatting in the header is ignored)
window.waSend = async (digits, text) => {
  const header = ((document.querySelector('#main header') || {}).innerText || '').replace(/\D/g, '');
  if (!header.includes(String(digits).replace(/\D/g, ''))) return 'WRONG CHAT: header does not contain ' + digits;
  const box = document.querySelector('#main footer [contenteditable=true]');
  box.focus();
  document.execCommand('insertText', false, text);
  await new Promise((r) => setTimeout(r, 800));
  const b = document.querySelector('#main footer button[aria-label="Send"]')
    || [...document.querySelectorAll('#main footer [data-icon]')].find((i) => /send/i.test(i.dataset.icon));
  if (!b) return 'Send button not found';
  (b.closest('button') || b).click();
  await new Promise((r) => setTimeout(r, 1500));
  return box.innerText.trim().length <= 1 ? 'sent' : 'text still in box: check before retrying';
};
