"use client";

/*
 * Particle Agent: a faceless figure made of particles that shows what an AI
 * agent is doing: listening, thinking, reading, speaking and more.
 *
 * Plain WebGL, no 3D library. One component, no dependencies beyond React.
 * The head follows the cursor while the agent is idle and holds still in
 * every other state, so the state is what you see.
 *
 * Usage:
 *   <ParticleAgent state="thinking" className="h-[600px]" />
 */

import { useEffect, useImperativeHandle, useRef, useSyncExternalStore, type Ref } from "react";

/* ───────────────────────────── Shapes ───────────────────────────── */

/*
 * The figure's form, as a point cloud.
 *
 * A shape is `count` points and, for each, the direction its surface faces
 * (the normal). The engine never knows what a shape *is* — it only pulls
 * particle i toward point i.
 *
 * THERE IS ONE SHAPE, ON PURPOSE. The character is always the bust. Its
 * states (listening, thinking, hearing a voice…) are light and movement
 * *within* this form, and they live in the engine's shader, not here.
 *
 * FEATURES are the exception to "the surface is all there is": small sets of
 * extra particles that sit on the bust and stay invisible until a state asks
 * for them. The eyes, at the bottom of this file, are the first.
 *
 * UNITS. One unit is one head height. +y is up, +z is toward the viewer, and
 * the figure is centred on the origin.
 *
 * NORMALS ARE THE LOOK. The renderer draws a dot bright where its normal
 * turns away from the camera (the rim) or toward the light, and nearly black
 * where it faces the viewer head-on. That is what makes the bust read as a
 * dark, glossy solid outlined in light rather than a white blob.
 */

export interface Shape {
  pos: Float32Array;
  nor: Float32Array;
}

type Vec3 = [number, number, number];

/** Seeded, so every visit draws the same figure. */
function mulberry(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Smoothstep; works with the edges in either order. */
function smooth(a: number, b: number, x: number) {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

/** A max() that rounds the crease where two profiles meet. */
function smoothMax(a: number, b: number, k: number) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
}

function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

function collect(count: number, each: (i: number) => [Vec3, Vec3]): Shape {
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const [p, n] = each(i);
    pos.set(p, i * 3);
    nor.set(n, i * 3);
  }
  return { pos, nor };
}

/* ───────────────────────────── Bust ─────────────────────────────
 *
 * The default form: a faceless head, neck and shoulders.
 *
 * It is modelled as a stack of cross-sections. For every height y there is one
 * rounded outline, `rx` wide and `rz` deep; the head is an egg, the body is a
 * neck that flares into shoulders, and the two are merged with a smooth max
 * so the jaw runs into the neck without a crease. Shoulder sections are
 * squarer than head sections (a superellipse exponent above 2), which is the
 * difference between a torso and a lens.
 *
 * To change the character's proportions, change `section()`. Everything else
 * — sampling density and normals — follows from it. (The fade at the base
 * is the renderer's, not part of the form.)
 */

/*
 * PROPORTIONS, in head heights (the head runs from y = 0 at the chin to
 * y = 1 at the crown), set against the reference silhouette:
 *
 *   head width      0.77   widest about 40% of the way down from the crown
 *   neck width      0.32   and short: about 0.2 shows below the jaw
 *   shoulder width  2.0    reached about 0.55 below the chin
 *
 * The shoulders are a straight slope, not an S-curve: a fillet where it
 * leaves the neck, a rounded corner where it turns down into the arm. An
 * S-curve flattens at both ends and reads as a coat hanger.
 */
const BUST_TOP = 1;
const BUST_BOTTOM = -1.1;
/**
 * Lifts the figure so its middle, not its chin, sits on the origin. Exported
 * because the engine's shader needs to know where the chin ended up.
 */
const BUST_LIFT = 0.05;

const NECK = 0.16;
const SHOULDER = 1.0;
/** Height at which the shoulders start to leave the neck. */
const COLLAR = -0.1;

function section(y: number) {
  // Head: an egg, widest above its middle and narrowing to the chin.
  const t = (y - 0.5) / 0.5;
  let hx = 0;
  let hz = 0;
  if (Math.abs(t) < 1) {
    const c = Math.sqrt(1 - t * t);
    hx = 0.37 * c * (1 + 0.3 * t);
    hz = 0.42 * c * (1 + 0.2 * t);
  }

  // Body: the neck, then a straight slope out to the shoulder.
  let bx = 0;
  let bz = 0;
  if (y < 0.3) {
    // The multiplier is how fast the shoulder widens as it drops: higher
    // means a flatter, higher shoulder; lower means a steeper, drooping one.
    const slope = NECK + (COLLAR - y) * 1.9;
    bx = -smoothMax(-smoothMax(NECK, slope, 0.16), -SHOULDER, 0.3);
    bz = NECK + 0.14 * smooth(COLLAR, COLLAR - 0.5, y);
  }

  return {
    // A tight blend, so the jaw stays a distinct shape in front of the neck.
    rx: smoothMax(hx, bx, 0.03),
    rz: smoothMax(hz, bz, 0.03),
    // The head sits a little forward of the spine.
    cz: -0.03 + 0.07 * smooth(-0.1, 0.25, y),
    // 2 is an ellipse; higher squares the corners off.
    n: 2 + 0.6 * smooth(COLLAR - 0.05, COLLAR - 0.55, y),
  };
}

function bustPoint(y: number, theta: number): Vec3 {
  const { rx, rz, cz, n } = section(y);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  const e = 2 / n;
  return [
    rx * Math.sign(c) * Math.abs(c) ** e,
    y,
    cz + rz * Math.sign(s) * Math.abs(s) ** e,
  ];
}

function buildBust(count: number): Shape {
  const rand = mulberry(7);

  // Spread points by surface area, not by height: the tops of the shoulders
  // are nearly horizontal, and sampling y evenly would leave them bare.
  const STEPS = 600;
  const dy = (BUST_TOP - BUST_BOTTOM) / STEPS;
  const cdf = new Float32Array(STEPS);
  let total = 0;
  for (let i = 0; i < STEPS; i++) {
    const a = section(BUST_TOP - i * dy);
    const b = section(BUST_TOP - (i + 1) * dy);
    const girth = a.rx + a.rz + b.rx + b.rz;
    const slope = Math.hypot(dy, (b.rx + b.rz - a.rx - a.rz) / 2);
    total += girth * slope;
    cdf[i] = total;
  }

  const EPS = 0.004;

  return collect(count, () => {
    // Pick a strip by area.
    const pick = rand() * total;
    let lo = 0;
    let hi = STEPS - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] < pick) lo = mid + 1;
      else hi = mid;
    }
    const y = BUST_TOP - (lo + rand()) * dy;

    // Pick an angle evenly along the outline. Even steps of theta bunch up at
    // the ends of a wide, shallow section — the shoulder tips — so reject in
    // proportion to how fast the outline is moving there.
    const { rx, rz } = section(y);
    const big = Math.max(rx, rz) || 1;
    let theta = 0;
    for (let tries = 0; tries < 12; tries++) {
      theta = rand() * Math.PI * 2;
      const speed = Math.hypot(rx * Math.sin(theta), rz * Math.cos(theta));
      if (rand() * big <= speed) break;
    }

    const p = bustPoint(y, theta);

    // Normal from two tangents, by finite difference.
    const a = bustPoint(y, theta + EPS);
    const b = bustPoint(y, theta - EPS);
    const c = bustPoint(y + EPS, theta);
    const d = bustPoint(y - EPS, theta);
    const tu: Vec3 = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const tv: Vec3 = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
    let n = normalize([
      tu[1] * tv[2] - tu[2] * tv[1],
      tu[2] * tv[0] - tu[0] * tv[2],
      tu[0] * tv[1] - tu[1] * tv[0],
    ]);
    // Point it outward (and, on the crown and shoulder tops, upward).
    const out = p[0] * n[0] + (Math.max(0, y - 0.5) + 0.05) * n[1] + (p[2] - section(y).cz) * n[2];
    if (out < 0) n = [-n[0], -n[1], -n[2]];

    p[1] += BUST_LIFT;
    return [p, n];
  });
}

/* ───────────────────────────── Eyes ─────────────────────────────
 *
 * A feature: two almond slits on the front of the head, each its own small
 * crowd of particles. The surface alone cannot draw them — an eye covers so
 * little of the bust that only a few dozen of its particles fall inside one
 * — so they get particles of their own, which the engine keeps dark until a
 * state opens the eyes.
 *
 * Positions are in the same space as the bust and lie just proud of its
 * surface, so the eyes turn and tilt with the head for free.
 */

/** Centre of the right eye (the left is its mirror) and the slit's half-size. */
const EYE = {
  x: 0.15,
  y: BUST_LIFT + 0.47,
  halfWidth: 0.066,
  halfHeight: 0.02,
};

function buildEyes(count: number): Shape {
  const rand = mulberry(83);
  return collect(count, (i) => {
    const side = i % 2 === 0 ? 1 : -1;

    // A point in an almond: full height in the middle, closing to a point at
    // each corner.
    let u = 0;
    let v = 0;
    do {
      u = rand() * 2 - 1;
      v = rand() * 2 - 1;
    } while (Math.abs(v) > (1 - u * u) ** 0.7);

    // `u` runs outward on both eyes, so the outer corners both lift.
    const x = side * (EYE.x + u * EYE.halfWidth);
    const y = EYE.y + v * EYE.halfHeight + 0.012 * u;

    // Onto the front of the head at that height.
    const { rx, rz, cz, n } = section(y - BUST_LIFT);
    const fx = Math.min(0.999, Math.abs(x) / rx);
    const depth = (1 - fx ** n) ** (1 / n);
    const z = cz + rz * depth + 0.006;

    return [[x, y, z], normalize([x / (rx * rx), 0, (rz * depth) / (rz * rz)])];
  });
}

/* ──────────────────────────── Greeting ────────────────────────────
 *
 * Words written with the bust's own particles, shown one after the other on
 * arrival before they become the figure. Only positions change: the particles
 * are the same.
 */

/** Seconds the first word has, from loose dust; then each one after it. */
const GREETING_FIRST = 2.2;
const GREETING_NEXT = 1.8;
/** How much of the canvas width the widest word spans, and its tallest size in head heights. */
const GREETING_SPAN = 0.8;
const GREETING_MAX = 1.15;
/** Seconds the last grain takes to reach the figure, when the greeting stood elsewhere. */
const GREETING_LEAVE = 1.5;

/**
 * One point of the word for each particle of `bust`, or null if the word
 * cannot be drawn. The size is set by `widest`, so every word of a
 * greeting is written equally large. Particles and points are paired from left to right, so the
 * first letters become one shoulder and the last letters the other.
 */
function buildWord(word: string, widest: string, family: string, bust: Float32Array, span: number): Float32Array | null {
  const SIZE = 240;
  const PAD = 20;
  const sheet = document.createElement("canvas");
  const ctx = sheet.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  const font = `700 ${SIZE}px ${family}`;
  ctx.font = font;
  const size = ctx.measureText(word);
  const baseline = PAD + Math.ceil(size.actualBoundingBoxAscent);
  // Resizing a canvas resets its font.
  sheet.width = Math.ceil(size.width) + PAD * 2;
  sheet.height = baseline + Math.ceil(size.actualBoundingBoxDescent) + PAD;
  ctx.font = font;
  ctx.fillText(word, PAD, baseline);

  const { data } = ctx.getImageData(0, 0, sheet.width, sheet.height);
  const ink: number[] = [];
  for (let i = 0; i < sheet.width * sheet.height; i++) if (data[i * 4 + 3] > 127) ink.push(i);
  if (!ink.length) return null;

  const count = bust.length / 3;
  const scale = Math.min(span / ctx.measureText(widest).width, GREETING_MAX / SIZE);
  const midY = baseline - size.actualBoundingBoxAscent / 2;
  const picks = Float64Array.from({ length: count }, () => ink[Math.floor(Math.random() * ink.length)]);
  picks.sort((a, b) => (a % sheet.width) - (b % sheet.width));
  const order = Uint32Array.from({ length: count }, (_, i) => i);
  // Blurred a little, or each letter would cross over as a hard-edged column.
  const rank = Float32Array.from({ length: count }, (_, i) => bust[i * 3] + (Math.random() - 0.5) * 0.6);
  order.sort((a, b) => rank[a] - rank[b]);

  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const at = order[i] * 3;
    const x = (picks[i] % sheet.width) + Math.random();
    const y = Math.floor(picks[i] / sheet.width) + Math.random();
    out[at] = (x - sheet.width / 2) * scale;
    out[at + 1] = (midY - y) * scale;
    out[at + 2] = (Math.random() - 0.5) * 0.08;
  }
  return out;
}

/* ───────────────────────────── Icons ─────────────────────────────
 *
 * Solid objects that circle the figure, made of grains borrowed from its own
 * body: the figure thins while they are out and fills again when they return.
 * Each is a flat drawing given thickness, lit like a solid.
 */

/** One step of an icon's drawing, as SVG path data in a 24 × 24 box. */
export interface ParticleIconPart {
  /** "fill" and "line" add matter; "hole" and "cut" take it away. */
  mode: "fill" | "line" | "hole" | "cut";
  path: string;
  /** Line thickness for "line" and "cut". */
  width?: number;
}
export type ParticleIcon = readonly ParticleIconPart[];

/** The share of the body's grains that leave to form the icons. */
const ICON_SHARE = 0.5;
/** How wide an icon is, in shape units, when there is no figure. */
const ALONE_SIZE = 0.42;
/** The same for what stands in the middle of their circle, and its share of the grains. */
const CENTER_SIZE = 0.68;
const CENTER_SHARE = 0.24;
/** The least a grain measures, in CSS pixels, when there are only icons: any finer, they fade out on a phone. */
const ICON_GRAIN = 1.5;
/** The room their circle needs, in shape units: seen from above it is an ellipse, 1.618 times as wide as it is high. */
const RING_WIDTH = 2.3;
const RING_HEIGHT = 1.85;
/** How far that circle is tipped toward the viewer: its sine is 1 / 1.618. */
const RING_TILT = Math.asin(2 / (1 + Math.sqrt(5)));
/** How fast the icons go round once settled, in radians a second. */
const ICON_SPEED = 0.7;
/**
 * The whirl they arrive in: the speed it adds at its peak, then when that
 * peak comes and when it has died away, in seconds.
 */
const ICON_WHIRL = 6;
const ICON_WHIRL_PEAK = 0.55;
const ICON_WHIRL_END = 2.1;
/** Seconds one set of icons takes to turn into another, and the speed it adds midway. */
const ICON_MORPH = 0.85;
const ICON_MORPH_WHIRL = 2;

/** How round an icon's edges are: the radius of its rim, in pixels of a 300 px drawing. */
const ICON_RIM = 16;
/** How much its outline is softened first, which rounds its corners, in the same pixels. */
const ICON_SOFT = 3;

/**
 * `count` points on an icon made into a soft, swollen solid, front and back:
 * its outline rounded, its edges a half-round rim, its cuts and holes gentle
 * hollows. Points gather where the surface turns away, like the figure's, so
 * the edges draw themselves. Positions are x, y in -0.5..0.5 (y up) and depth,
 * 0 front to 1 back, 0.5 the middle.
 */
function buildIcon(icon: ParticleIcon, count: number): Shape | null {
  const SIZE = 300;
  const sheet = document.createElement("canvas");
  sheet.width = sheet.height = SIZE;
  const ctx = sheet.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.scale(SIZE / 24, SIZE / 24);
  ctx.lineCap = ctx.lineJoin = "round";
  for (const { mode, path, width } of icon) {
    ctx.globalCompositeOperation = mode === "hole" || mode === "cut" ? "destination-out" : "source-over";
    ctx.lineWidth = width ?? 1.7;
    if (mode === "fill" || mode === "hole") ctx.fill(new Path2D(path));
    else ctx.stroke(new Path2D(path));
  }
  const pixels = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const n = SIZE * SIZE;

  // Blur, then cut at half: the corners come out round.
  let soft = Float32Array.from({ length: n }, (_, i) => pixels[i * 4 + 3] / 255);
  const blur = (from: Float32Array, step: number, along: number) => {
    const to = new Float32Array(n);
    for (let line = 0; line < SIZE; line++) {
      for (let i = 0; i < SIZE; i++) {
        let sum = 0;
        let seen = 0;
        for (let k = Math.max(0, i - ICON_SOFT); k <= Math.min(SIZE - 1, i + ICON_SOFT); k++, seen++) sum += from[line * along + k * step];
        to[line * along + i * step] = sum / seen;
      }
    }
    return to;
  };
  for (let pass = 0; pass < 2; pass++) soft = blur(blur(soft, 1, SIZE), SIZE, 1);

  // How far each point of the shape is from its outline, in pixels.
  const far = Float32Array.from(soft, (v) => (v > 0.5 ? 1e9 : 0));
  const reach = (i: number, j: number, cost: number) => {
    if (far[j] + cost < far[i]) far[i] = far[j] + cost;
  };
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      if (!far[i]) continue;
      if (x > 0) reach(i, i - 1, 1);
      if (y > 0) {
        reach(i, i - SIZE, 1);
        if (x > 0) reach(i, i - SIZE - 1, Math.SQRT2);
        if (x < SIZE - 1) reach(i, i - SIZE + 1, Math.SQRT2);
      }
    }
  }
  for (let y = SIZE - 1; y >= 0; y--) {
    for (let x = SIZE - 1; x >= 0; x--) {
      const i = y * SIZE + x;
      if (!far[i]) continue;
      if (x < SIZE - 1) reach(i, i + 1, 1);
      if (y < SIZE - 1) {
        reach(i, i + SIZE, 1);
        if (x < SIZE - 1) reach(i, i + SIZE + 1, Math.SQRT2);
        if (x > 0) reach(i, i + SIZE - 1, Math.SQRT2);
      }
    }
  }
  // Height: a quarter circle over the rim, flat beyond it. A shape drawn in
  // lines is narrower than two rims: its rim takes most of half its width, so
  // each line swells into a tube, barely flat on top.
  let deepest = 0;
  for (const d of far) if (d < 1e9 && d > deepest) deepest = d;
  const rim = Math.max(2, Math.min(ICON_RIM, deepest * 0.8));
  const rise = (d: number) => (d >= rim ? 1 : Math.sqrt(1 - (1 - Math.max(0, d) / rim) ** 2));
  const height = Float32Array.from(far, (d) => (d ? rise(d - 0.5) : 0));

  // The way out of the surface at each point, and how much surface each
  // pixel holds: more where it turns away.
  const nor = new Float32Array(n * 3);
  const total = new Float64Array(n);
  let sum = 0;
  // Every pixel gets its running total, or the search below goes astray.
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = y * SIZE + x;
      if (height[i] && x > 0 && y > 0 && x < SIZE - 1 && y < SIZE - 1) {
        const gx = ((height[i + 1] - height[i - 1]) / 2) * rim;
        const gy = ((height[i + SIZE] - height[i - SIZE]) / 2) * rim;
        const [nx, ny, nz] = normalize([-gx, gy, 1]);
        nor.set([nx, ny, nz], i * 3);
        sum += Math.min(6, 1 / nz);
      }
      total[i] = sum;
    }
  }
  if (!sum) return null;

  return collect(count, () => {
    // A pixel, as likely as the surface it holds.
    const want = Math.random() * sum;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (total[mid] < want) lo = mid + 1;
      else hi = mid;
    }
    const x = ((lo % SIZE) + Math.random()) / SIZE - 0.5;
    const y = 0.5 - (Math.floor(lo / SIZE) + Math.random()) / SIZE;
    // Anywhere on the slope the pixel covers: at the outline it is so steep that
    // a single height would leave the side of the icon hollow. Mostly near the
    // top of that slope, so the edge stays a crisp line.
    const h = rise(far[lo] - Math.random() ** 2) * 0.5;
    const [nx, ny, nz] = nor.subarray(lo * 3, lo * 3 + 3);
    // Front and back alike: it can be seen from any side.
    return Math.random() < 0.5 ? [[x, y, 0.5 - h], [nx, ny, nz]] : [[x, y, 0.5 + h], [nx, ny, -nz]];
  });
}

