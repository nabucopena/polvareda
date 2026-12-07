import * as THREE from 'three';
import { clamp, smoothstep } from './noise.js';
import { CarSim } from './carSim.js';
import { CarView } from './carView.js';
import { AUX } from './auxLights.js';
import { HF, hfDensityAt, fogBankAt } from './heightFog.js';
import { VEHICLES, vehicleById } from './vehicles.js';
import { makeSky, Dust, DustCloud } from './effects.js';
import { buildNotes, noteHtml, gapText } from './pacenotes.js';
import { ReplayRecorder, sampleCar, placeTvCameras } from './replay.js';
import { Animals } from './animals.js';
import { Input, ACTIONS, keyName } from './input.js';
import { EngineAudio } from './audio.js';
import { Race, fmt } from './race.js';
import { collideCars } from './collide.js';
import { Bot } from './bot.js';
import { buildPuddles } from './puddles.js';
import { Crowd } from './crowd.js';
import { Quality } from './quality.js';
import { Session, RemoteCar, COLORS, LOCAL_TEST, transport } from './mp.js';
import { RELAY_URL } from './netconfig.js';
import { VISIBLE_TRACKS as TRACKS, trackById } from './worlds/index.js';

const DT = 1 / 120; // paso fijo de física
const $ = (id) => document.getElementById(id);

const race = new Race();
const quality = new Quality();
let W = null; // mundo cargado: { track, terrain, colliders, group, theme, ... }

// ---------- Render ----------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.settings.antialias, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xecd9b8, 150, 750);
const sky = makeSky(0xecd9b8, 0x5f9ad8);
scene.add(sky);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 1600);

const hemi = new THREE.HemisphereLight(0xcfe3ff, 0xb38a5c, 1.35);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff0d8, 2.5);
const SUN_OFFSET = new THREE.Vector3(90, 140, 50);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 10, far: 400 });
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);

// ---------- Noche: estrellas, luna y faros ----------
let night = false;
let fogOn = true; // niebla y nubes: la preferencia propia; en una sala, la que eligió el anfitrión
const stars = (() => {
  const N = 1800, pos = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) {
    const u = Math.random(), th = Math.random() * Math.PI * 2, y = 0.06 + u * 0.94; // sólo arriba del horizonte
    const r = Math.sqrt(1 - y * y);
    pos.set([Math.cos(th) * r * 1100, y * 1100, Math.sin(th) * r * 1100], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xdfe6ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false }));
  pts.renderOrder = -1;
  pts.frustumCulled = false;
  pts.visible = false;
  return pts;
})();
scene.add(stars);
// Faros con el reparto de luz de un faro real (reglamento europeo ECE R112, para manejar por la
// derecha). Cada foco proyecta una "máscara" con la intensidad en cada dirección:
// - Bajas: corte nítido 0,57° por debajo del horizonte (apuntado al 1 %) del lado de los que vienen de
//   frente; del lado derecho el corte sube a 15° (alumbra la banquina y los carteles más lejos). El
//   punto más fuerte (~18.000 cd por faro) queda 1–2° abajo y a la derecha, y un abanico ancho y débil
//   alumbra los costados cerca del auto. Arriba del corte, casi nada (≤ 300 cd: no encandila).
// - Altas: haz centrado, sin corte, ~45.000 cd por faro (halógenas), angosto: alcanza 150–200 m.
//   Se suman a las bajas (las bajas quedan prendidas).
// La luz cae con el cuadrado de la distancia, como la real.
const DEG = 180 / Math.PI;
function beamCookie(fn, half, N = 256) {
  const data = new Uint8Array(N * N * 4), vals = new Float32Array(N * N);
  const t = Math.tan(half);
  let max = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const th = ((2 * (i + 0.5)) / N - 1) * t, tv = ((2 * (j + 0.5)) / N - 1) * t;
    const v = fn(Math.atan(th) * DEG, Math.atan(tv / Math.sqrt(1 + th * th)) * DEG); // grados: h + derecha, v + arriba
    vals[j * N + i] = v;
    max = Math.max(max, v);
  }
  for (let k = 0; k < N * N; k++) {
    const c = Math.round(255 * Math.sqrt(vals[k] / max)); // raíz: más resolución en lo débil
    data[k * 4] = data[k * 4 + 1] = data[k * 4 + 2] = c; data[k * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, N);
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  // en el shader se usa lineal: la raíz se deshace con un color "sRGB" aproximado (γ 2)
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const g2 = (x, s) => Math.exp(-((x / s) ** 2));
const LOW_PATTERN = (h, v) => {
  const cut = h <= 0 ? -0.57 : Math.min(-0.57 + h * 0.268, 1.0); // tan 15° = 0,268
  const below = g2(h - 1.5, 4.5) * g2(v + 1.4, 1.1) + 0.4 * g2(h, 11) * g2(v + 2.2, 2.2) + 0.16 * g2(h, 28) * g2(v + 5, 5);
  const k = Math.min(1, Math.max(0, (cut + 0.2 - v) / 0.5)), e = k * k * (3 - 2 * k);
  return below * e + 0.015 * g2(h, 20) * (1 - e) * (v < 8 ? 1 : 0);
};
const HIGH_PATTERN = (h, v) => g2(h, 4.5) * g2(v, 2) + 0.25 * g2(h, 13) * g2(v + 1, 4);
const LOW_HALF = 0.72, HIGH_HALF = 0.36; // medio ángulo de cada máscara (rad)
const lowCookie = beamCookie(LOW_PATTERN, LOW_HALF, 512), highCookie = beamCookie(HIGH_PATTERN, HIGH_HALF, 256);
// Haces de las auxiliares: largo alcance (un lápiz un poco más abierto que las altas), antiniebla (muy
// ancho y chato, cortado arriba: no ilumina la niebla de enfrente) y de techo (ancho y largo, de arriba)
const AUX_BEAMS = {
  drive: { half: 0.4, cookie: beamCookie((h, v) => g2(h, 4) * g2(v + 0.3, 1.0) + 0.25 * g2(h, 10) * g2(v + 0.8, 1.6), 0.4, 256) }, // todo cerca del horizonte: alumbra lejos, no el piso de adelante
  fog: { half: 1.0, cookie: beamCookie((h, v) => { const k = Math.min(1, Math.max(0, (-1.5 - v) / 1.2)); return g2(h, 32) * g2(v + 4.5, 3.5) * k * k * (3 - 2 * k); }, 1.0, 256) },
  flood: { half: 0.8, cookie: beamCookie((h, v) => g2(h, 18) * g2(v + 0.8, 1.8) + 0.2 * g2(h, 32) * g2(v + 3, 3), 0.8, 256) },
};
// Intensidad máxima por faro (candelas) de cada auto. El trophy truck lleva además una barra de luces.
const BEAM_CD = { c10: { low: 18000, high: 42000 }, niva: { low: 18000, high: 45000 }, falcon: { low: 20000, high: 50000 }, c3cv: { low: 14000, high: 34000 }, r12: { low: 18000, high: 45000 }, p504: { low: 20000, high: 52000 }, d1500: { low: 18000, high: 44000 }, torino: { low: 20000, high: 50000 }, bus: { low: 16000, high: 38000 }, unimog: { low: 16000, high: 38000 }, truck: { low: 26000, high: 160000 } };
const CD_TO_GAME = 0.18; // de candelas a la escala de luz del juego (calibrado a ojo con la noche)
// Luces: L recorre apagadas → posición → bajas; K prende/apaga las altas. Los focos existen siempre
// (cantidad fija: no se recompilan los materiales); sólo cambia su intensidad.
const headlights = [];
for (const x of [-1, 1]) for (const kind of ['low', 'high']) {
  const l = new THREE.SpotLight(0xfff3dc, 0, 0, kind === 'low' ? LOW_HALF : HIGH_HALF, 0.08, 2);
  l.map = kind === 'low' ? lowCookie : highCookie;
  Object.assign(l.userData, { x, kind });
  l.visible = false;
  headlights.push(l);
}
for (const x of [-1, 1]) { // auxiliares: un foco por lado (suma las lámparas de ese lado)
  const l = new THREE.SpotLight(0xfff3dc, 0, 0, AUX_BEAMS.drive.half, 0.08, 2);
  l.map = AUX_BEAMS.drive.cookie;
  Object.assign(l.userData, { x, kind: 'aux' });
  headlights.push(l);
}
// faros de los demás: tres focos que se reparten entre los autos más cercanos (cantidad fija de
// luces: no se recompilan los materiales cuando alguien entra o sale de la sala)
const remoteBeams = [0, 1, 2].map(() => {
  const l = new THREE.SpotLight(0xfff1d6, 0, 230, 0.5, 0.6, 0.5);
  l.visible = false;
  scene.add(l, l.target);
  return l;
});
const _beamList = [];
function updateRemoteBeams() {
  if (!night) return;
  _beamList.length = 0;
  for (const r of remotes.values()) {
    if (!r.view.object.visible) continue;
    const p = r.view.root.matrixWorld.elements;
    const d = (p[12] - camera.position.x) ** 2 + (p[14] - camera.position.z) ** 2;
    if (d < 300 * 300) _beamList.push([d, r]);
  }
  _beamList.sort((a, b) => a[0] - b[0]);
  remoteBeams.forEach((l, k) => {
    const r = _beamList[k]?.[1];
    if (!r) { l.intensity = 0; return; }
    r.view.root.updateWorldMatrix(true, false); // posición de este cuadro (no la del anterior)
    const m = r.view.root.matrixWorld;
    const [, ly, lz] = LAMPS[r.view.spec.model] || LAMPS.truck;
    const st = r.car.lamps || { lights: 2, high: false };
    l.position.set(0, ly, lz).applyMatrix4(m);
    l.target.position.set(0, st.high || st.aux ? ly - 0.6 : ly - 2.2, st.high || st.aux ? 140 : 60).applyMatrix4(m);
    l.target.updateMatrixWorld();
    l.intensity = (st.lights >= 2 ? (st.high ? 14 : 8) : 0) + (st.aux ? 16 : 0);
  });
}
// posición de los faros en cada auto: [x, y, z]
const LAMPS = { c10: [0.72, 0.88, 2.02], niva: [0.6, 0.83, 1.72], falcon: [0.715, 0.6, 2.15], c3cv: [0.49, 0.86, 1.45], truck: [0.72, 1.22, 2.6], r12: [0.52, 0.63, 1.9], p504: [0.6, 0.675, 2.1], d1500: [0.61, 0.62, 1.93], torino: [0.62, 0.63, 2.15], bus: [0.75, 0.86, 4.8], unimog: [0.83, 1.11, 1.79] };
function attachHeadlights() {
  if (!view) return;
  for (const l of headlights) view.body.add(l, l.target);
  beamKey = null;
}
/** Apunta y prende los faros propios según el auto y las luces elegidas (sólo de noche alumbran). */
let beamKey = null;
function updateMyBeams() {
  if (!view) return;
  const key = view.spec.model + sim.lights + sim.highBeam + night + !!sim.aux;
  if (key === beamKey) return;
  beamKey = key;
  const [lx, ly, lz] = LAMPS[view.spec.model] || LAMPS.truck;
  const cd = BEAM_CD[view.spec.model] || BEAM_CD.truck;
  const on = night && sim.lights >= 2;
  const A = AUX[view.spec.model];
  for (const l of headlights) {
    if (l.userData.kind === 'aux') {
      if (!A) { l.intensity = 0; continue; }
      const side = A.lamps.filter((p) => Math.sign(p[0]) === l.userData.x);
      const ax = side.reduce((t, p) => t + p[0], 0) / side.length, ay = side[0][1], az = side[0][2] + 0.1;
      const B = AUX_BEAMS[A.beam];
      l.map = B.cookie; l.angle = B.half;
      l.color.set(A.color ?? 0xfff3dc);
      l.position.set(ax, ay, az);
      l.target.position.set(ax, ay, az + 50);
      l.intensity = night && sim.aux ? A.cd * CD_TO_GAME : 0;
      continue;
    }
    const x = l.userData.x * lx; // + izquierda, − derecha
    l.position.set(x, ly, lz);
    l.target.position.set(x, ly, lz + 50); // derecho y horizontal: la máscara ya trae el apuntado
    const high = l.userData.kind === 'high';
    l.intensity = on && (!high || sim.highBeam) ? cd[l.userData.kind] * CD_TO_GAME : 0;
  }
}
/** Luces del auto propio: L recorre apagadas → posición → bajas; K altas. */
function cycleLights(high) {
  if (high) { sim.highBeam = !sim.highBeam; if (sim.highBeam && sim.lights < 2) sim.lights = 2; }
  else { sim.lights = (sim.lights + 1) % 3; if (sim.lights < 2) sim.highBeam = false; }
  toast(sim.lights === 0 ? 'Luces apagadas' : sim.lights === 1 ? 'Luces de posición' : sim.highBeam ? 'Luces altas' : 'Luces bajas');
}

const dust = new Dust();
scene.add(dust.points);
const cloud = new DustCloud(2600); // nubes de polvo que quedan colgadas detrás de los autos
scene.add(cloud.points);
const smoke = new Dust(500, 0x3b3a39); // humo del motor dañado
scene.add(smoke.points);
const splash = new Dust(500, 0xe4f1f7); // salpicaduras al cruzar agua
scene.add(splash.points);

// Llovizna: rayitas que caen en una caja alrededor de la cámara
const RAIN_N = 1400;
const rain = (() => {
  const pos = new Float32Array(RAIN_N * 6);
  for (let i = 0; i < RAIN_N; i++) { const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60; pos.set([x, y, z, x + 0.05, y - 0.7, z], i * 6); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.LineBasicMaterial({ color: 0xc8d4dc, transparent: true, opacity: 0, depthWrite: false });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.visible = false;
  return { lines, pos, mat };
})();
scene.add(rain.lines);
const weatherNow = { fog: 0, rain: 0, wind: 0 };
let mist = 0; // cuánto moja la nube o el banco de niebla donde está el auto (0–1)

// ---------- Autos ----------
const sim = new CarSim(null);
sim.signal = 0; sim.hazard = false;
let wiperMode = 0; // limpiaparabrisas: 0 parado · 1 lento · 2 rápido
sim.assist = localStorage.getItem('polvareda.assist') !== '0';
let view = null;
const remotes = new Map(); // id -> { car: RemoteCar, view: CarView }
const hex = (css) => parseInt(css.slice(1), 16);
const accentFor = (css) => (css === '#f2f2f2' ? 0x2a2a2e : 0xf2efe8);
const numberFor = (css) => [7, 21, 3, 88, 12, 44, 9, 1][Math.max(0, COLORS.indexOf(css))];

let myCarColor = null, myCarId = null;
function setMyCar(color, carId = prefs.car) {
  if (view && color === myCarColor && carId === myCarId) return;
  myCarColor = color;
  if (carId !== myCarId) { myCarId = carId; sim.manual = !!vehicleById(carId).drive; sim.setSpec(vehicleById(carId)); sim.centerLock = sim.lowRange = sim.axleLock = false; queueMicrotask(renderHelp); }
  const old = view;
  if (old) { scene.remove(old.object); old.dispose(); }
  view = new CarView(hex(color), accentFor(color), numberFor(color), sim.spec);
  attachHeadlights();
  attachInnerMirror();
  view.setBlobShadow(!quality.settings.shadows);
  scene.add(view.object);
}

function ensureRemote(id) {
  let r = remotes.get(id);
  const p = session?.players.get(id);
  if (r && p && r.carId !== (p.car || 'truck')) { removeRemote(id); r = null; } // cambió de auto
  if (r) return r;
  if (!p || !W) return null;
  const spec = vehicleById(p.car);
  const v = new CarView(hex(p.color), accentFor(p.color), numberFor(p.color), spec);
  v.setName(p.name, p.color);
  v.setBlobShadow(!quality.settings.shadows);
  scene.add(v.object);
  r = { car: new RemoteCar(W.terrain, () => (session ? session.hostNow() : performance.now())), view: v, carId: spec.id };
  r.car.spec = spec; // (el peso, para el polvo)
  r.car.onHorn = (on) => remoteHornAt(id, on);
  r.car.spec = spec; // medidas y peso para los choques
  remotes.set(id, r);
  return r;
}

/** Bocina de otro auto: volumen según la distancia y paneo según de qué lado está. */
function remoteHornAt(id, on) {
  const r = remotes.get(id);
  if (!r) return;
  const p = r.view.root.position;
  const dx = p.x - camera.position.x, dz = p.z - camera.position.z, d = Math.hypot(dx, dz);
  camera.getWorldDirection(_hv);
  const pan = d > 0.1 ? (-_hv.z * dx + _hv.x * dz) / d : 0; // + a la derecha de la cámara
  audio.remoteHorn(id, on && mode !== 'menu', Math.min(1, 14 / (d + 4)), pan);
}
const _hv = new THREE.Vector3();

function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.view.object);
  r.view.dispose();
  remotes.delete(id);
  audio.remoteHorn(id, false, 0, 0, true);
}

