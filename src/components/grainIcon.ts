import { GRAIN_CHANCE, GRAIN_PX, iconKeep, TRAVEL_PITCH as POSE_PITCH, TRAVEL_YAW as POSE_YAW, projectTravelShape, type Shape } from './ui/particle-agent';

/**
 * Une icône en volume, faite de billes, dessinée dans un canvas. Elle tourne
 * avec le défilement, se balance, suit un peu le curseur et peut se transformer
 * en une autre icône.
 */
export interface GrainIcon {
  /** Se transforme en une autre forme, d'un coup si elle est cachée. */
  become(shape: Shape, visible: boolean): void;
  /** Reprend la pose neutre, sous cette forme et à cet angle. */
  reset(shape: Shape, angle: number): void;
  /** L'angle à rejoindre, en radians : il suit le défilement. */
  turnTo(angle: number): void;
  /** L'élan donné par le défilement, en hauteurs d'écran. */
  push(amount: number): void;
  /** Les billes viennent de se poser : un léger rebond. */
  land(): void;
  look(x: number, y: number): void;
  /** Les billes telles qu'on les voit : x, y (0 à 1) et présence. */
  points(): Float32Array;
  /** Le centre et la largeur de l'icône dans la fenêtre. */
  place(): { x: number; y: number; size: number };
  draw(): void;
  /** Anime jusqu'à l'appel de la fonction rendue. */
  play(): () => void;
}

