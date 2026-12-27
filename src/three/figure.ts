import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/* One permanent cyborg: skin, faceplate, wired neck. */

const DIR = `${import.meta.env.BASE_URL}figure/`;
const HEAD_PIVOT = new THREE.Vector3(0, -1.35, -0.15);
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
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
  wrap: THREE.Texture;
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
    const [info, bin, skin, maps, wrap] = await Promise.all([
      get("model.json").then((r) => r.json() as Promise<{ meshes: MeshInfo[] }>),
      get("model.bin").then((r) => r.arrayBuffer()),
      load("skin.jpg"),
      load("maps.png"),
      load("wrap.jpg"),
    ]);
    skin.colorSpace = wrap.colorSpace = THREE.SRGBColorSpace;
    wrap.wrapS = THREE.RepeatWrapping;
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
    return { geo, skin, maps, wrap };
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
  uSkin: { value: THREE.Texture };
  uMaps: { value: THREE.Texture };
  /** skin and shell tones carried round the whole head */
  uWrap: { value: THREE.Texture };
}

const COMMON = /* glsl */ `
  uniform float uTime, uShut; uniform vec2 uGaze; uniform sampler2D uSkin, uMaps, uWrap;
  varying vec3 vP, vN; varying vec4 vAtt;
  const vec3 VIOLET = vec3(.42, .13, 1.);
  float h31(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y),f.z); }
  // the drawing the face was modelled from, laid straight on from the front
  vec2 plan(vec2 p){ return vec2((536. + 249. * p.x) / 1070., 1. - (610. - 249. * p.y) / 1470.); }
  vec3 around(vec3 p){
    vec2 q = vec2(atan(p.x, p.z + .45) / 6.28318 + .5, (p.y + 2.) / 3.9);
    return textureLod(uWrap, q, 0.).rgb;
  }
  vec3 bumpBy(vec3 n, vec3 pos, float h){
    vec3 a = dFdx(pos), b = dFdy(pos); vec3 r1 = cross(b, n), r2 = cross(n, a);
    float det = dot(a, r1); vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    return normalize(abs(det) * n - g);
  }`;

