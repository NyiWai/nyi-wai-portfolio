import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/* One figure, two skins. Both bodies share the same space; a shared "front"
   sweeps out from the temple and decides which of the two is visible. */

const DIR = `${import.meta.env.BASE_URL}figure/`;
const HEAD_PIVOT = new THREE.Vector3(0, -1.7, -1.2);
export const SHOCK = new THREE.Vector3(1.15, 0.55, -0.75);
export const REACH = 7.6;
/** the head sits this much lower than it was modelled, for a shorter neck */
export const HEAD_DROP = 0.3;

interface MeshInfo {
  name: string;
  nv: number;
  ni: number;
  pos: number;
  nor: number;
  idx: number;
  att: number;
  wide: boolean;
}
interface EyeInfo {
  c: [number, number, number];
  r: number;
  rim: [number, number, number][];
}
interface Model {
  meshes: MeshInfo[];
  eyes: EyeInfo[];
}
export interface Assets {
  geo: Record<string, THREE.BufferGeometry>;
  eyes: EyeInfo[];
  face: THREE.Texture;
}

let pending: Promise<Assets> | undefined;
/** Downloads once; both scenes share the result. */
export function loadAssets() {
  return (pending ??= (async () => {
    const get = async (f: string) => {
      const r = await fetch(DIR + f);
      if (!r.ok) throw new Error(`${f}: ${r.status}`);
      return r;
    };
    const [info, bin, face] = await Promise.all([
      get("model.json").then((r) => r.json() as Promise<Model>),
      get("model.bin").then((r) => r.arrayBuffer()),
      new THREE.TextureLoader().loadAsync(`${DIR}face.jpg`),
    ]);
    face.colorSpace = THREE.SRGBColorSpace;
    face.anisotropy = 8;
    const geo: Assets["geo"] = {};
    for (const m of info.meshes) {
      const g = new THREE.BufferGeometry();
      const p = Float32Array.from(new Int16Array(bin, m.pos, m.nv * 3), (v) => (v / 32767) * 8);
      g.setAttribute("position", new THREE.BufferAttribute(p, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(bin, m.nor, m.nv * 3), 3, true));
      g.setAttribute("att", new THREE.BufferAttribute(new Int16Array(bin, m.att, m.nv * 4), 4, true));
      g.setIndex(new THREE.BufferAttribute(m.wide ? new Uint32Array(bin, m.idx, m.ni) : new Uint16Array(bin, m.idx, m.ni), 1));
      geo[m.name] = g;
    }
    return { geo, eyes: info.eyes, face };
  })().catch((e) => {
    pending = undefined;
    throw e;
  }));
}

/* ---------- shading ---------- */

export interface Uniforms {
  uR: { value: number };
  uTime: { value: number };
  uShock: { value: THREE.Vector3 };
  uFace: { value: THREE.Texture };
  uHot: { value: THREE.Color };
}

type Side = "human" | "robot";
interface Skin {
  side: Side;
  /** GLSL run on the base colour; may read vAtt, vP and write diffuseColor, rough, metal, bump */
  paint?: string;
  shell?: boolean;
  attr?: boolean;
  offset?: THREE.Vector3;
}

const FRONT = /* glsl */ `
  uniform float uR, uTime; uniform vec3 uShock, uHot; uniform sampler2D uFace;
  varying vec3 vP; varying vec4 vAtt;
  float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
  float front(vec3 p){
    vec3 q = p + .16 * vec3(vn(p*2.3), vn(p*2.3+9.), vn(p*2.3+17.));
    float cell = h31(floor(q * vec3(3.1, 3.6, 3.1)) + 5.);
    return distance(p, uShock) + (cell - .5) * .62 + (vn(p * 13.) - .5) * .12 - uR;
  }
  vec3 bumpBy(vec3 n, vec3 pos, float h){
    vec3 a = dFdx(pos), b = dFdy(pos); vec3 r1 = cross(b, n), r2 = cross(n, a);
    float det = dot(a, r1); vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    return normalize(abs(det) * n - g);
  }`;