/**
 * The same shape with its points in reading order: upright strips of equal
 * size, left to right, each from bottom to top. Two shapes of as many points
 * then match place for place, so one can flow into the other.
 */
function inStrips({ pos, nor }: Shape): Shape {
  const count = pos.length / 3;
  const order = Uint32Array.from({ length: count }, (_, i) => i).sort((a, b) => pos[a * 3] - pos[b * 3]);
  const strip = Math.ceil(Math.sqrt(count));
  for (let i = 0; i < count; i += strip) {
    order.subarray(i, i + strip).sort((a, b) => pos[a * 3 + 1] - pos[b * 3 + 1]);
  }
  const out = { pos: new Float32Array(count * 3), nor: new Float32Array(count * 3) };
  order.forEach((from, to) => {
    out.pos.set(pos.subarray(from * 3, from * 3 + 3), to * 3);
    out.nor.set(nor.subarray(from * 3, from * 3 + 3), to * 3);
  });
  return out;
}

// The same extruded grains, rotation and key light as the large travelling
// icon at the end of its turn. Project once so the dock can keep that frame
// without keeping the full-window WebGL scene running.
/** Each grain of an icon gives as much light as one of the figure's. */
const ICON_GAIN = 1;
/**
 * The figure is round, so its grains turn every way and show as distinct dots
 * thinning toward its middle. An icon's face is flat: drawn the same way it is
 * a grey haze. So its face shows fewer grains, each as strong as one of the
 * figure's, while all the grains of its edges stay, as dense as the figure's
 * outline. FACE_DENSITY is per square CSS pixel of the icon's box.
 */
const FACE_DENSITY = 0.7;
const FACE_BOOST = 1.4;
/** The share of an icon's `count` face grains to show when it is `size` CSS pixels wide. */
export const iconKeep = (size: number, count: number) => clamp((FACE_DENSITY * size * size) / (count * 0.52), 0.02, 1);

export const TRAVEL_YAW = 0.3;
export const TRAVEL_PITCH = 0.22;
const TRAVEL_DEPTH = 0.26;

/** Radius of a grain of the dock's icon, as a share of the icon's width. */
export const DOCK_RADIUS = 0.0085;
const DOCK_GRAINS = 16000;
/** A number of its own for each grain, 0 to 1: the grains are in order, so nothing regular will do. */
export const GRAIN_CHANCE = Float32Array.from({ length: DOCK_GRAINS }, Math.random);

/** An icon as a solid made of `count` grains. */
export function solidShape(icon: ParticleIcon, count: number): Shape {
  return buildIcon(icon, count) ?? { pos: new Float32Array(count * 3), nor: new Float32Array(count * 3) };
}

/** The same for the dock, in an order that lets one icon turn into another. */
export function travelShape(icon: ParticleIcon): Shape {
  return inStrips(solidShape(icon, DOCK_GRAINS));
}

/**
 * That solid as seen when turned: x, y in 0..1 and how strongly each grain
 * shows. Without angles, as the large icon of a journey stands when it leaves.
 */
/**
 * How much light a grain of an icon gives, as the figure's own grains do:
 * a little where the surface faces the viewer, a lot where it turns away,
 * which outlines every edge. `key` is the light from above-left.
 */
export function iconLight(key: number, facing: number) {
  // Seen dead on, rounding can take `facing` past 1, and a negative power is NaN.
  return ICON_GAIN * (0.07 + 0.45 * key * key + 1.1 * Math.max(0, 1 - Math.abs(facing)) ** 2.4);
}

/** Size of an icon's grain in CSS pixels, before light and chance: finer than the figure's. */
export const GRAIN_PX = 0.85;

export function projectTravelShape({ pos, nor }: Shape, yaw = TRAVEL_YAW, pitch = TRAVEL_PITCH, out: Float32Array = new Float32Array(pos.length), keep = 1) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1];
    const nx = nor[i], ny = nor[i + 1];
    const z = (0.5 - pos[i + 2]) * TRAVEL_DEPTH, nz = nor[i + 2];
    const back = -sy * x + cy * z;
    out[i] = 0.5 + cy * x + sy * z;
    out[i + 1] = 0.5 - (cp * y - sp * back);
    const turned = -sy * nx + cy * nz;
    const facing = sp * ny + cp * turned;
    const onFace = nor[i + 2] > 0.95;
    if (facing <= 0 || (onFace && GRAIN_CHANCE[(i / 3) % DOCK_GRAINS] > keep)) {
      out[i + 2] = 0;
      continue;
    }
    const key = Math.max(0, -0.46 * (cy * nx + sy * nz) + 0.73 * (cp * ny - sp * turned) + 0.5 * facing);
    out[i + 2] = smooth(0, 0.12, facing) * iconLight(key, facing) * (onFace ? FACE_BOOST : 1);
  }
  return out;
}

/* ───────────────────────────── Travel ─────────────────────────────
 *
 * The figure can carry the visitor to another part of the page: all its
 * grains leave it, gather into one large icon in the middle of the window
 * while the page moves underneath, then settle into the matching dock icon.
 *
 * Times are in seconds from the start.
 */
const TRAVEL_GATHER = 0.85;
const TRAVEL_DOCK = 1.1;
const TRAVEL_END = 1.95;
const TRAVEL_FADE = 0.35;

/** Seconds the figure takes to turn into a block of the page, and to come back. */
const FORM_TIME = 1.15;
/** The cushion a block stands on: how far it reaches beyond the block, and how thick it is, in pixels. */
const PUFF = 14;
const PUFF_DEPTH = 70;

/** Where a block stands, in pixels of the canvas. */
interface Block {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * `count` points on a cushion, in order round its middle: x and y from there,
 * in pixels and y up, then the way out of its surface. It is one smooth dome
 * over a rounded, slightly swollen rectangle, so it has no edge to draw; the
 * points gather where it slopes.
 */
function cushion(width: number, height: number, count: number): Float32Array {
  const a = width / 2 + PUFF;
  const b = height / 2 + PUFF;
  const loose = new Float32Array(count * 5);
  const order = new Float64Array(count);
  for (let i = 0; i < count; ) {
    const x = Math.random() * 2 - 1;
    const y = Math.random() * 2 - 1;
    const x5 = x * x * x * x * x;
    const y5 = y * y * y * y * y;
    if (x5 * x + y5 * y > 1) continue;
    // Height is 1 - x^6 - y^6; its slope gives the normal.
    const sx = (PUFF_DEPTH * 6 * x5) / a;
    const sy = (PUFF_DEPTH * 6 * y5) / b;
    const nz = 1 / Math.sqrt(sx * sx + sy * sy + 1);
    if (Math.random() > Math.sqrt(1 - nz) + 0.04) continue;
    loose.set([x * a, y * b, sx * nz, sy * nz, nz], i * 5);
    order[i] = Math.floor((Math.atan2(y * b, x * a) + 4) * 1e5) * 2 ** 20 + i;
    i++;
  }
  const out = new Float32Array(count * 5);
  order.sort().forEach((v, i) => {
    const from = (v % 2 ** 20) * 5;
    out.set(loose.subarray(from, from + 5), i * 5);
  });
  return out;
}

/**
 * `count` points, in window pixels, on the ink of an element, left to right:
 * its text and its pictures, denser where they are bright.
 */
function textPoints(el: HTMLElement, count: number): Float32Array | null {
  const PAD = 4;
  const box = el.getBoundingClientRect();
  const sheet = document.createElement("canvas");
  sheet.width = Math.ceil(box.width) + PAD * 2;
  sheet.height = Math.ceil(box.height) + PAD * 2;
  const ctx = sheet.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#fff";
  for (const picture of el.querySelectorAll("img")) {
    const r = picture.getBoundingClientRect();
    if (picture.naturalWidth) ctx.drawImage(picture, r.left - box.left + PAD, r.top - box.top + PAD, r.width, r.height);
  }

  // Letter by letter, each where the browser has put it: line breaks, kerning
  // and letter spacing all come for free.
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const { fontWeight, fontSize, fontFamily } = getComputedStyle(node.parentElement ?? el);
    ctx.font = `${fontWeight} ${fontSize} ${fontFamily}`;
    const ascent = ctx.measureText("x").fontBoundingBoxAscent;
    let at = 0;
    for (const letter of node.textContent ?? "") {
      range.setStart(node, at);
      range.setEnd(node, (at += letter.length));
      const r = range.getBoundingClientRect();
      if (r.width && letter.trim()) ctx.fillText(letter, r.left - box.left + PAD, r.top - box.top + PAD + ascent);
    }
  }

  const { data } = ctx.getImageData(0, 0, sheet.width, sheet.height);
  const ink: number[] = [];
  for (let x = 0; x < sheet.width; x++) {
    for (let y = 0; y < sheet.height; y++) {
      const i = y * sheet.width + x;
      if (data[i * 4 + 3] > 127 && data[i * 4] > Math.random() * 254) ink.push(i);
    }
  }
  if (!ink.length) return null;
  // `ink` runs column by column, so even steps through it run left to right.
  const out = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const at = ink[Math.floor(((i + Math.random()) / count) * ink.length)];
    out[i * 2] = box.left - PAD + (at % sheet.width) + Math.random();
    out[i * 2 + 1] = box.top - PAD + Math.floor(at / sheet.width) + Math.random();
  }
  return out;
}

/* ───────────────────────────── Engine ───────────────────────────── */

/*
 * The particle engine behind the figure.
 *
 * THE FIGURE NEVER STOPS BEING THE BUST. What changes between states is
 * what happens *on* it: where the light runs, how the head is held, how
 * restless the surface is. A state is a pattern of light over a fixed form.
 *
 * TWO HALVES:
 *
 *   - THE CPU HOLDS THE FORM. Every particle is a point on a spring, pulled
 *     to its place on the bust. That is what assembles the figure on arrival
 *     and lets it take a knock (`pulse`) and recover.
 *
 *   - THE GPU DOES EVERYTHING YOU SEE. Head and body pose, the pointer's
 *     push, every state's light pattern and all of the shading are computed
 *     per particle in the vertex shader, in one `gl.POINTS` draw call.
 *
 * ADDING A STATE: give it a name in `FigureState`, a weight uniform, a
 * pattern in the shader that adds to `glow` (and optionally `lift`, which
 * raises particles off the surface), and — if the head should be held
 * differently — an entry in `POSE`. Then list it in `states.ts`, which is
 * what puts it in the lab. States cross-fade through their weights, so any
 * state can interrupt any other.
 *
 * FEATURES are extra particles that sit on the bust and are dark until a
 * state lights them (`aKind` above 0). The eyes are the first; see the end
 * of shapes.ts.
 *
 * LIMBS AND THE RIG. The figure also has two arms (`aKind` 3) and, at the end
 * of each, a hand (`aKind` 4). Unlike everything above they are placed by a
 * RIG — plain numbers in CSS pixels that a page writes into a ref and the
 * engine reads every frame, the way it reads the pointer. The rig also says
 * where the figure stands and how big it is, which is how a page moves and
 * scales it without it ever coming apart. With no rig the arms hang at the
 * sides, faded into the hem, and the figure looks as it always has.
 *
 * The hand is the arm's one trick: its grains can leave the hand and become
 * a LINE to any point (a scan line, a cursor), a RING around any rectangle,
 * or DUST that drifts off it. That is how the figure reaches across a page
 * without changing shape. See `Rig` below.
 */


type FigureState =
  /** At rest. */
  | "idle"
  /** The composer has focus or text in it: head dips toward it, face lifts. */
  | "listening"
  /** Working: bands of light circle the head, waves climb the body. */
  | "thinking"
  /** Searching: a slowly turning grid of latitude and longitude. */
  | "research"
  /** Reading: a beam sweeps down the front, leaving lines of text behind it. */
  | "review"
  /** Measuring: columns rise and fall through the body. */
  | "analyse"
  /** Voice mode: sound runs in through both sides of the head. */
  | "voice"
  /** Reading a document: two eyes open and flick along the lines. */
  | "reading"
  /** One ring of light circles the head. */
  | "halo"
  /** Replying aloud: a voice line moves where a mouth would be. */
  | "speaking"
  /** Something went wrong: slices of the figure slip sideways. */
  | "error"
  /** Standing by: head down, dimmed, breathing slowly. */
  | "asleep"
  /** Sending something out: particles stream off both sides of the head. */
  | "streaming";

/** Figure units below its centre where the body is cut off to make the hug's frame. */
const HUG_CUT = -0.72;
/** Brightness of the frame's grains. */
const HUG_GAIN = 1;