// ---------- Charcos (sólo en el asfalto, se ven y se notan cuando llueve) ----------
let puddleMesh = null;
// el agua quieta refleja el cielo: de día se ve clara y brillante, de noche negra
const puddleMat = new THREE.MeshBasicMaterial({ color: 0xc4ccd4, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
function setupPuddles() {
  if (puddleMesh) { scene.remove(puddleMesh); puddleMesh.geometry.dispose(); puddleMesh = null; }
  const tr = W.track, T = W.terrain;
  if (!W.puddles) W.puddles = buildPuddles(tr, (i) => T.surfaceAt?.(tr.x[i], tr.z[i])?.kind === 'asfalto');
  const P = W.puddles;
  sim.waterFilm = P.filmAt;
  // se ve donde hay más de ~1 mm de agua: una franja por charco, con los bordes esfumados
  const pos = [], col = [], idx = [];
  const VIS = 1;
  for (let i = 0; i < tr.n - 1; i++) {
    if (P.depth[i] <= VIS || P.depth[i + 1] <= VIS) continue;
    const base = pos.length / 3;
    for (const j of [i, i + 1]) {
      const e = P.width[j] * Math.sqrt(1 - VIS / P.depth[j]);
      for (const [k, a] of [[-1, 0], [-0.55, 1], [0.55, 1], [1, 0]]) {
        const off = P.side[j] + k * e;
        const x = tr.x[j] + tr.tz[j] * off, z = tr.z[j] - tr.tx[j] * off;
        pos.push(x, T.heightAt(x, z) + 0.04, z);
        col.push(1, 1, 1, a * Math.min(1, (P.depth[j] - VIS) / 1.5)); // las puntas, más finitas
      }
    }
    for (let c = 0; c < 3; c++) idx.push(base + c, base + 4 + c, base + c + 1, base + c + 1, base + 4 + c, base + 5 + c);
  }
  if (!idx.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  puddleMesh = new THREE.Mesh(g, puddleMat);
  puddleMesh.renderOrder = 1;
  puddleMesh.visible = false;
  scene.add(puddleMesh);
}
function updatePuddles() {
  const w = sim.wet || 0;
  if (puddleMesh) {
    puddleMesh.visible = w > 0.08;
    puddleMat.opacity = clamp((w - 0.08) * 1.2, 0, night ? 0.85 : 0.6);
    puddleMat.color.setHex(night ? 0x0a0c0f : 0xc4ccd4);
  }
}

// ---------- Piloto automático de referencia (sólo en práctica) ----------
let bot = null, botView = null, myPass = null;
function removeBot() {
  if (botView) { scene.remove(botView.object); botView.dispose(); }
  bot = botView = null;
}
function setupBot() {
  removeBot();
  if (!prefs.bot || mode !== 'solo' || !W) return;
  const color = myCarColor === '#f2f2f2' ? COLORS[1] : '#f2f2f2';
  bot = new Bot(W, sim.spec);
  bot.sim.waterFilm = W.puddles?.filmAt;
  const g = gridSpot(1, 2);
  bot.reset(g.x, g.z, g.yaw, g.i, race.laps || 1);
  botView = new CarView(hex(color), accentFor(color), 0, sim.spec);
  botView.setName('Automático', '#d8d8d8');
  botView.setBlobShadow(!quality.settings.shadows);
  scene.add(botView.object);
  myPass = new Float32Array(W.track.n).fill(-1);
}
/** Diferencia con el automático para el tablero (tramos de una pasada) o en qué vuelta va. */
function botHtml() {
  if (!bot) return '';
  if (bot.done && race.state !== 'finished') return `<div class="dim">Automático: llegó en ${fmt(bot.finishTime)}</div>`;
  if (!race.open) return `<div class="dim">Automático: vuelta ${Math.min(race.laps, Math.floor(bot.prog / W.track.n) + 1)}/${race.laps}</div>`;
  if (race.state !== 'racing') return '';
  const pi = Math.round(race.lastT), mine = pi - bot.i0;
  if (bot.prog >= mine) {
    const tb = bot.passT[pi];
    return tb >= 0 ? `<div class="dim">Automático adelante: ${(race.time - tb).toFixed(1)} s</div>` : '';
  }
  const tp = myPass[bot.idx];
  return tp >= 0 ? `<div class="dim">Automático atrás: ${(race.time - tp).toFixed(1)} s</div>` : '';
}

function gridSpot(slot, count) {
  const tr = W.track;
  const row = Math.floor(slot / 2), col = slot % 2;
  const i = tr.open ? Math.max(0, W.startIndex - row * 5) : tr.wrap(W.startIndex - row * 5);
  const lat = count > 1 ? (col ? 2.4 : -2.4) : 0;
  return {
    x: tr.x[i] + tr.tz[i] * lat,
    z: tr.z[i] - tr.tx[i] * lat,
    yaw: Math.atan2(tr.tx[i], tr.tz[i]),
    i,
  };
}

// ---------- Carga de pistas ----------
let loadToken = 0;
const themeBase = { fogColor: new THREE.Color(), mistColor: new THREE.Color(), zenith: new THREE.Color() };

let loading = null; // { id, promise }: si ya se está cargando esa pista, no empezar otra vez
function loadWorld(id) {
  const def = trackById(id);
  if (W && W.id === def.id && !loading) return Promise.resolve(W);
  if (loading && loading.id === def.id) return loading.promise;
  const promise = doLoadWorld(def).finally(() => { if (loading?.promise === promise) loading = null; });
  loading = { id: def.id, promise };
  return promise;
}

async function doLoadWorld(def) {
  const token = ++loadToken;
  $('loadingText').textContent = 'Cargando ' + def.name + '…';
  $('loading').style.display = 'flex';
  await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30))); // que se vea el cartel
  let world;
  try {
    world = await def.load();
  } catch (e) {
    $('loading').style.display = 'none';
    toast('No se pudo cargar la pista: ' + e.message);
    throw e;
  }
  if (token !== loadToken) { // se pidió otra pista mientras cargaba: descartar sin romper lo compartido
    if (world.shares && W && world.shares === W.shares) world.disposeOwn(); else if (world !== W) world.dispose();
    return W;
  }
  if (W) {
    scene.remove(W.group);
    // tramos de la misma pista: no destruir lo compartido (terreno, escenario)
    if (world.shares && world.shares === W.shares) W.disposeOwn(); else W.dispose();
  }
  W = world;
  scene.add(W.group);
  sim.terrain = W.terrain;
  sim.colliders = W.colliders;
  sim.altitude0 = W.altitude ?? 0; // metros sobre el mar donde la pista tiene altura 0
  sim.track = W.track;
  setupPuddles();
  W.colliders.onHit = (v) => { cam.shake = Math.max(cam.shake, Math.min(0.5, v * 0.04)); };
  for (const r of remotes.values()) r.car.terrain = W.terrain;
  race.setWorld(W);
  applyTheme();
  buildMinimap();
  applyQuality(quality.settings);
  $('credit').textContent = W.credit || '';
  for (const sel of [$('trackSel'), $('lobbyTrack')]) sel.value = W.id;
  showTrackDesc();
  $('loading').style.display = 'none';
  return W;
}

/** Colores del cielo y las luces de la pista, de día o de noche. */
const NIGHT = { horizon: 0x05070c, zenith: 0x010205, hemiSky: 0x3a4a6a, hemiGround: 0x0c0b09, moon: 0x9fb2dd, mist: 0x0e1115, fogGray: 0x15181c, skyGray: 0x07090c, dust: 0x2c2823, smoke: 0x0e0e0e, splash: 0x30363c };
const DAY_DUST = { dust: 0xd9bd92, smoke: 0x3b3a39, splash: 0xe4f1f7 };
function applyTheme() {
  if (!W) return;
  const t = W.theme;
  themeBase.fogColor.set(night ? NIGHT.horizon : t.horizon);
  if (t.mist) themeBase.mistColor.set(night ? NIGHT.mist : t.mist.color);
  scene.fog.color.copy(themeBase.fogColor);
  sky.material.uniforms.horizon.value.copy(themeBase.fogColor);
  themeBase.zenith.set(night ? NIGHT.zenith : t.zenith);
  sky.material.uniforms.zenith.value.copy(themeBase.zenith);
  hemi.color.set(night ? NIGHT.hemiSky : t.hemiSky);
  hemi.groundColor.set(night ? NIGHT.hemiGround : t.hemiGround);
  sun.color.set(night ? NIGHT.moon : t.sun);
  _fogGray.set(night ? NIGHT.fogGray : 0xc5ccd1);
  _skyGray.set(night ? NIGHT.skyGray : 0x9aa3aa);
  const P = night ? NIGHT : DAY_DUST;
  dust.mat.uniforms.color.value.set(P.dust);
  cloud.mat.uniforms.color.value.set(P.dust);
  smoke.mat.uniforms.color.value.set(P.smoke);
  splash.mat.uniforms.color.value.set(P.splash);
  stars.visible = night;
  for (const l of headlights) l.visible = night;
  for (const l of remoteBeams) { l.visible = night; l.intensity = 0; }
  beamKey = null;
}
function setNight(on) {
  night = !!on;
  sim.lights = night ? 2 : 0; sim.highBeam = false; // de noche se larga con las bajas
  applyTheme();
}

// ---------- Estado de la app ----------
let mode = 'menu'; // menu | solo | mp
let session = null;
let finishShown = false;
let resultsTimer = 0;

const input = new Input();
const audio = new EngineAudio();
input.onFirstInput = () => audio.start();

function show(panel) {
  for (const id of ['menu', 'lobby', 'results', 'controls']) $(id).hidden = id !== panel;
  // Sacar el foco del botón: si no, Espacio/Enter (freno de mano) lo volverían a "apretar".
  if (!panel || document.activeElement?.tagName === 'BUTTON') document.activeElement?.blur?.();
}

/**
 * Clima que cambia en medio de la etapa: una o dos cosas que empiezan en algún momento (llovizna,
 * niebla que baja, viento con polvo), crecen de a poco, duran un rato y se van. En multijugador
 * todos tienen el mismo (la semilla sale de la pista y la hora de largada).
 */
let weatherPlan = [];
let raceSeed = 1;
function planWeather(seed) {
  let x = seed >>> 0 || 1;
  const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
  const dur = (W.track.length * (race.open ? 1 : race.laps)) / 17; // duración estimada (s)
  const desert = W.id === 'desierto';
  const kinds = desert ? [['wind', 0.6], ['rain', 0.25], ['fog', 0.15]] : [['rain', 0.45], ['fog', 0.4], ['wind', 0.15]];
  const pick = () => { let r = rnd(); for (const [k, w] of kinds) if ((r -= w) <= 0) return k; return kinds[0][0]; };
  const n = rnd() < 0.3 ? 2 : 1;
  weatherPlan = [];
  for (let k = 0; k < n; k++) {
    const kind = pick();
    const t0 = dur * (0.12 + rnd() * 0.55);
    weatherPlan.push({ kind, t0, ramp: 25 + rnd() * 35, hold: dur * (0.15 + rnd() * 0.35), amount: { rain: 0.6 + rnd() * 0.4, fog: 0.5 + rnd() * 0.45, wind: 0.5 + rnd() * 0.5 }[kind], told: false });
  }
}
function weatherAt(t) {
  const out = { rain: 0, fog: 0, wind: 0 };
  for (const e of weatherPlan) {
    const k = smoothstep(e.t0, e.t0 + e.ramp, t) * (1 - smoothstep(e.t0 + e.ramp + e.hold, e.t0 + 2 * e.ramp + e.hold, t));
    out[e.kind] = Math.max(out[e.kind], e.amount * k);
    if (!e.told && t > e.t0 + 3 && (e.kind !== 'fog' || fogOn)) { e.told = true; toast({ rain: 'Empieza a lloviznar: el camino se pone resbaloso', fog: 'Entra niebla', wind: 'Se levanta viento' }[e.kind]); }
  }
  return out;
}

function prepareRace(slot, count, state = 'countdown', goAt = null) {
  if (replay.on) stopReplay(false);
  recorder.clear(); recTail = 0;
  race.reset(goAt);
  sim.wet = 0;
  raceSeed = session && mode === 'mp' && session.raceSeed != null ? session.raceSeed : Math.floor(Math.random() * 4294967296); // igual en toda la sala
  planWeather(raceSeed);
  sim.resetDamage();
  sim.initMechanics(sim.spec); // motor andando y caliente, cubiertas sanas
  // lo que se toca manejando no pasa de una carrera a otra: siempre se larga con luces, limpias,
  // guiños y balizas apagados, el diferencial libre y la caja en punto muerto
  sim.lights = 0; sim.highBeam = false; sim.signal = 0; sim.sigArmed = false; sim.hazard = false;
  sim.hornOn = false; sim.centerLock = false; sim.lowRange = false; sim.axleLock = false; sim.aux = false;
  wiperMode = 0;
  repairMsg = 0;
  race.state = state;
  const g = gridSpot(slot, count);
  sim.reset(g.x, g.z, g.yaw);
  race.lastT = g.i;
  crowd.setup(W.track, W.terrain, raceSeed, W.track.open ? W.startIndex : 0, W.track.open ? W.checkpoints[W.checkpoints.length - 1] : W.track.n);
  animals.setup(W.track, W.terrain, raceSeed, W.animals ?? (W.id === 'desierto' ? ['guanaco'] : ['vaca', 'vaca', 'burro']), W.startIndex ?? g.i);
  view.first = true;
  cam.init = false;
  finishShown = false;
  W.resetBreakables();
  if (state === 'countdown') setupBot(); else removeBot();
}

/** Lugar en la grilla mientras se espera en la sala (cada uno en el suyo, no todos encimados). */
function freeSlot() {
  if (!session) return 0;
  return Math.max(0, [...session.players.keys()].indexOf(session.selfId));
}

async function startSolo() {
  await loadWorld(prefs.track);
  mode = 'solo';
  sim.damageOn = prefs.damage;
  setNight(prefs.night);
  fogOn = prefs.fog;
  setMyCar(prefs.color);
  prepareRace(0, 1);
  show(null);
}

/** Volver al menú. startup=true al abrir la página: respeta el link de sala (?sala=CÓDIGO). */
function goMenu(err = '', startup = false) {
  session?.close();
  session = null;
  for (const id of [...remotes.keys()]) removeRemote(id);
  removeBot();
  mode = 'menu';
  netPanel.on = false; netPanel.el.hidden = true;
  queueMicrotask(renderHelp);
  if (night !== prefs.night) setNight(prefs.night); // si venía de una sala de noche
  fogOn = prefs.fog;
  if (!view) setMyCar(prefs.color);
  if (W) prepareRace(0, 1, 'menu');
  if (!startup) {
    // Saliendo de una sala: limpiar el link para que recargar no vuelva a entrar.
    if (new URLSearchParams(location.search).has('sala')) history.replaceState(null, '', location.pathname + (LOCAL_TEST ? '?local=1' : ''));
    $('btnJoin').hidden = true;
  }
  $('menuErr').textContent = err;
  show('menu');
  refreshRooms();
}

function wireSession(s) {
  s.onLobby = () => {
    // El color definitivo lo asigna el anfitrión (si dos eligen el mismo, a uno le toca otro).
    const me = s.players.get(s.selfId);
    if (me && me.color !== myCarColor) { const first = view?.first; setMyCar(me.color); view.first = first ?? true; }
    renderLobby();
    if (W && W.id === s.track) for (const id of s.players.keys()) if (id !== s.selfId) ensureRemote(id);
  };
  s.onTrack = async (id) => {
    for (const rid of [...remotes.keys()]) removeRemote(rid);
    await loadWorld(id);
    prepareRace(freeSlot(), 8, 'free');
    renderLobby();
  };
  s.onStart = async (order, trackId, goAt, damageOn, nightOn, fogOnHost) => {
    if (!W || W.id !== trackId) await loadWorld(trackId);
    sim.damageOn = damageOn !== false;
    setNight(nightOn);
    fogOn = fogOnHost !== false;
    const slot = Math.max(0, order.indexOf(s.selfId));
    prepareRace(slot, order.length, 'countdown', goAt);
    order.forEach((id, k) => {
      if (id === s.selfId) return;
      const r = ensureRemote(id);
      if (r) { const g = gridSpot(k, order.length); r.car.place(g.x, g.z, g.yaw); }
    });
    show(null);
  };
  s.onAnimal = (ev) => animals.apply(ev);
  s.onPlayerState = (id, m) => { if (W && W.id === s.track) ensureRemote(id)?.car.setState(m, performance.now()); };
  s.onPlayerLeft = (id) => { removeRemote(id); toast('Un jugador salió de la sala'); };
  s.onFinish = () => { if (!$('results').hidden) renderResults(); };
  s.onClosed = (msg) => goMenu(msg);
  s.onReconnecting = (mine) => toast(mine ? 'Se cortó la conexión con el anfitrión: tomando la sala…' : 'Se cortó la conexión con el anfitrión, reconectando…');
  s.onReconnected = () => toast('Reconectado');
  s.onHostChange = (me) => {
    toast(me ? 'Se fue el anfitrión: ahora la sala es tuya (la carrera sigue)' : `Se fue el anfitrión: ahora lo es ${s.players.get(s.hostId)?.name || 'otro jugador'}`);
    renderLobby();
  };
}

