// Resume viewer for the candidate panel: renders PDFs with pdf.js (selectable text), DOCX as text.
// Select text -> "Save keyword". Saved keywords and the find box are highlighted with the CSS Custom Highlight API.
(function () {
  const V = '/vendor/pdfjs/';
  let lib = null;
  const load = async () => {
    if (!lib) { lib = await import(V + 'pdf.min.mjs'); lib.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.min.mjs'; }
    return lib;
  };
  const files = new Map(); // candidate id -> ArrayBuffer (kept for the session, so prev/next is instant)
  async function pdfDoc(cid) {
    if (!files.has(cid)) {
      const r = await fetch(`/api/candidates/${cid}/resume`, { credentials: 'same-origin' });
      if (!r.ok) throw new Error('Could not load the resume (' + r.status + ')');
      files.set(cid, await r.arrayBuffer());
    }
    const L = await load();
    return L.getDocument({ data: files.get(cid).slice(0), isEvalSupported: false, standardFontDataUrl: V + 'standard_fonts/' }).promise;
  }
  async function docText(doc) {
    const out = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const tc = await (await doc.getPage(n)).getTextContent();
      out.push(tc.items.map((it) => it.str + (it.hasEOL ? '\n' : '')).join(''));
    }
    return out.join('\n\n');
  }
  // Index PDFs that have no stored text yet (used by "Make resumes searchable").
  async function indexPdf(cid) {
    const doc = await pdfDoc(cid);
    const text = await docText(doc);
    await fetch(`/api/candidates/${cid}/resume-text`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    return text;
  }

  // Highlight every occurrence of each term inside root's text, across element boundaries.
  function paint(root, terms, name) {
    if (!window.CSS || !CSS.highlights) return 0;
    CSS.highlights.delete(name);
    const list = (terms || []).map((t) => String(t).trim().toLowerCase()).filter((t) => t.length >= 2);
    if (!list.length) return 0;
    const nodes = [], w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let all = '';
    while (w.nextNode()) { nodes.push({ n: w.currentNode, at: all.length }); all += w.currentNode.data; }
    const low = all.toLowerCase(), ranges = [];
    const pos = (i) => { let lo = 0, hi = nodes.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (nodes[mid].at <= i) lo = mid; else hi = mid - 1; } return nodes[lo]; };
    for (const t of list) {
      let i = low.indexOf(t);
      while (i !== -1 && ranges.length < 2000) {
        const a = pos(i), b = pos(i + t.length - 1), r = new Range();
        r.setStart(a.n, i - a.at); r.setEnd(b.n, i + t.length - b.at); ranges.push(r);
        i = low.indexOf(t, i + t.length);
      }
    }
    if (ranges.length) CSS.highlights.set(name, new Highlight(...ranges));
    return ranges.length;
  }

  function mount(box, c, opts) {
    let keywords = (c.keywords || []).slice(), zoom = +(localStorage.rvZoom || 1), find = '', alive = true, pages = null;
    const kind = c.resume && c.resume.kind;
    box.innerHTML = `<div class="rv-bar">
        <b class="rv-name" title="${opts.esc(c.resume.name)}">${opts.esc(c.resume.name)}</b>
        <input class="rv-find" placeholder="Find in resume" aria-label="Find in resume"><span class="rv-count hint"></span>
        ${kind === 'pdf' ? '<button class="n rv-zo" title="Zoom out">−</button><button class="n rv-zi" title="Zoom in">+</button>' : ''}
        <a class="btn n" href="/api/candidates/${c.id}/resume" title="Download">⬇</a>
      </div>
      <div class="rv-hint hint">Select any text in the resume to save it as a keyword.</div>
      <div class="rv-body"><div class="rv-msg hint">Loading resume…</div></div>
      <button class="rv-save" hidden>★ Save keyword</button>`;
    const body = box.querySelector('.rv-body'), save = box.querySelector('.rv-save'), cnt = box.querySelector('.rv-count');
    const repaint = () => {
      if (!alive) return;
      paint(body, keywords, 'rv-kw');
      const n = paint(body, find ? [find] : [], 'rv-find');
      cnt.textContent = find ? (n ? n + ' found' : 'not found') : '';
    };
    let gen = 0;
    async function renderPdf() {
      const my = ++gen, doc = await pdfDoc(c.id), L = await load();
      if (!alive || my !== gen) return;
      body.innerHTML = '';
      const width = Math.max(200, body.clientWidth - 24);
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        if (my !== gen) return;
        const scale = (width / page.getViewport({ scale: 1 }).width) * zoom, vp = page.getViewport({ scale });
        const wrap = document.createElement('div'); wrap.className = 'rv-page';
        wrap.style.cssText = `width:${vp.width}px;height:${vp.height}px;--total-scale-factor:${scale};--scale-round-x:1px;--scale-round-y:1px`;
        const cv = document.createElement('canvas'), dpr = window.devicePixelRatio || 1;
        cv.width = Math.floor(vp.width * dpr); cv.height = Math.floor(vp.height * dpr); cv.style.width = vp.width + 'px'; cv.style.height = vp.height + 'px';
        const tl = document.createElement('div'); tl.className = 'textLayer';
        wrap.append(cv, tl); body.appendChild(wrap);
        await page.render({ canvas: cv, canvasContext: cv.getContext('2d'), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
        await new L.TextLayer({ textContentSource: page.streamTextContent(), container: tl, viewport: vp }).render();
        if (!alive || my !== gen) return;
      }
      pages = doc.numPages; repaint();
      if (!c.resumeText) { const text = await docText(doc); fetch(`/api/candidates/${c.id}/resume-text`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }).then(() => { c.resumeText = text; }); }
    }
    async function renderText() {
      const r = await (await fetch(`/api/candidates/${c.id}/resume-text`, { credentials: 'same-origin' })).json();
      if (!alive) return;
      body.innerHTML = r.text ? `<div class="rv-doc">${opts.esc(r.text)}</div>` : `<div class="rv-msg hint">This ${kind.toUpperCase()} file can't be previewed. Use ⬇ to download it.</div>`;
      c.resumeText = r.text || c.resumeText; repaint();
    }
    (kind === 'pdf' ? renderPdf() : renderText()).catch((e) => { if (alive) body.innerHTML = `<div class="rv-msg err">${opts.esc(e.message)} <a href="/api/candidates/${c.id}/resume">Download instead</a></div>`; });

    const zi = box.querySelector('.rv-zi'), zo = box.querySelector('.rv-zo');
    const setZoom = (z) => { zoom = Math.min(2.5, Math.max(0.6, z)); localStorage.rvZoom = zoom; body.innerHTML = '<div class="rv-msg hint">Rendering…</div>'; renderPdf().catch(() => {}); };
    if (zi) { zi.onclick = () => setZoom(zoom + 0.2); zo.onclick = () => setZoom(zoom - 0.2); }
    let lastW = body.clientWidth, rt = 0; // re-fit pages when the panel width changes (window resize)
    const ro = kind === 'pdf' && window.ResizeObserver ? new ResizeObserver(() => { const w = body.clientWidth; if (pages && Math.abs(w - lastW) > 40) { lastW = w; clearTimeout(rt); rt = setTimeout(() => renderPdf().catch(() => {}), 250); } }) : null;
    if (ro) ro.observe(body);
    const fi = box.querySelector('.rv-find');
    fi.oninput = () => { find = fi.value.trim(); repaint(); };
    fi.onkeydown = (e) => { if (e.key === 'Enter') { const h = CSS.highlights && CSS.highlights.get('rv-find'); const r = h && [...h][0]; if (r) r.startContainer.parentElement.scrollIntoView({ block: 'center', behavior: 'smooth' }); } e.stopPropagation(); };

    // selection -> floating Save keyword button
    let pick = '';
    const onSel = () => {
      const s = window.getSelection(), t = s && s.rangeCount ? s.toString().replace(/\s+/g, ' ').trim() : '';
      if (!t || t.length < 2 || t.length > 60 || !body.contains(s.anchorNode)) { save.hidden = true; pick = ''; return; }
      pick = t;
      const rect = s.getRangeAt(0).getBoundingClientRect(), br = box.getBoundingClientRect();
      save.textContent = `★ Save "${t.length > 28 ? t.slice(0, 27) + '…' : t}"`;
      save.style.left = Math.max(8, Math.min(rect.left - br.left, br.width - 220)) + 'px';
      save.style.top = (rect.bottom - br.top + box.scrollTop + 6) + 'px';
      save.hidden = false;
    };
    document.addEventListener('selectionchange', onSel);
    save.onmousedown = (e) => e.preventDefault(); // keep the selection while clicking
    save.onclick = async () => {
      if (!pick) return;
      keywords = await opts.saveKeyword(pick);
      window.getSelection().removeAllRanges(); save.hidden = true; repaint();
    };
    return {
      setKeywords(k) { keywords = k.slice(); repaint(); },
      find(t) { fi.value = t; find = t; repaint(); },
      destroy() { alive = false; if (ro) ro.disconnect(); document.removeEventListener('selectionchange', onSel); CSS.highlights && (CSS.highlights.delete('rv-kw'), CSS.highlights.delete('rv-find')); },
    };
  }
  window.ResumeViewer = { mount, indexPdf, paint };
})();
