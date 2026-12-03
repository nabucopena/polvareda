import * as THREE from 'three';
import { clamp, smoothstep } from './noise.js';
import { CarSim } from './carSim.js';
import { CarView } from './carView.js';
import { makeSky, Dust } from './effects.js';
import { Input } from './input.js';
import { EngineAudio } from './audio.js';
import { Race, fmt } from './race.js';
import { collideCars } from './collide.js';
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
// faros: por óptica, un cono abierto hacia su lado y una luz larga sin borde (penumbra total: se
// desvanece en gradiente desde el centro), así se ven dos manchas separadas que se estiran lejos
const headlights = [];
for (const x of [-0.72, 0.72]) {
  for (const [ang, pen, spread, dist, ty, I] of [[0.5, 0.45, 16, 30, -1.75, 6], [0.3, 1, 10, 70, -2.1, 24]]) {
    const l = new THREE.SpotLight(0xfff1d6, 0, 260, ang, pen, 0.5);
    l.position.set(x, 1.22, 2.6);
    l.target.position.set(x * spread, ty, dist);
    l.userData.I = I;
    l.visible = false;
    headlights.push(l);
  }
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
    l.position.set(0, 1.22, 2.6).applyMatrix4(m);
    l.target.position.set(0, -1.0, 60).applyMatrix4(m);
    l.target.updateMatrixWorld();
    l.intensity = 8;
  });
}
// luz de relleno al ras del piso: baja, ancha y suave, ilumina desde el paragolpes hasta donde
// empiezan los faros (si no, queda un hueco negro justo adelante del capot)
const groundFill = new THREE.SpotLight(0xffeccc, 0, 22, 1.0, 1, 1);
groundFill.position.set(0, 0.8, 2.7);
groundFill.target.position.set(0, -1.6, 7);
groundFill.visible = false;
function attachHeadlights() {
  if (!view) return;
  for (const l of headlights) { view.body.add(l, l.target); }
  view.body.add(groundFill, groundFill.target);
}

const dust = new Dust();
scene.add(dust.points);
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

// ---------- Autos ----------
const sim = new CarSim(null);
sim.assist = localStorage.getItem('polvareda.assist') !== '0';
let view = null;
const remotes = new Map(); // id -> { car: RemoteCar, view: CarView }
const hex = (css) => parseInt(css.slice(1), 16);
const accentFor = (css) => (css === '#f2f2f2' ? 0x2a2a2e : 0xf2efe8);
const numberFor = (css) => [7, 21, 3, 88, 12, 44, 9, 1][Math.max(0, COLORS.indexOf(css))];

let myCarColor = null;
function setMyCar(color) {
  if (view && color === myCarColor) return;
  myCarColor = color;
  const old = view;
  if (old) { scene.remove(old.object); old.dispose(); }
  view = new CarView(hex(color), accentFor(color), numberFor(color));
  attachHeadlights();
  view.setBlobShadow(!quality.settings.shadows);
  scene.add(view.object);
}

function ensureRemote(id) {
  let r = remotes.get(id);
  if (r) return r;
  const p = session?.players.get(id);
  if (!p || !W) return null;
  const v = new CarView(hex(p.color), accentFor(p.color), numberFor(p.color));
  v.setName(p.name, p.color);
  v.setBlobShadow(!quality.settings.shadows);
  scene.add(v.object);
  r = { car: new RemoteCar(W.terrain), view: v };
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
  sim.track = W.track;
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
  smoke.mat.uniforms.color.value.set(P.smoke);
  splash.mat.uniforms.color.value.set(P.splash);
  stars.visible = night;
  for (const l of headlights) { l.visible = night; l.intensity = night ? l.userData.I : 0; }
  for (const l of remoteBeams) { l.visible = night; l.intensity = 0; }
  groundFill.visible = night; groundFill.intensity = night ? 8 : 0;
}
function setNight(on) {
  night = !!on;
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
  for (const id of ['menu', 'lobby', 'results']) $(id).hidden = id !== panel;
  // Sacar el foco del botón: si no, Espacio/Enter (freno de mano) lo volverían a "apretar".
  if (!panel || document.activeElement?.tagName === 'BUTTON') document.activeElement?.blur?.();
}

function prepareRace(slot, count, state = 'countdown', goAt = null) {
  race.reset(goAt);
  sim.resetDamage();
  repairMsg = 0;
  race.state = state;
  const g = gridSpot(slot, count);
  sim.reset(g.x, g.z, g.yaw);
  race.lastT = g.i;
  view.first = true;
  cam.init = false;
  finishShown = false;
  W.resetBreakables();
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
  setMyCar(prefs.color);
  prepareRace(0, 1);
  show(null);
}

