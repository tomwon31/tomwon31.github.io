import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { woodTexture } from './textures.js';

const OUTER_W = 0.98;
const OUTER_H = 1.16;
const FRAME = 0.058;
const DEPTH = 0.052;
const BOTTOM = 1.62;

function roundRect(g, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + radius, y);
  g.arcTo(x + w, y, x + w, y + h, radius);
  g.arcTo(x + w, y + h, x, y + h, radius);
  g.arcTo(x, y + h, x, y, radius);
  g.arcTo(x, y, x + w, y, radius);
  g.closePath();
}

function tulip(g, x, y, s, petal, dark) {
  g.fillStyle = '#2f5a38';
  g.beginPath();
  g.moveTo(x, y + 18 * s);
  g.quadraticCurveTo(x + 10 * s, y + 70 * s, x + 4 * s, y + 128 * s);
  g.quadraticCurveTo(x - 6 * s, y + 70 * s, x, y + 18 * s);
  g.fill();
  g.fillStyle = '#3f6b42';
  g.beginPath();
  g.ellipse(x + 22 * s, y + 78 * s, 16 * s, 7 * s, -0.5, 0, Math.PI * 2);
  g.fill();
  for (const [dx, rot, col] of [[-16, -0.4, dark], [16, 0.4, petal], [0, 0, petal]]) {
    g.save();
    g.translate(x + dx * s * 0.35, y);
    g.rotate(rot);
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(0, 0, 14 * s, 28 * s, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  g.fillStyle = dark;
  g.beginPath();
  g.ellipse(x, y + 6 * s, 8 * s, 12 * s, 0, 0, Math.PI * 2);
  g.fill();
}

function bulb(g, x, y, s, body, neck) {
  g.fillStyle = neck;
  g.beginPath();
  g.moveTo(x - 6 * s, y - 36 * s);
  g.quadraticCurveTo(x - 16 * s, y - 58 * s, x - 4 * s, y - 70 * s);
  g.quadraticCurveTo(x + 6 * s, y - 48 * s, x + 7 * s, y - 34 * s);
  g.fill();
  g.fillStyle = body;
  g.beginPath();
  g.ellipse(x, y, 26 * s, 34 * s, 0.1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,236,210,0.18)';
  g.beginPath();
  g.ellipse(x - 8 * s, y - 8 * s, 8 * s, 12 * s, -0.4, 0, Math.PI * 2);
  g.fill();
}

function blossom(g, x, y, r, petal, core) {
  g.fillStyle = petal;
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    g.beginPath();
    g.ellipse(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7, r * 0.55, r * 0.38, a, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = core;
  g.beginPath();
  g.arc(x, y, r * 0.28, 0, Math.PI * 2);
  g.fill();
}

function priceChart(g, x, y, w, h) {
  g.save();
  g.fillStyle = '#e6d3b4';
  roundRect(g, x, y, w, h, 8);
  g.fill();
  g.strokeStyle = '#c4a882';
  g.lineWidth = 8;
  roundRect(g, x + 10, y + 10, w - 20, h - 20, 4);
  g.stroke();

  const plot = { x: x + 54, y: y + 28, w: w - 78, h: h - 78 };
  g.strokeStyle = 'rgba(90,60,40,0.28)';
  g.lineWidth = 1;
  g.font = '15px "Liberation Serif", "Nimbus Roman", Times, serif';
  g.fillStyle = '#5c4636';
  g.textAlign = 'right';
  g.textBaseline = 'middle';
  for (let v = 0; v <= 60; v += 10) {
    const yy = plot.y + plot.h - (v / 60) * plot.h;
    g.beginPath();
    g.moveTo(plot.x, yy);
    g.lineTo(plot.x + plot.w, yy);
    g.stroke();
    g.fillText(String(v), plot.x - 6, yy);
  }
  g.textAlign = 'center';
  g.textBaseline = 'top';
  const years = [1634, 1635, 1636, 1637];
  years.forEach((year, i) => {
    const xx = plot.x + (i / 3) * plot.w;
    g.beginPath();
    g.moveTo(xx, plot.y);
    g.lineTo(xx, plot.y + plot.h);
    g.stroke();
    g.fillText(String(year), xx, plot.y + plot.h + 8);
  });

  const samples = [
    [0.0, 2], [0.35, 2.4], [0.8, 3], [1.15, 4], [1.55, 5.5],
    [1.9, 7], [2.15, 11], [2.32, 7.5], [2.55, 16], [2.78, 54],
    [2.92, 28], [3.05, 6], [3.2, 2.2],
  ];
  const pt = ([t, price]) => [
    plot.x + (t / 3.2) * plot.w,
    plot.y + plot.h - (price / 60) * plot.h,
  ];
  g.beginPath();
  samples.forEach((sample, i) => {
    const [px, py] = pt(sample);
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  });
  g.lineTo(pt(samples[samples.length - 1])[0], plot.y + plot.h);
  g.lineTo(pt(samples[0])[0], plot.y + plot.h);
  g.closePath();
  g.fillStyle = 'rgba(126, 92, 112, 0.38)';
  g.fill();
  g.beginPath();
  samples.forEach((sample, i) => {
    const [px, py] = pt(sample);
    if (i === 0) g.moveTo(px, py);
    else g.lineTo(px, py);
  });
  g.strokeStyle = '#6a3a48';
  g.lineWidth = 2.5;
  g.stroke();

  g.fillStyle = '#f4efe4';
  g.strokeStyle = '#8a7058';
  g.lineWidth = 1.5;
  roundRect(g, plot.x + 18, plot.y + 16, 168, 78, 40);
  g.fill();
  g.stroke();
  g.fillStyle = '#4a3428';
  g.textAlign = 'center';
  g.font = '18px "Liberation Serif", Times, serif';
  g.fillText('CHART', plot.x + 102, plot.y + 28);
  g.font = 'italic 13px "Liberation Serif", Times, serif';
  g.fillText('Tulipa gesneriana L.', plot.x + 102, plot.y + 50);
  g.font = '13px "Liberation Serif", Times, serif';
  g.fillText('Index of prices', plot.x + 102, plot.y + 70);

  tulip(g, plot.x + plot.w * 0.62, plot.y + 36, 0.42, '#7a4e86', '#4a3058');
  g.restore();
  blossom(g, x + 28, y + 22, 11, '#e7a0b0', '#f4efe4');
  blossom(g, x + w * 0.42, y + 16, 9, '#f4efe4', '#e7a0b0');
  blossom(g, x + w * 0.62, y + 18, 10, '#d9899a', '#f7f1e4');
  blossom(g, x + w - 36, y + 20, 12, '#f4efe4', '#d9899a');
  blossom(g, x + 26, y + h - 24, 13, '#e7a0b0', '#f4efe4');
  blossom(g, x + w - 30, y + h - 22, 12, '#d9899a', '#c45a48');
}

export function tulipTexture() {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 960;
  const g = c.getContext('2d');
  g.fillStyle = '#3e6b54';
  g.fillRect(0, 0, 768, 960);
  g.fillStyle = 'rgba(20, 40, 28, 0.18)';
  g.fillRect(0, 0, 768, 18);
  g.fillRect(0, 942, 768, 18);
  g.fillRect(0, 0, 18, 960);
  g.fillRect(750, 0, 18, 960);

  g.fillStyle = '#e6d3a4';
  roundRect(g, 214, 28, 340, 64, 4);
  g.fill();
  g.strokeStyle = '#8a7040';
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = '#3a2c18';
  g.font = 'italic 36px "Liberation Serif", "Nimbus Roman", Times, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('Tulip mania', 384, 62);

  const panel = (x, y, w, h) => {
    g.fillStyle = '#32604c';
    g.fillRect(x, y, w, h);
    g.strokeStyle = '#d4b36a';
    g.lineWidth = 3;
    g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
  };
  panel(48, 118, 320, 250);
  panel(400, 118, 320, 250);
  tulip(g, 150, 168, 1, '#6d4a82', '#3e2a52');
  tulip(g, 268, 176, 0.92, '#7e5690', '#4a305c');
  bulb(g, 490, 292, 1, '#d2b06a', '#8a7044');
  bulb(g, 610, 300, 1.05, '#a56b3a', '#6a4428');

  priceChart(g, 36, 392, 696, 530);

  g.globalAlpha = 0.05;
  g.fillStyle = '#1a120c';
  for (let i = 0; i < 180; i += 1) g.fillRect(Math.random() * 768, Math.random() * 960, 2, 1);
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildPainting(parent) {
  const g = new THREE.Group();
  g.name = 'tulip-painting';
  const wallX = -LAYOUT.roomX + 0.08 + 0.008;
  const cy = BOTTOM + OUTER_H / 2;
  g.position.set(wallX, cy, LAYOUT.libraryZ);
  g.rotation.y = Math.PI / 2;
  parent.add(g);

  const wood = new THREE.MeshStandardMaterial({
    map: woodTexture({ base: '#4a301c', dark: '#24160e', planks: 2, w: 256, h: 256 }),
    roughness: 0.62,
    metalness: 0.04,
  });
  const gold = new THREE.MeshStandardMaterial({
    color: 0xc6a15a,
    roughness: 0.38,
    metalness: 0.72,
  });
  const art = new THREE.MeshStandardMaterial({
    map: tulipTexture(),
    roughness: 0.86,
    metalness: 0,
    emissive: 0x2a2016,
    emissiveIntensity: 0.22,
  });

  const bar = (w, h, d, mat, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    g.add(mesh);
    return mesh;
  };

  const z = DEPTH / 2;
  bar(OUTER_W, FRAME, DEPTH, wood, 0, OUTER_H / 2 - FRAME / 2, z);
  bar(OUTER_W, FRAME, DEPTH, wood, 0, -OUTER_H / 2 + FRAME / 2, z);
  bar(FRAME, OUTER_H - FRAME * 2, DEPTH, wood, -OUTER_W / 2 + FRAME / 2, 0, z);
  bar(FRAME, OUTER_H - FRAME * 2, DEPTH, wood, OUTER_W / 2 - FRAME / 2, 0, z);

  const innerW = OUTER_W - FRAME * 2;
  const innerH = OUTER_H - FRAME * 2;
  const goldT = 0.016;
  const gz = DEPTH - 0.008;
  bar(innerW, goldT, 0.012, gold, 0, innerH / 2 - goldT / 2, gz);
  bar(innerW, goldT, 0.012, gold, 0, -innerH / 2 + goldT / 2, gz);
  bar(goldT, innerH, 0.012, gold, -innerW / 2 + goldT / 2, 0, gz);
  bar(goldT, innerH, 0.012, gold, innerW / 2 - goldT / 2, 0, gz);

  const plane = new THREE.Mesh(new THREE.PlaneGeometry(innerW - 0.02, innerH - 0.02), art);
  plane.position.z = DEPTH - 0.004;
  plane.receiveShadow = true;
  g.add(plane);

  g.updateWorldMatrix(true, true);
  const center = new THREE.Vector3();
  g.getWorldPosition(center);
  return {
    group: g,
    anchor: { center, normal: new THREE.Vector3(1, 0, 0) },
  };
}
