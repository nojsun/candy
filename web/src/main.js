// Gastronomio web front end: draws the Rust game state with three.js and
// turns pointer gestures into game actions.

import * as THREE from 'three';
import {
  buildItemGeometries, buildCustomerGeometry, buildBoardGeometry,
  buildStoolGeometry, buildTrashGeometry, CUSTOMER_LOOKS, buildDecorGeometry, floorTexture,
  buildRiderGeometry, THEMES,
} from './models.js';
import { ITEM_NAMES, CATEGORY_NAMES } from './items.js';
import { t, getLang, setLang } from './i18n.js';
import { sfx, unlockAudio, isMuted, setMuted, playMad, voicesEnabled, setVoices } from './audio.js';

const COLS = 6, ROWS = 8, MAXC = 6; // 5 seats + the delivery rider
const DELIVERY = 5, DELIVERY_LOOK = 8;
// Per customer in the state buffer: active, look, 3 wants, 3 done, patience, max.
const CS = 10, CW = 2, CD = 5, CP = 8, CPM = 9;
const ST_ITEMS = 16, ST_CUST = ST_ITEMS + COLS * ROWS * 4;
const EV = { SPAWN: 1, MERGE: 2, MOVE: 3, TRASH: 4, SERVE: 5, ARRIVE: 6, LEAVE: 7, HEART: 8, DAY: 9, OVER: 10, FULL: 11, FAIL: 12, WRONG: 13 };
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------------------
// Rust core

async function loadWasm() {
  const url = 'gastronomio.wasm';
  try {
    return (await WebAssembly.instantiateStreaming(fetch(url), {})).instance.exports;
  } catch {
    const buf = await (await fetch(url)).arrayBuffer();
    return (await WebAssembly.instantiate(buf, {})).instance.exports;
  }
}
const X = await loadWasm();

const KINDS = [];
for (let i = 0; i < X.gm_kind_count(); i++) {
  const v = X.gm_kind_info(i);
  KINDS.push({ cat: v & 15, tier: (v >> 4) & 15, w: (v >> 8) & 15, h: (v >> 12) & 15, next: ((v >> 16) & 255) - 1, value: X.gm_kind_value(i) });
}
const COMBOS = [];
for (let i = 0; i < X.gm_combo_count(); i++) {
  const v = X.gm_combo(i);
  COMBOS.push([v & 255, (v >> 8) & 255, (v >> 16) & 255]);
}

let S = null; // copy of the state buffer
function readState() {
  const p = X.gm_state_ptr();
  S = new Int32Array(X.memory.buffer, p, X.gm_state_len()).slice();
  const seats = Math.max(3, S[8]);
  if (seats !== SEATS) { SEATS = seats; layout(); }
  return S;
}
function readEvents() {
  const n = X.gm_events_len();
  if (!n) return [];
  const ev = new Int32Array(X.memory.buffer, X.gm_events_ptr(), n).slice();
  X.gm_events_clear();
  return ev;
}

// ---------------------------------------------------------------------------
// Renderer & scene

const canvas = $('scene');
const dpr = window.devicePixelRatio || 1;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: dpr < 1.5, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(dpr, 1.5));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // refreshed only when something moves

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, 1, 0.5, 120);

scene.add(new THREE.HemisphereLight(0xffffff, 0x6f98ff, 1.5));
const sun = new THREE.DirectionalLight(0xfff6e8, 2.6);
sun.position.set(-4, 12, 7);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 40 });
sun.shadow.bias = -0.0015;
sun.shadow.radius = 4;
scene.add(sun);

// Decor theme (cosmetic, kept on this device). 0 is the default café.
const ownedThemes = new Set(JSON.parse(localStorage.getItem('gm_themes') || '[0]'));
ownedThemes.add(0);
let THEME = +(localStorage.getItem('gm_theme') || 0);
if (!ownedThemes.has(THEME) || !THEMES[THEME]) THEME = 0;
function makeFloorTex() {
  const tex = new THREE.CanvasTexture(floorTexture(THEME));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(30, 30);
  tex.anisotropy = 4;
  return tex;
}
let groundMat;
// Cafeteria floor: tiled, warm.
{
  const tex = makeFloorTex();
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(30, 30);
  tex.anisotropy = 4;
  groundMat = new THREE.MeshLambertMaterial({ map: tex });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.21;
  ground.receiveShadow = true;
  scene.add(ground);
}

const foodMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 38, specular: 0x2a2a2a });
const sceneryMat = new THREE.MeshLambertMaterial({ vertexColors: true });

const board = new THREE.Mesh(buildBoardGeometry(COLS, ROWS, THEME), sceneryMat);
board.receiveShadow = true;
board.castShadow = true;
scene.add(board);

const ITEM_GEOS = buildItemGeometries(KINDS);
const decor = {};
function decorFor(p) {
  const key = (p ? 'portrait' : 'landscape') + THEME;
  if (!decor[key]) {
    decor[key] = new THREE.Mesh(buildDecorGeometry(p, THEME), sceneryMat);
    decor[key].castShadow = decor[key].receiveShadow = true;
    scene.add(decor[key]);
  }
  for (const k in decor) if (decor[k]) decor[k].visible = k === key;
}
function setTheme(i) {
  if (!THEMES[i] || i === THEME) return;
  THEME = i;
  localStorage.setItem('gm_theme', String(i));
  board.geometry.dispose();
  board.geometry = buildBoardGeometry(COLS, ROWS, THEME);
  groundMat.map.dispose();
  groundMat.map = makeFloorTex();
  groundMat.needsUpdate = true;
  document.body.dataset.theme = THEMES[i].id;
  decorFor(portrait);
  renderer.shadowMap.needsUpdate = true;
}
document.body.dataset.theme = THEMES[THEME].id;
const CUST_GEOS = Array.from({ length: CUSTOMER_LOOKS }, (_, i) => buildCustomerGeometry(i));
const RIDER_GEO = buildRiderGeometry();
const STOOL_COLORS = ['#ff8fc7', '#ffd166', '#8fd3ff', '#9be58b', '#c9a7ff', '#ffffff'];

const trashGeo = buildTrashGeometry();
const trash = new THREE.Group();
const trashBody = new THREE.Mesh(trashGeo.body, sceneryMat);
const trashLid = new THREE.Mesh(trashGeo.lid, sceneryMat);
trashBody.castShadow = trashLid.castShadow = true;
trashLid.position.set(0, 0.95, -0.45);
trashLid.geometry.translate(0, 0, 0.45);
trash.add(trashBody, trashLid);
scene.add(trash);

// Footprint highlight while dragging
const hl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ color: 0x55ff88, transparent: true, opacity: 0.45, depthWrite: false }));
hl.rotation.x = -Math.PI / 2;
hl.visible = false;
scene.add(hl);

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3();

// Highlight rings under items (one instanced draw call)
const RMAX = COLS * ROWS;
const rings = new THREE.InstancedMesh(new THREE.TorusGeometry(0.5, 0.055, 6, 28),
  new THREE.MeshBasicMaterial({ color: 0xffffff }), RMAX);
rings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
rings.frustumCulled = false;
rings.count = 0;
scene.add(rings);
const RING_YELLOW = new THREE.Color(0xffe14d), RING_GREEN = new THREE.Color(0x3cff6e), RING_WHITE = new THREE.Color(0xffffff);
const _rq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
let ringN = 0;
function ring(it, color, s = 1) {
  if (ringN >= RMAX) return;
  const kd = KINDS[it.kind];
  const p = it.mesh.position;
  _m.compose(_v.set(p.x, 0.22, p.z), _rq, _s.set(kd.w * 0.94 * s, kd.h * 0.94 * s, 1));
  rings.setMatrixAt(ringN, _m);
  rings.setColorAt(ringN, color);
  ringN++;
}

// Sparkle particles (one instanced draw call)
const PMAX = 96;
const particles = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.09, 0),
  new THREE.MeshBasicMaterial({ color: 0xffffff }), PMAX);
particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
particles.frustumCulled = false;
scene.add(particles);
const parts = [];
const PCOLORS = [0xffe14d, 0xff6fb5, 0x7fe08d, 0x7fd6ff, 0xffffff].map((c) => new THREE.Color(c));
function burst(pos, n = 14) {
  for (let i = 0; i < n; i++) {
    if (parts.length >= PMAX) parts.shift();
    const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 2.5;
    parts.push({
      p: pos.clone(), v: new THREE.Vector3(Math.cos(a) * sp, 3 + Math.random() * 3, Math.sin(a) * sp),
      life: 0.6 + Math.random() * 0.3, c: PCOLORS[i % PCOLORS.length],
    });
  }
}
function updateParticles(dt) {
  let n = 0;
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt;
    if (p.life <= 0) { parts.splice(i, 1); continue; }
    p.v.y -= 9 * dt;
    p.p.addScaledVector(p.v, dt);
  }
  for (const p of parts) {
    const s = Math.min(1, p.life * 2.5);
    _m.compose(p.p, _q.setFromAxisAngle(_v.set(0, 1, 0), p.life * 8), _s.set(s, s, s));
    particles.setMatrixAt(n, _m);
    particles.setColorAt(n, p.c);
    n++;
  }
  particles.count = n;
  particles.instanceMatrix.needsUpdate = true;
  if (particles.instanceColor) particles.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Thumbnails (rendered once from the same models, used in the HUD)

const THUMBS = [];
function renderThumbnails() {
  const size = 96;
  renderer.setSize(Math.max(size, innerWidth), Math.max(size, innerHeight), false);
  const ts = new THREE.Scene();
  ts.add(new THREE.HemisphereLight(0xffffff, 0x9bbcff, 2.2));
  const d = new THREE.DirectionalLight(0xffffff, 2.2);
  d.position.set(-2, 5, 4);
  ts.add(d);
  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  const mesh = new THREE.Mesh(ITEM_GEOS[0], foodMat);
  ts.add(mesh);
  const c2 = document.createElement('canvas');
  c2.width = c2.height = size;
  const g2 = c2.getContext('2d');
  const pr = renderer.getPixelRatio();
  renderer.setScissorTest(true);
  renderer.setClearColor(0x000000, 0);
  for (let i = 0; i < ITEM_GEOS.length; i++) {
    mesh.geometry = ITEM_GEOS[i];
    const bs = ITEM_GEOS[i].boundingSphere;
    const dist = bs.radius / Math.sin(THREE.MathUtils.degToRad(15)) * 1.02;
    cam.position.copy(bs.center).add(new THREE.Vector3(0, 0.78, 1).normalize().multiplyScalar(dist));
    cam.lookAt(bs.center);
    renderer.setViewport(0, 0, size / pr, size / pr);
    renderer.setScissor(0, 0, size / pr, size / pr);
    renderer.clear();
    renderer.render(ts, cam);
    g2.clearRect(0, 0, size, size);
    g2.drawImage(canvas, 0, canvas.height - size, size, size, 0, 0, size, size);
    THUMBS.push(c2.toDataURL('image/png'));
  }
  renderer.setScissorTest(false);
  renderer.setClearColor(0x000000, 0);
}

// ---------------------------------------------------------------------------
// Layout (portrait phone vs landscape PC)

const cust = []; // per slot: {stool, mesh, look, anim, t, bubble}
for (let i = 0; i < MAXC; i++) {
  const stool = new THREE.Mesh(buildStoolGeometry(STOOL_COLORS[i]), sceneryMat);
  stool.receiveShadow = true;
  scene.add(stool);
  const holder = new THREE.Group();
  scene.add(holder);
  const bubble = document.createElement('div');
  bubble.className = 'bubble hidden';
  bubble.innerHTML = '<div class="wants"></div><div class="bar"><div class="fill"></div></div>';
  $('bubbles').appendChild(bubble);
  bubble.addEventListener('pointerdown', (e) => { e.stopPropagation(); unlockAudio(); openRecipe(i); });
  cust.push({ stool, holder, mesh: null, look: -1, anim: 'gone', t: 0, bubble, wantsKey: '', home: new THREE.Vector3() });
}

let portrait = true;
let HUD_BOTTOM = 60;
let SEATS = 3; // seats in use (3, or up to 5 with upgrades)
// With 4-5 seats on a phone each order bubble stacks its dishes in a column,
// so every bubble still sits right above its own customer.
const narrow = () => portrait && SEATS > 3;
function seatSpots(n) {
  if (n <= 3) return [-1, 0, 1].map((k) => k * 2.1);
  if (n === 4) return [-2.4, -0.8, 0.8, 2.4];
  return [-2.6, -1.3, 0, 1.3, 2.6];
}
// The canvas box as laid out (mobile browser bars make innerHeight unreliable).
const VIEW = { x: 0, y: 0, w: innerWidth, h: innerHeight };
function measure() {
  const r = canvas.getBoundingClientRect();
  VIEW.x = r.left; VIEW.y = r.top; VIEW.w = Math.max(1, r.width); VIEW.h = Math.max(1, r.height);
}
function layout() {
  measure();
  const w = VIEW.w, h = VIEW.h;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  portrait = w / h < 1.15;
  const pts = [];
  if (portrait) {
    seatSpots(SEATS).forEach((x, i) => cust[i].home.set(x, 0, -5.9));
    trash.position.set(2.15, -0.2, 5.25);
    pts.push([-3.4, 0, -4.4], [3.4, 0, -4.4], [-3.4, 0, 6.0], [3.4, 0, 6.0], [-3.1, 2.45, -5.9], [3.1, 2.45, -5.9]);
  } else {
    seatSpots(SEATS).forEach((z, i) => cust[i].home.set(-5.3, 0, z * (SEATS > 3 ? 1.4 : 1.29) - 0.4));
    trash.position.set(5.0, -0.2, -0.3);
    pts.push([-6.6, 3.9, -3.1], [-6.4, 0, 3.4], [6.0, 0, -4.4], [6.0, 0, 4.4], [-3.4, 0, 4.4], [3.4, 0, -4.4]);
    if (SEATS > 3) pts.push([-8.4, 3.2, 0]); // room for the second bubble column
  }
  if (portrait) cust[DELIVERY].home.set(-2.0, 0, 5.45);
  else cust[DELIVERY].home.set(5.3, 0, 3.0);
  cust.forEach((c, i) => {
    c.stool.visible = i < SEATS;
    c.stool.position.set(c.home.x, -0.2, c.home.z);
  });
  decorFor(portrait);
  renderer.shadowMap.needsUpdate = true;
  // Size order bubbles so three of them fit side by side, then keep room
  // for them under the top bar and for the tutorial card at the bottom.
  let cell = portrait
    ? Math.max(30, Math.min(64, Math.floor((w / 3 - 32) / 2)))
    : Math.max(40, Math.min(64, Math.floor(h * 0.075)));
  const fit = () => {
    document.documentElement.style.setProperty('--cell', cell + 'px');
    HUD_BOTTOM = $('hud').getBoundingClientRect().bottom;
    const bubbleH = narrow() ? Math.round(cell * 1.4 * 2 + 34) : Math.round(cell * 1.4 + 30);
    const tutEl = $('tut');
    const tutH = tutEl.classList.contains('hidden') ? 0 : tutEl.offsetHeight + 12;
    document.documentElement.style.setProperty('--tutH', tutH + 'px');
    const topPx = portrait ? HUD_BOTTOM + bubbleH + 12 : HUD_BOTTOM + 8;
    const bottomPx = portrait ? Math.max(tutH, 44) : Math.max(20, tutH && 0);
    fitCamera(pts.map((p) => new THREE.Vector3(...p)), portrait ? 57 : 60, topPx / h * 2, bottomPx / h * 2);
  };
  fit();
  if (portrait) {
    // Customers stand closer on screen than w / 3 when the board doesn't
    // fill the width: size a two-dish bubble to the real gap between them.
    camera.updateMatrixWorld();
    const gap = toScreen(_v.copy(cust[1].home)).x - toScreen(_v.copy(cust[0].home)).x;
    const fitCell = narrow() ? Math.max(26, Math.min(64, Math.floor(gap - 18))) : Math.max(26, Math.floor((gap - 22) / 2));
    if (fitCell < cell || narrow()) { cell = fitCell; fit(); }
  } else if (SEATS > 3) {
    camera.updateMatrixWorld();
    const gapY = toScreen(_v.copy(cust[2].home).setY(1.35)).y - toScreen(_v.copy(cust[0].home).setY(1.35)).y;
    const fitCell = Math.max(30, Math.floor((gapY - 36) / 1.4));
    if (fitCell < cell) { cell = fitCell; fit(); }
  }
}

