// Spinyl for Spotify (Spicetify extension)
// Puts the album's actual record, spinning with the music, where Spotify shows the cover.
// Order: your own photo > disc photo from Discogs or the Cover Art Archive > a makeshift record drawn from the cover.
(function spinyl() {
  const S = window.Spicetify;
  if (!window.__realVinylTidy) { window.__realVinylTidy = true; tidyStyles(); }
  if (!S || !S.Player || !S.Player.data || !S.Platform || !document.body) { setTimeout(spinyl, 300); return; }
  if (window.__realVinyl) return;

  const VERSION = "@VERSION@";
  const LEFT_OUT = ""; // only tools/memory-test.ps1 fills this in: parts that stay off, to see what each one costs
  // The add-on was called Real Vinyl at first. Its stored settings and records keep that name, so nothing is lost, and so does the
  // mark on the page, so an old copy and a new one never run together.
  const KEY = "real-vinyl:", SIZE = 900, FULL = 1080, SIX_HOURS = 6 * 3600e3;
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
    const r = await fetch(`https://api.discogs.com${path}?${new URLSearchParams({ ...params, token })}`);
    if (r.status === 401) throw new Error("badtoken"); if (r.status === 429) throw new Error("busy");
    if (!r.ok) throw new Error("discogs"); return r.json();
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
  async function searchDiscogs(song, alive, art, onFirst) {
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
  const searches = new Map();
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
    const c = document.createElement("canvas"); c.width = c.height = 640; const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, 640, 640); if (own) giveBack(img);
    try { save("art:" + s.id, c.toDataURL("image/webp", 0.85)); } catch {} giveBack(c);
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
    if (!k || k.old) { if (searches.size) return true; lookUp(s); return true; }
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

/*@@makeshift.js@@*/
/*@@check.js@@*/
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
  async function showChoice() { const c = choices[pick]; if (!c) return; const mine = job; c.url ||= await c.press(); const i = await rvLoadArtwork(c.url); if (!i) throw new Error("image"); if (late()) await ui.putAway(); if (mine === job && c === choices[pick]) { paint(i); onDisc = c; discOf = song.id; text(); } else giveBack(i); }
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

  const MEANWHILE = 5000;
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
      away = o; await showMade(s, alive, real); if (alive() && e.message === "badtoken") { note = "Discogs didn't accept that token. Paste a new one under Discogs token."; tell(note, true); text(); }
    } finally { clearTimeout(timer); }
  }
  // Back again: loads the photo first, so that nothing blinks if it still doesn't work
  async function comeBack() { const o = away; if (!o || !navigator.onLine || o.loading) return; try { if (o.from) { await renew(o); if (away === o) { const k = await recall(song.id), c = k?.list.find(c => c.from + "" === o.from + ""); if (c) { Object.assign(c, { url: o.url, at: o.at, px: o.px, link: o.link }); await keep(song.id, k); } } } if (away === o) update(true); } catch {} }
  addEventListener("online", () => setTimeout(comeBack, 1500));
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
    if (s.id !== song?.id || !force) countPlay(s);
    song = s; away = null; const mine = ++job, alive = () => mine === job;
    for (const [id, q] of searches) if (id !== s.id) { q.stop = true; searches.delete(id); }
    const own = await load("own:" + s.id); if (!alive()) return;
    pick = 0;
    if (own) { choices = [{ url: own.url || own, px: own.px, own: true }]; return showChoice(); }
    const kept = !LEFT_OUT.includes("photos") && await recall(s.id); if (!alive()) return;
    if (kept && (!kept.old || !navigator.onLine || (kept.list.length && !kept.part))) {
      if (kept.old && navigator.onLine) setTimeout(() => { if (alive()) lookUp(s); }, 10e3); // for the next time
      const real = choices = kept.list; foundAt = kept.at; pick = Math.min(kept.pick || 0, Math.max(0, real.length - 1)); const off = await offColor(s, real); if (!alive()) return;
      if (off || !real.length) { showMade(s, alive, real); return lookAhead(); }
      if (real[pick].url) { showChoice(); return lookAhead(); }
      return showAgain(s, alive, kept);
    }
    clear();
    if (!navigator.onLine || LEFT_OUT.includes("photos")) { away = {}; return showMade(s, alive); }
    if (!ui.isShown()) { song = null; takeOff(); return; } // don't search while hidden
    showNone("Looking for the real record…");
    try {
      const q = lookUp(s); lastLog = Object.assign(q.log, { of: `${s.artist} | ${s.album}` }); let found = false;
      // A long search shows the makeshift record meanwhile. A real one replaces it.
      setTimeout(() => { if (!found && alive() && !choices.length) showMade(s, () => alive() && !found); }, MEANWHILE);
      const first = await q.first; found = true; q.log.step(first ? "shown" : "nothing found"); if (!alive()) return;
      const off = first && await offColor(s, first); if (!alive()) return;
      if (off) { await Promise.race([q.all.catch(() => {}), new Promise(r => setTimeout(r, 6000))]); if (!alive()) return; } // a better one may still turn up
      // Each further record can be picked as soon as it is found
      const same = (a, b) => a.from + "" === b.from + "";
      q.tell = () => { if (alive() && choices.some(o => !o.made)) choices = [...choices, ...q.got.filter((o, n) => !choices.some(c => !c.made && same(c, o)) && q.got.findIndex(g => same(g, o)) === n)]; };
      if (first) { choices = first; pick = 0; foundAt = Date.now(); off ? await showMade(s, alive, first) : showChoice(); if (!alive()) return; q.tell(); }
      const list = await q.all; q.tell = null; if (!alive() || !list) return;
      const chosen = choices[pick], now = chosen?.url, byHand = Array.isArray(await load("mine2:" + s.id)); if (!alive()) return;
      // One picked by hand meanwhile stays, also if it isn't among the best
      if (byHand && chosen && !chosen.made && !list.some(c => c.url === now)) list.push(chosen);
      if (byHand && chosen && !chosen.made) keep(s.id, { at: Date.now(), list, pick: list.findIndex(c => c.url === now) });
      if (await offColor(s, list)) { if (alive()) { foundAt = Date.now(); remember(s, list, q.log); await showMade(s, alive, list); lookAhead(); } return; } if (!alive()) return;
      choices = list; foundAt = Date.now(); remember(s, list, q.log); lookAhead();
      if (list.length) { pick = Math.max(0, pick && list.findIndex(c => c.url === now)); if (list[pick].url === now) text(); else showChoice(); }
      else if (doubtful(s) && !again.has(s.id)) { again.add(s.id); if (!choices.length) takeOff(), showNone("Some photos didn't load. Trying again in a moment."); setTimeout(() => { if (alive()) update(true); }, 20e3); }
      else await showMade(s, alive);
    } catch (e) { if (!alive()) return;
      note = { badtoken: "Discogs didn't accept that token. Paste a new one under Discogs token.", busy: "Discogs is busy. Skip back to this song in a minute." }[e.message] || "Couldn't reach Discogs. Skip back to this song to try again."; remember(s, [], lastLog, `search failed: ${e.message}`); if (e.message === "badtoken") tell(note, true); if (!choices[pick]?.url) takeOff(); text(); }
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
  // The other records of an album, once someone wants to see them
  let filling = 0;
  function fill() { const id = song?.id, list = choices;
    for (const o of list) if (!o.made && !o.own && !o.url && !o.failed && !o.loading && filling < 3) { filling++;
      renew(o).catch(() => { o.failed = true; }).finally(() => { filling--; if (!filling && song?.id === id && choices === list && !searches.has(id) && !choices.some(o => o.own)) { const real = list.filter(o => !o.made); keep(id, { at: foundAt, list: real, pick: Math.max(0, real.indexOf(choices[pick])) }); } }); } }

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
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (ui.isShown() && !inHand) {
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
/*@@ui.js@@*/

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
    // Switched off or on in the menu
    onSwitch: on => { if (on) { run(); update(true); } else { job++; song = null; takeOff(); for (const q of searches.values()) q.stop = true; searches.clear(); } },
    useOwnPhoto: useOwn,
    removeOwnPhoto: async () => { await drop("own:" + song.id); takeOff(); update(true); },
    // From the made-up record straight to the real one, and back
    showReal: () => { const n = choices.findIndex(o => !o.made); if (n >= 0) { const before = pick; pick = n; choose(before); } },
    showDesign: async () => { await save("mine2:" + song.id, "design"); update(true); },
    // The real records that were found so far. Made-up designs have their own picker.
    getRecords: () => (fill(), { records: choices.filter(o => !o.made && !o.own && o.url).map(o => ({ key: o.from + "", url: o.url, name: (o.name || (o.dark ? "Black" : "Other pressing")) + (choices.some(c => !c.made && !c.archive && c.from && c.from[0] === o.from[0] && c.from[1] < o.from[1]) && !o.archive ? ", other side" : "") })), now: choices[pick]?.from ? choices[pick].from + "" : "", searching: filling > 0 || (!!song && searches.has(song.id)) }),
    showRecord: key => { const n = choices.findIndex(o => o.from && o.from + "" === key); if (n >= 0 && n !== pick) { const before = pick; pick = n; choose(before); } },
    getDesigns: () => designed && choices[pick]?.made ? { now: choices[pick].made, styles: STYLES, colors: designed.colors, small: designed.small } : null,
    setDesign: made => { if (wear(made)) choose(); },
    setSavesDownloads: on => { ls.set("downloads", on ? "1" : "0"); if (on) tend(); },
    getLyrics, getLyricsProblem: () => lyricsProblem || "none",
    getVersion: () => VERSION, leavesOut: part => LEFT_OUT.includes(part),
    getMemory: () => { const m = performance.memory; return `${m ? `${Math.round(m.usedJSHeapSize / 1048576)} MB of scripts in all of Spotify` : "-"}, ${crew.length} photo workers, ${line.length} photos waiting, ${searches.size} searches, ${document.getElementsByTagName("*").length} elements, computer: ${navigator.deviceMemory || "?"}+ GB, ${navigator.hardwareConcurrency} threads${pressure && `, processor ${pressure}`}`; },
    getSaved: () => `${listing}, ${ready.size} known, saving downloads: ${savesDownloads() ? "on" : "off"}, often played: ${often().length}${away ? ", waiting for a connection" : ""}`,
    setCrackle: on => { crackOn = on; ls.set("crackle", on ? "1" : "0"); if (on) startCrackle(); },
    checkAlbums, getCheck: () => check && { done: check.done, of: check.of, ready: check.ready }, getCheckText: () => check.lines.join("\n"), getCheckSheet: checkSheet,
    setToken: t => { ls.set("token", t); update(true); },
  };
  ui = createSpinylUI(engine); ui.engine = engine;
  } catch (e) { tell("Spinyl couldn't start: " + e.message, true); throw e; }
  if (crackOn) startCrackle();
  // Browsers keep sound suspended until the first click
  document.addEventListener("pointerdown", () => { if (ac?.state === "suspended") ac.resume(); }, true);
  S.Player.addEventListener("songchange", () => update());
  run(); update();
  window.__realVinyl = { findDisc, cutDisc, useOwn, save, ui };
})();
