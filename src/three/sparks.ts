import * as THREE from "three";
import type { Figure } from "./figure";

interface Spark {
  p: THREE.Vector3;
  v: THREE.Vector3;
  life: number;
  max: number;
  hot: boolean;
}
interface Arc {
  pts: THREE.Vector3[];
  life: number;
  width: number;
}

const MAX = 900;

/** Sparks and small lightning, drawn as additive ribbons that face the camera. */
export function sparks(fig: Figure) {
  const pos = new Float32Array(MAX * 12);
  const col = new Float32Array(MAX * 12);
  const side = new Float32Array(MAX * 4);
  const idx: number[] = [];
  for (let i = 0; i < MAX; i++) {
    const a = i * 4;
    side.set([-1, 1, -1, 1], a);
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute("side", new THREE.BufferAttribute(side, 1));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    // adds light without covering the page behind the canvas
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    side: THREE.DoubleSide,
    vertexShader: "attribute vec3 color; attribute float side; varying vec3 c; varying float s; void main(){ c = color; s = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
    fragmentShader: "varying vec3 c; varying float s; void main(){ float d = abs(s); float a = smoothstep(1., 0., d); gl_FragColor = vec4(c * a * a + vec3(1.) * smoothstep(.35, 0., d) * max(c.r, c.b) * .8, 0.); }",
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  const live: Spark[] = [];
  const arcs: Arc[] = [];
  let n = 0;
  const A = new THREE.Vector3();
  const ribbon = (a: THREE.Vector3, b: THREE.Vector3, w: number, r: number, gg: number, bl: number, tail = 1) => {
    if (n >= MAX) return;
    A.set(-(b.y - a.y), b.x - a.x, 0);
    const l = A.length() || 1;
    A.multiplyScalar(w / l);
    const o = n * 12;
    pos.set([a.x + A.x, a.y + A.y, a.z, a.x - A.x, a.y - A.y, a.z, b.x + A.x, b.y + A.y, b.z, b.x - A.x, b.y - A.y, b.z], o);
    col.set([r, gg, bl, r, gg, bl, r * tail, gg * tail, bl * tail, r * tail, gg * tail, bl * tail], o);
    n++;
  };
  const near = (R: number) => {
    const s = fig.spots;
    let lo = 0;
    let hi = s.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (s[m].d < R) lo = m + 1;
      else hi = m;
    }
    return s[THREE.MathUtils.clamp(lo + Math.round((Math.random() - 0.5) * 90), 0, s.length - 1)];
  };
  const toRoot = (p: THREE.Vector3, inHead: boolean) => (inHead ? p.applyMatrix4(fig.head.matrix.clone().multiply(fig.inHead.matrix)) : p);

  return {
    mesh,
    /** rate: sparks a second; R: where the front is */
    step(dt: number, rate: number, arcRate: number, R: number) {
      let births = rate * dt;
      births = Math.floor(births) + (Math.random() < births % 1 ? 1 : 0);
      for (let i = 0; i < births && live.length < 260; i++) {
        const s = near(R);
        const p = toRoot(s.p.clone(), s.head).addScaledVector(s.n, 0.06);
        const burst = 1.4 + Math.random() ** 2 * 5;
        const v = s.n.clone().multiplyScalar(burst).add(new THREE.Vector3((Math.random() - 0.5) * 2.6, Math.random() * 2.6, Math.random() * 1.5));
        const max = 0.35 + Math.random() * 0.75;
        live.push({ p, v, life: max, max, hot: Math.random() < 0.55 });
      }
      if (Math.random() < arcRate * dt) {
        const a = near(R);
        const b = near(R + (Math.random() - 0.5) * 0.8);
        if (a.head === b.head && a.p.distanceTo(b.p) < 1.8) {
          const s = toRoot(a.p.clone().addScaledVector(a.n, 0.05), a.head);
          const e = toRoot(b.p.clone().addScaledVector(b.n, 0.05), b.head);
          const out = a.n.clone().add(b.n).normalize();
          const L = s.distanceTo(e);
          const pts = Array.from({ length: 13 }, (_, i) => {
            const t = i / 12;
            const j = Math.sin(Math.PI * t) * L * 0.16;
            return s.clone().lerp(e, t).addScaledVector(out, Math.sin(Math.PI * t) * L * 0.28)
              .add(new THREE.Vector3((Math.random() - 0.5) * j * 2, (Math.random() - 0.5) * j * 2, (Math.random() - 0.5) * j));
          });
          arcs.push({ pts, life: 0.07 + Math.random() * 0.12, width: 0.018 + Math.random() * 0.02 });
        }
      }
      n = 0;
      for (let i = arcs.length - 1; i >= 0; i--) {
        const a = arcs[i];
        a.life -= dt;
        if (a.life <= 0) {
          arcs.splice(i, 1);
          continue;
        }
        const f = 0.6 + Math.random() * 0.6;
        for (let k = 0; k < a.pts.length - 1; k++) {
          ribbon(a.pts[k], a.pts[k + 1], a.width, 0.45 * f, 0.85 * f, 1.3 * f);
          ribbon(a.pts[k], a.pts[k + 1], a.width * 5, 0.05 * f, 0.13 * f, 0.26 * f);
        }
      }
      for (let i = live.length - 1; i >= 0; i--) {
        const s = live[i];
        s.life -= dt;
        if (s.life <= 0) {
          live.splice(i, 1);
          continue;
        }
        s.v.y -= 7.5 * dt;
        s.v.multiplyScalar(Math.exp(-dt * 1.3));
        const from = s.p.clone().addScaledVector(s.v, -0.035);
        s.p.addScaledVector(s.v, dt);
        const f = Math.min(1, (s.life / s.max) * 1.6);
        const c = s.hot ? [1.5, 0.75, 0.25] : [0.6, 1.0, 1.4];
        ribbon(s.p, from, 0.017, c[0] * f, c[1] * f, c[2] * f, 0.05);
        ribbon(s.p, from, 0.07, c[0] * f * 0.14, c[1] * f * 0.14, c[2] * f * 0.14, 0);
      }
      g.setDrawRange(0, n * 6);
      g.attributes.position.needsUpdate = true;
      g.attributes.color.needsUpdate = true;
      return arcs.length;
    },
  };
}
