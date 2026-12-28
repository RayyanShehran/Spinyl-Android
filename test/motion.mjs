// Watches every frame of every movement: no jumps, no hard cuts, never two covers or two vinyls. node test/motion.mjs
import { open } from "./page.mjs";
let bad = 0;
const say = (name, wrong) => { if (wrong.length) bad++; console.log(wrong.length ? "FAIL" : "ok  ", name, wrong.slice(0, 5).join("; ")); };
// How far each part goes in a frame, against the fastest it may go in a movement of 0.7 s across the whole screen
const watch = (ms, sliding) => new Promise((done) => {
  // Two of a kind can take turns, as when the last song's vinyl takes over from the one that plays, if nobody can see it
  const parts = Object.entries({ vinyl: ".rec", cover: ".cover", clock: ".face", song: ".lock .song", player: ".player", name: ".name", bar: ".line .bar i" })
    .flatMap(([kind, s]) => [...document.querySelectorAll(s)].map((el, i) => ({ kind, name: `${kind} ${i + 1}`, el })));
  const wrong = [], start = performance.now();
  let before = start, drawn = start, frames = 0, was;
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
      const [there, here] = one.o < w.o ? [w, is] : [one, was];
      if (!taken(there, here)) wrong.push(`${name} cuts from ${w.o.toFixed(2)} to ${one.o.toFixed(2)} at ${Math.round(now - start)}`);
    });
    was = is;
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
  const o = await open(viewport), tap = () => o.page.mouse.click(viewport.width * 0.5, viewport.height * 0.12);
  await o.play("a");
  await o.ui(() => { Phone.setPhone({ lock: true, dark: true }); Phone.setMode("lock", true); });
  await o.page.waitForFunction(() => +document.querySelector(".rec.now").style.opacity > 0.99);
  await o.wait(1500);
  for (const i of [1, 2, 3, 4]) await during(o, `${name}: type ${i} to ${(i % 4) + 1}`, tap);
  await during(o, `${name}: three quick taps`, async () => { await tap(); await o.wait(150); await tap(); await o.wait(150); await tap(); }, 3600);
  await during(o, `${name}: Back`, () => o.ui(() => Phone.back()));
  await during(o, `${name}: next song, same album`, () => o.play("a2", { position: 0 }));
  await o.wait(2500);
  for (const [i, song] of [[2, "b"], [1, "a"]]) {
    for (let n = 0; n < 5 && (await o.ui(() => __realVinyl.ui.getMode().type.to)) !== i; n++) await tap(), await o.wait(1100);
    await during(o, `${name}: another album on type ${i + 1}`, () => o.play(song, { position: 0 }), 3500, true);
  }
  await o.browser.close();
  if (o.errors.length) say(`${name}: errors`, o.errors);
}
async function app() {
  const o = await open();
  await o.play("a");
  await o.page.waitForFunction(() => +document.querySelector(".rec.now").style.opacity > 0.99);
  await o.wait(1500);
  await during(o, "app: the cover comes", () => o.page.click(".vinyl"));
  await during(o, "app: the cover goes", () => o.page.click(".vinyl"));
  const swipe = async () => { await o.page.mouse.move(270, 240); await o.page.mouse.down(); await o.page.mouse.move(130, 240, { steps: 14 }); await o.page.mouse.up(); };
  await o.page.click(".choose"); await o.wait(3500); await o.ui(() => Phone.back()); await o.wait(1200); // so all vinyls are there
  await during(o, "app: choosing opens", () => o.page.click(".choose"), 1300, true);
  await during(o, "app: one swipe", swipe, 1300, true);
  await during(o, "app: that one is used", () => o.page.mouse.click(180, 240), 2500, true);
  await o.page.click(".choose"); await o.wait(1500); await swipe(); await o.wait(800);
  await during(o, "app: choosing closes without a change", () => o.ui(() => Phone.back()), 1500, true);
  await during(o, "app: the settings open", () => o.page.click(".gear"));
  await during(o, "app: the settings close", () => o.ui(() => Phone.back()));
  await during(o, "app: the lyrics open", () => o.page.click(".controls .words"));
  await during(o, "app: the lyrics close", () => o.ui(() => Phone.back()));
  await during(o, "app: another album", () => o.play("b", { position: 0 }), 3500, true);
  await during(o, "app: back to the first album", () => o.play("a", { position: 0 }), 3500, true);
  await during(o, "app: two skips at once", async () => { await o.play("b", { position: 0 }); await o.wait(300); await o.play("a", { position: 0 }); await o.wait(1200); await o.play("b", { position: 0 }); await o.wait(1300); await o.play("a", { position: 0 }); }, 7000, true);
  await o.page.click(".vinyl");
  await o.wait(1500);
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
  await o.ui(() => { Phone.setPhone({ lock: true, dark: true }); screen_(false); Phone.setMode("lock", true); slept += 20000; });
  await o.wait(400);
  seen = await o.ui(() => turnOn());
  check("from the app to the lock screen", was, seen, (now) => (now - was.at) / 1000, true);
  await o.browser.close();
  if (o.errors.length) say("away: errors", o.errors);
}
const parts = { away, upright: () => lock({ width: 360, height: 780 }, "upright"), sideways: () => lock({ width: 780, height: 360 }, "sideways"), app };
await Promise.all((process.argv.length > 2 ? process.argv.slice(2) : Object.keys(parts)).map((name) => parts[name]())); // node test/motion.mjs app: only that
process.exitCode = bad ? 1 : 0;