/** paint: GLSL that may read vAtt, vP, vN and write diffuseColor, rough, metal, bump, ao, lit. */
function skinned<T extends THREE.MeshStandardMaterial>(mat: T, u: Uniforms, paint: string): T {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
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
/** Black hair, lit along the strand (two soft highlights, after Kajiya and Kay). */
const HAIR = `
  float strand = vn(vec3(dot(vP, vec3(.38, -.10, .92)) * 80., dot(vP, vec3(-.25, .95, .15)) * 80., dot(vP, vec3(.89, .29, -.35)) * 2.5));
  vec3 own = mix(vec3(.0040, .0036, .0038), vec3(.016, .0145, .0145), strand * strand);`;
const PAINT = {
  head: `${HAIR}
    vec2 uv = plan(vP.xy);
    vec3 m = texture2D(uMaps, uv).rgb;
    vec3 t = texture2D(uSkin, uv).rgb;
    float ax = abs(vP.x);
    // where the surface turns away the photograph would smear, so its own tones take over
    float facing = smoothstep(.36, .74, vN.z) * smoothstep(-.55, -.15, vP.z);
    // the middle of the face always comes straight from it
    facing = max(facing, smoothstep(vP.y > .75 ? 1.20 : 1.0, vP.y > .75 ? 1.02 : .72, ax) * smoothstep(.25, .55, vP.z));
    float fuzz = vn(vec3(vP.x * 60., vP.y * 26. + vP.z * 40., vP.z * 60.));
    float over = smoothstep(.45, .65, vP.x); // hair meets the plate in a clean line
    float hairy = smoothstep(mix(.12, .02, over), mix(.62, .14, over), vAtt.x + (strand + fuzz - 1.) * mix(.32, .02, over));
    float front = smoothstep(.18, .60, vN.z) * smoothstep(-.30, .25, vP.z);
    front = max(front, smoothstep(1.05, .85, ax) * smoothstep(.45, .75, vP.z) * smoothstep(-.35, .05, vN.z));
    float plated = step(0., vP.x) * step(vAtt.x, .5);
    vec3 far = around(vP);
    float groove = m.b * facing, light = m.r * facing;
    if (plated > .5) {
      float s1 = abs(vP.z + .42 + .22 * vP.y), s2 = abs(vP.y + .62 + .5 * (vP.z + .3));
      float sd = vP.z < -.30 ? s2 : 9.; sd = min(sd, vP.y < .9 && vP.y > -.5 ? s1 : 9.);
      groove = max(groove, (1. - smoothstep(.004, .024, sd)) * (1. - facing));
      light = max(light, (1. - smoothstep(.004, .013, s1)) * (1. - facing) * step(vP.y, .2) * step(-.5, vP.y));
    }
    // moving eyes: iris and lid drawn inside the opening
    vec2 c = vP.x < 0. ? vec2(-.518, .088) : vec2(.582, .084);
    if (m.g > .02) {
      vec2 d = vP.xy - c - uGaze * vec2(.055, .025);
      float r = length(d) / .101;
      float ray = vn(vec3(atan(d.y, d.x) * 9., r * 3., 2.));
      vec3 iris = mix(vec3(.045, .018, .010), vec3(.095, .038, .018), ray * smoothstep(.35, .8, r));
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
    vec3 col = mix(mix(far, t, facing), mix(own, t, front), hairy);
    facing = mix(facing, front, hairy);
    // the drawing already holds its own light, so only part of it is lit again
    diffuseColor.rgb = col * .44; lit += col * mix(.46, .48, facing) * mix(1., ao, .75);
    float hard = mix(plated, step(.5, plated) * smoothstep(.13, .07, t.r - t.b) * smoothstep(.12, .2, t.g), facing);
    rough = mix(.72, .34, hard); metal = .1 * hard; bump = .003 * strand * hairy * (1. - facing) + .0012 * vn(vP * 70.) * (1. - hairy) * (1. - facing);
    rough = mix(rough, .95, hairy);
    diffuseColor.rgb *= 1. - .8 * groove; lit *= 1. - .6 * groove; bump -= .006 * groove;
    lit += (VIOLET * 1.3 + vec3(.35)) * light * (.75 + .25 * sin(uTime * 1.6 + vP.y * 3.));
    ao = mix(.45, 1., ao);`,
  // a tuft of strands on a ribbon: x runs across it, y along it
  hair: `${HAIR}
    float across = vAtt.x * 7. + vAtt.z * 40. + sin(vAtt.y * 3. + vAtt.z * 9.) * .5;
    float id = floor(across), f = abs(fract(across) - .5) * 2.;
    float len = .55 + .45 * h31(vec3(id, vAtt.z * 90., 1.));
    float soft = max(.20, fwidth(across) * 1.4);
    float thin = mix(.95, .16, smoothstep(.15, 1., vAtt.y / len));
    float side = smoothstep(0., .10, vAtt.x) * smoothstep(1., .90, vAtt.x);
    float cover = smoothstep(thin + soft, thin - soft, f) * smoothstep(len, len - .08, vAtt.y) * side;
    if (cover < .04) discard;
    diffuseColor.a = cover;
    vec3 t = texture2D(uSkin, plan(vP.xy)).rgb;
    float facing = smoothstep(.30, .75, vN.z) * smoothstep(-.10, .45, vP.z) * step(dot(t, vec3(1.)), .45);
    float tone = .65 + .7 * h31(vec3(id, vAtt.z * 50., 7.));
    // the direction of the strand on screen, from how the ribbon is laid out
    vec3 px = dFdx(vViewPosition), py = dFdy(vViewPosition);
    vec3 T = normalize(px * dFdy(vAtt.x) - py * dFdx(vAtt.x) + 1e-7);
    vec3 E = normalize(vViewPosition);
    vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1. : -1.);
    float shift = (h31(vec3(id, 3., vAtt.z * 70.)) - .5) * .28;
    T = normalize(T + n * shift);
    vec3 shine = vec3(0.);
    for (int i = 0; i < 2; i++) {
      vec3 L = i == 0 ? normalize(vec3(-.36, .62, .70)) : normalize(vec3(.80, .45, -.25));
      vec3 H = normalize(L + E);
      float th = dot(T, H), s = sqrt(max(0., 1. - th * th));
      float reach = smoothstep(-.25, .55, dot(n, L));
      shine += (i == 0 ? vec3(.060, .056, .054) : vec3(.050, .044, .066)) * (pow(s, 90.) * 1.1 + pow(s, 16.) * .28) * reach;
    }
    vec3 col = mix(own * 1.3 + shine * (.35 + .65 * vAtt.y), t, facing * .55) * tone;
    diffuseColor.rgb = col * .35; lit += col * .62; rough = 1.;`,
  ear: `vec3 c = around(vec3(vP.x < 0. ? -.95 : -.95, vP.y * .4 - .35, .12));
    c = mix(c, c * vec3(1.0, .76, .70), .55 + .35 * (1. - vAtt.w));
    c *= mix(vec3(.30, .17, .14), vec3(.96), smoothstep(.15, .95, vAtt.w));
    c *= 1. - .85 * vAtt.z;
    diffuseColor.rgb = c * .56; lit += c * .36 * mix(.35, 1., vAtt.w); rough = .62; bump = .0012 * vn(vP * 60.);
    // light passes through the thin rim
    lit += c * vec3(.35, .08, .05) * smoothstep(.55, .95, vAtt.w) * pow(1. - abs(dot(normalize(vNormal), normalize(vViewPosition))), 2.) * .5;`,
  neck: `vec3 c = vP.x < 0. ? around(vec3(-.8, -1.0, .1)) * .92 : ${SHELL} * .8;
    diffuseColor.rgb = c * .52; lit += c * .30 * smoothstep(-.9, -1.9, vP.y);
    float line = vP.x > 0. ? 1. - smoothstep(.004, .026, abs(vP.y + 1.75 + .5 * vP.z)) : 0.;
    diffuseColor.rgb *= 1. - .85 * line; bump = -.006 * line; rough = vP.x < 0. ? .62 : .32; ao = mix(.3, 1., ao);`,
  shirt: `float weave = vn(vP * vec3(95., 36., 95.)) * .5 + vn(vP * vec3(36., 115., 36.)) * .5;
    diffuseColor.rgb = vec3(.016, .015, .020) * (.7 + .7 * weave); bump = .003 * weave;
    float seam = 9.;
    if (vP.z > .1) seam = min(seam, abs(vP.x - .10));
    if (abs(vP.x) > 1.2) seam = min(seam, abs(vP.y + 3.45 - .06 * abs(vP.x)));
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

export function buildFigure({ geo, skin, maps, wrap }: Assets) {
  const u: Uniforms = {
    uTime: { value: 0 },
    uGaze: { value: new THREE.Vector2() },
    uShut: { value: 0 },
    uSkin: { value: skin },
    uMaps: { value: maps },
    uWrap: { value: wrap },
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
  put(geo.ears, skinned(new THREE.MeshPhysicalMaterial({ roughness: 0.6, specularIntensity: 0.4 }), u, PAINT.ear), inHead, true);
  // strands are smoothed by coverage; alpha only ever adds up, so the page never shows through
  const strands = std({
    roughness: 1,
    envMapIntensity: 0.25,
    alphaToCoverage: true,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.ZeroFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneFactor,
  });
  // the tufts are stored in random order, so a phone can draw fewer of them evenly
  if (matchMedia("(pointer: coarse)").matches) geo.hair.setDrawRange(0, Math.floor((geo.hair.index!.count * 0.6) / 36) * 36);
  put(geo.hair, skinned(strands, u, PAINT.hair), inHead);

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
  // skin down one side of the neck, plate down the other
  put(geo.neck, skinned(std({ roughness: 0.55 }), u, PAINT.neck), root);

  /* --- shirt --- */
  const cloth = () => skinned(std({ roughness: 0.82 }), u, PAINT.shirt);
  put(geo.shirt, cloth());
  for (const k of [-1, 1]) {
    const f = (s: number, t: number) => {
      const a = s * Math.PI * 0.9;
      const d = 1 - t;
      const r = 1.12 + 0.1 * Math.sin(d * Math.PI) + d * (0.2 + 0.16 * s ** 3);
      const top = -1.72 - 1.0 * s ** 2.6;
      return v3(
        k * (Math.sin(a) * r * 0.98 + d * 0.62 * s ** 6),
        top + 0.06 * Math.sin(d * Math.PI) - d * (0.46 + 0.42 * s ** 4),
        -0.52 - Math.cos(a) * r * 0.92 + 0.05 * s,
      );
    };
    const g = sheet(f, 0.032);
    g.setAttribute("att", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 4).fill(1), 4));
    put(g, cloth(), root, true);
  }

  return { root, head, u, lens: LENS };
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
  box("#d9ccff", 3, [9, 3, 1], 2.5, 8);
  box("#c9b8ff", 0.9, [-9, -2, -3], 4, 9);
  box("#ffffff", 0.9, [2, 0, 10], 8, 5);
  box("#ffffff", 3, [0, 10, -1], 7, 3);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.02).texture;
  pm.dispose();
  return tex;
}
