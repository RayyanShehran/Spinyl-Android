/* The clock fonts that come with the app, besides Bevan. Each file in fonts/ has only the digits and the colon. */
const PH_FACES = ["google-sans-flex", "roboto", "inter", "jost", "nunito", "fredoka", "comfortaa", "roboto-slab", "dm-serif-display", "abril-fatface", "oswald", "bebas-neue", "big-shoulders", "orbitron", "space-mono"];

/* ---- the clock in a screenshot of a lock screen ----
 * Android doesn't tell an app what the phone's own clock looks like, but a picture of it does. Everything here is done on the phone. */
const PH_SHOT = 540; // the width the picture is made, in pixels
const PH_CELLS = [36, 48]; // a digit's shape is compared as a grid of this many cells
const PH_ALIKE = 0.4; // two sets of digits that differ more than this are not the same clock

/* The shape of a part of a picture: how much of each cell is ink. `ink(x, y)` tells whether a pixel is. */
function phShape(ink, x0, y0, wide, high) {
  const [w, h] = PH_CELLS, cells = new Float32Array(w * h);
  let sum = 0;
  for (let i = 0; i < h; i++) for (let k = 0; k < w; k++) {
    let n = 0;
    for (let a = 0; a < 9; a++) if (ink(x0 + Math.floor(((k + ((a % 3) + 0.5) / 3) / w) * wide), y0 + Math.floor(((i + (Math.floor(a / 3) + 0.5) / 3) / h) * high))) n++;
    sum += cells[i * w + k] = n / 9;
  }
  return { cells, mean: sum / cells.length, ratio: wide / high };
}
/* How different two shapes are, with their proportions */
function phUnlike(a, b) {
  let sum = 0;
  for (let i = 0; i < a.cells.length; i++) sum += Math.abs(a.cells[i] - b.cells[i]);
  return (0.5 * sum) / a.cells.length / Math.max(0.12, (a.mean + b.mean) / 2) + 0.5 * Math.abs(Math.log(a.ratio / b.ratio));
}
/* The shapes of a font's ten digits */
function phShapes(font) {
  const size = 200, pen = Object.assign(document.createElement("canvas"), { width: size, height: size }).getContext("2d", { willReadFrequently: true });
  pen.font = `120px "${font}"`;
  return [..."0123456789"].map((c) => {
    pen.clearRect(0, 0, size, size);
    pen.fillText(c, 40, 150);
    const { data } = pen.getImageData(0, 0, size, size), ink = (x, y) => data[(y * size + x) * 4 + 3] > 127;
    let [l, t, r, b] = [size, size, 0, 0];
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (ink(x, y)) (l = Math.min(l, x)), (r = Math.max(r, x + 1)), (t = Math.min(t, y)), (b = Math.max(b, y + 1));
    return r ? phShape(ink, l, t, r - l, b - t) : null;
  });
}
/* The connected parts of what is lighter or darker than a limit, as boxes: { id, l, t, r, b }. `of` has the part of every pixel. */
function phParts(gray, W, H, limit, light, of) {
  const above = [0], boxes = [null]; // above: a part that has turned out to belong to another one
  const root = (i) => { while (above[i] !== i) i = above[i] = above[above[i]]; return i; };
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) {
    if (light ? gray[i] <= limit : gray[i] >= limit) { of[i] = 0; continue; }
    const up = y ? of[i - W] : 0, left = x ? of[i - 1] : 0;
    let part = left || up;
    if (!part) (part = above.length), above.push(part), boxes.push({ l: x, t: y, r: x + 1, b: y + 1 });
    else if (left && up) { const [a, b] = [root(left), root(up)]; if (a !== b) above[Math.max(a, b)] = Math.min(a, b); part = Math.min(a, b); }
    of[i] = part;
    const box = boxes[part];
    if (x < box.l) box.l = x;
    if (x >= box.r) box.r = x + 1;
    box.b = y + 1;
  }
  const found = new Map();
  for (let i = 1; i < above.length; i++) {
    const id = root(i), box = boxes[i], all = found.get(id);
    if (!all) found.set(id, { ...box, id });
    else (all.l = Math.min(all.l, box.l)), (all.t = Math.min(all.t, box.t)), (all.r = Math.max(all.r, box.r)), (all.b = Math.max(all.b, box.b));
  }
  return { parts: [...found.values()], root };
}
/* Parts that could be a time: three or four of the same height in one row, or two over two */
function phTimes(parts, W, H) {
  const like = parts.filter((p) => { const h = p.b - p.t, w = p.r - p.l; return h > 0.035 * H && h < 0.2 * H && w > 0.1 * h && w < 1.35 * h; });
  const out = [], rowOf = (a, h) => like.filter((p) => Math.abs(p.b - p.t - h) < 0.09 * h && Math.abs(p.b - a.b) < 0.09 * h).sort((p, q) => p.l - q.l);
  for (const a of like) {
    const h = a.b - a.t, row = rowOf(a, h);
    if (row[0] !== a) continue;
    if (row.length === 3 || row.length === 4) out.push({ digits: row, one: true });
    if (row.length === 2) for (const b of like) {
      if (b.t <= a.b - 0.1 * h || b.t >= a.b + 0.9 * h) continue;
      const under = rowOf(b, h);
      if (under.length === 2 && under[0] === b && Math.abs(under[0].l + under[1].r - row[0].l - row[1].r) < 0.12 * W) out.push({ digits: [...row, ...under], one: false });
    }
  }
  return out.filter(({ digits }) => Math.abs(Math.min(...digits.map((d) => d.l)) + Math.max(...digits.map((d) => d.r)) - W) < 0.5 * W);
}
/* Looks for the clock in a picture. `fonts`: [{ id, font }]. Resolves to { one, height, ids }: the height of a digit as a share of the
 * picture's width, and the ids of the fonts, the closest first. null if there is none. */
