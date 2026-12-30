# engine/ (the desktop's own code) + web/ -> app/src/main/assets/web. With --check it only says whether that is up to date.
import base64, hashlib, os, re, shutil, sys
here = os.path.dirname(os.path.abspath(__file__))
engine, out = os.path.join(here, '..', 'engine'), os.path.join(here, '..', 'app', 'src', 'main', 'assets', 'web')
read = lambda *p: open(os.path.join(*p), encoding='utf-8').read()

def swap(text, old, new):
    if text.count(old) != 1: raise SystemExit(f'"{old[:60]}" is in the engine {text.count(old)} times instead of once. The desktop code has changed.')
    return text.replace(old, new)

ui = read(engine, 'ui.js')
marks = '/* ------------------------------------------------------------ record size'
if ui.count(marks) != 1: raise SystemExit("The desktop's ui.js has changed: can't tell where its layout starts.")
ui = ui[:ui.index(marks)] + read(here, 'clock.js') + read(here, 'phone.js')
ui = re.sub(r'@@(.+?)@@', lambda m: 'data:image/webp;base64,' + base64.b64encode(open(os.path.join(engine, m[1]), 'rb').read()).decode(), ui)
js = read(engine, 'main.js')
js = swap(js, '/*@@makeshift.js@@*/\n', read(engine, 'makeshift.js'))
js = swap(js, '/*@@check.js@@*/\n', read(engine, 'check.js'))
js = swap(js, '/*@@ui.js@@*/', ui)
js = swap(js, 'ui = createSpinylUI(engine);', 'ui = createPhoneUI(engine);')
# On the phone a new album is only looked for on Wi-Fi, unless the settings say otherwise. What is known already may use any connection.
js = swap(js, 'let blanks = 0, lastLog = null;', '''const maySearch = () => navigator.onLine && (ls.get("phone-search") === "any" || window.Phone.wifi !== false);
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
  let blanks = 0, lastLog = null;''')
# Discogs that never answers would keep a search waiting for minutes, and a release that was taken off Discogs isn't one that may still load
js = swap(js, 'const r = await fetch(`https://api.discogs.com${path}?${new URLSearchParams({ ...params, token })}`);', 'const r = await fetch(`https://api.discogs.com${path}?${new URLSearchParams({ ...params, token })}`, { signal: AbortSignal.timeout(15e3) });')
js = swap(js, 'if (!r.ok) throw new Error("discogs"); return r.json();', 'if (!r.ok) throw new Error(r.status === 404 ? "gone" : "discogs"); return r.json();')
js = swap(js, 'away = o; await showMade(s, alive, real);', 'away = o; missedFor = e.message; soonAgain(o); await showMade(s, alive, real);')
js = swap(js, 'if (away === o) update(true); } catch {} }', 'if (away === o) update(true); } catch (e) { if (away === o) missedFor = e.message, e.message === "gone" ? update(true) : text(); } }')
js = swap(js, 'renew(o).catch(() => { o.failed = true; })', 'renew(o).catch(e => { o.failed = true; missedFor = e.message; setTimeout(text); })')
js = swap(js, 'if (kept && (!kept.old || !navigator.onLine ||', 'if (kept && (!kept.old || !maySearch() ||')
js = swap(js, 'if (kept.old && navigator.onLine) setTimeout(() => { if (alive()) lookUp(s); }, 10e3);', 'if (kept.old && maySearch()) setTimeout(() => { if (alive() && maySearch()) lookUp(s); }, 10e3);')
js = swap(js, 'if (!navigator.onLine || LEFT_OUT.includes("photos")) { away = {};', 'if (!maySearch() || LEFT_OUT.includes("photos")) { away = {};')
js = swap(js, 'if (!o || !navigator.onLine || o.loading) return;', 'if (!o || !navigator.onLine || o.loading || (!o.from && !maySearch())) return;')
js = swap(js, 'if (!k || k.old) { if (searches.size) return true; lookUp(s); return true; }', 'if ((!k || k.old) && maySearch()) { if (searches.size) return true; lookUp(s); return true; } if (!k) return false;')
# Whether an album has no real vinyl is only known after a whole search. One that failed, as right after the Wi-Fi comes back, is tried again.
js = swap(js, 'const searches = new Map();', 'const searches = new Map(), noReal = new Set();')
js = swap(js, 'if (off || !real.length) { showMade(s, alive, real); return lookAhead(); }', 'if (!real.length) noReal.add(s.id); if (off || !real.length) { showMade(s, alive, real); return lookAhead(); }')
js = swap(js, 'else await showMade(s, alive);\n    } catch (e)', 'else { noReal.add(s.id); await showMade(s, alive); }\n    } catch (e)')
js = swap(js, 'if (e.message === "badtoken") tell(note, true); if (!choices[pick]?.url) takeOff(); text(); }', '''if (e.message === "badtoken") tell(note, true);
      else { away = {}; if (e.message !== "busy") soonAgain(away); }
      if (!choices[pick]?.url) { takeOff(); return void showMade(s, alive).catch(() => {}); } text(); }''')
