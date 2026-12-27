import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildCore } from "./core";

/* One permanent cyborg: skin, faceplate, wired neck. The upper skull is made of
   four real plates, hair included, that stay shut except in the AI section. */

const DIR = `${import.meta.env.BASE_URL}figure/`;
const HEAD_PIVOT = new THREE.Vector3(0, -1.35, -0.15);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** centre of the skull, and the ellipsoid its plates follow */
export const SKULL = { c: v3(0, 0.62, -0.42), r: v3(1.17, 1.4, 1.46) };
/** the eye behind the faceplate */
const LENS = v3(0.582, 0.084, 0.72);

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
export interface Assets {
  geo: Record<string, THREE.BufferGeometry>;
  skin: THREE.Texture;
  maps: THREE.Texture;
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
    const load = (f: string) => new THREE.TextureLoader().loadAsync(DIR + f);
    const [info, bin, skin, maps] = await Promise.all([
      get("model.json").then((r) => r.json() as Promise<{ meshes: MeshInfo[] }>),
      get("model.bin").then((r) => r.arrayBuffer()),
      load("skin.jpg"),
      load("maps.png"),
    ]);
    skin.colorSpace = THREE.SRGBColorSpace;
    skin.anisotropy = maps.anisotropy = 8;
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
    return { geo, skin, maps };
  })().catch((e) => {
    pending = undefined;
    throw e;
  }));
}

/* ---------- shading ---------- */

export interface Uniforms {
  uTime: { value: number };
  /** where the eyes look */
  uGaze: { value: THREE.Vector2 };
  /** 0 open, 1 closed */
  uShut: { value: number };
  /** light in the seams of the skull */
  uSeam: { value: number };
  /** purple glow over the top of the head */
  uAura: { value: number };
  uSkin: { value: THREE.Texture };
  uMaps: { value: THREE.Texture };
}

const COMMON = /* glsl */ `
  uniform float uTime, uShut, uSeam, uAura; uniform vec2 uGaze, uSide; uniform sampler2D uSkin, uMaps;
  varying vec3 vP, vN; varying vec4 vAtt;
  const vec3 VIOLET = vec3(.42, .13, 1.);
  float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
  // the drawing the face was modelled from, laid straight on from the front
  vec2 plan(vec2 p){ return vec2((536. + 249. * p.x) / 1070., 1. - (610. - 249. * p.y) / 1470.); }
  // above zero: the part of the skull that opens
  float lid(vec3 p){ return p.y - 1.50 - .30 * (p.z - .95); }
  // left/right and near/far as the AI section sees the head, so it opens towards the visitor
  vec2 split(vec3 p){ return vec2(.825 * p.x - .565 * p.z - .237, .565 * p.x + .825 * p.z + .347); }
  // distance to the nearest join between the four plates
  float joint(vec3 p){ float a = lid(p); return a > -.02 ? min(abs(a), min(abs(split(p).x), abs(split(p).y))) : abs(a); }
  vec3 bumpBy(vec3 n, vec3 pos, float h){
    vec3 a = dFdx(pos), b = dFdy(pos); vec3 r1 = cross(b, n), r2 = cross(n, a);
    float det = dot(a, r1); vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    return normalize(abs(det) * n - g);
  }`;

/** paint: GLSL that may read vAtt, vP, vN and write diffuseColor, rough, metal, bump, ao, lit. */
function skinned<T extends THREE.MeshStandardMaterial>(mat: T, u: Uniforms, paint: string, side = new THREE.Vector2()): T {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, { uSide: { value: side } });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec4 att; varying vec3 vP, vN; varying vec4 vAtt;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAtt = att; vP = position; vN = normal;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\n${COMMON}`)
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        float bump = 0., rough = roughness, metal = metalness, ao = vAtt.w; vec3 lit = vec3(0.);
        ${paint}`,
      )
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = rough;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metal;")
      .replace("#include <normal_fragment_maps>", "normal = bumpBy(normal, -vViewPosition, bump);")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += lit;")
      .replace(
        "#include <aomap_fragment>",
        "reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao * ao; reflectedLight.directDiffuse *= mix(.45, 1., ao); reflectedLight.directSpecular *= ao;",
      );
  };
  mat.customProgramCacheKey = () => paint;
  mat.side = THREE.DoubleSide;
  return mat;
}

