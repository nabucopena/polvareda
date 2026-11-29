import * as THREE from 'three';
import { makeNoise2D, clamp } from './noise.js';
import { makeBiomeWeights, makeBaseHeight } from './biomes.js';
import { Track } from './track.js';
import { Terrain } from './terrain.js';
import { CarSim } from './carSim.js';
import { CarView } from './carView.js';
import { buildProps } from './props.js';
import { makeSky, Dust } from './effects.js';
import { Input } from './input.js';
import { EngineAudio } from './audio.js';
import { Race, fmt } from './race.js';
import { Colliders, collideCars } from './collide.js';
import { Quality } from './quality.js';
import { Session, RemoteCar, COLORS, LOCAL_TEST } from './mp.js';

const SEED = 2026;
const DT = 1 / 120; // paso fijo de física

// ---------- Mundo (idéntico en todos los navegadores gracias a la semilla) ----------
const noise = makeNoise2D(SEED);
const biomeW = makeBiomeWeights(noise);
const baseHeight = makeBaseHeight(noise, biomeW);
const track = new Track(baseHeight, SEED);
const terrain = new Terrain(baseHeight, track, noise, biomeW);
const race = new Race(track, 3);
const quality = new Quality();

// ---------- Render ----------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: quality.settings.antialias, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const HORIZON = 0xecd9b8;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(HORIZON, 150, 750);
const sky = makeSky(HORIZON, 0x5f9ad8);
scene.add(sky);
const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 1600);

scene.add(new THREE.HemisphereLight(0xcfe3ff, 0xb38a5c, 1.35));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.5);
const SUN_OFFSET = new THREE.Vector3(90, 140, 50);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 10, far: 400 });
sun.shadow.bias = -0.0006;
scene.add(sun, sun.target);

const colliders = new Colliders(terrain);
scene.add(terrain.mesh);
const props = buildProps(scene, terrain, track, race.checkpoints, colliders);
const dust = new Dust();
scene.add(dust.points);

// ---------- Autos ----------
const sim = new CarSim(terrain);
sim.colliders = colliders;
let view = null;
const remotes = new Map(); // id -> { car: RemoteCar, view: CarView, color }
const hex = (css) => parseInt(css.slice(1), 16);
const accentFor = (css) => (css === '#f2f2f2' ? 0x2a2a2e : 0xf2efe8);
const numberFor = (css) => [7, 21, 3, 88, 12, 44, 9, 1][Math.max(0, COLORS.indexOf(css))];

function setMyCar(color) {
  if (view) { scene.remove(view.object); view.dispose(); }
  view = new CarView(hex(color), accentFor(color), numberFor(color));
  view.setBlobShadow(!quality.settings.shadows);
  scene.add(view.object);
}

function ensureRemote(id) {
  let r = remotes.get(id);
  if (r) return r;
  const p = session?.players.get(id);
  if (!p) return null;
  const v = new CarView(hex(p.color), accentFor(p.color), numberFor(p.color));
  v.setName(p.name, p.color);
  v.setBlobShadow(!quality.settings.shadows);
  scene.add(v.object);
  r = { car: new RemoteCar(terrain), view: v };
  remotes.set(id, r);
  return r;
}

function removeRemote(id) {
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.view.object);
  r.view.dispose();
  remotes.delete(id);
}

function gridSpot(slot, count) {
  const n = track.n;
  const row = Math.floor(slot / 2), col = slot % 2;
  const i = (((3 - row * 5) % n) + n) % n;
  const lat = count > 1 ? (col ? 2.6 : -2.6) : 0;
  return {
    x: track.x[i] + track.tz[i] * lat,
    z: track.z[i] - track.tx[i] * lat,
    yaw: Math.atan2(track.tx[i], track.tz[i]),
    i,
  };
}

// ---------- Estado de la app ----------
let mode = 'menu'; // menu | solo | mp
let session = null;
let finishShown = false;
let resultsTimer = 0;

const $ = (id) => document.getElementById(id);
const input = new Input();
const audio = new EngineAudio();
input.onFirstInput = () => audio.start();

function show(panel) {
  for (const id of ['menu', 'lobby', 'results']) $(id).hidden = id !== panel;
  // Sacar el foco del botón: si no, Espacio/Enter (freno de mano) lo volverían a "apretar".
  if (!panel || document.activeElement?.tagName === 'BUTTON') document.activeElement?.blur?.();
}

function prepareRace(slot, count, state = 'countdown') {
  race.reset();
  race.state = state;
  const g = gridSpot(slot, count);
  sim.reset(g.x, g.z, g.yaw);
  race.lastT = g.i;
  view.first = true;
  cam.init = false;
  finishShown = false;
  props.resetBreakables();
}

