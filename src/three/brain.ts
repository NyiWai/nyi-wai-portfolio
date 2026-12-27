import * as THREE from "three";
import { SimplexNoise } from "three/examples/jsm/math/SimplexNoise.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/* A glass brain over a processor. Thoughts are waves that spread across the
   folds from wherever they start: on their own, or under the visitor's pointer. */

const { lerp, smootherstep, smoothstep } = THREE.MathUtils;
const WAVES = 6;
const ADD = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;

let seed = 23;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const merge = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));

/** One hemisphere, long axis on x (front is -x), outer side towards +z. */
function hemisphere(noise: SimplexNoise) {
  const W = 260;
  const H = 170;
  const g = new THREE.SphereGeometry(1, W, H);
  const p = g.attributes.position;
  const fold = new Float32Array(p.count);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // the lines between folds follow the contours of a slow noise field
    const wx = v.x + 0.22 * noise.noise3d(v.x * 2.1, v.y * 2.1, v.z * 2.1);
    const wy = v.y + 0.22 * noise.noise3d(v.x * 2.1 + 9, v.y * 2.1, v.z * 2.1);
    const n = noise.noise3d(wx * 1.55 + 3, wy * 1.55, v.z * 1.55) + 0.13 * noise.noise3d(wx * 3.4, wy * 3.4 + 5, v.z * 3.4);
    const f = Math.abs(Math.sin(n * 6.6)) ** 0.55;
    fold[i] = f;
    let { x, y, z } = v;
    // lobes: full at the back of the crown, tucked under in front, a temporal lobe at the side
    const temporal = Math.exp(-(((x + 0.22) / 0.42) ** 2) - ((y + 0.48) / 0.26) ** 2) * Math.max(0, z);
    const groove = Math.exp(-(((y + 0.16 - 0.3 * (x + 0.1)) / 0.07) ** 2)) * smoothstep(z, 0.35, 0.8) * smoothstep(-x, -0.45, 0.2);
    const r = 1 + 0.1 * (f - 0.6) + 0.12 * temporal - 0.11 * groove;
    if (y < 0) y *= 0.74 + 0.3 * Math.exp(-(((x + 0.15) / 0.5) ** 2));
    x *= 1.36 * r;
    y *= (1.02 + 0.08 * Math.exp(-(((x - 0.35) / 0.6) ** 2))) * r;
    z = z > 0 ? z * 0.98 * r : z * 0.10 * r;
    p.setXYZ(i, x, y, z + 0.05);
  }
  g.setAttribute("fold", new THREE.BufferAttribute(fold, 1));
  g.computeVertexNormals();
  return g;
}