const VERT = `
attribute vec3 aPos;
attribute vec3 aNor;
attribute vec3 aSeed;
attribute float aKind;  // 0: the surface. 1: an eye. 2: a halo ring. 3: an arm. 4: a hand.
attribute vec3 aArm;    // limbs: along, around, side. Surface: dock x, y and brightness, or zero.
attribute vec4 aIcon;   // grains lent to an icon. xy: where on it, z: how deep, w: its place on the orbit, 0..1; below 0 for the rest
attribute vec3 aIconNor;
attribute vec4 aBig;    // travelling. xyz: place on the large icon, as aIcon; w: x of its normal
attribute vec4 aFar;    // travelling. xy: y and z of that normal; zw: place in the text, in shape units

uniform vec2 uCenter;
uniform vec2 uScale;
uniform vec4 uDock;     // centre and width in shape units, scroll progress
uniform float uSize;
uniform float uTime;

uniform vec2 uBody;     // yaw, pitch of the whole figure
uniform vec2 uHead;     // extra yaw, pitch of the head, bending at the neck
uniform float uRoll;    // sideways tilt of the head, bending at the neck
uniform vec3 uPointer;  // xy: where it is, in shape units; z: presence 0..1
uniform vec2 uRipple;   // seconds since it started, strength

uniform float uListen;
uniform float uThink;
uniform float uGrid;
uniform float uRows;
uniform float uBars;
uniform float uVoice;
uniform float uEyes;
uniform float uHalo;
uniform float uHaloStyle;   // which ring: see the HALO block
uniform float uSpeak;
uniform float uGlitch;
uniform float uSleep;
uniform float uShed;
uniform float uLevel;   // how loud the microphone is right now, 0..1
uniform vec2 uMouth;    // x: how open, 0..1, or below 0 when nothing drives it; y: width, 1 = neutral

// THE RIG, already in shape units (see Rig). 0 is the arm on the viewer's
// right, 1 the one on the left.
uniform vec4 uArmA0;    // hand x, hand y, reach, bend
uniform vec4 uArmA1;
uniform vec4 uArmB0;    // line end x, line end y, line, ring
uniform vec4 uArmB1;
uniform vec4 uArmC0;    // dust, warm, occlude, -
uniform vec4 uArmC1;
uniform vec4 uRect0;    // the rectangle a ring goes round: left, top, right, bottom (y up)
uniform vec4 uRect1;
uniform vec4 uOcc;      // the rectangle the figure stands behind, same order
uniform vec2 uOccOn;    // x: how hidden the bust is inside it, y: the band limbs show in
uniform vec4 uHug;      // the rectangle the body pours itself round: left, top, right, bottom (y up)
uniform vec3 uHugOn;    // x: how far round the frame has grown, y: the scan line across it, z: the scan line's height
uniform vec3 uHugFlow;  // x: how much the frame is moving, 0 still..1 flowing; y: how far it has flowed; z: its corner radius
uniform float uPx;      // one CSS pixel, in shape units
uniform float uDpr;
uniform float uDensity; // light per grain; less when the figure is drawn small
uniform float uIcons;   // 1 while some of the body's grains are out as icons
uniform float uBust;    // 0 when there is no figure, only its icons
uniform float uShow;    // 0 while grains that are part of nothing must not be seen
uniform vec3 uKeep;     // the share of face grains shown: x on the small icons, y on a journey's large one, z on the one in the middle
uniform float uOrbit;   // how far round the figure they have gone, in radians
uniform vec4 uTravel;   // x: gathered into the large icon, y: formed a contact card, z: faded out, w: the icon's yaw
uniform vec3 uBig;      // the large icon: its centre, and its width
uniform vec4 uPanel;    // the poster beneath the moving grains: left, top, right, bottom (y up)
uniform float uPanelOn;
uniform vec3 uFarInk;   // the poster's ink
uniform float uWord;    // 1 while the surface's grains spell the greeting
uniform float uWordAge; // seconds since that word began to form
uniform vec3 uWordAt;   // xy: where the greeting stands, from the figure's centre; z: how far its grains have come back, 0..1
uniform float uForm;    // 1 while the figure is, or is becoming, a block of the page
uniform vec2 uLean;     // how far the light on the block has moved from its usual place
uniform mediump float uInk; // 1 when drawn in white, 0 in black

varying float vAlpha;
varying vec3 vColor;
varying vec4 vFarInk;   // rgb: the poster's ink, a: how much of it this grain wears

const float CAMERA = 5.0;
const float CHIN = ${BUST_LIFT.toFixed(3)};
// Below this height (just under the shoulder line) the body can leave for the frame.
const float HUG_CUT = ${HUG_CUT.toFixed(3)};
// How far the body runs on into what it holds, below its cut line.
const float HUG_SINK = 0.3;
// The icons: how wide, and how thick for that width. Their speed is ICON_SPEED, in the engine.
const float ICON_SIZE = 0.31;
const float ALONE_SIZE = ${ALONE_SIZE.toFixed(3)};
const float CENTER_SIZE = ${CENTER_SIZE.toFixed(3)};
const float ICON_GAIN = ${ICON_GAIN.toFixed(3)};
const float FACE_BOOST = ${FACE_BOOST.toFixed(3)};
const float ICON_DEPTH = ${TRAVEL_DEPTH.toFixed(3)};
// Their circle: its radius, and how far it is tipped toward the viewer, in
// radians. 0 is seen edge-on, 1.57 is a full circle facing the viewer.
const float ORBIT_RADIUS = 0.88;
const float ORBIT_TILT = 0.66;
uniform float uHugGain;
const vec2 EYE = vec2(${EYE.x.toFixed(3)}, ${EYE.y.toFixed(3)});
const vec2 EYE_HALF = vec2(${EYE.halfWidth.toFixed(3)}, ${EYE.halfHeight.toFixed(3)});

float hash(float n) {
  return fract(sin(n * 12.9898) * 43758.5453);
}

// A point s (0..1) of the way round a rounded rectangle, starting at the
// middle of its left side and going up, over and round. r is the
// rectangle (left, top, right, bottom; y up), k the corner radius.
vec2 roundRect(float s, vec4 r, float k) {
  vec2 c = vec2(r.x + r.z, r.y + r.w) * 0.5;
  vec2 h = max(vec2(r.z - r.x, r.y - r.w) * 0.5, vec2(0.0001));
  k = min(k, min(h.x, h.y));
  float sx = h.x - k;
  float sy = h.y - k;
  float arc = 1.5708 * k;
  float total = 4.0 * sx + 4.0 * sy + 4.0 * arc;
  float d = fract(s) * total;
  // Where each of the nine pieces starts: up the left side, the top-left
  // corner, the top, and so on round to the bottom of the left side.
  float e1 = sy;
  float e2 = e1 + arc;
  float e3 = e2 + 2.0 * sx;
  float e4 = e3 + arc;
  float e5 = e4 + 2.0 * sy;
  float e6 = e5 + arc;
  float e7 = e6 + 2.0 * sx;
  float e8 = e7 + arc;
  vec2 q = vec2(-h.x, -sy + d - e8);
  if (d < e1) q = vec2(-h.x, d);
  else if (d < e2) q = vec2(-sx, sy) + k * vec2(cos(3.1416 - (d - e1) / k), sin(3.1416 - (d - e1) / k));
  else if (d < e3) q = vec2(-sx + d - e2, h.y);
  else if (d < e4) q = vec2(sx, sy) + k * vec2(cos(1.5708 - (d - e3) / k), sin(1.5708 - (d - e3) / k));
  else if (d < e5) q = vec2(h.x, sy - (d - e4));
  else if (d < e6) q = vec2(sx, -sy) + k * vec2(cos(-(d - e5) / k), sin(-(d - e5) / k));
  else if (d < e7) q = vec2(sx - (d - e6), -h.y);
  else if (d < e8) q = vec2(-sx, -sy) + k * vec2(cos(-1.5708 - (d - e7) / k), sin(-1.5708 - (d - e7) / k));
  return c + q;
}

// Yaw about y, then pitch about x.
vec3 turn(vec3 v, vec2 by) {
  float cy = cos(by.x);
  float sy = sin(by.x);
  float cp = cos(by.y);
  float sp = sin(by.y);
  vec3 a = vec3(cy * v.x + sy * v.z, v.y, -sy * v.x + cy * v.z);
  return vec3(a.x, cp * a.y - sp * a.z, sp * a.y + cp * a.z);
}

void main() {
  vec3 n0 = normalize(aNor + 0.0001);

  // What this particle is.
  float surface = 1.0 - step(0.5, aKind);
  float isEye = step(0.5, aKind) * (1.0 - step(1.5, aKind));
  float isRing = step(1.5, aKind) * (1.0 - step(2.5, aKind));
  float isTube = step(2.5, aKind) * (1.0 - step(3.5, aKind));
  float isHand = step(3.5, aKind);
  float isLimb = isTube + isHand;

  // Where on the figure this particle is.
  float hy = aPos.y - CHIN;                    // height above the chin
  float head = smoothstep(0.08, 0.26, hy);     // 1 on the head, 0 on the body
  float front = smoothstep(0.0, 0.6, n0.z);    // 1 on the side that faces out
  float around = atan(aPos.x, aPos.z);         // angle about the spine

  // Each state adds light here, and may raise particles off the surface.
  float glow = 0.0;
  float lift = 0.0;

  // LISTENING — the face warms a little.
  glow += uListen * head * front * 0.16;

  // RIPPLE — a ring spreading from the middle of the face. One per
  // keystroke, and a stronger one when work finishes.
  float reach = distance(aPos, vec3(0.0, CHIN + 0.5, 0.35));
  float ring = exp(-pow((reach - uRipple.x * 1.7) * 8.0, 2.0)) * exp(-uRipple.x * 2.2) * uRipple.y;
  glow += ring * 0.8;
  lift += ring * 0.05;

  // THINKING — the head is cut into bands that each carry streaks of light
  // around it, at their own speeds and in both directions; below the chin,
  // waves climb the body toward the head.
  float band = floor(hy * 10.0);
  float speed = (hash(band) - 0.5) * 5.0;
  float streak = pow(0.5 + 0.5 * sin(around * 2.0 + uTime * speed + hash(band + 7.0) * 6.283), 5.0);
  float climb = pow(0.5 + 0.5 * sin(aPos.y * 7.0 - uTime * 4.5), 10.0);
  glow += uThink * mix(climb * 0.55, streak * 1.1, head);
  lift += uThink * head * streak * 0.035 * (0.5 + aSeed.z);

  // RESEARCH — latitude and longitude, turning slowly.
  float lat = smoothstep(0.9, 1.0, abs(sin(hy * 22.0)));
  float lon = smoothstep(0.9, 1.0, abs(sin(around * 4.0 + uTime * 0.5)));
  glow += uGrid * max(lat, lon) * mix(0.35, 1.0, head) * 0.9;

  // REVIEW — a beam travels down the front; behind it, lines of text.
  // 14 lines per head height, each inked for the top 30% of its row: thin
  // lines with clear space between them. Raise 14 for more lines, raise
  // 0.3 for thicker ones.
  float row = floor(aPos.y * 14.0);
  float inked = step(fract(aPos.y * 14.0), 0.3) * step(0.12, hash(row + 3.0));
  // The page is as wide as the figure is at this height, so the lines run
  // edge to edge on the shoulders as well as on the head. pageHalf follows
  // the bust's outline in shapes.ts (head 0.4, neck, then the shoulder slope
  // out to 1.0); if the proportions there change, change it here too.
  float belowChin = CHIN - aPos.y;
  float pageHalf = max(
    0.4 * smoothstep(0.1, -0.05, belowChin),
    clamp(0.16 + (belowChin - 0.1) * 1.9, 0.2, 1.0)
  );
  // 0 at the left margin, 1 at the right; each line stops at its own length.
  // On the body the page is flat. On the head it WRAPS: measured by angle
  // round the skull, a little past each ear, so when the head turns the
  // side that comes into view is already written on.
  float across = mix(aPos.x / (pageHalf * 1.8), around / 3.7, head) + 0.5;
  float text = inked * step(0.0, across) * step(across, 0.7 + 0.3 * hash(row));
  // Likewise the head's lines are not limited to the surface facing out.
  float page = mix(front, smoothstep(-0.45, 0.0, n0.z), head);
  // One pass takes about 3.5s: the beam runs from the crown to below the
  // base in the first 60%, then the whole written page holds for the rest
  // before it clears and the beam starts again.
  float pass = min(fract(uTime * 0.28) / 0.6, 1.0);
  float beamY = 1.15 - pass * 2.4;
  float beam = exp(-pow((aPos.y - beamY) * 14.0, 2.0));
  // The body faces the viewer flatter than the head and sits in the dim
  // hem, so its lines are written brighter to read as strongly as the head's.
  // Kept low on purpose: the lines are a texture on the figure, not a sign.
  float ink = mix(0.62, 0.34, head);
  glow += uRows * page * (text * smoothstep(beamY, beamY + 0.05, aPos.y) * ink + beam * 0.5);

  // ANALYSE — columns rising and falling, each with a bright cap.
  float cell = aPos.x * 8.0 + 0.5;
  float level = -1.0 + (0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * 1.6 + hash(floor(cell)) * 6.283))) * 2.0;
  float inColumn = step(0.18, fract(cell));
  float cap = exp(-pow((aPos.y - level) * 18.0, 2.0));
  glow += uBars * front * inColumn * (step(aPos.y, level) * 0.4 + cap * 0.9);

  // VOICE — sound enters at both sides of the head: a bright point where
  // each ear would be, and rings that spread from them, meet across the
  // face, and run down into the shoulders. They are always faintly there;
  // loudness brightens them and raises them off the surface.
  float heard = distance(vec3(abs(aPos.x), aPos.yz), vec3(0.34, CHIN + 0.5, 0.0));
  float spread = pow(0.5 + 0.5 * sin(heard * 26.0 - uTime * 6.0), 4.0) * exp(-heard * 0.9);
  float entry = exp(-heard * heard * 40.0);
  glow += uVoice * (spread * (1.1 + uLevel * 1.5) + entry * (0.4 + uLevel * 0.9));
  lift += uVoice * spread * uLevel * 0.08;

  // READING — the eyes. They open from a closed line, blink now and then,
  // and jump along a line of text the way reading eyes do: a few quick stops
  // left to right, then back.
  //
  // THEY ARE MADE OF THE HEAD, NOT LAID ON IT. Three things do that: the
  // surface's own grains near each eye are drawn in to it, leaving the socket
  // around it thinner and set back; the eye's own grains are the same size
  // and no brighter than a lit patch of surface; and the light spills onto
  // the face around it.
  float blinkAt = fract(uTime * 0.23);
  float shut = smoothstep(0.0, 0.03, blinkAt) * (1.0 - smoothstep(0.03, 0.09, blinkAt));
  float open = uEyes * (1.0 - 0.93 * shut);
  float stop = floor(fract(uTime * 0.42) * 5.0) / 4.0;
  float gaze = (stop - 0.5) * 0.05 * uEyes;
  vec3 home = aPos;
  if (isEye > 0.5) {
    home.y = EYE.y + (home.y - EYE.y) * open;
    home.x += gaze;
  }
  float eyeSide = sign(aPos.x - gaze + 0.0001);
  vec2 fromEye = vec2(abs(aPos.x - gaze) - EYE.x, aPos.y - EYE.y);
  // Both falloffs are measured in eye sizes, so they follow EYE when the
  // eyes are resized in shapes.ts.
  vec2 eyeSq = EYE_HALF * EYE_HALF;
  float halo = exp(-(fromEye.x * fromEye.x / (3.2 * eyeSq.x) + fromEye.y * fromEye.y / (10.0 * eyeSq.y)));
  float drawn = open * exp(-(fromEye.x * fromEye.x / (2.0 * eyeSq.x) + fromEye.y * fromEye.y / (4.4 * eyeSq.y))) * front * head * surface;
  // Toward the nearest point of the eye's centre line.
  float lineX = clamp(fromEye.x, -EYE_HALF.x * 0.8, EYE_HALF.x * 0.8);
  // THE BRIDGE STAYS WHOLE. Grains are drawn in from above, below and the
  // outer side of each eye, never from the space between the two: taking
  // them from there left a bare strip down the middle of the face. That
  // space is lit a little instead, so the eyes read as set in one brow.
  float outer = smoothstep(EYE.x - 1.7 * EYE_HALF.x, EYE.x - 0.9 * EYE_HALF.x, abs(aPos.x - gaze));
  float bridge = exp(-(aPos.x * aPos.x / (0.5 * EYE.x * EYE.x) + fromEye.y * fromEye.y / (14.0 * eyeSq.y)));
  home.x += eyeSide * (lineX - fromEye.x) * drawn * 0.55 * outer;
  home.y -= fromEye.y * drawn * 0.55 * outer;
  glow += drawn * 0.7 + open * (halo * 0.45 + bridge * 0.22) * front * head * surface;
  lift -= open * halo * outer * front * head * 0.03;
  // An eye is brightest along its middle and thins out to its lids and
  // corners.
  vec2 inEye = vec2(abs(aPos.x) - EYE.x, aPos.y - EYE.y) / EYE_HALF;
  float core = exp(-(inEye.x * inEye.x * 1.1 + inEye.y * inEye.y * 2.6));

  // SPEAKING — a voice line where a mouth would be: thin at rest, opening
  // into a waveform with each syllable of a made-up voice.
  //
  // TWO WAYS TO DRIVE IT. Left alone (uMouth.x below 0, as in the lab) it
  // babbles to itself as a waveform. When the page is saying real words
  // (conversation mode) it passes each letter's mouth shape in uMouth and the
  // line becomes a MOUTH.
  //
  // THE MOUTH IS SMALL AND QUIET ON PURPOSE: a short, faint slit with pointed
  // corners that parts a little for vowels and shuts for m/b/p. No lips, no
  // outline. Anything bigger reads as a cartoon. The three numbers to tune:
  // 0.085 its half-width, 0.024 how far it opens, 0.6 how bright it is.
  float spoken = step(0.0, uMouth.x);
  float babble = abs(sin(uTime * 7.0) * sin(uTime * 2.3 + 1.0)) * (0.6 + 0.4 * sin(uTime * 13.0));
  float mouthHalf = mix(0.21, 0.085 * mix(1.0, uMouth.y, 0.35), spoken);
  float mouthX = aPos.x / mouthHalf;
  float lips = max(0.0, 1.0 - abs(mouthX));
  float waveform = (0.01 + 0.075 * babble * abs(sin(aPos.x * 46.0 + uTime * 9.0))) * lips;
  float slit = (0.005 + 0.024 * max(uMouth.x, 0.0)) * max(0.0, 1.0 - mouthX * mouthX);
  float wave = mix(waveform, slit, spoken);
  float mouthY = abs(aPos.y - (CHIN + 0.3));
  glow += uSpeak * step(mouthY, wave) * front * surface * mix(1.3, 0.6, spoken);

  // ERROR — the figure is cut into slices, and a few at a time slip
  // sideways and flare, several times a second.
  float slice = floor(aPos.y * 16.0);
  float beat = floor(uTime * 7.0);
  float slip = (hash(slice + beat * 1.7) - 0.5) * step(0.72, hash(slice * 3.1 + beat));
  home.x += uGlitch * slip * 0.22 * surface;
  glow += uGlitch * abs(slip) * 0.9;

  // ASLEEP — a slow swell, in and out. (The dimming is in the lighting.)
  home *= 1.0 + uSleep * 0.012 * sin(uTime * 1.2);

  // STREAMING — about a third of the grains on the sides of the head keep
  // leaving it: out sideways, lifting and fading as they go, then starting
  // again from the surface.
  float leaving = uShed * step(aSeed.x, 0.32) * head * surface * smoothstep(0.1, 0.3, abs(aPos.x));
  float trip = fract(uTime * 0.25 + aSeed.y);
  home += leaving * 0.9 * vec3(
    sign(aPos.x) * trip * (0.5 + aSeed.z),
    trip * trip * 0.35 + (aSeed.z - 0.5) * trip * 0.3,
    (aSeed.x - 0.16) * trip
  );
  glow += leaving * (1.0 - trip) * 0.6;
  float fade = 1.0 - leaving * trip;

  // HALO — ONE ring floating above the head, drawn solid.
  //
  // The ring is a circle about a tipped axis that slowly swings round the
  // head's upright, so its low side travels around the head. Its particles
  // are packed far closer than their own size, which is what makes it a
  // filled band of light and not a string of dots.
  //
  // Two things tie it to the head instead of leaving it pasted on top: the
  // part that passes behind the head is hidden by it, and the ring lights
  // the grains of the head it passes close to.
  //
  // uHaloStyle picks the variation (see HALO_STYLES in states.ts):
  //   0 band   a thin solid ring, tipped, swinging round
  //   1 disc   a wide flat plate with grooves, like a planet's ring
  //   2 comet  one bright arc running round, thick at the head, thin behind
  //   3 crown  a small level ring floating just above the head
  float isDisc = step(0.5, uHaloStyle) * step(uHaloStyle, 1.5);
  float isComet = step(1.5, uHaloStyle) * step(uHaloStyle, 2.5);
  float isCrown = step(2.5, uHaloStyle);
  float ringTip = 0.22 - 0.02 * isDisc - 0.14 * isCrown;
  float ringSwing = uTime * (0.45 - 0.15 * isDisc - 0.2 * isComet - 0.15 * isCrown);
  vec3 ringAxis = vec3(sin(ringTip) * cos(ringSwing), cos(ringTip), sin(ringTip) * sin(ringSwing));
  vec3 ringU = normalize(cross(vec3(0.0, 1.0, 0.0), ringAxis));
  vec3 ringV = cross(ringAxis, ringU);
  // ABOVE THE HEAD, ALWAYS. The crown is at CHIN + 1.0; the ring's centre is
  // high enough, and its tip shallow enough, that its low side still clears
  // it. A ring that dips across the face reads as cutting through the head.
  vec3 ringC = vec3(0.0, CHIN + 1.17 + 0.04 * isDisc + 0.03 * isCrown + 0.015 * sin(uTime * 0.9), 0.0);
  float ringR = uHalo * (0.42 + 0.08 * isDisc - 0.15 * isCrown);
  float ringHalf = 0.016 + 0.08 * isDisc - 0.004 * isCrown;   // half the band's width
  float cometSpeed = 0.32;

  // The light the ring throws on the head.
  vec3 fromRing = aPos - ringC;
  float off = dot(fromRing, ringAxis);
  vec3 inPlane = fromRing - off * ringAxis;
  float gap = max(abs(length(inPlane) - ringR) - ringHalf, 0.0);
  float shine = exp(-(gap * gap + off * off) / 0.03);
  float castTail = pow(fract(atan(dot(inPlane, ringV), dot(inPlane, ringU)) / 6.283 - uTime * cometSpeed), 2.5);
  glow += uHalo * surface * shine * mix(0.45, 1.3 * castTail, isComet);

  float trail = 0.0;
  if (isRing > 0.5) {
    float angle = aSeed.x * 6.283;
    float across = aSeed.y * 2.0 - 1.0;              // -1 inner edge, 1 outer
    float run = fract(aSeed.x - uTime * cometSpeed);
    float tail = pow(run, 2.5);
    // The comet thins toward its tail, and its head is rounded off, not cut.
    float width = ringHalf * mix(1.0, (0.25 + 1.5 * tail) * sqrt(smoothstep(1.0, 0.965, run)), isComet);
    float radius = ringR + uHalo * across * width;
    home = ringC
      + radius * (cos(angle) * ringU + sin(angle) * ringV)
      + ringAxis * (aSeed.z - 0.5) * 0.008;

    // Soft at both edges, full in the middle.
    float body = 1.0 - across * across;
    float band = body * (0.7 + 0.2 * sin(angle - uTime * 1.1));
    // The disc is a translucent plate: dimmer, brightest at its inner edge,
    // cut by a few dark grooves.
    float groove = smoothstep(-0.2, 0.3, sin(across * 11.0 + 1.0));
    float disc = (0.05 + 0.17 * groove) * (1.0 - 0.45 * aSeed.y) * smoothstep(1.0, 0.8, abs(across));
    float comet = body * (0.04 + 1.5 * tail);
    float crown = body * (0.8 + 0.15 * sin(uTime * 1.6));
    trail = uHalo * mix(mix(mix(band, disc, isDisc), comet, isComet), crown, isCrown);

    // BEHIND THE HEAD. The head is close to an upright egg; a ring particle
    // behind it and inside its outline is not drawn. Away from the head the
    // far side is only dimmed, which is what gives the ring depth.
    vec2 inHead = vec2(home.x / 0.48, (home.y - CHIN - 0.52) / 0.56);
    float hidden = smoothstep(0.02, -0.06, home.z) * smoothstep(1.0, 0.86, dot(inHead, inHead));
    trail *= (1.0 - hidden) * mix(0.55, 1.0, smoothstep(-0.3, 0.2, home.z));
  }

  // LIMBS. An arm is a tube along a curve from the shoulder to the hand; the
  // hand is a knot of grains at its end that can run out into a line, a ring
  // or dust. Both are placed here, from the rig, in the figure's own units
  // but in screen space: they are not turned with the head or body, so a hand
  // lands exactly on the pixel the page aimed it at. Only the shoulder moves
  // with the body.
  float side = aArm.z;
  float sx = 1.0 - 2.0 * side;
  vec4 armA = mix(uArmA0, uArmA1, side);
  vec4 armB = mix(uArmB0, uArmB1, side);
  vec4 armC = mix(uArmC0, uArmC1, side);
  vec4 armR = mix(uRect0, uRect1, side);
  vec2 shoulder = turn(vec3(sx * 0.8, CHIN - 0.66, 0.0), uBody).xy;
  // At rest the hands hang a little out from the body, down in the hem where
  // the figure fades away: the arms are there, but they read as its sides.
  vec2 restHand = shoulder + vec2(sx * 0.12, -1.1);
  vec2 hand = mix(restHand, armA.xy, armA.z);
  vec2 limb = hand - shoulder;
  float reachLen = max(length(limb), 0.0001);
  vec2 outward = vec2(-limb.y, limb.x) / reachLen * sx;
  vec2 elbow = (shoulder + hand) * 0.5 + outward * mix(0.06, armA.w, armA.z) * reachLen;
  float along = aArm.x;
  vec2 spine = mix(mix(shoulder, elbow, along), mix(elbow, hand, along), along);
  vec2 heading = normalize(mix(elbow - shoulder, hand - elbow, along) + 0.00001);
  vec2 sideways = vec2(-heading.y, heading.x);
  float phi = aArm.y * 6.283;
  float girth = mix(0.075, 0.05, along);
  vec3 tubeP = vec3(spine + sideways * cos(phi) * girth, 0.05 + sin(phi) * girth);
  vec3 tubeN = vec3(sideways * cos(phi), sin(phi));

  // The hand, and what its grains can become.
  vec3 knotDir = normalize(aSeed - 0.5 + 0.0001);
  vec3 knot = knotDir * 0.05 * pow(aArm.y, 0.33);
  vec2 handP = hand + knot.xy;
  // A LINE, growing out from the hand: a bright core a couple of pixels
  // thick, with a quarter of the grains spread wider as a soft glow.
  float dusty = step(0.45, aSeed.x) * armC.x;
  float lineW = smoothstep(along * 0.5, along * 0.5 + 0.5, armB.z) * (1.0 - dusty);
  vec2 run = armB.xy - hand;
  vec2 runN = vec2(-run.y, run.x) / max(length(run), 0.0001);
  float glowGrain = step(aSeed.z, 0.25);
  vec2 lineP = hand + run * along + runN * (aArm.y - 0.5) * uPx * mix(2.2, 16.0, glowGrain);
  // A RING round a rectangle, filled from the hand round in both senses of
  // the word: grains near the start of the loop leave first.
  float ringW = smoothstep(along * 0.6, along * 0.6 + 0.4, armB.w);
  vec2 ringP = roundRect(along + 0.01 * sin(uTime * 0.6), armR, 10.0 * uPx)
    + (vec2(aArm.y, aSeed.z) - 0.5) * uPx * 4.0;
  // DUST, puffing off the hand and drifting back and up as it fades.
  float age = fract(uTime * 1.3 + aSeed.y * 5.0);
  vec2 puff = (vec2(aSeed.z, aArm.y) - 0.5) * 2.0;
  vec2 dustP = hand + (puff * 14.0 + vec2(-22.0, 12.0) * age) * age * uPx;
  vec2 extP = mix(mix(handP, lineP, lineW), ringP, ringW);
  extP = mix(extP, dustP, dusty);

  // Idle drift: each particle wanders a hair around its place, so the figure
  // is never perfectly still.
  vec3 drift = vec3(
    sin(uTime * (0.5 + aSeed.x) + aSeed.y * 6.283),
    cos(uTime * (0.4 + aSeed.y) + aSeed.z * 6.283),
    sin(uTime * (0.45 + aSeed.z) + aSeed.x * 6.283)
  );
  vec3 p = home + (drift * 0.007 + n0 * lift) * surface;

  // POSE. The head turns about the base of the neck, and the turn fades out
  // down the neck so it bends instead of shearing. Then the whole figure
  // turns, a little, with it.
  float bend = smoothstep(-0.05, 0.3, hy);
  vec3 pivot = vec3(0.0, CHIN + 0.02, 0.0);
  p = turn(p - pivot, uHead * bend);
  vec3 n = turn(n0, uHead * bend);
  // The tilt is the gesture that reads on a head with no face: a turn of a
  // featureless egg is nearly invisible, a tilt is not.
  float cr = cos(uRoll * bend);
  float sr = sin(uRoll * bend);
  p = vec3(cr * p.x - sr * p.y, sr * p.x + cr * p.y, p.z) + pivot;
  n = vec3(cr * n.x - sr * n.y, sr * n.x + cr * n.y, n.z);
  p = turn(p, uBody);
  n = turn(n, uBody);

  // Limbs replace all of that with their own place. aPos is where the
  // springs have them, which is the origin once they have arrived, so the
  // arms assemble out of the dust with the rest of the figure.
  vec3 limbP = mix(tubeP + vec3(drift.xy * 0.004, 0.0), vec3(extP, knot.z * (1.0 - max(lineW, ringW))), isHand) + aPos;
  p = mix(p, limbP, isLimb);
  n = mix(n, mix(tubeN, knotDir, isHand), isLimb);

  // THE GREETING is elastic. Each word stretches and springs back as it lands,
  // a ripple running through it from left to right, then never quite settles.
  float wordOn = uWord * surface;
  float landed = max(uWordAge - 0.3 - (aPos.x + 1.4) * 0.13, 0.0);
  float spring = exp(-2.3 * landed) * sin(9.5 * landed);
  float swing = uTime * 3.6 - aPos.x * 1.9;
  float bob = sin(swing) + 0.3 * sin(swing * 2.0 + 0.6);
  p.y = p.y * (1.0 + wordOn * (0.05 * bob + 0.2 * spring)) + wordOn * (0.03 * bob + 0.08 * spring);
  p.x *= 1.0 - wordOn * (0.012 * sin(uTime * 3.6) + 0.05 * spring);

  // ICONS. Some of the body's grains leave it, each in its own time, and
  // gather into solid objects circling the figure. The circle is tipped
  // toward the viewer: it passes low in front of the chest and high behind the
  // head, which hides it.
  // Each object sways as it goes, so its thickness is always seen.
  float iconTurn = fract(aSeed.y * 3.7 + aSeed.z);
  float iconW = step(0.0, aIcon.w) * smoothstep(0.0, 1.0, clamp(uIcons * 1.5 - iconTurn * 0.5, 0.0, 1.0));
  // A place on the circle of 2 is the middle of it.
  float middle = step(1.5, aIcon.w);
  float orbit = aIcon.w * 6.283 + uOrbit;
  vec2 iconSpin = mix(vec2(0.62 * sin(uTime * 1.1 + aIcon.w * 9.0), 0.42), vec2(0.34 * sin(uTime * 0.8), 0.2) + uHead * 0.9, middle);
  // Each leans to its own side, like things thrown in the air.
  float lean = (0.34 * sin(aIcon.w * 47.0 + 0.6) + 0.08 * sin(uTime * 0.9 + aIcon.w * 30.0)) * (1.0 - middle);
  mat2 tilt = mat2(cos(lean), sin(lean), -sin(lean), cos(lean));
  // With no figure to go round they are larger, and their circle, seen more
  // from the front, fills its place and leans toward the cursor.
  float iconSize = mix(mix(ALONE_SIZE, CENTER_SIZE, middle), ICON_SIZE, uBust);
  float circleTilt = mix(${RING_TILT.toFixed(4)}, ORBIT_TILT, uBust);
  vec3 iconP = vec3(sin(orbit), -sin(circleTilt) * cos(orbit), cos(circleTilt) * cos(orbit)) * mix(0.88, ORBIT_RADIUS, uBust) * (1.0 - middle);
  iconP = turn(iconP, uHead * 0.9 * (1.0 - uBust));
  // Seen in perspective the circle hangs a little low: its middle goes with it.
  iconP.y -= 0.07 * middle * (1.0 - uBust);
  iconP.y += (CHIN + 0.44) * uBust + 0.02 * sin(uTime * 1.7 + aIcon.w * 20.0);
  iconP += turn(vec3(tilt * aIcon.xy, (0.5 - aIcon.z) * ICON_DEPTH) * iconSize, iconSpin) + drift * mix(0.0008, 0.005, uBust);
  vec3 iconN = turn(vec3(tilt * aIconNor.xy, aIconNor.z), iconSpin);
  // In flight they swing round the body and spread, instead of sliding straight.
  float flight = 4.0 * iconW * (1.0 - iconW);
  p = mix(p, iconP, iconW);
  p += flight * (vec3(-cos(orbit), 0.15, sin(orbit)) * 0.22 + (aSeed - 0.5) * 0.35);

  // TRAVEL. Wherever a grain is, in the body or in an icon, it swirls off to
  // its place on the large icon.
  float leave = surface * smoothstep(0.0, 1.0, clamp(uTravel.x * 1.5 - iconTurn * 0.5, 0.0, 1.0));
  float landTurn = fract(aSeed.x * 5.3 + aSeed.z);
  float land = surface * smoothstep(0.0, 1.0, clamp(uTravel.y * 1.5 - landTurn * 0.5, 0.0, 1.0));
  vec2 bigSpin = vec2(uTravel.w, ${TRAVEL_PITCH});
  vec3 bigP = vec3(uBig.xy, 0.0) + turn(vec3(aBig.xy, (0.5 - aBig.z) * ${TRAVEL_DEPTH}) * uBig.z, bigSpin);
  vec3 bigN = turn(vec3(aBig.w, aFar.xy), bigSpin);
  float rush = 4.0 * leave * (1.0 - leave);
  vec2 fromBig = p.xy - uBig.xy;
  p = mix(p, bigP, leave) + rush * (vec3(-fromBig.y, fromBig.x, 0.0) * 0.45 + (aSeed - 0.5) * 0.9);

  // HOLDING SOMETHING. The bust keeps its resting shape (head, neck and
  // sloped shoulders untouched) and sits with its cut line on the box's top
  // edge. Two things make the box read as inside the body rather than set
  // under it:
  //   1. THE SIDES CURVE OUT INTO THE EDGE. Over the last FILLET_Y above the
  //      edge the body widens along a quarter ellipse, FILLET_X at the edge,
  //      so each side bends out and lands flat on the box like a fillet.
  //      The whole width is stretched, not just the outline, so the body
  //      stays solid.
  //   2. THE BODY CARRIES ON INTO THE BOX. The band of the bust just below
  //      the cut (SINK deep) is not taken for the frame; it stays where it is
  //      and fades out in the hem, so the body runs on past the edge.
  //      (The frame's top edge is dimmed under the body for the same reason:
  //      see hugUnder below.)
  // BUST_HALF is the bust's half width at the cut, in shape units.
  const float FILLET_X = 0.4;
  const float FILLET_Y = 0.26;
  const float BUST_HALF = 1.1;
  float filletU = clamp(1.0 - (p.y - HUG_CUT) / FILLET_Y, 0.0, 1.0);
  float flare = FILLET_X * (1.0 - sqrt(1.0 - filletU * filletU));
  p.x *= 1.0 + flare / BUST_HALF * surface * (1.0 - isLimb) * uHugOn.x;

  float persp = CAMERA / (CAMERA - p.z);
  vec2 screen = p.xy * persp;

  // THE GREETING may stand away from the figure. Each grain crosses over in its
  // own time, the same as it joins its icon in, on a slight curve.
  float hop = smoothstep(0.0, 1.0, clamp(uWordAt.z * 1.5 - iconTurn * 0.5, 0.0, 1.0));
  float crossing = 4.0 * hop * (1.0 - hop) * min(length(uWordAt.xy), 1.0);
  screen += (uWordAt.xy * (1.0 - hop) + crossing * (aSeed.xz - 0.5) * vec2(0.5, 0.7)) * (1.0 - leave);

  // THE HUG. The figure pours part of itself round a rectangle on the page
  // (the chat box, then the document) and holds it inside its own body.
  // Everything below the shoulder line goes, and so does about a quarter of
  // the head and shoulders, so the figure visibly thins as the frame fills.
  //
  // IT HAS TO READ AS ONE BODY, and four things do that. Each grain leaves
  // from where it is on the figure, drops to the top edge beneath it and
  // runs along the edge to its place, so the frame is seen streaming out of
  // the body. The grains never stop: they keep flowing from under the neck
  // down both sides, as if the body were feeding it. The shoulders carry on
  // as they are, resting on the top edge. And the frame glows inward,
  // over the thing it holds.
  float hugPick = fract(aSeed.x * 17.3 + aSeed.y * 5.1);
  float hugGrain = surface * max(step(aPos.y, HUG_CUT - HUG_SINK), step(hugPick, 0.26));
  vec2 hugMid = vec2(uHug.x + uHug.z, uHug.y + uHug.w) * 0.5;
  vec2 hugHalf = max(vec2(uHug.z - uHug.x, uHug.y - uHug.w) * 0.5, vec2(0.0001));
  float hugK = min(uHugFlow.z, min(hugHalf.x, hugHalf.y));
  float hugPer = 4.0 * (hugHalf.x - hugK) + 4.0 * (hugHalf.y - hugK) + 6.2832 * hugK;
  // roundRect starts at the middle of the left side; this is the top middle.
  float hugTop = ((hugHalf.y - hugK) + 1.5708 * hugK + (hugHalf.x - hugK)) / hugPer;
  // Each grain has its own turn to leave, so the frame fills as a stream.
  float hugTurn = fract(aSeed.y * 3.7 + aSeed.z);
  float hugGo = clamp(uHugOn.x * 1.6 - hugTurn * 0.6, 0.0, 1.0);
  // How far round it is: 0 at the top middle, 1 at the bottom middle. It
  // starts under where the grain was on the body, and its place drifts on.
  float hugSide = mix(-1.0, 1.0, step(0.0, aPos.x));
  float hugFrom = clamp(abs(aPos.x) / (hugPer * 0.5), 0.0, 1.0);
  // HELD STILL OR FLOWING. While the user types the frame is still, so it
  // never pulls the eye from the words; it flows once there is work to do.
  // The flow is a phase the engine advances, so it can stop and restart
  // without a jump.
  float hugTo = fract(abs(aSeed.x - 0.5) * 2.0 + uHugFlow.y * 0.016);
  float hugFar = mix(hugFrom, hugTo, smoothstep(0.25, 1.0, hugGo));
  float hugW = hugGrain * smoothstep(0.0, 0.3, hugGo);
  // A fine bright core, and four grains in ten spread wider as its glow.
  float hugSoft = step(aSeed.z, 0.4);
  vec2 hugJit = vec2(sin(aSeed.y * 91.7), cos(aSeed.y * 57.3)) * fract(aSeed.z * 7.31);
  vec2 hugP = roundRect(hugTop + hugSide * hugFar * 0.5, uHug, uHugFlow.z);
  // The glow falls inward, over what is held.
  vec2 hugQ = (hugP - hugMid) / hugHalf;
  float hugUpright = step(abs(hugQ.y), abs(hugQ.x));
  vec2 hugIn = -mix(vec2(0.0, sign(hugQ.y)), vec2(sign(hugQ.x), 0.0), hugUpright);
  // Not along the top: that edge is where the body meets the box, and
  // anything below it sits on the content (a document's bar, the words).
  hugIn *= mix(1.0, 0.0, (1.0 - hugUpright) * step(0.0, hugQ.y));
  float hugDeep = fract(aSeed.z * 23.7);
  hugDeep *= hugDeep;
  // Still, the frame is a fine line on the box's edge with a soft glow just
  // inside it; flowing, it loosens and its glow reaches further in.
  hugP += (hugJit * mix(1.4, mix(3.5, 7.0, uHugFlow.x), hugSoft) + drift.xy * 1.2 * uHugFlow.x
    + hugIn * hugSoft * hugDeep * mix(16.0, 24.0, uHugFlow.x)) * uPx;
  // THE SCAN. Some of the frame's grains leave it for a line across the
  // rectangle that the page moves down as it reads; a few trail above it.
  float scanW = uHugOn.y * step(0.84, aSeed.z);
  float scanWake = step(aSeed.y, 0.45) * fract(aSeed.y * 13.7);
  vec2 scanP = vec2(mix(uHug.x, uHug.z, fract(aSeed.x * 3.0 + aSeed.y)), uHugOn.z)
    + vec2(0.0, (hugJit.y * 1.2 + scanWake * 30.0) * uPx);
  hugP = mix(hugP, scanP, scanW);
  screen = mix(screen, hugP, hugW);

  // FORM: half the grains write the block's text, the other half are the
  // cushion it stands on. There aFar.x is 1, aFar.y how far round they are, and
  // aBig the way out of the surface. The cushion quivers a little.
  float isEdge = uForm * aFar.x;
  vec2 spot = aFar.zw + isEdge * (aBig.xy * uPx * 3.5 * sin(uTime * 1.8 - aFar.y * 12.566) + drift.xy * uPx * 0.3);
  screen = mix(screen, spot, land) + 4.0 * land * (1.0 - land) * (aSeed.xy - 0.5) * 0.5;

  // POINTER. Particles part around the cursor and light up near it.
  vec2 away = screen - uPointer.xy;
  float near = exp(-dot(away, away) * 14.0) * uPointer.z * (1.0 - isLimb);
  screen += normalize(away + 0.0001) * near * 0.09;

  // Scrolling sends the bust to the dock. A link sends the big icon
  // there instead. Both land on exactly the grains the button will draw.
  float dockDot = surface * step(0.001, aArm.x);
  float journey = 0.0;
  if (uDock.w > 0.0) {
    float delay = 0.32 * iconTurn + 0.12 * clamp(0.5 - (screen.x - uBig.x * leave), 0.0, 1.0);
    journey = smoothstep(delay, delay + 0.56, uDock.w);
    vec2 end = uDock.xy + (aArm.xy - 0.5) * vec2(1.0, -1.0) * uDock.z * dockDot;
    float arc = 4.0 * journey * (1.0 - journey);
    // On wide screens pass below the text. When the copy sits below the
    // figure instead, head for the right margin first, then turn down.
    float bend = smoothstep(0.0, 0.7, journey);
    float narrow = 1.0 - smoothstep(1.95, 2.50, uDock.x);
    vec2 spread = (aSeed.xy - 0.5) * vec2(0.50, 0.56 - 0.42 * bend) + drift.xy * 0.05;
    screen.x = mix(screen.x, end.x, mix(journey, 1.0, narrow * bend));
    screen.y = mix(screen.y, end.y, mix(journey, 1.0, (1.0 - narrow) * bend));
    screen += arc * (spread + vec2(0.0, mix(-0.30, 0.58, narrow)));
  }
  gl_Position = vec4(uCenter + screen * uScale, 0.0, 1.0);

  // LIGHTING. A black, glossy solid: nearly dark where the surface faces the
  // viewer, bright along the rim where it turns away, with one soft key light
  // from above-left. Surfaces facing away from the camera are almost culled,
  // which is what makes a cloud of points read as a solid.
  vec3 toCamera = normalize(vec3(-p.xy, CAMERA - p.z));
  float facing = dot(n, toCamera);
  float rim = pow(1.0 - clamp(abs(facing), 0.0, 1.0), 2.4);
  float key = max(dot(n, normalize(vec3(-0.5, 0.8, 0.55))), 0.0);
  // A faint bounce from below and in front. It lights only surfaces that
  // face downward — the underside of the jaw — which is what separates the
  // chin from the neck behind it.
  float bounce = max(dot(n, normalize(vec3(0.0, -0.85, 0.5))), 0.0);
  float light = 0.07 + 0.45 * key * key + 1.1 * rim + 0.7 * pow(bounce, 3.0);
  // While a pattern is showing, the rest of the surface steps back for it.
  light *= 1.0 - 0.3 * max(max(uGrid, uRows), max(uBars, max(uThink, max(uVoice, uEyes))));
  light += glow + near * 0.45;
  // A feature gives its own light and takes none from the scene: dark until
  // its state is on, then full.
  light = mix(light, 0.8 * open * core, isEye);
  // Asleep: most of the light goes out, and what is left breathes.
  light *= mix(1.0, 0.3 + 0.14 * sin(uTime * 1.2), uSleep);
  light *= fade;
  light *= mix(0.1, 1.0, smoothstep(-0.2, 0.15, facing));
  // THE HEM. The body does not end at an edge: from the chest down it fades
  // steadily into the dark, and is gone before the surface stops.
  // An arm fades into the hem like the body does while it hangs, and stops
  // fading as it reaches out.
  float hemY = mix(aPos.y, mix(tubeP.y, hand.y, isHand), isLimb);
  float hem = smoothstep(-1.0, -0.3, hemY);
  // REVIEW writes on the whole body, so there the hem starts much lower:
  // the chest and stomach stay lit and only the last strip fades out.
  hem = mix(hem, smoothstep(-0.92, -0.62, hemY), uRows);
  // A HANGING ARM IS NOT DRAWN AT ALL. It lies inside the body's outline,
  // where its lit edges showed as stray vertical lines on the chest; it
  // fades in over the first quarter of a reach instead.
  // HOLDING, the body is lit down to the box's edge, so the curve where it
  // meets the box is seen; below the edge it fades out in a soft half oval
  // (full at the middle of the edge, gone at the sides and HUG_SINK down),
  // so the part inside the box has no hard sides.
  float heldDepth = (HUG_CUT - p.y) / HUG_SINK;
  float heldOval = length(vec2(p.x / (BUST_HALF + FILLET_X), max(heldDepth, 0.0)));
  float heldHem = mix(mix(0.6, 1.0, smoothstep(HUG_CUT, HUG_CUT + 0.3, hemY)),
    0.6 * (1.0 - smoothstep(0.15, 1.0, heldOval)), step(0.0, heldDepth));
  hem = mix(hem, max(hem * step(heldDepth, 0.0), heldHem), uHugOn.x * surface);
  float reaching = smoothstep(0.0, 0.25, armA.z);
  light *= mix(hem, mix(hem, 1.0, armA.z) * reaching, isLimb);
  light *= 0.85 + 0.15 * sin(uTime * 1.3 + aSeed.x * 40.0);
  // THE GREETING is flat light: none of the bust's shading or hem applies.
  light = mix(light * uShow, (0.75 + 0.2 * sin(uTime * 1.3 + aSeed.x * 40.0)) * uDensity + near * 0.3, uWord * surface);
  // AN ICON is lit as a solid, from above-left like the bust, with the
  // greeting's grain. Skin that faces away is not drawn, nor is anything
  // behind the head.
  float iconKey = max(dot(iconN, normalize(vec3(-0.5, 0.8, 0.55))), 0.0);
  // Compared as seen, after perspective, with the head's own outline (the same
  // egg as hx in section(); if the head changes there, change it here too).
  vec2 iconSeen = iconP.xy * CAMERA / (CAMERA - iconP.z);
  float headT = (iconSeen.y - CHIN - 0.5) / 0.5;
  float headHalf = 0.37 * sqrt(max(1.0 - headT * headT, 0.0)) * (1.0 + 0.3 * headT);
  float iconHidden = uBust * smoothstep(0.02, -0.06, iconP.z) * smoothstep(0.015, -0.005, abs(iconSeen.x) - headHalf) * step(abs(headT), 1.0);
  float iconRim = pow(1.0 - clamp(iconN.z, 0.0, 1.0), 2.4);
  float iconLight = smoothstep(0.0, 0.12, iconN.z) * ICON_GAIN * (0.07 + 0.45 * iconKey * iconKey + mix(1.7, 1.1, uBust) * iconRim)
    * (0.85 + 0.2 * sin(uTime * 1.3 + aSeed.x * 40.0)) * mix(mix(0.85, 0.6, uBust), 1.0, smoothstep(-0.8, 0.3, iconP.z));
  // Fewer, stronger grains on the flat face; every grain of the edges (see FACE_DENSITY).
  float iconFace = step(0.95, aIconNor.z);
  float shown = mix(1.0, step(fract(aSeed.x * 7.13 + aSeed.y), mix(uKeep.x, uKeep.z, middle)) * FACE_BOOST, iconFace);
  light = mix(light, iconLight * (1.0 - iconHidden) * uDensity * shown, iconW);
  // The rings are light themselves: not shaded, not hidden by facing.
  light = mix(light, trail, isRing);
  // Grains pile up when the figure is drawn small; each gives less light.
  light *= mix(uDensity, 1.0, isHand);
  // A hand that has become something else is light too: a line with a
  // bright core and a soft glow, a ring that breathes, dust that fades out.
  float lineLight = mix(0.85, 0.16, glowGrain);
  float ringLight = 0.42 + 0.2 * sin(uTime * 2.2 + along * 18.0);
  // A resting hand packs thousands of grains into a knot; each gives a
  // fraction of the light, or the hand would be a white disc.
  float handLight = mix(light * 0.22, mix(lineLight, ringLight, ringW), max(lineW, ringW));
  handLight = mix(handLight, (1.0 - age) * 0.75, dusty);
  light = mix(light, handLight, isHand);

  // The frame is light, not surface: a slow wave runs from the shoulders
  // round to the bottom. A long frame has fewer grains to the pixel, so each
  // gives more. Grains still on their way are brighter, which is what shows
  // the stream; where the flow wraps from the bottom back to the top they
  // fade out and in.
  float hugDense = clamp(hugPer / uPx / 2400.0, 0.3, 1.8) * uHugGain;
  float hugLight = (0.3 + 0.18 * uHugFlow.x * sin(hugFar * 16.0 - uHugFlow.y * 2.2)) * mix(1.0, 0.3 * (1.0 - hugDeep), hugSoft) * hugDense;
  // Where the flow wraps round it fades out and in; held still there is no seam.
  hugLight *= mix(1.0, smoothstep(0.0, 0.05, hugTo) * smoothstep(1.0, 0.95, hugTo), uHugFlow.x);
  hugLight = mix(0.5, hugLight, smoothstep(0.5, 1.0, hugGo));
  hugLight = mix(hugLight, mix(0.5, 0.16 * (1.0 - scanWake), step(0.001, scanWake)), scanW);
  // Under the body the top edge is almost out: there the body runs on into
  // the box, and a bright line across it would cut it off.
  float hugUnder = (1.0 - hugUpright) * step(0.0, hugQ.y)
    * smoothstep(BUST_HALF + FILLET_X + 0.1, BUST_HALF - 0.1, abs(hugP.x)) * (1.0 - scanW);
  hugLight *= 1.0 - 0.85 * hugUnder;
  light = mix(light, hugLight, hugW);

  // BEHIND SOMETHING. The bust is not drawn inside the occluding rectangle;
  // a limb that is set to occlude is hidden there too, except in a band
  // along its edges.
  float inside = step(uOcc.x, screen.x) * step(screen.x, uOcc.z) * step(uOcc.w, screen.y) * step(screen.y, uOcc.y);
  vec4 core4 = uOcc + vec4(uOccOn.y, -uOccOn.y, -uOccOn.y, uOccOn.y);
  float deep = step(core4.x, screen.x) * step(screen.x, core4.z) * step(core4.w, screen.y) * step(screen.y, core4.y);
  light *= 1.0 - mix(inside * uOccOn.x * (1.0 - hugW), deep * armC.z, isLimb);

  // TRAVEL: the icon is lit like the small ones, the text is flat light. Over
  // the coloured block the grains wear the poster's ink, so they always show.
  float bigKey = max(dot(bigN, normalize(vec3(-0.5, 0.8, 0.55))), 0.0);
  float twinkle = 0.85 + 0.15 * sin(uTime * 1.3 + aSeed.x * 40.0);
  float bigRim = pow(1.0 - clamp(bigN.z, 0.0, 1.0), 2.4);
  light = mix(light, smoothstep(0.0, 0.12, bigN.z) * ICON_GAIN * (0.07 + 0.45 * bigKey * bigKey + 1.1 * bigRim) * twinkle * mix(1.0, step(fract(aSeed.y * 13.7 + aSeed.z), uKeep.y) * FACE_BOOST, step(0.95, aFar.y)), leave);
  // The cushion is one swollen volume lit from above-left. White grains
  // gather in its light, black ones in its shade; toward the middle, under the
  // text, there are almost none.
  vec3 lamp = normalize(vec3(uLean + vec2(-0.5, 0.8), 0.55));
  float turned = dot(aBig.xyz, lamp) - lamp.z;
  float edgeLight = 0.02 + 0.85 * pow(1.0 - clamp(aBig.z, 0.0, 1.0), 1.2) + mix(1.0, 1.5, uInk) * pow(max(mix(-turned, turned, uInk), 0.0), 1.3);
  light = mix(light, twinkle * mix(1.0, edgeLight, isEdge), land) * (1.0 - uTravel.z * (1.0 - isEdge * surface));
  float onPanel = step(uPanel.x, screen.x) * step(screen.x, uPanel.z) * step(uPanel.w, screen.y) * step(screen.y, uPanel.y);
  vFarInk = vec4(uFarInk, onPanel * uPanelOn * step(0.0001, uTravel.x));

  vColor = mix(vec3(1.0), vec3(1.0, 0.72, 0.44), armC.y * isHand);

  // Grains barely change size with brightness; light is carried by how
  // opaque each one is and by how many overlap.
  float bodySize = max(1.0, uSize * (0.8 + 0.7 * light) * persp * (0.75 + 0.5 * aSeed.y) * (1.0 + isRing * (1.0 + 3.0 * isDisc)));
  // The icons' grains are finer than the figure's: the icons are small.
  bodySize = max(1.0, bodySize * mix(1.0, mix(0.6, 0.72, uBust), max(iconW, leave)));
  // Once a hand runs out across the page its grains keep a fixed size on
  // screen, whatever size the figure is drawn at.
  float fxSize = uDpr * (1.0 + 0.8 * aSeed.y);
  gl_PointSize = mix(bodySize, max(bodySize, fxSize), isHand * max(max(lineW, ringW), dusty));
  gl_PointSize = mix(gl_PointSize, fxSize, max(hugW, land));
  vAlpha = clamp(light, 0.0, 1.0);
  if (uDock.w > 0.0) {
    float carried = surface * step(0.74, aSeed.z) * 0.62;
    vAlpha = mix(vAlpha, carried, smoothstep(0.14, 0.80, journey));
    vAlpha = mix(vAlpha, dockDot * aArm.z, smoothstep(0.72, 1.0, journey)) * (1.0 - uTravel.z);
  }
}
`;

