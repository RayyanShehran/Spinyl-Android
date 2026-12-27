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
