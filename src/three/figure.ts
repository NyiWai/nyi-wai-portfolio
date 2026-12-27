import * as THREE from "three";

/* The portrait itself, given depth. Two layers cut from the same picture, the
   head in front of the neck and shirt, each laid over a relief of the measured
   face, so every strand and shade is exactly as pictured. */

const DIR = `${import.meta.env.BASE_URL}figure/`;
/** turning point, low in the neck */
const PIVOT = new THREE.Vector3(0, -1.5, -0.2);

type Rect = [x: number, y: number, w: number, h: number];
interface Info {
  meshes: { name: "head" | "body"; nv: number; ni: number }[];
  /** where each picture lies on the relief */
  head: Rect;
  body: Rect;
  eyes: Rect;
  glow: Rect;
  iris: [[number, number], [number, number]];
}

async function load() {
  const get = async (f: string) => {
    const r = await fetch(DIR + f);
    if (!r.ok) throw new Error(`${f}: ${r.status}`);
    return r;
  };
  const picture = async (f: string) => {
    const t = await new THREE.TextureLoader().loadAsync(DIR + f);
    t.anisotropy = 8;
    return t;
  };
  const [info, bin, head, body, eyes, glow] = await Promise.all([
    get("model.json").then((r) => r.json() as Promise<Info>),
    get("model.bin").then((r) => r.arrayBuffer()),
    picture("head.webp"),
    picture("body.webp"),
    picture("eyes.webp"),
    picture("glow.jpg"),
  ]);
  const geo = {} as Record<"head" | "body", THREE.BufferGeometry>;
  let at = 0;
  const take = (bytes: number) => {
    const from = at;
    at += Math.ceil(bytes / 4) * 4;
    return from;
  };
  for (const m of info.meshes) {
    const g = new THREE.BufferGeometry();
    const p = Float32Array.from(new Int16Array(bin, take(m.nv * 6), m.nv * 3), (v) => (v / 32767) * 8);
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(bin, take(m.ni * 2), m.ni), 1));
    geo[m.name] = g;
  }
  return { info, geo, head, body, eyes, glow };
}

const VERTEX = "varying vec2 p; void main(){ p = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }";
const COMMON = `
  varying vec2 p; uniform float uTime; uniform vec4 uGlowAt; uniform sampler2D uGlow;
  vec2 on(vec4 r){ return (p - r.xy) / r.zw; }
  vec3 seams(){
    vec2 q = on(uGlowAt);
    if (any(lessThan(q, vec2(0.))) || any(greaterThan(q, vec2(1.)))) return vec3(0.);
    return vec3(.42, .20, .95) * texture2D(uGlow, q).r * (.22 + .22 * sin(uTime * 1.6 + p.y * 2.5));
  }`;

export async function buildFigure() {
  const a = await load();
  const rect = (r: Rect) => ({ value: new THREE.Vector4(...r) });
  const u = {
    uTime: { value: 0 },
    /** where the eyes look, -1..1 */
    uGaze: { value: new THREE.Vector2() },
    /** 0 open, 1 closed */
    uShut: { value: 0 },
    uGlow: { value: a.glow },
    uGlowAt: rect(a.info.glow),
    uEyes: { value: a.eyes },
    uEyesAt: rect(a.info.eyes),
    uIris: { value: a.info.iris.map((c) => new THREE.Vector2(...c)) },
  };
  const layer = (name: "head" | "body", order: number, fragment: string) => {
    const m = new THREE.Mesh(
      a.geo[name],
      new THREE.ShaderMaterial({
        uniforms: { ...u, uMap: { value: a[name] }, uAt: rect(a.info[name]) },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        vertexShader: VERTEX,
        fragmentShader: `${COMMON} uniform sampler2D uMap; uniform vec4 uAt; ${fragment}`,
      }),
    );
    m.renderOrder = order;
    m.frustumCulled = false;
    return m;
  };

  const root = new THREE.Group();
  root.add(layer("body", 1, "void main(){ vec4 c = texture2D(uMap, on(uAt)); gl_FragColor = vec4(c.rgb + seams(), c.a); }"));
  const head = new THREE.Group();
  head.position.copy(PIVOT);
  const face = layer(
    "head",
    2,
    `uniform sampler2D uEyes; uniform vec4 uEyesAt; uniform vec2 uGaze, uIris[2]; uniform float uShut;
    void main(){
      vec4 c = texture2D(uMap, on(uAt));
      vec2 q = on(uEyesAt);
      if (q.x > 0. && q.x < 1. && q.y > 0. && q.y < 1.) {
        float open = texture2D(uEyes, q).a;
        // the pictured iris slides inside the opening
        vec2 eye = p.x < .03 ? uIris[0] : uIris[1];
        vec2 shift = uGaze * vec2(.030, .010);
        vec4 e = texture2D(uEyes, q - shift / uEyesAt.zw);
        float r = distance(p - shift, eye);
        c.rgb = mix(c.rgb, e.rgb, open * smoothstep(.122, .108, r) * smoothstep(.2, .8, e.a));
        // blink: skin from just above the lid comes down over it
        float edge = eye.y + mix(.12, -.085, uShut);
        vec3 lid = texture2D(uMap, (vec2(p.x, eye.y + .125 + (p.y - edge) * .15) - uAt.xy) / uAt.zw).rgb;
        float shut = open * step(.02, uShut);
        c.rgb = mix(c.rgb, lid * .92, shut * smoothstep(-.005, .005, p.y - edge));
        c.rgb *= 1. - .55 * shut * smoothstep(.014, 0., abs(p.y - edge));
      }
      gl_FragColor = vec4(c.rgb + seams(), c.a);
    }`,
  );
  face.position.copy(PIVOT).negate();
  head.add(face);
  root.add(head);
  return { root, head, u, lens: new THREE.Vector3(a.info.iris[1][0], a.info.iris[1][1], 0.7) };
}
export type Figure = Awaited<ReturnType<typeof buildFigure>>;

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