const FRAG = `
precision mediump float;
uniform float uInk;   // 1: white grains, for a dark page. 0: black grains, for a light one.
varying float vAlpha;
varying vec3 vColor;
varying vec4 vFarInk;

void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.25, d) * vAlpha;
  // Premultiplied: the ink, or the hand's warm tint.
  gl_FragColor = vec4(mix(vColor * uInk, vFarInk.rgb, vFarInk.a) * a, a);
}
`;

/** States that have a light pattern, and the uniform that carries its weight. */
const PATTERNS = {
  listening: "uListen",
  thinking: "uThink",
  research: "uGrid",
  review: "uRows",
  analyse: "uBars",
  voice: "uVoice",
  reading: "uEyes",
  halo: "uHalo",
  speaking: "uSpeak",
  error: "uGlitch",
  asleep: "uSleep",
  streaming: "uShed",
} as const;

type PatternState = keyof typeof PATTERNS;

/**
 * How the head is held in a state: extra yaw, pitch and roll in radians
 * (positive pitch looks down, positive roll tips the crown to the viewer's
 * left), and how much of the pointer-following survives.
 */
const POSE: Partial<Record<FigureState, { yaw: number; pitch: number; roll: number; follow: number }>> = {
  // Looks down at what is being typed.
  listening: { yaw: 0, pitch: 0.16, roll: 0, follow: 0.5 },
  // Looks up and away, the way people do.
  thinking: { yaw: 0.34, pitch: -0.16, roll: 0, follow: 0.15 },
  // Faces you squarely so both ears show, head cocked a little: attentive.
  voice: { yaw: 0, pitch: 0.05, roll: 0.12, follow: 0.2 },
  // Head down a little, over the page.
  reading: { yaw: 0, pitch: 0.1, roll: 0, follow: 0.45 },
  // Chin up a touch, under the ring.
  halo: { yaw: 0, pitch: -0.06, roll: 0, follow: 0.6 },
  // Knocked a little off true.
  error: { yaw: 0, pitch: 0.04, roll: -0.1, follow: 0.3 },
  // Head dropped forward and to one side.
  asleep: { yaw: 0, pitch: 0.34, roll: 0.1, follow: 0 },
  // Turned part-way, so one stream comes toward you.
  streaming: { yaw: 0.25, pitch: -0.04, roll: 0, follow: 0.3 },
};
const REST = { yaw: 0, pitch: 0, roll: 0, follow: 1 };

