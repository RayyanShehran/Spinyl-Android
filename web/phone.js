/* ================================================================== the phone's screens
 * The app and the four lock screen types, from the final design. Both show the same record, cover and arm, so there is one of each
 * and a pose says where they are. Every movement is a number that runs from one value to the next, and the pose follows from those.
 *
 * Lengths are those of a screen of 360 x 780, scaled to the real one. Places are [left, top, width].
 */
const PH_EASE = (u) => ((u = Math.max(0, Math.min(1, u))), u * u * u * (u * (u * 6 - 15) + 10));
const PH_ONWARD = (u) => 1 - (1 - Math.max(0, Math.min(1, u))) ** 3; // for what moves already: it doesn't stop in between
const phMix = (a, b, k) => (typeof a === "number" ? a + (b - a) * k : a.map((v, i) => v + (b[i] - v) * k));
const PH_REST = -0.22; // where the arm waits beside the record, as a share of the song
const PH_PIVOT = [94, 7];
const PH_BACK = 6; // degrees past its rest where the arm asks for the song before
const PH_EDGE = 24; // the strip along the edge of the screen a finger needn't reach
const PH_ARM_SPIN = 100; // degrees the record turns per degree of the arm in the hand
const PH_ZOOM = [0.65, 1, 1.4]; // the sizes of the lock screen's clock that could be chosen before it could be dragged

/* The arm's angle for a share of the song. The pivot may stand anywhere outside the grooves. */
function phArm([px, py], p) {
  const L = RV_GEO.armLength;
  const [dx, dy] = [px - 50, 50 - py];
  const d = Math.hypot(dx, dy);
  const r = 50 * (RV_GEO.grooveOuter + (RV_GEO.grooveInner - RV_GEO.grooveOuter) * p);
  return ((Math.atan2(dx, dy) - Math.acos(Math.max(-1, Math.min(1, (d * d + L * L - r * r) / (2 * d * L))))) * 180) / Math.PI;
}

/* The other way round: the share of the song at an angle. Below 0 the needle is beside the grooves, above 1 over the label. */
function phShare([px, py], angle) {
  const a = (angle * Math.PI) / 180, L = RV_GEO.armLength;
  const r = Math.hypot(px - Math.sin(a) * L - 50, py + Math.cos(a) * L - 50) / 50;
  return (RV_GEO.grooveOuter - r) / (RV_GEO.grooveOuter - RV_GEO.grooveInner);
}

const PH_DAY = '<span></span><span class=charge role=img hidden><svg viewBox="0 0 22 22" width=21 height=21><circle cx=11 cy=11 r=9.100 stroke-width=2.300 opacity=.28 /><circle class=left cx=11 cy=11 r=9.100 stroke-width=2.300 pathLength=100 transform="rotate(-90 11 11)"/><path class="f hub" fill-rule=evenodd /></svg><span></span></span>';
/* The clock has hours over minutes, like the one on a Samsung, or both in one line. The date and the battery are below. */
const PH_CLOCK = { width: 118, height: 150, digit: 67.5, widest: 57, day: 33 };
const phClock = (one) => (one ? { width: 270, height: PH_CLOCK.digit } : PH_CLOCK);
const phLargest = (one) => (one ? 1.15 : 1.4), PH_SMALLEST = 0.5;
/* Where everything is on lock screen type i (0 to 2) with a clock of size z, in one line or two. Everything makes room for the clock.
 * clock: [left, top, width, size] */
function phLock(up, i, z, one) {
  const { width, height } = phClock(one);
  if (!up) z = Math.min(z, one ? [0.7, 0.65, 1.15][i] : 1.2); // or there is no room for it beside the vinyl, or below it
  const middle = (height) => (360 - height) / 2, tall = height * z + PH_CLOCK.day;
  const L = { pivot: PH_PIVOT };
  if (up) {
    const under = 85 + tall, wide = (593 - under) / 1.66;
    L.away = [-wide - 50, under + 12, wide]; // straight out to the left, so the cover never passes the clock
    L.clock = [0, 85, 360, z];
    if (i === 0) {
      const room = 580 - under, s = Math.min(330, room - 40);
      Object.assign(L, { record: [(356 - s) / 2, under + 0.55 * (room - s), s], song: [580, 180] });
    } else if (i === 1) {
      const s = wide;
      Object.assign(L, { record: [(360 - s) / 2, under + 12 + 0.66 * s, s], pivot: [98, 84], cover: [(360 - s) / 2, under + 12, s], song: [634, Math.max(180, s)] });
    } else {
      const d = under - 268;
      Object.assign(L, { record: [-164 + 0.6 * d, 352 + d, 480 - 0.6 * d], name: [0, under + 8] });
    }
    return L;
  }
  const side = (560 - 95.2) / 1.66;
  L.away = [-side - 60, middle(side), side];
  if (i === 0) {
    const wide = Math.max(110, width * z), x = 66 + wide, s = Math.min(312, 520 - x);
    Object.assign(L, { record: [(x + 520 - s) / 2, middle(s) + 8, s], clock: [36, middle(tall), wide, z], song: [546, 144, 20, 200, 0] });
  } else if (i === 1) {
    // A column of its own: the clock, the name and the line are centered on each other
    const x = 554, s = (560 - 95.2) / 1.66, y = middle(tall + 78);
    Object.assign(L, { record: [36 + 0.66 * s, middle(s), s], pivot: [100, 8], cover: [36, middle(s), s], clock: [x, y, 200, z], song: [x, y + tall + 12, 19, 176, 1] });
  } else {
    const y = middle(tall + 48);
    Object.assign(L, { record: [-96, 30, 430], clock: [410, y, 330, z], name: [410, y + tall + 6] });
  }
  return L;
}
/* The same for the app: the record alone, with its cover, above the list of vinyls, under the lyrics, and beside them */
const PH_APP = { alone: [-92, 84, 372], middle: [29, 140, 302], cover: [60, 94, 240], under: [66, 238, 228], list: [14, 304, 332], settings: [-25, 604, 410], low: [7, 512, 326], edge: [-50, 37, 300], whole: [44, 34, 262] };

/* The three colors that the app takes from an album's cover: a light one for its text and icons, a dark one to write on that, and a
 * very dark one for the sheets. `art` and `ground` are the pixels of the cover and of its blurred background. */
const PH_LCH = {
  of(r, g, b) {
    const [R, G, B] = [r, g, b].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, z = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, z), Math.atan2(z, a), 0.2126 * R + 0.7152 * G + 0.0722 * B];
  },
  rgb(L, C, h) {
    for (;; C *= 0.93) { // less color until a screen can show it
      const a = C * Math.cos(h), z = C * Math.sin(h);
      const l = (L + 0.3963377774 * a + 0.2158037573 * z) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * z) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * z) ** 3;
      const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
      if (C < 0.002 || rgb.every((v) => v > -0.002 && v < 1.002)) return rgb.map((v) => Math.round(255 * ((v = Math.max(0, Math.min(1, v))) <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)));
    }
  },
};
/* The colors to choose from for the clock and the text. They stay the same with every album, only "auto" doesn't. */
const PH_TINTS = { white: [255, 255, 255], yellow: [255, 224, 102], orange: [255, 190, 122], pink: [255, 183, 206], purple: [212, 190, 255], blue: [158, 210, 255], green: [158, 232, 180] };
function phColors(art, ground, chosen) {
  const side = Math.sqrt(ground.length / 4);
  let [a, z, n, lights] = [0, 0, 0, []];
  for (let i = 0; i < ground.length; i += 4) {
    const [, C, h, light] = PH_LCH.of(ground[i], ground[i + 1], ground[i + 2]);
    const [x, y] = [((i / 4) % side) / side, Math.floor(i / 4 / side) / side];
    if (x > 0.25 && x < 0.75 && y > 0.15 && y < 0.88) lights.push(light);
    if (x > 0.3 && x < 0.7 && y > 0.5 && y < 0.85) a += C * Math.cos(h), z += C * Math.sin(h), n++; // behind the song's name and the buttons
  }
  const deep = Math.hypot(a, z) / n, way = Math.atan2(z, a);
  const bins = Array.from({ length: 24 }, () => [0, 0, 0, 0]); // of hues: how much, and the average direction and strength
  const count = (C, h, much) => {
    // Colors that stand out from what is behind the text count more
    const w = C * much * (1.1 - Math.cos(h - way) * Math.min(1, deep * 20)), bin = bins[Math.floor((h / Math.PI + 1) * 12) % 24];
    bin[0] += w; bin[1] += w * Math.cos(h); bin[2] += w * Math.sin(h); bin[3] += w * C;
  };
  for (let i = 0; i < art.length; i += 4) {
    const [L, C, h] = PH_LCH.of(art[i], art[i + 1], art[i + 2]);
    if (C > 0.02) count(C, h, L ** 5); // light ones first
  }
  // The background shows the cover's colors stronger than the cover itself does
  for (let i = 0; i < ground.length; i += 4) {
    const [, C, h] = PH_LCH.of(ground[i], ground[i + 1], ground[i + 2]);
    if (C > 0.02) count(C, h, 0.1);
  }
  const around = bins.map((_, k) => [23, 0, 1].reduce((sum, d) => sum.map((v, i) => v + bins[(k + d) % 24][i]), [0, 0, 0, 0]));
  const best = around.reduce((a, b) => (b[0] > a[0] ? b : a)), much = Math.min(1, best[0] / (art.length / 4) / 0.004);
  const hue = Math.atan2(best[2], best[1]), strong = (best[3] / (best[0] || 1)) * much;
  // It can be read on nearly all of the background: lighter first, and if white isn't enough the background gets darker
  const behind = lights.sort((p, q) => p - q)[Math.floor(lights.length * 0.95)], enough = (rgb, by = 1) => (PH_LCH.of(...rgb)[3] + 0.05) / (behind * by + 0.05) >= 4.5;
  let L = 0.9, light = PH_LCH.rgb(L, Math.min(0.11, 1.2 * strong), hue);
  while (!enough(light) && L < 0.985) light = PH_LCH.rgb((L += 0.01), Math.min(0.11, 1.2 * strong), hue);
  const auto = light;
  if (chosen) light = chosen;
  let shade = 0; // of black over the background, in the way a screen mixes them
  while (!enough(light, (1 - shade) ** 2.2) && shade < 0.7) shade += 0.02;
  return { auto, light, ink: PH_LCH.rgb(0.27, Math.min(0.05, deep), way), shade };
}

/* A song's name in the app: one line of up to 56, two of up to 36 where one would be smaller than 40, or three of 26 where even two
 * would be smaller than that. So the vinyl above has the same place with every name. Gives its lines and size, or no lines if even
 * three have to be cut off. */
const PH_NAMES = new Map(), PH_FONT = "800 100px Figtree, Inter, system-ui, sans-serif";
function phName(text) {
  if (PH_NAMES.has(text)) return PH_NAMES.get(text);
  const pen = document.createElement("canvas").getContext("2d");
  pen.font = PH_FONT;
  pen.letterSpacing = "-3px";
  const wide = (lines) => Math.max(...lines.map((l) => pen.measureText(l).width)), words = text.trim().split(/\s+/);
  const cuts = (w, n) => (n === 1 ? [[w.join(" ")]] : w.slice(1).flatMap((_, i) => cuts(w.slice(i + 1), n - 1).map((rest) => [w.slice(0, i + 1).join(" "), ...rest])));
  let best = { size: 0 };
  if (words.length < 25) for (const n of [1, 2, 3]) {
    const all = cuts(words, n);
    if (!all.length) break;
    const lines = all.reduce((a, b) => (wide(b) <= wide(a) ? b : a)), size = Math.min([56, 36, 26][n - 1], 31200 / wide(lines));
    if (size > best.size) best = { lines, size };
    if (size >= [40, 26, 0][n - 1]) break;
  }
  if (best.size < 26) best = { lines: null, size: 26 };
  PH_NAMES.set(text, best);
  return best;
}

/* A vinyl's name: on one line as large as it fits, else on two smaller ones. What is longer still ends in dots. Either way it is in the
 * middle of the same place, so the space above and below it stays even. */
function phKindSize(text) {
  const pen = document.createElement("canvas").getContext("2d"), words = text.trim().split(/\s+/);
  for (let size = 36; size > 18; size--) {
    pen.font = PH_FONT.replace("100px", `${size}px`);
    pen.letterSpacing = `${-0.025 * size}px`;
    let lines = 1, line = "", fits = true;
    for (const word of words) {
      const more = line ? `${line} ${word}` : word;
      if (pen.measureText(more).width <= 318) { line = more; continue; }
      fits &&= pen.measureText(word).width <= 318;
      if (line) lines++;
      line = word;
    }
    if (fits && (lines === 1 || (lines === 2 && size <= 22))) if (lines === 2 || size >= 24) return { size, lines };
  }
  return { size: 19, lines: 2 };
}

