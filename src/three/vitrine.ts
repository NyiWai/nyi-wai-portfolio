import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { Tone } from "../data/projects";

/* Every case on the page shares one renderer; each frame is copied to the
   small canvas it belongs to, so five projects cost one WebGL context. */

const { lerp, damp, clamp } = THREE.MathUtils;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** velvet chosen to stand out from the panel behind it */
const VELVET: Record<Tone, string> = {
  steel: "#7d0816",
  crimson: "#10131c",
  iron: "#7d0816",
  wine: "#0e1a45",
  black: "#7d0816",
};

interface Case {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  scene: THREE.Scene;
  frame: (dt: number, time: number) => THREE.Camera;
  seen: boolean;
}

let shared: { renderer: THREE.WebGLRenderer; env: THREE.Texture; velvet: THREE.Texture; dust: THREE.Texture } | undefined;
const cases = new Set<Case>();
let raf = 0;
let last = 0;

function room(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  s.background = new THREE.Color("#14110f");
  const box = (color: string, k: number, p: [number, number, number], w: number, h: number) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }),
    );
    m.position.set(...p);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  box("#fff0d8", 9, [0, 8, 1], 4, 2.5);
  box("#ffffff", 5, [-7, 3, 4], 1.2, 6);
  box("#cfe0ff", 4, [7, 2, 3], 1, 6);
  box("#ffe9c4", 2.2, [0, 1, 9], 9, 3);
  box("#ffe2b0", 1.4, [0, -5, 6], 9, 3);
  const pm = new THREE.PMREMGenerator(renderer);
  const t = pm.fromScene(s, 0.015).texture;
  pm.dispose();
  return t;
}

function paint(size: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d")!);
  return new THREE.CanvasTexture(c);
}

function setup() {
  if (shared) return shared;
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  // short pile: fine speckle that breaks up the light
  const velvet = paint(256, (g) => {
    const d = g.createImageData(256, 256);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = 95 + Math.random() * 160;
      d.data.set([v, v, v, 255], i);
    }
    g.putImageData(d, 0, 0);
  });
  velvet.wrapS = velvet.wrapT = THREE.RepeatWrapping;
  velvet.repeat.set(5, 5);
  const dust = paint(64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "#ffffff");
    r.addColorStop(1, "#ffffff00");
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
  });
  return (shared = { renderer, env: room(renderer), velvet, dust });
}

/** A pillow: flat box that swells in the middle, with a hollow for the icon. */
function pillow(w: number, h: number) {
  const N = 72;
  const g = new THREE.SphereGeometry(1, N * 2, N);
  const p = g.attributes.position;
  const sq = (v: number, e: number) => Math.sign(v) * Math.abs(v) ** e;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const a = Math.atan2(v.z, v.x);
    const r = Math.hypot(v.x, v.z);
    const pinch = 1 - 0.07 * Math.cos(2 * a) ** 2 * r ** 3; // sides drawn in, corners out
    const x = sq(Math.cos(a), 0.42) * sq(r, 0.72) * pinch;
    const z = sq(Math.sin(a), 0.42) * sq(r, 0.72) * pinch;
    let y = Math.sign(v.y) * Math.abs(v.y) ** 0.85;
    if (v.y > 0) {
      y -= 0.42 * Math.exp(-((x * 1.5) ** 2) - ((z + 0.02) * 3.4) ** 2);
      // creases that fan out from under the weight
      y += 0.035 * Math.sin(a * 13 + 1.2 * Math.sin(a * 3)) * Math.exp(-(((r - 0.55) / 0.22) ** 2));
    }
    p.setXYZ(i, x * w, y * h, z * w);
  }
  g.computeVertexNormals();
  return g;
}

interface Options {
  logo?: string;
  name: string;
  initials: string;
  tone: Tone;
}

