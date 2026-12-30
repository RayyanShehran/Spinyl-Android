// Watches every frame of every movement: no jumps, no hard cuts, never two covers or two vinyls. node test/motion.mjs
import { open } from "./page.mjs";
let bad = 0;
const say = (name, wrong) => { if (wrong.length) bad++; console.log(wrong.length ? "FAIL" : "ok  ", name, wrong.slice(0, 5).join("; ")); };
// How far each part goes in a frame, against the fastest it may go in a movement of 0.7 s across the whole screen
const watch = (ms, sliding) => new Promise((done) => {
  // Two of a kind can take turns, as when the last song's vinyl takes over from the one that plays, if nobody can see it
  const parts = Object.entries({ vinyl: ".rec", cover: ".cover", clock: ".face", song: ".lock .song", name: ".name", bar: ".line .bar i" })
    .flatMap(([kind, s]) => [...document.querySelectorAll(s)].map((el, i) => ({ kind, name: `${kind} ${i + 1}`, el })));
  const wrong = [], start = performance.now();
  let before = start, drawn = start, frames = 0, was, crates = false;
  // Once everything of this frame has been drawn
  const look = (frame) => setTimeout(() => {
    // Either clock can fall behind when a frame was slow
    const now = performance.now(), time = Math.max(8, now - before, frame - drawn); before = now; drawn = frame; frames++;
    const seen = (el) => { let o = 1; for (let e = el; e && e.id !== "ph"; e = e.parentElement) { const s = getComputedStyle(e); if (s.visibility === "hidden" || s.display === "none") return 0; o *= +s.opacity; } return o; };
    const on = (s) => [...document.querySelectorAll(s)].filter((e) => { const r = e.getBoundingClientRect(); return seen(e) > 0.02 && r.right > 4 && r.left < innerWidth - 4 && r.bottom > 4 && r.top < innerHeight - 4; }).length;
    if (!sliding && on(".rec") > 1) wrong.push(`${on(".rec")} vinyls at ${Math.round(now - start)}`);
    if (!sliding && on(".cover") > 1) wrong.push(`${on(".cover")} covers at ${Math.round(now - start)}`);
    const is = parts.map(({ el }) => {
      const r = el.getBoundingClientRect();
      return { o: seen(el), q: [r.x + r.width / 2, r.y + r.height / 2, r.width], inside: r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight };
    });
    const most = 2 + (1.875 * 1000 / 700) * time * 1.15, off = (a, b) => Math.max(...a.q.map((v, i) => Math.abs(v - b.q[i])));
    if (was) is.forEach((one, i) => {
      const w = was[i], { kind, name } = parts[i];
      if (!one.inside && !w.inside) return;
      const taken = (there, here) => here.some((x, j) => j !== i && parts[j].kind === kind && Math.abs(x.o - there.o) < 0.15 && off(x, there) <= most);
      if (w.o > 0.05 && one.o > 0.05 && off(one, w) > most && !((!w.inside || taken(w, is)) && (!one.inside || taken(one, was)))) wrong.push(`${name} jumps ${Math.round(off(one, w))} px in ${Math.round(time)} ms at ${Math.round(now - start)}`);
      if (Math.abs(one.o - w.o) <= 0.1 + time * 0.012 || !(one.o > w.o ? one : w).inside) return;
      // A chosen vinyl was on the crates' canvas until now, which has no parts to compare
      if (crates && kind === "vinyl" && w.o === 0) return;
      const [there, here] = one.o < w.o ? [w, is] : [one, was];
      if (!taken(there, here)) wrong.push(`${name} cuts from ${w.o.toFixed(2)} to ${one.o.toFixed(2)} at ${Math.round(now - start)}`);
    });
    was = is; crates = sliding && on(".deck") > 0;
    if (now - start < ms) requestAnimationFrame(look); else done({ wrong, frames });
  });
  requestAnimationFrame(look);
});
const during = async (o, name, act, ms = 1300, sliding = false) => {
  const seen = o.ui(`(${watch})(${ms},${sliding})`);
  await o.wait(60);
  await act();
  const { wrong, frames } = await seen;
  say(`${name} (${frames} frames)`, wrong);
};
async function lock(viewport, name) {
  const o = await open(viewport), tap = o.tap;
  await o.play("a");
  await o.ui(() => { Phone.setPhone({ lock: true }); Phone.setMode("lock", true); });
  await o.page.waitForFunction(() => +document.querySelector(".rec.now").style.opacity > 0.99);
  await o.wait(1500);
  for (const i of [1, 2, 3]) {
    // Neither the cover nor the vinyl passes over a text that can be read
    await o.ui(() => {
      const over = (window.over = new Set()), round = document.querySelector(".rec.now"), box = (e) => e.getBoundingClientRect(), on = (e) => { let o = 1; for (let x = e; x && x.id !== "ph"; x = x.parentElement) o *= getComputedStyle(x).visibility === "hidden" ? 0 : +getComputedStyle(x).opacity; return o; };
      (function look() {
        const c = document.querySelector(".cover.now"), k = box(c), v = box(round), [x, y, r] = [v.x + v.width / 2, v.y + v.height / 2, v.width / 2];
        for (const e of document.querySelectorAll(".lock .face, .lock .day, .lock .song .title > span, .lock .name .title > span")) {
          if (on(e) < 0.25) continue;
          const t = document.createRange(); t.selectNodeContents(e);
          const b = e.matches("svg") ? box(e) : t.getBoundingClientRect(), near = (m, a, z) => Math.max(a, Math.min(z, m));
          if (on(c) > 0.1 && k.left < b.right - 3 && k.right > b.left + 3 && k.top < b.bottom - 3 && k.bottom > b.top + 3) over.add("cover over " + (e.className.baseVal || e.className || e.textContent));
          if (Math.hypot(near(x, b.left, b.right) - x, near(y, b.top, b.bottom) - y) < r - 6) over.add("vinyl over " + (e.className.baseVal || e.className || e.textContent));
        }
        if (window.over === over) requestAnimationFrame(look);
      })();
    });
    await during(o, `${name}: type ${i} to ${(i % 3) + 1}`, tap);
    say(`${name}: nothing passes over a text`, await o.ui(() => { const all = [...over]; over = null; return all; }));
  }
  await during(o, `${name}: three quick taps`, async () => { await tap(); await o.wait(150); await tap(); await o.wait(150); await tap(); }, 3600);
  await during(o, `${name}: next song, same album`, () => o.play("a2", { position: 0 }));
  await o.wait(2500);
  for (const [i, song] of [[2, "b"], [1, "a"]]) {
    for (let n = 0; n < 5 && (await o.ui(() => __realVinyl.ui.getMode().type.to)) !== i; n++) await tap(), await o.wait(1100);
    await during(o, `${name}: another album on type ${i + 1}`, () => o.play(song, { position: 0 }), 3500, true);
  }
  // As Spotify tells it: the last song starts over and stops, then nothing plays, then come the name, the cover, and that it plays
  const pieces = async (from, to) => {
    for (const [song, more, ms] of [[from, { position: 0 }, 60], [from, { position: 0, playing: false }, 50], [null, {}, 40], [to, { position: 90000, age: 60000, art: "", playing: false }, 200], [to, { position: 0, playing: false }, 90], [to, { position: 90 }, 0]]) await o.play(song, more), await o.wait(ms);
  };
  // Which way the last vinyl leaves, how often one does, and what was said meanwhile
  const follow = () => o.ui(() => {
    const seen = (window.seen = { ways: [], titles: [], arm: 0, armed: 1, bare: 0, bars: [] }), at = (s) => { const e = document.querySelector(s), r = e.getBoundingClientRect(); return getComputedStyle(e).visibility === "visible" ? r.x + r.width / 2 : null; };
    let was = null;
    const look = () => {
      const x = at(".rec:not(.now)"), title = document.querySelector(".lock .title").lastElementChild.textContent;
      if (x !== null && was !== null && Math.abs(x - was) > 0.5 && Math.abs(x - was) < 200) { const way = x < was ? "left" : "right"; if (seen.ways.at(-1) !== way) seen.ways.push(way); }
      if (seen.titles.at(-1) !== title) seen.titles.push(title);
      seen.armed = Math.min(seen.armed, +document.querySelector(".arm").style.opacity);
      if (+document.querySelector(".rec.now").style.opacity < 0.99) seen.bare++; // its cover alone
      const bar = document.querySelector(".lock .bar i").style.width;
      if (seen.titles.length < 2) seen.bars.push(bar);
      seen.arm = Math.max(seen.arm, __realVinyl.ui.getPose().p);
      was = x;
      if (window.seen === seen) requestAnimationFrame(look);
    };
    look();
  });
  // Its icon turns it into the app, without a jump and with the vinyl still turning. Sideways the phone turns the screen first.
  if (name === "upright") for (let i = 0; i < 3; i++) {
    const type = (await o.ui(() => __realVinyl.ui.getMode().type.to)) + 1;
    await during(o, `${name}: type ${type} turns into the app`, () => o.ui(() => Phone.setMode("app", false, true)), 1500);
    say(`${name}: and the lock screen is gone`, await o.ui(() => (document.querySelector("#ph").className.includes("opening") || document.querySelector(".lock").checkVisibility() || getComputedStyle(document.querySelector(".app")).opacity !== "1" ? ["not yet"] : [])));
    await o.ui(() => Phone.setMode("lock", true)); await o.wait(300);
    say(`${name}: and is whole when it comes back`, await o.ui(() => (getComputedStyle(document.querySelector(".lock")).opacity !== "1" ? ["faded"] : [])));
    await tap(); await o.wait(1200);
  }
  await o.play("a", { position: 60000 }); await o.wait(1500);
  await o.play("b", { position: 60000 }); await o.wait(4000);
  for (let i = 0; i < 3; i++) {
    for (const [what, from, to, way] of [["next", "b", "a", "left"], ["back", "a", "b", "right"]]) {
      await follow();
      await during(o, `${name}: ${what} in pieces on type ${(await o.ui(() => __realVinyl.ui.getMode().type.to)) + 1}`, async () => { await o.ui((w) => Spicetify.Player[w](), what); await pieces(from, to); }, 3500, true);
      const seen = await o.ui(() => seen);
      say(`${name}: ${what} is one movement to the ${way}`, seen.ways.join() === way && seen.titles.length === 2 && seen.arm < 0.32 && seen.armed === 1 && !seen.bare ? [] : [JSON.stringify(seen)]);
      await o.wait(1000);
    }
    await tap(); await o.wait(1200);
  }
  // The arm pushed over the label. The line stays full until the next song's name comes, and doesn't start over beside the old one.
  await o.play("a", { position: 60000 }); await o.wait(3500);
  await follow();
  const hold = (p) => o.ui((p) => { const n = __realVinyl.ui.getNeedle(p, 0.8); return [n.x, n.y]; }, p);
  await o.page.mouse.move(...(await hold())); await o.page.mouse.down();
  for (let p = 0.3; p <= 1.5; p += 0.08) await o.page.mouse.move(...(await hold(p)));
  const full = await o.ui(() => (seen.bars.length = 0, document.querySelector(".lock .bar i").style.width));
  await o.page.mouse.up();
  await o.wait(300);
  await pieces("a", "b");
  await o.wait(2500);
  const bars = await o.ui(() => seen);
  say(`${name}: the line waits for the name`, full === "100%" && bars.bars.every((b) => b === full) && bars.titles.length === 2 && bars.armed === 1 && !bars.bare ? [] : [full, JSON.stringify(bars)]);
  await follow();
  await during(o, `${name}: four quick skips in pieces`, async () => { for (const [from, to] of [["b", "a"], ["a", "b"], ["b", "a2"], ["a2", "b"], ["b", "a"]]) await pieces(from, to); }, 9000, true);
  const { ways, titles } = await o.ui(() => seen);
  say(`${name}: they end with the last song`, titles.at(-1) === "Harbour Lights" && (await o.ui(() => +document.querySelector(".rec.now").style.opacity)) === 1 ? [] : [JSON.stringify({ ways, titles })]);
  await o.browser.close();
  if (o.errors.length) say(`${name}: errors`, o.errors);
}
async function app() {
  const o = await open();
  await o.play("a");
  await o.page.waitForFunction(() => +document.querySelector(".rec.now").style.opacity > 0.99);
  await o.wait(1500);
  await during(o, "app: the vinyl goes to the middle", () => o.tap());
  await during(o, "app: the cover comes", () => o.tap());
  await during(o, "app: the cover goes", () => o.tap());
  const swipe = async () => { await o.page.mouse.move(270, 420); await o.page.mouse.down(); await o.page.mouse.move(130, 420, { steps: 14 }); await o.page.mouse.up(); };
  await o.page.click(".choose"); await o.wait(3500); await o.ui(() => Phone.back()); await o.wait(1200); // so all vinyls are there
  await during(o, "app: choosing opens", () => o.page.click(".choose"), 1300, true);
  await during(o, "app: one swipe", swipe, 1300, true);
  await during(o, "app: that one is used", () => o.page.mouse.click(180, 420), 2500, true);
  await o.page.click(".choose"); await o.wait(1500); await swipe(); await o.wait(800);
  await during(o, "app: choosing closes without a change", () => o.ui(() => Phone.back()), 1500, true);
  await during(o, "app: the settings open", () => o.page.click(".gear"));
  await during(o, "app: the settings close", () => o.ui(() => Phone.back()));
  await during(o, "app: the lyrics open", () => o.page.click(".controls .words"));
  await during(o, "app: the lyrics turn with the phone", () => o.ui(() => Phone.tilt(1)));
  await during(o, "app: and back upright", () => o.ui(() => Phone.tilt(0)));
  await during(o, "app: the lyrics close", () => o.ui(() => Phone.back()));
  await during(o, "app: another album", () => o.play("b", { position: 0 }), 3500, true);
  await during(o, "app: back to the first album", () => o.play("a", { position: 0 }), 3500, true);
  await during(o, "app: two skips at once", async () => { await o.play("b", { position: 0 }); await o.wait(300); await o.play("a", { position: 0 }); await o.wait(1200); await o.play("b", { position: 0 }); await o.wait(1300); await o.play("a", { position: 0 }); }, 7000, true);
  await o.tap(); await o.wait(1000); await o.tap();
  await o.wait(1500);
  // Sideways there is more room, so the cover has to go further to be out of sight before it is taken away
  await o.ui(() => { window.cut = []; let was = 0; (function look() { const e = document.querySelector(".cover.now"), b = e.getBoundingClientRect(), on = +e.style.opacity > 0.5; if (on !== !!was && b.right > 0 && b.left < innerWidth && b.bottom > 0 && b.top < innerHeight && was !== 0) cut.push([b.left, b.top, b.right, b.bottom].map(Math.round).join(" ")); was = on; requestAnimationFrame(look); })(); });
  await during(o, "app: the lyrics open over the cover", () => o.page.click(".controls .words"));
  await o.ui(() => Phone.tilt(1)); await o.wait(1200);
  await during(o, "app: a tap on the vinyl beside the lyrics", () => o.tap());
  await during(o, "app: the lyrics close over the cover", () => o.ui(() => Phone.back()));
  say("app: the cover is out of sight before it goes", await o.ui(() => cut));
  await during(o, "app: another album with the cover on", () => o.play("b", { position: 0 }), 3500, true);
  await o.browser.close();
  if (o.errors.length) say("app: errors", o.errors);
}
// The screen goes off and on again. It has to look as if everything had gone on, from the first frame.
async function away() {
  const o = await open();
  await o.play("a", { position: 20000 });
  await o.page.waitForFunction(() => +document.querySelector(".rec.now").style.opacity > 0.99);
  await o.wait(1500);
  await o.ui(() => {
    let off = false;
    const real = Date.now.bind(Date), frames = requestAnimationFrame.bind(window), held = [];
    window.slept = 0;
    Date.now = () => real() + slept; // as after a deep sleep, which only the time of day knows of
    Object.defineProperty(document, "hidden", { get: () => off });
    window.requestAnimationFrame = (f) => (off ? held.push(f) : frames(f)); // no frames while it is off
    window.screen_ = (on) => { off = !on; document.dispatchEvent(new Event("visibilitychange")); if (on) held.splice(0).forEach((f) => frames(f)); };
    window.angle = () => { const m = new DOMMatrix(getComputedStyle(document.querySelector(".rv-disc")).transform); return (Math.atan2(m.b, m.a) * 180) / Math.PI; };
    window.needle = () => __realVinyl.ui.getPose().angle;
    // How far the needle is from where it has to be in the song, in pixels
    window.astray = (at, song) => { const [is, to] = [__realVinyl.ui.getNeedle(), __realVinyl.ui.getNeedle(at / song)]; return Math.hypot(is.x - to.x, is.y - to.y); };
    // Once the first frame is drawn, and then every frame of a second
    window.turnOn = () => new Promise((done) => {
      const seen = [];
      screen_(true);
      const look = () => setTimeout(() => { seen.push([Date.now(), angle(), needle(), document.querySelector(".rec.now").getBoundingClientRect().x, astray(Spicetify.Player.isPlaying() ? Spicetify.Player.getProgress() : -1, Spicetify.Player.getDuration()), Spicetify.Player.getProgress()]); seen.length < 40 ? frames(look) : done(seen); });
      frames(look);
    });
  });
  const turned = (a, b) => ((((b - a) % 360) + 540) % 360) - 180;
  const pictures = () => o.ui(() => ({ still: angle(), at: Date.now() }));
  // played: seconds of music while the screen was off
  const check = (name, was, seen, played, moves, at) => {
    const wrong = [], [first] = seen;
    const miss = turned(was.still + 80 * played(first[0]), first[1]);
    if (Math.abs(miss) > 12) wrong.push(`${Math.round(miss)} degrees off in the first frame`);
    if (moves && first[4] > 1) wrong.push(`the needle is ${first[4].toFixed(1)} px off in the first frame`);
    if (at !== undefined && Math.abs(first[5] - at(first[0])) > 100) wrong.push(`the song is ${Math.round(first[5] - at(first[0]))} ms off`);
    seen.slice(1).forEach((f, i) => { const [w, t] = [seen[i], (f[0] - seen[i][0]) / 1000], miss = turned(w[1] + (moves ? 80 * t : 0), f[1]); if (Math.abs(miss) > 6 + 80 * 0.04) wrong.push(`jumps ${Math.round(miss)} degrees in frame ${i + 1}`); if (Math.abs(f[2] - w[2]) > 0.3) wrong.push(`the arm goes ${(f[2] - w[2]).toFixed(2)} in frame ${i + 1}`); if (Math.abs(f[3] - w[3]) > 1) wrong.push(`the vinyl slides in frame ${i + 1}`); });
    say(`away: ${name}`, wrong);
  };
  let was = await pictures();
  const place = await o.ui(() => { screen_(false); return [Date.now(), Spicetify.Player.getProgress()]; });
  await o.wait(700);
  await o.ui(() => { slept += 61234; });
  let seen = await o.ui(() => turnOn());
  check("a minute with music", was, seen, (now) => (now - was.at) / 1000, true, (now) => place[1] + now - place[0]);

  was = await pictures();
  await o.ui(() => { screen_(false); slept += 10000; });
  const stop = await o.ui(() => { Phone.setState({ title: "Harbour Lights", artist: "The Demo Band, Guest", album: "Red Album", id: "spotify:track:a1", art: "https://appassets.androidplatform.net/cover/1.jpg", duration: 200000, playing: false, position: 95000, speed: 1 }); return Date.now(); });
  await o.wait(300);
  await o.ui(() => { slept += 300000; });
  seen = await o.ui(() => turnOn());
  check("paused after ten seconds", was, seen, () => (stop - was.at) / 1000, false);

  await o.play("a", { position: 95000 });
  await o.wait(2500);
  was = await pictures();
  await o.ui(() => { screen_(false); slept += 5000; });
  await o.play("b", { position: 1000 });
  await o.wait(2500);
  await o.ui(() => { slept += 40000; });
  seen = await o.ui(() => turnOn());
  check("another album meanwhile", was, seen, (now) => (now - was.at) / 1000, true);

  was = await pictures();
  await o.ui(() => { Phone.setPhone({ lock: true }); screen_(false); Phone.setMode("lock", true); slept += 20000; });
  await o.wait(400);
  seen = await o.ui(() => turnOn());
  check("from the app to the lock screen", was, seen, (now) => (now - was.at) / 1000, true);
  await o.browser.close();
  if (o.errors.length) say("away: errors", o.errors);
}
// Skipped while the vinyl still comes out from under its cover: it goes on with that on its way out. And nothing slow is done meanwhile.
async function halfway() {
  const o = await open(undefined, { delay: 1500 }); // so its vinyl comes after its cover
  await o.play("a"); await o.page.waitForFunction(() => +document.querySelector(".rec.now").style.opacity > 0.99); await o.wait(1500);
  await o.ui(() => { window.slow = []; for (const [of, name] of [[HTMLCanvasElement.prototype, "toDataURL"], [window, "readCover"]]) { const was = of[name]; if (was) of[name] = function (...a) { slow.push(name); return was.apply(this, a); }; } });
  await o.play("b", { position: 0 });
  await o.page.waitForFunction(() => { const v = +document.querySelector(".rec.now").style.opacity; return v > 0.01 && v < 0.4; }, undefined, { polling: "raf" });
  // How far out it was in the last frame before it left
  await o.ui(() => { let v = 1; window.out = null; (function look() { const last = document.querySelector(".cover.last"), r = last.getBoundingClientRect(); if (out === null && +last.style.opacity > 0.01 && r.right > 0) out = v; v = +document.querySelector(".rec.now").style.opacity; requestAnimationFrame(look); })(); });
  const seen = o.ui(`(${watch})(2500,true)`);
  await o.play("a", { position: 0 });
  say("halfway: the vinyl goes on with its movement", (await seen).wrong);
  const out = await o.ui(() => out);
  say("halfway: it was still on its way", out > 0 && out < 0.98 ? [] : [String(out)]);
  say("halfway: the cover isn't packed on the page", await o.ui(() => slow));
  await o.browser.close();
  if (o.errors.length) say("halfway: errors", o.errors);
}
const parts = { away, halfway, upright: () => lock({ width: 360, height: 780 }, "upright"), sideways: () => lock({ width: 780, height: 360 }, "sideways"), app };
await Promise.all((process.argv.length > 2 ? process.argv.slice(2) : Object.keys(parts)).map((name) => parts[name]())); // node test/motion.mjs app: only that
process.exitCode = bad ? 1 : 0;