const SHELL = "vec3(.50, .49, .54)";
const HAIR = `
  // each lock belongs to one plate, or to the part that stays
  float cut = lid(vP);
  if (uSide.x == 0.) { if (cut > .004) discard; }
  else if (cut < -.004 || uSide.x * split(vP).x < -.004 || uSide.y * split(vP).y < -.004) discard;
  vec3 t = texture2D(uSkin, plan(vP.xy)).rgb;
  float strand = vn(vec3(dot(vP, vec3(.55, .25, .80)) * 60., dot(vP, vec3(-.2, .95, -.2)) * 60., dot(vP, vec3(.8, .1, -.6)) * 2.2));
  t = mix(vec3(dot(t, vec3(.33))), t, .45);
  vec3 own = mix(vec3(.0040, .0035, .0045), vec3(.012, .0105, .014), vAtt.z) * (.4 + 1.2 * strand);
  float facing = smoothstep(.05, .45, vN.z) * smoothstep(-.35, .15, vP.z);
  diffuseColor.rgb = mix(own, t * .55, facing * .8); lit += t * .30 * facing * .8;
  bump = .004 * strand;
  float j = joint(vP);
  // the sawn faces between plates are bare metal
  float sawn = j < .02 ? smoothstep(.90, .96, max(abs(dot(vN, vec3(0., .958, -.287))), max(abs(dot(vN, vec3(.825, 0., -.565))), abs(dot(vN, vec3(.565, 0., .825)))))) : 0.;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.09, .09, .11), sawn); metal = .9 * sawn; rough = mix(rough, .4, sawn); lit *= 1. - sawn;
  lit += VIOLET * uSeam * (1. - sawn) * (1.0 * smoothstep(.024, .003, j) + .10 * smoothstep(.16, 0., j));
  lit += VIOLET * uAura * .05 * smoothstep(.6, 2.3, vP.y) * (.4 + strand);`;
