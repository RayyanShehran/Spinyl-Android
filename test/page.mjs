// The app's page in a browser, with made-up songs and made-up answers from Discogs and LRCLIB. No Android, no network.
import { createRequire } from "module";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const { chromium } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url)), web = path.join(here, "../app/src/main/assets/web");
export const file = (n) => fs.readFileSync(path.join(here, "fixtures", n));
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", woff2: "font/woff2", jpg: "image/jpeg" };
export const SONGS = {
  a: { title: "Harbour Lights", artist: "The Demo Band, Guest", album: "Red Album", id: "spotify:track:a1", art: "https://appassets.androidplatform.net/cover/1.jpg", duration: 200000 },
  a2: { title: "Second Song", artist: "The Demo Band", album: "Red Album", id: "spotify:track:a2", art: "https://appassets.androidplatform.net/cover/1.jpg", duration: 180000 },
  b: { title: "Glass Orchard with a very long name that goes on and on", artist: "Other People", album: "Nowhere to be found, the long edition", id: "spotify:track:b1", art: "https://appassets.androidplatform.net/cover/2.jpg", duration: 240000 },
};
const textOf = (id) => ({ 9: "Red Marble", 7: "Red", 5: "", 4: "180 Gram" })[id]; // 5 and 4 are black
export async function open(viewport = { width: 360, height: 780 }, { scale = 1, token = true, delay = 0, lyrics = true, started = true, black = false } = {}) {
  const browser = await chromium.launch(), page = await browser.newPage({ viewport, deviceScaleFactor: scale, hasTouch: true });
  const errors = [], asked = [];
  page.on("pageerror", (e) => errors.length < 3 && errors.push(e.stack));
  page.on("console", (m) => m.type() === "error" && !/404/.test(m.text()) && errors.push(m.text()));
  const cors = { "access-control-allow-origin": "*" };
  await page.route("**/*", async (r) => {
    const u = new URL(r.request().url()), json = (o, status = 200) => r.fulfill({ status, body: JSON.stringify(o), headers: { "content-type": "application/json", ...cors } });
    if (u.host === "appassets.androidplatform.net") {
      const jpg = /cover\/(\d)\.jpg/.exec(u.pathname);
      if (jpg) return r.fulfill({ body: file(`cover-${jpg[1]}.jpg`), contentType: "image/jpeg" });
      // Fonts "on the phone": some of the page's own, and one without digits
      if (u.pathname === "/font/clock") { const id = u.searchParams.get("id"); return id === "gone" ? r.fulfill({ status: 404 }) : r.fulfill({ body: id === "letters" ? file("no-digits.woff2") : fs.readFileSync(path.join(web, "fonts", id)), contentType: "font/woff2" }); }
      const f = path.join(web, u.pathname.replace("/web/", ""));
      return fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[f.split(".").pop()] }) : r.fulfill({ status: 404 });
    }
    asked.push(u.host + u.pathname + u.search);
    if (delay && u.host === "api.discogs.com") await new Promise((d) => setTimeout(d, delay));
    if (u.pathname === "/database/search") return json({ results: u.searchParams.get("artist") === "The Demo Band" ? (black ? [9, 7, 5, 4] : [9, 7]).map((id) => ({ id, title: "The Demo Band - Red Album", community: { have: 100 - id }, formats: [{ name: "Vinyl", text: textOf(id) }] })) : [] });
    if (/^\/releases\//.test(u.pathname)) return json({ uri: "https://www.discogs.com/release/" + u.pathname.split("/").pop(), formats: [{ name: "Vinyl", text: textOf(u.pathname.split("/").pop()) }], images: (/[54]$/.test(u.pathname) ? ["black"] : ["disc", "back"]).map((n) => ({ uri: `https://i.discogs.com/${n}.jpg`, uri150: `https://i.discogs.com/${n}.jpg`, width: 600, height: 600 })) });
    if (u.host === "i.discogs.com") return r.fulfill({ body: file(/back/.test(u.pathname) ? "record-red-back.jpg" : /black/.test(u.pathname) ? "record-black.jpg" : "record-red.jpg"), headers: { "content-type": "image/jpeg", ...cors } });
    if (u.host === "musicbrainz.org") return json({ releases: [] });
    if (u.host === "lrclib.net") return lyrics ? json({ duration: 200, syncedLyrics: Array.from({ length: 40 }, (_, i) => `[${String(i / 12 | 0).padStart(2, 0)}:${String(i % 12 * 5).padStart(2, 0)}.00] ${["Lights across the harbour", "Every boat has gone to sleep", "History doesn't repeat itself but then again it does every single night", "That we never got to keep"][i % 4]}`).join("\n") }) : u.pathname.endsWith("search") ? json([]) : json({}, 404);
    return r.fulfill({ status: 404, headers: cors });
  });
  await page.addInitScript(([token, started]) => {
    if (token) localStorage.setItem("real-vinyl:token", "demo");
    if (started) localStorage.setItem("real-vinyl:phone-started", "1");
    window.sent = [];
    window.Android = { send: (t) => sent.push(JSON.parse(t)) };
  }, [token, started]);
  await page.goto("https://appassets.androidplatform.net/web/index.html");
  await page.waitForFunction(() => sent.some((m) => m.what === "ready"));
  const play = (song, more = {}) => page.evaluate((s) => Phone.setState(s), song && { playing: true, position: 60000, speed: 1, ...SONGS[song], ...more });
  const ui = (f, arg) => page.evaluate(f, arg);
  // A place on the vinyl, or on its cover where that is seen, away from the arm. A tap there goes to the next view.
  const spot = () => ui(() => { const seen = (s) => { const e = document.querySelector(s), b = e.getBoundingClientRect(); return +e.style.opacity > 0.5 && b.right > 40 && b.left < innerWidth - 40 && b; }, b = seen(".cover.now") || seen(".rec.now") || seen(".cover.lone"); return b ? [Math.max(20, b.left + b.width / 2), b.top + b.height / 2] : [180, 250]; });
  const tap = async () => page.mouse.click(...(await spot()));
  return { browser, page, errors, asked, spot, tap, play, ui, wait: (ms) => page.waitForTimeout(ms), sent: () => ui(() => sent) };
}
