// What the app does, in a browser: node test/app.mjs
import { open, file, SONGS } from "./page.mjs";
let bad = 0;
const ok = (name, is, more = "") => { if (!is) bad++; console.log(is ? "ok  " : "FAIL", name, is ? "" : more); };
const mode = (o) => o.ui(() => __realVinyl.ui.getMode());
const last = async (o, what) => (await o.sent()).filter((m) => m.what === what).pop();
// What is only drawn ahead, at almost no opacity, isn't seen
const visible = (o, s) => o.ui((s) => [...document.querySelectorAll(s)].some((e) => { let op = 1; for (let x = e; x; x = x.parentElement) op *= +getComputedStyle(x).opacity; return op > 0.02 && e.checkVisibility({ visibilityProperty: true }); }), s);
// The computer may be slow, so what has to come at some time is waited for
const comes = async (o, s) => { for (let i = 0; i < 60; i++) { if (await visible(o, s)) return true; await o.wait(250); } return false; };
const has = async (o, s, words) => { for (let i = 0; i < 40; i++) { if (words.test(await o.page.textContent(s))) return true; await o.wait(250); } return false; };
const shot = (o, name) => process.env.SHOTS && o.page.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
const finish = async (o, name) => { const errors = o.errors.filter((e) => !o.expects?.test(e)); ok(name + ": no errors", !errors.length, errors.join("\n")); await o.browser.close(); };

