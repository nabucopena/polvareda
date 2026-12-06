import { Vector3 } from 'three';

/**
 * Auto de otro jugador. Expone los mismos campos que CarSim para que CarView y los choques lo traten igual.
 *
 * Cada estado trae la hora a la que se mandó (`ts`, en el reloj común de la sala) y un número (`n`).
 * Con eso:
 *  - los que llegan tarde o repetidos (por la malla y por el anfitrión a la vez) se descartan;
 *  - la posición se predice desde el último estado con el tiempo que pasó DE VERDAD desde que se mandó
 *    (antes se medía desde que llegaba: cualquier demora de la red se veía como un salto para atrás);
 *  - la predicción usa la velocidad y la aceleración (frenadas y curvas cerradas se predicen mejor);
 *  - cuando llega un estado nuevo y la predicción salta, el salto no se ve: queda como un "error" que se
 *    va descontando de a poco (la mitad en ~0,08 s). Si es enorme (choque, reubicación) se corrige de una.
 *
 * `delay` (s): dibujarlo ese tiempo en el pasado, interpolando entre estados reales. Con 0 se dibuja donde
 * está ahora (lo mismo contra lo que chocás). tools/net-check.mjs compara las dos cosas.
 */
const MAX_PRED = 0.5; // s: más allá de esto no se adivina (se queda quieto esperando)
const SNAP2 = 6 * 6; // m²: error a partir del cual se corrige de una
const DECAY = 9; // 1/s: qué tan rápido se descuenta el error

