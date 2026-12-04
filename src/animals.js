import * as THREE from 'three';

// Animales sueltos en el camino (vacas, burros, guanacos): aparecen de vez en cuando más adelante,
// cruzando despacio o parados al costado. Con bocina se apuran a salir del camino; a veces se
// quedan quietos mirando el auto. Si se los choca, golpean la trompa y salen corriendo.
// (Cada jugador ve los suyos: no se sincronizan en la sala.)

const SPECIES = {
  vaca: { r: 1.25, h: 1.35, len: 2.1, body: [0x2b2522, 0x7a4a2a, 0xe8e2d8, 0x5a3a24], legs: 0x2a2420, neck: 0.5, mass: 0.9, walk: 0.9 },
  burro: { r: 0.95, h: 1.1, len: 1.6, body: [0x7d7468, 0x5e554b, 0x9a8f80], legs: 0x4a443c, neck: 0.55, mass: 0.45, walk: 1.1 },
  guanaco: { r: 0.9, h: 1.15, len: 1.5, body: [0xb07a45, 0xa36d3a], legs: 0x8a5a30, neck: 1.0, mass: 0.4, walk: 1.4 },
};

function buildAnimal(kind) {
  const S = SPECIES[kind];
  const g = new THREE.Group();
  const col = S.body[Math.floor(Math.random() * S.body.length)];
  const mat = new THREE.MeshLambertMaterial({ color: col });
  const legMat = new THREE.MeshLambertMaterial({ color: S.legs });
  const bodyH = S.h * 0.42, legH = S.h - bodyH;
  const body = new THREE.Mesh(new THREE.BoxGeometry(S.len * 0.42, bodyH, S.len), mat);
  body.position.y = legH + bodyH / 2;
  g.add(body);
  // cuello y cabeza (el guanaco, cuello largo y parado)
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.22, S.neck, 0.26), mat);
  neck.position.set(0, legH + bodyH * 0.8 + S.neck * 0.35, S.len * 0.46);
  neck.rotation.x = kind === 'guanaco' ? 0.15 : 0.9;
  g.add(neck);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.5), mat);
  head.position.set(0, neck.position.y + Math.cos(neck.rotation.x) * S.neck * 0.5, neck.position.z + Math.sin(neck.rotation.x) * S.neck * 0.5 + 0.12);
  g.add(head);
  if (kind === 'vaca') for (const sx of [-1, 1]) { const h = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.06), new THREE.MeshLambertMaterial({ color: 0xe6dcc6 })); h.position.set(sx * 0.14, head.position.y + 0.2, head.position.z - 0.12); g.add(h); }
  if (kind === 'burro') for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.08), mat); e.position.set(sx * 0.1, head.position.y + 0.26, head.position.z - 0.15); e.rotation.z = sx * 0.25; g.add(e); }
  const legs = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * S.len * 0.15, legH, sz * S.len * 0.38);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.13, legH, 0.13), legMat);
    leg.position.y = -legH / 2;
    pivot.add(leg);
    g.add(pivot);
    legs.push(pivot);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, legs, S };
}