/** The colour of the grains. The background is the page's own. */
export type ParticleInk = "white" | "black";

/** One way between the figure and a block of the page. */
interface FormLeg {
  /** The block is drawn: show the real one. */
  onArrive?: () => void;
  /** Nothing moves any more. */
  onRest?: () => void;
}

interface Journey extends ParticleTravel {
  ink: [number, number, number];
}

interface FigureEngine {
  setDock(progress: number, target?: ParticleDock): void;
  /** Gather into an icon and carry it to the dock. */
  travel(journey: Journey): boolean;
  /** Cut a trip short: the grains fade where they are. */
  endTravel(): void;
  /** Turn into a block of the page. `points` is its text, as `writers` places. */
  become(points: Float32Array, block: Block, leg: FormLeg): boolean;
  /** Turn back into the figure. */
  resume(points: Float32Array, block: Block, leg: FormLeg): boolean;
  /** The block has moved or changed size. */
  reform(points: Float32Array, block: Block): void;
  finishForm(): void;
  /** Whether it is a block, or on its way to or from one. */
  forming(): boolean;
  /** Stop being a block at once, its grains left where they stand. */
  release(): void;
  /** How many grains write the text of a block. */
  readonly writers: number;
  /** Cross-fade to a state. */
  setState(state: FigureState): void;
  /** Send a ring of light out from the face. `strength` 1 is a keystroke. */
  ripple(strength: number): void;
  /** Which halo to draw: an index into HALO_STYLES. */
  setHaloStyle(index: number): void;
  /** Knock every particle off the surface; the springs pull them back. */
  pulse(): void;
  /** Draw in white, for a dark page, or in black, for a light one. */
  setInk(ink: ParticleInk): void;
  /** Objects to circle the figure; null sends their grains home. */
  setIcons(icons: readonly ParticleIcon[] | null): void;
  /** Make these sets of icons ahead of time, in the page's quiet moments, so showing them costs no frame. */
  prepareIcons(sets: readonly (readonly ParticleIcon[])[]): void;
  /** Let go of the greeting now, if it is still showing. */
  endGreeting(): void;
  /** Where the greeting stands, in CSS pixels from the figure's centre (y down). */
  setGreetingAt(x: number, y: number): void;
  /** Draw now. Only needed with reduced motion, where there is no loop. */
  refresh(): void;
  /**
   * Where to draw, in CSS pixels of the canvas: its size, the point the
   * figure is centred on, and how many pixels one shape unit spans.
   */
  setFrame(width: number, height: number, cx: number, cy: number, unit: number): void;
  destroy(): void;
}