/** Volver al menú. startup=true al abrir la página: respeta el link de sala (?sala=CÓDIGO). */
function goMenu(err = '', startup = false) {
  session?.close();
  session = null;
  for (const id of [...remotes.keys()]) removeRemote(id);
  mode = 'menu';
  if (night !== prefs.night) setNight(prefs.night); // si venía de una sala de noche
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
  s.onStart = async (order, trackId, goAt, damageOn, nightOn) => {
    if (!W || W.id !== trackId) await loadWorld(trackId);
    sim.damageOn = damageOn !== false;
    setNight(nightOn);
    const slot = Math.max(0, order.indexOf(s.selfId));
    prepareRace(slot, order.length, 'countdown', goAt);
    order.forEach((id, k) => {
      if (id === s.selfId) return;
      const r = ensureRemote(id);
      if (r) { const g = gridSpot(k, order.length); r.car.place(g.x, g.z, g.yaw); }
    });
    show(null);
  };
  s.onPlayerState = (id, m) => { if (W && W.id === s.track) ensureRemote(id)?.car.setState(m, performance.now()); };
  s.onPlayerLeft = (id) => { removeRemote(id); toast('Un jugador salió de la sala'); };
  s.onFinish = () => { if (!$('results').hidden) renderResults(); };
  s.onClosed = (msg) => goMenu(msg);
  s.onReconnecting = () => toast('Se cortó la conexión, reconectando…');
  s.onReconnected = () => toast('Reconectado');
}

