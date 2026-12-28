/*
 * Spinyl: Spotify integration.
 *
 * Puts a record element where Spotify shows the album cover, and leaves the
 * rest of Spotify's UI alone. Finding, cutting and spinning the record belong
 * to the engine passed to createSpinylUI(); nothing here knows how they work.
 *
 * engine = {
 *   element           the canvas that shows the record
 *   grab(), turn(degrees), letGo(degrees per second)   the record in the user's hand
 *   expect(playing)   play or pause was just asked for
 *   push(degrees)     turns the record smoothly while the arm is moved
 *   fit(width)        the record is now this wide on the page
 *   settings          { get(key), set(key, text) }
 *   getState() -> { source: "discogs" | "archive" | "made" | "own" | "none", discogsUrl, note,
 *                   onDisc: the same for the record on the screen, late: that is still the last album's,
 *                   canTryAnother, crackle, hasToken }
 *   onShown()         the record came on screen
 *   getLyrics(uri) -> { synced, lines: [{ at, text }], by }, no lines if there are none, or null if they can't be loaded,
 *   useOwnPhoto(file), removeOwnPhoto(), getRecords(), showRecord(key), setCrackle(on), setToken(text)
 * }
 */
const RV_SPRITES = {
  silver: { arm: "@@arm-silver.webp@@", base: "@@base-silver.webp@@", knob: "@@knob-silver.webp@@" },
  graphite: { arm: "@@arm-graphite.webp@@", base: "@@base-graphite.webp@@", knob: "@@knob-graphite.webp@@" },
  armShadow: "@@arm-shadow.webp@@",
  baseShadow: "@@base-shadow.webp@@",
};

/* ------------------------------------------------------------------ layout
 * Everything is a percentage of the cover square. The record is centered in it
 * and as wide as it is; the arm's pivot sits in the empty top right corner.
 */
const RV_GEO = {
  record: { x: 50, y: 50, r: 50 },
  pivot: { x: 94, y: 7 },
  armLength: 66,
  restAngle: -5, // clear of the record's edge
  grooveOuter: 0.965, // share of the record's radius
  grooveInner: 0.42,
  // Sprite boxes relative to the pivot: left, top, width, height.
  arm: [-7, -10, 16, 79],
  base: [-8, -8, 16, 16],
  shadowPad: 4, // blank edge around the shadow sprites
};

/* Clockwise turn of the arm from hanging straight down, for a groove radius. */
function rvArmAngle(progress) {
  const { record, pivot, armLength: L, grooveOuter, grooveInner } = RV_GEO;
  const dx = pivot.x - record.x;
  const dy = record.y - pivot.y;
  const d = Math.hypot(dx, dy);
  const p = Math.min(1, Math.max(0, progress || 0));
  const r = record.r * (grooveOuter + (grooveInner - grooveOuter) * p);
  const toSpindle = Math.atan2(dx, dy);
  const offset = Math.acos((d * d + L * L - r * r) / (2 * d * L));
  return ((toSpindle - offset) * 180) / Math.PI;
}

/* The other way round: how far into the side the needle is at this angle. Below 0 it is off the record. */
function rvArmProgress(angle) {
  const { record, pivot, armLength: L, grooveOuter, grooveInner } = RV_GEO;
  const a = (angle * Math.PI) / 180;
  const r = Math.hypot(pivot.x - Math.sin(a) * L - record.x, pivot.y + Math.cos(a) * L - record.y) / record.r;
  return (grooveOuter - r) / (grooveOuter - grooveInner);
}

/* ----------------------------------------------------------------- tonearm
 * onDrag(degrees, progress) runs while the arm is moved by hand.
 * onDrop(progress, cancelled) runs when the arm is let go: 0..1 on the record, null beside it.
 * onTap() runs when it is only tapped.
 * getLabel(progress) is the text shown next to the needle meanwhile.
 */
/* Past the last groove the arm is over the label, and past its rest it is pushed away: that skips to the next song or goes back
 * to the previous one. Both take a clear push, and the arm follows the mouse only partly there. */
const RV_SKIP = { next: 6, back: 10 }; // degrees by the mouse
const RV_SKIP_GIVE = 0.6;
/* The end of a drag also counts as a click on whatever is under the mouse. */
function rvSwallowClick() {
  const swallow = (e) => (e.stopPropagation(), e.preventDefault());
  addEventListener("click", swallow, true);
  setTimeout(() => removeEventListener("click", swallow, true));
}

function rvCreateTonearm({ onDrop, onDrag, onTap, getLabel }) {
  const { pivot, arm, base, shadowPad: pad, armLength: L } = RV_GEO;
  const root = document.createElement("div");
  root.className = "rv-tonearm";
  const layer = (src, [l, t, w, h], extra = 0) => {
    const img = document.createElement("img");
    img.src = src;
    img.alt = "";
    img.draggable = false;
    img.style.cssText =
      `left:${pivot.x + l - extra}%;top:${pivot.y + t - extra}%;` +
      `width:${w + extra * 2}%;height:${h + extra * 2}%;` +
      `transform-origin:${((extra - l) / (w + extra * 2)) * 100}% ${((extra - t) / (h + extra * 2)) * 100}%`;
    root.append(img);
    return img;
  };
  const baseShadow = layer(RV_SPRITES.baseShadow, base, pad);
  baseShadow.style.transform = "translate(3%, 3.6%)";
  baseShadow.style.opacity = 0.5;
  const foot = layer(RV_SPRITES.graphite.base, base);
  const shadow = layer(RV_SPRITES.armShadow, arm, pad);
  const metal = layer(RV_SPRITES.graphite.arm, arm);
  const grip = document.createElement("div"); // wider than the arm, so it is easy to grab
  grip.className = "rv-grip";
  const GRIP = [-6.5, 4, 13, L + 6];
  grip.style.cssText =
    `left:${pivot.x + GRIP[0]}%;top:${pivot.y + GRIP[1]}%;width:${GRIP[2]}%;height:${GRIP[3]}%;` +
    `transform-origin:50% ${(-GRIP[1] / GRIP[3]) * 100}%`;
  const label = document.createElement("div");
  label.className = "rv-time";
  label.hidden = true;
  root.append(grip, label);

  // Heights above the record, in % of the square; the light comes from the upper left.
  const PIVOT_HEIGHT = 2.6;
  const LIFT_HEIGHT = 2.2;
  const LIGHT = [0.62, 0.78];

  let angle = RV_GEO.restAngle;
  let lift = 1;
  let target = angle;
  let playing = false;
  let frame = 0;
  let last = 0;
  let follow = false; // the record is turned by hand: the needle stays in the groove
  let drag = null; // { wanted, hand, moved, x, y, back, skip }

  const draw = () => {
    root.classList.toggle("rv-out", angle < RV_GEO.restAngle - 0.5); // pushed past its rest, or on its way back
    grip.style.transform = `rotate(${angle.toFixed(3)}deg)`;
    metal.style.transform = `rotate(${angle.toFixed(3)}deg) scale(${(1 + lift * 0.008).toFixed(4)})`;
    // The shadow touches the needle on the groove and drifts away from it with
    // height, so it is the arm's outline moved by two known points.
    const a = (angle * Math.PI) / 180;
    const p = [LIGHT[0] * PIVOT_HEIGHT, LIGHT[1] * PIVOT_HEIGHT];
    const s = [
      -Math.sin(a) * L + LIGHT[0] * lift * LIFT_HEIGHT,
      Math.cos(a) * L + LIGHT[1] * lift * LIFT_HEIGHT,
    ];
    const v = [s[0] - p[0], s[1] - p[1]];
    const turn = (Math.atan2(-v[0], v[1]) * 180) / Math.PI;
    const w = arm[2] + pad * 2;
    const h = arm[3] + pad * 2;
    shadow.style.transform =
      `translate(${((p[0] / w) * 100).toFixed(2)}%, ${((p[1] / h) * 100).toFixed(2)}%) ` +
      `rotate(${turn.toFixed(3)}deg) scale(${(Math.hypot(...v) / L).toFixed(4)})`;
    shadow.style.opacity = (0.62 - lift * 0.2).toFixed(3);
  };

  const step = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const gap = target - angle;
    // Like a cueing lever: up, across, then down.
    const down = follow && lift < 0.4;
    const mustMove = !drag && !down && Math.abs(gap) > 0.6;
    const wantLift = drag || mustMove ? 1 : playing ? 0 : 0.5;
    lift += (wantLift - lift) * (1 - Math.exp(-dt * (wantLift ? 9 : 5)));
    if (Math.abs(wantLift - lift) < 0.002) lift = wantLift;
    if (drag) angle += gap * (1 - Math.exp(-dt * 30));
    else if (down) angle += gap * (1 - Math.exp(-dt * 15));
    else if (!mustMove) angle = lift < 0.05 ? target : angle + gap * (1 - Math.exp(-dt * 6));
    else if (lift > 0.8) angle += Math.sign(gap) * Math.min(Math.abs(gap), Math.max(4, Math.abs(gap) * 6) * dt);
    draw();
    const settled = lift === wantLift && Math.abs(target - angle) < 0.01;
    if (settled) angle = target;
    frame = settled ? 0 : requestAnimationFrame(step);
  };

  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(step);
  };

  /* ---- moving the arm by hand ---- */
  // Right beside the pivot a small move of the mouse is a large turn, so there it counts for less
  const pointerAt = (e) => {
    const box = root.getBoundingClientRect();
    const dx = e.clientX - (box.left + (box.width * pivot.x) / 100);
    const dy = e.clientY - (box.top + (box.height * pivot.y) / 100);
    return { a: (Math.atan2(-dx, dy) * 180) / Math.PI, weight: Math.min(1, Math.hypot(dx, dy) / ((box.width * L * 0.35) / 100)) };
  };
  const onRecord = (a) => {
    const p = rvArmProgress(a);
    return p < -0.03 ? null : Math.min(1, Math.max(0, p));
  };
  const letGo = (dropped) => {
    if (!drag) return;
    const { moved, back, skip } = drag;
    drag = null;
    label.hidden = true;
    root.classList.remove("rv-held");
    rvSwallowClick();
    const progress = onRecord(target);
    if (dropped && moved) {
      playing = progress !== null && !skip;
      target = playing ? rvArmAngle(progress) : RV_GEO.restAngle;
    } else target = back;
    wake();
    if (moved) onDrop(progress, !dropped, skip);
    else if (dropped) onTap();
  };
  grip.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault();
    try { grip.setPointerCapture(e.pointerId); } catch {}
    drag = { wanted: angle, hand: pointerAt(e), moved: false, x: e.clientX, y: e.clientY, back: target, skip: null };
    target = angle;
    root.classList.add("rv-held");
    wake();
  });
  grip.addEventListener("pointermove", (e) => {
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) drag.moved = true;
    if (!drag.moved) return;
    const before = target;
    // Added up in small steps, as the angle starts over from the other side above the pivot
    const hand = pointerAt(e);
    drag.wanted += (((hand.a - drag.hand.a + 540) % 360) - 180) * Math.min(hand.weight, drag.hand.weight);
    drag.hand = hand;
    const wanted = drag.wanted;
    const [rest, end] = [RV_GEO.restAngle, rvArmAngle(1)];
    drag.skip = wanted > end + RV_SKIP.next ? "next" : wanted < rest - RV_SKIP.back ? "back" : null;
    const free = Math.min(end, Math.max(rest, wanted));
    target = free + Math.min(RV_SKIP.next + 2, Math.max(-RV_SKIP.back - 2, wanted - free)) * RV_SKIP_GIVE;
    // Only the grooves turn the record: beside it, and lifted over the label, the needle touches nothing
    const groove = (a) => Math.min(end, Math.max(rvArmAngle(0), a));
    onDrag(groove(target) - groove(before), drag.skip ? null : onRecord(target));
    const a = (target * Math.PI) / 180;
    label.hidden = false;
    label.textContent = getLabel(onRecord(target), drag.skip);
    label.hidden = !label.textContent;
    label.style.left = `min(${pivot.x - Math.sin(a) * L}%, 100% - var(--rv-edge, 34px))`;
    label.style.top = `${pivot.y + Math.cos(a) * L}%`;
    wake();
  });
  grip.addEventListener("pointerup", () => letGo(true));
  grip.addEventListener("pointercancel", () => letGo(false));
  grip.addEventListener("lostpointercapture", () => letGo(false));

  draw();
  return {
    element: root,
    grip,
    /* "graphite", "silver" or "off" */
    setFinish(finish) {
      root.hidden = finish === "off";
      if (root.hidden) return;
      foot.src = RV_SPRITES[finish].base;
      metal.src = RV_SPRITES[finish].arm;
    },
    /* progress 0..1; the arm waits on its rest while paused */
    update(progress, isPlaying, byHand = false) {
      if (drag) return;
      follow = byHand;
      const nextTarget = isPlaying && progress !== null ? rvArmAngle(progress) : RV_GEO.restAngle;
      if (nextTarget === target && isPlaying === playing) return;
      target = nextTarget;
      playing = isPlaying && progress !== null;
      wake();
    },
    getPose: () => ({ angle, lift, target }),
  };
}

/* ------------------------------------------------------------- volume knob
 * In the front right corner, straight in front of the tonearm's base and as far from the front as that is from the back.
 * getLevel() -> 0..1, or null while it isn't known; onChange(level)
 */
const RV_KNOB = { x: 94, y: 93, size: 10, turn: 135, ticks: 31 }; // in % of the square; turn: degrees to each side of the middle
function rvCreateKnob({ getLevel, onChange }) {
  const { x, y, size, turn, ticks } = RV_KNOB;
  const root = document.createElement("div");
  root.className = "rv-deck";
  root.innerHTML =
    `<div class="rv-knob" style="left:${x - size / 2}%;top:${y - size / 2}%;width:${size}%;height:${size}%"><div class="rv-knob-shadow"></div><img alt="" draggable="false">` +
    '<div class="rv-knob-mark"></div><svg viewBox="-72 -72 144 144" aria-hidden="true"></svg>' +
    '<div class="rv-knob-grip" role="slider" tabindex="0" aria-label="Volume" aria-valuemin="0" aria-valuemax="100"></div><div class="rv-level"></div></div>';
  const [knob, face, mark, scale, grip, label] = [".rv-knob", "img", ".rv-knob-mark", "svg", ".rv-knob-grip", ".rv-level"].map((s) => root.querySelector(s));
  scale.innerHTML = Array.from({ length: ticks }, (_, i) => `<path d="M0-62v5" transform="rotate(${-turn + (i * 2 * turn) / (ticks - 1)})"/>`).join("");

  let level = null;
  let before = 0.5; // muted from there
  let drag = null; // { at, level, x, y, moved }
  let ownUntil = 0; // Spotify takes a moment to say the new volume
  let timer = 0;
  const draw = () => {
    root.hidden = level === null;
    if (root.hidden) return;
    const percent = Math.round(level * 100);
    mark.style.transform = `rotate(${((level * 2 - 1) * turn).toFixed(2)}deg)`;
    [...scale.children].forEach((t, i) => t.classList.toggle("rv-lit", percent > 0 && i <= level * (ticks - 1) + 0.01));
    label.textContent = percent ? `${percent}%` : "Muted";
    grip.setAttribute("aria-valuenow", percent);
    grip.setAttribute("aria-valuetext", label.textContent);
  };
  const show = () => {
    knob.classList.add("rv-live");
    clearTimeout(timer);
    if (!drag) timer = setTimeout(() => knob.classList.remove("rv-live"), 1100);
  };
  const refresh = () => {
    if (drag || performance.now() < ownUntil) return;
    const now = getLevel();
    if (now === level) return;
    level = now;
    draw();
  };
  const set = (to) => {
    level = Math.min(1, Math.max(0, to));
    ownUntil = performance.now() + 800;
    draw();
    show();
    onChange(level);
  };
  /* By the wheel, on the record as well. A notch is 5%, and a touchpad's small steps add up to the same. */
  const onWheel = (e) => {
    if (e.ctrlKey || root.hidden || !root.checkVisibility({ opacityProperty: true })) return;
    refresh();
    if (level === null) return;
    e.preventDefault();
    e.stopPropagation();
    const by = e.deltaMode ? e.deltaY * 33 : e.deltaY;
    if (by) set(level - Math.max(-0.05, Math.min(0.05, by / 2000)));
  };
  const angleAt = (e) => {
    const r = knob.getBoundingClientRect();
    return (Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) * 180) / Math.PI;
  };
  grip.addEventListener("pointerdown", (e) => {
    if (e.button || level === null) return;
    try { grip.setPointerCapture(e.pointerId); } catch {}
    drag = { at: angleAt(e), level, x: e.clientX, y: e.clientY, moved: false };
    knob.classList.add("rv-turned");
    show();
  });
  grip.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const at = angleAt(e);
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return;
    drag.moved = true;
    // At both ends it stays, with a little slack before it turns back
    drag.level = Math.min(1.04, Math.max(-0.04, drag.level + (((at - drag.at + 540) % 360) - 180) / (2 * turn)));
    drag.at = at;
    set(drag.level);
  });
  const letGo = (tapped) => {
    if (!drag) return;
    const { moved } = drag;
    drag = null;
    knob.classList.remove("rv-turned");
    show();
    if (moved || !tapped) return;
    if (level > 0) before = level, set(0);
    else set(before);
  };
  grip.addEventListener("pointerup", () => letGo(true));
  grip.addEventListener("pointercancel", () => letGo(false));
  grip.addEventListener("lostpointercapture", () => letGo(false));
  grip.addEventListener("keydown", (e) => {
    const by = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05 }[e.key];
    if (!by || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    e.stopPropagation();
    refresh();
    set(level + by);
  });
  draw();
  return { element: root, grip, refresh, onWheel, setFinish: (finish) => { face.src = RV_SPRITES[finish].knob; } };
}

/* -------------------------------------------------------------- background
 * The artwork itself, blurred until only its colors are left and evened out so
 * that Spotify's white and grey text stays readable on it.
 */
const RV_MAX_LIGHT = 0.15; // relative luminance: white text keeps a contrast of 5 to 1

