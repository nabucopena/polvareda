import * as THREE from 'three';

// Público en las curvas cerradas. Cada grupo se arma con la pista y la semilla de la carrera (igual
// en todas las máquinas de la sala). Cada persona mira hacia dónde va cada auto en el próximo
// segundo y medio: si la va a pasar cerca, sale corriendo de costado, y si igual se le viene encima,
// salta a un lado. Nunca la tocan (no hay choque con la gente). Saludan cuando pasa un auto y,
// pasado el susto, vuelven a su lugar caminando.

const SHIRTS = [0xc0392b, 0x2e86c1, 0xf1c40f, 0x27ae60, 0xe67e22, 0xecf0f1, 0x8e44ad, 0x34495e, 0x16a085, 0xd35400, 0x1f3a93, 0xb03a2e];
const PANTS = [0x2c3e50, 0x34495e, 0x5d4e37, 0x1b2631, 0x6e6255, 0x283747];
const SKIN = [0xe0b48a, 0xc68e5e, 0xa8714a, 0x8d5a36, 0xf0c8a0];
const HATS = [0xf4f1ea, 0xc0392b, 0x1f3a93, 0x2c2c2c, 0xd9c08a];
const RUN = 5.5, WALK = 1.1, LOOK = 1.8, SAFE = 4.5, DIVE = 7;

function buildPerson(rnd) {
  const g = new THREE.Group();
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const shirt = new THREE.MeshLambertMaterial({ color: pick(SHIRTS) });
  const pants = new THREE.MeshLambertMaterial({ color: pick(PANTS) });
  const skin = new THREE.MeshLambertMaterial({ color: pick(SKIN) });
  const k = 0.92 + rnd() * 0.16; // altura
  const legs = [], arms = [];
  for (const sx of [-1, 1]) {
    const hip = new THREE.Group(); hip.position.set(sx * 0.1, 0.86 * k, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.86 * k, 0.16), pants); leg.position.y = -0.43 * k;
    hip.add(leg); g.add(hip); legs.push(hip);
    const sh = new THREE.Group(); sh.position.set(sx * 0.26, 1.42 * k, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.62 * k, 0.12), shirt); arm.position.y = -0.3 * k;
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), skin); hand.position.y = -0.64 * k;
    sh.add(arm, hand); g.add(sh); arms.push(sh);
  }
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.6 * k, 0.24), shirt); torso.position.y = 1.16 * k;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.22), skin); head.position.y = 1.6 * k;
  g.add(torso, head);
  if (rnd() < 0.45) {
    const hat = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.3), new THREE.MeshLambertMaterial({ color: pick(HATS) }));
    hat.position.y = 1.74 * k; g.add(hat);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, legs, arms };
}

export class Crowd {
  constructor(scene) {
    this.scene = scene;
    this.people = [];
  }

  clear() {
    for (const p of this.people) if (p.mesh) this.drop(p);
    this.people = [];
  }

  drop(p) {
    this.scene.remove(p.mesh.group);
    p.mesh.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    p.mesh = null;
  }