function startSolo() {
  mode = 'solo';
  setMyCar(prefs.color);
  prepareRace(0, 1);
  show(null);
}

function goMenu(err = '') {
  session?.close();
  session = null;
  for (const id of [...remotes.keys()]) removeRemote(id);
  mode = 'menu';
  if (!view) setMyCar(prefs.color);
  prepareRace(0, 1, 'menu');
  if (new URLSearchParams(location.search).has('sala')) history.replaceState(null, '', location.pathname + (LOCAL_TEST ? '?local=1' : ''));
  $('btnJoin').hidden = true;
  $('menuErr').textContent = err;
  show('menu');
}

function wireSession(s) {
  s.onLobby = () => {
    renderLobby();
    for (const id of s.players.keys()) if (id !== s.selfId) ensureRemote(id);
  };
  s.onStart = (order) => {
    const slot = Math.max(0, order.indexOf(s.selfId));
    prepareRace(slot, order.length);
    order.forEach((id, k) => {
      if (id === s.selfId) return;
      const r = ensureRemote(id);
      if (r) { const g = gridSpot(k, order.length); r.car.place(g.x, g.z, g.yaw); }
    });
    show(null);
  };
  s.onPlayerState = (id, m) => ensureRemote(id)?.car.setState(m, performance.now());
  s.onPlayerLeft = (id) => { removeRemote(id); toast('Un jugador salió de la sala'); };
  s.onFinish = () => { if (!$('results').hidden) renderResults(); };
  s.onClosed = (msg) => goMenu(msg);
}

async function createRoom() {
  setBusy(true, 'Creando sala…');
  const s = new Session({ isHost: true, name: prefs.name, color: prefs.color });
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
  setMyCar(prefs.color);
  prepareRace(0, 1, 'free');
  setBusy(false);
  renderLobby();
  show('lobby');
}

async function joinRoom(code) {
  setBusy(true, 'Conectando con la sala ' + code + '…');
  const s = new Session({ isHost: false, name: prefs.name, color: prefs.color });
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
  const me = s.players.get(s.selfId);
  setMyCar(me ? me.color : prefs.color);
  prepareRace(0, 1, 'free');
  setBusy(false);
  renderLobby();
  show('lobby');
}

function setBusy(busy, msg = '') {
  for (const id of ['btnSolo', 'btnHost', 'btnJoin']) $(id).disabled = busy;
  $('menuErr').textContent = msg;
}

// ---------- Menú ----------
const prefs = {
  name: localStorage.getItem('polvareda.name') || 'Piloto' + Math.floor(Math.random() * 90 + 10),
  color: localStorage.getItem('polvareda.color') || COLORS[0],
};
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
$('btnAgain').onclick = () => {
  if (mode === 'solo') { prepareRace(0, 1); show(null); }
  else if (session?.isHost) session.startRace();
};
$('btnCopy').onclick = async () => {
  try { await navigator.clipboard.writeText($('roomLink').value); toast('Link copiado'); }
  catch { $('roomLink').select(); }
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
  $('roomLink').value = location.origin + location.pathname + '?sala=' + session.code + (LOCAL_TEST ? '&local=1' : '');
  const list = $('lobbyList');
  list.replaceChildren();
  for (const p of session.players.values()) {
    const note = (p.id === 'host' ? 'anfitrión' : '') + (p.waiting ? ' · espera la próxima' : '');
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
    race.lapTimes.forEach((t, k) => list.append(li('#ffd59a', 'Vuelta ' + (k + 1), fmt(t), t === race.best ? 'mejor' : '')));
    $('btnAgain').hidden = false;
    $('resMsg').textContent = 'Mejor vuelta histórica: ' + fmt(race.best);
    $('btnResLeave').textContent = 'Salir al menú';
    return;
  }
  $('resTitle').textContent = 'Resultados';
  session.standings().forEach((p, k) => {
    list.append(li(p.color, `${k + 1}. ${p.name}`, p.finishTime != null ? fmt(p.finishTime) : 'en carrera…', '', p.id === session.selfId));
  });
  $('btnAgain').hidden = !session.isHost;
  $('resMsg').textContent = session.isHost ? 'Podés relargar cuando quieras (Enter).' : 'El anfitrión puede largar otra carrera.';
  $('btnResLeave').textContent = 'Salir de la sala';
}

