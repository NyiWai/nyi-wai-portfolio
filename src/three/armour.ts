import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/* The armour is built entirely in code: every plate is a patch of a curved
   surface, given thickness and a chamfered edge. No model files to download. */

type Surface = (s: number, t: number) => THREE.Vector3;
type Vec3 = [number, number, number];

export interface Part {
  object: THREE.Object3D;
  /** offset from the worn position when the armour is apart */
  away: Vec3;
  /** extra rotation when apart */
  turn: Vec3;
  /** 0..0.6: later parts move later */
  delay: number;
}

export interface Armour {
  group: THREE.Group;
  parts: Part[];
}

const lerp = THREE.MathUtils.lerp;

/** Turn a surface into a solid plate with a chamfered rim. */
function plate(f: Surface, thickness = 0.1, centre = new THREE.Vector3(), ns = 14, nt = 10) {
  const rim = 0.035;
  const steps = (n: number) => [0, ...Array.from({ length: n + 1 }, (_, i) => lerp(rim, 1 - rim, i / n)), 1];
  const S = steps(ns);
  const T = steps(nt);
  const pos: number[] = [];
  const idx: number[] = [];
  const e = 0.004;
  const layer = (outer: boolean) => {
    for (const t of T)
      for (const s of S) {
        const p = f(s, t);
        const a = f(Math.min(1, s + e), t).sub(f(Math.max(0, s - e), t));
        const b = f(s, Math.min(1, t + e)).sub(f(s, Math.max(0, t - e)));
        const n = a.cross(b).normalize();
        if (n.dot(p.clone().sub(centre)) < 0) n.negate();
        const edge = s === 0 || s === 1 || t === 0 || t === 1;
        p.addScaledVector(n, outer ? (edge ? thickness * 0.45 : thickness) : 0);
        pos.push(p.x, p.y, p.z);
      }
  };
  layer(true);
  layer(false);
  const w = S.length;
  const h = T.length;
  const half = w * h;
  for (let j = 0; j < h - 1; j++)
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i;
      idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
      idx.push(half + a, half + a + w, half + a + 1, half + a + 1, half + a + w, half + a + w + 1);
    }
  const wall = (a: number, b: number) => idx.push(a, half + a, b, b, half + a, half + b);
  for (let i = 0; i < w - 1; i++) {
    wall(i, i + 1);
    wall((h - 1) * w + i + 1, (h - 1) * w + i);
  }
  for (let j = 0; j < h - 1; j++) {
    wall((j + 1) * w, j * w);
    wall(j * w + w - 1, (j + 1) * w + w - 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return toCreasedNormals(g, 0.5);
}

export function makeMaterials() {
  const metal = (color: string, roughness: number, metalness = 0.9) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
  return {
    steel: metal("#d3d9e0", 0.3),
    iron: metal("#3a3f48", 0.38),
    brass: metal("#d8a24a", 0.3),
    dark: new THREE.MeshStandardMaterial({ color: "#08090b", roughness: 0.9, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ color: "#ffd98a", side: THREE.DoubleSide, toneMapped: false }),
  };
}
export type Materials = ReturnType<typeof makeMaterials>;

/* ---------- helm ---------- */

const PROFILE = {
  v: [-1, -0.8, -0.5, -0.2, 0.1, 0.4, 0.7, 0.9, 1],
  w: [0.62, 1.0, 1.42, 1.7, 1.84, 1.86, 1.55, 0.95, 0.04],
  d: [1.25, 1.55, 1.78, 1.88, 1.92, 1.9, 1.55, 0.95, 0.04],
  y: [-2.3, -1.9, -1.2, -0.48, 0.25, 1.0, 1.75, 2.2, 2.34],
};
const curves = (["w", "d", "y"] as const).map(
  (k) => new THREE.SplineCurve(PROFILE.v.map((v, i) => new THREE.Vector2(v, PROFILE[k][i]))),
);
function profile(v: number) {
  const n = PROFILE.v.length - 1;
  let i = 0;
  while (i < n - 1 && v > PROFILE.v[i + 1]) i++;
  const u = (i + (v - PROFILE.v[i]) / (PROFILE.v[i + 1] - PROFILE.v[i])) / n;
  return curves.map((c) => c.getPoint(THREE.MathUtils.clamp(u, 0, 1)).y);
}
/** theta 0 is straight ahead; v runs from chin (-1) to crown (1). */
function helmPoint(theta: number, v: number, lift = 0) {
  const [w, d, y] = profile(v);
  const keel = 0.34 * Math.exp(-((theta / 0.3) ** 2)) * THREE.MathUtils.smoothstep(1 - v, 0.1, 0.7);
  return new THREE.Vector3((w + lift) * Math.sin(theta), y, (d + lift + keel) * Math.cos(theta));
}
/** Four corners in (theta, v): bottom-inner, bottom-outer, top-outer, top-inner. */
function helmPatch(c: [number, number][], lift = 0, bow = 0): Surface {
  return (s, t) => {
    const th = lerp(lerp(c[0][0], c[1][0], s), lerp(c[3][0], c[2][0], s), t);
    const v = lerp(lerp(c[0][1], c[1][1], s), lerp(c[3][1], c[2][1], s), t) + bow * Math.sin(s * Math.PI) * (1 - t);
    return helmPoint(th, v, lift);
  };
}

export function buildHelm(m: Materials): Armour {
  const group = new THREE.Group();
  const parts: Part[] = [];
  const add = (object: THREE.Object3D, away: Vec3, turn: Vec3, delay: number) => {
    group.add(object);
    parts.push({ object, away, turn, delay });
  };
  const mesh = (f: Surface, mat: THREE.Material, th = 0.1) => new THREE.Mesh(plate(f, th), mat);

  for (const k of [-1, 1]) {
    const q = (c: [number, number][]) => c.map(([a, v]) => [a * k, v] as [number, number]);

    // skull half, with the dark liner and the lit eye riding inside it
    const skull = new THREE.Group();
    skull.add(mesh(helmPatch(q([[1.0, 0.16], [3.1, -0.45], [3.1, 0.985], [0.2, 0.985]])), m.steel, 0.12));
    skull.add(mesh(helmPatch(q([[0.9, -0.75], [3.1, -0.8], [3.1, -0.46], [1.35, 0.1]]), -0.04), m.iron, 0.08));
    const hinge = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.26, 8), m.iron);
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.34, 20), m.brass);
    for (const c of [hinge, pin]) {
      c.rotation.z = Math.PI / 2;
      c.position.set(1.98 * k, 0.1, 0.1);
      skull.add(c);
    }
    // swept horn plates rising from the temple, one behind another
    for (let i = 0; i < 3; i++) {
      const f: Surface = (s, t) => {
        const w = (0.34 - i * 0.05) * (1 - t ** 1.6);
        return new THREE.Vector3(
          k * (1.86 + 0.75 * t ** 1.7 + i * 0.05),
          0.35 + i * 0.1 + (1.5 + i * 0.42) * t,
          0.35 - i * 0.5 - 0.7 * t + (s - 0.5) * 2 * w,
        );
      };
      skull.add(new THREE.Mesh(plate(f, 0.09, new THREE.Vector3(), 6, 12), i === 1 ? m.steel : m.iron));
    }
    add(skull, [3.0 * k, -1.15, -2.2], [0.05, -0.35 * k, -0.3 * k], 0.12);

    // cheek plates
    const cheek = new THREE.Group();
    cheek.add(mesh(helmPatch(q([[0.1, -0.8], [0.95, -0.62], [1.32, 0.06], [0.1, -0.2]]), 0.08), m.steel, 0.12));
    cheek.add(mesh(helmPatch(q([[0.5, -0.62], [0.98, -0.5], [1.1, -0.32], [0.42, -0.44]]), 0.21), m.iron, 0.05));
    cheek.add(mesh(helmPatch(q([[0.12, -0.99], [0.95, -0.72], [0.9, -0.62], [0.12, -0.83]]), -0.02), m.iron, 0.1));
    cheek.add(mesh(helmPatch(q([[0, -1], [1.3, -0.8], [1.3, 0.25], [0, 0.25]]), -0.14), m.dark, 0.02));
    cheek.add(mesh(helmPatch(q([[0.2, -0.13], [0.92, 0.05], [0.92, 0.125], [0.2, -0.035]]), -0.08), m.glow, 0.03));
    add(cheek, [2.9 * k, -1.0, 0.0], [0.1, -0.55 * k, -0.18 * k], 0.24);
  }

  // brow: two slanting plates meeting on the keel
  const brow = new THREE.Group();
  for (const k of [-1, 1]) {
    const q = (c: [number, number][]) => c.map(([a, v]) => [a * k, v] as [number, number]);
    brow.add(mesh(helmPatch(q([[0.0, -0.06], [1.18, 0.15], [0.98, 0.5], [0.0, 0.42]]), 0.14), m.iron, 0.12));
    brow.add(mesh(helmPatch(q([[0.0, 0.42], [0.8, 0.5], [0.34, 0.9], [0.0, 0.93]]), 0.04), m.steel, 0.1));
  }
  // nasal: a blade running from the brow to the chin
  const nasal: Surface = (s, t) => {
    const w = lerp(0.1, 0.36, t ** 1.5);
    const p = helmPoint(0, lerp(-0.8, 0.0, t), 0.24);
    return new THREE.Vector3((s - 0.5) * 2 * w, p.y, p.z - Math.abs(s - 0.5) * 0.5 * w);
  };
  // it rests on the breastplate while the helm is open
  add(new THREE.Mesh(plate(nasal, 0.1, new THREE.Vector3(), 10, 10), m.steel), [0, -3.45, -0.75], [0.05, 0, 0], 0.4);
  add(brow, [0, 1.85, -0.2], [-0.3, 0, 0], 0.3);

  // Crest: tiers that narrow as they rise, after the stacked roofs of a pyatthat spire
  const crest = new THREE.Group();
  for (let i = 0; i < 5; i++) {
    const w = 0.62 - i * 0.1;
    const y = 2.2 + i * 0.34;
    for (const k of [-1, 1]) {
      const f: Surface = (s, t) =>
        new THREE.Vector3(
          k * w * s,
          y + 0.42 * (1 - t) * (1 - s) + 0.3 * s ** 3 - 0.12 * s,
          0.55 - i * 0.12 + (t - 0.5) * -1.5 * (1 - 0.6 * s) * (1 - i * 0.12) - 0.25,
        );
      crest.add(new THREE.Mesh(plate(f, 0.07, new THREE.Vector3(0, y - 1, 0), 8, 6), i % 2 ? m.iron : m.steel));
    }
  }
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.11, 1.0, 8), m.brass);
  spire.position.set(0, 4.35, -0.2);
  crest.add(spire);
  add(crest, [0, 1.15, -0.5], [0.12, 0, 0], 0.0);

  return { group, parts };
}

