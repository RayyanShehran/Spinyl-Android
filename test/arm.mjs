// The arm, in a browser: node test/arm.mjs
import { open } from "./page.mjs";
let bad = 0;
const ok = (name, is, more = "") => { if (!is) bad++; console.log(is ? "ok  " : "FAIL", name, is ? "" : more); };
const mode = (o) => o.ui(() => __realVinyl.ui.getMode());
const last = async (o, what) => (await o.sent()).filter((m) => m.what === what).pop();
const finish = async (o, name) => { ok(name + ": no errors", !o.errors.length, o.errors.join("\n")); await o.browser.close(); };

/* The arm moves with the song and under the finger, on every screen that has it */
const armAt = (o) => o.ui(() => { const { p } = __realVinyl.ui.getPose(); return p; });
/* Where the needle is on the screen, and where it would be for another share of the song */
const needle = (o, p) => o.ui((p) => __realVinyl.ui.getNeedle(p), p);
async function drag(o, to, hold) {
  const from = await needle(o), path = Array.from({ length: 12 }, (_, i) => (i + 1) / 12), start = await armAt(o);
  await o.page.mouse.move(from.x, from.y); await o.page.mouse.down();
  for (const u of path) { const n = await needle(o, start + (to - start) * u); await o.page.mouse.move(n.x, n.y); }
  await o.wait(120);
  const seen = await hold?.();
  await o.page.mouse.up();
  return seen;
}
async function arm(name, set, viewport) {
  const o = await open(viewport);
  try { await steps(o, name, set); } catch (e) { ok(name, false, e.message); }
  await finish(o, name);
}
async function steps(o, name, set) {
  await o.play("a", { position: 20000 });
  // Pressing a made-up vinyl can take a busy computer long, so this waits for the one from Discogs
  await o.page.waitForFunction(() => document.querySelector(".discogs") && +document.querySelector(".rec.now").style.opacity === 1);
  await o.wait(1500);
  await set(o);
  await o.wait(1700);
  const near = (a, b, by = 0.03) => Math.abs(a - b) < by, now = () => o.ui(() => Spicetify.Player.getProgress() / Spicetify.Player.getDuration());
  ok(`${name}: the arm is at the song's place`, near(await armAt(o), await now()), `${await armAt(o)} ${await now()}`);
  await o.play("a", { position: 150000 }); await o.wait(1100);
  ok(`${name}: and goes along`, near(await armAt(o), 0.75), await armAt(o));
  await o.play("a", { position: 150000, playing: false }); await o.wait(1600);
  ok(`${name}: paused it waits beside the record`, near(await armAt(o), -0.22), await armAt(o));
  await o.play("a", { position: 100000 }); await o.wait(1100);
  const type = (await mode(o)).type.to, cover = await o.ui(() => localStorage.getItem("real-vinyl:phone-cover"));
  const held = await drag(o, 0.8, async () => ({ arm: await armAt(o), playing: await o.ui(() => Spicetify.Player.isPlaying()) }));
  ok(`${name}: the arm follows the finger`, near(held.arm, 0.8) && !held.playing, JSON.stringify(held));
  ok(`${name}: let go on the record it goes there and plays`, near((await last(o, "seek"))?.value / 200000, 0.8) && (await o.ui(() => Spicetify.Player.isPlaying())), JSON.stringify(await last(o, "seek")));
  // Spotify tells of a pause at the new place before it plays
  await o.play("a", { position: 160000, playing: false });
  const seen = []; for (let i = 0; i < 6; i++) { await o.wait(70); seen.push(await armAt(o)); }
  ok(`${name}: and stays down`, seen.every((p) => near(p, 0.8)), seen.join());
  await o.play("a", { position: 160000 });
  await o.wait(300);
  await drag(o, 0.3);
  ok(`${name}: back works too`, near((await last(o, "seek")).value / 200000, 0.3));
  const seeks = async () => (await o.sent()).filter((m) => m.what === "seek").length, count = await seeks();
  await o.wait(500);
  await drag(o, -0.2);
  ok(`${name}: beside the record it pauses where the song was`, !(await o.ui(() => Spicetify.Player.isPlaying())) && (await seeks()) === count && near(await now(), 0.3), await now());
  await o.play("a", { position: 100000 });
  await o.wait(1200);
  await drag(o, 1.6);
  ok(`${name}: over the label the next song comes`, !!(await last(o, "next")));
  await o.play("a", { position: 100000 }); await o.wait(1200);
  await drag(o, -0.75); await o.wait(500);
  ok(`${name}: pushed away the one before`, !!(await last(o, "back")));
  await o.play("a", { position: 100000 }); await o.wait(1200);
  // From the middle of the arm as well as from the needle, the song before comes with the finger still well on the screen
  const backs = async () => (await o.sent()).filter((m) => m.what === "back").length, size = o.page.viewportSize();
  for (const [where, share] of [["the needle", 1], ["the middle", 0.6]]) for (const playing of [true, false]) {
    await o.play("a", { position: 100000, playing }); await o.wait(1300);
    const n = await o.ui((k) => __realVinyl.ui.getNeedle(undefined, k), share), before = await backs();
    let hand = n;
    await o.page.mouse.move(n.x, n.y); await o.page.mouse.down();
    for (let p = await armAt(o); p > -3; p -= 0.02) {
      const to = await o.ui(([p, k]) => __realVinyl.ui.getNeedle(p, k), [p, share]);
      if (Math.min(to.x, to.y, size.width - to.x, size.height - to.y) < 5) break;
      hand = to; await o.page.mouse.move(to.x, to.y);
      if (/Previous/.test(await o.ui(() => document.querySelector(".time").textContent))) break;
    }
    await o.page.mouse.up(); await o.wait(500);
    ok(`${name}: ${playing ? "" : "paused, "}from ${where} the one before comes on the screen`, (await backs()) === before + 1 && Math.hypot(hand.x - n.x, hand.y - n.y) > 8 && Math.min(hand.x, hand.y, size.width - hand.x, size.height - hand.y) >= 14, JSON.stringify([n, hand]));
  }
  ok(`${name}: a drag changes nothing else`, (await mode(o)).type.to === type && (await o.ui(() => localStorage.getItem("real-vinyl:phone-cover"))) === cover && !(await last(o, "away")));
  await o.play("a", { position: 100000 }); await o.wait(1300);
  const n = await needle(o); await o.page.mouse.click(n.x, n.y); await o.wait(50);
  ok(`${name}: a tap on the arm pauses`, !(await o.ui(() => Spicetify.Player.isPlaying())) && (await mode(o)).type.to === type && (await o.ui(() => localStorage.getItem("real-vinyl:phone-cover"))) === cover);
}
/* The link along the vinyl's edge is never under the arm: wherever it is in the song, beside it or in the hand, on every screen.
 * The arm is measured as thick as it is drawn: its foot, its tube and its head. */