/* The main colors of some pixels, strongest first, at least 50 degrees of hue apart. */
function rvMainColors(data) {
  const bins = Array.from({ length: 36 }, () => [0, 0, 0, 0]);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b] = data.subarray(i, i + 3);
    const spread = Math.max(r, g, b) - Math.min(r, g, b);
    if (spread < 24) continue;
    const w = spread ** 1.4;
    const bin = bins[Math.floor(rvHue(r, g, b) / 10) % 36];
    bin[0] += r * w; bin[1] += g * w; bin[2] += b * w; bin[3] += w;
    total += w;
  }
  const near = (k) => [-2, -1, 0, 1, 2].map((d) => bins[(k + d + 36) % 36]);
  const peaks = bins
    .map((_, k) => {
      const sum = near(k).reduce((a, b) => a.map((v, z) => v + b[z]), [0, 0, 0, 0]);
      return { share: sum[3] / Math.max(1, total), rgb: sum.slice(0, 3).map((v) => v / Math.max(1, sum[3])) };
    })
    .sort((a, b) => b.share - a.share);
  const found = [];
  for (const p of peaks) {
    if (p.share < 0.05 || found.length === 3) break;
    p.hue = rvHue(...p.rgb);
    if (found.every((f) => rvHueGap(f.hue, p.hue) >= 50)) found.push(p);
  }
  // Too few colored pixels to call it a color of the picture
  return total / (data.length / 4) < 12 ? [] : found;
}
function rvHue(r, g, b) {
  const high = Math.max(r, g, b);
  const d = high - Math.min(r, g, b) || 1;
  return (60 * (high === r ? (g - b) / d + 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4)) % 360;
}
const rvHueGap = (a, b) => 180 - Math.abs(180 - Math.abs(a - b));

/* Draws the background onto a new canvas. Returns null if the artwork can't be read. */
function rvPaintBackground(cover, record) {
  const N = 128;
  const make = (size) => {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    return [c, c.getContext("2d", { willReadFrequently: true })];
  };
  // White, black and grey areas are made see-through before the blur, so they don't wash the colors out.
  const read = (source, inset) => {
    const FINE = 400; // large enough to keep thin strokes of color apart from the white between them
    const [sharp, sharpCtx] = make(FINE);
    const w = source.naturalWidth || source.width;
    sharpCtx.imageSmoothingQuality = "high";
    sharpCtx.drawImage(source, w * inset, w * inset, w * (1 - 2 * inset), w * (1 - 2 * inset), 0, 0, FINE, FINE);
    const px = sharpCtx.getImageData(0, 0, FINE, FINE);
    const colors = rvMainColors(px.data);
    for (let i = 0; i < px.data.length; i += 4) {
      const [r, g, b] = px.data.subarray(i, i + 3);
      px.data[i + 3] = 14 + 241 * Math.min(1, ((Math.max(r, g, b) - Math.min(r, g, b)) / 150) ** 1.4);
    }
    sharpCtx.putImageData(px, 0, 0);
    const [, ctx] = make(N);
    ctx.filter = "blur(11px)";
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(sharp, 0, 0, N, N);
    ctx.filter = "none";
    return { ctx, colors, image: ctx.getImageData(0, 0, N, N) };
  };
  const colorfulness = ({ data }) => {
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]);
    return sum / (data.length / 4) / 255;
  };
  let image;
  let usesRecord = false;
  try {
    let art = read(cover, 0);
    let colors = art.colors;
    // A cover with a single color, or none, borrows the rest from the record.
    if (colors.length < 2) {
      usesRecord = true;
      const other = record && read(record, 0.15);
      if (other && colorfulness(art.image) < 0.06 && colorfulness(other.image) > colorfulness(art.image)) {
        art = other;
        colors = other.colors;
      } else if (other) {
        colors = [...colors, ...other.colors.filter((c) => colors.every((f) => rvHueGap(f.hue, c.hue) >= 50))].slice(0, 2);
      }
    }
    image = art.image;
    // The window shows only the middle of the canvas. A main color that is missing there gets a soft area of its own.
    const [x0, x1, y0, y1] = [0.17, 0.83, 0.3, 0.7].map((v) => Math.round(v * N));
    const shown = (hue) => {
      let n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const [r, g, b] = image.data.subarray((y * N + x) * 4, (y * N + x) * 4 + 3);
        if (Math.max(r, g, b) - Math.min(r, g, b) > 18 && rvHueGap(rvHue(r, g, b), hue) < 35) n += 1;
      }
      return n / ((x1 - x0) * (y1 - y0));
    };
    const spots = [[0.24, 0.3, 0.4], [0.84, 0.62, 0.26]];
    for (const { hue, rgb } of colors) {
      if (!spots.length || shown(hue) >= 0.16) continue;
      const [x, y, r] = spots.shift().map((v) => v * N);
      const color = rgb.map(Math.round).join(" ");
      const glow = art.ctx.createRadialGradient(x, y, 0, x, y, r);
      glow.addColorStop(0, `rgb(${color})`);
      glow.addColorStop(0.35, `rgb(${color} / .85)`);
      glow.addColorStop(1, `rgb(${color} / 0)`);
      art.ctx.fillStyle = glow;
      art.ctx.fillRect(0, 0, N, N);
    }
    image = art.ctx.getImageData(0, 0, N, N);
  } catch {
    return null;
  }
  const { data } = image;
  const toLinear = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const toByte = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const luma = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Pale colors gain the most; true greys stay grey.
  const boost = (rgb) => {
    const high = Math.max(...rgb);
    const s = (high - Math.min(...rgb)) / Math.max(0.0001, high);
    return 1 + Math.min(1, Math.max(0, (s - 0.03) / 0.09)) * (1.5 / Math.sqrt(s + 0.02) - 0.6);
  };
  let brightest = 0.001;
  const pixels = [];
  for (let i = 0; i < data.length; i += 4) {
    const rgb = [toLinear(data[i]), toLinear(data[i + 1]), toLinear(data[i + 2])];
    const y = luma(...rgb);
    brightest = Math.max(brightest, y);
    pixels.push([rgb, y]);
  }
  const average = [0, 0, 0];
  pixels.forEach(([rgb, y], k) => {
    const saturation = boost(rgb);
    const vivid = rgb.map((c) => Math.max(0, y + (c - y) * saturation));
    // Darkened yellow and orange look like mud, so they lean towards red.
    if (vivid[0] > vivid[1] && vivid[1] > vivid[2]) vivid[1] -= (vivid[1] - vivid[2]) * 0.5;
    const to = RV_MAX_LIGHT * Math.max(0.22, (y / brightest) ** 0.5);
    const scale = to / Math.max(0.0005, luma(...vivid));
    vivid.forEach((c, z) => {
      data[k * 4 + z] = toByte(Math.min(1, c * scale));
      average[z] += data[k * 4 + z] / pixels.length;
    });
    data[k * 4 + 3] = 255;
  });
  const [small, smallCtx] = make(N);
  smallCtx.putImageData(image, 0, 0);
  const SIZE = 512;
  const [canvas, ctx] = make(SIZE);
  ctx.imageSmoothingQuality = "high";
  ctx.filter = "blur(6px)";
  ctx.drawImage(small, -24, -24, SIZE + 48, SIZE + 48);
  // A trace of noise, or dark gradients show bands.
  const out = ctx.getImageData(0, 0, SIZE, SIZE);
  for (let i = 0; i < out.data.length; i += 4) {
    const n = (Math.random() - 0.5) * 3;
    for (let z = 0; z < 3; z++) out.data[i + z] += n;
  }
  ctx.putImageData(out, 0, 0);
  return { canvas, usesRecord, average: `rgb(${average.map(Math.round).join(" ")})` };
}

async function rvAsPicture(canvas) {
  const img = new Image();
  img.alt = "";
  const address = URL.createObjectURL(await new Promise((done) => canvas.toBlob(done, "image/png")));
  img.src = address;
  await img.decode().catch(() => {});
  URL.revokeObjectURL(address);
  return img;
}

/* Opens a picture in a worker, as a bitmap that can be given back with close(). Chromium keeps what an <img> has decoded long after
 * its use, five megabytes for each record, and after some songs that adds up to hundreds. */
const rvOpening = { worker: null, waiting: new Map(), count: 0, rest: 0 };
function rvOpen(url) {
  const o = rvOpening;
  if (!/^(https?|data):/.test(url)) return Promise.resolve(null);
  try {
    if (!o.worker) {
      const code = `onmessage = async ({ data: { id, url } }) => {
        let picture = null;
        try {
          let file;
          if (url.startsWith("data:")) {
            const text = atob(url.slice(url.indexOf(",") + 1)), bytes = new Uint8Array(text.length);
            for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
            file = new Blob([bytes], { type: url.slice(5, url.indexOf(";")) });
          } else {
            const get = async (cache) => { const r = await fetch(url, { cache }); if (!r.ok) throw 0; return r.blob(); };
            file = await get("default").catch(() => get("reload"));
          }
          picture = await createImageBitmap(file);
        } catch {}
        postMessage({ id, picture }, picture ? [picture] : []);
      }`;
      const address = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      o.worker = new Worker(address);
      const end = () => {
        o.worker?.terminate();
        o.worker = null;
        for (const done of o.waiting.values()) done(null);
        o.waiting.clear();
      };
      o.worker.onerror = end;
      o.worker.onmessage = ({ data }) => {
        URL.revokeObjectURL(address);
        o.waiting.get(data.id)?.(data.picture);
        o.waiting.delete(data.id);
        clearTimeout(o.rest);
        if (!o.waiting.size) o.rest = setTimeout(end, 5000);
      };
    }
  } catch {
    return Promise.resolve(null);
  }
  clearTimeout(o.rest);
  return new Promise((done) => {
    const id = ++o.count;
    o.waiting.set(id, done);
    o.worker.postMessage({ id, url });
  });
}

/* A bitmap, or an <img> where that isn't possible. Give it back after use. */
async function rvLoadArtwork(url) {
  return (await rvOpen(url)) || rvLoadImage(url);
}

function rvLoadImage(url) {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (img.src.startsWith("blob:")) URL.revokeObjectURL(img.src);
      resolve(img);
    };
    img.onerror = async () => {
      // A copy cached from an ordinary <img> may not be readable, so ask for a fresh one.
      if (img.src.startsWith("blob:")) return URL.revokeObjectURL(img.src), resolve(null);
      try {
        img.src = URL.createObjectURL(await (await fetch(url, { cache: "reload" })).blob());
      } catch {
        resolve(null);
      }
    };
    img.src = url;
  });
}

async function rvLoadFirst(urls) {
  for (const url of new Set(urls)) {
    const img = /^(https?|blob|data):/.test(url) && (await rvLoadArtwork(url));
    if (img) return img;
  }
  return null;
}

/* ------------------------------------------------------------ record size
 * The record may grow past the cover's square, but not over anything Spotify
 * shows around it. Returns a box in viewport pixels.
 */
const RV_GROW = 1.35;
const RV_GROW_BOTH = 1.15;
const RV_BOTH_SHIFT = 0.66; // how far the record is out of its sleeve, as a share of its width

/* How far the arm on its rest reaches past the record's right edge, as a share of its width */
const RV_HAND_GAIN = 1.6; // the record turns this much more than the mouse
const RV_TURN_SECONDS = 15; // of the song, per turn of the mouse
const RV_ARM_SPIN = 100; // degrees the record turns per degree of the arm
const RV_ARM_REACH = 0.045;
/* At rest its shadow and its finger lift go further out than the metal. The record's layer is wide enough for them wherever there is
 * room, as whatever is past its side is cut off in a straight line. */
const RV_ARM_SPILL = 0.14;

/* Where the Discogs line goes: clear of the record and of everything Spotify shows. In full screen that is a corner of the
 * screen, in the panel the right end of the first free row below the record. Viewport pixels, or null. */
function rvCreditSpot(box, root, width, height, inPanel) {
  const { others } = box;
  const r = root.getBoundingClientRect();
  const area = inPanel ? box.area : { left: Math.max(0, r.left), top: Math.max(0, r.top), right: Math.min(innerWidth, r.right), bottom: Math.min(innerHeight, r.bottom) };
  const free = (left, top, pad) => {
    const r = { left, top, right: left + width, bottom: top + height };
    const clear = (o, by) => r.left >= o.right + by || r.right <= o.left - by || r.top >= o.bottom + by || r.bottom <= o.top - by;
    return clear(box, 8) && others.every((o) => clear(o, pad)) ? r : null;
  };
  if (inPanel) {
    for (let top = box.bottom + 12; top < box.bottom + 160; top += 2) {
      const r = free(area.right - 16 - width, top, 3);
      if (r) return r;
    }
    return null;
  }
  const [left, right, up, down] = [area.left + 12, area.right - 12 - width, area.top + 6, area.bottom - 6 - height];
  return free(right, down, 2) || free(left, down, 2) || free(right, up, 2) || free(left, up, 2);
}

/* mid: where the middle should be, if not the cover's. Every record gets the same size, whatever its photo's. */
const RV_CARD_GAP = 20; // between the record and a card below it
const rvPainted = (style) => style.backgroundImage !== "none" || !/^(transparent|rgba\(.*, 0\))$/.test(style.backgroundColor);
function rvFreeBox(img, root, host, both, arm, inPanel, mid) {
  const cover = img.getBoundingClientRect();
  const wide = (both ? 1 + RV_BOTH_SHIFT : 1);
  const reach = arm ? RV_ARM_REACH : 0;
  const area = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
  for (let el = host; el; el = el === root ? null : el.parentElement) {
    if (el !== root && (el.hasAttribute("data-rv-frame") || getComputedStyle(el).overflow === "visible")) continue;
    const r = el.getBoundingClientRect();
    area.left = Math.max(area.left, r.left);
    area.top = Math.max(area.top, r.top);
    area.right = Math.min(area.right, r.right);
    area.bottom = Math.min(area.bottom, r.bottom);
  }
  // The panel has a scrollbar over its right edge.
  const gap = inPanel ? 12 : Math.max(6, Math.min(20, cover.width * 0.025));
  const hits = (a, b, pad) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
  // Hidden controls count too, so the record keeps its size when they come and go.
  const others = [];
  let cards = false;
  for (const el of root.querySelectorAll("*")) {
    if (host.contains(el) || el.contains(host) || el.closest(".rv-bg, .rv-credit, .rv-lyrics, .rv-below, [data-rv-hush]")) continue; // the lyrics are on their way out
    const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    const sticky = getComputedStyle(el).position === "sticky"; // a header the record would slide under
    let r = el.getBoundingClientRect();
    // Cards that stick up from below, such as the credits. Not only what is written on them: they would cover the record's lower edge.
    if (!inPanel && r.width > 80 && r.width < area.right - area.left - 4 && r.height > 40 && r.top > cover.top + cover.height / 2 && r.top < area.bottom && rvPainted(getComputedStyle(el))) {
      others.push({ left: r.left, right: r.right, width: r.width, height: r.height + RV_CARD_GAP, top: Math.max(r.top - RV_CARD_GAP, cover.top + cover.height / 2), bottom: r.bottom });
      cards = true;
      continue;
    }
    // The top bar, if it has a color of its own
    if (!inPanel && r.width > 80 && r.height > 20 && r.height < 140 && r.bottom <= cover.top && rvPainted(getComputedStyle(el))) others.push(r);
    if (!sticky && !text && !el.matches("img, video, button, svg, input")) continue;
    if (text && !sticky) {
      // The words, not the full-width box around them
      const range = document.createRange();
      range.selectNodeContents(el);
      r = range.getBoundingClientRect();
    }
    if (r.width && r.height && !hits(cover, r, -1)) others.push(r);
  }
  // The playback bar, which themes may float over the page
  for (const el of document.querySelectorAll('[data-testid="now-playing-bar"], [data-testid="now-playing-widget"]')) {
    const r = el.getBoundingClientRect();
    if (r.width && !el.closest("[data-rv-hush]") && !root.contains(el) && !el.contains(root) && !hits(cover, r, -1)) others.push(r);
  }
  const cx = cover.left + cover.width / 2;
  const cy = mid ?? cover.top + cover.height / 2;
  const drift = cover.height * (cards ? 0.06 : 0.25); // above cards it gets smaller rather than moving far up
  for (let k = both ? RV_GROW_BOTH : RV_GROW; k * wide > 0.6; k -= 0.02) {
    const height = cover.height * k;
    const width = height * (wide + reach);
    // The record keeps the cover's middle line, unless the arm needs a little of the room on its left.
    const left = Math.max(area.left + gap, Math.min(cx - (height * wide) / 2, area.right - gap - width));
    if (left + width > area.right - gap + 0.5 || Math.abs(left + (height * wide) / 2 - cx) > height * reach + 1) continue;
    for (let move = 0; move <= drift; move += 6) {
      for (const top of [cy - height / 2 - move, cy - height / 2 + move]) {
        const box = { left, top, right: left + width, bottom: top + height, width, height };
        if (top < area.top + gap || box.bottom > area.bottom - gap) continue;
        if (!others.some((r) => hits(box, r, Math.min(gap, 8)))) return { ...box, side: Math.min(Math.max(24, height * (RV_ARM_SPILL - reach)), left - area.left, area.right - box.right), area, others };
      }
    }
  }
  const height = cover.height / (wide + reach);
  const top = cy - height / 2;
  return { left: cover.left, top, right: cover.right, bottom: top + height, width: cover.width, height, side: 0, area, others };
}

/* -------------------------------------------------- finding Spotify's cover
 * Spotify's class names are hashed anew in most releases, so the cover is
 * recognised by what it is: a large square image, inside full screen or the
 * Now Playing panel, showing the playing track's artwork.
 */
const RV_SURFACES = [
  // Full screen, with or without lyrics. Newer builds only keep the inner class, if that.
  { name: "fullscreen", find: () => document.querySelector(".Root__cinema-view") || document.querySelector(".over-cinema-scroll")?.parentElement },
  {
    name: "panel",
    find: () =>
      document.querySelector("aside.NowPlayingView") ||
      document.querySelector("aside#Desktop_PanelContainer_Id") ||
      document.querySelector(".Root__right-sidebar aside"),
  },
];
const RV_COVER_MARKERS =
  '[data-testid="cover-art-slot"], [data-testid="track-visual-enhancement"], .main-nowPlayingView-coverArt';
const RV_MIN_COVER = 120;

