// Procedural low-poly food and customers.
//
// Every model is built from a few primitives, coloured per vertex and merged
// into ONE BufferGeometry, so each item on the board is a single draw call
// that shares one material. No textures, no downloads.

import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const PI = Math.PI;

// ---------------------------------------------------------------------------
// Builder with a transform stack

class Builder {
  constructor() {
    this.parts = [];
    this.stack = [new THREE.Matrix4()];
  }
  get top() { return this.stack[this.stack.length - 1]; }
  push(pos = [0, 0, 0], rotY = 0, scale = 1) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY),
      new THREE.Vector3(scale, scale, scale));
    this.stack.push(this.top.clone().multiply(m));
    return this;
  }
  pop() { this.stack.pop(); return this; }
  add(geo, color, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const name of Object.keys(g.attributes)) {
      if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    }
    const s = Array.isArray(scl) ? scl : [scl, scl, scl];
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
      new THREE.Vector3(...s));
    g.applyMatrix4(this.top.clone().multiply(m));
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    this.parts.push(g);
    return this;
  }
  build() {
    const g = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    // Soft vertical gradient like the reference art: darker at the bottom.
    g.computeBoundingBox();
    const bb = g.boundingBox;
    const pos = g.attributes.position, col = g.attributes.color;
    const hgt = Math.max(1e-4, bb.max.y - bb.min.y);
    for (let i = 0; i < pos.count; i++) {
      const t = (pos.getY(i) - bb.min.y) / hgt;
      const f = 0.82 + 0.22 * Math.min(1, t * 1.4);
      col.setXYZ(i, col.getX(i) * f, col.getY(i) * f, col.getZ(i) * f);
    }
    // Weld shared vertices: far fewer vertices to shade per draw.
    const w = mergeVertices(g, 1e-4);
    g.dispose();
    return w;
  }
}

