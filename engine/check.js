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
