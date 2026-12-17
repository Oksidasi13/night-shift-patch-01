// Night Shift Operator — retro-futuristic mission patch.
// Node stdlib only: hand-rolled rasterizer (2x supersampled) + PNG encoder.
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const W = 1024, SS = 2, SW = W * SS;
type RGB = [number, number, number];
const buf = new Uint8Array(SW * SW * 3);

const INK: RGB = [10, 16, 32];
const NAVY: RGB = [18, 34, 68];
const SKY: RGB = [23, 54, 94];
const GLOW: RGB = [27, 90, 107];
const CREAM: RGB = [244, 233, 208];
const ORANGE: RGB = [255, 122, 47];
const RED: RGB = [233, 79, 55];
const MUSTARD: RGB = [255, 200, 87];
const TEAL: RGB = [21, 145, 123];
const CYAN: RGB = [94, 234, 212];

let clip: { x: number; y: number; r: number } | null = null;

function setPx(sx: number, sy: number, c: RGB) {
  if (sx < 0 || sy < 0 || sx >= SW || sy >= SW) return;
  if (clip) {
    const dx = sx / SS - clip.x, dy = sy / SS - clip.y;
    if (dx * dx + dy * dy > clip.r * clip.r) return;
  }
  const i = (sy * SW + sx) * 3;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
}

// Scan a design-space bounding box, paint where pred(x, y) holds.
function paint(x0: number, y0: number, x1: number, y1: number, c: RGB,
               pred: (x: number, y: number) => boolean) {
  const sx0 = Math.max(0, Math.floor(x0 * SS)), sx1 = Math.min(SW - 1, Math.ceil(x1 * SS));
  const sy0 = Math.max(0, Math.floor(y0 * SS)), sy1 = Math.min(SW - 1, Math.ceil(y1 * SS));
  for (let sy = sy0; sy <= sy1; sy++) {
    const y = (sy + 0.5) / SS;
    for (let sx = sx0; sx <= sx1; sx++) {
      if (pred((sx + 0.5) / SS, y)) setPx(sx, sy, c);
    }
  }
}

const circle = (cx: number, cy: number, r: number, c: RGB) =>
  paint(cx - r, cy - r, cx + r, cy + r, c, (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r);

const ring = (cx: number, cy: number, r: number, w: number, c: RGB) =>
  paint(cx - r - w, cy - r - w, cx + r + w, cy + r + w, c, (x, y) => {
    const d = Math.hypot(x - cx, y - cy);
    return Math.abs(d - r) <= w / 2;
  });

const rect = (x0: number, y0: number, x1: number, y1: number, c: RGB) =>
  paint(x0, y0, x1, y1, c, () => true);

function rrect(x0: number, y0: number, x1: number, y1: number, r: number, c: RGB) {
  paint(x0, y0, x1, y1, c, (x, y) => {
    const qx = Math.max(x0 + r - x, x - (x1 - r), 0);
    const qy = Math.max(y0 + r - y, y - (y1 - r), 0);
    return qx * qx + qy * qy <= r * r;
  });
}

function capsule(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB) {
  const dx = x1 - x0, dy = y1 - y0, len2 = dx * dx + dy * dy || 1;
  paint(Math.min(x0, x1) - w, Math.min(y0, y1) - w, Math.max(x0, x1) + w, Math.max(y0, y1) + w, c,
    (x, y) => {
      const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / len2));
      return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) <= w / 2;
    });
}

const polyline = (pts: [number, number][], w: number, c: RGB) => {
  for (let i = 0; i + 1 < pts.length; i++)
    capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c);
};

function polygon(pts: [number, number][], c: RGB) {
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  paint(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), c, (x, y) => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  });
}

// Four-point sparkle star.
function sparkle(cx: number, cy: number, r: number, c: RGB) {
  const k = r * 0.22;
  polygon([[cx, cy - r], [cx + k, cy - k], [cx + r, cy], [cx + k, cy + k],
           [cx, cy + r], [cx - k, cy + k], [cx - r, cy], [cx - k, cy - k]], c);
}

// Five-point star.
function star(cx: number, cy: number, r: number, rot: number, c: RGB) {
  const pts: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const a = rot + (i * Math.PI) / 5, rr = i % 2 === 0 ? r : r * 0.45;
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  polygon(pts, c);
}