export function skinned<T extends THREE.MeshStandardMaterial>(mat: T, u: Uniforms, s: Skin): T {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uOff: { value: s.offset ?? new THREE.Vector3() } });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>\n${s.attr ? "attribute vec4 att;" : ""} uniform vec3 uOff; varying vec3 vP; varying vec4 vAtt;`)
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vAtt = ${s.attr ? "att" : "vec4(1.)"}; vP = position + uOff;
        ${s.shell ? "transformed += normal * .045 * smoothstep(-.03, .03, att.x);" : ""}`,
      );
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRONT}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float edge = front(vP);
        ${s.side === "human" ? "if (edge < 0.) discard;" : "if (edge > 0.) discard;"}
        float bump = 0., rough = roughness, metal = metalness, ao = vAtt.w; vec3 lit = vec3(0.);
        ${s.paint ?? ""}`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = rough;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metal;")
      .replace("#include <normal_fragment_maps>", "normal = bumpBy(normal, -vViewPosition, bump);")
      .replace(
        "#include <emissivemap_fragment>",
        `totalEmissiveRadiance += lit;
        float flick = .65 + .35 * sin(uTime * 61. + vP.y * 9.) * sin(uTime * 37. + vP.x * 7.);
        float live = smoothstep(-.6, .1, uR);
        ${
          s.side === "human"
            ? "totalEmissiveRadiance += uHot * live * flick * (4. * smoothstep(.05, 0., edge) + .35 * smoothstep(.4, 0., edge));"
            : "totalEmissiveRadiance += uHot * flick * (2.5 * smoothstep(-.035, 0., edge) + .3 * smoothstep(-.5, 0., edge));"
        }`,
      )
      .replace(
        "#include <aomap_fragment>",
        "reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao; reflectedLight.directDiffuse *= mix(.45, 1., ao); reflectedLight.directSpecular *= ao;",
      );
  };
  mat.customProgramCacheKey = () => JSON.stringify([s.side, s.paint, s.shell, s.attr]);
  mat.side = THREE.DoubleSide;
  return mat;
}

const FACE_UV = "vec2((vP.x + 1.5) / 3., (vP.y + 2.2) / 3.2)";
const PAINT = {
  skin: `vec3 t = texture2D(uFace, ${FACE_UV}).rgb;
    vec3 flatSkin = vec3(.630, .307, .163);
    diffuseColor.rgb = vP.z > -.95 && abs(vP.x) < 1.45 && vP.y > -2.15 && vP.y < .95 ? t : flatSkin;
    float ear = smoothstep(1.2, 1.45, abs(vP.x)) * smoothstep(.4, .0, vP.y);
    diffuseColor.rgb *= mix(vec3(1.), vec3(1.08, .8, .74), ear);
    // short fade under the hair
    float fade = smoothstep(-1.0, .5, vP.y) * smoothstep(-.62, -.95, vP.z);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.03, .024, .02), fade * .8 * (1. - ear));
    ao = mix(.5, 1., ao);`,
  neck: `diffuseColor.rgb = vec3(.57, .27, .14); ao = mix(.35, 1., ao);`,
  hair: `diffuseColor.rgb = mix(vec3(.006, .005, .005), vec3(.022, .017, .015), vAtt.z);
    float strand = vn(vec3(dot(vP, vec3(.55, .25, .80)) * 46., dot(vP, vec3(-.2, .95, -.2)) * 46., dot(vP, vec3(.8, .1, -.6)) * 1.7));
    bump = .005 * strand; diffuseColor.rgb *= .6 + .9 * strand; ao = mix(.35, 1., ao);`,
  shirt: `float weave = vn(vP * vec3(70., 26., 70.)) * .5 + vn(vP * vec3(26., 90., 26.)) * .5;
    diffuseColor.rgb = vec3(.15, .27, .56) * (.82 + .36 * weave);
    float placket = min(abs(vP.x - .17), abs(vP.x + .17));
    if (vP.z > -1.) { float l = 1. - smoothstep(.006, .016, placket); diffuseColor.rgb *= 1. - .4 * l; bump -= .008 * l; }
    float yoke = 1. - smoothstep(.006, .016, abs(vP.y + 3.12 + .1 * abs(vP.x)));
    if (abs(vP.x) > .85) { diffuseColor.rgb *= 1. - .3 * yoke; bump -= .006 * yoke; }
    ao = mix(.3, 1., ao);`,
  robotHead: `if (vAtt.z < 0.) discard;
    float shell = smoothstep(-.006, .006, vAtt.x);
    vec3 t = texture2D(uFace, ${FACE_UV}).rgb;
    float g = dot(t, vec3(.35, .5, .15));
    vec3 face = vec3(.40, .425, .46) * clamp(pow(g / .40, 1.3), .03, 1.15);
    if (vP.z < -.95) face = vec3(.08);
    diffuseColor.rgb = mix(face, vec3(.80, .82, .85), shell);
    rough = mix(.50, .16, shell); metal = .05;
    if (!gl_FrontFacing) { diffuseColor.rgb = vec3(.02); rough = .8; }
    float gap = 1. - smoothstep(.010, .024, abs(vAtt.x));
    float ax = abs(vP.x), sd = 9.;
    if (vP.y > .62 && vP.z > -1.) sd = min(sd, abs(ax - .30 - .42 * (vP.y - .6)));
    if (vP.y > .30) sd = min(sd, abs(vP.z + .98 + .3 * (vP.y - 1.2)));
    if (vP.y < -.35 && ax < 1.25) sd = min(sd, abs(vP.z + .70 + .30 * (vP.y + .6)));
    if (vP.y < -1.66 && vP.z > -.75) sd = min(sd, abs(ax - .40));
    if (vAtt.z < .07) sd = 9.;
    float seam = shell * (1. - smoothstep(.007, .015, sd));
    float rim = 1. - smoothstep(.03, .045, vAtt.z);
    float cut = max(gap, seam);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012), cut);
    rough = mix(rough, .7, cut);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.10, .11, .13), rim); metal = mix(metal, .9, rim); rough = mix(rough, .3, rim);
    bump = -.02 * smoothstep(.03, .0, abs(vAtt.x)) - .012 * smoothstep(.022, 0., sd) + .02 * smoothstep(.06, .03, vAtt.z);
    // status lights on the brow and cheek
    float led = step(abs(abs(vP.x) - .86 - (vP.y + .72) * .5), .013) * step(abs(vP.y + .72), .10) * step(-.95, vP.z);
    lit += uHot * led * 3.; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), led);
    ao = mix(.45, 1., ao);`,
  plate: `if (vAtt.x < 0.) discard;
    diffuseColor.rgb = vec3(.80, .82, .85); rough = .17; metal = .05;
    float ax = abs(vP.x);
    float sd = min(abs(ax - 1.62 + .12 * (vP.y + 3.3)), vP.z > -1.4 ? abs(ax - .28) : 9.);
    if (ax < 1.6) sd = min(sd, abs(vP.y + 3.95 - .28 * ax));
    float seam = 1. - smoothstep(.008, .018, sd);
    float rim = 1. - smoothstep(.02, .035, vAtt.x);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012), max(seam, 0.)); rough = mix(rough, .7, seam);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.10, .11, .13), rim); metal = mix(metal, .9, rim);
    bump = -.014 * smoothstep(.026, 0., sd) + .02 * smoothstep(.05, .02, vAtt.x);
    ao = mix(.4, 1., ao);`,
};

/* ---------- small parts ---------- */

/** A bent sheet with rounded thickness, for the collar. */
function sheet(f: (s: number, t: number) => THREE.Vector3, th: number, ns = 40, nt = 14) {
  const pos: number[] = [];
  const idx: number[] = [];
  const W = nt * 2;
  for (let i = 0; i <= ns; i++)
    for (let j = 0; j < W; j++) {
      const back = j >= nt;
      const t = back ? 1 - (j - nt) / (nt - 1) : j / (nt - 1);
      const s = i / ns;
      const e = 0.01;
      const a = f(Math.min(1, s + e), t).sub(f(Math.max(0, s - e), t));
      const b = f(s, Math.min(1, t + e)).sub(f(s, Math.max(0, t - e)));
      const n = a.cross(b).normalize();
      const round = Math.sqrt(Math.max(0, 1 - Math.abs(t * 2 - 1) ** 6)) * Math.sqrt(Math.max(0, 1 - Math.abs(s * 2 - 1) ** 14));
      const p = f(s, t).addScaledVector(n, (back ? -th : th) * round);
      pos.push(p.x, p.y, p.z);
    }
  for (let i = 0; i < ns; i++)
    for (let j = 0; j < W; j++) {
      const a = i * W + j;
      const b = i * W + ((j + 1) % W);
      idx.push(a, b, a + W, b, b + W, a + W);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function tube(points: THREE.Vector3[], r: number, seg = 24, sides = 7) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), seg, r, sides).toNonIndexed();
}
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
function random(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function eyeTexture(robot: boolean) {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = robot ? "#2b3138" : "#efe9e4";
  g.fillRect(0, 0, 512, 512);
  const at = (r: number, fill: string | CanvasGradient) => {
    g.fillStyle = fill;
    g.beginPath();
    g.arc(256, 256, r, 0, 7);
    g.fill();
  };
  if (robot) {
    at(106, "#07090b");
    const ring = g.createRadialGradient(256, 256, 34, 256, 256, 96);
    ring.addColorStop(0, "#e9fbff");
    ring.addColorStop(0.35, "#7fd4ff");
    ring.addColorStop(1, "#0b3a5c");
    at(92, ring);
    g.strokeStyle = "#06121b";
    g.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      g.beginPath();
      g.moveTo(256 + 46 * Math.cos(a), 256 + 46 * Math.sin(a));
      g.lineTo(256 + 90 * Math.cos(a + 0.12), 256 + 90 * Math.sin(a + 0.12));
      g.stroke();
    }
    at(34, "#020304");
  } else {
    at(112, "#1a100b");
    const iris = g.createRadialGradient(256, 282, 20, 256, 256, 104);
    iris.addColorStop(0, "#6b3f22");
    iris.addColorStop(1, "#24130b");
    at(102, iris);
    at(50, "#050303");
    g.fillStyle = "#ffffff";
    g.beginPath();
    g.arc(222, 218, 19, 0, 7);
    g.arc(292, 296, 8, 0, 7);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** Sphere whose front half carries the eye picture. */
function eyeball(r: number) {
  const g = new THREE.SphereGeometry(r, 40, 30);
  const p = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) / r;
    const a = Math.min(0.98, Math.acos(THREE.MathUtils.clamp(z, -1, 1)) * 1.0); // the iris spans about 0.4 rad
    const l = Math.hypot(p.getX(i), p.getY(i)) || 1;
    uv.setXY(i, 0.5 + (p.getX(i) / l) * a * 0.5, 0.5 + (p.getY(i) / l) * a * 0.5);
  }
  return g;
}

/* ---------- the figure ---------- */

export function buildFigure({ geo, eyes, face }: Assets, robotOnly = false) {
  const u: Uniforms = {
    uR: { value: robotOnly ? 99 : -9 },
    uTime: { value: 0 },
    uShock: { value: SHOCK },
    uFace: { value: face },
    uHot: { value: new THREE.Color("#a9e4ff") },
  };
  const root = new THREE.Group();
  const head = new THREE.Group();
  const inHead = new THREE.Group();
  head.position.copy(HEAD_PIVOT);
  head.position.y -= HEAD_DROP;
  inHead.position.copy(HEAD_PIVOT).negate();
  head.add(inHead);
  root.add(head);

  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  const put = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = root) => {
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    parent.add(o);
    return o;
  };

  /* --- robot --- */
  put(
    geo.head,
    skinned(new THREE.MeshPhysicalMaterial({ clearcoat: 0.8, clearcoatRoughness: 0.12 }), u, {
      side: "robot",
      paint: PAINT.robotHead,
      shell: true,
      attr: true,
    }),
    inHead,
  );
  put(
    geo.plate,
    skinned(new THREE.MeshPhysicalMaterial({ clearcoat: 0.8, clearcoatRoughness: 0.12 }), u, { side: "robot", paint: PAINT.plate, attr: true }),
  );
  const black = skinned(std({ color: "#0b0c0e", roughness: 0.5, metalness: 0.6 }), u, { side: "robot" });
  const gun = skinned(std({ color: "#5b636e", roughness: 0.28, metalness: 1 }), u, { side: "robot" });
  const steel = skinned(std({ color: "#c9d0d8", roughness: 0.2, metalness: 1 }), u, { side: "robot" });
  const lamp = skinned(std({ color: "#dff5ff", emissive: "#8fdcff", emissiveIntensity: 3 }), u, { side: "robot" });

  const rnd = random(11);
  const bins: Record<"black" | "gun" | "steel" | "lamp", THREE.BufferGeometry[]> = { black: [], gun: [], steel: [], lamp: [] };
  const flush = (parent: THREE.Object3D) => {
    const mats = { black, gun, steel, lamp };
    for (const k of Object.keys(bins) as (keyof typeof bins)[]) {
      if (bins[k].length) put(mergeGeometries(bins[k].map((g) => (g.index ? g.toNonIndexed() : g))), mats[k], parent);
      bins[k] = [];
    }
  };
  const place = (g: THREE.BufferGeometry, p: THREE.Vector3, r: [number, number, number] = [0, 0, 0]) =>
    g.applyMatrix4(new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), v3(1, 1, 1)));

  // works behind the opening at the side of the head
  bins.black.push(place(new THREE.SphereGeometry(1, 32, 20).scale(0.78, 1.0, 1.05), v3(0, 0.45, -1.2)));
  for (const k of [-1, 1]) {
    const x = (d: number) => k * (0.86 + d);
    const c = v3(0, 0.62, -1.32);
    const ring = (r: number, t: number, d: number, dy = 0, dz = 0, bin: keyof typeof bins = "gun") =>
      bins[bin].push(place(new THREE.TorusGeometry(r, t, 8, 30), v3(x(d), c.y + dy, c.z + dz), [0, Math.PI / 2, 0]));
    ring(0.25, 0.035, 0.1, 0.06, 0.1, "steel");
    ring(0.17, 0.022, 0.14, 0.06, 0.1);
    ring(0.13, 0.03, 0.08, -0.26, -0.1, "steel");
    ring(0.1, 0.02, 0.1, 0.32, -0.12);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      bins.gun.push(tube([v3(x(0.1), c.y + 0.06, c.z + 0.1), v3(x(0.12), c.y + 0.06 + 0.24 * Math.sin(a), c.z + 0.1 + 0.24 * Math.cos(a))], 0.013, 2, 5));
    }
    bins.steel.push(place(new THREE.CylinderGeometry(0.06, 0.07, 0.16, 16), v3(x(0.12), c.y + 0.06, c.z + 0.1), [0, 0, Math.PI / 2]));
    for (let i = 0; i < 17; i++) {
      const a = rnd() * 6.28;
      const b = a + 1.6 + rnd() * 2.2;
      const P = (q: number, r: number, d: number) => v3(x(d), c.y + 0.52 * r * Math.sin(q), c.z + 0.45 * r * Math.cos(q));
      bins[i % 3 ? "black" : "gun"].push(tube([P(a, 1.05, 0.04), P(a + 0.4, 0.8, 0.16 + rnd() * 0.1), P((a + b) / 2, 0.55, 0.18 + rnd() * 0.08), P(b, 1.05, 0.04)], 0.016 + rnd() * 0.018, 20, 6));
    }
    for (let i = 0; i < 6; i++) {
      const a = rnd() * 6.28;
      bins.lamp.push(place(new THREE.SphereGeometry(0.018, 8, 6), v3(x(0.2), c.y + 0.36 * Math.sin(a), c.z + 0.32 * Math.cos(a))));
    }
  }
  flush(inHead);

  // neck: spine, cables and two struts
  bins.black.push(place(new THREE.CylinderGeometry(0.5, 0.62, 3, 20), v3(0, -2.4, -1.3)));
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * Math.PI * 2;
    const tw = 0.25 * Math.sin(i * 2.3);
    const r = 0.62 + 0.09 * Math.sin(i * 5.1);
    const at = (q: number, rr: number, y: number) => v3(Math.sin(q) * rr, y, -1.22 + Math.cos(q) * rr * 0.92);
    bins[i % 7 === 0 ? "steel" : i % 3 === 0 ? "gun" : "black"].push(
      tube([at(a, r * 0.95, -1.2), at(a + tw * 0.5, r, -1.9), at(a + tw, r * 1.06, -2.5), at(a + tw * 1.2, r * 1.35, -3.3)], 0.036 + 0.02 * rnd(), 22, 7),
    );
  }
  for (const k of [-1, 1]) {
    bins.steel.push(tube([v3(k * 0.72, -1.25, -0.95), v3(k * 0.4, -2.95, -0.5)], 0.05, 3, 12));
    bins.gun.push(tube([v3(k * 0.61, -1.85, -0.79), v3(k * 0.4, -2.95, -0.5)], 0.085, 3, 14));
    // bundles over the collarbone
    for (let i = 0; i < 6; i++)
      bins[i % 3 ? "black" : "gun"].push(
        tube([v3(k * (0.35 + i * 0.05), -2.75 - i * 0.05, -0.55), v3(k * (0.9 + i * 0.03), -2.95 - i * 0.09, -0.48 - i * 0.03), v3(k * 1.5, -3.1 - i * 0.12, -0.7)], 0.045, 20, 7),
      );
  }
  for (let i = 0; i < 5; i++) bins.gun.push(place(new THREE.TorusGeometry(0.56 + i * 0.03, 0.03, 8, 36), v3(0, -2.0 - i * 0.24, -1.25), [Math.PI / 2, 0, 0]));
  bins.lamp.push(place(new THREE.CapsuleGeometry(0.028, 0.2, 4, 8), v3(0, -2.62, -0.52)));
  flush(root);
  put(
    geo.plate.clone().scale(0.95, 0.985, 0.93).translate(0, -0.09, -0.09),
    skinned(std({ color: "#101215", roughness: 0.55, metalness: 0.5 }), u, { side: "robot" }),
  );

  /* --- human --- */
  if (!robotOnly) {
    const skin = () => new THREE.MeshPhysicalMaterial({ roughness: 0.52, sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color("#ff9a76") });
    put(geo.head, skinned(skin(), u, { side: "human", paint: PAINT.skin, attr: true }), inHead);
    put(geo.neck, skinned(skin(), u, { side: "human", paint: PAINT.neck, attr: true }));
    put(geo.hair, skinned(std({ roughness: 0.56, metalness: 0 }), u, { side: "human", paint: PAINT.hair, attr: true }), inHead);
    const cloth = () => std({ roughness: 0.88 });
    put(geo.shirt, skinned(cloth(), u, { side: "human", paint: PAINT.shirt, attr: true }));
    const collar = skinned(cloth(), u, { side: "human", paint: PAINT.shirt.replace(/float placket[\s\S]*?ao = /, "ao = ") });
    for (const k of [-1, 1]) {
      const f = (s: number, t: number) => {
        const a = s * Math.PI * 0.9;
        const top = -2.02 - 0.72 * s ** 2;
        const d = 1 - t;
        const r = 0.93 + 0.1 * Math.sin(d * Math.PI) + d * (0.2 + 0.1 * s ** 3);
        return v3(k * (Math.sin(a) * r + d * 0.42 * s ** 7), top + 0.07 * Math.sin(d * Math.PI) - d * (0.42 + 0.5 * s ** 5), -1.24 - Math.cos(a) * r * 0.93 + 0.02 * s);
      };
      put(sheet(f, 0.03), collar);
    }
    const pearl = skinned(std({ color: "#e8ebef", roughness: 0.3 }), u, { side: "human" });
    for (const [y, z] of [[-3.75, -0.17], [-4.45, -0.1]] as const)
      put(place(new THREE.CylinderGeometry(0.075, 0.075, 0.04, 20), v3(0, y, z), [Math.PI / 2 - 0.1, 0, 0]), pearl);
  }

  /* --- eyes --- */
  const balls: THREE.Object3D[] = [];
  const lids: THREE.Object3D[] = [];
  const robotEye = eyeTexture(true);
  const humanEye = robotOnly ? null : eyeTexture(false);
  const irises: THREE.MeshPhysicalMaterial[] = [];
  for (const e of eyes) {
    const c = v3(...e.c);
    const pivot = new THREE.Group();
    pivot.position.copy(c);
    inHead.add(pivot);
    balls.push(pivot);
    const wet = { roughness: 0.25, envMapIntensity: 0.2, specularIntensity: 0.4 };
    const rm = new THREE.MeshPhysicalMaterial({ ...wet, map: robotEye, emissive: "#ffffff", emissiveMap: robotEye });
    // skinned() replaces the emissive map stage, so the glow is painted here
    skinned(rm, u, { side: "robot", offset: c, paint: "lit += pow(diffuseColor.rgb, vec3(1.6)) * uGlow;" });
    const compile = rm.onBeforeCompile;
    rm.userData.glow = { value: 1 };
    rm.onBeforeCompile = (sh, r) => {
      compile.call(rm, sh, r);
      sh.uniforms.uGlow = rm.userData.glow;
      sh.fragmentShader = `uniform float uGlow;\n${sh.fragmentShader}`;
    };
    rm.emissive.set(0);
    irises.push(rm);
    put(eyeball(e.r), rm, pivot);
    if (humanEye) put(eyeball(e.r), skinned(new THREE.MeshPhysicalMaterial({ ...wet, map: humanEye }), u, { side: "human", offset: c }), pivot);

    // lash line along the upper lid
    const half = e.rim.length / 2;
    const upper = e.rim.slice(0, half + 1).map(([x, y, z]) => v3(x, y - 0.004, z + 0.012));
    const lash = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(upper), 40, 0.021, 7);
    put(lash, skinned(std({ color: "#0d0908", roughness: 0.6 }), u, { side: "human" }), inHead);
    put(lash, skinned(std({ color: "#0a0b0d", roughness: 0.3, metalness: 0.8 }), u, { side: "robot" }), inHead);

    const lid = new THREE.Group();
    lid.position.copy(c);
    inHead.add(lid);
    lids.push(lid);
    const cap = new THREE.SphereGeometry(e.r + 0.014, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
    put(cap, skinned(std({ color: "#c98f6b", roughness: 0.55 }), u, { side: "human", offset: c }), lid);
    put(cap, skinned(std({ color: "#3a3f46", roughness: 0.3, metalness: 0.6 }), u, { side: "robot", offset: c }), lid);
  }

  // where sparks may start, with each point's distance from the shock
  const spots: { p: THREE.Vector3; n: THREE.Vector3; d: number; head: boolean }[] = [];
  for (const name of ["head", "hair", "plate"] as const) {
    const g = geo[name];
    const step = Math.ceil(g.attributes.position.count / 700);
    for (let i = 0; i < g.attributes.position.count; i += step) {
      const p = new THREE.Vector3().fromBufferAttribute(g.attributes.position, i);
      const n = new THREE.Vector3().fromBufferAttribute(g.attributes.normal, i);
      if (n.z > -0.2 && p.y > -4.6) spots.push({ p, n, d: p.distanceTo(SHOCK), head: name !== "plate" });
    }
  }
  spots.sort((a, b) => a.d - b.d);

  return { root, head, inHead, balls, lids, irises, spots, u };
}
export type Figure = ReturnType<typeof buildFigure>;

/** Studio light baked into an environment map. */
export function studio(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  const box = (color: string, power: number, pos: [number, number, number], w: number, h: number) => {
    const b = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    b.position.set(...pos);
    b.lookAt(0, 0, 0);
    s.add(b);
  };
  s.background = new THREE.Color("#25272b");
  box("#fff6ec", 7, [-6, 6, 6], 5, 5);
  box("#dfeaff", 5, [9, 3, 1], 2.5, 8);
  box("#ff2a2a", 1.5, [-9, -2, -3], 4, 9);
  box("#ffffff", 0.9, [2, 0, 10], 8, 5);
  box("#ffffff", 3, [0, 10, -1], 7, 3);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return tex;
}
