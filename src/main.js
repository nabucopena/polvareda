import * as THREE from 'three';
import { makeNoise2D, clamp } from './noise.js';
import { Track } from './track.js';
import { Terrain, makeBaseHeight } from './terrain.js';
import { CarSim } from './carSim.js';
import { CarView } from './carView.js';
import { buildProps } from './props.js';
import { makeSky, Dust } from './effects.js';
import { Input } from './input.js';
import { EngineAudio } from './audio.js';
import { Race, fmt } from './race.js';

const SEED = 2026;
const DT = 1 / 120; // paso fijo de física

// ---------- Mundo ----------
const noise = makeNoise2D(SEED);
const baseHeight = makeBaseHeight(noise);
const track = new Track(baseHeight, SEED);
const terrain = new Terrain(baseHeight, track, noise);
const race = new Race(track, 3);

// ---------- Render ----------
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const HORIZON = 0xecd9b8;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(HORIZON, 150, 750);
const sky = makeSky(HORIZON, 0x5f9ad8);
scene.add(sky);

const camera = new THREE.PerspectiveCamera(65, innerWidth / innerHeight, 0.3, 2000);

scene.add(new THREE.HemisphereLight(0xcfe3ff, 0xb38a5c, 1.3));
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
const SUN_OFFSET = new THREE.Vector3(90, 140, 50);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 10, far: 400 });
sun.shadow.bias = -0.0005;
scene.add(sun, sun.target);

scene.add(terrain.mesh);
buildProps(scene, terrain, track, race.checkpoints);

const dust = new Dust();
scene.add(dust.points);

// ---------- Auto ----------
const sim = new CarSim(terrain);
const view = new CarView();
scene.add(view.root);

function placeAtTrack(i) {
  const yaw = Math.atan2(track.tx[i], track.tz[i]);
  sim.reset(track.x[i], track.z[i], yaw);
}

function restart() {
  race.reset();
  placeAtTrack(3);
  view.first = true;
  cam.init = false;
}

// ---------- Entrada y sonido ----------
const input = new Input();
const audio = new EngineAudio();
input.onFirstInput = () => audio.start();

// ---------- Cámara ----------
const cam = { mode: 0, pos: new THREE.Vector3(), init: false, shake: 0 };
const _look = new THREE.Vector3();
const _fwd = new THREE.Vector3();

function updateCamera(dt) {
  const speed = sim.speed;
  // Seguir la dirección de la velocidad cuando va rápido (se ve mejor en derrapes).
  _fwd.set(Math.sin(sim.yaw), 0, Math.cos(sim.yaw));
  if (speed > 8 && sim.forwardSpeed > 0) {
    _fwd.lerp(new THREE.Vector3(sim.vel.x / speed, 0, sim.vel.z / speed), 0.35).normalize();
  }
  const far = cam.mode === 1;
  const dist = (far ? 14 : 8.5) + speed * 0.05;
  const height = far ? 5.5 : 3.3;
  const desired = new THREE.Vector3().copy(sim.pos).addScaledVector(_fwd, -dist);
  desired.y += height;
  if (!cam.init) { cam.pos.copy(desired); cam.init = true; }
  const kh = 1 - Math.exp(-7 * dt), kv = 1 - Math.exp(-4 * dt);
  cam.pos.x += (desired.x - cam.pos.x) * kh;
  cam.pos.z += (desired.z - cam.pos.z) * kh;
  cam.pos.y += (desired.y - cam.pos.y) * kv;
  const minY = terrain.heightAt(cam.pos.x, cam.pos.z) + 1.2;
  if (cam.pos.y < minY) cam.pos.y = minY;

  camera.position.copy(cam.pos);
  if (cam.shake > 0) {
    camera.position.x += (Math.random() - 0.5) * cam.shake;
    camera.position.y += (Math.random() - 0.5) * cam.shake;
    cam.shake *= Math.exp(-8 * dt);
  }
  _look.copy(sim.pos).addScaledVector(_fwd, 4);
  _look.y += 1.4;
  camera.lookAt(_look);
  const fov = 62 + clamp(speed, 0, 50) * 0.28;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
}