/** Le canvas dépasse l'icône d'autant, pour qu'elle tourne et rebondisse sans être coupée. */
const ROOM = 1.3;
/** Durée d'un changement de forme, en secondes. */
const MORPH = 0.55;

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Les billes ont la taille et l'éclairage de celles du personnage, quelle que soit la taille de l'icône. */
export function createGrainIcon(canvas: HTMLCanvasElement, first: Shape): GrainIcon {
  const ctx = canvas.getContext('2d')!;
  const current: Shape = { pos: first.pos.slice(), nor: first.nor.slice() };
  const seen = new Float32Array(first.pos.length);
  let from: Shape | null = null;
  let to = first;
  let morph = 1;
  let turn = 0, aim = 0;
  let clock = 0;
  // Deux ressorts souples : la rotation et la taille.
  let swing = 0, swingSpeed = 0;
  let size = 1, sizeSpeed = 0;
  let lookX = 0, lookY = 0, aimX = 0, aimY = 0;
  let sheet: ImageData | null = null;
  /** Ce que chaque pixel a reçu de lumière, de 0 à 1, avant de passer dans l'image. */
  let cover = new Float32Array(0);

  const project = (out: Float32Array) => {
    const yaw = turn + 0.2 * Math.sin(clock * 1.15) + swing + lookX * 0.35;
    const pitch = 0.1 * Math.sin(clock * 1.7) + lookY * 0.25 + Math.abs(swing) * 0.12;
    // Autant de billes visibles au pixel que le personnage, quelle que soit la taille.
    projectTravelShape(current, POSE_YAW + yaw, POSE_PITCH + pitch, out, iconKeep(canvas.clientWidth / ROOM, current.pos.length / 3));
    // Étirée en hauteur quand elle s'affine, comme un objet élastique.
    const tall = size, wide = 2 - size;
    const bob = 0.018 * Math.sin(clock * 2.1);
    for (let i = 0; i < out.length; i += 3) {
      out[i] = 0.5 + (out[i] - 0.5) * wide;
      out[i + 1] = 0.5 + (out[i + 1] - 0.5) * tall - bob;
    }
    return out;
  };

  const settle = () => {
    current.pos.set(to.pos);
    current.nor.set(to.nor);
    from = null;
    morph = 1;
  };

  const step = (dt: number) => {
    clock += dt;
    // Assez vif pour coller au défilement, assez doux pour gommer les crans de la molette.
    turn += (aim - turn) * (1 - Math.exp(-dt * 12));
    swingSpeed += (-38 * swing - 4.6 * swingSpeed) * dt;
    swing += swingSpeed * dt;
    sizeSpeed += (-170 * (size - 1) - 10 * sizeSpeed) * dt;
    size = clamp(size + sizeSpeed * dt, 0.8, 1.2);
    const ease = Math.min(1, dt * 5);
    lookX += (aimX - lookX) * ease;
    lookY += (aimY - lookY) * ease;
    if (!from) return;
    morph = Math.min(1, morph + dt / MORPH);
    const { pos, nor } = current;
    const puff = 1 + 0.16 * Math.sin(Math.PI * morph);
    for (let i = 0; i < pos.length; i += 3) {
      // Le changement descend le long de l'icône.
      const late = clamp(0.5 - from.pos[i + 1], 0, 1);
      const t = smooth(clamp(morph * 1.6 - late * 0.6, 0, 1));
      for (let j = i; j < i + 3; j++) {
        pos[j] = from.pos[j] + (to.pos[j] - from.pos[j]) * t;
        nor[j] = from.nor[j] + (to.nor[j] - from.nor[j]) * t;
      }
      pos[i] *= puff;
      pos[i + 1] *= puff;
    }
    if (morph === 1) {
      settle();
      sizeSpeed += 1.1;
    }
  };

  const draw = () => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const side = Math.round(canvas.clientWidth * ratio);
    if (!side) return;
    if (canvas.width !== side || !sheet) {
      canvas.width = canvas.height = side;
      sheet = ctx.createImageData(side, side);
      cover = new Float32Array(side * side);
    }
    const [r, g, b] = (getComputedStyle(canvas).color.match(/[\d.]+/g) ?? [0, 0, 0]).map(Number);
    const { data } = sheet;
    cover.fill(0);
    project(seen);
    const scale = side / ROOM;
    const edge = (side - scale) / 2;
    let left = side, right = 0, top = side, bottom = 0;
    // Comme le personnage : chaque bille est un peu transparente, plus grosse
    // là où elle éclaire, et elles s'additionnent.
    for (let i = 0; i < seen.length; i += 3) {
      const light = Math.min(1, seen[i + 2]);
      if (light < 0.004) continue;
      // Pas le même tirage que celui qui choisit les billes visibles.
      const chance = GRAIN_CHANCE[GRAIN_CHANCE.length - 1 - (i / 3) % GRAIN_CHANCE.length];
      const across = GRAIN_PX * (0.8 + 0.7 * light) * (0.75 + 0.5 * chance) * ratio;
      const n = Math.max(1, Math.round(across));
      // Un point au cœur plein, comme ceux du personnage, pas un carré délavé.
      const alpha = light;
      const x0 = Math.round(edge + seen[i] * scale - n / 2);
      const y0 = Math.round(edge + seen[i + 1] * scale - n / 2);
      if (x0 < 0 || y0 < 0 || x0 + n > side || y0 + n > side) continue;
      left = Math.min(left, x0); right = Math.max(right, x0 + n);
      top = Math.min(top, y0); bottom = Math.max(bottom, y0 + n);
      for (let y = y0; y < y0 + n; y++) {
        for (let x = x0, at = y * side + x0; x < x0 + n; x++, at++) {
          if (n > 2 && (x - x0 - (n - 1) / 2) ** 2 + (y - y0 - (n - 1) / 2) ** 2 > (n * n) / 4) continue;
          cover[at] += alpha * (1 - cover[at]);
        }
      }
    }
    data.fill(0);
    for (let y = top; y < bottom; y++) {
      for (let x = left, at = y * side + left; x < right; x++, at++) {
        const a = cover[at];
        if (!a) continue;
        data[at * 4] = r;
        data[at * 4 + 1] = g;
        data[at * 4 + 2] = b;
        data[at * 4 + 3] = a * 255;
      }
    }
    ctx.putImageData(sheet, 0, 0);
    ctx.putImageData(sheet, 0, 0);
  };

  // Une icône immobile doit aussi suivre le thème.
  new MutationObserver(draw).observe(document.documentElement, { attributeFilter: ['data-theme'] });

  return {
    become(shape, visible) {
      if (shape === to) return;
      to = shape;
      if (!visible) {
        settle();
        draw();
        return;
      }
      from = { pos: current.pos.slice(), nor: current.nor.slice() };
      morph = 0;
    },
    reset(shape, angle) {
      to = shape;
      settle();
      turn = aim = angle;
      clock = swing = swingSpeed = sizeSpeed = lookX = lookY = aimX = aimY = 0;
      size = 1;
      // Elle peut reparaître avant la prochaine image animée : sans cela, on
      // verrait un instant son ancienne forme.
      draw();
    },
    push(amount) {
      swingSpeed = clamp(swingSpeed + amount * 5, -4, 4);
    },
    turnTo(angle) {
      aim = angle;
      // Après un grand saut dans la page, un tour au plus, pas un par section passée.
      turn += Math.trunc((aim - turn) / (Math.PI * 2)) * Math.PI * 2;
    },
    land() {
      sizeSpeed += 1.6;
    },
    look(x, y) {
      const { x: cx, y: cy } = this.place();
      aimX = clamp((x - cx) / window.innerWidth, -1, 1);
      aimY = clamp((y - cy) / window.innerHeight, -1, 1);
    },
    points: () => project(new Float32Array(seen.length)),
    place() {
      const { left, top, width, height } = canvas.getBoundingClientRect();
      return { x: left + width / 2, y: top + height / 2, size: width / ROOM };
    },
    draw,
    play() {
      let last = performance.now();
      let raf = requestAnimationFrame(function tick(now) {
        step(clamp((now - last) / 1000, 0, 0.033));
        last = now;
        draw();
        raf = requestAnimationFrame(tick);
      });
      return () => cancelAnimationFrame(raf);
    },
  };
}
