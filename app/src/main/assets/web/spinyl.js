// Spinyl for Spotify (Spicetify extension)
// Puts the album's actual record, spinning with the music, where Spotify shows the cover.
// Order: your own photo > disc photo from Discogs or the Cover Art Archive > a makeshift record drawn from the cover.
(function spinyl() {
  const S = window.Spicetify;
  if (!window.__realVinylTidy) { window.__realVinylTidy = true; tidyStyles(); }
  if (!S || !S.Player || !S.Player.data || !S.Platform || !document.body) { setTimeout(spinyl, 300); return; }
  if (window.__realVinyl) return;

  const VERSION = "0b3c123";
  const LEFT_OUT = ""; // only tools/memory-test.ps1 fills this in: parts that stay off, to see what each one costs
  // The add-on was called Real Vinyl at first. Its stored settings and records keep that name, so nothing is lost, and so does the
  // mark on the page, so an old copy and a new one never run together.
  const KEY = "real-vinyl:", SIZE = 900, FULL = 1080, SIX_HOURS = 6 * 3600e3 - 120e3; // the timer that looks for old ones comes once a minute
  const ls = { get: k => { try { return localStorage.getItem(KEY + k); } catch { return null; } },
               set: (k, v) => { try { localStorage.setItem(KEY + k, v); } catch {} } };

  // Spicetify changes two things in Spotify's own styles, whatever its settings are.
  // 1. It gives two different grids the same name. The Home page's grid lets empty rows shrink to nothing. Under the shared name
  //    that also hits the library, where rows out of view are empty: they collapse and the list jumps while scrolling.
  // 2. It adds old card and grid sizes at the end, so take those out.
  function tidyStyles() {
    const fix = document.createElement("style"); fix.textContent = ".main-gridContainer-gridContainer:has(>[data-type=sentinel]){grid-auto-rows:1fr!important}"; (document.head || document.documentElement).append(fix);
    let tries = 0;
    (function look() {
      for (const sheet of document.styleSheets) try {
        if (!/xpui/.test(sheet.href || "")) continue;
        const rules = sheet.cssRules, from = [...rules].findIndex(r => r.selectorText === ":where(.spicetify-topbar-button)");
        if (from < 0) continue;
        for (let i = rules.length - 1; i >= from; i--) sheet.deleteRule(i);
      } catch {}
      if (++tries < 10) setTimeout(look, 1000); // later sheets
    })();
  }
  // ---------- storage for cut-out records ----------
  const db = new Promise(res => {
    try {
      const r = indexedDB.open("real-vinyl", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("discs");
      r.onsuccess = () => res(r.result); r.onerror = () => res(null);
    } catch { res(null); }
  });
  const store = async (mode, fn) => { const d = await db; if (!d) return null;
    return new Promise(res => { try { const q = fn(d.transaction("discs", mode).objectStore("discs"));
      q.onsuccess = () => res(q.result); q.onerror = () => res(null); } catch { res(null); } }); };
  const load = k => store("readonly", s => s.get(k));
  const save = (k, v) => store("readwrite", s => s.put(v, k));
  const drop = k => store("readwrite", s => s.delete(k));
  // Photos found by earlier versions, which let some wrong pictures through
  store("readonly", s => s.getAllKeys()).then(keys => keys?.filter(k => /^(dg|ca|pick)\d*:/.test(k) && !/^(dg16|ca16|pick10):/.test(k)).forEach(drop));

  // Gives back the memory of drawing areas, pixels and photos right away. Waiting for Chromium to do so adds up to hundreds of megabytes.
  function giveBack(...things) { for (const t of things) if (t.buffer) t.buffer.transfer?.(0); else if (t.close) t.close(); else if ("src" in t) t.src = ""; else t.width = t.height = 0; }

  const asText = blob => typeof blob === "string" ? blob : new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

  // ---------- finding the record in a photo ----------
  // A 12" record has an outer edge and a label about a third as wide, with the same centre.
  // We look for that pair, so album covers and sleeves get rejected.
  // width: how large to look at it. 260 is exact, less is faster. near: where a preview showed it, as fractions of the photo's width.
  function findDisc(img, width = 260, near = null) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
    const sc = width / Math.max(iw, ih), w = Math.round(iw * sc), h = Math.round(ih * sc);
    if (Math.min(w, h) < width * 0.35) return null;
    const c = document.createElement("canvas"); c.width = w; c.height = h;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high"; x.filter = "blur(0.8px)"; x.drawImage(img, 0, 0, w, h);
    const p = x.getImageData(0, 0, w, h).data;
    const gx = new Float32Array(w * h), gy = new Float32Array(w * h), gm = new Float32Array(w * h);
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
      const o = (j * w + i) * 4; let best = 0, bx = 0, by = 0;
      for (let k = 0; k < 3; k++) {
        const a = p[o - w * 4 - 4 + k], b = p[o - w * 4 + k], d = p[o - w * 4 + 4 + k], e = p[o - 4 + k],
          f = p[o + 4 + k], g = p[o + w * 4 - 4 + k], m = p[o + w * 4 + k], n = p[o + w * 4 + 4 + k];
        const sx = d + 2 * f + n - a - 2 * e - g, sy = g + 2 * m + n - a - 2 * b - d, q = sx * sx + sy * sy;
        if (q > best) { best = q; bx = sx; by = sy; }
      }
      const m = Math.sqrt(best); gm[j * w + i] = m; if (m) { gx[j * w + i] = bx / m; gy[j * w + i] = by / m; }
    }
    const sorted = Float32Array.from(gm).sort(), thr = Math.max(28, sorted[Math.floor(sorted.length * 0.80)]);
    const side = Math.min(w, h), rMin = near ? near.r * w * 0.93 : side * 0.24, rMax = near ? near.r * w * 1.07 : side * 0.56;
    const centres = [];
    if (near) for (const b of [-2, 0, 2]) for (const a of [-2, 0, 2]) centres.push([0, Math.round(near.x * w) + a, Math.round(near.y * w) + b]);
    else {
    // every edge votes for the centres it could belong to
    const acc = new Float32Array(w * h);
    for (let j = 1; j < h - 1; j++) for (let i = 1; i < w - 1; i++) {
      const o = j * w + i; if (gm[o] < thr) continue;
      for (const s of [1, -1]) for (let r = rMin * 0.33; r <= rMax; r++) {
        const a = Math.round(i + s * r * gx[o]), b = Math.round(j + s * r * gy[o]);
        if (a < 0 || b < 0 || a >= w || b >= h) break; acc[b * w + a] += 1 / Math.sqrt(r);
      }
    }
    const votes = new Float64Array(w * h).fill(-1);
    for (let j = 4; j < h - 4; j++) for (let i = 4; i < w - 4; i++) {
      let v = 0; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) v += acc[(j + b) * w + i + a];
      votes[j * w + i] = v;
    }
    while (centres.length < 14) {
      let top = -1, at = -1; for (let o = 0; o < votes.length; o++) if (votes[o] > top) { top = votes[o]; at = o; }
      if (at < 0) break;
      const x = at % w, y = (at - x) / w; centres.push([top, x, y]);
      for (let b = -5; b <= 5; b++) for (let a = -5; a <= 5; a++) if (Math.hypot(a, b) <= 5 && y + b >= 0 && y + b < h && x + a >= 0 && x + a < w) votes[(y + b) * w + x + a] = -1;
    }
    }
    const N = 90, cos = [], sin = [];
    for (let k = 0; k < N; k++) { cos.push(Math.cos(k / N * 2 * Math.PI)); sin.push(Math.sin(k / N * 2 * Math.PI)); }
    // how much of this ellipse really lies on an edge
    const support = (e, k, tol) => {
      const ct = Math.cos(e.t), st = Math.sin(e.t); let hit = 0, seen = 0;
      for (let n = 0; n < N; n++) {
        const u = cos[n] / e.a, v = sin[n] / e.b, l = Math.hypot(u, v), nx = (u * ct - v * st) / l, ny = (u * st + v * ct) / l;
        const ex = e.a * k * cos[n], ey = e.b * k * sin[n], px = e.x + ex * ct - ey * st, py = e.y + ex * st + ey * ct;
        if (px < 2 || py < 2 || px > w - 3 || py > h - 3) continue;
        seen++; let best = 0;
        for (let d = -tol; d <= tol; d++) {
          const o = Math.round(py + d * ny) * w + Math.round(px + d * nx);
          if (!(gm[o] > 24)) continue;
          const al = Math.abs(gx[o] * nx + gy[o] * ny);
          if (al > 0.86) best = Math.max(best, (1 - Math.abs(d) / (tol + 1.5)) * Math.min(1, gm[o] / 60));
        }
        hit += best;
      }
      return { s: seen ? hit / seen : 0, seen: seen / N };
    };
    const labelIn = (e, tol) => { let l = 0, lk = 0.33;
      for (let k = 0.29; k <= 0.385; k += 0.01) { const q = support(e, k, tol); if (q.s > l) { l = q.s; lk = k; } } return { l, lk }; };
    let best = null;
    for (const [, i, j] of centres) for (let r = rMin; r <= rMax; r += 1.5) {
      const e = { x: i, y: j, a: r, b: r, t: 0 }, o = support(e, 1, 4); if (o.seen < 0.8) continue;
      const v = o.s * 1.2 + labelIn(e, 2).l; if (!best || v > best.v) best = { e, v };
    }
    if (!best) return null;
    // photos are rarely perfectly straight: fit a slight ellipse to the outer edge on its own
    let e = best.e;
    for (const tol of [5, 3, 1]) { let cur = support(e, 1, tol).s;
      for (let step = tol; step > 0.12; step *= 0.6) for (let it = 0; it < 8; it++) { let moved = false;
        for (const [k, d] of [["x", step], ["y", step], ["a", step], ["b", step], ["t", step * 0.12]]) for (const s of [1, -1]) {
          const n = { ...e, [k]: e[k] + s * d }; if (Math.min(n.a, n.b) / Math.max(n.a, n.b) < 0.82) continue;
          const q = support(n, 1, tol); if (q.seen >= 0.8 && q.s > cur + 1e-4) { cur = q.s; e = n; moved = true; } }
        if (!moved) break; } }
    const outer = support(e, 1, 2).s;
    // at an angle the label looks slightly off-centre, so give it its own centre
    let lab = { l: 0 }; const reach = Math.max(2, e.a * 0.1);
    for (let dy = -reach; dy <= reach; dy += 1) for (let dx = -reach; dx <= reach; dx += 1) {
      if (Math.hypot(dx, dy) > reach) continue; const q = labelIn({ ...e, x: e.x + dx, y: e.y + dy }, 1); const l2 = q.l - 0.012 * Math.hypot(dx, dy); if (l2 > (lab.v ?? 0)) lab = { ...q, v: l2, x: e.x + dx, y: e.y + dy }; }
    const ok = outer > 0.6 && lab.l > 0.68;
    return { x: e.x / sc, y: e.y / sc, a: e.a / sc, b: e.b / sc, t: e.t, lx: lab.x / sc, ly: lab.y / sc, label: lab.lk, outer, inner: lab.l, score: outer * 1.2 + lab.l, ok };
  }

  // Cuts the record out and straightens it, keeping the label centred so it doesn't wobble
  function cutDisc(img, d, size = SIZE) {
    const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, f = Math.min(1, 1600 / Math.max(iw, ih));
    const w = Math.round(iw * f), h = Math.round(ih * f), sc = document.createElement("canvas"); sc.width = w; sc.height = h;
    const sx = sc.getContext("2d", { willReadFrequently: true }); sx.imageSmoothingQuality = "high"; sx.drawImage(img, 0, 0, w, h);
    const src = sx.getImageData(0, 0, w, h).data; giveBack(sc); const c = document.createElement("canvas"); c.width = c.height = size;
    const x = c.getContext("2d"), out = x.createImageData(size, size), o = out.data, R = size / 2, ct = Math.cos(d.t), st = Math.sin(d.t);
    const A = d.a * f * 0.976, B = d.b * f * 0.976, curve = t => [((2 - t) * t - 1) * t / 2, ((3 * t - 5) * t * t + 2) / 2, ((4 - 3 * t) * t + 1) * t / 2, (t - 1) * t * t / 2];
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const u = (i + 0.5 - R) / (R - 1), v = (j + 0.5 - R) / (R - 1), r = Math.hypot(u, v); if (r > 1.004) continue;
      const m = r <= 0.33 ? 0 : Math.min(1, (r - 0.33) / 0.67), cx = (d.lx + (d.x - d.lx) * m) * f, cy = (d.ly + (d.y - d.ly) * m) * f;
      const p = A * (u * ct + v * st), q = B * (-u * st + v * ct);
      const px = Math.min(w - 1.001, Math.max(0, cx + p * ct - q * st - 0.5)), py = Math.min(h - 1.001, Math.max(0, cy + p * st + q * ct - 0.5));
      const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, k = (y0 * w + x0) * 4, n = (j * size + i) * 4;
      if (size === FULL && x0 > 0 && y0 > 0 && x0 < w - 2 && y0 < h - 2) { // sharper, for the one that is shown
        const wx = curve(fx), wy = curve(fy);
        for (let z = 0; z < 3; z++) { let v = 0; for (let b = 0; b < 4; b++) { const l = k + ((b - 1) * w - 1) * 4 + z; v += wy[b] * (wx[0] * src[l] + wx[1] * src[l + 4] + wx[2] * src[l + 8] + wx[3] * src[l + 12]); } o[n + z] = v; }
      } else
      for (let z = 0; z < 3; z++) o[n + z] = (src[k + z] * (1 - fx) + src[k + 4 + z] * fx) * (1 - fy) + (src[k + w * 4 + z] * (1 - fx) + src[k + w * 4 + 4 + z] * fx) * fy;
      o[n + 3] = 255 * Math.min(1, Math.max(0, (1.002 - r) * R));
    }
    x.putImageData(out, 0, 0); giveBack(src, o); return c;
  }

  // ---------- Discogs ----------
  const loadImg = (src, cross) => new Promise((res, rej) => { const i = new Image(); if (cross) i.crossOrigin = "anonymous";
    i.onload = () => res(i); i.onerror = () => rej(new Error("image")); i.src = src; });
  // Reading pixels needs permission from the image server. If it says no, go through Spicetify's own proxy (image address only, never the token).
  // Once a server has answered, a failure is only a hiccup. Only one that has refused three times and never answered is left to the proxy.
  const servers = {}; // host -> answers, or minus the refusals
  // Gives the bytes, not a Blob: Spotify's main process holds the contents of those until the tiny object here is cleaned up, which
  // can take hours. Over many albums that grew without end. For the same reason the workers send pictures back as text.
  async function download(u, patience = 9000) {
    const host = new URL(u).host, get = async a => { const r = await fetch(a, { signal: AbortSignal.timeout(patience) }); if (!r.ok) throw new Error("image"); return r.arrayBuffer(); };
    if (!(servers[host] <= -3)) try { const file = await get(u); servers[host] = Math.max(0, servers[host] || 0) + 1; return file; }
    catch (e) { if (e.message === "image") throw e; if (e.name !== "TimeoutError" && !(servers[host] > 0)) servers[host] = (servers[host] || 0) - 1; }
    return get("https://cors-proxy.spicetify.app/" + u);
  }

  // ---------- judging photos, away from Spotify's own thread so nothing stutters ----------
  const CLEAR = "clear";
  // Pictures with a circle somewhere in them can pass findDisc. A record can also be told by what is on it.
  // Around the middle of vinyl nothing changes quickly, as grooves run in circles. Faces, hands and lettering do.
  // Returns how much of that ring changes quickly: up to 0.18 on real records, 0.23 and more on cut-out artwork.
  function busyness(cut, size) {
    const c = new OffscreenCanvas(size, size), x = c.getContext("2d", { willReadFrequently: true }), u = size / 900; x.filter = `blur(${3 * u}px)`; x.drawImage(cut, 0, 0);
    const o = x.getImageData(0, 0, size, size).data, n = 120, R = size / 2; let busy = 0, all = 0;
    for (let r = 200; r < 415; r += 6) { const ring = []; for (let k = 0; k < n; k++) { const a = k / n * 2 * Math.PI; ring.push((Math.round(R + r * u * Math.sin(a)) * size + Math.round(R + r * u * Math.cos(a))) * 4); }
      for (let k = 2; k < n; k++, all++) { const a = ring[k], b = ring[k - 2]; if (Math.max(Math.abs(o[a] - o[b]), Math.abs(o[a + 1] - o[b + 1]), Math.abs(o[a + 2] - o[b + 2])) > 22) busy++; } }
    giveBack(c, o); return busy / all;
  }
  // The spindle hole is 7 mm wide: 2.4% of a 12" record. On a photo of only the paper label it is 7%, and artwork has none.
  function hasHole(o, size, label = true) {
    const n = 36, at = (x, y, r, a, z) => o[(Math.round(y + r * Math.sin(a)) * size + Math.round(x + r * Math.cos(a))) * 4 + z], u = size / 900;
    const ring = (from, to, off = 20) => { let best = 0;
      for (let dy = -off; dy <= off; dy += 4) for (let dx = -off; dx <= off; dx += 4) for (let r = from; r <= to; r++) for (let z = 0; z < 3; z++) {
        const step = []; for (let k = 0; k < n; k++) { const a = k / n * 2 * Math.PI, x = size / 2 + dx * u, y = size / 2 + dy * u; step.push(at(x, y, (r + 2) * u, a, z) - at(x, y, (r - 2) * u, a, z)); }
        // an edge nearly all the way around, in the same direction
        step.sort((a, b) => a - b); best = Math.max(best, step[7], -step[n - 8]);
      } return best; };
    // Without a label only the hole tells whether the cut is straight: off the middle, the photo was taken at an angle
    if (!label) return ring(5, 16, 8) >= 20;
    const hole = ring(5, 16); if (hole < 9) return 0;
    const wide = ring(28, 42); return wide > 16 && wide > hole ? 0 : hole;
  }
  // Paper labels have print on them. The clear hub of a CD, which can look like a label too, is one even color.
  function printed(o, size, to = 0.27) {
    let n = 0, sum = 0, sq = 0;
    for (let r = 0.3 * to; r < to; r += to / 27) for (let k = 0; k < 90; k++) { const a = k / 45 * Math.PI, i = (Math.round(size / 2 * (1 + r * Math.sin(a))) * size + Math.round(size / 2 * (1 + r * Math.cos(a)))) * 4, v = 0.3 * o[i] + 0.59 * o[i + 1] + 0.11 * o[i + 2]; n++; sum += v; sq += v * v; }
    return Math.sqrt(Math.max(0, sq / n - (sum / n) ** 2)) > 7;
  }
  // Whether the cut-out is only the paper label, taken from close by: a sharp round edge, print, and the hole at the size it has there.
  // The hub of a CD is much larger. Returns how clear the hole is, or 0.
  function isLabel(o, size, d) {
    if (d.outer < 0.93 || !printed(o, size, 0.85)) return 0;
    const n = 40, u = size / 900; let best = 0, wide = 0;
    const edge = (dx, dy, r) => { const s = []; for (let k = 0; k < n; k++) { const a = k / n * 2 * Math.PI, c = Math.cos(a), q = Math.sin(a), at = (R, z) => o[(Math.round(size / 2 + (dy + R * q) * u) * size + Math.round(size / 2 + (dx + R * c) * u)) * 4 + z];
      let m = 0; for (let z = 0; z < 3; z++) { const v = at(r + 3, z) - at(r - 3, z); if (Math.abs(v) > Math.abs(m)) m = v; } s.push(m); } s.sort((a, b) => a - b); return Math.max(s[8], -s[n - 9]); };
    for (let dy = -24; dy <= 24; dy += 4) for (let dx = -24; dx <= 24; dx += 4) { for (let r = 22; r <= 42; r += 2) best = Math.max(best, edge(dx, dy, r)); for (let r = 52; r <= 170; r += 6) wide = Math.max(wide, edge(dx, dy, r)); }
    return best >= 14 && best > wide * 0.8 ? best : 0;
  }
  // d: what findDisc found, hole: whether the cut-out shows one. When in doubt it is no, as a wrong picture is worse than none.
  function isRecord(d, busy, hole, picture, print, centered) {
    // The edge is weak on a background of about the same color. A sharp label with a sharp hole in it makes up for that.
    if (hole >= 15 && ((d.outer >= 0.64 && d.inner >= 0.97) || (d.outer >= 0.57 && d.inner >= 0.98))) return true;
    if (!hole) return !!print && d.ok && d.outer >= 0.85 && d.inner >= 0.9 && busy < 0.12; // a dark hole in a dark label can't be seen
    return (d.ok && d.outer >= 0.85 && busy < 0.2) // quiet vinyl around a label
      || (d.outer >= 0.97 && hole >= 30 && d.inner >= 0.6 && busy < 0.1) // clear vinyl with a clear label, where the edge of the label is weak
      || (d.outer >= 0.84 && d.inner >= 0.9) // splatter: busy, but with a sharp edge and a sharp label
      || (picture && d.outer >= 0.97 && centered); // a picture disc has no label, so only where the release says it is one
  }
  // A record that is partly in its sleeve: what covers it ends in a straight line. Records look the same turned by half, so the
  // covered part can be filled in from the opposite side. Looks for such a line, or null.
  function sleeveLine(cut, size, outer) {
    const n = 64, c = new OffscreenCanvas(n, n), x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(cut, 0, 0, n, n);
    const o = x.getImageData(0, 0, n, n).data, pts = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const X = (i + 0.5) * 2 / n - 1, Y = (j + 0.5) * 2 / n - 1, r = Math.hypot(X, Y); if (r < 0.42 || r > 0.93) continue;
      const k = (j * n + i) * 4, m = ((n - 1 - j) * n + n - 1 - i) * 4; pts.push([X, Y, Math.abs(o[k] - o[m]) + Math.abs(o[k + 1] - o[m + 1]) + Math.abs(o[k + 2] - o[m + 2]), o[k], o[k + 1], o[k + 2]]); }
    let best = null;
    for (let a = 0; a < 72; a++) { const A = a * Math.PI / 36, u = Math.cos(A), v = Math.sin(A);
      for (let s = 0.2; s < 0.86; s += 0.03) {
        let inside = 0, ni = 0, out = 0, no = 0; const cover = [0, 0, 0], open = [0, 0, 0];
        for (const p of pts) { const at = p[0] * u + p[1] * v; if (at > s) { inside += p[2]; ni++; for (let z = 0; z < 3; z++) cover[z] += p[3 + z]; } else if (at > -s) { out += p[2]; no++; for (let z = 0; z < 3; z++) open[z] += p[3 + z]; } }
        // What lies opposite of the cover has to look like the rest of the record, or the line is on the wrong side
        let there = 0, here = 0; for (const p of pts) { const at = p[0] * u + p[1] * v, off = Math.abs(p[3] - open[0] / no) + Math.abs(p[4] - open[1] / no) + Math.abs(p[5] - open[2] / no); if (at < -s) there += off; else if (at > s) here += off; }
        const gain = inside / ni - 2 * out / no; if (gain > 90 && (out / no < 45 || (out / no < 70 && inside / ni > 5 * out / no)) && here > there * 1.5 && (!best || gain > best.gain)) best = { gain, u, v, s };
      } }
    return best && outer / (1 - Math.acos(best.s) / Math.PI) >= 0.85 ? best : null;
  }
  // What lies under a clear record shows through it. Round the disc, print and edges below change from one direction to the next, while
  // clear vinyl hardly does. Returns the part that is disturbed, as angles, or null if there is none or too little clean vinyl.
  function showsThrough(cut, size) {
    const n = 180, c = new OffscreenCanvas(size, size), x = c.getContext("2d", { willReadFrequently: true }); x.filter = `blur(${2 * size / 900}px)`; x.drawImage(cut, 0, 0);
    const o = x.getImageData(0, 0, size, size).data, at = (k, r, z) => { const a = k / n * 2 * Math.PI; return o[(Math.round(size / 2 * (1 + r * Math.sin(a))) * size + Math.round(size / 2 * (1 + r * Math.cos(a)))) * 4 + z]; };
    const rough = Array.from({ length: n }, (_, k) => { const d = []; for (let r = 0.42; r < 0.95; r += 0.009) d.push(Math.max(...[0, 1, 2].map(z => Math.abs(at(k, r, z) - at(k + 2, r, z))))); return d.sort((a, b) => b - a)[7] > 11.5; });
    let from = 0, long = 0; // the longest clean stretch
    for (let k = 0; k < n; k++) { let l = 0; while (l < n && !rough[(k + l) % n]) l++; if (l > long) { long = l; from = k; } }
    if (long < n * 0.25 || long > n - 6) return null;
    const step = 2 * Math.PI / n; return { from: (from + 3) * step, span: (long - 6) * step }; // of the clean part
  }
  // Fills the disturbed part with the clean one, mirrored at both borders, so grooves and light go on without a seam
  function clearUp(c, { from, span }) {
    const size = c.width, x = c.getContext("2d", { willReadFrequently: true }), im = x.getImageData(0, 0, size, size), o = im.data, src = o.slice(), R = size / 2, full = 2 * Math.PI, gone = full - span;
    const ease = v => { v = Math.min(1, Math.max(0, v)); return v * v * (3 - 2 * v); }, fold = v => { v %= 2 * span; return v > span ? 2 * span - v : v; };
    const pixel = (a, r, z) => { const X = R + r * Math.cos(a) - 0.5, Y = R + r * Math.sin(a) - 0.5, i = Math.floor(X), j = Math.floor(Y), u = X - i, v = Y - j, g = (p, q) => src[(Math.min(size - 1, Math.max(0, q)) * size + Math.min(size - 1, Math.max(0, p))) * 4 + z];
      return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
    // The plain color of the clean part of the label, for between its letters
    const plain = [[], [], []]; for (let r = 0.1; r < 0.31; r += 0.01) for (let a = from; a < from + span; a += 0.05) { const p = [0, 1, 2].map(z => pixel(a, r * R, z)); if (Math.max(...p) - Math.min(...p) < 16) p.forEach((v, z) => plain[z].push(v)); }
    const paper = plain[0].length > 60 && plain.map(l => l.sort((a, b) => a - b)[l.length >> 1]);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const dx = i + 0.5 - R, dy = j + 0.5 - R, r = Math.hypot(dx, dy) / R, k = (j * size + i) * 4; if (r > 1 || r < 0.05 || !o[k + 3]) continue;
      const past = ((Math.atan2(dy, dx) - from - span) % full + 2 * full) % full; if (past >= gone) continue; // from the end of the clean part
      const soft = ease(Math.min(past, gone - past) / 0.05);
      if (r > 0.345) { const m = ease((past / gone - 0.35) / 0.3); let v = [0, 1, 2].map(z => pixel(from + span - fold(past), r * R, z) * (1 - m) + pixel(from + fold(gone - past), r * R, z) * m);
        if (paper && r < 0.39 && Math.max(...v) - Math.min(...v) > 14) v = paper; // letters at the rim of the label
        for (let z = 0; z < 3; z++) o[k + z] = src[k + z] + (v[z] - src[k + z]) * soft; }
      else if (paper) { const tone = Math.max(src[k], src[k + 1], src[k + 2]) - Math.min(src[k], src[k + 1], src[k + 2]), m = soft * (1 - ease((tone - 16) / 26)); for (let z = 0; z < 3; z++) o[k + z] = src[k + z] + (paper[z] - src[k + z]) * m; }
    }
    x.putImageData(im, 0, 0); return c;
  }
  function mend(c, line) {
    if (line.span) return clearUp(c, line);
    const size = c.width, turned = new OffscreenCanvas(size, size), t = turned.getContext("2d"), R = size / 2, x = c.getContext("2d");
    t.translate(size, size); t.rotate(Math.PI); t.drawImage(c, 0, 0); t.setTransform(1, 0, 0, 1, 0, 0);
    // Only behind the line, with a soft border
    const from = line.s - 0.07, to = line.s - 0.02, g = t.createLinearGradient(R + from * R * line.u, R + from * R * line.v, R + to * R * line.u, R + to * R * line.v);
    g.addColorStop(0, "transparent"); g.addColorStop(1, "#000"); t.globalCompositeOperation = "destination-in"; t.fillStyle = g; t.fillRect(0, 0, size, size);
    t.globalCompositeOperation = "destination-out"; t.beginPath(); t.arc(R, R, R * 0.345, 0, 7); t.fill(); // the label can't be turned
    x.drawImage(turned, 0, 0); return c;
  }
  // The record as it is shown: larger than the one that was judged, and otherwise left as the photo is.
  // Stronger corrections (glare, local contrast, color, more sharpening) were tried and looked artificial, with halos and grain.
  function finish(img, d, px, line) {
    const size = FULL, c = line ? mend(cutDisc(img, d, size), line) : cutDisc(img, d, size), x = c.getContext("2d", { willReadFrequently: true }), im = x.getImageData(0, 0, size, size), o = im.data, luma = k => 0.3 * o[k] + 0.59 * o[k + 1] + 0.11 * o[k + 2];
    // The softness that enlarging adds, taken back a little
    const soft = new OffscreenCanvas(size, size), y = soft.getContext("2d", { willReadFrequently: true }); y.filter = `blur(${Math.max(0.8, size / px * 0.8)}px)`; y.drawImage(c, 0, 0);
    giveBack(c); const b = y.getImageData(0, 0, size, size).data, bars = new Uint32Array(256); let n = 0;
    for (let k = 0; k < o.length; k += 4) if (o[k + 3]) { bars[luma(k) | 0]++; n++; }
    // A flat photo gets slightly deeper blacks and lighter whites, the same for every pixel
    const at = q => { let t = 0; for (let v = 0; v < 256; v++) if ((t += bars[v]) >= n * q) return v; return 255; };
    const low = at(0.01), high = at(0.99), dark = Math.min(14, Math.max(0, low - 14) * 0.5), gain = Math.min(line?.span ? 1.2 : 1.1, Math.max(1, 240 / Math.max(1, high - dark)));
    for (let k = 0; k < o.length; k += 4) if (o[k + 3]) {
      const e = b[k + 3] === 255 ? Math.max(-10, Math.min(10, 0.35 * (luma(k) - 0.3 * b[k] - 0.59 * b[k + 1] - 0.11 * b[k + 2]))) : 0;
      for (let z = 0; z < 3; z++) o[k + z] = (o[k + z] + e - dark) * gain;
    }
    giveBack(soft, b);
    const out = new OffscreenCanvas(size, size); out.getContext("2d").putImageData(im, 0, 0); giveBack(o); return out;
  }
  // A quick look at a small preview, to know which photos are worth loading. Not strict: null only if it can't be a record.
  async function peek(blob, picture) {
    if (picture === CLEAR) picture = false;
    const img = await createImageBitmap(new Blob([blob])), d = findDisc(img, 110); if (!d || d.outer < 0.6) return null;
    const w = img.width, near = { x: d.x / w, y: d.y / w, r: (d.a + d.b) / 2 / w };
    if (picture) return { score: d.outer * 2, near };
    if (d.inner < 0.55) return d.outer >= 0.93 ? { score: 0.2, near: null } : null; // it can be a close-up of the label
    return { score: d.score - Math.min(0.6, 2 * busyness(cutDisc(img, d, 200), 200)), near };
  }
  // Runs findDisc and cutDisc on one photo. px: how wide the record is in the photo. dark: black vinyl.
  async function examine(blob, picture, near) {
    const glassy = picture === CLEAR; if (glassy) picture = false;
    const size = SIZE, img = await createImageBitmap(new Blob([blob])), good = d => d && (d.outer >= 0.84 || (d.outer >= 0.5 && d.inner >= 0.9)); let d = findDisc(img, 260, near); if (!good(d) && near) d = findDisc(img); if (!good(d)) throw new Error(`no whole record${d ? ` (edge ${d.outer.toFixed(2)}, label ${d.inner.toFixed(2)})` : ""}`);
    if (!d.ok) { d.lx = d.x; d.ly = d.y; } // no label to center on
    const c = cutDisc(img, d), x = c.getContext("2d"), px = Math.round(2 * Math.min(d.a, d.b)); let im = x.getImageData(0, 0, size, size), o = im.data, line = null;
    const hole = hasHole(o, size); let busy = busyness(c, size);
    if (!picture && hole >= 15 && d.inner >= 0.9 && d.outer < 0.95 && (line = sleeveLine(c, size, d.outer))) { mend(c, line); im = x.getImageData(0, 0, size, size); o = im.data; busy = busyness(c, size); }
    if (glassy && !line && hole >= 15 && d.outer >= 0.95 && (line = showsThrough(c, size))) { mend(c, line); im = x.getImageData(0, 0, size, size); o = im.data; busy = busyness(c, size); }
    // No whole record, but its real label: that goes on black vinyl, which is drawn. px: as wide as the record would be.
    if (!picture && !line && !isRecord(d, busy, hole, picture, printed(o, size), 0)) {
      let e = d, cut = c; if (d.lx !== d.x || d.ly !== d.y) { e = { ...d, lx: d.x, ly: d.y }; cut = cutDisc(img, e); }
      const p = cut.getContext("2d").getImageData(0, 0, size, size).data, wide = Math.round(px / 0.331);
      if (wide >= 400 && isLabel(p, size, e)) {
        let all = 0, vivid = 0; for (let j = 0; j < size; j += 9) for (let i = 0; i < size; i += 9) { const r = Math.hypot(i - size / 2, j - size / 2) / (size / 2), k = (j * size + i) * 4; if (r < 0.15 || r > 0.9) continue; all++; if (Math.max(p[k], p[k + 1], p[k + 2]) - Math.min(p[k], p[k + 1], p[k + 2]) > 70) vivid++; }
        const black = [25, 25, 27], out = pressCover(cut, { base: black, inks: [black] }, "label", 0, 7, FULL);
        return { image: await out.convertToBlob({ type: "image/webp", quality: 0.94 }), score: d.score, clear: 0, px: Math.min(FULL, wide), dark: true, drawn: true, label: vivid > 0.4 * all, seen: new Uint8ClampedArray([25, 25, 27, 255]) };
      }
    }
    if (!(line && busy < 0.2) && !isRecord(d, busy, hole, picture, printed(o, size), hasHole(o, size, false))) throw new Error(`${d.outer < 0.84 ? "no whole record" : hole ? "not vinyl" : "no hole"} (edge ${d.outer.toFixed(2)}, label ${d.inner.toFixed(2)}, detail ${busy.toFixed(2)}, hole ${Math.round(hole)})`);
    let n = 0, light = 0, color = 0;
    for (let j = 0; j < size; j += 6) for (let i = 0; i < size; i += 6) {
      const r = Math.hypot(i - size / 2, j - size / 2) / (size / 2); if (r < 0.42 || r > 0.93) continue;
      const k = (j * size + i) * 4, hi = Math.max(o[k], o[k + 1], o[k + 2]), lo = Math.min(o[k], o[k + 1], o[k + 2]); n++; light += (hi + lo) / 2; color += hi - lo;
    }
    const tiny = new OffscreenCanvas(48, 48), t = tiny.getContext("2d", { willReadFrequently: true }), seen = []; t.imageSmoothingQuality = "high"; t.drawImage(c, 0, 0, 48, 48); const q = t.getImageData(0, 0, 48, 48).data;
    for (let j = 0; j < 48; j++) for (let i = 0; i < 48; i++) { const r = Math.hypot(i - 23.5, j - 23.5) / 24, k = (j * 48 + i) * 4; if (r < 0.92 && (picture || r > 0.4)) seen.push(q[k], q[k + 1], q[k + 2], 255); }
    const dull = light / n < 75 && color / n < 28;
    // Whether the label is in a clear color, like the red one of Random Access Memories
    let inside = 0, bright = 0;
    for (let j = 0; j < 48; j++) for (let i = 0; i < 48; i++) { const r = Math.hypot(i - 23.5, j - 23.5) / 24, k = (j * 48 + i) * 4; if (r < 0.06 || r > 0.28) continue; inside++; if (Math.max(q[k], q[k + 1], q[k + 2]) - Math.min(q[k], q[k + 1], q[k + 2]) > 70) bright++; }
    // How much fine detail the photo has, and how much of it is burnt out, to choose between photos of the same pressing
    const fine = new OffscreenCanvas(size, size), y = fine.getContext("2d", { willReadFrequently: true }); y.filter = `blur(${1.5 * size / Math.min(px, size)}px)`; y.drawImage(c, 0, 0);
    const b = y.getImageData(0, 0, size, size).data; let detail = 0, burnt = 0; n = 0;
    for (let k = 0; k < o.length; k += 28) if (b[k + 3] === 255) { n++; detail += Math.abs(o[k + 1] - b[k + 1]); if (Math.min(o[k], o[k + 1], o[k + 2]) > 248) burnt++; }
    const clear = 0.3 * Math.min(1, detail / n / 8) - Math.min(0.5, burnt / n);
    // The label in rings, to tell the two sides of a record apart
    const rings = []; for (const r of [0.1, 0.16, 0.22, 0.28]) for (let a = 0; a < 72; a++) { const k = (Math.round(size / 2 * (1 + r * Math.sin(a * Math.PI / 36))) * size + Math.round(size / 2 * (1 + r * Math.cos(a * Math.PI / 36)))) * 4; rings.push(b[k], b[k + 1], b[k + 2]); }
    giveBack(fine, b, o, c);
    const out = finish(img, d, px, line);
    return { image: await out.convertToBlob({ type: "image/webp", quality: 0.94 }), score: d.score, clear, px, dark: !picture && dull, label: !picture && bright > 0.4 * inside, face: picture && q, rings, mended: !!line, seen: Uint8ClampedArray.from(seen) };
  }
  // Photos wait in one line, those of the most wanted pressing first
  // The workers end after a short rest, and every so often in between. What they had in memory is freed only then for sure:
  // Chromium cleans up late there, and each photo takes tens of megabytes while it is checked.
  const REST = 8000, TURNS = 25;
  // In a worker: photos and drawing areas are given back as soon as a job is done
  const TIDY = `const used=[];{const C=OffscreenCanvas,b=createImageBitmap;self.OffscreenCanvas=class extends C{constructor(w,h){super(w,h);used.push(this)}};self.createImageBitmap=async(...a)=>{const i=await b(...a);used.push(i);return i}}
    for(const k of['getImageData','createImageData']){const P=OffscreenCanvasRenderingContext2D.prototype,f=P[k];P[k]=function(...a){const i=f.apply(this,a);used.push(i.data);return i}}
    ${giveBack};const G=OffscreenCanvas.prototype.getContext;OffscreenCanvas.prototype.getContext=function(t,o){return G.call(this,t,{...o,willReadFrequently:true})};const tidy=()=>{for(const o of used.splice(0))try{giveBack(o)}catch{}};`;
  const crew = [], line = []; let broken = false, hire = null, atOnce = 0, resting = 0;
  const slow = job => (job.small ? peek : examine)(job.blob, job.picture, job.near).then(job.done, e => job.done({ no: e.message }));
  // All of them only until the album that plays has a record. The others to choose from can take longer, and what isn't about that
  // album longer still.
  const most = () => !song || (check && !check.ready) ? atOnce : !searches.has(song.id) ? 1 : choices.some(o => !o.made) ? Math.min(2, atOnce) : atOnce;
  function hand() {
    if (broken) return line.splice(0).forEach(slow);
    clearTimeout(resting);
    while (line.length) {
      if (!line[0].wanted()) { line.shift().done(null); continue; }
      if (crew.filter(w => w.job).length >= most()) return;
      let w = crew.find(w => !w.job); if (!w) { try { crew.push(w = hire()); } catch { broken = true; return hand(); } }
      w.job = line.shift(); w.turns = (w.turns || 0) + 1; w.postMessage([w.job.blob, w.job.small, w.job.picture, w.job.near]);
    }
    if (!crew.some(w => w.job)) resting = setTimeout(() => { for (const w of crew.splice(0)) w.terminate(); }, REST);
  }
  const leave = w => { const n = crew.indexOf(w); if (n >= 0) crew.splice(n, 1); w.terminate(); };
  try {
    const code = `${TIDY}const SIZE=${SIZE},FULL=${FULL},CLEAR="${CLEAR}",document={createElement:()=>new OffscreenCanvas(1,1)};${findDisc};${cutDisc};${busyness};${hasHole};${printed};${isLabel};${pressCover};${isRecord};${sleeveLine};${showsThrough};${clearUp};${mend};${finish};${peek};${examine};const asText=${asText};
      onmessage=async({data:[blob,small,picture,near]})=>{let out;try{out=await(small?peek:examine)(blob,picture,near);if(out?.image)out.image=await asText(out.image)}catch(e){out={no:e.message}}postMessage(out);tidy()}`;
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    atOnce = Math.max(2, Math.min(3, (navigator.hardwareConcurrency || 4) - 2));
    hire = () => { const w = new Worker(url);
      w.onmessage = ({ data }) => { const job = w.job; w.job = null; if (w.turns >= TURNS) leave(w); job?.done(data); hand(); };
      w.onerror = () => { broken = true; if (w.job) slow(w.job); w.job = null; hand(); }; return w; };
  } catch { broken = true; }
  const inspect = (blob, rank, wanted, picture, near, small, refused) => new Promise(done => { const at = line.findIndex(j => j.rank > rank); line.splice(at < 0 ? line.length : at, 0, { blob, rank, wanted, small, picture, near, done: o => { if (o?.no) refused?.(o.no); done(o?.no ? null : o); } }); hand(); });

  const calls = []; // Discogs allows 60 a minute, in any rhythm
  async function discogs(path, params) {
    const token = ls.get("token"); if (!token) throw new Error("token");
    for (;;) { while (calls.length && performance.now() - calls[0] > 61e3) calls.shift(); if (calls.length < 54) break; await new Promise(r => setTimeout(r, 500)); }
    calls.push(performance.now());
    const r = await fetch(`https://api.discogs.com${path}?${new URLSearchParams({ ...params, token })}`, { signal: AbortSignal.timeout(15e3) });
    if (r.status === 401) throw new Error("badtoken"); if (r.status === 429) throw new Error("busy");
    if (!r.ok) throw new Error(r.status === 404 ? "gone" : "discogs"); return r.json();
  }
  // Several photos of one pressing take one request. asked: when Discogs was, as its photos may be shown for six hours from then.
  const releases = new Map();
  function release(id) {
    const known = releases.get(id); if (known && Date.now() - known.asked < 10 * 60e3) return known.answer;
    const asked = Date.now(), answer = discogs("/releases/" + id, {}).then(rel => ({ rel, asked })); answer.catch(() => releases.delete(id));
    releases.delete(id); releases.set(id, { asked, answer }); if (releases.size > 40) releases.delete(releases.keys().next().value); return answer;
  }
  const clean = s => s.replace(/\s*[([][^)\]]*(deluxe|remaster|edition|version|expanded|anniversary|bonus|explicit|mono|stereo)[^)\]]*[)\]]/gi, "")
    .replace(/\s+-\s+(single|ep|.*remaster.*|.*edition.*)$/i, "").trim();
  const plain = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s\(\d+\)/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").replace(/\b(the|and)\b/g, " ").replace(/ +/g, " ").trim() || s.toLowerCase();
  // Colored pressings come first: in the cover's colors, then the most owned. Black ones are for when no colored one has a usable photo.
  const COLORS = /\b(graphite|red|blue|green|yellow|orange|purple|violet|pink|white|cream|ivory|bone|gold|golden|silver|bronze|copper|gr[ae]y|smoke|clear|transparent|translucent|turquoise|teal|aqua|cyan|mint|olive|lime|amber|brown|tan|beige|magenta|lavender|lilac|maroon|burgundy|crimson|coral|peach|colou?red|(multi|tri|two|three|dual)[- ]?(colou?r|tone)(ed)?|marbled?|splatter|swirl|galaxy|tie-dye|glitter|glow|smoky|opaque)\b/i;
  const textOf = r => (r.formats || []).flatMap(f => [f.text, ...(f.descriptions || [])]).filter(Boolean).join(", ");
  // What the photo check has to know about a pressing: whether the release says that it is a picture disc or plain clear vinyl
  const look = text => isPicture(text) || (/\b(clear|transparent|crystal)\b/i.test(text || "") && !flair(text) && !/\b(black|red|blue|green|yellow|orange|purple|pink|gold|smoke|amber|brown|violet|teal)\b/i.test(text) && CLEAR);
  const isPicture = text => /\b(picture|pic)[ -]?dis[ck]\b|\bzoetrope\b/i.test(text || "");
  // How special a pressing looks: 3 a picture on the whole record, 2 several colors, 1 one color with a pattern, 0 one plain color
  const flair = text => { text = (text || "").replace(/([a-z]+ ?[/&+] ?)?[a-z]+ (labels?|sleeves?|stickers?|print|text|letter(s|ing)?|obi)\b/gi, ""); if (isPicture(text)) return 3;
    const colors = new Set(text.toLowerCase().match(/[a-z]+/g)?.filter(w => Object.hasOwn(HUES, w)).map(w => HUES[w]));
    if (/splatter|swirl|split|tie[ -]?dye|cornetto|starburst|sunburst|pinwheel|liquid|colou?r[ -]?in[ -]?colou?r|(tri|multi|two|three)[ -]?(colou?r|tone)|\b(quad|half)\b|butterfly|stripe|kaleidoscope/i.test(text) || (colors.size > 1 && /[/&+,]|\b(and|with|w|on|in)\b/i.test(text))) return 2;
    return /marble|smok|galaxy|glitter|glow|cloud|nebula|haze|mist|eco[ -]?mix/i.test(text) ? 1 : 0; };
  const isColored = r => isPicture(textOf(r)) || (r.formats || []).some(f => COLORS.test((f.text || "").replace(/\b(clear|opaque|white|gold|silver|red|blue|green|yellow|orange) (labels?|sleeves?|vinyl labels?|stamps?|stickers?|print|text|letters)\b/gi, "").replace(/[^,;/&+]*\bblack\b[^,;/&+]*/gi, m => m.replace(/\b(opaque|solid|translucent|transparent|clear|ice|glitter|smoky?|marbled?|galaxy|swirl)\b/gi, ""))));
  // ---------- which pressing suits the cover ----------
  // Discogs and MusicBrainz name the colors, so this needs no extra photos
  const HUES = { red: "c4161c", crimson: "a01028", maroon: "6a1020", burgundy: "6a1028", coral: "ff7058", orange: "f07818", amber: "e89020", copper: "b06838", bronze: "a07038", brown: "6e4426", tan: "c8a070", beige: "e0cfaa", peach: "f8b890",
    yellow: "f2d420", gold: "d0a030", golden: "d0a030", lime: "a4d820", green: "209040", olive: "707028", mint: "a0e0c0", teal: "108080", turquoise: "30c0b8", aqua: "50c8d8", cyan: "30c0e0", blue: "1c50b8", purple: "6c30a0", violet: "7838b0",
    lavender: "b8a0e0", lilac: "c0a0d8", magenta: "d020a0", pink: "f080a8", white: "f2f2f0", cream: "f2e8cc", ivory: "f2ecd8", bone: "e6dcc4", silver: "b8bcc0", grey: "808488", gray: "808488", smoke: "707478", smoky: "707478", graphite: "505458", black: "141414" };
  const lab = ([r, g, b]) => { // Oklab: distances there match how different two colors look
    const [R, G, B] = [r, g, b].map(v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const l = Math.cbrt(0.4122 * R + 0.5363 * G + 0.0515 * B), m = Math.cbrt(0.2119 * R + 0.6807 * G + 0.1074 * B), s = Math.cbrt(0.0883 * R + 0.2817 * G + 0.63 * B);
    return [0.2105 * l + 0.7936 * m - 0.0041 * s, 1.978 * l - 2.4286 * m + 0.4506 * s, 0.026 * l + 0.7828 * m - 0.8087 * s]; };
  const NAMED = Object.fromEntries(Object.entries(HUES).map(([k, v]) => [k, lab([0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16)))]));
  // Light and dark matter less than hue: photos are lit in all kinds of ways
  const apart = (a, b) => Math.hypot(0.35 * (a[0] - b[0]), a[1] - b[1], a[2] - b[2]);
  // An average of many shades comes out dull, so give it back some color. Grey stays grey, and pastels stay pale.
  const vivid = ([l, a, b]) => { const c = Math.hypot(a, b), k = l > 0.8 || c < 0.03 ? 1 : Math.max(1, Math.min(1.9, 0.14 / c)); return [l, a * k, b * k]; };
  // The picture if it is there in time. One that comes later is given back.
  const soonOr = (picture, ms) => new Promise(r => { let late = false; const t = setTimeout(() => { late = true; r(null); }, ms); picture.then(i => { clearTimeout(t); late ? i && giveBack(i) : r(i); }, () => r(null)); });
  async function coverColors({ art: url, id }) {
    const kept = async () => { const own = await load("art:" + id); return own && rvLoadArtwork(own); };
    const img = url && (await soonOr(rvLoadArtwork(url), 1500) || await kept()); if (!img) return [];
    const c = document.createElement("canvas"); c.width = c.height = 96; const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, 96, 96); giveBack(img);
    const small = new OffscreenCanvas(48, 48), y = small.getContext("2d", { willReadFrequently: true }); y.imageSmoothingQuality = "high"; y.drawImage(c, 0, 0, 48, 48); const art = y.getImageData(0, 0, 48, 48).data;
    const d = x.getImageData(0, 0, 96, 96).data, main = rvMainColors(d).map(p => ({ lab: vivid(lab(p.rgb)), share: p.share }));
    let area = 0; for (let i = 0; i < d.length; i += 4) if (Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]) > 70) area += 4 / d.length;
    // Nearly all of it in one strong color, like brat: then the record has to have that color
    if (main.length) return Object.assign(main, { art, strong: area > 0.6 && main[0].share > 0.8 });
    const sum = [0, 0, 0]; for (let i = 0; i < d.length; i++) if (i % 4 < 3) sum[i % 4] += d[i]; // a grey cover
    return Object.assign([{ lab: lab(sum.map(v => v / (d.length / 4))), share: 1 }], { art });
  }
  // 0 for a pressing in the cover's colors, 1, 2, … the further off it is. In between for "marbled" and the like.
  // Those in the cover's colors first, and among them the most special ones
  const taste = (text, cover) => { const far = isPicture(text) ? 0 : mismatch(text, cover); return (far > 1 ? 100 : 0) + 10 * (3 - flair(text)) + far; };
  function mismatch(text, cover) {
    const named = [...new Set((text || "").toLowerCase().match(/[a-z]+/g))].map(w => Object.hasOwn(NAMED, w) && NAMED[w]).filter(Boolean);
    if (!cover.length) return 0; if (!named.length) return 1;
    const far = n => Math.min(...cover.map(c => apart(n, c.lab) + 0.08 * (1 - c.share / cover[0].share)));
    return Math.min(3, Math.floor(named.reduce((t, n) => t + far(n), 0) / named.length / 0.09));
  }
  // The same for the photo itself, as names can be missing or misleading: whether the record looks unlike the cover
  function unlike(seen, cover) {
    if (!cover.length) return false;
    let own = rvMainColors(seen).map(p => ({ lab: vivid(lab(p.rgb)), share: p.share }));
    if (!own.length) { const sum = [0, 0, 0]; for (let i = 0; i < seen.length; i++) if (i % 4 < 3) sum[i % 4] += seen[i]; own = [{ lab: lab(sum.map(v => v / (seen.length / 4))), share: 1 }]; }
    return own.reduce((t, o) => t + o.share * Math.min(...cover.map(c => apart(o.lab, c.lab))), 0) / own.reduce((t, o) => t + o.share, 0) > 0.16;
  }
  // A picture disc can show anything, such as the band. It fits if its art is on the cover, or if both are in the same strong colors.
  // The art can be turned, cut off or smaller, so the cover is laid over it in all those ways.
  function pictureFits(face, seen, cover) {
    if (!cover.art || !face) return !unlike(seen, cover);
    const N = 32, art = cover.art, W = 48, pts = [], mean = [0, 0, 0];
    for (let i = 0; i < W * W * 4; i++) if (i % 4 < 3) mean[i % 4] += art[i] / (W * W);
    const at = (img, x, y, z, out) => { // -1 … 1 across, smoothed between pixels
      const X = (x + 1) * W / 2 - 0.5, Y = (y + 1) * W / 2 - 0.5; if (out && (X < -0.5 || Y < -0.5 || X > W - 0.5 || Y > W - 0.5)) return mean[z];
      const cl = v => Math.max(0, Math.min(W - 1, v)), a = Math.floor(X), b = Math.floor(Y), u = X - a, v = Y - b, g = (i, j) => img[(cl(j) * W + cl(i)) * 4 + z];
      return (g(a, b) * (1 - u) + g(a + 1, b) * u) * (1 - v) + (g(a, b + 1) * (1 - u) + g(a + 1, b + 1) * u) * v; };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = (i + 0.5) * 2 / N - 1, y = (j + 0.5) * 2 / N - 1, r = Math.hypot(x, y); if (r > 0.12 && r < 0.92) pts.push([x, y]); }
    const even = list => { let sum = 0; for (let z = 0; z < 3; z++) { const m = list[z].reduce((t, v) => t + v, 0) / list[z].length; list[z] = list[z].map(v => { v -= m; sum += v * v; return v; }); } return Math.sqrt(sum) + 1e-6; };
    const covers = [1, 0.85, 0.7, 1.15].map(k => { const l = [0, 1, 2].map(z => pts.map(([x, y]) => at(art, x * k, y * k, z, true))); return { l, size: even(l) }; });
    for (let a = 0; a < 36; a++) { const c = Math.cos(a * Math.PI / 18), s = Math.sin(a * Math.PI / 18), l = [0, 1, 2].map(z => pts.map(([x, y]) => at(face, x * c - y * s, x * s + y * c, z))), size = even(l);
      for (const o of covers) { let sum = 0; for (let z = 0; z < 3; z++) for (let i = 0; i < pts.length; i++) sum += l[z][i] * o.l[z][i]; if (sum / size / o.size > 0.45) return true; } }
    const strong = d => { let t = 0; for (let i = 0; i < d.length; i += 4) t += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); return t / (d.length / 4); };
    return strong(seen) > 70 && strong(art) > 70 && !unlike(seen, cover);
  }
  // What the photo itself says about how well the record suits the cover
  const suits = (o, cover) => { o.off = unlike(o.seen, cover); o.wrong = !!o.face && !pictureFits(o.face, o.seen, cover); delete o.face; delete o.seen; return o; };
  const SMALL = 230; // a record this few pixels wide looks bad on screen
  const SHARP = 400;
  const kind = o => o.px < SMALL ? 2 : o.wrong ? 1.5 : o.dark ? (o.label ? 0.9 : 1) + (o.drawn ? 0.05 : 0) : 0;
  // Real pixels across the record, in steps: 3 is about the best Discogs gives, as its photos are 600 pixels at most, 4 is for the archive's
  const size = o => Math.min(4, o.px / 150 | 0);
  // In color before black, a photo of the whole record before a real label on drawn vinyl, black with a label in color before the rest, then picture discs with other pictures. The cover's colors before others, sharp before soft, then the more special record, the larger photo and the most popular pressing
  const order = (a, b) => kind(a) - kind(b) || !!a.off - !!b.off || (b.px >= SHARP) - (a.px >= SHARP) || (b.flair || 0) - (a.flair || 0) || size(b) - size(a) || a.rank - b.rank || b.score + b.px / 600 - a.score - a.px / 600;
  // How long the steps of the last search took, for the problem report
  // Each search has its own log, as the one for the next album can run at the same time
  const newLog = () => { const started = performance.now(), took = [], tried = {}, looked = new Map(); // looked: release -> its format and what became of its photos
    return { took, tried, looked, count: (what, n = 1) => { tried[what] = (tried[what] || 0) + n; },
      step: name => { if (!took.some(t => t[0] === name)) took.push([name, Math.round(performance.now() - started) / 1000]); } }; };
  const summary = log => Object.entries(log.tried).map(([k, n]) => `${n} ${k}`).join(", ");
  // The photos of a release are in order, the first side before the second. The second has to be clearly better.
  const FIRST_SIDE = 0.2;
  // Whether two photos show the same side: the labels look alike once one of them is turned to fit
  function sameSide(a, b) {
    if (!a?.rings || !b?.rings) return false;
    const even = l => { const m = [0, 1, 2].map(z => l.reduce((t, v, i) => i % 3 === z ? t + v : t, 0) * 3 / l.length); l = l.map((v, i) => v - m[i % 3]); const n = Math.hypot(...l) + 1e-6; return l.map(v => v / n); };
    const p = even(a.rings), q = even(b.rings);
    for (let turn = 0; turn < 72; turn++) { let sum = 0; for (let i = 0; i < p.length; i++) { const ring = i / 216 | 0; sum += p[i] * q[ring * 216 + (i - ring * 216 + turn * 3) % 216]; } if (sum > SAME) return true; }
    return false;
  }
  const SAME = 0.6;
  // The photos of a release usually start with side A. So if that one is about as good as the other side, it is the one to show.
  const front = (o, others) => o.archive || o.made ? null : others.filter(c => c.from[0] === o.from[0] && c.from[1] < o.from[1] && kind(c) === 0 && !c.mended && (o.off === undefined || !!c.off <= !!o.off) && c.px >= SHARP && c.px >= 0.8 * o.px && !sameSide(c, o)).sort((a, b) => a.from[1] - b.from[1])[0];
  const lost = new Set(), unsure = new Set(); // releases with a photo that didn't load, and their albums
  // The records among a release's photos. The previews are looked at first, so only one or two photos have to be loaded.
  async function photosOf(id, rank, wanted, only, log = newLog()) {
    const { step, count } = log, { rel, asked } = await release(id), got = [], picture = look(textOf(rel)), colored = isColored(rel); step("release");
    let photos = (rel.images || []).slice(0, 20).map((m, n) => ({ ...m, n, score: 0 })).filter(m => m.uri && (only === undefined || m.n === only)), spare = [], sure = 0; const judged = new Set();
    const fine = o => !o.dark && !o.wrong && o.px >= SHARP;
    const seen = { format: textOf(rel) || "plain", all: photos.length, photos: [] }; log.looked.set(id, seen);
    if (only === undefined) { count("releases"); count("photos", photos.length); const square = m => m.width && Math.abs(m.width / m.height - 1) < 0.04;
      photos = (await Promise.all(photos.map(async m => {
        if (!m.uri150) return m;
        let file; try { file = await download(m.uri150, 4000); } catch { return m; } // judge the photo itself
        const o = await inspect(file, rank, wanted, picture, null, true); if (!o && m.n) { spare.push(m); log.keep?.(file, `${id} ${m.n + 1} preview`, 0); }
        // Previews are square, so they show only a part of a wide or tall photo
        return o && { ...m, score: o.score, near: square(m) ? o.near : null };
      }))).filter(Boolean).sort((a, b) => b.score - a.score || a.n - b.n);
      // Pictures of the sleeve can look good as a preview too, so what is left out here is only what is far behind
      for (let i = 1; i < photos.length; i++) if (photos[i].n < photos[i - 1].n && photos[i - 1].score - photos[i].score < FIRST_SIDE) [photos[i - 1], photos[i]] = [photos[i], photos[i - 1]];
      // A preview can cut a record off or be too coarse. Where no other photo shows one, those are looked at after all, wide and tall ones first.
      photos = photos.slice(0, 8); sure = photos.length;
      photos = [...photos, ...spare.sort((a, b) => square(a) - square(b) || a.n - b.n).slice(0, 10)]; }
    step("previews checked");
    let need = wanted, pending = null;
    const judge = async (m, found) => { judged.add(m.n); try {
      let file, no = false; try { file = await download(m.uri); } catch { count("not loaded"); lost.add(rel.id); return; } step("photo loaded"); const o = await inspect(file, rank, () => need(), picture, m.near, false, why => { no = true; count(why.split(" (")[0]); seen.photos.push(`${m.n + 1} ${why}`); log.keep?.(file, `${m.n + 1} ${why.replace(/[a-z]+ (?=\d)/g, m => m[0])}`, 1); }); if (!o) { if (!no) judged.delete(m.n); return; }
      // Vinyl in color can't be told from its label
      if (o.drawn && colored) { count("only the label"); seen.photos.push(`${m.n + 1} only the label`); return; } step("record found"); seen.photos.push(`${m.n + 1} ${o.drawn ? "LABEL ON BLACK" : o.dark ? "BLACK" : "OK"} ${o.px}px`); log.keep?.(file, `${id} ${m.n + 1} ${o.px}px`, 2);
      if (log.cover) suits(o, log.cover); if (o.wrong) seen.photos.push(`${m.n + 1} picture doesn't match the cover`);
      got.push({ url: await asText(o.image), at: asked, score: o.score + o.clear, px: o.px, dark: o.dark, label: o.label, drawn: o.drawn, off: o.off, wrong: o.wrong, rings: o.rings, mended: o.mended, rank, link: rel.uri, from: [id, m.n], name: (rel.formats || []).map(f => f.text).find(Boolean) || (picture === true ? "Picture disc" : "") });
      found?.(o);
    } catch (e) { count(`failed: ${String(e?.message || e).slice(0, 60)}`); } };
    for (let i = 0; i < photos.length && wanted() && !(got.some(o => !o.drawn) && i >= sure && only === undefined); i += 2) {
      let enough; const good = new Promise(r => enough = r);
      pending = Promise.all(photos.slice(i, i + 2).map(m => judge(m, o => { if (fine(o)) m === photos[i] ? enough() : setTimeout(enough, 2500); }))); // not whichever loads first, or the choice would change from day to day
      await Promise.race([good, pending]);
      const lead = got.find(o => o.from[1] === photos[i].n && fine(o)); if (lead) lead.score += 2;
      if (got.some(fine)) break;
    }
    // Every photo gets a reason: the rest was left out because of the preview, or wasn't needed any more
    if (only === undefined) { const left = spare.filter(m => !judged.has(m.n)).length, rest = seen.all - judged.size - left; if (left) count("no record in the small preview", left); if (rest) count("not needed", rest);
      if (left || rest) seen.photos.push(`${left} no record in the preview, ${rest} not needed`); }
    // The other side, once there is time for it. Returns the records that were added. One photo of each side is enough.
    got.turnOver = async alive => {
      const before = new Set(got), one = got.filter(fine).sort((a, b) => b.score - a.score)[0]; if (only !== undefined || !one) return [];
      need = alive; await pending; const other = () => got.some(o => o !== one && fine(o) && !sameSide(o, one));
      for (const m of photos.filter(m => !judged.has(m.n)).slice(0, OTHER_SIDE)) { if (!alive() || other()) break; await judge(m); if (judged.has(m.n)) { const why = spare.includes(m) ? "no record in the small preview" : "not needed"; if (log.tried[why]) log.tried[why]--; } }
      const keep = [one]; for (const o of got.filter(o => o !== one && !o.drawn).sort((a, b) => fine(b) - fine(a) || b.score - a.score)) if (!keep.some(k => sameSide(k, o))) keep.push(o);
      got.splice(0, got.length, ...keep.slice(0, 2)); return got.filter(o => !before.has(o));
    };
    return got;
  }
  const OTHER_SIDE = 3; // so many more photos are loaded to find it
  // "After Hours (Remixes)" is not "After Hours"
  const OTHERS = /\b(remix(es|ed)?|instrumentals?|live|karaoke|tribute|demos?|acoustic|unplugged|sessions?)\b/g;
  const EDITION = /^(\d+(st|nd|rd|th)?\b|anniversary|deluxe|expanded|legacy|special|limited|super|collector|remaster|edition|version|it s|oknotok|mnesia)/;
  // "Radiohead - Kid A = キッドA" -> the names after the artist
  const titles = t => clean((t || "").slice((t || "").indexOf(" - ") + 1).replace(/^- /, "")).split(/ [=/] /).map(plain);
  const sameAlbum = (title, album) => (title.match(OTHERS) || []).every(w => album.includes(w));
  // "Hotel & Casino" is "Hotel + Casino" elsewhere, and "Hotel and Casino" in a third place. Searches take the sign as written,
  // so Discogs is asked without it, and MusicBrainz for all three.
  const JOINT = /\s*[&+]\s*|\s+and\s+/gi;
  const unjoined = t => t.replace(JOINT, " ").trim() || t;
  const spellings = t => [...new Set([t, ...(unjoined(t) === t ? [] : [" & ", " + ", " and "].map(j => t.replace(JOINT, j).trim()))])];
  // Calls onFirst as soon as the best record is known. The rest is for "Try another photo".
  async function searchDiscogs(song, alive, art, onFirst, onlyBlack) {
    const album = clean(song.album);
    const ask = (names, page) => discogs("/database/search", { type: "release", format: "Vinyl", ...names, per_page: 100, ...(page && { page }) });
    let names = { artist: unjoined(song.artist), release_title: unjoined(album) }, found = await ask(names);
    if (!found.results?.length && (names.artist !== song.artist || names.release_title !== album)) found = await ask(names = { artist: song.artist, release_title: album });
    song.log.count("pressings", found.pagination?.items || 0); song.log.step("search"); const cover = song.log.cover = await art, want = plain(album), who = plain(song.artist);
    // Albums with very many pressings have them on more pages. The special ones are often far back.
    const pages = Math.min(4, Math.ceil((found.pagination?.items || 0) / 100));
    const more = (await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => ask(names, i + 2).catch(() => null)))).flatMap(p => p?.results || []);
    const seen = new Set(), named = [...(found.results || []), ...more].filter(r => !seen.has(r.id) && seen.add(r.id)).filter(r => { const t = plain(r.title || ""); return t.includes(want) && t.includes(who) && sameAlbum(t, want + " " + who); });
    // The album itself, then its other editions. A longer title can be another album, so that is only for when there is nothing else.
    const itself = r => titles(r.title).includes(want), edition = r => titles(r.title).some(t => t.startsWith(want + " ") && EDITION.test(t.slice(want.length + 1)));
    const near = named.filter(r => itself(r) || edition(r)), all = (near.length ? near : named)
      .sort((a, b) => (b.community?.have || 0) - (a.community?.have || 0));
    // Bootlegs often carry other pictures than the album's
    const official = r => !/unofficial|test pressing|white label|\b7"|interview/i.test(textOf(r));
    if (onlyBlack) return all.filter(r => !isColored(r) && official(r)).slice(0, 14);
    const special = all.filter(r => isColored(r) && official(r) && (itself(r) || !isPicture(textOf(r)))).map(r => ({ r, at: taste(textOf(r), cover) + (itself(r) ? 0 : 50) })).sort((a, b) => a.at - b.at).map(o => o.r);
    const colored = special.slice(0, 7), hits = [...colored, ...all.filter(r => !isColored(r) && official(r)).slice(0, 14),
      // Unofficial ones in color at least carry the album's name
      ...all.filter(r => isColored(r) && !isPicture(textOf(r)) && /unofficial/i.test(textOf(r)) && itself(r)).slice(0, 4)];
    for (const r of hits) lost.delete(r.id);
    const results = hits.map(() => null); let first = null, next = 0;
    const best = () => {
      for (let i = 0; i < hits.length; i++) { const r = results[i]; if (!r) return null;
        if (i === colored.length) { const o = results.slice(0, i).flat().filter(o => kind(o) === 0).sort(order)[0]; if (o) return o; } // in color, but not the cover's
        const o = r[0]; if (o && (i < colored.length ? kind(o) === 0 && !o.off : kind(o) <= 1 && !o.drawn)) return o; }
      return results.flat().sort(order)[0] || null;
    };
    let hurry = 0; // once a good one is known, more popular ones get a moment to catch up
    const settleSoon = o => { if (!first && !hurry && kind(o) === 0 && !o.off && o.px >= SHARP) hurry = setTimeout(() => { if (!first && alive()) { first = results.flat().filter(Boolean).sort(order)[0]; onFirst([first]); } }, 1000); };
    const about = (photos, i) => { for (const o of photos) { o.flair = isColored(hits[i]) ? flair(textOf(hits[i])) : -1; o.far = taste(textOf(hits[i]), cover) % 10; } };
    const check = async i => {
      const special = isColored(hits[i]) ? flair(textOf(hits[i])) : -1, larger = () => first && size(first) < 3 && special >= first.flair;
      // Other pressings in color to switch to in the menu. The one that is shown stays.
      const few = () => i < colored.length && results.filter(r => r?.some(o => kind(o) === 0 && o.px >= SHARP)).length < CHOICES;
      if (first && !larger() && !few()) return;
      if (i >= colored.length + 4 && results.some(r => r?.some(o => !o.drawn))) { results[i] = []; if (!first && (first = best()) && alive()) onFirst([first]); return; } // the rest is only for albums without any
      const photos = await photosOf(hits[i].id, i, () => alive() && (!first || i <= first.rank || larger() || few()), undefined, song.log); about(photos, i); results[i] = photos.sort(order); song.more?.(photos);
      if (!first && (first = best()) && alive()) onFirst([first]);
      if (photos[0]) settleSoon(photos[0]);
    };
    // Four releases at a time. Once a record is found, only those that may have a larger photo of one as special, and a few to choose from
    await Promise.all([1, 2, 3, 4].map(async () => { while (alive() && next < hits.length) await check(next++); }));
    clearTimeout(hurry);
    // Then the other side of those, one after the other, as the record is on screen by now
    for (const i of results.keys()) { if (!alive()) break; const photos = results[i]; if (!photos?.turnOver) continue;
      const added = await photos.turnOver(alive); about(photos, i); if (photos.length) photos.sort(order); if (added.length) song.more?.(added); }
    if (!alive()) return null;
    hits.some(r => lost.has(r.id)) ? unsure.add(song.id) : unsure.delete(song.id);
    return first ? [first, ...results.flat().filter(o => o && o !== first).sort(order)].slice(0, MOST) : [];
  }
  // A larger photo of a record that is as special and about as close to the cover's colors. The first one gives way to it, once.
  const larger = (first, others) => others.filter(o => kind(o) === 0 && !!o.off <= !!first.off && (o.flair || 0) >= (first.flair || 0) && (o.far || 0) <= (first.far || 0) + 1 && size(o) > size(first) && o.px > first.px * 1.2).sort(order)[0];
  // ---------- Cover Art Archive ----------
  // Needs no token. MusicBrainz knows the pressings, the archive has their photos, often sharper than those on Discogs.
  // It doesn't say how popular a pressing is, so its photos rank after the Discogs ones that are as good.
  const archived = async (o, rank, file, picture) => ({ url: await asText(o.image), score: o.score + o.clear, px: o.px, dark: o.dark, label: o.label, drawn: o.drawn, off: o.off, wrong: o.wrong, rank, archive: true, from: ["archive", file, picture] });
  const unanswered = new Set(); // albums it was too busy for: look again next time instead of settling on a smaller photo
  async function searchArchive(song, alive, art, onPhoto) {
    const quote = t => `(${spellings(t).map(n => `"${n.replace(/[\\"]/g, "\\$&")}"`).join(" OR ")})`, album = clean(song.album);
    const query = new URLSearchParams({ query: `release:${quote(album)} AND artist:${quote(song.artist)} AND format:*Vinyl`, fmt: "json", limit: 50 });
    let found = null;
    // One request a second at most, and it answers 503 when it is busy
    for (let i = 0; i < 9 && !found && alive(); i++) {
      if (i) await new Promise(r => setTimeout(r, 1000 + 300 * i));
      const r = await fetch("https://musicbrainz.org/ws/2/release?" + query, { signal: AbortSignal.timeout(9000) }).catch(() => null);
      if (r?.ok) found = await r.json(); else if (r && r.status < 500) return;
    }
    if (!found) { unanswered.add(song.id); return; }
    unanswered.delete(song.id);
    const tint = r => isColored({ formats: [{ text: r.disambiguation }] });
    const cover = await art, off = r => tint(r) ? taste(r.disambiguation, cover) : 99;
    const hits = (found?.releases || []).filter(r => { const t = plain(r.title || ""); return t.includes(plain(album)) && sameAlbum(t + " " + plain((r.disambiguation || "") + " " + (r["release-group"]?.title || "")), plain(album)); }).sort((a, b) => off(a) - off(b)).slice(0, 16);
    const mixed = m => m.types.some(t => t === "Front" || t === "Back"); // the record and its sleeve in one photo
    await Promise.all(hits.map(async (r, i) => {
      try {
        const base = `https://archive.org/cors/mbid-${r.id}/`, a = await fetch(base + "index.json", { signal: AbortSignal.timeout(9000) }); if (!a.ok) return;
        const photos = (await a.json()).images.filter(m => m.types.includes("Medium")).sort((a, b) => mixed(a) - mixed(b)).slice(0, 4);
        for (const m of photos) {
          if (!alive()) return;
          let file = `${base}mbid-${r.id}-${m.id}_thumb1200.jpg`; const photo = await download(file).catch(() => download(file = file.replace("_thumb1200", ""))); // older ones have no copy of that size
          const o = await inspect(photo, 20 + i, alive, look(r.disambiguation)); if (!o || (o.drawn && tint(r))) continue;
          suits(o, cover);
          onPhoto({ ...await archived(o, 20 + i, file, look(r.disambiguation)), name: r.disambiguation || "", flair: tint(r) ? flair(r.disambiguation) : 0, far: tint(r) ? off(r) % 10 : 3 });
          if (!o.dark && !o.wrong && o.px > SHARP) return; // the other side looks the same
        }
      } catch {}
    }));
  }
  // Asks both at once. Discogs goes first, because it knows the popular pressings. The archive steps in when
  // Discogs has no sharp photo in color, or nothing at all.
  const PATIENCE = 5000;
  const CHOICES = 6, MOST = 12; // so many pressings, and photos of them, to choose from
  async function search(song, alive, onFirst) {
    // Six hours later the photo has to be fetched again, but not looked for again: an album keeps its photo. One picked by hand comes first.
    const mine = await load("mine2:" + song.id), pick = Array.isArray(mine) ? mine : ls.get("token") && await load("pick10:" + song.id);
    // It is shown at once. The other records are looked for after that, for "Try another photo".
    const withOthers = async again => { onFirst(again); const others = await searchBoth(song, alive, () => {}).catch(() => []);
      for (const o of again) o.name ||= others?.find(c => c.from[0] === pick[0] && c.from[1] === pick[1])?.name;
      if (!others) return others; const rest = others.filter(o => o.from[0] !== pick[0] || o.from[1] !== pick[1]);
      // One that was picked by hand stays, whichever side it is
      const a = !Array.isArray(mine) && front(again[0], rest); if (a) save("pick10:" + song.id, a.from);
      return [...(a ? [a] : []), ...again, ...rest.filter(o => o !== a)].slice(0, MOST); };
    if (pick?.[0] === "archive") { try { const o = await inspect(await download(pick[1]), 0, alive, pick[2]); if (o) return withOthers([await archived(o, 0, ...pick.slice(1))]); } catch {} }
    else if (pick && ls.get("token")) {
      const again = await photosOf(pick[0], 0, alive, pick[1], song.log).catch(() => []);
      if (again.length) return withOthers(again);
    }
    const list = await searchBoth(song, alive, onFirst), top = list?.[0];
    if (top && ls.get("token") && (size(top) === 4 || !unanswered.has(song.id)) && kind(top) === 0 && !top.off && top.px >= SHARP) save("pick10:" + song.id, top.from);
    return list;
  }
  async function searchBoth(song, alive, onFirst) {
    const extra = []; let first = null, waiting = !ls.get("token"), own = [], error = null, enough; const found = new Promise(r => enough = r);
    const good = o => o && kind(o) === 0 && !o.off && o.px >= SHARP;
    const show = o => { if (!first && o && alive()) { first = o; onFirst([o]); enough(); } };
    const art = coverColors(song).catch(() => []);
    const archive = searchArchive(song, alive, art, o => { extra.push(o); song.more?.([o]); if (waiting && good(o)) show(o); }).catch(() => {});
    if (!waiting) {
      try { own = await searchDiscogs(song, alive, art, ([o]) => { if (good(o)) show(o); }) || []; } catch (e) { error = e; if (e.message === "badtoken") throw e; }
      waiting = true;
      if (!first) show(extra.filter(good).sort(order)[0]);
    }
    if (!first) await Promise.race([archive, found, new Promise(r => setTimeout(r, own.length ? PATIENCE : 30e3))]);
    show([own[0], ...extra].filter(Boolean).sort(order)[0]);
    if (!first && error) throw error;
    if (!alive()) return null;
    await archive;
    const rest = [...own, ...extra].filter(o => o !== first).sort(order), best = first && larger(first, rest) || first, top = first && front(best, rest) || best;
    return first ? [...new Set([top, first, ...rest])].slice(0, MOST) : [];
  }
  // One search per album, shared by the song that plays and the look ahead
  const searches = new Map(), noReal = new Set();
  // Nothing was found, but not everything answered: that is no reason to remember that there is no photo
  const doubtful = s => unanswered.has(s.id) || unsure.has(s.id);
  const keptAs = id => (ls.get("token") ? "dg16:" : "ca16:") + id;
  function lookUp(s) {
    let q = searches.get(s.id); if (q) return q;
    s.log = newLog(); q = { stop: false, log: s.log, got: [], tell: null }; s.more = list => { q.got.push(...list); q.tell?.(); }; searches.set(s.id, q);
    q.first = new Promise(res => { q.all = search(s, () => !q.stop, res).then(list => { if (list && (list.length || !doubtful(s))) { keep(s.id, { at: Date.now(), list }); keepArt(s); } return list; }).finally(() => { res(null); if (searches.get(s.id) === q) searches.delete(s.id);
      if (s.log === q.log) s.log = s.more = undefined; }); }); // the list of downloads lives on, and would hold every photo
    q.all.catch(() => {});
    return q;
  }
  // ---------- what stays saved, and for how long ----------
  // Photos from the archive stay, like your own pictures. One from Discogs may only be shown for six hours, so after that it is
  // deleted. What stays is which one it was: then it takes one request and one photo to show it again, instead of a whole search.
  const DAY = 24 * 3600e3, SOON = 20 * 60e3;
  const age = o => o.at ? Date.now() - o.at : 0; // only photos from Discogs have a date
  const expire = o => { delete o.url; o.press = () => renew(o); };
  // The record picked by hand is the one that is kept and renewed, also when a new search didn't bring it up.
  async function keep(id, k) {
    const mine = await load("mine2:" + id); let { list, pick } = k;
    if (Array.isArray(mine)) {
      const is = o => o.from + "" === mine + ""; if (!list.some(is)) { const old = (await recall(id))?.list.find(is); if (old) list = [...list, old]; }
      const n = list.findIndex(is); if (n >= 0) pick = n;
    }
    return saveKept(keptAs(id), { ...k, pick, by: 2, list: list.map(({ press, loading, failed, ...o }) => { if (age(o) >= SIX_HOURS) delete o.url; return o; }) });
  }
  // A saved album is several megabytes of photos. What has to be known about it in the background is noted beside it, so that
  // going through all of them doesn't load them all.
  const noteOf = v => { const o = v.list[v.pick || 0], dates = v.list.filter(o => o.url && !o.archive).map(o => o.at || v.at);
    return { at: v.at, part: v.part, by: v.by, n: v.list.length, shown: o && !o.archive ? o.at || v.at : 0, first: dates.length ? Math.min(...dates) : 0 }; };
  const saveKept = async (key, v) => { const saved = await save(key, v); await save("note:" + key, noteOf(v)); return saved; };
  const dropKept = async key => { await drop(key); await drop("note:" + key); };
  async function noted(key) {
    const n = await load("note:" + key); if (n) return n;
    const v = await load(key); if (!v?.list) return null; const own = noteOf(v); await save("note:" + key, own); return own;
  }
  const stale = (n, count) => (!count && !n.by) || Date.now() - n.at > (n.part ? SIX_HOURS : count ? 30 * DAY : 3 * DAY);
  async function recall(id) {
    const k = await load(keptAs(id)); if (!k) return null;
    for (const o of k.list) { if (o.archive) continue; o.at ||= k.at; if (age(o) >= SIX_HOURS || !o.url) expire(o); }
    // Now and then it is worth looking for new pressings and photos, and right away where nothing was found before "&", "+" and
    // "and" counted as the same
    k.old = stale(k, k.list.length); return k;
  }
  // Really asks for the photo again. One that is on screen stays there meanwhile.
  const renewing = new Map(); // one photo at a time is asked for once, whoever wants it
  const askAgain = ([id, n]) => { const key = id + "," + n; let q = renewing.get(key); if (q) return q; lost.delete(id);
    q = photosOf(id, 0, () => true, n).then(([now]) => { if (!now) throw new Error(lost.has(id) ? "away" : "gone"); return now; }).finally(() => renewing.delete(key)); renewing.set(key, q); return q; };
  const renew = o => o.loading ||= (async () => {
    const now = await askAgain(o.from);
    Object.assign(o, { url: now.url, at: now.at, link: now.link, px: now.px }); delete o.press; return o.url;
  })().finally(() => { o.loading = null; });
  // A small copy of the cover, for a makeshift record without a connection
  async function keepArt(s, img) {
    if (!/^spotify:album:/.test(s.id) || await load("art:" + s.id)) return;
    const own = !img; img ||= s.art && await rvLoadArtwork(s.art); if (!img) return;
    const text = await aside(img, "copy").catch(() => null); if (own) giveBack(img);
    if (text) save("art:" + s.id, text);
  }
  // Deletes Discogs photos that are too old, also those of albums that aren't played any more
  async function tidyUp() {
    for (const k of await store("readonly", s => s.getAllKeys()) || []) if (/^dg16:/.test(k)) {
      const n = await noted(k); if (!n?.first || Date.now() - n.first < SIX_HOURS) continue;
      const v = await load(k); for (const o of v.list) if (!o.archive) { o.at ||= v.at; if (age(o) >= SIX_HOURS) delete o.url; } await saveKept(k, v);
    }
  }
  // Has the record of an album ready: looks it up if it is new, or renews its photo if that runs out within the given time.
  // Returns whether there was something to do.
  async function prepare(s, within) {
    const n = await noted(keptAs(s.id)); if (n && !stale(n, n.n) && (!n.shown || Date.now() - n.shown < SIX_HOURS - within)) return false;
    if (await load("own:" + s.id)) return false; const k = await recall(s.id);
    if ((!k || k.old) && maySearch()) { if (searches.size) return true; lookUp(s); return true; } if (!k) return false;
    const o = k.list[k.pick || 0]; if (!o?.at || age(o) < SIX_HOURS - within || await offColor(s, k.list)) return false;
    await renew(o); await keep(s.id, k); return true;
  }
  // The records of the next albums in the queue, so they are there when their songs start
  async function lookAhead() {
    if (!song || searches.size || !navigator.onLine || LEFT_OUT.includes("ahead")) return;
    const next = new Map((S.Queue?.nextTracks || []).slice(0, 15).map(t => asSong(t.contextTrack || t)).filter(s => s && s.album && s.artist && s.id !== song.id).map(s => [s.id, s]));
    for (const s of [...next.values()].slice(0, 3)) try { if (await prepare(s, SIX_HOURS / 2)) return true; } catch {}
  }
  const asAlbum = (a, artists) => a && ({ album: a.name || "", artist: artists?.[0]?.name || a.artists?.[0]?.name || "", id: a.uri || "", art: (a.images?.[0]?.url || "").replace("spotify:image:", "https://i.scdn.co/image/") });
  // The albums of all music that is downloaded in Spotify. Playlists count too, and so do liked songs.
  let downloaded = [], asked = 0, listing = "not asked yet";
  async function downloads() {
    if (Date.now() - asked < (downloaded.length ? 30 : 6) * 60e3) return downloaded;
    const P = S.Platform, api = P.OfflineAPI, got = new Map(), of = r => Array.isArray(r) ? r : r?.items || [];
    if (!api) { listing = "Spotify doesn't tell"; return []; }
    const put = a => { if (a && a.album && a.artist && /^spotify:album:/.test(a.id) && !got.has(a.id)) got.set(a.id, a); };
    const ask = async f => { try { return of(await f()); } catch (e) { listing = String(e?.message || e).slice(0, 60); return []; } };
    listing = ""; const lists = await ask(() => api.getDownloads()), library = lists.some(l => /^spotify:album:/.test(l.uri)) ? await ask(() => P.LibraryAPI.getAlbums({ limit: 500, offset: 0 })) : [];
    for (const l of lists) {
      if (/^spotify:album:/.test(l.uri)) { put(asAlbum(l)); put(asAlbum(library.find(a => a.uri === l.uri))); }
      else if (/:playlist:/.test(l.uri)) for (const t of await ask(() => P.PlaylistAPI.getContents(l.uri, { limit: 1000 }))) put(asAlbum(t.album, t.artists));
      else if (/collection/.test(l.uri)) for (const t of await ask(() => P.LibraryAPI.getTracks({ limit: 1000, offset: 0 }))) put(asAlbum(t.album, t.artists));
    }
    if (api._offline?.getItems) for (const t of await ask(() => api._offline.getItems(0, 10000))) put(asAlbum(t.album, t.artists));
    downloaded = [...got.values()]; asked = Date.now(); listing = `${lists.length} downloads, ${downloaded.length} albums${listing && `, ${listing}`}`; return downloaded;
  }
  // The albums played most in the last two weeks. Their Discogs photos are renewed before they run out.
  const OFTEN = 10;
  const readPlays = () => { try { return JSON.parse(ls.get("plays")) || {}; } catch { return {}; } };
  function countPlay(s) {
    if (!/^spotify:album:/.test(s.id)) return; const all = readPlays(), { n = 0 } = all[s.id] || {};
    all[s.id] = { n: n + 1, last: Date.now(), album: s.album, artist: s.artist, art: s.art };
    ls.set("plays", JSON.stringify(Object.fromEntries(Object.entries(all).sort((a, b) => b[1].last - a[1].last).slice(0, 100))));
  }
  const often = () => Object.entries(readPlays()).filter(([, p]) => p.n > 2 && Date.now() - p.last < 14 * DAY).sort((a, b) => b[1].n - a[1].n).slice(0, OFTEN).map(([id, p]) => ({ id, ...p }));
  // Every minute one thing at most, and only while nothing else is looked for: Discogs answers 60 requests a minute, and the song that plays goes first
  const BREAK = 2 * 60e3; let tending = false, tidied = 0, savedAt = -BREAK; const ready = new Set(), wait = new Map(), tried = new Map(); // album -> when to try again
  // Whether the computer has its hands full: then saving downloads waits. Short timers come late when it does.
  let pressure = ""; try { new PressureObserver(list => { pressure = list.at(-1).state; }).observe("cpu", { sampleInterval: 5000 })?.catch?.(() => {}); } catch {}
  async function busy() { if (/serious|critical/.test(pressure)) return true; let late = 0;
    for (let i = 0; i < 10; i++) { const t = performance.now(); await new Promise(r => setTimeout(r, 20)); late += performance.now() - t - 20; } return !document.hidden && late / 10 > 20; }
  const savesDownloads = () => ls.get("downloads") !== "0";
  async function tend() {
    if (tending || !song || !ui.isOn() || LEFT_OUT.includes("ahead")) return; tending = true;
    try {
      if (Date.now() - tidied > 15 * 60e3) { tidied = Date.now(); await tidyUp(); }
      if (searches.size || !navigator.onLine || (check && !check.ready) || await lookAhead()) return;
      const due = (s, list = wait) => !(list.get(s.id) > Date.now()), attempt = async (s, within) => { try { return await prepare(s, within); } catch { wait.set(s.id, Date.now() + 30 * 60e3); return true; } };
      for (const s of often()) if (s.id !== song.id && due(s) && await attempt(s, 3600e3)) return;
      if (!savesDownloads() || performance.now() - savedAt < BREAK || await busy()) return;
      for (const s of await downloads()) if (s.id !== song.id && !ready.has(s.id) && due(s, tried)) {
        // Only what isn't known yet. A photo from Discogs that has run out is loaded when it is needed.
        const n = await noted(keptAs(s.id)); if ((n && !stale(n, n.n)) || await load("own:" + s.id)) { ready.add(s.id); continue; }
        if (searches.size) return; savedAt = performance.now(); tried.set(s.id, Date.now() + 30 * 60e3); keepArt(s); lookUp(s); return;
      }
    } catch {} finally { tending = false; }
  }

  // ---------- a makeshift record, for albums without a photo of a real one ----------
  // Designed from the album's own cover and drawn at full size, so it is always sharp. The menu says that it is made up.
  // Runs in a worker, so it only uses what it is given.

  /* The cover's colors by area, and how busy it is. */
  function readCover(cover) {
    const n = 72, c = new OffscreenCanvas(n, n), x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingQuality = "high"; x.drawImage(cover, 0, 0, n, n);
    const d = x.getImageData(0, 0, n, n).data, px = [];
    for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
    const gap = (a, b) => Math.hypot((a[0] - b[0]) * 0.6, (a[1] - b[1]) * 0.8, (a[2] - b[2]) * 0.5);
    // Six groups of similar pixels, each started as far as possible from the others
    const mid = [px[(n * n) >> 1]];
    while (mid.length < 6) { let far = -1, at = null; for (const p of px) { const g = Math.min(...mid.map(m => gap(m, p))); if (g > far) { far = g; at = p; } } mid.push(at); }
    let groups = [];
    for (let round = 0; round < 8; round++) {
      groups = mid.map(() => [0, 0, 0, 0]);
      for (const p of px) { let best = 0, g = 1e9; mid.forEach((m, k) => { const v = gap(m, p); if (v < g) { g = v; best = k; } }); const s = groups[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++; }
      groups.forEach((s, k) => { if (s[3]) mid[k] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
    }
    let edges = 0; for (let j = 1; j < n; j++) for (let i = 1; i < n; i++) if (gap(px[j * n + i], px[j * n + i - 1]) + gap(px[j * n + i], px[(j - 1) * n + i]) > 45) edges++;
    const spread = c => Math.max(...c) - Math.min(...c), light = c => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
    const found = mid.map((rgb, k) => ({ rgb, area: groups[k][3] / px.length })).filter(c => c.area > 0.012);
    // The vinyl itself: the color that stands out most for the area it covers
    const base = [...found].sort((a, b) => (spread(b.rgb) + 0.25 * light(b.rgb) + 12) * b.area ** 0.45 - (spread(a.rgb) + 0.25 * light(a.rgb) + 12) * a.area ** 0.45)[0].rgb;
    const inks = []; // up to three more, each different from all before
    const rest = found.map(c => c.rgb).filter(c => c !== base);
    while (inks.length < 3 && rest.length) {
      rest.sort((a, b) => Math.min(...[base, ...inks].map(c => gap(c, b))) - Math.min(...[base, ...inks].map(c => gap(c, a))));
      const next = rest.shift(); if (Math.min(...[base, ...inks].map(c => gap(c, next))) < 22) break; inks.push(next);
    }
    // A cover in a single color: a lighter and a darker shade of it
    if (!inks.length) inks.push(light(base) > 110 ? base.map(v => v * 0.35) : base.map(v => 255 - (255 - v) * 0.35));
    const pigment = c => { const y = light(c), s = spread(c) < 14 ? 1 : 1.18; return c.map(v => Math.min(250, Math.max(10, y + (v - y) * s))); };
    return { base: pigment(base), inks: inks.map(pigment), busy: edges / px.length };
  }

  function pressCover(cover, look, design, color, seed, size, draft = false) {
    const c = new OffscreenCanvas(size, size), x = c.getContext("2d", { willReadFrequently: true }), R = size / 2, all = [look.base, ...look.inks], base = all[color] || all[0], inks = all.filter(p => p !== base);
    let state = seed >>> 0 || 1; const rnd = () => { state = Math.imul(state ^ (state >>> 15), state | 1); state ^= state + Math.imul(state ^ (state >>> 7), state | 61); return ((state ^= state >>> 14) >>> 0) / 4294967296; };
    const css = (p, a = 1) => `rgb(${p.map(v => Math.round(v)).join(" ")} / ${a})`, light = p => 0.3 * p[0] + 0.59 * p[1] + 0.11 * p[2];
    // Smooth noise
    const P = new Uint8Array(512), G = new Float32Array(256); for (let i = 0; i < 256; i++) { P[i] = i; G[i] = rnd(); }
    for (let i = 255; i > 0; i--) { const j = rnd() * (i + 1) | 0; [P[i], P[j]] = [P[j], P[i]]; } for (let i = 0; i < 256; i++) P[i + 256] = P[i];
    const noise = (a, b) => { const i = Math.floor(a), j = Math.floor(b); let u = a - i, v = b - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); const m = i & 255, k = j & 255, q = P[m], w = P[m + 1];
      return (G[P[q + k]] * (1 - u) + G[P[w + k]] * u) * (1 - v) + (G[P[q + k + 1]] * (1 - u) + G[P[w + k + 1]] * u) * v; };
    const fbm = (a, b, n) => { let s = 0, w = 0.5, t = 0; for (let k = 0; k < n; k++) { s += w * noise(a, b); t += w; a = a * 2.03 + 17.1; b = b * 2.03 + 9.7; w *= 0.5; } return s / t; };
    const step = (a, b, v) => { v = Math.min(1, Math.max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); };

    if (design === "picture disc") { x.imageSmoothingQuality = "high"; x.drawImage(cover, 0, 0, size, size); }
    else if (design === "splatter") {
      x.fillStyle = css(base); x.fillRect(0, 0, size, size);
      // Pellets melt in the press and are pushed outwards, so the drops become streaks towards the edge
      inks.forEach((ink, k) => {
        const many = [230, 150, 90][k];
        for (let i = 0; i < many; i++) {
          const a = rnd() * 2 * Math.PI, far = 0.3 + 0.72 * Math.sqrt(rnd()), big = rnd() ** 3.2, wide = R * (0.0035 + 0.02 * big), long = wide * (1.4 + 7 * rnd() * far * far);
          x.save(); x.translate(R, R); x.rotate(a); x.fillStyle = css(ink, 0.82 + 0.18 * rnd()); x.beginPath();
          const at = R * far, m = 14, up = [], down = []; // a drop with an uneven outline, thick in front and thin behind
          for (let s = 0; s <= m; s++) { const t = s / m, w = wide * Math.sin(Math.PI * t ** 0.62) * (0.75 + 0.5 * rnd()), px = at + (t - 0.5) * 2 * long; up.push([px, -w]); down.unshift([px, w]); }
          const line = [...up, ...down]; x.moveTo((line[0][0] + line.at(-1)[0]) / 2, 0);
          for (let s = 0; s < line.length; s++) { const q = line[s], r = line[(s + 1) % line.length]; x.quadraticCurveTo(q[0], q[1], (q[0] + r[0]) / 2, (q[1] + r[1]) / 2); }
          x.fill();
          for (let s = rnd() * 5 | 0; s > 0; s--) { x.beginPath(); x.arc(at + long * (1.1 + rnd() * 1.5), (rnd() - 0.5) * wide * 5, wide * (0.08 + 0.2 * rnd()), 0, 7); x.fill(); }
          x.restore();
        }
      });
    }
    else if (design === "zoetrope") { // the cover again and again, as on the discs that move under a camera
      x.fillStyle = css(base); x.fillRect(0, 0, size, size); x.imageSmoothingQuality = "high";
      for (const [many, far, wide] of [[18, 0.835, 0.255], [12, 0.575, 0.235]]) for (let i = 0; i < many; i++) {
        x.save(); x.translate(R, R); x.rotate(i / many * 2 * Math.PI); x.translate(0, -R * far); x.rotate(Math.sin(i / many * 2 * Math.PI) * 0.35);
        const w = R * wide * (0.88 + 0.12 * Math.cos(i / many * 4 * Math.PI)); x.beginPath(); x.arc(0, 0, w / 2, 0, 7); x.clip(); x.drawImage(cover, -w / 2, -w / 2, w, w);
        x.lineWidth = R * 0.012; x.strokeStyle = css(inks[0]); x.stroke(); x.restore(); }
    }
    const im = x.getImageData(0, 0, size, size), o = im.data, marbled = design === "marbled", flat = design === "picture disc" || design === "zoetrope" ? 0.6 : 1;
    const start = rnd() * 2 * Math.PI, second = inks[0], third = inks[1] || inks[0], mix = (a, b, m) => a + (b - a) * m;
    // How much of the second and third color each point has, for the styles that are mixed from plain colors
    const paint = {
      "half and half": (dx, dy, r) => { const a = Math.atan2(dy, dx) + start + 0.16 * (fbm(dx * 2.2 + 5, dy * 2.2 + 5, 4) - 0.5) / Math.max(0.35, r), soft = 0.012 / r;
        const d = Math.asin(Math.sin(a)), m = step(-soft, soft, d) , bleed = 0.22 * Math.exp(-Math.abs(d) * 9); return [mix(m, 0.5, bleed), 0, 1]; },
      "color in color": (dx, dy, r) => { const a = Math.atan2(dy, dx), ragged = fbm(Math.cos(a) * 3.2 + 9, Math.sin(a) * 3.2 + 9, 5) - 0.5, fine = fbm(Math.cos(a) * 14 + 3, Math.sin(a) * 14 + 3, 3) - 0.5, edge = 0.67 + 0.24 * ragged + 0.07 * fine;
        return [1 - step(edge - 0.035, edge + 0.03, r), 0.55 * Math.exp(-(((r - edge) / 0.03) ** 2)), 1]; },
      galaxy: (dx, dy, r) => { const turn = 3.4 * r + start, ct = Math.cos(turn), st = Math.sin(turn), u = (dx * ct - dy * st) * 2, v = (dx * st + dy * ct) * 2, w = fbm(u + 5, v + 5, 5), q = fbm(u * 1.7 + 21 + w * 2, v * 1.7 + 4, 5);
        return [step(0.47, 0.66, w), 0.85 * step(0.56, 0.72, q), 0.62 + 0.75 * fbm(u * 1.4 + 40 + 2 * q, v * 1.4 + 9, 4)]; },
      smoke: (dx, dy, r) => { const u = dx * 1.5 + 5, v = dy * 1.5 + 5, a = fbm(u, v, 5), b = fbm(u + 3.1 + 2.4 * a, v + 7.7 - 2.4 * a, 6), wisp = step(0.38, 0.68, b) * (0.55 + 0.45 * step(0.3, 0.6, fbm(u * 4 + 6 * b, v * 4, 4)));
        return [0.62 * wisp, 0, 1.05 - 0.16 * wisp + 0.1 * (r - 0.65)]; },
      glitter: (dx, dy) => [0, 0, 0.8 + 0.3 * fbm(dx * 3 + 5, dy * 3 + 5, 4)],
    }[design];
    // Flakes in the vinyl, or stars: how bright each small cell is
    const cells = Math.round(R / (size > 400 ? 2.6 : 1.3)), flake = design === "glitter" ? 0.86 : design === "galaxy" ? 0.9965 : 2, spark = flake < 2 && Float32Array.from({ length: 4 * cells * cells }, () => { const v = rnd(); return v > flake ? 0.25 + 0.75 * rnd() : 0; });
    const gaps = []; for (let r = 0.9; r > 0.46; r -= 0.075 + 0.05 * rnd()) gaps.push(r); // between the songs
    const rings = new Float32Array(R + 2 | 0); for (let i = 0; i < rings.length; i++) rings[i] = (rnd() - 0.5) * 0.05 + (noise(i * 0.09, 3) - 0.5) * 0.07;
    const pale = light(base) > 150;
    const swirl = (dx, dy, r) => {
        let p0, p1, p2;
        // Swirls that are dragged round and outwards by the press
        const turn = 0.9 * (1 - r), ct = Math.cos(turn), st = Math.sin(turn), u = (dx * ct - dy * st) * 1.7 + 5, v = (dx * st + dy * ct) * 1.7 + 5;
        const a = fbm(u, v, 4), b = fbm(u + 7.3, v + 2.9, 4), s = u + 2.6 * (a - 0.5), t = v + 2.6 * (b - 0.5);
        const cloud = 0.88 + 0.24 * fbm(s * 1.6 + 3, t * 1.6 + 8, 4); p0 = base[0] * cloud; p1 = base[1] * cloud; p2 = base[2] * cloud;
        for (let q = 0; q < inks.length; q++) {
          const f = fbm(s * 1.25 + 31 * q + 11, t * 1.25 + 13 * q, 5), vein = 1 - Math.abs(2 * f - 1), body = step(0.55 + 0.04 * q, 0.7 + 0.03 * q, f);
          const m = Math.min(0.96, 0.9 * body + 0.75 * step(0.93, 0.995, vein) * step(0.4, 0.6, fbm(s * 0.9 + 50 + q * 9, t * 0.9, 2))), ink = inks[q];
          p0 += (ink[0] - p0) * m; p1 += (ink[1] - p1) * m; p2 += (ink[2] - p2) * m;
        }
        return [p0, p1, p2];
    };
    const between = draft && (marbled || paint) && (() => {
      const n = (size >> 1) + 2, map = new Float32Array(3 * n * n), of = marbled ? swirl : paint;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const dx = (2 * i + 0.5 - R) / R, dy = (2 * j + 0.5 - R) / R, r = Math.hypot(dx, dy); if (r > 0.32 && r < 1.02) map.set(of(dx, dy, r), 3 * (j * n + i)); }
      return (i, j) => { const a = 3 * ((j >> 1) * n + (i >> 1)), b = a + 3 * (i & 1), c = 3 * n * (j & 1); return [0, 1, 2].map(k => (map[a + k] + map[b + k] + map[a + c + k] + map[b + c + k]) / 4); };
    })();
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const dx = (i + 0.5 - R) / R, dy = (j + 0.5 - R) / R, r = Math.hypot(dx, dy), k = (j * size + i) * 4; if (r > 1.003) { o[k + 3] = 0; continue; }
      if (r < 0.33) continue; // under the label
      let p0 = o[k], p1 = o[k + 1], p2 = o[k + 2];
      if (marbled && between) [p0, p1, p2] = between(i, j);
      else if (marbled) {
        // Swirls that are dragged round and outwards by the press
        const turn = 0.9 * (1 - r), ct = Math.cos(turn), st = Math.sin(turn), u = (dx * ct - dy * st) * 1.7 + 5, v = (dx * st + dy * ct) * 1.7 + 5;
        const a = fbm(u, v, 4), b = fbm(u + 7.3, v + 2.9, 4), s = u + 2.6 * (a - 0.5), t = v + 2.6 * (b - 0.5);
        const cloud = 0.88 + 0.24 * fbm(s * 1.6 + 3, t * 1.6 + 8, 4); p0 = base[0] * cloud; p1 = base[1] * cloud; p2 = base[2] * cloud;
        for (let q = 0; q < inks.length; q++) {
          const f = fbm(s * 1.25 + 31 * q + 11, t * 1.25 + 13 * q, 5), vein = 1 - Math.abs(2 * f - 1), body = step(0.55 + 0.04 * q, 0.7 + 0.03 * q, f);
          const m = Math.min(0.96, 0.9 * body + 0.75 * step(0.93, 0.995, vein) * step(0.4, 0.6, fbm(s * 0.9 + 50 + q * 9, t * 0.9, 2))), ink = inks[q];
          p0 += (ink[0] - p0) * m; p1 += (ink[1] - p1) * m; p2 += (ink[2] - p2) * m;
        }
      }
      if (paint) {
        const [m, n, bright] = between ? between(i, j) : paint(dx, dy, r); p0 = mix(mix(base[0], second[0], m), third[0], n) * bright; p1 = mix(mix(base[1], second[1], m), third[1], n) * bright; p2 = mix(mix(base[2], second[2], m), third[2], n) * bright;
        const f = !spark ? 0 : spark[Math.min(2 * cells - 1, (dy + 1) * cells | 0) * 2 * cells + Math.min(2 * cells - 1, (dx + 1) * cells | 0)];
        if (f) { const tone = design === "galaxy" ? [255, 252, 244] : f > 0.7 ? [255, 250, 235] : second, a = design === "galaxy" ? f : 0.75 * f; p0 = mix(p0, tone[0], a); p1 = mix(p1, tone[1], a); p2 = mix(p2, tone[2], a); }
      }
      // Grooves: fine rings that catch a little light, dark lines between the songs, a smooth rim and run-out
      const at = r * R, w = at | 0, f = at - w, grooved = step(0.385, 0.4, r) * (1 - step(0.968, 0.975, r));
      let shade = 1 + (rings[w] * (1 - f) + rings[w + 1] * f) * grooved * flat;
      for (const g of gaps) { const e = Math.abs(r - g) * R; if (e < 3) shade -= (0.13 - 0.043 * e) * flat; }
      shade -= 0.1 * step(0.985, 1, r) + 0.07 * (1 - step(0, 1.6, Math.abs(r - 0.972) * R)) + 0.08 * (1 - step(0.33, 0.352, r));
      // Light on the grooves, in two soft fans
      const ang = Math.atan2(dy, dx), black = design === "label", fan = black ? (0.75 * Math.max(0, Math.cos(2 * (ang + 0.75))) ** 5 + 0.3 * Math.max(0, Math.cos(2 * (ang - 0.5))) ** 14 + 0.05) * grooved * (0.55 + 9 * Math.abs(rings[w])) : Math.max(0, Math.cos(2 * (ang + 0.75))) ** 10 * grooved * (0.6 + 8 * Math.abs(rings[w])), shine = (black ? 62 : pale ? 16 : 24) * fan * flat;
      o[k] = p0 * shade + shine; o[k + 1] = p1 * shade + shine; o[k + 2] = p2 * shade + shine; o[k + 3] = 255 * Math.min(1, Math.max(0, (1.002 - r) * R));
    }
    x.putImageData(im, 0, 0);
    if (design !== "picture disc") { // the label carries the cover
      x.save(); x.beginPath(); x.arc(R, R, R * 0.33, 0, 7); x.clip(); x.imageSmoothingQuality = "high"; const w = R * 0.67; x.drawImage(cover, R - w / 2, R - w / 2, w, w); x.restore();
      x.lineWidth = size / 700; x.strokeStyle = "rgb(0 0 0 / .35)"; x.beginPath(); x.arc(R, R, R * 0.33, 0, 7); x.stroke();
    }
    // The pressed ring around the hole, and the hole
    x.lineWidth = size / 800; x.strokeStyle = "rgb(0 0 0 / .16)"; x.beginPath(); x.arc(R, R, R * 0.11, 0, 7); x.stroke(); x.strokeStyle = "rgb(255 255 255 / .18)"; x.beginPath(); x.arc(R, R, R * 0.1125, 0, 7); x.stroke();
    x.fillStyle = "#0b0b0b"; x.beginPath(); x.arc(R, R, R * 0.024, 0, 7); x.fill(); x.strokeStyle = "rgb(255 255 255 / .3)"; x.stroke();
    return c;
  }

  const pressers = [], HANDS = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2)); let pressing = 0, pressed = 0; // ends after a short rest, like the ones that check photos
  function press(cover, made, seed, size = FULL, draft = false) {
    const [design, color] = made.split(":");
    let presser = pressers.reduce((a, b) => (a && a.jobs <= b.jobs ? a : b), null);
    if (!presser || (presser.jobs && pressers.length < HANDS)) pressers.push(presser = Object.assign(new Worker(URL.createObjectURL(new Blob([`${TIDY}const asText=${asText};${readCover};${pressCover};
      onmessage=async({data:{cover,design,color,seed,size,draft},ports:[to]})=>{try{const c=pressCover(cover,readCover(cover),design,color,seed,size,draft);if(draft){const p=c.transferToImageBitmap();return to.postMessage(p,[p])}to.postMessage(await asText(await c.convertToBlob({type:"image/webp",quality:.94})))}catch(e){to.postMessage(null)}finally{cover.close();tidy()}}`], { type: "text/javascript" }))), { jobs: 0 }));
    return new Promise((res, rej) => { const { port1, port2 } = new MessageChannel(); clearTimeout(pressed); pressing++; presser.jobs++;
      port1.onmessage = ({ data }) => { port1.close(); presser.jobs--; if (!--pressing) pressed = setTimeout(() => { for (const p of pressers.splice(0)) p.terminate(); }, REST); data ? res(data) : rej(new Error("design")); }; presser.onerror = rej;
      presser.postMessage({ cover, design, color: +color || 0, seed, size, draft }, [port2]); });
  }
  // The designs for an album, the one that suits it best first. The same album always gets the same ones.
  // A design is a style and the number of the cover's color that the vinyl has, such as "marbled:1".
  const STYLES = ["marbled", "splatter", "picture disc", "half and half", "color in color", "galaxy", "smoke", "glitter", "zoetrope"];
  let handed = null; // { of, made, url }
  let designed = null; // of the album that plays
  let reader = null, reads = 0; const reading = new Map();
  async function aside(img, what) {
    const picture = await createImageBitmap(img);
    if (!reader) {
      reader = new Worker(URL.createObjectURL(new Blob([`const asText=${asText};${readCover};onmessage=async({data:{id,picture,what}})=>{let made=null;try{if(what==="colors")made=readCover(picture);else{const c=new OffscreenCanvas(640,640),x=c.getContext("2d");x.imageSmoothingQuality="high";x.drawImage(picture,0,0,640,640);made=await asText(await c.convertToBlob({type:"image/webp",quality:.85}))}}catch{}picture.close();postMessage({id,made})}`], { type: "text/javascript" })));
      reader.onmessage = ({ data: { id, made } }) => { reading.get(id)?.(made); reading.delete(id); };
      reader.onerror = () => { for (const f of reading.values()) f(null); reading.clear(); reader = null; };
    }
    return new Promise(res => { reading.set(++reads, res); reader.postMessage({ id: reads, picture, what }, [picture]); });
  }
  async function designsFor(song) {
    if (designed?.id === song.id) return designed.designs;
    await artOf(song); if (designed?.id === song.id) return designed.designs;
    const img = song.art && await rvLoadFirst([song.art.replace("ab67616d00001e02", "ab67616d0000b273"), song.art]) || await rvLoadFirst([await load("art:" + song.id) || ""]); // the large one if there is one, or the saved copy
    if (!img) return null; keepArt(song, img);
    const cover = img.close ? img : await createImageBitmap(img), { base, inks } = await aside(cover, "colors") || readCover(cover), seed = [...song.id].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
    // Vinyl in a dull color looks dull, so there the picture itself goes on the record
    const dull = Math.max(...base) - Math.min(...base) < 60, colored = seed & 4 ? ["marbled", "splatter"] : ["splatter", "marbled"], order = dull ? ["picture disc", ...colored] : [...colored, "picture disc"];
    const make = made => ({ made, px: FULL, press: () => handed?.of === song.id && handed.made === made ? Promise.resolve(handed.url) : press(cover, made, seed) });
    const before = designed?.cover; if (before) setTimeout(() => giveBack(before), 30e3);
    designed = { id: song.id, cover, designs: [...order, ...STYLES.filter(s => !order.includes(s))].map(s => make(s + ":0")), make, colors: [base, ...inks], small: made => press(cover, made, seed, FULL, true) }; return designed.designs;
  }
  // ---------- "Check my albums": looks up many albums in one go, and shows what became of every photo ----------
  const CHECK = 30, THUMB = 96;
  let check = null; // { done, of, lines, rows, ready }
  // Albums from what is playing next, the liked songs and the library, a few of each in turn
  async function someAlbums() {
    const lib = S.Platform.LibraryAPI, items = async q => { try { return (await q())?.items || []; } catch { return []; } };
    const lists = [(S.Queue?.nextTracks || []).map(t => asSong(t.contextTrack || t)), (await items(() => lib.getTracks({ limit: 500, offset: 0 }))).map(t => asAlbum(t.album, t.artists)),
      (await items(() => lib.getAlbums({ limit: 200, offset: 0 }))).map(a => asAlbum(a))];
    const got = new Map(), usable = lists.map(l => l.filter(a => a && a.album && a.artist && /^spotify:album:/.test(a.id)));
    for (let i = 0; got.size < CHECK && usable.some(l => i < l.length); i++) for (const l of usable) if (l[i] && got.size < CHECK && !got.has(l[i].id)) got.set(l[i].id, l[i]);
    return [...got.values()];
  }
  async function checkAlbums() {
    if (check && !check.ready) return;
    const mine = check = { done: 0, of: 0, lines: [], rows: [], ready: false }, albums = await someAlbums(); mine.of = albums.length;
    if (!albums.length) { check = null; return tell("No albums found to check. Play a playlist or save some albums first.", true); }
    tell(`Checking ${albums.length} albums. This takes several minutes, and you can keep listening.`);
    for (const a of albums) {
      while (searches.size) await new Promise(r => setTimeout(r, 1000)); // the album that plays goes first
      const log = a.log = newLog(), row = { name: `${a.artist}: ${a.album}`, thumbs: [] }; log.keep = (blob, text, good) => { if (row.thumbs.length < 60) row.thumbs.push({ blob, text, good }); };
      let list = [], failed = "";
      for (let n = 0; n < 3; n++) try { failed = ""; list = await searchBoth(a, () => ui.isOn(), () => {}) || []; break; } catch (e) { failed = e.message; await new Promise(r => setTimeout(r, 20e3)); }
      if (!ui.isOn()) { check = null; return; }
      if (!failed && (list.length || !doubtful(a))) keep(a.id, { at: Date.now(), list });
      const o = list[0];
      mine.lines.push(`${a.artist} | ${a.album}: ${failed ? `failed (${failed})` : o ? `${o.from.join(" photo ")} ${o.px}px${o.dark ? " black" : ""}${o.drawn ? " (real label, drawn vinyl)" : ""}${o.wrong ? " other picture" : ""}${o.off ? " other color" : ""}` : "NO PHOTO"}${doubtful(a) ? ", not everything loaded" : ""} (${summary(log)})`
        + (o && !kind(o) ? "" : [...log.looked].map(([id, r]) => `\n  ${id} [${r.format.slice(0, 60)}] ${r.all} photos: ${r.photos.join(", ") || "-"}`).join("")));
      if (!o || kind(o)) { row.thumbs = await Promise.all(row.thumbs.sort((x, y) => y.good - x.good).slice(0, 24).map(async t => ({ ...t, blob: null, img: await small(t.blob) }))); mine.rows.push(row); }
      mine.done++;
    }
    mine.ready = true; tell("Album check finished. Copy the result in the … menu.");
  }
  async function small(blob) {
    try { const i = await createImageBitmap(new Blob([blob])), k = THUMB / Math.max(i.width, i.height), c = new OffscreenCanvas(THUMB, THUMB), x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(i, (THUMB - i.width * k) / 2, (THUMB - i.height * k) / 2, i.width * k, i.height * k); return c; } catch { return null; }
  }
  // The photos of the albums without a real record in color, with what was measured. Green: a record.
  async function checkSheet() {
    const cols = 12, rows = check.rows.map(r => ({ ...r, high: 20 + Math.max(1, Math.ceil(r.thumbs.length / cols)) * (THUMB + 14) })), c = new OffscreenCanvas(cols * (THUMB + 4), Math.max(40, rows.reduce((t, r) => t + r.high, 0))), x = c.getContext("2d");
    x.fillStyle = "#18181c"; x.fillRect(0, 0, c.width, c.height); let y = 0;
    for (const r of rows) {
      x.fillStyle = "#fff"; x.font = "bold 13px sans-serif"; x.fillText(r.name, 4, y + 15);
      r.thumbs.forEach((t, i) => { const X = i % cols * (THUMB + 4) + 2, Y = y + 20 + (i / cols | 0) * (THUMB + 14); if (t.img) x.drawImage(t.img, X, Y); x.fillStyle = t.good ? "#6f6" : "#bbb"; x.font = "9px sans-serif"; x.fillText(t.text, X, Y + THUMB + 9, THUMB); });
      y += r.high;
    }
    return c.convertToBlob({ type: "image/png" });
  }
  // ---------- the record on screen ----------
  const disc = document.createElement("canvas"); disc.width = disc.height = SIZE; disc.className = "rv-disc";
  const dctx = disc.getContext("2d"); let ui = null;
  const tell = (msg, bad) => { try { S.showNotification(msg, !!bad); } catch {} };

  let song = null, choices = [], pick = 0, note = "", job = 0, foundAt = 0, photos = 0;
  let away = null; // the photo that is waited for while Discogs or the internet can't be reached
  const readSong = () => asSong(S.Player.data?.item || S.Player.data?.track);
  const asSong = t => { if (!t) return null; const m = t.metadata || {};
    const art = m.image_xlarge_url || m.image_large_url || m.image_url || "";
    return { title: m.title || t.name || "", artist: (m.artist_name || t.artists?.[0]?.name || ""), album: m.album_title || t.album?.name || "",
      id: m.album_uri || t.album?.uri || m.album_title || "", art: art.replace("spotify:image:", "https://i.scdn.co/image/") }; };

  let shown = null;
  // The record on the screen, and its album. At a new song it is the last one's until the next is ready. The screen lets it go
  // with its cover if that takes longer. It is taken off when there is no next one, or when its photo is too old to be shown.
  let onDisc = null, discOf = "";
  const late = () => !!onDisc && discOf !== readSong()?.id;
  const takeOff = () => { onDisc = null; };
  function paint(src) { if (shown && shown !== src) giveBack(shown); shown = src; disc.dataset.photo = ++photos; draw(); }
  function draw() { dctx.imageSmoothingQuality = "high"; dctx.clearRect(0, 0, disc.width, disc.height); if (shown) dctx.drawImage(shown, 0, 0, disc.width, disc.height); }
  // As many pixels as the screen shows, so the photo is scaled once and stays sharp while turning
  function fit(width) { const n = Math.min(FULL, Math.max(200, Math.round(width * devicePixelRatio))); if (Math.abs(n - disc.width) > 2) { disc.width = disc.height = n; draw(); } }
  const text = () => ui?.refresh();
  async function showChoice() { const c = choices[pick]; if (!c) return; const mine = job; c.url ||= await c.press(); const i = await rvLoadArtwork(c.url); if (!i) throw new Error("image"); if (late()) await ui.putAway(() => mine === job && c === choices[pick]); if (mine === job && c === choices[pick]) { const id = song.id; createImageBitmap(i).then(picture => shelve(id, { c, picture }), () => {}); paint(i); onDisc = c; discOf = id; text(); } else giveBack(i); }
  const shelf = new Map(); // album -> { c: the choice, picture, choices, foundAt, whole: there is nothing more to look for }
  function shelve(id, one) {
    const had = shelf.get(id); had?.picture.close(); shelf.delete(id); shelf.set(id, { ...had, ...one, whole: false });
    if (shelf.size > 5) { const [old, o] = shelf.entries().next().value; o.picture.close(); shelf.delete(old); }
  }
  // Leaves out photos from Discogs that are too old to be shown
  async function unshelve(s, alive) {
    const o = shelf.get(s.id); if (!o?.choices || (!o.c.made && !o.c.own && !o.c.archive && !(age(o.c) < SIX_HOURS))) return false;
    const picture = await createImageBitmap(o.picture).catch(() => null); if (!picture) return false;
    if (!alive()) return giveBack(picture), true;
    choices = o.choices; pick = Math.max(0, choices.indexOf(o.c)); foundAt = o.foundAt; note = "";
    if (late()) await ui.putAway(alive); if (!alive()) return giveBack(picture), true;
    shelf.delete(s.id); shelf.set(s.id, o); paint(picture); onDisc = o.c; discOf = s.id; text(); const n = await noted(keptAs(s.id)), whole = o.whole && !(n && stale(n, n.n)); if (whole) lookAhead(); return whole;
  }
  const nothing = () => ls.get("token") ? "No photo of this record found. You can add your own." : "No photo of this record found. Adding a Discogs token finds many more, or use your own photo.";
  const showNone = why => { note = why; if (onDisc && !late() && age(onDisc) >= SIX_HOURS) takeOff(); text(); };

  // What became of the last albums, for the problem report
  const remember = (s, list, log, failed) => { const o = list[0], line = `${s.artist} | ${s.album}: ${o ? `${o.archive ? "archive" : "Discogs"} ${o.px}px${o.dark ? ` black${o.label ? ", label in color" : ""}${o.drawn ? ", drawn around the real label" : ""}` : ""}${o.wrong ? " other picture" : ""}${o.off ? " other color" : ""}` : failed || (log.tried.pressings === 0 && !log.tried.releases ? "no vinyl found on Discogs" : "no photo")} (${summary(log)})`;
    try { ls.set("log", JSON.stringify([line, ...JSON.parse(ls.get("log") || "[]").filter(l => !l.startsWith(`${s.artist} | ${s.album}: `))].slice(0, 40))); } catch {} };
  const again = new Set(); // albums that got a second try
  // No real photo: a record designed from the cover, and the menu says that it is one
  // real: photos that were found but don't suit the cover, for "Try another photo"
  async function showMade(s, alive, real = []) {
    note = nothing();
    const designs = await designsFor(s).catch(() => null); if (!alive()) return;
    if (!designs) { // the cover can't be read, so it stays
      if (real.length) return showChoice().catch(e => { takeOff(); text(); throw e; });
      takeOff(); return text(); }
    choices = [...designs, ...real]; const kept = await load("design:" + s.id); if (!alive()) return;
    pick = 0; if (kept) wear(kept.includes(":") ? kept : kept + ":0"); return showChoice();
  }
  // Puts a design among the choices, in the place of the one in the same style
  function wear(made) {
    const n = choices.findIndex(c => c.made?.split(":")[0] === made.split(":")[0]); if (n < 0 || !designed) return false;
    if (choices[n].made !== made) { choices = [...choices]; choices[n] = designed.make(made); } pick = n; return true;
  }

  // The makeshift record goes before the real ones if those are all plain black with a plain label or picture discs with other
  // pictures, or if the cover is in one strong color, like brat, and they are all in others. A pick by hand comes before that.
  const offColor = async (s, list) => { if (!list.length) return false; const mine = await load("mine2:" + s.id); if (mine) return mine === "design";
    return list.every(o => o.wrong || (o.dark && !o.label)) || (list.every(o => o.off || o.dark || o.wrong) && !!(await coverColors(s).catch(() => ({}))).strong); };

  const MEANWHILE = 2000;
  // A known record whose photo has run out. If it takes long, or can't be loaded now, the makeshift record fills in.
  async function showAgain(s, alive, kept) {
    const real = kept.list, o = real[pick]; let done = false; const waiting = () => alive() && !done;
    showNone("Loading the real record…");
    const timer = setTimeout(() => { if (waiting()) showMade(s, waiting, real); }, MEANWHILE);
    try {
      if (!navigator.onLine) throw new Error("away");
      await renew(o); done = true; keep(s.id, kept); if (!alive()) return;
      choices = real; pick = real.indexOf(o); await showChoice(); lookAhead();
    } catch (e) {
      done = true; if (!alive()) return;
      if (e.message === "gone") { // no longer on Discogs
        kept.list = real.filter(c => c !== o); kept.pick = 0; for (const k of ["mine2:", "pick10:"]) if (await load(k + s.id) + "" === o.from + "") await drop(k + s.id);
        await (kept.list.length ? keep(s.id, kept) : dropKept(keptAs(s.id))); if (alive()) update(true); return; }
      away = o; missedFor = e.message; soonAgain(o); await showMade(s, alive, real); if (alive() && e.message === "badtoken") { note = "Discogs didn't accept that token. Paste a new one under Discogs token."; tell(note, true); text(); }
    } finally { clearTimeout(timer); }
  }
  // Back again: loads the photo first, so that nothing blinks if it still doesn't work
  async function comeBack() { const o = away; if (!o || !navigator.onLine || o.loading || (!o.from && !maySearch())) return; try { if (o.from) { await renew(o); if (away === o) { const k = await recall(song.id), c = k?.list.find(c => c.from + "" === o.from + ""); if (c) { Object.assign(c, { url: o.url, at: o.at, px: o.px, link: o.link }); await keep(song.id, k); } } } if (away === o) update(true); } catch (e) { if (away === o) missedFor = e.message, e.message === "gone" ? update(true) : text(); } }
  addEventListener("online", () => setTimeout(comeBack, 1500));
  const maySearch = () => navigator.onLine && (ls.get("phone-search") === "any" || window.Phone.wifi !== false);
  // The connection or that setting has changed. A search that hasn't found anything yet stops, one that has may finish.
  function networkChanged() {
    misses = 0; for (const o of choices) o.failed = false;
    if (navigator.onLine) setTimeout(comeBack, 1000); // a photo that is known may use any connection
    if (maySearch()) return;
    for (const [id, q] of searches) if (!q.got.length) { q.stop = true; searches.delete(id); if (id === song?.id && !choices.some(o => !o.made)) update(true); }
  }
  // What didn't load is tried again after 8 and 20 seconds, and then once a minute, by the timer that looks for old photos
  let misses = 0, missedBy = "", missedFor = ""; // missedFor: what the last error said
  function soonAgain(o) {
    if (missedBy !== song?.id) { missedBy = song?.id; misses = 0; }
    const wait = [8e3, 20e3][misses++]; if (wait) setTimeout(() => { if (away === o) comeBack().then(() => { if (away === o) soonAgain(o); }); }, wait);
  }
  function tryAgain() { misses = 0; for (const o of choices) o.failed = false; comeBack(); text(); }
  // Why the real vinyl isn't there: "offline", "wifi" (new albums wait for it), "token", "dead" (connected, but not to the internet),
  // "busy" or "failed" (Discogs), or "" while it is still being loaded
  function waitsFor() {
    const known = !!away?.from || choices.some(o => !o.made && !o.own);
    if (!navigator.onLine) return "offline";
    if (!known && !maySearch()) return "wifi";
    if (filling || away?.loading || searches.has(song?.id)) return "";
    if (missedFor === "badtoken") return "token";
    if (!away && !choices.some(o => o.failed && !o.url)) return "";
    return window.Phone.online === false ? "dead" : missedFor === "busy" ? "busy" : "failed";
  }
  async function artOf(s) {
    for (let i = 0; i < 24 && !s.art; i++) { const now = readSong(); if (now?.id !== s.id) return; if (now.art) s.art = now.art; else await new Promise(r => setTimeout(r, 250)); }
  }
  // Until the end of 2026 Spotify's gray icon for a cover that isn't loaded yet was taken for the cover (see isPlaceholder in NowPlaying.kt).
  // What was found and kept in its colors is given up, once.
  function isPlaceholder(d) { // 48 x 48 pixels
    const ground = [], icon = []; let gray = true;
    for (const [far, on] of [[0.08, ground], [0.25, icon], [0.54, ground], [0.835, icon], [1.2, ground]]) for (let n = 0; n < 8; n++) {
      const turn = Math.PI * (far > 1 ? 0.25 + n % 4 * 0.5 : n * 0.25), at = v => Math.min(47, Math.max(0, Math.floor(24 + 24 * far * v))), k = (at(Math.sin(turn)) * 48 + at(Math.cos(turn))) * 4, rgb = [d[k], d[k + 1], d[k + 2]];
      if (Math.max(...rgb) - Math.min(...rgb) > 14) gray = false; on.push((rgb[0] + rgb[1] + rgb[2]) / 3);
    }
    const span = l => Math.max(...l) - Math.min(...l), mean = l => l.reduce((a, b) => a + b) / l.length;
    return gray && span(ground) < 40 && span(icon) < 40 && Math.abs(mean(icon) - mean(ground)) > 30;
  }
  let withoutIcons = null; // before anything saved is used
  async function dropPlaceholders() {
    if (ls.get("phone-covers") === "1") return;
    const x = new OffscreenCanvas(48, 48).getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high";
    for (const k of await store("readonly", s => s.getAllKeys()) || []) if (/^art:/.test(k)) {
      const img = await rvLoadArtwork(await load(k)).catch(() => null); if (!img) continue;
      x.drawImage(img, 0, 0, 48, 48); giveBack(img); const id = k.slice(4);
      if (isPlaceholder(x.getImageData(0, 0, 48, 48).data)) { for (const o of [k, "pick10:" + id]) await drop(o); for (const o of ["dg16:", "ca16:"]) await dropKept(o + id); }
    }
    ls.set("phone-covers", "1");
  }
  let blanks = 0, lastLog = null;
  async function update(force) {
    if (!ui.isOn()) return;
    const s = readSong(); if (!s) { text(); return; }
    if (song && s.id === song.id && !force) { song = s; text(); return; }
    // Spotify may tell the album a moment after the song
    if (!s.id && blanks++ < 5) { setTimeout(update, 200); return; }
    if (s.id) blanks = 0;
    // The last record stays until it is known whether this one is stored, so nothing blinks
    const clear = () => { choices = []; pick = 0; foundAt = 0; };
    const left = song && shelf.get(song.id); if (left?.c === choices[pick] && left) Object.assign(left, { choices, foundAt, whole: !searches.has(song.id) && !away });
    if (force) { shelf.get(s.id)?.picture.close(); shelf.delete(s.id); }
    if (s.id !== song?.id || !force) countPlay(s);
    song = s; away = null; missedFor = ""; const mine = ++job, alive = () => mine === job;
    for (const [id, q] of searches) if (id !== s.id) { q.stop = true; searches.delete(id); }
    await (withoutIcons ||= dropPlaceholders().catch(() => {})); if (!force && await unshelve(s, alive)) return; if (!alive()) return; const own = await load("own:" + s.id); if (!alive()) return;
    pick = 0;
    if (own) { choices = [{ url: own.url || own, px: own.px, own: true }]; return showChoice(); }
    const kept = !LEFT_OUT.includes("photos") && await recall(s.id); if (!alive()) return;
    if (kept && (!kept.old || !maySearch() || (kept.list.length && !kept.part))) {
      if (kept.old && maySearch()) setTimeout(() => { if (alive() && maySearch()) lookUp(s); }, 10e3); // for the next time
      const real = choices = kept.list; foundAt = kept.at; pick = Math.min(kept.pick || 0, Math.max(0, real.length - 1)); const off = await offColor(s, real); if (!alive()) return;
      if (!real.length) noReal.add(s.id); if (off || !real.length) { showMade(s, alive, real); return lookAhead(); }
      if (real[pick].url) { showChoice(); return lookAhead(); }
      return showAgain(s, alive, kept);
    }
    clear();
    if (!maySearch() || LEFT_OUT.includes("photos")) { away = {}; return showMade(s, alive); }
    if (!ui.isShown()) { song = null; takeOff(); return; } // don't search while hidden
    showNone("Looking for the real record…"); await artOf(s); if (!alive()) return;
    try {
      const q = lookUp(s); lastLog = Object.assign(q.log, { of: `${s.artist} | ${s.album}` }); let found = false;
      // A long search shows the makeshift record meanwhile. A real one replaces it.
      setTimeout(() => { if (!found && alive() && !choices.length) showMade(s, () => alive() && !found); }, MEANWHILE);
      // Making one takes a worker a while, so that starts before it is wanted
      setTimeout(async () => { if (found || !alive() || await load("design:" + s.id)) return; const o = (await designsFor(s).catch(() => null))?.[0]; if (o && !o.url && !found && alive()) { const made = o.press(); o.press = () => made; made.catch(() => {}); } }, MEANWHILE - 1500); // and before the last vinyl leaves, as the cover is read on the way
      const first = await q.first; found = true; q.log.step(first ? "shown" : "nothing found"); if (!alive()) return;
      const off = first && await offColor(s, first); if (!alive()) return;
      if (off) { foundAt = Date.now(); await showMade(s, alive, first); if (!alive()) return; await Promise.race([q.all.catch(() => {}), new Promise(r => setTimeout(r, 6000))]); if (!alive()) return; } // a better one may still turn up
      // Each further record can be picked as soon as it is found
      const same = (a, b) => a.from + "" === b.from + "";
      q.tell = () => { if (alive() && choices.some(o => !o.made)) choices = [...choices, ...q.got.filter((o, n) => !choices.some(c => !c.made && same(c, o)) && q.got.findIndex(g => same(g, o)) === n)]; };
      if (first) { if (!off) { choices = first; pick = 0; foundAt = Date.now(); showChoice(); } q.tell(); }
      const list = await q.all; q.tell = null; if (!alive() || !list) return;
      const chosen = choices[pick], now = chosen?.url, byHand = Array.isArray(await load("mine2:" + s.id)); if (!alive()) return;
      // One picked by hand meanwhile stays, also if it isn't among the best
      if (byHand && chosen && !chosen.made && !list.some(c => c.url === now)) list.push(chosen);
      if (byHand && chosen && !chosen.made) keep(s.id, { at: Date.now(), list, pick: list.findIndex(c => c.url === now) });
      if (await offColor(s, list)) { if (alive()) { foundAt = Date.now(); remember(s, list, q.log); await showMade(s, alive, list); lookAhead(); } return; } if (!alive()) return;
      choices = list; foundAt = Date.now(); remember(s, list, q.log); lookAhead();
      if (list.length) { pick = Math.max(0, pick && list.findIndex(c => c.url === now)); if (list[pick].url === now) text(); else showChoice(); }
      else if (doubtful(s) && !again.has(s.id)) { again.add(s.id); if (!choices.length) takeOff(), showNone("Some photos didn't load. Trying again in a moment."); setTimeout(() => { if (alive()) update(true); }, 20e3); }
      else { noReal.add(s.id); await showMade(s, alive); }
    } catch (e) { if (!alive()) return; missedFor = e.message;
      note = { badtoken: "Discogs didn't accept that token. Paste a new one under Discogs token.", busy: "Discogs is busy. Skip back to this song in a minute." }[e.message] || "Couldn't reach Discogs. Trying again in a moment."; remember(s, [], lastLog, `search failed: ${e.message}`); if (e.message === "badtoken") tell(note, true);
      else { away = {}; if (e.message !== "busy") soonAgain(away); }
      if (!choices[pick]?.url) { takeOff(); return void showMade(s, alive).catch(() => {}); } text(); }
  }

  async function useOwn(f) {
    if (!f || !song || !f.type.startsWith("image/")) return; const mine = ++job, id = song.id, url = URL.createObjectURL(f);
    try { const img = await loadImg(url), d = findDisc(img);
      if (mine !== job) return;
      if (!d || !(d.ok || d.outer >= 0.84)) { tell("Couldn't find a whole record in that picture. Use one taken straight on, with the full disc showing.", true); return; }
      const px = Math.round(2 * Math.min(d.a, d.b)); if (px < SMALL) { tell(`That picture is too small: the record is only ${px} pixels wide. 800 or more looks sharp.`, true); return; }
      if (!d.ok) { d.lx = d.x; d.ly = d.y; }
      const cut = { url: await asText(await finish(img, d, px).convertToBlob({ type: "image/webp", quality: 0.94 })), px }; if (mine !== job) return;
      choices = [{ ...cut, own: true }]; pick = 0; save("own:" + id, cut); showChoice();
      tell(px < 600 ? `Your picture is in use. The record is ${px} pixels wide, so it may look soft in full screen.` : "Your picture is in use.");
    } catch { tell("Couldn't open that photo. Try a JPG or PNG.", true); } finally { URL.revokeObjectURL(url); }
  }

  // Discogs photos may not be shown once they are six hours old, even if the same album is still playing. The one on screen is
  // loaded again a little earlier, so nothing changes to the eye.
  setInterval(() => {
    const c = choices[pick]; for (const o of choices) if (o !== c && o.url && age(o) >= SIX_HOURS) expire(o);
    if (away && !LEFT_OUT) comeBack();
    else if (c && age(c) >= SIX_HOURS) update(true);
    else if (c && age(c) > SIX_HOURS - SOON && navigator.onLine && !c.loading) { const id = song.id, list = choices; renew(c).then(() => { if (song?.id !== id || choices !== list) return; if (choices[pick] === c) showChoice(); const real = list.filter(o => !o.made); keep(id, { at: foundAt, list: real, pick: real.indexOf(c) }); }).catch(() => {}); }
    tend();
  }, 60e3);
  const noBlack = new Set(); // albums without any
  let blackOf = ""; // the album whose black records are being looked for
  async function findBlack() {
    const s = song, id = s?.id, wants = () => !choices.some(o => o.own || o.black); // once found they are saved with the others
    if (!id || blackOf || noBlack.has(id) || !wants() || !ls.get("token") || !maySearch()) return;
    const here = () => song?.id === id && maySearch(); let found = 0, whole = true; blackOf = id;
    try {
      await searches.get(id)?.all.catch(() => {}); await new Promise(r => setTimeout(r, 300)); if (!here() || !wants()) return;
      if (!choices.some(o => !o.made)) return void noBlack.add(id); // then the search has been through the black ones too
      const log = newLog(), cover = log.cover = await coverColors(s).catch(() => []), hits = await searchDiscogs({ ...s, log }, here, cover, () => {}, true);
      const has = r => choices.some(o => !o.made && !o.archive && o.from?.[0] === r.id), jobs = [];
      const look = n => jobs[n] ||= has(hits[n]) ? [] : photosOf(hits[n].id, 50 + n, here, undefined, log).catch(() => { whole = false; return []; });
      for (let n = 0; n < hits.length && here(); n++) { // the most popular first, and always two at a time
        if (hits[n + 1]) look(n + 1);
        const photos = await look(n), o = photos.filter(o => !o.wrong && o.px >= SMALL).sort(order)[0]; if (lost.has(hits[n].id)) whole = false;
        // Many pressings look exactly the same: one of those is enough
        if (!o || !here() || has(hits[n]) || choices.some(c => !c.made && !!c.dark === !!o.dark && sameSide(c, o))) continue;
        o.black = true; found++; choices = [...choices, o]; text();
      }
      if (!here()) return;
      if (found) { const real = choices.filter(o => !o.made); keep(id, { at: foundAt || Date.now(), list: real, pick: Math.max(0, real.indexOf(choices[pick])) }); }
      else if (whole) noBlack.add(id);
    } catch {} finally { blackOf = ""; text(); }
  }
  // The other records of an album, once someone wants to see them
  let filling = 0;
  function fill() { const id = song?.id, list = choices;
    for (const o of list) if (!o.made && !o.own && !o.url && !o.failed && !o.loading && filling < 3) { filling++;
      renew(o).catch(e => { o.failed = true; missedFor = e.message; setTimeout(text); }).finally(() => { filling--; if (!filling && song?.id === id && choices === list && !searches.has(id) && !choices.some(o => o.own)) { const real = list.filter(o => !o.made); keep(id, { at: foundAt, list: real, pick: Math.max(0, real.indexOf(choices[pick])) }); } }); } }

  // ---------- motion ----------
  const SPIN = 80; // degrees a second. A real record does 200, which looks hectic at this size
  let inHand = false; // held by the mouse
  let flick = false; // still running on from a push
  let owed = 0; // degrees still to turn because the arm was moved
  let ang = 0, vel = 0, last = performance.now();
  let soon = null; // play or pause was just asked for, and Spotify takes a moment
  let running = false;
  function run() { if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } }
  // Nothing turns: look again a few times a second only, or as soon as something happens
  let pause = 0;
  // At its normal speed the record is turned by the browser's graphics side alone. Set anew in every frame, its angle made the
  // whole page be gone over each time, and Spotify's large page piled up hundreds of megabytes of leftovers from that.
  let glide = null;
  const angle = () => glide ? (ang + SPIN * (glide.currentTime || 0) / 1000) % 360 : ang;
  function stopGlide() { if (!glide) return; ang = angle(); disc.style.transform = `rotate(${ang}deg)`; glide.cancel(); glide = null; }
  const playsOn = () => soon && performance.now() < soon.until ? soon.on : S.Player.isPlaying();
  const gliding = () => ui.isOn() && ui.isShown() && !document.hidden && !inHand && !flick && Math.abs(owed) < 0.05 && Math.abs(vel - SPIN) < 0.5 && playsOn();
  function watchGlide() { crackle(S.Player.isPlaying() && choices.length > 0); if (gliding()) pause = setTimeout(watchGlide, 300); else wake(); }
  function wake() { if (!pause) return; stopGlide(); clearTimeout(pause); pause = 0; last = performance.now(); requestAnimationFrame(frame); }
  S.Player.addEventListener("onplaypause", wake); document.addEventListener("visibilitychange", wake);
  const goneSince = () => ({ at: Date.now(), on: S.Player.isPlaying(), spun: 0 }); // not performance.now(): that stands still while the phone sleeps
  let gone = document.hidden ? goneSince() : null;
  const tally = () => { const { at, on, spun } = gone; gone = goneSince(); gone.spun = spun + (on ? Math.max(0, gone.at - at) : 0); };
  S.Player.addEventListener("onplaypause", () => { if (gone) tally(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { gone ||= goneSince(); return; }
    if (!gone) return;
    tally(); stopGlide(); ang = (ang + owed + SPIN * gone.spun / 1000) % 360; vel = gone.on ? SPIN : 0; owed = 0; flick = false; gone = null;
    disc.style.transform = `rotate(${ang}deg)`;
  });
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (ui.isShown() && !inHand && !document.hidden) {
      const on = playsOn(), to = on ? SPIN : 0; vel += (to - vel) * (1 - Math.exp(-dt / (flick ? 0.8 : on ? 0.35 : 0.6)));
      if (Math.abs(vel - to) < 15) flick = false; if (!on && Math.abs(vel) < 0.4) vel = 0;
      const step = owed * (1 - Math.exp(-dt / 0.12)); owed -= step;
      ang = (ang + vel * dt + step) % 360; disc.style.transform = `rotate(${ang}deg)`;
    }
    crackle(S.Player.isPlaying() && choices.length > 0);
    if (!ui.isOn() || LEFT_OUT.includes("motion") || LEFT_OUT.includes("turn")) running = false;
    else if (document.hidden || !ui.isShown() || (!vel && !inHand && Math.abs(owed) < 0.05 && !S.Player.isPlaying())) pause = setTimeout(wake, 300);
    else if (gliding()) { vel = SPIN; owed = 0; glide = disc.animate([{ transform: `rotate(${ang}deg)` }, { transform: `rotate(${ang + 360}deg)` }], { duration: 360 / SPIN * 1000, iterations: Infinity }); pause = setTimeout(watchGlide, 300); }
    else requestAnimationFrame(frame);
  }

  // soft crackle, made on the fly so there is no sound file
  let ac = null, gain = null, crackOn = ls.get("crackle") === "1";
  let heard = null;
  function crackle(on) { const now = !!(crackOn && on && ui.isShown()); if (!gain || now === heard) return; heard = now; gain.gain.setTargetAtTime(now ? 0.2 : 0, ac.currentTime, 0.15); }
  function startCrackle() { if (ac) return; ac = new AudioContext(); const n = ac.sampleRate * 7, b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); let lp = 0;
    for (let i = 0; i < n; i++) { lp += 0.05 * (Math.random() * 2 - 1 - lp); d[i] = lp * 0.05; }
    for (let k = 0; k < 85; k++) { const at = Math.floor(Math.random() * (n - 400)), a = Math.pow(Math.random(), 3) * 0.5 + 0.03; for (let i = 0; i < 200; i++) d[at + i] += a * Math.exp(-i / 22) * (Math.random() * 2 - 1); }
    const s = ac.createBufferSource(); s.buffer = b; s.loop = true; gain = ac.createGain(); gain.gain.value = 0; s.connect(gain).connect(ac.destination); s.start(); }

  // ---------- Spotify's screens ----------
/*
 * Spinyl: Spotify integration.
 *
 * Puts a record element where Spotify shows the album cover, and leaves the
 * rest of Spotify's UI alone. Finding, cutting and spinning the record belong
 * to the engine passed to createSpinylUI(); nothing here knows how they work.
 *
 * engine = {
 *   element           the canvas that shows the record
 *   grab(), turn(degrees), letGo(degrees per second)   the record in the user's hand
 *   expect(playing)   play or pause was just asked for
 *   push(degrees)     turns the record smoothly while the arm is moved
 *   fit(width)        the record is now this wide on the page
 *   settings          { get(key), set(key, text) }
 *   getState() -> { source: "discogs" | "archive" | "made" | "own" | "none", discogsUrl, note,
 *                   onDisc: the same for the record on the screen, late: that is still the last album's,
 *                   canTryAnother, crackle, hasToken }
 *   onShown()         the record came on screen
 *   getLyrics(uri) -> { synced, lines: [{ at, text }], by }, no lines if there are none, or null if they can't be loaded,
 *   useOwnPhoto(file), removeOwnPhoto(), getRecords(), showRecord(key), setCrackle(on), setToken(text)
 * }
 */
const RV_SPRITES = {
  silver: { arm: "data:image/webp;base64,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", base: "data:image/webp;base64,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", knob: "data:image/webp;base64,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" },
  graphite: { arm: "data:image/webp;base64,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", base: "data:image/webp;base64,UklGRp4uAABXRUJQVlA4WAoAAAAQAAAAPwEAPwEAQUxQSLYIAAABR8SgbSNJ52b5k76PQkTkNfOeGY6VbTbFGut0q6lTtU2o1JSsGlYl2GSqA/M/2B8AalLj5NvXcXfqOE6nDhJEjHsFMSdI3ObskUr2wETYA01JKNiUjlgIbRydduq0ftuX7//21ve9l982ov8ToF75/5X/X00RFIDj+EEQRFGxEEVBGPiOC3Ad4rwe/GCx1thpHT3rjz6O/zCdzqazyWQcn529aB/ubi5XCq53TXHjO2/8tLb15HcfTy8zrc2/i8YYNIg6T2bn/fbWcjn04DrBCcr11m8/+SxH87+JJptP+q2NxcBRID8Iq1udONHmfx61np93t2oRSA7c0mb7PEE0/7eIedxpVjyhRdV3BnM0BGLS37sbSAv8amuUGkKz0f5SAHJy7+wM09xQm453yy5ICML6i8TQrC+66wWQjldpjXM0dGN8UHEk49aO52iIx6Sz7EolaPQu0VgQk95GIJGoMcjQ2DIbNkNpRM3TDI1N9eiBD4J4o3mWG9tiPtgIQAiv//xEGxsj9lY8CTiLTz43tsa0XQH2FfY/RWNxvNgPeOfUx2gsr4crLuMKR5lhYNoucs1vTNGwEMdNn2WVjjZszJ6V+eWtxYaTOFwFXkHhMEVWGJO2QuDU7VNt2KnPloBNXuPSsHTW8JgUPUwNU5PDADi0cJIbtuKzBf5AdaQNZ8+XuOM0Z2h4G284rPG2Lw17k21gjNtKDYOzVsiW4FluWKzbIVOiZ98YJuNxyJJCDw2bsVdkSOGFYfVJxI7iB5pXelBkxg8/eGm4/TxixZtdw298ETEi6CLDjD4O2OC3c8NybLtM8A5yw/TswGfBzV9mhu3ZnsOAG2t/NozP1sB6N372R8P6eQ0sBz/55Ip35rxsueCF4T72favdel+zz+j3XIu91vzSCDBtgrWgOjUinFatVfjQyBBPC5a6+f5LIRj90LXTSmLEOF+3UmliBDkpWsjtGEnq5751YDMThUnrtrnx49gI89OyZb77CKVhnoBdVv9ixJmsWiUaGYGeFy0C73wrEXPg2GNxdiWSi4o1nPaVESkeO5aAamaEmqxYwu8bsfYDK8BaLpes6djAPzWC7YcWgAd/k0zWsIA/MKIdhuTBRiYb3QTqwpER7tijbuNr6eg6cU7PiPfMp20llU+2TNrNzrfyMW2PsjtzI+CkTBj8CiWEh0BXODMinkRkwcZfZZTVybr51Aj5mUdV+VJK80Wg6cYeSgl3HZq+/3sj5lOfpntfyCm/TRK8ZwS9T1IwktTIo+hOIqn0DkHwjpaU2QV6vFMj6oFHTymVVbJITx1lhZvkOB0jrA5QE06EZT6NqFnKpJVViYEdlBbuEON0xWWOgBZ/ZMQd+7SUEnmlZVrWtLx0gxQ4RHmZh0CJ1zcC7/ukTCR2HlCyMJdYUqJkVUtMr1KyJTKzRUnbSByfAB1uX2Sm59Hhj2QW+3QU5zKbF+koX8osvU3HspZZVqOjiTLTdTp2tNC26GgZmeN7ZDhtFFobyHhmhP6cDLcvtVOXjKHUhh4V/lhq53TEUosjKsKJ1MYhFcFUapOAiuhCarOIisL1z+y6J5yKrXDdMwnIiKUW0zG+7vHPpTYmwxtIbehT4Z4IDU9dKpyu0EzXoUI9llobqIADqbXo2EKh7ZChmlpmL+t0rGQy08uKzEois2SRjoULmc2KdARjmcU+HV5fZFcnHh2qLbMjoAO2ZfaWInQ5l9hXK5RU5hJLypQEE4nFISVuT2BXPZcS1ZJYS5G6ruX1sk5LOZHX/DYtfiyvj0Ja3A5K6+o3QIvazqWFW4rY+19K66s71EQTaU1Dam79WlhXRw41aj2X1TcNRW7pQlafl+hxhrI68emBfVFd7SmCq5eS+mKJIn8gqQ89itQ7Wk5Xe0BSNZVTeleRHI3k9FFAk9pHKV29rWiGciKlz+4QpZznUnruUKU2chl9va7IjmIZTQK61CFKSB8AYeULCf2pQpnTQQEdOYpwWE7lky4r0oMTFE/Pp03Vc+l8swbEvTmUzoe+Iv7GL17KJt0E6tT3BrI5CxX50NCSyevKgsGZZIahDaCRy0U3lRXdHoql79lB1VKppDVlSecYhfLEsQUsXspktqisCfsiwX1l0cJAIsPQJmo5l0e2qqzqtcWBT1y7qHIsjcmCsqyzmcsib4JtlN9FSeiuq+xbGktiXFI2Xk/lkKwpKzsPUQq65doJwjMUwiBQlobaVAbTJWVtqGcSSJvK4u5hzj88cG2mCj1k30mo7F6JuTeuKNvX5rybLSnrO2sp59I62E+52znf9FugOOgdaK7pQ1A89NqaZ7odKi6GzzXH8Fmo+Bg+1wzrhIqT0QvNLXxRVLws9ZFXeLKguFnsI6f06YLiZ9TVfMJnkWIoFDrIJTwuAkeUCruaR3gcKq76rYRD+eNQ8dXfnrMH51uO4iyszZmD0w1QvIW7Q96Mq6DY+6PeS75kvTIoBvvvplxJD0LF41ubc55cbHiKy7A0Ygie3QHF6PAw40byOFK8dldHvBiteYrbsNDN+ZB3i6AY7jZizQOM675i+sLjhAGYHpdBsd1bGaHtcLjhKtZH78yshrP3QsV9uN1O7ZU9LoMSoFc7yeyU9muuEmK4fpbbJz9dD5QcnaA+0HbJB5uhEqa/OczskY0e+KDkGTR6uR3y3rqnZAperXOB1GF6tOIruQIsHpznlOWTgyVfCdcp1LsJIkWIF8/rkaMk7JT3xwk9yWC34ikxO95Sa5ghHZiO9u/4oGTt+Hf3Tuc5/v9hPj/duxOAkji4pcZRnOf/T5hNjhqlwFFiB3CC6oNuPEf8P8jno87WnQDUNSD45fphf5Kk+L+BaPJk2mutVgJQ14iOE95e3m3344vLDA3i3+G/gQYxT2ajkydb1XLkKlDXkY7vF0q1zd2Ddrc/jONxPJ1dTKfx+Hx00jk62K5XK6HnKlDXnaDAcRzX88MwKhSKQeD7vgugQL3y/yv/v6IiVlA4IMIlAABwkQCdASpAAUABPj0cjEQiIaESuW2cIAPEtLdwt68BVS3n03+l7/sfoBsWUzO6jEstv/2XfP+xfzfoQXP+3NuR6C+Fn+V5xfy/+19RfhueIh+Q9Ev/ResT/veVhq+908sXw+g0+x97tG6oNDJxuqDQycbqgyunliAmeraS0GtgPyjjddABTSGXjQ4fiGV8XX8uMmGp1/fG+hVpTQXRYl9jVP+ixQv/dtx+RXP9vdUfs4er/X1aueLaLi3AAU/SvBFN/t9jLGqqjLoix5QcExWLOhp3JWk46fgCrTS+6enB26YQe/g9EiFJ8z/g/xLRfUiizvgXvDE/u7PN63Igs+FSp6xEb0AVlkqXSl3AYqpnQ0C+AipULjRFxCWAql/jANlBl4OhdbmW9nSlJvcsgXv/FSCVsIh4fkZA6XgNTwWopMXilvTTvDs3bAHhs4Kw2B3pAr3+swOePkSbSP7QffCsvjB2G6wo9Mq/7mUa8sTp9NkDVPs2L+5K5jXZ1N6FfHm7zJ3drtKG0Jucnq6CpGqSUgLZ7GzqIpwagqBbQxLbsya6X57KtgOl2wT9tygy52QiIYupL/uWXFdmGwLK0mrL9+AU9j3qYa6b7fs/UbeoswOjIMCMgPEVC1jhwGPo+KlydZmZfXF6l6V4kmugb7I3zTTTixE9j3njcnqxUERlVwmmGrzZTqZF8t334T2Deg/X99P8dpiR3PTbvG8RJoWYIkiEmnR1YQcztDZLhOxccaJARPU6gfMfw9BO7g0HDusicydZHbbfElfYHPk+iYJ2Eve4uP0ILiFRMebjWyDjJdPvznSzSyJue50bhWtuWoEW8azWFOBYdKFCDaPHdeAVU3gKOueRHQ/G7wDigUoKesFl+k6e2GcM3Wc0bTfSdZOvxOe8h2IX4M9hz1Kzk+qbprFLKPfG0X9EngmYS+YdYqB92iUwclP4Cg7edxYFzxHU6iMJLJUgqBqJe2YipdvatNpJIqkwl1dFOqWD/3CPtUM7I9MvqcYBgl/Wzc1yjWv+KiZWYuqPQK6cMzlODj55D97OBDCjV2+wVVFeBAPITUG7mADadhjY0UBpTORvjXDwiSqTXK1QTGqqWxth1HECecWzeDydS1X5IjwRDvfjnWDcXk58Lr0QEsaX4UsmKt8N3HKh5QZPHwNcJkb8XuVGotCNRwsJfe9ckBS0+8/52wAnDB10v4i6HiviXxL///t9ugSqwZRXbraFeE4CkUMtJdWVLM8+T2scrjDIQvEl3EH0P8rtf2gpZBEp0+Wm7lep1Um/Brz835dArCRJvKQ+xJ2p0mQb/d/1f4qPO94aNFvoI08BQzTPoiXcyn/LPZ/yjvkjR5NPNQPyJ+/bSoPjVCLVtcA/h2PMCPRQCivNm0xa7gk80aE4tow67miT3BxWIb/yABjqMhXJIbVFizoalmFsua4spfrzCnKzgkpPtO16abdr0mqel+oy4kjR5cLT+bFr6OP//qHk/NPLF8Pomho6Xz+mUOwvKTtdWe9tu29B72T7KwsD6eoNPsfe6ebSh3HnU0F0WLOhp9j73TyxfD6BIAD+/6AhAAAh9AAAAAC4yBcgLzvexFxvBuWSzG382UrIVUgKoE8y9QaR87d6jFqt4ZT8z1BkKoY+ImyXqBG6BZo+PmlsEF+HzQWPCUECUS44rZW8rLqmBkG3bepJ/0Oq+OhzCUWVL1s8I8z6/CrPm+lZe8dmbRzKppXZigT6Y6OzJza100e6T0+O2mUhflMPY/8UBeZY23rWyJ44a2pYFqGb49DxmgAAPaSE6mHpcBKa9jE9u/1+w3A7t0NwqYhjAFAmxtoDot7QXssCM4rGC3zdBxf8F+qDlUvm/QMgz882Nlf50Y8O5KtNf4T5VoWKnp/EMeSeCKSnAW+PNqbrkpiTGpoX/WFnAX5Gp14QB3tydKFnATuZ59B0jeGa21iKBZAT6ELNGRWJK1b5L0NadOxru4pixJopbrT6PdIDX3qkgUu1bF64LIlaOWGvChezsbfvn351Yu/c/vMIs+FOgnvhU4IEg085EPOUYb/ZbeWWo/bk/zdIgYb8e06fhVNk5/O7M2MXZqJBxVonaC6FXblZyF6oqgourClXYRUWCHpX1huNxvxKwuEvLs8XS3uBdgmWbhB4IvETNmyf2wC3MPQ4IVVAg+AWljjejcf+kSubKqc/nxiIc6nUNC6QtjXFiMEnusnjO4UxCWJXMdnQMSVBpKRbzKjS8EPsAPMdA8L9VwZlEKhBON12vspTriamLxtB2XEX//RDt9Resh7N2do4eahsTyZtqrMienbFkqd5QRblK5m+Mu6vOVqpqyxWtx0TqbnJiezFFcyMePwZn0en3lvXyBBOY+9HRVtL3cZUirKe9xFJf7BOiN5SZE8C5C2exFUe79hE9rRiUc6YK848YG3fHnEf22IqfKA4upBTW1nBjuOTP+tH4Ug5Ma2fLC/eyN6l89hNGrCL8e11u65avofxfd1rNI/pY0uPvuZLOLglqMF8H7siGS5dlnCM8oibn9Ar0fjGNuahmxrGFDSmvBATtb6lY5Xqj1BnLouxg4bS7gjrFq1XPBZ9eFgLqmwvOKFHzywgEKGekrvp2zP0TI5KuctgxsDHDYd4/qOZPQ92KvH2vIziXICuWPFuaF0LXVivLtStyxzDpGUTQkH+muZs0qehhM+p7godF0hmNpb8jutATSRVsvUvN2fZMrQpmQT7mRWXm+tQNFR01BBBnXV5VkL7BKh3TuYEDsZEE027TBSAchQtyCx/dVdANqKVQ8WssSsS0BZji3O2U1pzlxfUgh2D+IAHZcfsW2qLjb0TKvNlD7kCo/7YwOlkQYaC1ex06lbP4CHYBgbG2+1elVyX8zmsLpo1kv6NN/XP3esgKv79jRjCTU272HtSHSQC0iiiVrmfd7URz4Xl2v3mn0t20ozbu/0RQwLuFGw/zS2I64GddZsZvCnRlqO9Eu4WKjBGwfHT7E9Zt/+imiZsTqFtYQkN0HpmPDAuQKfeGhppbaM8LrtPetJE7BF8522JD3bBelS48A9Kkwm0Zm4cBsPSBtKbpR+aa8oGjhQpF+2Z3A91Jgb+tUTrb60jvbfxHPI4xGRqr2czYJnyOesHpNg3LiYr8Hwkf16872bPK06NsUrT/iSwAqNEAa/6/nUwWT9zDGH9PccierMO81M1kXxdj5v0z+JDw8F3pbbwWj6e5GEByvXhmmMk2FY3TE+k3rlqV739oUA0FHbNRkkTPZYynl3QyGm4b6oH5CVignm1ZNe0IZSzKIklP8ax53hYmV9hfFNpDIg9xA+ZljLlMdbN706s0aOBwF7naSv5mvzxNgbZ/mLY7WeuyUUM+zYTxp+1XwkIXUY+s/T49bukLJFeFCFnizShQ1uSkKAC0sBYFfD2A7cZHGsjptnTpiOjBeKxt7vyOxnnPj1RP8qc7AyYMCCh/G5qsIh0DYG+LElPcJ+J3UuvBN6H0Uf3cHEQgEiVPCGJ7vrM5uc7bxHv0nzP7bVtgFSEhiv9Yj3cy0RkhhhDQEdolvJ+fA+PhmvMUbIO4O6dgoDC/oYVJp8HYl5h3DYL0QX3wy6Io/ADFvhZcrI2gAQT1jv76lZduTrKzMt4f4xOuFZPrIq0QaE8iSO2feXsIZTY6sQVEbLXEBhOZ0JEs+mzijOIdWyEAAjFedaHqt+ZjyfhsUhwVNlIbmA+fT902KGKXQXa+8XN2RmwpA+se7hI6arf8a2xgtIRRJFq6/JwdVYPmy6uGy5b0LzM/zemzgODo27fLYvoPBFwbCBkcfdWhXr4NEBCschS4Nx3SxlpCaFARSoOihvW9WFEekHjvwN87uFSWKZ9Xb7RDjrC7SIDBzB/KXMUJCNIjWFJY6fLsZLfSpR+wHPKlLhoY150qI1OYALlGBPCjbfYTHBY1dughkxluQBFf16y21K9KNu6WcjysnLH6C9sdwPzbV8T1k7v55hsXp6Tm5ziAHHAVC/HekT4ucJ6zvdglXrO02Ng1hCJwCWwTwo2ZdULg/nWP4o+TQZmq5dTWj08XpdLo48ScBuyGS0TVytOCzfqZB6z5rO8TvjI/n5RyRbdXI3keGg+wDsVVewPNNadgbHSWuP1xxPRm0OPAWNrV1xvwJj/WcAhRtft3vN/g1lnCruojZzWAvm3neQWsXbMnR+XI+l/KOxmjuxR5CD03Fuxa3AdqrERh9UUzVlKznN01yvUc3THkrn598SRMs6FPgRH77DaAFmiJ98n7/PgE50M1f4nOnfrtl4cnZhi/JrixwkX0ooQYzhltYG6mDvusdETqQhgtkLU2ruXSMKV0PSfy60eA2iNvalwFKCVkA9TOzyBKaIoa3nF2E/Wo0TCpxbBT3xBr8/1re0kBsFKmcc/WlFq+P+aoPm/ZqIVIZC7RpJqcudklVw6P+C7XV7e8MhzY+TYHXBE5Zq5mDDoBWNBeloAWRHOkf7bB+H6XxSBg117pQOSq1VqU0k+AXR/CQUq8t3toiabmcK9NNEaZvljJFqA7qMoRMfahy+RTO5bkxJ44U0DUhQ2slho62uEryp+RA/HtOwq2rHPgEUJAhHtA9pNarPneKbxPbNKC/Mu7roGTtALEHCKjtEfmmj9syNqPlSbKB6KFIi3i4HGMJEM1/sYXiEsv+3SKyKikzIelNFehW7s+k+Ru4wcTKRexjLfvueYPkqMDzjQPdr/OqOlOs6NSKby45TTObVx/gJFhu2M/jk/TSvl9pHxDbPAnz5LYm2ruKaZtP4uUDF3DUjFH1ErSsgCaCgIhYkkdQn7caDlc0OUryECU0vTWY86UjI7krMgcaIs+EfeBfl5irrYbmQ04m7P4Rr0UZrNlto2lgQi/iiTR/CRBXOhwBDUnG9RfmtNgU4+mez1BSP4CRdW+z/mHDMY+FxIsmfj5C5zRHou3Jr7n/vPXgJ9CGcU9sETLXEcC5qK7xolM+tysOHOWjLq5b4VNNUTpP6rXFlYyFvLD8ZxdgRpKe/2NbScazxLp2bsjp4AmPuYIlZRL2q5MU1UUPLB7GyiE4/gBbR9/O20Ok3IwLmev0L5WQT4/YGrh4F/G16LilCKZyk+JwQ5/Ipac8lFv5ST6msFGgzcKYaMj6V2xBOzrGT+8A5G66znpXRwohmx0WJNTCYaAJH6V9jwjtP5RQxGnpL+dBjxk/yEUPn/47uTF96BT5oE+aGJTGfq5cw+U6huQTcCSmPi9eHa50iRC3Zy42VcF9eSWQjuY92sRB5KY7j1cpTbAZXKMjYrvtxySigFPFIOyTwjTsy2KyzGQUwZsATaeyAQTeEbphJn8U+AKkxluYAVk3+5cp2qCpHKdJxnTEhQZWM/y2/ZPKGS1/43Nm70TPajpWDTXzq4FO9LNCIPOvazqtIQ023OvcbDfYRLYwQfWf+JdLhFYo7cs9XT/u118WXlRa0jVdryLGAHVknzTluO8CewTNN213bIbGBwllCANOSWt2jrCc4V6+f8MxNcFSW8aFPR/PyeKHSRlUOr6DLzkWTflNvKF6Pv4XYXQAtrnlQ/AZ4kcrkWvNIGdFNoxqEy845MH5rSxmhZejRqWEGNefhMx5MgFuJIw+j1o0Ae5fSf58P4n3Kugn4uEtD8lLq6YMYZ6TX4mRbdUqgrhYdDwJOjXCQSxnZKjFbKf8Xyz9teVSQ3s1jqdTGNZk5OXISHorLl2M0GBEWSoLp3yTeq9PONxZGSffq7svox1/26GaKQePOQEOWEjayfZ2Rta+rqnm9FARkurSSI2Lu0qifL/c3YY0x2WnISQtasP/kSCYxwe6gI3bnyoFfy3z7VScwd7DuEudRfd+TG274YMP+qQREtqwkmDRh4hmKpGyRBd7FmNQ3WEkdZ2EaW1PqcEw2fqma1M5q+I32tRpC6P6UWTSmykwMTf21JymBJsbU+3p7zF+zycqWThclgId3nLa04VaQNu6u26xDG+YCRElgfrdLmJXcdLbXwuXUyL54WfmjJ6c9CpneuUz1KYGn5jr+YrZVzewsJ616tDaQ+lumaCTHfJha+IU6eo4YHYhFrnmoAyHVfN3EXdzSlHwSe2QDhsggKG9/iSjuVBMXhexRc0g8kAmjnD17Xf1IZpswixpotGkH9npjyiFTGxpcGx9PpOmhWiNRKIJKUPB1FBIAMEXkmJ3WZc0xXaSud/wcMFwCqzvrEW8ruHWGDC6KFHfIEqSBY8yvDIeHh1ZuAAMFzFE4cbxYx6j31NfA38qwU1h5m9cUX2DV8Zf8QEX6LvFmehv3t9xAEcT/z9JQi5Kt8a0vGuA9OWcy+LbCiz2mMx+GWXCoDHFWHFv/5xJ+fuewJnbfEkXi65e7rXw5tUz4U51/4kpGlDj0S/rWJ51y4+Hv6COne/f/aJbcyghUjO0AYIkiWa6BzfqTNjQNu/WWzdT7F1jsns6ObG8faR0fSHTMTqSsjTvY/OW0vcLMNOClsH2vC037FZnyZ+aqFWQhz0G7Zv08WNdvipat8s/Sh+ZLPkM2Hpz0v2QFD11UUfMDkPdqff2NS96rexrt/QTRDh5PIT4Idd+B8Ci0U86xN+13OUX0xeYsKs1g6uoMSJwM0ruL/iMihvzxhAZdKG7poUydFwJomth+TfsC1mt5ainAQ6oJNdyF4BrvDsJ8IF5+M8zup8tyU2Tf2k+wwYU7DbBXUm7Tjy+tD+D4Mo8tvYXOuLswizxKNzn83nHMsyPJZDCBx+DtNhg+3S4m1LzF0gn0zeahkW5rNcGQrIGHL3dKKvyqH1yQKu9oJAuPRXjP2J+joN9BR3KZDXMJh93uo+9vPmXj/0Wt/PRX573C+YFICPhoHd94J3mdmZ1kWHnaQCH72UXyVDvcJnKxf/E9VsmLuWyD+YqdQB4RnB935Vj90+4V/mLcuObzY9tQIk3mI/Ech/RWcCs4cBk8h6/UK4NGJXo344oKOF4jqjbaLZsXJUfYzU1nS2SRXEBMl/68lcvpuN+BrkP4q0Hq2jTW0GD0s+IzPaW+jCUUaugG+OjRKgT6xTO9pfmCiyVJn70D/fDknunLxNtD306Bi0EWB+N1JVnPx2o7BwRx+yn9B1lK9i2WyJIHIp01l+gsHFLXxUn2kJ5ILS/gzO0paWML3TZ1R2dOTWJ3p9n5+1MMhmVqCSgi3KmYQLl3YZ5KnVD/O+ga2jnD10OF4tx3sPL/O2+NJu7ZRwvqMTOuD1FTjmxFeiC/N9FKvB5VKk6GfbfW9uk7PurfmH5BAFBbs6+2kyGsEkPVp/+0tFFpRDgXyTiSgPXRDJQsAE6U2cuZiMdIcS8t1JSe5bpFBGBKoFQ6Y5R3sz1xH/DaPaVorgsgBqznuWy79yzmGONKVAFHhaOl5EeqL0F17LFmE4Br5SymO3q/+RwMn9QV4xkefmVTvJFmSi8QByqwV5cLde9AKPsHzG11tqcf6QD2nTtrcWjlBHCttUGVJySjM8YH4etSKhGFid8HBcKDUXhbxIHkh300DUjlAyZuxtX1dVMqy3wWKuFdwi8fYQ6ZCRkkTyYgIMt8T2ZhIGmLdcaHSM5rRsCjTLGMAaDc7GlvlCvP9sIZKTwRPIvNU/3zsvT8Fz6VBwHV1oP5auuISSaUUHD8XmonUsiEdP2ZP7orBtuutS0suuPIsD99wbhYDL5CYdOX7iB6ln89gwGuaAwTBHD+vCaxzWKT16MJjfWTnwzcKjg96wyCpCuJ3p8SjfkIe9MWFiaT9C5V5MTTHEOb4eMVyz0C4RT7WVJol2pfNlbKWi0+7PUThzcob3WyEo1lLqrHU54djNzWbDZFnYH19X9zm8rn5PmlHgPtzLZwEo6TOIMB5kh1TTU43cnt1eClnHW7/wWZwHj/A69sqmYb+r8ciDmN5n/AIAGjKWJxwHyt6/upA3gv01y8429wYQQis+fwP2+UwLKk1Pq82ljYHd7wrdN6J2tIvx9wQuCBxcBXkmuhJLQ6BnaAnhwrQRVfO5Y/zqWB2Vyu1LY8BwqVBWeQGycXb+2WZtVDpXKGHThzle1jeKfTT92TWg7Q0JRVclxo6mPnUehDRPXGQCZOiErWJh9H/3Yqf0GVmrmtG/9BoBnIaX6HrpnlK7KVGXNGlt+pOUM5Myd0UGdAITlETjtUGcjzWvyG7SJzBpbzkM8ticmvkMa6p5mlhW4XLhj6htjdhnzXqTHP7ITIsJwWl2j0C8H/hWBJobYZdMCdMZ+mVxBNNrsHU5Pdo8nZpuqy/pgijDh1b/6Q7x45V8gR9R4LPYAZr8P1w9nPy0rUrc1CbgcbB5K2htLPlAwySy5/xRmsh7fEfQPDCAFMs4gwEZIXLWxLDR7IRgP9gvUsxH2M1UpdGFEaEgbaSjV9QGcTi1ZXjizO9Z5fPAiWW2/aS2+/eQy61i9TLfHH5MAepkXGvFvbQUUEfL4bT++02rQk6XVj2gsEbmbsmpfcfrrjtC7M8sU7DqaEeJ6u6JCu5SiIz7MOJkFCcns0XbVj9Ot443N3UPZlFPWgv87gvBzne9yLRKsk/ZMqIcgdaRbsoNEvwBREQkndjj2jGODjsqiBWT3Fa/zlnmo1J9CyaJkwOAricH3Bou6PIgicm9SXJgREjgjWuoLBfvzuNKvVVthHc48ePhzf0qoAyiey2Sp7RfrkKz2ugfnr0y1kuDiAAvromHQ+2PxbTXNSSTexlsYuGMUFQ0powmFSzbrosYOWkK5sqWEeptxis/2+vjQQL20e0Wn/06UepRsZaKvKx2KIaSVlWgUtOYk64MrlEDpwBKcR3Uf6Gp/wW/tHJaT1H8fIrm2246Gn5f4k54U7GMmKkNlpiYZxPXXaige8Kfg5WzaSQmCKR70kobwArQRGMZiiQjg5SWbTCP0/HEr3W6WjP3yCGOYA0fTkEbwDxCvr5ohrBvG9MnBQ2KlZxajBDqLo5y19iO3qYo/gCP3M3aLFiqiWBw+KaA5c8Ux5MYEEJYgNGX15Owg3K0e7VOTzHapbLHc0O27augWsfsHkpCPP79oaSs61Qbie76T0qwSmbXISHb6FBMHWRRwnrZu/OAbPG1Ocld66K54LbumTep+mkCRPK/X6uaRWkGTu9cz5z7qJ8J1Nt0lfX9xvYdQ+vmjQUaEKAr9E9QC4SnTx/bcv6dt04CMHCuSpiqCUfOEtBD9U/cexZktwjRtofq1K5hUPxMUv5bEQUOvrub+ce5nT4BH9tayK/Mj+Xou1QfvGfEMQ2kFHBee2Nen8jvoYHOQAXJ2vKioxnFjj70iK89+AI3+iGVN7zw/0ODSpK0eyVW3Ay9+ASxJv+tAKEYniVZl6S/QsenE2kOUOVzf6iRSrq7m1x1vwTjvnH9CqT0vltIj+obunyc3sPvj3hlGRjgcv3NbIOhi5XFr6e28ZqcwvWCGrbhb+Am1/tBg9s1QTutPnPEosRirdd+QnTbajeEywBCeXuHdf54pRK78PoxYOAR88p6OjRVy80909pEmoadLgapBNmsnqQbMn1SrVmVgfhXoURiXn40K+l0X1l77uFKg9mZUWLfp7axdWzgCrBdWpvHjJTSO8iZPCyBC1UezIfKAydF4ECs/QDmZT41CLh0uhvW031zLvgAiqQ+z4FS7D4lYELiR83dwKYEtBKUdvLFFPXZjyfwgf/Dw5zMl/DwEn84QRnt8qyE5z5y2U1GIoMVbMJ9i3V2/K8y35iQGbCVJ7T0CzNFPNJwohyFEZfXhRlL0fAS4I1LeuWa5u4uSGuePuPEvY/7t/VqB0tGQxmPk2E3rxwu39PgVJMjX7sjbWQPImLWllY45KHGpleeNCuwTlB9cINKtl83Yc5wDG6ob9JptLZNrhYSkhLGliHAN4Sysq4hmkU9fM6KZEtu9MfljtYGOSZckx3vQnhNz8lcugsvOK5VJA0nX1YDZr0CeITpIhn98f7+ZWNapDI66qUwD38eM1zxbwSw6aaJRcyWocvUirnaCR0LF+LguHq4IQB4dGnmTAZxwzfPDULpQUH4YRcIYi0yFzbjFui3bSXTnhakAKiFxj4o+2zl2UckTbgHpmGFtBBkmsmK52lgH4Fm/Iu6nJzkdf6kIPHbH0nI8JmUZFie7WB2YgDKZxpUiUE2nes3pQ5F8MBFFeugFsbHV/yswxLBrkmQGGykNNsngKspOKnhdacYHSCoSDZGyR1LrJhqsLk7B884yHPuMIN0nabVk5wjCon7HAqBlwwOo2KvNdWRlbZdN5mdnUo7L/uuaFXUgD794VzX9BBCVbUhUneqImeMPkDBG2CNwPvopTTg8k/Gda1c+OB6SlR9At03E81hA3VR6aSmnb7LDWEDTrQg3VnjtJAPPmpAAMDOiYneRxwGhr8Jg7dKWirE8nxD0SHV6A6ESvDWAmTuHYDI83TKQsPctLpd64t5IbqDqbFc9mGdKnlyR0r8IVkREUPxkT10BVE0NX/GwcqSS/5IimIZ1uHrlvhwNcidlq6VoA7md4iuTbh9N7gLUOdVGM0Im6crAjCfH7tgwzo868LYPtDdkIggx+Kp5fNJOmx6DivvKWnW6glyccR8SZzscNC5buUlUt5U3xWbkcMSfsBMgrx7OXHLW20RdUeXLn5t2ZgAAjTXox2Lw4VBI1oMe3+gCPd+S0l/+t9/tLljZ4fkJy5VLICtSTowWjTAnUEQYMybtKSNeH8kfG/QVZQ2C90d4mAbDzeIrK+yneMNb9mSGorOBfsMf2YWFaTfK6IKS9e7YKcNZrKH6viGQqtkr5AMboZkzxyj2kdWvyUQD5c7ziEy1orWxw2RJFFcY22H+8KnY/uNItnNMWpO8oMXXZ8FdbMridQemSgNTuCRLGNMAJDjJz6di3EWhjxuTMO/Q9mLobGlSSDGKvCwwgj/lCZQoI/NNnCA6wd09MIwt+fQEYQYBUTqpHnYbpDZ6/xqV02UFXB01JwiNQwxBfqvXSlVOnchpyCVQamg/8ErgTJyn2BuBRmHKELCtpPaxuLzcIFrCotiQel9eb3A2xvyFrE0ly+a9M4sGVUaSrt/HvwZRI5/kCF1OC8n4iCMAKwGcpMEn9m59bPoWbfzMcoFRQebRmc82tzCNLHvu26h6O07YG2atk38AMP7eP9irsGxPCmXqf5i2tSi4upXTak1et7KVmvS8A53wAt/NjCLdJn2Dowp6DijymCvSwdZY27uzD6katBVnTdfi5TbwcpB3AWNAJhclbfl22PcA9vt3A8+S2u2ijHH5ov0Uz1vQhAzzH3eWJGZttJRiAm0xCJ1c0JvN2kkCYGLqQzowU2rQA2idLeM3ESdvnYDIkmnlSoEylhetjxumvM2El1H90V6WwpI77nS1HbhqqSSjGK+FbE/FN3dI+vq1hCH6DuPfckRPwfReTXtOOL50OtF+qhRkhwAVCyxtT6NWrmPMcgC5lfdTYmIEG0DdrKmBuJgqga5pY1C4wQvk12sa8cWz8osIG+MOcbYBUimtzpMHmRflTN5aBJBBnGvlI5xVMKwIhuZJnNsJpfJfT3Jrz6AB17CdopDl5Wq0uKabSMoQOOzW4W+AazEmbIifLZ2vGsgKPJX3j6DN3h+T91A+vJB0jwANxcLxa0sMgXH3PnEzrqQTPp7BrPs/dUO0ta7yantiyWIfmsBFqqHqZxIQLqGoeZfqMvpjBMy+o1Fcba5tYSpmQdaR3q4YhXy+imlhjdsBucOss0UVKEeppaTUIZsXv495DrDyhI1DLi6F09cPm2qYgtPyPIcwcQ/KN0LmPrBM81Ujdik3W0ha6iv8JLezxD5SfXIkbswOP38TwGH21gQgtQ5SeVx2UCpXElfy/AUNLcEiAAIfMdgBogOSOnFsn+Th3orkJegAMGQNGRmQ6YD818uskgBZ/xkJw8GyawMqiyvu8qlVRdBQYwPBI+wWM04JCf0qsXm+MqHruByviup9muPAe3EAL5G1xiEmL9Gp5Lu0NDT9Lt+vzXnmqekH5kt6n30qUerp03HQTaPdErQhis9/RDXy9UBSxx71w+fnrvJ3yxuF2H3TLdpPC7VDoOq47wxbB5p0uNtbLvtgk9C0x6vgCITxhzQLNew87E2N3yLsGbotoDHEFbVXXCCqEH1XHJyoVJGZ1JyNkype+twk+eQLif8JD8WE4pcchlEJHiBcQZTcGNnhfRsl/tZ/YRBrcbpMxfniAAtrV8XfGYYBM3zSYLX3JDDL7Sf13tZDXP9tKThGNmwiqAnItn6Li9y6/AWJAV1mfsptK2ctkrD6pKZivKindJ0QN+ZXBQeZV1SzxG2TfDKtQZ/dVnvj6ii4t4m333BWqWtdOrc9OuwBH0YBm16xrD8rtk7bH7E6ZtqNG+VqnwtHFlldkTFNUtCQn0+4A4rkjWyKpHLvtBd4SVlKI6FmZhBfwLSAPZgIzjLtrjcUHgwauptJrBl9PEtXL15v1y+jH61M4QJkenzwpLMXMoR7xW94jt9M07tqTD9WYssj/ZfkAWLqpZluWPyO9OlxiO8KKeSYN6ESpN0t7uS8fHE3R65/6Q031Z3ZOcUQQek+F6xUP80/zprkeAbvCiV3Ua7uBwFMcCAB3OWAHEBF+kOqLZp1s1/mgirYoGfNkHuR1yf2+b91kfvmIkrLrFRyC8HcUZlP0TYxqfS5rW1uHShI4qvKlYFZjC26evaD9aBj2TI8V5YJxkjiiMZK2856wp56D8V8p2dopv2DFCBAP5ehZXdXzwVz6M1/bKIDXJIb3oN5KVEdR1MFG3kLKzp55NDgAAuA7gWt1QRtPxBzY3jrCzfSpKtz0dJiAAZti+6MYi+mog/2yOBlbfUIT4rfP2faPRo7B/3babiCnHNYuvifTDHplwdV7gVF/LjnlS/A54GSnkIukFf8+kAP4ZxkeUZ/ZbJ81CAw5X8u/cJi8955LexUfylxxvpe2KNo0AAAAHEAAAAAAAAAA=", knob: "data:image/webp;base64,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" },
  armShadow: "data:image/webp;base64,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",
  baseShadow: "data:image/webp;base64,UklGRswEAABXRUJQVlA4WAoAAAAQAAAAdwAAdwAAQUxQSF8EAAANCQZtIznSydHx59y+IIjo/wSMP87CASrtioQNtG5aMA/tcmjJReQw3igX49GXFk+2bUuSJEmSiMx/zJUqgawlH0C6snbrQgvOGCImAIHDwplbUD/5pf8y0q8AAH/4FzwDMUAM9PAUw2gIIfbcMNgAVgxAjSeCwQyYpaElII8EDWsMwERAtGBPuoWBgf30YAUCZQ+C/QaaaUxmAplo0ijrMbSxibEMAsgiliLTU2iLGTRNQLs0hBZlj2CzBosGDS4fGkuTPGheIxvRpP3O7BJGGYk85NY0KyDBVpgBW6IH/GWXdYIWgOQjY9ZgoqWsOwPmw2BFSDANM7ZgeMWd4zBfy4RAxKUMY4OBrN0Klhk+6x0hNJrVpgUzDN/yIjeiGVtBIyALJgAYDbai2xzjA9WyKNNmYYhsLOvbwEs3ICwbCyoEW61mhsB6g2EfWHQTGjZLCSDLF4FJmQHGN0v3OdEAAFhgICwAmNCYGwBMCwwCrAHAaAGGGqyJOa/QABjYawBAli8QLEvDnPZFGixYgC8AAOwFLFiNZjodBoBhAQAAgAawUHODsCBhTAYWAACABTIhZnDYljGy9s8dGrC0jIh2+hdszQ1CwXbYJ2j6tAYCAAAAQmDNz0bT6TUaM4EBAAAASGNAY8pOxsUsTBstAAAAgEYjQ5acTVgylq1GAAAAAATrE5DzC6ExwJzTjEXD0MnVgllGZ5yYAYLl5NhguOJOumUEgnawtASMdsqJMcvCaOcKbe8QWGddW2Do66Bj7wSDs2kIwPQdzCxrIdZZKn72wbKj18Jq2sEdMDWM7GwHxCZzWllgbhBiueFkyA2nRYPs8ACrtixuqGiXxkEYNE03VC0ZdpYAQY3jnqktBquToS2Z0CwHw3o/gjbaudo0CGbv1tF1ZTC0ddJrAuLLsfubAIPRKYsRBOvwsAiNuUFaNKyd/AIZGM0ZC80KMpOD1yibDHaMDVyGJTYHF2KK6QNoAAAAwALIagxHFxCyPu0UbgB7W30wc1YXlDXHlWVlx7fwM1mGBbR/TBeyoPN0QcGwDKwBAIAWyEKY4XRokQHDAmQAADLAQu5UQ2DBApsGAGgCFixodtyxhAYLBoABCAAB0LiBEGABQ+DDAsDCCwaBNd1QWBAAwN8gA9EUAEBjN0Q0AYsJIJsJzKQMYGQEN8GGVkZD+BaYIYEFQyZm6IYBi5ZNaFkyxsIsIixrmNCYG0TT9FW2NAKAyQAYzcqm6SbmGuJTRgjWrDZpwTCyeVlzE4PFWvIJUQS2GhjDMK9Z6zYGjRirwYqQJhjGFrRFjNyrtXf6BC0Ar1kDa6x5p6/lGVrTrIB0qTBgWvOcDVgjG9G05GtrjBoPS80aLBqXAAFYLt4e8j+0mEFz+VgTI7SG9xm3aGxiLAMYmcSSx1CgD5ppTAYmE02a51BgYWBgC6YVCOR5alhjwJgA0eJhDEwMsLWG9tMeS4HJYDJiy+TRCaxmWFwMaZ6uIZh/o+Y/HAQAVlA4IEYAAABwBgCdASp4AHgAPrVaqlAnJSOioIgA4BaJaW7hdJAAT22IvEFRz2xF4gqOe2IvEFRz2xF4gqOe2IvEE2AA/v8Miw0AAAAA",
};

/* ------------------------------------------------------------------ layout
 * Everything is a percentage of the cover square. The record is centered in it
 * and as wide as it is; the arm's pivot sits in the empty top right corner.
 */
const RV_GEO = {
  record: { x: 50, y: 50, r: 50 },
  pivot: { x: 94, y: 7 },
  armLength: 66,
  restAngle: -5, // clear of the record's edge
  grooveOuter: 0.965, // share of the record's radius
  grooveInner: 0.42,
  // Sprite boxes relative to the pivot: left, top, width, height.
  arm: [-7, -10, 16, 79],
  base: [-8, -8, 16, 16],
  shadowPad: 4, // blank edge around the shadow sprites
};

/* Clockwise turn of the arm from hanging straight down, for a groove radius. */
function rvArmAngle(progress) {
  const { record, pivot, armLength: L, grooveOuter, grooveInner } = RV_GEO;
  const dx = pivot.x - record.x;
  const dy = record.y - pivot.y;
  const d = Math.hypot(dx, dy);
  const p = Math.min(1, Math.max(0, progress || 0));
  const r = record.r * (grooveOuter + (grooveInner - grooveOuter) * p);
  const toSpindle = Math.atan2(dx, dy);
  const offset = Math.acos((d * d + L * L - r * r) / (2 * d * L));
  return ((toSpindle - offset) * 180) / Math.PI;
}

/* The other way round: how far into the side the needle is at this angle. Below 0 it is off the record. */
function rvArmProgress(angle) {
  const { record, pivot, armLength: L, grooveOuter, grooveInner } = RV_GEO;
  const a = (angle * Math.PI) / 180;
  const r = Math.hypot(pivot.x - Math.sin(a) * L - record.x, pivot.y + Math.cos(a) * L - record.y) / record.r;
  return (grooveOuter - r) / (grooveOuter - grooveInner);
}

/* ----------------------------------------------------------------- tonearm
 * onDrag(degrees, progress) runs while the arm is moved by hand.
 * onDrop(progress, cancelled) runs when the arm is let go: 0..1 on the record, null beside it.
 * onTap() runs when it is only tapped.
 * getLabel(progress) is the text shown next to the needle meanwhile.
 */
/* Past the last groove the arm is over the label, and past its rest it is pushed away: that skips to the next song or goes back
 * to the previous one. Both take a clear push, and the arm follows the mouse only partly there. */
const RV_SKIP = { next: 6, back: 10 }; // degrees by the mouse
const RV_SKIP_GIVE = 0.6;
/* The end of a drag also counts as a click on whatever is under the mouse. */
function rvSwallowClick() {
  const swallow = (e) => (e.stopPropagation(), e.preventDefault());
  addEventListener("click", swallow, true);
  setTimeout(() => removeEventListener("click", swallow, true));
}

function rvCreateTonearm({ onDrop, onDrag, onTap, getLabel }) {
  const { pivot, arm, base, shadowPad: pad, armLength: L } = RV_GEO;
  const root = document.createElement("div");
  root.className = "rv-tonearm";
  const layer = (src, [l, t, w, h], extra = 0) => {
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.draggable = false;
    img.style.cssText =
      `left:${pivot.x + l - extra}%;top:${pivot.y + t - extra}%;` +
      `width:${w + extra * 2}%;height:${h + extra * 2}%;` +
      `transform-origin:${((extra - l) / (w + extra * 2)) * 100}% ${((extra - t) / (h + extra * 2)) * 100}%`;
    root.append(img);
    return img;
  };
  const baseShadow = layer(RV_SPRITES.baseShadow, base, pad);
  baseShadow.style.transform = "translate(3%, 3.6%)";
  baseShadow.style.opacity = 0.5;
  const foot = layer(RV_SPRITES.graphite.base, base);
  const shadow = layer(RV_SPRITES.armShadow, arm, pad);
  const metal = layer(RV_SPRITES.graphite.arm, arm);
  const grip = document.createElement("div"); // wider than the arm, so it is easy to grab
  grip.className = "rv-grip";
  const GRIP = [-6.5, 4, 13, L + 6];
  grip.style.cssText =
    `left:${pivot.x + GRIP[0]}%;top:${pivot.y + GRIP[1]}%;width:${GRIP[2]}%;height:${GRIP[3]}%;` +
    `transform-origin:50% ${(-GRIP[1] / GRIP[3]) * 100}%`;
  const label = document.createElement("div");
  label.className = "rv-time";
  label.hidden = true;
  root.append(grip, label);

  // Heights above the record, in % of the square; the light comes from the upper left.
  const PIVOT_HEIGHT = 2.6;
  const LIFT_HEIGHT = 2.2;
  const LIGHT = [0.62, 0.78];

  let angle = RV_GEO.restAngle;
  let lift = 1;
  let target = angle;
  let playing = false;
  let frame = 0;
  let last = 0;
  let follow = false; // the record is turned by hand: the needle stays in the groove
  let drag = null; // { wanted, hand, moved, x, y, back, skip }

  const draw = () => {
    root.classList.toggle("rv-out", angle < RV_GEO.restAngle - 0.5); // pushed past its rest, or on its way back
    grip.style.transform = `rotate(${angle.toFixed(3)}deg)`;
    metal.style.transform = `rotate(${angle.toFixed(3)}deg) scale(${(1 + lift * 0.008).toFixed(4)})`;
    // The shadow touches the needle on the groove and drifts away from it with
    // height, so it is the arm's outline moved by two known points.
    const a = (angle * Math.PI) / 180;
    const p = [LIGHT[0] * PIVOT_HEIGHT, LIGHT[1] * PIVOT_HEIGHT];
    const s = [
      -Math.sin(a) * L + LIGHT[0] * lift * LIFT_HEIGHT,
      Math.cos(a) * L + LIGHT[1] * lift * LIFT_HEIGHT,
    ];
    const v = [s[0] - p[0], s[1] - p[1]];
    const turn = (Math.atan2(-v[0], v[1]) * 180) / Math.PI;
    const w = arm[2] + pad * 2;
    const h = arm[3] + pad * 2;
    shadow.style.transform =
      `translate(${((p[0] / w) * 100).toFixed(2)}%, ${((p[1] / h) * 100).toFixed(2)}%) ` +
      `rotate(${turn.toFixed(3)}deg) scale(${(Math.hypot(...v) / L).toFixed(4)})`;
    shadow.style.opacity = (0.62 - lift * 0.2).toFixed(3);
  };

  const step = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const gap = target - angle;
    // Like a cueing lever: up, across, then down.
    const down = follow && lift < 0.4;
    const mustMove = !drag && !down && Math.abs(gap) > 0.6;
    const wantLift = drag || mustMove ? 1 : playing ? 0 : 0.5;
    lift += (wantLift - lift) * (1 - Math.exp(-dt * (wantLift ? 9 : 5)));
    if (Math.abs(wantLift - lift) < 0.002) lift = wantLift;
    if (drag) angle += gap * (1 - Math.exp(-dt * 30));
    else if (down) angle += gap * (1 - Math.exp(-dt * 15));
    else if (!mustMove) angle = lift < 0.05 ? target : angle + gap * (1 - Math.exp(-dt * 6));
    else if (lift > 0.8) angle += Math.sign(gap) * Math.min(Math.abs(gap), Math.max(4, Math.abs(gap) * 6) * dt);
    draw();
    const settled = lift === wantLift && Math.abs(target - angle) < 0.01;
    if (settled) angle = target;
    frame = settled ? 0 : requestAnimationFrame(step);
  };

  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };

  /* ---- moving the arm by hand ---- */
  // Right beside the pivot a small move of the mouse is a large turn, so there it counts for less
  const pointerAt = (e) => {
    const box = root.getBoundingClientRect();
    const dx = e.clientX - (box.left + (box.width * pivot.x) / 100);
    const dy = e.clientY - (box.top + (box.height * pivot.y) / 100);
    return { a: (Math.atan2(-dx, dy) * 180) / Math.PI, weight: Math.min(1, Math.hypot(dx, dy) / ((box.width * L * 0.35) / 100)) };
  };
  const onRecord = (a) => {
    const p = rvArmProgress(a);
    return p < -0.03 ? null : Math.min(1, Math.max(0, p));
  };
  const letGo = (dropped) => {
    if (!drag) return;
    const { moved, back, skip } = drag;
    drag = null;
    label.hidden = true;
    root.classList.remove("rv-held");
    rvSwallowClick();
    const progress = onRecord(target);
    if (dropped && moved) {
      playing = progress !== null && !skip;
      target = playing ? rvArmAngle(progress) : RV_GEO.restAngle;
    } else target = back;
    wake();
    if (moved) onDrop(progress, !dropped, skip);
    else if (dropped) onTap();
  };
  grip.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault();
    try { grip.setPointerCapture(e.pointerId); } catch {}
    drag = { wanted: angle, hand: pointerAt(e), moved: false, x: e.clientX, y: e.clientY, back: target, skip: null };
    target = angle;
    root.classList.add("rv-held");
    wake();
  });
  grip.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
    if (!drag.moved) return;
    const before = target;
    // Added up in small steps, as the angle starts over from the other side above the pivot
    const hand = pointerAt(e);
    drag.wanted += (((hand.a - drag.hand.a + 540) % 360) - 180) * Math.min(hand.weight, drag.hand.weight);
    drag.hand = hand;
    const wanted = drag.wanted;
    const [rest, end] = [RV_GEO.restAngle, rvArmAngle(1)];
    drag.skip = wanted > end + RV_SKIP.next ? "next" : wanted < rest - RV_SKIP.back ? "back" : null;
    const free = Math.min(end, Math.max(rest, wanted));
    target = free + Math.min(RV_SKIP.next + 2, Math.max(-RV_SKIP.back - 2, wanted - free)) * RV_SKIP_GIVE;
    // Only the grooves turn the record: beside it, and lifted over the label, the needle touches nothing
    const groove = (a) => Math.min(end, Math.max(rvArmAngle(0), a));
    onDrag(groove(target) - groove(before), drag.skip ? null : onRecord(target));
    const a = (target * Math.PI) / 180;
    label.hidden = false;
    label.textContent = getLabel(onRecord(target), drag.skip);
    label.hidden = !label.textContent;
    label.style.left = `min(${pivot.x - Math.sin(a) * L}%, 100% - var(--rv-edge, 34px))`;
    label.style.top = `${pivot.y + Math.cos(a) * L}%`;
    wake();
  });
  grip.addEventListener("pointerup", () => letGo(true));
  grip.addEventListener("pointercancel", () => letGo(false));
  grip.addEventListener("lostpointercapture", () => letGo(false));

  draw();
  return {
    element: root,
    grip,
    /* "graphite", "silver" or "off" */
    setFinish(finish) {
      root.hidden = finish === "off";
      if (root.hidden) return;
      foot.src = RV_SPRITES[finish].base;
      metal.src = RV_SPRITES[finish].arm;
    },
    /* progress 0..1; the arm waits on its rest while paused */
    update(progress, isPlaying, byHand = false) {
      if (drag) return;
      follow = byHand;
      const nextTarget = isPlaying && progress !== null ? rvArmAngle(progress) : RV_GEO.restAngle;
      if (nextTarget === target && isPlaying === playing) return;
      target = nextTarget;
      playing = isPlaying && progress !== null;
      wake();
    },
    getPose: () => ({ angle, lift, target }),
  };
}

/* ------------------------------------------------------------- volume knob
 * In the front right corner, straight in front of the tonearm's base and as far from the front as that is from the back.
 * getLevel() -> 0..1, or null while it isn't known; onChange(level)
 */
const RV_KNOB = { x: 94, y: 93, size: 10, turn: 135, ticks: 31 }; // in % of the square; turn: degrees to each side of the middle
function rvCreateKnob({ getLevel, onChange }) {
  const { x, y, size, turn, ticks } = RV_KNOB;
  const root = document.createElement("div");
  root.className = "rv-deck";
  root.innerHTML =
    `<div class="rv-knob" style="left:${x - size / 2}%;top:${y - size / 2}%;width:${size}%;height:${size}%"><div class="rv-knob-shadow"></div><img alt="" draggable="false">` +
    '<div class="rv-knob-mark"></div><svg viewBox="-72 -72 144 144" aria-hidden="true"></svg>' +
    '<div class="rv-knob-grip" role="slider" tabindex="0" aria-label="Volume" aria-valuemin="0" aria-valuemax="100"></div><div class="rv-level"></div></div>';
  const [knob, face, mark, scale, grip, label] = [".rv-knob", "img", ".rv-knob-mark", "svg", ".rv-knob-grip", ".rv-level"].map((s) => root.querySelector(s));
  scale.innerHTML = Array.from({ length: ticks }, (_, i) => `<path d="M0-62v5" transform="rotate(${-turn + (i * 2 * turn) / (ticks - 1)})"/>`).join("");

  let level = null;
  let before = 0.5; // muted from there
  let drag = null; // { at, level, x, y, moved }
  let ownUntil = 0; // Spotify takes a moment to say the new volume
  let timer = 0;
  const draw = () => {
    root.hidden = level === null;
    if (root.hidden) return;
    const percent = Math.round(level * 100);
    mark.style.transform = `rotate(${((level * 2 - 1) * turn).toFixed(2)}deg)`;
    [...scale.children].forEach((t, i) => t.classList.toggle("rv-lit", percent > 0 && i <= level * (ticks - 1) + 0.01));
    label.textContent = percent ? `${percent}%` : "Muted";
    grip.setAttribute("aria-valuenow", percent);
    grip.setAttribute("aria-valuetext", label.textContent);
  };
  const show = () => {
    knob.classList.add("rv-live");
    clearTimeout(timer);
    if (!drag) timer = setTimeout(() => knob.classList.remove("rv-live"), 1100);
  };
  const refresh = () => {
    if (drag || performance.now() < ownUntil) return;
    const now = getLevel();
    if (now === level) return;
    level = now;
    draw();
  };
  const set = (to) => {
    level = Math.min(1, Math.max(0, to));
    ownUntil = performance.now() + 800;
    draw();
    show();
    onChange(level);
  };
  /* By the wheel, on the record as well. A notch is 5%, and a touchpad's small steps add up to the same. */
  const onWheel = (e) => {
    if (e.ctrlKey || root.hidden || !root.checkVisibility({ opacityProperty: true })) return;
    refresh();
    if (level === null) return;
    e.preventDefault();
    e.stopPropagation();
    const by = e.deltaMode ? e.deltaY * 33 : e.deltaY;
    if (by) set(level - Math.max(-0.05, Math.min(0.05, by / 2000)));
  };
  const angleAt = (e) => {
    const r = knob.getBoundingClientRect();
    return (Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) * 180) / Math.PI;
  };
  grip.addEventListener("pointerdown", (e) => {
    if (e.button || level === null) return;
    try { grip.setPointerCapture(e.pointerId); } catch {}
    drag = { at: angleAt(e), level, x: e.clientX, y: e.clientY, moved: false };
    knob.classList.add("rv-turned");
    show();
  });
  grip.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const at = angleAt(e);
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    drag.moved = true;
    // At both ends it stays, with a little slack before it turns back
    drag.level = Math.min(1.04, Math.max(-0.04, drag.level + (((at - drag.at + 540) % 360) - 180) / (2 * turn)));
    drag.at = at;
    set(drag.level);
  });
  const letGo = (tapped) => {
    if (!drag) return;
    const { moved } = drag;
    drag = null;
    knob.classList.remove("rv-turned");
    show();
    if (moved || !tapped) return;
    if (level > 0) before = level, set(0);
    else set(before);
  };
  grip.addEventListener("pointerup", () => letGo(true));
  grip.addEventListener("pointercancel", () => letGo(false));
  grip.addEventListener("lostpointercapture", () => letGo(false));
  grip.addEventListener("keydown", (e) => {
    const by = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
    if (!by || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    refresh();
    set(level + by);
  });
  draw();
  return { element: root, grip, refresh, onWheel, setFinish: (finish) => { face.src = RV_SPRITES[finish].knob; } };
}

/* -------------------------------------------------------------- background
 * The artwork itself, blurred until only its colors are left and evened out so
 * that Spotify's white and grey text stays readable on it.
 */
const RV_MAX_LIGHT = 0.15; // relative luminance: white text keeps a contrast of 5 to 1

/* The main colors of some pixels, strongest first, at least 50 degrees of hue apart. */
function rvMainColors(data) {
  const bins = Array.from({ length: 36 }, () => [0, 0, 0, 0]);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = data.subarray(i, i + 3);
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (spread < 24) continue;
    const w = spread ** 1.4;
    const bin = bins[Math.floor(rvHue(r, g, b) / 10) % 36];
    bin[0] += r * w; bin[1] += g * w; bin[2] += b * w; bin[3] += w;
    total += w;
  }
  const near = (k) => [-2, -1, 0, 1, 2].map((d) => bins[(k + d + 36) % 36]);
  const peaks = bins
    .map((_, k) => {
      const sum = near(k).reduce((a, b) => a.map((v, z) => v + b[z]), [0, 0, 0, 0]);
      return { share: sum[3] / Math.max(1, total), rgb: sum.slice(0, 3).map((v) => v / Math.max(1, sum[3])) };
    })
    .sort((a, b) => b.share - a.share);
  const found = [];
  for (const p of peaks) {
    if (p.share < 0.05 || found.length === 3) break;
    p.hue = rvHue(...p.rgb);
    if (found.every((f) => rvHueGap(f.hue, p.hue) >= 50)) found.push(p);
  }
  // Too few colored pixels to call it a color of the picture
  return total / (data.length / 4) < 12 ? [] : found;
}
function rvHue(r, g, b) {
  const high = Math.max(r, g, b);
  const d = high - Math.min(r, g, b) || 1;
  return (60 * (high === r ? (g - b) / d + 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4)) % 360;
}
const rvHueGap = (a, b) => 180 - Math.abs(180 - Math.abs(a - b));

/* Draws the background onto a new canvas. Returns null if the artwork can't be read. */
function rvPaintBackground(cover, record) {
  const N = 128;
  const make = (size) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    return [c, c.getContext("2d", { willReadFrequently: true })];
  };
  // White, black and grey areas are made see-through before the blur, so they don't wash the colors out.
  const read = (source, inset) => {
    const FINE = 400; // large enough to keep thin strokes of color apart from the white between them
    const [sharp, sharpCtx] = make(FINE);
    const w = source.naturalWidth || source.width;
    sharpCtx.imageSmoothingQuality = "high";
    sharpCtx.drawImage(source, w * inset, w * inset, w * (1 - 2 * inset), w * (1 - 2 * inset), 0, 0, FINE, FINE);
    const px = sharpCtx.getImageData(0, 0, FINE, FINE);
    const colors = rvMainColors(px.data);
    for (let i = 0; i < px.data.length; i += 4) {
      const [r, g, b] = px.data.subarray(i, i + 3);
      px.data[i + 3] = 14 + 241 * Math.min(1, ((Math.max(r, g, b) - Math.min(r, g, b)) / 150) ** 1.4);
    }
    sharpCtx.putImageData(px, 0, 0);
    const [, ctx] = make(N);
    ctx.filter = "blur(11px)";
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(sharp, 0, 0, N, N);
    ctx.filter = "none";
    return { ctx, colors, image: ctx.getImageData(0, 0, N, N) };
  };
  const colorfulness = ({ data }) => {
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
    return sum / (data.length / 4) / 255;
  };
  let image;
  let usesRecord = false;
  try {
    let art = read(cover, 0);
    let colors = art.colors;
    // A cover with a single color, or none, borrows the rest from the record.
    if (colors.length < 2) {
      usesRecord = true;
      const other = record && read(record, 0.15);
      if (other && colorfulness(art.image) < 0.06 && colorfulness(other.image) > colorfulness(art.image)) {
        art = other;
        colors = other.colors;
      } else if (other) {
        colors = [...colors, ...other.colors.filter((c) => colors.every((f) => rvHueGap(f.hue, c.hue) >= 50))].slice(0, 2);
      }
    }
    image = art.image;
    // The window shows only the middle of the canvas. A main color that is missing there gets a soft area of its own.
    const [x0, x1, y0, y1] = [0.17, 0.83, 0.3, 0.7].map((v) => Math.round(v * N));
    const shown = (hue) => {
      let n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const [r, g, b] = image.data.subarray((y * N + x) * 4, (y * N + x) * 4 + 3);
        if (Math.max(r, g, b) - Math.min(r, g, b) > 18 && rvHueGap(rvHue(r, g, b), hue) < 35) n += 1;
      }
      return n / ((x1 - x0) * (y1 - y0));
    };
    const spots = [[0.24, 0.3, 0.4], [0.84, 0.62, 0.26]];
    for (const { hue, rgb } of colors) {
      if (!spots.length || shown(hue) >= 0.16) continue;
      const [x, y, r] = spots.shift().map((v) => v * N);
      const color = rgb.map(Math.round).join(" ");
      const glow = art.ctx.createRadialGradient(x, y, 0, x, y, r);
      glow.addColorStop(0, `rgb(${color})`);
      glow.addColorStop(0.35, `rgb(${color} / .85)`);
      glow.addColorStop(1, `rgb(${color} / 0)`);
      art.ctx.fillStyle = glow;
      art.ctx.fillRect(0, 0, N, N);
    }
    image = art.ctx.getImageData(0, 0, N, N);
  } catch {
    return null;
  }
  const { data } = image;
  const toLinear = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toByte = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Pale colors gain the most; true greys stay grey.
  const boost = (rgb) => {
    const high = Math.max(...rgb);
    const s = (high - Math.min(...rgb)) / Math.max(0.0001, high);
    return 1 + Math.min(1, Math.max(0, (s - 0.03) / 0.09)) * (1.5 / Math.sqrt(s + 0.02) - 0.6);
  };
  let brightest = 0.001;
  const pixels = [];
  for (let i = 0; i < data.length; i += 4) {
    const rgb = [toLinear(data[i]), toLinear(data[i + 1]), toLinear(data[i + 2])];
    const y = luma(...rgb);
    brightest = Math.max(brightest, y);
    pixels.push([rgb, y]);
  }
  const average = [0, 0, 0];
  pixels.forEach(([rgb, y], k) => {
    const saturation = boost(rgb);
    const vivid = rgb.map((c) => Math.max(0, y + (c - y) * saturation));
    // Darkened yellow and orange look like mud, so they lean towards red.
    if (vivid[0] > vivid[1] && vivid[1] > vivid[2]) vivid[1] -= (vivid[1] - vivid[2]) * 0.5;
    const to = RV_MAX_LIGHT * Math.max(0.22, (y / brightest) ** 0.5);
    const scale = to / Math.max(0.0005, luma(...vivid));
    vivid.forEach((c, z) => {
      data[k * 4 + z] = toByte(Math.min(1, c * scale));
      average[z] += data[k * 4 + z] / pixels.length;
    });
    data[k * 4 + 3] = 255;
  });
  const [small, smallCtx] = make(N);
  smallCtx.putImageData(image, 0, 0);
  const SIZE = 512;
  const [canvas, ctx] = make(SIZE);
  ctx.imageSmoothingQuality = "high";
  ctx.filter = "blur(6px)";
  ctx.drawImage(small, -24, -24, SIZE + 48, SIZE + 48);
  // A trace of noise, or dark gradients show bands.
  const out = ctx.getImageData(0, 0, SIZE, SIZE);
  for (let i = 0; i < out.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 3;
    for (let z = 0; z < 3; z++) out.data[i + z] += n;
  }
  ctx.putImageData(out, 0, 0);
  return { canvas, usesRecord, average: `rgb(${average.map(Math.round).join(" ")})` };
}

async function rvAsPicture(canvas) {
  const img = new Image();
  img.alt = "";
  const address = URL.createObjectURL(await new Promise((done) => canvas.toBlob(done, "image/png")));
  img.src = address;
  await img.decode().catch(() => {});
  URL.revokeObjectURL(address);
  return img;
}

/* Opens a picture in a worker, as a bitmap that can be given back with close(). Chromium keeps what an <img> has decoded long after
 * its use, five megabytes for each record, and after some songs that adds up to hundreds. */
const rvOpening = { worker: null, waiting: new Map(), count: 0, rest: 0 };
function rvOpen(url) {
  const o = rvOpening;
  if (!/^(https?|data):/.test(url) || url.startsWith(location.origin + "/")) return Promise.resolve(null);
  try {
    if (!o.worker) {
      const code = `onmessage = async ({ data: { id, url } }) => {
        let picture = null;
        try {
          let file;
          if (url.startsWith("data:")) {
            const text = atob(url.slice(url.indexOf(",") + 1)), bytes = new Uint8Array(text.length);
            for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
            file = new Blob([bytes], { type: url.slice(5, url.indexOf(";")) });
          } else {
            const get = async (cache) => { const r = await fetch(url, { cache }); if (!r.ok) throw 0; return r.blob(); };
            file = await get("default").catch(() => get("reload"));
          }
          picture = await createImageBitmap(file);
        } catch {}
        postMessage({ id, picture }, picture ? [picture] : []);
      }`;
      const address = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      o.worker = new Worker(address);
      const end = () => {
        o.worker?.terminate();
        o.worker = null;
        for (const done of o.waiting.values()) done(null);
        o.waiting.clear();
      };
      o.worker.onerror = end;
      o.worker.onmessage = ({ data }) => {
        URL.revokeObjectURL(address);
        o.waiting.get(data.id)?.(data.picture);
        o.waiting.delete(data.id);
        clearTimeout(o.rest);
        if (!o.waiting.size) o.rest = setTimeout(end, 5000);
      };
    }
  } catch {
    return Promise.resolve(null);
  }
  clearTimeout(o.rest);
  return new Promise((done) => {
    const id = ++o.count;
    o.waiting.set(id, done);
    o.worker.postMessage({ id, url });
  });
}

/* A bitmap, or an <img> where that isn't possible. Give it back after use. */
async function rvLoadArtwork(url) {
  return (await rvOpen(url)) || rvLoadImage(url);
}

function rvLoadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
      resolve(img);
    };
    img.onerror = async () => {
      // A copy cached from an ordinary <img> may not be readable, so ask for a fresh one.
      if (img.src.startsWith("blob:")) return URL.revokeObjectURL(img.src), resolve(null);
      try {
        img.src = URL.createObjectURL(await (await fetch(url, { cache: "reload" })).blob());
      } catch {
        resolve(null);
      }
    };
    img.src = url;
  });
}

async function rvLoadFirst(urls) {
  for (const url of new Set(urls)) {
    const img = /^(https?|blob|data):/.test(url) && (await rvLoadArtwork(url));
    if (img) return img;
  }
  return null;
}

/* The clock fonts that come with the app, besides Bevan. Each file in fonts/ has only the digits and the colon. */
const PH_FACES = ["google-sans-flex", "roboto", "inter", "jost", "nunito", "fredoka", "comfortaa", "roboto-slab", "dm-serif-display", "abril-fatface", "oswald", "bebas-neue", "big-shoulders", "orbitron", "space-mono"];

/* ---- the clock in a screenshot of a lock screen ----
 * Android doesn't tell an app what the phone's own clock looks like, but a picture of it does. Everything here is done on the phone. */
const PH_SHOT = 540; // the width the picture is made, in pixels
const PH_CELLS = [36, 48]; // a digit's shape is compared as a grid of this many cells
const PH_ALIKE = 0.4; // two sets of digits that differ more than this are not the same clock

/* The shape of a part of a picture: how much of each cell is ink. `ink(x, y)` tells whether a pixel is. */
function phShape(ink, x0, y0, wide, high) {
  const [w, h] = PH_CELLS, cells = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < h; i++) for (let k = 0; k < w; k++) {
    let n = 0;
    for (let a = 0; a < 9; a++) if (ink(x0 + Math.floor(((k + ((a % 3) + 0.5) / 3) / w) * wide), y0 + Math.floor(((i + (Math.floor(a / 3) + 0.5) / 3) / h) * high))) n++;
    sum += cells[i * w + k] = n / 9;
  }
  return { cells, mean: sum / cells.length, ratio: wide / high };
}
/* How different two shapes are, with their proportions */
function phUnlike(a, b) {
  let sum = 0;
  for (let i = 0; i < a.cells.length; i++) sum += Math.abs(a.cells[i] - b.cells[i]);
  return (0.5 * sum) / a.cells.length / Math.max(0.12, (a.mean + b.mean) / 2) + 0.5 * Math.abs(Math.log(a.ratio / b.ratio));
}
/* The shapes of a font's ten digits */
function phShapes(font) {
  const size = 200, pen = Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d", { willReadFrequently: true });
  pen.font = `120px "${font}"`;
  return [..."0123456789"].map((c) => {
    pen.clearRect(0, 0, size, size);
    pen.fillText(c, 40, 150);
    const { data } = pen.getImageData(0, 0, size, size), ink = (x, y) => data[(y * size + x) * 4 + 3] > 127;
    let [l, t, r, b] = [size, size, 0, 0];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (ink(x, y)) (l = Math.min(l, x)), (r = Math.max(r, x + 1)), (t = Math.min(t, y)), (b = Math.max(b, y + 1));
    return r ? phShape(ink, l, t, r - l, b - t) : null;
  });
}
/* The connected parts of what is lighter or darker than a limit, as boxes: { id, l, t, r, b }. `of` has the part of every pixel. */
function phParts(gray, W, H, limit, light, of) {
  const above = [0], boxes = [null]; // above: a part that has turned out to belong to another one
  const root = (i) => { while (above[i] !== i) i = above[i] = above[above[i]]; return i; };
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    if (light ? gray[i] <= limit : gray[i] >= limit) { of[i] = 0; continue; }
    const up = y ? of[i - W] : 0, left = x ? of[i - 1] : 0;
    let part = left || up;
    if (!part) (part = above.length), above.push(part), boxes.push({ l: x, t: y, r: x + 1, b: y + 1 });
    else if (left && up) { const [a, b] = [root(left), root(up)]; if (a !== b) above[Math.max(a, b)] = Math.min(a, b); part = Math.min(a, b); }
    of[i] = part;
    const box = boxes[part];
    if (x < box.l) box.l = x;
    if (x >= box.r) box.r = x + 1;
    box.b = y + 1;
  }
  const found = new Map();
  for (let i = 1; i < above.length; i++) {
    const id = root(i), box = boxes[i], all = found.get(id);
    if (!all) found.set(id, { ...box, id });
    else (all.l = Math.min(all.l, box.l)), (all.t = Math.min(all.t, box.t)), (all.r = Math.max(all.r, box.r)), (all.b = Math.max(all.b, box.b));
  }
  return { parts: [...found.values()], root };
}
/* Parts that could be a time: three or four of the same height in one row, or two over two */
function phTimes(parts, W, H) {
  const like = parts.filter((p) => { const h = p.b - p.t, w = p.r - p.l; return h > 0.035 * H && h < 0.2 * H && w > 0.1 * h && w < 1.35 * h; });
  const out = [], rowOf = (a, h) => like.filter((p) => Math.abs(p.b - p.t - h) < 0.09 * h && Math.abs(p.b - a.b) < 0.09 * h).sort((p, q) => p.l - q.l);
  for (const a of like) {
    const h = a.b - a.t, row = rowOf(a, h);
    if (row[0] !== a) continue;
    if (row.length === 3 || row.length === 4) out.push({ digits: row, one: true });
    if (row.length === 2) for (const b of like) {
      if (b.t <= a.b - 0.1 * h || b.t >= a.b + 0.9 * h) continue;
      const under = rowOf(b, h);
      if (under.length === 2 && under[0] === b && Math.abs(under[0].l + under[1].r - row[0].l - row[1].r) < 0.12 * W) out.push({ digits: [...row, ...under], one: false });
    }
  }
  return out.filter(({ digits }) => Math.abs(Math.min(...digits.map((d) => d.l)) + Math.max(...digits.map((d) => d.r)) - W) < 0.5 * W);
}
/* Looks for the clock in a picture. `fonts`: [{ id, font }]. Resolves to { one, height, ids }: the height of a digit as a share of the
 * picture's width, and the ids of the fonts, the closest first. null if there is none. */
async function phFindClock(picture, fonts) {
  const W = PH_SHOT, whole = Math.round((picture.height * W) / picture.width), top = Math.round(0.05 * whole), H = Math.round(0.45 * whole);
  if (whole < 1.4 * W) return null; // not a phone's screen
  const pen = Object.assign(document.createElement("canvas"), { width: W, height: H }).getContext("2d", { willReadFrequently: true });
  pen.imageSmoothingQuality = "high";
  pen.drawImage(picture, 0, -top, W, whole);
  const { data } = pen.getImageData(0, 0, W, H), gray = new Uint8Array(W * H), of = new Int32Array(W * H);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2];
  const shapes = fonts.map(({ id, font }) => ({ id, digits: phShapes(font) })).filter(({ digits }) => digits.every(Boolean));
  let best = null;
  for (let limit = 35; limit < 250; limit += 12) {
    await new Promise((then) => setTimeout(then)); // the screen goes on meanwhile
    for (const light of [true, false]) {
      const { parts, root } = phParts(gray, W, H, limit, light, of);
      for (const { digits, one } of phTimes(parts, W, whole)) {
        const seen = digits.map((d) => phShape((x, y) => of[y * W + x] && root(of[y * W + x]) === d.id, d.l, d.t, d.r - d.l, d.b - d.t));
        const most = digits.length === 4 ? [2, 9, 5, 9] : [9, 5, 9]; // no hour starts with a 3, and no minute with a 6
        const all = shapes.map((s) => ({ id: s.id, off: seen.reduce((sum, d, i) => sum + Math.min(...s.digits.slice(0, most[i] + 1).map((n) => phUnlike(d, n))), 0) / seen.length })).sort((a, b) => a.off - b.off);
        if (!best || all[0].off < best.off) best = { off: all[0].off, one, height: digits.map((d) => d.b - d.t).sort((a, b) => a - b)[1] / W, ids: all.map((s) => s.id) };
      }
    }
  }
  return best && best.off < PH_ALIKE ? best : null;
}

/* ================================================================== the phone's screens
 * The app and the four lock screen types, from the final design. Both show the same record, cover and arm, so there is one of each
 * and a pose says where they are. Every movement is a number that runs from one value to the next, and the pose follows from those.
 *
 * Lengths are those of a screen of 360 x 780, scaled to the real one. Places are [left, top, width].
 */
const PH_EASE = (u) => ((u = Math.max(0, Math.min(1, u))), u * u * u * (u * (u * 6 - 15) + 10));
const PH_ONWARD = (u) => 1 - (1 - Math.max(0, Math.min(1, u))) ** 3; // for what moves already: it doesn't stop in between
const phMix = (a, b, k) => (typeof a === "number" ? a + (b - a) * k : a.map((v, i) => v + (b[i] - v) * k));
const PH_REST = -0.22; // where the arm waits beside the record, as a share of the song
const PH_PIVOT = [94, 7];
const PH_BACK = 6; // degrees past its rest where the arm asks for the song before
const PH_EDGE = 24; // the strip along the edge of the screen a finger needn't reach
const PH_ARM_SPIN = 100; // degrees the record turns per degree of the arm in the hand
const PH_ZOOM = [0.65, 1, 1.4]; // the sizes of the lock screen's clock that could be chosen before it could be dragged

/* The arm's angle for a share of the song. The pivot may stand anywhere outside the grooves. */
function phArm([px, py], p) {
  const L = RV_GEO.armLength;
  const [dx, dy] = [px - 50, 50 - py];
  const d = Math.hypot(dx, dy);
  const r = 50 * (RV_GEO.grooveOuter + (RV_GEO.grooveInner - RV_GEO.grooveOuter) * p);
  return ((Math.atan2(dx, dy) - Math.acos(Math.max(-1, Math.min(1, (d * d + L * L - r * r) / (2 * d * L))))) * 180) / Math.PI;
}

/* The other way round: the share of the song at an angle. Below 0 the needle is beside the grooves, above 1 over the label. */
function phShare([px, py], angle) {
  const a = (angle * Math.PI) / 180, L = RV_GEO.armLength;
  const r = Math.hypot(px - Math.sin(a) * L - 50, py + Math.cos(a) * L - 50) / 50;
  return (RV_GEO.grooveOuter - r) / (RV_GEO.grooveOuter - RV_GEO.grooveInner);
}

const PH_DAY = '<span></span><span class=charge role=img hidden><svg viewBox="0 0 22 22" width=21 height=21><circle cx=11 cy=11 r=9.100 stroke-width=2.300 opacity=.28 /><circle class=left cx=11 cy=11 r=9.100 stroke-width=2.300 pathLength=100 transform="rotate(-90 11 11)"/><path class="f hub" fill-rule=evenodd /></svg><span></span></span>';
/* The clock has hours over minutes, like the one on a Samsung, or both in one line. The date and the battery are below. */
const PH_CLOCK = { width: 118, height: 150, digit: 67.5, widest: 57, day: 33 };
const phClock = (one) => (one ? { width: 270, height: PH_CLOCK.digit } : PH_CLOCK);
const phLargest = (one) => (one ? 1.15 : 1.4), PH_SMALLEST = 0.5;
/* Where everything is on lock screen type i (0 to 2) with a clock of size z, in one line or two. Everything makes room for the clock.
 * clock: [left, top, width, size] */
function phLock(up, i, z, one) {
  const { width, height } = phClock(one);
  if (!up) z = Math.min(z, one ? [0.7, 0.65, 1.15][i] : 1.2); // or there is no room for it beside the vinyl, or below it
  const middle = (height) => (360 - height) / 2, tall = height * z + PH_CLOCK.day;
  const L = { pivot: PH_PIVOT };
  if (up) {
    const under = 85 + tall, wide = (593 - under) / 1.66;
    L.away = [-wide - 50, under + 12, wide]; // straight out to the left, so the cover never passes the clock
    L.clock = [0, 85, 360, z];
    if (i === 0) {
      const room = 580 - under, s = Math.min(330, room - 40);
      Object.assign(L, { record: [(356 - s) / 2, under + 0.55 * (room - s), s], song: [580, 180] });
    } else if (i === 1) {
      const s = wide;
      Object.assign(L, { record: [(360 - s) / 2, under + 12 + 0.66 * s, s], pivot: [98, 84], cover: [(360 - s) / 2, under + 12, s], song: [634, Math.max(180, s)] });
    } else {
      const d = under - 268;
      Object.assign(L, { record: [-164 + 0.6 * d, 352 + d, 480 - 0.6 * d], name: [0, under + 8] });
    }
    return L;
  }
  const side = (560 - 95.2) / 1.66;
  L.away = [-side - 60, middle(side), side];
  if (i === 0) {
    const wide = Math.max(110, width * z), x = 66 + wide, s = Math.min(312, 520 - x);
    Object.assign(L, { record: [(x + 520 - s) / 2, middle(s) + 8, s], clock: [36, middle(tall), wide, z], song: [546, 144, 20, 200, 0] });
  } else if (i === 1) {
    // A column of its own: the clock, the name and the line are centered on each other
    const x = 554, s = (560 - 95.2) / 1.66, y = middle(tall + 78);
    Object.assign(L, { record: [36 + 0.66 * s, middle(s), s], pivot: [100, 8], cover: [36, middle(s), s], clock: [x, y, 200, z], song: [x, y + tall + 12, 19, 176, 1] });
  } else {
    const y = middle(tall + 48);
    Object.assign(L, { record: [-96, 30, 430], clock: [410, y, 330, z], name: [410, y + tall + 6] });
  }
  return L;
}
/* The same for the app: the record alone, with its cover, above the list of vinyls, under the lyrics, and beside them */
const PH_APP = { alone: [-92, 84, 372], middle: [29, 140, 302], cover: [60, 94, 240], under: [66, 238, 228], list: [14, 304, 332], settings: [-25, 604, 410], low: [7, 512, 326], edge: [-50, 37, 300], whole: [44, 34, 262] };

/* The three colors that the app takes from an album's cover: a light one for its text and icons, a dark one to write on that, and a
 * very dark one for the sheets. `art` and `ground` are the pixels of the cover and of its blurred background. */
const PH_LCH = {
  of(r, g, b) {
    const [R, G, B] = [r, g, b].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, z = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, z), Math.atan2(z, a), 0.2126 * R + 0.7152 * G + 0.0722 * B];
  },
  rgb(L, C, h) {
    for (;; C *= 0.93) { // less color until a screen can show it
      const a = C * Math.cos(h), z = C * Math.sin(h);
      const l = (L + 0.3963377774 * a + 0.2158037573 * z) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * z) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * z) ** 3;
      const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
      if (C < 0.002 || rgb.every((v) => v > -0.002 && v < 1.002)) return rgb.map((v) => Math.round(255 * ((v = Math.max(0, Math.min(1, v))) <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)));
    }
  },
};
/* The colors to choose from for the clock and the text. They stay the same with every album, only "auto" doesn't. */
const PH_TINTS = { white: [255, 255, 255], yellow: [255, 224, 102], orange: [255, 190, 122], pink: [255, 183, 206], purple: [212, 190, 255], blue: [158, 210, 255], green: [158, 232, 180] };
function phColors(art, ground, chosen) {
  const side = Math.sqrt(ground.length / 4);
  let [a, z, n, lights] = [0, 0, 0, []];
  for (let i = 0; i < ground.length; i += 4) {
    const [, C, h, light] = PH_LCH.of(ground[i], ground[i + 1], ground[i + 2]);
    const [x, y] = [((i / 4) % side) / side, Math.floor(i / 4 / side) / side];
    if (x > 0.25 && x < 0.75 && y > 0.15 && y < 0.88) lights.push(light);
    if (x > 0.3 && x < 0.7 && y > 0.5 && y < 0.85) a += C * Math.cos(h), z += C * Math.sin(h), n++; // behind the song's name and the buttons
  }
  const deep = Math.hypot(a, z) / n, way = Math.atan2(z, a);
  const bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]); // of hues: how much, and the average direction and strength
  const count = (C, h, much) => {
    // Colors that stand out from what is behind the text count more
    const w = C * much * (1.1 - Math.cos(h - way) * Math.min(1, deep * 20)), bin = bins[Math.floor((h / Math.PI + 1) * 12) % 24];
    bin[0] += w; bin[1] += w * Math.cos(h); bin[2] += w * Math.sin(h); bin[3] += w * C;
  };
  for (let i = 0; i < art.length; i += 4) {
    const [L, C, h] = PH_LCH.of(art[i], art[i + 1], art[i + 2]);
    if (C > 0.02) count(C, h, L ** 5); // light ones first
  }
  // The background shows the cover's colors stronger than the cover itself does
  for (let i = 0; i < ground.length; i += 4) {
    const [, C, h] = PH_LCH.of(ground[i], ground[i + 1], ground[i + 2]);
    if (C > 0.02) count(C, h, 0.1);
  }
  const around = bins.map((_, k) => [23, 0, 1].reduce((sum, d) => sum.map((v, i) => v + bins[(k + d) % 24][i]), [0, 0, 0, 0]));
  const best = around.reduce((a, b) => (b[0] > a[0] ? b : a)), much = Math.min(1, best[0] / (art.length / 4) / 0.004);
  const hue = Math.atan2(best[2], best[1]), strong = (best[3] / (best[0] || 1)) * much;
  // It can be read on nearly all of the background: lighter first, and if white isn't enough the background gets darker
  const behind = lights.sort((p, q) => p - q)[Math.floor(lights.length * 0.95)], enough = (rgb, by = 1) => (PH_LCH.of(...rgb)[3] + 0.05) / (behind * by + 0.05) >= 4.5;
  let L = 0.9, light = PH_LCH.rgb(L, Math.min(0.11, 1.2 * strong), hue);
  while (!enough(light) && L < 0.985) light = PH_LCH.rgb((L += 0.01), Math.min(0.11, 1.2 * strong), hue);
  const auto = light;
  if (chosen) light = chosen;
  let shade = 0; // of black over the background, in the way a screen mixes them
  while (!enough(light, (1 - shade) ** 2.2) && shade < 0.7) shade += 0.02;
  return { auto, light, ink: PH_LCH.rgb(0.27, Math.min(0.05, deep), way), shade };
}

/* A song's name in the app: one line of up to 56, two of up to 36 where one would be smaller than 40, or three of 26 where even two
 * would be smaller than that. So the vinyl above has the same place with every name. Gives its lines and size, or no lines if even
 * three have to be cut off. */
const PH_NAMES = new Map(), PH_FONT = "800 100px Figtree, Inter, system-ui, sans-serif";
function phName(text) {
  if (PH_NAMES.has(text)) return PH_NAMES.get(text);
  const pen = document.createElement("canvas").getContext("2d");
  pen.font = PH_FONT;
  pen.letterSpacing = "-3px";
  const wide = (lines) => Math.max(...lines.map((l) => pen.measureText(l).width)), words = text.trim().split(/\s+/);
  const cuts = (w, n) => (n === 1 ? [[w.join(" ")]] : w.slice(1).flatMap((_, i) => cuts(w.slice(i + 1), n - 1).map((rest) => [w.slice(0, i + 1).join(" "), ...rest])));
  let best = { size: 0 };
  if (words.length < 25) for (const n of [1, 2, 3]) {
    const all = cuts(words, n);
    if (!all.length) break;
    const lines = all.reduce((a, b) => (wide(b) <= wide(a) ? b : a)), size = Math.min([56, 36, 26][n - 1], 31200 / wide(lines));
    if (size > best.size) best = { lines, size };
    if (size >= [40, 26, 0][n - 1]) break;
  }
  if (best.size < 26) best = { lines: null, size: 26 };
  PH_NAMES.set(text, best);
  return best;
}

/* A vinyl's name: on one line as large as it fits, else on two smaller ones. What is longer still ends in dots. Either way it is in the
 * middle of the same place, so the space above and below it stays even. */
function phKindSize(text) {
  const pen = document.createElement("canvas").getContext("2d"), words = text.trim().split(/\s+/);
  for (let size = 36; size > 18; size--) {
    pen.font = PH_FONT.replace("100px", `${size}px`);
    pen.letterSpacing = `${-0.025 * size}px`;
    let lines = 1, line = "", fits = true;
    for (const word of words) {
      const more = line ? `${line} ${word}` : word;
      if (pen.measureText(more).width <= 318) { line = more; continue; }
      fits &&= pen.measureText(word).width <= 318;
      if (line) lines++;
      line = word;
    }
    if (fits && (lines === 1 || (lines === 2 && size <= 22))) if (lines === 2 || size >= 24) return { size, lines };
  }
  return { size: 19, lines: 2 };
}

/* A digit's sides: how far its ink is from the left and the right of its own box, from top to bottom, as shares of the height of a 0 */
const PH_DIGITS = new Map();
function phDigits(font) {
  if (PH_DIGITS.has(font)) return PH_DIGITS.get(font);
  const pen = Object.assign(document.createElement("canvas"), { width: 200, height: 150 }).getContext("2d", { willReadFrequently: true });
  pen.font = `100px "${font}"`;
  const tall = pen.measureText("0").actualBoundingBoxAscent || 70, all = {};
  for (const c of "0123456789:") {
    const { actualBoundingBoxLeft: l, actualBoundingBoxRight: r } = pen.measureText(c), wide = l + r;
    pen.clearRect(0, 0, 200, 150);
    pen.fillText(c, 20 + l, 20 + tall);
    const { data } = pen.getImageData(0, 0, 200, 150), left = [], right = [];
    let ink = 0;
    for (let i = 0; i < 24; i++) {
      const y = Math.round(20 + (tall * (i + 0.5)) / 24);
      let a = -1, b = -1;
      for (let x = 0; x < 200; x++) if (data[(y * 200 + x) * 4 + 3] > 127) { if (a < 0) a = x; b = x; ink++; }
      left.push(a < 0 ? 0.4 : Math.max(0, (a - 20) / tall));
      right.push(a < 0 ? 0.4 : Math.max(0, (20 + wide - 1 - b) / tall));
    }
    all[c] = { l, wide, left, right, ink: ink / 24 / wide };
    if (c === ":") { const m = pen.measureText(c); all[c].middle = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2; }
  }
  // The space between two digits looks the same when there is as much room between their sides on average, not between their boxes. A 1
  // has little ink there, so it goes closer. Two zeros give the measure, and in a thin font they are further apart.
  const room = (a, b, gap) => a.right.reduce((sum, r, i) => sum + Math.min(0.3, r + b.left[i] + gap), 0) / 24;
  const apart = 0.16 - 0.14 * Math.min(0.7, all[0].ink), wanted = room(all[0], all[0], apart);
  const gap = (a, b) => { if (a === ":" || b === ":") return 2 * apart * tall; let g = 0.8 * apart; while (g < 0.15 && room(all[a], all[b], g) < wanted) g += 0.005; return g * tall; };
  const digits = { tall, all, gap, widest: Math.max(...[..."0123456789"].map((c) => all[c].wide)) };
  if ([...document.fonts].some((f) => f.family.replace(/"/g, "") === font && f.status === "loaded")) PH_DIGITS.set(font, digits);
  return digits;
}
/* Draws the time in the svg `el`, hours over minutes or both in one line, each line in the middle and all digits as high as Samsung's.
 * Returns how wide it is. */
function phFace(el, hours, minutes, font, one) {
  const { digit, widest } = PH_CLOCK, { width, height } = phClock(one), { tall, all, gap, widest: most } = phDigits(font);
  const size = digit / tall, rows = one ? [`${hours}:${minutes}`] : [hours, minutes];
  const lines = rows.map((row) => { const digits = [...row], gaps = digits.map((c, i) => (i ? gap(digits[i - 1], c) : 0)); return { digits, gaps, long: size * digits.reduce((sum, c, i) => sum + gaps[i] + all[c].wide, 0) }; });
  const narrow = Math.min(1, widest / (size * most), one ? width / lines[0].long : 1);
  el.style.fontFamily = `"${font}"`;
  el.setAttribute("width", width);
  el.setAttribute("height", height);
  el.setAttribute("viewBox", `0 0 ${width} ${height}`);
  el.innerHTML = lines.map(({ digits, gaps, long }, y) => {
    let x = width / 2 - (narrow * long) / 2;
    return digits.map((c, i) => {
      x += narrow * size * gaps[i];
      const at = x + narrow * size * all[c].l;
      x += narrow * size * all[c].wide;
      // The colon belongs to the small letters in most fonts. Here it is halfway up the digits.
      return `<text font-size="${(100 * size).toFixed(2)}" transform="translate(${at.toFixed(2)} ${(c === ":" ? digit / 2 + size * all[c].middle : y ? height : digit).toFixed(2)}) scale(${narrow.toFixed(4)} 1)">${c}</text>`;
    }).join("");
  }).join("");
  return narrow * Math.max(...lines.map((l) => l.long));
}

const PH_ICONS = {
  player: '<path d="M17.300 5.700A9 9 0 1 0 19.800 9.500"/><circle cx=11.300 cy=12.500 r=1.700 /><path d="M21 3.200L19 11.500l-3.200 3.300"/><circle class=f cx=21 cy=3 r=1.200 />',
  prev: '<path class=f d="M19 5v14L8 12z"/><rect class=f x=5 y=5 width=2.4 height=14 rx=1 />',
  next: '<path class=f d="M5 5v14l11-7z"/><rect class=f x=16.6 y=5 width=2.4 height=14 rx=1 />',
  pause: '<rect class=f x=6 y=4.5 width=4 height=15 rx=1.4 /><rect class=f x=14 y=4.5 width=4 height=15 rx=1.4 />',
  play: '<path class=f d="M7.5 4.6v14.8a.8.8 0 0 0 1.2.7l11.6-7.400a.8.8 0 0 0 0-1.400L8.700 3.900a.8.8 0 0 0-1.200.7z"/>',
  lyrics: '<path d="M4 6h16M4 11h11M4 16h14"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', out: '<path d="M8 16L17 7M9.500 7H17v7.500"/>', up: '<path d="M6 14.5l6-6 6 6"/>',
  on: '<path d="M9 5.500l6.500 6.500L9 18.500"/>',
  disc: '<circle cx=12 cy=12 r=9 /><circle cx=12 cy=12 r=2.6 />', find: '<circle cx=10.500 cy=10.500 r=6 /><path d="M15 15l5 5"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx=15 cy=7 r=2.200 /><circle cx=9 cy=17 r=2.200 />',
  photo: '<rect x=3 y=4 width=18 height=16 rx=2 /><path d="M4 17l5-5 4 4 3-3 4 4"/>', lines: '<path d="M4 8.500h16M7 15.500h10"/>', check: '<path d="M5 12.5l4.6 4.6L19 7.5" stroke-width=2.4 />',
};
const phIcon = (name, size = 24) => `<svg viewBox="0 0 24 24" width=${size} height=${size} aria-hidden=true>${PH_ICONS[name]}</svg>`;
const phEl = (html) => {
  const box = document.createElement("div");
  box.innerHTML = html.trim();
  return box.firstElementChild;
};
/* The link to Discogs along the edge of the vinyl. It stands still while that turns. The wide line under it is for the finger. */
const PH_NOTICE = "This application uses Discogs' API but is not affiliated with, sponsored or endorsed by Discogs. 'Discogs' is a trademark of Zink Media, LLC."; // Discogs asks for these words
const phAround = (name) => `<a class="credit around" aria-label="Data provided by Discogs"><svg width=360 height=780><path id=around-${name} /><text><textPath href="#around-${name}" startOffset="50%">Data provided by Discogs</textPath></text></svg></a>`;
const phTime = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

const PH_WAITS = {
  offline: "No internet. The real vinyl loads once you're back online.",
  wifi: "Waiting for Wi-Fi. You can allow any network in Settings.",
  dead: "You're connected, but there's no internet. Spinyl keeps trying.",
  busy: "Discogs is busy. Spinyl keeps trying.",
  failed: "Discogs isn't answering. Spinyl keeps trying.",
  token: "Discogs didn't accept your token. Add a new one in Settings.",
};
const PH_XIAOMI = /xiaomi|redmi|poco/i;
function createPhoneUI(engine) {
  const player = Spicetify.Player;
  const phone = window.Phone;
  const unseen = () => document.hidden || !!phone.dark; // so a change needs no movement
  const settings = engine.settings;
  const root = document.createElement("div");
  root.id = "ph";
  root.innerHTML = `
    <div class=world>
      <div class=bgs></div><div class=shade></div><div class=darker></div>
      <div class="rec last"><div class=disc><canvas></canvas><div class=sheen></div></div></div>
      <div class="rec now"><div class=disc><div class=sheen></div></div><div class=dim></div></div><div class=others></div>
      <div class="ghost last"></div><div class="ghost now"></div>
      <canvas class="cover last"></canvas><canvas class="cover now"></canvas><canvas class="cover lone"></canvas><canvas class="cover label"></canvas>
      <div class=arm></div>
    </div>
    <div class="stage app">
      <div class=soft></div>
      <div class=main>
        <button class=open>Open Spotify ${phIcon("out", 16)}</button>
        <button class=gear aria-label=Settings>${phIcon("settings", 26)}</button>
        <button class=vinyl aria-label="Show or hide the cover"></button>
        <b class=big></b>
        <div class=about><span class=album></span><span class=time></span></div>
        <div class=line role=slider aria-label="Place in the song" tabindex=0><div class=bar><i></i></div></div>
        <div class=controls><button class=choose aria-label="Choose vinyl">${phIcon("disc", 28)}</button><button data-do=back aria-label="Previous song">${phIcon("prev", 28)}</button><button data-do=toggle aria-label="Play or pause"></button><button data-do=next aria-label="Next song">${phIcon("next", 28)}</button><button class=words aria-label=Lyrics>${phIcon("lyrics", 28)}</button></div>
      </div>
      <div class=empty><b>Nothing is playing</b><span>Play something in Spotify to see its vinyl here.</span><button class=open>Open Spotify ${phIcon("out", 16)}</button></div>
      <div class="page pick" role=dialog aria-label="Choose vinyl"><h2>Choose vinyl</h2>
        <div class=which><button value=0>Real<i class=waits></i></button><button value=1>Made up</button></div>
        <p class=nothing></p><p class=nothing></p>
        <button class=field aria-label="Use this vinyl"></button><button class=again>Try again</button>
        <div class=kinds></div><div class=tones role=group aria-label="Color of the vinyl"></div><a class=credit>Data provided by Discogs</a>
        <button class=find><i>${phIcon("find", 22)}</i>Find a photo</button><button class=mine></button><button class=close aria-label=Close>${phIcon("close", 26)}</button></div>
      ${phAround("app")}
      <div class="page options" role=dialog aria-label=Settings><h2>Settings</h2>
        <div class=set>Lock screen<div data-key=lock><button value=1>On</button><button value=0>Off</button></div></div>
        <div class=set>Clock on the lock screen<div><button class=change aria-label="Change the clock"><svg></svg>${phIcon("on", 22)}</button></div></div>
        <div class=set>Tonearm<div data-key=arm><button value=silver>Silver</button><button value=graphite>Graphite</button></div></div>
        <div class=set>Look for new vinyls on<div data-key=search><button value=wifi>Wi-Fi</button><button value=any>Any network</button></div></div>
        <div class=set>Clock and text<div class=tints data-key=tint><button value=auto aria-label="Matches the album">A</button>${Object.entries(PH_TINTS).map(([name, rgb]) => `<button value=${name} aria-label="${name[0].toUpperCase() + name.slice(1)}" style="--tone:rgb(${rgb.join()})"></button>`).join("")}</div></div>
        <p class=small>${PH_NOTICE}</p><a class=credit>Data provided by Discogs</a><button class=token></button><button class=close aria-label=Close>${phIcon("close", 26)}</button>
      </div>
      <div class="page clock" role=dialog aria-label="Clock on the lock screen"><i class=ring></i>
        <button class=frame><svg class=face></svg><span class=day>${PH_DAY}</span></button><button class=turn aria-label="Clock in one line or two"><svg viewBox="0 0 24 24" width=13 height=13></svg></button><button class=pull aria-label="Size of the clock"><svg viewBox="0 0 24 24" width=13 height=13><path d="M9 4H4v5M15 20h5v-5M4.500 4.500l15 15"/></svg></button>
        <div class=strip role=group aria-label="Font of the clock"></div>
        <button class=shot>${phIcon("photo", 20)}Match a screenshot</button><button class=use>Done</button>${phAround("clock")}</div>
      <form class="page key" role=dialog aria-label="Discogs token"><h2>Discogs token</h2>
        <p>Most record photos come from Discogs, which needs a free token. Open its settings, choose <b>Generate new token</b>, copy it and paste it here. It stays on this phone and goes only to Discogs.</p>
        <button type=button class=site>Open Discogs settings ${phIcon("out", 16)}</button>
        <input type=password autocomplete=off autocapitalize=off spellcheck=false placeholder="Paste the token" aria-label="Discogs token"><button class=save>Save</button>
        <p class=small>${PH_NOTICE}</p><a class=credit>Data provided by Discogs</a><button type=button class=close aria-label=Close>${phIcon("close", 26)}</button></form>
      <div class=setup><h1>Spinyl</h1><p>The real record of the album you play, spinning with the music.</p>
        <div class=step data-step=listener><b>See what Spotify plays</b><span>Turn on notification access for Spinyl. Android only tells apps with that access what is playing. Spinyl reads nothing else from your notifications.</span><button>Turn on</button><button class=blocked>It's greyed out</button></div>
        <div class=step data-step=overlay><b>Show the lock screen</b><span>Let Spinyl appear on top of other apps, so it can open when the screen turns off.</span><button>Turn on</button></div>
        <div class=step data-step=xiaomi hidden><b>Allow it on your Xiaomi</b><span>Turn on “Show on Lock screen” and “Display pop-up windows while running in the background”. Without them the lock screen can't open.</span><button>Open</button></div>
        <div class=step data-step=token><b>Find more records</b><span>Add a free Discogs token. Without it only the Cover Art Archive is searched, and far fewer albums have a photo there.</span><button>Add token</button></div>
        <button class=done>Start</button></div>
    </div>
    <div class="stage lyr tall">
      <button class=vinyl aria-label="Close the lyrics"></button><div class="words large"></div><p class=none></p>
      <div class=names><b class=title></b><span class=album></span></div>${phAround("tall")}
    </div>
    <div class="stage lyr wide">
      <button class=vinyl aria-label="Size of the vinyl"></button><div class="words large"></div><div class=words></div><p class=none></p>
      <div class=names><b class=title></b><span class=album></span></div><button class=leave aria-label="Close the lyrics">${phIcon("lyrics", 22)}</button>${phAround("wide")}
    </div>
    <div class="stage lock">
      <svg class=face width=${PH_CLOCK.width} height=${PH_CLOCK.height}></svg><div class=day>${PH_DAY}</div>
      ${["", " centered"].map((c) => `<div class="song${c}"><b class=title></b><span class='album artist'></span><div class=bar><i></i></div></div>`).join("")}
      <div class=name><b class=title></b><span class="album artist"></span></div>
      <button class=enter aria-label="Open Spinyl">${phIcon("player", 22)}</button>
      ${phAround("lock")}
    </div>
    <div class=toast role=status></div>`;
  document.body.append(root);
  const $ = (s, from = root) => from.querySelector(s);
  const all = (s, from = root) => [...from.querySelectorAll(s)];
  const [world, app, tall, lyr, lock] = [".world", ".app", ".tall", ".wide", ".lock"].map((s) => $(s));
  const [lastRec, nowRec] = all(".rec"), others = $(".others"), [lastCover, nowCover, lone, label] = all(".cover"), [lastGhost, nowGhost] = all(".ghost");
  const nowDisc = $(".disc", nowRec), lastCanvas = $("canvas", lastRec);
  const before = document.createElement("canvas"); // what the record showed until now, to fade from
  before.className = "before";
  nowDisc.prepend(engine.element, before);

  /* ---- the arm ---- */
  const arm = $(".arm");
  const layer = ([l, t, w, h], extra = 0) => {
    const img = document.createElement("img");
    img.alt = "";
    img.style.cssText = `width:${w + 2 * extra}%;height:${h + 2 * extra}%;transform-origin:${((extra - l) / (w + 2 * extra)) * 100}% ${((extra - t) / (h + 2 * extra)) * 100}%`;
    arm.append(img);
    return { img, l: l - extra, t: t - extra };
  };
  const { arm: ARM, base: BASE, shadowPad } = RV_GEO;
  const parts = [layer(BASE, shadowPad), layer(BASE), layer(BASE), layer(ARM, shadowPad), layer(ARM), layer(ARM)]; // silver, and graphite over it
  parts[0].img.src = RV_SPRITES.baseShadow;
  parts[3].img.src = RV_SPRITES.armShadow;
  [[1, RV_SPRITES.silver.base], [2, RV_SPRITES.graphite.base], [4, RV_SPRITES.silver.arm], [5, RV_SPRITES.graphite.arm]].forEach(([n, src]) => { parts[n].img.src = src; });
  parts[0].img.style.opacity = 0.5;
  function drawArm(box, pivot, angle, lift) {
    place(arm, box, 480);
    parts.forEach(({ img, l, t }, n) => {
      const high = n === 3 ? lift * 1.6 : 0; // the shadow drifts away from a lifted arm
      const [dx, dy] = [[3, 3.6], [0, 0], [0, 0], [1.4 + high, 1.8 + high * 1.25], [0, 0], [0, 0]][n];
      img.style.left = `${pivot[0] + l + dx}%`;
      img.style.top = `${pivot[1] + t + dy}%`;
      if (n > 2) img.style.transform = `rotate(${angle.toFixed(3)}deg) scale(${n > 3 ? 1 + lift * 0.012 : 1})`;
    });
    parts[3].img.style.opacity = 0.5 - lift * 0.16;
    for (const n of [2, 5]) show(parts[n].img, value("graphite"));
  }

  /* ---- movements ---- */
  const moves = {}; // name -> { from, to, start, time }
  const ON_THE_WAY = 700; // ms from another tap on the way to the last view, in the app and on the lock screen
  const NEXT = Infinity; // as a start: with the next frame, so a slow one before it takes nothing away from the movement
  const value = (name) => {
    const m = moves[name];
    if (!m) return 0;
    return phMix(m.from, m.to, m.time ? m.ease((clock - m.start) / m.time) : 1);
  };
  const running = (name) => !!moves[name]?.time && clock < moves[name].start + moves[name].time;
  const go = (name, to, time = 0, ease = PH_EASE) => {
    if (moves[name]?.to === to && time) return;
    clock = performance.now();
    moves[name] = { from: time ? value(name) : to, to, start: NEXT, time, ease };
    draw();
  };
  const jump = (name, to) => go(name, to, 0);
  let clock = performance.now();
  let frame = 0;
  const draw = () => { frame ||= requestAnimationFrame(step); };

  /* ---- what is shown ---- */
  let mode = "app"; // or "lock"
  let has = { listener: true, overlay: true, lock: false, h24: true }; // what Android says
  let sheet = null;
  let lyricsOn = false;
  let ready = 0; // while the lyrics or the main screen are drawn ahead, before they can be seen
  let side = 0; // 1 while the phone lies on its side, and the lyrics with it
  const lyricsAre = (on) => { lyricsOn = on; tall.inert = !on || !!side; lyr.inert = !on || !side; app.inert = on; };
  lyricsAre(false);
  let type = { from: 0, to: 0, time: 0 }; // at: where everything was when another tap came on the way, and `seen` is how clearly its text was
  let song = null; // the one that plays
  let albumShown = ""; // the album whose cover is on screen
  let photoSeen = "";
  let zoom = 1;
  let topRoom = 0;
  let up = true; // whether the lock screen is upright
  const look = (key, other) => settings.get("phone-" + key) || other;
  // The lock screen's clock: how large, and whether it is in one line. Dragging and tapping it moves these two, for the picture of it in the app.
  const inOne = () => settings.get("phone-clock-lines") === "1";
  const sizeOf = () => Math.max(PH_SMALLEST, Math.min(phLargest(inOne()), +settings.get("phone-clock-size") || PH_ZOOM[look("clock", 1)] || 1));
  jump("size", sizeOf());
  jump("one", +inOne());
  jump("whole", +(look("lyrics", "edge") === "whole"));
  jump("vinyl", 0);
  jump("armed", 0);
  for (const name of ["held", "pick0", "pick1", "crate", "dip", "more", "lone"]) jump(name, 0);
  jump("joined", 1);
  jump("opening", 1);
  jump("slide", 1);
  jump("left", 1);
  jump("way", 1);
  jump("side", 0);
  jump("place", 1);

  /* ---- the pose, from all the numbers ---- */
  const place = (el, [x, y, s], own) => { el.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${(s / own).toFixed(5)})`; };
  const centered = (box, upright) => [box[0] - (upright ? 180 : 390), box[1] - (upright ? 390 : 180), box[2]];
  const lift = { from: PH_REST, start: 0, time: 0, over: false, at: PH_REST };
  const share = () => Math.max(0, Math.min(1, player.getProgress() / (player.getDuration() || 1)));
  // It waits on its rest while the music is paused and until there is a record to play
  const armTo = () => (drag ? (drag.arm === undefined ? drag.share : drag.arm - 0.12 * value("nudge")) : player.isPlaying() && moves.vinyl.to === 1 && !leaving && !(asking && performance.now() < asking) ? share() : PH_REST);
  function armNow() {
    const to = armTo();
    if (lift.time) {
      const k = (clock - lift.start) / lift.time;
      if (k < 1) {
        const e = PH_EASE(k), high = Math.sin(Math.PI * e), p = phMix(lift.from, to, e);
        lift.at = lift.over ? p * (1 - high) - 0.3 * high : p;
        return [lift.at, Math.max(high, 0.6 * value("held"))];
      }
      lift.time = 0;
    }
    if (Math.abs(to - lift.at) > 0.012 && !drag) {
      Object.assign(lift, { from: lift.at, start: clock, time: 900, over: false });
      draw();
      return [lift.at, 0.6 * value("held")];
    }
    lift.at = to;
    return [to, 0.6 * value("held")];
  }
  let asking = 0; // until then the arm waits for the song that was asked for
  const ask = () => { asking = performance.now() + 2500; setTimeout(draw, 2510); };
  const swing = () => Object.assign(lift, { from: lift.at, start: NEXT, time: 900, over: true }); // off the record and back onto it

  /* Choosing: two record crates next to each other, one with the real vinyls and one with those made up from the cover. In each the one
   * in front stands before the others. `pick0` and `pick1` are the numbers of those in front, with everything between two of them while
   * they move, and `crate` is the crate that is on the screen. The next one comes when the one in front goes down, where it fades away.
   * After the last one comes the first again, so these numbers go on in both directions. */
  const LONE = 52; // how much higher a real vinyl stands when no others are behind it: in the middle between its name and the buttons
  const APART = 372, BEHIND = 3; // from crate to crate, and how many are seen behind the one in front
  let kinds = []; // the vinyls to choose from, see fillList: each has its `crate` and its number `n` in there
  let worn = null; // the one that is on
  let tone = 0; // the number of the cover's color that the made-up ones have, and
  let wornTone = 0; // that of the one that is on
  const isWorn = (k) => k === worn && (!k.made || tone === wornTone); // in another color it isn't the record that is on
  let carried = null; // the one that was just chosen: its picture is on the record, in `before`, until the engine has it
  const inCrate = (c) => kinds.filter((k) => k.crate === c);
  const sizes = [0, 0]; // how many each crate has
  const around = (x, size) => ((x % size) + size) % size;
  const wrap = (d, size) => (size > 1 ? around(d + 1, size) - 1 : d);
  const depth = (k) => wrap(k.n - value("pick" + k.crate), sizes[k.crate]); // 0 in front, more behind it, less than 0 on the way down
  const frontOf = (c, by = 0) => inCrate(c)[sizes[c] > 1 ? around(Math.round(moves["pick" + c].to) + by, sizes[c]) : Math.round(moves["pick" + c].to) + by];
  const turnTo = (k) => { const at = moves["pick" + k.crate].to, size = sizes[k.crate]; return size > 1 ? at + around(k.n - at + Math.floor(size / 2), size) - Math.floor(size / 2) : k.n; }; // the short way round
  const aside = (c) => (c - value("crate")) * APART;
  // While a search starts over nothing is on, and the last vinyl is still there
  const inUse = () => { const crate = onDisc?.made ? 1 : 0; return worn || { crate, n: value("pick" + crate) }; };
  function pickBox(k, h, d = depth(k)) {
    const front = 1 - Math.min(1, Math.abs(d)), [, top, size] = PH_APP.list, back = Math.min(BEHIND + 1, Math.max(0, d));
    const s = (size - 18 * back) * (1 - 0.045 * value("dip") * front);
    return [180 + aside(k.crate) - s / 2, top - (k.crate ? 0 : LONE * value("lone")) - 26 * back + 230 * Math.min(1, Math.max(0, -d)) + (size - 18 * back - s) / 2 + 760 * (1 - h), s];
  }
  /* Where a vinyl is seen, as { d: how deep, a: how clearly }. In a small crate the one that goes down already comes back behind the
   * others. When more vinyls were found, those that get another place go over to it. */
  function placesOf(k) {
    if (Math.abs(aside(k.crate)) >= 360) return [{ d: depth(k), a: 0 }];
    const all = (d, size) => {
      const behind = (d) => 1 - Math.min(1, Math.max(0, d - BEHIND)), list = [{ d, a: d <= -1 ? 0 : d < 0 ? 1 - PH_EASE((-d - 0.35) / 0.65) : behind(d) }];
      if (size > 1 && d < 0) list.push({ d: d + size, a: Math.min(-d, behind(d + size)) });
      return list;
    };
    const now = all(depth(k), sizes[k.crate]), j = value("joined");
    if (j >= 1 || !k.was) return now;
    const was = all(wrap(k.was.n - value("pick" + k.crate) + k.was.by, k.was.size), k.was.size), same = (p, list) => list.some((o) => Math.abs(o.d - p.d) < 0.01);
    return [...now.map((p) => (same(p, was) ? p : { d: p.d, a: p.a * j })), ...was.filter((p) => !same(p, now)).map((p) => ({ d: p.d, a: p.a * (1 - j) }))];
  }
  const seenIn = (k) => Math.max(...placesOf(k).map((p) => p.a));

  function pose() {
    const [at, high] = armNow(), k = value("opening");
    if (mode === "lock") return poseLock(at, high);
    const q = poseApp(at, high);
    if (k >= 1) return q;
    // The lock screen turns into the app: the same vinyl goes over to its place there
    const from = poseLock(at, high);
    // A cover that only one of them has goes straight out to the left, or comes in from there
    if (!q.covered) q.cover = [q.cover[0], from.cover[1], from.cover[2]]; else if (!from.covered) from.cover = [q.cover[0] - 400, q.cover[1], q.cover[2]];
    for (const name of ["record", "pivot", "cover", "covered", "angle"]) q[name] = phMix(from[name], q[name], k);
    return q;
  }
  function poseLock(at, high) {
    const p = at, e = value("type"), z = sizeOf(), one = inOne();
    const [a, b] = [phLock(up, type.from, z, one), phLock(up, type.to, z, one)], mid = type.at?.up === up ? type.at : null;
    if (a.song && mid?.song) a.song = mid.song;
    const was = mid || { record: centered(a.record, up), pivot: a.pivot, cover: centered(a.cover || a.away, up), covered: +!!a.cover, angle: phArm(a.pivot, p) };
    return {
      a, b, e, p, high, up, half: up ? 180 : 390, turn: 0,
      record: phMix(was.record, centered(b.record, up), e), pivot: phMix(was.pivot, b.pivot, e), cover: phMix(was.cover, centered(b.cover || b.away, up), e),
      bare: up ? 0 : 1, covered: phMix(was.covered, +!!b.cover, e), angle: phMix(was.angle, phArm(b.pivot, p), e),
    };
  }
  /* Where the first lock screen has its clock and its vinyl, also on the way from two lines to one */
  function clockPose() {
    const z = value("size"), [two, one] = [phLock(true, 0, z, false), phLock(true, 0, z, true)], k = value("one");
    return { z, k, record: phMix(two.record, one.record, k), clock: two.clock, tall: z * phMix(PH_CLOCK.height, PH_CLOCK.digit, k) + PH_CLOCK.day };
  }
  /* The vinyl's place with the lyrics. The page turns around the middle of the screen, but the vinyl goes straight along it to its next
     place: turned with the page, it swung out over the edge. So its way is worked out on the screen, and then put into the turned page. */
  function besideLyrics(above, r, w, turn) {
    if (!r) return above;
    const middle = ([x, y, s]) => [x + s / 2, y + s / 2, s];
    const [x, y, s] = middle(centered(phMix(PH_APP.edge, PH_APP.whole, value("whole")), false)), way = value("way"), wide = [-y * way, x * way, s];
    const [a, b, size] = phMix(middle(above), phMix(middle(centered(PH_APP.low, true)), wide, w), r), t = (turn * Math.PI) / 180;
    return [a * Math.cos(t) + b * Math.sin(t) - size / 2, b * Math.cos(t) - a * Math.sin(t) - size / 2, size];
  }
  function poseApp(at, high) {
    const [c, h, r, w] = [value("cover"), value("list"), value("lyrics"), value("side")], V = (box) => centered(box, true);
    const cover = PH_APP.cover, [, y, s] = cover;
    const set = value("options"), on = c * (1 - h) * (1 - set), off = Math.max(PH_EASE(h * 2), PH_EASE(set * 2) * (1 - PH_EASE(value("clock") * 2 - 1))); // the arm is away while a vinyl is chosen and in the settings
    const above = phMix(phMix(phMix(phMix(phMix(V(PH_APP.alone), V(PH_APP.middle), value("middle")), V(PH_APP.under), c), V(pickBox(inUse(), 1)), h), V(PH_APP.settings), set), V(clockPose().record), value("clock")), p = phMix(at, -0.3, off), turn = 90 * r * w * value("way");
    const record = besideLyrics(above, r, w, turn);
    return {
      p, high, record, up: true, bare: r * w, half: phMix(180, 390, r * w), turn, r, w, h, set, off,
      pivot: phMix(phMix(PH_PIVOT, [98, 84], on), PH_PIVOT, r), angle: phMix(phMix(phArm(PH_PIVOT, p), phArm([98, 84], p), on), phArm(PH_PIVOT, p), r),
      // With the lyrics and over the list there is no room for the cover, so it goes out again. Sideways the edge is further away.
      cover: phMix([phMix(-510, -470 - s, r * w), y - 390, s], V(cover), on * (1 - r)), covered: on * (1 - r),
    };
  }

  /* Where a record of the same size would be if its cover is alone: in the middle, and beside the text if the screen is sideways */
  function pastDisc({ record: [x, y, s], bare }) {
    const size = Math.min(s, 375), side = 0.4 * size;
    return [phMix(0, Math.max(x + s / 2, side - 360), bare) - size / 2, y + (s - size) / 2, size];
  }

  let drawn = null; // the arm as it was last drawn, for the finger
  const show = (el, op) => {
    el.style.opacity = op.toFixed(3);
    el.style.visibility = op >= 0.004 ? "visible" : "hidden";
  };
  function step(now) {
    frame = 0;
    clock = now;
    const armed = +(!!song && moves.vinyl.to === 1); // there is no arm beside a cover that is alone
    if (moves.armed.to !== armed) go("armed", armed, armed ? 700 : 400);
    for (const m of [...Object.values(moves), lift]) if (m.start === NEXT) m.start = now;
    const q = pose(), d = value("vinyl"), s = value("slide"), fade = value("photo");
    const scale = mode === "lock" && !up ? Math.min(innerWidth / 780, innerHeight / 360) : Math.min(innerWidth / 360, innerHeight / 780);
    world.style.transform = `rotate(${q.turn.toFixed(3)}deg) scale(${scale})`;
    for (const el of [app, tall, lock]) el.style.transform = `translate(-50%,-50%) scale(${scale})`;
    lyr.style.transform = `translate(-50%,-50%) rotate(${90 * value("way")}deg) scale(${scale})`;
    // What is at the top goes further down where a camera would be over it
    const low = up ? Math.max(0, (topRoom - (innerHeight - 780 * scale) / 2) / scale - 42).toFixed(1) : "0";
    if (root.dataset.low !== low) (root.dataset.low = low), root.style.setProperty("--low", `${low}px`);
    lock.classList.toggle("side", !up);
    lock.style.width = up ? "360px" : "780px";
    lock.style.height = up ? "780px" : "360px";
    root.classList.toggle("side", mode === "lock" && !up);

    // While a new album comes in from the right, the last one goes out to the left. Back to the song before it is the other way round.
    const box = q.record, beside = (b, by) => [b[0] + by, b[1], b[2]];
    // The cover on its own is in the middle, and the record comes out from under it
    const middle = (b, d) => { const by = (1 - d) * 0.33 * box[2] * q.covered; return q.up && !(mode === "lock" && !up) ? [b[0], b[1] + by, b[2]] : [b[0] + by, b[1], b[2]]; };
    const down = (q.r || 0) * (1 - (q.w || 0)), bare = phMix(pastDisc(q), box, down), below = (cover, d) => phMix(phMix(bare, box, d), phMix(cover, box, d), q.covered);
    // `left` is for the last album what `vinyl` is for this one: a record that was still coming out from under its cover goes on with that
    const cover = middle(q.cover, d), under = below(cover, d), l = value("left"), oldCover = middle(q.cover, l), old = below(oldCover, l);
    const inside = (b) => [b[0] + 0.1 * b[2], b[1] + 0.1 * b[2], 0.8 * b[2]]; // a cover in the place of a record
    // Below the lyrics a square would be cut off by the screen's edge. There it is the round label of a faint vinyl instead.
    const inner = (b) => [b[0] + 0.33 * b[2], b[1] + 0.33 * b[2], 0.34 * b[2]];
    // Both go the same way, so they never meet: just far enough for what is seen of them. A cover on its own is narrower than a record.
    const sides = (b, cover, d) => { const a = phMix(inside(b), b, d), c = q.covered ? cover : a; return [Math.min(a[0], c[0]), Math.max(a[0] + a[2], c[0] + c[2])]; };
    const [come, gone] = [sides(under, cover, d), sides(old, oldCover, l)], ahead = way > 0 ? Math.max(gone[1] + q.half, q.half - come[0]) : Math.max(q.half - gone[0], come[1] + q.half);
    const by = ahead + (q.covered || mode === "lock" ? 40 : phMix(40, 10, Math.min(d, l))), goes = -by * s * way, comes = by * (1 - s) * way;
    place(nowRec, beside(under, comes), 300);
    show(nowRec, Math.min(1, d * phMix(2, 6, q.covered)) * (q.h > 0 && worn ? phMix(1, isWorn(worn) ? placesOf(worn)[0].a : 0, q.h) : 1));
    place(nowCover, beside(cover, comes), 300);
    show(nowCover, q.covered > 0 && (song || nowCover.dataset.has) ? 1 : 0); // there is no picture until the first song
    place(lone, beside(inside(under), comes), 300);
    const alone = song ? Math.min(1, (1 - d) * 1.4) * (1 - Math.min(1, q.covered * 3)) * (1 - (q.h || 0)) : 0;
    show(lone, alone * (1 - down));
    for (const [el, b] of [[nowGhost, under], [label, inner(under)]]) place(el, beside(b, comes), 300), show(el, alone * down);
    const arriving = drawOthers(q);
    // Not hidden while they wait, or a phone would only draw them once they have to move
    const waits = s >= 1 && d >= 1 && !q.h ? 0.004 : 0;
    const faint = down > 0.5, lonely = Math.min(1, (1 - l) * 1.4);
    show(lastRec, s < 1 ? Math.min(1, l * phMix(2, 6, q.covered)) : waits);
    show(lastCover, s < 1 ? (q.covered > 0 ? 1 : lonely) : q.covered && waits);
    show(lastGhost, s < 1 && faint ? lonely : 0);
    if (waits) place(lastRec, box, 300), place(lastCover, q.cover, 300);
    if (s < 1) {
      place(lastRec, beside(old, goes), 300);
      lastCover.classList.toggle("label", faint);
      place(lastCover, beside(faint ? inner(old) : q.covered ? oldCover : inside(old), goes), 300);
      place(lastGhost, beside(old, goes), 300);
      $(".disc>canvas", lastRec).style.transform = `rotate(${lastAngle + (lastTurns ? ((now - lastSince) / 1000) * SPIN : 0)}deg)`;
    }
    show(before, 1 - fade);
    if (fade < 1) before.style.transform = `rotate(${engine.getAngle()}deg)`;
    drawArm(box, q.pivot, q.angle, q.high);
    drawn = { box, pivot: q.pivot, angle: q.angle, scale, turn: q.turn };
    show(arm, song ? value("armed") * (1 - (q.off || 0)) : 0);
    const opening = value("opening");
    show(world.children[2], value("darker"));
    if (root.classList.contains("opening")) {
      const k = running("opening") ? (now - moves.opening.start) / moves.opening.time : 1;
      lock.style.opacity = k < 1 ? 1 - PH_EASE(k / 0.4) : "";
      app.style.opacity = k < 1 ? PH_EASE((k - 0.45) / 0.55) : "";
      if (k >= 1) root.classList.remove("opening");
    }
    mode === "lock" ? drawLock(q) : drawApp(q);
    drawPlace();
    const busy = Object.keys(moves).some(running) || lift.time > 0 || arriving || (q.h > 0 && player.isPlaying());
    if (!busy) settle(scale * box[2]);
    if (type.time && !running("type")) { type = { from: type.to, to: type.to, time: 0 }; jump("type", 0); }
    if (busy) draw();
  }
  // At rest the record gets exactly as many pixels as it has on the screen
  let fitted = 0;
  function settle(width) {
    if (Math.abs(width - fitted) < 1 || !width) return;
    fitted = width;
    engine.fit(width);
  }

  /* The vinyls of the crates are drawn on two canvases, one below the record and one above it. As elements of their own, each with its
   * turning picture, shadow and shading, they had to be painted anew in every frame. A phone can't keep up with that, and shows black tiles. */
  const decks = [-1, 1].map((z) => {
    const el = document.createElement("canvas");
    el.className = "deck";
    el.style.zIndex = z;
    others.append(el);
    return { el, pen: null, list: [] };
  });
  let looks = null; // what all vinyls have in common: { size, shadow, sheen }
  const across = () => Math.round(PH_APP.list[2] * unit() * devicePixelRatio);
  function looksOf(size) {
    if (looks?.size === size) return looks;
    const k = size / 300, pad = Math.ceil(40 * k), make = (width, draw) => { const c = document.createElement("canvas"); c.width = c.height = width; draw(c.getContext("2d")); return c; };
    const round = (x, at) => { x.beginPath(); x.arc(at, at, size / 2, 0, 7); };
    const shadow = make(size + 2 * pad, (x) => {
      const at = pad + size / 2;
      for (const [dx, dy, blur, dark] of [[4, 7, 18, 0.42], [0, 0.5, 1, 0.6]]) {
        Object.assign(x, { shadowColor: `rgb(0 0 0 / ${dark})`, shadowBlur: blur * k, shadowOffsetX: dx * k + 2 * size, shadowOffsetY: dy * k });
        x.save(); x.translate(-2 * size, 0); round(x, at); x.fill(); x.restore();
      }
      x.shadowColor = "transparent";
      x.globalCompositeOperation = "destination-out";
      round(x, at); x.fill();
    });
    const sheen = make(size, (x) => {
      const g = x.createConicGradient(-Math.PI * 0.75, size / 2, size / 2);
      for (const [at, color] of [[0, "255 250 242 / .07"], [0.09, "255 250 242 / 0"], [0.41, "235 242 255 / 0"], [0.5, "235 242 255 / .05"], [0.59, "235 242 255 / 0"], [0.91, "255 250 242 / 0"], [1, "255 250 242 / .07"]]) g.addColorStop(at, `rgb(${color})`);
      x.fillStyle = g; round(x, size / 2); x.fill();
    });
    return (looks = { size, shadow, sheen, pad });
  }
  /* A picture, or the address of one, cut to the circle, as large as it is on the screen */
  async function discOf(from, size = across()) {
    const img = typeof from === "string" ? Object.assign(new Image(), { src: from }) : from;
    await img.decode?.();
    const c = document.createElement("canvas"), x = c.getContext("2d");
    c.width = c.height = Math.max(1, size); // an empty canvas can't be drawn
    x.imageSmoothingQuality = "high";
    x.beginPath(); x.arc(size / 2, size / 2, size / 2, 0, 7); x.clip();
    x.drawImage(img, 0, 0, size, size);
    img.close?.();
    return c;
  }
  function drawOthers({ h = 0 }) {
    const shade = (d) => 0.14 * h * Math.min(BEHIND, Math.max(0, d)), angle = (engine.getAngle() * Math.PI) / 180;
    $(".dim", nowRec).style.opacity = shade(depth(inUse())).toFixed(3);
    for (const deck of decks) deck.list = [];
    let arriving = false;
    for (const k of kinds) for (const [i, { d, a }] of placesOf(k).entries()) {
      const front = Math.abs(d) < 0.5, there = k.disc ? Math.min(1, (clock - k.since) / 250) : 0;
      const seen = h > 0 && !(isWorn(k) && !i) ? a * (k.failed && !front ? 0 : 1) * (k === worn ? h : 1) : 0;
      if (seen <= 0.004) continue;
      const waits = (1 - there) * Math.max(0, 1 - Math.abs(d)); // only the one in front is seen before its picture is there
      if (!there && !waits) continue;
      arriving ||= (there > 0 && there < 1) || (!k.disc && waits > 0 && !k.failed);
      // Those in front of the one that is on are above it, the others below
      decks[+(inUse().crate === k.crate && d < depth(inUse()))].list.push({ k, d, seen, there, waits, box: centered(pickBox(k, h, d), true) });
    }
    // While more real ones are looked for, faint ones stand where they will be. Each goes as a real one comes there.
    const more = Math.abs(aside(0)) < 360 ? h * value("more") : 0;
    for (let d = 1; more > 0 && d <= BEHIND; d++) {
      const here = (k, i) => (isWorn(k) && !i ? 1 : k.disc ? Math.min(1, (clock - k.since) / 250) : 0);
      const taken = Math.max(0, ...inCrate(0).flatMap((k) => placesOf(k).map((p, i) => p.a * here(k, i) * Math.max(0, 1 - Math.abs(p.d - d)))));
      arriving = true; // they get softly brighter and darker
      if (taken < 1) decks[+(inUse().crate === 0 && d < depth(inUse()))].list.push({ d, faint: more * (1 - taken), box: centered(pickBox({ crate: 0 }, h, d), true) });
    }
    const px = unit() * devicePixelRatio, [wide, high] = [innerWidth, innerHeight].map((n) => Math.round(n * devicePixelRatio));
    for (const deck of decks) {
      const { el, list } = deck;
      show(el, list.length ? 1 : 0);
      if (!list.length) { if (h <= 0 && el.width > 1) el.width = el.height = 1; continue; }
      if (el.width !== wide || el.height !== high) {
        el.width = wide; el.height = high;
        el.style.cssText += `;left:${-wide / px / 2}px;top:${-high / px / 2}px;width:${wide / px}px;height:${high / px}px`;
      }
      const pen = (deck.pen ||= el.getContext("2d")), { shadow, sheen, size, pad } = looksOf(across());
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, wide, high);
      for (const { k, d, seen, there, waits, faint, box: [x, y, s] } of list.sort((a, b) => b.d - a.d)) {
        const half = size / 2, all = (s * px) / size, dark = shade(d);
        pen.setTransform(all, 0, 0, all, wide / 2 + (x + s / 2) * px, high / 2 + (y + s / 2) * px);
        if (faint) {
          const now = faint * (0.8 + 0.2 * Math.sin(clock / 320 - d));
          pen.globalAlpha = now; pen.drawImage(shadow, -half - pad, -half - pad);
          pen.beginPath(); pen.arc(0, 0, half, 0, 7);
          pen.globalAlpha = faint; pen.globalCompositeOperation = "destination-out"; pen.fill(); // the ones behind it don't shine through
          pen.globalCompositeOperation = "source-over"; pen.fillStyle = pen.strokeStyle = "#fff"; pen.lineWidth = half / 100;
          pen.globalAlpha = now * (0.24 - 0.05 * d); pen.fill();
          pen.globalAlpha = now * 0.3; pen.stroke();
          pen.fillStyle = "#000";
          continue;
        }
        const round = (alpha, r = half) => { pen.globalAlpha = seen * alpha; pen.beginPath(); pen.arc(0, 0, r, 0, 7); pen.fill(); };
        if (waits) { // still on its way: only where it will be, softly brighter and darker, so it isn't taken for a black vinyl
          pen.fillStyle = "#fff";
          const soft = waits * (k.failed ? 0.08 : 0.1 + 0.04 * Math.sin(clock / 320));
          round(soft); round(soft, 0.34 * half);
          pen.fillStyle = "#000";
        }
        if (!there) continue;
        pen.globalAlpha = seen * there;
        pen.drawImage(shadow, -half - pad, -half - pad);
        if (k.disc) {
          pen.globalAlpha = seen * there;
          pen.rotate(angle);
          pen.drawImage(k.disc, -half, -half, size, size);
          pen.rotate(-angle);
          pen.drawImage(sheen, -half, -half);
        }
        if (dark > 0) round(dark * there);
      }
    }
    return arriving;
  }
  function drawApp({ r = 0, w = 0, h = 0, set = 0, record }) {
    const upright = 1 - PH_EASE(r / 0.4), key = value("key"), clocks = value("clock"), later = (x) => PH_EASE((x - 0.5) * 2), first = (x) => 1 - PH_EASE(x * 2);
    // The words, and the main screen on the way back, are drawn before they can be seen. Drawn only then, they stopped everything for a moment.
    const early = (op, soon) => Math.max(op, soon || ready ? 0.004 : 0);
    show($(".main", app), song ? early(upright * first(h) * first(set), r > 0 && r < 1) : 0);
    show($(".soft", app), song ? upright * first(h) * first(set) : 0);
    show($(".empty", app), !song && !setupOpen ? upright * first(h) * first(set) * first(key) : 0);
    show($(".pick", app), later(h));
    show($(".options", app), PH_EASE((set - 0.62) / 0.38) * first(key) * first(clocks) * (sheet === "clock" && atStart ? 0 : 1));
    drawFrame(later(clocks), record);
    show($(".key", app), later(key));
    show($(".setup", app), first(key));
    // While choosing, the link is there for every photo from Discogs on the screen, also behind another one
    const here = root.classList.contains("discogs") ? 1 : 0, close = (c) => 1 - Math.min(1, Math.abs(aside(c)) / 360);
    const near = h > 0 ? Math.max(0, ...kinds.map((k) => (k.link ? seenIn(k) * close(k.crate) : 0))) : 0;
    const view = moves.cover?.to ? "cover" : moves.middle?.to ? "middle" : "alone";
    putAround($(".app > .around"), record, AROUND[view][!song ? 2 : highName ? 1 : 0], still("cover", "middle", "options", "list", "lyrics"), view === "cover");
    show($(".app > .credit"), !setupOpen ? 0.8 * upright * first(set) * first(h) * here : 0);
    if (h > 0) {
      for (const k of kinds) {
        const d = depth(k);
        show(k.text, (1 - PH_EASE(Math.abs(d) * 2)) * close(k.crate));
        k.text.style.transform = `translate(${aside(k.crate).toFixed(2)}px,${(-12 * d).toFixed(2)}px)`;
      }
      const c = value("crate") < 0.5 ? 0 : 1, front = frontOf(c), credit = $(".credit", $(".pick"));
      show(credit, 0.8 * near);
      if (near > 0) credit.dataset.url = (front?.link ? front : kinds.find((k) => k.link && seenIn(k) > 0) || front)?.link || "";
      show($(".tones"), $(".tones").childElementCount > 1 ? close(1) : 0);
      const label = front ? `Use this vinyl: ${front.name}, ${front.made ? "made up" : "real"}, ${front.n + 1} of ${inCrate(c).length}${isWorn(front) ? ", in use" : ""}` : "";
      if (field.ariaLabel !== label) field.ariaLabel = label;
      all(".which button", app).forEach((b, c) => { b.style.opacity = (0.38 + 0.62 * close(c)).toFixed(3); });
      all(".nothing", app).forEach((el, c) => { show(el, inCrate(c).length || (onDisc && inUse().crate === c) ? 0 : close(c)); el.style.transform = `translateX(${aside(c).toFixed(2)}px)`; });
      show(again, ["dead", "busy", "failed"].includes(waits) ? +all(".nothing", app)[0].style.opacity : 0);
    }
    // Each way of holding the phone has its own words. Those of the other one go before these come.
    const read = PH_EASE((r - 0.6) / 0.4);
    show(tall, early(read * (1 - PH_EASE(w / 0.55)), r > 0));
    show(lyr, r > 0 ? Math.max(0.004, read * PH_EASE((w - 0.45) / 0.35)) : 0);
    if (r > 0) {
      const calm = still("lyrics", "side", "whole");
      putAround($(".around", tall), record, AROUND.low, calm);
      putAround($(".around", lyr), record, AROUND[moves.whole.to ? "whole" : "edge"], calm, false, false, 9);
    }
    // The lyrics are larger beside the big vinyl. On the way to the other size they go, and come back at their next place. The others are
    // drawn as well, too faint to be seen: drawn only then, they stopped the vinyl for a moment.
    const whole = value("whole"), there = running("whole") ? PH_EASE(Math.abs(2 * whole - 1) * 1.6 - 0.6).toFixed(3) : "1", edge = whole < 0.5;
    if (lyr.classList.contains("edge") !== edge) lyr.classList.toggle("edge", edge);
    words.boxes.slice(0, 2).forEach((box, i) => {
      const seen = edge === !i ? String(Math.max(0.004, there)) : "0.004", rest = i !== moves.whole.to;
      if (box.style.opacity !== seen) box.style.opacity = seen;
      if (box.inert !== rest) box.inert = rest;
    });
    for (const el of lyrText) if (el.style.opacity !== there) el.style.opacity = there;
  }

  /* ---- the link along the edge of the vinyl ---- */
  // Where its middle is, in degrees clockwise from the right: with a name in one line, in two, and with "Nothing is playing", then with
  // the lyrics. On the lock screen there is one for each type, upright and sideways. The arm
  // never reaches it, wherever it is: waiting beside the vinyl, in the song or in the hand. Under a cover it is smaller, to stay clear of
  // that one's corner too.
  const AROUND = { alone: [62, 62, 30], middle: [128, 150, 150], cover: [155, 155, 150], low: -131, edge: -92, whole: 158 }, AROUND_LOCK = [[146, 154, -70], [138, 62, -92]];
  function putAround(el, [x, y, s], angle, calm = true, small = false, tall = true, gap = 7) {
    el.classList.toggle("away", !calm); // it goes while the vinyl moves, and comes back where that stops
    if (!calm) return;
    el.classList.toggle("small", small);
    const top = angle < 0, r = s / 2 + (top ? gap : 15), [cx, cy] = [x + (tall ? 180 : 390) + s / 2, y + (tall ? 390 : 180) + s / 2], half = 70 / r, long = 80 / r; // the path is a little longer than the words, or a wider font loses a letter
    let middle = (angle * Math.PI) / 180;
    // On the left it stays on the screen
    if (middle > Math.PI / 2 && cx - r < 14) middle = Math.min(middle, Math.acos((14 - cx) / r) - half);
    const at = (a) => `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`, ends = [at(middle - long), at(middle + long)];
    const d = top ? `M${ends[0]}A${r} ${r} 0 0 1 ${ends[1]}` : `M${ends[1]}A${r} ${r} 0 0 0 ${ends[0]}`, path = $("path", el);
    if (path.getAttribute("d") !== d) path.setAttribute("d", d);
  }
  const still = (...names) => !["slide", "vinyl", "photo", "opening", ...names].some(running);

  /* ---- the picture of the lock screen's clock, to drag and tap ---- */
  const frameEl = $(".clock .frame", app), pull = $(".clock .pull", app), turn = $(".clock .turn", app), ring = $(".clock .ring", app), shownFace = $(".clock .face", app), shownDay = $(".clock .day", app);
  let faceLong = 0, dayLong = 0, atStart = false;
  function drawFrame(op, seen) {
    show($(".clock", app), op);
    if (op <= 0.004) return;
    putAround($(".clock .around", app), seen, AROUND_LOCK[0][0], still("options", "clock"));
    const { z, k, record, clock: [, top], tall } = clockPose(), wide = Math.max(faceLong * z, dayLong) + 36, box = phClock(k >= 0.5);
    if (shownFace.dataset.one !== String(k >= 0.5)) drawClock();
    frameEl.style.transform = `translate(${(180 - wide / 2).toFixed(2)}px,${top - 14}px)`;
    frameEl.style.width = `${wide.toFixed(2)}px`;
    frameEl.style.height = `${(tall + 24).toFixed(2)}px`;
    // One layout goes, and the other comes
    shownFace.style.opacity = PH_EASE(Math.abs(2 * k - 1)).toFixed(3);
    shownFace.style.transform = `translate(${((wide - box.width * z) / 2).toFixed(2)}px,14px) scale(${z.toFixed(4)})`;
    shownDay.style.transform = `translate(${((wide - dayLong) / 2).toFixed(2)}px,${(tall - PH_CLOCK.day + 21).toFixed(2)}px)`;
    turn.style.transform = `translate(${(180 - wide / 2 - 26).toFixed(2)}px,${(top + tall - 16).toFixed(2)}px)`;
    turn.firstChild.innerHTML = k < 0.5 ? '<rect x=1.500 y=7.500 width=21 height=9 rx=2 />' : '<rect x=4 y=2 width=16 height=8 rx=2 /><rect x=4 y=14 width=16 height=8 rx=2 />'; // what a tap on it makes
    pull.style.transform = `translate(${(180 + wide / 2 - 26).toFixed(2)}px,${(top + tall - 16).toFixed(2)}px)`;
    show(ring, song ? 0 : 1);
    place(ring, record, 300);
  }

  /* ---- the lock screen's text ---- */
  const face = $(".face", lock), dayEl = $(".day", lock), songs = all(".song", lock), nameEl = $(".name", lock);
  const put = (el, x, y, width, op, size = 1) => {
    show(el, op);
    if (op <= 0.004) return;
    el.style.width = `${width}px`;
    el.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${size.toFixed(4)})`;
  };
  function putClock([x, y, width, size], op) {
    const box = phClock(inOne());
    put(face, x + (width - box.width * size) / 2, y, box.width, op, size);
    put(dayEl, x, y + box.height * size + 7, width, op);
  }
  function putSong(el, at, op) {
    if (op <= 0.004) return show(el, 0);
    const [x, y, size, bar, middle] = up ? [0, at[0], 20, at[1], 1] : at; // middle: 0 at the left, 1 centered
    put(el, x, y, up ? 360 : 200, op);
    el.style.setProperty("--size", `${size}px`);
    const line = $(".bar", el);
    line.style.width = `${bar}px`;
    line.style.left = `${(((up ? 360 : 200) - bar) / 2) * middle}px`;
    // On its way from one to the other: the text is centered in one of them only
    const by = up ? 0 : middle - +(el === songs[1]);
    for (const text of [$(".title", el), $(".artist", el)]) {
      const shift = by && ((200 - textWidth(text, size)) / 2) * by;
      text.style.transform = shift ? `translateX(${shift.toFixed(2)}px)` : "";
    }
  }
  const widths = new WeakMap();
  function textWidth(el, size) {
    const text = el.dataset.text, seen = widths.get(el), own = el.matches(".title") ? size : 1;
    if (seen?.text === text) return Math.min(200, seen.wide * own);
    const range = document.createRange(), scale = lock.getBoundingClientRect().width / lock.offsetWidth;
    range.selectNodeContents(el.lastElementChild);
    const wide = Math.max(0, ...[...range.getClientRects()].map((r) => r.width)) / scale / own;
    widths.set(el, { text, wide });
    return Math.min(200, wide * own);
  }
  // How clearly the clock is seen while it goes and comes back
  const faceSeen = (k, e) => (type.faceKept ? phMix(type.faceKept, 1, e) : k < 0.5 ? (type.face ?? 1) * (1 - PH_EASE(k / 0.3)) : PH_EASE((k - 0.68) / 0.32));
  const typeShare = () => (type.time ? Math.max(0, Math.min(1, (clock - moves.type.start) / type.time)) : 1);
  function drawLock({ a, b, e, record }) {
    const [f, t] = [type.from, type.to], k = typeShare(), seen = type.seen ?? 1;
    const out = f === t ? 0 : seen * (1 - PH_EASE(k / 0.3)), come = f === t ? 1 : type.kept ? phMix(type.kept, 1, e) : PH_EASE((k - 0.68) / 0.32); // never on top of the vinyl on its way
    // Upright the clock stays where it is. Sideways it goes and comes back at its next place.
    if (f === t || up) putClock(phMix(a.clock, b.clock, e), 1); else putClock(k < 0.5 && !type.faceKept ? a.clock : b.clock, faceSeen(k, e));
    const drift = (at, m) => { const v = [...at]; v[up ? 0 : 1] += m; return v; };
    songs.forEach((el, i) => {
      const [here, there] = [i === t && b.song, i === f && a.song];
      if (here && a.song && f !== t) putSong(el, phMix(a.song, b.song, e), phMix(seen, 1, e));
      else if (here) putSong(el, drift(b.song, -14 * (1 - e) * +(f !== t && !type.kept)), come);
      else if (there && !b.song) putSong(el, drift(a.song, 14 * e), out);
      else show(el, 0);
    });
    const [name, op, by] = b.name ? [b.name, come, 10 * (1 - e) * +(f !== t)] : a.name ? [a.name, out, 10 * e] : [];
    name ? put(nameEl, name[0], name[1] + by, up ? 360 : 330, op) : show(nameEl, 0);
    putAround($(".around", lock), record, AROUND_LOCK[+!up][t], f === t && still(), up && t === 1, up);
  }
  function next() {
    to((type.to + 1) % 3);
  }
  function to(i) {
    if (i === type.to) return;
    let from = type.to, at = null, seen = 1, kept = 0, face, faceKept = 0;
    if (type.time) { // another tap on the way: from right here straight to the last one
      const q = poseLock(...armNow()), k = typeShare(), late = k >= 0.5, was = type.seen ?? 1;
      const both = q.a.song && q.b.song;
      if (!late && type.from === i && !type.faceKept) faceKept = faceSeen(k, q.e); else face = faceSeen(k, q.e);
      if (!late && type.from !== i) from = type.from;
      else if (!late && !both) kept = was * (1 - PH_EASE(k / 0.3)); // back again before its text was gone
      seen = both ? phMix(was, 1, q.e) : from === type.to ? PH_EASE((k - 0.68) / 0.32) : was * (1 - PH_EASE(k / 0.3));
      at = { up, record: q.record, pivot: q.pivot, cover: q.cover, covered: q.covered, angle: q.angle, song: both ? phMix(q.a.song, q.b.song, q.e) : null };
    }
    jump("type", 0);
    go("type", 1, at ? ON_THE_WAY : 900, at ? PH_ONWARD : undefined);
    type = { from, to: i, time: at ? ON_THE_WAY : 900, at, seen, kept, face, faceKept };
    settings.set("phone-type", String(i));
    tellScreen();
  }
  // On the lock screen Android's own status bar has the notifications: their icons, and the panel under it with a pull down
  const tellScreen = () => phone.send("screen", { bars: !lyricsOn, awake: lyricsOn && mode === "app", turned: lyricsOn && mode === "app" });

  /* ---- the song's place ---- */
  let drag = null; // { share } while the line or the arm is dragged, see also the arm
  let placeWas = 0, placeFrom = 0; // after a skip the line goes over to its new place,
  let timeTurn = null; // in its first half the time is still the last song's
  let stays = null; // but together with the name: until then it stays here
  const follows = () => { stays = null; placeFrom = placeWas; jump("place", 0); go("place", 1, 900); };
  function drawPlace() {
    if (stays !== null && !leaving && !(performance.now() < asking) && !sliding()) follows();
    const at = drag ? drag.share : stays ?? phMix(placeFrom, share(), value("place")), total = player.getDuration();
    placeWas = at;
    for (const bar of all(".bar i")) bar.style.width = `${(at * 100).toFixed(2)}%`;
    if ((stays !== null || (timeTurn?.playState === "running" && timeTurn.currentTime < 300)) && !drag) return;
    const text = drag?.skip ? { next: "Next song", back: "Previous song" }[drag.skip] : `${phTime((drag ? drag.share : share()) * total)} / ${phTime(total)}`, time = $(".time");
    if (time.textContent !== text) (time.textContent = text), $(".line").setAttribute("aria-valuetext", text.replace("/", "of"));
  }
  const line = $(".line");
  const shareAt = (e) => { const r = $(".bar", line).getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const endDrag = (keep) => {
    if (!drag) return;
    const to = drag.share * player.getDuration();
    lift.at = drag.share;
    drag = stays = null;
    go("held", 0, 250);
    // Just short of the end, or letting go there skips the song
    if (keep) player.seek(Math.max(0, Math.min(to, player.getDuration() - 2000)));
    draw();
  };
  line.addEventListener("pointerdown", (e) => { line.setPointerCapture(e.pointerId); drag = { share: shareAt(e) }; go("held", 1, 200); });
  line.addEventListener("pointermove", (e) => { if (drag) drag.share = shareAt(e), draw(); });
  line.addEventListener("pointerup", () => endDrag(true));
  line.addEventListener("pointercancel", () => endDrag(false));
  line.addEventListener("keydown", (e) => { const by = { ArrowRight: 5000, ArrowLeft: -5000 }[e.key]; if (by) player.seek(Math.max(0, player.getProgress() + by)); });
  setInterval(() => { if (!document.hidden && song) draw(); }, 500);

  /* ---- the arm under the finger, as on the desktop: on the record it moves through the song, beside it it pauses, over the label the
   * next song comes and pushed away the one before. A tap on it plays or pauses. ---- */
  let arming = null; // { id, x, y, hand, wanted, angle, moved, start, played }
  /* Where a finger is seen from the pivot: its angle, how far away it is and how far from the arm, in px of the design */
  function fromPivot(e) {
    const { box, pivot, angle, scale, turn } = drawn, t = (-turn * Math.PI) / 180, [x, y] = [(e.clientX - innerWidth / 2) / scale, (e.clientY - innerHeight / 2) / scale];
    const [dx, dy] = [x * Math.cos(t) - y * Math.sin(t) - box[0] - (pivot[0] / 100) * box[2], x * Math.sin(t) + y * Math.cos(t) - box[1] - (pivot[1] / 100) * box[2]];
    const L = (RV_GEO.armLength / 100) * box[2], a = (angle * Math.PI) / 180, along = -dx * Math.sin(a) + dy * Math.cos(a), far = Math.hypot(dx, dy);
    const near = far < 0.15 * L ? 0 : along < 0 || along > L + 26 ? Infinity : Math.abs(dx * Math.cos(a) + dy * Math.sin(a));
    return { angle: (Math.atan2(-dx, dy) * 180) / Math.PI, weight: Math.min(1, far / (0.35 * L)), far, near };
  }
  /* Only a tap on the record itself, or on its cover where that is seen, goes to the next view. The second of two quick ones may be
   * where it was a moment ago. */
  let hit = null;
  function onRecord({ clientX: x, clientY: y }) {
    const on = [nowRec, nowCover, lone].some((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      if (!(+el.style.opacity > 0.3) || !width) return false;
      return el === nowRec ? Math.hypot(x - left - width / 2, y - top - height / 2) <= width / 2 : x >= left && x <= left + width && y >= top && y <= top + height;
    });
    const again = hit && performance.now() - hit.at < 900 && Math.hypot(x - hit.x, y - hit.y) < 40;
    if (!on && !again) return false;
    hit = { x, y, at: performance.now() };
    return true;
  }
  /* How far out the arm has to go for the song before, seen from where the finger took it. Beside some records there is little screen
   * left, so it counts well before the finger gets to the edge, but never for a finger that hardly moved. */
  function backFrom({ angle: from, far, weight }) {
    const { box, pivot, angle, scale, turn } = drawn, t = (turn * Math.PI) / 180, [out, rest] = [0, PH_REST].map((p) => phArm(pivot, p));
    const room = (by) => {
      const a = ((from - by) * Math.PI) / 180, [x, y] = [box[0] + (pivot[0] / 100) * box[2] - Math.sin(a) * far, box[1] + (pivot[1] / 100) * box[2] + Math.cos(a) * far];
      const [sx, sy] = [innerWidth / 2 + scale * (x * Math.cos(t) - y * Math.sin(t)), innerHeight / 2 + scale * (x * Math.sin(t) + y * Math.cos(t))];
      return Math.min(sx, sy, innerWidth - sx, innerHeight - sy);
    };
    // It may pass close to an edge on the way: sideways the arm lies along the one below
    let by = 0;
    for (let next = 0.5; next < 90 && room(next) > 5; next += 0.5) if (room(next) > PH_EDGE) by = next;
    const edge = angle - by * weight * weight;
    const at = Math.max(rest - PH_BACK, out - 0.8 * Math.max(0, out - edge));
    return Math.min(at, angle - Math.max(2.5, Math.min(4, angle - edge)));
  }
  root.addEventListener("pointerdown", (e) => {
    if (arming || drag || !song || !drawn || !e.isPrimary || sheet || setupOpen || moves.vinyl.to !== 1 || sliding() || Object.keys(moves).some((m) => m !== "darker" && m !== "place" && m !== "armed" && running(m))) return;
    if (e.target.closest("button:not(.vinyl), a:not(.around), .line")) return;
    const hand = fromPivot(e);
    if (hand.near > 24) return;
    e.stopPropagation();
    root.setPointerCapture(e.pointerId);
    if (stays !== null) (asking = 0), (stays = null), drawPlace();
    arming = { id: e.pointerId, x: e.clientX, y: e.clientY, hand, wanted: drawn.angle, angle: drawn.angle, moved: false, start: player.getProgress(), played: player.isPlaying(), back: backFrom(hand) };
  }, true);
  root.addEventListener("pointermove", (e) => {
    const a = arming;
    if (!a || e.pointerId !== a.id) return;
    e.stopPropagation();
    if (!a.moved) {
      if (Math.hypot(e.clientX - a.x, e.clientY - a.y) < 6) return;
      a.moved = true;
      if (a.played) engine.expect(false), player.pause(); // lifted off the record, so it is silent
      go("held", 1, 200);
    }
    // Added up in small steps, as the angle starts over from the other side above the pivot
    const hand = fromPivot(e), { pivot } = drawn, [out, inside, rest] = [0, 1, PH_REST].map((p) => phArm(pivot, p));
    a.wanted += (((hand.angle - a.hand.angle + 540) % 360) - 180) * Math.min(hand.weight, a.hand.weight);
    a.hand = hand;
    const free = Math.min(inside, Math.max(rest, a.wanted)), skip = a.wanted > inside + RV_SKIP.next ? "next" : a.wanted < a.back ? "back" : null;
    const to = free + Math.min(RV_SKIP.next + 2, Math.max(-RV_SKIP.back - 2, a.wanted - free)) * RV_SKIP_GIVE, groove = (x) => Math.min(inside, Math.max(out, x));
    if (groove(to) !== groove(a.angle)) engine.push((groove(to) - groove(a.angle)) * PH_ARM_SPIN);
    a.angle = to;
    const p = phShare(pivot, to), on = p >= -0.03;
    if (skip !== (drag?.skip ?? null)) {
      if (skip) phone.send("tick");
      go("nudge", skip === "back" ? 1 : 0, 160);
    }
    drag = { arm: p, on, skip, share: on ? Math.min(1, Math.max(0, p)) : a.start / (player.getDuration() || 1) };
    draw();
  }, true);
  const letGo = (e, dropped) => {
    const a = arming;
    if (!a || e.pointerId !== a.id) return;
    arming = null;
    e.stopPropagation();
    addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener("click", swallow, true), 60);
    if (!a.moved) {
      if (!dropped) return;
      const play = !a.played;
      engine.expect(play);
      play ? player.play() : player.pause();
      return draw();
    }
    const { on, skip, share: to } = drag, at = armTo(), play = (ms) => { if (ms !== null) player.seek(Math.round(Math.max(0, Math.min(ms, player.getDuration() - 2000)))); engine.expect(true); player.play(); };
    lift.at = at;
    drag = null;
    go("held", 0, 250);
    go("nudge", 0, 0);
    if (!dropped) a.played && play(null);
    else if (skip === "next") ask(), (stays = 1), player.next(), a.played ? phone.insist(true) : play(null); // it was paused as the arm was lifted
    // A few seconds into a song Spotify's own button only starts it again, so this goes to the start first
    else if (skip === "back") ask(), (stays = 0), player.seek(0), setTimeout(() => { player.back(); play(null); }, 350);
    else if (on) (stays = null), play(to * player.getDuration());
    draw();
  };
  const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
  root.addEventListener("pointerup", (e) => letGo(e, true), true);
  root.addEventListener("pointercancel", (e) => letGo(e, false), true);

  /* ---- controls ---- */
  const act = {
    toggle() { const on = !player.isPlaying(); engine.expect(on); on ? player.play() : player.pause(); },
    next: () => (ask(), draw(), player.next()),
    back: () => (ask(), draw(), player.back()),
  };
  for (const b of all("[data-do]")) b.addEventListener("click", () => act[b.dataset.do]());
  function drawPlaying() {
    const icon = player.isPlaying() ? "pause" : "play";
    if (root.dataset.icon === icon) return;
    root.dataset.icon = icon;
    for (const b of all("[data-do=toggle]")) b.innerHTML = phIcon(icon, b.closest(".player") ? 18 : 42);
    root.classList.toggle("playing", icon === "pause");
  }

  /* ---- words that change: the old ones go left, the new ones come from the right ---- */
  function say(el, text, write = (span) => { span.textContent = text; }) {
    if (el.dataset.text === text) return;
    const had = el.dataset.text;
    el.dataset.text = text;
    const now = document.createElement("span"), old = el.lastElementChild, clear = old?.getAnimations().length ? +getComputedStyle(old).opacity : 1;
    // Skipped again before the last one was there: this one comes in its place, with the same movement
    if (had && clear < 0.5) return old.replaceChildren(), old.removeAttribute("style"), write(old), true;
    write(now);
    for (const o of [...el.children].slice(0, -1)) o.remove();
    el.append(now);
    if (!old || !had || unseen()) return void old?.remove();
    old.className = "gone";
    const by = window.Phone.wentBack() ? -40 : 40;
    old.animate([{ opacity: clear }, { opacity: 0, offset: 0.4 }, { opacity: 0, transform: `translateX(${-by}px)` }], { duration: 700, easing: "ease-in-out", fill: "forwards" }).onfinish = () => old.remove();
    now.animate([{ opacity: 0, transform: `translateX(${by}px)` }, { opacity: 0, offset: 0.5 }, { opacity: 1, transform: "none" }], { duration: 700, easing: "ease-in-out" });
  }

  const writeBig = (span, text) => {
    const { lines, size } = phName(text);
    span.style.font = PH_FONT.replace("100px", `${size.toFixed(2)}px/${(lines ? size * 0.98 : 26).toFixed(2)}px`);
    span.classList.toggle("cut", !lines);
    if (lines) span.replaceChildren(...lines.map((l) => Object.assign(document.createElement("span"), { textContent: l }))); else span.append(Object.assign(document.createElement("span"), { textContent: text }));
  };
  let highName = false; // then the link along the vinyl goes elsewhere
  const sayBig = (text) => {
    const { lines, size } = phName(text);
    highName = !lines || lines.length * size > 60;
    return say($(".big"), text, (span) => writeBig(span, text));
  };
  // The size of a name can only be told once its font is there
  Promise.all(["800 100px Figtree", "800 100px Inter"].map((f) => document.fonts.load(f))).then(() => { PH_NAMES.clear(); if (song) $(".big").dataset.text = "", sayBig(player.data.item?.metadata.title || ""); });

  /* ---- a new song: the last record goes with its cover once the next one is ready, or after a moment ---- */
  let way = 1; // -1 back to the song before
  let leaving = 0, lastAngle = 0, lastTurns = false, lastSince = 0;
  const PATIENCE_COVER = 300, PATIENCE_LEAST = 60, PATIENCE_SAVED = 900; // for a vinyl that only has to be loaded
  const PATIENCE_PICTURE = 2500; // for the picture of the cover
  let coverBy = 0;
  const uriOf = () => player.data.item?.uri || "";
  function songChanged() {
    const item = player.data.item;
    if (!item) {
      song = null;
      closeAll();
      setLyrics(false);
      clearTimeout(leaving);
      leaving = 0;
      return draw();
    }
    const m = item.metadata, first = !song, other = song?.uri !== item.uri;
    song = { uri: item.uri, album: m.album_uri, art: m.image_url };
    if (other) asking = 0;
    if (other && !first) stays ??= placeWas;
    if (first) { albumShown = song.album; setCover(song.art); setGround(); }
    else if (song.album !== albumShown) {
      prepare(song.art);
      if (!leaving) {
        const album = song.album, since = performance.now(), go = () => slide(false);
        coverBy = since + PATIENCE_PICTURE;
        // Spotify's cover can come a second after the name. That time counts too, but what is saved is told of first.
        leaving = setTimeout(go, sliding() ? 0 : Math.max(PATIENCE_LEAST, PATIENCE_COVER - phone.knownFor()));
        if (!sliding()) engine.isSaved(album).then((saved) => {
          if (saved && leaving && song?.album === album && albumShown !== album) clearTimeout(leaving), (leaving = setTimeout(go, PATIENCE_SAVED - (performance.now() - since)));
        }, () => {});
      }
    } else if (song.art && nowCover.dataset.src !== song.art) setCover(song.art), setGround();
    else if (leaving) clearTimeout(leaving), leaving = 0; // back to the album that is still there
    if (song.album === albumShown) sayNames(); // or together with its cover
    if (other && lyricsOn) readLyrics();
    if (other && sheet === "list") closeAll();
    draw();
  }
  function sayNames() {
    const item = player.data.item, m = item?.metadata;
    if (!m) return;
    const inPlace = sayBig(m.title);
    if (stays !== null) {
      follows();
      // The time changes when the last name is gone and the next one comes, see say()
      const time = $(".time"), turn = time.getAnimations()[0], clear = turn ? +getComputedStyle(time).opacity : 1;
      if (!turn || !inPlace) {
        turn?.cancel();
        timeTurn = time.animate([{ opacity: clear }, { opacity: 0, offset: 0.4 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: 700, easing: "ease-in-out" });
      }
    }
    for (const el of all(".title")) say(el, m.title);
    for (const el of all(".album:not(.artist), .song .artist")) say(el, `${item.artists} • ${m.album_title}`);
    say($(".name .artist", lock), item.artists);
  }

  /* The next cover, opened, and the background made of it, before anything moves. Both take a phone long enough to stop a movement. */
  const prepared = new Map(); // address -> { picture, ground, all }
  function prepare(art) {
    if (!art) return null;
    if (prepared.has(art)) return prepared.get(art);
    const p = { picture: null, ground: null };
    p.all = (async () => {
      p.picture = await rvLoadArtwork(art);
      if (p.picture) p.ground = await paintGround(p.picture, null);
      else prepared.delete(art);
    })().catch(() => prepared.delete(art));
    prepared.set(art, p);
    for (const old of [...prepared.keys()].slice(0, -4)) prepared.delete(old);
    return p;
  }
  const blends = new WeakMap(); // canvas -> the frame in which one picture turns into another
  const paintOn = (canvas, picture) => {
    cancelAnimationFrame(blends.get(canvas));
    const [w, h] = picture ? [picture.naturalWidth || picture.width, picture.naturalHeight || picture.height] : [1, 1];
    canvas.width = w; canvas.height = h;
    if (picture) canvas.getContext("2d").drawImage(picture, 0, 0);
  };
  function blendOn(canvas, picture) {
    if (!picture || unseen() || !(+canvas.style.opacity > 0.01)) return paintOn(canvas, picture);
    const was = document.createElement("canvas"), pen = canvas.getContext("2d"), since = performance.now();
    paintOn(was, canvas);
    paintOn(canvas, picture);
    (function mix() {
      const k = (performance.now() - since) / 220;
      pen.globalAlpha = 1;
      pen.drawImage(picture, 0, 0);
      if (k >= 1) return;
      pen.globalAlpha = 1 - k;
      pen.drawImage(was, 0, 0, canvas.width, canvas.height);
      blends.set(canvas, requestAnimationFrame(mix));
    })();
  }
  async function setCover(url, soft) {
    nowCover.dataset.src = url || "";
    const p = prepare(url);
    if (p && !p.picture) {
      for (const c of [nowCover, lone, label]) if (moves.slide.start === NEXT || !c.dataset.has) paintOn(c, null);
      await p.all;
      if (nowCover.dataset.src !== url) return;
    }
    for (const c of [nowCover, lone, label]) (soft ? blendOn : paintOn)(c, p?.picture), (c.dataset.has = p?.picture ? "1" : "");
  }
  const sliding = () => !unseen() && moves.slide.time > 0 && (moves.slide.start === NEXT || performance.now() < moves.slide.start + moves.slide.time);
  // ready: the next record is known, and is put in place right after this
  function slide(ready) {
    clearTimeout(leaving);
    leaving = 0;
    if (!song) return;
    // The next cover isn't there yet, and an empty one is worse than the last one for a little longer
    const next = prepared.get(song.art);
    if (!ready && (song.art ? next && !next.picture : true) && performance.now() < coverBy) return void (leaving = setTimeout(() => slide(false), 100));
    if (sliding() && value("slide") < 0.985) return instead(ready);
    moves.left = { ...moves.vinyl }; // one that is still on its way goes on
    if (carried || lastCanvas.dataset.photo !== engine.element.dataset.photo) copyLast(carried ? before : engine.element);
    if (lastCover.dataset.src !== nowCover.dataset.src) paintOn(lastCover, nowCover);
    if (carried) (carried = null), jump("photo", 1);
    [lastAngle, lastTurns, lastSince] = [engine.getAngle(), player.isPlaying(), performance.now()];
    albumShown = song.album;
    way = window.Phone.wentBack() ? -1 : 1;
    jump("vinyl", ready ? 1 : 0);
    jump("slide", 0);
    setCover(song.art);
    setGround();
    sayNames();
    // Both stand still for a moment first, so that a phone has the new ones ready when they come in
    go("slide", 1, 980, (u) => PH_EASE((u - 0.08) / 0.92));
    swing();
    if (!ready) refresh(); // the engine may have had news while the last record was still there
  }

  // Skipped again while a cover comes in: the same movement goes on, with the newest one in its place
  let swapped = false; // its record takes the place of another one that is seen
  function instead(ready) {
    albumShown = song.album;
    setCover(song.art, value("slide") > 0.2);
    setGround();
    sayNames();
    swapped = ready && moves.vinyl.to === 1;
    go("vinyl", ready ? 1 : 0, ready ? 700 : 120);
    if (!ready) refresh();
  }

  /* ---- the background: the colors of the cover, or of the record too if the cover has only one ---- */
  const grounds = $(".bgs");
  let ground = 0;
  let borrowing = false; // this cover has too little color of its own, so the vinyl that is on gives the rest, as on the desktop
  const mixes = new WeakMap(); // the engine's choice -> { art, made }, for when it comes back
  async function setGround() {
    const mine = ++ground, p = song && prepare(song.art);
    borrowing = false;
    if (!p) return;
    if (!p.ground) await p.all;
    if (mine !== ground || !song || !p.ground) return;
    borrowing = p.ground.usesRecord;
    let record = null, made = p.ground;
    if (made.usesRecord) {
      await null; // the engine puts the record on right after this
      // The one that was just chosen is known here before the engine has it
      record = moves.vinyl.to !== 1 ? null : carried ? before : !engine.getState().late && engine.getState().onDisc !== "none" ? engine.element : null;
      const of = record === engine.element ? onDisc : null, known = of && mixes.get(of);
      if (known?.art === song.art) made = known.made;
      else if (record) {
        const { art } = song, mix = await paintGround(p.picture, record);
        if (mix) made = mix, of && of === onDisc && mixes.set(of, { art, made });
      }
      if (mine !== ground || !song) return;
    }
    made = { ...made, canvas: made.draw() };
    paintApp(made);
    borrows = made.usesRecord && !record;
    made.canvas.className = "in";
    grounds.append(made.canvas);
    setTimeout(() => { while (grounds.children.length > 1 && grounds.lastElementChild !== grounds.firstElementChild && grounds.children.length > 1 && grounds.firstElementChild !== made.canvas) grounds.firstElementChild.remove(); }, 1300);
  }
  /* The desktop's painter, in a worker. Gives { usesRecord, art, small, draw }, with the pixels that paintApp needs. */
  let painter = null, paints = 0;
  const painting = new Map();
  async function paintGround(cover, record) {
    const pictures = await Promise.all([cover, record].map((p) => p && createImageBitmap(p)));
    const done = ({ picture, usesRecord, art, small }) => ({ usesRecord, art, small, draw: () => {
      const c = document.createElement("canvas");
      c.width = c.height = picture.width;
      c.getContext("2d").drawImage(picture, 0, 0);
      return c;
    } });
    try {
      if (!painter) {
        const code = `const RV_MAX_LIGHT=${RV_MAX_LIGHT},document={createElement:()=>new OffscreenCanvas(1,1)},rvHueGap=${rvHueGap};${rvMainColors};${rvHue};${rvPaintBackground};${paintParts};
          onmessage=({data:{id,pictures}})=>{let made=null;try{made=paintParts(...pictures)}catch{}for(const p of pictures)p?.close();postMessage({id,made},made?[made.picture]:[])}`;
        painter = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
        painter.onmessage = ({ data: { id, made } }) => { painting.get(id)?.(made); painting.delete(id); };
        painter.onerror = () => { for (const f of painting.values()) f(null); painting.clear(); };
      }
      const made = await new Promise((f) => { painting.set(++paints, f); painter.postMessage({ id: paints, pictures }, pictures.filter(Boolean)); });
      if (made) return done(made);
    } catch {}
    const made = paintParts(cover, record);
    return made && done(made);
  }
  function paintParts(cover, record) {
    const made = rvPaintBackground(cover, record);
    if (!made) return null;
    const read = (picture, size) => {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(picture, 0, 0, size, size);
      return x.getImageData(0, 0, size, size).data;
    };
    const art = read(cover, 64), small = read(made.canvas, 32);
    return { usesRecord: made.usesRecord, art, small, picture: made.canvas.transferToImageBitmap?.() || made.canvas };
  }
  let painted = null; // what the text's color was made from
  function paintApp(made = painted) {
    painted = made;
    const chosen = PH_TINTS[look("tint", "auto")];
    if (!made) return void (chosen ? root.style.setProperty("--light", `rgb(${chosen.join()})`) : root.style.removeProperty("--light"));
    const { auto, light, ink, shade } = phColors(made.art, made.small, chosen);
    for (const [name, rgb] of Object.entries({ auto, light, ink })) root.style.setProperty(`--${name}`, `rgb(${rgb.join()})`);
    go("darker", shade, 900);
  }
  let told = ""; // the song whose vinyl Android knows to be there
  let borrows = false; // the background still waits for the record's colors
  /* ---- the engine has news: another photo, another note ---- */
  function refresh() {
    const state = engine.getState(), here = state.onDisc !== "none" && !state.late;
    const another = engine.element.dataset.photo !== photoSeen;
    if (another) {
      photoSeen = engine.element.dataset.photo;
      // Another vinyl of the same album fades in over the last one. That one was copied when it was painted.
      if (carried) setTimeout(putDown, 60);
      else if (here && moves.vinyl.to === 1 && (swapped || !running("slide")) && before.width > 1) jump("photo", 0), go("photo", 1, 400);
      else jump("photo", 1);
      swapped = false;
      clearTimeout(copying);
      copying = setTimeout(copy, running("photo") ? 450 : 50);
    }
    if (here && !leaving && albumShown === song?.album) {
      if (moves.vinyl.to !== 1) go("vinyl", 1, 700), borrows && setGround();
      else if (borrows) borrows = false, setTimeout(() => setGround(), 950); // of the song that is there by then
      else if (another && borrowing && !carried && !sliding()) setGround();
    } else if (state.onDisc === "none" && moves.vinyl.to === 1 && !carried) go("vinyl", 0, 500);
    // With the screen off Android keeps the phone awake until then (stayAwake in NowPlaying.kt), also for a better one than the first
    if (here && song && !state.searching && told !== uriOf()) (told = uriOf()), phone.send("vinyl", player.data.item.metadata.title);
    // The last album's record may still be known here after it left the screen
    root.classList.toggle("discogs", state.onDisc === "discogs" && (!state.late || albumShown !== song?.album));
    for (const a of all(".credit")) if (!a.closest(".pick")) a.dataset.url = state.discogsUrl;
    $(".token").textContent = state.hasToken ? "Change Discogs token" : "Add Discogs token";
    if (sheet === "list") fillList(); else fillAhead();
    drawSetup();
    draw();
  }
  let copying = 0;
  function copy() {
    if (carried || running("photo") || sliding()) return void (copying = setTimeout(copy, 100));
    before.width = before.height = engine.element.width;
    before.getContext("2d").drawImage(engine.element, 0, 0);
    copyLast(engine.element);
    paintOn(lastCover, nowCover);
    lastCover.dataset.src = nowCover.dataset.src;
    draw();
  }
  /* What leaves with the next album is ready before that. Made at that moment it was missing for some frames on a phone. */
  function copyLast(from) {
    lastCanvas.width = lastCanvas.height = engine.element.width;
    lastCanvas.getContext("2d").drawImage(from, 0, 0, lastCanvas.width, lastCanvas.width);
    lastCanvas.dataset.photo = from === engine.element ? engine.element.dataset.photo : "";
  }

  /* ---- lyrics ---- */
  // Once in each size and for an upright phone, so nothing has to be laid out and drawn on the way from one to the other
  const words = { boxes: [...all(".words", lyr), $(".words", tall)], get box() { return this.boxes[side ? moves.whole.to : 2]; }, nones: [$(".none", tall), $(".none", lyr)], say(text) { for (const el of this.nones) el.textContent = text; }, of: "", lines: [], at: -1, handsOff: 0 };
  async function readLyrics() {
    const uri = uriOf();
    if (words.of === uri && (!words.failed || words.asking)) return;
    const retry = words.of === uri; // what the screen says stays until there is an answer
    clearTimeout(words.later);
    scroll = null;
    Object.assign(words, { handsOff: 0, of: uri, lines: [], at: -1, synced: false, asking: true });
    for (const box of words.boxes) box.replaceChildren();
    if (!retry) words.say("");
    const waiting = retry ? 0 : setTimeout(() => { if (words.of === uri) words.say("Looking for the lyrics…"); }, 600);
    const found = await engine.getLyrics(uri);
    clearTimeout(waiting);
    if (words.of !== uri) return;
    words.asking = false;
    words.failed = !found;
    if (!found) words.later = setTimeout(() => { if (lyricsOn && !document.hidden) readLyrics(); }, 15e3);
    words.synced = !!found?.synced;
    words.lines = found?.lines || [];
    // Found in the middle of the movement, they come in after it
    const late = value("lyrics") > 0.4;
    while (late && running("lyrics")) await new Promise((done) => setTimeout(done, 50));
    if (words.of !== uri) return;
    words.say(words.lines.length ? "" : found ? "No lyrics found for this song." : !navigator.onLine ? "No internet. The lyrics load once you're back online." : phone.online === false ? PH_WAITS.dead : "The lyrics site isn't answering. Spinyl keeps trying.");
    for (const box of words.boxes) {
      box.append(...words.lines.map((l) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dir = "auto";
        b.textContent = l.text;
        b.disabled = !words.synced;
        b.addEventListener("click", () => { spinAlong(l.at - player.getProgress()); player.seek(l.at); words.handsOff = 0; follow(); });
        return b;
      }));
      if (found?.by && words.lines.length) box.append(phEl(`<p>Lyrics from ${found.by}</p>`));
      box.classList.toggle("plain", !words.synced);
      box.scrollTop = 0;
    }
    follow();
    if (late) words.box.animate([{ opacity: 0 }, { opacity: 1 }], 300);
  }
  /* A jump to another line turns the vinyl there, forward or back, while the arm swings over. A far one turns it further, up to two turns. */
  let spinning = 0;
  function spinAlong(ms) {
    if (Math.abs(ms) < 300) return;
    const far = Math.sign(ms) * Math.min(720, 120 + Math.abs(ms) * 0.012), start = performance.now(), mine = ++spinning;
    let done = 0;
    const step = () => {
      if (mine !== spinning || document.hidden) return;
      const k = Math.min(1, (performance.now() - start) / 800), to = far * PH_EASE(k);
      engine.push(to - done);
      done = to;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function follow() {
    if (!(lyricsOn || ready) || (running("lyrics") && words.at >= 0) || !words.synced || !words.lines.length) return;
    const at = player.getProgress() + 150;
    let n = -1;
    while (n + 1 < words.lines.length && words.lines[n + 1].at <= at) n++;
    if (n === words.at && !words.handsOff) return;
    const first = words.at < 0, lines = words.boxes.map((box) => all("button", box));
    if (n !== words.at) for (const list of lines) list.forEach((b, i) => { b.classList.toggle("was", i < n); b.classList.toggle("now", i === n); });
    words.at = n;
    if (performance.now() < words.handsOff) return;
    words.handsOff = 0;
    words.boxes.forEach((box, i) => {
      const line = lines[i][Math.max(0, n)];
      box.scrollTo({ top: line.offsetTop + line.offsetHeight / 2 - [143, 180, 176][i], behavior: first || box !== words.box ? "instant" : "smooth" });
    });
  }
  setInterval(() => { if (!document.hidden) follow(); }, 100);
  /* A finger on the button for the lyrics, or on the vinyl that closes them, is time enough to draw what comes next */
  function getReady() {
    clearTimeout(ready);
    ready = setTimeout(() => { ready = 0; draw(); }, 1500);
    if (value("lyrics") === 0) readLyrics(), toLine();
    draw();
  }
  /* To the right line at once */
  function toLine() {
    Object.assign(words, { at: -2, handsOff: 0 });
    for (const box of words.boxes) box.classList.add("still");
    follow();
    setTimeout(() => { for (const box of words.boxes) box.classList.remove("still"); }, 100);
  }
  // Scrolled by hand here, also upright, as a WebView doesn't do it for something that is turned. Synced lyrics go back to the song a while after.
  let scroll = null; // { id, y, at, speed, moved }
  const scrollY = (e) => (side ? -e.clientX * moves.way.to : e.clientY) / Math.min(innerWidth / 360, innerHeight / 780);
  const scrollTo = (top) => { words.box.scrollTo({ top, behavior: "instant" }); words.handsOff = performance.now() + 4000; };
  for (const box of words.boxes) box.addEventListener("pointerdown", (e) => { if (e.isPrimary) scroll = { id: e.pointerId, y: scrollY(e), top: words.box.scrollTop, at: e.timeStamp, speed: 0, moved: false }; });
  for (const box of words.boxes) box.addEventListener("pointermove", (e) => {
    const s = scroll;
    if (!s || e.pointerId !== s.id) return;
    const y = scrollY(e), by = s.y - y;
    if (!s.moved) {
      if (Math.abs(by) < 6) return;
      Object.assign(s, { moved: true, y });
      words.box.setPointerCapture(s.id);
      return;
    }
    const time = Math.max(1, e.timeStamp - s.at);
    s.speed = 0.7 * (by / time) + 0.3 * s.speed;
    s.top = Math.max(0, Math.min(words.box.scrollHeight - words.box.clientHeight, s.top + by));
    Object.assign(s, { y, at: e.timeStamp });
    scrollTo(s.top);
  });
  for (const box of words.boxes) box.addEventListener("pointerup", (e) => {
    const s = scroll;
    if (!s || e.pointerId !== s.id) return;
    if (!s.moved) return void (scroll = null);
    addEventListener("click", swallow, { capture: true, once: true }); // no line was meant
    setTimeout(() => removeEventListener("click", swallow, true), 60);
    if (e.timeStamp - s.at > 60) s.speed = 0; // it had stopped
    let before = performance.now();
    s.id = null;
    const glide = (now) => {
      if (scroll !== s) return;
      const time = Math.max(0, Math.min(50, now - before));
      before = now;
      s.top += s.speed * time;
      s.speed *= Math.exp(-time / 320);
      scrollTo(s.top);
      Math.abs(s.speed) > 0.02 && lyricsOn ? requestAnimationFrame(glide) : (scroll = null);
    };
    requestAnimationFrame(glide);
  });
  for (const box of words.boxes) box.addEventListener("pointercancel", (e) => { if (scroll?.id === e.pointerId) scroll = null; });
  function setLyrics(on) {
    if (on === lyricsOn) return;
    if (on) side = 0, value("lyrics") > 0 ? go("side", 0, 900) : jump("side", 0), closeAll(), getReady();
    lyricsAre(on);
    go("lyrics", on ? 1 : 0, 1000);
    tellScreen();
  }
  $(".controls .words").addEventListener("click", () => setLyrics(true));
  for (const b of [$(".controls .words"), $(".vinyl", tall), $(".leave", lyr)]) b.addEventListener("pointerdown", getReady);
  // Upright a tap on the vinyl brings it back up, and the main screen with it
  $(".vinyl", tall).addEventListener("click", (e) => { if (!e.detail || onRecord(e)) setLyrics(false); });
  // Sideways the button that opened them is in the corner, lit, and closes them again
  $(".leave", lyr).addEventListener("click", () => setLyrics(false));
  /* A tap on the vinyl there: the big one at the edge, or the whole one with smaller lyrics. Another tap on the way turns around from there. */
  const lyrText = [$(".none", lyr), $(".names", lyr)];
  $(".vinyl", lyr).addEventListener("click", (e) => {
    if ((e.detail && !onRecord(e)) || !lyricsOn || running("lyrics") || running("side")) return;
    const whole = 1 - moves.whole.to;
    settings.set("phone-lyrics", whole ? "whole" : "edge");
    if (!running("whole")) return go("whole", whole, 900);
    clock = performance.now();
    moves.whole = { from: value("whole"), to: whole, start: NEXT, time: ON_THE_WAY, ease: PH_ONWARD };
    draw();
  });

  /* ---- choosing a vinyl, the settings and the token: each takes the place of the main screen's text ---- */
  function openSheet(name) {
    wanted = null;
    if (name === "list") fillList(true);
    else if (sheet === "list" && worn) go("pick" + worn.crate, turnTo(worn), 800), go("crate", worn.crate, 800); // left without a change
    sheet = name;
    go("list", name === "list" ? 1 : 0, 800);
    go("options", name === "options" || name === "clock" || (name === "key" && !setupOpen) ? 1 : 0, 900);
    go("clock", name === "clock" ? 1 : 0, 700);
    $(".clock", app).inert = name !== "clock";
    go("key", name === "key" ? 1 : 0, 700);
    if (name !== "key") $("input").blur();
    drawOptions();
  }
  const closeAll = () => { if (sheet) openSheet(null); };
  const goBack = () => openSheet((sheet === "clock" && !atStart) || (sheet === "key" && !setupOpen) ? "options" : null);
  $(".choose").addEventListener("click", () => openSheet("list"));
  $(".gear").addEventListener("click", () => openSheet("options"));
  for (const b of all(".page > .close")) b.addEventListener("click", goBack);
  $(".vinyl").addEventListener("click", (e) => {
    if (e.detail && !onRecord(e)) return; // 0: by a screen reader or a keyboard
    const now = settings.get("phone-cover");
    setView(now === "1" ? "" : now === "middle" ? "1" : "middle", 900);
  });
  /* Each tap goes to the next: the big vinyl at the edge, the whole one in the middle, and the one with its cover */
  function setView(view, time) {
    settings.set("phone-cover", view);
    const to = { cover: view === "1" ? 1 : 0, middle: view === "1" ? moves.middle.to : view === "middle" ? 1 : 0 };
    if (time && (running("cover") || running("middle"))) { // another tap on the way, as on the lock screen
      clock = performance.now();
      for (const name in to) moves[name] = { from: value(name), to: to[name], start: NEXT, time: ON_THE_WAY, ease: PH_ONWARD };
      return draw();
    }
    for (const name in to) go(name, to[name], time);
  }
  jump("cover", settings.get("phone-cover") === "1" ? 1 : 0);
  jump("middle", settings.get("phone-cover") === "middle" ? 1 : 0);

  /* The vinyls to choose from */
  const photo = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true });
  photo.addEventListener("change", () => { const f = photo.files[0]; photo.value = ""; if (f) closeAll(), engine.useOwnPhoto(f); });
  root.append(photo);
  $(".find").addEventListener("click", () => phone.send("open", engine.getState().find));
  $(".mine").addEventListener("click", () => { if (engine.getState().source !== "own") return photo.click(); closeAll(); engine.removeOwnPhoto(); });
  let listOf = "", kindsOf = "", waits = ""; // why there is no real one yet, see waitsFor in web/build.py
  const again = $(".again");
  again.addEventListener("click", () => { engine.tryAgain(); fillList(); });
  const kindOfVinyl = (key, name, more) => ({ key, name, ...more });
  async function fillList(fresh, ahead) {
    if (fresh && !ahead) engine.tryAgain(), engine.findBlack();
    const { records, now, searching, none } = engine.getRecords(), state = engine.getState(), album = song?.album, own = state.source === "own";
    const key = [album, now, choices[pick]?.made, state.source, searching, none, engine.waitsFor(), ...records.map((r) => r.key + r.url.length)].join("|");
    if (key === listOf && !fresh) return;
    listOf = key;
    $(".mine").innerHTML = own ? `<i>${phIcon("close", 22)}</i>Remove photo` : `<i>${phIcon("photo", 22)}</i>My photo`;
    const list = own
      ? [kindOfVinyl("own", "Your photo", { crate: 0, url: choices[pick].url })]
      : records.map((r) => {
        const c = choices.find((o) => o.from && o.from + "" === r.key);
        return kindOfVinyl("real " + r.key, r.name, { crate: 0, url: r.url, link: c && !c.archive ? discogsLink(c) : "", use: () => engine.showRecord(r.key) });
      });
    const had = kinds.filter((k) => k.made && kindsOf === album && !own);
    if (had.length && fresh) setTone(await toneOf());
    setKinds(list.concat(had), album, fresh);
    if (own || had.length) return;
    const designs = await designsFor(readSong()).catch(() => null), first = await toneOf();
    if (!designs && song?.album === album) listOf = "", setTimeout(() => { if (sheet === "list" && !listOf) fillList(); }, 2000); // without its cover yet
    if (!designs || song?.album !== album || kinds.some((k) => k.made) || engine.getState().source === "own") return;
    tone = first;
    setKinds(kinds.concat(designs.map((d) => {
      const style = d.made.split(":")[0], k = kindOfVinyl("made " + style, style.replace(/^./, (c) => c.toUpperCase()), { crate: 1, style, made: `${style}:${tone}`, old: true });
      return Object.assign(k, { press: () => designed.make(k.made).press(), use: () => ((handed = k.url ? { of: designed.id, made: k.made, url: k.url } : null), wearMade(k.made)) });
    })), album, fresh);
  }
  /* The color that the made-up ones start with: that of the one that is on, or of the last one that was */
  async function toneOf() {
    const last = choices[pick]?.made || await load("design:" + readSong()?.id).catch(() => "") || "";
    return +String(last).split(":")[1] || 0;
  }
  /* The made-up ones in another of the cover's colors. Each keeps its old look until the new one is there. */
  function setTone(now) {
    if (now === tone) return;
    tone = now;
    wanted = null;
    for (const k of kinds) if (k.made) Object.assign(k, { made: `${k.style}:${tone}`, url: null, old: true, rough: false, failed: false });
    drawTones();
    loadNear();
    draw();
  }
  function drawTones() {
    const colors = kinds.some((k) => k.made) && designed ? designed.colors : [], box = $(".tones"), key = colors.join("|");
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.replaceChildren(...colors.map((rgb, n) => {
        const b = document.createElement("button");
        b.ariaLabel = `Color ${n + 1} of the cover`;
        b.style.setProperty("--tone", `rgb(${rgb.map(Math.round)})`);
        b.addEventListener("click", () => setTone(n));
        return b;
      }));
    }
    [...box.children].forEach((b, n) => { b.ariaPressed = String(n === tone); });
  }
  function setKinds(list, album, fresh) {
    const old = new Map(kindsOf === album ? kinds.map((k) => [k.key, k]) : []), front = [0, 1].map((c) => frontOf(c)?.key), had = [...sizes];
    const made0 = choices[pick]?.made, made = made0?.split(":")[0], { now, none } = engine.getRecords(), own = engine.getState().source === "own";
    kinds = list.map((k) => {
      const had = old.get(k.key);
      if (had && had.url === k.url) return Object.assign(had, { use: k.use, name: k.name });
      k.text = phEl("<b class=kind></b>");
      k.text.textContent = k.name;
      const { size, lines } = phKindSize(k.name);
      k.text.style.fontSize = `${size}px`;
      k.text.style.top = `${(149.5 - (lines * size * 1.16) / 2).toFixed(1)}px`;
      return k;
    });
    kindsOf = album;
    const places = new Map([...old].map(([key, k]) => [key, k.n]));
    for (const c of [0, 1]) sizes[c] = inCrate(c).length, inCrate(c).forEach((k, n) => { k.n = n; });
    worn = kinds.find((k) => (made ? k.style === made : k.key === "own" || k.key === "real " + now)) || null;
    if (worn?.made) wornTone = +made0.split(":")[1] || 0;
    drawTones();
    $(".kinds").replaceChildren(...kinds.map((k) => k.text));
    const missing = !own && !none && !inCrate(0).length;
    waits = missing ? engine.waitsFor() : "";
    $(".waits").dataset.for = missing ? waits || "loading" : "";
    [none ? "No real vinyl found for this album" : PH_WAITS[waits] || (away?.from || choices.some((o) => !o.made) ? "Loading the real vinyl…" : "Looking for real vinyls…"),
      own ? "Remove your photo to choose one of these" : "Making them up from the cover…"].forEach((t, c) => { all(".nothing")[c].textContent = t; });
    // The one in front stays there when others are found
    for (const c of [0, 1]) {
      const at = inCrate(c).findIndex((k) => k.key === front[c]);
      if (fresh || at < 0) { jump("pick" + c, worn?.crate === c ? worn.n : 0); for (const k of inCrate(c)) k.was = null; continue; }
      if (had[c] === sizes[c] && inCrate(c).every((k) => places.get(k.key) === k.n)) continue;
      // The numbers change under a finger or a movement, which goes on
      const m = moves["pick" + c], by = at - Math.round(m.to);
      m.from += by; m.to += by;
      if (swipe?.way === "y" && moves.crate.to === c) swipe.from += by, swipe.near += by;
      for (const k of inCrate(c)) k.was = places.has(k.key) ? { n: places.get(k.key), size: had[c], by } : null;
      jump("joined", 0); go("joined", 1, 500);
    }
    const more = !own && !!sizes[0] && engine.getRecords().searching;
    for (const [name, on] of [["more", +more], ["lone", +(sizes[0] === 1 && !more)]]) if (fresh) jump(name, on); else if (moves[name].to !== on) go(name, on, 700);
    if (fresh) jump("crate", worn ? worn.crate : inCrate(0).length ? 0 : 1);
    loadNear();
    draw();
  }
  let loading = 0, wanted = null; // tapped before its picture was there
  const HANDS = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2)); // how many are made up at once, as in web/build.py
  const FAR = 6; // the pictures of those further away are given back
  /* The ones on the screen get their pictures first, then those at the front of the other crate and the next ones */
  function loadNear() {
    const c = moves.crate.to < 0.5 ? 0 : 1, near = (c, steps) => steps.map((n) => frontOf(c, n)); // it can be between the two under a finger
    for (const k of kinds) if (k.disc && Math.abs(turnTo(k) - Math.round(moves["pick" + k.crate].to)) > FAR) {
      k.disc.width = 0;
      Object.assign(k, { disc: null, rough: false, old: !!k.made });
    }
    const start = (k, quick, then) => { k.busy = true; press(k, quick).then(() => { k.busy = false; then?.(); loadNear(); }); };
    // Real ones only have to be opened, so the first of them don't wait for each other or for the made-up ones, which take longer
    for (const k of near(0, [0, 1, 2, 3])) if (k && !k.made && !k.disc && !k.failed && !k.busy) start(k);
    // Made-up ones take a phone a while, so all of them come as drafts first, those next to the one in front before the others. A draft
    // looks like the finished one, see web/build.py, so nobody sees the change.
    const distance = (k) => Math.abs(turnTo(k) - moves["pick" + k.crate].to);
    while (loading < HANDS) {
      const drafts = kinds.filter((k) => k.made && k.old && !k.rough && !k.failed && !k.busy).sort((a, b) => distance(a) - distance(b));
      const sharp = [...near(c, [0, 1, 2, 3]), ...near(1 - c, [0, 1, 2, 3]), ...near(c, [-1, 4, 5, -2])].filter((k) => k && (!k.disc || k.old) && !k.failed && !k.busy);
      const k = drafts[0] || sharp[0];
      if (!k) return;
      loading++;
      start(k, k === drafts[0], () => { loading--; });
    }
  }
  async function press(k, quick) {
    try {
      const look = k.made, url = quick ? await designed.small(look) : k.url || await k.press(), disc = await discOf(url);
      if (look === k.made) { // not in another color meanwhile
        if (!k.disc) k.since = performance.now();
        Object.assign(k, quick ? { disc, rough: true } : { url, disc, old: false, rough: false });
        draw();
        if (wanted === k && sheet === "list" && frontOf(moves.crate.to < 0.5 ? 0 : 1) === k) useKind(k);
      }
    } catch { k.failed = true; draw(); }
  }
  /* The crates are filled a moment after the vinyl is there, so they are ready when they are opened. On mobile data only then. */
  let filling = 0;
  function fillAhead() {
    clearTimeout(filling);
    filling = setTimeout(() => {
      if (document.hidden || !innerWidth || mode !== "app" || sheet || lyricsOn || setupOpen || !song || kindsOf === song.album || moves.vinyl.to !== 1 || (phone.wifi === false && look("search", "wifi") !== "any")) return;
      fillList(true, true);
    }, 2500);
  }

  /* The finger pulls the one in front down and away, or the last one up again, round and round. Sideways it brings the other crate. A tap uses the one
   * in front, or brings the one behind it. */
  const field = $(".field"), OUT = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - (1 - u) ** 3);
  let swipe = null; // { x, y, way, from, near, trail }
  const STEP = { y: 170, x: APART }; // px of the design from one to the next
  const unit = () => Math.min(innerWidth / 360, innerHeight / 780), last = (way) => (way === "x" ? 1 : inCrate(moves.crate.to).length - 1), moveOf = (way) => (way === "x" ? "crate" : "pick" + moves.crate.to);
  const loops = (way) => way === "y" && sizes[moves.crate.to] > 1;
  const goTo = (way, i) => { go(moveOf(way), loops(way) ? i : Math.max(0, Math.min(last(way), i)), 550, OUT); loadNear(); };
  field.addEventListener("pointerdown", (e) => {
    if (sheet !== "list" || !e.isPrimary) return;
    field.setPointerCapture(e.pointerId);
    clock = performance.now();
    swipe = { x: e.clientX, y: e.clientY, way: null };
    go("dip", 1, 120);
  });
  field.addEventListener("pointermove", (e) => {
    const s = swipe;
    if (!s) return;
    if (!s.way) {
      const [dx, dy] = [Math.abs(e.clientX - s.x), Math.abs(e.clientY - s.y)];
      if (Math.max(dx, dy) < 8) return;
      s.way = dx > dy ? "x" : "y";
      s.from = value(moveOf(s.way));
      Object.assign(s, { near: Math.round(s.from), x: e.clientX, y: e.clientY, trail: [] });
      go("dip", 0, 200);
    }
    const at = s.way === "x" ? -e.clientX : e.clientY, start = s.way === "x" ? -s.x : s.y;
    s.trail = [...s.trail, [e.timeStamp, at]].filter(([t]) => e.timeStamp - t < 90);
    const to = s.from + (at - start) / (STEP[s.way] * unit()), end = Math.max(0, last(s.way)), over = loops(s.way) ? 0 : to < 0 ? to : to > end ? to - end : 0;
    jump(moveOf(s.way), to - 0.75 * over);
  });
  const endSwipe = (e, dropped) => {
    const s = swipe;
    if (!s) return;
    swipe = null;
    go("dip", 0, 260);
    if (s.way) {
      const [t, from] = s.trail[0], at = s.way === "x" ? -e.clientX : e.clientY, speed = dropped ? (at - from) / Math.max(16, e.timeStamp - t) / (STEP[s.way] * unit()) : 0; // steps a millisecond
      const now = moves[moveOf(s.way)].to, to = Math.abs(speed) > 0.0012 ? (speed > 0 ? Math.floor(now) + 1 : Math.ceil(now) - 1) : Math.round(now);
      return goTo(s.way, Math.max(s.near - 1, Math.min(s.near + 1, to)));
    }
    if (!dropped) return;
    const front = Math.round(moves[moveOf("y")].to);
    if ((e.clientY - innerHeight / 2) / unit() + 390 < PH_APP.list[1] - LONE * value("lone") * (1 - Math.min(1, value("crate"))) - 4) return goTo("y", front + 1);
    useKind(frontOf(moves.crate.to));
  };
  field.addEventListener("pointerup", (e) => endSwipe(e, true));
  field.addEventListener("pointercancel", (e) => endSwipe(e, false));
  field.addEventListener("click", (e) => { if (e.detail === 0) useKind(frontOf(moves.crate.to)); }); // by a screen reader or a keyboard
  for (const b of all(".which button")) b.addEventListener("click", () => goTo("x", +b.value));
  addEventListener("keydown", (e) => {
    const [way, by] = { ArrowRight: ["x", 1], ArrowLeft: ["x", -1], ArrowDown: ["y", 1], ArrowUp: ["y", -1] }[e.key] || [];
    if (way && sheet === "list") goTo(way, Math.round(moves[moveOf(way)].to) + by);
  });

  let carrying = 0;
  function useKind(k) {
    if (!k) return;
    if (isWorn(k) || !k.use) return closeAll();
    if (!k.disc || (k.old && !k.rough)) return void (wanted = k); // still being made
    // A draft is on until the engine has made the finished one
    wanted = null;
    // From here on it is the record itself, so it goes under the arm and the cover like any other
    before.width = before.height = k.disc.width;
    before.getContext("2d").drawImage(k.disc, 0, 0);
    jump("photo", 0);
    if (moves.vinyl.to !== 1) jump("vinyl", 1);
    carried = k;
    worn = k;
    wornTone = tone;
    go("pick" + k.crate, turnTo(k), 800);
    k.use();
    if (borrowing) setGround();
    closeAll();
    clearTimeout(carrying);
    carrying = setTimeout(putDown, 6000); // whatever happened to it
  }
  /* The engine has the chosen picture now */
  function putDown() {
    if (!carried) return;
    clearTimeout(carrying);
    carried = null;
    go("photo", 1, 250);
  }
  // The engine only lists the made-up ones next to a real one if that doesn't suit the cover
  async function wearMade(made) {
    if (!choices.some((c) => c.made)) {
      const album = song.album, designs = await designsFor(readSong()).catch(() => null);
      if (!designs || song?.album !== album) return;
      const now = choices[pick];
      choices = [...designs, ...choices];
      pick = Math.max(0, choices.indexOf(now));
    }
    engine.setDesign(made);
  }

  /* The settings */
  function drawOptions() {
    for (const group of all(".set > [data-key]")) {
      const { key } = group.dataset, now = key === "lock" ? String(+(has.lock && has.overlay)) : look(key, { arm: "silver", search: "wifi", tint: "auto" }[key]);
      for (const b of group.children) b.setAttribute("aria-pressed", String(b.value === now));
    }
    go("graphite", look("arm", "silver") === "graphite" ? 1 : 0, moves.graphite ? 350 : 0);
  }
  for (const group of all(".set > [data-key]")) group.addEventListener("click", ({ target: { value } }) => {
    if (!value) return;
    const { key } = group.dataset;
    if (key === "lock") return phone.send("lock", value === "1");
    settings.set("phone-" + key, value);
    if (key === "search") engine.networkChanged();
    if (key === "tint") root.classList.add("tinted"), paintApp();
    drawOptions();
    draw();
  });
  $(".token").addEventListener("click", () => openSheet("key"));
  $(".site").addEventListener("click", () => phone.send("open", "https://www.discogs.com/settings/developers"));
  $(".key").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("input", e.currentTarget), token = input.value.trim();
    if (!token) return;
    input.value = "";
    engine.setToken(token);
    goBack();
    refresh();
  });

  /* ---- the first start ---- */
  let setupOpen = false;
  function drawSetup() {
    const token = !!settings.get("token"), done = { listener: has.listener, overlay: has.overlay && has.lock, xiaomi: !!settings.get("phone-xiaomi"), token };
    $("[data-step=xiaomi]").hidden = !PH_XIAOMI.test(has.brand);
    setupOpen = mode === "app" && (!has.listener || !settings.get("phone-started"));
    root.classList.toggle("starting", setupOpen);
    for (const s of all(".step")) s.classList.toggle("ok", done[s.dataset.step]);
    $(".done").disabled = !has.listener;
  }
  const steps = {
    listener: () => phone.send("listener", true), overlay: () => phone.send("lock", true), token: () => openSheet("key"),
    // Whether they are on can't be read, so the step counts as done once they were opened
    xiaomi: () => { settings.set("phone-xiaomi", "1"); phone.send("xiaomi"); drawSetup(); },
  };
  for (const s of all(".step")) s.querySelector("button").addEventListener("click", steps[s.dataset.step]);
  // Android keeps this access from apps that didn't come from a store until it is allowed on the app's own page
  $(".blocked").addEventListener("click", () => { phone.send("appInfo"); });
  $(".done").addEventListener("click", () => { settings.set("phone-started", "1"); drawSetup(); if (has.overlay && has.lock) openClock(true); else draw(); });
  for (const b of all(".open")) b.addEventListener("click", () => phone.send("spotify"));
  $(".enter").addEventListener("click", () => phone.send("spinyl")); // after the fingerprint or the PIN
  for (const a of all(".credit")) a.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); phone.send("open", a.dataset.url); });

  /* ---- the lock screen under the finger: a tap for the next type, up for the phone's own lock screen ---- */
  let touch = null;
  root.addEventListener("pointerdown", (e) => { if (mode === "lock" && e.isPrimary && !e.target.closest("button")) touch = { x: e.clientX, y: e.clientY, at: performance.now(), link: !!e.target.closest("a") }; });
  // Nothing moves with the finger: as soon as it clearly goes up, the phone's own lock screen is there
  root.addEventListener("pointermove", (e) => {
    if (!touch) return;
    const up = touch.y - e.clientY;
    if (up > 24 && up > 1.5 * Math.abs(e.clientX - touch.x)) {
      if (touch.link) addEventListener("click", swallow, { capture: true, once: true }), setTimeout(() => removeEventListener("click", swallow, true), 1000); // it began on the link, which wasn't meant
      touch = null;
      phone.send("away");
    }
  });
  root.addEventListener("pointerup", (e) => {
    if (!touch) return;
    const moved = Math.hypot(e.clientX - touch.x, e.clientY - touch.y), time = performance.now() - touch.at, { link } = touch;
    touch = null;
    if (!link && moved < 12 && time < 600 && onRecord(e)) next();
  });
  root.addEventListener("pointercancel", () => { touch = null; });

  /* ---- the clock: its font, its size, and one line or two ---- */
  let clockFont = "Bevan", fontsAsked = false;
  // "" is Bevan, own: comes with the app, text is the font of the phone's own texts, and all others are on the phone
  const fontOf = async (id) => {
    if (!id) return "Bevan";
    const name = "phone " + id, url = id.startsWith("own:") ? `fonts/clock-${id.slice(4)}.woff2` : id === "text" ? "/font/text" : `/font/clock?id=${encodeURIComponent(id)}`;
    if (![...document.fonts].some((f) => f.family.replace(/"/g, "") === name)) document.fonts.add(await new FontFace(name, `url("${url}")`).load());
    return name;
  };
  const strip = $(".strip"), samples = () => [...strip.children];
  async function wearFont() {
    const id = settings.get("phone-clock-font") || "";
    let worn = id, font = await fontOf(id).catch(() => null);
    if (!font) (worn = id === "text" ? "own:roboto" : ""), (font = await fontOf(worn).catch(() => "Bevan")); // not on this phone
    await document.fonts.load(`100px "${font}"`).catch(() => {});
    if (id !== (settings.get("phone-clock-font") || "")) return; // another one was chosen meanwhile
    clockFont = font;
    face.dataset.t = "";
    drawClock();
    for (const b of samples()) b.setAttribute("aria-pressed", String(b.value === worn));
    draw();
  }
  function sample(id, name, font) {
    const b = phEl("<button class=sample><svg></svg></button>");
    b.value = id;
    b.ariaLabel = name;
    b.font = font;
    b.addEventListener("click", () => { settings.set("phone-clock-font", id); wearFont(); });
    return b;
  }
  const drawSamples = (some = samples()) => { for (const b of some) phFace($("svg", b), ...timeNow(), b.font); };
  const toWorn = () => { const b = samples().find((b) => b.ariaPressed === "true"); if (b) strip.scrollLeft = b.offsetLeft - 180 + b.offsetWidth / 2; };
  async function fillStrip() {
    const own = ["", ...PH_FACES.map((name) => "own:" + name)], fonts = await Promise.all(own.map((id) => fontOf(id).catch(() => null)));
    await document.fonts.load('100px "Bevan"').catch(() => {});
    strip.replaceChildren(...own.map((id, i) => fonts[i] && sample(id, `Font ${i + 1}`, fonts[i])).filter(Boolean));
  }
  let filled = null;
  async function openClock(start = false) {
    atStart = start;
    jump("size", sizeOf());
    jump("one", +inOne());
    openSheet("clock");
    await (filled ||= fillStrip());
    if (!fontsAsked) (fontsAsked = true), phone.send("fonts");
    drawSamples();
    await wearFont();
    toWorn();
  }
  function setLines(one, time = 600) {
    settings.set("phone-clock-lines", one ? "1" : "2");
    go("one", +one, time);
    go("size", sizeOf(), time);
  }
  $(".change").addEventListener("click", () => openClock());
  $(".use").addEventListener("click", goBack);
  frameEl.tabIndex = -1; // the button at its corner does the same
  frameEl.ariaHidden = "true";
  for (const b of [frameEl, turn]) b.addEventListener("click", () => setLines(!inOne()));
  // The corner stays under the finger, and the clock grows from the middle of its upper edge
  let pulled = null;
  const setSize = (z) => { settings.set("phone-clock-size", Math.max(PH_SMALLEST, Math.min(phLargest(inOne()), z)).toFixed(3)); jump("size", sizeOf()); };
  const reach = (e) => { const b = app.getBoundingClientRect(), k = b.width / 360; return Math.hypot((e.clientX - b.left) / k - 180, (e.clientY - b.top) / k - 85); };
  pull.addEventListener("pointerdown", (e) => { if (!e.isPrimary) return; pull.setPointerCapture(e.pointerId); pulled = { size: sizeOf(), from: reach(e) }; });
  pull.addEventListener("pointermove", (e) => { if (pulled && e.isPrimary) setSize((pulled.size * reach(e)) / pulled.from); });
  for (const end of ["pointerup", "pointercancel"]) pull.addEventListener(end, () => { pulled = null; });
  pull.addEventListener("keydown", (e) => { const by = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key]; if (by) e.preventDefault(), setSize(sizeOf() + by); });

  /* A screenshot of the phone's own lock screen sets all three. It stays on the phone. */
  const shot = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true }), match = $(".clock .shot");
  root.append(shot);
  match.addEventListener("click", () => shot.click());
  shot.addEventListener("change", async () => {
    const file = shot.files[0];
    shot.value = "";
    if (!file) return;
    match.disabled = true;
    try {
      const picture = await createImageBitmap(file), found = await phFindClock(picture, samples().map((b) => ({ id: b.value, font: b.font })));
      picture.close();
      if (!found) return phone.onNote("No clock found in that picture");
      settings.set("phone-clock-size", ((found.height * innerWidth) / (app.getBoundingClientRect().width / 360) / PH_CLOCK.digit).toFixed(3));
      settings.set("phone-clock-font", found.ids[0]);
      setLines(found.one);
      const now = new Map(samples().map((b) => [b.value, b]));
      strip.prepend(...found.ids.map((id) => now.get(id)).filter(Boolean)); // the closest first
      await wearFont();
      strip.scrollTo({ left: 0, behavior: "smooth" });
    } catch { phone.onNote("That picture can't be read"); } finally { match.disabled = false; }
  });

  /* Before anything was chosen, the clock is a guess from who made the phone. Once Spinyl was started it is never changed. */
  function guessClock() {
    if (!has.brand || settings.get("phone-started") || settings.get("phone-clock-lines") || settings.get("phone-clock-font")) return;
    const own = /samsung/i.test(has.brand) || PH_XIAOMI.test(has.brand), pixel = /google/i.test(has.brand);
    settings.set("phone-clock-font", own ? "text" : pixel ? "own:google-sans-flex" : "own:roboto");
    settings.set("phone-clock-lines", pixel ? "2" : "1");
    wearFont();
  }

  /* ---- time ---- */
  const timeNow = () => {
    const now = new Date(), minutes = String(now.getMinutes()).padStart(2, "0");
    return [has.h24 ? String(now.getHours()).padStart(2, "0") : String(now.getHours() % 12 || 12), minutes];
  };
  /* In the settings the clock itself stands for its setting, in one line, which starts where the other words do */
  function drawChange(h, m) {
    const el = $(".change svg"), long = phFace(el, h, m, clockFont, true), { width, height } = phClock(true), high = 28;
    el.setAttribute("viewBox", `${((width - long) / 2).toFixed(2)} 0 ${long.toFixed(2)} ${height}`);
    el.setAttribute("width", ((high * long) / height).toFixed(2));
    el.setAttribute("height", high);
  }
  /* The date, and beside it the battery as a little vinyl: its outer ring is the charge */
  let battery = null;
  function drawDay() {
    for (const el of [dayEl, shownDay]) {
      const [date, charge] = el.children;
      date.textContent = dayEl.dataset.day;
      charge.hidden = !battery;
      if (!battery) continue;
      $(".left", charge).setAttribute("stroke-dasharray", `${battery.level} 100`);
      $(".hub", charge).setAttribute("d", battery.charging ? "M12.060 5.900 7.300 12.020h3.315l-.765 4.080 4.845-6.120H11.380z" : "M11 5.600a5.400 5.400 0 1 0 0 10.800a5.400 5.400 0 1 0 0-10.800zM11 9.600a1.400 1.400 0 1 1 0 2.800a1.400 1.400 0 1 1 0-2.800z");
      charge.lastElementChild.textContent = `${battery.level}%`;
      charge.ariaLabel = `Battery ${battery.level}%${battery.charging ? ", charging" : ""}`;
    }
    shownFace.dataset.one = "";
  }
  function drawClock() {
    const [h, m] = timeNow(), day = new Date().toLocaleDateString(navigator.language, { weekday: "short", day: "numeric", month: "short" }).replace(/,/g, "");
    const one = inOne(), t = h + m + one;
    if (face.dataset.t !== t) (face.dataset.t = t), phFace(face, h, m, clockFont, one), (shownFace.dataset.one = ""), drawSamples(), drawChange(h, m);
    if (dayEl.dataset.day !== day) (dayEl.dataset.day = day), drawDay();
    const shows = value("one") >= 0.5;
    if (sheet === "clock" && shownFace.dataset.one !== String(shows)) (shownFace.dataset.one = shows), (faceLong = phFace(shownFace, h, m, clockFont, shows)), (dayLong = shownDay.offsetWidth), draw();
  }
  setInterval(drawClock, 1000);
  drawClock();
  wearFont();

  /* ---- Android ---- */
  /* A short message. It follows the finger up or to a side and is gone from there, and a tap closes it too. */
  const toast = $(".toast"), putToastAway = () => { clearTimeout(toastTimer); toast.classList.remove("on", "held"); };
  let toastTimer = 0, flung = null; // { x, y, way: along which it goes }
  toast.addEventListener("pointerdown", (e) => {
    e.stopPropagation(); // not a swipe on the lock screen
    if (!e.isPrimary) return;
    toast.setPointerCapture(e.pointerId);
    clearTimeout(toastTimer);
    flung = { x: e.clientX, y: e.clientY, way: "", by: 0 };
  });
  toast.addEventListener("pointermove", (e) => {
    const f = flung;
    if (!f) return;
    const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
    if (!f.way && Math.hypot(dx, dy) < 6) return;
    f.way ||= Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    f.by = f.way === "x" ? dx : dy > 0 ? dy / 5 : dy; // down it hardly gives way
    toast.classList.add("held");
    toast.style.translate = f.way === "x" ? `${f.by}px 0` : `0 ${f.by}px`;
  });
  const letToastGo = (e, dropped) => {
    const f = flung;
    if (!f) return;
    flung = null;
    toast.classList.remove("held");
    if (dropped && (!f.way || (f.way === "x" ? Math.abs(f.by) > 40 : f.by < -14))) {
      if (f.way) toast.style.translate = f.way === "x" ? `${Math.sign(f.by) * innerWidth}px 0` : "0 -120px";
      return putToastAway();
    }
    toast.style.translate = "";
    toastTimer = setTimeout(putToastAway, 2500);
  };
  toast.addEventListener("pointerup", (e) => letToastGo(e, true));
  toast.addEventListener("pointercancel", (e) => letToastGo(e, false));
  Object.assign(phone, {
    /* The fonts on the phone, one after the other, as some are large. Those without digits are left out. */
    async setFonts(list) {
      await filled;
      const pen = document.createElement("canvas").getContext("2d"), wide = (font) => { pen.font = font; return pen.measureText("0123456789").width; };
      for (const { id, name } of [{ id: "text", name: "The phone's own font" }, ...list]) {
        const font = await fontOf(id).catch(() => null);
        if (!font || wide(`90px "${font}", monospace`) !== wide(`90px "${font}", serif`)) continue;
        const b = sample(id, name.replace(/[-_]+/g, " "), font);
        b.ariaPressed = String(id === settings.get("phone-clock-font"));
        if (id === "text") strip.firstChild.after(b); else strip.append(b);
        drawSamples([b]);
        if (b.ariaPressed === "true") toWorn();
      }
    },
    /* How far the camera comes down from the top, in the page's pixels */
    setRoom(room) { topRoom = room; resized(); },
    setBattery(level, charging) { battery = { level, charging }; drawDay(); drawClock(); draw(); },
    onNote(text) {
      toast.textContent = text;
      toast.style.translate = "";
      toast.classList.add("on");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(putToastAway, 4500);
    },
    /* What Android allows and how the phone is set: see Page.kt */
    setPhone(now) {
      has = { ...has, ...now };
      const changed = ["wifi", "online"].some((k) => k in now && now[k] !== phone[k]);
      for (const k of ["wifi", "online"]) if (k in now) phone[k] = now[k];
      if (changed) networkChanged();
      guessClock();
      drawOptions();
      drawSetup();
      drawClock();
      draw();
    },
    /* The page is in the app or over the lock screen. The lock screen is as it was left, also after the phone was unlocked. */
    /* turns: the lock screen becomes the app, in the same window */
    setMode(now, fresh, turns) {
      const seen = turns && mode === "lock" && now === "app" && up && !document.hidden && !!song;
      if (now === "lock" && (fresh || mode !== "lock")) { const last = Math.min(2, +look("type", 0)); type = { from: last, to: last, time: 0 }; jump("type", 0); touch = null; }
      if (now === "app") phone.dark = false;
      if (now !== mode) {
        closeAll();
        for (const name of ["list", "options", "clock", "key", "lyrics"]) jump(name, 0);
        side = 0; jump("side", 0);
        if (carried) (carried = null), jump("photo", 1);
        lyricsAre(false);
      }
      mode = now;
      root.dataset.mode = mode;
      drawSetup();
      root.classList.toggle("opening", seen && !setupOpen);
      lock.style.opacity = app.style.opacity = "";
      jump("opening", 1);
      if (seen && !setupOpen) app.style.opacity = 0, jump("opening", 0), go("opening", 1, 750);
      tellScreen();
      resized();
    },
    /* The lock screen is still dark after the screen came on, see LockActivity.kt */
    setDark(on) { phone.dark = on; },
    /* Puts everything where it belongs, and tells if the song that plays is there: with its vinyl, or if that has to be looked for, its cover */
    settle() {
      arrive();
      draw();
      if (!song) return true;
      const state = engine.getState();
      return !leaving && !!song.art && nowCover.dataset.src === song.art && !!nowCover.dataset.has && ((state.onDisc !== "none" && !state.late) || state.searching);
    },
    /* The Back key. false: Android leaves the app, or shows the phone's own lock screen. */
    back() {
      if (sheet) return goBack(), true;
      if (lyricsOn) return setLyrics(false), true;
      return false;
    },
    /* How the phone is held: 0 upright, 1 on its left side, -1 on its right. The lyrics turn with it. */
    tilt(to) {
      if (!lyricsOn || (to ? side && moves.way.to === to : !side)) return;
      if (to) value("side") > 0 ? go("way", to, 750) : jump("way", to);
      side = Math.abs(to);
      scroll = null;
      go("side", side, 750);
      lyricsAre(true);
      toLine();
    },
  });
  // The screen comes on: whatever would still move is where it was going, and the arm is where the song is
  function arrive() {
    // In the dark the last cover is no worse than an empty one
    if (!phone.dark || prepared.get(song?.art)?.picture) { coverBy = 0; if (leaving) slide(false); }
    for (const m of Object.values(moves)) m.time = 0;
    jump("armed", +(!!song && moves.vinyl.to === 1)); // or it would only begin to fade out now
    if (type.time) type = { from: type.to, to: type.to, time: 0 };
    lift.time = 0;
    lift.at = armTo();
  }
  function networkChanged() {
    engine.networkChanged();
    if (sheet === "list") fillList();
    if (words.failed) lyricsOn ? readLyrics() : (words.of = "");
  }
  // Android tells of Wi-Fi and of a connection that works, the page itself of having none at all
  for (const event of ["online", "offline"]) addEventListener(event, networkChanged);
  function resized() {
    up = innerHeight >= innerWidth;
    draw();
  }
  addEventListener("resize", resized);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    drawClock();
    const old = engine.takeOffOld(); // before the movements end, so its vinyl is gone at once
    arrive();
    const state = engine.getState();
    // Without a connection meanwhile, for example with the screen off
    if (song && !old && state.onDisc === "none" && !state.searching) engine.onSwitch(true);
    else engine.onShown();
    draw();
  });

  player.addEventListener("songchange", songChanged);
  player.addEventListener("onplaypause", () => { drawPlaying(); draw(); });
  player.addEventListener("onprogress", draw);
  drawPlaying();
  drawOptions();
  paintApp();
  root.dataset.mode = mode;
  drawSetup();
  resized();
  // The engine isn't listening yet, and neither is anyone to the first photo
  setTimeout(() => { songChanged(); phone.send("ready"); });

  return {
    isOn: () => true,
    isShown: () => true, // also with the screen off, so the record is there when it turns on
    refresh,
    // The last album's record is still on: the next one is loaded and goes on right after this
    async putAway(wanted) {
      if (!song || albumShown === song.album) return;
      const { album } = song, p = prepare(song.art); // the background too, but it isn't waited for much longer
      if (p) await Promise.race([p.all, new Promise((r) => setTimeout(r, 600))]);
      while (p && !p.picture && prepared.get(song?.art) === p && performance.now() < coverBy) await new Promise((r) => setTimeout(r, 50));
      // Skipped again meanwhile: the record isn't put on, so the one that is on is still another album's
      if (song?.album === album && albumShown !== album && wanted()) slide(true);
    },
    // Where the needle is on the screen, at a share of the song, or a point further up the arm
    getNeedle(p, along = 1) {
      const { box, pivot, angle, scale, turn } = drawn, L = RV_GEO.armLength * along, a = ((p === undefined ? angle : phArm(pivot, p)) * Math.PI) / 180, t = (turn * Math.PI) / 180;
      const [x, y] = [box[0] + ((pivot[0] - Math.sin(a) * L) / 100) * box[2], box[1] + ((pivot[1] + Math.cos(a) * L) / 100) * box[2]];
      return { x: innerWidth / 2 + scale * (x * Math.cos(t) - y * Math.sin(t)), y: innerHeight / 2 + scale * (x * Math.sin(t) + y * Math.cos(t)) };
    },
    getPose: pose, getMode: () => ({ mode, type, sheet, lyricsOn }), getCrates: () => kinds.map(({ made, disc, rough }) => ({ made: !!made, there: !!disc, sharp: !!disc && !rough })), getDiscs: () => kinds.filter((k) => k.made).map(({ made, disc, rough }) => ({ made, disc, rough })),
  };
}


  // ---------- lyrics ----------
  // Spotify's own, asked for the way Spicetify's lyrics app does it. They are kept only while Spotify is open.
  const lyrics = new Map();
  async function getLyrics(uri) {
    const id = /^spotify:track:(\w+)$/.exec(uri || "")?.[1], none = { synced: false, lines: [] }; if (!id) return none;
    if (lyrics.has(id)) return lyrics.get(id);
    let r; try { r = await S.CosmosAsync.get(`https://spclient.wg.spotify.com/color-lyrics/v2/track/${id}?format=json&vocalRemoval=false&market=from_token`); }
    catch (e) { if ((e?.status || e?.code) !== 404 && !/404|not found/i.test(e?.message || "")) { if (navigator.onLine) lyricsProblem = String(e?.message || e).slice(0, 80); return null; } r = null; }
    const l = r?.lyrics, synced = l?.syncType === "LINE_SYNCED" || l?.syncType === "SYLLABLE_SYNCED", lines = (l?.lines || []).map(o => ({ at: +o.startTimeMs || 0, text: (o.words || "").trim() || "♪" }));
    const plain = !synced && lines.length && lines.at(-1).text === "♪" ? lines.slice(0, -1) : lines, out = plain.some(o => o.text !== "♪") ? { synced, lines: plain, by: l.providerDisplayName || "" } : none;
    lyrics.set(id, out); if (lyrics.size > 30) lyrics.delete(lyrics.keys().next().value); return out;
  }
  let lyricsProblem = "";

  const kindOf = c => c.own ? "own" : c.made ? "made" : c.archive ? "archive" : "discogs";
  const discogsLink = c => c?.link && /^https:\/\/www\.discogs\.com\//.test(c.link) ? c.link : "https://www.discogs.com";
  try {
  // Shows the picked photo or design and remembers it for this album
  const choose = async (before = pick) => { const c = choices[pick], album = song;
    try { const there = showChoice(); if (!c?.made && !c?.url) await there; else there.catch(() => {}); } catch { if (choices[pick] === c) { pick = before; text(); tell("That photo can't be loaded right now. Try again in a moment.", true); } return; }
    if (!song || song.id !== album.id || !choices.includes(c) || c.own) return;
    const real = choices.filter(o => !o.made);
    if (c.made) { save("design:" + song.id, c.made); if (real.length) save("mine2:" + song.id, "design"); return; }
    save("mine2:" + song.id, c.from); keep(song.id, { at: foundAt || Date.now(), list: real, pick: real.indexOf(c), part: searches.has(song.id) }); };
  const engine = {
    element: disc,
    settings: ls,
    fit,
    grab: () => { stopGlide(); inHand = true; vel = owed = 0; },
    turn: by => { ang = (ang + by) % 360; disc.style.transform = `rotate(${ang}deg)`; },
    letGo: speed => { inHand = false; vel = Math.max(-1100, Math.min(1100, speed)); flick = Math.abs(vel) > 150; wake(); },
    getAngle: angle,
    push: by => { owed += by; wake(); },
    expect: on => { soon = { on, until: performance.now() + 800 }; wake(); },
    getTimes: () => `${(lastLog?.took || []).map(t => t.join(" ")).join(", ") || "-"}${Object.values(servers).some(n => n <= -3) ? ", photos through the proxy" : ""}`,
    getHistory: () => JSON.parse(ls.get("log") || "[]").join("\n  ") || "none yet",
    getSearch: () => `${lastLog?.of || "-"}: ${lastLog && summary(lastLog) || "nothing new looked up"}${[...(lastLog?.looked || [])].map(([id, r]) => `\n  ${id} [${r.format.slice(0, 70)}] ${r.all} photos: ${r.photos.join(", ") || "none looks like a record"}`).join("")}\n  shown: ${choices[pick]?.from?.join(" photo ") || choices[pick]?.made || "-"}`,
    getState: () => { const c = choices[pick], real = choices.find(o => !o.made); return {
      source: c?.url ? kindOf(c) : "none", onDisc: onDisc ? kindOf(onDisc) : "none", late: late(), discogsUrl: discogsLink(onDisc), note: c?.made && away ? "The photo of the real record can't be loaded right now. This made-up one fills in until it can." : c?.made ? (real ? `A real record was found${real.wrong ? ", but only with a picture that isn't the cover's" : real.dark ? " in black" : ", but in colors that don't match the cover"}. This one is a made-up design from the cover.` : "This record is a made-up design from the album cover. " + nothing()) : c?.drawn ? "The label is a photo of the real one. The black vinyl around it is drawn, because no good photo of the whole record was found." : c ? "" : note,
      canTryAnother: choices.filter(o => !o.made).length > (c?.made ? 0 : 1), searching: !!song && !c?.own && searches.has(song.id), black: !!real?.dark, real: !!real, px: c?.px, find: song && `https://www.google.com/search?${new URLSearchParams({ q: `${song.artist} ${clean(song.album)} vinyl record disc`, udm: 2, tbs: "isz:l" })}`, crackle: crackOn, savesDownloads: savesDownloads(), hasToken: !!ls.get("token") }; },
    onShown: () => { wake(); update(!song); },
    takeOffOld: () => {
      for (const o of choices) if (o.url && age(o) >= SIX_HOURS) expire(o);
      if (!onDisc || age(onDisc) < SIX_HOURS) return false;
      takeOff(); text(); update(true); return true;
    },
    // Switched off or on in the menu
    onSwitch: on => { if (on) { run(); update(true); } else { job++; song = null; takeOff(); for (const q of searches.values()) q.stop = true; searches.clear(); } },
    useOwnPhoto: useOwn,
    removeOwnPhoto: async () => { await drop("own:" + song.id); takeOff(); update(true); },
    // From the made-up record straight to the real one, and back
    showReal: () => { const n = choices.findIndex(o => !o.made); if (n >= 0) { const before = pick; pick = n; choose(before); } },
    showDesign: async () => { await save("mine2:" + song.id, "design"); update(true); },
    // The real records that were found so far. Made-up designs have their own picker.
    findBlack, isSaved: async id => !!(await noted(keptAs(id)))?.n, getRecords: () => (fill(), { records: choices.filter(o => !o.made && !o.own && o.url).map(o => ({ key: o.from + "", url: o.url, name: (o.dark && !/black/i.test(o.name || "") ? ["Black", o.name].filter(Boolean).join(", ") : o.name || "Other pressing") + (choices.some(c => !c.made && !c.archive && c.from && c.from[0] === o.from[0] && c.from[1] < o.from[1]) && !o.archive ? ", other side" : "") })), now: choices[pick]?.from ? choices[pick].from + "" : "", searching: filling > 0 || (!!song && (searches.has(song.id) || blackOf === song.id)), none: !!song && noReal.has(song.id) }),
    showRecord: key => { const n = choices.findIndex(o => o.from && o.from + "" === key); if (n >= 0 && n !== pick) { const before = pick; pick = n; choose(before); } },
    getDesigns: () => designed && choices[pick]?.made ? { now: choices[pick].made, styles: STYLES, colors: designed.colors, small: designed.small } : null,
    setDesign: made => { if (wear(made)) choose(); },
    setSavesDownloads: on => { ls.set("downloads", on ? "1" : "0"); if (on) tend(); },
    getLyrics, getLyricsProblem: () => lyricsProblem || "none",
    networkChanged, tryAgain, waitsFor, getVersion: () => VERSION, leavesOut: part => LEFT_OUT.includes(part),
    getMemory: () => { const m = performance.memory; return `${m ? `${Math.round(m.usedJSHeapSize / 1048576)} MB of scripts in all of Spotify` : "-"}, ${crew.length} photo workers, ${line.length} photos waiting, ${searches.size} searches, ${document.getElementsByTagName("*").length} elements, computer: ${navigator.deviceMemory || "?"}+ GB, ${navigator.hardwareConcurrency} threads${pressure && `, processor ${pressure}`}`; },
    getSaved: () => `${listing}, ${ready.size} known, saving downloads: ${savesDownloads() ? "on" : "off"}, often played: ${often().length}${away ? ", waiting for a connection" : ""}`,
    setCrackle: on => { crackOn = on; ls.set("crackle", on ? "1" : "0"); if (on) startCrackle(); },
    checkAlbums, getCheck: () => check && { done: check.done, of: check.of, ready: check.ready }, getCheckText: () => check.lines.join("\n"), getCheckSheet: checkSheet,
    setToken: t => { ls.set("token", t); update(true); },
  };
  ui = createPhoneUI(engine); ui.engine = engine;
  } catch (e) { tell("Spinyl couldn't start: " + e.message, true); throw e; }
  if (crackOn) startCrackle();
  // Browsers keep sound suspended until the first click
  document.addEventListener("pointerdown", () => { if (ac?.state === "suspended") ac.resume(); }, true);
  S.Player.addEventListener("songchange", () => update());
  run(); update();
  window.__realVinyl = { findDisc, cutDisc, useOwn, save, ui };
})();