export function buildBrain() {
  const group = new THREE.Group();
  const u = {
    uTime: { value: 0 },
    uOn: { value: 0 },
    uPower: { value: 0 },
    uWave: { value: Array.from({ length: WAVES }, () => new THREE.Vector4(0, 0, 0, 99)) },
  };
  const WAVE = /* glsl */ `
    uniform float uTime, uOn, uPower; uniform vec4 uWave[${WAVES}];
    float thought(vec3 p){
      float s = 0.;
      for (int i = 0; i < ${WAVES}; i++) {
        float age = uWave[i].w; float d = distance(p, uWave[i].xyz) - age * 1.35;
        s += exp(-d * d * 42.) * smoothstep(2.4, .3, age) + .35 * smoothstep(0., -.9, d) * smoothstep(-1.6, -.3, d) * smoothstep(2.6, .6, age);
      }
      return s; }`;
  const body = new THREE.Group();
  body.rotation.y = -0.42;
  body.position.y = 0.42;
  group.add(body);

  /* --- the core, seen through the glass --- */
  const heart = new THREE.Group();
  body.add(heart);
  const steel = new THREE.MeshStandardMaterial({ color: "#c4c4d0", metalness: 1, roughness: 0.24, side: THREE.DoubleSide });
  const lamp = new THREE.MeshStandardMaterial({ color: "#1a0838", emissive: "#8a4dff", emissiveIntensity: 0 });
  const orb = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.25, 12),
    new THREE.ShaderMaterial({
      uniforms: u,
      vertexShader: "varying vec3 n, e, q; void main(){ q = position; vec4 m = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }",
      fragmentShader: `varying vec3 n, e, q; uniform float uTime, uOn, uPower;
        float h(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
        float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
        void main(){ float f = max(0., dot(normalize(n), normalize(e)));
          vec3 p = q * 8.; float w = n3(p + vec3(0., uTime * .35, 0.) + 1.8 * n3(p * .7 - uTime * .2));
          vec3 c = mix(vec3(.24, .05, .85), vec3(.70, .42, 1.), w);
          c = mix(c, vec3(.95, .96, 1.), pow(f, 3.) * .9);
          gl_FragColor = vec4(c * (.9 + .1 * sin(uTime * 1.7)) * (.08 + uOn * (1.2 + .5 * uPower)), 1.); }`,
    }),
  );
  heart.add(orb);
  const ring = (r: number, teeth: number) => {
    const g = new THREE.Group();
    const parts: THREE.BufferGeometry[] = [new THREE.TorusGeometry(r, 0.02, 8, 72).rotateX(Math.PI / 2)];
    for (let i = 0; i < teeth; i++) parts.push(new THREE.BoxGeometry(0.03, 0.05, i % 4 ? 0.018 : 0.05).translate(r + 0.02, 0, 0).rotateY((i / teeth) * Math.PI * 2));
    g.add(new THREE.Mesh(merge(parts), steel), new THREE.Mesh(new THREE.TorusGeometry(r - 0.024, 0.006, 6, 80).rotateX(Math.PI / 2), lamp));
    heart.add(g);
    return g;
  };
  const rings = [ring(0.4, 28), ring(0.52, 36)];

  /* --- the glass brain --- */
  const noise = new SimplexNoise({ random: rnd });
  const glass = new THREE.ShaderMaterial({
    uniforms: u,
    transparent: true,
    side: THREE.DoubleSide,
    vertexShader: `attribute float fold; varying float f; varying vec3 n, e, q;
      void main(){ f = fold; q = (vec4(position, 1.)).xyz; vec4 m = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }`,
    fragmentShader: `varying float f; varying vec3 n, e, q; ${WAVE} uniform float uFlip;
      void main(){
        vec3 N = normalize(n), E = normalize(e); if (dot(N, E) < 0.) N = -N;
        float rim = pow(1. - max(0., dot(N, E)), 2.2);
        float deep = smoothstep(.62, .12, f), crest = smoothstep(.55, 1., f);
        vec3 key = normalize(vec3(-.5, .8, .6)), kick = normalize(vec3(.8, .25, -.3));
        float d = max(0., dot(N, key)), s = pow(max(0., dot(reflect(-key, N), E)), 38.), s2 = pow(max(0., dot(reflect(-kick, N), E)), 14.);
        vec3 c = mix(vec3(.040, .018, .105), vec3(.17, .10, .36), crest) * (.35 + .95 * d);
        c += vec3(.46, .28, 1.) * rim * .85 + vec3(.92, .92, 1.) * s * .75 + vec3(.55, .34, 1.) * s2 * .35;
        float t = thought(vec3(q.x, q.y, q.z * uFlip)) * (1. + .5 * uPower);
        // idle charge sits in the grooves; a thought lights the folds as it passes
        c += vec3(.36, .13, 1.) * deep * uOn * (.55 + .35 * sin(uTime * 1.3 + q.x * 3.) + 1.8 * t);
        c += vec3(.62, .52, 1.) * crest * t * .55 * uOn;
        float a = clamp(.46 + .5 * rim + .25 * deep * uOn + .3 * t + s, 0., 1.);
        c = c * c * .55 + c * .22;
        gl_FragColor = vec4(c, a);
        #include <colorspace_fragment>
      }`,
  });
  const half = hemisphere(noise);
  const sides = [1, -1].map((k) => {
    const m = glass.clone();
    m.uniforms = { ...u, uFlip: { value: k } };
    const mesh = new THREE.Mesh(half, m);
    mesh.scale.z = k;
    mesh.renderOrder = k > 0 ? 3 : 2;
    body.add(mesh);
    return mesh;
  });
  glass.dispose();
  // cerebellum and stem
  const low = new THREE.SphereGeometry(1, 120, 90);
  const lp = low.attributes.position;
  const lf = new Float32Array(lp.count);
  for (let i = 0; i < lp.count; i++) {
    const [x, y, z] = [lp.getX(i), lp.getY(i), lp.getZ(i)];
    const f = Math.abs(Math.sin((y + 0.25 * x * x + 0.12 * Math.abs(z)) * 19)) ** 0.6;
    lf[i] = 0.25 + 0.75 * f;
    const r = 1 + 0.05 * (f - 0.6);
    lp.setXYZ(i, 0.92 + x * 0.44 * r, -0.74 + y * 0.31 * r, z * 0.66 * r);
  }
  low.setAttribute("fold", new THREE.BufferAttribute(lf, 1));
  low.computeVertexNormals();
  const stem = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3([new THREE.Vector3(0.3, -0.5, 0), new THREE.Vector3(0.36, -0.85, 0), new THREE.Vector3(0.44, -1.16, 0)]), 40, 0.15, 24);
  stem.setAttribute("fold", new THREE.BufferAttribute(new Float32Array(stem.attributes.position.count).fill(0.75), 1));
  const under = sides[0].material.clone();
  under.uniforms = sides[0].material.uniforms;
  const base = new THREE.Group();
  for (const g of [low, stem]) {
    const m = new THREE.Mesh(g, under);
    m.renderOrder = 1;
    base.add(m);
  }
  body.add(base);

  /* --- neurons resting on the crests, and the links between them --- */
  const px = { value: 1 };
  const nets = [1, -1].map((k) => {
    const hp = half.attributes.position;
    const hn = half.attributes.normal;
    const hf = half.attributes.fold;
    const nodes: THREE.Vector3[] = [];
    for (let tries = 0; nodes.length < 170 && tries < 9000; tries++) {
      const i = Math.floor(rnd() * hp.count);
      if (hf.getX(i) < 0.93 || hn.getZ(i) < -0.2) continue;
      const v = new THREE.Vector3().fromBufferAttribute(hp, i).addScaledVector(new THREE.Vector3().fromBufferAttribute(hn, i), 0.05);
      if (nodes.some((n) => n.distanceTo(v) < 0.15)) continue;
      nodes.push(v);
    }
    const line: number[] = [];
    const along: number[] = [];
    nodes.forEach((a, i) => {
      nodes
        .map((b, j) => ({ b, j, d: a.distanceTo(b) }))
        .filter((e) => e.j > i && e.d < 0.42)
        .sort((x, y) => x.d - y.d)
        .slice(0, 3)
        .forEach(({ b }) => {
          line.push(...a.toArray(), ...b.toArray());
          along.push(0, 1);
        });
    });
    const net = new THREE.Group();
    const uniforms = { ...u, px, uFlip: { value: k } };
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.Float32BufferAttribute(line, 3));
    lg.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
    const lines = new THREE.LineSegments(
      lg,
      new THREE.ShaderMaterial({
        uniforms,
        ...ADD,
        vertexShader: `varying float t; varying float face; uniform float uFlip; ${WAVE}
          void main(){ t = thought(vec3(position.xy, position.z * uFlip)); vec4 m = modelViewMatrix * vec4(position, 1.); face = 1.; gl_Position = projectionMatrix * m; }`,
        fragmentShader: "varying float t; varying float face; uniform float uOn; void main(){ gl_FragColor = vec4((vec3(.20, .11, .50) * .38 + vec3(.75, .72, 1.) * t * 1.1) * uOn * face, 0.); }",
      }),
    );
    const pg = new THREE.BufferGeometry().setFromPoints(nodes);
    pg.setAttribute("phase", new THREE.Float32BufferAttribute(nodes.map(rnd), 1));
    const dots = new THREE.Points(
      pg,
      new THREE.ShaderMaterial({
        uniforms,
        ...ADD,
        vertexShader: `attribute float phase; varying float k, t; uniform float px, uFlip; ${WAVE}
          void main(){ k = phase; t = thought(vec3(position.xy, position.z * uFlip)); vec4 m = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; gl_PointSize = px * (.05 + .04 * phase + .07 * min(t, 1.)) / -m.z; }`,
        fragmentShader: `varying float k, t; uniform float uTime, uOn;
          void main(){ float r = length(gl_PointCoord - .5) * 2.; float b = .5 + .25 * sin(uTime * (1. + k) + k * 40.) + 1.4 * t;
            gl_FragColor = vec4((vec3(.45, .22, 1.) * pow(max(0., 1. - r), 2.) + vec3(.9, .92, 1.) * smoothstep(.36, .10, r)) * b * uOn, 0.); }`,
      }),
    );
    lines.renderOrder = dots.renderOrder = 5;
    net.add(lines, dots);
    net.scale.z = k;
    body.add(net);
    return net;
  });

  /* --- the processor beneath --- */
  const chip = new THREE.Group();
  chip.position.y = -1.72;
  chip.rotation.y = 0.5;
  group.add(chip);
  const dark = new THREE.MeshStandardMaterial({ color: "#14121b", metalness: 0.6, roughness: 0.42 });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, y = 0) => {
    const o = new THREE.Mesh(g, m);
    o.position.y = y;
    o.castShadow = o.receiveShadow = true;
    chip.add(o);
    return o;
  };
  add(new RoundedBoxGeometry(2.3, 0.1, 2.3, 3, 0.04), dark, 0);
  add(new RoundedBoxGeometry(1.5, 0.13, 1.5, 4, 0.05), new THREE.MeshStandardMaterial({ color: "#8f8c9c", metalness: 1, roughness: 0.3 }), 0.1);
  add(new RoundedBoxGeometry(1.0, 0.05, 1.0, 3, 0.02), dark, 0.175);
  const pins: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 15; i++)
    for (let s = 0; s < 4; s++) pins.push(new THREE.BoxGeometry(0.2, 0.035, 0.06).translate(1.22, -0.01, (i - 7) * 0.145).rotateY((s * Math.PI) / 2));
  add(merge(pins), new THREE.MeshStandardMaterial({ color: "#d9b56a", metalness: 1, roughness: 0.28 }));
  add(new THREE.TorusGeometry(0.34, 0.012, 8, 64).rotateX(Math.PI / 2), lamp, 0.205);
  add(new THREE.TorusGeometry(0.22, 0.03, 8, 64).rotateX(Math.PI / 2), lamp, 0.205);
  // traces run out from the pins across the ground
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  const g2 = c.getContext("2d")!;
  g2.strokeStyle = g2.fillStyle = "#fff";
  g2.lineWidth = 3;
  for (let s = 0; s < 4; s++) {
    g2.save();
    g2.translate(512, 512);
    g2.rotate((s * Math.PI) / 2);
    for (let i = 0; i < 15; i++) {
      const y = (i - 7) * 19;
      const fan = (i - 7) * 13;
      const a = 170 + 26 + Math.abs(i - 7) * 7;
      const e = 330 + rnd() * 150;
      g2.beginPath();
      g2.moveTo(168, y);
      g2.lineTo(a, y);
      g2.lineTo(a + Math.abs(fan), y + fan);
      g2.lineTo(Math.max(e, a + Math.abs(fan) + 12), y + fan);
      g2.stroke();
      g2.beginPath();
      g2.arc(Math.max(e, a + Math.abs(fan) + 12), y + fan, 6, 0, 7);
      g2.fill();
    }
    g2.restore();
  }
  const traces = new THREE.CanvasTexture(c);
  traces.anisotropy = 8;
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(7.4, 7.4).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: { ...u, map: { value: traces } },
      ...ADD,
      vertexShader: "varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
      fragmentShader: `varying vec2 q; uniform sampler2D map; uniform float uTime, uOn, uPower;
        void main(){ float r = length(q - .5) * 2.; float m = texture2D(map, q).r;
          float run = pow(.5 + .5 * sin(r * 16. + uTime * (2.2 + 2. * uPower)), 6.);
          vec3 c = vec3(.40, .20, 1.) * m * (.45 + 1.5 * run) + vec3(.16, .05, .42) * exp(-r * r * 5.);
          gl_FragColor = vec4(c * uOn * smoothstep(1., .45, r), 0.); }`,
    }),
  );
  floor.position.y = -0.05;
  chip.add(floor);
  // a soft column of light joins the two
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.62, 0.3, 1.25, 48, 1, true),
    new THREE.ShaderMaterial({
      uniforms: u,
      ...ADD,
      side: THREE.DoubleSide,
      vertexShader: "varying vec2 q; varying vec3 n, e; void main(){ q = uv; vec4 m = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }",
      fragmentShader: `varying vec2 q; varying vec3 n, e; uniform float uTime, uOn, uPower;
        void main(){ float f = abs(dot(normalize(n), normalize(e)));
          float bands = .65 + .35 * sin(q.y * 34. - uTime * 3.);
          gl_FragColor = vec4(vec3(.42, .22, 1.) * pow(f, 1.6) * pow(1. - q.y, 1.4) * bands * (.36 + .3 * uPower) * uOn, 0.); }`,
    }),
  );
  beam.position.y = -0.92;
  beam.renderOrder = 4;
  group.add(beam);

  const light = new THREE.PointLight("#8f55ff", 0, 6, 1.6);
  light.position.set(0, -0.9, 0.4);
  group.add(light);

  /* --- thoughts --- */
  const wave = u.uWave.value;
  let slot = 0;
  let next = 0.6;
  let rest = 0;
  const think = (p: THREE.Vector3) => {
    wave[slot].set(p.x, p.y, p.z, 0);
    slot = (slot + 1) % WAVES;
  };
  const hits = new THREE.Raycaster();
  const shape = new THREE.Sphere(new THREE.Vector3(), 1);
  const spot = new THREE.Vector3();
  const lastP = new THREE.Vector2(9, 9);

  return {
    group,
    /** k: how far it has come together; pointer in -1..1; pixels: drawing-buffer height over 2 tan(fov / 2) */
    step(k: number, time: number, dt: number, power: number, pointer: THREE.Vector2, camera: THREE.PerspectiveCamera, pixels: number) {
      const join = smootherstep(k, 0.05, 0.75);
      sides.forEach((m, i) => (m.position.z = (i ? -1 : 1) * (1 - join) * 0.95));
      nets.forEach((m, i) => (m.position.z = (i ? -1 : 1) * (1 - join) * 0.95));
      base.position.y = -(1 - join) * 0.35;
      body.position.y = lerp(0.95, 0.42, join) + Math.sin(time * 0.9) * 0.035;
      body.rotation.set(pointer.y * 0.1, -0.42 + pointer.x * 0.3 + Math.sin(time * 0.25) * 0.12, 0.04);
      chip.rotation.y = 0.5 + pointer.x * 0.08;
      const on = smootherstep(k, 0.35, 1);
      u.uTime.value = time;
      u.uOn.value = on;
      u.uPower.value = power;
      px.value = pixels;
      heart.position.set(-0.05, 0.05, 0);
      rings[0].rotation.set(1.1 + Math.sin(time * 0.31) * 0.25, 0, time * 0.32);
      rings[1].rotation.set(0.35, time * 0.21, 0.55 + Math.sin(time * 0.23) * 0.3);
      lamp.emissiveIntensity = on * (2.2 + 1.4 * power) * (0.88 + 0.12 * Math.sin(time * 1.7));
      light.intensity = on * (5 + 4 * power);

      for (const w of wave) w.w += dt * (1 + 0.5 * power);
      if (k < 0.7 || !dt) return;
      if (time > next) {
        const a = rnd() * 6.28;
        think(spot.set(Math.cos(a) * 1.2, 0.1 + Math.sin(a) * 0.7, (rnd() - 0.35) * 0.9));
        next = time + lerp(1.5, 0.42, power) * (0.7 + rnd() * 0.6);
      }
      // a moving pointer starts one where it touches
      rest -= dt;
      if (rest <= 0 && lastP.distanceTo(pointer) > 0.05) {
        hits.setFromCamera(new THREE.Vector2(pointer.x, -pointer.y), camera);
        body.updateWorldMatrix(true, false);
        const ray = hits.ray.clone().applyMatrix4(body.matrixWorld.clone().invert());
        ray.origin.x /= 1.36;
        ray.direction.x /= 1.36;
        ray.direction.normalize();
        if (ray.intersectSphere(shape, spot)) {
          spot.x *= 1.36;
          think(spot);
          rest = 0.28;
        }
        lastP.copy(pointer);
      }
    },
  };
}