async function createRoom() {
  setBusy(true, 'Creando sala…');
  await transportReady;
  const s = new Session({ isHost: true, name: prefs.name, color: prefs.color, car: prefs.car, track: prefs.track, damage: prefs.damage, night: prefs.night, fog: prefs.fog });
  sim.damageOn = prefs.damage;
  setNight(prefs.night);
  fogOn = prefs.fog;
  wireSession(s);
  try {
    await s.host();
  } catch (e) {
    setBusy(false, 'No se pudo crear la sala (' + (e.type || e.message) + '). ¿Hay conexión a internet?');
    s.close();
    return;
  }
  session = s;
  mode = 'mp';
  queueMicrotask(renderHelp);
  await loadWorld(prefs.track);
  setMyCar(prefs.color);
  prepareRace(freeSlot(), 8, 'free');
  setBusy(false);
  renderLobby();
  show('lobby');
}

async function joinRoom(code) {
  setBusy(true, 'Conectando con la sala ' + code + '…');
  await transportReady;
  const s = new Session({ isHost: false, name: prefs.name, color: prefs.color, car: prefs.car });
  wireSession(s);
  try {
    await s.join(code);
  } catch (e) {
    s.close();
    setBusy(false, e.message || String(e));
    return;
  }
  session = s;
  mode = 'mp';
  queueMicrotask(renderHelp);
  await loadWorld(s.track);
  const me = s.players.get(s.selfId);
  setMyCar(me ? me.color : prefs.color);
  prepareRace(freeSlot(), 8, 'free');
  setBusy(false);
  renderLobby();
  show('lobby');
}

function setBusy(busy, msg = '') {
  for (const id of ['btnSolo', 'btnHost', 'btnJoin', 'trackSel']) $(id).disabled = busy;
  $('menuErr').textContent = msg;
}

// ---------- Menú ----------
const prefs = {
  name: localStorage.getItem('polvareda.name') || 'Piloto' + Math.floor(Math.random() * 90 + 10),
  color: localStorage.getItem('polvareda.color') || COLORS[0],
  track: trackById(localStorage.getItem('polvareda.track')).id,
  damage: localStorage.getItem('polvareda.damage') !== '0',
  night: localStorage.getItem('polvareda.night') === '1',
  car: vehicleById(localStorage.getItem('polvareda.car')).id,
  bot: localStorage.getItem('polvareda.bot') === '1',
  fog: localStorage.getItem('polvareda.fog') !== '0', // niebla y nubes (opcional: es lo que más pesa)
};
fogOn = prefs.fog;
for (const id of ['optFog', 'lobbyFog']) {
  $(id).checked = prefs.fog;
  $(id).onchange = () => {
    prefs.fog = $(id).checked;
    localStorage.setItem('polvareda.fog', prefs.fog ? '1' : '0');
    for (const o of ['optFog', 'lobbyFog']) $(o).checked = prefs.fog;
    if (session?.isHost) session.fog = prefs.fog; // vale desde la próxima largada
    if (mode !== 'mp') fogOn = prefs.fog;
  };
}
night = prefs.night;
sim.lights = night ? 2 : 0;
for (const id of ['optNight', 'lobbyNight']) {
  $(id).checked = prefs.night;
  $(id).onchange = () => {
    prefs.night = $(id).checked;
    localStorage.setItem('polvareda.night', prefs.night ? '1' : '0');
    for (const o of ['optNight', 'lobbyNight']) $(o).checked = prefs.night;
    if (session?.isHost) session.night = prefs.night; // vale desde la próxima largada
    if (mode !== 'mp') setNight(prefs.night);
  };
}
$('optBot').checked = prefs.bot;
$('optBot').onchange = () => { prefs.bot = $('optBot').checked; localStorage.setItem('polvareda.bot', prefs.bot ? '1' : '0'); };
for (const id of ['optDamage', 'lobbyDamage']) {
  $(id).checked = prefs.damage;
  $(id).onchange = () => {
    prefs.damage = $(id).checked;
    localStorage.setItem('polvareda.damage', prefs.damage ? '1' : '0');
    for (const o of ['optDamage', 'lobbyDamage']) $(o).checked = prefs.damage;
    if (session?.isHost) session.damage = prefs.damage; // vale desde la próxima largada
    if (mode !== 'mp') sim.damageOn = prefs.damage;
  };
}
$('name').value = prefs.name;
$('name').addEventListener('input', () => {
  prefs.name = $('name').value;
  localStorage.setItem('polvareda.name', prefs.name);
});
for (const c of COLORS) {
  const b = document.createElement('button');
  b.style.background = c;
  b.title = 'Color del auto';
  b.className = c === prefs.color ? 'sel' : '';
  b.onclick = () => {
    prefs.color = c;
    localStorage.setItem('polvareda.color', c);
    for (const x of $('colors').children) x.className = x === b ? 'sel' : '';
    setMyCar(c);
  };
  $('colors').appendChild(b);
}
for (const sel of [$('trackSel'), $('lobbyTrack')]) {
  for (const t of TRACKS) {
    const o = document.createElement('option');
    o.value = t.id;
    o.textContent = t.name;
    sel.append(o);
  }
  sel.value = prefs.track;
}
// ---------- Controles configurables ----------
function renderKeys() {
  const ul = $('keysList');
  ul.innerHTML = '';
  let group = null;
  const head = (text) => { const h = document.createElement('li'); h.className = 'khead'; h.textContent = text; ul.append(h); };
  for (const a of ACTIONS) {
    if (a.group !== group) head((group = a.group));
    const li = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'grow';
    name.textContent = a.label;
    li.append(name);
    for (const slot of [0, 1]) {
      const b = document.createElement('button');
      b.textContent = keyName(input.bindings[a.id][slot]);
      b.onclick = () => {
        for (const x of ul.querySelectorAll('button.wait')) x.classList.remove('wait');
        b.classList.add('wait');
        b.textContent = 'apretá…';
        input.capture = (code) => {
          if (code !== 'Escape') input.bind(a.id, slot, code); // Esc: cancelar
          renderKeys();
          renderHelp();
        };
      };
      li.append(b);
    }
    ul.append(li);
  }
  // fijas (no se cambian)
  const fixed = document.createElement('li');
  fixed.className = 'kfixed';
  fixed.innerHTML = '<span class="grow">Menú / pausa: <b>Esc</b> &nbsp;·&nbsp; Joystick: gatillos aceleran y frenan, stick doblar, A freno de mano, Y empujar volcado, X cámara</span>';
  ul.append(fixed);
}
/** Ayuda de abajo a la izquierda, con las teclas elegidas. */
// ---------- Panel de red (F3) ----------
const netPanel = { el: Object.assign(document.createElement('div'), { id: 'netPanel', className: 'hud', hidden: true }), on: false, t: 0 };
document.body.append(netPanel.el);
const escHtml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function updateNetPanel(dt) {
  if (!netPanel.on || (netPanel.t -= dt) > 0) return;
  netPanel.t = 0.25;
  if (!session || mode !== 'mp') { netPanel.el.hidden = true; return; }
  netPanel.el.hidden = false;
  const info = session.netInfo();
  const how = LOCAL_TEST ? 'entre pestañas' : transport.kind === 'relay' ? (transport.url === location.href ? 'servidor de esta red' : 'servidor online') : 'directo (PeerJS)';
  const ms = (v) => (v == null ? '  —  ' : `${Math.round(v)} ms`.padStart(6));
  const lines = [
    `SALA ${session.code} · ${how} · ${info.isHost ? 'sos el anfitrión' : 'anfitrión: ' + escHtml(session.players.get(session.hostId)?.name || '—')}`,
    `si se va el anfitrión sigue: ${escHtml(info.heir)}${info.isHost ? '' : ` · ping a la sala ${ms(info.clockRtt).trim()}`}`,
  ];
  const now = performance.now();
  for (const r of info.rows) {
    const rc = remotes.get(r.id)?.car;
    const st = rc?.stats;
    const loss = st && st.got + st.lost > 0 ? (100 * st.lost) / (st.got + st.lost) : 0;
    const age = rc?.last ? now - rc.last.t : null;
    const via = r.away ? 'sin conexión' : r.via + (r.trying ? ' · conectando directo…' : '');
    lines.push(`<i style="background:${r.color}"></i>${escHtml(r.name.padEnd(14))} ${via.padEnd(24)} ping ${ms(r.rtt)} · pérdida ${loss.toFixed(1).padStart(4)} % · último ${ms(age)} · corrige ${(st?.corr ?? 0).toFixed(2)} m`);
  }
  if (!info.rows.length) lines.push('(no hay nadie más en la sala)');
  netPanel.el.innerHTML = lines.join('\n');
}

function renderHelp() {
  const k = (id) => `<b>${input.bindings[id].map(keyName).join('/') || '—'}</b>`;
  const rows = [
    ...(sim?.spec?.drive
      ? [`${k('throttle')} acelerar · ${k('brake')} freno`, `${k('handbrake')} freno de mano`]
      : [`${k('throttle')} acelerar`, `${k('reverse')} frenar / reversa`, `${k('brake')} freno · ${k('handbrake')} de mano`]),
    `${k('left')} ${k('right')} doblar`,
    ...(sim?.spec?.drive?.converter ? [`${k('shiftUp')}/${k('shiftDown')} palanca R·N·D·3·2`] : sim?.spec?.drive ? [`${k('shiftUp')} sube · ${k('shiftDown')} baja cambio`] : []),
    `${k('lights')} luces · ${k('high')} altas · ${k('aux')} auxiliares`,
    `${k('signalL')} ${k('signalR')} guiños · ${k('hazard')} balizas`,
    `${k('ignition')} llave · ${k('horn')} bocina`,
    `${k('spare')} auxilio · ${k('water')} agua · ${k('wipers')} limpia`,
    ...(sim?.spec?.drive?.partTime ? [`${k('diff')} 4x2 / 4x4 / bloqueos`] : sim?.spec?.drive?.awd ? [`${k('diff')} diferencial / reductora`] : []),
    `${k('reset')} empujar volcado · ${k('camera')} cámara`,
    `${k('mirror')} espejo · ${k('assist')} autocorr.`,
    `${k('notes')} copiloto`,
    `${k('sound')} sonido · ${k('quality')} calidad`,
    ...(mode === 'mp' ? [`${k('netinfo')} panel de red`] : []),
    `<b>Esc</b> menú`,
  ];
  $('help').innerHTML = rows.map((r) => `<div>${r}</div>`).join('');
}
$('btnKeys').onclick = () => { renderKeys(); show('controls'); };
$('btnKeysBack').onclick = () => { input.capture = null; show('menu'); };

$('btnKeysReset').onclick = () => { input.resetBindings(); renderKeys(); renderHelp(); };
renderHelp();

// Elegir auto (en el menú y en la sala)
const CAR_DESC = {
  truck: 'Camioneta de desierto: 220 km/h, suspensión larguísima. Arcade.',
  r12: 'IKA-Renault 1977, como el de verdad: 1.4 de 74 CV, 0 a 100 en 15 s, 150 km/h, tracción delantera, caja de 4. Cómodo, se va de trompa.',
  c10: 'General Motors Argentina, 1966: seis en línea 230 de 125 HP, 0 a 100 en 18 s, 130 km/h, caja de 3 en la columna, caja Stepside. Cómoda como un auto grande; frena con tambores (72 m de 100 a 0) y vacía la cola es liviana.',
  niva: 'VAZ (URSS), el de los 90: 1600 de 80 CV, 0 a 100 en ~21 s, 132 km/h. Doble tracción permanente: con Y trabás el diferencial central y, parado, ponés la reductora. Sube lo que los otros no.',
  falcon: 'Sprint, como el de la prueba de Corsa de 1977: seis en línea 3.6 de 166 HP, 0 a 100 en 10,8 s, 180 km/h, caja de 4 al piso, butacas y consola. Muy elástico y frena muy bien; atrás no tiene barra: zapatea en el empedrado y la cola se desacomoda en curvas rápidas.',
  unimog: 'Mercedes-Benz Unimog 406 (Gaggenau, 1963–89), el U 84 de cabina cerrada: diésel OM 353 de 84 CV a 2550, caja de 6 en dos grupos y dos reversas, ejes pórtico (44 cm de despeje), espirales largos que copian todo, 3,7 t, 75–80 km/h. Con 4x4 sube cuestas de 50 % en tierra; con tracción trasera sola, apenas 25 %. Tracción delantera y bloqueos de los dos ejes se ponen andando. Lento y alto, pero no lo para nada; en asfalto los tacos patinan y con los bloqueos no dobla.',
  bus: 'Colectivo urbano de los 70 sobre chasis Mercedes-Benz LO 1114 (Virrey del Pino): diésel OM 352 de 5,7 litros y 130 CV, caja de 5 al piso, 7 toneladas, 90 km/h y 0 a 60 en unos 30 s. Ruedas traseras duales, frenos de aire; alto y largo (8,6 m): en las curvas se inclina mucho, frena largo y en las horquillas hay que abrirse. Los choferes arrancaban en segunda.',
  torino: 'IKA 1967, como el de la prueba de Parabrisas: Tornado 3.8 con árbol a la cabeza y tres Weber, 176 HP, 0 a 100 en 10,3 s, 199 km/h, caja ZF de 4 al piso. Cupé sin parante; suspensión dura, subvira marcado y en tierra flota. El más rápido de los autos de calle.',
  c3cv: 'Citroën Argentina, años 70: bóxer de 602 cc enfriado por aire, 32 CV, 0 a 100 en ~38 s, 110 km/h, tracción delantera. Suspensión interconectada: copia los pozos, cabecea y se inclina muchísimo.',
  d1500: 'Chrysler Fevre 1975, como el de la prueba de Corsa: 1.5 de 72 HP SAE con la automática Borg Warner 45 de 4, 0 a 100 en 18 s, 144 km/h, tracción trasera. Liviano, ágil y silencioso; frena muy bien.',
  p504: 'SAFRAR 1980, como el de verdad: 2.0 de 96 CV SAE, 0 a 100 en 14,4 s, 158 km/h, tracción trasera, caja de 4. Va siempre derecho; a fondo en curva la cola sale.',
};
/** Descripción del menú; en los autos reales, cómo se elige la caja. */
function carDesc(id) {
  const k = (a) => input.bindings[a].map(keyName).join('/') || '—';
  const D = vehicleById(id).drive;
  if (D?.converter) return (CAR_DESC[id] || '') + ` Caja automática con palanca R · N · D · 3 · 2: ${k('shiftUp')} la empuja hacia la R y ${k('shiftDown')} la trae hacia el 2 (en 3 y 2 rebaja y frena con el motor en las bajadas). La R entra sólo parado. Se larga en D; en D y en R camina solo si no frenás. ${k('brake')} y ${k('reverse')} sólo frenan.`;
  if (D?.partTime) return (CAR_DESC[id] || '') + ` Caja de 6 en dos grupos: ${k('shiftUp')} sube y ${k('shiftDown')} baja (se larga en punto muerto); bajando de 1ª entran las dos reversas (R1 y R2). ${k('diff')}: 4x2 → 4x4 → 4x4 con los bloqueos de los dos ejes (se ponen andando).`;
  return (CAR_DESC[id] || '') + (D ? ` Caja manual: ${k('shiftUp')} sube y ${k('shiftDown')} baja (se larga en punto muerto).` : '');
}
for (const sel of [$('carSel'), $('lobbyCar')]) {
  for (const v of VEHICLES) { const o = document.createElement('option'); o.value = v.id; o.textContent = v.name; sel.append(o); }
  sel.value = prefs.car;
  sel.onchange = () => {
    prefs.car = sel.value;
    localStorage.setItem('polvareda.car', prefs.car);
    for (const o of [$('carSel'), $('lobbyCar')]) o.value = prefs.car;
    $('carDesc').textContent = carDesc(prefs.car);
    const first = view?.first;
    setMyCar(myCarColor || prefs.color, prefs.car);
    if (view && first === false) view.first = false;
    session?.setCar(prefs.car);
  };
}
$('carDesc').textContent = carDesc(prefs.car);

