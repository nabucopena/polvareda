import * as THREE from 'three';

// Repetición de la carrera: se graba el estado de cada auto (el propio y los de la sala) unas 15
// veces por segundo y después se reproduce interpolando, con cámaras de TV al costado del camino.

const REC_DT = 1 / 15;

export class ReplayRecorder {
  constructor() { this.clear(); }

  clear() {
    this.cars = new Map(); // id -> { frames: [{ t, p:[x,y,z], v:[x,y,z], y, st, ro, os, li, dm }] , spec, color, name }
    this.acc = 0;
    this.t0 = null;
    this.t1 = 0;
  }

  /** Graba un cuadro: `list` = [{ id, car, spec, color, name, lamps, flat }] (car con pos, vel, yaw, steer, roll, overState, damage). */
  record(dt, t, list) {
    this.acc += dt;
    if (this.acc < REC_DT) return;
    this.acc = 0;
    if (this.t0 == null) this.t0 = t;
    this.t1 = t;
    for (const c of list) {
      let e = this.cars.get(c.id);
      if (!e) this.cars.set(c.id, (e = { frames: [], spec: c.spec, color: c.color, name: c.name }));
      const k = c.car;
      e.frames.push({
        t, p: [k.pos.x, k.pos.y, k.pos.z], v: [k.vel.x, k.vel.y, k.vel.z], y: k.yaw, st: k.steer || 0,
        ro: k.roll || 0, os: k.overState || 'ok', li: c.lamps, dm: { ...k.damage }, fl: c.flat ? c.flat.slice() : [0, 0, 0, 0], sv: k.service ? k.service.slice() : null,
      });
      if (e.frames.length > 15 * 60 * 40) e.frames.shift(); // tope: 40 minutos
    }
  }

  get duration() { return this.t0 == null ? 0 : this.t1 - this.t0; }
  get empty() { return this.duration < 2; }
}

/** Pone en `rc` (un RemoteCar) el estado del auto a la hora `t`; `cur` guarda por dónde iba. */
export function sampleCar(entry, t, rc, cur, dt) {
  const F = entry.frames;
  if (!F.length) return false;
  if (t < F[0].t || t > F[F.length - 1].t + 0.5) return false;
  let k = Math.min(cur.k || 0, F.length - 1);
  if (F[k].t > t) k = 0;
  while (k < F.length - 2 && F[k + 1].t <= t) k++;
  cur.k = k;
  const a = F[k], b = F[Math.min(k + 1, F.length - 1)];
  const u = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 0;
  rc.pos.set(a.p[0] + (b.p[0] - a.p[0]) * u, a.p[1] + (b.p[1] - a.p[1]) * u, a.p[2] + (b.p[2] - a.p[2]) * u);
  rc.vel.set(a.v[0] + (b.v[0] - a.v[0]) * u, a.v[1] + (b.v[1] - a.v[1]) * u, a.v[2] + (b.v[2] - a.v[2]) * u);
  let dy = b.y - a.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  rc.yaw = a.y + dy * u;
  rc.yawRate = b.t > a.t ? dy / (b.t - a.t) : 0;
  rc.steer = a.st + (b.st - a.st) * u;
  rc.roll = a.ro + (b.ro - a.ro) * u;
  rc.overState = a.os;
  rc.lamps = a.li;
  rc.flat = a.fl;
  rc.service = a.sv && b.sv && a.sv[0] === b.sv[0] ? [a.sv[0], a.sv[1] + (b.sv[1] - a.sv[1]) * u, a.sv[2]] : a.sv || null;
  Object.assign(rc.damage, a.dm);
  rc.contact = true;
  rc.forwardSpeed = rc.vel.x * Math.sin(rc.yaw) + rc.vel.z * Math.cos(rc.yaw);
  rc.wheelRot += (rc.forwardSpeed / 0.55) * dt;
  return true;
}

/**
 * Cámaras de TV: una cada ~110 m, alternando el lado del camino, a 3–7 m de altura sobre el
 * terreno y un poco afuera del borde. Devuelve [{ i, pos }] ordenadas por índice de pista.
 */
export function placeTvCameras(track, terrain) {
  const out = [];
  const every = Math.max(20, Math.round(110 / track.step));
  let side = 1, seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = Math.round(every / 2); i < track.n; i += every) {
    const tx = track.tx[i], tz = track.tz[i];
    const off = (track.half[i] || 7) + 6 + rnd() * 10;
    const x = track.x[i] - tz * off * side, z = track.z[i] + tx * off * side;
    const y = terrain.heightAt(x, z) + 3 + rnd() * 4;
    out.push({ i, pos: new THREE.Vector3(x, y, z), heli: out.length % 5 === 4 });
    side = -side;
  }
  return out;
}