async function createRoom() {
  setBusy(true, 'Creando sala…');
  await transportReady;
  const s = new Session({ isHost: true, name: prefs.name, color: prefs.color, track: prefs.track, damage: prefs.damage, night: prefs.night });
  sim.damageOn = prefs.damage;
  setNight(prefs.night);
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
};
night = prefs.night;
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
  $('lobbyVisibleRow').hidden = !session.isHost || transport.kind !== 'relay' || LOCAL_TEST;
  if (session.isHost) $('lobbyVisible').checked = session.visible;
  if (session.isHost) $('lobbyDamage').checked = session.damage;
  showTrackDesc();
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
    if (race.open) list.append(li('#ffd59a', W.name, fmt(race.finishTime), race.finishTime === race.best ? 'récord' : ''));
    else race.lapTimes.forEach((t, k) => list.append(li('#ffd59a', 'Vuelta ' + (k + 1), fmt(t), t === race.best ? 'mejor' : '')));
    $('btnAgain').hidden = false;
    $('resMsg').textContent = (race.open ? 'Récord del tramo: ' : 'Mejor vuelta histórica: ') + fmt(race.best);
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
  smoke.mat.uniforms.uScale.value = splash.mat.uniforms.uScale.value = dust.mat.uniforms.uScale.value;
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
      fog = Math.max(fog, (w.fog || 0) * k); rn = Math.max(rn, (w.rain || 0) * k); wind = Math.max(wind, (w.wind || 0) * k);
    }
  }
  // niebla de altura: en las zonas altas el auto se mete en las nubes (también fuera del camino),
  // en bancos que van y vienen con el viento
  const FA = W?.fogAlt;
  if (FA && mode !== 'menu') {
    const px = camera.position.x, pz = camera.position.z, tt = now / 1000;
    const bank = 0.72 + 0.32 * Math.sin(px * 0.0023 + tt * 0.03) * Math.sin(pz * 0.0019 - tt * 0.025 + 1.3);
    fog = Math.max(fog, FA.max * smoothstep(FA.from, FA.full, camera.position.y) * clamp(bank, 0, 1));
  }
  const a = 1 - Math.exp(-2 * dt);
  weatherNow.fog += (fog - weatherNow.fog) * a; weatherNow.rain += (rn - weatherNow.rain) * a; weatherNow.wind += (wind - weatherNow.wind) * a;
  const wf = weatherNow.fog, wr = weatherNow.rain, ww = weatherNow.wind;
  if (Wz || FA) { // se recalcula desde los valores base en cada cuadro (no se acumula)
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
  if (!mist) return;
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
    // Cámara de cabina: justo delante del parabrisas, a la altura de los ojos del piloto,
    // con el capó a la vista abajo. Sigue el chasis (no el cabeceo de la carrocería).
    camera.position.copy(_v.set(0, 2.08, 1.32).applyMatrix4(view.root.matrixWorld));
    camera.lookAt(_v.set(0, 1.2, 22).applyMatrix4(view.root.matrixWorld));
  } else {
    // La cámara va más alta que el techo (2,5 m) y apunta lejos: el auto queda en el tercio
    // inferior y la pista de adelante se ve por encima de él.
    const far = cam.mode === 1;
    const dist = far ? 11 : 7.4 + clamp(speed, 0, 50) * 0.03;
    const height = far ? 5.6 : 4.1;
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
  const fov = (cam.mode === 2 ? 76 : 62) + clamp(speed, 0, 55) * (cam.mode === 2 ? 0.26 : 0.3); // más velocidad, más campo: se siente rápido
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
const mirrorVisible = () => mode !== 'menu' && (mirror.mode === 1 || (mirror.mode === 0 && cam.mode === 2));

function renderMirror() {
  if (!mirrorVisible()) return;
  const m = view.root.matrixWorld;
  mirror.cam.position.copy(_v.set(0, 2.5, -3.1).applyMatrix4(m));
  mirror.cam.lookAt(_v.set(0, 1.9, -30).applyMatrix4(m));
  mirror.cam.far = camera.far; // tiene que llegar hasta la esfera del cielo
  mirror.cam.updateProjectionMatrix();
  renderer.shadowMap.autoUpdate = false; // reusar las sombras del cuadro principal
  renderer.setRenderTarget(mirror.target);
  renderer.render(scene, mirror.cam);
  renderer.setRenderTarget(null);
  renderer.shadowMap.autoUpdate = true;
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.render(mirror.scene, mirror.ortho);
  renderer.autoClear = true;
}

// ---------- HUD ----------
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
      }
      html += `<div>Tiempo ${fmt(race.state === 'finished' ? race.finishTime : race.time)}</div>`;
      if (race.open) html += `<div class="dim">Récord ${fmt(race.best)}</div>`;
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
function carDust(car, v, dt) {
  if (car.landImpact > 7) {
    v.rearWheelPositions(rear);
    const nBurst = Math.round(25 * quality.settings.dust);
    for (let k = 0; k < nBurst; k++) dust.emit(rear[k % 2], (Math.random() - 0.5) * 8, 1, (Math.random() - 0.5) * 8, 2.2, 1.8);
  }
  const sp = car.speed;
  if (!car.contact || sp < 1) return;
  const sf = W.terrain.surfaceAt ? W.terrain.surfaceAt(car.pos.x, car.pos.z) : null;
  if (sp < 3 && !(sf && (sf.kind === 'agua' || sf.kind === 'vado'))) return;
  if (sf && (sf.kind === 'agua' || sf.kind === 'vado')) {
    // agua: salpicaduras hacia los costados y arriba, más cuanto más rápido
    v.rearWheelPositions(rear);
    // también se ve a poca velocidad; más rápido, más agua y más alto
    const rate = (6 + sp * 2.2) * dt * 4 * quality.settings.dust;
    const n = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
    for (let k = 0; k < n; k++) splash.emit(rear[k % 2], (Math.random() - 0.5) * (2 + sp * 0.5), 2.5 + sp * 0.25 + Math.random() * 1.5, (Math.random() - 0.5) * (2 + sp * 0.5), 0.8 + Math.random() * 0.6, 1.0);
    return;
  }
  const road = sf ? sf.grip : W.terrain.roadAt(car.pos.x, car.pos.z);
  if (road >= 0.99) return; // en asfalto no se levanta polvo
  v.rearWheelPositions(rear);
  const rate = sp * (0.35 + (1 - road) * 0.5) * dt * 4 * quality.settings.dust;
  const count = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
  for (let k = 0; k < count; k++) {
    dust.emit(rear[k % 2], -car.vel.x * 0.15, 0.5, -car.vel.z * 0.15, 1.2 + sp * 0.03, 1.6);
  }
}

const _hood = new THREE.Vector3();
function carSmoke(car, v, dt) {
  const t = car.damageTotal || 0;
  if (t < 0.35) return;
  const rate = (t - 0.35) * 45 * dt * quality.settings.dust;
  const count = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
  if (!count) return;
  _hood.set(0, 1.7, 1.9).applyMatrix4(v.root.matrixWorld);
  for (let k = 0; k < count; k++) smoke.emit(_hood, car.vel.x * 0.3, 1.8, car.vel.z * 0.3, 0.9, 2.2);
}

// ---------- Reparación ----------
let repairMsg = 0;
function updateRepair(dt) {
  if (!sim.damageOn || !W.repairZones || (race.state !== 'racing' && race.state !== 'free')) return;
  if (sim.speed > 1.5 || sim.damageTotal <= 0) return;
  for (const zn of W.repairZones) {
    if ((sim.pos.x - zn.x) ** 2 + (sim.pos.z - zn.z) ** 2 > zn.r * zn.r) continue;
    if (sim.repair(dt)) repairMsg = 0.4;
    return;
  }
}

