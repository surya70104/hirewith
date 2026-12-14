// Office location picker (FEAT-028, ADR-0015): a small slippy map on OpenStreetMap tiles. No dependencies.
// MapPicker.open('12 Road, Hyderabad (17.44500, 78.34900)') resolves to {value, city}, or null if cancelled.
(() => {
  const T = 256, MIN = 3, MAX = 19;
  const project = (lat, lng, z) => {
    const s = Math.sin(lat * Math.PI / 180), n = T * 2 ** z;
    return [(lng + 180) / 360 * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
  };
  const unproject = (x, y, z) => {
    const n = T * 2 ** z;
    return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI, ((x / n * 360) % 360 + 360) % 360 - 180];
  };
  const coords = (value) => {
    const m = String(value || '').match(/(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)\)?\s*$/);
    return m && Math.abs(+m[1]) <= 85 && Math.abs(+m[2]) <= 180 ? [+m[1], +m[2]] : null;
  };

  // Coordinates typed or copied from Google Maps, or a full Google Maps link (the pin's own !3d!4d wins over the view's @).
  const pasted = (text) => {
    const s = String(text).trim();
    const m = s.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/) || s.match(/[?&](?:q|query|ll|destination)=(-?\d+\.\d+)(?:,|%2C)\+?(-?\d+\.\d+)/i)
      || s.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/) || s.match(/^\(?\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*\)?$/);
    return m && Math.abs(+m[1]) <= 85 && Math.abs(+m[2]) <= 180 ? [+m[1], +m[2]] : null;
  };
  // A short postal-style address instead of every administrative level.
  const shortAddress = (j) => {
    const a = j.address || {};
    const parts = [j.name, [a.house_number, a.road].filter(Boolean).join(' '), a.neighbourhood || a.suburb || a.quarter,
      a.city || a.town || a.municipality || a.village || a.state_district, a.state, a.postcode].filter(Boolean);
    return [...new Set(parts)].join(', ') || j.display_name || '';
  };
  let lastAsk = 0; // OpenStreetMap allows one request a second
  const ask = async (path) => {
    const wait = Math.max(0, lastAsk + 1100 - Date.now());
    lastAsk = Date.now() + wait;
    await new Promise((ok) => setTimeout(ok, wait));
    const res = await fetch('https://nominatim.openstreetmap.org/' + path + '&format=jsonv2&addressdetails=1&accept-language=en', { referrerPolicy: 'origin' });
    if (!res.ok) throw new Error('lookup failed');
    return res.json();
  };

  function open(current) {
    return new Promise((done) => {
      const had = coords(current);
      let [lat, lng] = had || [20.59, 78.96], z = had ? 17 : 5; // all of India until a place is chosen
      let picked = !!had, found = null, timer, result = null;
      const d = document.createElement('dialog');
      d.className = 'mapdlg';
      d.setAttribute('aria-label', 'Choose the office location');
      d.innerHTML = `<h2>Office location</h2>
        <div class="withbtn"><input type="search" data-q placeholder="Search area, building or landmark" aria-label="Search for a place, or paste a Google Maps link"><button type="button" class="p" data-find>Search</button></div>
        <ul class="results"></ul>
        <div class="row"><button type="button" data-live>Use my live location</button><a class="btn" data-google target="_blank" rel="noopener noreferrer" href="https://www.google.com/maps">Open Google Maps</a></div>
        <p class="hint">Found it on Google Maps? Right-click the spot, click the numbers to copy them, paste them in the box above and press Search. A full Google Maps link works too.</p>
        <div class="map" tabindex="0" aria-label="Map. Arrow keys move it, plus and minus zoom."><div class="tiles"></div><div class="pin" aria-hidden="true"></div>
          <div class="zoom"><button type="button" data-z="1" aria-label="Zoom in">+</button><button type="button" data-z="-1" aria-label="Zoom out">&minus;</button></div>
          <a class="attr" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">&copy; OpenStreetMap contributors</a></div>
        <p class="addr" role="status"></p><p class="hint geo" role="status"></p>
        <div class="row end"><button type="button" data-cancel>Cancel</button><button type="button" class="p" data-ok>Use this location</button></div>`;
      document.body.appendChild(d);
      const q = (s) => d.querySelector(s), map = q('.map'), layer = q('.tiles');
      const tiles = new Map();

      function draw() {
        const w = map.clientWidth, h = map.clientHeight, [cx, cy] = project(lat, lng, z), n = 2 ** z, keep = new Set();
        const left = cx - w / 2, top = cy - h / 2;
        for (let x = Math.floor(left / T); x <= Math.floor((left + w) / T); x++) {
          for (let y = Math.max(0, Math.floor(top / T)); y <= Math.min(n - 1, Math.floor((top + h) / T)); y++) {
            const key = `${z}/${x}/${y}`;
            let img = tiles.get(key);
            if (!img) {
              img = new Image(T, T);
              img.alt = ''; img.draggable = false;
              img.referrerPolicy = 'origin'; // OpenStreetMap refuses tile requests with no referrer
              img.src = `https://tile.openstreetmap.org/${z}/${((x % n) + n) % n}/${y}.png`;
              tiles.set(key, img); layer.appendChild(img);
            }
            img.style.left = Math.round(x * T - left) + 'px';
            img.style.top = Math.round(y * T - top) + 'px';
            keep.add(key);
          }
        }
        for (const [key, img] of tiles) if (!keep.has(key)) { img.remove(); tiles.delete(key); }
        q('[data-ok]').disabled = !picked;
      }
      async function lookUp() {
        const at = [lat, lng];
        if (found && found.at[0] === at[0] && found.at[1] === at[1]) return found;
        let address = '', city = '';
        try {
          const j = await ask(`reverse?zoom=18&lat=${at[0]}&lon=${at[1]}`), a = j.address || {};
          address = shortAddress(j);
          city = a.city || a.town || a.municipality || a.village || a.state_district || '';
        } catch {}
        found = { at, address, city };
        return found;
      }
      const place = () => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      // The pin has moved: redraw, then look the address up once the map rests.
      function moved() {
        picked = true;
        draw();
        q('.addr').textContent = place();
        clearTimeout(timer);
        timer = setTimeout(async () => {
          const f = await lookUp();
          if (f.at[0] === lat && f.at[1] === lng) q('.addr').textContent = f.address ? `${f.address} (${place()})` : `${place()} (address not found)`;
        }, 900);
      }
      function pan(dx, dy) { const [x, y] = project(lat, lng, z); [lat, lng] = unproject(x + dx, y + dy, z); moved(); }
      function zoom(step) { z = Math.min(MAX, Math.max(MIN, z + step)); draw(); }

      function goTo(to) { [lat, lng] = to; z = 17; q('.results').textContent = ''; q('.geo').textContent = ''; moved(); }
      async function search() {
        const text = q('[data-q]').value.trim(), list = q('.results'), note = q('.geo');
        list.textContent = ''; note.textContent = '';
        if (!text) return;
        const at = pasted(text);
        if (at) return goTo(at);
        if (/^https?:/i.test(text)) { note.textContent = 'That link has no location in it. In Google Maps, right-click the spot, copy the numbers and paste them here.'; return; }
        note.textContent = 'Searching…';
        try {
          const hits = await ask(`search?limit=5&q=${encodeURIComponent(text)}`);
          note.textContent = hits.length ? '' : 'Nothing found. Try the area or a nearby landmark, or paste the numbers from Google Maps.';
          for (const h of hits) {
            const b = document.createElement('button');
            b.type = 'button'; b.textContent = shortAddress(h);
            b.onclick = () => goTo([+h.lat, +h.lon]);
            list.appendChild(document.createElement('li')).appendChild(b);
          }
        } catch { note.textContent = 'Search is not reachable just now. Move the pin on the map instead.'; }
      }
      q('[data-find]').onclick = search;
      q('[data-q]').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search(); } });
      q('[data-google]').onclick = (e) => { e.currentTarget.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(q('[data-q]').value.trim() || place()); };

      let drag = null;
      map.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button,a')) return;
        drag = { x: e.clientX, y: e.clientY, far: false };
        try { map.setPointerCapture(e.pointerId); } catch {}
      });
      map.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dx = drag.x - e.clientX, dy = drag.y - e.clientY;
        if (!drag.far && Math.abs(dx) + Math.abs(dy) < 5) return;
        drag = { x: e.clientX, y: e.clientY, far: true };
        pan(dx, dy);
      });
      map.addEventListener('pointerup', (e) => {
        if (drag && !drag.far) { const r = map.getBoundingClientRect(); pan(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2); if (z < 13) zoom(3); }
        drag = null;
      });
      map.addEventListener('pointercancel', () => { drag = null; });
      let wheelAt = 0;
      map.addEventListener('wheel', (e) => { e.preventDefault(); if (Date.now() - wheelAt > 180) { wheelAt = Date.now(); zoom(e.deltaY < 0 ? 1 : -1); } }, { passive: false });
      map.addEventListener('keydown', (e) => {
        const by = { ArrowLeft: [-60, 0], ArrowRight: [60, 0], ArrowUp: [0, -60], ArrowDown: [0, 60] }[e.key];
        if (by) { e.preventDefault(); pan(...by); } else if (e.key === '+' || e.key === '=') zoom(1); else if (e.key === '-') zoom(-1);
      });
      d.querySelectorAll('[data-z]').forEach((b) => { b.onclick = () => zoom(+b.dataset.z); });

      q('[data-live]').onclick = () => {
        const note = q('.geo'), btn = q('[data-live]');
        if (!navigator.geolocation) { note.textContent = 'This browser cannot detect your location. Place the pin on the map.'; return; }
        note.textContent = 'Finding your location…'; btn.disabled = true;
        navigator.geolocation.getCurrentPosition((p) => {
          if (!d.isConnected) return;
          btn.disabled = false;
          lat = p.coords.latitude; lng = p.coords.longitude; z = 17; moved();
          note.textContent = `Your device is accurate to about ${Math.round(p.coords.accuracy)} m. Drag the map if the pin is not on the office.`;
        }, (err) => {
          btn.disabled = false;
          note.textContent = err.code === 1 ? 'Location permission is blocked. Allow it in the browser’s address bar, or place the pin on the map.' : 'Your location could not be detected. Place the pin on the map.';
        }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
      };

      q('[data-cancel]').onclick = () => d.close();
      q('[data-ok]').onclick = async () => {
        q('[data-ok]').disabled = true;
        clearTimeout(timer);
        const f = await lookUp();
        if (!d.open) return;
        result = { value: f.address ? `${f.address} (${place()})` : `(${place()})`, city: f.city };
        d.close();
      };
      d.addEventListener('close', () => { clearTimeout(timer); d.remove(); done(result); });
      d.showModal();
      draw();
      if (had) q('.addr').textContent = current;
    });
  }

  // "Choose on map" buttons sit beside the Office location field wherever the role form is shown.
  document.addEventListener('click', async (e) => {
    if (!e.target.closest('[data-map]')) return;
    const input = document.getElementById('f_officeLocation');
    const picked = await open(input.value);
    if (!picked || !input.isConnected) return;
    input.value = picked.value;
    const cities = document.getElementById('f_locations');
    if (cities && !cities.value.trim() && picked.city) { cities.value = picked.city; cities.dispatchEvent(new Event('change')); }
  });
  window.MapPicker = { open };
})();