/** The pointer in viewport pixels, and whether it is over the stage at all. */
interface PointerState {
  x: number;
  y: number;
  on: boolean;
}

/**
 * Where the figure stands, how big it is, and what its arms are doing.
 *
 * EVERY POSITION IS IN CSS PIXELS OF THE CANVAS. The engine converts them to
 * its own units each frame, so a page can aim a hand at an element just by
 * measuring it. Weights run 0..1 and are meant to be eased by the page: the
 * engine draws exactly what it is given.
 *
 * Arms are named by the side of the screen they are on: `r` is the arm on
 * the viewer's right, `l` the one on the left.
 */
interface Rig {
  /** The figure's centre, and how many pixels one unit (a head) spans. */
  x: number;
  y: number;
  u: number;
  /** Extra head turn, in radians, on top of the state's own pose. */
  yaw: number;
  pitch: number;
  roll: number;
  /**
   * A rectangle the figure is BEHIND: the bust is not drawn inside it while
   * `occOn` is 1. Arms with `occlude` set are hidden inside it too, except in
   * a band `occInset` pixels wide along its edges — which is where hands
   * wrap round it without reaching anything written on it.
   */
  occL: number;
  occT: number;
  occR: number;
  occB: number;
  occOn: number;
  occInset: number;
  /**
   * THE HUG. At `hug` 1 the figure's chest has poured out round the
   * rectangle `hug{L,T,R,B}` as a frame of dust, growing from the top
   * middle; stand the figure with its cut line (`HUG_CUT` units below its
   * centre) on the rectangle's top edge and it sits on what it holds.
   * `hugScan` 0..1 draws a line across the rectangle at `hugScanY`.
   * `hugFlow` 0 holds the frame still (typing), 1 lets it flow (working);
   * `hugRad` is its corner radius in pixels, to match what it holds.
   */
  hug: number;
  hugL: number;
  hugT: number;
  hugR: number;
  hugB: number;
  hugScan: number;
  hugScanY: number;
  hugFlow: number;
  hugRad: number;
  rReach: number;
  rHx: number;
  rHy: number;
  rBend: number;
  rEx: number;
  rEy: number;
  rLine: number;
  rRing: number;
  rRectL: number;
  rRectT: number;
  rRectR: number;
  rRectB: number;
  rDust: number;
  rWarm: number;
  rOcclude: number;
  lReach: number;
  lHx: number;
  lHy: number;
  lBend: number;
  lEx: number;
  lEy: number;
  lLine: number;
  lRing: number;
  lRectL: number;
  lRectT: number;
  lRectR: number;
  lRectB: number;
  lDust: number;
  lWarm: number;
  lOcclude: number;
}

/*
 * Rig fields, per arm (prefix `r` or `l`):
 *   Reach    0 hanging at the side, 1 hand at (Hx, Hy)
 *   Bend     how far the elbow bows out, as a fraction of the arm's length
 *   Line     0..1: the hand's grains run out to (Ex, Ey) as a line
 *   Ring     0..1: they ring the rectangle Rect{L,T,R,B}, starting at its
 *            left middle and going round
 *   Dust     0..1: some of them drift off the hand and fade
 *   Warm     0..1: the hand's grains turn from white to a warm amber
 *   Occlude  0..1: the arm is hidden behind the `occ` rectangle too
 */

interface MouthShape {
  open: number;
  wide: number;
}

