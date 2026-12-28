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
ui = ui[:ui.index(marks)] + read(here, 'phone.js')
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
    if (maySearch()) return void setTimeout(comeBack, 1000);
    for (const [id, q] of searches) if (!q.got.length) { q.stop = true; searches.delete(id); if (id === song?.id && !choices.some(o => !o.made)) update(true); }
  }
  let blanks = 0, lastLog = null;''')
js = swap(js, 'if (kept && (!kept.old || !navigator.onLine ||', 'if (kept && (!kept.old || !maySearch() ||')
js = swap(js, 'if (kept.old && navigator.onLine) setTimeout(() => { if (alive()) lookUp(s); }, 10e3);', 'if (kept.old && maySearch()) setTimeout(() => { if (alive() && maySearch()) lookUp(s); }, 10e3);')
js = swap(js, 'if (!navigator.onLine || LEFT_OUT.includes("photos")) { away = {};', 'if (!maySearch() || LEFT_OUT.includes("photos")) { away = {};')
js = swap(js, 'if (!o || !navigator.onLine || o.loading) return;', 'if (!o || !navigator.onLine || o.loading || (!o.from && !maySearch())) return;')
js = swap(js, 'if (!k || k.old) { if (searches.size) return true; lookUp(s); return true; }', 'if ((!k || k.old) && maySearch()) { if (searches.size) return true; lookUp(s); return true; } if (!k) return false;')
js = swap(js, 'c?.made && away ? "The photo of', 'c?.made && away && !away.from && navigator.onLine && !maySearch() ? "The vinyls of new albums load on Wi-Fi. Until then this made-up one fills in." : c?.made && away ? "The photo of')
js = swap(js, 'getVersion: () => VERSION,', 'networkChanged, getVersion: () => VERSION,')
# A made-up vinyl fills in sooner than on the desktop, also while a real one in better colors is still looked for.
js = swap(js, 'const MEANWHILE = 5000;', 'const MEANWHILE = 2000;')
js = swap(js, 'setTimeout(() => { if (!found && alive() && !choices.length) showMade(s, () => alive() && !found); }, MEANWHILE);', '''setTimeout(() => { if (!found && alive() && !choices.length) showMade(s, () => alive() && !found); }, MEANWHILE);
      // Making one takes a worker a while, so that starts before it is wanted
      setTimeout(async () => { if (found || !alive() || await load("design:" + s.id)) return; const o = (await designsFor(s).catch(() => null))?.[0]; if (o && !o.url && !found && alive()) { const made = o.press(); o.press = () => made; made.catch(() => {}); } }, MEANWHILE - 1000);''')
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