// ---------- Calidad ----------
function applyQuality(s) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, s.pixelRatio));
  sun.castShadow = s.shadows > 0;
  if (s.shadows && sun.shadow.mapSize.x !== s.shadows) {
    sun.shadow.mapSize.set(s.shadows, s.shadows);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
  }
  props.setDensity(s.density);
  scene.fog.far = s.fogFar;
  scene.fog.near = Math.min(150, s.fogFar * 0.3);
  camera.far = s.far;
  camera.updateProjectionMatrix();
  sky.scale.setScalar((s.far * 0.85) / 1200);
  dust.mat.uniforms.uScale.value = (innerHeight / 2) * renderer.getPixelRatio();
  view?.setBlobShadow(!s.shadows);
  for (const r of remotes.values()) r.view.setBlobShadow(!s.shadows);
  $('qName').textContent = quality.name;
}
quality.onChange = (s) => { applyQuality(s); toast('Calidad gráfica: ' + quality.name); };

// ---------- Cámara ----------
const cam = { mode: 0, yaw: 0, y: 0, init: false, shake: 0, orbit: 0 };
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
const _v = new THREE.Vector3();
colliders.onHit = (v) => { cam.shake = Math.max(cam.shake, Math.min(0.5, v * 0.04)); };

function updateCamera(dt) {
  const speed = sim.speed;
  if (mode === 'menu') {
    cam.orbit += dt * 0.12;
    camera.position.set(sim.pos.x + Math.sin(cam.orbit) * 8.5, sim.pos.y + 2.6, sim.pos.z + Math.cos(cam.orbit) * 8.5);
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
    // Cámara de capó.
    camera.position.copy(_v.set(0, 2.25, 0.4).applyMatrix4(view.root.matrixWorld));
    camera.lookAt(_v.set(0, 1.9, 14).applyMatrix4(view.root.matrixWorld));
  } else {
    const far = cam.mode === 1;
    // La cámara va más alta que el techo (2,5 m) y apunta lejos: el auto queda en el tercio
    // inferior y la pista de adelante se ve por encima de él.
    const dist = far ? 11 : 7.4 + clamp(speed, 0, 50) * 0.03;
    const height = far ? 5.6 : 4.1;
    const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw);
    camera.position.set(sim.pos.x - fx * dist, cam.y + height, sim.pos.z - fz * dist);
    const minY = terrain.heightAt(camera.position.x, camera.position.z) + 1.0;
    if (camera.position.y < minY) camera.position.y = minY;
    camera.lookAt(sim.pos.x + fx * 11, cam.y + 1.0, sim.pos.z + fz * 11);
  }
  if (cam.shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * cam.shake;
    camera.position.y += (Math.random() - 0.5) * cam.shake;
    cam.shake *= Math.exp(-8 * dt);
  }
  const fov = 62 + clamp(speed, 0, 50) * 0.25;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
}

// ---------- HUD ----------
const $race = $('race'), $speed = $('speedVal'), $msg = $('msg'), $sub = $('sub');
const $warn = $('warn'), $help = $('help'), $board = $('board'), $toast = $('toast');
const mini = $('minimap').getContext('2d');
const MAP_S = 190, MAP_W = 920;
const toMap = (x, z) => [((x + MAP_W / 2) / MAP_W) * MAP_S, ((z + MAP_W / 2) / MAP_W) * MAP_S];
const mapBg = document.createElement('canvas');
mapBg.width = mapBg.height = MAP_S;
{
  const g = mapBg.getContext('2d');
  g.lineWidth = 4; g.strokeStyle = 'rgba(255,240,210,.85)'; g.lineJoin = 'round';
  g.beginPath();
  for (let i = 0; i <= track.n; i++) {
    const [u, v] = toMap(track.x[i % track.n], track.z[i % track.n]);
    i ? g.lineTo(u, v) : g.moveTo(u, v);
  }
  g.stroke();
  g.fillStyle = '#fff';
  const [u, v] = toMap(track.x[0], track.z[0]);
  g.fillRect(u - 4, v - 4, 8, 8);
}

let toastTimer = 0;
function toast(text) {
  $toast.textContent = text;
  $toast.style.opacity = '1';
  toastTimer = 2.2;
}