function showTrackDesc() {
  $('trackDesc').textContent = trackById($('trackSel').value).desc;
  $('lobbyTrackDesc').textContent = trackById($('lobbyTrack').value).desc;
}
showTrackDesc();
$('trackSel').onchange = async () => {
  prefs.track = $('trackSel').value;
  localStorage.setItem('polvareda.track', prefs.track);
  showTrackDesc();
  if (mode === 'menu') { await loadWorld(prefs.track); prepareRace(0, 1, 'menu'); }
};
$('lobbyTrack').onchange = () => {
  if (!session?.isHost) return;
  prefs.track = $('lobbyTrack').value;
  localStorage.setItem('polvareda.track', prefs.track);
  session.setTrack(prefs.track);
  s_loadHostTrack();
};
async function s_loadHostTrack() {
  for (const rid of [...remotes.keys()]) removeRemote(rid);
  await loadWorld(prefs.track);
  prepareRace(freeSlot(), 8, 'free');
  renderLobby();
}

const roomParam = new URLSearchParams(location.search).get('sala');
const roomCode = roomParam && /^[A-Z0-9]{4,8}$/i.test(roomParam) ? roomParam.toUpperCase() : null;
if (roomCode) {
  $('btnJoin').hidden = false;
  $('btnJoin').textContent = 'Unirse a la sala ' + roomCode;
  $('btnJoin').onclick = () => joinRoom(roomCode);
}
$('btnSolo').onclick = startSolo;
$('btnHost').onclick = createRoom;
$('btnLeave').onclick = () => goMenu();
$('btnResLeave').onclick = () => goMenu();
$('btnStart').onclick = () => session?.isHost && session.startRace();
$('btnReplay').onclick = () => startReplay();
$('btnAgain').onclick = () => {
  if (mode === 'solo') { prepareRace(0, 1); show(null); }
  else if (session?.isHost) session.startRace();
};
$('lobbyVisible').onchange = () => {
  if (!session?.isHost) return;
  session.visible = $('lobbyVisible').checked;
  session.broadcastLobby(); // también actualiza la lista del servidor
};
$('btnCopy').onclick = async () => {
  const text = $('roomLink').value;
  // El portapapeles moderno sólo existe en páginas seguras (https o localhost). Abriendo el juego
  // por la IP de la red local (http://192.168…) no está: ahí se usa el método clásico, que anda siempre.
  try {
    if (!navigator.clipboard || !window.isSecureContext) throw new Error('sin portapapeles moderno');
    await navigator.clipboard.writeText(text);
    toast('Link copiado');
    return;
  } catch { /* método clásico */ }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(ta);
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  if (ok) toast('Link copiado');
  else { $('roomLink').select(); toast('Seleccioné el link: copialo con Cmd+C'); }
};

function li(color, name, right, note, me) {
  const el = document.createElement('li');
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.style.background = color;
  const n = document.createElement('span');
  n.className = 'grow';
  n.textContent = name;
  if (me) n.style.fontWeight = '800';
  el.append(dot, n);
  if (note) { const s = document.createElement('span'); s.className = 'note'; s.textContent = note; el.append(s); }
  if (right) { const s = document.createElement('span'); s.textContent = right; el.append(s); }
  return el;
}

function renderLobby() {
  if (!session) return;
  $('roomCode').textContent = session.code;
  $('roomLink').value = roomBase() + '?sala=' + session.code + (LOCAL_TEST ? '&local=1' : '');
  $('lobbyTrack').value = session.track;
  $('lobbyTrack').disabled = !session.isHost;
  $('lobbyDamage').disabled = !session.isHost;
  $('lobbyNight').disabled = !session.isHost;
  $('lobbyFog').disabled = !session.isHost;
  $('lobbyVisibleRow').hidden = !session.isHost || transport.kind !== 'relay' || LOCAL_TEST;
  if (session.isHost) $('lobbyVisible').checked = session.visible;
  if (session.isHost) $('lobbyDamage').checked = session.damage;
  showTrackDesc();
  const list = $('lobbyList');
  list.replaceChildren();
  for (const p of session.players.values()) {
    const note = [p.id === session.hostId ? 'anfitrión' : '', p.waiting ? 'espera la próxima' : '', p.away ? 'sin conexión' : ''].filter(Boolean).join(' · ');
    list.append(li(p.color, p.name + (p.id === session.selfId ? ' (vos)' : ''), '', note, p.id === session.selfId));
  }
  $('btnStart').hidden = !session.isHost;
  $('btnStart').textContent = session.phase === 'racing' ? 'Relargar carrera' : 'Largar carrera';
  $('lobbyMsg').textContent = session.isHost
    ? `${session.players.size}/8 jugadores. Mientras esperan pueden manejar libremente. Esc muestra/oculta este panel.`
    : 'Esperando que el anfitrión largue la carrera… Mientras tanto podés manejar libremente. Esc muestra/oculta este panel.';
}

function renderResults() {
  const list = $('resList');
  list.replaceChildren();
  if (mode === 'solo') {
    $('resTitle').textContent = 'Llegada — ' + fmt(race.finishTime);
    if (race.open) list.append(li('#ffd59a', W.name, fmt(race.finishTime), race.finishTime === race.best ? 'récord' : ''));
    else race.lapTimes.forEach((t, k) => list.append(li('#ffd59a', 'Vuelta ' + (k + 1), fmt(t), t === race.best ? 'mejor' : '')));
    if (bot) list.append(li('#d8d8d8', 'Automático (referencia)', bot.done ? fmt(bot.finishTime) : 'en carrera…', bot.done && bot.finishTime > race.finishTime ? 'le ganaste' : ''));
    $('btnAgain').hidden = false;
    $('btnReplay').hidden = recorder.empty;
    $('resMsg').textContent = (race.open ? 'Récord del tramo: ' : 'Mejor vuelta histórica: ') + fmt(race.best);
    $('btnResLeave').textContent = 'Salir al menú';
    return;
  }
  $('resTitle').textContent = 'Resultados';
  session.standings().forEach((p, k) => {
    list.append(li(p.color, `${k + 1}. ${p.name}`, p.finishTime != null ? fmt(p.finishTime) : 'en carrera…', '', p.id === session.selfId));
  });
  $('btnAgain').hidden = !session.isHost;
  $('btnReplay').hidden = recorder.empty;
  $('resMsg').textContent = session.isHost ? 'Podés relargar cuando quieras (Enter).' : 'El anfitrión puede largar otra carrera.';
  $('btnResLeave').textContent = 'Salir de la sala';
}

// ---------- Público en las curvas ----------
const crowd = new Crowd(scene);
const _crowdCars = [];
function crowdCars() {
  _crowdCars.length = 0;
  _crowdCars.push(sim);
  for (const r of remotes.values()) if (r.car.last) _crowdCars.push(r.car);
  if (bot) _crowdCars.push(bot.sim);
  return _crowdCars;
}

// ---------- Animales sueltos ----------
const animals = new Animals(scene);
const ANIMAL_NAMES = { vaca: 'vacas', burro: 'burros', guanaco: 'guanacos' };
const ANIMAL_CTX = () => ({
  t: race.time, camera, sim, horn: sim.hornOn, interact: race.state === 'racing',
  send: (ev) => { if (session && mode === 'mp') session.sendAnimal(ev); },
  onSee: (kind) => toast(`¡Cuidado: ${ANIMAL_NAMES[kind]} en el camino! (la bocina los apura)`),
  onHit: (rel, nx, nz, mass) => {
    sim.applyImpact(nx, nz, rel * (0.5 + mass * 0.7));
    cam.shake = Math.max(cam.shake, Math.min(0.6, rel * 0.05));
    audio.clunk(0.9);
  },
});

// ---------- Repetición ----------
const recorder = new ReplayRecorder();
let recTail = 0;
function recordReplay(dt) {
  if (race.state === 'racing') recTail = 0;
  else if (race.state === 'finished' && recTail < 4) recTail += dt; // unos segundos después de la llegada
  else return;
  const list = [{ id: 'me', car: sim, spec: sim.spec, name: session?.players.get(session.selfId)?.name || 'Vos',
    lamps: { aux: !!sim.aux, lights: sim.lights, high: sim.highBeam, brake: sim.braking, reverse: sim.reversing, sigL: !!(sim.sigBits & 1), sigR: !!(sim.sigBits & 2) }, flat: sim.flat }];
  for (const [id, r] of remotes) if (r.car.last) list.push({ id, car: r.car, spec: r.view.spec, name: session?.players.get(id)?.name || '', lamps: r.car.lamps, flat: r.car.flat });
  recorder.record(dt, race.time, list);
}

const replay = { on: false, t: 0, paused: false, focus: 0, camKind: 0, cars: [], cams: null, camsTrack: null, fov: 65, shot: null };
const CAM_KINDS = ['TV', 'helicóptero', 'atrás'];
function startReplay() {
  if (recorder.empty) return;
  replay.cars = [];
  for (const [id, e] of recorder.cars) {
    const v = id === 'me' ? view : remotes.get(id)?.view;
    if (!v) continue;
    replay.cars.push({ id, e, v, rc: new RemoteCar(W.terrain), cur: {} });
  }
  if (!replay.cars.length) return;
  if (replay.camsTrack !== W.track) { replay.cams = placeTvCameras(W.track, W.terrain); replay.camsTrack = W.track; }
  replay.on = true; replay.t = recorder.t0; replay.paused = false; replay.focus = 0; replay.camKind = 0; replay.fov = camera.fov;
  view.inCabin = false;
  document.body.classList.add('replaying');
  $('replayBar').style.display = 'block';
  show(null);
}
function stopReplay(backToResults = true) {
  replay.on = false;
  camera.fov = replay.fov; camera.updateProjectionMatrix();
  for (const c of replay.cars) if (c.id !== 'me') c.v.object.visible = !!remotes.get(c.id)?.car.last;
  view.object.visible = true;
  view.first = true; cam.init = false;
  document.body.classList.remove('replaying');
  $('replayBar').style.display = 'none';
  if (backToResults && race.state === 'finished') { renderResults(); show('results'); }
}
function replayKeys() {
  if (input.wasPressed('Escape') || input.wasPressed('Enter')) { stopReplay(); return; }
  const n = replay.cars.length;
  if (input.action('left')) replay.focus = (replay.focus + n - 1) % n;
  if (input.action('right')) replay.focus = (replay.focus + 1) % n;
  if (input.action('camera')) replay.camKind = (replay.camKind + 1) % (CAM_KINDS.length + 1); // 0 = automática
  if (input.action('brake') || input.action('handbrake')) replay.paused = !replay.paused;
  if (input.action('throttle')) replay.t = Math.min(recorder.t1, replay.t + 5);
  if (input.action('reverse')) replay.t = Math.max(recorder.t0, replay.t - 5);
}
const _rpLook = new THREE.Vector3(), _rpBack = new THREE.Vector3();
function replayFrame(dt, now) {
  if (!replay.on) return;
  if (!replay.paused) replay.t += dt;
  if (replay.t > recorder.t1 + 1) replay.t = recorder.t0; // vuelve a empezar
  const blinkOn = (performance.now() / 1000 * 1.42) % 1 < 0.5;
  for (const c of replay.cars) {
    const ok = sampleCar(c.e, replay.t, c.rc, c.cur, replay.paused ? 0 : dt);
    c.v.object.visible = ok;
    if (!ok) continue;
    c.v.update(c.rc, W.terrain, replay.paused ? 0 : dt);
    const L = c.rc.lamps || {};
    c.v.setLamps({ ...L, blinkL: L.sigL && blinkOn, blinkR: L.sigR && blinkOn }, night);
    if (!replay.paused) carDust(c.rc, c.v, dt, 1);
  }
  if (!replay.paused) { dust.update(dt); cloud.update(dt); smoke.update(dt); splash.update(dt); }
  animals.update(dt, { t: replay.t, camera, sim: null, interact: false });
  if (!replay.paused) crowd.update(dt, camera, replay.cars.map((c) => c.rc));
  const F = replay.cars[replay.focus] || replay.cars[0];
  const p = F.rc.pos;
  sun.position.copy(p).add(SUN_OFFSET);
  sun.target.position.copy(p);
  // cámara: automática = la de TV que viene (o el helicóptero de vez en cuando)
  const tr = W.track;
  const near = tr.nearest(p.x, p.z, 80);
  const ci = near ? near.t : 0;
  let kind = replay.camKind ? replay.camKind - 1 : 0;
  let tv = null;
  if (kind === 0) {
    tv = replay.cams.find((c) => c.i > ci - 4) || replay.cams[0];
    if (tv && tv.heli) kind = 1;
    if (tv && tv.pos.distanceTo(p) > 170) kind = 1; // lejos de toda cámara: helicóptero
  }
  _rpLook.set(p.x, p.y + 0.9, p.z);
  let fov = 50;
  if (kind === 0 && tv) {
    camera.position.copy(tv.pos);
    const d = tv.pos.distanceTo(_rpLook);
    fov = THREE.MathUtils.clamp((2 * Math.atan(5.5 / d) * 180) / Math.PI, 7, 55); // zoom que sigue al auto
  } else if (kind === 1) {
    _rpBack.set(Math.sin(F.rc.yaw), 0, Math.cos(F.rc.yaw));
    camera.position.set(p.x - _rpBack.x * 32 + 14, p.y + 24, p.z - _rpBack.z * 32 + 6);
    fov = 40;
  } else {
    _rpBack.set(Math.sin(F.rc.yaw), 0, Math.cos(F.rc.yaw));
    camera.position.set(p.x - _rpBack.x * 9, p.y + 3.2, p.z - _rpBack.z * 9);
    const g = W.terrain.heightAt(camera.position.x, camera.position.z) + 1;
    if (camera.position.y < g) camera.position.y = g;
    fov = 60;
  }
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
  camera.up.set(0, 1, 0);
  camera.lookAt(_rpLook);
  updateAtmosphere();
  updateWeather(dt, now);
  applyDustFog(dt);
  updateRemoteBeams();
  W.update(camera.position, scene.fog.far);
  audio.update(F.rc.speed, 0.6, true, null, { engineOn: true, cranking: false, squeal: 0 });
  audio.horn(false);
  const el = recorder.t1 - recorder.t0, at = Math.max(0, replay.t - recorder.t0);
  const name = F.e.name || (F.id === 'me' ? 'Vos' : '');
  const camTxt = replay.camKind ? CAM_KINDS[replay.camKind - 1] : 'automática';
  const txt = `<span class="rec">● REPETICIÓN</span> &nbsp; ${escapeHtml(name)} &nbsp; ${fmt(at).slice(0, -2)} / ${fmt(el).slice(0, -2)}${replay.paused ? ' &nbsp; <b>PAUSA</b>' : ''}<br>` +
    `<b>←/→</b> otro auto &nbsp; <b>C</b> cámara: ${camTxt} &nbsp; <b>Espacio</b> pausa &nbsp; <b>W/S</b> ±5 s &nbsp; <b>Esc</b> salir`;
  if (replay.shot !== txt) { replay.shot = txt; $('replayBar').innerHTML = txt; }
  renderer.render(scene, camera);
}

// ---------- Calidad ----------
let baseFogFar = 750;
function applyQuality(s) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, s.pixelRatio));
  sun.castShadow = s.shadows > 0;
  if (s.shadows && sun.shadow.mapSize.x !== s.shadows) {
    sun.shadow.mapSize.set(s.shadows, s.shadows);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  W?.setDensity(s.density);
  const fogScale = W?.theme.fogScale || 1;
  baseFogFar = s.fogFar * fogScale;
  scene.fog.far = baseFogFar;
  scene.fog.near = Math.min(150, baseFogFar * 0.25);
  camera.far = Math.max(s.far, baseFogFar + 150);
  camera.updateProjectionMatrix();
  sky.scale.setScalar((camera.far * 0.85) / 1200);
  dust.mat.uniforms.uScale.value = (innerHeight / 2) * renderer.getPixelRatio();
  smoke.mat.uniforms.uScale.value = splash.mat.uniforms.uScale.value = cloud.mat.uniforms.uScale.value = dust.mat.uniforms.uScale.value;
  view?.setBlobShadow(!s.shadows);
  for (const r of remotes.values()) r.view.setBlobShadow(!s.shadows);
  const mw = s.pixelRatio >= 2 ? 640 : s.pixelRatio >= 1 ? 448 : 320;
  mirror.target.setSize(mw, mw / 4);
  $('qName').textContent = quality.name;
}
quality.onChange = (s) => { applyQuality(s); toast('Calidad gráfica: ' + quality.name); };