js = swap(js, 'if (!alive()) return;\n      note = {', 'if (!alive()) return; missedFor = e.message;\n      note = {')
js = swap(js, 'song = s; away = null;', 'song = s; away = null; missedFor = "";')
js = swap(js, "Couldn't reach Discogs. Skip back to this song to try again.", "Couldn't reach Discogs. Trying again in a moment.")
js = swap(js, 'getVersion: () => VERSION,', 'networkChanged, tryAgain, waitsFor, getVersion: () => VERSION,')
# A made-up vinyl fills in sooner than on the desktop, also while a real one in better colors is still looked for.
js = swap(js, 'const MEANWHILE = 5000;', 'const MEANWHILE = 2000;')
js = swap(js, 'setTimeout(() => { if (!found && alive() && !choices.length) showMade(s, () => alive() && !found); }, MEANWHILE);', '''setTimeout(() => { if (!found && alive() && !choices.length) showMade(s, () => alive() && !found); }, MEANWHILE);
      // Making one takes a worker a while, so that starts before it is wanted
      setTimeout(async () => { if (found || !alive() || await load("design:" + s.id)) return; const o = (await designsFor(s).catch(() => null))?.[0]; if (o && !o.url && !found && alive()) { const made = o.press(); o.press = () => made; made.catch(() => {}); } }, MEANWHILE - 1500); // and before the last vinyl leaves, as the cover is read on the way''')
js = swap(js, 'if (off) { await Promise.race(', 'if (off) { foundAt = Date.now(); await showMade(s, alive, first); if (!alive()) return; await Promise.race(')
js = swap(js, 'if (first) { choices = first; pick = 0; foundAt = Date.now(); off ? await showMade(s, alive, first) : showChoice(); if (!alive()) return; q.tell(); }', 'if (first) { if (!off) { choices = first; pick = 0; foundAt = Date.now(); showChoice(); } q.tell(); }')
# Android hands over the covers itself, and that doesn't have to work in a worker. There it could fail only after a long wait.
js = swap(js, 'if (!/^(https?|data):/.test(url)) return Promise.resolve(null);', 'if (!/^(https?|data):/.test(url) || url.startsWith(location.origin + "/")) return Promise.resolve(null);')
# With the screen off nothing turns. When it comes on again, the record is where it would be if it had: the time that music played in between counts.
js = swap(js, 'document.addEventListener("visibilitychange", wake);', '''document.addEventListener("visibilitychange", wake);
  const goneSince = () => ({ at: Date.now(), on: S.Player.isPlaying(), spun: 0 }); // not performance.now(): that stands still while the phone sleeps
  let gone = document.hidden ? goneSince() : null;
  const tally = () => { const { at, on, spun } = gone; gone = goneSince(); gone.spun = spun + (on ? Math.max(0, gone.at - at) : 0); };
  S.Player.addEventListener("onplaypause", () => { if (gone) tally(); });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { gone ||= goneSince(); return; }
    if (!gone) return;
    tally(); stopGlide(); ang = (ang + owed + SPIN * gone.spun / 1000) % 360; vel = gone.on ? SPIN : 0; owed = 0; flick = false; gone = null;
    disc.style.transform = `rotate(${ang}deg)`;
  });''')