// ---------- HUD ----------
const $race = document.getElementById('race');
const $speed = document.getElementById('speedVal');
const $msg = document.getElementById('msg');
const $sub = document.getElementById('sub');
const $warn = document.getElementById('warn');
const $help = document.getElementById('help');
const mini = document.getElementById('minimap').getContext('2d');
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

function updateHud() {
  $speed.textContent = Math.round(sim.speed * 3.6);
  const lapLine = race.state === 'finished' ? 'TERMINADO' : `VUELTA ${race.lap}/${race.laps}`;
  const last = race.lapTimes.length ? race.lapTimes[race.lapTimes.length - 1] : null;
  $race.innerHTML =
    `<div class="big">${lapLine}</div>` +
    `<div>Tiempo ${fmt(race.time)}</div>` +
    `<div class="dim">Vuelta ${fmt(race.state === 'racing' ? race.lapTime : last)}</div>` +
    `<div class="dim">Última ${fmt(last)} · Mejor ${fmt(race.best)}</div>`;

  let msg = '', sub = '';
  if (race.state === 'countdown') {
    const c = Math.ceil(race.countdown);
    msg = c > 3 ? '' : String(c);
    sub = 'Preparado…';
  } else if (race.state === 'finished') {
    msg = 'LLEGADA';
    sub = `Tiempo total ${fmt(race.time)} — Enter para correr de nuevo`;
  } else if (race.flash) {
    msg = race.flash.text;
  }
  $msg.textContent = msg;
  $msg.style.fontSize = msg.length > 3 ? '64px' : '96px';
  $sub.textContent = sub;
  $warn.style.display = race.wrongWay ? 'block' : 'none';
  $help.style.opacity = race.time > 12 ? '0' : '0.85';

  mini.clearRect(0, 0, MAP_S, MAP_S);
  mini.drawImage(mapBg, 0, 0);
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

// ---------- Bucle principal ----------
const idle = { throttle: 0, brake: 0, steer: 0, handbrake: false };
const finishedInput = { throttle: 0, brake: 0.6, steer: 0, handbrake: false };
const rear = [new THREE.Vector3(), new THREE.Vector3()];
let acc = 0;
let last = performance.now();

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;

  const raw = input.poll();
  if (input.wasPressed('Enter')) restart();
  if (input.wasPressed('KeyM')) audio.toggleMute();
  if (input.wasPressed('KeyC')) cam.mode = (cam.mode + 1) % 2;
  if (input.wasPressed('KeyR') && race.state === 'racing') {
    placeAtTrack(track.nearestAny(sim.pos.x, sim.pos.z).i);
    view.first = true;
  }
  input.endFrame();

  const inp = race.state === 'racing' ? raw : race.state === 'finished' ? finishedInput : idle;
  acc += dt;
  while (acc >= DT) {
    sim.step(DT, inp);
    acc -= DT;
  }
  if (sim.landImpact > 7) {
    cam.shake = Math.min(0.6, sim.landImpact * 0.04);
    view.rearWheelPositions(rear);
    for (let k = 0; k < 25; k++) dust.emit(rear[k % 2], (Math.random() - 0.5) * 8, 1, (Math.random() - 0.5) * 8, 2.2, 1.8);
  }

  race.update(dt, sim);
  view.update(sim, terrain, dt);

  // Polvo detrás de las ruedas traseras (más en arena suelta).
  const sp = sim.speed;
  if (sim.contact && sp > 3) {
    view.rearWheelPositions(rear);
    const rate = sp * (0.35 + (1 - sim.road) * 0.5) * dt * 4;
    const count = Math.floor(rate) + (Math.random() < rate % 1 ? 1 : 0);
    for (let k = 0; k < count; k++) {
      dust.emit(rear[k % 2], -sim.vel.x * 0.15, 0.5, -sim.vel.z * 0.15, 1.2 + sp * 0.03, 1.6);
    }
  }
  dust.update(dt);

  sun.position.copy(sim.pos).add(SUN_OFFSET);
  sun.target.position.copy(sim.pos);

  updateCamera(dt);
  audio.update(sp, inp.throttle, sim.contact);
  updateHud();
  renderer.render(scene, camera);
}

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  dust.mat.uniforms.uScale.value = (innerHeight / 2) * Math.min(devicePixelRatio, 2);
});

restart();
requestAnimationFrame(frame);