export async function exhibit(canvas: HTMLCanvasElement, o: Options) {
  const { env, velvet, dust } = setup();
  const calm = still();
  const scene = new THREE.Scene();
  scene.environment = env;
  scene.environmentIntensity = 0.8;
  const group = new THREE.Group();
  scene.add(group);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = group) => {
    const e = new THREE.Mesh(g, m);
    e.position.set(x, y, z);
    e.castShadow = e.receiveShadow = true;
    parent.add(e);
    return e;
  };

  const brass = new THREE.MeshStandardMaterial({ color: "#d9a441", metalness: 1, roughness: 0.22 });
  const satin = new THREE.MeshStandardMaterial({ color: "#e0ad50", metalness: 0.75, roughness: 0.5, envMapIntensity: 1.6 });
  const lacquer = new THREE.MeshPhysicalMaterial({ color: "#120b09", roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08 });
  const cloth = new THREE.MeshPhysicalMaterial({
    color: VELVET[o.tone],
    roughness: 1,
    sheen: 1,
    sheenRoughness: 0.38,
    sheenColor: new THREE.Color(VELVET[o.tone]).lerp(new THREE.Color("#ffd9d0"), 0.35).multiplyScalar(1.6),
    bumpMap: velvet,
    bumpScale: 1.2,
    envMapIntensity: 0.35,
  });

  const floor = cloth.clone();
  floor.sheen = 0.25;
  floor.color.multiplyScalar(0.7);

  // plinth
  const W = 1.62;
  const H = 2.75;
  add(new RoundedBoxGeometry(W * 2 + 0.34, 0.34, W * 2 + 0.34, 4, 0.05), lacquer, 0, -0.42);
  add(new RoundedBoxGeometry(W * 2 + 0.2, 0.07, W * 2 + 0.2, 3, 0.03), brass, 0, -0.22);
  add(new RoundedBoxGeometry(W * 2 + 0.42, 0.08, W * 2 + 0.42, 3, 0.035), brass, 0, -0.61);
  add(new THREE.PlaneGeometry(W * 2, W * 2).rotateX(-Math.PI / 2), floor, 0, -0.18);
  const tag = add(new RoundedBoxGeometry(0.95, 0.17, 0.03, 3, 0.012), satin, 0, -0.42, W + 0.18);
  tag.castShadow = false;
  const plate = paint(512, (g) => {
    g.fillStyle = "#2a1708";
    g.font = "700 92px 'Archivo Variable', sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(o.name, 256, 262, 470);
  });
  plate.colorSpace = THREE.SRGBColorSpace;
  plate.anisotropy = 8;
  add(new THREE.PlaneGeometry(0.92, 0.92), new THREE.MeshBasicMaterial({ map: plate, transparent: true }), 0, -0.42, W + 0.2).castShadow = false;

  // cushion with a brass cord and tassels
  const cushion = add(pillow(1.22, 0.36), cloth, 0, 0.19);
  const cord: THREE.Vector3[] = [];
  for (let i = 0; i < 96; i++) {
    const a = (i / 96) * Math.PI * 2;
    const k = 1.225 * (1 - 0.07 * Math.cos(2 * a) ** 2);
    const f = (v: number) => Math.sign(v) * Math.abs(v) ** 0.42;
    cord.push(new THREE.Vector3(f(Math.cos(a)) * k, 0, f(Math.sin(a)) * k));
  }
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cord, true), 260, 0.032, 8, true), brass, 0, 0.19);
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      add(new THREE.SphereGeometry(0.075, 16, 12), brass, x * 1.12, 0.17, z * 1.12);
      add(new THREE.CylinderGeometry(0.035, 0.085, 0.26, 14), brass, x * 1.17, 0.0, z * 1.17);
    }

  // the icon: a thick enamel tile with a polished edge
  let face: THREE.Texture;
  if (o.logo) face = await new THREE.TextureLoader().loadAsync(o.logo);
  else
    face = paint(512, (g) => {
      const l = g.createLinearGradient(0, 0, 512, 512);
      l.addColorStop(0, "#4b5563");
      l.addColorStop(1, "#111418");
      g.fillStyle = l;
      g.fillRect(0, 0, 512, 512);
      g.fillStyle = "#eef2f6";
      g.font = "900 250px 'Archivo Variable', sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(o.initials, 256, 270);
    });
  face.colorSpace = THREE.SRGBColorSpace;
  face.anisotropy = 8;
  const S = 0.8;
  const R = 0.3;
  const shape = (s: number, r: number) => {
    const q = new THREE.Shape();
    q.moveTo(-s + r, -s);
    q.lineTo(s - r, -s).absarc(s - r, -s + r, r, -Math.PI / 2, 0, false);
    q.lineTo(s, s - r).absarc(s - r, s - r, r, 0, Math.PI / 2, false);
    q.lineTo(-s + r, s).absarc(-s + r, s - r, r, Math.PI / 2, Math.PI, false);
    q.lineTo(-s, -s + r).absarc(-s + r, -s + r, r, Math.PI, Math.PI * 1.5, false);
    return q;
  };
  const icon = new THREE.Group();
  group.add(icon);
  const rim = new THREE.ExtrudeGeometry(shape(S, R), { depth: 0.16, bevelSize: 0.045, bevelThickness: 0.045, bevelSegments: 6, curveSegments: 20 });
  add(rim, brass, 0, 0, -0.08, icon);
  const flat = new THREE.ShapeGeometry(shape(S - 0.005, R - 0.005), 20);
  const fp = flat.attributes.position;
  for (let i = 0; i < fp.count; i++) flat.attributes.uv.setXY(i, fp.getX(i) / (2 * S) + 0.5, fp.getY(i) / (2 * S) + 0.5);
  const enamel = new THREE.MeshPhysicalMaterial({ map: face, color: "#5c5c5c", emissive: "#ffffff", emissiveMap: face, emissiveIntensity: 0.55, roughness: 0.55, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 0.7 });
  for (const back of [0, 1]) {
    const e = add(flat, enamel, 0, 0, back ? -0.128 : 0.128, icon);
    if (back) e.rotation.y = Math.PI;
    e.castShadow = false;
  }

  // brass frame and glass
  const bar = 0.022;
  for (const x of [-1, 1])
    for (const z of [-1, 1]) add(new THREE.BoxGeometry(bar * 2, H, bar * 2), satin, x * W, H / 2 - 0.19, z * W).castShadow = false;
  for (const y of [-0.17, H - 0.19])
    for (const k of [-1, 1]) {
      add(new THREE.BoxGeometry(W * 2, bar * 2, bar * 2), satin, 0, y, k * W).castShadow = false;
      add(new THREE.BoxGeometry(bar * 2, bar * 2, W * 2), satin, k * W, y, 0).castShadow = false;
    }
  const sheen = { value: 0 };
  const glass = new THREE.ShaderMaterial({
    uniforms: { slide: sheen },
    transparent: true,
    depthWrite: false,
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader:
      "varying vec2 q; varying vec3 n, e; void main(){ q = uv; vec4 m = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }",
    fragmentShader: `varying vec2 q; varying vec3 n, e; uniform float slide;
      float band(float d, float c, float w){ return smoothstep(w, w * .55, abs(d - c)); }
      void main(){
        float f = pow(1. - abs(dot(normalize(n), normalize(e))), 3.);
        float d = q.x + q.y * .55 + slide;
        float s = band(d, .42, .10) * .13 + band(d, .61, .03) * .10 + band(d, 1.22, .06) * .07;
        s *= smoothstep(0., .35, q.y);
        float rim = smoothstep(.03, 0., min(min(q.x, 1. - q.x), min(q.y, 1. - q.y))) * .16;
        float a = .025 + f * .22 + s + rim;
        gl_FragColor = vec4(vec3(.90, .95, 1.) * a, a * .55);
      }`,
  });
  const pane = new THREE.PlaneGeometry(W * 2, H);
  const panes = [0, 1, 2, 3].map((i) => {
    const m = new THREE.Mesh(pane, glass);
    const a = (i * Math.PI) / 2;
    m.position.set(Math.sin(a) * W, H / 2 - 0.19, Math.cos(a) * W);
    m.rotation.y = a;
    return m;
  });
  const lidPane = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, W * 2), glass);
  lidPane.rotation.x = -Math.PI / 2;
  lidPane.position.y = H - 0.19;
  group.add(...panes, lidPane);

  // museum light
  const spot = new THREE.SpotLight("#ffe9c8", 60, 14, 0.5, 0.7, 1.6);
  spot.position.set(-0.9, 6, 3.2);
  spot.target.position.set(0, 0.6, 0);
  spot.castShadow = true;
  spot.shadow.mapSize.set(512, 512);
  spot.shadow.radius = 5;
  spot.shadow.normalBias = 0.03;
  spot.shadow.camera.near = 3;
  scene.add(spot, spot.target);
  const back = new THREE.DirectionalLight("#cfdcff", 1.2);
  back.position.set(3, 3, -4);
  scene.add(back);

  // motes drifting in the beam
  const motes = new Float32Array(42 * 3).map((_, i) => (i % 3 === 1 ? Math.random() * 2.2 : (Math.random() - 0.5) * 2.8));
  const mg = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(motes, 3));
  const mm = new THREE.PointsMaterial({ map: dust, size: 0.035, transparent: true, opacity: 0.5, depthWrite: false, color: "#ffe6b8" });
  group.add(new THREE.Points(mg, mm));

  const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 60);
  const want = new THREE.Vector2(0.35, -0.1);
  const now = want.clone();
  let near = 0;
  let over = false;
  let spin = 0;
  let spun = 0;
  const move = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    want.set(clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1), clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1));
    if (!over) spin += Math.PI * 2;
    over = true;
  };
  const leave = () => {
    over = false;
    want.set(0.35, -0.1);
  };
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerdown", move);
  canvas.addEventListener("pointerleave", leave);

  const me: Case = {
    canvas,
    ctx: canvas.getContext("2d")!,
    scene,
    seen: false,
    frame(dt, time) {
      now.lerp(want, calm ? 1 : 1 - Math.exp(-dt * 4));
      near = damp(near, over ? 1 : 0, 4, dt);
      spun = calm ? 0 : damp(spun, spin, 2.6, dt);
      const sway = calm ? 0 : Math.sin(time * 0.6) * 0.05;
      group.rotation.y = -now.x * 0.55 - 0.12 + sway;
      // at rest it leans in the hollow; under the pointer it lifts off and turns
      const bob = calm ? 0 : Math.sin(time * 1.6) * 0.03 * near;
      icon.position.set(0, lerp(1.13, 1.42, near) + bob, lerp(-0.02, 0.05, near));
      icon.rotation.set(lerp(-0.2, -0.04, near), spun, 0);
      spot.intensity = lerp(60, 85, near);
      cushion.scale.y = lerp(1, 1.05, near);
      sheen.value = now.x * 0.35 + sway;
      if (!calm) {
        for (let i = 0; i < motes.length; i += 3) {
          motes[i] += Math.sin(time * 0.3 + i) * dt * 0.03;
          motes[i + 1] = (motes[i + 1] + dt * 0.035) % 2.3;
        }
        mg.attributes.position.needsUpdate = true;
      }
      camera.position.set(0, 2.7 - now.y * 0.7, 12.6);
      camera.lookAt(0, 0.86, 0);
      return camera;
    },
  };
  const size = new ResizeObserver(() => {
    const px = Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 1.75));
    if (px && canvas.width !== px) canvas.width = canvas.height = px;
  });
  size.observe(canvas);
  const seen = new IntersectionObserver(([e]) => {
    me.seen = e.isIntersecting;
    if (me.seen && !raf) raf = requestAnimationFrame(loop);
  });
  seen.observe(canvas);
  cases.add(me);

  return () => {
    cases.delete(me);
    size.disconnect();
    seen.disconnect();
    canvas.removeEventListener("pointermove", move);
    canvas.removeEventListener("pointerdown", move);
    canvas.removeEventListener("pointerleave", leave);
    face.dispose();
    plate.dispose();
    scene.traverse((e) => {
      if (e instanceof THREE.Mesh || e instanceof THREE.Points) {
        e.geometry.dispose();
        (e.material as THREE.Material).dispose();
      }
    });
    spot.shadow.map?.dispose();
  };
}

function loop(t: number) {
  raf = 0;
  const dt = Math.min(0.05, (t - last) / 1000 || 0);
  last = t;
  let any = false;
  const { renderer } = shared!;
  for (const c of cases) {
    if (!c.seen) continue;
    any = true;
    const n = c.canvas.width;
    if (renderer.domElement.width !== n) renderer.setSize(n, n, false);
    renderer.render(c.scene, c.frame(dt, t / 1000));
    c.ctx.clearRect(0, 0, n, n);
    c.ctx.drawImage(renderer.domElement, 0, 0);
  }
  if (any) raf = requestAnimationFrame(loop);
}