async function phFindClock(picture, fonts) {
  const W = PH_SHOT, whole = Math.round((picture.height * W) / picture.width), top = Math.round(0.05 * whole), H = Math.round(0.45 * whole);
  if (whole < 1.4 * W) return null; // not a phone's screen
  const pen = Object.assign(document.createElement("canvas"), { width: W, height: H }).getContext("2d", { willReadFrequently: true });
  pen.imageSmoothingQuality = "high";
  pen.drawImage(picture, 0, -top, W, whole);
  const { data } = pen.getImageData(0, 0, W, H), gray = new Uint8Array(W * H), of = new Int32Array(W * H);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.299 * data[4 * i] + 0.587 * data[4 * i + 1] + 0.114 * data[4 * i + 2];
  const shapes = fonts.map(({ id, font }) => ({ id, digits: phShapes(font) })).filter(({ digits }) => digits.every(Boolean));
  let best = null;
  for (let limit = 35; limit < 250; limit += 12) {
    await new Promise((then) => setTimeout(then)); // the screen goes on meanwhile
    for (const light of [true, false]) {
      const { parts, root } = phParts(gray, W, H, limit, light, of);
      for (const { digits, one } of phTimes(parts, W, whole)) {
        const seen = digits.map((d) => phShape((x, y) => of[y * W + x] && root(of[y * W + x]) === d.id, d.l, d.t, d.r - d.l, d.b - d.t));
        const most = digits.length === 4 ? [2, 9, 5, 9] : [9, 5, 9]; // no hour starts with a 3, and no minute with a 6
        const all = shapes.map((s) => ({ id: s.id, off: seen.reduce((sum, d, i) => sum + Math.min(...s.digits.slice(0, most[i] + 1).map((n) => phUnlike(d, n))), 0) / seen.length })).sort((a, b) => a.off - b.off);
        if (!best || all[0].off < best.off) best = { off: all[0].off, one, height: digits.map((d) => d.b - d.t).sort((a, b) => a - b)[1] / W, ids: all.map((s) => s.id) };
      }
    }
  }
  return best && best.off < PH_ALIKE ? best : null;
}