function fitCamera(points, tiltDeg, top, bottom) {
  const tilt = THREE.MathUtils.degToRad(tiltDeg);
  const dir = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
  const box = new THREE.Box3().setFromPoints(points);
  const center = box.getCenter(new THREE.Vector3());
  center.y = 0;
  const v = new THREE.Vector3();
  const place = (d) => {
    camera.position.copy(center).addScaledVector(dir, d);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  const range = () => {
    let x0 = 9, x1 = -9, y0 = 9, y1 = -9;
    for (const p of points) {
      v.copy(p).project(camera);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    }
    return { x0, x1, y0, y1 };
  };
  let d = 10;
  for (let pass = 0; pass < 4; pass++) {
    let lo = 4, hi = 80;
    for (let i = 0; i < 30; i++) {
      d = (lo + hi) / 2;
      place(d);
      const r = range();
      const ok = r.x0 > -0.96 && r.x1 < 0.96 && r.y0 > -1 + bottom && r.y1 < 1 - top;
      if (ok) hi = d; else lo = d;
    }
    d = hi;
    place(d);
    // Re-centre vertically inside the free band.
    const r = range();
    const want = ((1 - top) + (-1 + bottom)) / 2;
    const mid = (r.y0 + r.y1) / 2;
    center.z -= (mid - want) * d * 0.3;
    const midx = (r.x0 + r.x1) / 2;
    center.x += midx * d * 0.28;
  }
  place(d);
}

// ---------------------------------------------------------------------------
// Items on the board

const items = new Map(); // id -> {mesh, kind, x, y, pop}
const dying = []; // meshes flying away
let cells = new Int32Array(COLS * ROWS);

function cellCenter(x, y, kind, out = new THREE.Vector3()) {
  const kd = KINDS[kind];
  return out.set(x + kd.w / 2 - COLS / 2, 0.18, y + kd.h / 2 - ROWS / 2);
}

function makeItemMesh(kind) {
  const m = new THREE.Mesh(ITEM_GEOS[kind], foodMat);
  m.castShadow = true;
  scene.add(m);
  return m;
}

function sync(newIds = new Set()) {
  readState();
  cells.fill(0);
  const seen = new Set();
  const n = S[7];
  for (let i = 0; i < n; i++) {
    const o = ST_ITEMS + i * 4;
    const id = S[o], kind = S[o + 1], x = S[o + 2], y = S[o + 3];
    const kd = KINDS[kind];
    for (let dy = 0; dy < kd.h; dy++) for (let dx = 0; dx < kd.w; dx++) cells[(y + dy) * COLS + x + dx] = id;
    seen.add(id);
    let it = items.get(id);
    if (!it) {
      it = { mesh: makeItemMesh(kind), kind, x, y, pop: newIds.has(id) ? -0.08 : -Math.random() * 0.3, target: new THREE.Vector3() };
      cellCenter(x, y, kind, it.mesh.position);
      it.mesh.scale.setScalar(0.001);
      items.set(id, it);
    }
    it.x = x; it.y = y;
    cellCenter(x, y, kind, it.target);
  }
  for (const [id, it] of items) {
    if (!seen.has(id)) { scene.remove(it.mesh); items.delete(id); }
  }
}

function flyAway(id, to, { shrink = true, dur = 0.35, arc = 1.5 } = {}) {
  const it = items.get(id);
  if (!it) return;
  items.delete(id);
  dying.push({ mesh: it.mesh, from: it.mesh.position.clone(), to: to.clone(), t: 0, dur, shrink, arc, s0: it.mesh.scale.x });
}

let moving = true;
function updateItems(dt) {
  moving = dying.length > 0 || !!drag;
  for (const [id, it] of items) {
    const m = it.mesh;
    if (drag && drag.id === id) continue;
    if (m.position.distanceToSquared(it.target) > 1e-5) { moving = true; m.position.lerp(it.target, 1 - Math.pow(0.0005, dt)); }
    if (it.pop < 1) {
      moving = true;
      it.pop += dt * 3.2;
      const p = Math.min(1, Math.max(0, it.pop));
      m.scale.setScalar(Math.max(0.001, easeOutBack(p)));
    }
  }
  for (let i = dying.length - 1; i >= 0; i--) {
    const d = dying[i];
    d.t += dt / d.dur;
    const k = Math.min(1, d.t);
    d.mesh.position.lerpVectors(d.from, d.to, k);
    d.mesh.position.y += Math.sin(k * Math.PI) * d.arc;
    if (d.shrink) d.mesh.scale.setScalar(Math.max(0.001, d.s0 * (1 - k * k)));
    if (k >= 1) { scene.remove(d.mesh); dying.splice(i, 1); }
  }
}
function easeOutBack(x) {
  const c1 = 1.9, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

// ---------------------------------------------------------------------------
// Customers

function custHeadWorld(i, out = new THREE.Vector3()) {
  const c = cust[i];
  return out.set(c.holder.position.x, 2.45, c.holder.position.z);
}

function setCustomerLook(i, look) {
  const c = cust[i];
  if (c.look === look && c.mesh) return;
  if (c.mesh) c.holder.remove(c.mesh);
  c.mesh = new THREE.Mesh(look === DELIVERY_LOOK ? RIDER_GEO : CUST_GEOS[look % CUSTOMER_LOOKS], sceneryMat);
  c.mesh.castShadow = true;
  c.mesh.scale.setScalar(SEATS > 3 && i !== DELIVERY ? 0.95 : 1.1);
  c.holder.add(c.mesh);
  c.look = look;
}

function updateCustomers(dt, now) {
  if (!S) return;
  for (let i = 0; i < MAXC; i++) {
    const c = cust[i];
    const o = ST_CUST + i * CS;
    const active = S[o] === 1;
    if (active && (c.anim === 'gone' || c.anim === 'out')) {
      setCustomerLook(i, S[o + 1]);
      c.anim = 'in'; c.t = 0;
    }
    c.t += dt;
    const h = c.holder;
    const side = portrait ? new THREE.Vector3(0, 0, -3) : new THREE.Vector3(-3, 0, 0);
    if (c.anim === 'in') {
      const k = Math.min(1, c.t / 0.5);
      h.position.copy(c.home).addScaledVector(side, 1 - easeOutBack(k));
      h.position.y = 0.0 + Math.abs(Math.sin(k * Math.PI * 2)) * 0.3 * (1 - k);
      h.scale.setScalar(Math.max(0.001, k));
      if (k >= 1) { c.anim = 'idle'; c.t = 0; }
    } else if (c.anim === 'idle') {
      h.position.copy(c.home);
      h.position.y = Math.abs(Math.sin(now * 2 + i)) * 0.06;
      const sq = 1 + Math.sin(now * 4 + i) * 0.02;
      h.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      h.rotation.z = 0;
    } else if (c.anim === 'happy' || c.anim === 'angry') {
      const k = c.t / 0.9;
      h.position.copy(c.home);
      if (c.anim === 'happy') {
        h.position.y = Math.abs(Math.sin(k * Math.PI * 3)) * 0.6;
        h.rotation.y = k * Math.PI * 2;
      } else {
        h.rotation.z = Math.sin(k * 40) * 0.12;
      }
      if (k >= 1) { c.anim = 'out'; c.t = 0; h.rotation.set(0, 0, 0); }
    } else if (c.anim === 'out') {
      const k = Math.min(1, c.t / 0.4);
      h.position.copy(c.home).addScaledVector(side, k);
      h.scale.setScalar(Math.max(0.001, 1 - k));
      if (k >= 1) { c.anim = 'gone'; h.visible = false; }
    } else if (c.anim === 'annoyed') {
      // Stomp and shake for 0.8 s, then back to waiting.
      const k = Math.min(1, c.t / 0.8);
      h.position.copy(c.home);
      h.position.y = Math.abs(Math.sin(k * Math.PI * 4)) * 0.12;
      h.rotation.z = Math.sin(k * Math.PI * 10) * 0.16 * (1 - k);
      const sq = 1 - Math.abs(Math.sin(k * Math.PI * 4)) * 0.08;
      h.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      if (k >= 1) { c.anim = 'idle'; c.t = 0; h.rotation.z = 0; }
    } else if (c.anim === 'bounce') {
      const k = Math.min(1, c.t / 0.35);
      h.position.copy(c.home);
      h.position.y = Math.sin(k * Math.PI) * 0.4;
      if (k >= 1) { c.anim = 'idle'; c.t = 0; }
    }
    h.visible = c.anim !== 'gone';
    updateBubble(i, active);
  }
  placeBubbles();
}

// Keep the order bubbles apart: never on top of each other, never past
// the screen edges, shrunk a little if they can't all fit. Phones lay them
// out in a row (two staggered rows with 4-5 seats), PCs in a column.
// The delivery rider's bubble floats above the rider, kept on screen.
function placeDeliveryBubble() {
  const c = cust[DELIVERY];
  if (!c.bShow) return;
  if (portrait) {
    // Phones: beside the rider, under the board, so it never covers cells.
    const h = c.holder.position;
    const p = toScreen(_v.set(h.x + 0.75, 0.9, h.z));
    const room = toScreen(_v.set(trash.position.x - 0.9, 0.9, trash.position.z)).x - p.x;
    const k = Math.max(0.55, Math.min(1, room / c.bw));
    const y = Math.min(p.y, VIEW.y + VIEW.h - c.bh * k / 2 - 4);
    c.bubble.style.transformOrigin = '0 50%';
    c.bubble.style.transform = `translate(${p.x}px, ${y}px) translate(0, -50%) scale(${k})`;
    return;
  }
  const half = c.bw / 2;
  const x = Math.min(Math.max(c.bx, VIEW.x + half + 2), VIEW.x + VIEW.w - half - 2);
  const y = Math.max(c.by, HUD_BOTTOM + 4 + c.bh);
  c.bubble.style.transformOrigin = '50% 100%';
  c.bubble.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
}

function placeBubbles() {
  placeDeliveryBubble();
  const shown = cust.filter((c) => c.bShow && c.slot !== DELIVERY);
  if (!shown.length) return;
  const gap = 4;
  if (!portrait) {
    // With 4-5 seats, odd seats' bubbles go in a second column further left.
    const cols = SEATS > 3 ? [shown.filter((c) => c.slot % 2 === 0), shown.filter((c) => c.slot % 2 === 1)] : [shown];
    const top = HUD_BOTTOM + 4, bottom = VIEW.y + VIEW.h - 4;
    let k = 1;
    for (const col of cols) {
      if (!col.length) continue;
      const total = col.reduce((t, c) => t + c.bh, 0) + gap * (col.length - 1);
      k = Math.min(k, (bottom - top) / total);
    }
    const colW = Math.max(...shown.map((c) => c.bw)) * k + 8;
    cols.forEach((col, ci) => {
      col.sort((a, b) => a.by - b.by);
      let edge = top;
      for (const c of col) { const hh = c.bh * k / 2; c.by = Math.max(c.by, edge + hh); edge = c.by + hh + gap; }
      edge = bottom;
      for (let i = col.length - 1; i >= 0; i--) { const c = col[i], hh = c.bh * k / 2; c.by = Math.min(c.by, edge - hh); edge = c.by - hh - gap; }
      for (const c of col) {
        c.bubble.style.transformOrigin = '100% 50%';
        c.bubble.style.transform = `translate(${c.bx - ci * colW}px, ${c.by}px) translate(-100%, -50%) scale(${k})`;
        c.bubble.classList.toggle('upper', ci === 1);
      }
    });
    return;
  }
  const rows = [shown];
  const left = VIEW.x + 2, right = VIEW.x + VIEW.w - 2;
  let k = 1;
  for (const row of rows) {
    if (!row.length) continue;
    const total = row.reduce((t, c) => t + c.bw, 0) + gap * (row.length - 1);
    k = Math.min(k, (right - left) / total);
  }
  const rowH = Math.max(...shown.map((c) => c.bh)) * k;
  const baseY = Math.max(...shown.map((c) => c.by), HUD_BOTTOM + 4 + rowH * rows.length + 6 * (rows.length - 1));
  rows.forEach((row, r) => {
    row.sort((a, b) => a.bx - b.bx);
    for (const c of row) c.half = c.bw * k / 2;
    let edge = left;
    for (const c of row) { c.bx = Math.max(c.bx, edge + c.half); edge = c.bx + c.half + gap; }
    edge = right;
    for (let i = row.length - 1; i >= 0; i--) { const c = row[i]; c.bx = Math.min(c.bx, edge - c.half); edge = c.bx - c.half - gap; }
    const y = rows.length > 1 ? baseY - r * (rowH + 6) : Math.max(HUD_BOTTOM + 4 + rowH, 0);
    for (const c of row) {
      const yy = rows.length > 1 ? y : Math.max(c.by, y);
      c.bubble.style.transformOrigin = '50% 100%';
      c.bubble.style.transform = `translate(${c.bx}px, ${yy}px) translate(-50%, -100%) scale(${k})`;
      c.bubble.classList.toggle('upper', rows.length > 1 && r === 1);
    }
  });
}

const _p = new THREE.Vector3();
function toScreen(v) {
  _p.copy(v).project(camera);
  return { x: VIEW.x + (_p.x + 1) / 2 * VIEW.w, y: VIEW.y + (1 - _p.y) / 2 * VIEW.h };
}

function updateBubble(i, active) {
  const c = cust[i];
  const b = c.bubble;
  const show = active && (c.anim === 'idle' || c.anim === 'bounce' || c.anim === 'in' || c.anim === 'annoyed');
  b.classList.toggle('hidden', !show);
  c.bShow = show;
  if (!show) return;
  const o = ST_CUST + i * CS;
  const key = `${S.slice(o + CW, o + CP).join(',')},${getLang()}`;
  if (key !== c.wantsKey) {
    c.wantsKey = key;
    const w = b.querySelector('.wants');
    w.innerHTML = '';
    for (let j = 0; j < 3; j++) {
      const k = S[o + CW + j];
      if (k < 0) continue;
      const d = document.createElement('div');
      d.className = 'want' + (S[o + CD + j] ? ' done' : '') + (found.has(k) ? ' known' : '');
      const img = new Image();
      img.src = THUMBS[k];
      img.alt = ITEM_NAMES[k][getLang()];
      img.draggable = false;
      d.title = ITEM_NAMES[k][getLang()];
      d.appendChild(img);
      const src = SOURCES[k][0];
      if (src) {
        const rec = document.createElement('div');
        rec.className = 'rec';
        rec.innerHTML = src[0] === src[1]
          ? `<img src="${THUMBS[src[0]]}" alt=""><b>×2</b>`
          : `<img src="${THUMBS[src[0]]}" alt=""><b>+</b><img src="${THUMBS[src[1]]}" alt="">`;
        d.appendChild(rec);
      }
      w.appendChild(d);
    }
  }
  const frac = S[o + CPM] ? S[o + CP] / S[o + CPM] : 0;
  const fill = b.querySelector('.fill');
  fill.style.width = (frac * 100).toFixed(1) + '%';
  fill.style.background = frac > 0.5 ? '#4cd964' : frac > 0.25 ? '#ffcc00' : '#ff3b30';
  b.classList.toggle('hurry', frac < 0.25);
  b.classList.toggle('side', !portrait && i !== DELIVERY);
  b.classList.toggle('narrow', narrow() && i !== DELIVERY);
  b.classList.toggle('delivery', i === DELIVERY);
  b.classList.toggle('beside', i === DELIVERY && portrait);
  if (portrait) {
    const p = toScreen(custHeadWorld(i, _v));
    c.bx = p.x; c.by = p.y; c.slot = i;
    c.bw = b.offsetWidth || 0; c.bh = b.offsetHeight || 0;
  } else {
    const h = cust[i].holder.position;
    const p = i === DELIVERY ? toScreen(custHeadWorld(i, _v)) : toScreen(_v.set(h.x - 0.75, 1.35 + h.y, h.z));
    c.bx = p.x; c.by = p.y; c.slot = i;
    c.bw = b.offsetWidth || 0; c.bh = b.offsetHeight || 0;
  }
}

// ---------------------------------------------------------------------------
// HUD

let mode = 'menu'; // menu | play | pause | over | tutorial
const hudCache = {};
function setText(id, s) {
  if (hudCache[id] !== s) { hudCache[id] = s; $(id).textContent = s; }
}
function updateHud() {
  if (!S) return;
  setText('coins', String(S[0]));
  setText('hearts', S[11] ? '♾️' : S[13] > 5 ? `❤️ ${Math.max(0, S[1])}/${S[13]}`
    : '❤️'.repeat(Math.max(0, S[1])) + '🤍'.repeat(Math.max(0, S[13] - S[1])));
  setText('day', `${t('day')} ${S[2]}`);
  setText('goal', S[10] ? '' : `${t('served')} ${S[3]}/${S[4]}`);
  $('spawnfill').style.width = (S[10] ? 0 : S[6] / 10).toFixed(1) + '%';
}

let toastTimer = 0;
function toast(msg, ms = 1700) {
  const el = $('toast');
  el.innerHTML = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

const ANNOYED = ['💢', '😤', '😒', '😠', '🙄'];
function annoyedFx(slot, lostMs) {
  const head = custHeadWorld(slot, new THREE.Vector3());
  head.y -= 0.6;
  const n = 3;
  for (let i = 0; i < n; i++) {
    setTimeout(() => {
      const p = toScreen(head);
      const el = document.createElement('div');
      el.className = 'emote';
      el.textContent = ANNOYED[(Math.random() * ANNOYED.length) | 0];
      el.style.left = (p.x + (i - 1) * 26) + 'px';
      el.style.top = p.y + 'px';
      $('bubbles').appendChild(el);
      setTimeout(() => el.remove(), 1200);
    }, i * 140);
  }
  if (lostMs > 0) floatText(head.clone().add(new THREE.Vector3(0.9, -0.3, 0)), `-${Math.round(lostMs / 1000)}s ⏳`, 'lose');
  const b = cust[slot].bubble;
  b.classList.remove('shake');
  void b.offsetWidth;
  b.classList.add('shake');
}

function floatText(worldPos, text, cls = '') {
  const p = toScreen(worldPos);
  const el = document.createElement('div');
  el.className = 'float ' + cls;
  el.textContent = text;
  el.style.left = p.x + 'px';
  el.style.top = p.y + 'px';
  $('bubbles').appendChild(el);
  setTimeout(() => el.remove(), 1300);
}

// ---------------------------------------------------------------------------
// Events from Rust

const tut = { active: false, candy: false, lolly: false, trash: false, step: 0 };

function pump() {
  const ev = readEvents();
  const newIds = new Set();
  const after = [];
  for (let i = 0; i < ev.length; i += 4) {
    const [type, a, b, c] = [ev[i], ev[i + 1], ev[i + 2], ev[i + 3]];
    switch (type) {
      case EV.SPAWN:
        newIds.add(a);
        if (mode === 'play') sfx.spawn();
        break;
      case EV.MERGE: {
        newIds.add(a);
        after.push(() => {
          const it = items.get(a);
          if (!it) return;
          for (const id of [b, c]) flyAway(id, it.target, { dur: 0.16, arc: 0.3 });
          it.mesh.position.copy(it.target);
          it.pop = -0.12;
          burst(it.target.clone().setY(0.8));
          sfx.merge(KINDS[it.kind].tier);
          discover(it.kind);
        });
        break;
      }
      case EV.TRASH:
        flyAway(a, new THREE.Vector3(trash.position.x, 1.6, trash.position.z), { dur: 0.3, arc: 0.6 });
        lidOpen = 1;
        sfx.trash();
        break;
      case EV.SERVE: {
        const to = custHeadWorld(b, new THREE.Vector3()).setY(1.4);
        flyAway(a, to, { dur: 0.35, arc: 1.2 });
        cust[b].anim = 'bounce'; cust[b].t = 0;
        if (c === 1) tut.candy = true;
        if (c === 2) tut.lolly = true;
        sfx.serve();
        setTimeout(() => burst(to.clone()), 300);
        break;
      }
      case EV.ARRIVE:
        sfx.arrive();
        break;
      case EV.LEAVE: {
        const cc = cust[a];
        cc.anim = b ? 'happy' : 'angry';
        cc.t = 0;
        cc.wantsKey = '';
        const pos = custHeadWorld(a, new THREE.Vector3());
        if (b) { floatText(pos, `+${c} 🪙`, 'coin'); sfx.coins(); burst(pos.clone().setY(1.5), 20); }
        else { floatText(pos, '😠', 'angry'); sfx.angry(); playMad(); if (a === DELIVERY) toast(t('riderMissed')); else if (gameMode !== 2) toast(t('lostHeart')); }
        break;
      }
      case EV.DAY:
        sfx.day();
        if (gameMode === 2) toast(t('newDay', { d: a }), 2400);
        else after.push(() => openShop(a));
        break;
      case EV.OVER:
        after.push(() => gameOver(a, b));
        break;
      case EV.FULL:
        toast(t('full'));
        break;
      case EV.FAIL:
        if (a === 1) toast(t('noRecipe'));
        else if (a === 2) toast(t('noSpace'));
        else if (a === 3) toast(t('notWanted'));
        if (a !== 3) sfx.fail();
        break;
      case EV.MOVE:
        sfx.drop();
        break;
      case EV.WRONG: {
        const cc = cust[a];
        if (cc.anim === 'idle' || cc.anim === 'bounce' || cc.anim === 'annoyed') { cc.anim = 'annoyed'; cc.t = 0; }
        annoyedFx(a, b);
        sfx.annoyed();
        playMad();
        break;
      }
    }
  }
  sync(newIds);
  after.forEach((f) => f());
  if (tut.active) updateTutorial();
}

// ---------------------------------------------------------------------------
// Input: drag & drop

const raycaster = new THREE.Raycaster();
const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.18);
const ndc = new THREE.Vector2();
let drag = null;
let lidOpen = 0;

function worldAt(ev, out) {
  ndc.set((ev.clientX - VIEW.x) / VIEW.w * 2 - 1, -((ev.clientY - VIEW.y) / VIEW.h) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.ray.intersectPlane(plane, out);
}
function cellAt(p) {
  const x = Math.floor(p.x + COLS / 2), y = Math.floor(p.z + ROWS / 2);
  if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return null;
  return { x, y };
}

function customerAt(ev) {
  for (let i = 0; i < MAXC; i++) {
    if (!S || S[ST_CUST + i * CS] !== 1 || cust[i].anim === 'out' || cust[i].anim === 'gone') continue;
    const r = cust[i].bubble.getBoundingClientRect();
    if (ev.clientX >= r.left - 12 && ev.clientX <= r.right + 12 && ev.clientY >= r.top - 12 && ev.clientY <= r.bottom + 12) return i;
    const head = toScreen(_v.set(cust[i].home.x, 1.1, cust[i].home.z));
    const rad = Math.max(48, VIEW.h * 0.07);
    if (Math.hypot(ev.clientX - head.x, ev.clientY - head.y) < rad) return i;
  }
  return -1;
}
function overTrash(ev) {
  const p = toScreen(_v.set(trash.position.x, 0.6, trash.position.z));
  return Math.hypot(ev.clientX - p.x, ev.clientY - p.y) < Math.max(44, VIEW.h * 0.06);
}

const tmp = new THREE.Vector3();
canvas.addEventListener('pointerdown', (ev) => {
  unlockAudio();
  measure();
  if (mode !== 'play' && mode !== 'tutorial') return;
  if (drag) return;
  const p = worldAt(ev, tmp);
  if (!p) return;
  const c = cellAt(p);
  if (!c) return;
  const id = cells[c.y * COLS + c.x];
  const it = items.get(id);
  if (!id || !it) return;
  canvas.setPointerCapture(ev.pointerId);
  drag = { id, kind: it.kind, pointerId: ev.pointerId, off: it.mesh.position.clone().sub(p).setY(0), action: null };
  it.mesh.position.y = 0.9;
  sfx.pick();
  onDragMove(ev);
});

function onDragMove(ev) {
  if (!drag || ev.pointerId !== drag.pointerId) return;
  const it = items.get(drag.id);
  if (!it) { drag = null; return; }
  const p = worldAt(ev, tmp);
  if (!p) return;
  const center = p.clone().add(drag.off);
  it.mesh.position.lerp(new THREE.Vector3(center.x, 0.9, center.z), 0.6);
  const kd = KINDS[drag.kind];
  drag.action = null;
  hl.visible = false;
  const slot = customerAt(ev);
  if (slot >= 0) { drag.action = { type: 'serve', slot }; }
  else if (overTrash(ev)) { drag.action = { type: 'trash' }; }
  else {
    const c = cellAt(p);
    const other = c ? cells[c.y * COLS + c.x] : 0;
    if (other && other !== drag.id) {
      const o = items.get(other);
      const ok = X.gm_recipe(drag.kind, o.kind) >= 0;
      drag.action = { type: 'merge', other };
      showHl(o.x, o.y, KINDS[o.kind], ok ? 0xffe14d : 0xff5a5a);
    } else {
      const ax = Math.round(center.x + COLS / 2 - kd.w / 2);
      const ay = Math.round(center.z + ROWS / 2 - kd.h / 2);
      const ok = X.gm_can_fit(drag.kind, ax, ay, drag.id) === 1;
      if (ax >= 0 && ay >= 0 && ax + kd.w <= COLS && ay + kd.h <= ROWS) {
        drag.action = ok ? { type: 'move', x: ax, y: ay } : null;
        showHl(ax, ay, kd, ok ? 0x55ff88 : 0xff5a5a);
      }
    }
  }
  cust.forEach((c, i) => c.bubble.classList.toggle('target', drag.action?.type === 'serve' && drag.action.slot === i));
  lidOpen = drag.action?.type === 'trash' ? 1 : lidOpen;
}
function showHl(x, y, kd, color) {
  hl.visible = true;
  hl.material.color.setHex(color);
  hl.scale.set(kd.w - 0.06, kd.h - 0.06, 1);
  hl.position.set(x + kd.w / 2 - COLS / 2, 0.2, y + kd.h / 2 - ROWS / 2);
}

canvas.addEventListener('pointermove', onDragMove);
function endDrag(ev) {
  if (!drag || ev.pointerId !== drag.pointerId) return;
  const d = drag;
  drag = null;
  hl.visible = false;
  cust.forEach((c) => c.bubble.classList.remove('target'));
  const a = d.action;
  if (a) {
    if (a.type === 'serve') X.gm_serve(d.id, a.slot);
    else if (a.type === 'trash') X.gm_trash(d.id);
    else if (a.type === 'merge') X.gm_merge(d.id, a.other);
    else if (a.type === 'move') X.gm_move(d.id, a.x, a.y);
  } else {
    sfx.drop();
  }
  pump();
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);

// ---------------------------------------------------------------------------
// Tutorial

function countKind(k) {
  let n = 0;
  for (const it of items.values()) if (it.kind === k) n++;
  return n;
}
function startTutorial() {
  X.gm_init((Math.random() * 1e9) | 0, 1);
  X.gm_events_clear();
  clearBoard();
  Object.assign(tut, { active: true, candy: false, lolly: false, trash: false, step: 0 });
  setMode('tutorial');
  sync();
  for (const it of items.values()) it.pop = -Math.random() * 0.3;
  updateTutorial();
}
function updateTutorial() {
  let step;
  if (countKind(0) > 0) step = 1;
  else if (!tut.candy) step = 2;
  else if (!tut.lolly && countKind(2) === 0) step = 3;
  else if (!tut.lolly) step = 4;
  else if (!tut.trash && countKind(11) > 0) step = 5;
  else step = 6;
  if (step !== tut.step) {
    tut.step = step;
    $('tut-text').innerHTML = t('t' + step);
    $('tut-step').textContent = `${step}/6`;
    $('tut-go').classList.toggle('hidden', step !== 6);
    $('tut-skip').classList.toggle('hidden', step === 6);
    layout();
  }
}
function tutorialTargets() {
  const kinds = { 1: [0], 2: [1], 3: [1], 4: [2], 5: [11] }[tut.step] || [];
  const out = [];
  for (const it of items.values()) if (kinds.includes(it.kind)) out.push(it);
  return out;
}
// Recipe each kind comes from: [a, b] pairs.
const SOURCES = KINDS.map(() => []);
KINDS.forEach((kd, i) => { if (kd.next >= 0) SOURCES[kd.next].push([i, i]); });
for (const [a, b, r] of COMBOS) SOURCES[r].push([a, b]);

function updateMarks(now) {
  ringN = 0;
  cust.forEach((c) => c.bubble.classList.remove('pulse'));
  trash.scale.setScalar(1);
  const pulse = 1 + Math.sin(now * 6) * 0.07;
  if (tut.active && mode === 'tutorial' && !drag) {
    for (const it of tutorialTargets()) ring(it, RING_YELLOW, pulse);
    if (tut.step === 2 || tut.step === 4) cust[0].bubble.classList.add('pulse');
    if (tut.step === 5) trash.scale.setScalar(1 + Math.sin(now * 6) * 0.06);
  } else if (drag) {
    // Everything the dragged item can be mixed with.
    for (const [id, it] of items) {
      if (id !== drag.id && X.gm_recipe(drag.kind, it.kind) >= 0) ring(it, RING_YELLOW, pulse);
    }
  } else if ((mode === 'play' || mode === 'tutorial') && S) {
    // Customer orders: the dish itself, and the ingredients of known recipes.
    const ready = new Set(), parts = new Set();
    for (let i = 0; i < MAXC; i++) {
      const o = ST_CUST + i * CS;
      if (S[o] !== 1) continue;
      for (let j = 0; j < 3; j++) {
        const w = S[o + CW + j];
        if (w < 0 || S[o + CD + j]) continue;
        ready.add(w);
        // Ingredients of the dish, and what those are made of (2 levels).
        for (const [a, b] of SOURCES[w]) {
          for (const x of [a, b]) {
            parts.add(x);
            for (const [c, d] of SOURCES[x]) { parts.add(c); parts.add(d); }
          }
        }
      }
    }
    for (const it of items.values()) {
      if (ready.has(it.kind)) ring(it, RING_GREEN, pulse);
      else if (parts.has(it.kind)) ring(it, RING_GREEN, 1);
    }
  }
  rings.count = ringN;
  rings.instanceMatrix.needsUpdate = true;
  if (rings.instanceColor) rings.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Discovered recipes (saved in the browser)

const found = new Set(JSON.parse(localStorage.getItem('gm_found') || '[]'));
KINDS.forEach((kd, i) => { if (kd.tier === 1 && kd.cat !== 4) found.add(i); });
function discover(kind) {
  if (found.has(kind)) return;
  found.add(kind);
  localStorage.setItem('gm_found', JSON.stringify([...found]));
  toast(`${t('newRecipe')} <b>${ITEM_NAMES[kind][getLang()]}</b>`, 2200);
  $('book-btn').classList.add('badge');
  for (const c of cust) c.wantsKey = '';
}

// ---------------------------------------------------------------------------
// Menus & flow

function clearBoard() {
  for (const it of items.values()) scene.remove(it.mesh);
  items.clear();
  for (const d of dying) scene.remove(d.mesh);
  dying.length = 0;
  for (const c of cust) { c.anim = 'gone'; c.wantsKey = ''; c.holder.visible = false; }
}

function setMode(m) {
  mode = m;
  document.body.dataset.mode = m;
  $('store').classList.add('hidden');
  $('decor').classList.add('hidden');
  X.gm_set_paused(m === 'play' ? 0 : 1);
  $('menu').classList.toggle('hidden', m !== 'menu');
  $('pause').classList.toggle('hidden', m !== 'pause');
  $('over').classList.toggle('hidden', m !== 'over');
  $('shop').classList.toggle('hidden', m !== 'shop');
  $('tut').classList.toggle('hidden', m !== 'tutorial');
  if (m !== 'tutorial') tut.active = false;
  layout();
}

// ---------------------------------------------------------------------------
// End-of-day shop: spend coins on upgrades

const UP_ICONS = ['🪑', '🪴', '🚚', '💰', '❤️', '🥕'];
let shopDay = 2;
function openShop(day) {
  shopDay = day;
  setMode('shop');
  buildShop();
}
function buildShop() {
  readState();
  $('shop-title').textContent = t('shopTitle', { d: shopDay - 1 });
  $('shop-coins').textContent = String(S[0]);
  $('shop-go').textContent = t('shopGo', { d: shopDay });
  const list = $('shop-list');
  list.innerHTML = '';
  for (let u = 0; u < X.gm_up_count(); u++) {
    const lvl = X.gm_up_level(u), max = X.gm_up_max(u), cost = X.gm_up_cost(u);
    const row = document.createElement('div');
    row.className = 'up' + (cost < 0 ? ' maxed' : '');
    const ic = document.createElement('div'); ic.className = 'ic'; ic.textContent = UP_ICONS[u];
    const mid = document.createElement('div');
    const h = document.createElement('h4'); h.textContent = t('up' + u);
    const d = document.createElement('p');
    // Seats alternate: even levels add a seat, odd ones bring customers sooner.
    d.textContent = u === 0 ? t(cost < 0 ? 'up0m' : lvl % 2 === 1 ? 'up0d' : 'up0q') : t('up' + u + 'd');
    const dots = document.createElement('div'); dots.className = 'dots';
    dots.textContent = '●'.repeat(lvl) + '○'.repeat(max - lvl);
    mid.append(h, d, dots);
    const b = document.createElement('button');
    b.textContent = cost < 0 ? t('maxed') : `🪙 ${cost}`;
    b.disabled = cost < 0 || cost > S[0];
    b.addEventListener('click', () => {
      unlockAudio();
      if (X.gm_buy(u) === 0) { sfx.coins(); toast(t('bought'), 1000); buildShop(); updateHud(); }
      else sfx.fail();
    });
    row.append(ic, mid, b);
    list.appendChild(row);
  }
}

let gameMode = 0; // 0 normal, 2 sandbox
function newGame(m = gameMode) {
  gameMode = m === 2 ? 2 : 0;
  X.gm_init((Math.random() * 1e9) | 0, gameMode);
  X.gm_events_clear();
  clearBoard();
  setMode('play');
  sync();
}

function gameOver(coins, day) {
  const best = Math.max(coins, +(localStorage.getItem('gm_best') || 0));
  localStorage.setItem('gm_best', String(best));
  $('over-text').textContent = t('finalScore', { c: coins, d: day });
  $('over-best').textContent = `${t('best')}: ${best} 🪙`;
  setMode('over');
}

function buildBook() {
  const lang = getLang();
  const el = $('book-body');
  el.innerHTML = '';
  const help = document.createElement('p');
  help.className = 'help';
  help.textContent = t('bookHelp') + ' ' + t('sizes');
  el.appendChild(help);
  const cell = (k) => {
    const d = document.createElement('div');
    const kd = KINDS[k];
    if (k < 0 || !found.has(k)) {
      d.className = 'bk-item unknown';
      d.innerHTML = `<div class="q">?</div><span>???</span><small>${kd ? kd.w + '×' + kd.h : '&nbsp;'}</small>`;
      return d;
    }
    d.className = 'bk-item';
    d.innerHTML = `<img src="${THUMBS[k]}" alt="" draggable="false"><span>${ITEM_NAMES[k][lang]}</span><small>${kd.w}×${kd.h}</small>`;
    return d;
  };
  const sym = (s) => { const d = document.createElement('div'); d.className = 'bk-sym'; d.textContent = s; return d; };
  const total = KINDS.length;
  const count = KINDS.filter((_, i) => found.has(i)).length;
  const prog = document.createElement('p');
  prog.className = 'found';
  prog.textContent = t('discovered', { n: count, t: total });
  el.insertBefore(prog, help);
  for (const c of [0, 1, 2, 3, 5, 6]) {
    const start = KINDS.findIndex((kd) => kd.cat === c && kd.tier === 1);
    const h = document.createElement('h3');
    h.textContent = CATEGORY_NAMES[c][lang];
    el.appendChild(h);
    const row = document.createElement('div');
    row.className = 'bk-row';
    for (let tier = 0; tier < 5; tier++) {
      if (tier) row.appendChild(sym('×2 →'));
      row.appendChild(cell(start + tier));
    }
    el.appendChild(row);
  }
  const h = document.createElement('h3');
  h.textContent = t('combos');
  el.appendChild(h);
  for (const [a, b, r] of COMBOS) {
    const row = document.createElement('div');
    row.className = 'bk-row';
    const known = found.has(r);
    row.append(known ? cell(a) : cell(-1), sym('+'), known ? cell(b) : cell(-1), sym('='), cell(r));
    el.appendChild(row);
  }
  const tip = document.createElement('p');
  tip.className = 'help';
  tip.textContent = t('bookTip');
  el.appendChild(tip);
}

function recipeRows(k, out, seen, depth = 0) {
  const src = SOURCES[k][0];
  if (!src || seen.has(k) || depth > 4) return;
  seen.add(k);
  out.push([src[0], src[1], k]);
  recipeRows(src[0], out, seen, depth + 1);
  if (src[1] !== src[0]) recipeRows(src[1], out, seen, depth + 1);
}
let recipeReturnPaused = false;
function openRecipe(slot) {
  if (!S || S[ST_CUST + slot * CS] !== 1) return;
  const lang = getLang();
  const body = $('recipe-body');
  body.innerHTML = '';
  const icon = (k) => `<div class="bk-item"><img src="${THUMBS[k]}" alt="" draggable="false"><span>${ITEM_NAMES[k][lang]}</span></div>`;
  for (let j = 0; j < 3; j++) {
    const w = S[ST_CUST + slot * CS + CW + j];
    if (w < 0) continue;
    const h = document.createElement('h3');
    h.textContent = ITEM_NAMES[w][lang];
    body.appendChild(h);
    const rows = [];
    recipeRows(w, rows, new Set());
    if (!rows.length) { const p = document.createElement('p'); p.className = 'help'; p.textContent = t('basic'); body.appendChild(p); }
    // Show from the simplest step up to the dish.
    for (const [a, b, r] of rows.reverse()) {
      const row = document.createElement('div');
      row.className = 'bk-row';
      row.innerHTML = icon(a) + '<div class="bk-sym">+</div>' + icon(b) + '<div class="bk-sym">=</div>' + icon(r);
      body.appendChild(row);
    }
  }
  recipeReturnPaused = mode === 'play';
  if (recipeReturnPaused) X.gm_set_paused(1);
  $('recipe').classList.remove('hidden');
}
function closeRecipe() {
  $('recipe').classList.add('hidden');
  if (recipeReturnPaused && mode === 'play') X.gm_set_paused(0);
}

// ---------------------------------------------------------------------------
// Ingredient store: buy a basic ingredient; the price doubles with each buy
// of the day, up to 512 (Rust decides the price).

const CHAIN_CATS = [0, 1, 2, 3, 5, 6];
function openStore() {
  if (mode !== 'play') return;
  X.gm_set_paused(1);
  buildStore();
  $('store').classList.remove('hidden');
}
function buildStore() {
  readState();
  const lang = getLang();
  const price = X.gm_store_price();
  $('store-sub').textContent = t(gameMode === 2 ? 'storeFree' : 'storeSub');
  $('store-coins').textContent = String(S[0]);
  const list = $('store-list');
  list.innerHTML = '';
  CHAIN_CATS.slice(0, X.gm_open_chains()).forEach((cat) => {
    const kind = KINDS.findIndex((kd) => kd.cat === cat && kd.tier === 1);
    const el = document.createElement('div');
    el.className = 'st';
    const img = new Image(); img.src = THUMBS[kind]; img.alt = ''; img.draggable = false;
    const name = document.createElement('span'); name.textContent = ITEM_NAMES[kind][lang];
    const b = document.createElement('button');
    b.textContent = price ? `🪙 ${price}` : t('free');
    b.disabled = price > S[0];
    b.addEventListener('click', () => {
      unlockAudio();
      const r = X.gm_store_buy(cat);
      if (r > 0) { sfx.coins(); pump(); updateHud(); buildStore(); }
      else { sfx.fail(); toast(t(r === -2 ? 'noRoom' : 'poor'), 1400); }
    });
    el.append(img, name, b);
    list.appendChild(el);
  });
  // Delivery: unlock once per game, then call a rider (one at a time).
  const dp = X.gm_delivery_prices();
  const unlockCost = dp & 0xffff, callCost = dp >>> 16;
  const st = S[15];
  const el = document.createElement('div');
  el.className = 'st wide';
  const ic = document.createElement('span'); ic.className = 'ic'; ic.textContent = '🛵';
  const mid = document.createElement('div');
  const h = document.createElement('span'); h.textContent = t('delivery');
  const p = document.createElement('p'); p.textContent = st === 2 ? t('riderWaiting') : t('deliveryTip');
  mid.append(h, p);
  const b = document.createElement('button');
  const cost = st === 0 ? unlockCost : callCost;
  b.textContent = st === 2 ? '⏳' : `${t(st === 0 ? 'unlock' : 'callRider')} ${cost ? '🪙 ' + cost : t('free')}`;
  b.disabled = st === 2 || cost > S[0];
  b.addEventListener('click', () => {
    unlockAudio();
    const r = st === 0 ? X.gm_unlock_delivery() : X.gm_call_delivery();
    if (r === 0) { sfx.coins(); pump(); updateHud(); if (st !== 0) { closeStore(); return; } buildStore(); }
    else { sfx.fail(); toast(t('poor'), 1400); }
  });
  el.append(ic, mid, b);
  list.appendChild(el);
}

// ---------------------------------------------------------------------------
// Decor menu: buy café styles with coins (kept forever on this device).

let decorReturn = 'menu';
function openDecor() {
  decorReturn = mode;
  if (mode === 'play') X.gm_set_paused(1);
  buildDecor();
  $('decor').classList.remove('hidden');
}
function buildDecor() {
  readState();
  const inGame = mode === 'play' || mode === 'pause' || mode === 'shop';
  const coins = inGame ? S[0] : 0;
  $('decor-coins').textContent = String(coins);
  $('decor-sub').textContent = gameMode === 2 && inGame ? t('decorFree') : inGame ? t('decorSub') : t('decorMenu');
  const list = $('decor-list');
  list.innerHTML = '';
  THEMES.forEach((T, i) => {
    const el = document.createElement('div');
    el.className = 'th' + (i === THEME ? ' on' : '');
    const sw = document.createElement('div'); sw.className = 'sw';
    for (const c of [T.wall, T.awning[0], T.awning[1], T.body, T.floor[1], T.floor[2]]) {
      const k = document.createElement('i'); k.style.background = c; sw.appendChild(k);
    }
    const name = document.createElement('span'); name.textContent = t('th' + i);
    const b = document.createElement('button');
    const owned = ownedThemes.has(i) || (gameMode === 2 && inGame);
    const price = T.price;
    b.textContent = i === THEME ? t('inUse') : owned ? t('use') : `🪙 ${price}`;
    b.disabled = i === THEME || (!owned && (!inGame || coins < price));
    b.addEventListener('click', () => {
      unlockAudio();
      if (!owned) {
        if (!X.gm_spend(price)) { sfx.fail(); toast(t('poor'), 1400); return; }
        ownedThemes.add(i);
        localStorage.setItem('gm_themes', JSON.stringify([...ownedThemes]));
        sfx.coins();
        updateHud();
      }
      setTheme(i);
      buildDecor();
      if (mode === 'shop') buildShop();
    });
    el.append(sw, name, b);
    list.appendChild(el);
  });
}
function closeDecor() {
  $('decor').classList.add('hidden');
  if (decorReturn === 'play' && mode === 'play') X.gm_set_paused(0);
}
function closeStore() {
  $('store').classList.add('hidden');
  if (mode === 'play') X.gm_set_paused(0);
}

let bookReturn = 'menu';
function openBook() {
  bookReturn = mode;
  $('book-btn').classList.remove('badge');
  if (mode === 'play') X.gm_set_paused(1);
  buildBook();
  $('book').classList.remove('hidden');
}
function closeBook() {
  $('book').classList.add('hidden');
  if (bookReturn === 'play') X.gm_set_paused(0);
}

function applyTexts() {
  document.querySelectorAll('[data-t]').forEach((el) => { el.innerHTML = t(el.dataset.t); });
  $('lang').textContent = t('lang');
  $('m-lang').textContent = getLang() === 'es' ? 'English' : 'Español';
  $('sound').textContent = isMuted() ? '🔇' : '🔊';
  $('p-sound').textContent = (isMuted() ? '🔇 ' : '🔊 ') + t('sound');
  $('m-sound').textContent = (isMuted() ? '🔇 ' : '🔊 ') + t(isMuted() ? 'soundOff' : 'soundOn');
  $('p-lang').textContent = getLang() === 'es' ? 'English' : 'Español';
  const vt = (voicesEnabled() ? '🗣️ ' : '🤐 ') + t(voicesEnabled() ? 'voicesOn' : 'voicesOff');
  $('p-voices').textContent = vt;
  $('m-voices').textContent = vt;
  for (const c of cust) c.wantsKey = '';
  Object.keys(hudCache).forEach((k) => delete hudCache[k]);
  if (tut.active) { tut.step = 0; updateTutorial(); }
  if (!$('book').classList.contains('hidden')) buildBook();
  $('best').textContent = `${t('best')}: ${localStorage.getItem('gm_best') || 0} 🪙`;
  $('ver').textContent = 'v __BUILD__';
  if (mode === 'shop') buildShop();
  if (!$('store').classList.contains('hidden')) buildStore();
  if (!$('decor').classList.contains('hidden')) buildDecor();
}

function toggleLang() { setLang(getLang() === 'es' ? 'en' : 'es'); applyTexts(); }

const on = (id, fn) => $(id).addEventListener('click', (e) => { unlockAudio(); fn(e); });
on('m-play', () => (localStorage.getItem('gm_tut_done') ? newGame(0) : startTutorial()));
on('m-sandbox', () => newGame(2));
on('shop-go', () => { X.gm_close_shop(); toast(t('newDay', { d: shopDay }), 2000); setMode('play'); });
on('m-tut', startTutorial);
on('m-book', openBook);
on('m-lang', toggleLang);
on('lang', toggleLang);
on('book-btn', openBook);
on('store-btn', openStore);
on('m-decor', openDecor);
on('p-decor', openDecor);
on('shop-decor', openDecor);
on('decor-close', closeDecor);
on('store-close', closeStore);
on('book-close', closeBook);
on('recipe-close', closeRecipe);
on('sound', () => { setMuted(!isMuted()); applyTexts(); });
on('pause-btn', () => { if (mode === 'play') setMode('pause'); else if (mode === 'tutorial') setMode('menu'); });
on('p-resume', () => setMode('play'));
on('p-sound', () => { setMuted(!isMuted()); applyTexts(); });
on('m-sound', () => { setMuted(!isMuted()); unlockAudio(); applyTexts(); });
on('p-lang', toggleLang);
const toggleVoices = () => { setVoices(!voicesEnabled()); unlockAudio(); applyTexts(); };
on('p-voices', toggleVoices);
on('m-voices', toggleVoices);
on('p-restart', () => newGame());
on('p-menu', () => setMode('menu'));
on('o-again', () => newGame());
on('o-menu', () => setMode('menu'));
on('tut-skip', () => { localStorage.setItem('gm_tut_done', '1'); newGame(); });
on('tut-go', () => { localStorage.setItem('gm_tut_done', '1'); newGame(); toast(t('start')); });

document.addEventListener('visibilitychange', () => {
  if (document.hidden && mode === 'play') setMode('pause');
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!$('decor').classList.contains('hidden')) closeDecor();
    else if (!$('store').classList.contains('hidden')) closeStore();
    else if (!$('recipe').classList.contains('hidden')) closeRecipe();
    else if (!$('book').classList.contains('hidden')) closeBook();
    else if (mode === 'play') setMode('pause');
    else if (mode === 'pause') setMode('play');
  }
});

// ---------------------------------------------------------------------------
// Main loop

let last = performance.now();
let tickAcc = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (document.hidden) { last = now; return; }
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (mode === 'play') {
    tickAcc += dt * 1000;
    const ms = Math.floor(tickAcc);
    if (ms > 0) {
      tickAcc -= ms;
      try { X.gm_tick(ms); } catch (e) { console.error(e); toast('⚠️ ' + e.message); setMode('pause'); }
    }
    pump();
  }
  const secs = now / 1000;
  updateItems(dt);
  updateCustomers(dt, secs);
  updateParticles(dt);
  updateMarks(secs);
  lidOpen = Math.max(0, lidOpen - dt * 2.5);
  trashLid.rotation.x = -lidOpen * 0.9;
  updateHud();
  frameNo++;
  if (moving || frameNo % 8 === 0) renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  adapt(now, dt);
}

// Adaptive quality: if frames are slow, lower resolution, then drop shadows.
let frameNo = 0, slowSince = 0, quality = 2, fpsEl = null, fpsAcc = 0, fpsN = 0;
const GPU = (() => {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
})();
// Browser without hardware acceleration: start at the lowest quality.
if (/swiftshader|llvmpipe|software|basic render/i.test(GPU)) {
  quality = 0;
  renderer.setPixelRatio(0.75);
  renderer.shadowMap.enabled = false;
  console.warn('Software WebGL detected; hardware acceleration is off in this browser.');
}
if (/[?&]fps/.test(location.search)) {
  fpsEl = document.createElement('div');
  fpsEl.style.cssText = 'position:fixed;left:6px;bottom:6px;background:#0008;color:#fff;font:12px monospace;padding:3px 6px;border-radius:6px;z-index:9';
  document.body.appendChild(fpsEl);
}
function adapt(now, dt) {
  if (fpsEl) {
    fpsAcc += dt; fpsN++;
    if (fpsAcc > 0.5) { fpsEl.textContent = `${(fpsN / fpsAcc).toFixed(0)} fps q${quality} ${GPU.slice(0, 60)}`; fpsAcc = 0; fpsN = 0; }
  }
  if (!document.hasFocus() || quality === 0) { slowSince = 0; return; }
  if (dt > 0.028) {
    if (!slowSince) slowSince = now;
    if (now - slowSince > 1500) {
      slowSince = 0;
      quality--;
      if (quality === 1) renderer.setPixelRatio(Math.min(1, renderer.getPixelRatio() * 0.75));
      if (quality === 0) { renderer.shadowMap.enabled = false; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
      layout();
    }
  } else slowSince = 0;
}

// ---------------------------------------------------------------------------
// Boot

renderThumbnails();
layout();
addEventListener('resize', layout);
if (window.visualViewport) visualViewport.addEventListener('resize', layout);
if (window.ResizeObserver) new ResizeObserver(() => layout()).observe(canvas);
addEventListener('orientationchange', () => setTimeout(layout, 300));
applyTexts();
// A board in the background of the title screen.
X.gm_init((Math.random() * 1e9) | 0, 0);
X.gm_events_clear();
setMode('menu');
sync();
document.body.classList.add('ready');
requestAnimationFrame(frame);

// Small hook for automated checks.
window.__gm = { renderer, scene, bench(n = 30) { const gl = renderer.getContext(); const px = new Uint8Array(4); const t = performance.now(); for (let i = 0; i < n; i++) { renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); } gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return (performance.now() - t) / n; }, X, items, cust, KINDS, trashScreen: () => toScreen(_v.set(trash.position.x, 0.6, trash.position.z)), state: () => S, get mode() { return mode; }, startTutorial, newGame, camera, cells, pump };