/** Clima por zonas de la pista (niebla, llovizna, viento), mezclado suave en los bordes. */
function updateWeather(dt, now) {
  const Wz = W?.weather;
  let fog = 0, rn = 0, wind = 0;
  if (Wz && mode !== 'menu') {
    const n = W.track.n, f = clamp(race.lastT / (n - 1), 0, 1), b = 150 / W.track.length;
    for (const [f0, f1, w] of Wz) {
      const k = smoothstep(f0 - b, f0 + b, f) * (1 - smoothstep(f1 - b, f1 + b, f));
      if (fogOn) fog = Math.max(fog, (w.fog || 0) * k);
      rn = Math.max(rn, (w.rain || 0) * k); wind = Math.max(wind, (w.wind || 0) * k);
    }
  }
  // niebla de altura: una capa de nubes sobre las zonas altas (heightFog.js). Se ve desde abajo
  // y, adentro, es espesa; acá sólo se calcula cuánta nube rodea a la cámara (cielo, luces).
  // (sin niebla: ni nubes de altura ni bancos; la lluvia y el viento siguen)
  const FA = fogOn ? W?.fogAlt : null;
  HF.a.value.set(FA ? FA.from : 0, FA ? FA.full - FA.from : 1, FA ? 0.11 * FA.max : 0, FA ? 1 : 0); // bancos sueltos, más espesos adentro
  HF.t.value = now / 1000;
  const FM = fogOn ? W?.fogMid : null;
  HF.m.value.set(FM ? FM.lo : 0, FM ? FM.hi : 0, FM ? FM.edge : 1, FM && FA ? 0.11 * FM.max : 0);
  HF.color.value.copy(_fogGray);
  let inCloud = 0;
  if (FA && mode !== 'menu') {
    inCloud = clamp(hfDensityAt(camera.position.x, camera.position.y, camera.position.z), 0, 1); // (se suma abajo, no hace bancos)
  }
  // clima que cambia en la etapa (ver planWeather)
  if (mode !== 'menu' && race.state === 'racing') {
    const dyn = weatherAt(race.time);
    if (fogOn) fog = Math.max(fog, dyn.fog);
    rn = Math.max(rn, dyn.rain); wind = Math.max(wind, dyn.wind);
  }
  const a = 1 - Math.exp(-2 * dt);
  // el camino se moja de a poco mientras llueve y se seca más despacio
  updatePuddles();
  // la nube también moja: cuanto más espesa, más (el camino y el parabrisas). La lluvia moja más.
  const carCloud = FA && mode !== 'menu' ? clamp(hfDensityAt(sim.pos.x, sim.pos.y + 1, sim.pos.z), 0, 1.5) : 0;
  const carBank = weatherNow.fog > 0.02 && mode !== 'menu' ? fogBankAt(sim.pos.x, sim.pos.y + 1, sim.pos.z) * weatherNow.fog : 0;
  mist = Math.min(1, Math.max(carCloud * 0.55, carBank * 0.5));
  const wetGoal = Math.max(weatherNow.rain, mist);
  sim.wet = clamp((sim.wet || 0) + (wetGoal > (sim.wet || 0) ? (wetGoal - sim.wet) * dt / 25 : (wetGoal - sim.wet) * dt / (weatherNow.rain > 0.05 ? 120 : 45)), 0, 1); // sin lluvia (al salir de la nube) se seca más rápido
  weatherNow.fog += (fog - weatherNow.fog) * a; weatherNow.rain += (rn - weatherNow.rain) * a; weatherNow.wind += (wind - weatherNow.wind) * a;
  // La niebla del clima viene en bancos (heightFog.js): manchas espesas a ras del suelo con aire
  // limpio entre medio. Cuanta más niebla, más cubren y más espesos son; la niebla común de three.js
  // sólo se acerca un poco (bruma general) y bastante más cuando la cámara está metida en un banco.
  const fogAmt = weatherNow.fog;
  HF.b.value.set(clamp(fogAmt * 0.75, 0, 1), 0.015 + 0.075 * fogAmt, W && mode !== 'menu' ? W.terrain.heightAt(camera.position.x, camera.position.z) : 0, fogAmt > 0.02 ? 1 : 0);
  const inBank = fogAmt > 0.02 ? fogBankAt(camera.position.x, camera.position.y, camera.position.z) : 0;
  const wf = Math.max(inCloud, Math.min(1, fogAmt * (0.3 + 0.75 * inBank))), wr = weatherNow.rain, ww = weatherNow.wind;
  if (Wz || FA || weatherPlan.length) { // se recalcula desde los valores base en cada cuadro (no se acumula)
    const cloud = Math.max(wf, wr * 0.7);
    scene.fog.far = baseFogFar * (1 - 0.92 * wf);
    scene.fog.near = Math.min(150, baseFogFar * 0.25) * (1 - 0.95 * wf);
    scene.fog.color.copy(themeBase.fogColor).lerp(_fogGray, cloud * 0.85);
    sky.material.uniforms.horizon.value.copy(scene.fog.color);
    sky.material.uniforms.zenith.value.copy(themeBase.zenith).lerp(_skyGray, cloud * 0.9);
  }
  hemi.intensity = (night ? 0.1 : 1.35) * (1 - 0.3 * Math.max(wr, wf * 0.6));
  sun.intensity = (night ? 0.07 : 2.5) * (1 - 0.6 * Math.max(wr, wf * 0.8));
  stars.position.copy(camera.position);
  stars.material.opacity = 0.85 * (1 - Math.min(1, Math.max(wf, wr) * 1.3));
  // llovizna
  rain.lines.visible = wr > 0.02;
  if (rain.lines.visible) {
    rain.mat.opacity = 0.55 * wr;
    rain.lines.position.set(camera.position.x, camera.position.y - 12, camera.position.z);
    const P = rain.pos, fall = 16 * dt;
    for (let i = 0; i < RAIN_N; i++) { const o = i * 6; P[o + 1] -= fall; P[o + 4] -= fall; if (P[o + 4] < 0) { P[o + 1] += 30; P[o + 4] += 30; } }
    rain.lines.geometry.attributes.position.needsUpdate = true;
  }
  // viento: polvo que vuela de costado y ráfagas que empujan el auto
  if (ww > 0.02) {
    const rate = ww * 40 * dt * quality.settings.dust;
    const cnt = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
    for (let k = 0; k < cnt; k++) {
      _v.set(camera.position.x - 25 + (Math.random() - 0.5) * 20, camera.position.y - 2 + Math.random() * 4, camera.position.z + (Math.random() - 0.5) * 50);
      _v.y = Math.max(_v.y, W.terrain.heightAt(_v.x, _v.z) + 0.5);
      dust.emit(_v, 9 + Math.random() * 5, 0.3, 2, 2.5, 3);
    }
    if (race.state === 'racing' || race.state === 'free') {
      const gust = ww * (0.6 + 0.4 * Math.sin(now / 1300) * Math.sin(now / 470)) * 1.4;
      if (sim.contact && sim.overState === 'ok') { sim.vel.x += gust * dt; sim.vel.z += gust * 0.3 * dt; }
    }
  }
  // cascadas y otras fuentes de salpicaduras del escenario
  for (const e of W?.emitters || []) {
    if ((e.x - camera.position.x) ** 2 + (e.z - camera.position.z) ** 2 > 150 * 150) continue;
    const r2 = 30 * dt * quality.settings.dust;
    const c2 = Math.floor(r2) + (Math.random() < r2 % 1 ? 1 : 0);
    for (let k = 0; k < c2; k++) { _v.set(e.x + (Math.random() - 0.5) * 3, e.y, e.z + (Math.random() - 0.5) * 2); splash.emit(_v, (Math.random() - 0.5) * 3, 2 + Math.random() * 2, (Math.random() - 0.5) * 3, 1.2, 1.4); }
  }
}
const _fogGray = new THREE.Color(0xc5ccd1), _skyGray = new THREE.Color(0x9aa3aa);

/** Neblina en la parte baja de la quebrada (Cuesta del Obispo). */
function updateAtmosphere() {
  const mist = W?.theme.mist;
  if (!mist || !fogOn) return;
  const t = smoothstep(mist.belowY + 80, mist.belowY - 150, camera.position.y);
  scene.fog.far = baseFogFar * (1 - 0.35 * t);
  scene.fog.color.copy(themeBase.fogColor).lerp(themeBase.mistColor, t * 0.5);
  sky.material.uniforms.horizon.value.copy(scene.fog.color);
}

// ---------- Cámara ----------
// cámara: 0 cerca · 1 lejos · 2 cabina (por defecto); se recuerda la última elegida
const cam = { mode: Number(localStorage.getItem('polvareda.cam') ?? 2), yaw: 0, y: 0, init: false, shake: 0, orbit: 0 };
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const _v = new THREE.Vector3();

function updateCamera(dt) {
  const speed = sim.speed;
  camera.up.set(0, 1, 0);
  if (mode === 'menu') {
    cam.orbit += dt * 0.12;
    const od = 8.5 + (view?.spec.camBack ?? 0) * 1.1; // el colectivo es largo: la vuelta, más abierta
    camera.position.set(sim.pos.x + Math.sin(cam.orbit) * od, sim.pos.y + 2.6 + (view?.spec.camUp ?? 0), sim.pos.z + Math.cos(cam.orbit) * od);
    camera.lookAt(sim.pos.x, sim.pos.y + 1.2, sim.pos.z);
    sky.position.copy(camera.position);
    return;
  }
  let heading = sim.yaw;
  if (speed > 6 && sim.forwardSpeed > 0) heading += angDiff(Math.atan2(sim.vel.x, sim.vel.z), heading) * 0.4;
  if (!cam.init) { cam.yaw = heading; cam.y = sim.pos.y; cam.init = true; }
  cam.yaw += angDiff(heading, cam.yaw) * (1 - Math.exp(-6 * dt));
  cam.y += (sim.pos.y - cam.y) * (1 - Math.exp(-5 * dt));

  if (cam.mode === 2) {
    // Cámara de cabina: justo delante del parabrisas, a la altura de los ojos del piloto,
    // con el capó a la vista abajo. Sigue el chasis (no el cabeceo de la carrocería).
    const S = view.spec;
    camera.position.copy(_v.set(...S.eye).applyMatrix4(view.root.matrixWorld));
    // la vista gira con la carrocería: se inclina con ella y, si vuelca, queda dada vuelta
    camera.up.set(0, 1, 0).transformDirection(view.root.matrixWorld);
    camera.lookAt(_v.set(...S.look).applyMatrix4(view.root.matrixWorld));
  } else {
    // La cámara va más alta que el techo (2,5 m) y apunta lejos: el auto queda en el tercio
    // inferior y la pista de adelante se ve por encima de él.
    const far = cam.mode === 1;
    const dist = (far ? 11 : 7.4 + clamp(speed, 0, 50) * 0.03) + (view.spec.camBack ?? 0);
    const height = (far ? 5.6 : 4.1) + (view.spec.camUp ?? 0);
    const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
    camera.position.set(sim.pos.x - fx * dist, cam.y + height, sim.pos.z - fz * dist);
    const minY = W.terrain.heightAt(camera.position.x, camera.position.z) + 1.0;
    if (camera.position.y < minY) camera.position.y = minY;
    camera.lookAt(sim.pos.x + fx * 11, cam.y + 1.0, sim.pos.z + fz * 11);
  }
  if (cam.shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * cam.shake;
    camera.position.y += (Math.random() - 0.5) * cam.shake;
    cam.shake *= Math.exp(-8 * dt);
  }
  // más velocidad, más campo: se siente rápido. En la cabina el campo es el de un ojo normal (62° de
  // alto ≈ 90° de ancho): con más (antes 76°, 110° de ancho) era un gran angular y todo se veía lejos,
  // como sentado en el asiento de atrás.
  const fov = (cam.mode === 2 ? 62 : 62) + clamp(speed, 0, 55) * (cam.mode === 2 ? 0.14 : 0.3);
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
}

// ---------- Espejo retrovisor ----------
// Una segunda cámara mira hacia atrás y se dibuja en una textura chica; esa textura se muestra
// arriba al centro con la imagen invertida (como un espejo de verdad).
const mirror = {
  mode: Number(localStorage.getItem('polvareda.mirror') ?? 0), // 0 sólo en cabina · 1 siempre · 2 nunca
  target: new THREE.WebGLRenderTarget(512, 128),
  cam: new THREE.PerspectiveCamera(42, 4, 0.5, 600),
  scene: new THREE.Scene(),
  ortho: new THREE.OrthographicCamera(0, 1, 1, 0, -1, 1),
};
{
  const geo = new THREE.PlaneGeometry(1, 1);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); // invertir izquierda/derecha
  mirror.frame = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x1a1a1c }));
  mirror.glass = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: mirror.target.texture }));
  mirror.glass.position.z = 0.1;
  mirror.scene.add(mirror.frame, mirror.glass);
}
function layoutMirror() {
  const w = innerWidth, h = innerHeight;
  Object.assign(mirror.ortho, { left: 0, right: w, top: h, bottom: 0 });
  mirror.ortho.updateProjectionMatrix();
  const mw = Math.min(440, w * 0.34), mh = mw / 4;
  mirror.glass.scale.set(mw, mh, 1);
  mirror.glass.position.set(w / 2, h - 14 - mh / 2, 0.1);
  mirror.frame.scale.set(mw + 8, mh + 8, 1);
  mirror.frame.position.set(w / 2, h - 14 - mh / 2, 0);
}
layoutMirror();
// En el R12, en vista de cabina, el espejo es el de verdad: arriba al centro del parabrisas, y refleja
// desde donde está el ojo del piloto (se ve la luneta, la cola y lo que viene atrás). En las demás
// vistas (y en el truck, que no tiene cabina cerrada) se muestra el espejo arriba de la pantalla.
// Espejos del R12 (interior y exterior del piloto): el vidrio lo arma carView; acá se calcula lo
// que refleja, como un espejo de verdad: una cámara en el "ojo reflejado" (el ojo del piloto
// espejado en el plano del vidrio) mira hacia atrás a través del contorno del espejo.
const cabinMirrors = [];
function attachInnerMirror() {
  for (const m of cabinMirrors) { m.target.dispose(); m.mirror.glass.material.map = null; }
  cabinMirrors.length = 0;
  if (!view?.mirrors) return;
  const E = new THREE.Vector3(...view.spec.eye);
  for (const mr of view.mirrors) {
    const [w, h] = mr.size, M = new THREE.Vector3(...mr.pos);
    const target = new THREE.WebGLRenderTarget(Math.round(1100 * w), Math.round(1100 * h));
    mr.glass.material.map = target.texture;
    mr.glass.material.color.set(0xd6d6d6);
    mr.glass.material.needsUpdate = true;
    // óptica: la normal del espejo real queda a mitad de camino entre el ojo y el punto al que apunta
    const toEye = E.clone().sub(M).normalize();
    const n = toEye.clone().add(new THREE.Vector3(...mr.aim).sub(M).normalize()).normalize();
    const eyeV = E.clone().addScaledVector(n, -2 * E.clone().sub(M).dot(n));
    const dir = M.clone().sub(E).normalize().reflect(n);
    const dist = eyeV.distanceTo(M);
    const cam = new THREE.PerspectiveCamera(2 * Math.atan(h / 2 / dist) * DEG, w / h, dist * 0.98, 600);
    cabinMirrors.push({ mirror: mr, target, cam, eyeV, dir });
  }
}
let mirrorFrame = 0;
function renderInnerMirrors() {
  const b = view.body.matrixWorld;
  mirrorFrame++;
  cabinMirrors.forEach((m, k) => {
    // de a uno por cuadro: el interior en los pares, los exteriores turnándose en los impares
    // (cada espejo dibuja la escena entera: era casi tanto como la vista principal)
    if (k === 0 ? mirrorFrame % 2 : (mirrorFrame % 2 === 0 || ((mirrorFrame >> 1) % (cabinMirrors.length - 1)) !== k - 1)) return;
    m.cam.position.copy(m.eyeV).applyMatrix4(b);
    m.cam.up.set(0, 1, 0).transformDirection(b);
    m.cam.lookAt(_v.copy(m.eyeV).add(m.dir).applyMatrix4(b));
    m.cam.far = camera.far;
    m.cam.updateProjectionMatrix();
    m.mirror.glass.visible = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(m.target);
    renderer.render(scene, m.cam);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = true;
    m.mirror.glass.visible = true;
  });
}
const innerMirrorOn = () => cabinMirrors.length > 0 && cam.mode === 2 && mirror.mode !== 2;
const mirrorVisible = () => mode !== 'menu' && !innerMirrorOn() && (mirror.mode === 1 || (mirror.mode === 0 && cam.mode === 2));

