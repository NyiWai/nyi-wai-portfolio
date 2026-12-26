import * as THREE from "three";
import { buildFigure, HEAD_DROP, loadAssets, REACH, SHOCK, studio } from "./figure";
import type { Figure } from "./figure";
import { sparks } from "./sparks";

const { lerp, clamp, damp, smoothstep, degToRad } = THREE.MathUtils;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Renderer, pointer tracking and a loop that sleeps while off screen. */
function stage(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  scene.environmentIntensity = 0.75;
  const light = (color: string, power: number, x: number, y: number, z: number) => {
    const l = new THREE.DirectionalLight(color, power);
    l.position.set(x, y, z);
    scene.add(l);
  };
  light("#fff1e2", 2.1, -4, 5, 7);
  light("#ff4a3d", 1.2, -7, 1, -5);
  light("#d6e6ff", 2.4, 7, 4, -4);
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
    fig.balls.forEach((b) => b.rotation.set(clamp(y, -0.2, 0.2), clamp(x, -0.4, 0.4), 0));
    fig.lids.forEach((l) => (l.rotation.x = lerp(-0.55, 1.45, shut)));
  };
}

interface HeroOptions {
  /** 0..1 through the hero's scroll */
  progress: () => number;
  /** visitor pressed the button */
  machine: () => boolean;
  onReady: () => void;
}

export async function heroStage(canvas: HTMLCanvasElement, o: HeroOptions) {
  const assets = await loadAssets();
  const st = stage(canvas);
  const calm = still();
  const fig = buildFigure(assets);
  const fx = sparks(fig);
  fig.root.add(fx.mesh);
  st.scene.add(fig.root);
  const flash = new THREE.PointLight("#8fdcff", 0, 6, 1.6);
  fig.root.add(flash);
  const look = gaze(fig);

  let pressed = 0;
  let turn = 0;
  let shake = 0;
  let first = true;
  st.start((dt, time, p) => {
    const prog = calm ? 0 : o.progress();
    pressed = calm ? +o.machine() : clamp(pressed + (o.machine() ? dt : -dt) / 2.6, 0, 1);
    const want = Math.max(pressed, smoothstep(prog, 0.05, 0.6));
    const before = turn;
    turn = calm ? want : damp(turn, want, 9, dt);
    const speed = Math.min(1, (Math.abs(turn - before) / Math.max(dt, 1e-3)) * 1.6);
    const busy = turn > 0.004 && turn < 0.985;
    // linger on the face, then run down the body
    const R = turn < 0.002 ? -9 : lerp(-0.45, REACH, turn ** 1.35);
    fig.u.uR.value = turn > 0.995 ? 99 : R;
    fig.u.uTime.value = time;
    fig.irises.forEach((m) => (m.userData.glow.value = 0.4 + smoothstep(turn, 0.75, 1) * 1.1 + (busy ? Math.random() * 1.2 : 0)));

    if (!calm) {
      const idle = turn >= 0.985 ? 5 : 0;
      const arcs = fx.step(dt, busy ? 60 + speed * 300 : idle, busy ? 12 + speed * 26 : idle * 0.25, busy ? R : 1.1);
      shake = damp(shake, busy ? 0.25 + speed : 0, 10, dt);
      flash.intensity = busy ? (arcs ? 26 : 5) * (0.4 + Math.random()) : 0;
      flash.position.set(SHOCK.x + 0.8 - R * 0.35, SHOCK.y - R * 0.45, 1.5);
    }

    const quiet = 1 - smoothstep(prog, 0.6, 0.95);
    const breathe = calm ? 0 : Math.sin(time * 1.5) * 0.012;
    const j = () => (Math.random() - 0.5) * 0.035 * shake;
    const yaw = lerp(0.04, -0.5, smoothstep(turn, 0.0, 0.9)) * quiet + p.x * 0.3 * quiet;
    fig.head.rotation.set(p.y * 0.14 * quiet + breathe + j(), yaw + j(), j() + 0.02);
    fig.root.rotation.set(0, lerp(0.03, -0.2, turn) * quiet + p.x * 0.06 * quiet, 0);
    look(time, p.x * 0.3 - yaw * 0.35, p.y * 0.15, !calm && turn < 0.5);

    // whole bust first, then a push into the eye
    const cam = st.camera;
    const tall = Math.max(7.9, 6.3 / cam.aspect);
    const far = tall / 2 / Math.tan(degToRad(cam.fov / 2));
    const push = smoothstep(prog, 0.68, 1);
    const eye = assets.eyes[1].c;
    cam.position.set(lerp(0, eye[0], push), lerp(-4.55 + tall / 2, eye[1] - HEAD_DROP, 1 - (1 - push) ** 2.2), far * (1.05 / far) ** push);
    if (first) {
      first = false;
      requestAnimationFrame(o.onReady);
    }
  });
  return st.dispose;
}

/** The machine alone, watching the pointer. */
export async function machineStage(canvas: HTMLCanvasElement, surge: () => boolean) {
  const assets = await loadAssets();
  const st = stage(canvas);
  const calm = still();
  const fig = buildFigure(assets, true);
  const fx = sparks(fig);
  fig.root.add(fx.mesh);
  st.scene.add(fig.root);
  const flash = new THREE.PointLight("#8fdcff", 0, 7, 1.5);
  flash.position.set(1.4, 0.6, 1.6);
  fig.root.add(flash);
  const look = gaze(fig);
  let power = 0;
  st.start((dt, time, p) => {
    const on = surge();
    power = damp(power, +on, 4, dt);
    fig.u.uTime.value = time;
    fig.irises.forEach((m) => (m.userData.glow.value = 1.3 + power * 2.5));
    if (!calm) {
      const arcs = fx.step(dt, 4 + power * 130, 1 + power * 24, 0.6 + Math.random() * 3 * power);
      flash.intensity = power * (arcs ? 24 : 3) * (0.4 + Math.random());
    }
    const yaw = -0.42 + p.x * 0.55;
    fig.head.rotation.set(p.y * 0.2 + (calm ? 0 : Math.sin(time * 1.2) * 0.012), yaw, 0.02);
    fig.root.rotation.y = -0.22 + p.x * 0.1;
    look(time, p.x * 0.3 - yaw * 0.3, p.y * 0.15, false);
    const tall = Math.max(7.2, 5.6 / st.camera.aspect);
    st.camera.position.set(0, -4.4 + tall / 2, tall / 2 / Math.tan(degToRad(11)));
  });
  return st.dispose;
}