js = swap(js, 'if (ui.isShown() && !inHand) {', 'if (ui.isShown() && !inHand && !document.hidden) {')
# The vinyls of the last albums stay in memory, so going back to one takes no loading at all.
js = swap(js, 'if (mine === job && c === choices[pick]) { paint(i); onDisc = c; discOf = song.id; text(); } else giveBack(i); }', '''if (mine === job && c === choices[pick]) { const id = song.id; createImageBitmap(i).then(picture => shelve(id, { c, picture }), () => {}); paint(i); onDisc = c; discOf = id; text(); } else giveBack(i); }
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
  }''')
# The last album's cover only goes for a record that is really put on right after: not after another skip, or when a better one was found
js = swap(js, 'await ui.putAway(); if (mine === job && c === choices[pick])', 'await ui.putAway(() => mine === job && c === choices[pick]); if (mine === job && c === choices[pick])')
js = swap(js, 'if (s.id !== song?.id || !force) countPlay(s);', '''const left = song && shelf.get(song.id); if (left?.c === choices[pick] && left) Object.assign(left, { choices, foundAt, whole: !searches.has(song.id) && !away });
    if (force) { shelf.get(s.id)?.picture.close(); shelf.delete(s.id); }
    if (s.id !== song?.id || !force) countPlay(s);''')
# Android may tell the cover a moment after the song. A vinyl can only be designed, and a real one in its colors be found, once it is there.
js = swap(js, 'if (designed?.id === song.id) return designed.designs;', 'if (designed?.id === song.id) return designed.designs;\n    await artOf(song); if (designed?.id === song.id) return designed.designs;')
js = swap(js, 'showNone("Looking for the real record…");\n', 'showNone("Looking for the real record…"); await artOf(s); if (!alive()) return;\n')
js = swap(js, 'let blanks = 0, lastLog = null;', '''async function artOf(s) {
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
  let blanks = 0, lastLog = null;''')
js = swap(js, 'const own = await load("own:" + s.id); if (!alive()) return;\n    pick = 0;', 'await (withoutIcons ||= dropPlaceholders().catch(() => {})); if (!force && await unshelve(s, alive)) return; if (!alive()) return; const own = await load("own:" + s.id); if (!alive()) return;\n    pick = 0;')
# The crates have made the picture of a design already when it is chosen, so it isn't made once more
js = swap(js, 'const make = made => ({ made, px: FULL, press: () => press(cover, made, seed) });', 'const make = made => ({ made, px: FULL, press: () => handed?.of === song.id && handed.made === made ? Promise.resolve(handed.url) : press(cover, made, seed) });')
# Reading a cover's colors and packing its saved copy each took a phone a tenth of a second, in the middle of a song change. A worker does both.
js = swap(js, '  async function designsFor(song) {', '''  let reader = null, reads = 0; const reading = new Map();
  async function aside(img, what) {
    const picture = await createImageBitmap(img);
    if (!reader) {
      reader = new Worker(URL.createObjectURL(new Blob([`const asText=${asText};${readCover};onmessage=async({data:{id,picture,what}})=>{let made=null;try{if(what==="colors")made=readCover(picture);else{const c=new OffscreenCanvas(640,640),x=c.getContext("2d");x.imageSmoothingQuality="high";x.drawImage(picture,0,0,640,640);made=await asText(await c.convertToBlob({type:"image/webp",quality:.85}))}}catch{}picture.close();postMessage({id,made})}`], { type: "text/javascript" })));
      reader.onmessage = ({ data: { id, made } }) => { reading.get(id)?.(made); reading.delete(id); };
      reader.onerror = () => { for (const f of reading.values()) f(null); reading.clear(); reader = null; };
    }
    return new Promise(res => { reading.set(++reads, res); reader.postMessage({ id: reads, picture, what }, [picture]); });
  }
  async function designsFor(song) {''')