function renderMirror() {
  if (mode !== 'menu' && innerMirrorOn()) renderInnerMirrors(); // queda listo para el próximo cuadro
  if (!mirrorVisible()) return;
  const m = view.root.matrixWorld;
  const S = view.spec, mz = Math.min(-3.1, (S.colR ?? -1) - (S.carR ?? 1) - 0.3), my = Math.max(2.5, (S.roof ?? 0) + 0.35);
  mirror.cam.position.copy(_v.set(0, my, mz).applyMatrix4(m));
  mirror.cam.lookAt(_v.set(0, my - 0.6, -30).applyMatrix4(m));
  mirror.cam.far = camera.far; // tiene que llegar hasta la esfera del cielo
  if ((mirrorFrame = (mirrorFrame + 1) | 0) % 2 === 0) { // la escena del espejo, un cuadro sí y uno no
    mirror.cam.updateProjectionMatrix();
    renderer.shadowMap.autoUpdate = false; // reusar las sombras del cuadro principal
    renderer.setRenderTarget(mirror.target);
    renderer.render(scene, mirror.cam);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = true;
  }
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.render(mirror.scene, mirror.ortho);
  renderer.autoClear = true;
}

// ---------- HUD ----------
const $gear = $('gearVal');
const $signals = $('signals');
const $carWarn = $('carWarn'), $breaks = $('breaks'), $topc = $('topc');
let lastGear = null;
const FLAT_NAMES = ['delantera derecha', 'delantera izquierda', 'trasera derecha', 'trasera izquierda'];
const DUSTY = new Set(['tierra', 'ripio', 'arena', 'camino', 'pasto', 'monte', 'roca']);
/** Avisos del auto (motor, temperatura, cubiertas) abajo a la derecha, arriba de la velocidad. */
/**
 * Copiloto: muestra la próxima curva (sentido, grado, si es larga, si se cierra) con los metros
 * que faltan, y la que viene después si está cerca. Las notas se arman de la forma de la pista.
 */
const pace = { on: localStorage.getItem('polvareda.notes') !== '0', track: null, notes: [], html: '' };
const $notes = $('notes');
function updatePaceNotes() {
  let html = '';
  if (pace.on && W && mode !== 'menu' && (race.state === 'racing' || race.state === 'free' || race.state === 'countdown')) {
    if (pace.track !== W.track) { pace.track = W.track; pace.notes = buildNotes(W.track); }
    const N = pace.notes, tr = W.track, n = tr.n, t = race.lastT;
    // la primera nota cuyo final está adelante del auto
    let k = N.findIndex((o) => o.i1 >= t - 1);
    if (k < 0 && !tr.open) k = 0;
    if (k >= 0 && N.length) {
      const o = N[k];
      let d = (o.i0 - t) * tr.step;
      if (!tr.open && d < -n * tr.step / 2) d += n * tr.step;
      const look = 70 + sim.speed * 5; // se canta con ~5 s de anticipación
      if (d < look) {
        const dist = d > 8 ? `<span class="pn-dist">en ${Math.round(d / 10) * 10} m</span>` : '<span class="pn-dist">ahora</span>';
        html = `<div class="pn-card">${noteHtml(o)} &nbsp;${dist}</div>`;
        const nx = N[k + 1] || (tr.open ? null : N[0]);
        if (nx && o.gap != null && o.gap < 150) html += `<div class="pn-card pn-next"><span class="pn-dist">${gapText(o.gap)}</span> ${noteHtml(nx)}</div>`;
      }
    }
  }
  if (html !== pace.html) { pace.html = html; $notes.innerHTML = html; $notes.style.display = html ? 'block' : 'none'; }
}

function updateCarWarn() {
  let t = '';
  if (mode !== 'menu') {
    if (sim.watering > 0) t = `Echándole agua al motor… ${Math.ceil(sim.watering)} s`;
    else if (sim.seized) t = '⚠ Motor recalentado: ' + (sim.water && !sim.spec.drive?.airCooled ? `parado, ${input.bindings.water.map(keyName).join('/')} le echa agua, o ` : '') + 'esperá que enfríe y arrancá (' + input.bindings.ignition.map(keyName).join('/') + ')';
    else if (sim.drowned) t = '⚠ Se mojó el distribuidor: esperá que se seque y arrancá (' + input.bindings.ignition.map(keyName).join('/') + ')';
    else if (sim.cranking > 0) t = 'Arrancando…';
    else if (!sim.engineOn) t = 'Motor apagado · ' + input.bindings.ignition.map(keyName).join('/') + ' para arrancar';
    else if (sim.temp > 112) t = '⚠ Temperatura alta';
    else if (sim.wetIgn > 0.2) t = 'El motor falla: entró agua (se seca andando)';
    if (sim.brakeFade < 0.92) t += (t ? ' · ' : '') + '⚠ Frenos recalentados: frenan menos (usá el freno motor)';
    else if (sim.brakeT > 260) t += (t ? ' · ' : '') + 'Frenos calientes';
    const sp = input.bindings.spare.map(keyName).join('/');
    if (sim.changing > 0) t = `Cambiando la rueda… ${Math.ceil(sim.changing)} s`;
    else if (sim.flat?.some((f) => f > 0.3) && sim.spare) t += (t ? ' · ' : '') + `Parado, ${sp} pone el auxilio`;
  }
  if ($carWarn.textContent !== t) { $carWarn.textContent = t; $carWarn.style.display = t ? 'block' : 'none'; }
  // Roturas: quedan a la vista hasta que se arreglan en boxes (o se pone el auxilio)
  const br = [];
  if (mode !== 'menu') {
    sim.flat?.forEach((f, k) => { if (f > 0.3) br.push(`pinchada ${FLAT_NAMES[k]}` + (sim.spare ? '' : ' (sin auxilio)')); });
    if (sim.leakCoolant > 0) br.push('radiador roto');
    const d = sim.damage;
    if (d) {
      if (d.susp > 0.6) br.push('suspensión rota'); else if (d.susp > 0.3) br.push('suspensión golpeada');
      const al = d.left - d.right;
      if (Math.abs(al) > 0.12) br.push(`desalineado, tira a la ${al > 0 ? 'izquierda' : 'derecha'}`);
    }
  }
  // la columna de avisos va arriba al medio, debajo del espejo retrovisor si está a la vista
  const top = mirrorVisible() ? Math.round(22 + Math.min(440, innerWidth * 0.34) / 4) + 'px' : '10px';
  if ($topc.style.top !== top) $topc.style.top = top;
  const bt = br.length ? '⚠ ' + br.join(' · ') : '';
  if (bt !== $breaks.innerHTML) { $breaks.innerHTML = bt; $breaks.style.display = bt ? 'block' : 'none'; }
}
let lastBlink = false;
const $race = $('race'), $speed = $('speedVal'), $msg = $('msg'), $sub = $('sub');
const $warn = $('warn'), $help = $('help'), $board = $('board'), $toast = $('toast');
const mini = $('minimap').getContext('2d');
const MAP_S = 190;
let toMap = (x, z) => [x, z];
const mapBg = document.createElement('canvas');
mapBg.width = mapBg.height = MAP_S;

function buildMinimap() {
  const tr = W.track, b = tr.bounds;
  const span = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) * 1.08 || 1;
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  toMap = (x, z) => [((x - cx) / span + 0.5) * MAP_S, ((z - cz) / span + 0.5) * MAP_S];
  const g = mapBg.getContext('2d');
  g.clearRect(0, 0, MAP_S, MAP_S);
  g.lineWidth = tr.open ? 3 : 4; g.strokeStyle = 'rgba(255,240,210,.85)'; g.lineJoin = 'round';
  g.beginPath();
  const step = Math.max(1, Math.floor(tr.n / 1500));
  for (let i = 0; i <= tr.n; i += step) {
    const k = tr.open ? Math.min(i, tr.n - 1) : i % tr.n;
    const [u, v] = toMap(tr.x[k], tr.z[k]);
    i ? g.lineTo(u, v) : g.moveTo(u, v);
  }
  if (tr.open) { const [u, v] = toMap(tr.x[tr.n - 1], tr.z[tr.n - 1]); g.lineTo(u, v); }
  g.stroke();
  if (W.segment) { // tramo elegido: resaltado sobre la pista completa
    const [a, b] = W.segment;
    g.lineWidth = 4; g.strokeStyle = '#ffb36b';
    g.beginPath();
    for (let i = a; i <= b; i += Math.max(1, Math.floor((b - a) / 600))) { const [u, v] = toMap(tr.x[i], tr.z[i]); i === a ? g.moveTo(u, v) : g.lineTo(u, v); }
    g.stroke();
  }
  const mark = (i, color) => {
    const [u, v] = toMap(tr.x[i], tr.z[i]);
    g.fillStyle = color;
    g.fillRect(u - 4, v - 4, 8, 8);
  };
  mark(W.startIndex, '#fff');
  if (tr.open) mark(W.checkpoints[W.checkpoints.length - 1], '#111');
}

let toastTimer = 0;
function toast(text) {
  $toast.textContent = text;
  $toast.style.opacity = '1';
  toastTimer = 2.2;
}

// ---------- Distancia a los de adelante y atrás ----------
// Se guarda cuándo pasó cada uno por cada punto de la pista (avance y hora de carrera), así la
// diferencia en segundos es "hace cuánto pasó por acá el de adelante" (como en un rally real).
const passLog = new Map(); // id -> [[avance, tiempo], ...]
function logPass(id, prog, t) {
  let L = passLog.get(id);
  if (!L) passLog.set(id, (L = []));
  const last = L[L.length - 1];
  if (last && prog <= last[0]) return; // sólo hacia adelante
  if (last && t - last[1] < 0.2) return;
  L.push([prog, t]);
  if (L.length > 4000) L.splice(0, 1000);
}
/** Hora en que `id` pasó por el avance `prog` (null si no se sabe). */
function passTime(id, prog) {
  const L = passLog.get(id);
  if (!L || !L.length || prog < L[0][0] || prog > L[L.length - 1][0]) return null;
  let lo = 0, hi = L.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m][0] <= prog) lo = m; else hi = m; }
  const [p0, t0] = L[lo], [p1, t1] = L[hi];
  return p1 > p0 ? t0 + ((prog - p0) / (p1 - p0)) * (t1 - t0) : t0;
}
const escapeHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
function gapsHtml(standings, me) {
  if (race.state !== 'racing' || !W) return '';
  const step = W.track.step, myP = standings[me]?.progress ?? 0;
  const line = (p, ahead) => {
    if (!p || p.finishTime != null) return '';
    const m = Math.abs(p.progress - myP) * step;
    const t = ahead ? passTime(p.id, myP) : passTime(session.selfId, p.progress);
    const secs = t != null ? ` · ${(race.time - t).toFixed(1).replace('.', ',')} s` : '';
    const dist = m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;
    return `<div class="dim">${ahead ? '▲' : '▼'} ${escapeHtml(p.name)} · ${dist}${secs}</div>`;
  };
  return line(standings[me - 1], true) + line(standings[me + 1], false);
}
function updatePassLog() {
  if (!session || race.state !== 'racing') { if (passLog.size) passLog.clear(); return; }
  for (const p of session.players.values()) if (!p.waiting && p.finishTime == null) logPass(p.id, p.progress, race.time);
}

let hudTimer = 0;
function updateHud(dt) {
  updateNetPanel(dt);
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $toast.style.opacity = '0';
  const inGame = mode !== 'menu';
  for (const el of [$race, $board, $('speed'), $('minimap')]) el.style.display = inGame ? '' : 'none';
  $help.style.opacity = inGame ? '0.85' : '0'; // siempre a la vista mientras se juega
  if (!inGame) { $msg.textContent = ''; $sub.textContent = ''; $warn.style.display = 'none'; return; }

  $speed.textContent = Math.round(sim.speed * 3.6);
  const awd = sim.spec.drive?.partTime ? (sim.centerLock ? ' 4x4' : ' 4x2') + (sim.axleLock ? '🔒' : '')
    : sim.spec.drive?.awd ? (sim.lowRange ? ' 4L' : ' 4H') + (sim.centerLock ? '🔒' : '') : '';
  const rev = sim.gear === -1 && !(sim.spec.drive?.reverseRatios?.length > 1) ? 'R' : 'R' + -sim.gear;
  const D = sim.spec.drive;
  const gtxt = !D ? '' : D.converter
    ? (sim.gear === -1 ? 'R' : sim.gear === 0 ? 'N' : (sim.autoMax >= D.gears.length ? 'D' : sim.autoMax) + ' ' + sim.gear + 'ª') + ' · '
    : (sim.gear < 0 ? rev : sim.gear === 0 ? 'N' : sim.gear + 'ª') + awd + ' · ';
  if ($gear.textContent !== gtxt) $gear.textContent = gtxt;
  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.1;
    const standings = session && race.state !== 'free' ? session.standings() : null;
    let html;
    if (race.state === 'free') {
      html = `<div class="big">SALA ${session ? session.code : ''}</div><div class="dim">Manejo libre hasta que se largue</div>`;
    } else {
      const tr = W.track;
      let lapLine;
      if (race.state === 'finished') lapLine = 'LLEGADA';
      else if (race.open) {
        const done = Math.max(0, (race.lastT - W.startIndex) * tr.step) / 1000;
        const total = ((W.checkpoints[W.checkpoints.length - 1] - W.startIndex) * tr.step) / 1000;
        lapLine = `KM ${done.toFixed(1)} / ${total.toFixed(1)}`;
      } else lapLine = `VUELTA ${race.lap}/${race.laps}`;
      const last = race.lapTimes.length ? race.lapTimes[race.lapTimes.length - 1] : null;
      html = `<div class="big">${lapLine}</div>`;
      if (standings) {
        const pos = standings.findIndex((p) => p.id === session.selfId) + 1;
        html += `<div class="pos">POSICIÓN ${pos}/${standings.length}</div>`;
        html += gapsHtml(standings, pos - 1);
      }
      html += `<div>Tiempo ${fmt(race.state === 'finished' ? race.finishTime : race.time)}</div>`;
      html += botHtml();
      if (race.open) html += `<div class="dim">Récord ${fmt(race.best)}</div>`;
      if (W.altitude) html += `<div class="dim">${(Math.round((W.altitude + sim.pos.y) / 10) * 10).toLocaleString("es-AR")} m sobre el mar · motor al ${Math.round((sim.airPower ?? 1) * 100)} %</div>`;
      else html += `<div class="dim">Vuelta ${fmt(race.state === 'racing' ? race.lapTime : last)}</div>` +
        `<div class="dim">Última ${fmt(last)} · Mejor ${fmt(race.best)}</div>`;
    }
    $race.innerHTML = html;

    $board.replaceChildren();
    const list = session ? (standings || [...session.players.values()]) : [];
    if (list.length > 1) {
      list.forEach((p, k) => {
        const row = document.createElement('div');
        row.className = 'row' + (p.id === session.selfId ? ' me' : '');
        const dot = document.createElement('span');
        dot.className = 'dot';
        dot.style.background = p.color;
        const t = document.createElement('span');
        t.className = 'who';
        t.textContent = (standings ? k + 1 + '. ' : '') + p.name + (p.finishTime != null ? ' 🏁' : '');
        const car = document.createElement('small');
        car.textContent = vehicleById(p.car).name; // debajo, en chico: qué auto es
        t.append(car);
        row.append(dot, t);
        $board.append(row);
      });
    }
  }

  let msg = '', sub = '';
  if (race.state === 'countdown') {
    const c = Math.ceil(race.countdown);
    msg = c > 3 ? '' : String(c);
    sub = 'Preparado…';
  } else if (repairMsg > 0) {
    repairMsg -= dt;
    msg = sim.damageTotal > 0.005 ? 'REPARANDO…' : 'REPARADO';
    sub = sim.damageTotal > 0.005 ? `Daño ${Math.round(sim.damageTotal * 100)}%` : '';
  } else if (race.flash) msg = race.flash.text;
  $msg.textContent = msg;
  $msg.style.fontSize = msg.length > 3 ? '64px' : '96px';
  $sub.textContent = sub;
  $warn.style.display = race.wrongWay && race.state === 'racing' ? 'block' : 'none';

  mini.clearRect(0, 0, MAP_S, MAP_S);
  mini.drawImage(mapBg, 0, 0);
  for (const [id, r] of remotes) {
    if (!r.car.last) continue;
    const [u, v] = toMap(r.car.pos.x, r.car.pos.z);
    mini.fillStyle = session?.players.get(id)?.color || '#fff';
    mini.beginPath();
    mini.arc(u, v, 4, 0, Math.PI * 2);
    mini.fill();
  }
  const [u, v] = toMap(sim.pos.x, sim.pos.z);
  mini.save();
  mini.translate(u, v);
  mini.rotate(-sim.yaw);
  mini.fillStyle = '#ff5a1f';
  mini.strokeStyle = '#fff';
  mini.lineWidth = 1.5;
  mini.beginPath();
  mini.moveTo(0, 7); mini.lineTo(5, -5); mini.lineTo(-5, -5); mini.closePath();
  mini.fill(); mini.stroke();
  mini.restore();
}