  /** Arma los grupos en las curvas cerradas de la pista (igual en todas las máquinas de la sala). */
  setup(track, terrain, seed, from = 0, to = track.n) {
    this.clear();
    this.terrain = terrain;
    let x = ((seed ^ 0x9e3779b9) >>> 0) || 1;
    const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
    this.rnd = rnd;
    const n = track.n, step = track.step, w = Math.max(2, Math.round(15 / step));
    const at = (i) => (track.open ? Math.max(0, Math.min(n - 1, i)) : ((i % n) + n) % n);
    const heading = (i) => Math.atan2(track.tx[i], track.tz[i]);
    let last = -1e9;
    for (let i = from + w; i < to - w; i++) {
      let d = heading(at(i + w)) - heading(at(i - w));
      d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 0.9) continue; // curvas de más de ~50° en 30 m
      // el vértice: donde más dobla en la zona
      let bi = i, bd = Math.abs(d);
      for (let j = i; j < Math.min(to - w, i + 3 * w); j++) {
        let e = heading(at(j + w)) - heading(at(j - w)); e = Math.abs(Math.atan2(Math.sin(e), Math.cos(e)));
        if (e > bd) { bd = e; bi = j; }
      }
      i = bi + 3 * w;
      if ((bi - last) * step < 200 || rnd() < 0.2) continue; // no en todas
      last = bi;
      const half = track.half[bi] || 4;
      const turn = Math.sign(d); // + = dobla hacia s+ (izquierda según la tangente)
      const count = 4 + Math.floor(rnd() * 6);
      for (let k = 0; k < count; k++) {
        // la mayoría afuera de la curva (por donde se abre un auto); algunos adentro
        const out = rnd() < 0.75 ? -turn : turn;
        const s = out * (half + 3 + rnd() * 4);
        const along = (rnd() - 0.5) * 22;
        const j = at(bi + Math.round(along / step));
        const hx = track.x[j] + track.tz[j] * s, hz = track.z[j] - track.tx[j] * s;
        // no en un barranco ni arriba de un paredón
        const dh = terrain.heightAt(hx, hz) - track.h[j];
        if (Math.abs(dh) > 2.5) continue;
        this.people.push({
          hx, hz, x: hx, z: hz, nx: track.tz[j] * Math.sign(s), nz: -track.tx[j] * Math.sign(s), ax: track.tx[j], az: track.tz[j], // hacia afuera del camino y a lo largo
          face: Math.atan2(-track.tz[j] * Math.sign(s), track.tx[j] * Math.sign(s)), // mirando al camino
          yaw: 0, state: 'idle', tx: 0, tz: 0, scared: 0, cheer: 0, phase: rnd() * 6, seed: rnd() * 1e9 | 0, mesh: null,
        });
        const p = this.people[this.people.length - 1];
        p.yaw = p.face + (rnd() - 0.5) * 0.8;
      }
    }
  }

  /** cars: [{ pos, vel }] de todos los autos (propio, de la sala, automático). */
  update(dt, camera, cars) {
    if (!this.people.length) return;
    const cam = camera.position, T = this.terrain;
    for (const p of this.people) {
      const dc = Math.hypot(p.x - cam.x, p.z - cam.z);
      if (dc < 260 && !p.mesh) {
        let s = p.seed || 1; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
        p.mesh = buildPerson(r); this.scene.add(p.mesh.group);
      } else if (dc > 340 && p.mesh) this.drop(p);
      if (dc > 400) continue; // lejos de la cámara no pasa nada que se vea
      // ¿algún auto viene hacia acá? Se suma el escape de cada uno (más el que llega antes)
      let ex = 0, ez = 0, threat = false, dive = null, near = Infinity;
      for (const c of cars) {
        const vx = c.vel.x, vz = c.vel.z, v = Math.hypot(vx, vz);
        const rx = p.x - c.pos.x, rz = p.z - c.pos.z, d = Math.hypot(rx, rz);
        near = Math.min(near, d);
        if (v < 4 || d > 90) continue;
        const tc = Math.max(0, Math.min(LOOK, (rx * vx + rz * vz) / (v * v))); // cuándo pasa más cerca
        const mx = p.x - (c.pos.x + vx * tc), mz = p.z - (c.pos.z + vz * tc), md = Math.hypot(mx, mz); // del paso más cerca hacia mí
        if (md > SAFE + v * 0.06) continue;
        threat = true;
        // a último momento: tirarse de costado a la trayectoria, para el lado que más lo aleja
        if (tc < 0.7 && md < 3 && (!dive || tc < dive.tc)) {
          let px = -vz / v, pz = vx / v;
          if (px * mx + pz * mz < 0) { px = -px; pz = -pz; }
          dive = { tc, x: px, z: pz };
        }
        // si no: hacia afuera del camino, corriéndose a lo largo para el lado contrario al auto
        const along = Math.sign(mx * p.ax + mz * p.az) || 1;
        const w = 1 / (tc + 0.3);
        ex += (p.nx + p.ax * along * 0.6) * w; ez += (p.nz + p.az * along * 0.6) * w;
      }
      if (near < 30) p.cheer = Math.min(1, p.cheer + dt * 3); else p.cheer = Math.max(0, p.cheer - dt);
      let speed = 0;
      if (dive) {
        p.x += dive.x * DIVE * dt; p.z += dive.z * DIVE * dt; speed = DIVE;
        p.tx = p.x + dive.x * 2; p.tz = p.z + dive.z * 2;
        p.state = 'run'; p.scared = 3;
      } else if (threat) {
        const L = Math.hypot(ex, ez) || 1;
        p.tx = p.x + (ex / L) * 6; p.tz = p.z + (ez / L) * 6; // se va recalculando con cada auto
        p.state = 'run'; p.scared = 3;
      }
      if (!dive && p.state === 'run') {
        p.scared -= dt;
        speed = this.moveTo(p, p.tx, p.tz, RUN, dt);
        if (p.scared <= 0 && !threat) p.state = 'back';
      } else if (p.state === 'back') {
        speed = this.moveTo(p, p.hx, p.hz, WALK, dt);
        if (Math.hypot(p.x - p.hx, p.z - p.hz) < 0.2) p.state = 'idle';
      }
      // nunca adentro de un auto: si igual quedó pegado, se corre lo justo
      for (const c of cars) {
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
        const rx = p.x - c.pos.x, rz = p.z - c.pos.z;
        const u = Math.max(-2.2, Math.min(2.2, rx * fx + rz * fz)); // a lo largo de la carrocería
        const qx = rx - fx * u, qz = rz - fz * u, q = Math.hypot(qx, qz);
        if (q < 1.45) { const k = (1.45 - q) / (q || 1); p.x += (q ? qx : -fz) * k; p.z += (q ? qz : fx) * k; }
      }
      if (!p.mesh) continue;
      // dibujo
      if (speed < 0.1) { let dy = p.face - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.yaw += dy * Math.min(1, dt * 2); }
      const g = p.mesh.group;
      g.position.set(p.x, T.heightAt(p.x, p.z), p.z);
      g.rotation.y = p.yaw;
      p.phase += dt * (speed > 0.1 ? speed * 2.2 : 1);
      const sw = speed > 0.1 ? Math.sin(p.phase) * Math.min(0.9, 0.3 + speed * 0.12) : 0;
      const [l0, l1] = p.mesh.legs, [a0, a1] = p.mesh.arms;
      l0.rotation.x = sw; l1.rotation.x = -sw;
      if (speed > 0.1) { a0.rotation.x = -sw; a1.rotation.x = sw; a0.rotation.z = a1.rotation.z = 0; }
      else {
        // saludando: brazos arriba y moviéndose
        const up = p.cheer * (2.6 + 0.3 * Math.sin(p.phase * 7));
        a0.rotation.x = a1.rotation.x = 0;
        a0.rotation.z = -up * 0.9 - 0.05; a1.rotation.z = up * 0.9 + 0.05;
        g.position.y += p.cheer * Math.max(0, Math.sin(p.phase * 6)) * 0.08; // saltitos
      }
    }
  }

  moveTo(p, x, z, v, dt) {
    const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return 0;
    const go = Math.min(d, v * dt);
    p.x += (dx / d) * go; p.z += (dz / d) * go;
    let dy = Math.atan2(dx, dz) - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    p.yaw += dy * Math.min(1, dt * 10);
    return v;
  }
}