export class Animals {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.nextAt = null;
    this.seen = false;
  }

  clear() {
    for (const a of this.list) { this.scene.remove(a.group); a.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } }); }
    this.list = [];
  }

  /** Nueva carrera: el primer encuentro, entre 1 y 3 km más adelante. */
  reset(startIndex, step) {
    this.clear();
    this.step = step;
    this.nextAt = startIndex + (1000 + Math.random() * 2000) / step;
    this.seen = false;
  }

  /**
   * ctx: { track, terrain, t (índice del auto en la pista), sim, horn, kinds: ['vaca', ...], onHit(speed), onSee() }
   */
  update(dt, ctx) {
    const { track: tr, terrain, sim } = ctx;
    if (this.nextAt == null || !ctx.kinds?.length) return;
    const n = tr.n, step = tr.step;
    const ahead = (i) => { let d = i - ctx.t; if (!tr.open) { d = ((d % n) + n) % n; if (d > n / 2) d -= n; } return d * step; };
    // aparecer cuando faltan ~250 m
    if (!this.list.length && ahead(this.nextAt) < 260 && ahead(this.nextAt) > 120) this.spawn(tr, terrain, Math.round(this.nextAt) % n, ctx.kinds);
    if (!this.list.length && ahead(this.nextAt) < 100) this.nextAt += (1200 + Math.random() * 1800) / step; // se lo salteó (reubicado)
    const car = sim.pos, cs = sim.speed;
    let near = Infinity;
    for (const a of this.list) {
      const p = a.group.position;
      const dx = car.x - p.x, dz = car.z - p.z, d = Math.hypot(dx, dz);
      near = Math.min(near, d);
      // reacciones
      if (ctx.horn && d < 75) { a.hurry = Math.max(a.hurry, 2.5 + Math.random()); a.freeze = 0; if (a.state === 'graze') a.state = 'leave'; }
      if (d < 28 && cs > 9 && !a.reacted) { a.reacted = true; if (Math.random() < 0.45) a.freeze = 1 + Math.random() * 1.5; else a.hurry = 2.2; }
      a.freeze = Math.max(0, a.freeze - dt);
      a.hurry = Math.max(1, a.hurry - dt * 0.3);
      // moverse hacia el destino (cruzar, o salir del camino por el lado más cerca)
      let speed = 0;
      if (a.state === 'hit') { speed = a.kv; a.kv = Math.max(0, a.kv - 6 * dt); if (a.kv < 0.5) { a.state = 'leave'; a.hurry = 3; } }
      else if (a.freeze <= 0 && a.state !== 'graze' && a.delay <= 0) speed = a.S.walk * a.hurry;
      a.delay -= dt;
      if (a.state !== 'hit' && speed > 0) {
        const tx = a.target.x - p.x, tz = a.target.z - p.z, l = Math.hypot(tx, tz);
        if (l < 0.5) { a.state = 'graze'; speed = 0; }
        else {
          const want = Math.atan2(tx, tz);
          let dy = want - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          a.yaw += dy * Math.min(1, dt * 3);
        }
      }
      if (speed > 0) {
        const vx = a.state === 'hit' ? a.kx : Math.sin(a.yaw), vz = a.state === 'hit' ? a.kz : Math.cos(a.yaw);
        p.x += vx * speed * dt; p.z += vz * speed * dt;
        a.phase += speed * dt * 3.2;
      } else a.phase += (Math.sin(a.phase) > 0 ? -1 : 1) * Math.min(Math.abs(Math.sin(a.phase)), dt * 3) * 0.3;
      p.y = terrain.heightAt(p.x, p.z);
      a.group.rotation.y = a.yaw;
      const sw = Math.sin(a.phase) * Math.min(0.7, 0.25 + speed * 0.12);
      a.legs[0].rotation.x = a.legs[3].rotation.x = sw;
      a.legs[1].rotation.x = a.legs[2].rotation.x = -sw;
      // choque con el auto
      // contra los dos círculos del auto (trompa y cola), como en los choques entre autos
      const SP = sim.spec, fx = Math.sin(sim.yaw), fz = Math.cos(sim.yaw);
      let hd = Infinity, hx = 0, hz = 0;
      for (const off of [SP.colF ?? 1, SP.colR ?? -1]) {
        const cx = car.x + fx * off - p.x, cz = car.z + fz * off - p.z, dd = Math.hypot(cx, cz);
        if (dd < hd) { hd = dd; hx = cx; hz = cz; }
      }
      const R = a.S.r * 0.75 + (SP.carR ?? 1);
      if (hd < R && a.cool <= 0) {
        a.cool = 1.5;
        const nx = -hx / (hd || 1), nz = -hz / (hd || 1); // del auto hacia el animal
        const rel = Math.max(0, sim.vel.x * nx + sim.vel.z * nz);
        if (rel > 0.5) {
          ctx.onHit?.(rel, -nx, -nz, a.S.mass);
          a.state = 'hit'; a.kx = nx; a.kz = nz; a.kv = Math.min(9, rel * 0.6 + 2);
          // el auto pierde velocidad según el peso del animal
          const lose = Math.min(rel, rel * a.S.mass * 0.55);
          sim.vel.x -= nx * lose; sim.vel.z -= nz * lose;
        }
      }
      a.cool -= dt;
    }
    if (this.list.length && !this.seen && near < 150) { this.seen = true; ctx.onSee?.(this.list[0].kind); }
    // ya pasó (o quedó muy atrás): sacarlos y programar el próximo encuentro
    if (this.list.length && ahead(this.nextAt) < -90 && near > 70) {
      this.clear();
      this.seen = false;
      this.nextAt += (1200 + Math.random() * 2200) / step;
    }
  }

  spawn(tr, terrain, i, kinds) {
    const kind = kinds[Math.floor(Math.random() * kinds.length)];
    const count = kind === 'vaca' ? 1 + Math.floor(Math.random() * 3) : 1 + Math.floor(Math.random() * 2);
    const tx = tr.tx[i], tz = tr.tz[i], half = tr.half[i] || 6;
    const side = Math.random() < 0.5 ? -1 : 1;
    const crossing = Math.random() < 0.7; // si no, parados al costado (o en la banquina)
    for (let k = 0; k < count; k++) {
      const m = buildAnimal(kind);
      const along = (k - (count - 1) / 2) * 3.2 + (Math.random() - 0.5) * 2;
      const off0 = side * (crossing ? half + 2 + Math.random() * 4 - k * 1.5 : half * (0.3 + Math.random() * 0.9));
      const off1 = -side * (half + 4 + Math.random() * 5);
      const px = tr.x[i] + tx * along - tz * off0, pz = tr.z[i] + tz * along + tx * off0;
      m.group.position.set(px, terrain.heightAt(px, pz), pz);
      const target = new THREE.Vector3(tr.x[i] + tx * along - tz * off1, 0, tr.z[i] + tz * along + tx * off1);
      const a = {
        ...m, kind, target, yaw: Math.atan2(target.x - px, target.z - pz) + (crossing ? 0 : (Math.random() - 0.5) * 2.5),
        state: crossing ? 'cross' : 'graze', hurry: 1, freeze: 0, delay: k * (0.8 + Math.random()), phase: Math.random() * 6, cool: 0, reacted: false, kv: 0, kx: 0, kz: 0,
      };
      // los que están parados: si los apurás, salen por el lado más cerca
      if (!crossing) a.target.set(tr.x[i] + tx * along - tz * side * (half + 6), 0, tr.z[i] + tz * along + tx * side * (half + 6));
      this.scene.add(m.group);
      this.list.push(a);
    }
  }
}
