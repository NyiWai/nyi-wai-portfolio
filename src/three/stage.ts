import * as THREE from "three";
import { buildBody, buildHelm, makeMaterials, pose, studio } from "./armour";

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Renderer, pointer tracking and a loop that sleeps while off screen. */
function stage(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  scene.environment = studio(renderer);
  const key = new THREE.DirectionalLight("#fff4e6", 1.6);
  key.position.set(-3, 6, 8);
  scene.add(key);
  const camera = new THREE.PerspectiveCamera(26, 1, 0.05, 120);
  const pointer = new THREE.Vector2();
  const eased = new THREE.Vector2();
  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.set(
      THREE.MathUtils.clamp(((e.clientX - r.left) / r.width) * 2 - 1, -1, 1),
      THREE.MathUtils.clamp(((e.clientY - r.top) / r.height) * 2 - 1, -1, 1),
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
  seen.observe(canvas);
  fit();

  return {
    scene,
    camera,
    onFrame: (f: typeof frame) => (frame = f),
    dispose() {
      cancelAnimationFrame(raf);
      size.disconnect();
      seen.disconnect();
      removeEventListener("pointermove", onMove);
      scene.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          for (const m of [o.material].flat()) {
            (m as THREE.MeshBasicMaterial).map?.dispose();
            m.dispose();
          }
        }
      });
      scene.environment?.dispose();
      renderer.dispose();
    },
  };
}

const EYE = { x: -0.07, y: 1.3 };
const FLOOR = -4.0; // the desk in the photo stays below the bottom edge

interface HeroOptions {
  photo: string;
  /** 0..1 through the hero's scroll */
  progress: () => number;
  /** visitor pressed the button */
  helmOn: () => boolean;
  onReady: () => void;
}

export function heroStage(canvas: HTMLCanvasElement, o: HeroOptions) {
  const st = stage(canvas);
  const still = reducedMotion();
  const mats = makeMaterials();
  const rig = new THREE.Group();
  st.scene.add(rig);

  const tex = new THREE.TextureLoader().load(o.photo, o.onReady);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const photo = new THREE.Mesh(
    new THREE.PlaneGeometry(8.84, 10),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.02, toneMapped: false }),
  );
  rig.add(photo);

  const body = buildBody(mats);
  rig.add(body.group);
  const helm = buildHelm(mats);
  helm.group.position.set(EYE.x, 1.42, 0.1);
  rig.add(helm.group);

  const base = new Map();
  let worn = still ? 1 : 0;
  let shut = 0;
  let flash = 0;
  let clock = 0;

  st.onFrame((dt, time, p) => {
    clock += dt;
    const prog = still ? 0 : o.progress();
    worn = Math.min(1, worn + (clock > 0.35 ? dt / 1.9 : 0));
    const want = Math.max(o.helmOn() ? 1 : 0, THREE.MathUtils.smoothstep(prog, 0.04, 0.46));
    const before = shut;
    shut = still ? want : THREE.MathUtils.damp(shut, want, 7, dt);
    if (before < 0.985 && shut >= 0.985) flash = 1;
    flash *= Math.exp(-dt * 3);

    pose(body.parts, worn, base);
    // parts hang in the air around him until the helm closes
    pose(helm.parts, shut * worn, base);
    const loose = 1 - shut;
    if (!still) helm.parts.forEach(({ object }, i) => (object.position.y += Math.sin(time * 1.1 + i * 1.7) * 0.06 * loose));
    const arrive = 1 - (1 - worn) ** 3;
    helm.group.scale.setScalar(lerp(1.9, 1, arrive));
    helm.group.position.z = lerp(9, 0.1, arrive);

    const calm = 1 - prog;
    rig.rotation.set(p.y * 0.03 * calm, p.x * 0.1 * calm, 0);
    // once closed, the helm is free to look at the visitor
    helm.group.rotation.set(p.y * 0.16 * shut * calm, p.x * 0.42 * shut * calm, 0);
    mats.glow.color.set("#ffd98a").multiplyScalar(0.35 + shut * 1.1 + flash * 4);

    // frame: whole figure, then a push into the eye slit
    const cam = st.camera;
    const tall = Math.max(9.7, 8.7 / cam.aspect);
    const far = tall / 2 / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const push = THREE.MathUtils.smoothstep(prog, 0.5, 1);
    const near = 2.35;
    cam.position.set(
      lerp(0, 0.62, push),
      lerp(FLOOR + tall / 2, EYE.y + 0.13, 1 - (1 - push) ** 2.2),
      far * (near / far) ** push,
    );
  });
  return st.dispose;
}
const lerp = THREE.MathUtils.lerp;

/** The helm alone, watching the pointer. */
export function helmStage(canvas: HTMLCanvasElement, isOpen: () => boolean) {
  const st = stage(canvas);
  const still = reducedMotion();
  const mats = makeMaterials();
  const helm = buildHelm(mats);
  st.scene.add(helm.group);
  const base = new Map();
  let shut = 0;
  let clock = 0;
  st.onFrame((dt, time, p) => {
    clock += dt;
    const want = isOpen() ? 0.3 : clock > 0.4 || still ? 1 : 0;
    shut = still ? want : THREE.MathUtils.damp(shut, want, 3.2, dt);
    pose(helm.parts, shut, base);
    helm.group.rotation.set(p.y * 0.3, p.x * 0.75 + (still ? 0 : Math.sin(time * 0.5) * 0.05), 0);
    mats.glow.color.set("#ffd98a").multiplyScalar(0.5 + shut * 1.6);
    const tall = Math.max(8.6, 6.6 / st.camera.aspect);
    st.camera.position.set(0, 1.0, tall / 2 / Math.tan(THREE.MathUtils.degToRad(13)));
  });
  return st.dispose;
}