async function start() {
  const o = await open(undefined, { started: false, token: false });
  await o.ui(() => Phone.setPhone({ listener: false, overlay: false, lock: false }));
  await o.wait(400);
  ok("first start shows the steps", await visible(o, ".setup"));
  ok("it can't start without notification access", await o.page.isDisabled(".done"));
  await shot(o, "first-start");
  await o.page.click("[data-step=listener] button");
  ok("the first step opens Android's settings", !!(await last(o, "listener")));
  await o.page.click(".blocked");
  ok("greyed out opens the app's own page", !!(await last(o, "appInfo")));
  await o.page.click("[data-step=overlay] button");
  ok("the second step asks for the lock screen", (await last(o, "lock"))?.value === true);
  await o.page.click("[data-step=token] button");
  await o.wait(700);
  await shot(o, "token");
  await o.ui(() => Phone.back());
  await o.wait(700);
  await o.ui(() => Phone.setPhone({ listener: true, overlay: true, lock: true }));
  await o.page.click(".done"); await o.wait(1000);
  ok("then the clock can be changed", await visible(o, ".clock"));
  await o.page.click(".clock .use"); await o.wait(900);
  ok("then nothing is playing", (await visible(o, ".empty")) && !(await visible(o, ".setup")) && !(await visible(o, ".main")));
  await shot(o, "nothing");
  await o.play("a");
  await o.wait(4000);
  ok("without a token Discogs is never asked", !o.asked.some((u) => u.includes("discogs")));
  ok("without a real record a made-up one is on", (await o.ui(() => __realVinyl.engine?.getState?.().onDisc ?? document.querySelector(".rec.now").style.opacity)) !== "none" && !(await visible(o, ".app > .credit")));
  await shot(o, "no-token");
  await finish(o, "first start");
}
async function controls() {
  const o = await open(undefined, { black: true });
  await o.play("a");
  ok("a Discogs photo has its link", await comes(o, ".app > .credit"));
  await o.wait(1200); // it comes once nothing moves
  const words = await o.ui(() => { const p = document.querySelector(".app > .credit path"), at = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM()); return [at.x, at.y]; });
  await o.page.mouse.click(...words);
  ok("which opens the release", /discogs\.com\/release\//.test((await last(o, "open"))?.value));
  for (const [s, what] of [["[data-do=next]", "next"], ["[data-do=back]", "back"], ["[data-do=toggle]", "pause"]]) { await o.page.click(".controls " + s); ok(`${what} is sent`, !!(await last(o, what))); }
  await o.page.click(".controls [data-do=toggle]");
  ok("play is sent", !!(await last(o, "play")));
  const b = await (await o.page.$(".line .bar")).boundingBox();
  await o.page.mouse.move(b.x + 60, b.y + 1); await o.page.mouse.down(); await o.page.mouse.move(b.x + b.width / 2, b.y + 1, { steps: 5 }); await o.page.mouse.up();
  ok("dragging the line seeks", Math.abs((await last(o, "seek"))?.value - 100000) < 2500, JSON.stringify(await last(o, "seek")));
  await o.wait(1200);
  await o.page.click(".choose");
  await o.wait(2500);
  // Its name as it is written, what kind it is, its number, and whether it is in use
  const kind = () => o.ui(() => { const seen = [...document.querySelectorAll(".kind")].filter((k) => +k.style.opacity > 0.9), said = document.querySelector(".field").ariaLabel; return seen.length === 1 && said.startsWith(`Use this vinyl: ${seen[0].textContent}, `) ? [seen[0].textContent, ...said.slice(18 + seen[0].textContent.length).split(", ")] : [seen.length, said]; });
  const swipe = async (dx, dy) => { await o.page.mouse.move(180 - dx / 2, 420); await o.page.mouse.down(); await o.page.mouse.move(180 + dx / 2, 420 + dy, { steps: 6 }); await o.page.mouse.up(); await o.wait(900); };
  const lit = () => o.ui(() => [...document.querySelectorAll(".which button")].filter((b) => +b.style.opacity > 0.9).map((b) => b.textContent).join());
  const photo = () => o.ui(() => document.querySelector(".rec.now canvas").dataset.photo), first = await kind();
  ok("choosing starts with the vinyl in use", first[1] === "real" && first[3] === "in use" && (await lit()) === "Real", String(first));
  ok("it has no arm, and the link stays", !(await visible(o, ".arm")) && (await visible(o, ".pick .credit")) && !(await visible(o, ".app > .credit")));
  await shot(o, "choose");
  // Between the lines above the vinyls there is always clear room, whatever the vinyl is called
  const squeezed = () => o.ui(() => {
    const text = (e) => { const r = document.createRange(); r.selectNodeContents(e); const b = r.getBoundingClientRect(), size = parseFloat(getComputedStyle(e).fontSize), spare = (b.height / Math.max(1, Math.round(b.height / (size * 1.2))) - size) / 2; return [b.top + spare, b.bottom - spare]; };
    const seen = (s) => [...document.querySelectorAll(s)].find((e) => +e.style.opacity > 0.7), rows = [document.querySelector(".pick h2"), document.querySelector(".which button"), seen(".kind")].map(text);
    const under = seen(".pick .credit") ? text(seen(".pick .credit")) : (({ top, bottom }) => [top + 8, bottom - 8])(document.querySelector(".tones").getBoundingClientRect());
    const gaps = [...rows, under, [226]].map((r, i, all) => i && Math.round(r[0] - all[i - 1][1])).slice(1);
    return gaps.some((g) => g < 9) ? gaps.join() : "";
  });
  ok("the lines above the vinyls have room", !(await squeezed()), await squeezed());
  const was = await photo();
  await swipe(0, 120);
  const second = await kind();
  ok("a pull down brings the next one", second[0] !== first[0] && second[1] === "real" && !second[3], String(second));
  await shot(o, "choose-2");
  await swipe(0, 25);
  ok("a small one goes back", (await kind())[0] === second[0]);
  await o.page.mouse.click(180, 290); await o.wait(900);
  ok("a tap on the one behind brings that one", (await kind())[2] !== second[2], String(await kind()));
  await swipe(0, -120);
  ok("a pull up brings the last one back", (await kind())[0] === second[0], String(await kind()));
  await swipe(-230, 5);
  ok("sideways is the crate with only made-up ones", (await lit()) === "Made up" && (await kind())[1] === "made up" && (await kind())[2] === "1 of 9", String(await kind()));
  await o.page.click(".which button[value='0']"); await o.wait(900);
  await o.page.waitForFunction(() => [...document.querySelectorAll(".kind")].some((k) => /Black/.test(k.textContent)), null, { timeout: 20000 }).catch(() => {});
  const names = await o.ui(() => [...document.querySelectorAll(".kind")].map((k) => k.textContent));
  ok("the black ones come after those in color, and two that look the same are one", names.indexOf("Black, 180 Gram") === names.indexOf("Marbled") - 1 && names.filter((n) => /Black/.test(n)).length === 1, names.join());
  for (let i = 0; i < 6 && !/Black/.test((await kind())[0]); i++) await swipe(0, 120);
  ok("a black one is there to use", (await kind())[0] === "Black, 180 Gram", String(await kind()));
  await swipe(0, 120);
  ok("after the last one comes the first again", (await kind())[0] === first[0] && /^1 of/.test((await kind())[2]), String(await kind()));
  await swipe(0, -120);
  ok("and before the first the last one", (await kind())[0] === "Black, 180 Gram", String(await kind()));
  await o.wait(800); await shot(o, "choose-black");
  ok("Back closes the crates", (await o.ui(() => Phone.back())) === true && (await mode(o)).sheet === null);
  await o.wait(1200); await o.page.click(".choose"); await o.wait(1200);
  await o.page.click(".pick .close"); await o.wait(1200);
  ok("the cross changes nothing", (await mode(o)).sheet === null && (await photo()) === was && (await visible(o, ".controls")) && (await visible(o, ".arm")));
  await o.page.click(".choose"); await o.wait(1200);
  ok("and it starts with the one in use again", (await kind())[0] === first[0]);
  await swipe(0, 120);
  await o.page.mouse.click(180, 330); await o.wait(500);
  ok("on its way it is the record itself, under the arm and the cover", await o.ui(() => { const b = document.querySelector(".rec.now .before"), d = [...document.querySelectorAll(".deck")]; return b.width > 100 && +d[1].style.opacity === 0 && [...document.querySelector(".world").children].indexOf(document.querySelector(".arm")) > [...document.querySelector(".world").children].indexOf(document.querySelector(".rec.now")); }));
  await o.wait(1300);
  ok("a tap on the vinyl uses it and goes back", (await mode(o)).sheet === null && (await photo()) !== was && (await visible(o, ".controls")));
  ok("its stand-in is gone", !(await visible(o, ".deck")));
  await o.page.click(".choose"); await o.wait(1200);
  ok("it is in use now", (await kind())[0] === second[0] && (await kind())[3] === "in use", String(await kind()));
  await o.page.click(".which button[value='1']"); await o.wait(900);
  const made = await kind();
  ok("a tap on the word brings the made-up ones", made[1] === "made up", String(made));
  await o.wait(2500); await shot(o, "choose-made");
  ok("the colors have room too", !(await squeezed()), await squeezed());
  await o.page.mouse.click(180, 330); await o.wait(2500);
  ok("one of those can be used too", !(await visible(o, ".app > .credit")) && (await o.ui(() => __realVinyl.ui.engine.getState().onDisc)) === "made");
  await shot(o, "made-up");
  await o.page.click(".choose"); await o.wait(1200);
  ok("and is in use", (await kind())[0] === made[0] && (await kind())[3] === "in use" && (await lit()) === "Made up", String(await kind()));
  const dots = () => o.ui(() => [...document.querySelectorAll(".tones button")].map((b) => b.ariaPressed)), before = await photo();
  ok("there is a dot for each color of the cover", (await dots()).join() === "true,false,false,false" && (await visible(o, ".tones")), String(await dots()));
  await o.page.click(".tones button:nth-child(3)"); await o.wait(1500); await shot(o, "choose-color-0"); await o.wait(2500);
  ok("another color is for all of them, and none of those is in use", (await dots())[2] === "true" && (await kind())[0] === made[0] && !(await kind())[3] && !(await visible(o, ".rec.now")), String(await kind()));
  await shot(o, "choose-color");
  await o.page.click(".pick .close"); await o.wait(1200);
  ok("the cross leaves the color too", (await photo()) === before && (await visible(o, ".rec.now")));
  await o.page.click(".choose"); await o.wait(1200);
  ok("and it starts with that one again", (await dots())[0] === "true" && (await kind())[3] === "in use", String(await kind()));
  await o.page.click(".tones button:nth-child(3)"); await o.wait(6000);
  await o.page.mouse.click(180, 400); await o.wait(3000);
  ok("a tap uses it in the new color", (await photo()) !== before && (await o.ui(() => __realVinyl.ui.engine.getDesigns().now)) === "marbled:2", await o.ui(() => __realVinyl.ui.engine.getDesigns()?.now));
  await shot(o, "made-up-color");
  await o.play("b"); await o.wait(5000);
  await o.page.click(".choose"); await o.wait(1200);
  ok("without a real one it opens the made-up ones", (await lit()) === "Made up", await lit());
  await o.page.click(".which button[value='0']"); await o.wait(900);
  await o.page.waitForFunction(() => /No real/.test(document.querySelector(".nothing").textContent), null, { timeout: 15000 }).catch(() => {});
  ok("and the other crate says so", /No real vinyl/.test(await o.page.textContent(".nothing")) && (await visible(o, ".nothing")));
  await shot(o, "choose-none");
  await o.page.click(".pick .close"); await o.wait(900);
  await o.play("a"); await o.wait(4000);
  ok("the album keeps its made-up one", (await o.ui(() => __realVinyl.ui.engine.getState().onDisc)) === "made");
  await o.page.click(".choose"); await o.wait(1200);
  await o.page.setInputFiles("input[type=file]", new URL("./fixtures/record.jpg", import.meta.url).pathname);
  await o.wait(3000);
  ok("my own photo is on", (await o.ui(() => __realVinyl.ui.engine.getState().source)) === "own" && (await mode(o)).sheet === null);
  await o.page.click(".choose"); await o.wait(1200);
  ok("and is there alone", (await kind())[0] === "Your photo" && /Remove photo/.test(await o.page.textContent(".mine")), String(await kind()));
  await shot(o, "own-photo");
  await o.page.click(".mine"); await o.wait(2500);
  ok("and can be removed", (await o.ui(() => __realVinyl.ui.engine.getState().source)) !== "own");
  await o.page.click(".gear"); await o.wait(1200);
  ok("the settings show what is on", (await o.page.$$eval(".set [aria-pressed=true]", (l) => l.map((b) => b.textContent).join())) === "Off,Silver,Wi-Fi,A", await o.page.$$eval(".set [aria-pressed=true]", (l) => l.map((b) => b.textContent).join()));
  await shot(o, "settings");
  const wide = await o.page.$$eval(".set button", (l) => Math.max(...l.map((b) => b.getBoundingClientRect().right)));
  ok("all words are on the screen", wide <= 356, wide);
  await o.page.click(".set button[value=graphite]"); await o.page.click("[data-key=lock] button[value='1']"); await o.wait(500);
  ok("a tap on a word changes it", await o.ui(() => localStorage.getItem("real-vinyl:phone-arm") === "graphite") && (await last(o, "lock"))?.value === true);
  await shot(o, "settings-2");
  const colors = () => o.ui(() => [".main .big", ".main .open", ".gear", ".lock .title", ".lock .face", ".lock .bar i", ".lyr"].map((q) => { const s = getComputedStyle(document.querySelector(q)); return q.endsWith("face") ? s.fill : q.endsWith("i") ? s.backgroundColor : s.color; }));
  const one = (list, rgb) => new Set(list).size === 1 && (!rgb || list[0].replace(/ /g, "") === `rgb(${rgb})`);
  const album = await colors(), blue = "158,210,255";
  await o.page.click("[data-key=tint] [value=blue]"); await o.wait(600);
  ok("the clock and all text take the chosen color", one(album) && one(await colors(), blue), String([album, await colors()]));
  await shot(o, "settings-3");
  await o.play("b"); await o.wait(3500);
  ok("it stays the same with another album", one(await colors(), blue), String(await colors()));
  await o.page.click("[data-key=tint] [value=auto]"); await o.wait(600);
  const other = await colors();
  ok("the first one follows the album", one(other) && other[0] !== album[0] && !one(other, blue), String([album[0], other[0]]));
  await o.play("a"); await o.wait(3500);
  await o.page.click(".options .token"); await o.wait(900);
  ok("the token has its own page", (await visible(o, ".key input")) && !(await visible(o, ".options")));
  await shot(o, "settings-token");
  await o.page.fill(".key input", "other"); await o.page.click(".key .save"); await o.wait(900);
  ok("saving goes back to the settings", (await o.ui(() => localStorage.getItem("real-vinyl:token"))) === "other" && (await visible(o, ".options")));
  ok("Back closes them", (await o.ui(() => Phone.back())) === true && (await mode(o)).sheet === null);
  ok("Back then leaves the app", (await o.ui(() => Phone.back())) === false);
  await o.wait(800);
  await o.page.click(".controls .words");
  await o.wait(1300);
  ok("the lyrics keep the screen on and ask how the phone is held", await o.ui(() => { const s = sent.filter((m) => m.what === "screen").pop().value; return s.turned && s.awake; }));
  const turn = () => o.ui(() => __realVinyl.ui.getPose().turn), at = () => o.ui(() => { const b = document.querySelector(".rec.now").getBoundingClientRect(); return b.top + b.height / 2; });
  const line = () => o.ui(() => { const now = document.querySelector(".lyr:not([inert]) .words:not([inert]) .now")?.getBoundingClientRect(); return !!now && now.top > 0 && now.bottom < innerHeight && now.left > 0 && now.right < innerWidth; });
  await shot(o, "lyrics-upright");
  ok("they are upright, above the vinyl", (await turn()) === 0 && (await at()) > 600 && (await line()), `${await turn()} ${await at()}`);
  // Turned from one side to the other the vinyl crosses the whole screen
  const aside = await o.ui(async () => {
    Phone.tilt(-1);
    let most = 0;
    for (const end = performance.now() + 1100; performance.now() < end; await new Promise((done) => requestAnimationFrame(done))) { const b = document.querySelector(".rec.now").getBoundingClientRect(); most = Math.max(most, Math.abs(b.left + b.width / 2 - innerWidth / 2)); }
    return most;
  });
  ok("on its way the vinyl stays in the middle of the screen", aside < 20, aside);
  await shot(o, "lyrics-flipped");
  ok("they turn with the phone", (await turn()) === -90 && (await line()) && !(await visible(o, ".tall .title")), await turn());
  await o.ui(() => Phone.tilt(1)); await o.wait(900);
  ok("also to its other side", (await turn()) === 90 && (await line()), await turn());
  await o.ui(() => Phone.tilt(0)); await o.wait(1100);
  ok("and back", (await turn()) === 0 && (await line()) && !(await visible(o, ".wide .title")), await turn());
  await o.page.mouse.click(180, 460); await o.wait(200);
  ok("a tap beside the vinyl leaves them open", (await mode(o)).lyricsOn);
  await o.page.mouse.click(180, 690); await o.wait(1300);
  ok("a tap on the vinyl closes them", !(await mode(o)).lyricsOn && !(await visible(o, ".lyr")) && (await visible(o, ".controls")) && (await at()) < 300, await at());
  await o.page.click(".controls .words"); await o.wait(1300);
  ok("Back closes the lyrics", (await o.ui(() => Phone.back())) === true); await o.wait(1300);
  ok("and they are gone", !(await visible(o, ".lyr")) && (await visible(o, ".controls")));
  await o.page.click(".controls .words"); await o.wait(1300); await o.ui(() => Phone.tilt(1)); await o.wait(1100);
  const size = () => o.ui(() => document.querySelector(".rec.now").getBoundingClientRect().width), press = async () => o.page.mouse.click(...(await o.spot())), big = await size();
  const inPlace = () => o.ui(() => { const now = document.querySelector(".wide .words:not([inert]) .now")?.getBoundingClientRect(); return !!now && Math.abs(innerHeight / 2 - now.top - now.height / 2) < 420 && now.left > 0 && now.right < innerWidth; });
  await press(); await o.wait(1200); await shot(o, "lyrics-whole");
  ok("a tap on the vinyl beside the lyrics makes it smaller", (await size()) < big * 0.9 && (await inPlace()) && (await mode(o)).lyricsOn, `${big} ${await size()}`);
  await press(); await o.wait(300); await press(); await o.wait(1100);
  ok("two quick taps end where they began", (await size()) < big * 0.9, await size());
  await press(); await o.wait(1200);
  ok("and the next makes it big again", Math.abs((await size()) - big) < 1 && (await inPlace()), await size());
  await press(); await o.wait(1200);
  // How far the vinyl turns by itself after a tap on a line, added up as the angle starts over at 360
  const turnedBy = (line) => o.ui(async (line) => {
    const angle = () => __realVinyl.ui.engine.getAngle(), end = performance.now() + 1500;
    let was = angle(), sum = 0;
    document.querySelector(line).click();
    while (performance.now() < end) { await new Promise((done) => requestAnimationFrame(done)); const now = angle(); sum += ((now - was + 540) % 360) - 180; was = now; }
    return sum;
  }, line);
  const forward = await turnedBy(".wide .words:not([inert]) .now ~ button"); await o.wait(300);
  const back = await turnedBy(".wide .words:not([inert]) button");
  ok("a tap on a line spins the vinyl there, forward and back", forward > 200 && back < 0, `${forward} ${back}`);
  await o.page.click(".wide .words:not([inert]) .now ~ button");
  ok("a tap on a line goes there", (await last(o, "seek")).value % 5000 === 0);
  const leave = await (await o.page.$(".leave")).boundingBox();
  await o.page.mouse.click(leave.x + leave.width / 2, leave.y + leave.height / 2); await o.wait(1300);
  ok("sideways the lit button closes them", !(await mode(o)).lyricsOn && (await turn()) === 0 && (await visible(o, ".controls")), await turn());
  await finish(o, "controls");
}
async function lock(viewport, name) {
  const o = await open(viewport);
  await o.play("a");
  await o.ui(() => { Phone.setPhone({ lock: true }); Phone.setMode("lock", true); });
  await o.wait(3500);
  const charge = () => o.ui(() => { const e = document.querySelector(".lock .charge"); return !e.checkVisibility() ? "" : e.textContent + e.querySelector(".left").getAttribute("stroke-dasharray") + e.ariaLabel; });
  ok(`${name}: no battery before Android has told of it`, (await charge()) === "", await charge());
  await o.ui(() => Phone.setBattery(78, false));
  ok(`${name}: the battery is beside the date`, (await charge()) === "78%78 100Battery 78%", await charge());
  await o.ui(() => Phone.setBattery(100, true)); // the widest
  ok(`${name}: and shows that it charges`, (await charge()).endsWith("charging"), await charge());
  const types = [];
  for (let i = 0; i < 3; i++) { types.push((await mode(o)).type.to); await o.tap(); await o.wait(1100); }
  ok(`${name}: taps go 1, 2, 3 and around`, types.join() === "0,1,2" && (await mode(o)).type.to === 0, types.join());
  await o.tap(); await o.wait(1100);
  await o.ui(() => Phone.setMode("lock", true)); await o.wait(200);
  ok(`${name}: with the screen off and on it is the same one`, (await mode(o)).type.to === 1);
  await o.ui(() => { Phone.setMode("app", false); Phone.setMode("lock", true); }); await o.wait(200);
  ok(`${name}: also after the phone was unlocked`, (await mode(o)).type.to === 1);
  ok(`${name}: Back is Android's, to the phone's own lock screen`, (await o.ui(() => Phone.back())) === false && (await mode(o)).type.to === 1);
  for (let i = 0; i < 2; i++) await o.tap(), await o.wait(1100);
  for (const [z, lines] of [[0.65, 2], [1.4, 2], [0.5, 1], [1.15, 1]]) for (let i = 0; i < 3; i++) {
    await o.ui(([z, lines]) => { localStorage.setItem("real-vinyl:phone-clock-size", z); localStorage.setItem("real-vinyl:phone-clock-lines", lines); }, [z, lines]);
    await o.tap(); await o.wait(1100); await shot(o, `${name}-${(await mode(o)).type.to + 1}-clock-${lines}-${z}`);
    // Nothing covers the clock, and all of the text is on the screen
    const wrong = await o.ui(() => {
      const on = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((e) => { const text = document.createRange(); text.selectNodeContents(e); return { s, r: (s === ".day" ? text : e).getBoundingClientRect() }; });
      const words = on(".face").concat(on(".day"), on(".lock .song, .lock .name"), on(".lock .enter svg"), on(".lock .around text")).map(({ s, r }) => ({ s, x: r.left, y: r.top, X: r.right, Y: r.bottom }));
      const out = words.filter((w) => w.x < -1 || w.y < -1 || w.X > innerWidth + 1 || w.Y > innerHeight + 1).map((w) => w.s + " off the screen " + JSON.stringify(w));
      words.forEach((a, i) => words.slice(i + 1).forEach((b) => { if (a.x < b.X - 1 && b.x < a.X - 1 && a.y < b.Y - (/around/.test(b.s) ? 0 : 8) && b.y < a.Y - 8) out.push(a.s + " over " + b.s); }));
      return out;
    });
    ok(`${name}: clock ${z} in ${lines}, type ${(await mode(o)).type.to + 1} fits`, !wrong.length, wrong.join("; "));
  }
  // Clock, date, name and line in one column, where they are under each other
  while ((await mode(o)).type.to !== 1) await o.tap(), await o.wait(1100);
  const middles = () => o.ui(() => [".face", ".day", ".centered .title", ".centered .artist", ".centered .bar"].map((s) => { const r = document.createRange(); const e = document.querySelector(".lock " + s), box = e.getBoundingClientRect(); r.selectNodeContents(s === ".day" ? e : e.lastElementChild || e); const b = (/face|bar/.test(s) ? e : r).getBoundingClientRect(); return (Math.max(b.left, box.left) + Math.min(b.right, box.right)) / 2; }));
  const column = await middles();
  ok(`${name}: the clock and the name are centered on each other`, Math.max(...column) - Math.min(...column) < 1.5, column.map(Math.round).join());
  if (name === "sideways") {
    // On the way from the first type the name doesn't jump
    while ((await mode(o)).type.to !== 0) await o.tap(), await o.wait(1100);
    const jump = await o.ui(() => new Promise((done) => {
      const at = () => { const e = [...document.querySelectorAll(".lock .song")].find((s) => s.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && +s.style.opacity > 0.9); if (!e) return null; const r = document.createRange(); r.selectNodeContents(e.querySelector(".title").lastElementChild); return r.getBoundingClientRect().left; };
      window.lefts = [at()];
      const tick = () => { const x = at(); x !== null && lefts.push(x); lefts.length < 400 ? requestAnimationFrame(tick) : 0; };
      requestAnimationFrame(tick);
      done();
    }));
    await o.tap(); await o.wait(1100);
    const lefts = await o.ui(() => { const l = lefts; lefts = Array(999); return l; });
    ok(`${name}: the name glides from one place to the other`, new Set(lefts.map(Math.round)).size > 3 && lefts.every((x, i) => !i || Math.abs(x - lefts[i - 1]) < 12), lefts.map(Math.round).join());
  }
  const on = (await mode(o)).type.to, icon = await (await o.page.$(".lock .enter")).boundingBox();
  await o.page.mouse.click(icon.x + 3, icon.y + 3); await o.wait(300);
  ok(`${name}: the icon opens Spinyl and leaves the screen as it is`, !!(await last(o, "spinyl")) && (await mode(o)).type.to === on && icon.width >= 48 && icon.height >= 48, JSON.stringify(icon));
  await o.page.mouse.move(viewport.width / 2, viewport.height * 0.9); await o.page.mouse.down(); await o.page.mouse.move(viewport.width / 2 + 5, viewport.height * 0.9 - 15); await o.wait(100);
  ok(`${name}: a small move does nothing yet`, !(await last(o, "away")));
  await o.page.mouse.move(viewport.width / 2, viewport.height * 0.9 - 40); await o.wait(50);
  ok(`${name}: a swipe up shows the phone's own lock screen at once, and nothing follows the finger`, !!(await last(o, "away")) && (await o.ui(() => { const s = getComputedStyle(document.querySelector("#ph")); return s.translate === "none" && s.opacity === "1"; })));
  await o.page.mouse.up(); await o.wait(1100);
  const link = await o.ui(() => { const p = document.querySelector(".lock .around path"), at = p.getPointAtLength(p.getTotalLength() / 2).matrixTransform(p.getScreenCTM()); return [at.x, at.y]; }), sentOf = async (what) => (await o.sent()).filter((m) => m.what === what).length;
  const [aways, opens, was] = [await sentOf("away"), await sentOf("open"), (await mode(o)).type.to];
  await o.page.mouse.move(...link); await o.page.mouse.down(); await o.page.mouse.move(link[0], link[1] - 45, { steps: 4 }); await o.page.mouse.move(...link); await o.page.mouse.up(); await o.wait(200);
  ok(`${name}: also one that starts on the link, which doesn't open`, (await sentOf("away")) === aways + 1 && (await sentOf("open")) === opens, `${link}`);
  await o.wait(1000); await o.page.mouse.click(...link); await o.wait(200);
  ok(`${name}: a tap on the link opens it, and nothing else changes`, (await sentOf("open")) === opens + 1 && (await mode(o)).type.to === was);
  await o.page.mouse.up();
  await o.ui(() => Phone.setMode("app", false)); await o.wait(300);
  ok(`${name}: the app is there after it`, await o.ui(() => getComputedStyle(document.querySelector("#ph")).opacity === "1" && !document.querySelector("#ph").style.translate));
  ok(`${name}: the swipe isn't a tap`, (await mode(o)).type.to === on);
  await finish(o, name);
}
async function slow() {
  const o = await open(undefined, { delay: 2500, lyrics: false });
  await o.play("a");
  await o.wait(1200);
  ok("while it searches the cover is on", await visible(o, ".cover.lone"));
  await shot(o, "searching");
  ok("a slow answer still brings the vinyl", (await comes(o, ".rec.now")) && !(await o.wait(900)) && !(await visible(o, ".cover.lone")));
  await o.play("b", { position: 0 });
  await o.wait(300);
  await o.play("a", { position: 0 });
  await o.wait(1500);
  ok("a quick skip there and back keeps the vinyl", (await comes(o, ".rec.now")) && !(await visible(o, ".cover.lone")));
  await o.page.click(".controls .words");
  ok("a song without lyrics says so", await has(o, ".lyr .none", /No lyrics/));
  await o.wait(1200);
  await shot(o, "no-lyrics");
  await o.play(null);
  await o.wait(2300);
  ok("Spotify gone: nothing is playing", (await visible(o, ".empty")) && !(await visible(o, ".lyr")), JSON.stringify(await mode(o)));
  await shot(o, "spotify-gone");
  await finish(o, "slow");
}
// The next album takes long: its cover alone in the middle, in its own colors, until a made-up vinyl fills in
async function nothing() {
  const o = await open();
  // The words and the button stay clear of the last vinyl, its cover and each other
  const over = () => o.ui(() => {
    const seen = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })).map((e) => ({ s, r: e.getBoundingClientRect() }));
    const all = [".world .rec.now", ".world .cover.now", ".app .empty b", ".app .empty span", ".app .empty .open", ".app > .around text"].flatMap(seen), out = all.length < 4 ? ["parts missing"] : [];
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => { if (!(/world/.test(a.s) && /world|around/.test(b.s))) // the link follows the vinyl's edge
      if (a.r.left < b.r.right && b.r.left < a.r.right && a.r.top < b.r.bottom - 1 && b.r.top < a.r.bottom - 1) out.push(a.s + " over " + b.s); }));
    return out.join("; ");
  });
  // Opened before anything played, with the view that has the cover
  await o.ui(() => localStorage.setItem("real-vinyl:phone-cover", "1")); await o.page.reload(); await o.wait(1500);
  ok("without a song yet there is no empty cover", (await visible(o, ".app .empty b")) && !(await visible(o, ".world .cover")) && !(await visible(o, ".arm")));
  await o.ui(() => localStorage.setItem("real-vinyl:phone-cover", "")); await o.page.reload(); await o.wait(1500);
  const turned = () => o.ui(() => __realVinyl.ui.engine.getAngle());
  await o.play("a"); await o.wait(4500);
  await o.play(null); await o.wait(2000);
  ok("the last vinyl stays, clear of the words", (await visible(o, ".rec.now")) && !(await over()), await over());
  await o.wait(3500); const was = await turned(); await o.wait(400);
  ok("and comes to a stop", (await turned()) === was);
  ok("its link stays too", await visible(o, ".app > .credit"));
  await shot(o, "nothing-vinyl");
  await o.page.click(".empty .open");
  ok("the button opens Spotify", !!(await last(o, "spotify")));
  await o.play("a"); await o.wait(1200); await o.page.mouse.click(150, 270); await o.wait(1100); await shot(o, "middle"); await o.page.mouse.click(150, 270); await o.wait(1300);
  await o.play(null); await o.wait(2000);
  ok("the same with its cover", (await visible(o, ".cover.now")) && !(await over()), await over());
  await shot(o, "nothing-cover");
  await o.play("a"); await o.wait(900); await o.page.click(".choose"); await o.wait(1200);
  await o.play(null); await o.wait(2100);
  ok("it closes the crates first", (await mode(o)).sheet === null && !(await visible(o, ".pick")) && !(await over()), await over());
  await o.ui(() => Phone.onNote("The photo of the real record can't be shown right now, so this one is made up from the cover.")); await o.wait(500);
  await shot(o, "note");
  ok("a note is above the vinyl's middle and closes nothing", await o.ui(() => { const r = document.querySelector(".toast").getBoundingClientRect(); return r.top >= 28 && r.bottom <= 110 && r.left >= 10 && r.right <= 350; }));
  await finish(o, "nothing");
}
async function waiting() {
  const o = await open(), colors = () => o.ui(() => { const c = document.createElement("canvas"); c.width = c.height = 1; const x = c.getContext("2d"); x.drawImage([...document.querySelectorAll(".bgs canvas")].pop(), 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].join(); });
  await o.play("a");
  ok("a vinyl from Discogs has the link", (await comes(o, ".rec.now")) && (await comes(o, ".app > .credit")));
  await o.wait(2500);
  const before = await colors();
  await o.page.route("https://api.discogs.com/**", () => {});
  // The cover is alone for a moment only, so every frame is looked at
  await o.ui(() => { window.alone = []; const on = (s) => [...document.querySelectorAll(s)].some((e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })); (function look() { const { left, width } = document.querySelector(".cover.lone").getBoundingClientRect(); if (on(".cover.lone")) alone.push({ off: left + width / 2 - 180, left, arm: on(".arm"), link: on(".credit") }); requestAnimationFrame(look); })(); });
  await o.play("b", { position: 2000 });
  await o.wait(300);
  await o.play("b", { position: 2000, playing: false });
  await o.wait(1650);
  const alone = (await o.ui(() => window.alone)).filter((a) => Math.abs(a.off) < 3 && a.left > 10);
  ok("a cover alone is whole and in the middle", alone.length > 0);
  ok("no arm and no link beside it", alone.some((a) => !a.arm && !a.link), JSON.stringify(alone.slice(0, 5)));
  ok("the background is its own", (await colors()) !== before);
  await shot(o, "waiting");
  await o.wait(3200);
  ok("then a vinyl fills in, also while paused", (await visible(o, ".rec.now")) && (await visible(o, ".arm")) && !(await visible(o, ".cover.lone")));
  await shot(o, "filled-in");
  await o.page.click(".controls .words"); await o.wait(1500);
  await o.ui(() => Phone.tilt(1)); await o.wait(1100);
  const top = () => o.ui(() => document.querySelector(".lyr:not([inert]) .words").scrollTop), touch = await o.page.context().newCDPSession(o.page), seeks = async () => (await o.sent()).filter((m) => m.what === "seek").length;
  const swipe = async (x, by) => { for (let i = 0; i <= 10; i++) { await touch.send("Input.dispatchTouchEvent", { type: i ? "touchMove" : "touchStart", touchPoints: [{ x: x + (by * i) / 10, y: 500 }] }); await o.wait(16); } await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await o.wait(1200); };
  const from = await top(), count = await seeks();
  await swipe(100, 120);
  const down = await top();
  ok("a finger scrolls the lyrics on their side", down > from + 80, `${from} ${down}`);
  await swipe(220, -120);
  ok("and back up", (await top()) < down - 80, `${down} ${await top()}`);
  ok("without going to another line", (await seeks()) === count);
  await o.ui(() => Phone.tilt(0)); await o.wait(1100);
  const upright = await top();
  for (let i = 0; i <= 10; i++) { await touch.send("Input.dispatchTouchEvent", { type: i ? "touchMove" : "touchStart", touchPoints: [{ x: 180, y: 400 - 15 * i }] }); await o.wait(16); }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await o.wait(600);
  ok("and upright", (await top()) > upright + 80 && (await seeks()) === count, `${upright} ${await top()}`);
  await finish(o, "waiting");
}
async function names() {
  const o = await open();
  const album = "The Rise and Fall of Ziggy Stardust and the Spiders from Mars (2012 Remaster)";
  const titles = ["Talk", "Is This It", "Reptilia", "Love Takes Miles", "The Adults Are Talking", "Someday", "There Is a Light That Never Goes Out", "Everything You Said Was Going to Happen Finally Happened (2009 Remaster)", "Supercalifragilisticexpialidocious",
    "Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch", "You Only Live Once", "Ágætis byrjun", "Zażółć gęślą jaźń", "Группа крови", "くるり", "夜に駆ける 2021年リマスター・バージョン", "I", "Brianstorm", "Automatic Stop - Live at Madison Square Garden", "WWWWWWWWWWWWWWWWWWWWWW", "(You Gotta) Fight for Your Right (To Party!)"];
  for (const covered of [false, true]) {
    if (covered) for (const _ of [1, 2]) await o.tap(), await o.wait(1200);
    for (const [i, title] of titles.entries()) {
      await o.play("a", { title, album, id: "" });
      await o.wait(1100);
      const r = await o.ui(() => {
        const box = (el) => { const range = document.createRange(); range.selectNodeContents(el); return range.getBoundingClientRect(); };
        const big = document.querySelector(".big"), name = big.lastElementChild, text = box(name), size = parseFloat(getComputedStyle(name).fontSize);
        const line = name.getBoundingClientRect(), under = document.querySelector(".about .album").getBoundingClientRect(), time = box(document.querySelector(".time"));
        return { n: big.children.length, size, x: text.left, X: text.right, top: line.top + size * 0.13, Y: line.bottom, gap: time.left - under.right, end: time.right };
      });
      const vinyl = covered ? 238 + 228 : 84 + 372;
      ok(`the name "${title.slice(0, 30)}" fits${covered ? " with the cover" : ""}`, r.n === 1 && r.size >= 26 && r.x >= 19 && r.X <= 341 && r.top >= vinyl + 12 && Math.abs(r.Y - 570) < 1 && r.gap >= 15 && r.end <= 341, JSON.stringify(r));
      const link = await o.ui(() => { const b = document.querySelector(".app > .around text").getBoundingClientRect(); return { x: b.left, X: b.right, bottom: b.bottom }; });
      ok(`the link along the vinyl is above "${title.slice(0, 30)}"${covered ? ", with the cover" : ""}`, link.x >= 4 && link.X <= 356 && link.bottom <= r.top + 2, `${JSON.stringify(link)} ${r.top}`);
      await shot(o, `name-${covered ? "cover-" : ""}${i}`);
    }
  }
  await finish(o, "names");
}
// A cover without color gets a background from the vinyl that is on, as on the desktop. One with its own colors keeps them.
async function mixing() {
  const o = await open(), art = "https://appassets.androidplatform.net/cover/4.jpg";
  const ground = () => o.ui(() => { const c = document.createElement("canvas"); c.width = c.height = 1; const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; const from = [...document.querySelectorAll(".bgs canvas")]; x.drawImage(from.at(-1), 0, 0, 1, 1); return [...x.getImageData(0, 0, 1, 1).data].slice(0, 3); });
  const off = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i]))), madeUp = async (n) => {
    await o.page.click(".choose"); await o.wait(1500); await o.page.click(".which button[value='1']"); await o.wait(1200);
    for (; n; n--) { await o.page.mouse.move(180, 350); await o.page.mouse.down(); await o.page.mouse.move(180, 480, { steps: 5 }); await o.page.mouse.up(); await o.wait(900); }
    await o.wait(3000); await o.page.mouse.click(180, 420);
  };
  await o.play("a", { art }); await comes(o, ".app > .credit"); await o.wait(2500);
  const red = await ground();
  ok("a gray cover takes the red of its vinyl", red[0] > red[1] + 40 && red[0] > red[2] + 40, String(red));
  await shot(o, "mix-red");
  await madeUp(1); await o.wait(1000);
  const other = await ground();
  ok("another vinyl changes it right away", off(red, other) > 25, `${red} ${other}`);
  await shot(o, "mix-other");
  await o.wait(3000);
  ok("and only once", off(await ground(), other) < 8, `${other} ${await ground()}`);
  await o.ui(() => { Phone.setPhone({ lock: true }); Phone.setMode("lock", true); }); await o.wait(800);
  ok("the lock screen has the same", off(await ground(), other) < 8);
  await o.ui(() => Phone.setMode("app", true)); await o.wait(500);
  await o.play("b"); await o.wait(5000);
  const own = await ground();
  await o.play("a", { art }); await o.wait(2000);
  ok("back at the album it is there again", off(await ground(), other) < 8, `${other} ${await ground()}`);
  await o.play("b"); await o.wait(3000); await madeUp(2); await o.wait(3000);
  ok("a cover with colors of its own keeps its background", off(await ground(), own) < 4, `${own} ${await ground()}`);
  await finish(o, "mixing");
}
// New albums wait for Wi-Fi, saved ones may use mobile data
async function network() {
  const searches = (o) => o.asked.filter((u) => /database\/search|musicbrainz/.test(u)).length, wifi = (o, on) => o.ui((on) => Phone.setPhone({ wifi: on }), on);
  const later = (o, hours) => o.ui((h) => { const now = Date.now.bind(Date), by = h * 3600e3; Date.now = () => now() + by; }, hours);
  const o = await open();
  await wifi(o, false);
  await o.play("a");
  ok("on mobile data a new album gets a made-up vinyl", (await comes(o, ".rec.now")) && !(await visible(o, ".app > .credit")));
  await o.wait(3000);
  ok("and nothing at all is loaded for it", !o.asked.length, o.asked.join(" "));
  await o.page.click(".choose");
  await o.wait(1200); await o.page.click(".which button[value='0']");
  ok("which the app explains, without a message in the way", (await has(o, ".nothing", /Wi-Fi/)) && !(await visible(o, ".toast")));
  await shot(o, "waits-for-wifi");
  await o.ui(() => Phone.back());
  await wifi(o, true);
  ok("back on Wi-Fi the real one comes by itself", await comes(o, ".app > .credit"));
  await o.wait(4000);
  await wifi(o, false);
  await o.play("b");
  await o.wait(2500);
  let before = o.asked.length;
  await o.play("a");
  ok("a saved album has its vinyl on mobile data", (await comes(o, ".app > .credit")) && o.asked.length === before, o.asked.slice(before).join(" "));
  await o.play("b");
  await o.wait(3500);
  await later(o, 7);
  before = o.asked.length;
  await o.play("a");
  const only = () => o.asked.slice(before);
  ok("after six hours only its photo is loaded again", (await comes(o, ".app > .credit")) && only().length === 2 && /releases/.test(only()[0]) && /i\.discogs/.test(only()[1]), only().join(" "));
  await o.play("b");
  await o.wait(1500);
  await later(o, 31 * 24);
  before = searches(o);
  await o.play("a");
  ok("after a month it is still shown", await comes(o, ".app > .credit"));
  await o.wait(11500);
  ok("but newer ones aren't looked for on mobile data", searches(o) === before);
  await wifi(o, true);
  await o.play("b");
  await o.wait(1500);
  before = searches(o);
  await o.play("a");
  await o.wait(11500);
  ok("on Wi-Fi they are", searches(o) > before);
  await finish(o, "saved albums");
}
// The phone slept until the Discogs photo was too old, which stops the page's timers too
async function sleeping() {
  const o = await open();
  await o.play("a");
  ok("a Discogs photo is on", await comes(o, ".app > .credit"));
  await o.wait(4000);
  const before = o.asked.length;
  const seen = await o.ui(async () => {
    let off = true; const turn = (now) => { off = now; document.dispatchEvent(new Event("visibilitychange")); };
    Object.defineProperty(document, "hidden", { get: () => off });
    turn(true);
    const now = Date.now.bind(Date); Date.now = () => now() + 7 * 3600e3;
    await new Promise((f) => setTimeout(f, 300));
    turn(false);
    await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f)));
    return +document.querySelector(".rec.now").style.opacity;
  });
  ok("after a long sleep the old photo is gone at once", seen < 0.01, seen);
  ok("and is loaded again", (await comes(o, ".app > .credit")) && o.asked.slice(before).some((u) => /i\.discogs/.test(u)), o.asked.slice(before).join(" "));
  await o.page.click(".gear"); await o.wait(1500);
  ok("the settings have Discogs' notice, above its link and the vinyl", (await visible(o, ".options .credit")) && await o.ui(() => { const at = (s) => document.querySelector(s).getBoundingClientRect(), all = document.querySelectorAll(".options .set"); return /not affiliated/.test(document.querySelector(".options .small").textContent) && all[all.length - 1].getBoundingClientRect().bottom <= at(".options .small").top + 1 && at(".options .small").bottom <= at(".options .credit").top + 8 && at(".options .credit").bottom - 8 <= at(".rec.now").top; }));
  ok("with the vinyl in the middle and no arm", await o.ui(() => { const b = document.querySelector(".rec.now").getBoundingClientRect(); return Math.abs((b.left + b.right) / 2 - innerWidth / 2) < 1; }) && !(await visible(o, ".arm")));
  await shot(o, "settings-discogs");
  await o.page.click(".options .token"); await o.wait(1200);
  ok("the token's page has the link too", await visible(o, ".key .credit"));
  await shot(o, "token-discogs");
  await o.ui(() => Phone.back()); await o.wait(1200); await o.page.click(".options .change"); await o.wait(1500);
  ok("the clock's page has the arm, as on the lock screen", await visible(o, ".arm"));
  await shot(o, "clock-arm");
  await o.ui(() => Phone.back()); await o.wait(1200); await o.ui(() => Phone.back()); await o.wait(1200);
  ok("and so does the main screen again", await visible(o, ".arm"));
  await finish(o, "sleeping");
}
// A new song while the screen is off: its vinyl is there in the first frame after that
async function dark() {
  const o = await open(undefined, { delay: 700 }), told = async () => (await o.sent()).filter((m) => m.what === "vinyl").map((m) => m.value);
  await o.play("b"); await comes(o, ".rec.now"); await o.wait(2500);
  await o.ui(() => {
    const frames = requestAnimationFrame.bind(window), held = []; let off = true;
    Object.defineProperty(document, "hidden", { get: () => off });
    window.requestAnimationFrame = (f) => (off ? held.push(f) : frames(f));
    document.dispatchEvent(new Event("visibilitychange"));
    window.wake = () => { off = false; document.dispatchEvent(new Event("visibilitychange")); held.splice(0).forEach((f) => frames(f)); };
  });
  const before = o.asked.length;
  await o.play("a"); await o.wait(400);
  ok("with the screen off the next song's vinyl is looked for", o.asked.length > before);
  ok("Android isn't told that it is there too early", !(await told()).includes("Harbour Lights"), (await told()).join());
  for (let i = 0; i < 80 && !(await told()).includes("Harbour Lights"); i++) await o.wait(250);
  ok("but once it is", (await told()).at(-1) === "Harbour Lights", (await told()).join());
  const [vinyl, source] = await o.ui(async () => { wake(); await new Promise((f) => requestAnimationFrame(() => requestAnimationFrame(f))); return [+document.querySelector(".rec.now").style.opacity, __realVinyl.ui.engine.getState().onDisc]; });
  ok("when the screen comes on the real vinyl is there at once", vinyl > 0.99 && source === "discogs", `${vinyl} ${source}`);
  await o.play("a2"); await o.wait(600);
  ok("another song of that album has it at once", (await told()).at(-1) === "Second Song", (await told()).join());
  await finish(o, "dark");
  await wakes(300, "told only once the screen is on");
  await wakes(-300, "told while it is off");
  await wakes(-300, "the same in the app", true);
}
// Skipped on another device: the lock screen stays dark until the new song is in place, here with its cover alone as the vinyl takes long
async function wakes(when, name, app) {
  const o = await open(undefined, { delay: 1500 });
  if (!app) await o.ui(() => { Phone.setPhone({ lock: true }); Phone.setMode("lock", true); });
  await o.play("b"); await comes(o, ".rec.now"); await o.wait(2500);
  const [before, after] = await o.ui(async ([when, song, app]) => {
    let off = true;
    const frames = requestAnimationFrame.bind(window), held = [], wait = (ms) => new Promise((f) => setTimeout(f, ms)), drawn = () => new Promise((f) => frames(() => frames(f)));
    const turn = (now) => { off = now; document.dispatchEvent(new Event("visibilitychange")); if (!off) held.splice(0).forEach((f) => frames(f)); };
    const look = () => [".rec", ".arm"].map((s) => Math.max(...[...document.querySelectorAll(s)].map((e) => { let o = 1; for (; e && e.id !== "ph"; e = e.parentElement) { const c = getComputedStyle(e); o *= c.visibility === "hidden" ? 0 : +c.opacity; } return o; })));
    Object.defineProperty(document, "hidden", { get: () => off });
    window.requestAnimationFrame = (f) => (off ? held.push(f) : frames(f));
    turn(true); if (!app) Phone.setDark(true);
    const tell = () => Phone.setState({ playing: true, position: 3000, speed: 1, ...song });
    if (when < 0) tell(), await wait(-when);
    turn(false); await drawn();
    const before = app || Phone.settle();
    if (when > 0) tell();
    for (let i = 0; i < 40 && !app && !Phone.settle(); i++) await wait(30);
    if (!app) await drawn(), Phone.setDark(false);
    const seen = [];
    for (let i = 0; i < 20; i++) { seen.push(look()); await drawn(); }
    return [before, seen];
  }, [when, SONGS.a, app]);
  ok(`${name}: no vinyl and no arm of the last song`, after.every(([rec, arm]) => rec < 0.01 && arm < 0.01), JSON.stringify(after.slice(0, 4)));
  if (when > 0) ok(`${name}: the last song itself was ready at once`, before === true);
  await finish(o, name);
}
async function leaving() {
  const o = await open(undefined, { delay: 2000 }), wifi = (on) => o.ui((on) => Phone.setPhone({ wifi: on }), on);
  await wifi(true);
  await o.play("a");
  await o.wait(1000);
  await wifi(false);
  const before = o.asked.length;
  await o.wait(6000);
  ok("a search stops when Wi-Fi is gone", o.asked.length === before && !(await visible(o, ".app > .credit")), o.asked.slice(before).join(" "));
  await o.page.click(".gear");
  await o.wait(1200);
  await shot(o, "settings");
  ok("Wi-Fi is chosen from the start", (await o.page.getAttribute("[data-key=search] [value=wifi]", "aria-pressed")) === "true");
  const boxes = await o.ui(() => [...document.querySelectorAll(".options :is(h2, .set button, .small, .credit, .token)")].filter((e) => e.offsetWidth).map((e) => { const r = document.createRange(); r.selectNodeContents(e); if (e.closest(".tints")) { const b = e.getBoundingClientRect(); return [b.left + 7, b.top + 9, b.right - 7, b.bottom - 9]; } const b = (e.matches(".change") ? e.querySelector("svg") : r).getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }));
  ok("the settings fit", boxes.every((b) => b[0] >= 19 && b[2] <= 345 && b[3] < 604) && boxes.every((a, i) => boxes.slice(i + 1).every((b) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] + 1 || b[3] <= a[1] + 1)), JSON.stringify(boxes));
  await o.page.click("[data-key=search] [value=any]");
  await o.ui(() => Phone.back());
  ok("with any network it is looked for right away", await comes(o, ".app > .credit"));
  await finish(o, "leaving Wi-Fi");
  // Back on Wi-Fi the first answers can fail. Until a search is through, nothing says that there is no real vinyl.
  const p = await open(undefined, { black: false }), says = () => p.ui(() => document.querySelector(".nothing").textContent), over = () => p.ui(() => +document.querySelector(".nothing").style.opacity);
  let down = true;
  await p.page.route(/api\.discogs|musicbrainz|coverartarchive/, (r) => (down ? r.abort() : r.fallback()));
  await p.ui(() => Phone.setPhone({ wifi: false }));
  await p.play("a"); await comes(p, ".rec.now"); await p.wait(2500);
  await p.page.click(".choose"); await p.wait(1500); await p.page.click(".which button[value='0']"); await p.wait(900);
  ok("without Wi-Fi the real crate says so", /Wi-Fi/.test(await says()), await says());
  await p.ui(() => Phone.setPhone({ wifi: true }));
  const heard = new Set(), covered = [];
  for (let i = 0; i < 25; i++) { heard.add(await says()); const [e, m] = await p.ui(() => [__realVinyl.ui.engine.element.closest(".rec").getBoundingClientRect().x, innerWidth]); if (e < m - 20 && (await over()) > 0.3) covered.push(e); await p.wait(150); }
  ok("a search that fails is no answer", ![...heard].some((t) => /No real vinyl/.test(t)), [...heard].join(" | "));
  ok("the made-up vinyl is not under that text", !covered.length, covered.join());
  down = false;
  ok("and it is tried again by itself", await comes(p, ".app > .credit, .pick .credit"));
  await p.browser.close();
}
// No connection, one that doesn't work, and one that comes back
const text = (o, s) => o.ui((s) => document.querySelector(s).textContent, s);
const cut = async (o, hosts) => { const at = { down: true, how: (r) => r.abort() }; o.expects = /ERR_FAILED/; await o.page.route(hosts, (r) => (at.down ? at.how(r) : r.fallback())); return at; };
const later = (o, hours) => o.ui((h) => { const now = Date.now.bind(Date), by = h * 3600e3; Date.now = () => now() + by; }, hours);
const realCrate = async (o) => { await o.page.click(".choose"); await o.wait(1500); await o.page.click(".which button[value='0']"); await o.wait(900); };
async function offline() {
  const o = await open(), context = o.page.context();
  await context.setOffline(true);
  await o.play("a");
  ok("offline a made-up vinyl spins", await comes(o, ".rec.now"));
  await realCrate(o);
  ok("and the real crate says why", /No internet/.test(await text(o, ".nothing")) && !(await visible(o, ".again")) && !(await visible(o, ".toast")), await text(o, ".nothing"));
  await shot(o, "offline");
  await context.setOffline(false);
  ok("back online the real one comes by itself", await comes(o, ".pick .credit"));
  await finish(o, "offline");
}
async function unreachable() {
  // Seven hours later its photo has to be loaded again, and Discogs doesn't answer
  const o = await open(); await o.play("a"); await comes(o, ".app > .credit"); await o.wait(4000); await o.play("b"); await o.wait(3000);
  await later(o, 7);
  const net = await cut(o, /api\.discogs|i\.discogs|cors-proxy/);
  await o.play("a"); await o.wait(3500);
  for (let i = 0; i < 40 && !((await visible(o, ".rec.now")) && (await o.ui(() => __realVinyl.ui.engine.getState().source)) === "made"); i++) await o.wait(250);
  ok("a vinyl whose photo doesn't load gets a made-up one", (await visible(o, ".rec.now")) && (await o.ui(() => __realVinyl.ui.engine.getState().source)) === "made");
  await realCrate(o);
  ok("nothing pops up over the crates", !(await visible(o, ".toast")));
  ok("the real crate says that it didn't load", (await has(o, ".nothing", /isn't answering/)) && (await comes(o, ".again")), await text(o, ".nothing"));
  await shot(o, "did-not-load");
  const says = async (what, words) => { ok(`${what} is named as the reason`, await has(o, ".nothing", words), await text(o, ".nothing")); };
  await o.ui(() => Phone.setPhone({ online: false }));
  await says("Wi-Fi without internet", /there's no internet/);
  await o.ui(() => Phone.setPhone({ online: true }));
  const answer = (status) => (r) => r.fulfill({ status, body: "{}", headers: { "access-control-allow-origin": "*" } });
  o.expects = /ERR_FAILED|status of 4/;
  net.how = answer(429); await o.page.click(".again"); await says("a busy Discogs", /busy/);
  net.how = answer(401); await o.page.click(".again"); await says("a refused token", /token/);
  net.how = (r) => r.abort(); await o.ui(() => dispatchEvent(new Event("online"))); await says("no answer", /isn't answering/); await comes(o, ".again");
  net.down = false;
  await o.page.click(".again");
  let quick = false; for (let i = 0; i < 16 && !quick; i++) quick = (await visible(o, ".pick .credit")) || (await o.wait(250), false);
  ok("Try again loads it", quick);
  await finish(o, "unreachable");
}
async function retries() {
  const o = await open(); await o.play("a"); await comes(o, ".app > .credit"); await o.wait(4000); await o.play("b"); await o.wait(3000);
  await later(o, 7);
  const net = await cut(o, /api\.discogs|i\.discogs|cors-proxy/);
  await o.play("a"); await o.wait(3500); net.down = false;
  let after = 0; while (!(await visible(o, ".app > .credit")) && after < 15) await o.wait(500), (after += 0.5);
  ok("it is tried again by itself within seconds", after < 12, after);
  // The record was taken off Discogs while it couldn't be reached
  await o.play("b"); await o.wait(3000); await later(o, 7); net.down = true;
  await o.play("a"); await o.wait(3500);
  net.how = (r) => (/releases\/9/.test(r.request().url()) ? r.fulfill({ status: 404, body: "{}", headers: { "access-control-allow-origin": "*" } }) : r.fallback());
  let ends = false; for (let i = 0; i < 60 && !ends; i++) ends = (await visible(o, ".app > .credit")) || (await o.wait(500), false);
  ok("one that is gone from Discogs isn't waited for", ends);
  await finish(o, "retries");
}
// Discogs takes the question and never answers
async function silent() {
  const o = await open(undefined, { black: false }), net = await cut(o, /api\.discogs|musicbrainz/); net.how = () => {};
  await o.play("a");
  ok("without any answer a made-up vinyl comes", await comes(o, ".rec.now"));
  await realCrate(o);
  ok("the crate says that it is looking", /Looking/.test(await text(o, ".nothing")), await text(o, ".nothing"));
  let said = false; for (let i = 0; i < 90 && !said; i++) said = /isn't answering/.test(await text(o, ".nothing")) || (await o.wait(500), false);
  ok("and gives up after a while", said, await text(o, ".nothing"));
  net.down = false; await o.page.click(".again");
  ok("then finds it once there is an answer", await comes(o, ".pick .credit"));
  await finish(o, "silent");
}
async function words() {
  const o = await open(), net = await cut(o, /lrclib/);
  await o.play("a"); await comes(o, ".rec.now"); await o.wait(1500);
  await o.page.click(".controls .words"); await o.wait(2500);
  ok("lyrics that don't load say so", /isn't answering/.test(await text(o, ".none")), await text(o, ".none"));
  await shot(o, "lyrics-did-not-load");
  net.down = false; await o.ui(() => dispatchEvent(new Event("online")));
  ok("and come by themselves once there is a connection", await comes(o, ".lyr.tall .words button"));
  await finish(o, "words");
}
// A message can be put away: with a tap, up or to a side
async function notes() {
  const o = await open(); await o.play("a"); await comes(o, ".rec.now"); await o.wait(1500);
  for (const mode of ["app", "lock"]) {
    if (mode === "lock") await o.ui(() => Phone.setMode("lock", true)), await o.wait(1500);
    for (const [name, x, y, goes] of [["a tap", 0, 0, true], ["a swipe up", 0, -50, true], ["a swipe to a side", 90, 0, true], ["a pull down", 0, 60, false]]) {
      await o.ui(() => Phone.onNote("That photo can't be loaded right now. Try again in a moment.")); await o.wait(500);
      const b = await o.ui(() => { const b = document.querySelector(".toast").getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
      await o.page.mouse.move(...b); await o.page.mouse.down(); if (x || y) await o.page.mouse.move(b[0] + x, b[1] + y, { steps: 5 }); await o.page.mouse.up(); await o.wait(500);
      ok(`${mode}: ${name} ${goes ? "puts a message away" : "leaves it"}`, (await visible(o, ".toast")) !== goes);
      await o.ui(() => document.querySelector(".toast").classList.remove("on")); await o.wait(400);
    }
  }
  ok("and nothing else happens", !(await last(o, "away")) && (await mode(o)).type.to === 0);
  await finish(o, "notes");
}
// The cover comes after the song, and what was made of Spotify's icon for a missing one is gone
async function covers() {
  const o = await open(), art = "https://appassets.androidplatform.net/cover/2.jpg";
  await o.play("b", { art: "" });
  await o.wait(2500);
  ok("without its cover no vinyl is made up and none is looked for", !(await visible(o, ".rec.now")) && !o.asked.length, o.asked.join(" "));
  await o.play("b", { art });
  ok("with it one is", await comes(o, ".rec.now"));
  await o.play("a"); await comes(o, ".app > .credit"); await o.wait(4000);
  const again = async (icon) => {
    await o.ui(async (icon) => {
      const c = document.createElement("canvas"), x = c.getContext("2d"), ring = (r, color) => { x.fillStyle = color; x.beginPath(); x.arc(320, 320, (r * 320) / 12, 0, 7); x.fill(); };
      c.width = c.height = 640;
      x.fillRect(0, 0, 640, 640);
      for (const [r, color] of [[11, "#b3b3b3"], [9, "#000"], [4, "#b3b3b3"], [2, "#000"]]) ring(r, color);
      if (icon) await __realVinyl.save("art:" + Spicetify.Player.data.item.metadata.album_uri, c.toDataURL("image/webp", 0.85));
      localStorage.removeItem("real-vinyl:phone-covers");
    }, icon);
    await o.page.reload();
    await o.page.waitForFunction(() => sent.some((m) => m.what === "ready"));
    const before = o.asked.length;
    await o.play("a"); await comes(o, ".app > .credit"); await o.wait(1000);
    return o.asked.slice(before).filter((u) => /search/.test(u)).length;
  };
  ok("an album with its own cover keeps its vinyl", (await again(false)) === 0);
  ok("one that was looked for with the icon is looked for again", (await again(true)) > 0);
  await finish(o, "covers");
}
/* Only the vinyl and its cover go to the next view, nothing around them */
async function tapping() {
  const o = await open(), view = async () => JSON.stringify([await o.ui(() => localStorage.getItem("real-vinyl:phone-cover") || ""), (await mode(o)).type.to]);
  await o.play("a"); await comes(o, ".rec.now"); await o.wait(1500);
  const around = async (name) => {
    // A grid over the whole screen. What is on neither of them, and no button, must do nothing.
    const points = await o.ui(() => {
      const on = (s) => { const e = document.querySelector(s); return +e.style.opacity > 0.1 ? e.getBoundingClientRect() : null; }, r = on(".rec.now"), c = on(".cover.now"), all = [];
      for (let y = 15; y < innerHeight; y += 45) for (let x = 15; x < innerWidth; x += 55) {
        if (r && Math.hypot(x - r.left - r.width / 2, y - r.top - r.height / 2) < r.width / 2 + 45) continue; // the arm lies on its edge
        if (c && x > c.left - 4 && x < c.right + 4 && y > c.top - 4 && y < c.bottom + 4) continue;
        if (document.elementFromPoint(x, y)?.closest("button:not(.vinyl), a, .line, .controls")) continue;
        all.push([x, y]);
      }
      return all;
    });
    const before = await view();
    let wrong = "";
    for (const [x, y] of points) { await o.page.mouse.click(x, y); if ((await view()) !== before) { wrong = `${x} ${y}`; break; } }
    ok(`${name}: ${points.length} taps around the vinyl do nothing`, points.length > 20 && !wrong, `${points.length} ${wrong}`);
    await o.wait(1000);
    const [x, y] = await o.spot(); await o.page.mouse.click(x, y);
    ok(`${name}: one on it goes on`, (await view()) !== before);
    await o.wait(1100);
  };
  for (const name of ["big", "middle", "cover"]) await around(name);
  await o.ui(() => { Phone.setPhone({ lock: true }); Phone.setMode("lock", true); }); await o.wait(800);
  for (const i of [1, 2, 3]) await around(`lock screen ${i}`);
  // Under its cover the vinyl still counts where it is seen
  await o.tap(); await o.wait(1100);
  const at = await o.ui(() => { const r = document.querySelector(".rec.now").getBoundingClientRect(), c = document.querySelector(".cover.now").getBoundingClientRect(); return [r.left + r.width / 2 - 20, c.bottom + 12]; }), before = await view();
  await o.page.mouse.click(...at);
  ok("the vinyl under its cover counts too", (await view()) !== before);
  await finish(o, "tapping");
}
/* Songs skipped one right after the other, and quick taps: one movement straight to the last one, and never another album's vinyl */
async function skipping() {
  const o = await open(), tap = o.tap;
  let slow = 0;
  await o.page.route("https://i.discogs.com/**", async (r) => { await new Promise((f) => setTimeout(f, 400)); await r.fallback(); });
  await o.page.route("**/cover/*", async (r) => { if (slow) await new Promise((f) => setTimeout(f, slow)); await r.fallback(); });
  await o.play("a"); await o.page.waitForFunction(() => +document.querySelector(".rec.now").style.opacity > 0.99);
  await o.play("b"); await o.wait(3500);
  await o.ui(() => {
    const [cover, rec, lone] = [".cover.now", ".rec.now", ".cover.lone"].map((s) => document.querySelector(s)), at = (e) => { const b = e.getBoundingClientRect(); return b.left + b.width / 2; };
    let was = 0, before = "", then = "", gone = null, late = 0;
    window.seen = { wrong: 0, empty: 0, times: 0, moves: 0 };
    (function look() {
      const item = Spicetify.Player.data.item, state = __realVinyl.ui.engine.getState(), big = [...document.querySelectorAll(".big > span")], name = big.at(-1)?.textContent, x = at(+lone.style.opacity > 0.5 ? lone : +rec.style.opacity > 0.5 ? rec : cover);
      late = name === item.metadata.title && state.late && +rec.style.opacity > 0.3 ? late || performance.now() : 0;
      if (late) seen.wrong = Math.max(seen.wrong, Math.round(performance.now() - late)); // ms, it may fade out before the new name is there
      for (const c of [cover, lone]) if (+c.style.opacity > 0.1 && Math.abs(at(c) - 180) < 300 && c.width < 2) seen.empty++;
      const old = document.querySelector(".big > .gone"), total = document.querySelector(".time").textContent.split("/ ")[1];
      if (old !== gone) (gone = old), (before = then);
      if (old && +getComputedStyle(old).opacity > 0.6 && total !== before) seen.times++;
      then = total;
      if (Math.abs(x - was) > 250 && Math.abs(x - 180) > 200) seen.moves++;
      was = x;
      requestAnimationFrame(look);
    })();
  });
  const look = (f) => o.ui(f), clear = () => o.ui(() => Object.assign(seen, { wrong: 0, empty: 0, times: 0, moves: 0 }));
  let n = 0;
  const skip = async (gaps, more = {}) => { for (const gap of gaps) { await o.play(n % 2 ? "b" : "a", { id: `spotify:track:s${n}`, title: `Song${n}`, album: `Album ${n++ % 4}`, duration: 100000 + n * 7000, position: 0, ...more }); await o.wait(gap); } };
  for (const view of ["big", "middle", "cover"]) {
    await clear(); await skip([150, 350, 500, 650, 800, 200, 1300]); await o.wait(1000);
    const s = await look(() => seen);
    ok(`${view}: no other album's vinyl after fast skips`, s.wrong < 200, JSON.stringify(s));
    ok(`${view}: the total time changes with the name`, !s.times, JSON.stringify(s));
    await clear(); await skip([200, 200, 200]); await o.wait(1300);
    const m = await o.ui(() => [seen.moves, document.querySelector(".big > :last-child").textContent, document.querySelectorAll(".big > span").length, seen.wrong]);
    ok(`${view}: three quick skips are one movement to the last one`, m[0] <= 1 && m[1] === `Song${n - 1}` && m[2] === 1 && m[3] < 200, JSON.stringify(m));
    await tap(); await o.wait(1100);
  }
  for (const gap of [150, 300, 500]) {
    const views = ["", "middle", "1"], view = () => o.ui(() => localStorage.getItem("real-vinyl:phone-cover") || ""), start = await view(), box = () => o.ui(() => { const b = document.querySelector(".rec.now").getBoundingClientRect(); return [b.left, b.top, b.width]; });
    const at = await o.spot();
    await o.page.mouse.click(...at); await o.wait(gap); await o.page.mouse.click(...at); await o.wait(800);
    const then = await box(); await o.wait(400);
    ok(`app: two taps ${gap} ms apart go straight to the last view, as fast as on the lock screen`, (await view()) === views[(views.indexOf(start) + 2) % 3] && String(then) === String(await box()), `${start} ${await view()} ${then} ${await box()}`);
  }
  await tap(); await o.wait(1000); await tap(); await o.wait(1000);
  slow = 900; await clear();
  await o.play("a", { album: "Fresh one", title: "Fresh", id: "spotify:track:fresh", art: "https://appassets.androidplatform.net/cover/1.jpg?new" }); await o.wait(3000);
  ok("a cover that takes longer is never an empty square", !(await look(() => seen.empty)) && (await o.page.textContent(".big > :last-child")) === "Fresh", JSON.stringify(await look(() => seen)));
  slow = 0;
  // The vinyl and the needle keep clear of a long name
  const places = new Set();
  for (const title of ["It's Gettin' Better (Man!!)", "Harder, Better, Faster, Stronger and then a few more words", "505"]) {
    await o.play("a", { title, id: "spotify:track:" + title.length }); await o.wait(2200);
    // Its vinyl may only come out from behind it now
    await o.page.waitForFunction(() => document.querySelector(".rec.now").getBoundingClientRect().bottom > document.querySelector(".cover.now").getBoundingClientRect().bottom + 100); await o.wait(900);
    const [low, name] = await o.ui(() => [Math.max(...[0, 0.5, 1].map((p) => __realVinyl.ui.getNeedle(p).y), document.querySelector(".rec.now").getBoundingClientRect().bottom), document.querySelector(".big > :last-child").getBoundingClientRect().top]);
    ok(`with its cover the vinyl keeps clear of "${title.slice(0, 12)}"`, low < name + 2, `${low} ${name}`);
    places.add(await o.ui(() => [".cover.now", ".rec.now"].map((s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.top, b.width].map(Math.round); }).join()));
    await shot(o, `name-${title.length}`);
  }
  ok("and has the same place and size with each name", places.size === 1, [...places].join(" | "));
  // The lock screens
  await o.ui(() => { Phone.setPhone({ lock: true }); Phone.setMode("lock", true); }); await o.wait(500);
  for (let i = 0; i < 3; i++) {
    await clear(); await skip([150, 350, 650, 300, 1500]); await o.wait(500);
    const s = await look(() => seen), type = (await mode(o)).type.to + 1;
    ok(`lock screen ${type}: no other album's vinyl after fast skips`, s.wrong < 200, JSON.stringify(s));
    await tap(); await o.wait(1100);
  }
  const from = (await mode(o)).type.to;
  await o.ui(() => { window.jumps = []; let was = null; const some = [".rec.now", ".cover.now", ".lock .song", ".lock .name"].map((s) => [...document.querySelectorAll(s)]); (function look() { const now = some.map((all) => { const e = all.reduce((a, b) => (+b.style.opacity > +a.style.opacity ? b : a)), b = e.getBoundingClientRect(); return [+e.style.opacity, b.left, b.top, b.width, b.right]; }), t = performance.now(); if (was && t - was.t < 40) now.forEach((v, i) => { const w = was.now[i]; if ((Math.min(v[4], w[4]) > 0 && Math.abs(v[0] - w[0]) > 0.45) || (v[0] > 0.1 && w[0] > 0.1 && Math.max(Math.abs(v[1] - w[1]), Math.abs(v[2] - w[2])) > 90)) jumps.push([i, ...v, "|", ...w].map((n) => (n.toFixed ? +n.toFixed(2) : n)).join()); }); was = { t, now }; requestAnimationFrame(look); })(); });
  for (const gap of [120, 300, 550]) {
    const start = (await mode(o)).type.to, at = await o.spot(); // the vinyl moves away from under the second one
    await o.page.mouse.click(...at); await o.wait(gap); await o.page.mouse.click(...at); await o.wait(850);
    const { to, time } = (await mode(o)).type;
    ok(`lock screen: two taps ${gap} ms apart go straight to the last one`, to === (start + 2) % 3 && !time, `${from} ${start} ${to} ${time}`);
  }
  for (let i = 0; i < 3; i++) await tap(), await o.wait(150);
  await o.wait(900);
  ok("lock screen: and nothing jumps on the way", !(await o.ui(() => jumps.length)), (await o.ui(() => jumps.slice(0, 6))).join("\n"));
  await finish(o, "skipping");
}
/* What comes next is drawn before it can be seen. Drawn only then, a phone stops for a moment or shows empty shadows. */
async function early() {
  const o = await open();
  await o.play("a"); await o.page.waitForFunction(() => +document.querySelector(".rec.now").style.opacity > 0.99);
  await o.page.click(".controls .choose");
  const crates = () => o.ui(() => __realVinyl.ui.getCrates().filter((k) => k.made));
  await o.page.waitForFunction(() => __realVinyl.ui.getCrates().filter((k) => k.made).length === 9 && __realVinyl.ui.getCrates().every((k) => k.there), null, { timeout: 6000 }).catch(() => {});
  const made = await crates();
  ok("all made-up vinyls are there, before all of them are sharp", made.length === 9 && made.every((k) => k.there) && made.some((k) => !k.sharp), JSON.stringify(made));
  await o.page.waitForFunction(() => __realVinyl.ui.getCrates().filter((k) => k.made && k.sharp).length >= 4, null, { timeout: 20000 }).catch(() => {});
  ok("those at the front get sharp", (await crates()).filter((k) => k.sharp).length >= 4);
  await o.ui(() => Phone.back()); await o.wait(1200);
  // Pictures that take long. A plain black disc in their place was taken for the vinyl itself.
  const slow = await open();
  await slow.play("a"); await slow.page.waitForFunction(() => __realVinyl.ui.engine.getRecords().records.length > 0); await slow.wait(900);
  await slow.ui(() => { const decode = HTMLImageElement.prototype.decode; HTMLImageElement.prototype.decode = async function () { await new Promise((d) => setTimeout(d, 3500)); return decode.call(this); }; });
  await slow.page.click(".controls .choose"); await slow.wait(900);
  await slow.page.mouse.move(180, 480); await slow.page.mouse.down(); await slow.page.mouse.move(180, 660, { steps: 8 }); await slow.page.mouse.up(); await slow.wait(600);
  const inFront = () => slow.ui(() => Math.max(...[...document.querySelectorAll(".deck")].map((c) => (c.width > 1 && +c.style.opacity > 0 ? c.getContext("2d").getImageData(c.width / 2, c.height * 0.72, 1, 1).data[3] : 0))));
  let waiting = 0;
  for (let i = 0; i < 20 && !waiting; i++) waiting = await inFront(), await slow.wait(100);
  await slow.page.waitForFunction(() => __realVinyl.ui.getCrates().filter((k) => !k.made).every((k) => k.there)); await slow.wait(600);
  ok("a vinyl that is still on its way is only hinted at", waiting > 0 && waiting < 70 && (await inFront()) === 255, `${waiting} ${await inFront()}`);
  await finish(slow, "early, slow pictures");
  const words = () => o.ui(() => { const e = document.querySelector(".lyr"), s = getComputedStyle(e); return [s.visibility, +s.opacity, e.inert].join(); });
  const b = await (await o.page.$(".controls .words")).boundingBox();
  ok("the lyrics are not drawn until they are needed", (await words()).startsWith("hidden"), await words());
  await o.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await o.page.mouse.down(); await o.wait(60);
  ok("a finger on their button is enough to draw them", (await words()) === "visible,0.004,true", await words());
  await o.page.mouse.up(); await o.wait(1300);
  ok("then they open", (await words()) === "visible,1,false", await words());
  await finish(o, "early");
}
/* The lock screen's clock: dragged, tapped, another font, and taken from a screenshot */
async function clock() {
  const o = await open(), saved = (key) => o.ui((k) => localStorage.getItem("real-vinyl:phone-clock-" + k), key), size = () => o.ui(() => document.querySelector(".clock .face").getBoundingClientRect().height / 780);
  const digits = () => o.ui(() => document.querySelector(".clock .face").textContent), worn = () => o.page.$$eval(".sample[aria-pressed=true]", (l) => l.map((b) => b.value).join());
  await o.ui(() => { localStorage.setItem("real-vinyl:phone-clock", "2"); Phone.setPhone({ brand: "samsung", h24: true }); });
  ok("a clock that is in use stays as it is", (await saved("font")) === null && (await saved("lines")) === null);
  await o.play("a"); await comes(o, ".rec.now"); await o.wait(800);
  await o.page.click(".gear"); await o.wait(1100); await o.page.click(".change"); await o.wait(1300);
  ok("the clock is shown to change, as large as it was", (await visible(o, ".clock .frame")) && !(await visible(o, ".options")) && Math.abs((await size()) - (150 * 1.4) / 780) < 0.03, await size());
  ok("the fonts that come with the app are there", (await o.page.$$(".sample")).length === 16 && (await worn()) === "" && !!(await last(o, "fonts")));
  await shot(o, "clock");
  const corner = await (await o.page.$(".pull")).boundingBox(), [x, y] = [corner.x + 26, corner.y + 26];
  await o.page.mouse.move(x, y); await o.page.mouse.down(); await o.page.mouse.move(x - 30, y - 60, { steps: 5 }); await o.wait(100);
  const now = await (await o.page.$(".pull")).boundingBox();
  ok("the corner follows the finger", Math.hypot(now.x + 26 - x + 30, now.y + 26 - y + 60) < 22, JSON.stringify(now));
  await o.page.mouse.up();
  const smaller = +(await saved("size"));
  ok("and makes the clock smaller", smaller > 0.8 && smaller < 1.3, smaller);
  await o.page.click(".clock .face"); await o.wait(800);
  ok("a tap puts it in one line", (await saved("lines")) === "1" && (await digits()).includes(":"));
  await shot(o, "clock-one-line");
  await o.page.click(".turn"); await o.wait(800);
  ok("and the button at its corner in two again", (await saved("lines")) === "2" && !(await digits()).includes(":"));
  await o.ui(() => Phone.setFonts([{ id: "inter-latin.woff2", name: "Clock-One" }, { id: "letters", name: "Letters" }, { id: "gone", name: "Gone" }])); await o.wait(500);
  ok("of the phone's fonts only those with digits are added", (await o.page.$$eval(".sample", (l) => l.slice(16).map((b) => b.ariaLabel).join())) === "Clock One");
  await o.page.click(".sample:nth-child(3)"); await o.wait(400);
  ok("a tap on a font puts it on the clock", (await saved("font")) === "own:roboto" && (await worn()) === "own:roboto" && (await o.ui(() => [...document.querySelectorAll(".face")].every((f) => f.style.fontFamily.includes("own:roboto")))));
  // A lock screen with a clock in one line, over a picture
  const picture = await o.ui(async () => {
    const c = Object.assign(document.createElement("canvas"), { width: 1080, height: 2340 }), g = c.getContext("2d"), back = g.createLinearGradient(0, 0, 700, 2340);
    back.addColorStop(0, "#234"); back.addColorStop(1, "#c96"); g.fillStyle = back; g.fillRect(0, 0, 1080, 2340);
    g.fillStyle = "#fff"; g.textAlign = "center"; g.font = '40px Inter'; g.fillText("Mon 28 Dec", 540, 560); g.fillText("du", 90, 70);
    g.font = '260px "phone own:oswald"'; g.fillText("16:21", 540, 480);
    return c.toDataURL("image/png").split(",")[1];
  });
  const give = async (buffer) => { await o.page.setInputFiles("input[type=file] >> nth=1", { name: "shot.png", mimeType: "image/png", buffer }); await o.wait(300); await o.page.waitForFunction(() => !document.querySelector(".clock .shot").disabled); await o.wait(800); };
  await give(Buffer.from(picture, "base64"));
  ok("a screenshot sets the font and the lines", (await saved("font")) === "own:oswald" && (await saved("lines")) === "1" && (await o.page.$eval(".sample", (b) => b.value)) === "own:oswald", (await saved("font")) + " " + (await saved("lines")));
  const like = await o.ui(() => { const g = document.createElement("canvas").getContext("2d"); g.font = '260px "phone own:oswald"'; return g.measureText("1").actualBoundingBoxAscent / 3 / 67.5; });
  ok("and the size", Math.abs(+(await saved("size")) - like) < 0.05, `${await saved("size")} for ${like}`);
  await shot(o, "clock-matched");
  const before = await saved("size");
  await give(file("cover-1.jpg"));
  ok("a picture without a clock changes nothing", (await saved("size")) === before && /No clock/.test(await o.page.textContent(".toast")));
  ok("nothing of it leaves the phone", !o.asked.some((u) => /shot/.test(u)));
  await o.ui(() => Phone.back()); await o.wait(1000);
  ok("Back goes to the settings", (await visible(o, ".options")) && !(await visible(o, ".clock")));
  await o.ui(() => { Phone.back(); Phone.setPhone({ lock: true }); Phone.setMode("lock", true); }); await o.wait(900);
  ok("the lock screen has the same clock", await o.ui(() => { const f = document.querySelector(".lock .face"); return f.textContent.includes(":") && f.style.fontFamily.includes("oswald"); }));
  // A camera that comes down as far as the icons
  const icon = () => o.page.$eval(".lock .enter", (e) => e.getBoundingClientRect().top), high = await icon();
  await o.ui(() => Phone.setRoom(30)); await o.wait(200);
  ok("a small camera moves nothing", (await icon()) === high);
  await o.ui(() => Phone.setRoom(56)); await o.wait(200);
  ok("what is at the top makes room for a large one", (await icon()) >= high + 13, (await icon()) - high);
  await finish(o, "clock");
  // Other phones start with another clock
  for (const [brand, font, lines] of [["Google google", "own:google-sans-flex", "2"], ["samsung samsung", "text", "1"], ["Xiaomi Redmi", "text", "1"], ["OnePlus OnePlus", "own:roboto", "1"]]) {
    const p = await open(undefined, { started: false });
    await p.ui((brand) => Phone.setPhone({ brand, listener: false, overlay: false, lock: false }), brand); await p.wait(300);
    const got = await p.ui(() => ["font", "lines"].map((k) => localStorage.getItem("real-vinyl:phone-clock-" + k)).join());
    ok(`${brand}: the first clock`, got === `${font},${lines}`, got);
    ok(`${brand}: ${/Xiaomi/.test(brand) ? "has" : "doesn't have"} the step for Xiaomi's switches`, (await p.page.isVisible("[data-step=xiaomi]")) === /Xiaomi/.test(brand));
    if (/Xiaomi/.test(brand)) { await p.page.click("[data-step=xiaomi] button"); ok("which opens them", !!(await last(p, "xiaomi")) && (await p.page.$eval("[data-step=xiaomi]", (e) => e.classList.contains("ok")))); }
    await finish(p, brand);
  }
}
/* The music comes from another device, so Spotify on the phone hears of everything late, and a play that follows a pause closely gets lost */
async function remote() {
  const o = await open();
  await o.play("a", { position: 40000 }); await o.page.waitForFunction(() => document.querySelector(".discogs") && +document.querySelector(".rec.now").style.opacity === 1); await o.wait(1500);
  await o.ui((song) => {
    const there = { playing: true, position: Spicetify.Player.getProgress(), at: Date.now() }, LATE = 500;
    let known = true; // whether the phone's Spotify thinks that it plays
    const at = () => there.position + (there.playing ? Date.now() - there.at : 0);
    const tell = (by = 0) => { const s = { ...song, playing: there.playing, position: at() + by, speed: 1 }; setTimeout(() => { known = s.playing; Phone.setState({ ...s, position: s.position + (s.playing ? LATE : 0) }); }, LATE); };
    const set = (more) => { Object.assign(there, { position: at(), at: Date.now() }, more); };
    Android.send = (t) => {
      const m = JSON.parse(t);
      sent.push(m);
      if (m.what === "play" && known) return; // nothing to do, it thinks
      const f = { play: () => set({ playing: true }), pause: () => set({ playing: false }), seek: () => set({ position: m.value }) }[m.what];
      if (f) tell(), setTimeout(() => { f(); tell(); }, LATE);
    };
    window.there = there, window.tellNow = tell;
    // What the page shows, over and over
    window.shown = [];
    setInterval(() => shown.push({ t: Date.now(), at: Spicetify.Player.getProgress(), playing: Spicetify.Player.isPlaying(), line: document.querySelectorAll(".words button.was").length }), 50);
  }, { ...SONGS.a });
  const point = (p) => o.ui((p) => __realVinyl.ui.getNeedle(p), p), from = await point();
  await o.page.mouse.move(from.x, from.y); await o.page.mouse.down();
  for (let i = 1; i <= 8; i++) { const n = await point(0.2 + 0.15 * i / 8); await o.page.mouse.move(n.x, n.y); }
  await o.page.mouse.up();
  const start = await o.ui(() => Date.now());
  await o.wait(5500);
  const after = await o.ui((start) => ({ there: there.playing, all: shown.filter((s) => s.t > start + 100) }), start), least = Math.min(...after.all.map((s) => s.at));
  ok("after moving the arm the other device plays on", after.there && (await last(o, "seek")).value > 60000, JSON.stringify([after.there, await last(o, "seek")]));
  ok("and meanwhile it doesn't look paused", after.all.every((s) => s.playing));
  ok("nor back at the old place", least > (await last(o, "seek")).value - 1600, least);
  await o.page.click(".controls [data-do=toggle]"); await o.wait(3000);
  ok("the pause button still pauses it", await o.ui(() => !there.playing && !Spicetify.Player.isPlaying()));
  await o.page.click(".controls [data-do=toggle]"); await o.wait(5000);
  ok("and play plays", await o.ui(() => there.playing && Spicetify.Player.isPlaying()));
  await o.ui(() => { Object.assign(there, { playing: false, position: there.position + Date.now() - there.at, at: Date.now() }); tellNow(); }); await o.wait(1400);
  ok("a pause on the other device is believed", await o.ui(() => !Spicetify.Player.isPlaying()));
  await o.ui(() => { Object.assign(there, { playing: true, at: Date.now() }); tellNow(); }); await o.wait(1200);
  await o.page.click(".controls .words"); await o.wait(2000);
  const [begin] = await o.ui(() => [Date.now()]);
  for (const by of [700, -900, 500, -1100, 800, -600, 900, -900, 0]) { await o.ui((by) => tellNow(by), by); await o.wait(900); }
  const run = await o.ui((begin) => shown.filter((s) => s.t > begin), begin), back = run.filter((s, i) => i && s.at < run[i - 1].at).length, jumps = run.filter((s, i) => i && s.line < run[i - 1].line).length;
  ok("the lyrics never go back when Spotify's times jump about", !back && !jumps && run.at(-1).line > run[0].line, `${back} ${jumps} ${run[0].line} ${run.at(-1).line}`);
  await finish(o, "remote");
}
/* An album with many real vinyls: the pictures of those far away are given back, and come again */
async function many() {
  const o = await open();
  await o.play("a"); await o.page.waitForFunction(() => document.querySelector(".discogs") && +document.querySelector(".rec.now").style.opacity === 1);
  await o.ui(() => {
    const { engine } = __realVinyl.ui, was = engine.getRecords;
    engine.getRecords = () => { const r = was(), [one] = r.records; return one ? { ...r, records: [...r.records, ...Array.from({ length: 16 }, (_, i) => ({ ...one, key: "x" + i, name: "Vinyl " + i }))] } : r; };
  });
  const front = () => o.ui(() => [...document.querySelectorAll(".kind")].sort((a, b) => b.style.opacity - a.style.opacity)[0].textContent);
  await o.page.click(".choose"); await o.wait(2500);
  const names = [await front()], empty = [];
  for (let i = 0; i < 20; i++) {
    await o.page.mouse.move(180, 440); await o.page.mouse.down(); await o.page.mouse.move(180, 620, { steps: 4 }); await o.page.mouse.up(); await o.wait(1100);
    names.push(await front());
    // The middle of the vinyl in front is seen, on the canvases or as the one that is on
    const seen = await o.ui(() => +document.querySelector(".rec.now").style.opacity > 0.5 || [...document.querySelectorAll(".deck")].some((c) => c.width > 1 && c.getContext("2d").getImageData(c.width * 0.5, c.height * (430 / 780), 1, 1).data[3] > 200));
    if (!seen) empty.push(names.at(-1));
  }
  ok("each pull brings another vinyl, all the way round", new Set(names).size >= 17, names.join());
  ok("none of them is empty", !empty.length, empty.join());
  await o.ui(() => Phone.back()); await o.wait(1300);
  ok("and the main screen has nothing left of them", await o.ui(() => [...document.querySelectorAll(".deck")].every((c) => c.style.visibility === "hidden") && +document.querySelector(".main").style.opacity === 1));
  await finish(o, "many");
}
/* Made-up vinyls: the first picture of each that is seen looks like the finished one */
async function drafts() {
  const o = await open();
  await o.play("a"); await o.page.waitForFunction(() => +document.querySelector(".rec.now").style.opacity === 1);
  await o.page.click(".choose");
  const far = await o.ui(async () => {
    const first = new Map(), done = new Map(), read = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    for (const end = performance.now() + 25000; performance.now() < end && done.size < 4; await new Promise((f) => setTimeout(f, 15)))
      for (const { made, disc, rough } of __realVinyl.ui.getDiscs()) {
        if (disc && rough && !first.has(made)) first.set(made, read(disc));
        if (disc && !rough && !done.has(made)) done.set(made, read(disc));
      }
    return [...first].filter(([made]) => done.has(made)).map(([made, a]) => { const b = done.get(made); let off = a.length === b.length ? 0 : 1e9; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 16) off++; return [made, (100 * off) / a.length]; });
  });
  ok("the first pictures come before the finished ones", far.length >= 4, JSON.stringify(far));
  ok("and look like them", far.every(([, off]) => off < 0.5), JSON.stringify(far));
  await finish(o, "drafts");
}
/* While more real vinyls are looked for, faint ones stand behind the first. With the lyrics the cover is the label of a faint vinyl until the real one is there. */
async function faint() {
  const o = await open(undefined, { black: true });
  await o.play("a"); await o.page.waitForFunction(() => document.querySelector(".discogs") && +document.querySelector(".rec.now").style.opacity === 1); await o.wait(6000);
  await o.ui(() => {
    const { engine } = __realVinyl.ui, was = engine.getRecords;
    Object.assign(window, { count: 1, more: true });
    engine.getRecords = () => { const r = was(), one = r.records.find((k) => k.key === r.now); return { ...r, searching: more, records: [one, { ...one, key: "x1" }, { ...one, key: "x2" }].slice(0, count) }; };
  });
  // How much is drawn above the first vinyl, where the three behind it stand, and where that one is
  const behind = () => o.ui(() => [291, 265, 239].map((y) => Math.max(...[...document.querySelectorAll(".deck")].map((c) => (c.width > 1 ? c.getContext("2d").getImageData(c.width / 2, (c.height * y) / 780, 1, 1).data[3] : 0)))));
  const top = () => o.ui(() => document.querySelector(".rec.now").getBoundingClientRect().top), now = (count, more) => o.ui(([c, m]) => { Object.assign(window, { count: c, more: m }); __realVinyl.ui.refresh(); }, [count, more]);
  await o.page.click(".choose"); await o.wait(1500);
  const first = await behind(), low = await top();
  ok("faint vinyls stand where others may come", first.every((a) => a > 10 && a < 200), String(first));
  await shot(o, "faint-crate");
  await now(2, true); await o.wait(1500);
  const second = await behind();
  ok("a real one takes the place of the first of them", second[0] > 250 && second[1] < 200 && second[2] < 200 && Math.abs((await top()) - low) < 1, String(second));
  await now(3, false); await o.wait(1500);
  const all = await behind();
  ok("and they are gone when nothing more comes", all[0] > 250 && all[1] > 250 && all[2] < 2, String(all));
  await now(1, false); await o.wait(1500);
  const none = await behind();
  ok("one that stays alone goes to the middle", low - (await top()) > 40 && none[2] < 2, `${low} ${await top()} ${none}`);
  await o.ui(() => Phone.back()); await o.wait(1200);

  await o.page.click(".controls .words"); await o.wait(1500);
  await o.page.route("https://api.discogs.com/**", () => {}); // no answer, so it takes a while
  await o.play("b"); await o.wait(1300);
  const alone = await o.ui(() => [".ghost.now", ".cover.label:not(.last)", ".cover.lone", ".rec.now"].map((s) => +document.querySelector(s).style.opacity));
  ok("with the lyrics the cover is the label of a faint vinyl", alone[0] > 0.9 && alone[1] > 0.9 && !alone[2], String(alone));
  await shot(o, "faint-lyrics");
  ok("then its vinyl is there", (await comes(o, ".rec.now")) && !(await o.wait(1200)) && !(await visible(o, ".ghost.now")) && !(await visible(o, ".cover.label:not(.last)")));
  await finish(o, "faint");
}
const parts = { faint, offline, unreachable, retries, silent, words, notes, drafts, many, remote, clock, early, tapping, skipping, covers, mixing, network, dark, sleeping, leaving, start, names, controls, upright: () => lock({ width: 360, height: 780 }, "upright"), sideways: () => lock({ width: 780, height: 360 }, "sideways"), slow, waiting, nothing };
const some = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(parts); // node test/app.mjs controls names: only those
await Promise.all(some.map((name) => parts[name]).map((f) => f().catch((e) => ok(f.name || "lock", false, e.message))));
process.exitCode = bad ? 1 : 0;
