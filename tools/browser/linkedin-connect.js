// Paste into the DevTools console (or an agent's page-script tool) on a LinkedIn PROFILE page, in the owner's own
// signed-in browser. Sends ONE connection request to the profile owner only, without a note. ADR-0003.
// It refuses when the Connect button found does not belong to the profile owner (sidebar suggestions also have
// "Invite X to connect" buttons), and when the confirmation dialog does not name the owner.
// If Connect is hidden under the profile card's "More" menu, open that menu by hand first, then run this.
(async () => {
  const name = document.title.split(' | ')[0].replace(/^[(][0-9]+[)] /, '');
  const btn = [...document.querySelectorAll('[aria-label]')]
    .find((x) => x.getAttribute('aria-label') === 'Invite ' + name + ' to connect' && x.offsetParent);
  if (!btn) return 'No Connect for ' + name + ': open the profile card\'s More menu, or they are already connected/pending.';
  btn.click();
  await new Promise((r) => setTimeout(r, 2000));
  if (!document.body.innerText.includes('invitation to ' + name)) return 'Dialog does not name ' + name + ': not sent.';
  const send = [...document.querySelectorAll('button')].find((x) => /Send without a note/i.test(x.innerText));
  if (!send) return 'No "Send without a note" button: not sent.';
  send.click();
  return 'Invite sent to ' + name;
})();