// Crescent: disc minus an offset disc.
function crescent(cx: number, cy: number, r: number, dx: number, dy: number, c: RGB) {
  paint(cx - r, cy - r, cx + r, cy + r, c, (x, y) =>
    (x - cx) ** 2 + (y - cy) ** 2 <= r * r &&
    (x - cx - dx) ** 2 + (y - cy - dy) ** 2 > (r * 0.86) ** 2);
}

// Tilted ellipse orbit ring (full, or an arc of parameter t in degrees).
function orbit(cx: number, cy: number, a: number, b: number, tiltDeg: number,
               w: number, c: RGB, t0 = 0, t1 = 360) {
  const tilt = (tiltDeg * Math.PI) / 180, ct = Math.cos(tilt), st = Math.sin(tilt);
  const pts: [number, number][] = [];
  for (let t = t0; t <= t1; t += 3) {
    const th = (t * Math.PI) / 180;
    const ex = a * Math.cos(th), ey = b * Math.sin(th);
    pts.push([cx + ex * ct - ey * st, cy + ex * st + ey * ct]);
  }
  polyline(pts, w, c);
}

// ---- stroke lettering -------------------------------------------------
type Stroke = [number, number][];
function arcPts(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Stroke {
  const pts: Stroke = [];
  const n = Math.max(4, Math.round(Math.abs(a1 - a0) / 15));
  for (let i = 0; i <= n; i++) {
    const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}
const GLYPHS: Record<string, Stroke[]> = {
  N: [[[0, 1], [0, 0], [1, 1], [1, 0]]],
  I: [[[0.5, 0], [0.5, 1]], [[0.15, 0], [0.85, 0]], [[0.15, 1], [0.85, 1]]],
  G: [arcPts(0.5, 0.5, 0.48, 0.5, -48, -312), [[0.52, 0.6], [0.98, 0.6], [0.98, 0.82]]],
  H: [[[0, 0], [0, 1]], [[1, 0], [1, 1]], [[0, 0.5], [1, 0.5]]],
  T: [[[0, 0], [1, 0]], [[0.5, 0], [0.5, 1]]],
  S: [[...arcPts(0.5, 0.26, 0.42, 0.26, -55, -235), ...arcPts(0.5, 0.74, 0.42, 0.26, -125, 125)]],
  F: [[[0.85, 0], [0, 0], [0, 1]], [[0, 0.48], [0.68, 0.48]]],
  O: [arcPts(0.5, 0.5, 0.48, 0.5, 0, 360)],
  P: [[[0, 1], [0, 0], [0.72, 0]], arcPts(0.72, 0.26, 0.28, 0.26, -90, 90), [[0.72, 0.52], [0, 0.52]]],
  E: [[[0.85, 0], [0, 0], [0, 1], [0.85, 1]], [[0, 0.5], [0.65, 0.5]]],
  R: [[[0, 1], [0, 0], [0.72, 0]], arcPts(0.72, 0.26, 0.28, 0.26, -90, 90),
      [[0.72, 0.52], [0, 0.52]], [[0.45, 0.52], [1, 1]]],
  A: [[[0, 1], [0.5, 0], [1, 1]], [[0.22, 0.68], [0.78, 0.68]]],
  "0": [arcPts(0.5, 0.5, 0.42, 0.5, 0, 360)],
  "3": [[...arcPts(0.48, 0.26, 0.4, 0.26, -120, 110), ...arcPts(0.48, 0.74, 0.42, 0.26, -110, 140)]],
  ":": [[[0.5, 0.3], [0.5, 0.32]], [[0.5, 0.68], [0.5, 0.7]]],
  " ": [],
};

function drawGlyph(ch: string, map: (u: number, v: number) => [number, number],
                   charW: number, charH: number, w: number, c: RGB) {
  for (const stroke of GLYPHS[ch] ?? []) {
    const pts = stroke.map(([gx, gy]) => map((gx - 0.5) * charW, (gy - 0.5) * charH));
    if (pts.length === 1) circle(pts[0][0], pts[0][1], w / 2, c);
    else polyline(pts, w, c);
  }
}

// Arc lettering around the patch band. top=true reads over the crown,
// top=false reads upright along the bottom rim.
function arcText(text: string, R: number, charH: number, top: boolean, c: RGB) {
  const charW = charH * 0.74, step = (charW + charH * 0.34) / R;
  const span = step * (text.length - 1);
  [...text].forEach((ch, i) => {
    const theta = top
      ? -Math.PI / 2 - span / 2 + i * step
      : Math.PI / 2 + span / 2 - i * step;
    const er: [number, number] = [Math.cos(theta), Math.sin(theta)];
    const et: [number, number] = [-Math.sin(theta), Math.cos(theta)];
    drawGlyph(ch, (u, v) => top
      ? [512 + er[0] * (R - v) + et[0] * u, 512 + er[1] * (R - v) + et[1] * u]
      : [512 + er[0] * (R + v) - et[0] * u, 512 + er[1] * (R + v) - et[1] * u],
      charW, charH, charH * 0.17, c);
  });
}

function straightText(text: string, cx: number, cy: number, charH: number, c: RGB) {
  const charW = charH * 0.74, adv = charW + charH * 0.3;
  const x0 = cx - ((text.length - 1) * adv) / 2;
  [...text].forEach((ch, i) =>
    drawGlyph(ch, (u, v) => [x0 + i * adv + u, cy + v], charW, charH, charH * 0.18, c));
}

// ---- the patch ---------------------------------------------------------
rect(0, 0, W, W, INK);
// faint halftone dots in the corners
for (let gy = 36; gy < W; gy += 56)
  for (let gx = 36; gx < W; gx += 56)
    if (Math.hypot(gx - 512, gy - 512) > 500) circle(gx, gy, 4, [26, 42, 74]);

circle(512, 512, 478, CREAM);            // patch cloth edge
// embroidered stitch dashes
for (let i = 0; i < 72; i++) {
  const a = (i / 72) * Math.PI * 2;
  const p = (r: number, da: number): [number, number] =>
    [512 + r * Math.cos(a + da), 512 + r * Math.sin(a + da)];
  const [x0, y0] = p(463, -0.018), [x1, y1] = p(463, 0.018);
  capsule(x0, y0, x1, y1, 7, NAVY);
}
circle(512, 512, 448, NAVY);             // lettering band
ring(512, 512, 448, 5, ORANGE);
arcText("NIGHT SHIFT", 402, 60, true, CREAM);
arcText("OPERATOR", 402, 60, false, CREAM);
star(112, 512, 24, -Math.PI / 2, ORANGE); // side stars on the band
star(912, 512, 24, -Math.PI / 2, ORANGE);
circle(512, 512, 368, ORANGE);           // inner rim
circle(512, 512, 352, SKY);              // night field

clip = { x: 512, y: 512, r: 352 };
circle(512, 478, 252, GLOW);             // halo behind the operator
ring(512, 478, 252, 4, CYAN);
// stars
const stars: [number, number, number, RGB][] = [
  [262, 300, 17, CREAM], [330, 232, 12, CYAN], [706, 252, 13, CREAM],
  [772, 352, 18, MUSTARD], [238, 452, 12, CYAN], [792, 520, 12, CREAM],
  [292, 596, 11, MUSTARD], [742, 640, 11, CYAN], [452, 212, 11, CREAM],
  [612, 196, 9, CYAN],
];
for (const [x, y, r, c] of stars) sparkle(x, y, r, c);
crescent(728, 302, 56, 33, -12, MUSTARD); // crescent moon
// retro horizon stripes low in the field
const stripes: [number, RGB][] = [[712, RED], [742, ORANGE], [772, MUSTARD], [802, TEAL]];
for (const [y, c] of stripes) rect(160, y, 864, y + 17, c);

// orbit ring, back half
orbit(512, 478, 318, 104, -16, 15, ORANGE);
orbit(512, 478, 318, 104, -16, 5, MUSTARD);

// antenna
capsule(512, 330, 512, 252, 13, CREAM);
ring(512, 232, 27, 9, ORANGE);
circle(512, 232, 13, MUSTARD);

// shoulders / uniform
polygon([[318, 880], [352, 676], [438, 622], [586, 622], [672, 676], [706, 880]], TEAL);
polygon([[318, 880], [352, 676], [400, 648], [396, 880]], [17, 116, 98]);
capsule(512, 668, 512, 880, 8, INK);                       // zipper
polygon([[438, 622], [512, 700], [586, 622], [548, 606], [512, 646], [476, 606]], CREAM); // collar
circle(612, 742, 34, ORANGE);                              // chest badge
star(612, 742, 21, -Math.PI / 2, CREAM);
// nameplate with the shift time
rrect(378, 716, 540, 766, 14, CREAM);
straightText("03:00", 459, 741, 32, NAVY);

// helmet head
rrect(368, 314, 656, 622, 96, INK);
rrect(380, 326, 644, 610, 86, CREAM);
capsule(424, 366, 600, 366, 16, ORANGE); // brow stripe
// visor, with a flat diagonal shine
rrect(404, 392, 620, 556, 74, NAVY);
polygon([[460, 400], [524, 400], [472, 550], [438, 518], [418, 452]], [32, 64, 110]);
// eyes: glowing pills with halos
for (const ex of [470, 554]) {
  circle(ex, 468, 34, GLOW);
  capsule(ex, 446, ex, 490, 30, CYAN);
  circle(ex, 452, 6, CREAM);
}
// voice waveform mouth
polyline([[466, 530], [486, 512], [502, 542], [518, 518], [534, 538], [552, 526]], 9, MUSTARD);
// cheeks
circle(434, 524, 11, ORANGE);
circle(590, 524, 11, ORANGE);
// headset ear cups, drawn over the helmet sides
rrect(316, 434, 390, 552, 28, INK);
rrect(634, 434, 708, 552, 28, INK);
rrect(327, 445, 379, 541, 21, ORANGE);
rrect(645, 445, 697, 541, 21, ORANGE);
circle(353, 493, 14, NAVY);
circle(671, 493, 14, NAVY);
circle(353, 493, 6, CYAN);
circle(671, 493, 6, CYAN);
// headset mic boom
polyline([[671, 540], [652, 594], [592, 606]], 12, INK);
circle(580, 606, 16, RED);
circle(574, 600, 5, CREAM);

// orbit ring, front sweep across the chest
orbit(512, 478, 318, 104, -16, 15, ORANGE, 18, 168);
orbit(512, 478, 318, 104, -16, 5, MUSTARD, 18, 168);
clip = null;
ring(512, 512, 352, 5, INK);

// ---- downsample + PNG --------------------------------------------------
const out = new Uint8Array(W * W * 3);
for (let y = 0; y < W; y++)
  for (let x = 0; x < W; x++) {
    for (let ch = 0; ch < 3; ch++) {
      let s = 0;
      for (let dy = 0; dy < SS; dy++)
        for (let dx = 0; dx < SS; dx++)
          s += buf[((y * SS + dy) * SW + x * SS + dx) * 3 + ch];
      out[(y * W + x) * 3 + ch] = Math.round(s / (SS * SS));
    }
  }

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Uint8Array {
  const len = new Uint8Array(4);
  new DataView(len.buffer).setUint32(0, data.length);
  const body = new Uint8Array(4 + data.length);
  body.set([...type].map(ch => ch.charCodeAt(0)), 0);
  body.set(data, 4);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(body));
  return new Uint8Array([...len, ...body, ...crc]);
}
const ihdr = new Uint8Array(13);
{
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, W); dv.setUint32(4, W);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit truecolour
}
const raw = new Uint8Array(W * (1 + W * 3));
for (let y = 0; y < W; y++) raw.set(out.subarray(y * W * 3, (y + 1) * W * 3), y * (1 + W * 3) + 1);
const png = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10,
  ...chunk("IHDR", ihdr),
  ...chunk("IDAT", deflateSync(raw, { level: 9 })),
  ...chunk("IEND", new Uint8Array(0)),
]);

const here = dirname(fileURLToPath(import.meta.url));
const localDir = join(here, "output");
mkdirSync(localDir, { recursive: true });
writeFileSync(join(localDir, "entry.png"), png);
try {
  mkdirSync("/output", { recursive: true });
  writeFileSync("/output/entry.png", png);
} catch { /* grader mounts /output; local copy already written */ }
console.log(`entry.png ${png.length} bytes`);