export class RemoteCar {
  constructor(terrain, clock = () => performance.now()) {
    this.terrain = terrain;
    this.clock = clock; // hora común de la sala (ms)
    this.delay = 0;
    this.pos = new Vector3();
    this.vel = new Vector3();
    this.yaw = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.contact = true;
    this.forwardSpeed = 0;
    this.wheelRot = 0;
    this.landImpact = 0;
    this.longAccel = 0;
    this.road = 1;
    this.damage = { front: 0, rear: 0, left: 0, right: 0, susp: 0 };
    this.roll = 0;
    this.overState = 'ok';
    this.overTimer = 0;
    this.last = null; // último estado aceptado ({ t: hora local de llegada, ... })
    this.buf = []; // últimos estados, ordenados por hora de envío
    this.err = new Vector3(); // salto de la predicción todavía no descontado
    this.errYaw = 0;
    this.stats = { got: 0, late: 0, lost: 0, snaps: 0, corr: 0 }; // para el panel de red
    this._p = new Vector3();
    this._q = new Vector3();
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  place(x, z, yaw) {
    this.pos.set(x, this.terrain.heightAt(x, z), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.last = null;
    this.buf.length = 0;
    this.err.set(0, 0, 0);
    this.errYaw = 0;
  }

  /** Pose predicha a la hora común `T` (ms) -> this._p, devuelve [yaw, yawRate, vel]. */
  predict(T, out) {
    const B = this.buf, n = B.length;
    const Tr = T - this.delay * 1000;
    // dentro de lo recibido: interpolar (Hermite con las velocidades: sigue la curva, no corta camino)
    for (let k = n - 1; k > 0; k--) {
      const a = B[k - 1], b = B[k];
      if (Tr >= a.ts && Tr <= b.ts) {
        const h = Math.max(1e-3, (b.ts - a.ts) / 1000), u = (Tr - a.ts) / 1000 / h;
        const h00 = 2 * u ** 3 - 3 * u * u + 1, h10 = u ** 3 - 2 * u * u + u, h01 = -2 * u ** 3 + 3 * u * u, h11 = u ** 3 - u * u;
        for (let i = 0; i < 3; i++) out.setComponent(i, h00 * a.p[i] + h10 * h * a.v[i] + h01 * b.p[i] + h11 * h * b.v[i]);
        let dy = b.yaw - a.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        return [a.yaw + dy * u, dy / h, b.v];
      }
    }
    // más nuevo que lo recibido: predecir desde el último
    const s = B[n - 1];
    const dt = Math.max(0, Math.min(MAX_PRED, (Tr - s.ts) / 1000));
    // la aceleración se usa entera al principio y se va apagando (más allá de ~0,25 s es puro adivinar)
    const ka = dt * dt * 0.5 * Math.max(0, 1 - dt / 0.35);
    for (let i = 0; i < 3; i++) out.setComponent(i, s.p[i] + s.v[i] * dt + (s.acc ? s.acc[i] * ka : 0));
    const yr = s.yr || 0;
    return [s.yaw + yr * Math.min(dt, 0.3), yr, s.v];
  }

  setState(m, now) {
    const T = this.clock();
    const ts = Number.isFinite(m.ts) ? m.ts : T; // jugadores con una versión vieja: sin hora
    const n = Number.isFinite(m.n) ? m.n : null;
    const prev = this.buf[this.buf.length - 1];
    if (prev) {
      if (n != null && prev.n != null && n <= prev.n) { this.stats.late++; return; } // repetido o viejo
      if (ts <= prev.ts && n == null) return;
      if (n != null && prev.n != null && n > prev.n + 1) this.stats.lost += n - prev.n - 1;
    }
    this.stats.got++;
    const s = { p: m.p, v: m.v, yaw: m.y, steer: m.st, ts, n, t: now };
    if (prev) {
      const h = (ts - prev.ts) / 1000;
      if (h > 0.005 && h < 0.3) {
        s.acc = [0, 1, 2].map((i) => Math.max(-30, Math.min(30, (s.v[i] - prev.v[i]) / h)));
        let dy = s.yaw - prev.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        s.yr = dy / h;
      }
      if (prev.v[1] < -9 && s.v[1] > -2) this.landImpact = -prev.v[1];
    }
    // el salto que produce el estado nuevo en lo que se dibuja ahora: se guarda como error a descontar
    const had = this.buf.length > 0;
    let yBefore = 0;
    if (had) yBefore = this.predict(T, this._q)[0];
    this.buf.push(s);
    if (this.buf.length > 8) this.buf.shift();
    const [yAfter] = this.predict(T, this._p);
    if (had) {
      this.err.add(this._q.sub(this._p));
      let dy = yBefore - yAfter;
      this.errYaw += Math.atan2(Math.sin(dy), Math.cos(dy));
      const e2 = this.err.lengthSq();
      this.stats.corr = this.stats.corr * 0.9 + Math.sqrt(e2) * 0.1;
      if (e2 > SNAP2) { this.err.set(0, 0, 0); this.errYaw = 0; this.stats.snaps++; }
    } else {
      this.pos.copy(this._p);
      this.yaw = yAfter;
    }
    this.last = s;
    this.applyExtras(m);
  }

  /** Todo lo que no es la posición: vuelco, luces, daño, servicio, calor. */
  applyExtras(m) {
    if (Array.isArray(m.ro) && m.ro.length === 3) {
      const [r, st, tm] = m.ro;
      this.rollTarget = Number.isFinite(r) ? r : 0;
      this.overState = ['ok', 'tumble', 'over', 'push'][st] || 'ok';
      this.overTimer = Number.isFinite(tm) ? tm : 0;
    } else { this.rollTarget = 0; this.overState = 'ok'; }
    if (Number.isFinite(m.li)) {
      const li = m.li | 0;
      this.lamps = { lights: Math.min(2, li & 3), high: !!(li & 4), brake: !!(li & 8), reverse: !!(li & 16), sigL: !!(li & 32), sigR: !!(li & 64), horn: !!(li & 128), wipers: Math.min(2, (li >> 8) & 3), aux: !!(li & 16384) };
      this.flat = [0, 1, 2, 3].map((k) => ((li >> (10 + k)) & 1 ? 1 : 0)); // el dibujo baja esa esquina
      // bocina: avisar apenas llega (sin esperar a que se dibuje un cuadro, que con la ventana en
      // segundo plano no pasa)
      if (this.lamps.horn !== !!this.hornWas) { this.hornWas = this.lamps.horn; this.onHorn?.(this.lamps.horn); }
    }
    // el piloto afuera: cambiando una rueda o echándole agua al motor
    this.service = Array.isArray(m.sv) && m.sv.length === 3 && (m.sv[0] === 1 || m.sv[0] === 2) ? [m.sv[0], Math.min(1, Math.max(0, +m.sv[1] || 0)), (m.sv[2] | 0) & 3] : null;
    this.heat = Array.isArray(m.hx) && m.hx.length === 2 ? m.hx.map((v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0)) : null;
    if (Array.isArray(m.dm) && m.dm.length === 5) {
      const [f, r, l, rt, su] = m.dm.map((v) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0));
      Object.assign(this.damage, { front: f, rear: r, left: l, right: rt, susp: su });
    }
  }

  get damageTotal() {
    const d = this.damage;
    return Math.min(1, 0.55 * Math.max(d.front, d.rear, d.left, d.right, d.susp) + 0.09 * (d.front + d.rear + d.left + d.right + d.susp));
  }

  update(dt) {
    if (!this.buf.length) return;
    const [yaw, yr, v] = this.predict(this.clock(), this._p);
    const k = Math.exp(-DECAY * dt);
    this.err.multiplyScalar(k);
    this.errYaw *= k;
    this.pos.copy(this._p).add(this.err);
    const g = this.terrain.heightAt(this.pos.x, this.pos.z);
    if (this.pos.y < g) this.pos.y = g;
    this.vel.fromArray(v);
    this.yaw = yaw + this.errYaw;
    this.yawRate = yr;
    this.steer = this.last.steer;
    this.roll += ((this.rollTarget || 0) - this.roll) * Math.min(1, dt * 12);
    if (this.overState === 'push') this.overTimer = Math.max(0, this.overTimer - dt);
    this.contact = this.pos.y - g < 0.4;
    this.forwardSpeed = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
    this.wheelRot += (this.forwardSpeed / 0.55) * dt;
  }
}