const PAINT = {
  head: `vec2 uv = plan(vP.xy);
    vec3 m = texture2D(uMaps, uv).rgb;
    vec3 t = texture2D(uSkin, uv).rgb;
    float ax = abs(vP.x);
    float ear = smoothstep(1.20, 1.28, ax) * step(-.95, vP.y) * step(vP.y, .42);
    // away from the front the drawing runs out: carry on in the same materials
    float facing = mix(max(smoothstep(.12, .40, vN.z), smoothstep(1.20, 1.06, ax) * step(-.12, vP.z)) * smoothstep(-.62, -.30, vP.z), smoothstep(.12, .5, vN.z), ear);
    float plated = step(0., vP.x) * (1. - ear);
    vec3 skinTone = mix(vec3(.40, .185, .11), vec3(.42, .165, .125), ear);
    vec3 far = mix(skinTone, ${SHELL}, plated);
    float groove = m.b * facing, light = m.r * facing;
    if (plated > .5) {
      float s1 = abs(vP.z + .42 + .22 * vP.y), s2 = abs(vP.y + .62 + .5 * (vP.z + .3));
      float sd = vP.z < -.30 ? s2 : 9.; sd = min(sd, vP.y < .9 ? s1 : 9.);
      groove = max(groove, (1. - smoothstep(.008, .018, sd)) * (1. - facing));
      light = max(light, (1. - smoothstep(.004, .013, s1)) * (1. - facing) * step(vP.y, .2));
    }
    // moving eyes: iris and lid drawn inside the opening
    vec2 c = vP.x < 0. ? vec2(-.518, .088) : vec2(.582, .084);
    if (m.g > .02) {
      vec2 d = vP.xy - c - uGaze * vec2(.055, .025);
      float r = length(d) / .101;
      float ray = vn(vec3(atan(d.y, d.x) * 9., r * 3., 2.));
      vec3 iris = mix(vec3(.085, .028, .012), vec3(.17, .062, .024), ray * smoothstep(.35, .8, r));
      iris = mix(iris, vec3(.008, .005, .005), smoothstep(.80, 1., r));
      iris = mix(vec3(.002), iris, smoothstep(.38, .44, r));
      iris *= mix(.45, 1.1, smoothstep(.10, -.08, vP.y - c.y));
      vec3 e = mix(t * .8, iris, smoothstep(1.03, .95, r));
      e += vec3(.75, .78, .90) * smoothstep(.022, .012, distance(vP.xy, c + vec2(-.030, .034)));
      t = mix(t, e, m.g);
      float lidY = c.y + mix(.11, -.085, uShut);
      vec3 lidCol = texture2D(uSkin, plan(vec2(vP.x, c.y + .135))).rgb;
      t = mix(t, lidCol * .85, m.g * smoothstep(-.004, .004, vP.y - lidY) * step(.02, uShut));
    }
    vec3 col = mix(far, t, facing);
    bool within = vAtt.x > .5;
    // the drawing already holds its own light, so only part of it is lit again
    diffuseColor.rgb = col * mix(.9, .50, facing); lit += col * .40 * facing;
    float hard = mix(plated, step(.5, plated) * step(.62, dot(t, vec3(1.4))), facing);
    rough = mix(.72, .34, hard); metal = .1 * hard;
    diffuseColor.rgb *= 1. - .8 * groove; lit *= 1. - .6 * groove; bump = -.006 * groove;
    lit += (VIOLET * 1.3 + vec3(.35)) * light * (.75 + .25 * sin(uTime * 1.6 + vP.y * 3.));
    if (within) {
      // the well inside the skull
      float rib = smoothstep(.42, .5, abs(fract(atan(vP.z + .42, vP.x) * 5.1) - .5));
      float hoop = smoothstep(.40, .5, abs(fract(vP.y * 5.5) - .5));
      diffuseColor.rgb = mix(vec3(.10, .10, .12), vec3(.02), max(rib, hoop)); metal = .9; rough = .38; bump = -.02 * max(rib, hoop);
      lit = VIOLET * uSeam * (.10 + 1.2 * rib * smoothstep(.3, 1., vP.y));
    }
    ao = mix(.45, 1., ao);`,
  shell: `float inner = vAtt.x;
    vec3 q = vP - vec3(0., .62, -.42);
    float a = atan(q.z, q.x), e = atan(q.y, length(q.xz));
    float rib = smoothstep(.43, .49, abs(fract(a * 2.55) - .5));
    float hoop = smoothstep(.41, .47, abs(fract(e * 4.2) - .5));
    float line = max(rib, hoop);
    float cell = h31(vec3(floor(a * 2.55), floor(e * 4.2), 3.));
    diffuseColor.rgb = mix(${SHELL}, mix(vec3(.05, .05, .065), vec3(.17, .17, .20), step(.5, cell)), inner);
    metal = mix(.1, .85, inner); rough = mix(.3, mix(.45, .25, cell), inner);
    diffuseColor.rgb *= 1. - .85 * line * inner; bump = -.02 * line * inner;
    float j = joint(vP);
  // the sawn faces between plates are bare metal
  float sawn = j < .02 ? smoothstep(.90, .96, max(abs(dot(vN, vec3(0., .958, -.287))), max(abs(dot(vN, vec3(.825, 0., -.565))), abs(dot(vN, vec3(.565, 0., .825)))))) : 0.;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30, .30, .34), sawn); metal = mix(metal, .95, sawn); inner = max(inner, sawn); line *= 1. - sawn;
    lit += VIOLET * uSeam * (.9 * smoothstep(.030, .012, abs(j - .035)) * (1. - inner) + .5 * line * inner * step(.62, cell));`,
  hair: HAIR,
  shirt: `float weave = vn(vP * vec3(95., 36., 95.)) * .5 + vn(vP * vec3(36., 115., 36.)) * .5;
    diffuseColor.rgb = vec3(.016, .015, .020) * (.7 + .7 * weave); bump = .003 * weave;
    float seam = 9.;
    if (vP.z > .1) seam = min(seam, abs(vP.x - .10));
    if (abs(vP.x) > .95) seam = min(seam, abs(vP.y + 3.28 - .10 * abs(vP.x)));
    float l = 1. - smoothstep(.006, .016, seam); diffuseColor.rgb *= 1. - .5 * l; bump -= .010 * l;
    ao = mix(.3, 1., ao);`,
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
function random(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

/* ---------- the figure ---------- */

const PETALS = [
  ["fl", -1, 1],
  ["fr", 1, 1],
  ["bl", -1, -1],
  ["br", 1, -1],
] as const;

export function buildFigure({ geo, skin, maps }: Assets, opens = false) {
  const u: Uniforms = {
    uTime: { value: 0 },
    uGaze: { value: new THREE.Vector2() },
    uShut: { value: 0 },
    uSeam: { value: 0 },
    uAura: { value: 0 },
    uSkin: { value: skin },
    uMaps: { value: maps },
  };
  const root = new THREE.Group();
  const head = new THREE.Group();
  const inHead = new THREE.Group();
  head.position.copy(HEAD_PIVOT);
  inHead.position.copy(HEAD_PIVOT).negate();
  head.add(inHead);
  root.add(head);

  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
  const put = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = root, casts = false) => {
    const o = new THREE.Mesh(g, m);
    o.frustumCulled = false;
    o.castShadow = casts;
    o.receiveShadow = true;
    parent.add(o);
    return o;
  };

  put(geo.head, skinned(new THREE.MeshPhysicalMaterial({ roughness: 0.75, specularIntensity: 0.3 }), u, PAINT.head), inHead, true);
  const hair = (x: number, z: number) => skinned(std({ roughness: 0.62 }), u, PAINT.hair, new THREE.Vector2(x, z));
  const stays = hair(0, 0);
  put(geo.hair_base, stays, inHead, true);
  put(geo.locks_base, stays, inHead);

  /* --- the four plates of the upper skull --- */
  const shell = skinned(std({}), u, PAINT.shell);
  const petals = PETALS.map(([name, x, z]) => {
    // each half slides aside and leans out; front and back part slightly
    const a = x * 0.96;
    const b = z * 0.28;
    const out = v3(0.825 * a + 0.565 * b, 0, -0.565 * a + 0.825 * b).normalize();
    const hinge = v3(SKULL.c.x + out.x * SKULL.r.x * 0.97, 1.12 + out.z * 0.36, SKULL.c.z + out.z * SKULL.r.z * 0.9);
    const axis = v3(out.z, 0, -out.x);
    const group = new THREE.Group();
    const inner = new THREE.Group();
    group.position.copy(hinge);
    inner.position.copy(hinge).negate();
    group.add(inner);
    inHead.add(group);
    const m = hair(x, z);
    put(geo[`hair_${name}`], m, inner, true);
    put(geo[`locks_${name}`], m, inner);
    put(geo[`shell_${name}`], shell, inner);
    return { group, hinge, axis, out, front: z > 0 };
  });
  const core = opens ? buildCore() : null;
  if (core) {
    core.group.position.set(SKULL.c.x, 1.28, SKULL.c.z + 0.12);
    inHead.add(core.group);
  }

  /* --- neck: hose, cables, rams --- */
  const mats = {
    black: std({ color: "#0b0b0e", roughness: 0.42, metalness: 0.6 }),
    gun: std({ color: "#33343c", roughness: 0.35, metalness: 0.95 }),
    steel: std({ color: "#b9b9c4", roughness: 0.3, metalness: 0.95 }),
    lamp: std({ color: "#b79aff", emissive: "#7a35ff", emissiveIntensity: 2.6 }),
  };
  type Bin = keyof typeof mats;
  const bins: Record<Bin, THREE.BufferGeometry[]> = { black: [], gun: [], steel: [], lamp: [] };
  const flush = (parent: THREE.Object3D) => {
    for (const k of Object.keys(bins) as Bin[]) {
      if (bins[k].length) put(mergeGeometries(bins[k].map((g) => (g.index ? g.toNonIndexed() : g))), mats[k], parent);
      bins[k] = [];
    }
  };
  const NZ = -0.5;
  bins.black.push(new THREE.CylinderGeometry(0.62, 0.7, 2.2, 32).translate(0, -2.3, NZ));
  const hose = (x: number, z: number, r: number, bin: Bin) => {
    bins.black.push(new THREE.CylinderGeometry(r * 0.86, r * 0.86, 2, 16).translate(x, -2.4, z));
    for (let y = -1.5; y > -3.3; y -= r * 0.42) bins[bin].push(new THREE.TorusGeometry(r * 0.9, r * 0.17, 6, 22).rotateX(Math.PI / 2).translate(x, y, z));
  };
  hose(0, 0.2, 0.13, "gun");
  hose(-0.23, 0.18, 0.07, "gun");
  hose(0.23, 0.18, 0.07, "gun");
  hose(-0.36, 0.1, 0.045, "black");
  hose(0.36, 0.1, 0.045, "black");
  const rnd = random(5);
  for (let i = 0; i < 40; i++) {
    const a = -1.5 + (i / 39) * 3;
    const r = 0.67 + 0.05 * Math.sin(i * 5.1);
    const tw = 0.1 * Math.sin(i * 2.3);
    const at = (q: number, y: number, k = 1) => v3(Math.sin(q) * r * k, y, NZ + Math.cos(q) * r * k);
    bins[i % 5 === 2 ? "gun" : "black"].push(tube([at(a, -1.35), at(a + tw, -2.1), at(a + tw * 2, -3.0, 1.1)], 0.020 + 0.02 * rnd(), 14, 7));
  }
  for (const k of [-1, 1]) {
    const top = v3(k * 0.66, -1.42, 0.02);
    const end = v3(k * 0.4, -2.86, 0.26);
    const on = (t: number) => top.clone().lerp(end, t);
    bins.gun.push(tube([on(0), on(1)], 0.045, 2, 14));
    bins.steel.push(tube([on(0.48), on(0.74)], 0.098, 2, 20));
    bins.gun.push(tube([on(0.45), on(0.49)], 0.075, 2, 18), tube([on(0.73), on(0.79)], 0.078, 2, 18), tube([on(0.84), on(0.9)], 0.07, 2, 18));
    bins.steel.push(tube([on(0), on(0.2)], 0.032, 2, 12));
    bins.lamp.push(tube([v3(k * 0.61, -1.5, 0.07), v3(k * 0.53, -1.9, 0.13), v3(k * 0.47, -2.2, 0.17)], 0.017, 16, 8));
    bins.lamp.push(tube([v3(k * 0.31, -1.6, 0.18), v3(k * 0.34, -2.1, 0.2), v3(k * 0.38, -2.5, 0.2)], 0.012, 16, 8));
  }
  flush(root);
  // skin runs down one side of the neck, plate down the other
  const flank = (k: number) => (s: number, t: number) => {
    const a = k * lerp(0.98, 2.5, s) - k * 0.1 * (1 - t);
    const r = 0.76 + 0.17 * (1 - t) ** 2;
    return v3(Math.sin(a) * r, lerp(-2.95, -0.85, t), NZ + Math.cos(a) * r);
  };
  put(sheet(flank(-1), 0.035), std({ color: "#a06a52", roughness: 0.55 }), root);
  put(sheet(flank(1), 0.035), std({ color: "#b4b2bd", roughness: 0.3, metalness: 0.15 }), root);

  /* --- shirt --- */
  const cloth = () => skinned(std({ roughness: 0.82 }), u, PAINT.shirt);
  put(geo.shirt, cloth());
  for (const k of [-1, 1]) {
    const f = (s: number, t: number) => {
      const a = s * Math.PI * 0.9;
      const d = 1 - t;
      const r = 1.03 + 0.09 * Math.sin(d * Math.PI) + d * (0.16 + 0.14 * s ** 3);
      const top = -1.72 - 1.0 * s ** 2.6;
      return v3(
        k * (Math.sin(a) * r * 0.98 + d * 0.55 * s ** 6),
        top + 0.06 * Math.sin(d * Math.PI) - d * (0.42 + 0.34 * s ** 4),
        -0.52 - Math.cos(a) * r * 0.92 + 0.05 * s,
      );
    };
    const g = sheet(f, 0.032);
    g.setAttribute("att", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4).fill(1), 4));
    put(g, cloth(), root, true);
  }

  return {
    root,
    head,
    u,
    lens: LENS,
    core,
    /** 0 shut, 1 fully open */
    open(k: number) {
      for (const { group, hinge, axis, out, front } of petals) {
        const rise = smooth(k, 0, 0.3);
        const swing = smooth(k, front ? 0.16 : 0.26, front ? 0.9 : 1);
        group.position.copy(hinge).addScaledVector(out, 0.04 * rise + 0.56 * swing);
        group.position.y += 0.06 * rise + (front ? -0.14 : -0.06) * swing;
        group.quaternion.setFromAxisAngle(axis, swing * (front ? 0.50 : 0.40));
      }
    },
  };
}
export type Figure = ReturnType<typeof buildFigure>;
const lerp = THREE.MathUtils.lerp;
const smooth = (x: number, a: number, b: number) => THREE.MathUtils.smootherstep(x, a, b);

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
  box("#d9ccff", 3, [9, 3, 1], 2.5, 8);
  box("#8a5cff", 1.1, [-9, -2, -3], 4, 9);
  box("#ffffff", 0.9, [2, 0, 10], 8, 5);
  box("#ffffff", 3, [0, 10, -1], 7, 3);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return tex;
}