// ---------- Polvo ----------
const rear = [new THREE.Vector3(), new THREE.Vector3()];
function carDust(car, v, dt, owner = 0) {
  if (car.landImpact > 7) {
    v.rearWheelPositions(rear);
    const nBurst = Math.round(25 * quality.settings.dust);
    for (let k = 0; k < nBurst; k++) dust.emit(rear[k % 2], (Math.random() - 0.5) * 8, 1, (Math.random() - 0.5) * 8, 2.2, 1.8);
  }
  const sp = car.speed;
  if (!car.contact || sp < 1) return;
  const sf = W.terrain.surfaceAt ? W.terrain.surfaceAt(car.pos.x, car.pos.z) : null;
  if (sp < 3 && !(sf && (sf.kind === 'agua' || sf.kind === 'vado'))) return;
  // charco en el asfalto mojado: las ruedas levantan agua de costado (más cuanto más rápido)
  if ((sim.wet || 0) > 0.1 && W.puddles && sp > 4) {
    v.rearWheelPositions(rear);
    for (let k = 0; k < 2; k++) {
      const film = W.puddles.filmAt(rear[k].x, rear[k].z) * sim.wet;
      if (film < 1) continue;
      const rate = Math.min(1, film / 4) * sp * 1.6 * dt * quality.settings.dust;
      const m = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
      for (let q = 0; q < m; q++) splash.emit(rear[k], car.vel.x * 0.25 + (Math.random() - 0.5) * sp * 0.4, 1 + sp * 0.12 + Math.random(), car.vel.z * 0.25 + (Math.random() - 0.5) * sp * 0.4, 0.7 + Math.random() * 0.5, 0.9);
    }
  }
  if (sf && (sf.kind === 'agua' || sf.kind === 'vado')) {
    // agua: salpicaduras hacia los costados y arriba, más cuanto más rápido
    v.rearWheelPositions(rear);
    // también se ve a poca velocidad; más rápido, más agua y más alto
    const rate = (6 + sp * 2.2) * dt * 4 * quality.settings.dust;
    const n = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
    for (let k = 0; k < n; k++) splash.emit(rear[k % 2], (Math.random() - 0.5) * (2 + sp * 0.5), 2.5 + sp * 0.25 + Math.random() * 1.5, (Math.random() - 0.5) * (2 + sp * 0.5), 0.8 + Math.random() * 0.6, 1.0);
    return;
  }
  // (en mundos sin superficies, roadAt dice cuánto camino hay: 1 en el centro del camino de tierra)
  const onRoad = sf ? 0 : W.terrain.roadAt(car.pos.x, car.pos.z);
  if (sf && (sf.kind === 'asfalto' || sf.grip >= 0.99)) return; // en asfalto no se levanta polvo
  const road = sf ? sf.grip : onRoad;
  v.rearWheelPositions(rear);
  // Cuánta tierra se levanta sale de lo que hacen las cubiertas contra el suelo:
  //  - rodando, la banda despega tierra fina y el remolino de atrás del auto la sube (∝ velocidad);
  //  - patinando, la cubierta raspa: cada m/s de deslizamiento (de costado en una cruzada, o las
  //    ruedas motrices girando en falso, o trabadas frenando) arranca mucha más tierra que rodar;
  //  - un auto pesado aprieta y remueve más; con el piso mojado casi no vuela nada.
  const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
  const latV = Math.abs(car.vel.x * cy - car.vel.z * sy); // m/s de costado
  const spinV = (car.spin || 0) * Math.max(4, sp) * 0.6 + (car.braking && car.aBrake > 6 ? (car.aBrake - 6) * 0.8 : 0);
  const slipV = Math.min(25, latV + spinV);
  const massK = Math.sqrt((car.spec?.mass ?? 1150) / 1150);
  const dry = (1 - 0.85 * weatherNow.rain) * (1 - 0.8 * Math.min(1, sim.wet || 0));
  car.dustSlip = slipV; // (para el HUD de pruebas)
  const rate = (sp * (0.35 + (1 - road) * 0.5) + slipV * 1.5) * massK * dry * dt * 4 * quality.settings.dust;
  const count = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
  for (let k = 0; k < count; k++) {
    dust.emit(rear[k % 2], -car.vel.x * 0.15 + (Math.random() - 0.5) * slipV * 0.3, 0.5 + slipV * 0.08, -car.vel.z * 0.15 + (Math.random() - 0.5) * slipV * 0.3, 1.2 + sp * 0.03 + slipV * 0.06, 1.6);
  }
  // la nube que queda colgada: más cuanto más rápido y más suelta la tierra
  // (sólo en superficies secas que largan polvo; con lluvia casi nada)
  const kind = sf?.kind ?? (onRoad > 0.5 ? 'camino' : 'arena');
  const loose = { arena: 1.3, tierra: 1.2, camino: 1, ripio: 0.8, monte: 0.8, pasto: 0.4, roca: 0.3 }[kind] || 0;
  const cr = (clamp((sp - 4) / 18, 0, 1) * 13 + slipV * 1.5) * loose * massK * dry * dt * quality.settings.dust;
  const cn = Math.floor(cr) + (Math.random() < cr % 1 ? 1 : 0);
  for (let k = 0; k < cn; k++) {
    _cv.copy(rear[k % 2]); _cv.y += 0.6;
    // la tierra fina queda colgada mucho rato (en arena o tierra suelta, más de medio minuto)
    cloud.emitCloud(_cv, car.vel.x * 0.25, 0.6 + slipV * 0.05, car.vel.z * 0.25, 3.2 + Math.random() * 1.8 + Math.min(2.5, slipV * 0.15), (14 + Math.random() * 8) * Math.min(1.5, 0.5 + loose * 0.8), owner, rear[k % 2].y - 0.3);
  }
}
const _cv = new THREE.Vector3();

/**
 * Visibilidad dentro del polvo: si la cámara está metida en la nube de otro auto, la niebla se
 * acerca a pocos metros y toma el color del polvo. Se aplica sobre lo que dejó el clima en este
 * cuadro (y se deshace en el siguiente si nadie lo recalculó).
 */
const dustFog = { d: 0, set: null, base: null };
const _dv = new THREE.Vector3();
const breezeSeed = Math.random() * Math.PI * 2;
function applyDustFog(dt) {
  const F = scene.fog, S = dustFog.set;
  if (S && F.near === S.near && F.far === S.far && F.color.equals(S.color)) { // nadie la tocó: volver a la base
    F.near = dustFog.base.near; F.far = dustFog.base.far; F.color.copy(dustFog.base.color);
  }
  // brisa que gira despacio (a veces saca el polvo del camino, a veces lo deja colgado) + viento
  // (con la hora de carrera y la semilla de la sala: el mismo viento para todos)
  const seedAng = ((raceSeed ?? 0) % 6283) / 1000 + breezeSeed * (session ? 0 : 1);
  const tw = race.state === 'racing' || race.state === 'finished' ? race.time : performance.now() / 1000;
  const ang = seedAng + tw * 0.012 + Math.sin(tw * 0.05) * 0.8;
  const bs = 0.9 + 0.8 * Math.sin(tw * 0.031 + seedAng);
  cloud.wind.set(Math.cos(ang) * bs + weatherNow.wind * 9, Math.sin(ang) * bs + weatherNow.wind * 2);
  // cuánto polvo hay en lo que se mira: promedio de la cámara y de puntos 6, 14 y 25 m hacia adelante
  // (un solo punto salta de nada a todo en medio segundo y la niebla "bombea" como una cortina)
  let want = 0;
  if (mode !== 'menu') {
    camera.getWorldDirection(_dv);
    const c = camera.position;
    for (const k of [0, 6, 14, 25]) want += cloud.densityAt(c.x + _dv.x * k, c.y + _dv.y * k, c.z + _dv.z * k) / 4;
  }
  dustFog.d += (want - dustFog.d) * (1 - Math.exp(-dt * (want > dustFog.d ? 1.5 : 0.8)));
  const d = dustFog.d;
  if (d < 0.01) { dustFog.set = null; return; }
  dustFog.base = { near: F.near, far: F.far, color: F.color.clone() };
  // sólo una bruma: el polvo espeso lo dibujan las partículas mismas, donde está de verdad
  // (antes la niebla se cerraba a 14 m y teñía de marrón todo el paisaje, también lo que no tenía polvo)
  F.near = F.near * (1 - 0.9 * d);
  F.far = F.far + (Math.min(F.far, 70) - F.far) * d;
  F.color.lerp(cloud.mat.uniforms.color.value, d * 0.6);
  dustFog.set = { near: F.near, far: F.far, color: F.color.clone() };
}

const _hood = new THREE.Vector3();
/** [vapor del radiador roto 0–1, humo de frenos 0–1] del auto propio (se manda por la red como `hx`). */
function heatOf(s) {
  const steam = s.leakCoolant > 0 && s.temp > 96 ? Math.min(1, (s.temp - 96) / 15) : 0;
  const brake = s.brakeT > 420 ? Math.min(1, (s.brakeT - 420) / 200) * (s.brakeP > 0 ? 1 : 0.3) : 0;
  return [steam, brake];
}
/** Vapor del capó (radiador roto, o echándole agua) y humo de los frenos de adelante, de cualquier auto. */
function heatFx(car, v) {
  if (v.pourPoint(_hood) && Math.random() < 0.3) splash.emit(_hood, (Math.random() - 0.5) * 0.5, 0.9 + Math.random() * 0.6, (Math.random() - 0.5) * 0.5, 0.45 + Math.random() * 0.3, 1.1);
  const [steam, brake] = car.heat || [0, 0];
  if (steam > 0 && Math.random() < steam * 0.8) {
    _hood.set(...(v.spec.hood || [0, 1.7, 1.9])).applyMatrix4(v.root.matrixWorld);
    splash.emit(_hood, car.vel.x * 0.3, 1.4, car.vel.z * 0.3, 0.7, 1.8);
  }
  if (brake > 0 && v.frontWheelPositions && Math.random() < brake * 0.7) { v.frontWheelPositions(rear); splash.emit(rear[Math.random() < 0.5 ? 0 : 1], car.vel.x * 0.4, 0.8, car.vel.z * 0.4, 0.6, 1.4); }
}
function carSmoke(car, v, dt) {
  const t = car.damageTotal || 0;
  if (t < 0.35) return;
  const rate = (t - 0.35) * 45 * dt * quality.settings.dust;
  const count = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
  if (!count) return;
  _hood.set(...(v.spec.hood || [0, 1.7, 1.9])).applyMatrix4(v.root.matrixWorld);
  for (let k = 0; k < count; k++) smoke.emit(_hood, car.vel.x * 0.3, 1.8, car.vel.z * 0.3, 0.9, 2.2);
}

// ---------- Reparación ----------
let repairMsg = 0;
function updateRepair(dt) {
  if (!sim.damageOn || !W.repairZones || (race.state !== 'racing' && race.state !== 'free')) return;
  if (sim.speed > 1.5 || (sim.damageTotal <= 0 && !sim.flat?.some((f) => f > 0) && !(sim.coolant < 1) && sim.spare !== false && sim.water !== false)) return;
  for (const zn of W.repairZones) {
    if ((sim.pos.x - zn.x) ** 2 + (sim.pos.z - zn.z) ** 2 > zn.r * zn.r) continue;
    if (sim.repair(dt)) repairMsg = 0.4;
    return;
  }
}

// (el parabrisas rajado está dibujado en el vidrio del auto: ver carView)

// ---------- Bucle principal ----------
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const finishedInput = { throttle: 0, brake: 0.6, steer: 0, handbrake: false, noReverse: true };
let acc = 0;
let last = performance.now();

function handleKeys() {
  if (input.action('quality')) quality.cycle();
  if (input.action('netinfo') && mode === 'mp') { netPanel.on = !netPanel.on; netPanel.el.hidden = !netPanel.on; }
  if (input.action('sound')) { audio.toggleMute(); toast(audio.muted ? 'Sonido apagado' : 'Sonido encendido'); }
  if (mode === 'menu') return;
  if (input.action('camera')) { cam.mode = (cam.mode + 1) % 3; localStorage.setItem('polvareda.cam', String(cam.mode)); }
  if (input.action('signalL')) { sim.signal = sim.signal === -1 ? 0 : -1; sim.sigArmed = false; }
  if (input.action('signalR')) { sim.signal = sim.signal === 1 ? 0 : 1; sim.sigArmed = false; }
  if (input.action('hazard')) { sim.hazard = !sim.hazard; toast(sim.hazard ? 'Balizas' : 'Balizas apagadas'); }
  if (input.action('diff')) {
    if (sim.spec.drive?.partTime) {
      // Unimog: 4x2 → 4x4 (delantera conectada) → 4x4 con los bloqueos de los dos ejes → 4x2. Neumático: se pone andando.
      if (!sim.centerLock) { sim.centerLock = true; toast('Tracción delantera conectada (4x4): los dos ejes juntos, no hay diferencial central'); }
      else if (!sim.axleLock) { sim.axleLock = true; toast('Bloqueos de diferencial puestos: las dos ruedas de cada eje giran igual (cuesta doblar)'); }
      else { sim.centerLock = false; sim.axleLock = false; toast('Tracción trasera sola (4x2), diferenciales libres'); }
    } else if (!sim.spec.drive?.awd) toast('Este auto no tiene doble tracción');
    else {
      // libre (4H) → trabado (4H🔒) → trabado con reductora (4L🔒, sólo parado) → libre
      const stopped = Math.abs(sim.forwardSpeed) < 1;
      if (!sim.centerLock) { sim.centerLock = true; toast('Diferencial central trabado: los dos ejes juntos (en asfalto cuesta doblar)'); }
      else if (!sim.lowRange && stopped) { sim.lowRange = true; toast('Reductora puesta (4L): más fuerza, menos velocidad'); }
      else if (sim.lowRange && !stopped) toast('Pará el auto para sacar la reductora');
      else { sim.lowRange = false; sim.centerLock = false; toast(stopped ? 'Doble tracción normal (4H): diferencial central libre' : 'Diferencial central libre (la reductora se pone parado)'); }
    }
  }
  if (sim.manual && input.action('shiftUp')) sim.shift(1);
  if (sim.manual && input.action('shiftDown')) sim.shift(-1);
  if (input.action('spare')) {
    const r = sim.spareChange();
    toast({ start: 'Cambiando la rueda…', cancel: 'Cambio de rueda cancelado', noflat: 'No tenés ninguna rueda pinchada', nospare: 'Ya usaste el auxilio: seguí así hasta boxes', moving: 'Pará el auto para cambiar la rueda' }[r]);
  }
  if (input.action('water')) {
    const r = sim.pourWater();
    toast({ start: 'Echándole agua al motor…', cancel: 'Dejaste de echar agua', nowater: 'Ya usaste el bidón: se recarga en boxes', cold: 'El motor no está recalentado', moving: 'Pará el auto para echarle agua', aircooled: 'Es enfriado por aire: no lleva agua' }[r]);
  }
  if (input.action('ignition')) { const r = sim.toggleIgnition(); toast(r === 'off' ? 'Motor apagado' : 'Arranque'); }
  if (input.action('notes')) {
    pace.on = !pace.on;
    localStorage.setItem('polvareda.notes', pace.on ? '1' : '0');
    toast(pace.on ? 'Copiloto: carteles prendidos' : 'Copiloto: carteles apagados');
  }
  if (input.action('wipers')) {
    wiperMode = (wiperMode + 1) % 3;
    toast(!sim.spec.drive ? 'El trophy truck no tiene limpiaparabrisas' : ['Limpiaparabrisas apagado', 'Limpiaparabrisas lento', 'Limpiaparabrisas rápido'][wiperMode]);
  }
  if (input.action('lights')) cycleLights(false);
  if (input.action('high')) cycleLights(true);
  if (input.action('aux') && AUX[sim.spec.model]) { sim.aux = !sim.aux; toast(sim.aux ? 'Auxiliares: ' + AUX[sim.spec.model].label : 'Auxiliares apagadas'); }
  if (input.action('mirror')) {
    mirror.mode = (mirror.mode + 1) % 3;
    localStorage.setItem('polvareda.mirror', String(mirror.mode));
    toast(['Espejo: sólo en vista de cabina', 'Espejo: siempre', 'Espejo: apagado'][mirror.mode]);
  }
  if (input.action('assist')) {
    sim.assist = !sim.assist;
    localStorage.setItem('polvareda.assist', sim.assist ? '1' : '0');
    toast(sim.assist ? 'Autocorrección en rectas: activada' : 'Autocorrección en rectas: desactivada');
  }
  // (ya no hay "volver a la pista": el que se va del camino tiene que volver manejando)
  if (input.action('reset') && sim.overState !== 'ok') sim.startPush(); // volcado: el piloto se baja a empujar ya (dando vueltas todavía no se puede)
  if (input.wasPressed('Escape')) {
    if (mode === 'solo') goMenu();
    else if (mode === 'mp') show($('lobby').hidden ? 'lobby' : null);
  }
  if (input.wasPressed('Enter')) {
    if (mode === 'solo') { prepareRace(0, 1); show(null); }
    else if (session?.isHost && (race.state === 'finished' || race.state === 'free')) session.startRace();
  }
}

