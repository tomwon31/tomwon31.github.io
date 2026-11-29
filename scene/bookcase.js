import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { woodTexture } from './textures.js';
import { BOOKS } from '../data/books.js';
import { mulberry32 } from './rng.js';

const WIDTH = 1.28;
const HEIGHT = 1.48;
const DEPTH = 0.33;
const ROWS = 4;
const DECO = [0x6e2a2a, 0x1e3a34, 0x243656, 0xc4a574, 0x3a2418, 0x7a3e2e, 0x2c4034, 0x8d6a3a, 0x4a2c3a, 0x1c1c1c, 0x5c382e, 0x314238, 0x4a4038, 0x6a5344];

const SPINE_FONT = '"WenQuanYi Micro Hei", "Noto Sans CJK SC", "PingFang SC", sans-serif';

function spineTexture(label, color) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, 128, 512);
  g.fillStyle = 'rgba(255, 236, 214, 0.16)';
  g.fillRect(10, 0, 8, 512);
  g.fillStyle = 'rgba(0, 0, 0, 0.18)';
  g.fillRect(112, 0, 16, 512);
  g.save();
  g.translate(68, 256);
  g.rotate(-Math.PI / 2);
  g.fillStyle = '#f4ecdf';
  g.font = `64px ${SPINE_FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 0, 8);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function coverTexture(book) {
  const c = document.createElement('canvas');
  c.width = 360;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = book.color;
  g.fillRect(0, 0, 360, 512);
  g.fillStyle = 'rgba(255,236,214,0.14)';
  g.fillRect(0, 0, 18, 512);
  g.fillStyle = '#f4ecdf';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `28px ${SPINE_FONT}`;
  const title = book.titleZh || book.spine;
  const lines = [];
  let line = '';
  for (const ch of title) {
    if (g.measureText(line + ch).width > 280) {
      lines.push(line);
      line = ch;
    } else line += ch;
  }
  if (line) lines.push(line);
  const start = 200 - (lines.length - 1) * 22;
  lines.forEach((text, i) => g.fillText(text, 180, start + i * 44));
  g.globalAlpha = 0.75;
  g.font = `18px ${SPINE_FONT}`;
  g.fillText(book.author, 180, start + lines.length * 44 + 28);
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function chunk(list, rows) {
  const per = Math.max(1, Math.ceil(list.length / rows));
  const out = [];
  for (let i = 0; i < rows; i += 1) out.push(list.slice(i * per, (i + 1) * per));
  return out;
}

export function buildLibrary(parent) {
  const rng = mulberry32(0x51a7);
  const rand = () => rng();
  const g = new THREE.Group();
  g.name = 'library';
  const wallX = -LAYOUT.roomX + 0.08 + 0.012;
  g.position.set(wallX, 0, LAYOUT.libraryZ);
  parent.add(g);

  const caseMap = woodTexture({ base: '#3a2618', dark: '#1e140e', planks: 3, w: 256, h: 512 });
  const caseMat = new THREE.MeshStandardMaterial({ map: caseMap, roughness: 0.7, metalness: 0.04 });
  caseMat.emissive = new THREE.Color(0xffe6bf);
  caseMat.emissiveIntensity = 0;
  caseMat.userData.base = new THREE.Color(0xffffff);
  const shelfMat = new THREE.MeshStandardMaterial({ color: 0x2a1c12, roughness: 0.66 });
  const boxes = new Map();
  const box = (w, h, d) => {
    const key = `${w}|${h}|${d}`;
    let geo = boxes.get(key);
    if (!geo) {
      geo = new THREE.BoxGeometry(w, h, d);
      boxes.set(key, geo);
    }
    return geo;
  };
  const put = (geo, mat, x, y, z) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  put(box(DEPTH, 0.05, WIDTH), caseMat, DEPTH / 2, 0.025, 0);
  put(box(0.02, HEIGHT - 0.05, WIDTH - 0.02), caseMat, 0.012, 0.05 + (HEIGHT - 0.05) / 2, 0);
  put(box(DEPTH, HEIGHT, 0.034), caseMat, DEPTH / 2, HEIGHT / 2, WIDTH / 2 - 0.017);
  put(box(DEPTH, HEIGHT, 0.034), caseMat, DEPTH / 2, HEIGHT / 2, -WIDTH / 2 + 0.017);
  put(box(DEPTH, 0.03, WIDTH), caseMat, DEPTH / 2, HEIGHT - 0.015, 0);

  const shelfY = [0.1, 0.44, 0.78, 1.12];
  shelfY.forEach((y) => put(box(DEPTH - 0.03, 0.02, WIDTH - 0.08), shelfMat, DEPTH / 2, y, 0));

  const decoMat = new Map();
  const plain = (hex) => {
    let mat = decoMat.get(hex);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.74 });
      decoMat.set(hex, mat);
    }
    return mat;
  };

  const spines = [];
  const rows = chunk(BOOKS, ROWS);
  const inner = WIDTH - 0.1;
  rows.forEach((featured, row) => {
    const seq = [];
    featured.forEach((book, index) => {
      const fillers = index === 0 ? 2 : 1;
      for (let n = 0; n < fillers; n += 1) seq.push(null);
      seq.push(book);
    });
    seq.push(null, null);
    let guard = 0;
    const weight = () => seq.reduce((sum, book) => sum + (book ? 0.06 : 0.038), 0);
    while (weight() < inner * 0.96 && guard < 24) {
      seq.splice(1 + Math.floor(rand() * Math.max(1, seq.length - 1)), 0, null);
      guard += 1;
    }
    const raw = seq.map((book) => (book ? 0.056 + rand() * 0.012 : 0.03 + rand() * 0.016));
    const sum = raw.reduce((a, b) => a + b, 0);
    const scale = (inner * 0.98) / sum;
    let cursor = -inner / 2;
    const base = shelfY[ROWS - 1 - row];
    seq.forEach((book, index) => {
      const thick = raw[index] * scale;
      const h = book ? 0.25 + rand() * 0.03 : 0.18 + rand() * 0.09;
      const bookDepth = book ? 0.2 : 0.16 + rand() * 0.04;
      const z = cursor + thick / 2;
      cursor += thick;
      const x = DEPTH - 0.018 - bookDepth / 2;
      const y = base + 0.01 + h / 2;
      if (book) {
        const spine = new THREE.MeshStandardMaterial({
          map: spineTexture(book.spine, book.color),
          roughness: 0.68,
          emissive: 0xffe6bf,
          emissiveIntensity: 0,
        });
        const cover = new THREE.MeshStandardMaterial({
          map: coverTexture(book),
          roughness: 0.72,
        });
        const edge = new THREE.MeshStandardMaterial({ color: book.color, roughness: 0.74 });
        const pages = new THREE.MeshStandardMaterial({ color: 0xe4d8c4, roughness: 0.9 });
        const mesh = new THREE.Mesh(box(bookDepth, h, thick), [spine, pages, edge, edge, cover, edge]);
        mesh.position.set(x, y, z);
        mesh.receiveShadow = true;
        mesh.userData.book = book;
        mesh.userData.restX = x;
        mesh.userData.restY = y;
        mesh.userData.slide = 0;
        mesh.userData.slideTo = 0;
        mesh.userData.present = 0;
        mesh.userData.presentTo = 0;
        mesh.userData.spineMat = spine;
        g.add(mesh);
        spines.push(mesh);
      } else {
        const color = DECO[Math.floor(rand() * DECO.length)];
        const mesh = put(box(bookDepth, h, thick), plain(color), x, y, z);
        mesh.castShadow = false;
        if (rand() > 0.82) mesh.rotation.z = (rand() - 0.5) * 0.06;
      }
    });
  });

  const pick = new THREE.Mesh(
    new THREE.BoxGeometry(DEPTH + 0.08, HEIGHT + 0.04, WIDTH + 0.06),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  pick.name = 'library-pick';
  pick.position.set(DEPTH / 2, HEIGHT / 2, 0);
  g.add(pick);

  g.updateWorldMatrix(true, true);
  const center = new THREE.Vector3();
  const front = new THREE.Vector3(DEPTH, HEIGHT * 0.52, 0);
  g.localToWorld(front);
  g.getWorldPosition(center);
  center.y = HEIGHT * 0.52;

  let hover = 0;
  let hoverTo = 0;
  const warm = new THREE.Color(0xfff3df);

  function pose(vw, vh, fovDeg) {
    const aspect = vw / Math.max(1, vh);
    const tan = Math.tan((fovDeg * Math.PI) / 360);
    const distH = (HEIGHT * 0.56) / (0.86 * tan);
    const distW = (WIDTH * 0.56) / (0.86 * tan * aspect);
    const dist = Math.max(distH, distW, 1.25);
    const target = front.clone();
    target.y = HEIGHT * 0.5;
    const pos = target.clone();
    pos.x += dist;
    return { pos, target };
  }

  return {
    pick,
    spines,
    pose,
    anchor: {
      front,
      center,
      width: WIDTH,
      height: HEIGHT,
      normal: new THREE.Vector3(1, 0, 0),
    },
    setHover(on) {
      hoverTo = on ? 1 : 0;
    },
    hoverSpine(mesh) {
      spines.forEach((spine) => {
        spine.userData.slideTo = spine === mesh && spine.userData.presentTo < 0.5 ? 1 : 0;
      });
    },
    present(id) {
      spines.forEach((spine) => {
        const on = spine.userData.book.id === id;
        spine.userData.presentTo = on ? 1 : 0;
        spine.userData.slideTo = 0;
      });
    },
    dismiss() {
      spines.forEach((spine) => {
        spine.userData.presentTo = 0;
        spine.userData.slideTo = 0;
      });
    },
    update(dt) {
      const k = 1 - Math.exp(-10 * dt);
      hover += (hoverTo - hover) * k;
      caseMat.emissiveIntensity = hover * 0.06;
      caseMat.color.set(0xffffff).lerp(warm, hover * 0.08);
      spines.forEach((spine) => {
        const data = spine.userData;
        data.slide += (data.slideTo - data.slide) * k;
        data.present += (data.presentTo - data.present) * k;
        const shown = data.present;
        const peek = data.slide * (1 - shown);
        spine.position.x = data.restX + peek * 0.09 + shown * 0.24;
        spine.position.y = data.restY + shown * 0.05;
        spine.rotation.y = shown * (Math.PI / 2);
        data.spineMat.emissiveIntensity = (peek + shown) * 0.08;
      });
    },
  };
}