// ---------- Daño visible desde la cabina: parabrisas rajado ----------
// (el daño se ve en el auto; desde adentro, el vidrio se raja con los golpes de adelante)
const crackCv = $('crack'), crackG = crackCv.getContext('2d');
function drawCracks() {
  const w = (crackCv.width = innerWidth), h = (crackCv.height = innerHeight);
  crackG.clearRect(0, 0, w, h);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  crackG.save(); crackG.beginPath(); crackG.rect(0, 0, w, h * 0.7); crackG.clip(); // sólo el parabrisas
  crackG.strokeStyle = 'rgba(235,242,245,.85)';
  crackG.shadowColor = 'rgba(0,0,0,.35)';
  crackG.shadowBlur = 2;
  for (const [cx, cy, n] of [[0.28, 0.3, 11], [0.71, 0.22, 8], [0.52, 0.42, 6]]) {
    const ox = cx * w, oy = cy * h;
    for (let k = 0; k < n; k++) {
      let x = ox, y = oy, a = (k / n) * Math.PI * 2 + rnd() * 0.5;
      crackG.lineWidth = 1.6;
      crackG.beginPath(); crackG.moveTo(x, y);
      const L = (0.12 + rnd() * 0.25) * w;
      for (let s = 0; s < L; s += 14) { a += (rnd() - 0.5) * 0.5; x += Math.cos(a) * 14; y += Math.sin(a) * 14; crackG.lineTo(x, y); }
      crackG.stroke();
    }
    // anillos alrededor del impacto
    crackG.lineWidth = 1;
    for (const r of [18, 34]) { crackG.beginPath(); for (let t = 0; t <= 1.001; t += 0.08) { const rr = r * (0.8 + rnd() * 0.4), aa = t * Math.PI * 2; crackG.lineTo(ox + Math.cos(aa) * rr, oy + Math.sin(aa) * rr); } crackG.stroke(); }
  }
  crackG.restore();
}
drawCracks();
addEventListener('resize', drawCracks);
function drawDamage() {
  const f = mode !== 'menu' && sim.damageOn && cam.mode === 2 ? clamp((sim.damage.front - 0.12) * 1.5, 0, 0.9) : 0;
  crackCv.style.opacity = f.toFixed(2);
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
  if (input.wasPressed('KeyC')) { cam.mode = (cam.mode + 1) % 3; localStorage.setItem('polvareda.cam', String(cam.mode)); }
  if (input.wasPressed('KeyV')) {
    mirror.mode = (mirror.mode + 1) % 3;
    localStorage.setItem('polvareda.mirror', String(mirror.mode));
    toast(['Espejo: sólo en vista de cabina', 'Espejo: siempre', 'Espejo: apagado'][mirror.mode]);
  }
  if (input.wasPressed('KeyT')) {
    sim.assist = !sim.assist;
    localStorage.setItem('polvareda.assist', sim.assist ? '1' : '0');
    toast(sim.assist ? 'Autocorrección en rectas: activada' : 'Autocorrección en rectas: desactivada');
  }
  if (input.wasPressed('KeyR') && sim.overState !== 'ok') {
    sim.startPush(); // volcado: el piloto se baja a empujar ya (dando vueltas todavía no se puede)
  } else if (input.wasPressed('KeyR') && (race.state === 'racing' || race.state === 'free')) {
    const tr = W.track;
    const q = tr.nearestAny(sim.pos.x, sim.pos.z);
    sim.reset(tr.x[q.i], tr.z[q.i], Math.atan2(tr.tx[q.i], tr.tz[q.i]));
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
  if (!W || !view) return;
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

  updateRepair(dt);
  carDust(sim, view, dt);
  carSmoke(sim, view, dt);
  view.update(sim, W.terrain, dt);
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
    carDust(r.car, r.view, dt);
    carSmoke(r.car, r.view, dt);
    r.view.update(r.car, W.terrain, dt);
  }
  dust.update(dt);
  smoke.update(dt);
  splash.update(dt);

  sun.position.copy(sim.pos).add(SUN_OFFSET);
  sun.target.position.copy(sim.pos);

  updateCamera(dt);
  updateAtmosphere();
  updateWeather(dt, now);
  updateRemoteBeams();
  W.update(camera.position, scene.fog.far);
  audio.update(sim.speed, inp.throttle, sim.contact);
  updateHud(dt);
  drawDamage();
  renderer.render(scene, camera);
  renderMirror();
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  dust.mat.uniforms.uScale.value = (innerHeight / 2) * renderer.getPixelRatio();
  smoke.mat.uniforms.uScale.value = splash.mat.uniforms.uScale.value = dust.mat.uniforms.uScale.value;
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
if (import.meta.env.DEV) window.__game = { THREE, renderer, scene, camera, sky, sim, race, remotes, get W() { return W; }, get session() { return session; }, get view() { return view; } };