interface Options {
  /** `prefers-reduced-motion`: draw settled frames only, no loop. */
  reduced: boolean;
  pointer: { readonly current: PointerState };
  /** Microphone loudness, 0..1. Only read in the "voice" state. */
  level: { readonly current: number };
  /**
   * The mouth shape for the "speaking" state, when the page is saying real
   * words: `open` 0..1 and `wide` (1 neutral, less for o/u, more for e/i).
   * Null, or left out, and the mouth babbles on its own. Read every frame.
   */
  mouth?: { readonly current: MouthShape | null };
  /**
   * Where the figure stands and what its arms do. When set it replaces the
   * centre and scale given to `setFrame`; read every frame.
   */
  rig?: { readonly current: Rig | null };
  /** Words the particles spell on arrival, in turn, before they become the figure. */
  /** No figure: all its grains are the circling icons. */
  iconsOnly?: boolean;
  /** Without a figure, what stands in the middle of their circle. */
  center?: ParticleIcon;
  greeting?: readonly string[];
  /** Called once, when the last word starts to turn into the figure. */
  onGreetingEnd?: () => void;
}

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** Returns null where WebGL is unavailable; the page stands without it. */
function createFigure(canvas: HTMLCanvasElement, { reduced, pointer, level, rig, mouth, iconsOnly = false, center, greeting, onGreetingEnd }: Options): FigureEngine | null {
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) return null;

  const vert = compile(gl, gl.VERTEX_SHADER, VERT);
  const frag = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  const program = gl.createProgram();
  if (!vert || !frag || !program) return null;
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);

  // FINE GRAIN. The figure is meant to read as dust, not as dots, so there
  // are a great many particles and each is about a pixel. Fewer on small
  // screens: the figure is drawn smaller there, so the same count would only
  // pile grains on top of each other.
  // Without a figure they are all the icons': enough for the smallest details.
  const surface = window.innerWidth < 640 ? (iconsOnly ? 56000 : 30000) : iconsOnly ? 126000 : 70000;
  const eyes = 2400;
  const rings = 18000;
  // Per arm: the tube, then the hand. The hand needs enough grains to draw a
  // line clean across a page.
  const tube = 3600;
  const handGrains = 5000;
  const limbs = 2 * (tube + handGrains);
  const count = surface + eyes + rings + limbs;
  const limbStart = surface + eyes + rings;

  // One set of arrays for everything: the surface first, then each feature.
  const bust = buildBust(surface);
  const eyeShape = buildEyes(eyes);
  const target = { pos: new Float32Array(count * 3), nor: new Float32Array(count * 3) };
  target.pos.set(bust.pos);
  target.pos.set(eyeShape.pos, surface * 3);
  target.nor.set(bust.nor);
  target.nor.set(eyeShape.nor, surface * 3);
  // The rings are placed entirely by the shader. Their particles only need
  // somewhere to rest: the middle of the crown, which is where the rings
  // grow out from.
  for (let i = surface + eyes; i < limbStart; i++) {
    target.pos[i * 3 + 1] = BUST_LIFT + 0.86;
    target.nor[i * 3 + 1] = 1;
  }
  const kind = new Float32Array(count);
  kind.fill(1, surface, surface + eyes);
  kind.fill(2, surface + eyes, limbStart);

  // Limbs are placed entirely by the shader from the rig; their spring target
  // is the origin, so `aPos` carries only the arrival. `aArm` says where
  // on the limb each grain is. Hand grains are spread evenly along their run
  // (not at random), so a line or a ring comes out without gaps.
  const arm = new Float32Array(count * 3);
  for (let side = 0; side < 2; side++) {
    const base = limbStart + side * (tube + handGrains);
    for (let i = 0; i < tube + handGrains; i++) {
      const at = base + i;
      const isHand = i >= tube;
      kind[at] = isHand ? 4 : 3;
      arm[at * 3] = isHand ? (i - tube + Math.random()) / handGrains : Math.random();
      arm[at * 3 + 1] = Math.random();
      arm[at * 3 + 2] = side;
      // Something for `pulse` to kick them along.
      const a = Math.random() * Math.PI * 2;
      target.nor[at * 3] = Math.cos(a);
      target.nor[at * 3 + 1] = Math.sin(a);
    }
  }

  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const vel = new Float32Array(count * 3);
  /** Per-particle spring stiffness. The spread is what staggers arrivals. */
  const stiff = new Float32Array(count);
  const seed = new Float32Array(count * 3);

  for (let i = 0; i < count; i++) {
    stiff[i] = 14 + Math.random() * 26;
    for (let k = 0; k < 3; k++) seed[i * 3 + k] = Math.random();
  }

  nor.set(target.nor);
  if (reduced) {
    pos.set(target.pos);
  } else {
    // ARRIVAL. Start as loose dust filling the space and let the springs
    // assemble the figure — the page's one unprompted moment.
    for (let i = 0; i < count * 3; i++) pos[i] = (Math.random() - 0.5) * 6;
  }

  const attribute = (name: string, data: Float32Array, usage: number, size = 3) => {
    const buffer = gl.createBuffer();
    const location = gl.getAttribLocation(program, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    return buffer;
  };
  const posBuffer = attribute("aPos", pos, gl.DYNAMIC_DRAW);
  attribute("aNor", nor, gl.STATIC_DRAW);
  attribute("aSeed", seed, gl.STATIC_DRAW);
  attribute("aKind", kind, gl.STATIC_DRAW, 1);
  const armBuffer = attribute("aArm", arm, gl.STATIC_DRAW);
  let dockPoints: Float32Array | undefined;
  // The bust's points come in random order, so its first grains are an even
  // sample of the whole body: those are the ones the icons borrow.
  const lent = iconsOnly ? surface : Math.floor(surface * ICON_SHARE);
  const iconAt = new Float32Array(count * 4).fill(-1);
  const iconNor = new Float32Array(count * 3);
  const iconBuffer = attribute("aIcon", iconAt, gl.DYNAMIC_DRAW, 4);
  const iconNorBuffer = attribute("aIconNor", iconNor, gl.DYNAMIC_DRAW);

  const bigAt = new Float32Array(count * 4);
  const farAt = new Float32Array(count * 4);
  const bigBuffer = attribute("aBig", bigAt, gl.DYNAMIC_DRAW, 4);
  const farBuffer = attribute("aFar", farAt, gl.DYNAMIC_DRAW, 4);

  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const uCenter = uniform("uCenter");
  const uScale = uniform("uScale");
  const uDock = uniform("uDock");
  const uSize = uniform("uSize");
  const uTime = uniform("uTime");
  const uBody = uniform("uBody");
  const uHead = uniform("uHead");
  const uRoll = uniform("uRoll");
  const uPointer = uniform("uPointer");
  const uRipple = uniform("uRipple");
  const uLevel = uniform("uLevel");
  const uMouth = uniform("uMouth");
  const uHaloStyle = uniform("uHaloStyle");
  const uArm = ["uArmA0", "uArmA1", "uArmB0", "uArmB1", "uArmC0", "uArmC1", "uRect0", "uRect1"].map(uniform);
  const uOcc = uniform("uOcc");
  const uOccOn = uniform("uOccOn");
  const uHug = uniform("uHug");
  const uHugOn = uniform("uHugOn");
  const uHugFlow = uniform("uHugFlow");
  /** How far the hug's frame has flowed: advanced only while it flows. */
  let hugPhase = 0;
  const uHugGain = uniform("uHugGain");
  const uPx = uniform("uPx");
  const uDpr = uniform("uDpr");
  const uDensity = uniform("uDensity");
  const uWord = uniform("uWord");
  const uWordAge = uniform("uWordAge");
  const uWordAt = uniform("uWordAt");
  const uForm = uniform("uForm");
  const uLean = uniform("uLean");
  const uInk = uniform("uInk");
  const uIcons = uniform("uIcons");
  const uBust = uniform("uBust");
  const uShow = uniform("uShow");
  const uKeep = uniform("uKeep");
  const uTravel = uniform("uTravel");
  const uBig = uniform("uBig");
  const uPanel = uniform("uPanel");
  const uPanelOn = uniform("uPanelOn");
  const uFarInk = uniform("uFarInk");
  const uOrbit = uniform("uOrbit");
  gl.uniform1f(uInk, 1);
  const patternNames = Object.keys(PATTERNS) as PatternState[];
  const patternUniforms = patternNames.map((name) => uniform(PATTERNS[name]));
  /** Current weight of each pattern, eased toward 1 for the active state. */
  const weights = patternNames.map(() => 0);

  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.clearColor(0, 0, 0, 0);

  let state: FigureState = "idle";
  let frame = { width: 0, height: 0, cx: 0, cy: 0, unit: 100 };
  let dpr = 1;
  let time = 0;

  // Eased values the shader reads.
  let headYaw = 0;
  let headPitch = 0;
  let headRoll = 0;
  let follow = 1;
  let lookX = 0;
  let lookY = 0;
  let pointerX = 0;
  let pointerY = 0;
  let presence = 0;
  let rippleAge = 100;
  let rippleStrength = 0;
  let loud = 0;

  // THE GREETING: loose dust while the font loads, then each word, then the
  // figure. `goal` is where the springs pull; null leaves the dust hanging.
  let phase: "dust" | "word" | "figure" = greeting && !reduced ? "dust" : "figure";
  let goal: Float32Array | null = phase === "dust" ? null : target.pos;
  let words: Float32Array[] = [];
  let wordIndex = 0;
  let wordAge = 0;
  let wordWeight = 0;
  /** Where the words stand, in pixels from the figure, and how far their grains have come back from there. */
  let wordAt = { x: 0, y: 0 };
  let wordBack = phase === "figure" ? 1 : 0;
  let destroyed = false;

  /** A puff of depth, so a flat word opens up on its way to the next shape. */
  const puff = () => {
    for (let i = 0; i < surface; i++) vel[i * 3 + 2] += (Math.random() - 0.5) * 3;
  };

  const endGreeting = () => {
    if (phase === "figure" || destroyed) return;
    phase = "figure";
    goal = target.pos;
    puff();
    onGreetingEnd?.();
  };

  if (greeting && phase === "dust") {
    const family = getComputedStyle(canvas).fontFamily;
    const patience = new Promise((done) => setTimeout(done, 1200));
    // A font that is late or missing must not hold the figure back.
    const font = document.fonts.load(`700 240px ${family}`, greeting.join("")).catch(() => undefined);
    void Promise.race([font, patience]).then(() => {
      if (destroyed || phase !== "dust") return;
      const widest = greeting.reduce((a, b) => (b.length > a.length ? b : a));
      // The figure may stand to one side of the canvas.
      const span = (2 * Math.min(frame.cx, frame.width - frame.cx) * GREETING_SPAN) / frame.unit;
      words = greeting.flatMap((word) => {
        const points = span ? buildWord(word, widest, family, bust.pos, span) : null;
        if (!points) return [];
        // Everything but the surface stays where the figure has it.
        const shape = target.pos.slice();
        shape.set(points);
        return [shape];
      });
      if (!words.length) return endGreeting();
      goal = words[0];
      phase = "word";
    });
  }

  // ICONS. One set at a time. While one is out, the next is made from it: each
  // object changes shape where it is, without its grains going home.
  let iconsWanted: readonly ParticleIcon[] | null = null;
  let iconsBuilt: readonly ParticleIcon[] | null = null;
  let iconWeight = 0;
  let iconAge = 0;
  let orbit = 0;
  let orbitSpeed = ICON_SPEED;

  /** A change of set under way: where each grain was, and where it is going. */
  let morph: { age: number; at: Float32Array; nor: Float32Array; toAt: Float32Array; toNor: Float32Array } | null = null;

  /** Icons already made, kept so that changing set never costs a frame. */
  const made = new Map<ParticleIcon, Shape>();
  /** The grains of what stands in the middle, the last of those lent; the icons share the others. */
  const central = iconsOnly && center ? Math.floor(lent * CENTER_SHARE) : 0;
  const perIcon = (icons: readonly ParticleIcon[]) => Math.floor((lent - central) / icons.length);
  const iconShape = (icon: ParticleIcon, size: number) => {
    const known = made.get(icon);
    if (known?.pos.length === size * 3) return known;
    const shape = buildIcon(icon, size);
    if (!shape) return null;
    const sorted = inStrips(shape);
    made.set(icon, sorted);
    return sorted;
  };

  const uploadIcons = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, iconBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, iconAt.subarray(0, lent * 4));
    gl.bindBuffer(gl.ARRAY_BUFFER, iconNorBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, iconNor.subarray(0, lent * 3));
  };

  const buildIcons = (icons: readonly ParticleIcon[]) => {
    morph = null;
    iconsBuilt = icons;
    iconAt.fill(-1, 0, lent * 4);
    const each = perIcon(icons);
    const heart = central ? iconShape(center!, central) : null;
    if (heart) {
      const first = lent - central;
      iconNor.set(heart.nor, first * 3);
      for (let i = 0; i < central; i++) {
        iconAt.set(heart.pos.subarray(i * 3, i * 3 + 3), (first + i) * 4);
        iconAt[(first + i) * 4 + 3] = 2;
      }
    }
    icons.forEach((icon, n) => {
      const shape = iconShape(icon, each);
      if (!shape) return;
      iconNor.set(shape.nor, n * each * 3);
      for (let i = 0; i < each; i++) {
        const at = (n * each + i) * 4;
        iconAt.set(shape.pos.subarray(i * 3, i * 3 + 3), at);
        // Half a place off, so that none starts right in front of the face.
        iconAt[at + 3] = (n + 0.5) / icons.length;
      }
    });
    uploadIcons();
  };

  /** Turn the icons that are out into others, from wherever their grains are now. */
  const morphIcons = (icons: readonly ParticleIcon[]) => {
    const at = iconAt.slice(0, lent * 4);
    const nor = iconNor.slice(0, lent * 3);
    buildIcons(icons);
    morph = { age: 0, at, nor, toAt: iconAt.slice(0, lent * 4), toNor: iconNor.slice(0, lent * 3) };
    advanceMorph(0);
  };

  const advanceMorph = (dt: number) => {
    if (!morph) return;
    morph.age += dt;
    const { age, at, nor, toAt, toNor } = morph;
    for (let i = 0; i < lent; i++) {
      const a = i * 4;
      const b = i * 3;
      // Each grain in its own time. One that has no place in either set is not drawn out.
      const t = at[a + 3] < 0 || toAt[a + 3] < 0 ? 1 : smooth(0, 1, (age / ICON_MORPH) * 1.4 - seed[b + 1] * 0.4);
      // Midway the object swells and loosens, then closes into its new shape.
      // What stands in the middle stays as it is.
      const loose = toAt[a + 3] > 1.5 ? 0 : 4 * t * (1 - t);
      for (let j = 0; j < 4; j++) iconAt[a + j] = at[a + j] + (toAt[a + j] - at[a + j]) * t;
      for (let j = 0; j < 3; j++) iconNor[b + j] = nor[b + j] + (toNor[b + j] - nor[b + j]) * t;
      iconAt[a] += loose * (iconAt[a] * 0.15 + (seed[b] - 0.5) * 0.22);
      iconAt[a + 1] += loose * (iconAt[a + 1] * 0.15 + (seed[b + 2] - 0.5) * 0.22);
    }
    uploadIcons();
    if (age >= ICON_MORPH) morph = null;
  };

  // Both scroll and click navigation share one landing buffer.
  const aimDock = (progress: number, dock: ParticleDock) => {
    const { x, y, size, points } = dock;
    if (dockPoints !== points) {
      // The surface comes before the limbs and is already shuffled.
      gl.bindBuffer(gl.ARRAY_BUFFER, armBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, points);
      dockPoints = points;
    }
    const { cx, cy, unit } = frame;
    gl.uniform4f(uDock, (x - cx) / unit, (cy - y) / unit, size / unit, progress);
  };

  let trip: (Journey & { age: number; interruptedAt?: number }) | null = null;

  const travel = (journey: Journey) => {
    if (reduced || trip || form || !frame.width) return false;
    const shape = buildIcon(journey.icon, surface);
    if (!shape) return false;
    for (let i = 0; i < surface; i++) {
      bigAt.set(shape.pos.subarray(i * 3, i * 3 + 3), i * 4);
      bigAt[i * 4 + 3] = shape.nor[i * 3];
      farAt[i * 4] = shape.nor[i * 3 + 1];
      farAt[i * 4 + 1] = shape.nor[i * 3 + 2];
      farAt[i * 4 + 2] = farAt[i * 4 + 3] = 0;
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, bigBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, bigAt.subarray(0, surface * 4));
    gl.bindBuffer(gl.ARRAY_BUFFER, farBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, farAt.subarray(0, surface * 4));
    trip = { ...journey, age: 0 };
    return true;
  };

  // FORM. The figure turns into a block of the page where it stands, stays as
  // a cushion under the real one, and turns back. `at` runs from 0, the
  // figure, to 1, the block. The bust's points come in random order, so every
  // third grain is an even sample of it: those write, the others make the
  // cushion.
  const writers = Math.ceil(surface / 3);
  let form: (FormLeg & { at: number; fade: number; dir: 1 | -1; arrived: boolean; rested: boolean }) | null = null;
  /** The writing grains from the figure's left to its right, loosely. */
  let acrossBody: Uint32Array | null = null;
  /** The cushion's grains by their angle about the figure's middle. */
  let aroundBody: Uint32Array | null = null;
  /** The last cushion made. */
  let puffed: { width: number; height: number; points: Float32Array } | null = null;

  /** Some grains by `key`, which lies between -4 and 4. `nth` gives the n-th of them. */
  const ranked = (length: number, nth: (n: number) => number, key: (i: number) => number) => {
    // Key and index in one number: sorting plain numbers costs no frame.
    const rank = Float64Array.from({ length }, (_, n) => Math.floor((key(nth(n)) + 4) * 1e5) * 2 ** 20 + nth(n)).sort();
    return Uint32Array.from(rank, (v) => v % 2 ** 20);
  };

  const aimForm = (points: Float32Array, block: Block) => {
    const { cx, cy, unit } = frame;
    acrossBody ??= ranked(writers, (n) => n * 3, (i) => target.pos[i * 3] + (Math.random() - 0.5) * 0.3);
    aroundBody ??= ranked(surface - writers, (n) => n + Math.floor(n / 2) + 1, (i) => Math.atan2(target.pos[i * 3 + 1], target.pos[i * 3]));
    acrossBody.forEach((grain, n) => {
      bigAt.fill(0, grain * 4, grain * 4 + 4);
      farAt[grain * 4] = farAt[grain * 4 + 1] = 0;
      farAt[grain * 4 + 2] = (points[n * 2] - cx) / unit;
      farAt[grain * 4 + 3] = -(points[n * 2 + 1] - cy) / unit;
    });
    const { left, top, width, height } = block;
    if (puffed?.width !== width || puffed.height !== height) {
      puffed = { width, height, points: cushion(width, height, surface - writers) };
    }
    const { points: dome } = puffed;
    aroundBody.forEach((grain, n) => {
      const i = grain * 4;
      const [x, y, nx, ny, nz] = dome.subarray(n * 5, n * 5 + 5);
      bigAt[i] = nx;
      bigAt[i + 1] = ny;
      bigAt[i + 2] = nz;
      bigAt[i + 3] = 0;
      farAt[i] = 1;
      farAt[i + 1] = n / aroundBody!.length;
      farAt[i + 2] = (left + width / 2 + x - cx) / unit;
      farAt[i + 3] = -(top + height / 2 - y - cy) / unit;
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, bigBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, bigAt.subarray(0, surface * 4));
    gl.bindBuffer(gl.ARRAY_BUFFER, farBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, farAt.subarray(0, surface * 4));
  };

  const finishForm = () => {
    if (!form || form.rested) return;
    const done = form;
    if (done.dir > 0) {
      done.at = done.fade = 1;
      done.rested = true;
      if (!done.arrived) done.onArrive?.();
      done.arrived = true;
    } else form = null;
    done.onRest?.();
  };

  const become = (points: Float32Array, block: Block, leg: FormLeg) => {
    if (trip) return false;
    // Called back on its way home, it turns round where it is.
    if (!form) aimForm(points, block);
    form = { at: form?.at ?? 0, fade: form?.fade ?? 0, dir: 1, arrived: false, rested: false, ...leg };
    if (reduced) {
      finishForm();
      draw();
    }
    return true;
  };

  const resume = (points: Float32Array, block: Block, leg: FormLeg) => {
    if (!form) return false;
    if (form.at === 1) aimForm(points, block);
    form = { ...form, onArrive: undefined, ...leg, dir: -1, rested: false };
    if (reduced) {
      finishForm();
      draw();
    }
    return true;
  };

  /**
   * Let go of the block: its grains are the figure's again, but stand where
   * they are, so that a trip can set off from there.
   */
  const release = () => {
    if (!form) return;
    for (let i = 0; i < surface; i++) {
      // As `land` in the shader.
      const late = (seed[i * 3] * 5.3 + seed[i * 3 + 2]) % 1;
      const t = smooth(0, 1, form.at * 1.5 - late * 0.5);
      pos[i * 3] += (farAt[i * 4 + 2] - pos[i * 3]) * t;
      pos[i * 3 + 1] += (farAt[i * 4 + 3] - pos[i * 3 + 1]) * t;
      pos[i * 3 + 2] *= 1 - t;
    }
    vel.fill(0);
    wordBack = 1;
    lookX = lookY = 0;
    // Every grain is an icon's: for now they belong to the place they stand in.
    if (iconsOnly) iconWeight = 0;
    form = null;
  };

  const advanceForm = (dt: number) => {
    if (!form || form.rested) return;
    form.at = clamp01(form.at + (form.dir * dt) / FORM_TIME);
    if (form.dir < 0) {
      form.fade = Math.max(0, form.fade - dt / 0.15);
      if (form.at === 0) finishForm();
    } else if (form.at === 1) {
      if (!form.arrived) {
        form.arrived = true;
        form.onArrive?.();
      }
      form.fade = Math.min(1, form.fade + dt / TRAVEL_FADE);
      if (form.fade === 1) finishForm();
    }
  };

  const advanceTrip = (dt: number) => {
    if (!trip) return;
    trip.age += dt;
    if (trip.interruptedAt === undefined) {
      trip.onFrame?.(trip.age);
      if (trip.age < TRAVEL_END) return;
    } else if (trip.age < trip.interruptedAt + TRAVEL_FADE) return;
    const { onDone } = trip;
    trip = null;
    gl.uniform4f(uDock, 0, 0, 0, 0);
    onDone?.();
  };

  const drawTrip = () => {
    gl.uniform1f(uForm, form ? 1 : 0);
    // The light on the cushion sways, and leans toward the cursor.
    gl.uniform2f(
      uLean,
      0.12 * Math.sin(time * 0.7) + lookX * 0.5,
      0.1 * Math.cos(time * 0.9) - lookY * 0.4,
    );
    if (!trip) {
      gl.uniform4f(uTravel, 0, form?.at ?? 0, form?.fade ?? 0, 0);
      return;
    }
    const { width, height, cx, cy, unit } = frame;
    const { age, interruptedAt, ink, panel, dock } = trip;
    const elapsed = interruptedAt ?? age;
    const settle = smooth(0, TRAVEL_DOCK, elapsed);
    aimDock(clamp01((elapsed - TRAVEL_DOCK) / (TRAVEL_END - TRAVEL_DOCK)), dock);
    gl.uniform4f(
      uTravel,
      clamp01(elapsed / TRAVEL_GATHER),
      0,
      clamp01((age - elapsed) / TRAVEL_FADE),
      -1.1 + (1.1 + TRAVEL_YAW) * settle,
    );
    gl.uniform3f(uBig, (width / 2 - cx) / unit, -(height / 2 - cy) / unit, Math.min(width * 0.6, height * 0.5) / unit);
    gl.uniform3f(uFarInk, ink[0], ink[1], ink[2]);
    gl.uniform1f(uPanelOn, panel ? 1 : 0);
    if (panel) {
      const r = panel.getBoundingClientRect();
      gl.uniform4f(uPanel, (r.left - cx) / unit, -(r.top - cy) / unit, (r.right - cx) / unit, -(r.bottom - cy) / unit);
    }
  };

  const step = (dt: number) => {
    advanceTrip(dt);
    advanceForm(dt);
    advanceMorph(dt);
    if (iconsWanted && iconsWanted !== iconsBuilt) (iconWeight < 0.03 ? buildIcons : morphIcons)(iconsWanted);
    const iconsOut = iconsWanted !== null;
    iconWeight += ((iconsOut ? 1 : 0) - iconWeight) * Math.min(1, dt * (iconsOut ? 3 : 6));
    // They speed up as they leave the body, whirl round it, then settle.
    iconAge = iconsOut ? iconAge + dt : 0;
    const whirl = smooth(0, ICON_WHIRL_PEAK, iconAge) * smooth(ICON_WHIRL_END, ICON_WHIRL_PEAK, iconAge);
    const turning = morph ? ICON_MORPH_WHIRL * Math.sin((Math.PI * morph.age) / ICON_MORPH) : 0;
    orbitSpeed += (ICON_SPEED + Math.max(ICON_WHIRL * whirl, turning) - orbitSpeed) * Math.min(1, dt * 14);
    orbit = (orbit + orbitSpeed * dt) % (Math.PI * 2);

    if (phase === "word" && (wordAge += dt) > (wordIndex ? GREETING_NEXT : GREETING_FIRST)) {
      wordAge = 0;
      wordIndex++;
      if (wordIndex < words.length) {
        goal = words[wordIndex];
        puff();
      } else endGreeting();
    }
    if (phase === "figure") wordBack = Math.min(1, wordBack + dt / GREETING_LEAVE);
    wordWeight += ((phase === "word" ? 1 : 0) - wordWeight) * Math.min(1, dt * 3);

    // Springs.
    const damp = Math.exp(-dt * 7);
    const tp = goal ?? pos;
    for (let i = 0; i < count; i++) {
      const k = stiff[i] * dt;
      for (let j = i * 3, end = j + 3; j < end; j++) {
        const v = (vel[j] + (tp[j] - pos[j]) * k) * damp;
        vel[j] = v;
        pos[j] += v * dt;
      }
    }

    // State weights and pose.
    // States blend over about half a second: a change of state is never a cut.
    const ease = Math.min(1, dt * 2.6);
    patternNames.forEach((name, i) => {
      weights[i] += ((state === name ? 1 : 0) - weights[i]) * ease;
    });
    const pose = POSE[state] ?? REST;
    headYaw += (pose.yaw - headYaw) * ease;
    headPitch += (pose.pitch - headPitch) * ease;
    headRoll += (pose.roll - headRoll) * ease;
    follow += (pose.follow - follow) * ease;

    // Loudness: quick to rise, slower to fall, so speech reads as pulses
    // instead of flicker.
    const heard = state === "voice" ? clamp(level.current, 0, 1) : 0;
    loud += (heard - loud) * Math.min(1, dt * (heard > loud ? 20 : 6));

    // The pointer, converted from viewport pixels to shape units around the
    // figure's centre. Read the rect every frame: the page can scroll.
    const { x, y } = pointer.current;
    const on = pointer.current.on && !trip && (!form || form.rested);
    const rect = canvas.getBoundingClientRect();
    const ux = (x - rect.left - frame.cx) / frame.unit;
    const uy = -(y - rect.top - frame.cy) / frame.unit;
    presence += ((on ? 1 : 0) - presence) * Math.min(1, dt * 5);
    if (on) {
      const quick = Math.min(1, dt * 12);
      pointerX += (ux - pointerX) * quick;
      pointerY += (uy - pointerY) * quick;
    }
    // Where the head looks: toward the pointer, lazily, and back to centre
    // once it has left.
    const lazy = Math.min(1, dt * 3);
    lookX += ((on ? clamp(ux / 3.5, -1, 1) : 0) - lookX) * lazy;
    lookY += ((on ? clamp(-uy / 3, -1, 1) : 0) - lookY) * lazy;

    rippleAge += dt;
  };

  /** Upload where the figure is and what its arms are doing. */
  const place = () => {
    const r = rig?.current;
    if (r) {
      frame.cx = r.x;
      frame.cy = r.y;
      frame.unit = Math.max(1, r.u);
    }
    const { width, height, cx, cy, unit } = frame;
    gl.uniform2f(uCenter, (cx / width) * 2 - 1, 1 - (cy / height) * 2);
    gl.uniform2f(uScale, (unit * 2) / width, (unit * 2) / height);
    gl.uniform1f(uSize, Math.max(iconsOnly ? ICON_GRAIN : 1, unit * 0.0052) * dpr);
    gl.uniform1f(uPx, 1 / unit);
    gl.uniform1f(uDpr, dpr);
    // Drawn small, the same grains land on far fewer pixels and pile up into
    // a white blot. Below about 150px a head, each gives proportionally less.
    // Icons alone are thinned by `uKeep` already: dimmed too, they vanish on a phone.
    gl.uniform1f(uDensity, iconsOnly ? 1 : clamp((unit / 150) ** 0.9, 0.16, 1));

    // Pixels to shape units: from the figure's centre, y up.
    const ux = (px: number) => (px - cx) / unit;
    const uy = (py: number) => -(py - cy) / unit;
    if (!r) {
      for (const location of uArm) gl.uniform4f(location, 0, 0, 0, 0);
      gl.uniform2f(uOccOn, 0, 0);
      gl.uniform3f(uHugOn, 0, 0, 0);
      gl.uniform3f(uHugFlow, 0, 0, 14 / unit);
      return;
    }
    (["r", "l"] as const).forEach((p, i) => {
      const v = (k: string) => (r as unknown as Record<string, number>)[p + k] ?? 0;
      gl.uniform4f(uArm[i], ux(v("Hx")), uy(v("Hy")), v("Reach"), v("Bend"));
      gl.uniform4f(uArm[2 + i], ux(v("Ex")), uy(v("Ey")), v("Line"), v("Ring"));
      gl.uniform4f(uArm[4 + i], v("Dust"), v("Warm"), v("Occlude"), 0);
      gl.uniform4f(uArm[6 + i], ux(v("RectL")), uy(v("RectT")), ux(v("RectR")), uy(v("RectB")));
    });
    gl.uniform4f(uOcc, ux(r.occL), uy(r.occT), ux(r.occR), uy(r.occB));
    gl.uniform2f(uOccOn, r.occOn, r.occInset / unit);
    gl.uniform4f(uHug, ux(r.hugL), uy(r.hugT), ux(r.hugR), uy(r.hugB));
    gl.uniform3f(uHugOn, r.hug, r.hugScan, uy(r.hugScanY));
    gl.uniform3f(uHugFlow, r.hugFlow ?? 0, hugPhase, (r.hugRad ?? 14) / unit);
    gl.uniform1f(uHugGain, HUG_GAIN);
  };

  const draw = () => {
    if (!frame.width) return;
    gl.clear(gl.COLOR_BUFFER_BIT);
    place();
    gl.uniform1f(uTime, time);
    const r = rig?.current;
    // The head does most of the looking; the shoulders follow a little.
    gl.uniform2f(
      uHead,
      // The word has no head to turn.
      (headYaw + lookX * 0.5 * follow + (r?.yaw ?? 0)) * (1 - wordWeight),
      (headPitch + lookY * 0.24 * follow + (r?.pitch ?? 0)) * (1 - wordWeight),
    );
    gl.uniform2f(
      uBody,
      lookX * 0.12 * follow + Math.sin(time * 0.4) * 0.05,
      lookY * 0.05 * follow + Math.sin(time * 0.31) * 0.02,
    );
    gl.uniform1f(uRoll, (headRoll + (r?.roll ?? 0)) * (1 - wordWeight));
    gl.uniform1f(uWord, wordWeight);
    gl.uniform1f(uWordAge, wordAge);
    gl.uniform3f(uWordAt, wordAt.x / frame.unit, -wordAt.y / frame.unit, wordBack);
    gl.uniform1f(uIcons, iconWeight);
    gl.uniform1f(uBust, iconsOnly ? 0 : 1);
    gl.uniform1f(uShow, iconsOnly && !trip ? 0 : 1);
    // As dense as the figure: the small icons, and the large one a journey gathers into.
    const each = iconsBuilt ? perIcon(iconsBuilt) : lent;
    const big = Math.min(frame.width * 0.6, frame.height * 0.5);
    // Drawn small, a grain covers less than a pixel: more of them keep the faces as dark.
    const grain = Math.min(1, Math.max(ICON_GRAIN, frame.unit * 0.0052) * 0.6);
    const more = iconsOnly ? 1 / grain : 1;
    gl.uniform3f(uKeep, iconKeep(frame.unit * (iconsOnly ? ALONE_SIZE : 0.31) * more, each), iconKeep(big, surface), central ? iconKeep(frame.unit * CENTER_SIZE * more, central) : 1);
    gl.uniform1f(uOrbit, orbit);
    drawTrip();
    gl.uniform1f(uLevel, loud);
    const lipsNow = mouth?.current;
    gl.uniform2f(uMouth, lipsNow ? clamp(lipsNow.open, 0, 1) : -1, lipsNow ? lipsNow.wide : 1);
    gl.uniform3f(uPointer, pointerX, pointerY, presence);
    gl.uniform2f(uRipple, rippleAge, rippleStrength);
    patternUniforms.forEach((location, i) => gl.uniform1f(location, weights[i]));
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
    gl.drawArrays(gl.POINTS, 0, count);
  };

  // The loop runs only while the canvas is on screen.
  let raf = 0;
  let last = 0;
  const tick = (now: number) => {
    const dt = Math.min(0.033, (now - last) / 1000);
    last = now;
    time += dt;
    hugPhase += dt * clamp(rig?.current?.hugFlow ?? 0, 0, 1);
    step(dt);
    draw();
    raf = requestAnimationFrame(tick);
  };
  const start = () => {
    if (raf || reduced) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const watcher = new IntersectionObserver(([entry]) => (entry.isIntersecting ? start() : stop()));
  watcher.observe(canvas);

  return {
    setDock(progress, dock) {
      if (progress === 1) {
        // A deep link can skip the initial spring animation altogether.
        // Start the return journey from a settled figure in that case too.
        pos.set(target.pos);
        vel.fill(0);
        wordBack = 1;
      }
      if (!dock) return gl.uniform4f(uDock, 0, 0, 0, 0);
      aimDock(progress, dock);
    },

    setState(next) {
      state = next;
      if (!reduced) return;
      // No loop to ease through: jump to the state's still frame.
      patternNames.forEach((name, i) => (weights[i] = next === name ? 1 : 0));
      const pose = POSE[next] ?? REST;
      headYaw = pose.yaw;
      headPitch = pose.pitch;
      headRoll = pose.roll;
      draw();
    },

    setHaloStyle(index) {
      gl.uniform1f(uHaloStyle, index);
      if (reduced) draw();
    },

    ripple(strength) {
      if (reduced) return;
      rippleAge = 0;
      rippleStrength = strength;
    },

    endGreeting,

    setGreetingAt(x, y) {
      wordAt = { x, y };
    },

    travel,

    endTravel() {
      if (trip) trip.interruptedAt ??= trip.age;
    },

    become,

    resume,

    reform(points, block) {
      if (!form) return;
      aimForm(points, block);
      if (reduced) draw();
    },

    finishForm,

    forming: () => form !== null,

    release,

    writers,

    prepareIcons(sets) {
      const waiting = sets.flatMap((set) => set.map((icon) => [icon, perIcon(set)] as const));
      // The first set at once, before anything moves.
      for (const [icon, size] of waiting.splice(0, sets[0]?.length ?? 0)) iconShape(icon, size);
      if (central) iconShape(center!, central);
      const idle = window.requestIdleCallback ?? ((run: (deadline: { timeRemaining(): number }) => void) => setTimeout(() => run({ timeRemaining: () => 50 }), 200));
      // One icon at a time, and only when the frame has room for it.
      const next = (deadline: { timeRemaining(): number }) => {
        while (waiting.length && deadline.timeRemaining() > 6 && !destroyed) {
          const [icon, size] = waiting.shift()!;
          iconShape(icon, size);
        }
        if (waiting.length && !destroyed) idle(next, { timeout: 3000 });
      };
      idle(next, { timeout: 3000 });
    },

    setIcons(icons) {
      iconsWanted = icons?.length ? icons : null;
      if (!reduced) return;
      // No loop to ease through: show them, still, or not at all.
      if (iconsWanted && iconsWanted !== iconsBuilt) buildIcons(iconsWanted);
      iconWeight = iconsWanted ? 1 : 0;
      draw();
    },

    setInk(ink) {
      gl.uniform1f(uInk, ink === "white" ? 1 : 0);
      if (reduced) draw();
    },

    refresh() {
      draw();
    },

    pulse() {
      if (reduced) return;
      const tn = target.nor;
      for (let i = 0; i < count; i++) {
        const kick = 0.5 + Math.random() * 1.1;
        for (let j = i * 3, end = j + 3; j < end; j++) vel[j] += tn[j] * kick;
      }
    },

    setFrame(width, height, cx, cy, unit) {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.round(Math.ceil(width) * dpr));
      const h = Math.max(1, Math.round(Math.ceil(height) * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
      }
      // Shown at exactly the size it is drawn. A box a fraction of a pixel wide
      // would make the browser resample the canvas and smear every grain.
      canvas.style.width = `${w / dpr}px`;
      canvas.style.height = `${h / dpr}px`;
      frame = { width: w / dpr, height: h / dpr, cx, cy, unit };
      // Resizing clears the canvas; without a loop, redraw by hand.
      if (reduced) draw();
    },

    destroy() {
      destroyed = true;
      stop();
      watcher.disconnect();
    },
  };
}

/* ───────────────────────────── React ───────────────────────────── */

const REDUCED_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReduced(onChange: () => void) {
  const query = window.matchMedia(REDUCED_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReduced,
    () => window.matchMedia(REDUCED_QUERY).matches,
    () => false,
  );
}

export type ParticleAgentState = Exclude<FigureState, "halo">;

/** Every state, in a sensible order, with a short label and what it shows. */
export const PARTICLE_AGENT_STATES: {
  id: ParticleAgentState;
  label: string;
  note: string;
}[] = [
  { id: "idle", label: "Idle", note: "At rest. Looks at the cursor; particles part around it." },
  { id: "listening", label: "Listening", note: "Head dips forward and the face brightens, as if leaning in." },
  { id: "thinking", label: "Thinking", note: "Looks up and away. Bands of light circle the head; waves climb the body." },
  { id: "voice", label: "Voice", note: "Rings spread from both ears, pulsing with the voice (the `level` prop)." },
  { id: "research", label: "Research", note: "A turning grid of latitude and longitude." },
  { id: "review", label: "Review", note: "A beam sweeps down the face, leaving lines of text behind it." },
  { id: "analyse", label: "Analyse", note: "Columns rise and fall through the chest." },
  { id: "reading", label: "Reading", note: "Two eyes open, blink, and flick along a line of text." },
  { id: "speaking", label: "Speaking", note: "A voice line where a mouth would be, opening into a waveform as it talks." },
  { id: "streaming", label: "Streaming", note: "Particles keep leaving both sides of the head and fading out." },
  { id: "error", label: "Error", note: "Slices of the figure slip sideways and flare." },
  { id: "asleep", label: "Asleep", note: "Head dropped, light almost out, breathing slowly." },
];

/** How many shape units of height the figure's box holds; the bust is ~2.1. */
const UNITS_PER_SLOT = 2.25;


export interface ParticleTravel {
  /** What the grains gather into on the way. */
  icon: ParticleIcon;
  /** Where the projected grains settle at the end of the journey. */
  dock: ParticleDock;
  /** A contrasting poster the grains pass over, if any. */
  panel?: HTMLElement | null;
  /** Every frame, with the seconds since the start: scroll the page here. */
  onFrame?: (seconds: number) => void;
  onDone?: () => void;
}

export interface ParticleForm extends FormLeg {
  /** The element to draw: its text and pictures, on a cushion of grains. */
  target: HTMLElement;
}

/** Button centre and width in viewport pixels, with projected x, y and brightness per grain. */
export interface ParticleDock {
  x: number;
  y: number;
  size: number;
  points: Float32Array;
  offsetY: number;
}

export interface ParticleAgentHandle {
  dock(progress: number, target?: ParticleDock): void;
  /**
   * Turn the figure into a block of the page; it stays as a cushion
   * under it until `resume`. The caller hides and shows the rest. False if it cannot.
   */
  become(options: ParticleForm): boolean;
  /** Turn that block back into the figure. */
  resume(options: ParticleForm): boolean;
  /** The block has moved or changed size: follow it. */
  reform(): void;
  /** Gather into the section icon and land on the navigation button. False if it cannot. */
  travel(options: ParticleTravel): boolean;
  /** Cut the trip short. */
  endTravel(): void;
}

export interface ParticleAgentProps {
  ref?: Ref<ParticleAgentHandle>;
  /** What the agent is doing. Changes cross-fade. Default "idle". */
  state?: ParticleAgentState;
  /**
   * Loudness 0..1 for the "voice" state, e.g. from a microphone. Leave it
   * out and the voice state plays a made-up voice instead.
   */
  level?: number;
  /** Turn the head toward the cursor while idle. Default true. */
  followCursor?: boolean;
  /**
   * Words the particles spell on arrival, in turn, before they become the
   * figure. Read on mount; clearing it while it shows skips to the figure.
   */
  greeting?: readonly string[];
  /** Spell the greeting in the middle of the window when the figure stands to one side; its grains then cross over to the figure. */
  greetingCentered?: boolean;
  /** White grains for a dark page, black for a light one. Default "white". */
  ink?: ParticleInk;
  /**
   * Solid objects that circle the figure while set, made of its own grains.
   * Keep the array's identity stable between renders.
   */
  icons?: readonly ParticleIcon[];
  /** Show no figure, only the icons, larger and in a circle. Read on mount. */
  iconsOnly?: boolean;
  /** With `iconsOnly`, what they circle. Read on mount. */
  center?: ParticleIcon;
  /** Sets of icons that `icons` will show, to be made ahead of time. Read on mount. */
  prepare?: readonly (readonly ParticleIcon[])[];
  /** Called when the last word starts to turn into the figure, or cannot be shown. */
  onGreetingEnd?: () => void;
  /**
   * Size and place it with this, e.g. "h-[600px] w-full" or "absolute
   * inset-0". The figure fills about 80% of its height.
   */
  className?: string;
}

export function ParticleAgent({
  ref,
  state = "idle",
  level,
  followCursor = true,
  greeting,
  greetingCentered = false,
  onGreetingEnd,
  ink = "white",
  icons,
  iconsOnly = false,
  center,
  prepare,
  className,
}: ParticleAgentProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const engine = useRef<FigureEngine | null>(null);
  const pointer = useRef<PointerState>({ x: 0, y: 0, on: false });
  const loudness = useRef(0);
  const travelling = useRef(false);
  const docking = useRef(false);
  /** The block of the page the figure is, or is becoming. */
  const held = useRef<HTMLElement | null>(null);
  const reform = useRef<() => void>(() => {});
  const remeasure = useRef<() => void>(() => {});
  /** Pixels in one unit: the figure fills its slot's height; the icons' circle fits both ways. */
  const unitOf = (slot: DOMRect) =>
    intro.current.iconsOnly ? Math.min(slot.width / RING_WIDTH, slot.height / RING_HEIGHT) : slot.height / UNITS_PER_SLOT;
  const intro = useRef({ greeting, greetingCentered, onGreetingEnd, prepare, iconsOnly, center });
  const reduced = useReducedMotion();

  useEffect(() => {
    intro.current = { greeting, greetingCentered, onGreetingEnd, prepare, iconsOnly, center };
    if (!greeting) engine.current?.endGreeting();
  }, [greeting, greetingCentered, onGreetingEnd]);

  useEffect(() => {
    const el = canvas.current;
    const home = slot.current;
    // The canvas is sized from its box, never from itself.
    const box = el?.parentElement;
    if (!el || !home || !box) return;
    const done = () => intro.current.onGreetingEnd?.();
    const figure = createFigure(el, {
      reduced,
      pointer,
      level: loudness,
      iconsOnly: intro.current.iconsOnly,
      center: intro.current.center,
      greeting: intro.current.greeting,
      onGreetingEnd: done,
    });
    if (!figure || reduced) done();
    if (!figure) return;
    engine.current = figure;
    if (intro.current.prepare && !reduced) figure.prepareIcons(intro.current.prepare);

    const measure = () => {
      if (docking.current) return;
      // The places to reach were measured in the old window: give up.
      if (travelling.current) {
        figure.endTravel();
        figure.finishForm();
        if (!held.current) return;
      }
      // Standing as a block of the page, it follows that block instead.
      if (held.current) return reform.current();
      const c = box.getBoundingClientRect();
      const s = home.getBoundingClientRect();
      if (!c.width || !c.height) return;
      figure.setFrame(
        c.width,
        c.height,
        s.left - c.left + s.width / 2,
        s.top - c.top + s.height / 2,
        unitOf(s),
      );
      // The greeting stands in the middle of the window. A figure that is already
      // centred has the page's text above and below it: there it keeps its place.
      const aside = c.left + c.width / 2 - (s.left + s.width / 2);
      if (intro.current.greetingCentered && Math.abs(aside) > 1) {
        figure.setGreetingAt(aside, window.innerHeight / 2 - (s.top + window.scrollY + s.height / 2));
      } else figure.setGreetingAt(0, 0);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    observer.observe(home);
    measure();
    remeasure.current = measure;

    return () => {
      observer.disconnect();
      if (docking.current) el.style.position = "";
      docking.current = false;
      figure.destroy();
      engine.current = null;
    };
  }, [reduced]);

  useImperativeHandle(ref, () => {
    // The canvas takes the whole window, with the figure drawn exactly where
    // it was: nothing moves until the grains do.
    const spread = (figure: FigureEngine, el: HTMLCanvasElement, home: DOMRect) => {
      const { clientWidth, clientHeight } = document.documentElement;
      travelling.current = true;
      el.style.position = "fixed";
      figure.setFrame(clientWidth, clientHeight, home.left + home.width / 2, home.top + home.height / 2, unitOf(home));
    };
    /** The canvas goes back to its own box. */
    const untie = () => {
      const el = canvas.current;
      if (el) el.style.position = el.style.left = el.style.top = "";
      if (root.current) root.current.style.overflow = "";
    };
    const settle = () => {
      travelling.current = false;
      untie();
      remeasure.current();
    };
    const inkOf = (target: HTMLElement) => {
      const [r, g, b] = (getComputedStyle(target).color.match(/[\d.]+/g) ?? ["0", "0", "0"]).map((v) => Number(v) / 255);
      return [r, g, b] as [number, number, number];
    };
    /**
     * The canvas reaches over the window and the block, but stays tied to the
     * page: it scrolls with the block. Gives the block as the canvas sees it.
     */
    const reach = (figure: FigureEngine, target: HTMLElement) => {
      const el = canvas.current;
      const box = el?.parentElement?.getBoundingClientRect();
      const home = slot.current?.getBoundingClientRect();
      const points = textPoints(target, figure.writers);
      if (!el || !box || !home || !points || !root.current) return null;
      const { clientWidth, clientHeight } = document.documentElement;
      const r = target.getBoundingClientRect();
      const top = Math.min(0, r.top - 60);
      const bottom = Math.max(clientHeight, r.bottom + 60);
      root.current.style.overflow = "visible";
      el.style.left = `${-box.left}px`;
      el.style.top = `${top - box.top}px`;
      figure.setFrame(clientWidth, bottom - top, home.left + home.width / 2, home.top + home.height / 2 - top, unitOf(home));
      for (let i = 1; i < points.length; i += 2) points[i] -= top;
      const block: Block = {
        left: r.left,
        top: r.top - top,
        width: r.width,
        height: r.height,
      };
      return { points, block };
    };
    /** What both ways between the figure and a block have in common. */
    const change = ({ target, onArrive, onRest }: ParticleForm, out: boolean) => {
      const figure = engine.current;
      if (!figure || (travelling.current && !held.current && out && canvas.current?.style.position === "fixed")) return false;
      const seen = reach(figure, target);
      if (!seen) return false;
      travelling.current = true;
      held.current = out ? target : null;
      const leg: FormLeg = {
        onArrive,
        onRest() {
          if (out) travelling.current = false;
          else settle();
          onRest?.();
        },
      };
      const started = out ? figure.become(seen.points, seen.block, leg) : figure.resume(seen.points, seen.block, leg);
      if (!started) {
        held.current = null;
        settle();
      }
      return started;
    };
    reform.current = () => {
      const figure = engine.current;
      const seen = figure && held.current && reach(figure, held.current);
      if (seen) figure.reform(seen.points, seen.block);
    };

    const dock = (progress: number, target?: ParticleDock) => {
      const figure = engine.current;
      const el = canvas.current;
      if (!figure || !el || travelling.current || held.current) return;
      if (!target || progress <= 0 || progress >= 1) {
        if (progress === 1 || docking.current) figure.setDock(progress);
        if (docking.current) {
          docking.current = false;
          settle();
        }
        return;
      }
      const home = slot.current!.getBoundingClientRect();
      const { clientWidth, clientHeight } = document.documentElement;
      docking.current = true;
      el.style.position = "fixed";
      figure.setFrame(clientWidth, clientHeight, home.left + home.width / 2, home.top + home.height / 2 + target.offsetY, unitOf(home));
      figure.setDock(progress, target);
    };

    return {
      dock,
      travel({ icon, dock: destination, panel, onFrame, onDone }) {
        const figure = engine.current;
        const el = canvas.current;
        const home = slot.current?.getBoundingClientRect();
        if (!figure || !el || !home || (travelling.current && !figure.forming())) return false;
        if (figure.forming()) {
          // A block of the page: the trip sets off from there.
          figure.release();
          held.current = null;
          travelling.current = false;
          untie();
        }
        dock(0);
        spread(figure, el, home);
        const started = figure.travel({
          icon,
          dock: destination,
          ink: panel ? inkOf(panel) : [0, 0, 0],
          panel,
          onFrame,
          onDone() {
            settle();
            onDone?.();
          },
        });
        if (!started) settle();
        return started;
      },
      endTravel() {
        engine.current?.endTravel();
      },
      become: (options) => {
        dock(0);
        return change(options, true);
      },
      resume: (options) => change(options, false),
      reform: () => reform.current(),
    };
  }, []);

  useEffect(() => {
    engine.current?.setState(state);
  }, [state, reduced]);

  useEffect(() => {
    engine.current?.setInk(ink);
  }, [ink, reduced]);

  useEffect(() => {
    engine.current?.setIcons(icons ?? null);
  }, [icons, reduced]);

  // Loudness: the caller's, or a made-up voice of syllables inside phrases.
  useEffect(() => {
    if (state !== "voice") {
      loudness.current = 0;
      return;
    }
    if (level !== undefined) {
      loudness.current = level;
      return;
    }
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / 1000;
      const phrase = Math.max(0, Math.sin(t * 1.3)) ** 0.4;
      const syllable = 0.5 + 0.5 * Math.sin(t * 17 + Math.sin(t * 5.3) * 2);
      loudness.current = 0.12 + 0.55 * phrase * syllable;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [state, level]);

  // The head follows the cursor only at rest.
  const resting = followCursor && state === "idle";
  useEffect(() => {
    if (!resting) pointer.current = { ...pointer.current, on: false };
  }, [resting]);

  return (
    // The root takes only the caller's size and position (so "absolute
    // inset-0" or "h-[600px] w-full" both work); the inner box is what the
    // canvas is positioned against.
    <div
      ref={root}
      className={`overflow-hidden ${className ?? "relative h-[560px] w-full"}`}
      onPointerMove={(event) => {
        if (event.pointerType === "touch") return;
        pointer.current = { x: event.clientX, y: event.clientY, on: resting };
      }}
      onPointerLeave={() => {
        pointer.current = { ...pointer.current, on: false };
      }}
    >
      <div className="relative h-full w-full">
        <canvas
          ref={canvas}
          aria-hidden
          className="pointer-events-none absolute inset-0 h-full w-full"
        />
        <div className="agent-place absolute inset-0 grid place-items-center">
          <div ref={slot} className={iconsOnly ? "h-full w-full" : "h-[80%] w-full"} />
        </div>
      </div>
    </div>
  );
}