// Shared primitive geometries (cloned on use).
const cache = new Map();
function memo(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}
const SPH = (seg = 16) => memo('s' + seg, () => new THREE.SphereGeometry(0.5, seg, Math.round(seg * 0.75)));
const DOME = () => memo('dome', () => new THREE.SphereGeometry(0.5, 18, 8, 0, PI * 2, 0, PI / 2));
const CYL = (rt, rb, h, seg = 20) => memo(`c${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg));
const CONE = (r, h, seg = 12) => memo(`k${r},${h},${seg}`, () => new THREE.ConeGeometry(r, h, seg));
const RBOX = (w, h, d, r) => memo(`b${w},${h},${d},${r}`, () => new RoundedBoxGeometry(w, h, d, 2, r));
const CAP = (r, l) => memo(`p${r},${l}`, () => new THREE.CapsuleGeometry(r, l, 4, 10));
const TOR = (r, t, arc = PI * 2, seg = 18) => memo(`t${r},${t},${arc},${seg}`, () => new THREE.TorusGeometry(r, t, 8, seg, arc));
const WEDGE = (r, a0, a) => memo(`w${r},${a0},${a}`, () => new THREE.CircleGeometry(r, 4, a0, a));

// Palette
const C = {
  white: '#ffffff', cream: '#fff4e0', plate: '#f4f8ff', plateRim: '#cfe6ff',
  pink: '#ff5c9d', pinkL: '#ffc2dc', red: '#ff3b3b', cherry: '#e8122d',
  choco: '#6e3518', chocoL: '#9a4f25', wood: '#e0a465', woodD: '#b97738',
  yellow: '#ffd84a', orange: '#ff8a1f', green: '#4ccf3f', greenD: '#2c9a2b', leaf: '#86e05a',
  brown: '#8b5a2b', soil: '#5e3818', terracotta: '#ef7a4d',
  fishBlue: '#3aa0ff', fishBlueD: '#1c74d9', belly: '#e2f4ff', golden: '#f2a433', goldenD: '#d97b1f',
  salmon: '#ff8a5c', nori: '#1d3b2c', rice: '#fffdf6',
  meat: '#de5b3a', meatD: '#8a3b1f', grill: '#4a1d0e', bone: '#fff3dc', bun: '#f7a53a',
  lemon: '#ffe23d', black: '#1b1b22', glass: '#c3ecff', sauce: '#ff6f61',
};

// Deterministic jitter for sprinkles etc.
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 10000) / 10000; };
}

// ---------------------------------------------------------------------------
// Reusable sub-models

function plate(b, sx = 1, sz = 1, y = 0) {
  b.add(CYL(0.5, 0.42, 0.08, 32), C.plate, [0, y + 0.04, 0], [0, 0, 0], [sx * 2, 1, sz * 2]);
  b.add(TOR(0.47, 0.025, PI * 2, 32), C.plateRim, [0, y + 0.085, 0], [PI / 2, 0, 0], [sx * 2, sz * 2, 1]);
}

function woodBoard(b, w, d) {
  b.add(RBOX(w, 0.12, d, 0.05), C.wood, [0, 0.06, 0]);
  b.add(RBOX(w * 0.94, 0.02, d * 0.9, 0.01), '#eab47a', [0, 0.125, 0]);
}

function fishBody(b, body, bodyD, bellyC) {
  b.add(SPH(18), body, [0, 0.32, 0], [0, 0, 0], [1.5, 0.62, 0.6]);
  b.add(SPH(14), bellyC, [0.05, 0.25, 0], [0, 0, 0], [1.25, 0.4, 0.52]);
  b.add(CONE(0.3, 0.42, 4), bodyD, [-0.86, 0.33, 0], [0, 0, -PI / 2], [1, 1, 0.3]);
  b.add(CONE(0.16, 0.3, 4), bodyD, [-0.05, 0.66, 0], [0, 0, -0.4], [1, 1, 0.25]);
  b.add(SPH(10), C.white, [0.48, 0.4, 0.2], [0, 0, 0], 0.17);
  b.add(SPH(8), C.black, [0.52, 0.41, 0.26], [0, 0, 0], 0.09);
}

function maki(b, x, z, fill = C.salmon) {
  b.add(CYL(0.2, 0.2, 0.26, 16), C.nori, [x, 0.26, z]);
  b.add(CYL(0.165, 0.165, 0.02, 16), C.rice, [x, 0.395, z]);
  b.add(CYL(0.07, 0.07, 0.025, 10), fill, [x, 0.405, z]);
}

function nigiri(b, x, z, rotY = 0) {
  b.push([x, 0, z], rotY);
  b.add(RBOX(0.3, 0.16, 0.46, 0.07), C.rice, [0, 0.21, 0]);
  b.add(RBOX(0.34, 0.08, 0.52, 0.04), C.salmon, [0, 0.31, 0]);
  for (let i = -1; i <= 1; i++) b.add(RBOX(0.35, 0.02, 0.03, 0.01), '#ffd2bf', [0, 0.355, i * 0.13]);
  b.pop();
}

function shrimp(b, x, y, z, rotY = 0, s = 1) {
  b.push([x, y, z], rotY, s);
  b.add(TOR(0.28, 0.13, PI * 1.25, 14), '#ff8a65', [0, 0.14, 0], [-PI / 2, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const a = 0.25 + i * 0.25 * PI;
    b.add(TOR(0.13, 0.018, PI, 8), '#ffd0bd', [0.28 * Math.cos(a), 0.2, -0.28 * Math.sin(a)], [0, a + PI / 2, 0]);
  }
  b.add(CONE(0.15, 0.24, 4), '#ff6a3d', [-0.27, 0.14, 0.27], [PI / 2, 0, PI * 0.25], [1, 1, 0.35]);
  b.add(SPH(8), C.black, [0.3, 0.24, 0.07], [0, 0, 0], 0.07);
  b.pop();
}

function meatSteak(b, x, z, rotY = 0) {
  b.push([x, 0, z], rotY);
  b.add(SPH(16), C.meatD, [0, 0.17, 0], [0, 0, 0], [0.8, 0.22, 1.1]);
  b.add(SPH(12), '#f0d7b0', [0.28, 0.18, -0.32], [0, 0, 0], [0.22, 0.18, 0.3]);
  for (let i = -1; i <= 1; i++) b.add(RBOX(0.5, 0.02, 0.05, 0.01), C.grill, [0, 0.28, i * 0.22], [0, 0.5, 0]);
  b.pop();
}

function broccoli(b, x, z, s = 1) {
  b.push([x, 0, z], 0, s);
  b.add(CYL(0.05, 0.07, 0.2, 8), '#9be36b', [0, 0.18, 0]);
  b.add(SPH(10), C.greenD, [0, 0.32, 0], [0, 0, 0], 0.22);
  b.add(SPH(10), C.green, [0.09, 0.3, 0.06], [0, 0, 0], 0.17);
  b.add(SPH(10), C.green, [-0.09, 0.29, 0.05], [0, 0, 0], 0.16);
  b.pop();
}

function bowlSalad(b, x, z, sx = 1) {
  b.push([x, 0, z]);
  b.add(CYL(0.7, 0.42, 0.42, 26), '#7b4a2a', [0, 0.21, 0], [0, 0, 0], [sx, 1, 1]);
  b.add(SPH(16), C.leaf, [0, 0.42, 0], [0, 0, 0], [1.3 * sx, 0.38, 1.3]);
  b.add(SPH(12), C.greenD, [-0.25 * sx, 0.5, -0.1], [0, 0, 0], [0.4, 0.2, 0.35]);
  b.add(SPH(12), C.green, [0.3 * sx, 0.5, 0.12], [0, 0, 0], [0.45, 0.2, 0.35]);
  b.add(SPH(10), C.red, [0.12 * sx, 0.56, -0.15], [0, 0, 0], 0.2);
  b.add(SPH(10), C.red, [-0.3 * sx, 0.55, 0.18], [0, 0, 0], 0.18);
  b.add(CYL(0.1, 0.1, 0.03, 12), '#c8f59a', [0.45 * sx, 0.56, -0.12], [0.3, 0, 0.2]);
  b.add(CYL(0.1, 0.1, 0.03, 12), '#c8f59a', [-0.05, 0.58, 0.22], [-0.2, 0, 0.1]);
  b.add(SPH(8), C.yellow, [-0.1 * sx, 0.57, 0], [0, 0, 0], [0.18, 0.08, 0.18]);
  b.pop();
}

function lemonSlice(b, x, y, z) {
  b.add(CYL(0.14, 0.14, 0.04, 14), C.lemon, [x, y, z]);
  b.add(CYL(0.11, 0.11, 0.045, 14), '#fff6b0', [x, y + 0.002, z]);
}

function drumstick(b, x, z, rotY = 0, s = 1) {
  b.push([x, 0, z], rotY, s);
  b.add(SPH(16), C.goldenD, [0, 0.27, -0.2], [0, 0, 0], [0.62, 0.52, 0.85]);
  b.add(SPH(12), C.golden, [0.04, 0.36, -0.25], [0, 0, 0], [0.42, 0.3, 0.55]);
  b.add(CYL(0.065, 0.065, 0.45, 10), C.bone, [0, 0.22, 0.38], [PI / 2, 0, 0]);
  b.add(SPH(10), C.bone, [0.06, 0.22, 0.62], [0, 0, 0], 0.17);
  b.add(SPH(10), C.bone, [-0.06, 0.22, 0.62], [0, 0, 0], 0.17);
  b.pop();
}

function pizza(b, veggie) {
  b.add(CYL(1, 1, 0.14, 36), '#f7b13c', [0, 0.07, 0]);
  b.add(TOR(0.93, 0.1, PI * 2, 36), '#e8952a', [0, 0.15, 0], [PI / 2, 0, 0]);
  b.add(CYL(0.86, 0.86, 0.04, 36), '#e8412c', [0, 0.16, 0]);
  b.add(CYL(0.8, 0.8, 0.03, 36), C.yellow, [0, 0.19, 0]);
  const r = rng(9);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * PI * 2 + 0.3, d = 0.5;
    if (veggie || i % 2) b.add(CYL(0.14, 0.14, 0.04, 14), C.red, [Math.cos(a) * d, 0.22, Math.sin(a) * d]);
  }
  for (let i = 0; i < 5; i++) {
    const a = r() * PI * 2, d = 0.15 + r() * 0.6;
    b.add(TOR(0.08, 0.025, PI * 2, 10), veggie ? C.greenD : C.black, [Math.cos(a) * d, 0.23, Math.sin(a) * d], [PI / 2, 0, 0]);
  }
  if (veggie) {
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * PI * 2 + 1.0, d = 0.28;
      b.add(DOME(), '#e9d6c2', [Math.cos(a) * d, 0.21, Math.sin(a) * d], [0, 0, 0], [0.22, 0.2, 0.22]);
    }
  } else {
    for (let i = 0; i < 4; i++) {
      const a = i / 4 * PI * 2 + 0.2;
      shrimp(b, Math.cos(a) * 0.45, 0.17, Math.sin(a) * 0.45, a, 0.5);
    }
  }
  b.add(SPH(10), veggie ? C.black : C.leaf, [0, 0.23, 0], [0, 0, 0], [0.12, 0.06, 0.12]);
}

// ---------------------------------------------------------------------------
// Item builders, same order as KINDS

const BUILDERS = [
  // 0 sugar
  (b) => {
    b.add(RBOX(0.55, 0.55, 0.55, 0.1), C.white, [-0.17, 0.28, 0.08], [0, 0.3, 0]);
    b.add(RBOX(0.48, 0.48, 0.48, 0.09), '#fff0fa', [0.27, 0.24, -0.14], [0, -0.4, 0]);
    b.add(RBOX(0.4, 0.4, 0.4, 0.08), '#ffe2f1', [0.03, 0.73, -0.02], [0.15, 0.8, 0.1]);
  },
  // 1 candy
  (b) => {
    b.add(SPH(18), C.pink, [0, 0.36, 0], [0, 0, 0], [1.0, 0.68, 0.68]);
    b.add(SPH(14), C.white, [-0.2, 0.36, 0], [0, 0, 0], [0.12, 0.7, 0.7]);
    b.add(SPH(14), C.white, [0.2, 0.36, 0], [0, 0, 0], [0.12, 0.7, 0.7]);
    b.add(CONE(0.26, 0.4, 8), C.pinkL, [-0.66, 0.36, 0], [0, 0, -PI / 2]);
    b.add(CONE(0.26, 0.4, 8), C.pinkL, [0.66, 0.36, 0], [0, 0, PI / 2]);
  },
  // 2 lollipop (1x2, lying)
  (b) => {
    b.add(CYL(0.05, 0.05, 1.0, 8), C.white, [0, 0.1, 0.5], [PI / 2, 0, 0]);
    b.add(CYL(0.5, 0.5, 0.18, 32), C.red, [0, 0.16, -0.35]);
    for (let i = 0; i < 8; i += 2) {
      b.add(WEDGE(0.47, i * PI / 4 + 0.2, PI / 4), C.white, [0, 0.252, -0.35], [-PI / 2, 0, 0]);
    }
    b.add(CYL(0.12, 0.12, 0.2, 16), C.white, [0, 0.165, -0.35]);
  },
  // 3 popsicle (1x2, lying)
  (b) => {
    b.add(RBOX(0.2, 0.07, 0.6, 0.03), '#f2c27b', [0, 0.05, 0.55]);
    b.add(RBOX(0.62, 0.32, 1.0, 0.15), C.choco, [0, 0.18, -0.15]);
    b.add(RBOX(0.56, 0.06, 0.4, 0.03), C.pink, [0, 0.34, -0.42]);
    const r = rng(3);
    const cols = [C.yellow, C.white, '#5bd1ff', C.green, C.pinkL];
    for (let i = 0; i < 9; i++) {
      b.add(RBOX(0.1, 0.03, 0.035, 0.01), cols[i % cols.length],
        [(r() - 0.5) * 0.45, 0.345, -0.6 + r() * 0.8], [0, r() * PI, 0]);
    }
  },
  // 4 cake (2x2)
  (b) => {
    b.add(CYL(0.95, 0.95, 0.38, 32), C.pink, [0, 0.19, 0]);
    b.add(CYL(0.97, 0.97, 0.09, 32), C.cream, [0, 0.42, 0]);
    b.add(CYL(0.92, 0.92, 0.3, 32), '#ff7fb3', [0, 0.61, 0]);
    b.add(CYL(0.94, 0.94, 0.06, 32), C.pinkL, [0, 0.79, 0]);
    for (let i = 0; i < 7; i++) {
      const a = i / 7 * PI * 2;
      b.add(SPH(10), C.cherry, [Math.cos(a) * 0.7, 0.9, Math.sin(a) * 0.7], [0, 0, 0], 0.2);
    }
    for (let i = 0; i < 3; i++) {
      const a = i / 3 * PI * 2 + 0.5;
      const x = Math.cos(a) * 0.3, z = Math.sin(a) * 0.3;
      b.add(CYL(0.045, 0.045, 0.36, 8), i % 2 ? '#7fd6ff' : C.white, [x, 1.0, z]);
      b.add(CONE(0.06, 0.15, 8), '#ffb000', [x, 1.25, z]);
    }
  },
  // 5 sprout
  (b) => {
    b.add(CYL(0.34, 0.26, 0.4, 16), C.terracotta, [0, 0.2, 0]);
    b.add(CYL(0.37, 0.37, 0.08, 16), '#ff8f62', [0, 0.4, 0]);
    b.add(CYL(0.31, 0.31, 0.04, 16), C.soil, [0, 0.43, 0]);
    b.add(CYL(0.03, 0.035, 0.32, 6), C.greenD, [0, 0.58, 0]);
    b.add(SPH(12), C.green, [-0.15, 0.74, 0], [0, 0, 0.5], [0.34, 0.09, 0.2]);
    b.add(SPH(12), C.leaf, [0.15, 0.78, 0], [0, 0, -0.5], [0.34, 0.09, 0.2]);
  },
  // 6 carrot
  (b) => {
    b.add(CONE(0.24, 0.95, 14), C.orange, [-0.05, 0.25, 0], [0, 0.3, PI / 2]);
    for (let i = -1; i <= 1; i++) {
      b.add(CONE(0.07, 0.42, 6), C.green, [0.56, 0.3 + i * 0.02, i * 0.12], [i * 0.35, 0.3, -PI / 2 + 0.3]);
    }
    for (let i = 0; i < 3; i++) b.add(TOR(0.2 - i * 0.05, 0.012, PI, 10), '#e0700f', [-0.05 - i * 0.18 + 0.15, 0.25, 0], [0, PI / 2 + 0.3, 0]);
  },
  // 7 tomato
  (b) => {
    b.add(SPH(18), C.red, [0, 0.36, 0], [0, 0, 0], [0.8, 0.68, 0.8]);
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * PI * 2;
      b.add(SPH(8), C.greenD, [Math.cos(a) * 0.1, 0.69, Math.sin(a) * 0.1], [0, -a, 0], [0.26, 0.05, 0.08]);
    }
    b.add(CYL(0.03, 0.03, 0.14, 6), C.greenD, [0, 0.76, 0]);
    b.add(SPH(10), '#ff8b80', [-0.17, 0.5, 0.2], [0, 0, 0], [0.16, 0.12, 0.1]);
  },
  // 8 salad (2x1)
  (b) => { bowlSalad(b, 0, 0, 1.6); },
  // 9 veggie pizza (2x2)
  (b) => { pizza(b, true); },
  // 10 shrimp
  (b) => { shrimp(b, 0, 0, 0, 0, 1.2); },
  // 11 fish (2x1, raw)
  (b) => { fishBody(b, C.fishBlue, C.fishBlueD, C.belly); },
  // 12 grilled fish (2x1)
  (b) => {
    plate(b, 1.05, 0.55);
    b.push([0.0, 0.06, 0], 0, 0.95);
    fishBody(b, C.golden, C.goldenD, '#ffd38a');
    for (let i = 0; i < 3; i++) b.add(RBOX(0.05, 0.03, 0.32, 0.01), C.grill, [-0.35 + i * 0.3, 0.6, 0.02], [0, 0.5, 0]);
    b.pop();
    lemonSlice(b, 0.82, 0.12, 0.28);
    b.add(SPH(8), C.green, [-0.75, 0.14, 0.3], [0, 0, 0], [0.18, 0.1, 0.14]);
  },
  // 13 sushi (2x1)
  (b) => {
    woodBoard(b, 1.9, 0.8);
    b.push([0, 0.06, 0]);
    maki(b, -0.68, 0); maki(b, -0.22, 0, '#7fd66b'); maki(b, 0.22, 0);
    nigiri(b, 0.68, 0, 0.1);
    b.pop();
  },
  // 14 sushi platter (2x2)
  (b) => {
    woodBoard(b, 1.9, 1.9);
    b.push([0, 0.06, 0]);
    const fills = [C.salmon, '#7fd66b', C.yellow];
    for (let i = 0; i < 3; i++) { maki(b, -0.55 + i * 0.42, -0.5, fills[i]); maki(b, -0.55 + i * 0.42, -0.05, fills[(i + 1) % 3]); }
    nigiri(b, -0.5, 0.52, PI / 2); nigiri(b, 0.05, 0.52, PI / 2);
    b.add(SPH(10), '#9be36b', [0.66, 0.2, -0.45], [0, 0, 0], [0.22, 0.14, 0.22]);
    b.add(CYL(0.2, 0.16, 0.1, 16), C.white, [0.62, 0.18, 0.5]);
    b.add(CYL(0.16, 0.16, 0.02, 16), '#3a1d10', [0.62, 0.235, 0.5]);
    b.add(CYL(0.025, 0.025, 1.4, 6), '#c0392b', [0.84, 0.22, 0.0], [PI / 2, 0, 0.05]);
    b.add(CYL(0.025, 0.025, 1.4, 6), '#c0392b', [0.92, 0.22, 0.02], [PI / 2, 0, -0.05]);
    b.pop();
  },
  // 15 sausage
  (b) => {
    b.add(CAP(0.17, 0.55), C.meat, [0, 0.19, -0.19], [0, 0.15, PI / 2]);
    b.add(CAP(0.17, 0.55), '#e46a45', [0.02, 0.19, 0.19], [0, -0.1, PI / 2]);
    for (let i = -1; i <= 1; i++) {
      b.add(RBOX(0.04, 0.03, 0.24, 0.01), C.grill, [i * 0.2, 0.355, -0.19], [0, 0.35, 0]);
      b.add(RBOX(0.04, 0.03, 0.24, 0.01), C.grill, [i * 0.2 + 0.02, 0.355, 0.19], [0, 0.35, 0]);
    }
  },
  // 16 drumstick (1x2)
  (b) => { drumstick(b, 0, 0, 0, 1.15); },
  // 17 steak (1x2)
  (b) => {
    plate(b, 0.5, 0.95);
    b.push([0, 0.06, -0.12]);
    meatSteak(b, 0, 0);
    b.pop();
    broccoli(b, -0.12, 0.62, 0.9);
    b.add(CYL(0.1, 0.1, 0.04, 12), C.orange, [0.18, 0.12, 0.55]);
    b.add(CYL(0.1, 0.1, 0.04, 12), C.orange, [0.25, 0.14, 0.72], [0.2, 0, 0]);
  },
  // 18 burger meal (1x2)
  (b) => {
    b.push([0, 0, -0.32]);
    b.add(CYL(0.38, 0.34, 0.12, 22), C.bun, [0, 0.07, 0]);
    b.add(CYL(0.41, 0.41, 0.13, 22), '#6b3418', [0, 0.19, 0]);
    b.add(RBOX(0.62, 0.03, 0.62, 0.01), C.yellow, [0, 0.27, 0], [0, 0.78, 0]);
    b.add(CYL(0.43, 0.43, 0.04, 22), C.green, [0, 0.3, 0]);
    b.add(CYL(0.36, 0.36, 0.05, 22), C.red, [0, 0.34, 0]);
    b.add(DOME(), '#f5a83c', [0, 0.36, 0], [0, 0, 0], [0.82, 0.55, 0.82]);
    const r = rng(18);
    for (let i = 0; i < 6; i++) {
      const a = r() * PI * 2, d = 0.08 + r() * 0.2;
      b.add(SPH(6), C.cream, [Math.cos(a) * d, 0.62 - d * 0.4, Math.sin(a) * d], [0, a, 0], [0.06, 0.03, 0.03]);
    }
    b.pop();
    b.push([0, 0, 0.45]);
    b.add(RBOX(0.42, 0.36, 0.26, 0.04), C.red, [0, 0.18, 0]);
    b.add(RBOX(0.44, 0.06, 0.27, 0.02), C.white, [0, 0.2, 0]);
    for (let i = 0; i < 7; i++) {
      b.add(RBOX(0.06, 0.34, 0.06, 0.015), C.yellow, [-0.15 + i * 0.05, 0.42 + (i % 2) * 0.04, (i % 3 - 1) * 0.05], [(i % 3 - 1) * 0.15, 0, (i - 3) * 0.06]);
    }
    b.pop();
  },
  // 19 roast chicken (2x2)
  (b) => {
    plate(b, 0.98, 0.98);
    b.add(SPH(20), C.goldenD, [0, 0.42, 0], [0, 0, 0], [1.05, 0.7, 0.9]);
    b.add(SPH(16), C.golden, [0, 0.52, -0.05], [0, 0, 0], [0.8, 0.45, 0.65]);
    drumstick(b, -0.42, 0.25, 0.5, 0.6);
    drumstick(b, 0.42, 0.25, -0.5, 0.6);
    lemonSlice(b, -0.62, 0.12, -0.5); lemonSlice(b, 0.62, 0.12, -0.5);
    for (let i = 0; i < 5; i++) b.add(SPH(8), C.black, [-0.65 + i * 0.32, 0.14, 0.72], [0, 0, 0], 0.12);
    b.add(SPH(10), C.green, [0, 0.86, -0.05], [0, 0, 0], [0.2, 0.1, 0.2]);
  },
  // 20 seafood plate (2x2)
  (b) => {
    plate(b, 0.98, 0.98);
    b.push([-0.1, 0.06, -0.3], 0.2, 0.75);
    fishBody(b, C.golden, C.goldenD, '#ffd38a');
    b.pop();
    shrimp(b, 0.45, 0.06, 0.38, 0.8, 0.8);
    shrimp(b, -0.05, 0.06, 0.48, 0.2, 0.75);
    b.add(SPH(12), C.leaf, [-0.6, 0.14, 0.35], [0, 0, 0], [0.4, 0.12, 0.35]);
    lemonSlice(b, 0.65, 0.13, -0.35);
  },
  // 21 steak & salad (2x2)
  (b) => {
    woodBoard(b, 1.9, 1.9);
    b.push([0, 0.06, 0]);
    meatSteak(b, -0.4, 0.05, 0.3);
    bowlSalad(b, 0.5, -0.4, 1.0);
    b.pop();
    for (let i = 0; i < 3; i++) b.add(SPH(10), C.red, [0.25 + i * 0.25, 0.26, 0.55], [0, 0, 0], 0.22);
    broccoli(b, -0.5, -0.6, 0.9);
  },
  // 22 shrimp cocktail
  (b) => {
    b.add(CYL(0.26, 0.28, 0.05, 18), C.glass, [0, 0.03, 0]);
    b.add(CYL(0.05, 0.06, 0.25, 8), C.glass, [0, 0.17, 0]);
    b.add(CYL(0.42, 0.14, 0.38, 20), C.glass, [0, 0.47, 0]);
    b.add(CYL(0.39, 0.39, 0.05, 20), C.sauce, [0, 0.64, 0]);
    b.add(SPH(10), C.leaf, [-0.15, 0.68, -0.1], [0, 0, 0], [0.35, 0.1, 0.3]);
    shrimp(b, 0.28, 0.5, 0.1, -0.4, 0.6);
    shrimp(b, -0.25, 0.5, 0.18, 2.2, 0.6);
    lemonSlice(b, 0.0, 0.7, 0.2);
  },
  // 23 hot dog (2x1)
  (b) => {
    b.add(CAP(0.22, 1.0), C.bun, [0, 0.2, -0.13], [0, 0, PI / 2], [1, 1, 0.85]);
    b.add(CAP(0.22, 1.0), '#f7b350', [0, 0.2, 0.13], [0, 0, PI / 2], [1, 1, 0.85]);
    b.add(CAP(0.14, 1.2), C.meat, [0, 0.36, 0], [0, 0, PI / 2]);
    for (let i = 0; i < 7; i++) b.add(RBOX(0.16, 0.03, 0.05, 0.01), C.yellow, [-0.48 + i * 0.16, 0.5, 0], [0, i % 2 ? 0.6 : -0.6, 0]);
    b.add(CYL(0.1, 0.1, 0.03, 12), C.red, [-0.25, 0.46, 0.1]);
    b.add(CYL(0.1, 0.1, 0.03, 12), C.red, [0.25, 0.46, 0.1]);
  },
  // 24 carrot cake
  (b) => {
    b.add(CYL(0.42, 0.42, 0.24, 24), '#d9893a', [0, 0.12, 0]);
    b.add(CYL(0.43, 0.43, 0.06, 24), C.cream, [0, 0.27, 0]);
    b.add(CYL(0.42, 0.42, 0.2, 24), '#d9893a', [0, 0.4, 0]);
    b.add(CYL(0.44, 0.44, 0.08, 24), C.white, [0, 0.53, 0]);
    b.add(CONE(0.07, 0.26, 8), C.orange, [0, 0.62, 0], [0, 0, PI / 2 + 0.3]);
    b.add(CONE(0.03, 0.12, 5), C.green, [0.16, 0.66, 0], [0, 0, -0.9]);
    for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2; b.add(SPH(6), C.orange, [Math.cos(a) * 0.32, 0.58, Math.sin(a) * 0.32], [0, 0, 0], 0.08); }
  },
  // 25 veggie soup
  (b) => {
    b.add(CYL(0.46, 0.3, 0.38, 24), '#ffffff', [0, 0.19, 0]);
    b.add(TOR(0.45, 0.04, PI * 2, 24), '#7fd6ff', [0, 0.38, 0], [PI / 2, 0, 0]);
    b.add(CYL(0.42, 0.42, 0.03, 24), '#ff7b2e', [0, 0.36, 0]);
    for (let i = 0; i < 5; i++) { const a = i / 5 * PI * 2 + 0.4; b.add(CYL(0.07, 0.07, 0.03, 10), C.orange, [Math.cos(a) * 0.24, 0.385, Math.sin(a) * 0.24]); }
    for (let i = 0; i < 4; i++) { const a = i / 4 * PI * 2; b.add(SPH(6), C.green, [Math.cos(a) * 0.12, 0.385, Math.sin(a) * 0.12], [0, 0, 0], [0.08, 0.03, 0.08]); }
    b.add(RBOX(0.08, 0.03, 0.6, 0.015), '#c9d3e6', [0.25, 0.46, 0.1], [0.5, 0.6, 0]);
  },
  // 26 surf & turf skewer (2x1)
  (b) => {
    b.add(CYL(0.03, 0.03, 1.9, 6), C.wood, [0, 0.26, 0], [0, 0, PI / 2]);
    const seq = ['m', 'p', 's', 't', 'm', 'p', 's'];
    seq.forEach((k, i) => {
      const x = -0.75 + i * 0.25;
      if (k === 'm') b.add(CAP(0.12, 0.08), C.meat, [x, 0.26, 0], [0, 0, PI / 2]);
      if (k === 'p') b.add(RBOX(0.12, 0.22, 0.22, 0.04), C.green, [x, 0.26, 0]);
      if (k === 's') b.add(TOR(0.1, 0.06, PI * 1.3, 10), '#ff8a65', [x, 0.26, 0], [0, PI / 2, 0]);
      if (k === 't') b.add(SPH(10), C.red, [x, 0.26, 0], [0, 0, 0], 0.26);
    });
    b.add(SPH(8), C.wood, [0.97, 0.26, 0], [0, 0, 0], 0.06);
  },
  // 27 ice cream sundae
  (b) => {
    b.add(CYL(0.2, 0.22, 0.04, 16), C.glass, [0, 0.02, 0]);
    b.add(CYL(0.05, 0.06, 0.18, 8), C.glass, [0, 0.12, 0]);
    b.add(CYL(0.4, 0.16, 0.3, 20), C.glass, [0, 0.35, 0]);
    b.add(SPH(14), C.pinkL, [-0.14, 0.55, 0.05], [0, 0, 0], 0.42);
    b.add(SPH(14), C.chocoL, [0.15, 0.55, -0.04], [0, 0, 0], 0.42);
    b.add(SPH(14), C.cream, [0, 0.72, 0], [0, 0, 0], 0.4);
    b.add(SPH(10), C.cherry, [0, 0.95, 0], [0, 0, 0], 0.16);
    b.add(RBOX(0.08, 0.4, 0.08, 0.02), '#f2c27b', [0.2, 0.85, -0.05], [0, 0, -0.4]);
  },
  // 28 glazed chicken (1x2)
  (b) => {
    plate(b, 0.5, 0.95);
    drumstick(b, 0, -0.1, 0, 0.95);
    b.add(SPH(14), '#ff7a1a', [0, 0.42, -0.25], [0, 0, 0], [0.5, 0.25, 0.7]);
    const r = rng(28);
    for (let i = 0; i < 8; i++) b.add(SPH(4), C.cream, [(r() - 0.5) * 0.35, 0.5, -0.25 + (r() - 0.5) * 0.45], [0, r() * PI, 0], [0.05, 0.025, 0.03]);
    b.add(SPH(8), C.green, [0.2, 0.14, 0.6], [0, 0, 0], [0.16, 0.08, 0.12]);
  },
  // 29 seafood pizza (2x2)
  (b) => { pizza(b, false); },
  // 30 bento box (2x2)
  (b) => {
    b.add(RBOX(1.9, 0.3, 1.9, 0.1), '#c0392b', [0, 0.15, 0]);
    b.add(RBOX(1.75, 0.04, 1.75, 0.02), '#2b1a14', [0, 0.29, 0]);
    b.add(RBOX(0.06, 0.08, 1.75, 0.02), '#c0392b', [0, 0.32, 0]);
    b.add(RBOX(0.86, 0.08, 0.06, 0.02), '#c0392b', [0.45, 0.32, 0]);
    b.add(RBOX(0.78, 0.12, 1.65, 0.06), C.rice, [-0.45, 0.33, 0]);
    b.add(SPH(8), C.red, [-0.45, 0.4, 0], [0, 0, 0], 0.18);
    b.push([0, 0.18, 0]);
    maki(b, 0.25, -0.45); maki(b, 0.65, -0.45, '#7fd66b');
    b.pop();
    b.push([0.45, 0.12, 0.45], 0, 0.5);
    bowlSalad(b, 0, 0, 1.0);
    b.pop();
  },
  // 31.. composite dishes: a base plus mini copies of the two ingredients
  (b) => composite(b, 'plate2', 11, null, '#d9822b', 'glaze'),       // 31 caramelized fish
  (b) => composite(b, 'bowl', 10, 10, '#ff5a3c', 'sauce'),           // 32 sweet & sour shrimp
  (b) => composite(b, 'plate', 15, null, '#ffb52e', 'glaze'),        // 33 honey sausage
  (b) => { cup(b, '#8fd16a'); },                                     // 34 sweet green tea
  (b) => { ketchup(b); },                                            // 35 ketchup
  (b) => composite(b, 'plate', 6, 6, '#ffb52e', 'glaze'),            // 36 glazed carrots
  (b) => composite(b, 'pan', 10, 10, '#fff1b8', 'herbs'),            // 37 garlic shrimp
  (b) => composite(b, 'plate2', 11, null, null, 'herbs'),            // 38 herb fish
  (b) => composite(b, 'plate', 15, null, null, 'herbs'),             // 39 herb sausage
  (b) => composite(b, 'plate2', 11, null, '#e8412c', 'sauce'),       // 40 fish in tomato sauce
  (b) => composite(b, 'bowl2', 16, 6, '#e8a04a', 'sauce'),           // 41 chicken stew
  (b) => composite(b, 'plate2', 11, 6, null, 'veg'),                 // 42 fish with veggies
  (b) => { mintCandy(b); },                                          // 43 mint candy
  (b) => composite(b, 'plate2v', 16, null, '#e8412c', 'sauce'),      // 44 chicken in sauce
  (b) => { paella(b); },                                             // 45 paella
  (b) => composite(b, 'board', 10, 6, null, 'tempura'),              // 46 tempura
  (b) => composite(b, 'plate2v', 16, null, null, 'herbs'),           // 47 herb chicken
  (b) => composite(b, 'plate2v', 17, null, '#8a2b12', 'glaze'),      // 48 BBQ ribs
  // ---- Fruits
  (b) => { cherries(b); },                                           // 49 cherry
  (b) => { strawberry(b, 0, 0, 1); },                                // 50 strawberry
  (b) => { apple(b, C.red); },                                       // 51 apple
  (b) => { bananas(b); },                                            // 52 bananas
  (b) => { watermelon(b); },                                         // 53 watermelon
  // ---- Salt
  (b) => { saltPile(b); },                                           // 54 salt
  (b) => { saltShaker(b); },                                         // 55 salt shaker
  (b) => { pretzel(b, -0.45); pretzel(b, 0.45); },                   // 56 pretzel
  (b) => { fries(b); },                                              // 57 fries
  (b) => { popcorn(b, C.white, '#fff6c8'); },                        // 58 popcorn
  // ---- Fruit and salt specials
  (b) => { apple(b, '#c8102e', true); },                             // 59 candy apple
  (b) => { shake(b, C.pinkL, true); },                               // 60 strawberry milkshake
  (b) => { bananaSplit(b); },                                        // 61 banana split
  (b) => composite(b, 'plate2', 11, 54, null, 'herbs'),              // 62 salted cod
  (b) => composite(b, 'board', 56, 15, null, null),                  // 63 pretzel dog
  (b) => composite(b, 'plate2', 11, 57, null, null),                 // 64 fish and chips
  (b) => { popcorn(b, '#f2a433', '#ffd27a'); },                      // 65 caramel popcorn
  (b) => composite(b, 'plate', 10, 54, null, null),                  // 66 salt-baked shrimp
  (b) => { shake(b, '#7ed957', false); },                            // 67 green juice
  (b) => { bananaBread(b); },                                        // 68 banana bread
  (b) => composite(b, 'plate2v', 17, 54, null, 'herbs'),             // 69 salted steak
];

// ---------------------------------------------------------------------------
// Fruit and salt models

function cherries(b) {
  for (const [x, z] of [[-0.2, 0.05], [0.2, -0.05]]) {
    b.add(SPH(16), C.cherry, [x, 0.25, z], [0, 0, 0], 0.5);
    b.add(SPH(8), '#ff8a9a', [x - 0.08, 0.36, z + 0.12], [0, 0, 0], 0.1);
  }
  b.add(CYL(0.025, 0.025, 0.5, 6), C.greenD, [-0.1, 0.66, 0.02], [0, 0, -0.45]);
  b.add(CYL(0.025, 0.025, 0.5, 6), C.greenD, [0.1, 0.66, -0.02], [0, 0, 0.45]);
  b.add(SPH(8), C.leaf, [0.12, 0.9, 0], [0, 0.4, 0.5], [0.24, 0.04, 0.12]);
}

function strawberry(b, x, z, s) {
  b.push([x, 0, z], 0, s);
  b.add(CONE(0.42, 0.75, 14), C.red, [0, 0.42, 0], [PI, 0, 0]);
  b.add(SPH(14), C.red, [0, 0.72, 0], [0, 0, 0], [0.84, 0.3, 0.84]);
  const r = rng(5);
  for (let i = 0; i < 12; i++) {
    const a = i * 2.4, h = 0.3 + r() * 0.42, rad = 0.06 + (h - 0.08) * 0.48;
    b.add(SPH(4), C.yellow, [Math.cos(a) * rad, h, Math.sin(a) * rad], [0, 0, 0], 0.045);
  }
  for (let i = 0; i < 5; i++) {
    const a = i / 5 * PI * 2;
    b.add(SPH(6), C.green, [Math.cos(a) * 0.2, 0.85, Math.sin(a) * 0.2], [0, -a, 0.2], [0.24, 0.04, 0.1]);
  }
  b.add(CYL(0.03, 0.03, 0.14, 6), C.greenD, [0, 0.92, 0]);
  b.pop();
}

function apple(b, color, glazed = false) {
  if (glazed) b.add(CYL(0.42, 0.45, 0.04, 20), '#a80f24', [0, 0.02, 0]);
  b.add(SPH(18), color, [0, 0.4, 0], [0, 0, 0], [0.82, 0.74, 0.82]);
  b.add(SPH(8), '#ff9a9a', [-0.18, 0.55, 0.22], [0, 0, 0], 0.12);
  if (glazed) {
    b.add(CYL(0.035, 0.035, 0.6, 8), C.wood, [0, 0.95, 0]);
  } else {
    b.add(CYL(0.03, 0.03, 0.2, 6), C.brown, [0, 0.8, 0], [0, 0, 0.2]);
    b.add(SPH(8), C.leaf, [0.14, 0.82, 0], [0, 0.3, 0.4], [0.22, 0.04, 0.11]);
  }
}

function bananas(b) {
  for (let i = 0; i < 3; i++) {
    b.push([0, 0.16 + i * 0.05, -0.25 + i * 0.25], 0, 1);
    b.add(TOR(0.7, 0.14, PI * 0.75, 16), C.yellow, [0, 0, -0.55], [PI / 2, 0, PI * 0.125 + PI * 0.25], [1, 1, 0.8]);
    b.pop();
  }
  b.add(CYL(0.07, 0.09, 0.22, 8), '#8a6a1c', [0.02, 0.3, 0.45], [PI / 2.5, 0, 0]);
}

function watermelon(b) {
  b.add(SPH(24), C.greenD, [0, 0.55, -0.2], [0, 0, 0], [1.6, 1.0, 1.1]);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    b.add(SPH(12), '#7fd86a', [0, 0.55, -0.2], [0, a, 0], [0.18, 1.03, 1.13]);
  }
  // A slice in front
  b.add(CYL(0.5, 0.5, 0.16, 3), '#2c9a2b', [0, 0.08, 0.62], [0, PI / 2, 0]);
  b.add(CYL(0.42, 0.42, 0.17, 3), '#ff4f6a', [0.03, 0.09, 0.62], [0, PI / 2, 0]);
  for (let i = 0; i < 4; i++) b.add(SPH(4), C.black, [-0.15 + i * 0.1, 0.18, 0.55 + (i % 2) * 0.1], [0, 0, 0], 0.04);
}

function saltPile(b) {
  b.add(CYL(0.48, 0.38, 0.14, 20), '#3aa0ff', [0, 0.07, 0]);
  b.add(CYL(0.42, 0.42, 0.02, 20), '#bfe4ff', [0, 0.14, 0]);
  b.add(DOME(), C.white, [0, 0.14, 0], [0, 0, 0], [0.62, 0.5, 0.62]);
  const r = rng(54);
  for (let i = 0; i < 7; i++) b.add(RBOX(0.12, 0.12, 0.12, 0.02), '#eef6ff', [(r() - 0.5) * 0.5, 0.2 + r() * 0.1, (r() - 0.5) * 0.5], [r(), r() * 3, r()]);
}

function saltShaker(b) {
  b.add(CYL(0.28, 0.32, 0.6, 18), '#eaf6ff', [0, 0.3, 0]);
  b.add(CYL(0.24, 0.27, 0.45, 18), C.white, [0, 0.27, 0]);
  b.add(CYL(0.3, 0.3, 0.1, 18), '#b8c2cc', [0, 0.65, 0]);
  b.add(DOME(), '#c9d3dc', [0, 0.7, 0], [0, 0, 0], [0.3, 0.2, 0.3]);
  for (let i = 0; i < 3; i++) b.add(SPH(4), '#59636e', [-0.08 + i * 0.08, 0.89, 0], [0, 0, 0], 0.03);
  b.add(RBOX(0.2, 0.2, 0.02, 0.01), '#3aa0ff', [0, 0.32, 0.31]);
}

function pretzel(b, x) {
  b.push([x, 0.1, 0], 0, 1);
  b.add(TOR(0.22, 0.08, PI * 2, 14), '#b8641d', [-0.15, 0, 0.05], [PI / 2, 0, 0]);
  b.add(TOR(0.22, 0.08, PI * 2, 14), '#b8641d', [0.15, 0, 0.05], [PI / 2, 0, 0]);
  b.add(CYL(0.08, 0.08, 0.6, 8), '#a3561a', [0, 0.04, -0.15], [0, 0, PI / 2]);
  const r = rng(56 + x * 10);
  for (let i = 0; i < 8; i++) b.add(RBOX(0.05, 0.05, 0.05, 0.01), C.white, [(r() - 0.5) * 0.7, 0.09, (r() - 0.5) * 0.5]);
  b.pop();
}

function fries(b) {
  b.add(RBOX(0.6, 0.5, 0.45, 0.05), C.red, [0, 0.25, -0.25]);
  b.add(RBOX(0.3, 0.2, 0.02, 0.01), C.yellow, [0, 0.27, -0.01]);
  const r = rng(57);
  for (let i = 0; i < 14; i++) {
    b.add(RBOX(0.07, 0.5, 0.07, 0.01), '#ffd23f', [(r() - 0.5) * 0.48, 0.55 + r() * 0.12, -0.25 + (r() - 0.5) * 0.3], [(r() - 0.5) * 0.4, 0, (r() - 0.5) * 0.4]);
  }
  b.add(CYL(0.18, 0.15, 0.1, 14), C.white, [0, 0.05, 0.4]);
  b.add(CYL(0.15, 0.15, 0.02, 14), C.red, [0, 0.1, 0.4]);
}

function popcorn(b, puff, puffL) {
  b.add(CYL(0.62, 0.46, 0.9, 16), C.white, [0, 0.45, 0]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2;
    b.add(RBOX(0.2, 0.88, 0.04, 0.01), C.red, [Math.cos(a) * 0.55, 0.45, Math.sin(a) * 0.55], [0, -a + PI / 2, 0], [1, 1, 1]);
  }
  const r = rng(58);
  for (let i = 0; i < 22; i++) {
    const a = r() * PI * 2, rad = r() * 0.5;
    b.add(SPH(6), i % 3 ? puff : puffL, [Math.cos(a) * rad, 0.92 + r() * 0.25 - rad * 0.2, Math.sin(a) * rad], [0, 0, 0], 0.16 + r() * 0.06);
  }
}

function shake(b, color, strawberryTop) {
  b.add(CYL(0.3, 0.22, 0.78, 18), color, [0, 0.39, 0]);
  b.add(TOR(0.29, 0.035, PI * 2, 18), C.glass, [0, 0.79, 0], [PI / 2, 0, 0]);
  b.add(RBOX(0.06, 0.5, 0.02, 0.01), '#ffffff', [-0.12, 0.42, 0.27], [0, 0, 0.1]);
  if (strawberryTop) {
    b.add(DOME(), C.white, [0, 0.84, 0], [0, 0, 0], [0.28, 0.22, 0.28]);
    strawberry(b, 0.08, 0.05, 0.3);
  } else {
    b.add(CYL(0.2, 0.2, 0.03, 3), '#ffe23d', [0.22, 0.86, 0], [0, 0, PI / 2]);
  }
  b.add(CYL(0.03, 0.03, 0.7, 8), C.pink, [-0.1, 1.05, 0], [0, 0, 0.3]);
}

function bananaSplit(b) {
  b.add(RBOX(1.6, 0.22, 0.7, 0.1), C.glass, [0, 0.11, 0]);
  b.add(RBOX(1.5, 0.08, 0.6, 0.06), '#e7f7ff', [0, 0.2, 0]);
  b.add(SPH(12), C.yellow, [0, 0.27, -0.2], [0, 0, 0], [1.4, 0.16, 0.18]);
  b.add(SPH(12), C.yellow, [0, 0.27, 0.2], [0, 0, 0], [1.4, 0.16, 0.18]);
  for (const [x, col] of [[-0.42, C.pinkL], [0, C.cream], [0.42, C.chocoL]]) {
    b.add(SPH(14), col, [x, 0.42, 0], [0, 0, 0], 0.4);
  }
  b.add(SPH(10), C.cherry, [0, 0.66, 0], [0, 0, 0], 0.14);
  b.add(CYL(0.015, 0.015, 0.16, 5), C.greenD, [0.03, 0.75, 0], [0, 0, -0.3]);
}

function bananaBread(b) {
  woodBoard(b, 1.9, 0.9);
  b.add(RBOX(1.5, 0.5, 0.65, 0.16), '#a8662a', [0, 0.37, 0]);
  b.add(RBOX(1.42, 0.12, 0.58, 0.06), '#7a451a', [0, 0.63, 0]);
  for (let i = 0; i < 4; i++) {
    b.add(CYL(0.13, 0.13, 0.05, 14), '#fff3b0', [-0.48 + i * 0.32, 0.7, 0], [0, 0, 0]);
  }
}



// ---------------------------------------------------------------------------
// Composite dishes for the cross recipes

function mini(b, kind, x, z, s, rotY = 0, y = 0.1) {
  b.push([x, y, z], rotY, s);
  BUILDERS[kind](b);
  b.pop();
}

function composite(b, base, a, c, sauce, style) {
  let top = 0.1;
  if (base === 'plate') { plate(b, 0.5, 0.5); }
  else if (base === 'plate2') { plate(b, 1.0, 0.5); }
  else if (base === 'plate2v') { plate(b, 0.5, 1.0); }
  else if (base === 'bowl' || base === 'bowl2') {
    const sx = base === 'bowl2' ? 1 : 1;
    b.add(CYL(0.55, 0.36, 0.36, 24), '#ffffff', [0, 0.18, 0], [0, 0, 0], [sx, 1, base === 'bowl2' ? 1.8 : 1]);
    b.add(TOR(0.54, 0.035, PI * 2, 24), '#7fd6ff', [0, 0.36, 0], [PI / 2, 0, 0], [sx, base === 'bowl2' ? 1.8 : 1, 1]);
    top = 0.3;
  } else if (base === 'pan') {
    b.add(CYL(0.55, 0.5, 0.16, 24), '#3b3f4a', [0, 0.08, 0]);
    b.add(CYL(0.06, 0.06, 0.6, 8), '#3b3f4a', [0.75, 0.12, 0], [0, 0, PI / 2]);
    top = 0.15;
  } else if (base === 'board') { woodBoard(b, 1.0, 1.0); top = 0.12; }
  if (sauce) {
    const sx = base === 'plate2' ? 1.8 : 1, sz = (base === 'plate2v' || base === 'bowl2') ? 1.8 : 1;
    b.add(CYL(0.38, 0.38, 0.03, 22), sauce, [0, top + 0.01, 0], [0, 0, 0], [sx, 1, sz]);
  }
  const wide = base === 'plate2', tall = base === 'plate2v' || base === 'bowl2';
  if (c == null) {
    mini(b, a, 0, 0, wide ? 0.85 : tall ? 0.85 : 0.55, 0, top);
  } else if (c === a) {
    mini(b, a, -0.2, -0.1, 0.42, 0.4, top);
    mini(b, a, 0.2, 0.12, 0.42, -0.6, top);
  } else {
    const off = tall ? [0, -0.3, 0, 0.45] : wide ? [-0.3, 0, 0.6, 0] : [-0.18, 0, 0.2, 0];
    mini(b, a, off[0], off[1], tall || wide ? 0.75 : 0.42, 0, top);
    mini(b, c, off[2], off[3], 0.38, 0.5, top);
  }
  const r = rng(a * 31 + (c ?? 7));
  const spread = [wide ? 0.9 : 0.4, tall ? 0.9 : 0.4];
  if (style === 'herbs' || style === 'veg') {
    for (let i = 0; i < 9; i++) b.add(SPH(6), i % 3 ? C.green : C.leaf, [(r() - 0.5) * spread[0] * 1.6, top + 0.35 + r() * 0.1, (r() - 0.5) * spread[1] * 1.6], [0, r() * 3, 0], [0.09, 0.03, 0.06]);
  }
  if (style === 'glaze') {
    for (let i = 0; i < 7; i++) b.add(SPH(6), C.cream, [(r() - 0.5) * spread[0] * 1.4, top + 0.38, (r() - 0.5) * spread[1] * 1.4], [0, r() * 3, 0], [0.05, 0.025, 0.03]);
  }
  if (style === 'veg') broccoli(b, wide ? 0.75 : 0.3, 0.2, 0.6);
  if (style === 'tempura') {
    for (let i = 0; i < 6; i++) b.add(SPH(8), '#ffdc8a', [(r() - 0.5) * 0.7, top + 0.15, (r() - 0.5) * 0.7], [0, 0, 0], [0.18, 0.1, 0.14]);
    b.add(CYL(0.12, 0.1, 0.08, 12), C.white, [0.3, top + 0.06, -0.3]);
    b.add(CYL(0.1, 0.1, 0.02, 12), '#3a1d10', [0.3, top + 0.1, -0.3]);
  }
}

function cup(b, tea) {
  b.add(CYL(0.4, 0.42, 0.05, 20), C.white, [0, 0.03, 0]);
  b.add(CYL(0.3, 0.24, 0.45, 18), C.white, [0, 0.28, 0]);
  b.add(CYL(0.27, 0.27, 0.02, 18), tea, [0, 0.49, 0]);
  b.add(TOR(0.12, 0.04, PI * 2, 10), C.white, [0.33, 0.3, 0], [0, 0, 0]);
  b.add(SPH(8), C.leaf, [0.05, 0.51, 0.05], [0, 0.5, 0], [0.16, 0.03, 0.09]);
  b.add(RBOX(0.12, 0.12, 0.12, 0.03), C.white, [-0.35, 0.1, 0.25], [0, 0.4, 0]);
}

function ketchup(b) {
  b.add(CYL(0.26, 0.28, 0.62, 18), C.red, [0, 0.31, 0]);
  b.add(DOME(), C.red, [0, 0.62, 0], [0, 0, 0], [0.55, 0.3, 0.55]);
  b.add(CYL(0.08, 0.12, 0.18, 12), C.white, [0, 0.82, 0]);
  b.add(RBOX(0.36, 0.22, 0.02, 0.01), C.white, [0, 0.35, 0.27]);
  b.add(SPH(10), C.red, [0, 0.36, 0.285], [0, 0, 0], [0.14, 0.12, 0.04]);
  b.add(CYL(0.12, 0.12, 0.03, 12), C.red, [0.32, 0.02, 0.25]);
}

function mintCandy(b) {
  b.add(SPH(18), '#5fd6a4', [0, 0.36, 0], [0, 0, 0], [1.0, 0.68, 0.68]);
  b.add(SPH(14), C.white, [-0.2, 0.36, 0], [0, 0, 0], [0.12, 0.7, 0.7]);
  b.add(SPH(14), C.white, [0.2, 0.36, 0], [0, 0, 0], [0.12, 0.7, 0.7]);
  b.add(CONE(0.26, 0.4, 8), '#b8f5dc', [-0.66, 0.36, 0], [0, 0, -PI / 2]);
  b.add(CONE(0.26, 0.4, 8), '#b8f5dc', [0.66, 0.36, 0], [0, 0, PI / 2]);
  b.add(SPH(8), C.leaf, [0, 0.62, 0.1], [0, 0.5, 0], [0.2, 0.04, 0.1]);
}

function paella(b) {
  b.add(CYL(0.95, 0.88, 0.16, 32), '#3b3f4a', [0, 0.08, 0]);
  b.add(CYL(0.06, 0.06, 0.4, 8), '#3b3f4a', [1.05, 0.12, 0], [0, 0, PI / 2]);
  b.add(CYL(0.06, 0.06, 0.4, 8), '#3b3f4a', [-1.05, 0.12, 0], [0, 0, PI / 2]);
  b.add(CYL(0.86, 0.86, 0.04, 32), '#ffc928', [0, 0.17, 0]);
  for (let i = 0; i < 5; i++) { const a = i / 5 * PI * 2; mini(b, 10, Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.36, a, 0.15); }
  for (let i = 0; i < 4; i++) { const a = i / 4 * PI * 2 + 0.6; b.add(CYL(0.1, 0.1, 0.06, 12), C.meat, [Math.cos(a) * 0.25, 0.21, Math.sin(a) * 0.25]); }
  for (let i = 0; i < 8; i++) { const a = i / 8 * PI * 2 + 0.3; b.add(SPH(6), C.green, [Math.cos(a) * 0.35, 0.21, Math.sin(a) * 0.35], [0, 0, 0], 0.08); }
  lemonSlice(b, 0, 0.21, 0);
}

/**
 * Build all item geometries, each fitted to its footprint (w x h cells),
 * resting on y = 0 and centred on the origin.
 */
export function buildItemGeometries(kinds) {
  if (kinds.length !== BUILDERS.length) {
    console.warn('Item model count differs from the Rust table', kinds.length, BUILDERS.length);
  }
  return kinds.map((kd, i) => {
    const b = new Builder();
    (BUILDERS[i] || BUILDERS[0])(b);
    const g = b.build();
    g.computeBoundingBox();
    const bb = g.boundingBox;
    const sx = bb.max.x - bb.min.x, sy = bb.max.y - bb.min.y, sz = bb.max.z - bb.min.z;
    const maxH = 0.55 + 0.25 * Math.max(kd.w, kd.h);
    const s = Math.min((kd.w * 0.92) / sx, (kd.h * 0.92) / sz, maxH / sy);
    g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
    g.scale(s, s, s);
    g.computeBoundingSphere();
    return g;
  });
}

// ---------------------------------------------------------------------------
// Customers

const SKIN = ['#ffd9b8', '#f5c193', '#d99a6c', '#a8693f', '#7a4a2a', '#ffe3c9'];
const HAIR = ['#3b2314', '#f2c14e', '#d9542b', '#1e1e1e', '#8c5a3c', '#ff7fbf', '#6b4bd1', '#e8e8e8'];
const SHIRT = ['#ff6b6b', '#ffd93d', '#5ccf6a', '#4d96ff', '#c77dff', '#ff9f45', '#2ec4b6', '#f72585'];

export const CUSTOMER_LOOKS = 8;

/** Delivery rider: a customer in a red jacket with a helmet and a food box. */
export function buildRiderGeometry() {
  const b = new Builder();
  addPerson(b, 5, '#ff4f4f');
  b.add(new THREE.SphereGeometry(0.54, 18, 10, 0, PI * 2, 0, PI * 0.55), '#ffd23f', [0, 1.3, -0.02], [-0.2, 0, 0]);
  b.add(RBOX(0.7, 0.08, 0.1, 0.03), '#2b2350', [0, 1.42, 0.45], [-0.3, 0, 0]);
  b.add(RBOX(0.75, 0.7, 0.55, 0.06), '#ff8a1f', [0, 0.85, -0.62]);
  b.add(RBOX(0.6, 0.12, 0.02, 0.01), C.white, [0, 0.95, -0.34]);
  return b.build();
}

export function buildCustomerGeometry(look) {
  const b = new Builder();
  addPerson(b, look);
  return finishCustomer(b, look);
}

function addPerson(b, look, shirtOverride) {
  const skin = SKIN[look % SKIN.length];
  const hair = HAIR[(look * 3 + 1) % HAIR.length];
  const shirt = shirtOverride || SHIRT[look % SHIRT.length];
  // body
  b.add(CYL(0.36, 0.48, 0.75, 22), shirt, [0, 0.38, 0]);
  b.add(DOME(), shirt, [0, 0.75, 0], [0, 0, 0], [0.73, 0.4, 0.73]);
  b.add(CAP(0.1, 0.32), shirt, [-0.47, 0.55, 0.05], [0, 0, 0.35]);
  b.add(CAP(0.1, 0.32), shirt, [0.47, 0.55, 0.05], [0, 0, -0.35]);
  b.add(SPH(10), skin, [-0.56, 0.33, 0.07], [0, 0, 0], 0.18);
  b.add(SPH(10), skin, [0.56, 0.33, 0.07], [0, 0, 0], 0.18);
  if (look % 2 === 0) b.add(RBOX(0.36, 0.3, 0.05, 0.02), C.white, [0, 0.45, 0.43], [-0.15, 0, 0]);
  // head
  b.add(SPH(20), skin, [0, 1.25, 0], [0, 0, 0], 0.92);
  b.add(SPH(10), skin, [-0.45, 1.22, 0], [0, 0, 0], [0.12, 0.18, 0.12]);
  b.add(SPH(10), skin, [0.45, 1.22, 0], [0, 0, 0], [0.12, 0.18, 0.12]);
  // face
  b.add(SPH(12), C.black, [-0.15, 1.3, 0.4], [0, 0, 0], [0.12, 0.15, 0.08]);
  b.add(SPH(12), C.black, [0.15, 1.3, 0.4], [0, 0, 0], [0.12, 0.15, 0.08]);
  b.add(SPH(8), C.white, [-0.13, 1.34, 0.445], [0, 0, 0], 0.04);
  b.add(SPH(8), C.white, [0.17, 1.34, 0.445], [0, 0, 0], 0.04);
  b.add(SPH(10), '#ff8fa3', [-0.28, 1.17, 0.34], [0, 0.6, 0], [0.13, 0.07, 0.04]);
  b.add(SPH(10), '#ff8fa3', [0.28, 1.17, 0.34], [0, -0.6, 0], [0.13, 0.07, 0.04]);
  b.add(TOR(0.07, 0.02, PI, 8), '#7a2b2b', [0, 1.14, 0.43], [0, 0, PI]);
}

function finishCustomer(b, look) {
  const hair = HAIR[(look * 3 + 1) % HAIR.length];
  // hair
  b.add(new THREE.SphereGeometry(0.49, 18, 10, 0, PI * 2, 0, PI * 0.42), hair, [0, 1.27, -0.03], [-0.3, 0, 0]);
  const style = look % 4;
  if (style === 0) {
    b.add(CYL(0.4, 0.44, 0.22, 20), SHIRT[(look + 3) % 8], [0, 1.62, -0.02]);
    b.add(RBOX(0.5, 0.05, 0.35, 0.02), SHIRT[(look + 3) % 8], [0, 1.53, 0.3]);
  } else if (style === 1) {
    b.add(CONE(0.12, 0.22, 4), C.pink, [-0.13, 1.68, 0], [0, 0, PI / 2]);
    b.add(CONE(0.12, 0.22, 4), C.pink, [0.13, 1.68, 0], [0, 0, -PI / 2]);
    b.add(SPH(8), '#ff3d7f', [0, 1.68, 0], [0, 0, 0], 0.1);
  } else if (style === 2) {
    b.add(TOR(0.1, 0.02, PI * 2, 12), C.black, [-0.15, 1.3, 0.44]);
    b.add(TOR(0.1, 0.02, PI * 2, 12), C.black, [0.15, 1.3, 0.44]);
    b.add(RBOX(0.1, 0.02, 0.02, 0.005), C.black, [0, 1.31, 0.45]);
  } else {
    b.add(SPH(12), hair, [0, 1.72, -0.12], [0, 0, 0], 0.3);
  }
  return b.build();
}

// ---------------------------------------------------------------------------
// Scenery

export function buildBoardGeometry(cols, rows, themeIndex = 0) {
  const [frame, inner, tA, tB] = (THEMES[themeIndex] || THEMES[0]).board;
  const b = new Builder();
  b.add(RBOX(cols + 0.6, 0.34, rows + 0.6, 0.17), frame, [0, -0.05, 0]);
  b.add(RBOX(cols + 0.2, 0.08, rows + 0.2, 0.04), inner, [0, 0.1, 0]);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const odd = (x + y) % 2;
      b.add(RBOX(0.92, 0.06, 0.92, 0.03), odd ? tB : tA,
        [x - cols / 2 + 0.5, 0.15, y - rows / 2 + 0.5]);
    }
  }
  return b.build();
}

export function buildStoolGeometry(color) {
  const b = new Builder();
  b.add(CYL(0.62, 0.66, 0.16, 26), color, [0, 0.08, 0]);
  b.add(CYL(0.58, 0.58, 0.04, 26), '#ffffff', [0, 0.17, 0]);
  return b.build();
}

export function buildTrashGeometry() {
  const body = new Builder();
  body.add(CYL(0.55, 0.45, 0.95, 24), '#59c76b', [0, 0.475, 0]);
  for (let i = 0; i < 8; i++) {
    const a = i / 8 * PI * 2;
    body.add(RBOX(0.08, 0.7, 0.05, 0.02), '#46a957', [Math.cos(a) * 0.5, 0.48, Math.sin(a) * 0.5], [0, -a, 0.06]);
  }
  body.add(TOR(0.55, 0.05, PI * 2, 24), '#7fe08d', [0, 0.95, 0], [PI / 2, 0, 0]);
  const lid = new Builder();
  lid.add(CYL(0.6, 0.6, 0.1, 24), '#7fe08d', [0, 0.05, 0]);
  lid.add(DOME(), '#59c76b', [0, 0.1, 0], [0, 0, 0], [1.1, 0.35, 1.1]);
  lid.add(RBOX(0.3, 0.1, 0.12, 0.04), '#46a957', [0, 0.28, 0]);
  return { body: body.build(), lid: lid.build() };
}

// ---------------------------------------------------------------------------
// Cafeteria decoration: one static merged mesh per layout.

function plant(b, x, z, s = 1, T = null) {
  b.push([x, 0, z], 0, s);
  b.add(CYL(0.42, 0.32, 0.6, 18), T ? T.pot : '#ef7a4d', [0, 0.3, 0]);
  b.add(CYL(0.46, 0.46, 0.1, 18), T ? T.top : '#ff9b6e', [0, 0.6, 0]);
  b.add(CYL(0.38, 0.38, 0.04, 18), C.soil, [0, 0.62, 0]);
  const r = rng(Math.round(x * 100 + z * 7) + 5);
  for (let i = 0; i < 7; i++) {
    const a = i / 7 * PI * 2;
    b.add(SPH(10), i % 2 ? C.green : C.greenD, [Math.cos(a) * 0.25, 0.95 + r() * 0.35, Math.sin(a) * 0.25], [0, a, 0.3], [0.32, 0.55, 0.32]);
  }
  b.add(SPH(12), C.leaf, [0, 1.35, 0], [0, 0, 0], 0.5);
  b.pop();
}

function cafeTable(b, x, z, top = '#ffffff') {
  b.push([x, 0, z]);
  b.add(CYL(0.08, 0.1, 0.75, 10), '#9aa7c7', [0, 0.38, 0]);
  b.add(CYL(0.35, 0.4, 0.05, 18), '#9aa7c7', [0, 0.03, 0]);
  b.add(CYL(0.7, 0.7, 0.08, 26), top, [0, 0.78, 0]);
  b.add(TOR(0.7, 0.03, PI * 2, 26), '#ff8fc7', [0, 0.78, 0], [PI / 2, 0, 0]);
  // cup + cupcake
  b.add(CYL(0.12, 0.1, 0.18, 12), C.white, [-0.2, 0.91, 0.1]);
  b.add(CYL(0.1, 0.1, 0.02, 12), '#7a4524', [-0.2, 1.0, 0.1]);
  b.add(TOR(0.06, 0.02, PI * 2, 8), C.white, [-0.08, 0.92, 0.1], [0, 0, PI / 2]);
  b.add(CYL(0.13, 0.1, 0.13, 12), '#7fd6ff', [0.22, 0.89, -0.1]);
  b.add(SPH(10), C.pinkL, [0.22, 1.0, -0.1], [0, 0, 0], [0.32, 0.22, 0.32]);
  b.add(SPH(6), C.cherry, [0.22, 1.12, -0.1], [0, 0, 0], 0.08);
  // two chairs
  for (const sx of [-1, 1]) {
    b.push([sx * 1.0, 0, 0], sx > 0 ? -PI / 2 : PI / 2);
    b.add(CYL(0.32, 0.32, 0.1, 16), sx > 0 ? '#ffd166' : '#8fd3ff', [0, 0.48, 0]);
    for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) b.add(CYL(0.03, 0.03, 0.46, 6), '#9aa7c7', [lx, 0.23, lz]);
    b.add(RBOX(0.6, 0.5, 0.08, 0.04), sx > 0 ? '#ffd166' : '#8fd3ff', [0, 0.85, -0.28]);
    b.pop();
  }
  b.pop();
}

// ---------------------------------------------------------------------------
// Decor themes. Each one recolours the café and adds a few props of its own;
// everything stays procedural (no downloaded assets).

export const THEMES = [
  { id: 'cafe', price: 0, wall: '#fff4e0', base: '#9fe3ff', awning: ['#ff5c9d', '#ffffff'], body: '#ffffff', stripes: ['#9fe3ff', '#ffb3d1'], top: '#ff8fc7',
    menu: ['#a0603a', '#2e4b3c'], win: ['#ffffff', '#bfe9ff'], board: ['#ff9fc4', '#ffe3ee', '#fff3f8', '#ffd6e8'], floor: ['checker', '#fdf1e3', '#f5d8ca'], pot: '#ef7a4d', bg: '#bfe9ff' },
  { id: 'medieval', price: 300, wall: '#b9ad9b', base: '#7a6a58', awning: ['#a3262a', '#e8b84a'], body: '#8a5a32', stripes: ['#6e4424', '#7d4f2b'], top: '#5b3a1f',
    menu: ['#5b3a1f', '#2b2420'], win: ['#5b3a1f', '#f0c66b'], board: ['#6e4424', '#a07b52', '#d8c3a0', '#c2a982'], floor: ['stone', '#a8a196', '#8f877b'], pot: '#7d4f2b', bg: '#5b5148' },
  { id: 'nouveau', price: 400, wall: '#f1e6cc', base: '#7d9b76', awning: ['#7d9b76', '#e9d9a6'], body: '#f6eed8', stripes: ['#b7c9a0', '#d9b96e'], top: '#c9a24a',
    menu: ['#c9a24a', '#3e5a45'], win: ['#c9a24a', '#cde3c8'], board: ['#c9a24a', '#efe4c4', '#f8f1dd', '#dfe9cf'], floor: ['mosaic', '#efe4c4', '#b7c9a0'], pot: '#a77b44', bg: '#dfe9cf' },
  { id: 'deco', price: 500, wall: '#1f2a36', base: '#0f1720', awning: ['#111111', '#d4af37'], body: '#151515', stripes: ['#d4af37', '#151515'], top: '#d4af37',
    menu: ['#d4af37', '#0e3b3a'], win: ['#d4af37', '#2c4a5a'], board: ['#d4af37', '#20262e', '#f3ead2', '#2b3440'], floor: ['chevron', '#f3ead2', '#1b1b1b'], pot: '#1b1b1b', bg: '#20262e' },
  { id: 'animal', price: 600, wall: '#5a1e6e', base: '#2a0d36', awning: ['#ff2fa4', '#ffd23f'], body: '#f2d27a', stripes: ['#111111', '#f7f2e6'], top: '#ffd23f',
    menu: ['#ffd23f', '#3a0e48'], win: ['#ffd23f', '#ff8fd8'], board: ['#ffd23f', '#3a0e48', '#f7f2e6', '#e7c48b'], floor: ['leopard', '#e7b25c', '#3b2412'], pot: '#ff2fa4', bg: '#3a0e48' },
  { id: 'solarpunk', price: 700, wall: '#f4fbf2', base: '#8fd18a', awning: ['#2fa86b', '#ffffff'], body: '#d9b48a', stripes: ['#bfe7a8', '#e8f6dc'], top: '#7ec850',
    menu: ['#c08a55', '#2c6b4a'], win: ['#ffffff', '#c9f0ff'], board: ['#7ec850', '#e8f6dc', '#fbfff6', '#d6f0c4'], floor: ['planks', '#e7c99c', '#d6b07a'], pot: '#c08a55', bg: '#c9f0ff' },
  { id: 'cyber', price: 800, wall: '#1a1530', base: '#0b0a18', awning: ['#ff2bd6', '#16f0ff'], body: '#221d3d', stripes: ['#16f0ff', '#ff2bd6'], top: '#16f0ff',
    menu: ['#ff2bd6', '#08061a'], win: ['#16f0ff', '#2a1f5a'], board: ['#ff2bd6', '#1b1638', '#2a2450', '#3a2f6e'], floor: ['grid', '#120f24', '#16f0ff'], pot: '#2a2450', bg: '#08061a' },
];

function counter(b, len, T) {
  // Built along x, rotated by caller via push().
  b.add(RBOX(len, 0.75, 0.9, 0.08), T.body, [0, 0.375, 0]);
  const n = Math.max(4, Math.round(len / 0.5));
  for (let i = 0; i < n; i++) {
    b.add(RBOX(len / n - 0.04, 0.6, 0.04, 0.02), T.stripes[i % 2], [-len / 2 + (i + 0.5) * (len / n), 0.36, 0.45]);
  }
  b.add(RBOX(len + 0.2, 0.1, 1.05, 0.04), T.top, [0, 0.8, 0]);
  if (T.id === 'cyber') b.add(RBOX(len, 0.04, 0.06, 0.02), '#16f0ff', [0, 0.05, 0.47]);
  if (T.id === 'deco') for (let i = 0; i < n; i += 2) b.add(CONE(0.12, 0.25, 3), '#d4af37', [-len / 2 + (i + 0.5) * (len / n), 0.62, 0.48], [PI / 2, 0, PI]);
}

function register(b, x, z) {
  b.push([x, 0.85, z]);
  b.add(RBOX(0.6, 0.35, 0.5, 0.06), '#5ccf6a', [0, 0.18, 0]);
  b.add(RBOX(0.45, 0.22, 0.08, 0.03), '#2b2350', [0, 0.45, -0.1], [-0.4, 0, 0]);
  b.add(RBOX(0.36, 0.14, 0.02, 0.01), '#7fffd4', [0, 0.46, -0.06], [-0.4, 0, 0]);
  for (let i = 0; i < 3; i++) b.add(RBOX(0.1, 0.04, 0.1, 0.02), C.white, [-0.15 + i * 0.15, 0.37, 0.12]);
  b.pop();
}

function cakeDome(b, x, z) {
  b.push([x, 0.85, z]);
  b.add(CYL(0.42, 0.42, 0.05, 22), '#ffffff', [0, 0.03, 0]);
  b.add(CYL(0.3, 0.3, 0.22, 22), C.pink, [0, 0.16, 0]);
  b.add(CYL(0.31, 0.31, 0.05, 22), C.cream, [0, 0.29, 0]);
  b.add(SPH(8), C.cherry, [0, 0.36, 0], [0, 0, 0], 0.12);
  b.add(DOME(), '#d9f3ff', [0, 0.05, 0], [0, 0, 0], [0.8, 0.85, 0.8]);
  b.pop();
}

function torch(b, x, y, z) {
  b.add(CYL(0.06, 0.04, 0.5, 8), '#5b3a1f', [x, y, z]);
  b.add(CYL(0.12, 0.07, 0.12, 8), '#3b3f4a', [x, y + 0.28, z]);
  b.add(CONE(0.12, 0.3, 8), '#ff9a1f', [x, y + 0.48, z]);
  b.add(CONE(0.07, 0.2, 8), '#ffe14d', [x, y + 0.45, z + 0.03]);
}

function backWall(b, len, z, T) {
  b.push([0, 0, z]);
  b.add(RBOX(len, 3.2, 0.3, 0.06), T.wall, [0, 1.6, 0]);
  b.add(RBOX(len, 0.9, 0.34, 0.05), T.base, [0, 0.45, 0.02]);
  if (T.id === 'medieval') {
    // stone blocks
    const r = rng(9);
    for (let y = 0; y < 5; y++) for (let x = 0; x < len / 0.9; x++) {
      b.add(RBOX(0.82, 0.5, 0.04, 0.05), r() > 0.5 ? '#c4b8a5' : '#a99d8a', [-len / 2 + 0.45 + x * 0.9 + (y % 2) * 0.45, 1.2 + y * 0.52, 0.16]);
    }
  }
  // awning
  const n = Math.round(len / 0.6);
  for (let i = 0; i < n; i++) {
    const c = T.awning[i % 2];
    b.add(RBOX(len / n, 0.12, 0.9, 0.04), c, [-len / 2 + (i + 0.5) * (len / n), 3.0, 0.45], [0.35, 0, 0]);
    if (T.id === 'medieval' || T.id === 'deco') b.add(CONE(len / n / 2, 0.3, 3), c, [-len / 2 + (i + 0.5) * (len / n), 2.72, 0.86], [PI, 0, 0]);
    else b.add(SPH(8), c, [-len / 2 + (i + 0.5) * (len / n), 2.83, 0.86], [0, 0, 0], [len / n, 0.25, 0.2]);
  }
  // menu board
  b.add(RBOX(2.2, 1.3, 0.1, 0.05), T.menu[0], [0, 1.75, 0.2]);
  b.add(RBOX(2.0, 1.1, 0.06, 0.03), T.menu[1], [0, 1.75, 0.25]);
  const ink = T.id === 'cyber' ? '#ff2bd6' : T.id === 'deco' || T.id === 'animal' ? '#ffd23f' : '#f4f8ff';
  for (let i = 0; i < 4; i++) b.add(RBOX(1.1 - (i % 2) * 0.4, 0.07, 0.02, 0.01), ink, [-0.3 + (i % 2) * 0.2, 2.1 - i * 0.22, 0.29]);
  b.add(SPH(8), T.awning[0], [0.65, 1.7, 0.3], [0, 0, 0], [0.3, 0.3, 0.05]);
  for (const sx of [-1, 1]) {
    const wx = sx * Math.min(len / 2 - 1.4, 3.6);
    b.add(RBOX(1.5, 1.2, 0.1, 0.06), T.win[0], [wx, 1.8, 0.18]);
    b.add(RBOX(1.3, 1.0, 0.06, 0.04), T.win[1], [wx, 1.8, 0.22]);
    b.add(RBOX(0.06, 1.0, 0.08, 0.02), T.win[0], [wx, 1.8, 0.25]);
    b.add(RBOX(1.6, 0.12, 0.3, 0.04), T.win[0], [wx, 1.15, 0.3]);
    if (T.id === 'nouveau') b.add(TOR(0.75, 0.06, PI, 20), '#c9a24a', [wx, 2.35, 0.24]); // arch
    if (T.id === 'deco') for (let k = 0; k < 7; k++) b.add(RBOX(0.05, 0.5, 0.03, 0.01), '#d4af37', [wx, 2.4, 0.26], [0, 0, (k - 3) * 0.32]);
    if (T.id === 'medieval') {
      torch(b, wx + sx * 1.05, 1.6, 0.3);
      b.add(RBOX(0.6, 1.1, 0.03, 0.02), sx > 0 ? '#a3262a' : '#2a4aa3', [wx - sx * 1.05, 2.0, 0.2]); // banner
      b.add(CONE(0.3, 0.3, 3), sx > 0 ? '#a3262a' : '#2a4aa3', [wx - sx * 1.05, 1.32, 0.2], [PI, 0, 0], [1, 1, 0.1]);
    }
    if (T.id === 'cyber') {
      b.add(RBOX(1.7, 0.05, 0.05, 0.02), '#16f0ff', [wx, 2.45, 0.3]);
      b.add(RBOX(0.05, 1.3, 0.05, 0.02), '#ff2bd6', [wx + sx * 0.9, 1.8, 0.3]);
    }
    if (T.id === 'animal') b.add(SPH(14), '#e8e8f0', [wx, 2.55, 0.5], [0, 0, 0], 0.32); // disco ball
    plant(b, wx, 0.35, 0.35, T); // flower box
  }
  if (T.id === 'solarpunk') {
    // solar panels on top of the awning
    for (let i = -2; i <= 2; i++) {
      b.add(RBOX(1.4, 0.06, 0.8, 0.02), '#2d4f9e', [i * 1.6, 3.35, 0.1], [-0.5, 0, 0]);
      b.add(RBOX(1.3, 0.02, 0.7, 0.01), '#4f7fe0', [i * 1.6, 3.38, 0.12], [-0.5, 0, 0]);
    }
    for (const hx of [-5.2, -1.8, 1.8, 5.2]) if (Math.abs(hx) < len / 2) {
      b.add(SPH(10), C.green, [hx, 2.5, 0.35], [0, 0, 0], [0.5, 0.4, 0.3]); // hanging plants
      b.add(SPH(8), C.leaf, [hx + 0.15, 2.25, 0.4], [0, 0, 0], [0.3, 0.4, 0.2]);
    }
  }
  b.pop();
}

function deliverySpot(b, x, z, T) {
  b.push([x, 0.02, z]);
  b.add(RBOX(1.7, 0.04, 1.3, 0.05), T.awning[0], [0, 0, 0]);
  b.add(RBOX(1.5, 0.05, 1.1, 0.04), T.id === 'cyber' || T.id === 'deco' ? '#2a2450' : '#ffffff', [0, 0.01, 0]);
  // a little scooter parked on it
  b.add(TOR(0.16, 0.06, PI * 2, 14), '#222', [-0.45, 0.2, 0.3], [0, PI / 2, 0]);
  b.add(TOR(0.16, 0.06, PI * 2, 14), '#222', [0.4, 0.2, 0.3], [0, PI / 2, 0]);
  b.add(RBOX(0.9, 0.22, 0.3, 0.08), '#ff5c5c', [0, 0.36, 0.3]);
  b.add(CYL(0.03, 0.03, 0.5, 6), '#9aa7c7', [0.45, 0.6, 0.3], [0, 0, -0.3]);
  b.add(RBOX(0.36, 0.3, 0.32, 0.04), '#ffd23f', [-0.3, 0.62, 0.3]);
  b.pop();
}

export function buildDecorGeometry(portrait, themeIndex = 0) {
  const T = THEMES[themeIndex] || THEMES[0];
  const b = new Builder();
  if (portrait) {
    b.push([0, -0.2, -4.85]); counter(b, 8.0, T); b.pop();
    register(b, 3.1, -4.85);
    cakeDome(b, -3.1, -4.85);
    b.push([0, -0.2, -7.4]); backWall(b, 13, 0, T); b.pop();
    b.push([0, -0.2, 0]);
    deliverySpot(b, -2.0, 5.45, T);
    plant(b, 3.6, -3.3, 0.8, T);
    plant(b, -3.7, 3.6, 0.7, T);
    if (T.id === 'solarpunk') { plant(b, 3.7, 1.2, 0.6, T); plant(b, -3.7, -1.5, 0.6, T); }
    if (T.id === 'medieval') { torch(b, 3.7, 0.3, 2.4); torch(b, -3.7, 0.3, 0.4); }
    b.pop();
  } else {
    b.push([-4.15, -0.2, -0.4], PI / 2); counter(b, 9.0, T); b.pop();
    register(b, -4.15, 3.6);
    cakeDome(b, -4.15, -4.3);
    b.push([0, -0.2, -5.9]); backWall(b, 18, 0, T); b.pop();
    b.push([0, -0.2, 0]);
    deliverySpot(b, 5.3, 3.0, T);
    cafeTable(b, 7.2, -2.6, T.body);
    plant(b, 4.3, -3.6, 0.9, T);
    plant(b, 6.6, 0.9, 0.7, T);
    plant(b, 3.6, 4.4, 0.6, T);
    if (T.id === 'solarpunk') { plant(b, 7.4, 2.2, 0.7, T); plant(b, -6.8, 4.6, 0.7, T); }
    if (T.id === 'medieval') { torch(b, 7.0, 0.3, 4.6); torch(b, 4.0, 0.3, -4.9); }
    b.pop();
  }
  return b.build();
}

export function floorTexture(themeIndex = 0) {
  const T = THEMES[themeIndex] || THEMES[0];
  const [kind, A, B] = T.floor;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const r = rng(77);
  g.fillStyle = A; g.fillRect(0, 0, 128, 128);
  if (kind === 'checker') {
    g.fillStyle = B; g.fillRect(64, 0, 64, 64); g.fillRect(0, 64, 64, 64);
    g.strokeStyle = 'rgba(160,110,90,.18)'; g.lineWidth = 2; g.strokeRect(1, 1, 126, 126);
    g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 128); g.moveTo(0, 64); g.lineTo(128, 64); g.stroke();
  } else if (kind === 'stone') {
    g.fillStyle = '#6f685f'; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) {
      g.fillStyle = r() > 0.5 ? A : B;
      const ox = (y % 2) * 21;
      g.beginPath(); g.roundRect((x * 43 + ox) % 128 + 2, y * 32 + 2, 39, 28, 6); g.fill();
    }
  } else if (kind === 'mosaic') {
    g.strokeStyle = B; g.lineWidth = 6;
    for (const [x, y] of [[0, 0], [128, 0], [0, 128], [128, 128], [64, 64]]) { g.beginPath(); g.arc(x, y, 40, 0, PI * 2); g.stroke(); }
    g.fillStyle = '#c9a24a'; for (const [x, y] of [[64, 0], [0, 64], [128, 64], [64, 128]]) { g.beginPath(); g.arc(x, y, 7, 0, PI * 2); g.fill(); }
  } else if (kind === 'chevron') {
    g.fillStyle = B;
    for (let y = -32; y < 160; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(64, y + 32); g.lineTo(128, y); g.lineTo(128, y + 14); g.lineTo(64, y + 46); g.lineTo(0, y + 14); g.fill(); }
    g.strokeStyle = '#d4af37'; g.lineWidth = 2;
    for (let y = -32; y < 160; y += 32) { g.beginPath(); g.moveTo(0, y + 14); g.lineTo(64, y + 46); g.lineTo(128, y + 14); g.stroke(); }
  } else if (kind === 'leopard') {
    for (let i = 0; i < 22; i++) {
      const x = r() * 128, y = r() * 128, s = 6 + r() * 6;
      g.fillStyle = B; g.beginPath(); g.ellipse(x, y, s, s * 0.8, r() * 3, 0, PI * 2); g.fill();
      g.fillStyle = '#c98a3a'; g.beginPath(); g.ellipse(x, y, s * 0.45, s * 0.35, 0, 0, PI * 2); g.fill();
    }
  } else if (kind === 'planks') {
    for (let i = 0; i < 4; i++) {
      g.fillStyle = i % 2 ? B : A; g.fillRect(0, i * 32, 128, 32);
      g.fillStyle = 'rgba(90,60,30,.25)'; g.fillRect(0, i * 32, 128, 2); g.fillRect((i * 47) % 128, i * 32, 2, 32);
    }
    g.fillStyle = '#7ec850'; for (let i = 0; i < 6; i++) { g.beginPath(); g.arc(r() * 128, r() * 128, 2 + r() * 3, 0, PI * 2); g.fill(); }
  } else if (kind === 'grid') {
    g.strokeStyle = B; g.lineWidth = 2; g.shadowColor = B; g.shadowBlur = 6;
    g.strokeRect(1, 1, 126, 126);
    g.strokeStyle = '#ff2bd6'; g.beginPath(); g.moveTo(64, 0); g.lineTo(64, 128); g.moveTo(0, 64); g.lineTo(128, 64); g.stroke();
  }
  return c;
}
