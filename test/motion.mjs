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
const parts = { upright: () => lock({ width: 360, height: 780 }, "upright"), sideways: () => lock({ width: 780, height: 360 }, "sideways"), app };
await Promise.all((process.argv.length > 2 ? process.argv.slice(2) : Object.keys(parts)).map((name) => parts[name]())); // node test/motion.mjs app: only that
process.exitCode = bad ? 1 : 0;