js = swap(js, '{ base, inks } = readCover(cover), seed', '{ base, inks } = await aside(cover, "colors") || readCover(cover), seed')
js = swap(js, 'const c = document.createElement("canvas"); c.width = c.height = 640; const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(img, 0, 0, 640, 640); if (own) giveBack(img);\n    try { save("art:" + s.id, c.toDataURL("image/webp", 0.85)); } catch {} giveBack(c);', 'const text = await aside(img, "copy").catch(() => null); if (own) giveBack(img);\n    if (text) save("art:" + s.id, text);')
js = swap(js, 'let designed = null; // of the album that plays', 'let handed = null; // { of, made, url }\n  let designed = null; // of the album that plays')
# The first pictures of the crate are drafts: as large as the finished ones, with the same grooves, flakes and drops, but the colors of a
# swirl or a cloud, which take most of the time, are only worked out for every other pixel in each direction. They come as they are, not
# as text. A smaller one, as on the desktop, would have wider grooves and other flakes, and look wrong enlarged.
js = swap(js, 'press(cover, made, seed, 144)', 'press(cover, made, seed, FULL, true)')
js = swap(js, 'function press(cover, made, seed, size = FULL) {', 'function press(cover, made, seed, size = FULL, draft = false) {')
js = swap(js, 'presser.postMessage({ cover, design, color: +color || 0, seed, size }, [port2]);', 'presser.postMessage({ cover, design, color: +color || 0, seed, size, draft }, [port2]);')
js = swap(js, 'onmessage=async({data:{cover,design,color,seed,size},ports:[to]})=>{try{const c=pressCover(cover,readCover(cover),design,color,seed,size);', 'onmessage=async({data:{cover,design,color,seed,size,draft},ports:[to]})=>{try{const c=pressCover(cover,readCover(cover),design,color,seed,size,draft);if(draft){const p=c.transferToImageBitmap();return to.postMessage(p,[p])}')
js = swap(js, 'function pressCover(cover, look, design, color, seed, size) {', 'function pressCover(cover, look, design, color, seed, size, draft = false) {')
swirl = js[js.index('        // Swirls that are dragged round and outwards by the press\n'):js.index('      }\n      if (paint) {\n')]
js = swap(js, '    const pale = light(base) > 150;\n', '    const pale = light(base) > 150;\n    const swirl = (dx, dy, r) => {\n        let p0, p1, p2;\n' + swirl + '''        return [p0, p1, p2];
    };
    const between = draft && (marbled || paint) && (() => {
      const n = (size >> 1) + 2, map = new Float32Array(3 * n * n), of = marbled ? swirl : paint;
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const dx = (2 * i + 0.5 - R) / R, dy = (2 * j + 0.5 - R) / R, r = Math.hypot(dx, dy); if (r > 0.32 && r < 1.02) map.set(of(dx, dy, r), 3 * (j * n + i)); }
      return (i, j) => { const a = 3 * ((j >> 1) * n + (i >> 1)), b = a + 3 * (i & 1), c = 3 * n * (j & 1); return [0, 1, 2].map(k => (map[a + k] + map[b + k] + map[a + c + k] + map[b + c + k]) / 4); };
    })();
''')
js = swap(js, '      if (marbled) {\n', '      if (marbled && between) [p0, p1, p2] = between(i, j);\n      else if (marbled) {\n')
js = swap(js, 'const [m, n, bright] = paint(dx, dy, r);', 'const [m, n, bright] = between ? between(i, j) : paint(dx, dy, r);')
# Written like this, Chrome's compiler makes glitter and galaxy three times as fast
js = swap(js, 'const f = spark && spark[', 'const f = !spark ? 0 : spark[')
# A phone has more cores than one worker uses, so several vinyls are made up at once
js = swap(js, 'let presser = null, pressing = 0, pressed = 0;', 'const pressers = [], HANDS = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2)); let pressing = 0, pressed = 0;')
js = swap(js, 'presser ||= new Worker(', 'let presser = pressers.reduce((a, b) => (a && a.jobs <= b.jobs ? a : b), null);\n    if (!presser || (presser.jobs && pressers.length < HANDS)) pressers.push(presser = Object.assign(new Worker(')
js = swap(js, '''finally{cover.close();tidy()}}`], { type: "text/javascript" })));''', '''finally{cover.close();tidy()}}`], { type: "text/javascript" }))), { jobs: 0 }));''')
js = swap(js, 'clearTimeout(pressed); pressing++;', 'clearTimeout(pressed); pressing++; presser.jobs++;')
js = swap(js, 'port1.close(); if (!--pressing) pressed = setTimeout(() => { presser.terminate(); presser = null; }, REST);', 'port1.close(); presser.jobs--; if (!--pressing) pressed = setTimeout(() => { for (const p of pressers.splice(0)) p.terminate(); }, REST);')
# The search stops at the black records once it has some in color. Whoever opens the crates can choose those too, so they are looked for then:
# the same search, but it hands over the black pressings instead of checking the ones in color.
js = swap(js, 'async function searchDiscogs(song, alive, art, onFirst) {', 'async function searchDiscogs(song, alive, art, onFirst, onlyBlack) {')
js = swap(js, 'const special = all.filter(r => isColored(r) && official(r)', 'if (onlyBlack) return all.filter(r => !isColored(r) && official(r)).slice(0, 14);\n    const special = all.filter(r => isColored(r) && official(r)')
js = swap(js, '// The other records of an album, once someone wants to see them', '''const noBlack = new Set(); // albums without any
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
  // The other records of an album, once someone wants to see them''')
