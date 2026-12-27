import * as THREE from "three";
import { buildBrain } from "./brain";
import { buildFigure, loadAssets, studio } from "./figure";
import type { Figure } from "./figure";

const { lerp, clamp, damp, smoothstep, degToRad } = THREE.MathUtils;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Renderer, pointer tracking and a loop that sleeps while off screen. */
function stage(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.VSMShadowMap;
  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  scene.environmentIntensity = 0.75;
  const light = (color: string, power: number, x: number, y: number, z: number) => {
    const l = new THREE.DirectionalLight(color, power);
    l.position.set(x, y, z);
    scene.add(l);
    return l;
  };
  const key = light("#fff1e8", 2.1, -3.2, 5, 6.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -3.6, right: 3.6, top: 2.8, bottom: -4.6, near: 2, far: 15 });
  key.shadow.normalBias = 0.035;
  key.shadow.radius = 6;
  key.shadow.blurSamples = 14;
  light("#c4a8ff", 1.3, -6, 2.5, -4);
  light("#b795ff", 1.7, 6, 3, -3.5);
  const camera = new THREE.PerspectiveCamera(22, 1, 0.05, 120);
  const pointer = new THREE.Vector2();
  const eased = new THREE.Vector2();
  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(
      clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1),
      clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1),
    );
  };
  addEventListener("pointermove", onMove, { passive: true });

  let frame: (dt: number, time: number, p: THREE.Vector2) => void = () => {};
  let raf = 0;
  let last = 0;
  const fit = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    eased.lerp(pointer, 1 - Math.exp(-dt * 5));
    frame(dt, now / 1000, eased);
    renderer.render(scene, camera);
  };
  const size = new ResizeObserver(fit);
  size.observe(canvas);
  const seen = new IntersectionObserver(([e]) => {
    cancelAnimationFrame(raf);
    if (e.isIntersecting) raf = requestAnimationFrame(loop);
  });
  fit();
  return {
    scene,
    camera,
    renderer,
    start(f: typeof frame) {
      frame = f;
      seen.observe(canvas);
    },
    dispose() {
      cancelAnimationFrame(raf);
      size.disconnect();
      seen.disconnect();
      removeEventListener("pointermove", onMove);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) (o.material as THREE.Material).dispose();
      });
      scene.environment?.dispose();
      renderer.dispose();
    },
  };
}

/** Eyes that lead the head, and a blink now and then. */
function gaze(fig: Figure) {
  let next = 0;
  let from = -9;
  return (time: number, x: number, y: number, moving: boolean) => {
    if (!next) next = time + 3;
    if (moving && time > next) {
      from = time;
      next = time + 2.4 + Math.random() * 3.5;
    }
    const shut = Math.sin(Math.min(1, (time - from) / 0.19) * Math.PI);
    fig.u.uTime.value = time;
    fig.u.uGaze.value.set(clamp(x * 2.5, -1, 1), clamp(-y * 5, -1, 1));
    fig.u.uShut.value = shut;
  };
}

interface HeroOptions {
  /** 0..1 through the hero's scroll */
  progress: () => number;
  onReady: () => void;
}

export async function heroStage(canvas: HTMLCanvasElement, o: HeroOptions) {
  const assets = await loadAssets();
  const st = stage(canvas);
  const calm = still();
  const fig = buildFigure(assets);
  st.scene.add(fig.root);
  const look = gaze(fig);

  let first = true;
  st.start((_dt, time, p) => {
    const prog = calm ? 0 : o.progress();
    const turn = smoothstep(prog, 0.05, 0.6);
    const quiet = 1 - smoothstep(prog, 0.6, 0.95);
    const breathe = calm ? 0 : Math.sin(time * 1.5) * 0.012;
    const yaw = lerp(0.12, -0.2, smoothstep(turn, 0, 0.9)) * quiet + p.x * 0.32 * quiet;
    fig.head.rotation.set(p.y * 0.14 * quiet + breathe, yaw, 0.02 * quiet);
    fig.root.rotation.set(0, lerp(0.05, -0.08, turn) * quiet + p.x * 0.07 * quiet, 0);
    look(time, p.x * 0.3 - yaw * 0.35, p.y * 0.15, !calm);

    // the whole bust first, then a push into the eye behind the faceplate
    const cam = st.camera;
    const tall = Math.max(9, 5.9 / cam.aspect);
    const far = tall / 2 / Math.tan(degToRad(cam.fov / 2));
    const push = smoothstep(prog, 0.68, 1);
    cam.position.set(lerp(0, fig.lens.x, push), lerp(-4.85 + tall / 2, fig.lens.y, 1 - (1 - push) ** 2.2), far * (1.7 / far) ** push);
    if (first) {
      first = false;
      requestAnimationFrame(o.onReady);
    }
  });
  return st.dispose;
}

/** The AI section: a thinking brain over a processor. */
export async function brainStage(canvas: HTMLCanvasElement, surge: () => boolean) {
  const st = stage(canvas);
  const calm = still();
  const brain = buildBrain();
  st.scene.add(brain.group);
  let power = 0;
  let k = 0;
  const lens = 2 * Math.tan(degToRad(11));
  st.start((dt, time, p) => {
    power = damp(power, +surge(), 4, dt);
    // comes together as the section arrives, parts again as it leaves, whichever way
    const box = canvas.getBoundingClientRect();
    const middle = (box.top + box.height / 2) / innerHeight;
    const want = (1 - smoothstep(middle, 0.6, 1.12)) * smoothstep(middle, 0.02, 0.3);
    k = calm ? +(want > 0.5) : damp(k, want, 3.2, dt);
    const tall = Math.max(6.4, 5.2 / st.camera.aspect);
    st.camera.position.set(0, 1.5, tall / lens);
    st.camera.lookAt(0, -0.35, 0);
    brain.step(k, calm ? 0 : time, calm ? 0 : dt, power, p, st.camera, st.renderer.domElement.height / lens);
  });
  return st.dispose;
}