/* ---------- body ---------- */

export function buildBody(m: Materials): Armour {
  const group = new THREE.Group();
  const parts: Part[] = [];
  const add = (object: THREE.Object3D, away: Vec3, turn: Vec3, delay: number) => {
    group.add(object);
    parts.push({ object, away, turn, delay });
  };

  // Shoulders: tiers that flare upward at the tip, like Burmese court dress
  for (const k of [-1, 1])
    for (let i = 0; i < 4; i++) {
      const L = 1.75 + i * 0.3;
      const W = 1.0 + i * 0.05;
      const f: Surface = (s, t) => {
        const a = (s - 0.5) * 2.5;
        const w = W * (0.72 + 0.4 * Math.sin(t * Math.PI * 0.75)) * (1 - t ** 5 * 0.96);
        return new THREE.Vector3(
          k * (t * L),
          w * Math.cos(a) * 0.75 - 0.75 * t + (1.9 + i * 0.12) * t ** 3.2,
          w * Math.sin(a) * 1.15,
        );
      };
      const p = new THREE.Mesh(plate(f, 0.1, new THREE.Vector3(k, -2, 0), 14, 16), i % 2 ? m.iron : m.steel);
      p.position.set(k * (1.62 + i * 0.13), -0.95 - i * 0.52, 0.15 + i * 0.05);
      p.rotation.z = k * (-0.02 - i * 0.1);
      p.rotation.x = 0.12;
      add(p, [k * (3 + i), 1.2 - i * 0.7, 2], [0.6, 0.8 * k, 0.5 * k], 0.1 * i);
    }

  // Gorget
  for (let i = 0; i < 2; i++) {
    const f: Surface = (s, t) => {
      const a = (s - 0.5) * 3.9;
      const r = 1.18 + (1 - t) * (0.42 + i * 0.3);
      const dip = Math.exp(-((a / 0.55) ** 2)) * (0.5 + i * 0.12);
      return new THREE.Vector3(r * Math.sin(a) * 1.1, -0.82 - i * 0.16 - (1 - t) * 0.55 - dip * (1 - t * 0.55), r * Math.cos(a) * 0.8 - 0.05);
    };
    const g = new THREE.Mesh(plate(f, 0.09, new THREE.Vector3(0, -1.2, 0), 26, 6), i ? m.steel : m.iron);
    g.position.y = 0.02;
    add(g, [0, -3, 3], [1, 0, 0], 0.3 - i * 0.1);
  }

  // Chest: rows of overlapping lamellar scales
  const scale: Surface = (s, t) => {
    const x = (s - 0.5) * 0.54;
    const tip = 0.2 * (1 - (Math.abs(s - 0.5) * 2) ** 1.6);
    return new THREE.Vector3(x, lerp(-0.36 - tip, 0.3, t), 0.1 * Math.cos((s - 0.5) * 3) + (1 - t) * 0.12);
  };
  const scaleGeo = plate(scale, 0.05, new THREE.Vector3(0, 0, -2), 6, 6);
  const rivetGeo = new THREE.SphereGeometry(0.045, 10, 8);
  for (let r = 0; r < 4; r++) {
    const n = r % 2 ? 6 : 7;
    for (let c = 0; c < n; c++) {
      const x = (c - (n - 1) / 2) * 0.54;
      const s = new THREE.Mesh(scaleGeo, (r + c) % 2 || r % 2 ? m.iron : m.steel);
      const rivet = new THREE.Mesh(rivetGeo, m.brass);
      rivet.position.set(0, -0.16, 0.22);
      s.add(rivet);
      s.position.set(x, -1.95 - r * 0.42 + Math.abs(x) * 0.12, 0.62 + (3 - r) * 0.05 + 0.25 * Math.cos(x * 0.75));
      s.rotation.y = x * 0.22;
      add(s, [x * 2.5, -2.5 - r * 0.6, 3], [2, x, 0], 0.15 + r * 0.08 + Math.abs(x) * 0.08);
    }
  }
  return { group, parts };
}

