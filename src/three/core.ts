import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/* The AI core: a luminous centre held in machined rings, wrapped in a small
   neural network whose links carry pulses of light. */

const { smootherstep, lerp } = THREE.MathUtils;
const NOISE = `
  float h(vec3 p){ p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
  float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
    return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }`;
const ADD = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;

export function buildCore() {
  const group = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: "#c4c4d0", metalness: 1, roughness: 0.24 });
  const dark = new THREE.MeshStandardMaterial({ color: "#1d1c24", metalness: 0.9, roughness: 0.4 });
  const lamp = new THREE.MeshStandardMaterial({ color: "#1a0838", emissive: "#8a4dff", emissiveIntensity: 0 });
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = group) => {
    const o = new THREE.Mesh(g, m);
    o.receiveShadow = true;
    parent.add(o);
    return o;
  };
  const merge = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));

  /* cradle: stays in the skull */
  const base: THREE.BufferGeometry[] = [
    new THREE.CylinderGeometry(0.3, 0.42, 0.14, 40).translate(0, -0.36, 0),
    new THREE.TorusGeometry(0.62, 0.035, 10, 64).rotateX(Math.PI / 2).translate(0, -0.3, 0),
    new THREE.TorusGeometry(0.8, 0.022, 8, 64).rotateX(Math.PI / 2).translate(0, -0.22, 0),
  ];
  const struts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const p = (r: number, y: number) => new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
    struts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([p(0.36, -0.36), p(0.6, -0.34), p(0.82, -0.2), p(0.95, 0)]), 14, i % 3 ? 0.013 : 0.026, 7));
    if (i % 3 === 0) base.push(new THREE.CylinderGeometry(0.045, 0.045, 0.13, 12).translate(Math.cos(a) * 0.62, -0.28, Math.sin(a) * 0.62));
  }
  mesh(merge(base), steel);
  mesh(merge(struts), dark);
  mesh(
    merge([
      new THREE.TorusGeometry(0.71, 0.008, 6, 72).rotateX(Math.PI / 2).translate(0, -0.25, 0),
      new THREE.TorusGeometry(0.33, 0.012, 6, 48).rotateX(Math.PI / 2).translate(0, -0.285, 0),
    ]),
    lamp,
  );

  /* everything that rises */
  const heart = new THREE.Group();
  group.add(heart);
  const stem = mesh(
    merge([new THREE.CylinderGeometry(0.05, 0.06, 1.1, 20).translate(0, -0.8, 0), new THREE.CylinderGeometry(0.13, 0.05, 0.08, 24).translate(0, -0.27, 0)]),
    steel,
    heart,
  );
  stem.castShadow = false;

  const glow = { uTime: { value: 0 }, uOn: { value: 0 } };
  const orbShader = {
    uniforms: glow,
    vertexShader: "varying vec3 n, e, q; void main(){ q = position; vec4 m = modelViewMatrix * vec4(position, 1.); n = normalMatrix * normal; e = -m.xyz; gl_Position = projectionMatrix * m; }",
  };
  // white-hot centre seen through moving violet plasma
  mesh(
    new THREE.IcosahedronGeometry(0.2, 12),
    new THREE.ShaderMaterial({
      ...orbShader,
      fragmentShader: `varying vec3 n, e, q; uniform float uTime, uOn; ${NOISE}
        void main(){
          float f = max(0., dot(normalize(n), normalize(e)));
          vec3 p = q * 9.; float w = n3(p + vec3(0., uTime * .35, 0.) + 1.8 * n3(p * .7 - uTime * .2));
          float vein = pow(1. - abs(w * 2. - 1.), 5.);
          vec3 c = mix(vec3(.20, .03, .75), vec3(.62, .30, 1.), w);
          c = mix(c, vec3(.88, .92, 1.), pow(f, 5.) * .85 + vein * .55);
          float pulse = .86 + .14 * sin(uTime * 1.7);
          gl_FragColor = vec4(c * pulse * (.10 + 1.05 * uOn), 1.);
          #include <colorspace_fragment>
        }`,
    }),
    heart,
  );
  // glass around it
  mesh(
    new THREE.SphereGeometry(0.285, 48, 32),
    new THREE.ShaderMaterial({
      ...orbShader,
      ...ADD,
      fragmentShader: `varying vec3 n, e, q; uniform float uTime, uOn;
        void main(){ float f = 1. - abs(dot(normalize(n), normalize(e)));
          float grid = smoothstep(.93, 1., abs(sin(atan(q.z, q.x) * 9.))) + smoothstep(.95, 1., abs(sin(q.y * 42.)));
          vec3 c = vec3(.50, .28, 1.) * pow(f, 2.6) * .9 + vec3(.75, .82, 1.) * pow(f, 7.) * .7 + vec3(.35, .18, .9) * grid * .10;
          gl_FragColor = vec4(c * (.15 + uOn), 0.); }`,
    }),
    heart,
  );

  // gimbal rings with teeth and lit channels
  const ring = (r: number, teeth: number) => {
    const g = new THREE.Group();
    const metal: THREE.BufferGeometry[] = [
      new THREE.CylinderGeometry(r + 0.022, r + 0.022, 0.05, 72, 1, true),
      new THREE.CylinderGeometry(r - 0.012, r - 0.012, 0.05, 72, 1, true),
      new THREE.RingGeometry(r - 0.012, r + 0.022, 72).rotateX(-Math.PI / 2).translate(0, 0.025, 0),
      new THREE.RingGeometry(r - 0.012, r + 0.022, 72).rotateX(Math.PI / 2).translate(0, -0.025, 0),
    ];
    for (let i = 0; i < teeth; i++) {
      const w = i % 4 ? 0.018 : 0.05;
      metal.push(new THREE.BoxGeometry(0.024, i % 4 ? 0.03 : 0.07, w).translate(r + 0.03, 0, 0).rotateY((i / teeth) * Math.PI * 2));
    }
    const s = new THREE.MeshStandardMaterial({ color: "#aeadbd", metalness: 1, roughness: 0.26, side: THREE.DoubleSide });
    mesh(merge(metal), s, g);
    mesh(new THREE.TorusGeometry(r + 0.024, 0.005, 6, 96).rotateX(Math.PI / 2), lamp, g);
    heart.add(g);
    return g;
  };
  const rings = [ring(0.36, 28), ring(0.45, 36), ring(0.55, 44)];

  /* neural network: points on two loose shells, each tied to its neighbours */
  let seed = 23;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const nodes: THREE.Vector3[] = [];
  const COUNT = 88;
  for (let i = 0; i < COUNT; i++) {
    const y = 1 - ((i + 0.5) / COUNT) * 1.7;
    const a = i * 2.39996;
    const r = Math.sqrt(1 - Math.min(1, y * y));
    nodes.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).multiplyScalar(0.62 + rnd() * 0.17));
  }
  const line: number[] = [];
  const along: number[] = [];
  const phase: number[] = [];
  const link = (a: THREE.Vector3, b: THREE.Vector3) => {
    const k = rnd();
    const mid = a.clone().add(b).multiplyScalar(0.5).multiplyScalar(1.05);
    const c = new THREE.QuadraticBezierCurve3(a, mid, b).getPoints(6);
    for (let i = 0; i < 6; i++) {
      line.push(...c[i].toArray(), ...c[i + 1].toArray());
      along.push(i / 6, (i + 1) / 6);
      phase.push(k, k);
    }
  };
  nodes.forEach((a, i) => {
    const near = nodes.map((b, j) => ({ b, j, d: a.distanceTo(b) })).filter((e) => e.j !== i).sort((p, q) => p.d - q.d);
    near.slice(0, 3).forEach((e) => e.j > i && link(a, e.b));
    if (i % 5 === 0) link(a.clone().normalize().multiplyScalar(0.29), a);
  });
  const lg = new THREE.BufferGeometry();
  lg.setAttribute("position", new THREE.Float32BufferAttribute(line, 3));
  lg.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
  lg.setAttribute("phase", new THREE.Float32BufferAttribute(phase, 1));
  const net = new THREE.Group();
  heart.add(net);
  net.add(
    new THREE.LineSegments(
      lg,
      new THREE.ShaderMaterial({
        uniforms: glow,
        ...ADD,
        vertexShader: "attribute float along, phase; varying float a, k; void main(){ a = along; k = phase; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }",
        fragmentShader: `varying float a, k; uniform float uTime, uOn;
          void main(){ float t = fract(uTime * (.12 + .16 * k) + k * 7.); float d = abs(a - t * 1.6 + .3);
            vec3 c = vec3(.34, .17, .85) * .55 + vec3(.80, .85, 1.) * smoothstep(.16, 0., d) * 1.1;
            gl_FragColor = vec4(c * uOn, 0.); }`,
      }),
    ),
  );
  const pg = new THREE.BufferGeometry().setFromPoints(nodes);
  pg.setAttribute("phase", new THREE.Float32BufferAttribute(nodes.map(rnd), 1));
  const px = { value: 1 };
  net.add(
    new THREE.Points(
      pg,
      new THREE.ShaderMaterial({
        uniforms: { ...glow, px },
        ...ADD,
        vertexShader: "attribute float phase; varying float k; uniform float px; void main(){ k = phase; vec4 m = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; gl_PointSize = px * (.045 + .05 * phase) / -m.z; }",
        fragmentShader: `varying float k; uniform float uTime, uOn;
          void main(){ float r = length(gl_PointCoord - .5) * 2.; float b = .65 + .35 * sin(uTime * (1. + k) + k * 40.);
            vec3 c = vec3(.45, .22, 1.) * pow(max(0., 1. - r), 2.) + vec3(.9, .92, 1.) * smoothstep(.34, .12, r);
            gl_FragColor = vec4(c * b * uOn, 0.); }`,
      }),
    ),
  );

  // soft halo
  const halo = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 3.4),
    new THREE.ShaderMaterial({
      uniforms: glow,
      ...ADD,
      vertexShader: "varying vec2 p; void main(){ p = uv * 2. - 1.; vec4 m = modelViewMatrix * vec4(0., 0., 0., 1.); m.xy += position.xy; gl_Position = projectionMatrix * m; }",
      fragmentShader: `varying vec2 p; uniform float uTime, uOn;
        void main(){ float r = length(p); float g = pow(max(0., 1. - r), 3.2); float c = exp(-r * r * 60.);
          gl_FragColor = vec4((vec3(.32, .12, .85) * g * .42 + vec3(.7, .7, 1.) * c * .28) * uOn * (.9 + .1 * sin(uTime * 1.7)), 0.); }`,
    }),
  );
  heart.add(halo);
  const light = new THREE.PointLight("#8f55ff", 0, 5, 1.7);
  heart.add(light);
  const lift = new THREE.PointLight("#dfe4ff", 0, 2.2, 1.8);
  lift.position.y = 0.1;
  heart.add(lift);

  return {
    group,
    /** k: how far the skull is open; power: extra energy; pixels: drawing-buffer height over 2 tan(fov / 2) */
    step(k: number, time: number, power: number, pixels: number) {
      const on = smootherstep(k, 0.22, 0.85);
      heart.position.y = lerp(-0.15, 0.64, smootherstep(k, 0.42, 1));
      heart.scale.setScalar(lerp(0.68, 0.95, smootherstep(k, 0.35, 1)));
      net.scale.setScalar(lerp(0.6, 1, smootherstep(k, 0.5, 1)));
      net.rotation.y = time * 0.09;
      rings[0].rotation.set(1.1 + Math.sin(time * 0.31) * 0.25, 0, time * 0.32);
      rings[1].rotation.set(0.35, time * 0.21, 0.55 + Math.sin(time * 0.23) * 0.3);
      rings[2].rotation.set(-0.42 + Math.sin(time * 0.17) * 0.12, -time * 0.15, -0.2);
      const pulse = 0.88 + 0.12 * Math.sin(time * 1.7);
      glow.uTime.value = time;
      glow.uOn.value = on * (1 + 0.45 * power);
      px.value = pixels;
      lamp.emissiveIntensity = on * 2.4 * pulse * (1 + 0.5 * power);
      light.intensity = (smootherstep(k, 0.02, 0.4) * 0.8 + on * 2.4 * pulse) * (1 + 0.5 * power);
      lift.intensity = on * 0.7 * pulse;
    },
  };
}