let hudTimer = 0;
function updateHud(dt) {
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) $toast.style.opacity = '0';
  const inGame = mode !== 'menu';
  for (const el of [$race, $board, $('speed'), $('minimap')]) el.style.display = inGame ? '' : 'none';
  $help.style.opacity = inGame && race.time < 12 && race.state !== 'free' ? '0.85' : '0';
  if (!inGame) { $msg.textContent = ''; $sub.textContent = ''; $warn.style.display = 'none'; return; }

  $speed.textContent = Math.round(sim.speed * 3.6);
  hudTimer -= dt;
  if (hudTimer <= 0) {
    hudTimer = 0.1;
    const standings = session && race.state !== 'free' ? session.standings() : null;
    let html;
    if (race.state === 'free') {
      html = `<div class="big">SALA ${session ? session.code : ''}</div><div class="dim">Manejo libre hasta que se largue</div>`;
    } else {
      const lapLine = race.state === 'finished' ? 'LLEGADA' : `VUELTA ${race.lap}/${race.laps}`;
      const last = race.lapTimes.length ? race.lapTimes[race.lapTimes.length - 1] : null;
      html = `<div class="big">${lapLine}</div>`;
      if (standings) {
        const pos = standings.findIndex((p) => p.id === session.selfId) + 1;
        html += `<div class="pos">POSICIÓN ${pos}/${standings.length}</div>`;
      }
      html += `<div>Tiempo ${fmt(race.state === 'finished' ? race.finishTime : race.time)}</div>` +
        `<div class="dim">Vuelta ${fmt(race.state === 'racing' ? race.lapTime : last)}</div>` +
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
        t.textContent = (standings ? k + 1 + '. ' : '') + p.name + (p.finishTime != null ? ' 🏁' : '');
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
function carDust(car, v, dt) {
  if (car.landImpact > 7) {
    v.rearWheelPositions(rear);
    const nBurst = Math.round(25 * quality.settings.dust);
    for (let k = 0; k < nBurst; k++) dust.emit(rear[k % 2], (Math.random() - 0.5) * 8, 1, (Math.random() - 0.5) * 8, 2.2, 1.8);
  }
  const sp = car.speed;
  if (!car.contact || sp < 3) return;
  v.rearWheelPositions(rear);
  const road = terrain.roadAt(car.pos.x, car.pos.z);
  const rate = sp * (0.35 + (1 - road) * 0.5) * dt * 4 * quality.settings.dust;
  const count = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
  for (let k = 0; k < count; k++) {
    dust.emit(rear[k % 2], -car.vel.x * 0.15, 0.5, -car.vel.z * 0.15, 1.2 + sp * 0.03, 1.6);
  }
}

// ---------- Bucle principal ----------
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const finishedInput = { throttle: 0, brake: 0.6, steer: 0, handbrake: false };
let acc = 0;
let last = performance.now();

function handleKeys() {
  if (input.wasPressed('KeyQ')) quality.cycle();
  if (input.wasPressed('KeyM')) { audio.toggleMute(); toast(audio.muted ? 'Sonido apagado' : 'Sonido encendido'); }
  if (mode === 'menu') return;
  if (input.wasPressed('KeyC')) cam.mode = (cam.mode + 1) % 3;
  if (input.wasPressed('KeyR') && (race.state === 'racing' || race.state === 'free')) {
    const q = track.nearestAny(sim.pos.x, sim.pos.z);
    sim.reset(track.x[q.i], track.z[q.i], Math.atan2(track.tx[q.i], track.tz[q.i]));
    view.first = true;
  }
  if (input.wasPressed('Escape')) {
    if (mode === 'solo') goMenu();
    else if (mode === 'mp') show($('lobby').hidden ? 'lobby' : null);
  }
  if (input.wasPressed('Enter')) {
    if (mode === 'solo') { prepareRace(0, 1); show(null); }
    else if (session?.isHost && (race.state === 'finished' || race.state === 'free')) session.startRace();
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  quality.measure(dt);

  const raw = input.poll();
  handleKeys();
  input.endFrame();

  const drive = race.state === 'racing' || race.state === 'free';
  const inp = drive ? raw : race.state === 'finished' ? finishedInput : idle;

  for (const r of remotes.values()) r.car.update(dt, now);

  acc += dt;
  while (acc >= DT) {
    sim.step(DT, inp);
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
  if (finishShown && session && !$('results').hidden && (resultsTimer -= dt) <= 0) { resultsTimer = 0.5; renderResults(); }
  if (session && mode === 'mp') session.tick(dt, sim, race.progress());

  carDust(sim, view, dt);
  view.update(sim, terrain, dt);
  for (const r of remotes.values()) {
    if (!r.car.last) { r.view.object.visible = false; continue; }
    r.view.object.visible = true;
    carDust(r.car, r.view, dt);
    r.view.update(r.car, terrain, dt);
  }
  dust.update(dt);

  sun.position.copy(sim.pos).add(SUN_OFFSET);
  sun.target.position.copy(sim.pos);

  updateCamera(dt);
  audio.update(sim.speed, inp.throttle, sim.contact);
  updateHud(dt);
  renderer.render(scene, camera);
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  dust.mat.uniforms.uScale.value = (innerHeight / 2) * renderer.getPixelRatio();
});
addEventListener('beforeunload', () => session?.close());

applyQuality(quality.settings);
goMenu();
requestAnimationFrame(frame);

// Acceso de depuración (sólo en desarrollo, no se incluye en el build final).
if (import.meta.env.DEV) window.__game = { sim, race, remotes, get session() { return session; } };