/** Pose parts between apart (0) and worn (1). */
export function pose(parts: Part[], amount: number, base: Map<THREE.Object3D, { p: THREE.Vector3; r: THREE.Euler }>) {
  for (const { object, away, turn, delay } of parts) {
    let b = base.get(object);
    if (!b) base.set(object, (b = { p: object.position.clone(), r: object.rotation.clone() }));
    const x = THREE.MathUtils.clamp((amount * 1.6 - delay) / (1.6 - 0.6), 0, 1);
    const k = 1 - x * x * (3 - 2 * x);
    object.position.set(b.p.x + away[0] * k, b.p.y + away[1] * k, b.p.z + away[2] * k);
    object.rotation.set(b.r.x + turn[0] * k, b.r.y + turn[1] * k, b.r.z + turn[2] * k);
  }
}

/** Studio light for the metal: soft boxes baked into an environment map. */
export function studio(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  const box = (color: string, power: number, pos: Vec3, size: [number, number]) => {
    const b = new THREE.Mesh(
      new THREE.PlaneGeometry(...size),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    b.position.set(...pos);
    b.lookAt(0, 0, 0);
    s.add(b);
  };
  s.background = new THREE.Color("#1d191f");
  box("#ffffff", 9, [-4, 7, 5], [6, 3]);
  box("#dfe9ff", 5, [8, 2, 3], [2, 8]);
  box("#ff3a3a", 2.2, [-9, -1, 1], [3, 9]);
  box("#ffffff", 2.2, [0, 1, 10], [7, 2]);
  box("#ff5040", 1.6, [0, -8, 3], [10, 4]);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return tex;
}