/* A digit's sides: how far its ink is from the left and the right of its own box, from top to bottom, as shares of the height of a 0 */
const PH_DIGITS = new Map();
function phDigits(font) {
  if (PH_DIGITS.has(font)) return PH_DIGITS.get(font);
  const pen = Object.assign(document.createElement("canvas"), { width: 200, height: 150 }).getContext("2d", { willReadFrequently: true });
  pen.font = `100px "${font}"`;
  const tall = pen.measureText("0").actualBoundingBoxAscent || 70, all = {};
  for (const c of "0123456789:") {
    const { actualBoundingBoxLeft: l, actualBoundingBoxRight: r } = pen.measureText(c), wide = l + r;
    pen.clearRect(0, 0, 200, 150);
    pen.fillText(c, 20 + l, 20 + tall);
    const { data } = pen.getImageData(0, 0, 200, 150), left = [], right = [];
    let ink = 0;
    for (let i = 0; i < 24; i++) {
      const y = Math.round(20 + (tall * (i + 0.5)) / 24);
      let a = -1, b = -1;
      for (let x = 0; x < 200; x++) if (data[(y * 200 + x) * 4 + 3] > 127) { if (a < 0) a = x; b = x; ink++; }
      left.push(a < 0 ? 0.4 : Math.max(0, (a - 20) / tall));
      right.push(a < 0 ? 0.4 : Math.max(0, (20 + wide - 1 - b) / tall));
    }
    all[c] = { l, wide, left, right, ink: ink / 24 / wide };
    if (c === ":") { const m = pen.measureText(c); all[c].middle = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2; }
  }
  // The space between two digits looks the same when there is as much room between their sides on average, not between their boxes. A 1
  // has little ink there, so it goes closer. Two zeros give the measure, and in a thin font they are further apart.
  const room = (a, b, gap) => a.right.reduce((sum, r, i) => sum + Math.min(0.3, r + b.left[i] + gap), 0) / 24;
  const apart = 0.16 - 0.14 * Math.min(0.7, all[0].ink), wanted = room(all[0], all[0], apart);
  const gap = (a, b) => { if (a === ":" || b === ":") return 2 * apart * tall; let g = 0.8 * apart; while (g < 0.15 && room(all[a], all[b], g) < wanted) g += 0.005; return g * tall; };
  const digits = { tall, all, gap, widest: Math.max(...[..."0123456789"].map((c) => all[c].wide)) };
  if ([...document.fonts].some((f) => f.family.replace(/"/g, "") === font && f.status === "loaded")) PH_DIGITS.set(font, digits);
  return digits;
}
/* Draws the time in the svg `el`, hours over minutes or both in one line, each line in the middle and all digits as high as Samsung's.
 * Returns how wide it is. */
function phFace(el, hours, minutes, font, one) {
  const { digit, widest } = PH_CLOCK, { width, height } = phClock(one), { tall, all, gap, widest: most } = phDigits(font);
  const size = digit / tall, rows = one ? [`${hours}:${minutes}`] : [hours, minutes];
  const lines = rows.map((row) => { const digits = [...row], gaps = digits.map((c, i) => (i ? gap(digits[i - 1], c) : 0)); return { digits, gaps, long: size * digits.reduce((sum, c, i) => sum + gaps[i] + all[c].wide, 0) }; });
  const narrow = Math.min(1, widest / (size * most), one ? width / lines[0].long : 1);
  el.style.fontFamily = `"${font}"`;
  el.setAttribute("width", width);
  el.setAttribute("height", height);
  el.setAttribute("viewBox", `0 0 ${width} ${height}`);
  el.innerHTML = lines.map(({ digits, gaps, long }, y) => {
    let x = width / 2 - (narrow * long) / 2;
    return digits.map((c, i) => {
      x += narrow * size * gaps[i];
      const at = x + narrow * size * all[c].l;
      x += narrow * size * all[c].wide;
      // The colon belongs to the small letters in most fonts. Here it is halfway up the digits.
      return `<text font-size="${(100 * size).toFixed(2)}" transform="translate(${at.toFixed(2)} ${(c === ":" ? digit / 2 + size * all[c].middle : y ? height : digit).toFixed(2)}) scale(${narrow.toFixed(4)} 1)">${c}</text>`;
    }).join("");
  }).join("");
  return narrow * Math.max(...lines.map((l) => l.long));
}

const PH_ICONS = {
  player: '<path d="M17.300 5.700A9 9 0 1 0 19.800 9.500"/><circle cx=11.300 cy=12.500 r=1.700 /><path d="M21 3.200L19 11.500l-3.200 3.300"/><circle class=f cx=21 cy=3 r=1.200 />',
  prev: '<path class=f d="M19 5v14L8 12z"/><rect class=f x=5 y=5 width=2.4 height=14 rx=1 />',
  next: '<path class=f d="M5 5v14l11-7z"/><rect class=f x=16.6 y=5 width=2.4 height=14 rx=1 />',
  pause: '<rect class=f x=6 y=4.5 width=4 height=15 rx=1.4 /><rect class=f x=14 y=4.5 width=4 height=15 rx=1.4 />',
  play: '<path class=f d="M7.5 4.6v14.8a.8.8 0 0 0 1.2.7l11.6-7.400a.8.8 0 0 0 0-1.400L8.700 3.900a.8.8 0 0 0-1.200.7z"/>',
  lyrics: '<path d="M4 6h16M4 11h11M4 16h14"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', out: '<path d="M8 16L17 7M9.500 7H17v7.500"/>', up: '<path d="M6 14.5l6-6 6 6"/>',
  on: '<path d="M9 5.500l6.500 6.500L9 18.500"/>',
  disc: '<circle cx=12 cy=12 r=9 /><circle cx=12 cy=12 r=2.6 />', find: '<circle cx=10.500 cy=10.500 r=6 /><path d="M15 15l5 5"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx=15 cy=7 r=2.200 /><circle cx=9 cy=17 r=2.200 />',
  photo: '<rect x=3 y=4 width=18 height=16 rx=2 /><path d="M4 17l5-5 4 4 3-3 4 4"/>', lines: '<path d="M4 8.500h16M7 15.500h10"/>', check: '<path d="M5 12.5l4.6 4.6L19 7.5" stroke-width=2.4 />',
};
const phIcon = (name, size = 24) => `<svg viewBox="0 0 24 24" width=${size} height=${size} aria-hidden=true>${PH_ICONS[name]}</svg>`;
const phEl = (html) => {
  const box = document.createElement("div");
  box.innerHTML = html.trim();
  return box.firstElementChild;
};
/* The link to Discogs along the edge of the vinyl. It stands still while that turns. The wide line under it is for the finger. */
const PH_NOTICE = "This application uses Discogs' API but is not affiliated with, sponsored or endorsed by Discogs. 'Discogs' is a trademark of Zink Media, LLC."; // Discogs asks for these words
const phAround = (name) => `<a class="credit around" aria-label="Data provided by Discogs"><svg width=360 height=780><path id=around-${name} /><text><textPath href="#around-${name}" startOffset="50%">Data provided by Discogs</textPath></text></svg></a>`;
const phTime = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;

const PH_WAITS = {
  offline: "No internet. The real vinyl loads once you're back online.",
  wifi: "Waiting for Wi-Fi. You can allow any network in Settings.",
  dead: "You're connected, but there's no internet. Spinyl keeps trying.",
  busy: "Discogs is busy. Spinyl keeps trying.",
  failed: "Discogs isn't answering. Spinyl keeps trying.",
  token: "Discogs didn't accept your token. Add a new one in Settings.",
};
const PH_XIAOMI = /xiaomi|redmi|poco/i;
function createPhoneUI(engine) {
  const player = Spicetify.Player;
  const phone = window.Phone;
  const unseen = () => document.hidden || !!phone.dark; // so a change needs no movement
  const settings = engine.settings;
  const root = document.createElement("div");
  root.id = "ph";
  root.innerHTML = `
    <div class=world>
      <div class=bgs></div><div class=shade></div><div class=darker></div>
      <div class="rec last"><div class=disc><canvas></canvas><div class=sheen></div></div></div>
      <div class="rec now"><div class=disc><div class=sheen></div></div><div class=dim></div></div><div class=others></div>
      <div class="ghost last"></div><div class="ghost now"></div>
      <canvas class="cover last"></canvas><canvas class="cover now"></canvas><canvas class="cover lone"></canvas><canvas class="cover label"></canvas>
      <div class=arm></div>
    </div>
    <div class="stage app">
      <div class=soft></div>
      <div class=main>
        <button class=open>Open Spotify ${phIcon("out", 16)}</button>
        <button class=gear aria-label=Settings>${phIcon("settings", 26)}</button>
        <button class=vinyl aria-label="Show or hide the cover"></button>
        <b class=big></b>
        <div class=about><span class=album></span><span class=time></span></div>
        <div class=line role=slider aria-label="Place in the song" tabindex=0><div class=bar><i></i></div></div>
        <div class=controls><button class=choose aria-label="Choose vinyl">${phIcon("disc", 28)}</button><button data-do=back aria-label="Previous song">${phIcon("prev", 28)}</button><button data-do=toggle aria-label="Play or pause"></button><button data-do=next aria-label="Next song">${phIcon("next", 28)}</button><button class=words aria-label=Lyrics>${phIcon("lyrics", 28)}</button></div>
      </div>
      <div class=empty><b>Nothing is playing</b><span>Play something in Spotify to see its vinyl here.</span><button class=open>Open Spotify ${phIcon("out", 16)}</button></div>
      <div class="page pick" role=dialog aria-label="Choose vinyl"><h2>Choose vinyl</h2>
        <div class=which><button value=0>Real<i class=waits></i></button><button value=1>Made up</button></div>
        <p class=nothing></p><p class=nothing></p>
        <button class=field aria-label="Use this vinyl"></button><button class=again>Try again</button>
        <div class=kinds></div><div class=tones role=group aria-label="Color of the vinyl"></div><a class=credit>Data provided by Discogs</a>
        <button class=find><i>${phIcon("find", 22)}</i>Find a photo</button><button class=mine></button><button class=close aria-label=Close>${phIcon("close", 26)}</button></div>
      ${phAround("app")}
      <div class="page options" role=dialog aria-label=Settings><h2>Settings</h2>
        <div class=set>Lock screen<div data-key=lock><button value=1>On</button><button value=0>Off</button></div></div>
        <div class=set>Clock on the lock screen<div><button class=change aria-label="Change the clock"><svg></svg>${phIcon("on", 22)}</button></div></div>
        <div class=set>Tonearm<div data-key=arm><button value=silver>Silver</button><button value=graphite>Graphite</button></div></div>
        <div class=set>Look for new vinyls on<div data-key=search><button value=wifi>Wi-Fi</button><button value=any>Any network</button></div></div>
        <div class=set>Clock and text<div class=tints data-key=tint><button value=auto aria-label="Matches the album">A</button>${Object.entries(PH_TINTS).map(([name, rgb]) => `<button value=${name} aria-label="${name[0].toUpperCase() + name.slice(1)}" style="--tone:rgb(${rgb.join()})"></button>`).join("")}</div></div>
        <p class=small>${PH_NOTICE}</p><a class=credit>Data provided by Discogs</a><button class=token></button><button class=close aria-label=Close>${phIcon("close", 26)}</button>
      </div>
      <div class="page clock" role=dialog aria-label="Clock on the lock screen"><i class=ring></i>
        <button class=frame><svg class=face></svg><span class=day>${PH_DAY}</span></button><button class=turn aria-label="Clock in one line or two"><svg viewBox="0 0 24 24" width=13 height=13></svg></button><button class=pull aria-label="Size of the clock"><svg viewBox="0 0 24 24" width=13 height=13><path d="M9 4H4v5M15 20h5v-5M4.500 4.500l15 15"/></svg></button>
        <div class=strip role=group aria-label="Font of the clock"></div>
        <button class=shot>${phIcon("photo", 20)}Match a screenshot</button><button class=use>Done</button>${phAround("clock")}</div>
      <form class="page key" role=dialog aria-label="Discogs token"><h2>Discogs token</h2>
        <p>Most record photos come from Discogs, which needs a free token. Open its settings, choose <b>Generate new token</b>, copy it and paste it here. It stays on this phone and goes only to Discogs.</p>
        <button type=button class=site>Open Discogs settings ${phIcon("out", 16)}</button>
        <input type=password autocomplete=off autocapitalize=off spellcheck=false placeholder="Paste the token" aria-label="Discogs token"><button class=save>Save</button>
        <p class=small>${PH_NOTICE}</p><a class=credit>Data provided by Discogs</a><button type=button class=close aria-label=Close>${phIcon("close", 26)}</button></form>
      <div class=setup><h1>Spinyl</h1><p>The real record of the album you play, spinning with the music.</p>
        <div class=step data-step=listener><b>See what Spotify plays</b><span>Turn on notification access for Spinyl. Android only tells apps with that access what is playing. Spinyl reads nothing else from your notifications.</span><button>Turn on</button><button class=blocked>It's greyed out</button></div>
        <div class=step data-step=overlay><b>Show the lock screen</b><span>Let Spinyl appear on top of other apps, so it can open when the screen turns off.</span><button>Turn on</button></div>
        <div class=step data-step=xiaomi hidden><b>Allow it on your Xiaomi</b><span>Turn on “Show on Lock screen” and “Display pop-up windows while running in the background”. Without them the lock screen can't open.</span><button>Open</button></div>
        <div class=step data-step=token><b>Find more records</b><span>Add a free Discogs token. Without it only the Cover Art Archive is searched, and far fewer albums have a photo there.</span><button>Add token</button></div>
        <button class=done>Start</button></div>
    </div>
    <div class="stage lyr tall">
      <button class=vinyl aria-label="Close the lyrics"></button><div class="words large"></div><p class=none></p>
      <div class=names><b class=title></b><span class=album></span></div>${phAround("tall")}
    </div>
    <div class="stage lyr wide">
      <button class=vinyl aria-label="Size of the vinyl"></button><div class="words large"></div><div class=words></div><p class=none></p>
      <div class=names><b class=title></b><span class=album></span></div><button class=leave aria-label="Close the lyrics">${phIcon("lyrics", 22)}</button>${phAround("wide")}
    </div>
    <div class="stage lock">
      <svg class=face width=${PH_CLOCK.width} height=${PH_CLOCK.height}></svg><div class=day>${PH_DAY}</div>
      ${["", " centered"].map((c) => `<div class="song${c}"><b class=title></b><span class='album artist'></span><div class=bar><i></i></div></div>`).join("")}
      <div class=name><b class=title></b><span class="album artist"></span></div>
      <button class=enter aria-label="Open Spinyl">${phIcon("player", 22)}</button>
      ${phAround("lock")}
    </div>
    <div class=toast role=status></div>`;
  document.body.append(root);
  const $ = (s, from = root) => from.querySelector(s);
  const all = (s, from = root) => [...from.querySelectorAll(s)];
  const [world, app, tall, lyr, lock] = [".world", ".app", ".tall", ".wide", ".lock"].map((s) => $(s));
  const [lastRec, nowRec] = all(".rec"), others = $(".others"), [lastCover, nowCover, lone, label] = all(".cover"), [lastGhost, nowGhost] = all(".ghost");
  const nowDisc = $(".disc", nowRec), lastCanvas = $("canvas", lastRec);
  const before = document.createElement("canvas"); // what the record showed until now, to fade from
  before.className = "before";
  nowDisc.prepend(engine.element, before);

  /* ---- the arm ---- */
  const arm = $(".arm");
  const layer = ([l, t, w, h], extra = 0) => {
    const img = document.createElement("img");
    img.alt = "";
    img.style.cssText = `width:${w + 2 * extra}%;height:${h + 2 * extra}%;transform-origin:${((extra - l) / (w + 2 * extra)) * 100}% ${((extra - t) / (h + 2 * extra)) * 100}%`;
    arm.append(img);
    return { img, l: l - extra, t: t - extra };
  };
  const { arm: ARM, base: BASE, shadowPad } = RV_GEO;
  const parts = [layer(BASE, shadowPad), layer(BASE), layer(BASE), layer(ARM, shadowPad), layer(ARM), layer(ARM)]; // silver, and graphite over it
  parts[0].img.src = RV_SPRITES.baseShadow;
  parts[3].img.src = RV_SPRITES.armShadow;
  [[1, RV_SPRITES.silver.base], [2, RV_SPRITES.graphite.base], [4, RV_SPRITES.silver.arm], [5, RV_SPRITES.graphite.arm]].forEach(([n, src]) => { parts[n].img.src = src; });
  parts[0].img.style.opacity = 0.5;
  function drawArm(box, pivot, angle, lift) {
    place(arm, box, 480);
    parts.forEach(({ img, l, t }, n) => {
      const high = n === 3 ? lift * 1.6 : 0; // the shadow drifts away from a lifted arm
      const [dx, dy] = [[3, 3.6], [0, 0], [0, 0], [1.4 + high, 1.8 + high * 1.25], [0, 0], [0, 0]][n];
      img.style.left = `${pivot[0] + l + dx}%`;
      img.style.top = `${pivot[1] + t + dy}%`;
      if (n > 2) img.style.transform = `rotate(${angle.toFixed(3)}deg) scale(${n > 3 ? 1 + lift * 0.012 : 1})`;
    });
    parts[3].img.style.opacity = 0.5 - lift * 0.16;
    for (const n of [2, 5]) show(parts[n].img, value("graphite"));
  }

  /* ---- movements ---- */
  const moves = {}; // name -> { from, to, start, time }
  const ON_THE_WAY = 700; // ms from another tap on the way to the last view, in the app and on the lock screen
  const NEXT = Infinity; // as a start: with the next frame, so a slow one before it takes nothing away from the movement
  const value = (name) => {
    const m = moves[name];
    if (!m) return 0;
    return phMix(m.from, m.to, m.time ? m.ease((clock - m.start) / m.time) : 1);
  };
  const running = (name) => !!moves[name]?.time && clock < moves[name].start + moves[name].time;
  const go = (name, to, time = 0, ease = PH_EASE) => {
    if (moves[name]?.to === to && time) return;
    clock = performance.now();
    moves[name] = { from: time ? value(name) : to, to, start: NEXT, time, ease };
    draw();
  };
  const jump = (name, to) => go(name, to, 0);
  let clock = performance.now();
  let frame = 0;
  const draw = () => { frame ||= requestAnimationFrame(step); };

  /* ---- what is shown ---- */
  let mode = "app"; // or "lock"
  let has = { listener: true, overlay: true, lock: false, h24: true }; // what Android says
  let sheet = null;
  let lyricsOn = false;
  let ready = 0; // while the lyrics or the main screen are drawn ahead, before they can be seen
  let side = 0; // 1 while the phone lies on its side, and the lyrics with it
  const lyricsAre = (on) => { lyricsOn = on; tall.inert = !on || !!side; lyr.inert = !on || !side; app.inert = on; };
  lyricsAre(false);
  let type = { from: 0, to: 0, time: 0 }; // at: where everything was when another tap came on the way, and `seen` is how clearly its text was
  let song = null; // the one that plays
  let albumShown = ""; // the album whose cover is on screen
  let photoSeen = "";
  let zoom = 1;
  let topRoom = 0;
  let up = true; // whether the lock screen is upright
  const look = (key, other) => settings.get("phone-" + key) || other;
  // The lock screen's clock: how large, and whether it is in one line. Dragging and tapping it moves these two, for the picture of it in the app.
  const inOne = () => settings.get("phone-clock-lines") === "1";
  const sizeOf = () => Math.max(PH_SMALLEST, Math.min(phLargest(inOne()), +settings.get("phone-clock-size") || PH_ZOOM[look("clock", 1)] || 1));
  jump("size", sizeOf());
  jump("one", +inOne());
  jump("whole", +(look("lyrics", "edge") === "whole"));
  jump("vinyl", 0);
  jump("armed", 0);
  for (const name of ["held", "pick0", "pick1", "crate", "dip", "more", "lone"]) jump(name, 0);
  jump("joined", 1);
  jump("opening", 1);
  jump("slide", 1);
  jump("left", 1);
  jump("way", 1);
  jump("side", 0);
  jump("place", 1);

  /* ---- the pose, from all the numbers ---- */
  const place = (el, [x, y, s], own) => { el.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${(s / own).toFixed(5)})`; };
  const centered = (box, upright) => [box[0] - (upright ? 180 : 390), box[1] - (upright ? 390 : 180), box[2]];
  const lift = { from: PH_REST, start: 0, time: 0, over: false, at: PH_REST };
  const share = () => Math.max(0, Math.min(1, player.getProgress() / (player.getDuration() || 1)));
  // It waits on its rest while the music is paused and until there is a record to play
  const armTo = () => (drag ? (drag.arm === undefined ? drag.share : drag.arm - 0.12 * value("nudge")) : player.isPlaying() && moves.vinyl.to === 1 && !leaving && !(asking && performance.now() < asking) ? share() : PH_REST);
  function armNow() {
    const to = armTo();
    if (lift.time) {
      const k = (clock - lift.start) / lift.time;
      if (k < 1) {
        const e = PH_EASE(k), high = Math.sin(Math.PI * e), p = phMix(lift.from, to, e);
        lift.at = lift.over ? p * (1 - high) - 0.3 * high : p;
        return [lift.at, Math.max(high, 0.6 * value("held"))];
      }
      lift.time = 0;
    }
    if (Math.abs(to - lift.at) > 0.012 && !drag) {
      Object.assign(lift, { from: lift.at, start: clock, time: 900, over: false });
      draw();
      return [lift.at, 0.6 * value("held")];
    }
    lift.at = to;
    return [to, 0.6 * value("held")];
  }
  let asking = 0; // until then the arm waits for the song that was asked for
  const ask = () => { asking = performance.now() + 2500; setTimeout(draw, 2510); };
  const swing = () => Object.assign(lift, { from: lift.at, start: NEXT, time: 900, over: true }); // off the record and back onto it

  /* Choosing: two record crates next to each other, one with the real vinyls and one with those made up from the cover. In each the one
   * in front stands before the others. `pick0` and `pick1` are the numbers of those in front, with everything between two of them while
   * they move, and `crate` is the crate that is on the screen. The next one comes when the one in front goes down, where it fades away.
   * After the last one comes the first again, so these numbers go on in both directions. */
  const LONE = 52; // how much higher a real vinyl stands when no others are behind it: in the middle between its name and the buttons
  const APART = 372, BEHIND = 3; // from crate to crate, and how many are seen behind the one in front
  let kinds = []; // the vinyls to choose from, see fillList: each has its `crate` and its number `n` in there
  let worn = null; // the one that is on
  let tone = 0; // the number of the cover's color that the made-up ones have, and
  let wornTone = 0; // that of the one that is on
  const isWorn = (k) => k === worn && (!k.made || tone === wornTone); // in another color it isn't the record that is on
  let carried = null; // the one that was just chosen: its picture is on the record, in `before`, until the engine has it
  const inCrate = (c) => kinds.filter((k) => k.crate === c);
  const sizes = [0, 0]; // how many each crate has
  const around = (x, size) => ((x % size) + size) % size;
  const wrap = (d, size) => (size > 1 ? around(d + 1, size) - 1 : d);
  const depth = (k) => wrap(k.n - value("pick" + k.crate), sizes[k.crate]); // 0 in front, more behind it, less than 0 on the way down
  const frontOf = (c, by = 0) => inCrate(c)[sizes[c] > 1 ? around(Math.round(moves["pick" + c].to) + by, sizes[c]) : Math.round(moves["pick" + c].to) + by];
  const turnTo = (k) => { const at = moves["pick" + k.crate].to, size = sizes[k.crate]; return size > 1 ? at + around(k.n - at + Math.floor(size / 2), size) - Math.floor(size / 2) : k.n; }; // the short way round
  const aside = (c) => (c - value("crate")) * APART;
  // While a search starts over nothing is on, and the last vinyl is still there
  const inUse = () => { const crate = onDisc?.made ? 1 : 0; return worn || { crate, n: value("pick" + crate) }; };
  function pickBox(k, h, d = depth(k)) {
    const front = 1 - Math.min(1, Math.abs(d)), [, top, size] = PH_APP.list, back = Math.min(BEHIND + 1, Math.max(0, d));
    const s = (size - 18 * back) * (1 - 0.045 * value("dip") * front);
    return [180 + aside(k.crate) - s / 2, top - (k.crate ? 0 : LONE * value("lone")) - 26 * back + 230 * Math.min(1, Math.max(0, -d)) + (size - 18 * back - s) / 2 + 760 * (1 - h), s];
  }
  /* Where a vinyl is seen, as { d: how deep, a: how clearly }. In a small crate the one that goes down already comes back behind the
   * others. When more vinyls were found, those that get another place go over to it. */
  function placesOf(k) {
    if (Math.abs(aside(k.crate)) >= 360) return [{ d: depth(k), a: 0 }];
    const all = (d, size) => {
      const behind = (d) => 1 - Math.min(1, Math.max(0, d - BEHIND)), list = [{ d, a: d <= -1 ? 0 : d < 0 ? 1 - PH_EASE((-d - 0.35) / 0.65) : behind(d) }];
      if (size > 1 && d < 0) list.push({ d: d + size, a: Math.min(-d, behind(d + size)) });
      return list;
    };
    const now = all(depth(k), sizes[k.crate]), j = value("joined");
    if (j >= 1 || !k.was) return now;
    const was = all(wrap(k.was.n - value("pick" + k.crate) + k.was.by, k.was.size), k.was.size), same = (p, list) => list.some((o) => Math.abs(o.d - p.d) < 0.01);
    return [...now.map((p) => (same(p, was) ? p : { d: p.d, a: p.a * j })), ...was.filter((p) => !same(p, now)).map((p) => ({ d: p.d, a: p.a * (1 - j) }))];
  }
  const seenIn = (k) => Math.max(...placesOf(k).map((p) => p.a));

  function pose() {
    const [at, high] = armNow(), k = value("opening");
    if (mode === "lock") return poseLock(at, high);
    const q = poseApp(at, high);
    if (k >= 1) return q;
    // The lock screen turns into the app: the same vinyl goes over to its place there
    const from = poseLock(at, high);
    // A cover that only one of them has goes straight out to the left, or comes in from there
    if (!q.covered) q.cover = [q.cover[0], from.cover[1], from.cover[2]]; else if (!from.covered) from.cover = [q.cover[0] - 400, q.cover[1], q.cover[2]];
    for (const name of ["record", "pivot", "cover", "covered", "angle"]) q[name] = phMix(from[name], q[name], k);
    return q;
  }
  function poseLock(at, high) {
    const p = at, e = value("type"), z = sizeOf(), one = inOne();
    const [a, b] = [phLock(up, type.from, z, one), phLock(up, type.to, z, one)], mid = type.at?.up === up ? type.at : null;
    if (a.song && mid?.song) a.song = mid.song;
    const was = mid || { record: centered(a.record, up), pivot: a.pivot, cover: centered(a.cover || a.away, up), covered: +!!a.cover, angle: phArm(a.pivot, p) };
    return {
      a, b, e, p, high, up, half: up ? 180 : 390, turn: 0,
      record: phMix(was.record, centered(b.record, up), e), pivot: phMix(was.pivot, b.pivot, e), cover: phMix(was.cover, centered(b.cover || b.away, up), e),
      bare: up ? 0 : 1, covered: phMix(was.covered, +!!b.cover, e), angle: phMix(was.angle, phArm(b.pivot, p), e),
    };
  }
  /* Where the first lock screen has its clock and its vinyl, also on the way from two lines to one */
  function clockPose() {
    const z = value("size"), [two, one] = [phLock(true, 0, z, false), phLock(true, 0, z, true)], k = value("one");
    return { z, k, record: phMix(two.record, one.record, k), clock: two.clock, tall: z * phMix(PH_CLOCK.height, PH_CLOCK.digit, k) + PH_CLOCK.day };
  }
  /* The vinyl's place with the lyrics. The page turns around the middle of the screen, but the vinyl goes straight along it to its next
     place: turned with the page, it swung out over the edge. So its way is worked out on the screen, and then put into the turned page. */
  function besideLyrics(above, r, w, turn) {
    if (!r) return above;
    const middle = ([x, y, s]) => [x + s / 2, y + s / 2, s];
    const [x, y, s] = middle(centered(phMix(PH_APP.edge, PH_APP.whole, value("whole")), false)), way = value("way"), wide = [-y * way, x * way, s];
    const [a, b, size] = phMix(middle(above), phMix(middle(centered(PH_APP.low, true)), wide, w), r), t = (turn * Math.PI) / 180;
    return [a * Math.cos(t) + b * Math.sin(t) - size / 2, b * Math.cos(t) - a * Math.sin(t) - size / 2, size];
  }
  function poseApp(at, high) {
    const [c, h, r, w] = [value("cover"), value("list"), value("lyrics"), value("side")], V = (box) => centered(box, true);
    const cover = PH_APP.cover, [, y, s] = cover;
    const set = value("options"), on = c * (1 - h) * (1 - set), off = Math.max(PH_EASE(h * 2), PH_EASE(set * 2) * (1 - PH_EASE(value("clock") * 2 - 1))); // the arm is away while a vinyl is chosen and in the settings
    const above = phMix(phMix(phMix(phMix(phMix(V(PH_APP.alone), V(PH_APP.middle), value("middle")), V(PH_APP.under), c), V(pickBox(inUse(), 1)), h), V(PH_APP.settings), set), V(clockPose().record), value("clock")), p = phMix(at, -0.3, off), turn = 90 * r * w * value("way");
    const record = besideLyrics(above, r, w, turn);
    return {
      p, high, record, up: true, bare: r * w, half: phMix(180, 390, r * w), turn, r, w, h, set, off,
      pivot: phMix(phMix(PH_PIVOT, [98, 84], on), PH_PIVOT, r), angle: phMix(phMix(phArm(PH_PIVOT, p), phArm([98, 84], p), on), phArm(PH_PIVOT, p), r),
      // With the lyrics and over the list there is no room for the cover, so it goes out again. Sideways the edge is further away.
      cover: phMix([phMix(-510, -470 - s, r * w), y - 390, s], V(cover), on * (1 - r)), covered: on * (1 - r),
    };
  }

  /* Where a record of the same size would be if its cover is alone: in the middle, and beside the text if the screen is sideways */
  function pastDisc({ record: [x, y, s], bare }) {
    const size = Math.min(s, 375), side = 0.4 * size;
    return [phMix(0, Math.max(x + s / 2, side - 360), bare) - size / 2, y + (s - size) / 2, size];
  }

  let drawn = null; // the arm as it was last drawn, for the finger
  const show = (el, op) => {
    el.style.opacity = op.toFixed(3);
    el.style.visibility = op >= 0.004 ? "visible" : "hidden";
  };
  function step(now) {
    frame = 0;
    clock = now;
    const armed = +(!!song && moves.vinyl.to === 1); // there is no arm beside a cover that is alone
    if (moves.armed.to !== armed) go("armed", armed, armed ? 700 : 400);
    for (const m of [...Object.values(moves), lift]) if (m.start === NEXT) m.start = now;
    const q = pose(), d = value("vinyl"), s = value("slide"), fade = value("photo");
    const scale = mode === "lock" && !up ? Math.min(innerWidth / 780, innerHeight / 360) : Math.min(innerWidth / 360, innerHeight / 780);
    world.style.transform = `rotate(${q.turn.toFixed(3)}deg) scale(${scale})`;
    for (const el of [app, tall, lock]) el.style.transform = `translate(-50%,-50%) scale(${scale})`;
    lyr.style.transform = `translate(-50%,-50%) rotate(${90 * value("way")}deg) scale(${scale})`;
    // What is at the top goes further down where a camera would be over it
    const low = up ? Math.max(0, (topRoom - (innerHeight - 780 * scale) / 2) / scale - 42).toFixed(1) : "0";
    if (root.dataset.low !== low) (root.dataset.low = low), root.style.setProperty("--low", `${low}px`);
    lock.classList.toggle("side", !up);
    lock.style.width = up ? "360px" : "780px";
    lock.style.height = up ? "780px" : "360px";
    root.classList.toggle("side", mode === "lock" && !up);

    // While a new album comes in from the right, the last one goes out to the left. Back to the song before it is the other way round.
    const box = q.record, beside = (b, by) => [b[0] + by, b[1], b[2]];
    // The cover on its own is in the middle, and the record comes out from under it
    const middle = (b, d) => { const by = (1 - d) * 0.33 * box[2] * q.covered; return q.up && !(mode === "lock" && !up) ? [b[0], b[1] + by, b[2]] : [b[0] + by, b[1], b[2]]; };
    const down = (q.r || 0) * (1 - (q.w || 0)), bare = phMix(pastDisc(q), box, down), below = (cover, d) => phMix(phMix(bare, box, d), phMix(cover, box, d), q.covered);
    // `left` is for the last album what `vinyl` is for this one: a record that was still coming out from under its cover goes on with that
    const cover = middle(q.cover, d), under = below(cover, d), l = value("left"), oldCover = middle(q.cover, l), old = below(oldCover, l);
    const inside = (b) => [b[0] + 0.1 * b[2], b[1] + 0.1 * b[2], 0.8 * b[2]]; // a cover in the place of a record
    // Below the lyrics a square would be cut off by the screen's edge. There it is the round label of a faint vinyl instead.
    const inner = (b) => [b[0] + 0.33 * b[2], b[1] + 0.33 * b[2], 0.34 * b[2]];
    // Both go the same way, so they never meet: just far enough for what is seen of them. A cover on its own is narrower than a record.
    const sides = (b, cover, d) => { const a = phMix(inside(b), b, d), c = q.covered ? cover : a; return [Math.min(a[0], c[0]), Math.max(a[0] + a[2], c[0] + c[2])]; };
    const [come, gone] = [sides(under, cover, d), sides(old, oldCover, l)], ahead = way > 0 ? Math.max(gone[1] + q.half, q.half - come[0]) : Math.max(q.half - gone[0], come[1] + q.half);
    const by = ahead + (q.covered || mode === "lock" ? 40 : phMix(40, 10, Math.min(d, l))), goes = -by * s * way, comes = by * (1 - s) * way;
    place(nowRec, beside(under, comes), 300);
    show(nowRec, Math.min(1, d * phMix(2, 6, q.covered)) * (q.h > 0 && worn ? phMix(1, isWorn(worn) ? placesOf(worn)[0].a : 0, q.h) : 1));
    place(nowCover, beside(cover, comes), 300);
    show(nowCover, q.covered > 0 && (song || nowCover.dataset.has) ? 1 : 0); // there is no picture until the first song
    place(lone, beside(inside(under), comes), 300);
    const alone = song ? Math.min(1, (1 - d) * 1.4) * (1 - Math.min(1, q.covered * 3)) * (1 - (q.h || 0)) : 0;
    show(lone, alone * (1 - down));
    for (const [el, b] of [[nowGhost, under], [label, inner(under)]]) place(el, beside(b, comes), 300), show(el, alone * down);
    const arriving = drawOthers(q);
    // Not hidden while they wait, or a phone would only draw them once they have to move
    const waits = s >= 1 && d >= 1 && !q.h ? 0.004 : 0;
    const faint = down > 0.5, lonely = Math.min(1, (1 - l) * 1.4);
    show(lastRec, s < 1 ? Math.min(1, l * phMix(2, 6, q.covered)) : waits);
    show(lastCover, s < 1 ? (q.covered > 0 ? 1 : lonely) : q.covered && waits);
    show(lastGhost, s < 1 && faint ? lonely : 0);
    if (waits) place(lastRec, box, 300), place(lastCover, q.cover, 300);
    if (s < 1) {
      place(lastRec, beside(old, goes), 300);
      lastCover.classList.toggle("label", faint);
      place(lastCover, beside(faint ? inner(old) : q.covered ? oldCover : inside(old), goes), 300);
      place(lastGhost, beside(old, goes), 300);
      $(".disc>canvas", lastRec).style.transform = `rotate(${lastAngle + (lastTurns ? ((now - lastSince) / 1000) * SPIN : 0)}deg)`;
    }
    show(before, 1 - fade);
    if (fade < 1) before.style.transform = `rotate(${engine.getAngle()}deg)`;
    drawArm(box, q.pivot, q.angle, q.high);
    drawn = { box, pivot: q.pivot, angle: q.angle, scale, turn: q.turn };
    show(arm, song ? value("armed") * (1 - (q.off || 0)) : 0);
    const opening = value("opening");
    show(world.children[2], value("darker"));
    if (root.classList.contains("opening")) {
      const k = running("opening") ? (now - moves.opening.start) / moves.opening.time : 1;
      lock.style.opacity = k < 1 ? 1 - PH_EASE(k / 0.4) : "";
      app.style.opacity = k < 1 ? PH_EASE((k - 0.45) / 0.55) : "";
      if (k >= 1) root.classList.remove("opening");
    }
    mode === "lock" ? drawLock(q) : drawApp(q);
    drawPlace();
    const busy = Object.keys(moves).some(running) || lift.time > 0 || arriving || (q.h > 0 && player.isPlaying());
    if (!busy) settle(scale * box[2]);
    if (type.time && !running("type")) { type = { from: type.to, to: type.to, time: 0 }; jump("type", 0); }
    if (busy) draw();
  }
  // At rest the record gets exactly as many pixels as it has on the screen
  let fitted = 0;
  function settle(width) {
    if (Math.abs(width - fitted) < 1 || !width) return;
    fitted = width;
    engine.fit(width);
  }

  /* The vinyls of the crates are drawn on two canvases, one below the record and one above it. As elements of their own, each with its
   * turning picture, shadow and shading, they had to be painted anew in every frame. A phone can't keep up with that, and shows black tiles. */
  const decks = [-1, 1].map((z) => {
    const el = document.createElement("canvas");
    el.className = "deck";
    el.style.zIndex = z;
    others.append(el);
    return { el, pen: null, list: [] };
  });
  let looks = null; // what all vinyls have in common: { size, shadow, sheen }
  const across = () => Math.round(PH_APP.list[2] * unit() * devicePixelRatio);
  function looksOf(size) {
    if (looks?.size === size) return looks;
    const k = size / 300, pad = Math.ceil(40 * k), make = (width, draw) => { const c = document.createElement("canvas"); c.width = c.height = width; draw(c.getContext("2d")); return c; };
    const round = (x, at) => { x.beginPath(); x.arc(at, at, size / 2, 0, 7); };
    const shadow = make(size + 2 * pad, (x) => {
      const at = pad + size / 2;
      for (const [dx, dy, blur, dark] of [[4, 7, 18, 0.42], [0, 0.5, 1, 0.6]]) {
        Object.assign(x, { shadowColor: `rgb(0 0 0 / ${dark})`, shadowBlur: blur * k, shadowOffsetX: dx * k + 2 * size, shadowOffsetY: dy * k });
        x.save(); x.translate(-2 * size, 0); round(x, at); x.fill(); x.restore();
      }
      x.shadowColor = "transparent";
      x.globalCompositeOperation = "destination-out";
      round(x, at); x.fill();
    });
    const sheen = make(size, (x) => {
      const g = x.createConicGradient(-Math.PI * 0.75, size / 2, size / 2);
      for (const [at, color] of [[0, "255 250 242 / .07"], [0.09, "255 250 242 / 0"], [0.41, "235 242 255 / 0"], [0.5, "235 242 255 / .05"], [0.59, "235 242 255 / 0"], [0.91, "255 250 242 / 0"], [1, "255 250 242 / .07"]]) g.addColorStop(at, `rgb(${color})`);
      x.fillStyle = g; round(x, size / 2); x.fill();
    });
    return (looks = { size, shadow, sheen, pad });
  }
  /* A picture, or the address of one, cut to the circle, as large as it is on the screen */
  async function discOf(from, size = across()) {
    const img = typeof from === "string" ? Object.assign(new Image(), { src: from }) : from;
    await img.decode?.();
    const c = document.createElement("canvas"), x = c.getContext("2d");
    c.width = c.height = Math.max(1, size); // an empty canvas can't be drawn
    x.imageSmoothingQuality = "high";
    x.beginPath(); x.arc(size / 2, size / 2, size / 2, 0, 7); x.clip();
    x.drawImage(img, 0, 0, size, size);
    img.close?.();
    return c;
  }
  function drawOthers({ h = 0 }) {
    const shade = (d) => 0.14 * h * Math.min(BEHIND, Math.max(0, d)), angle = (engine.getAngle() * Math.PI) / 180;
    $(".dim", nowRec).style.opacity = shade(depth(inUse())).toFixed(3);
    for (const deck of decks) deck.list = [];
    let arriving = false;
    for (const k of kinds) for (const [i, { d, a }] of placesOf(k).entries()) {
      const front = Math.abs(d) < 0.5, there = k.disc ? Math.min(1, (clock - k.since) / 250) : 0;
      const seen = h > 0 && !(isWorn(k) && !i) ? a * (k.failed && !front ? 0 : 1) * (k === worn ? h : 1) : 0;
      if (seen <= 0.004) continue;
      const waits = (1 - there) * Math.max(0, 1 - Math.abs(d)); // only the one in front is seen before its picture is there
      if (!there && !waits) continue;
      arriving ||= (there > 0 && there < 1) || (!k.disc && waits > 0 && !k.failed);
      // Those in front of the one that is on are above it, the others below
      decks[+(inUse().crate === k.crate && d < depth(inUse()))].list.push({ k, d, seen, there, waits, box: centered(pickBox(k, h, d), true) });
    }
    // While more real ones are looked for, faint ones stand where they will be. Each goes as a real one comes there.
    const more = Math.abs(aside(0)) < 360 ? h * value("more") : 0;
    for (let d = 1; more > 0 && d <= BEHIND; d++) {
      const here = (k, i) => (isWorn(k) && !i ? 1 : k.disc ? Math.min(1, (clock - k.since) / 250) : 0);
      const taken = Math.max(0, ...inCrate(0).flatMap((k) => placesOf(k).map((p, i) => p.a * here(k, i) * Math.max(0, 1 - Math.abs(p.d - d)))));
      arriving = true; // they get softly brighter and darker
      if (taken < 1) decks[+(inUse().crate === 0 && d < depth(inUse()))].list.push({ d, faint: more * (1 - taken), box: centered(pickBox({ crate: 0 }, h, d), true) });
    }
    const px = unit() * devicePixelRatio, [wide, high] = [innerWidth, innerHeight].map((n) => Math.round(n * devicePixelRatio));
    for (const deck of decks) {
      const { el, list } = deck;
      show(el, list.length ? 1 : 0);
      if (!list.length) { if (h <= 0 && el.width > 1) el.width = el.height = 1; continue; }
      if (el.width !== wide || el.height !== high) {
        el.width = wide; el.height = high;
        el.style.cssText += `;left:${-wide / px / 2}px;top:${-high / px / 2}px;width:${wide / px}px;height:${high / px}px`;
      }
      const pen = (deck.pen ||= el.getContext("2d")), { shadow, sheen, size, pad } = looksOf(across());
      pen.setTransform(1, 0, 0, 1, 0, 0);
      pen.clearRect(0, 0, wide, high);
      for (const { k, d, seen, there, waits, faint, box: [x, y, s] } of list.sort((a, b) => b.d - a.d)) {
        const half = size / 2, all = (s * px) / size, dark = shade(d);
        pen.setTransform(all, 0, 0, all, wide / 2 + (x + s / 2) * px, high / 2 + (y + s / 2) * px);
        if (faint) {
          const now = faint * (0.8 + 0.2 * Math.sin(clock / 320 - d));
          pen.globalAlpha = now; pen.drawImage(shadow, -half - pad, -half - pad);
          pen.beginPath(); pen.arc(0, 0, half, 0, 7);
          pen.globalAlpha = faint; pen.globalCompositeOperation = "destination-out"; pen.fill(); // the ones behind it don't shine through
          pen.globalCompositeOperation = "source-over"; pen.fillStyle = pen.strokeStyle = "#fff"; pen.lineWidth = half / 100;
          pen.globalAlpha = now * (0.24 - 0.05 * d); pen.fill();
          pen.globalAlpha = now * 0.3; pen.stroke();
          pen.fillStyle = "#000";
          continue;
        }
        const round = (alpha, r = half) => { pen.globalAlpha = seen * alpha; pen.beginPath(); pen.arc(0, 0, r, 0, 7); pen.fill(); };
        if (waits) { // still on its way: only where it will be, softly brighter and darker, so it isn't taken for a black vinyl
          pen.fillStyle = "#fff";
          const soft = waits * (k.failed ? 0.08 : 0.1 + 0.04 * Math.sin(clock / 320));
          round(soft); round(soft, 0.34 * half);
          pen.fillStyle = "#000";
        }
        if (!there) continue;
        pen.globalAlpha = seen * there;
        pen.drawImage(shadow, -half - pad, -half - pad);
        if (k.disc) {
          pen.globalAlpha = seen * there;
          pen.rotate(angle);
          pen.drawImage(k.disc, -half, -half, size, size);
          pen.rotate(-angle);
          pen.drawImage(sheen, -half, -half);
        }
        if (dark > 0) round(dark * there);
      }
    }
    return arriving;
  }
  function drawApp({ r = 0, w = 0, h = 0, set = 0, record }) {
    const upright = 1 - PH_EASE(r / 0.4), key = value("key"), clocks = value("clock"), later = (x) => PH_EASE((x - 0.5) * 2), first = (x) => 1 - PH_EASE(x * 2);
    // The words, and the main screen on the way back, are drawn before they can be seen. Drawn only then, they stopped everything for a moment.
    const early = (op, soon) => Math.max(op, soon || ready ? 0.004 : 0);
    show($(".main", app), song ? early(upright * first(h) * first(set), r > 0 && r < 1) : 0);
    show($(".soft", app), song ? upright * first(h) * first(set) : 0);
    show($(".empty", app), !song && !setupOpen ? upright * first(h) * first(set) * first(key) : 0);
    show($(".pick", app), later(h));
    show($(".options", app), PH_EASE((set - 0.62) / 0.38) * first(key) * first(clocks) * (sheet === "clock" && atStart ? 0 : 1));
    drawFrame(later(clocks), record);
    show($(".key", app), later(key));
    show($(".setup", app), first(key));
    // While choosing, the link is there for every photo from Discogs on the screen, also behind another one
    const here = root.classList.contains("discogs") ? 1 : 0, close = (c) => 1 - Math.min(1, Math.abs(aside(c)) / 360);
    const near = h > 0 ? Math.max(0, ...kinds.map((k) => (k.link ? seenIn(k) * close(k.crate) : 0))) : 0;
    const view = moves.cover?.to ? "cover" : moves.middle?.to ? "middle" : "alone";
    putAround($(".app > .around"), record, AROUND[view][!song ? 2 : highName ? 1 : 0], still("cover", "middle", "options", "list", "lyrics"), view === "cover");
    show($(".app > .credit"), !setupOpen ? 0.8 * upright * first(set) * first(h) * here : 0);
    if (h > 0) {
      for (const k of kinds) {
        const d = depth(k);
        show(k.text, (1 - PH_EASE(Math.abs(d) * 2)) * close(k.crate));
        k.text.style.transform = `translate(${aside(k.crate).toFixed(2)}px,${(-12 * d).toFixed(2)}px)`;
      }
      const c = value("crate") < 0.5 ? 0 : 1, front = frontOf(c), credit = $(".credit", $(".pick"));
      show(credit, 0.8 * near);
      if (near > 0) credit.dataset.url = (front?.link ? front : kinds.find((k) => k.link && seenIn(k) > 0) || front)?.link || "";
      show($(".tones"), $(".tones").childElementCount > 1 ? close(1) : 0);
      const label = front ? `Use this vinyl: ${front.name}, ${front.made ? "made up" : "real"}, ${front.n + 1} of ${inCrate(c).length}${isWorn(front) ? ", in use" : ""}` : "";
      if (field.ariaLabel !== label) field.ariaLabel = label;
      all(".which button", app).forEach((b, c) => { b.style.opacity = (0.38 + 0.62 * close(c)).toFixed(3); });
      all(".nothing", app).forEach((el, c) => { show(el, inCrate(c).length || (onDisc && inUse().crate === c) ? 0 : close(c)); el.style.transform = `translateX(${aside(c).toFixed(2)}px)`; });
      show(again, ["dead", "busy", "failed"].includes(waits) ? +all(".nothing", app)[0].style.opacity : 0);
    }
    // Each way of holding the phone has its own words. Those of the other one go before these come.
    const read = PH_EASE((r - 0.6) / 0.4);
    show(tall, early(read * (1 - PH_EASE(w / 0.55)), r > 0));
    show(lyr, r > 0 ? Math.max(0.004, read * PH_EASE((w - 0.45) / 0.35)) : 0);
    if (r > 0) {
      const calm = still("lyrics", "side", "whole");
      putAround($(".around", tall), record, AROUND.low, calm);
      putAround($(".around", lyr), record, AROUND[moves.whole.to ? "whole" : "edge"], calm, false, false, 9);
    }
    // The lyrics are larger beside the big vinyl. On the way to the other size they go, and come back at their next place. The others are
    // drawn as well, too faint to be seen: drawn only then, they stopped the vinyl for a moment.
    const whole = value("whole"), there = running("whole") ? PH_EASE(Math.abs(2 * whole - 1) * 1.6 - 0.6).toFixed(3) : "1", edge = whole < 0.5;
    if (lyr.classList.contains("edge") !== edge) lyr.classList.toggle("edge", edge);
    words.boxes.slice(0, 2).forEach((box, i) => {
      const seen = edge === !i ? String(Math.max(0.004, there)) : "0.004", rest = i !== moves.whole.to;
      if (box.style.opacity !== seen) box.style.opacity = seen;
      if (box.inert !== rest) box.inert = rest;
    });
    for (const el of lyrText) if (el.style.opacity !== there) el.style.opacity = there;
  }

  /* ---- the link along the edge of the vinyl ---- */
  // Where its middle is, in degrees clockwise from the right: with a name in one line, in two, and with "Nothing is playing", then with
  // the lyrics. On the lock screen there is one for each type, upright and sideways. The arm
  // never reaches it, wherever it is: waiting beside the vinyl, in the song or in the hand. Under a cover it is smaller, to stay clear of
  // that one's corner too.
  const AROUND = { alone: [62, 62, 30], middle: [128, 150, 150], cover: [155, 155, 150], low: -131, edge: -92, whole: 158 }, AROUND_LOCK = [[146, 154, -70], [138, 62, -92]];
  function putAround(el, [x, y, s], angle, calm = true, small = false, tall = true, gap = 7) {
    el.classList.toggle("away", !calm); // it goes while the vinyl moves, and comes back where that stops
    if (!calm) return;
    el.classList.toggle("small", small);
    const top = angle < 0, r = s / 2 + (top ? gap : 15), [cx, cy] = [x + (tall ? 180 : 390) + s / 2, y + (tall ? 390 : 180) + s / 2], half = 70 / r, long = 80 / r; // the path is a little longer than the words, or a wider font loses a letter
    let middle = (angle * Math.PI) / 180;
    // On the left it stays on the screen
    if (middle > Math.PI / 2 && cx - r < 14) middle = Math.min(middle, Math.acos((14 - cx) / r) - half);
    const at = (a) => `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`, ends = [at(middle - long), at(middle + long)];
    const d = top ? `M${ends[0]}A${r} ${r} 0 0 1 ${ends[1]}` : `M${ends[1]}A${r} ${r} 0 0 0 ${ends[0]}`, path = $("path", el);
    if (path.getAttribute("d") !== d) path.setAttribute("d", d);
  }
  const still = (...names) => !["slide", "vinyl", "photo", "opening", ...names].some(running);

  /* ---- the picture of the lock screen's clock, to drag and tap ---- */
  const frameEl = $(".clock .frame", app), pull = $(".clock .pull", app), turn = $(".clock .turn", app), ring = $(".clock .ring", app), shownFace = $(".clock .face", app), shownDay = $(".clock .day", app);
  let faceLong = 0, dayLong = 0, atStart = false;
  function drawFrame(op, seen) {
    show($(".clock", app), op);
    if (op <= 0.004) return;
    putAround($(".clock .around", app), seen, AROUND_LOCK[0][0], still("options", "clock"));
    const { z, k, record, clock: [, top], tall } = clockPose(), wide = Math.max(faceLong * z, dayLong) + 36, box = phClock(k >= 0.5);
    if (shownFace.dataset.one !== String(k >= 0.5)) drawClock();
    frameEl.style.transform = `translate(${(180 - wide / 2).toFixed(2)}px,${top - 14}px)`;
    frameEl.style.width = `${wide.toFixed(2)}px`;
    frameEl.style.height = `${(tall + 24).toFixed(2)}px`;
    // One layout goes, and the other comes
    shownFace.style.opacity = PH_EASE(Math.abs(2 * k - 1)).toFixed(3);
    shownFace.style.transform = `translate(${((wide - box.width * z) / 2).toFixed(2)}px,14px) scale(${z.toFixed(4)})`;
    shownDay.style.transform = `translate(${((wide - dayLong) / 2).toFixed(2)}px,${(tall - PH_CLOCK.day + 21).toFixed(2)}px)`;
    turn.style.transform = `translate(${(180 - wide / 2 - 26).toFixed(2)}px,${(top + tall - 16).toFixed(2)}px)`;
    turn.firstChild.innerHTML = k < 0.5 ? '<rect x=1.500 y=7.500 width=21 height=9 rx=2 />' : '<rect x=4 y=2 width=16 height=8 rx=2 /><rect x=4 y=14 width=16 height=8 rx=2 />'; // what a tap on it makes
    pull.style.transform = `translate(${(180 + wide / 2 - 26).toFixed(2)}px,${(top + tall - 16).toFixed(2)}px)`;
    show(ring, song ? 0 : 1);
    place(ring, record, 300);
  }

  /* ---- the lock screen's text ---- */
  const face = $(".face", lock), dayEl = $(".day", lock), songs = all(".song", lock), nameEl = $(".name", lock);
  const put = (el, x, y, width, op, size = 1) => {
    show(el, op);
    if (op <= 0.004) return;
    el.style.width = `${width}px`;
    el.style.transform = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) scale(${size.toFixed(4)})`;
  };
  function putClock([x, y, width, size], op) {
    const box = phClock(inOne());
    put(face, x + (width - box.width * size) / 2, y, box.width, op, size);
    put(dayEl, x, y + box.height * size + 7, width, op);
  }
  function putSong(el, at, op) {
    if (op <= 0.004) return show(el, 0);
    const [x, y, size, bar, middle] = up ? [0, at[0], 20, at[1], 1] : at; // middle: 0 at the left, 1 centered
    put(el, x, y, up ? 360 : 200, op);
    el.style.setProperty("--size", `${size}px`);
    const line = $(".bar", el);
    line.style.width = `${bar}px`;
    line.style.left = `${(((up ? 360 : 200) - bar) / 2) * middle}px`;
    // On its way from one to the other: the text is centered in one of them only
    const by = up ? 0 : middle - +(el === songs[1]);
    for (const text of [$(".title", el), $(".artist", el)]) {
      const shift = by && ((200 - textWidth(text, size)) / 2) * by;
      text.style.transform = shift ? `translateX(${shift.toFixed(2)}px)` : "";
    }
  }
  const widths = new WeakMap();
  function textWidth(el, size) {
    const text = el.dataset.text, seen = widths.get(el), own = el.matches(".title") ? size : 1;
    if (seen?.text === text) return Math.min(200, seen.wide * own);
    const range = document.createRange(), scale = lock.getBoundingClientRect().width / lock.offsetWidth;
    range.selectNodeContents(el.lastElementChild);
    const wide = Math.max(0, ...[...range.getClientRects()].map((r) => r.width)) / scale / own;
    widths.set(el, { text, wide });
    return Math.min(200, wide * own);
  }
  // How clearly the clock is seen while it goes and comes back
  const faceSeen = (k, e) => (type.faceKept ? phMix(type.faceKept, 1, e) : k < 0.5 ? (type.face ?? 1) * (1 - PH_EASE(k / 0.3)) : PH_EASE((k - 0.68) / 0.32));
  const typeShare = () => (type.time ? Math.max(0, Math.min(1, (clock - moves.type.start) / type.time)) : 1);
  function drawLock({ a, b, e, record }) {
    const [f, t] = [type.from, type.to], k = typeShare(), seen = type.seen ?? 1;
    const out = f === t ? 0 : seen * (1 - PH_EASE(k / 0.3)), come = f === t ? 1 : type.kept ? phMix(type.kept, 1, e) : PH_EASE((k - 0.68) / 0.32); // never on top of the vinyl on its way
    // Upright the clock stays where it is. Sideways it goes and comes back at its next place.
    if (f === t || up) putClock(phMix(a.clock, b.clock, e), 1); else putClock(k < 0.5 && !type.faceKept ? a.clock : b.clock, faceSeen(k, e));
    const drift = (at, m) => { const v = [...at]; v[up ? 0 : 1] += m; return v; };
    songs.forEach((el, i) => {
      const [here, there] = [i === t && b.song, i === f && a.song];
      if (here && a.song && f !== t) putSong(el, phMix(a.song, b.song, e), phMix(seen, 1, e));
      else if (here) putSong(el, drift(b.song, -14 * (1 - e) * +(f !== t && !type.kept)), come);
      else if (there && !b.song) putSong(el, drift(a.song, 14 * e), out);
      else show(el, 0);
    });
    const [name, op, by] = b.name ? [b.name, come, 10 * (1 - e) * +(f !== t)] : a.name ? [a.name, out, 10 * e] : [];
    name ? put(nameEl, name[0], name[1] + by, up ? 360 : 330, op) : show(nameEl, 0);
    putAround($(".around", lock), record, AROUND_LOCK[+!up][t], f === t && still(), up && t === 1, up);
  }
  function next() {
    to((type.to + 1) % 3);
  }
  function to(i) {
    if (i === type.to) return;
    let from = type.to, at = null, seen = 1, kept = 0, face, faceKept = 0;
    if (type.time) { // another tap on the way: from right here straight to the last one
      const q = poseLock(...armNow()), k = typeShare(), late = k >= 0.5, was = type.seen ?? 1;
      const both = q.a.song && q.b.song;
      if (!late && type.from === i && !type.faceKept) faceKept = faceSeen(k, q.e); else face = faceSeen(k, q.e);
      if (!late && type.from !== i) from = type.from;
      else if (!late && !both) kept = was * (1 - PH_EASE(k / 0.3)); // back again before its text was gone
      seen = both ? phMix(was, 1, q.e) : from === type.to ? PH_EASE((k - 0.68) / 0.32) : was * (1 - PH_EASE(k / 0.3));
      at = { up, record: q.record, pivot: q.pivot, cover: q.cover, covered: q.covered, angle: q.angle, song: both ? phMix(q.a.song, q.b.song, q.e) : null };
    }
    jump("type", 0);
    go("type", 1, at ? ON_THE_WAY : 900, at ? PH_ONWARD : undefined);
    type = { from, to: i, time: at ? ON_THE_WAY : 900, at, seen, kept, face, faceKept };
    settings.set("phone-type", String(i));
    tellScreen();
  }
  // On the lock screen Android's own status bar has the notifications: their icons, and the panel under it with a pull down
  const tellScreen = () => phone.send("screen", { bars: !lyricsOn, awake: lyricsOn && mode === "app", turned: lyricsOn && mode === "app" });

  /* ---- the song's place ---- */
  let drag = null; // { share } while the line or the arm is dragged, see also the arm
  let placeWas = 0, placeFrom = 0; // after a skip the line goes over to its new place,
  let timeTurn = null; // in its first half the time is still the last song's
  let stays = null; // but together with the name: until then it stays here
  const follows = () => { stays = null; placeFrom = placeWas; jump("place", 0); go("place", 1, 900); };
  function drawPlace() {
    if (stays !== null && !leaving && !(performance.now() < asking) && !sliding()) follows();
    const at = drag ? drag.share : stays ?? phMix(placeFrom, share(), value("place")), total = player.getDuration();
    placeWas = at;
    for (const bar of all(".bar i")) bar.style.width = `${(at * 100).toFixed(2)}%`;
    if ((stays !== null || (timeTurn?.playState === "running" && timeTurn.currentTime < 300)) && !drag) return;
    const text = drag?.skip ? { next: "Next song", back: "Previous song" }[drag.skip] : `${phTime((drag ? drag.share : share()) * total)} / ${phTime(total)}`, time = $(".time");
    if (time.textContent !== text) (time.textContent = text), $(".line").setAttribute("aria-valuetext", text.replace("/", "of"));
  }
  const line = $(".line");
  const shareAt = (e) => { const r = $(".bar", line).getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
  const endDrag = (keep) => {
    if (!drag) return;
    const to = drag.share * player.getDuration();
    lift.at = drag.share;
    drag = stays = null;
    go("held", 0, 250);
    // Just short of the end, or letting go there skips the song
    if (keep) player.seek(Math.max(0, Math.min(to, player.getDuration() - 2000)));
    draw();
  };
  line.addEventListener("pointerdown", (e) => { line.setPointerCapture(e.pointerId); drag = { share: shareAt(e) }; go("held", 1, 200); });
  line.addEventListener("pointermove", (e) => { if (drag) drag.share = shareAt(e), draw(); });
  line.addEventListener("pointerup", () => endDrag(true));
  line.addEventListener("pointercancel", () => endDrag(false));
  line.addEventListener("keydown", (e) => { const by = { ArrowRight: 5000, ArrowLeft: -5000 }[e.key]; if (by) player.seek(Math.max(0, player.getProgress() + by)); });
  setInterval(() => { if (!document.hidden && song) draw(); }, 500);

  /* ---- the arm under the finger, as on the desktop: on the record it moves through the song, beside it it pauses, over the label the
   * next song comes and pushed away the one before. A tap on it plays or pauses. ---- */
  let arming = null; // { id, x, y, hand, wanted, angle, moved, start, played }
  /* Where a finger is seen from the pivot: its angle, how far away it is and how far from the arm, in px of the design */
  function fromPivot(e) {
    const { box, pivot, angle, scale, turn } = drawn, t = (-turn * Math.PI) / 180, [x, y] = [(e.clientX - innerWidth / 2) / scale, (e.clientY - innerHeight / 2) / scale];
    const [dx, dy] = [x * Math.cos(t) - y * Math.sin(t) - box[0] - (pivot[0] / 100) * box[2], x * Math.sin(t) + y * Math.cos(t) - box[1] - (pivot[1] / 100) * box[2]];
    const L = (RV_GEO.armLength / 100) * box[2], a = (angle * Math.PI) / 180, along = -dx * Math.sin(a) + dy * Math.cos(a), far = Math.hypot(dx, dy);
    const near = far < 0.15 * L ? 0 : along < 0 || along > L + 26 ? Infinity : Math.abs(dx * Math.cos(a) + dy * Math.sin(a));
    return { angle: (Math.atan2(-dx, dy) * 180) / Math.PI, weight: Math.min(1, far / (0.35 * L)), far, near };
  }
  /* Only a tap on the record itself, or on its cover where that is seen, goes to the next view. The second of two quick ones may be
   * where it was a moment ago. */
  let hit = null;
  function onRecord({ clientX: x, clientY: y }) {
    const on = [nowRec, nowCover, lone].some((el) => {
      const { left, top, width, height } = el.getBoundingClientRect();
      if (!(+el.style.opacity > 0.3) || !width) return false;
      return el === nowRec ? Math.hypot(x - left - width / 2, y - top - height / 2) <= width / 2 : x >= left && x <= left + width && y >= top && y <= top + height;
    });
    const again = hit && performance.now() - hit.at < 900 && Math.hypot(x - hit.x, y - hit.y) < 40;
    if (!on && !again) return false;
    hit = { x, y, at: performance.now() };
    return true;
  }
  /* How far out the arm has to go for the song before, seen from where the finger took it. Beside some records there is little screen
   * left, so it counts well before the finger gets to the edge, but never for a finger that hardly moved. */
  function backFrom({ angle: from, far, weight }) {
    const { box, pivot, angle, scale, turn } = drawn, t = (turn * Math.PI) / 180, [out, rest] = [0, PH_REST].map((p) => phArm(pivot, p));
    const room = (by) => {
      const a = ((from - by) * Math.PI) / 180, [x, y] = [box[0] + (pivot[0] / 100) * box[2] - Math.sin(a) * far, box[1] + (pivot[1] / 100) * box[2] + Math.cos(a) * far];
      const [sx, sy] = [innerWidth / 2 + scale * (x * Math.cos(t) - y * Math.sin(t)), innerHeight / 2 + scale * (x * Math.sin(t) + y * Math.cos(t))];
      return Math.min(sx, sy, innerWidth - sx, innerHeight - sy);
    };
    // It may pass close to an edge on the way: sideways the arm lies along the one below
    let by = 0;
    for (let next = 0.5; next < 90 && room(next) > 5; next += 0.5) if (room(next) > PH_EDGE) by = next;
    const edge = angle - by * weight * weight;
    const at = Math.max(rest - PH_BACK, out - 0.8 * Math.max(0, out - edge));
    return Math.min(at, angle - Math.max(2.5, Math.min(4, angle - edge)));
  }
  root.addEventListener("pointerdown", (e) => {
    if (arming || drag || !song || !drawn || !e.isPrimary || sheet || setupOpen || moves.vinyl.to !== 1 || sliding() || Object.keys(moves).some((m) => m !== "darker" && m !== "place" && m !== "armed" && running(m))) return;
    if (e.target.closest("button:not(.vinyl), a:not(.around), .line")) return;
    const hand = fromPivot(e);
    if (hand.near > 24) return;
    e.stopPropagation();
    root.setPointerCapture(e.pointerId);
    if (stays !== null) (asking = 0), (stays = null), drawPlace();
    arming = { id: e.pointerId, x: e.clientX, y: e.clientY, hand, wanted: drawn.angle, angle: drawn.angle, moved: false, start: player.getProgress(), played: player.isPlaying(), back: backFrom(hand) };
  }, true);
  root.addEventListener("pointermove", (e) => {
    const a = arming;
    if (!a || e.pointerId !== a.id) return;
    e.stopPropagation();
    if (!a.moved) {
      if (Math.hypot(e.clientX - a.x, e.clientY - a.y) < 6) return;
      a.moved = true;
      if (a.played) engine.expect(false), player.pause(); // lifted off the record, so it is silent
      go("held", 1, 200);
    }
    // Added up in small steps, as the angle starts over from the other side above the pivot
    const hand = fromPivot(e), { pivot } = drawn, [out, inside, rest] = [0, 1, PH_REST].map((p) => phArm(pivot, p));
    a.wanted += (((hand.angle - a.hand.angle + 540) % 360) - 180) * Math.min(hand.weight, a.hand.weight);
    a.hand = hand;
    const free = Math.min(inside, Math.max(rest, a.wanted)), skip = a.wanted > inside + RV_SKIP.next ? "next" : a.wanted < a.back ? "back" : null;
    const to = free + Math.min(RV_SKIP.next + 2, Math.max(-RV_SKIP.back - 2, a.wanted - free)) * RV_SKIP_GIVE, groove = (x) => Math.min(inside, Math.max(out, x));
    if (groove(to) !== groove(a.angle)) engine.push((groove(to) - groove(a.angle)) * PH_ARM_SPIN);
    a.angle = to;
    const p = phShare(pivot, to), on = p >= -0.03;
    if (skip !== (drag?.skip ?? null)) {
      if (skip) phone.send("tick");
      go("nudge", skip === "back" ? 1 : 0, 160);
    }
    drag = { arm: p, on, skip, share: on ? Math.min(1, Math.max(0, p)) : a.start / (player.getDuration() || 1) };
    draw();
  }, true);
  const letGo = (e, dropped) => {
    const a = arming;
    if (!a || e.pointerId !== a.id) return;
    arming = null;
    e.stopPropagation();
    addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => removeEventListener("click", swallow, true), 60);
    if (!a.moved) {
      if (!dropped) return;
      const play = !a.played;
      engine.expect(play);
      play ? player.play() : player.pause();
      return draw();
    }
    const { on, skip, share: to } = drag, at = armTo(), play = (ms) => { if (ms !== null) player.seek(Math.round(Math.max(0, Math.min(ms, player.getDuration() - 2000)))); engine.expect(true); player.play(); };
    lift.at = at;
    drag = null;
    go("held", 0, 250);
    go("nudge", 0, 0);
    if (!dropped) a.played && play(null);
    else if (skip === "next") ask(), (stays = 1), player.next(), a.played ? phone.insist(true) : play(null); // it was paused as the arm was lifted
    // A few seconds into a song Spotify's own button only starts it again, so this goes to the start first
    else if (skip === "back") ask(), (stays = 0), player.seek(0), setTimeout(() => { player.back(); play(null); }, 350);
    else if (on) (stays = null), play(to * player.getDuration());
    draw();
  };
  const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
  root.addEventListener("pointerup", (e) => letGo(e, true), true);
  root.addEventListener("pointercancel", (e) => letGo(e, false), true);

  /* ---- controls ---- */
  const act = {
    toggle() { const on = !player.isPlaying(); engine.expect(on); on ? player.play() : player.pause(); },
    next: () => (ask(), draw(), player.next()),
    back: () => (ask(), draw(), player.back()),
  };
  for (const b of all("[data-do]")) b.addEventListener("click", () => act[b.dataset.do]());
  function drawPlaying() {
    const icon = player.isPlaying() ? "pause" : "play";
    if (root.dataset.icon === icon) return;
    root.dataset.icon = icon;
    for (const b of all("[data-do=toggle]")) b.innerHTML = phIcon(icon, b.closest(".player") ? 18 : 42);
    root.classList.toggle("playing", icon === "pause");
  }

  /* ---- words that change: the old ones go left, the new ones come from the right ---- */
  function say(el, text, write = (span) => { span.textContent = text; }) {
    if (el.dataset.text === text) return;
    const had = el.dataset.text;
    el.dataset.text = text;
    const now = document.createElement("span"), old = el.lastElementChild, clear = old?.getAnimations().length ? +getComputedStyle(old).opacity : 1;
    // Skipped again before the last one was there: this one comes in its place, with the same movement
    if (had && clear < 0.5) return old.replaceChildren(), old.removeAttribute("style"), write(old), true;
    write(now);
    for (const o of [...el.children].slice(0, -1)) o.remove();
    el.append(now);
    if (!old || !had || unseen()) return void old?.remove();
    old.className = "gone";
    const by = window.Phone.wentBack() ? -40 : 40;
    old.animate([{ opacity: clear }, { opacity: 0, offset: 0.4 }, { opacity: 0, transform: `translateX(${-by}px)` }], { duration: 700, easing: "ease-in-out", fill: "forwards" }).onfinish = () => old.remove();
    now.animate([{ opacity: 0, transform: `translateX(${by}px)` }, { opacity: 0, offset: 0.5 }, { opacity: 1, transform: "none" }], { duration: 700, easing: "ease-in-out" });
  }

  const writeBig = (span, text) => {
    const { lines, size } = phName(text);
    span.style.font = PH_FONT.replace("100px", `${size.toFixed(2)}px/${(lines ? size * 0.98 : 26).toFixed(2)}px`);
    span.classList.toggle("cut", !lines);
    if (lines) span.replaceChildren(...lines.map((l) => Object.assign(document.createElement("span"), { textContent: l }))); else span.append(Object.assign(document.createElement("span"), { textContent: text }));
  };
  let highName = false; // then the link along the vinyl goes elsewhere
  const sayBig = (text) => {
    const { lines, size } = phName(text);
    highName = !lines || lines.length * size > 60;
    return say($(".big"), text, (span) => writeBig(span, text));
  };
  // The size of a name can only be told once its font is there
  Promise.all(["800 100px Figtree", "800 100px Inter"].map((f) => document.fonts.load(f))).then(() => { PH_NAMES.clear(); if (song) $(".big").dataset.text = "", sayBig(player.data.item?.metadata.title || ""); });

  /* ---- a new song: the last record goes with its cover once the next one is ready, or after a moment ---- */
  let way = 1; // -1 back to the song before
  let leaving = 0, lastAngle = 0, lastTurns = false, lastSince = 0;
  const PATIENCE_COVER = 300, PATIENCE_LEAST = 60, PATIENCE_SAVED = 900; // for a vinyl that only has to be loaded
  const PATIENCE_PICTURE = 2500; // for the picture of the cover
  let coverBy = 0;
  const uriOf = () => player.data.item?.uri || "";
  function songChanged() {
    const item = player.data.item;
    if (!item) {
      song = null;
      closeAll();
      setLyrics(false);
      clearTimeout(leaving);
      leaving = 0;
      return draw();
    }
    const m = item.metadata, first = !song, other = song?.uri !== item.uri;
    song = { uri: item.uri, album: m.album_uri, art: m.image_url };
    if (other) asking = 0;
    if (other && !first) stays ??= placeWas;
    if (first) { albumShown = song.album; setCover(song.art); setGround(); }
    else if (song.album !== albumShown) {
      prepare(song.art);
      if (!leaving) {
        const album = song.album, since = performance.now(), go = () => slide(false);
        coverBy = since + PATIENCE_PICTURE;
        // Spotify's cover can come a second after the name. That time counts too, but what is saved is told of first.
        leaving = setTimeout(go, sliding() ? 0 : Math.max(PATIENCE_LEAST, PATIENCE_COVER - phone.knownFor()));
        if (!sliding()) engine.isSaved(album).then((saved) => {
          if (saved && leaving && song?.album === album && albumShown !== album) clearTimeout(leaving), (leaving = setTimeout(go, PATIENCE_SAVED - (performance.now() - since)));
        }, () => {});
      }
    } else if (song.art && nowCover.dataset.src !== song.art) setCover(song.art), setGround();
    else if (leaving) clearTimeout(leaving), leaving = 0; // back to the album that is still there
    if (song.album === albumShown) sayNames(); // or together with its cover
    if (other && lyricsOn) readLyrics();
    if (other && sheet === "list") closeAll();
    draw();
  }
  function sayNames() {
    const item = player.data.item, m = item?.metadata;
    if (!m) return;
    const inPlace = sayBig(m.title);
    if (stays !== null) {
      follows();
      // The time changes when the last name is gone and the next one comes, see say()
      const time = $(".time"), turn = time.getAnimations()[0], clear = turn ? +getComputedStyle(time).opacity : 1;
      if (!turn || !inPlace) {
        turn?.cancel();
        timeTurn = time.animate([{ opacity: clear }, { opacity: 0, offset: 0.4 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }], { duration: 700, easing: "ease-in-out" });
      }
    }
    for (const el of all(".title")) say(el, m.title);
    for (const el of all(".album:not(.artist), .song .artist")) say(el, `${item.artists} • ${m.album_title}`);
    say($(".name .artist", lock), item.artists);
  }

  /* The next cover, opened, and the background made of it, before anything moves. Both take a phone long enough to stop a movement. */
  const prepared = new Map(); // address -> { picture, ground, all }
  function prepare(art) {
    if (!art) return null;
    if (prepared.has(art)) return prepared.get(art);
    const p = { picture: null, ground: null };
    p.all = (async () => {
      p.picture = await rvLoadArtwork(art);
      if (p.picture) p.ground = await paintGround(p.picture, null);
      else prepared.delete(art);
    })().catch(() => prepared.delete(art));
    prepared.set(art, p);
    for (const old of [...prepared.keys()].slice(0, -4)) prepared.delete(old);
    return p;
  }
  const blends = new WeakMap(); // canvas -> the frame in which one picture turns into another
  const paintOn = (canvas, picture) => {
    cancelAnimationFrame(blends.get(canvas));
    const [w, h] = picture ? [picture.naturalWidth || picture.width, picture.naturalHeight || picture.height] : [1, 1];
    canvas.width = w; canvas.height = h;
    if (picture) canvas.getContext("2d").drawImage(picture, 0, 0);
  };
  function blendOn(canvas, picture) {
    if (!picture || unseen() || !(+canvas.style.opacity > 0.01)) return paintOn(canvas, picture);
    const was = document.createElement("canvas"), pen = canvas.getContext("2d"), since = performance.now();
    paintOn(was, canvas);
    paintOn(canvas, picture);
    (function mix() {
      const k = (performance.now() - since) / 220;
      pen.globalAlpha = 1;
      pen.drawImage(picture, 0, 0);
      if (k >= 1) return;
      pen.globalAlpha = 1 - k;
      pen.drawImage(was, 0, 0, canvas.width, canvas.height);
      blends.set(canvas, requestAnimationFrame(mix));
    })();
  }
  async function setCover(url, soft) {
    nowCover.dataset.src = url || "";
    const p = prepare(url);
    if (p && !p.picture) {
      for (const c of [nowCover, lone, label]) if (moves.slide.start === NEXT || !c.dataset.has) paintOn(c, null);
      await p.all;
      if (nowCover.dataset.src !== url) return;
    }
    for (const c of [nowCover, lone, label]) (soft ? blendOn : paintOn)(c, p?.picture), (c.dataset.has = p?.picture ? "1" : "");
  }
  const sliding = () => !unseen() && moves.slide.time > 0 && (moves.slide.start === NEXT || performance.now() < moves.slide.start + moves.slide.time);
  // ready: the next record is known, and is put in place right after this
  function slide(ready) {
    clearTimeout(leaving);
    leaving = 0;
    if (!song) return;
    // The next cover isn't there yet, and an empty one is worse than the last one for a little longer
    const next = prepared.get(song.art);
    if (!ready && (song.art ? next && !next.picture : true) && performance.now() < coverBy) return void (leaving = setTimeout(() => slide(false), 100));
    if (sliding() && value("slide") < 0.985) return instead(ready);
    moves.left = { ...moves.vinyl }; // one that is still on its way goes on
    if (carried || lastCanvas.dataset.photo !== engine.element.dataset.photo) copyLast(carried ? before : engine.element);
    if (lastCover.dataset.src !== nowCover.dataset.src) paintOn(lastCover, nowCover);
    if (carried) (carried = null), jump("photo", 1);
    [lastAngle, lastTurns, lastSince] = [engine.getAngle(), player.isPlaying(), performance.now()];
    albumShown = song.album;
    way = window.Phone.wentBack() ? -1 : 1;
    jump("vinyl", ready ? 1 : 0);
    jump("slide", 0);
    setCover(song.art);
    setGround();
    sayNames();
    // Both stand still for a moment first, so that a phone has the new ones ready when they come in
    go("slide", 1, 980, (u) => PH_EASE((u - 0.08) / 0.92));
    swing();
    if (!ready) refresh(); // the engine may have had news while the last record was still there
  }

  // Skipped again while a cover comes in: the same movement goes on, with the newest one in its place
  let swapped = false; // its record takes the place of another one that is seen
  function instead(ready) {
    albumShown = song.album;
    setCover(song.art, value("slide") > 0.2);
    setGround();
    sayNames();
    swapped = ready && moves.vinyl.to === 1;
    go("vinyl", ready ? 1 : 0, ready ? 700 : 120);
    if (!ready) refresh();
  }

  /* ---- the background: the colors of the cover, or of the record too if the cover has only one ---- */
  const grounds = $(".bgs");
  let ground = 0;
  let borrowing = false; // this cover has too little color of its own, so the vinyl that is on gives the rest, as on the desktop
  const mixes = new WeakMap(); // the engine's choice -> { art, made }, for when it comes back
  async function setGround() {
    const mine = ++ground, p = song && prepare(song.art);
    borrowing = false;
    if (!p) return;
    if (!p.ground) await p.all;
    if (mine !== ground || !song || !p.ground) return;
    borrowing = p.ground.usesRecord;
    let record = null, made = p.ground;
    if (made.usesRecord) {
      await null; // the engine puts the record on right after this
      // The one that was just chosen is known here before the engine has it
      record = moves.vinyl.to !== 1 ? null : carried ? before : !engine.getState().late && engine.getState().onDisc !== "none" ? engine.element : null;
      const of = record === engine.element ? onDisc : null, known = of && mixes.get(of);
      if (known?.art === song.art) made = known.made;
      else if (record) {
        const { art } = song, mix = await paintGround(p.picture, record);
        if (mix) made = mix, of && of === onDisc && mixes.set(of, { art, made });
      }
      if (mine !== ground || !song) return;
    }
    made = { ...made, canvas: made.draw() };
    paintApp(made);
    borrows = made.usesRecord && !record;
    made.canvas.className = "in";
    grounds.append(made.canvas);
    setTimeout(() => { while (grounds.children.length > 1 && grounds.lastElementChild !== grounds.firstElementChild && grounds.children.length > 1 && grounds.firstElementChild !== made.canvas) grounds.firstElementChild.remove(); }, 1300);
  }
  /* The desktop's painter, in a worker. Gives { usesRecord, art, small, draw }, with the pixels that paintApp needs. */
  let painter = null, paints = 0;
  const painting = new Map();
  async function paintGround(cover, record) {
    const pictures = await Promise.all([cover, record].map((p) => p && createImageBitmap(p)));
    const done = ({ picture, usesRecord, art, small }) => ({ usesRecord, art, small, draw: () => {
      const c = document.createElement("canvas");
      c.width = c.height = picture.width;
      c.getContext("2d").drawImage(picture, 0, 0);
      return c;
    } });
    try {
      if (!painter) {
        const code = `const RV_MAX_LIGHT=${RV_MAX_LIGHT},document={createElement:()=>new OffscreenCanvas(1,1)},rvHueGap=${rvHueGap};${rvMainColors};${rvHue};${rvPaintBackground};${paintParts};
          onmessage=({data:{id,pictures}})=>{let made=null;try{made=paintParts(...pictures)}catch{}for(const p of pictures)p?.close();postMessage({id,made},made?[made.picture]:[])}`;
        painter = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
        painter.onmessage = ({ data: { id, made } }) => { painting.get(id)?.(made); painting.delete(id); };
        painter.onerror = () => { for (const f of painting.values()) f(null); painting.clear(); };
      }
      const made = await new Promise((f) => { painting.set(++paints, f); painter.postMessage({ id: paints, pictures }, pictures.filter(Boolean)); });
      if (made) return done(made);
    } catch {}
    const made = paintParts(cover, record);
    return made && done(made);
  }
  function paintParts(cover, record) {
    const made = rvPaintBackground(cover, record);
    if (!made) return null;
    const read = (picture, size) => {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(picture, 0, 0, size, size);
      return x.getImageData(0, 0, size, size).data;
    };
    const art = read(cover, 64), small = read(made.canvas, 32);
    return { usesRecord: made.usesRecord, art, small, picture: made.canvas.transferToImageBitmap?.() || made.canvas };
  }
  let painted = null; // what the text's color was made from
  function paintApp(made = painted) {
    painted = made;
    const chosen = PH_TINTS[look("tint", "auto")];
    if (!made) return void (chosen ? root.style.setProperty("--light", `rgb(${chosen.join()})`) : root.style.removeProperty("--light"));
    const { auto, light, ink, shade } = phColors(made.art, made.small, chosen);
    for (const [name, rgb] of Object.entries({ auto, light, ink })) root.style.setProperty(`--${name}`, `rgb(${rgb.join()})`);
    go("darker", shade, 900);
  }
  let told = ""; // the song whose vinyl Android knows to be there
  let borrows = false; // the background still waits for the record's colors
  /* ---- the engine has news: another photo, another note ---- */
  function refresh() {
    const state = engine.getState(), here = state.onDisc !== "none" && !state.late;
    const another = engine.element.dataset.photo !== photoSeen;
    if (another) {
      photoSeen = engine.element.dataset.photo;
      // Another vinyl of the same album fades in over the last one. That one was copied when it was painted.
      if (carried) setTimeout(putDown, 60);
      else if (here && moves.vinyl.to === 1 && (swapped || !running("slide")) && before.width > 1) jump("photo", 0), go("photo", 1, 400);
      else jump("photo", 1);
      swapped = false;
      clearTimeout(copying);
      copying = setTimeout(copy, running("photo") ? 450 : 50);
    }
    if (here && !leaving && albumShown === song?.album) {
      if (moves.vinyl.to !== 1) go("vinyl", 1, 700), borrows && setGround();
      else if (borrows) borrows = false, setTimeout(() => setGround(), 950); // of the song that is there by then
      else if (another && borrowing && !carried && !sliding()) setGround();
    } else if (state.onDisc === "none" && moves.vinyl.to === 1 && !carried) go("vinyl", 0, 500);
    // With the screen off Android keeps the phone awake until then (stayAwake in NowPlaying.kt), also for a better one than the first
    if (here && song && !state.searching && told !== uriOf()) (told = uriOf()), phone.send("vinyl", player.data.item.metadata.title);
    // The last album's record may still be known here after it left the screen
    root.classList.toggle("discogs", state.onDisc === "discogs" && (!state.late || albumShown !== song?.album));
    for (const a of all(".credit")) if (!a.closest(".pick")) a.dataset.url = state.discogsUrl;
    $(".token").textContent = state.hasToken ? "Change Discogs token" : "Add Discogs token";
    if (sheet === "list") fillList(); else fillAhead();
    drawSetup();
    draw();
  }
  let copying = 0;
  function copy() {
    if (carried || running("photo") || sliding()) return void (copying = setTimeout(copy, 100));
    before.width = before.height = engine.element.width;
    before.getContext("2d").drawImage(engine.element, 0, 0);
    copyLast(engine.element);
    paintOn(lastCover, nowCover);
    lastCover.dataset.src = nowCover.dataset.src;
    draw();
  }
  /* What leaves with the next album is ready before that. Made at that moment it was missing for some frames on a phone. */
  function copyLast(from) {
    lastCanvas.width = lastCanvas.height = engine.element.width;
    lastCanvas.getContext("2d").drawImage(from, 0, 0, lastCanvas.width, lastCanvas.width);
    lastCanvas.dataset.photo = from === engine.element ? engine.element.dataset.photo : "";
  }

  /* ---- lyrics ---- */
  // Once in each size and for an upright phone, so nothing has to be laid out and drawn on the way from one to the other
  const words = { boxes: [...all(".words", lyr), $(".words", tall)], get box() { return this.boxes[side ? moves.whole.to : 2]; }, nones: [$(".none", tall), $(".none", lyr)], say(text) { for (const el of this.nones) el.textContent = text; }, of: "", lines: [], at: -1, handsOff: 0 };
  async function readLyrics() {
    const uri = uriOf();
    if (words.of === uri && (!words.failed || words.asking)) return;
    const retry = words.of === uri; // what the screen says stays until there is an answer
    clearTimeout(words.later);
    scroll = null;
    Object.assign(words, { handsOff: 0, of: uri, lines: [], at: -1, synced: false, asking: true });
    for (const box of words.boxes) box.replaceChildren();
    if (!retry) words.say("");
    const waiting = retry ? 0 : setTimeout(() => { if (words.of === uri) words.say("Looking for the lyrics…"); }, 600);
    const found = await engine.getLyrics(uri);
    clearTimeout(waiting);
    if (words.of !== uri) return;
    words.asking = false;
    words.failed = !found;
    if (!found) words.later = setTimeout(() => { if (lyricsOn && !document.hidden) readLyrics(); }, 15e3);
    words.synced = !!found?.synced;
    words.lines = found?.lines || [];
    // Found in the middle of the movement, they come in after it
    const late = value("lyrics") > 0.4;
    while (late && running("lyrics")) await new Promise((done) => setTimeout(done, 50));
    if (words.of !== uri) return;
    words.say(words.lines.length ? "" : found ? "No lyrics found for this song." : !navigator.onLine ? "No internet. The lyrics load once you're back online." : phone.online === false ? PH_WAITS.dead : "The lyrics site isn't answering. Spinyl keeps trying.");
    for (const box of words.boxes) {
      box.append(...words.lines.map((l) => {
        const b = document.createElement("button");
        b.type = "button";
        b.dir = "auto";
        b.textContent = l.text;
        b.disabled = !words.synced;
        b.addEventListener("click", () => { spinAlong(l.at - player.getProgress()); player.seek(l.at); words.handsOff = 0; follow(); });
        return b;
      }));
      if (found?.by && words.lines.length) box.append(phEl(`<p>Lyrics from ${found.by}</p>`));
      box.classList.toggle("plain", !words.synced);
      box.scrollTop = 0;
    }
    follow();
    if (late) words.box.animate([{ opacity: 0 }, { opacity: 1 }], 300);
  }
  /* A jump to another line turns the vinyl there, forward or back, while the arm swings over. A far one turns it further, up to two turns. */
  let spinning = 0;
  function spinAlong(ms) {
    if (Math.abs(ms) < 300) return;
    const far = Math.sign(ms) * Math.min(720, 120 + Math.abs(ms) * 0.012), start = performance.now(), mine = ++spinning;
    let done = 0;
    const step = () => {
      if (mine !== spinning || document.hidden) return;
      const k = Math.min(1, (performance.now() - start) / 800), to = far * PH_EASE(k);
      engine.push(to - done);
      done = to;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  function follow() {
    if (!(lyricsOn || ready) || (running("lyrics") && words.at >= 0) || !words.synced || !words.lines.length) return;
    const at = player.getProgress() + 150;
    let n = -1;
    while (n + 1 < words.lines.length && words.lines[n + 1].at <= at) n++;
    if (n === words.at && !words.handsOff) return;
    const first = words.at < 0, lines = words.boxes.map((box) => all("button", box));
    if (n !== words.at) for (const list of lines) list.forEach((b, i) => { b.classList.toggle("was", i < n); b.classList.toggle("now", i === n); });
    words.at = n;
    if (performance.now() < words.handsOff) return;
    words.handsOff = 0;
    words.boxes.forEach((box, i) => {
      const line = lines[i][Math.max(0, n)];
      box.scrollTo({ top: line.offsetTop + line.offsetHeight / 2 - [143, 180, 176][i], behavior: first || box !== words.box ? "instant" : "smooth" });
    });
  }
  setInterval(() => { if (!document.hidden) follow(); }, 100);
  /* A finger on the button for the lyrics, or on the vinyl that closes them, is time enough to draw what comes next */
  function getReady() {
    clearTimeout(ready);
    ready = setTimeout(() => { ready = 0; draw(); }, 1500);
    if (value("lyrics") === 0) readLyrics(), toLine();
    draw();
  }
  /* To the right line at once */
  function toLine() {
    Object.assign(words, { at: -2, handsOff: 0 });
    for (const box of words.boxes) box.classList.add("still");
    follow();
    setTimeout(() => { for (const box of words.boxes) box.classList.remove("still"); }, 100);
  }
  // Scrolled by hand here, also upright, as a WebView doesn't do it for something that is turned. Synced lyrics go back to the song a while after.
  let scroll = null; // { id, y, at, speed, moved }
  const scrollY = (e) => (side ? -e.clientX * moves.way.to : e.clientY) / Math.min(innerWidth / 360, innerHeight / 780);
  const scrollTo = (top) => { words.box.scrollTo({ top, behavior: "instant" }); words.handsOff = performance.now() + 4000; };
  for (const box of words.boxes) box.addEventListener("pointerdown", (e) => { if (e.isPrimary) scroll = { id: e.pointerId, y: scrollY(e), top: words.box.scrollTop, at: e.timeStamp, speed: 0, moved: false }; });
  for (const box of words.boxes) box.addEventListener("pointermove", (e) => {
    const s = scroll;
    if (!s || e.pointerId !== s.id) return;
    const y = scrollY(e), by = s.y - y;
    if (!s.moved) {
      if (Math.abs(by) < 6) return;
      Object.assign(s, { moved: true, y });
      words.box.setPointerCapture(s.id);
      return;
    }
    const time = Math.max(1, e.timeStamp - s.at);
    s.speed = 0.7 * (by / time) + 0.3 * s.speed;
    s.top = Math.max(0, Math.min(words.box.scrollHeight - words.box.clientHeight, s.top + by));
    Object.assign(s, { y, at: e.timeStamp });
    scrollTo(s.top);
  });
  for (const box of words.boxes) box.addEventListener("pointerup", (e) => {
    const s = scroll;
    if (!s || e.pointerId !== s.id) return;
    if (!s.moved) return void (scroll = null);
    addEventListener("click", swallow, { capture: true, once: true }); // no line was meant
    setTimeout(() => removeEventListener("click", swallow, true), 60);
    if (e.timeStamp - s.at > 60) s.speed = 0; // it had stopped
    let before = performance.now();
    s.id = null;
    const glide = (now) => {
      if (scroll !== s) return;
      const time = Math.max(0, Math.min(50, now - before));
      before = now;
      s.top += s.speed * time;
      s.speed *= Math.exp(-time / 320);
      scrollTo(s.top);
      Math.abs(s.speed) > 0.02 && lyricsOn ? requestAnimationFrame(glide) : (scroll = null);
    };
    requestAnimationFrame(glide);
  });
  for (const box of words.boxes) box.addEventListener("pointercancel", (e) => { if (scroll?.id === e.pointerId) scroll = null; });
  function setLyrics(on) {
    if (on === lyricsOn) return;
    if (on) side = 0, value("lyrics") > 0 ? go("side", 0, 900) : jump("side", 0), closeAll(), getReady();
    lyricsAre(on);
    go("lyrics", on ? 1 : 0, 1000);
    tellScreen();
  }
  $(".controls .words").addEventListener("click", () => setLyrics(true));
  for (const b of [$(".controls .words"), $(".vinyl", tall), $(".leave", lyr)]) b.addEventListener("pointerdown", getReady);
  // Upright a tap on the vinyl brings it back up, and the main screen with it
  $(".vinyl", tall).addEventListener("click", (e) => { if (!e.detail || onRecord(e)) setLyrics(false); });
  // Sideways the button that opened them is in the corner, lit, and closes them again
  $(".leave", lyr).addEventListener("click", () => setLyrics(false));
  /* A tap on the vinyl there: the big one at the edge, or the whole one with smaller lyrics. Another tap on the way turns around from there. */
  const lyrText = [$(".none", lyr), $(".names", lyr)];
  $(".vinyl", lyr).addEventListener("click", (e) => {
    if ((e.detail && !onRecord(e)) || !lyricsOn || running("lyrics") || running("side")) return;
    const whole = 1 - moves.whole.to;
    settings.set("phone-lyrics", whole ? "whole" : "edge");
    if (!running("whole")) return go("whole", whole, 900);
    clock = performance.now();
    moves.whole = { from: value("whole"), to: whole, start: NEXT, time: ON_THE_WAY, ease: PH_ONWARD };
    draw();
  });

  /* ---- choosing a vinyl, the settings and the token: each takes the place of the main screen's text ---- */
  function openSheet(name) {
    wanted = null;
    if (name === "list") fillList(true);
    else if (sheet === "list" && worn) go("pick" + worn.crate, turnTo(worn), 800), go("crate", worn.crate, 800); // left without a change
    sheet = name;
    go("list", name === "list" ? 1 : 0, 800);
    go("options", name === "options" || name === "clock" || (name === "key" && !setupOpen) ? 1 : 0, 900);
    go("clock", name === "clock" ? 1 : 0, 700);
    $(".clock", app).inert = name !== "clock";
    go("key", name === "key" ? 1 : 0, 700);
    if (name !== "key") $("input").blur();
    drawOptions();
  }
  const closeAll = () => { if (sheet) openSheet(null); };
  const goBack = () => openSheet((sheet === "clock" && !atStart) || (sheet === "key" && !setupOpen) ? "options" : null);
  $(".choose").addEventListener("click", () => openSheet("list"));
  $(".gear").addEventListener("click", () => openSheet("options"));
  for (const b of all(".page > .close")) b.addEventListener("click", goBack);
  $(".vinyl").addEventListener("click", (e) => {
    if (e.detail && !onRecord(e)) return; // 0: by a screen reader or a keyboard
    const now = settings.get("phone-cover");
    setView(now === "1" ? "" : now === "middle" ? "1" : "middle", 900);
  });
  /* Each tap goes to the next: the big vinyl at the edge, the whole one in the middle, and the one with its cover */
  function setView(view, time) {
    settings.set("phone-cover", view);
    const to = { cover: view === "1" ? 1 : 0, middle: view === "1" ? moves.middle.to : view === "middle" ? 1 : 0 };
    if (time && (running("cover") || running("middle"))) { // another tap on the way, as on the lock screen
      clock = performance.now();
      for (const name in to) moves[name] = { from: value(name), to: to[name], start: NEXT, time: ON_THE_WAY, ease: PH_ONWARD };
      return draw();
    }
    for (const name in to) go(name, to[name], time);
  }
  jump("cover", settings.get("phone-cover") === "1" ? 1 : 0);
  jump("middle", settings.get("phone-cover") === "middle" ? 1 : 0);

  /* The vinyls to choose from */
  const photo = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true });
  photo.addEventListener("change", () => { const f = photo.files[0]; photo.value = ""; if (f) closeAll(), engine.useOwnPhoto(f); });
  root.append(photo);
  $(".find").addEventListener("click", () => phone.send("open", engine.getState().find));
  $(".mine").addEventListener("click", () => { if (engine.getState().source !== "own") return photo.click(); closeAll(); engine.removeOwnPhoto(); });
  let listOf = "", kindsOf = "", waits = ""; // why there is no real one yet, see waitsFor in web/build.py
  const again = $(".again");
  again.addEventListener("click", () => { engine.tryAgain(); fillList(); });
  const kindOfVinyl = (key, name, more) => ({ key, name, ...more });
  async function fillList(fresh, ahead) {
    if (fresh && !ahead) engine.tryAgain(), engine.findBlack();
    const { records, now, searching, none } = engine.getRecords(), state = engine.getState(), album = song?.album, own = state.source === "own";
    const key = [album, now, choices[pick]?.made, state.source, searching, none, engine.waitsFor(), ...records.map((r) => r.key + r.url.length)].join("|");
    if (key === listOf && !fresh) return;
    listOf = key;
    $(".mine").innerHTML = own ? `<i>${phIcon("close", 22)}</i>Remove photo` : `<i>${phIcon("photo", 22)}</i>My photo`;
    const list = own
      ? [kindOfVinyl("own", "Your photo", { crate: 0, url: choices[pick].url })]
      : records.map((r) => {
        const c = choices.find((o) => o.from && o.from + "" === r.key);
        return kindOfVinyl("real " + r.key, r.name, { crate: 0, url: r.url, link: c && !c.archive ? discogsLink(c) : "", use: () => engine.showRecord(r.key) });
      });
    const had = kinds.filter((k) => k.made && kindsOf === album && !own);
    if (had.length && fresh) setTone(await toneOf());
    setKinds(list.concat(had), album, fresh);
    if (own || had.length) return;
    const designs = await designsFor(readSong()).catch(() => null), first = await toneOf();
    if (!designs && song?.album === album) listOf = "", setTimeout(() => { if (sheet === "list" && !listOf) fillList(); }, 2000); // without its cover yet
    if (!designs || song?.album !== album || kinds.some((k) => k.made) || engine.getState().source === "own") return;
    tone = first;
    setKinds(kinds.concat(designs.map((d) => {
      const style = d.made.split(":")[0], k = kindOfVinyl("made " + style, style.replace(/^./, (c) => c.toUpperCase()), { crate: 1, style, made: `${style}:${tone}`, old: true });
      return Object.assign(k, { press: () => designed.make(k.made).press(), use: () => ((handed = k.url ? { of: designed.id, made: k.made, url: k.url } : null), wearMade(k.made)) });
    })), album, fresh);
  }
  /* The color that the made-up ones start with: that of the one that is on, or of the last one that was */
  async function toneOf() {
    const last = choices[pick]?.made || await load("design:" + readSong()?.id).catch(() => "") || "";
    return +String(last).split(":")[1] || 0;
  }
  /* The made-up ones in another of the cover's colors. Each keeps its old look until the new one is there. */
  function setTone(now) {
    if (now === tone) return;
    tone = now;
    wanted = null;
    for (const k of kinds) if (k.made) Object.assign(k, { made: `${k.style}:${tone}`, url: null, old: true, rough: false, failed: false });
    drawTones();
    loadNear();
    draw();
  }
  function drawTones() {
    const colors = kinds.some((k) => k.made) && designed ? designed.colors : [], box = $(".tones"), key = colors.join("|");
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.replaceChildren(...colors.map((rgb, n) => {
        const b = document.createElement("button");
        b.ariaLabel = `Color ${n + 1} of the cover`;
        b.style.setProperty("--tone", `rgb(${rgb.map(Math.round)})`);
        b.addEventListener("click", () => setTone(n));
        return b;
      }));
    }
    [...box.children].forEach((b, n) => { b.ariaPressed = String(n === tone); });
  }
  function setKinds(list, album, fresh) {
    const old = new Map(kindsOf === album ? kinds.map((k) => [k.key, k]) : []), front = [0, 1].map((c) => frontOf(c)?.key), had = [...sizes];
    const made0 = choices[pick]?.made, made = made0?.split(":")[0], { now, none } = engine.getRecords(), own = engine.getState().source === "own";
    kinds = list.map((k) => {
      const had = old.get(k.key);
      if (had && had.url === k.url) return Object.assign(had, { use: k.use, name: k.name });
      k.text = phEl("<b class=kind></b>");
      k.text.textContent = k.name;
      const { size, lines } = phKindSize(k.name);
      k.text.style.fontSize = `${size}px`;
      k.text.style.top = `${(149.5 - (lines * size * 1.16) / 2).toFixed(1)}px`;
      return k;
    });
    kindsOf = album;
    const places = new Map([...old].map(([key, k]) => [key, k.n]));
    for (const c of [0, 1]) sizes[c] = inCrate(c).length, inCrate(c).forEach((k, n) => { k.n = n; });
    worn = kinds.find((k) => (made ? k.style === made : k.key === "own" || k.key === "real " + now)) || null;
    if (worn?.made) wornTone = +made0.split(":")[1] || 0;
    drawTones();
    $(".kinds").replaceChildren(...kinds.map((k) => k.text));
    const missing = !own && !none && !inCrate(0).length;
    waits = missing ? engine.waitsFor() : "";
    $(".waits").dataset.for = missing ? waits || "loading" : "";
    [none ? "No real vinyl found for this album" : PH_WAITS[waits] || (away?.from || choices.some((o) => !o.made) ? "Loading the real vinyl…" : "Looking for real vinyls…"),
      own ? "Remove your photo to choose one of these" : "Making them up from the cover…"].forEach((t, c) => { all(".nothing")[c].textContent = t; });
    // The one in front stays there when others are found
    for (const c of [0, 1]) {
      const at = inCrate(c).findIndex((k) => k.key === front[c]);
      if (fresh || at < 0) { jump("pick" + c, worn?.crate === c ? worn.n : 0); for (const k of inCrate(c)) k.was = null; continue; }
      if (had[c] === sizes[c] && inCrate(c).every((k) => places.get(k.key) === k.n)) continue;
      // The numbers change under a finger or a movement, which goes on
      const m = moves["pick" + c], by = at - Math.round(m.to);
      m.from += by; m.to += by;
      if (swipe?.way === "y" && moves.crate.to === c) swipe.from += by, swipe.near += by;
      for (const k of inCrate(c)) k.was = places.has(k.key) ? { n: places.get(k.key), size: had[c], by } : null;
      jump("joined", 0); go("joined", 1, 500);
    }
    const more = !own && !!sizes[0] && engine.getRecords().searching;
    for (const [name, on] of [["more", +more], ["lone", +(sizes[0] === 1 && !more)]]) if (fresh) jump(name, on); else if (moves[name].to !== on) go(name, on, 700);
    if (fresh) jump("crate", worn ? worn.crate : inCrate(0).length ? 0 : 1);
    loadNear();
    draw();
  }
  let loading = 0, wanted = null; // tapped before its picture was there
  const HANDS = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 4) - 2)); // how many are made up at once, as in web/build.py
  const FAR = 6; // the pictures of those further away are given back
  /* The ones on the screen get their pictures first, then those at the front of the other crate and the next ones */
  function loadNear() {
    const c = moves.crate.to < 0.5 ? 0 : 1, near = (c, steps) => steps.map((n) => frontOf(c, n)); // it can be between the two under a finger
    for (const k of kinds) if (k.disc && Math.abs(turnTo(k) - Math.round(moves["pick" + k.crate].to)) > FAR) {
      k.disc.width = 0;
      Object.assign(k, { disc: null, rough: false, old: !!k.made });
    }
    const start = (k, quick, then) => { k.busy = true; press(k, quick).then(() => { k.busy = false; then?.(); loadNear(); }); };
    // Real ones only have to be opened, so the first of them don't wait for each other or for the made-up ones, which take longer
    for (const k of near(0, [0, 1, 2, 3])) if (k && !k.made && !k.disc && !k.failed && !k.busy) start(k);
    // Made-up ones take a phone a while, so all of them come as drafts first, those next to the one in front before the others. A draft
    // looks like the finished one, see web/build.py, so nobody sees the change.
    const distance = (k) => Math.abs(turnTo(k) - moves["pick" + k.crate].to);
    while (loading < HANDS) {
      const drafts = kinds.filter((k) => k.made && k.old && !k.rough && !k.failed && !k.busy).sort((a, b) => distance(a) - distance(b));
      const sharp = [...near(c, [0, 1, 2, 3]), ...near(1 - c, [0, 1, 2, 3]), ...near(c, [-1, 4, 5, -2])].filter((k) => k && (!k.disc || k.old) && !k.failed && !k.busy);
      const k = drafts[0] || sharp[0];
      if (!k) return;
      loading++;
      start(k, k === drafts[0], () => { loading--; });
    }
  }
  async function press(k, quick) {
    try {
      const look = k.made, url = quick ? await designed.small(look) : k.url || await k.press(), disc = await discOf(url);
      if (look === k.made) { // not in another color meanwhile
        if (!k.disc) k.since = performance.now();
        Object.assign(k, quick ? { disc, rough: true } : { url, disc, old: false, rough: false });
        draw();
        if (wanted === k && sheet === "list" && frontOf(moves.crate.to < 0.5 ? 0 : 1) === k) useKind(k);
      }
    } catch { k.failed = true; draw(); }
  }
  /* The crates are filled a moment after the vinyl is there, so they are ready when they are opened. On mobile data only then. */
  let filling = 0;
  function fillAhead() {
    clearTimeout(filling);
    filling = setTimeout(() => {
      if (document.hidden || !innerWidth || mode !== "app" || sheet || lyricsOn || setupOpen || !song || kindsOf === song.album || moves.vinyl.to !== 1 || (phone.wifi === false && look("search", "wifi") !== "any")) return;
      fillList(true, true);
    }, 2500);
  }

  /* The finger pulls the one in front down and away, or the last one up again, round and round. Sideways it brings the other crate. A tap uses the one
   * in front, or brings the one behind it. */
  const field = $(".field"), OUT = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - (1 - u) ** 3);
  let swipe = null; // { x, y, way, from, near, trail }
  const STEP = { y: 170, x: APART }; // px of the design from one to the next
  const unit = () => Math.min(innerWidth / 360, innerHeight / 780), last = (way) => (way === "x" ? 1 : inCrate(moves.crate.to).length - 1), moveOf = (way) => (way === "x" ? "crate" : "pick" + moves.crate.to);
  const loops = (way) => way === "y" && sizes[moves.crate.to] > 1;
  const goTo = (way, i) => { go(moveOf(way), loops(way) ? i : Math.max(0, Math.min(last(way), i)), 550, OUT); loadNear(); };
  field.addEventListener("pointerdown", (e) => {
    if (sheet !== "list" || !e.isPrimary) return;
    field.setPointerCapture(e.pointerId);
    clock = performance.now();
    swipe = { x: e.clientX, y: e.clientY, way: null };
    go("dip", 1, 120);
  });
  field.addEventListener("pointermove", (e) => {
    const s = swipe;
    if (!s) return;
    if (!s.way) {
      const [dx, dy] = [Math.abs(e.clientX - s.x), Math.abs(e.clientY - s.y)];
      if (Math.max(dx, dy) < 8) return;
      s.way = dx > dy ? "x" : "y";
      s.from = value(moveOf(s.way));
      Object.assign(s, { near: Math.round(s.from), x: e.clientX, y: e.clientY, trail: [] });
      go("dip", 0, 200);
    }
    const at = s.way === "x" ? -e.clientX : e.clientY, start = s.way === "x" ? -s.x : s.y;
    s.trail = [...s.trail, [e.timeStamp, at]].filter(([t]) => e.timeStamp - t < 90);
    const to = s.from + (at - start) / (STEP[s.way] * unit()), end = Math.max(0, last(s.way)), over = loops(s.way) ? 0 : to < 0 ? to : to > end ? to - end : 0;
    jump(moveOf(s.way), to - 0.75 * over);
  });
  const endSwipe = (e, dropped) => {
    const s = swipe;
    if (!s) return;
    swipe = null;
    go("dip", 0, 260);
    if (s.way) {
      const [t, from] = s.trail[0], at = s.way === "x" ? -e.clientX : e.clientY, speed = dropped ? (at - from) / Math.max(16, e.timeStamp - t) / (STEP[s.way] * unit()) : 0; // steps a millisecond
      const now = moves[moveOf(s.way)].to, to = Math.abs(speed) > 0.0012 ? (speed > 0 ? Math.floor(now) + 1 : Math.ceil(now) - 1) : Math.round(now);
      return goTo(s.way, Math.max(s.near - 1, Math.min(s.near + 1, to)));
    }
    if (!dropped) return;
    const front = Math.round(moves[moveOf("y")].to);
    if ((e.clientY - innerHeight / 2) / unit() + 390 < PH_APP.list[1] - LONE * value("lone") * (1 - Math.min(1, value("crate"))) - 4) return goTo("y", front + 1);
    useKind(frontOf(moves.crate.to));
  };
  field.addEventListener("pointerup", (e) => endSwipe(e, true));
  field.addEventListener("pointercancel", (e) => endSwipe(e, false));
  field.addEventListener("click", (e) => { if (e.detail === 0) useKind(frontOf(moves.crate.to)); }); // by a screen reader or a keyboard
  for (const b of all(".which button")) b.addEventListener("click", () => goTo("x", +b.value));
  addEventListener("keydown", (e) => {
    const [way, by] = { ArrowRight: ["x", 1], ArrowLeft: ["x", -1], ArrowDown: ["y", 1], ArrowUp: ["y", -1] }[e.key] || [];
    if (way && sheet === "list") goTo(way, Math.round(moves[moveOf(way)].to) + by);
  });

  let carrying = 0;
  function useKind(k) {
    if (!k) return;
    if (isWorn(k) || !k.use) return closeAll();
    if (!k.disc || (k.old && !k.rough)) return void (wanted = k); // still being made
    // A draft is on until the engine has made the finished one
    wanted = null;
    // From here on it is the record itself, so it goes under the arm and the cover like any other
    before.width = before.height = k.disc.width;
    before.getContext("2d").drawImage(k.disc, 0, 0);
    jump("photo", 0);
    if (moves.vinyl.to !== 1) jump("vinyl", 1);
    carried = k;
    worn = k;
    wornTone = tone;
    go("pick" + k.crate, turnTo(k), 800);
    k.use();
    if (borrowing) setGround();
    closeAll();
    clearTimeout(carrying);
    carrying = setTimeout(putDown, 6000); // whatever happened to it
  }
  /* The engine has the chosen picture now */
  function putDown() {
    if (!carried) return;
    clearTimeout(carrying);
    carried = null;
    go("photo", 1, 250);
  }
  // The engine only lists the made-up ones next to a real one if that doesn't suit the cover
  async function wearMade(made) {
    if (!choices.some((c) => c.made)) {
      const album = song.album, designs = await designsFor(readSong()).catch(() => null);
      if (!designs || song?.album !== album) return;
      const now = choices[pick];
      choices = [...designs, ...choices];
      pick = Math.max(0, choices.indexOf(now));
    }
    engine.setDesign(made);
  }

  /* The settings */
  function drawOptions() {
    for (const group of all(".set > [data-key]")) {
      const { key } = group.dataset, now = key === "lock" ? String(+(has.lock && has.overlay)) : look(key, { arm: "silver", search: "wifi", tint: "auto" }[key]);
      for (const b of group.children) b.setAttribute("aria-pressed", String(b.value === now));
    }
    go("graphite", look("arm", "silver") === "graphite" ? 1 : 0, moves.graphite ? 350 : 0);
  }
  for (const group of all(".set > [data-key]")) group.addEventListener("click", ({ target: { value } }) => {
    if (!value) return;
    const { key } = group.dataset;
    if (key === "lock") return phone.send("lock", value === "1");
    settings.set("phone-" + key, value);
    if (key === "search") engine.networkChanged();
    if (key === "tint") root.classList.add("tinted"), paintApp();
    drawOptions();
    draw();
  });
  $(".token").addEventListener("click", () => openSheet("key"));
  $(".site").addEventListener("click", () => phone.send("open", "https://www.discogs.com/settings/developers"));
  $(".key").addEventListener("submit", (e) => {
    e.preventDefault();
    const input = $("input", e.currentTarget), token = input.value.trim();
    if (!token) return;
    input.value = "";
    engine.setToken(token);
    goBack();
    refresh();
  });

  /* ---- the first start ---- */
  let setupOpen = false;
  function drawSetup() {
    const token = !!settings.get("token"), done = { listener: has.listener, overlay: has.overlay && has.lock, xiaomi: !!settings.get("phone-xiaomi"), token };
    $("[data-step=xiaomi]").hidden = !PH_XIAOMI.test(has.brand);
    setupOpen = mode === "app" && (!has.listener || !settings.get("phone-started"));
    root.classList.toggle("starting", setupOpen);
    for (const s of all(".step")) s.classList.toggle("ok", done[s.dataset.step]);
    $(".done").disabled = !has.listener;
  }
  const steps = {
    listener: () => phone.send("listener", true), overlay: () => phone.send("lock", true), token: () => openSheet("key"),
    // Whether they are on can't be read, so the step counts as done once they were opened
    xiaomi: () => { settings.set("phone-xiaomi", "1"); phone.send("xiaomi"); drawSetup(); },
  };
  for (const s of all(".step")) s.querySelector("button").addEventListener("click", steps[s.dataset.step]);
  // Android keeps this access from apps that didn't come from a store until it is allowed on the app's own page
  $(".blocked").addEventListener("click", () => { phone.send("appInfo"); });
  $(".done").addEventListener("click", () => { settings.set("phone-started", "1"); drawSetup(); if (has.overlay && has.lock) openClock(true); else draw(); });
  for (const b of all(".open")) b.addEventListener("click", () => phone.send("spotify"));
  $(".enter").addEventListener("click", () => phone.send("spinyl")); // after the fingerprint or the PIN
  for (const a of all(".credit")) a.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); phone.send("open", a.dataset.url); });

  /* ---- the lock screen under the finger: a tap for the next type, up for the phone's own lock screen ---- */
  let touch = null;
  root.addEventListener("pointerdown", (e) => { if (mode === "lock" && e.isPrimary && !e.target.closest("button")) touch = { x: e.clientX, y: e.clientY, at: performance.now(), link: !!e.target.closest("a") }; });
  // Nothing moves with the finger: as soon as it clearly goes up, the phone's own lock screen is there
  root.addEventListener("pointermove", (e) => {
    if (!touch) return;
    const up = touch.y - e.clientY;
    if (up > 24 && up > 1.5 * Math.abs(e.clientX - touch.x)) {
      if (touch.link) addEventListener("click", swallow, { capture: true, once: true }), setTimeout(() => removeEventListener("click", swallow, true), 1000); // it began on the link, which wasn't meant
      touch = null;
      phone.send("away");
    }
  });
  root.addEventListener("pointerup", (e) => {
    if (!touch) return;
    const moved = Math.hypot(e.clientX - touch.x, e.clientY - touch.y), time = performance.now() - touch.at, { link } = touch;
    touch = null;
    if (!link && moved < 12 && time < 600 && onRecord(e)) next();
  });
  root.addEventListener("pointercancel", () => { touch = null; });

  /* ---- the clock: its font, its size, and one line or two ---- */
  let clockFont = "Bevan", fontsAsked = false;
  // "" is Bevan, own: comes with the app, text is the font of the phone's own texts, and all others are on the phone
  const fontOf = async (id) => {
    if (!id) return "Bevan";
    const name = "phone " + id, url = id.startsWith("own:") ? `fonts/clock-${id.slice(4)}.woff2` : id === "text" ? "/font/text" : `/font/clock?id=${encodeURIComponent(id)}`;
    if (![...document.fonts].some((f) => f.family.replace(/"/g, "") === name)) document.fonts.add(await new FontFace(name, `url("${url}")`).load());
    return name;
  };
  const strip = $(".strip"), samples = () => [...strip.children];
  async function wearFont() {
    const id = settings.get("phone-clock-font") || "";
    let worn = id, font = await fontOf(id).catch(() => null);
    if (!font) (worn = id === "text" ? "own:roboto" : ""), (font = await fontOf(worn).catch(() => "Bevan")); // not on this phone
    await document.fonts.load(`100px "${font}"`).catch(() => {});
    if (id !== (settings.get("phone-clock-font") || "")) return; // another one was chosen meanwhile
    clockFont = font;
    face.dataset.t = "";
    drawClock();
    for (const b of samples()) b.setAttribute("aria-pressed", String(b.value === worn));
    draw();
  }
  function sample(id, name, font) {
    const b = phEl("<button class=sample><svg></svg></button>");
    b.value = id;
    b.ariaLabel = name;
    b.font = font;
    b.addEventListener("click", () => { settings.set("phone-clock-font", id); wearFont(); });
    return b;
  }
  const drawSamples = (some = samples()) => { for (const b of some) phFace($("svg", b), ...timeNow(), b.font); };
  const toWorn = () => { const b = samples().find((b) => b.ariaPressed === "true"); if (b) strip.scrollLeft = b.offsetLeft - 180 + b.offsetWidth / 2; };
  async function fillStrip() {
    const own = ["", ...PH_FACES.map((name) => "own:" + name)], fonts = await Promise.all(own.map((id) => fontOf(id).catch(() => null)));
    await document.fonts.load('100px "Bevan"').catch(() => {});
    strip.replaceChildren(...own.map((id, i) => fonts[i] && sample(id, `Font ${i + 1}`, fonts[i])).filter(Boolean));
  }
  let filled = null;
  async function openClock(start = false) {
    atStart = start;
    jump("size", sizeOf());
    jump("one", +inOne());
    openSheet("clock");
    await (filled ||= fillStrip());
    if (!fontsAsked) (fontsAsked = true), phone.send("fonts");
    drawSamples();
    await wearFont();
    toWorn();
  }
  function setLines(one, time = 600) {
    settings.set("phone-clock-lines", one ? "1" : "2");
    go("one", +one, time);
    go("size", sizeOf(), time);
  }
  $(".change").addEventListener("click", () => openClock());
  $(".use").addEventListener("click", goBack);
  frameEl.tabIndex = -1; // the button at its corner does the same
  frameEl.ariaHidden = "true";
  for (const b of [frameEl, turn]) b.addEventListener("click", () => setLines(!inOne()));
  // The corner stays under the finger, and the clock grows from the middle of its upper edge
  let pulled = null;
  const setSize = (z) => { settings.set("phone-clock-size", Math.max(PH_SMALLEST, Math.min(phLargest(inOne()), z)).toFixed(3)); jump("size", sizeOf()); };
  const reach = (e) => { const b = app.getBoundingClientRect(), k = b.width / 360; return Math.hypot((e.clientX - b.left) / k - 180, (e.clientY - b.top) / k - 85); };
  pull.addEventListener("pointerdown", (e) => { if (!e.isPrimary) return; pull.setPointerCapture(e.pointerId); pulled = { size: sizeOf(), from: reach(e) }; });
  pull.addEventListener("pointermove", (e) => { if (pulled && e.isPrimary) setSize((pulled.size * reach(e)) / pulled.from); });
  for (const end of ["pointerup", "pointercancel"]) pull.addEventListener(end, () => { pulled = null; });
  pull.addEventListener("keydown", (e) => { const by = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key]; if (by) e.preventDefault(), setSize(sizeOf() + by); });

  /* A screenshot of the phone's own lock screen sets all three. It stays on the phone. */
  const shot = Object.assign(document.createElement("input"), { type: "file", accept: "image/*", hidden: true }), match = $(".clock .shot");
  root.append(shot);
  match.addEventListener("click", () => shot.click());
  shot.addEventListener("change", async () => {
    const file = shot.files[0];
    shot.value = "";
    if (!file) return;
    match.disabled = true;
    try {
      const picture = await createImageBitmap(file), found = await phFindClock(picture, samples().map((b) => ({ id: b.value, font: b.font })));
      picture.close();
      if (!found) return phone.onNote("No clock found in that picture");
      settings.set("phone-clock-size", ((found.height * innerWidth) / (app.getBoundingClientRect().width / 360) / PH_CLOCK.digit).toFixed(3));
      settings.set("phone-clock-font", found.ids[0]);
      setLines(found.one);
      const now = new Map(samples().map((b) => [b.value, b]));
      strip.prepend(...found.ids.map((id) => now.get(id)).filter(Boolean)); // the closest first
      await wearFont();
      strip.scrollTo({ left: 0, behavior: "smooth" });
    } catch { phone.onNote("That picture can't be read"); } finally { match.disabled = false; }
  });

  /* Before anything was chosen, the clock is a guess from who made the phone. Once Spinyl was started it is never changed. */
  function guessClock() {
    if (!has.brand || settings.get("phone-started") || settings.get("phone-clock-lines") || settings.get("phone-clock-font")) return;
    const own = /samsung/i.test(has.brand) || PH_XIAOMI.test(has.brand), pixel = /google/i.test(has.brand);
    settings.set("phone-clock-font", own ? "text" : pixel ? "own:google-sans-flex" : "own:roboto");
    settings.set("phone-clock-lines", pixel ? "2" : "1");
    wearFont();
  }

  /* ---- time ---- */
  const timeNow = () => {
    const now = new Date(), minutes = String(now.getMinutes()).padStart(2, "0");
    return [has.h24 ? String(now.getHours()).padStart(2, "0") : String(now.getHours() % 12 || 12), minutes];
  };
  /* In the settings the clock itself stands for its setting, in one line, which starts where the other words do */
  function drawChange(h, m) {
    const el = $(".change svg"), long = phFace(el, h, m, clockFont, true), { width, height } = phClock(true), high = 28;
    el.setAttribute("viewBox", `${((width - long) / 2).toFixed(2)} 0 ${long.toFixed(2)} ${height}`);
    el.setAttribute("width", ((high * long) / height).toFixed(2));
    el.setAttribute("height", high);
  }
  /* The date, and beside it the battery as a little vinyl: its outer ring is the charge */
  let battery = null;
  function drawDay() {
    for (const el of [dayEl, shownDay]) {
      const [date, charge] = el.children;
      date.textContent = dayEl.dataset.day;
      charge.hidden = !battery;
      if (!battery) continue;
      $(".left", charge).setAttribute("stroke-dasharray", `${battery.level} 100`);
      $(".hub", charge).setAttribute("d", battery.charging ? "M12.060 5.900 7.300 12.020h3.315l-.765 4.080 4.845-6.120H11.380z" : "M11 5.600a5.400 5.400 0 1 0 0 10.800a5.400 5.400 0 1 0 0-10.800zM11 9.600a1.400 1.400 0 1 1 0 2.800a1.400 1.400 0 1 1 0-2.800z");
      charge.lastElementChild.textContent = `${battery.level}%`;
      charge.ariaLabel = `Battery ${battery.level}%${battery.charging ? ", charging" : ""}`;
    }
    shownFace.dataset.one = "";
  }
  function drawClock() {
    const [h, m] = timeNow(), day = new Date().toLocaleDateString(navigator.language, { weekday: "short", day: "numeric", month: "short" }).replace(/,/g, "");
    const one = inOne(), t = h + m + one;
    if (face.dataset.t !== t) (face.dataset.t = t), phFace(face, h, m, clockFont, one), (shownFace.dataset.one = ""), drawSamples(), drawChange(h, m);
    if (dayEl.dataset.day !== day) (dayEl.dataset.day = day), drawDay();
    const shows = value("one") >= 0.5;
    if (sheet === "clock" && shownFace.dataset.one !== String(shows)) (shownFace.dataset.one = shows), (faceLong = phFace(shownFace, h, m, clockFont, shows)), (dayLong = shownDay.offsetWidth), draw();
  }
  setInterval(drawClock, 1000);
  drawClock();
  wearFont();

  /* ---- Android ---- */
  /* A short message. It follows the finger up or to a side and is gone from there, and a tap closes it too. */
  const toast = $(".toast"), putToastAway = () => { clearTimeout(toastTimer); toast.classList.remove("on", "held"); };
  let toastTimer = 0, flung = null; // { x, y, way: along which it goes }
  toast.addEventListener("pointerdown", (e) => {
    e.stopPropagation(); // not a swipe on the lock screen
    if (!e.isPrimary) return;
    toast.setPointerCapture(e.pointerId);
    clearTimeout(toastTimer);
    flung = { x: e.clientX, y: e.clientY, way: "", by: 0 };
  });
  toast.addEventListener("pointermove", (e) => {
    const f = flung;
    if (!f) return;
    const [dx, dy] = [e.clientX - f.x, e.clientY - f.y];
    if (!f.way && Math.hypot(dx, dy) < 6) return;
    f.way ||= Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    f.by = f.way === "x" ? dx : dy > 0 ? dy / 5 : dy; // down it hardly gives way
    toast.classList.add("held");
    toast.style.translate = f.way === "x" ? `${f.by}px 0` : `0 ${f.by}px`;
  });
  const letToastGo = (e, dropped) => {
    const f = flung;
    if (!f) return;
    flung = null;
    toast.classList.remove("held");
    if (dropped && (!f.way || (f.way === "x" ? Math.abs(f.by) > 40 : f.by < -14))) {
      if (f.way) toast.style.translate = f.way === "x" ? `${Math.sign(f.by) * innerWidth}px 0` : "0 -120px";
      return putToastAway();
    }
    toast.style.translate = "";
    toastTimer = setTimeout(putToastAway, 2500);
  };
  toast.addEventListener("pointerup", (e) => letToastGo(e, true));
  toast.addEventListener("pointercancel", (e) => letToastGo(e, false));
  Object.assign(phone, {
    /* The fonts on the phone, one after the other, as some are large. Those without digits are left out. */
    async setFonts(list) {
      await filled;
      const pen = document.createElement("canvas").getContext("2d"), wide = (font) => { pen.font = font; return pen.measureText("0123456789").width; };
      for (const { id, name } of [{ id: "text", name: "The phone's own font" }, ...list]) {
        const font = await fontOf(id).catch(() => null);
        if (!font || wide(`90px "${font}", monospace`) !== wide(`90px "${font}", serif`)) continue;
        const b = sample(id, name.replace(/[-_]+/g, " "), font);
        b.ariaPressed = String(id === settings.get("phone-clock-font"));
        if (id === "text") strip.firstChild.after(b); else strip.append(b);
        drawSamples([b]);
        if (b.ariaPressed === "true") toWorn();
      }
    },
    /* How far the camera comes down from the top, in the page's pixels */
    setRoom(room) { topRoom = room; resized(); },
    setBattery(level, charging) { battery = { level, charging }; drawDay(); drawClock(); draw(); },
    onNote(text) {
      toast.textContent = text;
      toast.style.translate = "";
      toast.classList.add("on");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(putToastAway, 4500);
    },
    /* What Android allows and how the phone is set: see Page.kt */
    setPhone(now) {
      has = { ...has, ...now };
      const changed = ["wifi", "online"].some((k) => k in now && now[k] !== phone[k]);
      for (const k of ["wifi", "online"]) if (k in now) phone[k] = now[k];
      if (changed) networkChanged();
      guessClock();
      drawOptions();
      drawSetup();
      drawClock();
      draw();
    },
    /* The page is in the app or over the lock screen. The lock screen is as it was left, also after the phone was unlocked. */
    /* turns: the lock screen becomes the app, in the same window */
    setMode(now, fresh, turns) {
      const seen = turns && mode === "lock" && now === "app" && up && !document.hidden && !!song;
      if (now === "lock" && (fresh || mode !== "lock")) { const last = Math.min(2, +look("type", 0)); type = { from: last, to: last, time: 0 }; jump("type", 0); touch = null; }
      if (now === "app") phone.dark = false;
      if (now !== mode) {
        closeAll();
        for (const name of ["list", "options", "clock", "key", "lyrics"]) jump(name, 0);
        side = 0; jump("side", 0);
        if (carried) (carried = null), jump("photo", 1);
        lyricsAre(false);
      }
      mode = now;
      root.dataset.mode = mode;
      drawSetup();
      root.classList.toggle("opening", seen && !setupOpen);
      lock.style.opacity = app.style.opacity = "";
      jump("opening", 1);
      if (seen && !setupOpen) app.style.opacity = 0, jump("opening", 0), go("opening", 1, 750);
      tellScreen();
      resized();
    },
    /* The lock screen is still dark after the screen came on, see LockActivity.kt */
    setDark(on) { phone.dark = on; },
    /* Puts everything where it belongs, and tells if the song that plays is there: with its vinyl, or if that has to be looked for, its cover */
    settle() {
      arrive();
      draw();
      if (!song) return true;
      const state = engine.getState();
      return !leaving && !!song.art && nowCover.dataset.src === song.art && !!nowCover.dataset.has && ((state.onDisc !== "none" && !state.late) || state.searching);
    },
    /* The Back key. false: Android leaves the app, or shows the phone's own lock screen. */
    back() {
      if (sheet) return goBack(), true;
      if (lyricsOn) return setLyrics(false), true;
      return false;
    },
    /* How the phone is held: 0 upright, 1 on its left side, -1 on its right. The lyrics turn with it. */
    tilt(to) {
      if (!lyricsOn || (to ? side && moves.way.to === to : !side)) return;
      if (to) value("side") > 0 ? go("way", to, 750) : jump("way", to);
      side = Math.abs(to);
      scroll = null;
      go("side", side, 750);
      lyricsAre(true);
      toLine();
    },
  });
  // The screen comes on: whatever would still move is where it was going, and the arm is where the song is
  function arrive() {
    // In the dark the last cover is no worse than an empty one
    if (!phone.dark || prepared.get(song?.art)?.picture) { coverBy = 0; if (leaving) slide(false); }
    for (const m of Object.values(moves)) m.time = 0;
    jump("armed", +(!!song && moves.vinyl.to === 1)); // or it would only begin to fade out now
    if (type.time) type = { from: type.to, to: type.to, time: 0 };
    lift.time = 0;
    lift.at = armTo();
  }
  function networkChanged() {
    engine.networkChanged();
    if (sheet === "list") fillList();
    if (words.failed) lyricsOn ? readLyrics() : (words.of = "");
  }
  // Android tells of Wi-Fi and of a connection that works, the page itself of having none at all
  for (const event of ["online", "offline"]) addEventListener(event, networkChanged);
  function resized() {
    up = innerHeight >= innerWidth;
    draw();
  }
  addEventListener("resize", resized);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) return;
    drawClock();
    const old = engine.takeOffOld(); // before the movements end, so its vinyl is gone at once
    arrive();
    const state = engine.getState();
    // Without a connection meanwhile, for example with the screen off
    if (song && !old && state.onDisc === "none" && !state.searching) engine.onSwitch(true);
    else engine.onShown();
    draw();
  });

  player.addEventListener("songchange", songChanged);
  player.addEventListener("onplaypause", () => { drawPlaying(); draw(); });
  player.addEventListener("onprogress", draw);
  drawPlaying();
  drawOptions();
  paintApp();
  root.dataset.mode = mode;
  drawSetup();
  resized();
  // The engine isn't listening yet, and neither is anyone to the first photo
  setTimeout(() => { songChanged(); phone.send("ready"); });

  return {
    isOn: () => true,
    isShown: () => true, // also with the screen off, so the record is there when it turns on
    refresh,
    // The last album's record is still on: the next one is loaded and goes on right after this
    async putAway(wanted) {
      if (!song || albumShown === song.album) return;
      const { album } = song, p = prepare(song.art); // the background too, but it isn't waited for much longer
      if (p) await Promise.race([p.all, new Promise((r) => setTimeout(r, 600))]);
      while (p && !p.picture && prepared.get(song?.art) === p && performance.now() < coverBy) await new Promise((r) => setTimeout(r, 50));
      // Skipped again meanwhile: the record isn't put on, so the one that is on is still another album's
      if (song?.album === album && albumShown !== album && wanted()) slide(true);
    },
    // Where the needle is on the screen, at a share of the song, or a point further up the arm
    getNeedle(p, along = 1) {
      const { box, pivot, angle, scale, turn } = drawn, L = RV_GEO.armLength * along, a = ((p === undefined ? angle : phArm(pivot, p)) * Math.PI) / 180, t = (turn * Math.PI) / 180;
      const [x, y] = [box[0] + ((pivot[0] - Math.sin(a) * L) / 100) * box[2], box[1] + ((pivot[1] + Math.cos(a) * L) / 100) * box[2]];
      return { x: innerWidth / 2 + scale * (x * Math.cos(t) - y * Math.sin(t)), y: innerHeight / 2 + scale * (x * Math.sin(t) + y * Math.cos(t)) };
    },
    getPose: pose, getMode: () => ({ mode, type, sheet, lyricsOn }), getCrates: () => kinds.map(({ made, disc, rough }) => ({ made: !!made, there: !!disc, sharp: !!disc && !rough })), getDiscs: () => kinds.filter((k) => k.made).map(({ made, disc, rough }) => ({ made, disc, rough })),
  };
}