/* The last 24 characters name the artwork; what is before them is the size. */
function rvArtId(url) {
  return /(?:image[/:])([0-9a-f]{40})/i.exec(url || "")?.[1].slice(16).toLowerCase() || null;
}

function rvCurrentTrack() {
  const item = Spicetify.Player.data?.item || Spicetify.Player.data?.track;
  if (!item) return null;
  const meta = item.metadata || {};
  const urls = [meta.image_xlarge_url, meta.image_large_url, meta.image_url, ...(item.images || []).map((i) => i.url)].filter(Boolean).map((u) => u.replace("spotify:image:", "https://i.scdn.co/image/"));
  return { uri: item.uri, urls, artIds: new Set(urls.map(rvArtId).filter(Boolean)) };
}

function rvIsCover(img, track, min) {
  // Not aria-hidden: Spotify may hide the cover from screen readers only, as it is decoration.
  if (img.closest(".rv-overlay") || !img.checkVisibility({ visibilityProperty: true })) return false;
  const id = rvArtId(img.currentSrc || img.src);
  if (!(id ? track.artIds.has(id) : track.urls.includes(img.src) || img.closest(RV_COVER_MARKERS))) return false;
  const { width: w, height: h } = img.getBoundingClientRect();
  return w >= min && Math.abs(w / h - 1) < 0.06;
}

function rvFindCover(track) {
  const [fullscreen, panel] = RV_SURFACES.map((s) => s.find());
  const inside = (root, surface) => {
    const covers = root ? [...root.querySelectorAll("img")].filter((i) => rvIsCover(i, track, RV_MIN_COVER)) : [];
    // More than one while Spotify slides between songs: the one in use comes first.
    const img = covers.find((i) => !i.closest('[inert], [aria-hidden="true"]')) || covers[0];
    return img ? { surface, root, img } : null;
  };
  return inside(fullscreen, "fullscreen") || rvFindBigCover(track, panel) || inside(panel, "panel");
}

/* Full screen again, for builds that rename even the classes above: nothing but
 * full screen shows the playing cover this large outside the main page. */
function rvFindBigCover(track, panel) {
  const min = Math.max(240, innerHeight * 0.35);
  for (const img of document.images) {
    if (panel?.contains(img) || img.closest('#main-view, .Root__main-view, [role="dialog"], [aria-modal="true"]')) continue;
    if (!rvIsCover(img, track, min)) continue;
    let root = img.parentElement;
    // The pane that fills the window, not a scrolled list or a row inside it
    const small = (el) => el.offsetWidth < innerWidth * 0.8 || el.offsetHeight < innerHeight * 0.8 || el.offsetHeight > innerHeight + 4;
    while (root.parentElement !== document.body && small(root)) root = root.parentElement;
    // Spotify's own color lies behind the cover's part of the view, so the surface has to hold both
    const painted = img.closest('[style*="--cinema-mode-bg-color"]');
    if (painted?.contains(root)) root = painted;
    return { surface: "fullscreen", root, img };
  }
  return null;
}

/* ------------------------------------------------------------------ styles */
const RV_CSS = `
/* Spotify's own cover and the card around it, while the record is in its place */
img[data-rv-cover] { opacity: 0 !important; }
[data-rv-frame] { background: none !important; box-shadow: none !important; overflow: visible !important; }
[data-rv-frame]::before, [data-rv-frame]::after { display: none !important; }
/* Spotify tilts its cover towards the mouse, and would tilt the record with it. Its cover can't be clicked either while it isn't there. */
[data-rv-frame], [data-rv-level] { transform: none !important; rotate: none !important; scale: none !important; transition: none !important; cursor: default !important; }
[data-rv-words] :is([data-rv-frame], [data-rv-level]), [data-rv-words] [data-rv-frame] > :not(.rv-overlay, .rv-credit, [data-rv-frame]) { pointer-events: none !important; }
[data-rv-flat] { background: none !important; filter: none !important; box-shadow: none !important; border-color: transparent !important; outline: none !important; }
[data-rv-flat]::before, [data-rv-flat]::after { display: none !important; }
/* With the bars hidden all that is left of Spotify there is its cover. Rules for the whole page, as each song brings a new cover,
 * and its shadow would show until that was found. */
[data-rv-dressed] [data-rv-stage] :not(.rv-bg, .rv-credit, .rv-title, .rv-lyrics, .rv-overlay, .rv-menu, .rv-bg *, .rv-credit *, .rv-title *, .rv-lyrics *, .rv-overlay *, .rv-menu *),
[data-rv-dressed] [data-rv-stage] :not(.rv-bg, .rv-credit, .rv-title, .rv-lyrics, .rv-overlay, .rv-menu, .rv-bg *, .rv-credit *, .rv-title *, .rv-lyrics *, .rv-overlay *, .rv-menu *)::before, [data-rv-dressed] [data-rv-stage] :not(.rv-bg, .rv-credit, .rv-title, .rv-lyrics, .rv-overlay, .rv-menu, .rv-bg *, .rv-credit *, .rv-title *, .rv-lyrics *, .rv-overlay *, .rv-menu *)::after { box-shadow: none !important; }
:is([data-rv-words], [data-rv-held]) [data-rv-stage][data-rv-tint] :not(.rv-bg, .rv-credit, .rv-title, .rv-lyrics, .rv-overlay, .rv-menu, .rv-bg *, .rv-credit *, .rv-title *, .rv-lyrics *, .rv-overlay *, .rv-menu *),
:is([data-rv-words], [data-rv-held]) [data-rv-stage][data-rv-tint] :not(.rv-bg, .rv-credit, .rv-title, .rv-lyrics, .rv-overlay, .rv-menu, .rv-bg *, .rv-credit *, .rv-title *, .rv-lyrics *, .rv-overlay *, .rv-menu *)::before, :is([data-rv-words], [data-rv-held]) [data-rv-stage][data-rv-tint] :not(.rv-bg, .rv-credit, .rv-title, .rv-lyrics, .rv-overlay, .rv-menu, .rv-bg *, .rv-credit *, .rv-title *, .rv-lyrics *, .rv-overlay *, .rv-menu *)::after {
  background: none !important; border-color: transparent !important; outline: none !important; filter: none !important; backdrop-filter: none !important; }
:is([data-rv-words], [data-rv-held]) [data-rv-stage] img:not(.rv-bg, .rv-credit, .rv-title, .rv-lyrics, .rv-overlay, .rv-menu, .rv-bg *, .rv-credit *, .rv-title *, .rv-lyrics *, .rv-overlay *, .rv-menu *) { opacity: 0 !important; }

/* --rv-s is the record's width, --rv-x how far it is moved out of the sleeve */
.rv-overlay { position: absolute; z-index: 1; pointer-events: none; overflow-x: clip; overflow-y: visible;
  transition: all 0s, translate .6s cubic-bezier(.25, 0, .1, 1); } /* "all": a change of view that has begun runs on when another one starts */
.rv-overlay.rv-smooth, .rv-smooth > :is(.rv-record, .rv-tonearm, .rv-deck, .rv-sleeve) {
  transition: left .55s cubic-bezier(.3, 0, .1, 1), top .55s cubic-bezier(.3, 0, .1, 1), width .55s cubic-bezier(.3, 0, .1, 1), height .55s cubic-bezier(.3, 0, .1, 1), opacity .4s, translate .5s cubic-bezier(.3, 0, .1, 1); }
.rv-record, .rv-tonearm, .rv-deck { position: absolute; top: 0; left: var(--rv-x); width: var(--rv-s); height: var(--rv-s); }
.rv-record { isolation: isolate; border-radius: 50%; pointer-events: auto; cursor: grab; touch-action: none; }
.rv-turning .rv-record { cursor: grabbing; }
.rv-record:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
.rv-sleeve { position: absolute; left: var(--rv-side); top: 0; width: var(--rv-s) !important; height: var(--rv-s) !important; max-width: none; margin: 0; object-fit: cover; border-radius: 4px; opacity: 0;
  box-shadow: calc(var(--rv-s) * .012) calc(var(--rv-s) * .016) calc(var(--rv-s) * .06) rgb(0 0 0 / .55); }
.rv-both .rv-sleeve { opacity: 1; pointer-events: auto; cursor: pointer; }
.rv-tonearm[hidden], .rv-empty > :not(.rv-more) { display: none; }
.rv-empty.rv-cover > .rv-sleeve { display: block; opacity: 1; cursor: default; border-radius: 12px; box-shadow: 0 24px 48px rgb(0 0 0 / .35); }
.rv-overlay.rv-cover { overflow: visible; } /* beside the lyrics until there is a record */
/* Another album. Beside its cover the last record goes back into its sleeve, the covers change, and the new record comes out. The
 * record alone fades into the next one, or into the cover until there is one. */
/* The volume knob comes and goes with the arm, as nothing else is left of the turntable then. */
.rv-swap > :is(.rv-record, .rv-tonearm, .rv-deck, .rv-sleeve) { transition: opacity .3s; }
.rv-wait { overflow: visible; }
.rv-lone.rv-both { translate: var(--rv-lone) 0; } /* a cover without its record is in the middle */
.rv-wait > :is(.rv-record, .rv-tonearm) { pointer-events: none; }
.rv-wait > .rv-record, .rv-wait:not(.rv-both) > :is(.rv-tonearm, .rv-deck), .rv-lone > :is(.rv-tonearm, .rv-deck) { opacity: 0; }
.rv-wait > .rv-tonearm *, .rv-wait:not(.rv-both) > .rv-deck *, .rv-lone > .rv-deck * { pointer-events: none; }
.rv-wait.rv-both > .rv-record { left: var(--rv-side); transition: left .42s cubic-bezier(.5, 0, .25, 1), opacity 0s .42s; }
.rv-swap.rv-both:not(.rv-wait) > .rv-record { transition: left .6s cubic-bezier(.25, 0, .1, 1), opacity 0s; }
.rv-swap.rv-both:not(.rv-wait) > :is(.rv-tonearm, .rv-deck) { transition: opacity .3s .2s; }
/* On its own the record turns into the cover in one spot: both become as large as the other while the cover, in front, takes on or
 * loses its corners. The record stays just inside it. */
.rv-swap { overflow: visible; }
.rv-swap:not(.rv-both) > .rv-sleeve { left: var(--rv-x); border-radius: 50%; }
.rv-swap:not(.rv-both) > .rv-record { transition: translate .6s cubic-bezier(.3, 0, .1, 1), scale .6s cubic-bezier(.3, 0, .1, 1), opacity 0s; }
.rv-swap:not(.rv-both) > .rv-sleeve { transition: left .6s cubic-bezier(.3, 0, .1, 1), top .6s cubic-bezier(.3, 0, .1, 1), width .6s cubic-bezier(.3, 0, .1, 1), height .6s cubic-bezier(.3, 0, .1, 1), border-radius .6s cubic-bezier(.3, 0, .1, 1), box-shadow .6s, opacity .3s .12s ease; }
.rv-swap:not(.rv-both) > :is(.rv-tonearm, .rv-deck) { transition: opacity .2s; }
.rv-swap:not(.rv-both, .rv-wait) > :is(.rv-tonearm, .rv-deck) { transition: opacity .3s .3s; }
.rv-wait:not(.rv-both) > .rv-record { scale: var(--rv-cs); translate: calc(var(--rv-cl) + var(--rv-cw) / 2 - var(--rv-x) - var(--rv-s) / 2) calc(var(--rv-ct) + var(--rv-cw) / 2 - var(--rv-s) / 2); }
.rv-swap.rv-wait:not(.rv-both) > .rv-record { transition: translate .6s cubic-bezier(.3, 0, .1, 1), scale .6s cubic-bezier(.3, 0, .1, 1), opacity 0s .6s; }
.rv-swap.rv-wait:not(.rv-both) > .rv-sleeve { transition-delay: 0s; }
.rv-overlay > .rv-last { opacity: 0; box-shadow: none; pointer-events: none; animation: rv-leave .35s ease-in-out; }
.rv-disc.rv-last { opacity: 0; will-change: auto; animation: rv-leave .4s ease-in-out; }
@keyframes rv-leave { from { opacity: 1; } }
.rv-wait:not(.rv-both) > .rv-sleeve { left: var(--rv-cl); top: var(--rv-ct); width: var(--rv-cw) !important; height: var(--rv-cw) !important; opacity: 1; border-radius: 12px; box-shadow: 0 24px 48px rgb(0 0 0 / .35); }
/* Its inner line keeps a black record visible on Spotify's dark panel. */
.rv-record::before { content: ""; position: absolute; inset: 0; border-radius: 50%;
  z-index: 1; pointer-events: none; box-shadow: calc(var(--rv-s) * .012) calc(var(--rv-s) * .016) calc(var(--rv-s) * .04) rgb(0 0 0 / .5), inset 0 0 0 1px rgb(255 255 255 / .14); }
.rv-disc { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; will-change: transform; }
/* A trace of light from the upper left, as on the tonearm. More of it washes the photo out. It stays still while the record turns. */
.rv-record::after { content: ""; position: absolute; inset: 0; border-radius: 50%; mix-blend-mode: screen;
  background: conic-gradient(from -45deg, rgb(255 250 242 / .05), transparent 9%, transparent 41%, rgb(235 242 255 / .03) 50%, transparent 59%, transparent 91%, rgb(255 250 242 / .05));
  mask: radial-gradient(closest-side, transparent 35%, #000 38%); }
.rv-host-drop .rv-record { outline: 2px dashed #fff; outline-offset: 2px; border-radius: 50%; }
.rv-tonearm img, .rv-grip, .rv-time { position: absolute; }
.rv-grip { pointer-events: auto; cursor: grab; touch-action: none; }
.rv-held .rv-grip { cursor: grabbing; }
.rv-time { transform: translate(-50%, 14px); }
.rv-time, .rv-level { padding: 3px 8px; border-radius: 4px; background: rgb(0 0 0 / .8); color: #fff;
  font-size: 12px; line-height: 16px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.rv-time[hidden] { display: none; }
.rv-tonearm img { max-width: none; user-select: none; will-change: transform; }

/* The volume knob, only where Spotify's own volume is hidden */
.rv-deck[hidden], :root:not([data-rv-bare]) .rv-deck { display: none; }
.rv-knob, .rv-knob > * { position: absolute; }
.rv-knob-shadow { inset: 5%; border-radius: 50%; box-shadow: calc(var(--rv-s) * .004) calc(var(--rv-s) * .006) calc(var(--rv-s) * .018) rgb(0 0 0 / .6), 1px 2px 4px rgb(0 0 0 / .5); }
.rv-knob img, .rv-knob-mark { inset: 0; width: 100%; height: 100%; user-select: none; }
.rv-knob-mark::after { content: ""; position: absolute; left: 48.4%; top: 15%; width: 3.2%; min-width: 1.5px; height: 19%; border-radius: 9px; background: #101012; box-shadow: .5px .5px 0 rgb(255 255 255 / .55); }
.rv-knob svg { inset: -22%; width: 144%; height: 144%; opacity: 0; transition: opacity .35s; stroke: #fff; stroke-width: 1.6; stroke-linecap: round; pointer-events: none; }
.rv-knob path { opacity: .3; }
.rv-knob path.rv-lit { opacity: 1; }
.rv-knob-grip { inset: 0; border-radius: 50%; pointer-events: auto; cursor: grab; touch-action: none; }
.rv-turned .rv-knob-grip { cursor: grabbing; }
.rv-knob-grip:focus-visible { outline: 2px solid #fff; outline-offset: 3px; }
.rv-knob .rv-level { left: 50%; bottom: 128%; transform: translateX(-50%); opacity: 0; transition: opacity .35s; }
.rv-live :is(svg, .rv-level), .rv-knob:hover svg { opacity: 1 !important; transition-duration: .12s !important; }

.rv-credit { position: absolute; z-index: 2; left: 0; top: 0; white-space: nowrap; font-size: 11px; line-height: 14px;
  color: #fff; opacity: .6; pointer-events: auto; text-decoration: none; }
.rv-credit:hover, .rv-credit:focus-visible { opacity: 1; text-decoration: underline; }

.rv-more { position: absolute; left: var(--rv-side, 0); top: 0; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%;
  display: grid; place-items: center; background: rgb(0 0 0 / .55); color: #fff; cursor: pointer;
  pointer-events: auto; opacity: 0; transition: opacity .15s; }
[data-rv-host]:hover .rv-overlay:not(.rv-idle) .rv-more, .rv-overlay.rv-near:not(.rv-idle) .rv-more, .rv-more:focus-visible, .rv-more[aria-expanded="true"] { opacity: 1; }
.rv-more:hover { background: rgb(0 0 0 / .8); }
.rv-full:has(> .rv-held, > .rv-out) { overflow: visible; } /* the arm can be pushed further out than the record's layer */
.rv-full { --rv-edge: -200px; }
.rv-more { translate: var(--rv-btn-x, 0) var(--rv-btn-y, 0); } /* back on screen when the record is partly off it */
.rv-smooth > .rv-more { transition: opacity .15s, left .55s cubic-bezier(.3, 0, .1, 1), translate .55s cubic-bezier(.3, 0, .1, 1); }
.rv-bars { top: 40px; }
.rv-ly { top: 80px; }
.rv-ly[aria-pressed="true"], .rv-ly[aria-pressed="true"]:hover { background: #fff; color: #111; }
.rv-bars:not(.rv-can), .rv-ly:not(.rv-can) { display: none; }
.rv-turning > .rv-more, .rv-overlay:has(> .rv-held) > .rv-more { opacity: 0 !important; }

/* Spotify moves its cover between the side panel and full screen with a view transition. The record takes the cover's place in it, or
 * there would be two for a moment: one fading out where it was, and one coming from the middle of the screen. */
:root:is([data-transition="cinema-npv"], [data-transition="cinema-library-npv"])[data-rv-dressed] :is([data-rv-cover], [data-rv-host], [data-rv-frame]) { view-transition-name: none !important; }
:root:is([data-transition="cinema-npv"], [data-transition="cinema-library-npv"])[data-rv-dressed] .rv-overlay { view-transition-name: cinema-npv-media; }
:root[data-rv-dressed]::view-transition-group(cinema-npv-media) { z-index: 1; }
:root[data-rv-dressed]::view-transition-old(cinema-npv-media) { display: none; }
:root[data-rv-dressed]::view-transition-new(cinema-npv-media) { animation: none; left: 50%; width: auto; height: 100%; translate: -50% 0; } /* as tall as the record in both, but with other margins at its sides */
:root[data-rv-dressed]::view-transition-old(cinema-npv-media):only-child { display: block; } /* with the side panel closed there is nowhere to go */
:root[data-rv-dressed]::view-transition-new(cinema-npv-media):only-child { animation: rv-in .25s both; }

/* Full screen with only the record, the song and the album. Spotify's bars are hidden, not removed, and the picture takes their room. */
[data-rv-hush], [data-rv-hush] * { visibility: hidden !important; pointer-events: none !important; }
[data-rv-calm] { transition: none !important; }
/* Going between the two by hand: they fade */
[data-rv-hush] { opacity: 0 !important; }
[data-rv-fade] :is([data-rv-hush], [data-rv-hush] *, [data-rv-back]) { transition: opacity .3s, visibility .3s !important; }
[data-rv-still] { overflow: hidden !important; }
/* The dark box behind the window's own buttons, where the page draws it */
[data-rv-bare] [data-rv-corner], [data-rv-bare] [data-rv-corner-before]::before, [data-rv-bare] [data-rv-corner-after]::after { background: none !important; backdrop-filter: none !important; box-shadow: none !important; }
/* No scrollbar either, whether it is Spotify's own or the browser's, and whichever part of the page it belongs to */
[data-rv-bare] .os-scrollbar { visibility: hidden !important; }
[data-rv-bare] :not(.rv-menu, .rv-menu *)::-webkit-scrollbar { display: none !important; }
/* The background stays behind while they come back, or there would be black in their place */
.rv-bg.rv-behind { position: fixed; z-index: 99; transition: opacity .35s ease-in; }
[data-rv-stage] { position: fixed !important; margin: 0 !important; max-width: none !important; max-height: none !important; outline: none !important; z-index: 100 !important;
  left: var(--rv-left, 0) !important; top: var(--rv-top, 0) !important; right: auto !important; bottom: auto !important; width: 100vw !important; height: 100vh !important; transition: none !important; }
.rv-title { position: absolute; z-index: 2; left: 32px; bottom: 28px; pointer-events: none; color: #fff; text-align: left; animation: rv-in .4s ease both; }
.rv-title * { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.rv-title b { display: block; font-size: 24px; line-height: 32px; font-weight: 700; }
.rv-title span { display: block; font-size: 16px; line-height: 24px; opacity: .75; }

/* The lyrics beside the record */
.rv-title.rv-below { left: 41vw; } /* under the lyrics, which end above it */
.rv-lyrics { position: absolute; z-index: 2; top: 0; bottom: 0; left: var(--rv-from); right: 4vw; overflow: hidden auto; scrollbar-width: none; overscroll-behavior: contain;
  font-size: var(--rv-size); color: #fff; animation: rv-in .4s ease .3s both; /* once the record has made room */ mask-image: linear-gradient(transparent 4%, #000 22%, #000 78%, transparent 96%); }
.rv-lyrics::-webkit-scrollbar { display: none; }
.rv-lyrics.rv-short { bottom: 100px; mask-image: linear-gradient(transparent 4%, #000 22%, #000 78%, transparent); }
.rv-lyrics::before, .rv-lyrics::after { content: ""; display: block; height: 48vh; }
.rv-lyrics button { display: block; width: 100%; margin: 0; padding: .24em 0; border: 0; background: none; color: inherit; cursor: pointer; pointer-events: auto;
  font: inherit; font-weight: 700; line-height: 1.25; letter-spacing: -.01em; text-align: start; opacity: .62; transition: opacity .25s; overflow-wrap: break-word; }
.rv-lyrics button.rv-was { opacity: .34; }
.rv-lyrics button.rv-now, .rv-lyrics button:not(:disabled):hover, .rv-lyrics button:focus-visible { opacity: 1; }
.rv-lyrics button:disabled { cursor: default; opacity: .85; }
.rv-lyrics button:focus { outline: none; }
.rv-lyrics p { margin: 2em 0 0; font-size: 14px; opacity: .6; }

.rv-menu { position: fixed; z-index: 10000; width: 248px; padding: 4px; border-radius: 4px; box-sizing: border-box;
  background: #282828; color: #eaeaea; box-shadow: 0 16px 24px rgb(0 0 0 / .3), 0 6px 8px rgb(0 0 0 / .2);
  font-size: 14px; line-height: 20px; }
.rv-menu button { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%;
  padding: 10px 12px; border: 0; border-radius: 2px; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.rv-menu button:hover:not(:disabled), .rv-menu button:focus-visible { background: rgb(255 255 255 / .1); outline: none; }
.rv-menu button:disabled { opacity: .4; cursor: default; }
.rv-setup { right: 24px; bottom: 104px; padding: 8px; z-index: 9999; }
.rv-setup p { color: #eaeaea; }
.rv-setup div { display: flex; gap: 8px; padding: 4px 8px 8px; }
.rv-setup button { justify-content: center; padding: 6px 12px; border-radius: 999px; font-weight: 700; }
.rv-setup button:first-child { background: #fff; color: #000; }
.rv-setup button:first-child:hover:not(:disabled) { background: #f0f0f0; }
.rv-menu .rv-designs { padding: 8px; }
.rv-styles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
.rv-menu .rv-styles button { flex-direction: column; justify-content: flex-start; gap: 6px; padding: 6px 2px; font-size: 11px; line-height: 14px; text-align: center; border-radius: 4px; }
.rv-styles img { width: 60px; height: 60px; border-radius: 50%; }
.rv-menu .rv-styles button[aria-checked="true"] { background: rgb(255 255 255 / .16); }
.rv-menu:has(.rv-records) { width: 356px; max-height: calc(100vh - 16px); overflow-y: auto; }
.rv-records .rv-styles img { width: 96px; height: 96px; object-fit: cover; }
.rv-records .rv-styles button { overflow-wrap: anywhere; }
.rv-records p[hidden] { display: none; }
.rv-colors { display: flex; justify-content: center; gap: 12px; padding: 12px 0 4px; }
.rv-menu .rv-colors button { width: 26px; height: 26px; padding: 0; border-radius: 50%; box-shadow: 0 0 0 1px rgb(255 255 255 / .3); }
.rv-menu .rv-colors button[aria-checked="true"], .rv-menu .rv-colors button:focus-visible { box-shadow: 0 0 0 2px #282828, 0 0 0 4px #fff; }
.rv-menu hr { height: 1px; margin: 0; border: 0; background: rgb(255 255 255 / .1); }
.rv-menu button span { color: #b3b3b3; }
.rv-menu svg { flex: none; color: #1ed760; }
.rv-menu p { margin: 0; padding: 8px 12px; color: #b3b3b3; font-size: 13px; line-height: 18px; }
.rv-menu form p { padding: 0 0 10px; }
.rv-menu form p:last-child { padding: 12px 0 0; }
.rv-menu a { color: inherit; text-decoration: underline; }
.rv-menu form { padding: 10px 12px 12px; }
.rv-menu label { display: block; margin-bottom: 8px; }
.rv-menu input { width: 100%; box-sizing: border-box; padding: 8px 10px; border: 1px solid #7c7c7c; border-radius: 4px;
  background: #121212; color: #fff; font: inherit; }
.rv-menu input:focus { border-color: #fff; outline: none; }
.rv-menu form button { justify-content: center; margin-top: 10px; padding: 6px 12px; border-radius: 999px; background: #fff; color: #000; font-weight: 700; }
.rv-menu form button:hover:not(:disabled), .rv-menu form button:focus-visible { background: #f0f0f0; outline: 2px solid #fff; outline-offset: 2px; }

/* Album colors behind Spotify's own full screen and panel */
[data-rv-tint] { isolation: isolate; }
[data-rv-clear] { background: none !important; }
/* Full screen has an empty layer of its own for Spotify's color. */
[data-rv-tint="fullscreen"] [style*="--cinema-mode-bg-color"], [data-rv-tint="fullscreen"][style*="--cinema-mode-bg-color"],
[data-rv-tint="fullscreen"] [style*="--cinema-mode-bg-color"] > div:empty, [data-rv-tint="fullscreen"][style*="--cinema-mode-bg-color"] > div:empty:not(.rv-bg) { background: none !important; }
[data-rv-clear-before]::before, [data-rv-clear-after]::after { background: none !important; }
.rv-bg { position: absolute; inset: 0; z-index: -1; overflow: hidden; border-radius: inherit; pointer-events: none; container-type: size; background: #0c0c0c; }
[data-rv-tint="panel"] > .rv-bg { filter: brightness(.68); } /* small grey text here */
.rv-bg::after { content: ""; position: absolute; inset: 0; background: linear-gradient(transparent 55%, rgb(0 0 0 / .35)); }
.rv-bg div { position: absolute; inset: 0; }
.rv-bg .rv-new { animation: rv-in 1.2s ease both; } /* over the last one, and not again when the view changes */
.rv-bg :is(img, canvas) { max-width: none; position: absolute; left: 50%; top: 50%; width: 150cqmax; height: 150cqmax; margin: -75cqmax 0 0 -75cqmax; animation: rv-drift 38s ease-in-out infinite alternate; }
.rv-bg :is(img, canvas) + :is(img, canvas) { opacity: .22; animation-duration: 53s; animation-direction: alternate-reverse; }
.rv-bg:not(.rv-playing) :is(img, canvas) { animation-play-state: paused; }
@keyframes rv-in { from { opacity: 0; } }
/* A slow sway: a full turn would mix opposite colors into grey. */
@keyframes rv-drift { from { transform: rotate(-22deg); } to { transform: rotate(22deg) scale(1.12); } }
@media (prefers-reduced-motion: reduce) { .rv-bg img { animation: none; } .rv-overlay, .rv-smooth, .rv-smooth > *, .rv-swap > *, .rv-wait > * { transition: none !important; } .rv-last { animation: none !important; } }
[data-rv-tint] { --section-background-base: rgb(255 255 255 / .08); --background-tinted-base: rgb(255 255 255 / .08); }
/* the panel's header stays opaque once text scrolls under it */
[data-rv-tint] [data-npv-root] > :first-child { --background-base: var(--rv-head); }
`;