async function link(viewport) {
  const o = await open(viewport), sideways = !!viewport;
  const free = async (name) => {
    const got = await o.ui(() => {
      const text = [...document.querySelectorAll(".around text")].find((e) => +(e.closest(".lyr")?.style.opacity || 1) > 0.5 && e.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
      if (!text) return "no link";
      const m = text.getScreenCTM(), points = [], s = document.querySelector(".rec.now").getBoundingClientRect().width / 372;
      for (let i = 0; i < text.getNumberOfChars(); i++) {
        const a = text.getStartPositionOfChar(i), b = text.getEndPositionOfChar(i), long = Math.hypot(b.x - a.x, b.y - a.y) || 1, up = [(b.y - a.y) / long, -(b.x - a.x) / long];
        for (const e of [a, b]) for (const h of [-2, 8]) points.push(new DOMPoint(e.x + up[0] * h, e.y + up[1] * h).matrixTransform(m));
      }
      const cover = document.querySelector(".cover.now"), c = cover.getBoundingClientRect();
      if (+cover.style.opacity > 0.1 && points.some((p) => p.x > c.left && p.x < c.right && p.y > c.top && p.y < c.bottom)) return "under the cover";
      if (+cover.style.opacity > 0.1) { const off = Math.min(...points.map((p) => Math.hypot(Math.max(c.left - p.x, 0, p.x - c.right), Math.max(c.top - p.y, 0, p.y - c.bottom)))); if (off < 9) return `${off.toFixed(1)} from the cover`; }
      if (points.some((p) => p.x < 4 || p.x > innerWidth - 4)) return "off the screen";
      let gap = Infinity, where = 0;
      for (let p = -0.6; p < 1.2; p += 0.02) for (let along = 0; along <= 1.06; along += 0.02) {
        const n = __realVinyl.ui.getNeedle(p, along), thick = (along < 0.1 ? 24 : along > 0.84 ? 8 : 3) * s;
        for (const q of points) { const d = Math.hypot(n.x - q.x, n.y - q.y) - thick; if (d < gap) gap = d, where = p; }
      }
      return gap >= 1.5 ? "" : `${gap.toFixed(1)} at ${where.toFixed(2)}`;
    });
    ok(`${name}: the arm stays off the link`, !got, got);
  };
  const names = { one: { title: "Harbour Lights", id: "l1" }, two: { title: "What Ever Happened to Harbour Lights", id: "l2" } };
  await o.play("a", names.one);
  await o.page.waitForFunction(() => document.querySelector(".discogs") && +document.querySelector(".rec.now").style.opacity === 1);
  await o.wait(1500);
  if (!sideways) {
    await o.page.click(".controls .words"); await o.wait(1500); await free("lyrics");
    await o.ui(() => Phone.tilt(1)); await o.wait(1200); await free("lyrics on their side, big vinyl");
    await o.tap(); await o.wait(1200); await free("lyrics on their side, whole vinyl");
    await o.ui(() => Phone.back()); await o.wait(1300);
  }
  if (!sideways) for (const view of ["big", "middle", "cover"]) {
    for (const lines of ["one", "two"]) { await o.play("a", names[lines]); await o.wait(1300); await free(`${view}, a name in ${lines}`); }
    await o.tap(); await o.wait(1300);
  }
  await o.ui(() => { Phone.setPhone({ lock: true }); Phone.setMode("lock", true); });
  for (const [lines, sizes] of [["2", [0.5, 1, 1.4]], ["1", [0.5, 1.15]]]) for (const z of sizes) for (let i = 0; i < 3; i++) {
    await o.ui(([z, lines]) => { localStorage.setItem("real-vinyl:phone-clock-size", z); localStorage.setItem("real-vinyl:phone-clock-lines", lines); }, [z, lines]);
    await o.tap(); await o.wait(1200);
    await free(`${sideways ? "sideways" : "lock screen"} ${(await mode(o)).type.to + 1}, clock ${z} in ${lines}`);
  }
  await finish(o, "link");
}
const locked = (i) => async (o) => { await o.ui(() => { Phone.setPhone({ lock: true }); Phone.setMode("lock", true); }); await o.wait(1200); for (let n = 0; n < i; n++) await o.tap(), await o.wait(1200); };
const tap = (o) => o.tap();
const arms = [
  ["arm, vinyl", () => {}], ["arm, middle", (o) => tap(o)], ["arm, cover", async (o) => { await tap(o); await o.wait(1200); await tap(o); }], ["arm, lyrics", (o) => o.page.click(".controls .words")], ["arm, lyrics on their side", async (o) => { await o.page.click(".controls .words"); await o.wait(1200); await o.ui(() => Phone.tilt(1)); }],
  ...[0, 1, 2].map((i) => [`arm, lock screen ${i + 1}`, locked(i)]), ...[0, 1, 2].map((i) => [`arm, sideways ${i + 1}`, locked(i), { width: 780, height: 360 }]),
];

const some = arms.filter(([name]) => name.includes(process.argv[2] || ""));
if ("link".includes(process.argv[2] || "")) await link(), await link({ width: 780, height: 360 });
const few = async () => { while (some.length) { const a = some.shift(); await arm(...a); } };
await Promise.all([few(), few(), few()]);
process.exitCode = bad ? 1 : 0;