js = swap(js, 'getRecords: () => (fill(), {', 'findBlack, isSaved: async id => !!(await noted(keptAs(id)))?.n, getRecords: () => (fill(), {')
js = swap(js, 'name: (o.name || (o.dark ? "Black" : "Other pressing")) +', 'name: (o.dark && !/black/i.test(o.name || "") ? ["Black", o.name].filter(Boolean).join(", ") : o.name || "Other pressing") +')
js = swap(js, 'searching: filling > 0 || (!!song && searches.has(song.id)) }),', 'searching: filling > 0 || (!!song && (searches.has(song.id) || blackOf === song.id)), none: !!song && noReal.has(song.id) }),')
# While the phone sleeps no timer runs. A photo from Discogs that became too old meanwhile goes before anything is seen, and is loaded again.
js = swap(js, 'SIX_HOURS = 6 * 3600e3;', 'SIX_HOURS = 6 * 3600e3 - 120e3; // the timer that looks for old ones comes once a minute')
js = swap(js, 'onShown: () => { wake(); update(!song); },', '''onShown: () => { wake(); update(!song); },
    takeOffOld: () => {
      for (const o of choices) if (o.url && age(o) >= SIX_HOURS) expire(o);
      if (!onDisc || age(onDisc) < SIX_HOURS) return false;
      takeOff(); text(); update(true); return true;
    },''')
js = js.replace('@VERSION@', hashlib.sha256(js.encode()).hexdigest()[:7])

files = {'spinyl.js': js.encode()}
for name in ('index.html', 'phone.css', 'spotify.js'): files[name] = open(os.path.join(here, name), 'rb').read()
for name in os.listdir(os.path.join(here, 'fonts')): files['fonts/' + name] = open(os.path.join(here, 'fonts', name), 'rb').read()

if '--check' in sys.argv:
    there = {os.path.relpath(os.path.join(d, n), out).replace(os.sep, '/') for d, _, names in os.walk(out) for n in names}
    wrong = sorted(there ^ files.keys()) + [n for n in files.keys() & there if open(os.path.join(out, n), 'rb').read() != files[n]]
    raise SystemExit('Not up to date, run python3 web/build.py: ' + ', '.join(wrong) if wrong else 0)
shutil.rmtree(out, ignore_errors=True)
for name, data in files.items():
    os.makedirs(os.path.dirname(os.path.join(out, name)), exist_ok=True)
    open(os.path.join(out, name), 'wb').write(data)
print(f'spinyl.js: {len(js) // 1024} KB')