/** Física, carrera y grabación (lo que tiene que seguir andando aunque no se dibuje). */
function simCore(dt, now, inp) {
  for (const r of remotes.values()) r.car.update(dt, now);

  acc += dt;
  while (acc >= DT) {
    sim.step(DT, inp);
    if (bot && (race.state === 'racing' || race.state === 'finished')) { bot.sim.wet = sim.wet; bot.step(DT, race.time); }
    for (const r of remotes.values()) {
      if (!r.car.last) continue;
      const hit = collideCars(sim, r.car);
      if (hit > 3) cam.shake = Math.max(cam.shake, Math.min(0.5, hit * 0.05));
    }
    acc -= DT;
  }
  if (sim.landImpact > 7) cam.shake = Math.max(cam.shake, Math.min(0.6, sim.landImpact * 0.04));

  const wasFinished = race.state === 'finished';
  race.update(dt, sim);
  if (!wasFinished && race.state === 'finished') {
    if (session) session.finish(race.finishTime);
    setTimeout(() => { if (race.state === 'finished') { finishShown = true; renderResults(); show('results'); } }, 1500);
  }
  recordReplay(dt);
}

// ---------- Pestaña en segundo plano ----------
// Con la pestaña oculta el navegador deja de llamar a requestAnimationFrame (y frena los setInterval a
// uno por segundo): en una sala el auto dejaba de mandar su estado y el anfitrión dejaba de arbitrar.
// Un Worker (que no se frena así) da un pulso 30 veces por segundo y se sigue simulando sin dibujar.
// Las teclas se sueltan al cambiar de pestaña (blur), así que el auto sigue de largo y frena con el motor.
const bgTicker = (() => {
  try {
    const src = 'let t=null;onmessage=(e)=>{clearInterval(t);if(e.data>0)t=setInterval(()=>postMessage(0),e.data);};';
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    w.onmessage = () => hiddenStep(performance.now());
    return w;
  } catch { return null; }
})();
document.addEventListener('visibilitychange', () => {
  bgTicker?.postMessage(document.hidden ? 33 : 0);
  if (!document.hidden) last = performance.now(); // al volver, no recuperar el tiempo de golpe
});
function hiddenStep(now) {
  if (!document.hidden || !W || !view || replay.on || mode !== 'mp' || !session) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  const inp = race.state === 'finished' ? finishedInput : idle;
  simCore(dt, now, inp);
  session.tick(dt, sim, race.progress());
}

// cerrar la pestaña: avisar a la sala ya (si no, los demás se enteran a los segundos)
addEventListener('pagehide', () => session?.close());

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!W || !view) return;
  quality.measure(dt);

  const raw = input.poll();
  if (replay.on) { replayKeys(); input.endFrame(); replayFrame(dt, now); return; }
  handleKeys();
  input.endFrame();

  const drive = race.state === 'racing' || race.state === 'free';
  const inp = drive ? raw : race.state === 'finished' ? finishedInput : idle;
  sim.hold = !drive && race.state !== 'finished'; // antes de la señal, frenado (el automático en D camina solo)

  simCore(dt, now, inp);
  if (bot?.done && !bot.told && finishShown && mode === 'solo') { bot.told = true; renderResults(); } // llegó después que vos
  if (bot && myPass && race.state === 'racing') { const pi = Math.round(race.lastT); if (pi >= 0 && pi < myPass.length && myPass[pi] < 0) myPass[pi] = race.time; }
  if (race.state === 'racing' || race.state === 'finished' || race.state === 'countdown') { animals.update(dt, ANIMAL_CTX()); crowd.update(dt, camera, crowdCars()); }
  else if (crowd.people.length) crowd.clear();
  else if (animals.animals.length) { animals.clearMeshes(); animals.animals = []; }
  if (finishShown && session && !$('results').hidden && (resultsTimer -= dt) <= 0) { resultsTimer = 0.5; renderResults(); }
  if (session && mode === 'mp') session.tick(dt, sim, race.progress());

  updateRepair(dt);
  carDust(sim, view, dt);
  carSmoke(sim, view, dt);
  view.update(sim, W.terrain, dt);
  if (bot && botView) {
    if (botView.label) botView.label.visible = camera.position.distanceToSquared(bot.sim.pos) > 81;
    carDust(bot.sim, botView, dt, 1);
    botView.update(bot.sim, W.terrain, dt);
    botView.setLamps({ lights: night ? 2 : 0, high: false, brake: !!bot.sim.braking, reverse: false, blinkL: false, blinkR: false }, night);
  }
  for (const [id, r] of remotes) {
    if (!r.car.last) { r.view.object.visible = false; continue; }
    r.view.object.visible = true;
    if (r.view.label) r.view.label.visible = camera.position.distanceToSquared(r.car.pos) > 81; // pegado a la cámara tapa todo
    // sin datos hace más de 3 s: avisarlo en el nombre (si no, parece que está frenado)
    const stale = now - r.car.last.t > 3000;
    if (stale !== !!r.stale) {
      r.stale = stale;
      const p = session?.players.get(id);
      if (p) r.view.setName(stale ? p.name + ' (sin señal)' : p.name, stale ? '#aaaaaa' : p.color);
    }
    carDust(r.car, r.view, dt, 1);
    carSmoke(r.car, r.view, dt);
    r.view.update(r.car, W.terrain, dt);
  }
  dust.update(dt);
  cloud.update(dt);
  smoke.update(dt);
  splash.update(dt);

  sun.position.copy(sim.pos).add(SUN_OFFSET);
  sun.target.position.copy(sim.pos);

  updateCamera(dt);
  updateAtmosphere();
  updateWeather(dt, now);
  applyDustFog(dt);
  updateRemoteBeams();
  W.update(camera.position, scene.fog.far);
  sim.ambient = night ? 10 : 22;
  const inGameNow = mode !== 'menu';
  audio.update(sim.speed, inp.throttle, sim.contact, sim.spec.drive ? sim.rpm : null, { engineOn: sim.engineOn, cranking: sim.cranking > 0, squeal: inGameNow && sim.contact ? sim.squeal : 0, squealKind: sim.squealKind, cough: sim.missT > 0, voice: sim.spec.drive?.voice });
  sim.hornOn = inGameNow && input.held('horn');
  sim.wiperMode = sim.spec.drive ? wiperMode : 0;
  audio.horn(sim.hornOn);
  if (sim.spec.drive && sim.gear !== lastGear) { if (lastGear !== null && inGameNow) audio.clunk(0.45); lastGear = sim.gear; }
  // Luces de freno: prendidas mientras se pisa el freno (Espacio siempre, aunque esté parado). La
  // tecla de frenar/reversa también, salvo cuando está haciendo andar el auto marcha atrás.
  const revGear = sim.manual ? false : sim.spec.drive ? sim.gear < 0 : sim.forwardSpeed < 0.3;
  sim.braking = input.held('brake') || (sim.manual ? sim.pedalBrake(inp) > 0 : inp.brake > 0 && (inp.noReverse || !revGear)) || (!sim.manual && inp.throttle > 0 && sim.forwardSpeed < -0.3);
  sim.reversing = sim.spec.drive ? sim.gear < 0 : sim.forwardSpeed < -0.5;
  // Guiños: se cortan solos al enderezar el volante después de doblar (como el de verdad).
  if (sim.signal) {
    const s = sim.steer * sim.signal;
    if (s > 0.25) sim.sigArmed = true;
    else if (sim.sigArmed && s < 0.06) { sim.signal = 0; sim.sigArmed = false; }
  }
  // Relé: ~85 destellos por minuto, todos los autos al mismo compás
  const blinkOn = (performance.now() / 1000 * 1.42) % 1 < 0.5;
  const sigL = sim.hazard || sim.signal === -1, sigR = sim.hazard || sim.signal === 1;
  if ((sigL || sigR) && blinkOn !== lastBlink && mode !== 'menu') audio.tick(blinkOn);
  lastBlink = blinkOn;
  sim.sigBits = (sigL ? 1 : 0) + (sigR ? 2 : 0);
  if (view) view.inCabin = cam.mode === 2;
  view?.setLamps({ aux: !!sim.aux, lights: sim.lights, high: sim.highBeam, brake: sim.braking, reverse: sim.reversing, blinkL: sigL && blinkOn, blinkR: sigR && blinkOn }, night);
  updateMyBeams();
  for (const [id, r] of remotes) {
    const L = r.car.lamps;
    if (!L) continue;
    r.view.setLamps({ ...L, blinkL: L.sigL && blinkOn, blinkR: L.sigR && blinkOn }, night);
    r.view.animateWipers(dt, L.wipers || 0);
    // bocina de los demás: se oye más fuerte de cerca y del lado en que está el auto
    if (L.horn) remoteHornAt(id, true); // (acompaña al auto si se mueve mientras toca)
  }
  const sigTxt = (sigL && blinkOn ? '◀' : '\u2003') + ' ' + (sigR && blinkOn ? '▶' : '\u2003');
  if ($signals.textContent !== sigTxt) $signals.textContent = sigTxt;
  // tablero: testigos (aceite y carga se prenden con contacto y el motor parado, como en el real)
  const dead = sim.ignition && !sim.engineOn;
  view?.setTells({ turnL: sigL && blinkOn, turnR: sigR && blinkOn, high: sim.lights >= 2 && sim.highBeam, oil: dead, batt: dead, temp: sim.temp > 112, hand: !!inp.handbrake });
  // vidrio: lluvia, polvo andando por tierra y barro al cruzar el agua
  const soil = DUSTY.has(sim.surface) ? clamp(sim.speed / 30, 0, 1) * 0.12 * (1 - weatherNow.rain) : 0;
  const wet = sim.surface === 'agua' || sim.surface === 'vado' || sim.surface === 'barro' ? clamp((sim.speed - 2) / 10, 0, 1) : 0;
  view?.updateGlass(dt, wiperMode, inGameNow ? Math.max(weatherNow.rain, mist * 0.6) : 0, inGameNow ? soil : 0, inGameNow ? wet : 0, night, sim.speed);
  if (sim.newFlat >= 0) { toast(`¡Pinchaste! Rueda ${FLAT_NAMES[sim.newFlat]}`); sim.newFlat = -1; }
  if (sim.waterDone) { toast('Motor frío: ya podés arrancar' + (sim.leakCoolant > 0 ? ' (el radiador sigue perdiendo)' : '')); sim.waterDone = false; }
  if (sim.spareDone) { toast('Auxilio puesto. Si pinchás otra, vas así hasta boxes'); sim.spareDone = false; }
  sim.heat = heatOf(sim);
  if (view) heatFx(sim, view);
  for (const r of remotes.values()) if (r.car.last && r.view.object.visible) heatFx(r.car, r.view); // los de los demás también (viaja como `hx`)
  updateCarWarn();
  updatePaceNotes();
  updatePassLog();
  updateHud(dt);
  renderer.render(scene, camera);
  renderMirror();
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  dust.mat.uniforms.uScale.value = (innerHeight / 2) * renderer.getPixelRatio();
  smoke.mat.uniforms.uScale.value = splash.mat.uniforms.uScale.value = cloud.mat.uniforms.uScale.value = dust.mat.uniforms.uScale.value;
  layoutMirror();
});
addEventListener('beforeunload', () => session?.close());

// ---------- Conexión: ¿hay servidor de retransmisión? ----------
let lanUrls = [];
async function detectTransport() {
  if (LOCAL_TEST) return;
  try {
    // margen amplio: mientras se arma la pista el navegador está ocupado y la respuesta puede
    // procesarse tarde (con 2,5 s a veces "vencía" y terminaba usando el servidor online)
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 8000);
    const r = await fetch('./relay.json', { cache: 'no-store', signal: ctl.signal });
    if (r.ok) {
      const j = await r.json();
      if (j.relay) { transport.kind = 'relay'; transport.url = location.href; lanUrls = j.lan || []; }
    }
  } catch { /* no hay servidor propio */ }
  if (transport.kind !== 'relay' && RELAY_URL) { transport.kind = 'relay'; transport.url = RELAY_URL; }
  $('netInfo').textContent = transport.kind === 'relay'
    ? (transport.url === location.href ? 'Conexión: por el servidor de esta red' : 'Conexión: por servidor online')
    : 'Conexión: directa entre navegadores';
}

/** Dirección para invitar: en red local, la IP de la compu anfitriona (no "localhost"). */
function roomBase() {
  const local = /^(localhost|127\.|\[::1\])/.test(location.hostname);
  if (local && lanUrls.length) return lanUrls[0] + location.pathname;
  return location.origin + location.pathname;
}

// ---------- Salas abiertas (lista del servidor) ----------
let roomsTimer = null;
async function refreshRooms() {
  if (transport.kind !== 'relay' || mode !== 'menu' || $('menu').hidden) return;
  let list = null;
  try {
    const r = await fetch(new URL('rooms.json', transport.url), { cache: 'no-store' });
    if (r.ok) list = await r.json();
  } catch { /* servidor dormido o sin conexión */ }
  const box = $('roomsBox'), ul = $('roomsList');
  box.hidden = false;
  ul.replaceChildren();
  if (!Array.isArray(list)) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'No se pudo consultar el servidor (si estaba dormido, tarda ~1 min en despertar).'; ul.append(li); return; }
  if (!list.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = 'No hay salas abiertas. Creá una y pasá el link.'; ul.append(li); return; }
  for (const room of list.slice(0, 20)) {
    if (typeof room.code !== 'string' || !/^[A-Z0-9]{4,8}$/.test(room.code)) continue;
    const li = document.createElement('li');
    const n = document.createElement('span');
    n.className = 'grow';
    n.textContent = `${String(room.name || 'Piloto').slice(0, 14)} · ${trackById(room.track).name}`;
    const note = document.createElement('span');
    note.className = 'note';
    note.textContent = `${Math.min(8, Number(room.players) || 1)}/8${room.phase === 'racing' ? ' · corriendo' : ''}`;
    const b = document.createElement('button');
    b.textContent = 'Unirse';
    b.disabled = Number(room.players) >= 8;
    b.onclick = () => joinRoom(room.code);
    li.append(n, note, b);
    ul.append(li);
  }
}
function startRoomsPolling() {
  clearInterval(roomsTimer);
  refreshRooms();
  roomsTimer = setInterval(refreshRooms, 4000);
}

// Arranque: cargar la pista elegida y mostrar el menú.
setMyCar(prefs.color);
const transportReady = detectTransport();
transportReady.then(startRoomsPolling);
loadWorld(prefs.track).then(() => goMenu('', true));
requestAnimationFrame(frame);

// Acceso de depuración (sólo en desarrollo, no se incluye en el build final).
if (import.meta.env.DEV) window.__game = { THREE, HF, cloud, pace, renderer, scene, camera, sky, sim, race, remotes, get W() { return W; }, get session() { return session; }, get fogOn() { return fogOn; }, get view() { return view; }, get wiperMode() { return wiperMode; }, get weatherPlan() { return weatherPlan; }, get bot() { return bot; }, crowd, startReplay, recorder, replay, animals };