/* -------------------------------------------------------------------- main */
function createSpinylUI(engine) {
  const TINT_KEY = "tint";
  const store = engine.settings;
  const hasRecord = () => engine.getState().onDisc !== "none";
  let tintOn = store.get(TINT_KEY) !== "off";
  const ARM_LOOKS = ["silver", "graphite", "off"];
  let armLook = ARM_LOOKS.includes(store.get("arm")) ? store.get("arm") : "silver";
  let vinylOn = store.get("vinyl") !== "off";
  let knobOn = store.get("knob") !== "off";
  let peeking = false; // the bars are back for now, until full screen is left
  let mounted = null; // { surface, root, img, host, frames }
  let lyricsOn = store.get("lyrics") === "on"; // the song's lyrics beside the record, in the clean full screen
  let lyricsLook = store.get("lyrics-look") === "edge" ? "edge" : "whole"; // the whole record, or a larger one partly off the screen
  let both = store.get("view") === "both"; // the record together with its cover
  let held = null; // where the arm was dropped, until Spotify catches up
  let colorsFor = "";
  let menu = null;

  const style = document.createElement("style");
  style.id = "rv-style";
  style.textContent = RV_CSS;
  document.head.append(style);

  const overlay = document.createElement("div");
  overlay.className = "rv-overlay";
  const record = document.createElement("div");
  record.className = "rv-record";
  record.append(engine.element);
  record.tabIndex = 0;
  record.setAttribute("role", "button");
  const sleeve = document.createElement("img");
  sleeve.className = "rv-sleeve";
  sleeve.alt = "";
  sleeve.draggable = false;
  const clock = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
  /* Spotify's own progress bar follows the hand. It only moves when the song jumps, so the song,
   * silent meanwhile, jumps along a few times a second. */
  const live = { timer: 0, at: 0, to: 0, moved: false };
  const showPosition = (ms) => {
    live.to = Math.round(ms);
    if (live.timer) return;
    live.timer = setTimeout(() => {
      live.timer = 0;
      live.at = performance.now();
      live.moved = true;
      Spicetify.Player.seek(live.to);
    }, Math.max(0, 200 - (performance.now() - live.at)));
  };
  const stopShowing = () => {
    clearTimeout(live.timer);
    const { moved } = live;
    Object.assign(live, { timer: 0, moved: false });
    return moved;
  };
  // Stop just short of the end, or letting go there skips the song.
  const armTime = (progress) => {
    const duration = Spicetify.Player.getDuration();
    return Math.round(Math.max(0, Math.min(progress * duration, duration - 2000)));
  };
  let lifted = null;
  let heldTimer = 0;
  const waitFor = (progress) => {
    held = { progress, until: performance.now() + 2500 };
    // Asked for here, so it is no passing word of Spotify's: without this the arm swung to its rest and back when let go
    [sure, doubt] = [{ progress, playing: progress !== null }, null];
    clearTimeout(heldTimer);
    heldTimer = setTimeout(tick, 2520); // in case Spotify never gets there
  };
  const skipSong = (way) => {
    const player = Spicetify.Player;
    // The arm waits on its rest until the other song plays
    held = null;
    // A few seconds into a song Spotify's own button only starts it again, so this goes to the start first
    if (way === "back") player.seek(0), setTimeout(() => player.back(), 350);
    else player.next();
    setTimeout(() => { if (!player.isPlaying()) player.play(); }, 1200);
  };
  const tonearm = rvCreateTonearm({
    // Lifted off the record, so it is silent until the arm is let go
    onDrag(degrees, progress) {
      const player = Spicetify.Player;
      if (!lifted) {
        lifted = { wasPlaying: player.isPlaying(), start: player.getProgress() };
        if (lifted.wasPlaying) engine.expect(false), player.pause();
      }
      if (degrees) engine.push(degrees * RV_ARM_SPIN);
      if (progress !== null) showPosition(armTime(progress));
    },
    // As with a tap on Spotify's own button. The arm lifts and swings back by itself.
    // Shown at once, as Spotify takes a moment to say so.
    onTap: () => {
      const player = Spicetify.Player;
      const play = !player.isPlaying();
      waitFor(play ? player.getProgress() / player.getDuration() : null);
      engine.expect(play);
      play ? player.play() : player.pause();
      tick();
    },
    getLabel: (progress, skip) => (skip ? { next: "Next song", back: "Previous song" }[skip] : progress === null ? (lifted?.wasPlaying ? "Pause" : "") : clock(progress * Spicetify.Player.getDuration())),
    onDrop(progress, cancelled, skip) {
      const player = Spicetify.Player;
      const { wasPlaying, start } = lifted;
      const moved = stopShowing();
      lifted = null;
      if (cancelled) {
        if (moved) player.seek(start);
        if (wasPlaying) waitFor(start / player.getDuration()), player.play();
        return;
      }
      if (skip) return skipSong(skip);
      waitFor(progress);
      if (progress === null) return void (moved && player.seek(start));
      player.seek(armTime(progress));
      if (!player.isPlaying()) player.play();
    },
  });
  /* Spotify's volume, from 0 to 1 */
  const volume = { timer: 0, at: -1e9, to: 0 };
  const knob = rvCreateKnob({
    getLevel() {
      const now = Spicetify.Player.getVolume?.();
      return knobOn && Spicetify.Player.setVolume && Number.isFinite(now) ? Math.min(1, Math.max(0, now)) : null;
    },
    // While it is turned Spotify hears of it a few times a second, and of the last place in any case
    onChange(level) {
      volume.to = level;
      volume.timer ||= setTimeout(() => {
        volume.timer = 0;
        volume.at = performance.now();
        Spicetify.Player.setVolume(volume.to);
      }, Math.max(0, 80 - (performance.now() - volume.at)));
    },
  });
  setInterval(() => bare && !document.hidden && knob.refresh(), 400);
  const setFinish = () => {
    tonearm.setFinish(armLook);
    knob.setFinish(armLook === "off" ? "silver" : armLook);
  };
  setFinish();
  const credit = document.createElement("a");
  credit.className = "rv-credit";
  credit.target = "_blank";
  credit.rel = "noopener noreferrer";
  credit.textContent = "Data provided by Discogs";
  const more = document.createElement("button");
  more.className = "rv-more";
  more.type = "button";
  more.setAttribute("aria-label", "Spinyl options");
  more.setAttribute("aria-haspopup", "menu");
  more.setAttribute("aria-expanded", "false");
  more.innerHTML =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3" cy="8" r="1.5"/><circle cx="8" cy="8" r="1.5"/><circle cx="13" cy="8" r="1.5"/></svg>';
  const bars = document.createElement("button");
  bars.className = "rv-more rv-bars";
  bars.type = "button";
  bars.innerHTML =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M2 5.75h12M2 10.25h12"/></svg>';
  const lyricsButton = document.createElement("button");
  lyricsButton.className = "rv-more rv-ly";
  lyricsButton.type = "button";
  lyricsButton.title = "Lyrics (L)";
  lyricsButton.setAttribute("aria-label", "Lyrics (L)");
  lyricsButton.innerHTML =
    '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2 3.5h12M2 8h8M2 12.5h10"/></svg>';
  overlay.append(record, sleeve, tonearm.element, knob.element, credit, more, bars, lyricsButton);
  // The cover underneath is often a link; the add-on's own controls are not.
  for (const el of [more, bars, lyricsButton, credit, record, sleeve, tonearm.grip, knob.grip]) for (const type of ["click", "mousedown", "pointerdown", "dblclick", "dragstart"]) {
    el.addEventListener(type, (e) => {
      e.stopPropagation();
      if (el !== credit && type !== "pointerdown") e.preventDefault();
    });
  }
  for (const el of [record, sleeve, tonearm.grip, knob.grip]) el.addEventListener("wheel", knob.onWheel, { passive: false });
  const toggleBoth = () => {
    if (words.shown) return; // no room for the cover beside the lyrics
    both = !both;
    store.set("view", both ? "both" : "record");
    place(true);
  };
  record.addEventListener("click", toggleBoth);

  /* ---- the record in the hand: holding it stops it, turning it moves through the song ---- */
  let scrub = null; // turned: degrees by the mouse
  const scrubLabel = document.createElement("div");
  scrubLabel.className = "rv-time";
  scrubLabel.hidden = true;
  overlay.append(scrubLabel);
  const around = (e) => {
    const r = record.getBoundingClientRect();
    return (Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2) * 180) / Math.PI;
  };
  const msPerDegree = (RV_TURN_SECONDS * 1000) / 360;
  const scrubTo = () => scrub.start + scrub.turned * msPerDegree;
  const showScrub = (e) => {
    const box = overlay.getBoundingClientRect();
    scrubLabel.hidden = false;
    scrubLabel.textContent = clock(scrubTo());
    scrubLabel.style.left = `${e.clientX - box.left}px`;
    scrubLabel.style.top = `${e.clientY - box.top + 8}px`;
    tick();
  };
  const hold = (e) => {
    const player = Spicetify.Player;
    clearTimeout(scrub.timer);
    Object.assign(scrub, { on: true, start: player.getProgress(), duration: player.getDuration(), wasPlaying: player.isPlaying() });
    held = null;
    engine.grab();
    overlay.classList.add("rv-turning");
    if (scrub.wasPlaying) player.pause();
    showScrub(e);
  };
  const endScrub = (keep) => {
    if (!scrub) return;
    const s = scrub;
    clearTimeout(s.timer);
    const to = s.on && scrubTo();
    scrub = null;
    if (!s.on) return;
    rvSwallowClick();
    scrubLabel.hidden = true;
    overlay.classList.remove("rv-turning");
    // A push at the end carries on for a moment, like a platter
    engine.letGo(keep && performance.now() - s.last.t < 80 && s.last.free ? s.speed * RV_HAND_GAIN : 0);
    const player = Spicetify.Player;
    const jumped = stopShowing();
    if (jumped || (keep && Math.abs(to - s.start) > 150)) player.seek(Math.round(keep ? to : s.start));
    if (s.wasPlaying) {
      waitFor((keep ? to : s.start) / s.duration);
      player.play();
    }
    tick();
  };
  record.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    try { record.setPointerCapture(e.pointerId); } catch {}
    scrub = { on: false, x: e.clientX, y: e.clientY, turned: 0, speed: 0, last: { a: around(e), t: performance.now() } };
    scrub.timer = setTimeout(() => scrub && !scrub.on && hold(e), 220);
  });
  record.addEventListener("pointermove", (e) => {
    if (!scrub) return;
    if (!scrub.on && Math.hypot(e.clientX - scrub.x, e.clientY - scrub.y) < 5) return;
    if (!scrub.on) hold(e);
    const a = around(e);
    const t = performance.now();
    // The record stops dead at the start and at the end of the song
    const wanted = scrub.turned + ((a - scrub.last.a + 540) % 360) - 180;
    const most = Math.max(0, scrub.duration - 2000 - scrub.start) / msPerDegree;
    const by = Math.min(most, Math.max(-scrub.start / msPerDegree, wanted)) - scrub.turned;
    scrub.speed = scrub.speed * 0.6 + (by / Math.max(4, t - scrub.last.t)) * 1000 * 0.4;
    scrub.last = { a, t, free: by !== 0 };
    scrub.turned += by;
    engine.turn(by * RV_HAND_GAIN);
    showPosition(scrubTo());
    showScrub(e);
  });
  record.addEventListener("pointerup", () => endScrub(true));
  record.addEventListener("pointercancel", () => endScrub(false));
  record.addEventListener("lostpointercapture", () => endScrub(false));

  sleeve.addEventListener("click", toggleBoth);
  record.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    toggleBoth();
  });
  more.addEventListener("click", (e) => {
    e.preventDefault();
    menu ? closeMenu() : openMenu(more);
  });

  /* ---- full screen without Spotify's bars ---- */
  const title = document.createElement("div");
  title.className = "rv-title";
  title.append(document.createElement("b"), document.createElement("span"));
  let bare = null; // { root, hushed, still }
  /* The lyrics, beside the record. They come from Spotify itself, through the engine. */
  const words = { box: document.createElement("div"), of: "", lines: null, shown: false, at: -1, handsOff: 0 }; // lines: null while loading, [] if there are none
  words.box.className = "rv-lyrics";
  // The record moves aside once there are lyrics, and stays there while those of the next song are loading
  const wanted = () => lyricsOn && !!bare && (words.lines ? words.lines.length > 0 : words.shown);
  async function readLyrics() {
    const uri = (Spicetify.Player.data?.item || Spicetify.Player.data?.track)?.uri || "";
    if (uri === words.of && !(words.failed && performance.now() > words.failed)) return;
    const retry = uri === words.of;
    Object.assign(words, { failed: 0, of: uri, lines: null, at: -1, synced: false });
    words.box.replaceChildren();
    const found = await engine.getLyrics(uri);
    if (uri !== words.of) return;
    if (!found) words.failed = performance.now() + 30e3; // not answered: asked again a little later
    words.lines = found?.lines || [];
    words.synced = !!found?.synced;
    words.box.append(...words.lines.map((l) => {
      const b = document.createElement("button");
      b.type = "button";
      b.tabIndex = -1;
      b.dir = "auto";
      b.textContent = l.text;
      b.disabled = !words.synced;
      b.addEventListener("click", () => {
        Spicetify.Player.seek(l.at);
        words.handsOff = 0;
        followSong(l.at);
      });
      return b;
    }));
    if (found?.by) {
      const p = document.createElement("p");
      p.textContent = `Lyrics provided by ${found.by}`;
      words.box.append(p);
    }
    words.box.scrollTop = 0;
    if (!words.lines.length && lyricsOn && bare && !retry) Spicetify.showNotification?.(found ? "Spotify has no lyrics for this song." : "The lyrics can't be loaded right now.");
    showLyrics();
  }
  let changing = false; // see change
  let titleRoom = "";
  let titleMove = null; // the song's name fading out, to come back in its other place
  function moveTitle(below, room) {
    const settle = () => {
      titleMove = null;
      title.classList.toggle("rv-below", below);
      title.style.maxWidth = room;
    };
    if (titleMove) titleMove.onfinish = null, titleMove.cancel();
    if (title.classList.contains("rv-below") === below || changing === "view" || !title.isConnected || matchMedia("(prefers-reduced-motion: reduce)").matches) return settle();
    titleMove = title.animate([{ opacity: getComputedStyle(title).opacity }, { opacity: 0, offset: 0.75 }, { opacity: 0 }], 170);
    titleMove.onfinish = () => (settle(), title.animate({ opacity: 0, offset: 0 }, { duration: 300, delay: 110, fill: "backwards", easing: "ease-out" }));
  }
  // They fade out while the record comes back
  function dropWords() {
    const { box } = words;
    if (!box.isConnected || words.leaving) return;
    const leaving = (words.leaving = box.animate({ opacity: [getComputedStyle(box).opacity, 0] }, { duration: 180, easing: "ease-out", fill: "forwards" }));
    leaving.onfinish = () => {
      box.remove();
      leaving.cancel();
      words.leaving = null;
    };
  }
  function showLyrics() {
    if (lyricsOn && bare) readLyrics();
    const on = wanted();
    lyricsButton.setAttribute("aria-pressed", String(lyricsOn && !!bare));
    const edge = on && lyricsLook === "edge";
    if (on) {
      words.box.classList.toggle("rv-short", edge);
      if (words.box.parentElement !== mounted.root) mounted.root.append(words.box), (words.at = -1);
      words.box.style.setProperty("--rv-from", edge ? "41vw" : "53.5vw");
      words.box.style.setProperty("--rv-size", `clamp(22px, ${edge ? "min(3.1vw, 5.6vh)" : "min(2.4vw, 4.3vh)"}, 84px)`);
      if (words.leaving) {
        // Back before they were gone
        const { opacity } = getComputedStyle(words.box);
        words.leaving.onfinish = null;
        words.leaving.cancel();
        words.leaving = null;
        words.box.animate({ opacity, offset: 0 }, { duration: 400, delay: 200, fill: "backwards" });
      }
      followSong();
    } else dropWords();
    moveTitle(edge, on ? "42vw" : titleRoom);
    if (on !== words.shown) {
      words.shown = on;
      document.documentElement.toggleAttribute("data-rv-words", on);
      if (!changing) place(true);
      applyTint(); // what the rules for the lyrics kept clear
    }
  }
  // The line that is sung, in the middle. After scrolling by hand it waits a moment.
  function followSong(at = Spicetify.Player.getProgress()) {
    if (!words.box.isConnected || !words.synced || !words.lines?.length) return;
    let n = -1;
    while (n + 1 < words.lines.length && words.lines[n + 1].at <= at + 150) n++;
    if (n === words.at && !words.handsOff) return;
    const first = words.at < 0;
    const lines = [...words.box.querySelectorAll("button")];
    if (n !== words.at) lines.forEach((b, i) => {
      b.classList.toggle("rv-was", i < n);
      b.classList.toggle("rv-now", i === n);
      b.tabIndex = i === Math.max(0, n) ? 0 : -1;
    });
    words.at = n;
    if (performance.now() < words.handsOff) return;
    words.handsOff = 0;
    const line = lines[Math.max(0, n)];
    words.box.scrollTo({ top: line.offsetTop + line.offsetHeight / 2 - innerHeight / 2, behavior: first ? "instant" : "smooth" });
  }
  setInterval(() => words.box.isConnected && !document.hidden && followSong(), 100);
  words.box.addEventListener("wheel", (e) => {
    e.stopPropagation();
    words.handsOff = performance.now() + 4000;
  }, { passive: true });
  function toggleLyrics() {
    lyricsOn = !(lyricsOn && bare);
    store.set("lyrics", lyricsOn ? "on" : "off");
    if (lyricsOn) peeking = false;
    change();
  }
  lyricsButton.addEventListener("click", toggleLyrics);
  document.addEventListener("keydown", (e) => {
    if (e.key.toLowerCase() !== "l" || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.repeat || menu || mounted?.surface !== "fullscreen" || e.target.closest?.("input, textarea, [contenteditable]")) return;
    e.preventDefault();
    e.stopPropagation();
    toggleLyrics();
  }, true);
  /* Where the record goes beside the lyrics. The same in every window: by its height, or by its width if that is short. */
  function boxByLyrics(record) {
    const edge = lyricsLook === "edge";
    if (!record) { // the cover, always whole
      const size = Math.min(innerHeight * 0.64, innerWidth * (edge ? 0.31 : 0.38));
      const [x, y] = [innerWidth * (edge ? 0.2 : 0.27) - size / 2, (innerHeight - size) / 2];
      return { left: x, top: y, right: x + size, bottom: y + size, width: size, height: size, side: 0 };
    }
    const size = edge ? Math.min(innerHeight * 0.885, innerWidth * 0.5) : Math.min(innerHeight * 0.725, innerWidth * 0.41);
    const x = edge ? innerWidth * 0.33 - size : innerWidth * 0.27 - size / 2;
    const y = (innerHeight - size) / 2;
    return { left: x, top: y, right: x + size, bottom: y + size, width: size, height: size, side: size * RV_ARM_SPILL };
  }

  const OURS = ".rv-bg, .rv-credit, .rv-title, .rv-lyrics, .rv-overlay, .rv-menu, script, style, link";
  /* What Spotify shows along the top and the bottom, beside the cover's own part of the page. Lyrics are taller, so they stay. */
  function hushBars() {
    const hush = (el, depth) => {
      if (el.matches(OURS) || bare.hushed.has(el)) return;
      const r = el.getBoundingClientRect();
      const low = r.height < innerHeight * 0.3;
      if (/lyric/i.test(`${el.dataset.testid} ${el.getAttribute("class")}`)) return;
      // The page goes on below the cover, with music videos for example. That can be of any height, and out of view until the picture grows.
      const below = r.top >= innerHeight * 0.78 && (r.top < innerHeight || mounted.root.contains(el));
      const bar = low && r.bottom > 0 && r.bottom <= innerHeight * 0.2;
      if (r.width && r.height && (below || bar || el.matches(".os-scrollbar"))) {
        bare.hushed.add(el);
        el.setAttribute("data-rv-hush", "");
      } else if (depth && (!low || !r.width || !r.height) && !/auto|scroll/.test(getComputedStyle(el).overflowY)) for (const c of el.children) hush(c, depth - 1);
    };
    for (let el = mounted.host; el.parentElement && el.parentElement !== document.body; el = el.parentElement)
      for (const other of el.parentElement.children) if (other !== el) hush(other, 5);
    // Nothing is left to scroll to
    for (let el = mounted.host; el && el !== mounted.root.parentElement; el = el.parentElement)
      if (!bare.still.has(el) && el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
        bare.still.add(el);
        el.scrollTop = 0;
        el.setAttribute("data-rv-still", "");
      }
  }
  /* In a normal window the minimize, restore and close buttons are in the top right corner. Themes and Spotify put a dark box there. */
  function clearCorner() {
    const inCorner = (left, top, w, h) => top <= 2 && left + w >= innerWidth - 2 && w >= 60 && w <= 280 && h >= 20 && h <= 120;
    const look = (el, depth) => {
      if (el === bare.root || el.matches(OURS)) return;
      const r = el.getBoundingClientRect();
      if (inCorner(r.left, r.top, r.width, r.height) && rvPainted(getComputedStyle(el))) el.setAttribute("data-rv-corner", "");
      for (const part of ["before", "after"]) {
        const s = getComputedStyle(el, `::${part}`);
        if (s.content === "none" || !/fixed|absolute/.test(s.position) || !(rvPainted(s) || s.backdropFilter !== "none")) continue;
        const [w, h, top, right] = [s.width, s.height, s.top, s.right].map(parseFloat);
        const edge = s.position === "fixed" ? innerWidth : r.right;
        if (inCorner(edge - right - w, (s.position === "fixed" ? 0 : r.top) + top, w, h)) el.setAttribute(`data-rv-corner-${part}`, "");
      }
      if (depth) for (const c of el.children) look(c, depth - 1);
    };
    look(document.documentElement, 7);
  }
  /* The background over the whole window, but for where full screen will be, fading out over the bars. Call before full screen shrinks. */
  function stayBehind(root) {
    if (!backdrop.isConnected || !backdrop.lastElementChild) return;
    const behind = backdrop.cloneNode();
    behind.classList.add("rv-behind");
    for (const layer of backdrop.children) {
      const copy = layer.cloneNode();
      copy.className = "";
      for (const img of layer.children) {
        const c = document.createElement("canvas");
        c.width = img.naturalWidth, c.height = img.naturalHeight;
        c.getContext("2d").drawImage(img, 0, 0);
        copy.append(c);
      }
      behind.append(copy);
    }
    document.body.append(behind);
    // Where it is in its slow movement
    const [now, then] = [backdrop, behind].map((el) => [...el.querySelectorAll("img, canvas")]);
    then.forEach((c, i) => c.getAnimations().forEach((a, k) => (a.currentTime = now[i]?.getAnimations()[k]?.currentTime ?? 0)));
    requestAnimationFrame(() => {
      const { left: l, top: t, right: r, bottom: b } = root.getBoundingClientRect();
      behind.style.clipPath = `path(evenodd, "M0 0H${innerWidth}V${innerHeight}H0ZM${l} ${t}H${r}V${b}H${l}Z")`;
      behind.style.opacity = 0;
    });
    setTimeout(() => (behind.remove(), giveBack(...then)), 450);
  }
  function showBars() {
    if (!bare) return;
    for (const name of ["data-rv-corner", "data-rv-corner-before", "data-rv-corner-after"]) for (const el of document.querySelectorAll(`[${name}]`)) el.removeAttribute(name);
    for (const name of ["data-rv-bare", "data-rv-words"]) document.documentElement.removeAttribute(name);
    for (const el of bare.hushed) el.removeAttribute("data-rv-hush"), el.toggleAttribute("data-rv-back", fading > 0);
    for (const el of bare.still) el.removeAttribute("data-rv-still");
    // Spotify slides its page to a new margin, which would show its search bar for a moment
    const { root } = bare;
    if (fading) stayBehind(root);
    root.setAttribute("data-rv-calm", "");
    root.removeAttribute("data-rv-stage");
    setTimeout(() => root.removeAttribute("data-rv-calm"), 100);
    for (const name of ["--rv-left", "--rv-top"]) bare.root.style.removeProperty(name);
    title.remove();
    dropWords();
    words.shown = false;
    bare = null;
    lyricsButton.setAttribute("aria-pressed", "false");
  }
  // Lyrics take the cover away too, so what counts is whether full screen is still open
  const forgetPeek = () => {
    if (peeking && !holding && !RV_SURFACES[0].find()) peeking = false;
  };
  let naming = null; // the last name fading out
  function nameSong(soft) {
    const names = () => {
      const item = Spicetify.Player.data?.item || Spicetify.Player.data?.track;
      return [item?.metadata?.title || item?.name || "", item?.metadata?.album_title || item?.album?.name || ""];
    };
    if (naming || names().every((text, i) => title.children[i].textContent === text)) return;
    const write = () => {
      naming = null;
      names().forEach((text, i) => title.children[i].textContent !== text && (title.children[i].textContent = text));
    };
    if (!soft || matchMedia("(prefers-reduced-motion: reduce)").matches) return write();
    naming = title.animate({ opacity: [getComputedStyle(title).opacity, 0] }, { duration: 130, easing: "ease-in" });
    naming.onfinish = () => (write(), title.animate({ opacity: 0, offset: 0 }, { duration: 260, easing: "ease-out" }));
    naming.oncancel = write;
  }
  function applyClean() {
    const full = mounted?.surface === "fullscreen";
    if (!full) forgetPeek();
    if (holding) return;
    overlay.classList.toggle("rv-full", full);
    bars.classList.toggle("rv-can", full);
    lyricsButton.classList.toggle("rv-can", full);
    if (!full || peeking) showBars();
    else {
      const { root } = mounted;
      if (bare?.root !== root) {
        showBars();
        bare = { root, hushed: new Set(), still: new Set() };
        clearCorner();
        hushBars(); // where they are now, before the picture grows over them
        root.setAttribute("data-rv-stage", "");
        document.documentElement.setAttribute("data-rv-bare", "");
        knob.refresh();
        // From the corner of the window, also where a parent moves what is fixed
        const r = root.getBoundingClientRect();
        root.style.setProperty("--rv-left", `${-r.left}px`);
        root.style.setProperty("--rv-top", `${-r.top}px`);
      }
      hushBars();
      if (title.parentElement !== root) root.append(title);
      nameSong();
      // Beside the record, or below it where there is more room
      const c = mounted.img.getBoundingClientRect();
      titleRoom = `${Math.max(c.left - 32 - c.width * 0.18, 180)}px`;
      showLyrics();
    }
    const label = bare ? "Show Spotify's controls (Esc)" : "Hide Spotify's controls";
    if (bars.title !== label) bars.title = label, bars.setAttribute("aria-label", label);
  }
  /* Shows or hides the bars. They fade, and the record goes to its new place and size from where it is on the screen, although
   * the page around it changes its size at once. */
  let fading = 0;
  function change() {
    const page = document.documentElement;
    const from = mounted && !holding && overlay.getBoundingClientRect();
    const places = credit.style.left + credit.style.top;
    clearTimeout(fading);
    fading = setTimeout(() => {
      fading = 0;
      page.removeAttribute("data-rv-fade");
      for (const el of document.querySelectorAll("[data-rv-back]")) el.removeAttribute("data-rv-back");
      if (mounted && !holding) place(true); // cards may have come up from below meanwhile
    }, 400);
    page.setAttribute("data-rv-fade", "");
    const was = bare?.root;
    changing = was ? "words" : "view";
    try {
      applyClean();
    } finally {
      changing = false;
    }
    place(true, was === bare?.root ? undefined : from); // on the same page it goes on from where it is by itself
    if (places !== credit.style.left + credit.style.top) credit.animate({ opacity: 0, offset: 0 }, { duration: 400, easing: "ease-in" });
    applyTint();
  }
  function peek(on) {
    peeking = on;
    change();
  }
  bars.addEventListener("click", () => peek(!peeking));
  // The first Esc brings Spotify's bars back, the next one leaves full screen as always
  let swallowUp = false;
  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !bare || menu || !mounted || e.repeat) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    swallowUp = true;
    peek(true);
  }, true);
  addEventListener("keyup", (e) => {
    if (e.key !== "Escape" || !swallowUp) return;
    swallowUp = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  const filePicker = document.createElement("input");
  filePicker.type = "file";
  filePicker.accept = "image/*";
  filePicker.addEventListener("change", () => {
    const [file] = filePicker.files;
    if (file) engine.useOwnPhoto(file);
    filePicker.value = "";
  });

  // Spotify's full screen clears its controls when the mouse rests, so the button goes too.
  let idleTimer = 0;
  // The buttons show as soon as the mouse comes close, and stay on its way there from the record, across the empty corner
  const nearButtons = (e) => {
    if (!mounted || holding) return false;
    const r = more.getBoundingClientRect();
    const tall = Math.max(...[more, bars, lyricsButton].map((b) => b.getBoundingClientRect().bottom)) - r.top;
    const reach = Math.min(160, Math.max(40, overlay.offsetHeight * 0.2));
    return Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.top - tall)) < reach;
  };
  document.addEventListener("mousemove", (e) => {
    overlay.classList.toggle("rv-near", nearButtons(e));
    overlay.classList.remove("rv-idle");
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => overlay.classList.add("rv-idle"), 2500);
  }, { passive: true, capture: true });

  // A photo can also be dropped on the record, or pasted.
  const overCover = (e) => mounted && mounted.host.contains(e.target) && [...(e.dataTransfer?.types || [])].includes("Files");
  const markDrop = (on) => overlay.classList.toggle("rv-host-drop", on);
  document.addEventListener("dragover", (e) => {
    const over = overCover(e);
    markDrop(over);
    if (over) e.preventDefault(), e.stopPropagation();
  }, true);
  document.addEventListener("dragleave", (e) => { if (!e.relatedTarget) markDrop(false); }, true);
  document.addEventListener("drop", (e) => {
    if (!overCover(e)) return;
    e.preventDefault();
    e.stopPropagation();
    markDrop(false);
    engine.useOwnPhoto(e.dataTransfer.files[0]);
  }, true);
  document.addEventListener("paste", (e) => {
    const photo = mounted && !e.target.closest?.("input, textarea, [contenteditable]") && [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
    if (!photo) return;
    e.preventDefault();
    if (menu) closeMenu(true);
    engine.useOwnPhoto(photo);
  });

  /* ---- cover swap ---- */
  let smoothTimer = 0;
  const waiting = () => overlay.classList.contains("rv-wait"); // for the next record, see setWait
  let left = new Set(); // pictures of the last song that Spotify may still be fading out over the new one
  let holding = null; // while Spotify changes its cover, see holdStill
  let lastBox = null; // where the record was last on screen
  let moving = false; // Spotify is still sliding its cover in
  let placedAt = ""; // where the cover was when the record was placed
  const spots = new Map(); // where the record sits on the cover, per view, in cover widths
  const coverAt = () => {
    const r = mounted.img.getBoundingClientRect();
    return [r.left, r.top, r.width].map(Math.round).join();
  };
  // Follows the cover until it has come to rest inside the view
  function settle() {
    const { img, root } = mounted;
    const until = performance.now() + 4000;
    let at = "";
    let still = 0;
    moving = true;
    const look = () => {
      if (!moving || mounted?.img !== img || holding) return void (moving = false);
      const now = coverAt();
      const [r, v] = [img, root].map((el) => el.getBoundingClientRect());
      const inside = r.left >= v.left - 1 && r.right <= v.right + 1;
      still = now === at && inside ? still + 1 : 0;
      at = now;
      if (still < 8 && performance.now() < until) return void requestAnimationFrame(look);
      moving = false;
      guarded(() => (applyClean(), place()));
    };
    requestAnimationFrame(look);
  }
  function place(smooth, from) {
    if (!mounted || holding) return;
    const { img, host, root } = mounted;
    const a = img.getBoundingClientRect();
    const b = host.getBoundingClientRect();
    if (!a.width) return;
    const shown = hasRecord();
    // While Spotify slides or grows the cover into place there is no telling how much room it will have. The record then keeps
    // the place on the cover that it had before.
    const beside = words.shown;
    const two = both && !beside;
    dress(shown || beside); // Spotify's own cover stays in the middle, under the lyrics, so a copy of it stands in beside them
    const key = [mounted.surface, two, !!bare, beside && lyricsLook + shown, armLook === "off", img.offsetWidth, innerWidth, innerHeight].join();
    const known = moving && spots.get(key);
    const at = (s) => ({ left: a.left + s.x * a.width, top: a.top + s.y * a.width, width: s.w * a.width, height: s.h * a.width, side: s.side * a.width });
    const box = known ? { ...at(known), right: a.left + (known.x + known.w) * a.width, bottom: a.top + (known.y + known.h) * a.width } : beside ? boxByLyrics(shown) : shown ? rvFreeBox(img, root, host, both, armLook !== "off", mounted.surface === "panel", bare ? innerHeight / 2 : undefined) : a;
    if ((shown || beside) && !moving) spots.set(key, { x: (box.left - a.left) / a.width, y: (box.top - a.top) / a.width, w: box.width / a.width, h: box.height / a.width, side: (box.side || 0) / a.width });
    placedAt = coverAt();
    const side = box.side || 0; // room for the shadow; what is past it is cut off, or the panel would scroll sideways
    if (smooth === true) {
      if (from?.width) {
        overlay.classList.remove("rv-smooth");
        overlay.style.transition = "none"; // also ends a movement that is still going on
        const now = overlay.getBoundingClientRect();
        const scale = overlay.offsetWidth / now.width;
        overlay.style.left = `${parseFloat(overlay.style.left) + (from.left - now.left) * scale}px`;
        overlay.style.top = `${parseFloat(overlay.style.top) + (from.top - now.top) * scale}px`;
        overlay.offsetWidth;
        overlay.style.transition = "";
      }
      overlay.classList.add("rv-smooth");
      clearTimeout(smoothTimer);
      smoothTimer = setTimeout(() => overlay.classList.remove("rv-smooth"), 700);
      overlay.offsetWidth; // start from where it is now
    }
    // Layout pixels, in case Spotify is mid-way through a scale animation.
    const k = img.offsetWidth / a.width;
    overlay.classList.toggle("rv-both", two && shown);
    overlay.classList.toggle("rv-cover", beside && !shown);
    overlay.style.setProperty("--rv-btn-x", `${Math.max(0, beside ? 24 - box.left : 0) * k}px`);
    // In a normal window Spotify's own menu button is in the corner, on top of everything
    const buttons = { x: box.left + Math.max(0, beside ? 24 - box.left : 0), y: beside && box.left < 0 ? 24 : box.top };
    if (bare && buttons.x < 80 && buttons.y < 64) buttons.y = 68;
    overlay.style.setProperty("--rv-btn-y", `${(buttons.y - box.top) * k}px`);
    Object.assign(overlay.style, {
      left: `${(box.left - side - b.left) * k + host.scrollLeft}px`,
      top: `${(box.top - b.top) * k + host.scrollTop}px`,
      width: `${(box.width + 2 * side) * k}px`,
      height: `${box.height * k}px`,
    });
    overlay.style.setProperty("--rv-s", `${box.height * k}px`);
    overlay.style.setProperty("--rv-side", `${side * k}px`);
    overlay.style.setProperty("--rv-x", `${(side + (two && shown ? box.height * RV_BOTH_SHIFT : 0)) * k}px`);
    // Where the cover goes while the record is away
    const c = beside ? boxByLyrics(false) : a;
    for (const [name, v] of [["--rv-cl", c.left - box.left + side], ["--rv-ct", c.top - box.top], ["--rv-cw", c.width]]) overlay.style.setProperty(name, `${v * k}px`);
    overlay.style.setProperty("--rv-cs", c.width / box.height * 0.98);
    overlay.style.setProperty("--rv-lone", `${two ? (a.left + a.width / 2 - box.left - box.height / 2) * k : 0}px`);
    placeCredit(box, k, known?.credit);
    if (!moving && spots.has(key)) spots.get(key).credit = [credit.style.left, credit.style.top];
    if ((shown || beside) && !moving && mounted.surface === "fullscreen") flatten();
    if (shown) engine.fit(box.height * k);
    const art = img.currentSrc || img.src;
    const track = rvCurrentTrack();
    if (sleeve.src !== art && (!rvArtId(art) || !track?.artIds.size || track.artIds.has(rvArtId(art)))) sleeve.src = art; // not the last song's
    record.setAttribute("aria-label", beside ? "The record" : both ? "Show only the record" : "Show the record with its album cover");
  }
  // In the panel the line scrolls with the record. In full screen it is on the screen itself, as the record's layer ends beside it.
  let unplaced = false; // it came while the record was held, so its place isn't known yet
  function placeCredit(box, k, before) {
    const inPanel = mounted.surface === "panel";
    const parent = inPanel ? overlay : mounted.root;
    if (credit.parentElement !== parent) parent.append(credit);
    unplaced = false;
    credit.style.visibility = waiting() ? "hidden" : "";
    if (credit.style.display === "none") return;
    if (before) return void ([credit.style.left, credit.style.top] = before);
    const size = credit.getBoundingClientRect();
    const spot = words.shown ? { left: innerWidth - 12 - size.width, top: innerHeight - 6 - size.height } : (box.others && rvCreditSpot(box, mounted.root, size.width, size.height, inPanel)) || { left: box.right - size.width, top: box.bottom + 4 };
    const from = (credit.offsetParent || parent).getBoundingClientRect();
    credit.style.left = `${(spot.left - from.left) * k + (inPanel ? 0 : parent.scrollLeft)}px`;
    credit.style.top = `${(spot.top - from.top) * k + (inPanel ? 0 : parent.scrollTop)}px`;
  }
  // Spotify may add things around the cover after it; not while the panel is scrolled, when they have moved.
  let placeTimer = 0;
  const placeSoon = () => {
    clearTimeout(placeTimer);
    placeTimer = setTimeout(() => {
      if (holding) return;
      for (let el = mounted?.host; el; el = el === mounted.root ? null : el.parentElement) if (el.scrollTop > 2) return;
      applyClean();
      place();
      if (undoTint) clearWashes();
    }, 120);
  };
  const resizes = new ResizeObserver(() => { place(); placeSoon(); });
  addEventListener("resize", placeSoon);
  // Moving the cover changes nothing that the watchers see
  for (const type of ["transitionend", "animationend"]) document.addEventListener(type, (e) => {
    if (mounted && !holding && !moving && e.target.contains?.(mounted.img) && coverAt() !== placedAt) placeSoon();
  }, true);

  // Only a real record hides the cover. Without one the overlay holds just the options button.
  function dress(on) {
    if (!mounted) return;
    document.documentElement.toggleAttribute("data-rv-dressed", on);
    for (const img of [mounted.img, ...(holding?.veiled || [])]) img.toggleAttribute("data-rv-cover", on);
    for (const f of mounted.frames) f.toggleAttribute("data-rv-frame", on);
    if (!on) for (const name of ["data-rv-flat", "data-rv-level"]) for (const el of document.querySelectorAll(`[${name}]`)) el.removeAttribute(name);
  }
  /* The tilt can also be on an element around the cover that isn't as large as the cover */
  let levelling = 0;
  addEventListener("pointermove", () => {
    if (levelling || !mounted || holding || moving || !mounted.frames[0]?.hasAttribute("data-rv-frame")) return;
    levelling = requestAnimationFrame(() => {
      levelling = 0;
      if (!mounted || holding || moving) return;
      for (let el = mounted.host; el && el !== mounted.root; el = el.parentElement) {
        const m = getComputedStyle(el).transform;
        // Moved sideways is how songs slide in; only turned or stretched counts
        if (m !== "none" && !/^matrix\(1, 0, 0, 1,/.test(m)) el.setAttribute("data-rv-level", "");
      }
    });
  }, { passive: true });
  /* In full screen Spotify also draws a shadow or a shine on elements of their own, as large as the cover. Without the cover
   * they would be left as an outline, most of all when the record is beside the lyrics. */
  function flatten() {
    const a = mounted.img.getBoundingClientRect();
    const off = a.width * 0.06;
    for (const el of mounted.root.querySelectorAll("*")) {
      if (el.matches("img, video, canvas, [data-rv-flat], [data-rv-frame]") || el.closest(OURS)) continue;
      const r = el.getBoundingClientRect();
      const same = Math.abs(r.left - a.left) < off && Math.abs(r.top - a.top) < off && Math.abs(r.width - a.width) < off && Math.abs(r.height - a.height) < off;
      if (same || (el.contains(mounted.img) && r.width < a.width * 1.5 && [null, "::before", "::after"].some((p) => getComputedStyle(el, p).boxShadow !== "none"))) el.setAttribute("data-rv-flat", "");
    }
  }

  function unmount(next) {
    const veiled = [...(holding?.veiled || []), ...left].filter((img) => img !== mounted?.img && img !== next?.img);
    left = next && next.root === mounted?.root ? new Set(veiled) : (veiled.forEach((img) => img.removeAttribute("data-rv-cover")), new Set());
    holding = null;
    document.documentElement.removeAttribute("data-rv-held");
    if (!mounted) return;
    resizes.disconnect();
    if (!next) closeMenu();
    overlay.append(credit);
    overlay.remove();
    mounted.host.removeAttribute("data-rv-host");
    if (mounted.madeRelative) mounted.host.style.position = "";
    dress(false);
    if (next?.root !== mounted.root) showTint(false), showBars();
    mounted = null;
  }

  function mount(found) {
    const { img, root } = found;
    const host = img.parentElement;
    const size = img.offsetWidth;
    // Wrappers that hug the cover carry its rounded corners, clipping and shadow.
    const frames = [];
    for (let el = host; el && el !== root && Math.abs(el.offsetWidth - size) <= 4 && Math.abs(el.offsetHeight - size) <= 4; el = el.parentElement) frames.push(el);
    const madeRelative = getComputedStyle(host).position === "static";
    mounted = { ...found, host, frames, madeRelative };
    if (madeRelative) host.style.position = "relative";
    host.setAttribute("data-rv-host", "");
    dress(hasRecord() || words.shown);
    host.append(overlay);
    moving = true;
    applyClean();
    place(!!glideFrom, glideFrom);
    glideFrom = null;
    if (hasRecord() || words.shown) clearCard(img); // not only once the cover has come to rest
    showSong(true); // the name and the cover are the new ones from here on
    settle();
    resizes.observe(img);
    resizes.observe(root);
    engine.onShown();
  }

  /* When the next song starts, Spotify takes its cover away and brings in a new one, even on the
   * same album. Meanwhile the record stays where it is, on the surface itself. */
  const isOpen = () => mounted.root.isConnected && [...mounted.root.children].some((el) => ![overlay, backdrop, title, credit, words.box].includes(el));
  let coverSize = 0;
  const noteBox = () => {
    // Without Spotify's cover the space around it has already collapsed
    if (mounted && !holding && overlay.isConnected && mounted.img.isConnected && mounted.img.offsetWidth) (lastBox = overlay.getBoundingClientRect()), (coverSize = mounted.img.offsetWidth);
  };
  function holdStill(ms, atLeast = 0) {
    if (!mounted || (!hasRecord() && !words.shown) || !isOpen()) return;
    const now = performance.now();
    if (holding) {
      holding.until = Math.max(holding.until, now + ms);
      holding.from = Math.max(holding.from, now + atLeast);
      return;
    }
    noteBox();
    if (!lastBox?.width) return;
    holding = { until: now + ms, from: now + atLeast, long: 0, veiled: new Set(), still: 0, img: null, at: "", words: words.shown, size: mounted.img.offsetWidth || coverSize, root: mounted.root };
    document.documentElement.setAttribute("data-rv-held", "");
    mounted.root.append(overlay);
    const b = overlay.getBoundingClientRect();
    overlay.style.left = `${parseFloat(overlay.style.left) + lastBox.left - b.left}px`;
    overlay.style.top = `${parseFloat(overlay.style.top) + lastBox.top - b.top}px`;
    requestAnimationFrame(() => guarded(watchChange));
  }
  /* Whether Spotify shows something else in the cover's place, such as the lyrics, a video or the queue. Then the record has to go
   * at once. Only in full screen: in the panel the text moves up while the cover is changed. */
  function otherView() {
    if (mounted.surface !== "fullscreen") return false;
    const b = lastBox || overlay.getBoundingClientRect();
    let lines = 0;
    for (const el of mounted.root.querySelectorAll("*")) {
      if (el.closest(`${OURS}, [data-rv-hush]`)) continue;
      const text = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
      if (!text && el.tagName !== "VIDEO") continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.left > b.right || r.right < b.left || r.top > b.bottom - b.height * 0.1 || r.bottom < b.top + b.height * 0.1 || !el.checkVisibility({ visibilityProperty: true })) continue;
      if (!text ? r.height > b.height * 0.5 : ++lines >= 3) return true;
    }
    return false;
  }
  let glideFrom = null; // where the record was, if the lyrics came or went while it was held
  const veil = (img) => {
    const list = holding?.veiled || left;
    if (!list.has(img)) list.add(img), img.setAttribute("data-rv-cover", "");
    clearCard(img);
  };
  /* The card around a cover, with its shadow and shine, some of it on elements of their own beside the picture */
  function clearCard(img) {
    const w = img.offsetWidth;
    if (!w) return;
    let card = img.parentElement;
    while (card.parentElement && card.parentElement !== mounted.root && card.parentElement.offsetWidth < w * 1.5 && card.parentElement.offsetHeight < w * 1.5) card = card.parentElement;
    if (card.offsetWidth >= w * 1.5 || card === mounted.root) return;
    for (const el of [card, ...card.querySelectorAll("*")]) if (!el.matches("img, video, canvas, [data-rv-frame]") && !el.closest(OURS)) el.setAttribute("data-rv-flat", "");
  }
  /* Between two songs Spotify may show the card before its picture is there, or the last picture once more. They are as large as the last cover. */
  function clearCards(size = holding.size, root = holding.root) {
    const like = (v) => Math.abs(v - size) < size * 0.06;
    for (const el of root.querySelectorAll("*")) {
      if (!like(el.offsetWidth) || !like(el.offsetHeight) || el.closest(OURS)) continue;
      if (el === mounted?.img && !holding) continue;
      if (el.tagName === "IMG") veil(el);
      else if (!el.matches("video, canvas")) el.setAttribute("data-rv-flat", "");
    }
  }
  /* The cover the record belongs on. Between two songs full screen has none for a moment, while the panel behind it has: that
   * one is not meant as long as full screen is open. */
  function coverNow() {
    const track = rvCurrentTrack();
    const found = track && rvFindCover(track);
    const behind = found && mounted?.surface === "fullscreen" && found.root !== mounted.root && isOpen() && mounted.root.checkVisibility();
    return { found, meant: behind ? null : found };
  }
  /* Moves the record onto the new cover once that has stopped sliding and fading. */
  function watchChange() {
    const h = holding;
    if (!h || !mounted) return;
    const now = performance.now();
    const { found: any, meant: found } = coverNow();
    // Spotify can take seconds to bring its cover. Until it's there the record stays where it is, or the last cover shows once more.
    if ((now > h.until && !(now < h.long && !otherView())) || !isOpen() || (!found && otherView())) {
      unmount(any);
      return sync();
    }
    if (!overlay.isConnected) mounted.root.append(overlay);
    clearCards();
    if (found) {
      veil(found.img);
      let opacity = 1;
      for (let el = found.img.parentElement; el && el !== found.root; el = el.parentElement) opacity *= +getComputedStyle(el).opacity;
      const r = found.img.getBoundingClientRect();
      const at = [r.left, r.top, r.width].map(Math.round) + (opacity > 0.99 ? "" : opacity);
      h.still = h.img === found.img && h.at === at && opacity > 0.99 ? h.still + 1 : 0;
      Object.assign(h, { img: found.img, at });
      if (h.still >= 3 && now > h.from && !turn) {
        if (h.words !== words.shown) glideFrom = overlay.getBoundingClientRect();
        unmount(found);
        sync();
        return clearLeft(now + 2000);
      }
    }
    requestAnimationFrame(() => guarded(watchChange));
  }

  /* The last song's slide can stay for a while after the new one is in its place. */
  function clearLeft(until) {
    if (holding || !mounted || (!hasRecord() && !words.shown)) return;
    clearCards(mounted.img.offsetWidth, mounted.root);
    if (performance.now() < until) return void requestAnimationFrame(() => guarded(() => clearLeft(until)));
    for (const img of left) if (!img.isConnected || img === mounted.img) left.delete(img);
  }

  function sync() {
    if (!vinylOn || holding) return;
    const { found, meant } = coverNow();
    const same = found && mounted && found.img === mounted.img && overlay.parentElement === mounted.host && mounted.img.parentElement === mounted.host;
    if (mounted && !same && (!meant || meant.root === mounted.root) && (meant || !otherView())) {
      holdStill(400);
      if (holding) return;
    }
    if (!same) {
      unmount(found);
      if (found) mount(found);
    } else placeSoon();
    applyTint();
  }

  const problems = [];
  let queued = false;
  const guarded = (run) => {
    try {
      run();
    } catch (e) {
      if (!problems.length) Spicetify.showNotification?.(`Spinyl problem: ${e.message}`, true);
      if (problems.length < 5) problems.push(`cover: ${e.stack?.split("\n").slice(0, 3).join(" ") || e}`);
    }
  };
  const queueSync = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      guarded(sync);
    });
  };
  // The library, the page and the player bar change all the time and never hold the big cover.
  const ELSEWHERE = '#Desktop_LeftSidebar_Id, .Root__nav-bar, #main-view, .Root__main-view, [data-testid="now-playing-bar"], .Root__now-playing-bar';
  let lastElsewhere = 0;
  let elsewhereTimer = 0;
  const concerns = (list) => {
    let other = false;
    const full = RV_SURFACES[0].find();
    for (const { target } of list) {
      if (mounted?.root.contains(target) || full?.contains(target)) return true;
      other ||= !target.closest?.(ELSEWHERE);
    }
    if (!other) return false;
    // Somewhere else: worth a look, but not on every frame
    const wait = lastElsewhere + 250 - performance.now();
    if (wait <= 0) return (lastElsewhere = performance.now()), true;
    elsewhereTimer ||= setTimeout(() => {
      elsewhereTimer = 0;
      lastElsewhere = performance.now();
      queueSync();
    }, wait);
    return false;
  };
  /* The record has to be on the new cover when Spotify's view transition looks where things are, right after this */
  const startTransition = document.startViewTransition;
  if (startTransition) document.startViewTransition = function (how) {
    const change = typeof how === "function" ? how : how?.update;
    if (!change) return startTransition.call(this, how);
    const both = async () => {
      await change();
      if (/^cinema/.test(document.documentElement.dataset.transition || "") && vinylOn && !holding) guarded(sync);
    };
    return startTransition.call(this, change === how ? both : { ...how, update: both });
  };
  const watcher = new MutationObserver((list) => {
    if (list.some((m) => !overlay.contains(m.target) && !menu?.contains(m.target) && !backdrop.contains(m.target) && !title.contains(m.target) && !setup?.contains(m.target)) && (holding || concerns(list))) {
      const found = holding && coverNow().meant;
      if (holding && (hasRecord() || words.shown)) clearCards(); // at once, so the cover never shows
      if (found && (hasRecord() || words.shown)) veil(found.img);
      queueSync();
    }
  });

  /* ---- background ---- */
  const backdrop = document.createElement("div");
  backdrop.className = "rv-bg";
  let undoTint = null;
  let needsRecord = false;
  let artRead = null;

  /* Everything about as large as the surface that Spotify paints a color or gradient on. */
  function washes(root) {
    // What is in view: a long page has its color only behind that
    const area = { width: root.getBoundingClientRect().width, height: Math.min(root.getBoundingClientRect().height, innerHeight) };
    const found = [];
    for (const el of [root, ...root.querySelectorAll("*")]) {
      if (el.closest(".rv-bg, .rv-overlay") || el.matches("img, video, canvas, svg *, button")) continue;
      const r = el.getBoundingClientRect();
      // Around the cover, or a layer of its own as large as the surface. Cards beside the cover keep their color.
      const share = el.contains(mounted.host) ? 0.5 : el.childElementCount ? 0.9 : 0.6;
      if (r.width < area.width * Math.max(0.7, share) || r.height < area.height * share) continue;
      for (const [part, name] of [["", "data-rv-clear"], ["::before", "data-rv-clear-before"], ["::after", "data-rv-clear-after"]]) {
        const style = getComputedStyle(el, part || null);
        if ((!part || style.content !== "none") && rvPainted(style)) found.push([el, name]);
      }
    }
    return found;
  }

  /* Puts the background behind everything in the surface, and takes away what would cover it. */
  function clearWashes() {
    for (const [el, name] of washes(mounted.root)) if (!el.hasAttribute(name)) el.setAttribute(name, ""), undoTint.marks.push([el, name]);
  }
  // Spotify may paint its color after the song changed, without anything a watcher sees
  setInterval(() => {
    forgetPeek();
    if (!mounted || holding || document.hidden) return;
    if (undoTint) clearWashes();
    if (bare) hushBars(), clearCorner();
    if (!moving && coverAt() !== placedAt) place();
  }, 1500);
  function showTint(on) {
    if (!on) {
      undoTint?.();
      undoTint = null;
      return;
    }
    if (undoTint && backdrop.parentElement === mounted.root) return clearWashes();
    undoTint?.();
    const { root, surface } = mounted;
    const marks = [[root, "data-rv-tint"]];
    root.setAttribute("data-rv-tint", surface);
    const madeRelative = getComputedStyle(root).position === "static";
    if (madeRelative) root.style.position = "relative";
    root.append(backdrop);
    undoTint = () => {
      backdrop.remove();
      if (madeRelative) root.style.position = "";
      for (const [el, name] of marks) el.removeAttribute(name);
    };
    undoTint.marks = marks;
    clearWashes();
  }

  async function applyTint() {
    if (!mounted || (holding && !undoTint)) return;
    if (!tintOn || engine.leavesOut("motion") || engine.leavesOut("back")) return showTint(false);
    // The last colors stay until the new ones are ready
    if (backdrop.lastElementChild && !holding) showTint(true);
    // The same artwork has another address in each view, and the one in full screen can't always be read. So go by the artwork itself.
    const track = rvCurrentTrack();
    const own = holding ? track?.urls[0] : mounted.img.currentSrc || mounted.img.src;
    if (holding && !rvArtId(own)) return;
    const url = rvArtId(own) || own;
    const { source } = engine.getState();
    const key = url + (needsRecord ? ` ${source === "none" ? "" : engine.element.dataset.photo}` : "");
    if (colorsFor !== key) {
      colorsFor = key;
      const cover = await rvLoadFirst([...(track?.urls || []).filter((u) => !rvArtId(own) || rvArtId(u) === url), own]);
      artRead = !!cover;
      if (colorsFor !== key) return cover && giveBack(cover); // the song changed meanwhile
      if (!cover) setTimeout(() => colorsFor === key && ((colorsFor = ""), queueSync()), 4000); // try again
      const made = cover && rvPaintBackground(cover, source === "none" || engine.getState().late ? null : engine.element);
      if (cover) giveBack(cover);
      // Only a cover with too little color has to be painted again when the record changes.
      if (needsRecord !== !!made?.usesRecord) {
        needsRecord = !needsRecord;
        colorsFor = "";
        if (needsRecord) return applyTint();
        colorsFor = url;
      }
      if (made) {
        const second = made.canvas.cloneNode();
        const ctx = second.getContext("2d");
        ctx.setTransform(-1, 0, 0, 1, second.width, 0);
        ctx.drawImage(made.canvas, 0, 0);
        // Plain pictures, as a drawing area is handed to the graphics side again and again
        const now = colorsFor;
        const pictures = await Promise.all([made.canvas, second].map(rvAsPicture));
        giveBack(made.canvas, second);
        if (colorsFor !== now) return;
        const old = [...backdrop.children];
        const layer = document.createElement("div");
        if (old.length) layer.className = "rv-new", setTimeout(() => (layer.className = ""), 1300);
        layer.append(...pictures);
        backdrop.append(layer);
        document.documentElement.style.setProperty("--rv-head", made.average);
        setTimeout(() => old.forEach((el) => el.remove()), 1300);
      } else backdrop.replaceChildren(); // Unreadable artwork: keep Spotify's own background
    }
    if (mounted && !holding) showTint(tintOn && !!backdrop.lastElementChild);
  }

  /* ---- menu ---- */
  function closeMenu(returnFocus) {
    if (!menu) return;
    menu.remove();
    menu = null;
    more.setAttribute("aria-expanded", "false");
    document.removeEventListener("pointerdown", onOutside, true);
    if (returnFocus) more.focus();
  }
  function onOutside(e) {
    if (!menu.contains(e.target) && !more.contains(e.target)) closeMenu();
  }

  function openMenu(anchor, startAtToken) {
    closeMenu();
    const state = engine.getState();
    menu = document.createElement("div");
    menu.className = "rv-menu";
    menu.setAttribute("role", "menu");
    menu.setAttribute("aria-label", "Spinyl");
    const item = (label, run, { checked, disabled, keepOpen, value } = {}) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.disabled = !!disabled;
      b.setAttribute("role", checked === undefined ? "menuitem" : "menuitemcheckbox");
      const mark = (on) => {
        b.setAttribute("aria-checked", String(on));
        b.querySelector("svg")?.remove();
        if (on) b.insertAdjacentHTML("beforeend", '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2.5 8.5l3.5 3.5 7.5-8"/></svg>');
      };
      if (checked !== undefined) mark(checked);
      const shown = value && b.appendChild(document.createElement("span"));
      if (shown) shown.textContent = value();
      b.addEventListener("click", () => {
        if (checked !== undefined) mark((checked = !checked));
        run(checked);
        if (shown) shown.textContent = value();
        else if (checked === undefined && !keepOpen) closeMenu(true);
      });
      menu.append(b);
    };
    const line = () => menu.append(document.createElement("hr"));
    item("Show the vinyl", (on) => {
      switchVinyl(on);
      openMenu(null, false);
    }, { checked: vinylOn });
    line();
    const hint = !vinylOn ? "" : !mounted ? "Open the Now Playing panel or full screen to see the record." : state.note;
    if (hint) {
      const p = document.createElement("p");
      p.textContent = hint;
      menu.append(p);
      line();
    }

    if (vinylOn) {
    item("Use my own photo", () => filePicker.click());
    item("Find a photo", () => {
      // Opens in the browser. Nothing is taken from it: the person copies a picture and pastes it here.
      const a = document.createElement("a");
      Object.assign(a, { href: engine.getState().find, target: "_blank", rel: "noopener" });
      document.body.append(a);
      a.click();
      a.remove();
      Spicetify.showNotification?.("Copy a picture that shows the whole record, then come back and press Ctrl+V.");
    }, { disabled: !state.find });
    if (state.source === "own") item("Remove my photo", () => engine.removeOwnPhoto());
    if (state.source === "made" && state.real) item(state.black ? "Show the real black record" : "Show the real record", () => engine.showReal());
    if (["discogs", "archive"].includes(state.source)) item("Show a made-up record", () => engine.showDesign());
    if (state.source === "made") item("Change the design", showDesigns, { keepOpen: true });
    if (state.canTryAnother || state.searching) item("Try another photo", showRecords, { keepOpen: true });
    line();
    item("Save records for downloads", (on) => engine.setSavesDownloads(on), { checked: !!state.savesDownloads });
    item("Vinyl crackle", (on) => engine.setCrackle(on), { checked: !!state.crackle });
    item("Tonearm", () => {
      armLook = ARM_LOOKS[(ARM_LOOKS.indexOf(armLook) + 1) % ARM_LOOKS.length];
      store.set("arm", armLook);
      setFinish();
      place(true);
    }, { value: () => armLook[0].toUpperCase() + armLook.slice(1) });
    item("Volume knob", (on) => {
      knobOn = on;
      store.set("knob", on ? "on" : "off");
      knob.refresh();
    }, { checked: knobOn });
    item("Album color background", (on) => {
      tintOn = on;
      store.set(TINT_KEY, on ? "on" : "off");
      sync();
    }, { checked: tintOn });
    item("Lyrics layout", () => {
      lyricsLook = lyricsLook === "edge" ? "whole" : "edge";
      store.set("lyrics-look", lyricsLook);
      applyClean();
      place(true);
    }, { value: () => (lyricsLook === "edge" ? "Big vinyl" : "Whole vinyl") });
    line();
    }
    item("Discogs token", showToken, { keepOpen: true });
    item("Copy problem report", () => {
      navigator.clipboard.writeText(report()).then(
        () => Spicetify.showNotification?.("Copied. Paste it into the chat."),
        () => Spicetify.showNotification?.("Couldn't copy the report.", true),
      );
    });
    if (vinylOn && state.hasToken) {
      // The normal search for many albums at once, to see which records are missing and why
      const check = engine.getCheck();
      const copied = (what) => [
        () => Spicetify.showNotification?.("Copied. Paste it into the chat."),
        () => Spicetify.showNotification?.(`Couldn't copy the ${what}.`, true),
      ];
      if (check?.ready) {
        item("Copy album check", () => navigator.clipboard.writeText(engine.getCheckText()).then(...copied("album check")));
        item("Copy its photos", () => navigator.clipboard.write([new ClipboardItem({ "image/png": engine.getCheckSheet() })]).then(...copied("photos")));
      }
      item(check?.ready ? "Check again" : "Check my albums", () => engine.checkAlbums(), { disabled: check && !check.ready, value: check && !check.ready ? () => `${check.done} / ${check.of}` : undefined });
    }

    const layer = document.fullscreenElement || document.body;
    layer.append(menu);
    const box = anchor?.getBoundingClientRect() || { left: innerWidth - 272, bottom: 64, top: 64 };
    const position = () => {
      menu.style.left = `${Math.max(8, Math.min(box.left, innerWidth - menu.offsetWidth - 8))}px`;
      menu.style.top = `${Math.max(8, Math.min(box.bottom + 4, innerHeight - menu.offsetHeight - 8))}px`;
    };
    position();
    more.setAttribute("aria-expanded", "true");
    menu.querySelector("button").focus({ preventScroll: true });
    document.addEventListener("pointerdown", onOutside, true);
    menu.addEventListener("keydown", (e) => {
      // Spotify has shortcuts on the space bar, arrows and letters.
      e.stopPropagation();
      if (e.key === "Escape") return e.preventDefault(), closeMenu(true);
      if (e.key === "Tab" && !menu.querySelector("form")) return e.preventDefault(), closeMenu(true);
      const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (!step || e.target.tagName === "INPUT") return;
      e.preventDefault();
      const all = [...menu.querySelectorAll("button:not(:disabled)")];
      all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus();
    });
    if (startAtToken) showToken();

    // All the real records of the album that were found. More can still come in while this is open.
    function showRecords() {
      const panel = document.createElement("div");
      const grid = document.createElement("div");
      const wait = document.createElement("p");
      panel.className = "rv-designs rv-records";
      grid.className = "rv-styles";
      wait.textContent = "Looking for more records…";
      wait.setAttribute("role", "status");
      panel.append(grid, wait);
      menu.replaceChildren(panel);
      const mine = menu;
      const tiles = new Map(); // record -> its button
      const fill = () => {
        const { records, now, searching } = engine.getRecords();
        for (const [key, b] of tiles) if (!records.some((r) => r.key === key)) b.remove(), tiles.delete(key);
        for (const r of records) {
          if (tiles.has(r.key)) continue;
          const b = document.createElement("button");
          b.type = "button";
          b.setAttribute("role", "menuitemradio");
          const img = new Image();
          img.decoding = "async";
          img.alt = "";
          img.src = r.url;
          b.title = r.name;
          b.append(img, r.name);
          b.addEventListener("click", () => {
            engine.showRecord(r.key);
            fill();
          });
          tiles.set(r.key, b);
          grid.append(b);
        }
        for (const [key, b] of tiles) b.setAttribute("aria-checked", String(key === now));
        wait.textContent = searching ? "Looking for more records…" : records.length > 1 ? "" : "No other record was found.";
        wait.hidden = !wait.textContent;
        position();
      };
      fill();
      (tiles.get(engine.getRecords().now) || grid.firstChild)?.focus({ preventScroll: true });
      const timer = setInterval(() => (menu === mine && panel.isConnected ? fill() : clearInterval(timer)), 400);
    }

    // The styles for a makeshift record as small records, and the cover's colors for its vinyl
    function showDesigns() {
      const designs = engine.getDesigns();
      if (!designs) return;
      let [style, color] = designs.now.split(":");
      const panel = document.createElement("div");
      const styles = document.createElement("div");
      const colors = document.createElement("div");
      panel.className = "rv-designs";
      styles.className = "rv-styles";
      colors.className = "rv-colors";
      const choice = (parent, label, run) => {
        const b = document.createElement("button");
        b.type = "button";
        b.title = label;
        b.setAttribute("role", "menuitemradio");
        b.setAttribute("aria-label", label);
        b.addEventListener("click", run);
        parent.append(b);
        return b;
      };
      const name = (s) => s[0].toUpperCase() + s.slice(1);
      const buttons = designs.styles.map((s) => {
        const b = choice(styles, name(s), () => pick(s, color));
        b.append(new Image(), name(s));
        b.firstChild.alt = "";
        return b;
      });
      const dots = designs.colors.map((rgb, n) => {
        const b = choice(colors, `Color ${n + 1} of the cover`, () => pick(style, String(n)));
        b.style.background = `rgb(${rgb.map(Math.round)})`;
        return b;
      });
      let drawn = 0;
      const draw = () => {
        const mine = ++drawn;
        designs.styles.forEach((s, n) => designs.small(`${s}:${color}`).then((url) => { if (mine === drawn) buttons[n].firstChild.src = url; }, () => {}));
      };
      const mark = () => {
        buttons.forEach((b, n) => b.setAttribute("aria-checked", String(designs.styles[n] === style)));
        dots.forEach((b, n) => b.setAttribute("aria-checked", String(String(n) === color)));
      };
      const pick = (s, c) => {
        const other = c !== color;
        [style, color] = [s, c];
        engine.setDesign(`${style}:${color}`);
        mark();
        if (other) draw();
      };
      if (dots.length > 1) panel.append(styles, colors);
      else panel.append(styles);
      menu.replaceChildren(panel);
      mark();
      draw();
      position();
      buttons[designs.styles.indexOf(style)]?.focus({ preventScroll: true });
    }

    function showToken() {
      menu.setAttribute("role", "dialog");
      const form = document.createElement("form");
      form.innerHTML =
        '<label for="rv-token">Discogs token</label>' +
        '<p>Paste a free token from <a href="https://www.discogs.com/settings/developers" target="_blank" rel="noopener noreferrer">your Discogs developer settings</a>. It stays on this computer.</p>' +
        '<input id="rv-token" type="password" autocomplete="off" spellcheck="false"><button type="submit">Save token</button>' +
        "<p>This application uses Discogs' API but is not affiliated with, sponsored or endorsed by Discogs. 'Discogs' is a trademark of Zink Media, LLC.</p>";
      const input = form.querySelector("input");
      if (state.hasToken) input.placeholder = "Token saved";
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const token = input.value.trim();
        if (token) engine.setToken(token);
        closeMenu(true);
      });
      menu.replaceChildren(form);
      position();
      input.focus();
    }
  }

  /* ---- ways to the options that need nothing from Spotify's UI ---- */
  document.addEventListener("keydown", (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.code !== "KeyV") return;
    e.preventDefault();
    e.stopPropagation();
    menu ? closeMenu() : openMenu(null);
  }, true);

  let setup = null;
  function showSetup() {
    const wanted = vinylOn && !engine.getState().hasToken && store.get("setup") !== "later";
    if (!wanted || setup) {
      if (!wanted) setup?.remove(), (setup = null);
      return;
    }
    setup = document.createElement("div");
    setup.className = "rv-menu rv-setup";
    setup.setAttribute("role", "dialog");
    setup.setAttribute("aria-label", "Set up Spinyl");
    setup.innerHTML =
      "<p><b>Spinyl is on</b><br>Add a free Discogs token so it can find photos of your albums' records. Press Alt+V to open the options at any time.</p>" +
      '<div><button type="button">Add token</button><button type="button">Not now</button></div>';
    const [add, later] = setup.querySelectorAll("button");
    add.addEventListener("click", () => openMenu(null, true));
    later.addEventListener("click", () => {
      store.set("setup", "later");
      showSetup();
    });
    document.body.append(setup);
  }

  /* What the add-on sees of Spotify's page, for finding out why a cover isn't recognised. No token, no account data. */
  let songs = 0;
  Spicetify.Player.addEventListener("songchange", () => songs++);
  function report() {
    const track = rvCurrentTrack();
    const path = (el) => {
      const steps = [];
      for (; el && el !== document.body; el = el.parentElement) {
        const id = el.id ? `#${el.id}` : "";
        const test = el.dataset.testid ? `[${el.dataset.testid}]` : "";
        const off = ["inert", "hidden", "aria-hidden"].filter((n) => el.hasAttribute(n)).map((n) => `!${n}`).join("");
        steps.push(`${el.tagName.toLowerCase()}${id}${test}${off}.${[...el.classList].slice(0, 2).join(".")}`);
      }
      return steps.slice(0, 14).join(" < ");
    };
    const big = [...document.querySelectorAll("img, video, canvas, [style*='background-image']")].filter((el) => !el.closest(".rv-overlay, .rv-bg") && el.offsetWidth >= 100);
    return [
      `Spinyl ${engine.getVersion()} report, window ${innerWidth}x${innerHeight}, open for ${Math.round(performance.now() / 60000)} min, ${songs} song changes, vinyl ${vinylOn ? "on" : "off"}`,
      navigator.userAgent,
      `mounted: ${mounted ? mounted.surface : "no"}, record: ${engine.getState().source}, token saved: ${engine.getState().hasToken}, background: ${tintOn}/${!!undoTint}, cover colors read: ${artRead}`,
      `problems: ${problems.join("; ") || "none"}`,
      `note: ${engine.getState().note}`,
      `track: ${track ? [...track.artIds].join(", ") || "no artwork ids" : "none"}`,
      `surfaces: ${RV_SURFACES.map((s) => `${s.name}=${!!s.find()}`).join(", ")}`,
      `last search: ${engine.getSearch()}`,
      `last search, seconds: ${engine.getTimes()}`,
      `background: ${backdrop.isConnected ? `on, ${backdrop.children.length} layer(s)` : "off"}; still painted: ${mounted ? washes(mounted.root).map(([el, n]) => `${path(el).split(" < ")[0]} ${n}`).join(", ") || "nothing" : "-"}`,
      `lyrics: ${lyricsOn ? "on" : "off"}, ${words.lines ? `${words.lines.length} lines${words.synced ? "" : ", not timed"}` : "-"}, problem: ${engine.getLyricsProblem()}`,
      `volume: ${Spicetify.Player.getVolume?.()}, knob ${knobOn ? "on" : "off"}`,
      `saved records: ${engine.getSaved()}`,
      `memory: ${engine.getMemory()}`,
      `albums looked up:\n  ${engine.getHistory()}`,
      ...big.filter((el) => el === mounted?.img || !el.closest("#Desktop_LeftSidebar_Id, .YourLibraryX, .Root__nav-bar, #main-view, .Root__main-view")).slice(0, 5).map((el) => {
        const r = el.getBoundingClientRect();
        return `- ${el.tagName.toLowerCase()} ${Math.round(r.width)}x${Math.round(r.height)} at ${Math.round(r.left)},${Math.round(r.top)} art ${rvArtId(el.currentSrc || el.src) || "none"}\n  ${path(el)}`;
      }),
    ].join("\n");
  }

  /* ---- playback ---- */
  /* Around a song change, a jump or a pause Spotify says things for a moment that don't last: paused while it loads, or the
   * new song with the old song's time. The arm believes a jump or a pause only once it has lasted. */
  const LASTS = 200;
  let sure = { progress: null, playing: false };
  let doubt = null;
  let doubtTimer = 0;
  let changedAt = -1e9;
  const differs = (a, b) => a.playing !== b.playing || (a.playing && Math.abs((a.progress ?? -1) - (b.progress ?? -1)) > 0.02);
  function believe(next, duration) {
    const now = performance.now();
    const wait = (ms) => {
      clearTimeout(doubtTimer);
      doubtTimer = setTimeout(tick, ms + 5);
      return sure;
    };
    if (!differs(sure, next)) return (doubt = null), (sure = next);
    const since = now - changedAt;
    if (since < 1500 && next.playing && next.progress * duration > since + 3000) return (doubt = null), wait(1500 - since);
    if (!doubt || differs(doubt, next)) doubt = { ...next, at: now };
    if (now - doubt.at < LASTS) return wait(LASTS - (now - doubt.at));
    doubt = null;
    return (sure = next);
  }
  function tick() {
    if (!vinylOn) return;
    noteBox();
    const player = Spicetify.Player;
    const duration = player.getDuration();
    let playing = player.isPlaying();
    let progress = player.data?.item && duration ? player.getProgress() / duration : null;
    backdrop.classList.toggle("rv-playing", playing);
    if (scrub?.on) [progress, playing] = [scrubTo() / scrub.duration, true]; // the needle stays down
    else if (held) {
      const arrived = held.progress === null ? !playing : playing && Math.abs(progress - held.progress) < 0.02;
      if (arrived || performance.now() > held.until) held = null;
      else [progress, playing] = [held.progress, held.progress !== null];
    }
    if (scrub?.on || held) [sure, doubt] = [{ progress, playing }, null];
    else ({ progress, playing } = believe({ progress, playing }, duration));
    if (waiting() || performance.now() < armFrom) tonearm.update(null, false); // no record under it
    else tonearm.update(progress, playing, !!scrub?.on);
  }
  /* Spotify brings its new cover in late. The name, the copy of the cover and the background don't wait for that. Beside its cover
   * the record always goes back into the sleeve before the covers change, and the next one comes out as soon as it is ready. On
   * its own it fades into the next one, or into the new cover if that takes longer than this: */
  const PATIENCE = 400;
  const SLIDE = 380; // until the record is in its sleeve, but for the last bit
  let turn = null; // while the last record goes in and the cover changes: { over, done }
  let songTimer = 0;
  let coming = null; // the new cover, until it has loaded
  let swapTimer = 0;
  let loneTimer = 0;
  let waitFrom = 0;
  let armFrom = 0;
  // Moving the record over to the new cover would cut a movement short
  const holdLonger = () => {
    if (holding) holding.from = Math.max(holding.from, performance.now() + 650), (holding.until = Math.max(holding.until, holding.from + 500));
  };
  function setWait(on) {
    clearTimeout(loneTimer);
    if (on && !turn && !overlay.classList.contains("rv-lone")) loneTimer = setTimeout(() => { // not if the next record is only a moment late
      overlay.classList.add("rv-lone");
      holdLonger();
    }, 220);
    if (on === waiting()) return;
    overlay.offsetWidth; // start from what is shown now
    if (!overlay.classList.contains("rv-swap")) {
      sleeve.style.transition = "none"; // out of sight it takes the shape it starts from
      overlay.classList.add("rv-swap");
      sleeve.offsetWidth;
      sleeve.style.transition = "";
    }
    overlay.classList.toggle("rv-wait", on);
    if (!on) overlay.classList.remove("rv-lone");
    credit.style.visibility = on || unplaced ? "hidden" : "";
    const now = performance.now();
    if (on) waitFrom = now;
    else armFrom = now + 350, setTimeout(() => guarded(tick), 360); // the needle comes down once the record is out
    holdLonger();
    clearTimeout(swapTimer);
    swapTimer = setTimeout(() => overlay.classList.remove("rv-swap"), 650);
  }
  const drop = (el, ms) => setTimeout(() => (el.remove(), el.tagName === "CANVAS" && giveBack(el)), ms);
  function changeCover() {
    if (!holding) return; // then they go by Spotify's cover
    if (bare) nameSong(true);
    const art = rvCurrentTrack()?.urls[0];
    if (art && rvArtId(art) && rvArtId(art) !== rvArtId(sleeve.src)) {
      if (getComputedStyle(sleeve).opacity > 0.5) {
        const last = sleeve.cloneNode();
        last.classList.add("rv-last");
        sleeve.after(last);
        drop(last, 350);
      }
      sleeve.src = art;
    }
    applyTint();
  }
  function showSong(now) {
    const { late } = engine.getState();
    if (turn || (late && !now)) return; // the timer comes to it
    clearTimeout(songTimer);
    changeCover();
    setWait(late);
  }
  function awaitSong() {
    const art = rvCurrentTrack()?.urls[0];
    const cover = (coming = art && rvArtId(art) !== rvArtId(sleeve.src) ? new Image() : null);
    if (cover) {
      cover.onload = cover.onerror = () => coming === cover && (coming = null);
      cover.src = art; // so that it is there at once
    }
    clearTimeout(songTimer);
    turn?.done();
    turn = null;
    const began = performance.now();
    const { late } = engine.getState();
    const loaded = () => !coming || performance.now() - began > 1500;
    if (holding && overlay.classList.contains("rv-both") && (late || waiting())) {
      const mine = (turn = {});
      mine.over = new Promise((done) => (mine.done = done));
      setWait(true);
      const next = () => {
        if (performance.now() < waitFrom + SLIDE || !loaded()) return void (songTimer = setTimeout(next, 16));
        guarded(changeCover);
        songTimer = setTimeout(() => {
          turn = null;
          mine.done();
          guarded(() => setWait(engine.getState().late));
        }, 200);
      };
      next();
    } else {
      const look = () => {
        if (loaded()) guarded(() => showSong(true));
        else songTimer = setTimeout(look, 50);
      };
      songTimer = setTimeout(look, late ? PATIENCE : 0);
    }
    if (holding) applyTint();
  }
  /* Call before the engine puts another album's record on. Resolves when the last one is out of sight, or fading. */
  async function putAway() {
    while (turn) await turn.over;
    if (!mounted || waiting() || !hasRecord()) return;
    const disc = engine.element;
    const last = document.createElement("canvas");
    last.width = last.height = disc.width;
    last.getContext("2d").drawImage(disc, 0, 0);
    last.className = "rv-disc rv-last";
    last.style.transform = getComputedStyle(disc).transform;
    disc.after(last);
    drop(last, 400);
  }
  /* Call after the engine shows a different photo. */
  function refresh() {
    showSong();
    const { onDisc, discogsUrl } = engine.getState();
    const discogs = onDisc === "discogs";
    overlay.classList.toggle("rv-empty", onDisc === "none");
    dress(onDisc !== "none" || words.shown);
    credit.hidden = !discogs;
    if (discogs && holding && credit.style.display === "none") unplaced = true, (credit.style.visibility = "hidden");
    credit.style.display = discogs ? "" : "none";
    credit.href = discogsUrl || "https://www.discogs.com/";
    place();
    applyClean();
    if (!holding) applyTint();
    showSetup();
  }

  Spicetify.Player.addEventListener("songchange", () => { if (scrub?.on) endScrub(false); held = null; changedAt = performance.now(); if (words.shown) readLyrics(); holdStill(1500, 300); if (holding) holding.long = changedAt + 8000; awaitSong(); tick(); queueSync(); });
  Spicetify.Player.addEventListener("onplaypause", tick);
  Spicetify.Player.addEventListener("onprogress", tick);
  const watch = () => watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "aria-hidden", "inert"] });
  if (vinylOn) watch();
  /* Off: Spotify exactly as it is without the add-on. Only Alt+V and the menu are left. */
  function switchVinyl(on) {
    vinylOn = on;
    store.set("vinyl", on ? "on" : "off");
    if (on) watch();
    else {
      watcher.disconnect();
      if (scrub) endScrub(false);
      held = null;
      unmount();
      backdrop.replaceChildren();
      colorsFor = "";
    }
    engine.onSwitch(on);
    refresh();
    queueSync();
  }
  // Reaches the options (the token above all) when no cover is on screen.
  let tries = 0;
  (function addToProfileMenu() {
    try {
      new Spicetify.Menu.Item("Spinyl options", false, () => setTimeout(() => openMenu(null))).register();
    } catch (e) {
      // Spicetify may still be starting
      if (++tries < 30) setTimeout(addToProfileMenu, 1000);
      else problems.push(`profile menu: ${e.message}`);
    }
  })();
  refresh();
  tick();
  queueSync();
  return { refresh, putAway, tonearm, report, isShown: () => !!mounted, isOn: () => vinylOn };
}
