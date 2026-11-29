import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { woodTexture } from './textures.js';

const WIDTH = 1.46;
const HEIGHT = 1.22;
const OPEN_W = 0.78;
const OPEN_H = 0.62;
const OPEN_Y = 0.22;

const FLAME_VERT = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAG = `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uCalm;
  uniform float uOffset;
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float tongue(float x, float y, float cx, float halfW, float reach) {
    float side = abs(x - cx) / halfW;
    float taper = mix(1.0, 0.22, pow(y, 0.75));
    float body = 1.0 - smoothstep(taper * 0.42, taper, side);
    float tip = 1.0 - smoothstep(reach * 0.68, reach, y);
    return body * tip * smoothstep(0.0, 0.06, y);
  }
  void main() {
    float t = uTime * mix(1.35, 0.28, uCalm) + uOffset;
    vec2 uv = vUv;
    float sway = (noise(vec2(uv.y * 2.4 - t * 0.9, uOffset)) - 0.5) * 0.16 * smoothstep(0.0, 0.8, uv.y);
    float x = uv.x + sway;
    float n = noise(vec2(x * 3.2 + uOffset, uv.y * 1.6 - t));
    float n2 = noise(vec2(x * 7.0 - t * 1.4, uv.y * 4.0 - t * 1.8));
    float swayL = (n - 0.5) * 0.08;
    float swayR = (n2 - 0.5) * 0.06;
    float mask = tongue(x, uv.y, 0.5 + sway * 0.25, 0.62, 1.05);
    mask = max(mask, tongue(x, uv.y, 0.28 + swayL, 0.3, 0.82) * 0.92);
    mask = max(mask, tongue(x, uv.y, 0.72 + swayR, 0.28, 0.76) * 0.92);
    float hot = smoothstep(0.16, 0.0, abs(x - 0.5 - sway * 0.15)) * smoothstep(0.02, 0.48, 1.0 - uv.y);
    vec3 col = mix(vec3(0.45, 0.08, 0.015), vec3(0.95, 0.42, 0.07), clamp(0.25 + uv.y * 0.2 + n2 * 0.55, 0.0, 1.0));
    col = mix(col, vec3(1.0, 0.82, 0.42), hot * 0.85);
    float alpha = clamp(mask * (0.82 + 0.18 * n2), 0.0, 0.96);
    if (alpha < 0.03) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

function brickTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#2a211c';
  g.fillRect(0, 0, 256, 256);
  const bh = 28;
  const bw = 52;
  for (let row = 0; row < 10; row += 1) {
    const offset = row % 2 ? bw / 2 : 0;
    for (let col = -1; col < 6; col += 1) {
      const shade = 90 + ((row * 3 + col * 5) % 4) * 12;
      g.fillStyle = `rgb(${shade + 40}, ${shade * 0.45}, ${shade * 0.32})`;
      g.fillRect(col * bw + offset + 2, row * bh + 2, bw - 4, bh - 4);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.4, 1.1);
  tex.anisotropy = 4;
  return tex;
}

function glowTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  r.addColorStop(0, 'rgba(255, 196, 96, 0.9)');
  r.addColorStop(0.35, 'rgba(255, 120, 40, 0.35)');
  r.addColorStop(1, 'rgba(255, 80, 20, 0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function flameMaterial(offset) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: true,
    uniforms: {
      uTime: { value: 0 },
      uCalm: { value: 0 },
      uOffset: { value: offset },
    },
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
  });
}

export function buildFireplace(parent) {
  const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let calm = reducedQuery.matches ? 1 : 0;
  reducedQuery.addEventListener('change', () => {
    calm = reducedQuery.matches ? 1 : 0;
  });

  const g = new THREE.Group();
  g.name = 'hearth';
  const wallX = LAYOUT.roomX - 0.08 - 0.008;
  g.position.set(wallX, 0, LAYOUT.hearthZ);
  g.rotation.y = Math.PI;
  parent.add(g);

  const wood = new THREE.MeshStandardMaterial({
    map: woodTexture({ base: '#3a2818', dark: '#1c120c', planks: 2, w: 256, h: 128 }),
    roughness: 0.68,
    metalness: 0.05,
  });
  const brick = new THREE.MeshStandardMaterial({
    map: brickTexture(),
    roughness: 0.92,
  });
  const soot = new THREE.MeshStandardMaterial({ color: 0x16120f, roughness: 0.95 });
  const logMat = new THREE.MeshStandardMaterial({ color: 0x3a2414, roughness: 0.86 });
  const coal = new THREE.MeshStandardMaterial({
    color: 0x2a140c,
    emissive: 0xff6a22,
    emissiveIntensity: 0.55,
    roughness: 0.7,
  });

  const put = (geo, mat, x, y, z, rot) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    if (rot) mesh.rotation.set(rot[0] || 0, rot[1] || 0, rot[2] || 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  const surroundD = 0.12;
  const legW = (WIDTH - OPEN_W) / 2;
  put(new THREE.BoxGeometry(surroundD, OPEN_Y - 0.08, WIDTH), wood, surroundD / 2, (OPEN_Y - 0.08) / 2, 0);
  put(new THREE.BoxGeometry(surroundD, OPEN_H, legW), wood, surroundD / 2, OPEN_Y + OPEN_H / 2, WIDTH / 2 - legW / 2);
  put(new THREE.BoxGeometry(surroundD, OPEN_H, legW), wood, surroundD / 2, OPEN_Y + OPEN_H / 2, -WIDTH / 2 + legW / 2);
  const breastH = HEIGHT - (OPEN_Y + OPEN_H);
  put(new THREE.BoxGeometry(surroundD, breastH, WIDTH), wood, surroundD / 2, OPEN_Y + OPEN_H + breastH / 2, 0);
  put(new THREE.BoxGeometry(0.22, 0.06, WIDTH + 0.08), wood, 0.1, OPEN_Y + OPEN_H + 0.03, 0);

  const recess = 0.1;
  put(new THREE.BoxGeometry(0.02, OPEN_H, OPEN_W), brick, 0.012, OPEN_Y + OPEN_H / 2, 0);
  put(new THREE.BoxGeometry(recess, OPEN_H, 0.02), brick, recess / 2, OPEN_Y + OPEN_H / 2, OPEN_W / 2);
  put(new THREE.BoxGeometry(recess, OPEN_H, 0.02), brick, recess / 2, OPEN_Y + OPEN_H / 2, -OPEN_W / 2);
  put(new THREE.BoxGeometry(recess, 0.02, OPEN_W), soot, recess / 2, OPEN_Y + OPEN_H - 0.01, 0);
  put(new THREE.BoxGeometry(recess, 0.025, OPEN_W), soot, recess / 2, OPEN_Y + 0.02, 0);

  const log = (len, r, x, y, z, rot) => put(new THREE.CylinderGeometry(r, r, len, 6), logMat, x, y, z, rot);
  log(0.42, 0.045, 0.045, OPEN_Y + 0.07, 0.02, [0, 0, Math.PI / 2]);
  log(0.34, 0.04, 0.05, OPEN_Y + 0.1, 0.08, [0.4, 0.2, Math.PI / 2]);
  log(0.28, 0.035, 0.055, OPEN_Y + 0.09, -0.1, [-0.3, 0.4, Math.PI / 2]);
  put(new THREE.BoxGeometry(0.08, 0.03, 0.16), coal, 0.04, OPEN_Y + 0.045, 0);

  const mats = [flameMaterial(0), flameMaterial(1.7), flameMaterial(3.1)];
  const planes = [
    [OPEN_W * 0.96, OPEN_H * 0.98, 0.09],
    [OPEN_W * 0.72, OPEN_H * 0.86, 0.06],
    [OPEN_W * 0.42, OPEN_H * 0.7, 0.04],
  ];
  planes.forEach(([w, h, x], i) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mats[i]);
    mesh.rotation.y = -Math.PI / 2;
    mesh.position.set(x, OPEN_Y + 0.08 + h / 2, 0);
    mesh.renderOrder = 2;
    g.add(mesh);
  });

  const ember = new THREE.Mesh(
    new THREE.PlaneGeometry(OPEN_W * 0.55, 0.22),
    new THREE.MeshBasicMaterial({
      map: glowTexture(),
      transparent: true,
      depthWrite: false,
      toneMapped: true,
      opacity: 0.85,
    }),
  );
  ember.rotation.x = -Math.PI / 2;
  ember.position.set(0.06, OPEN_Y + 0.05, 0);
  ember.renderOrder = 2;
  g.add(ember);

  const pool = new THREE.Mesh(
    new THREE.CircleGeometry(0.95, 24),
    new THREE.MeshBasicMaterial({
      map: glowTexture(),
      transparent: true,
      depthWrite: false,
      opacity: 0.28,
      toneMapped: true,
    }),
  );
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(0.62, 0.02, 0);
  pool.renderOrder = 1;
  g.add(pool);

  const sparkCount = 10;
  const sparkGeo = new THREE.BufferGeometry();
  const positions = new Float32Array(sparkCount * 3);
  const sparks = [];
  for (let i = 0; i < sparkCount; i += 1) {
    sparks.push({
      x: (Math.random() - 0.5) * 0.22,
      y: Math.random(),
      z: (Math.random() - 0.5) * 0.16,
      v: 0.18 + Math.random() * 0.28,
    });
  }
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const sparkMesh = new THREE.Points(
    sparkGeo,
    new THREE.PointsMaterial({
      color: 0xffc48a,
      size: 0.018,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
      toneMapped: true,
      sizeAttenuation: true,
    }),
  );
  sparkMesh.position.set(0.06, OPEN_Y + 0.12, 0);
  sparkMesh.frustumCulled = false;
  g.add(sparkMesh);

  const light = new THREE.PointLight(0xff8a3a, 1.15, 2.8, 2);
  light.position.set(0.48, OPEN_Y + 0.16, 0);
  g.add(light);

  g.updateWorldMatrix(true, true);
  const center = new THREE.Vector3(0.08, OPEN_Y + OPEN_H * 0.35, 0);
  g.localToWorld(center);

  return {
    anchor: { center, normal: new THREE.Vector3(-1, 0, 0) },
    update(time, dt = 0.033) {
      const flick = calm
        ? 0.92
        : 0.78 + Math.sin(time * 11.0) * 0.12 + Math.sin(time * 23.0) * 0.06 + Math.sin(time * 5.5) * 0.08;
      mats.forEach((mat) => {
        if (!mat.uniforms) return;
        mat.uniforms.uTime.value = time;
        mat.uniforms.uCalm.value = calm;
      });
      ember.material.opacity = 0.55 + flick * 0.35;
      coal.emissiveIntensity = 0.35 + flick * 0.4;
      pool.material.opacity = 0.1 + flick * 0.08;
      light.intensity = 0.72 + flick * 0.38;
      sparkMesh.visible = calm < 0.5;
      if (!sparkMesh.visible) return;
      sparks.forEach((spark, i) => {
        spark.y += spark.v * dt;
        spark.x += Math.sin(time * 3 + i) * 0.002;
        if (spark.y > 1) {
          spark.y = 0;
          spark.x = (Math.random() - 0.5) * 0.22;
          spark.z = (Math.random() - 0.5) * 0.16;
        }
        positions[i * 3] = spark.x;
        positions[i * 3 + 1] = spark.y * 0.55;
        positions[i * 3 + 2] = spark.z;
      });
      sparkGeo.attributes.position.needsUpdate = true;
    },
  };
}
