import { Vector3 } from 'three';
import { clamp, lerp } from './noise.js';

// Física arcade del vehículo. No toca nada gráfico: recibe entradas, avanza a paso fijo
// y su estado (pos, vel, yaw...) es serializable -> base para el multijugador.

const G = 24; // gravedad "arcade": más que la real para que el auto pese y caiga firme
const ENGINE = 17; // aceleración del motor (m/s²)
const BRAKE = 34;
const REVERSE = 8;
const MAX_REVERSE = 12;
const AERO = 0.006; // arrastre -> velocidad máxima ~50 m/s en camino
const WHEELBASE = 3.0;

const _fwd = new Vector3();
const _right = new Vector3();
const _n2 = new Vector3();

export class CarSim {
  constructor(terrain) {
    this.terrain = terrain;
    this.pos = new Vector3();
    this.vel = new Vector3();
    this.normal = new Vector3(0, 1, 0);
    this.yaw = 0;
    this.yawRate = 0;
    this.steer = 0;
    this.contact = false;
    this.airTime = 0;
    this.landImpact = 0;
    this.road = 1;
    this.forwardSpeed = 0;
    this.wheelRot = 0;
    this.longAccel = 0; // aceleración longitudinal (para inclinar la carrocería)
    this.colliders = null;
    this.track = null; // para la autocorrección en rectas
    this.assist = true;
    // Daño por zona (0 = sano, 1 = destruido). Nunca deja el auto parado: sólo lo empeora.
    this.damage = { front: 0, rear: 0, left: 0, right: 0, susp: 0 };
    this.damageOn = true;
    this.simTime = 0;
    this.lastHit = { front: [-9, 0], rear: [-9, 0], left: [-9, 0], right: [-9, 0] }; // [tiempo, velocidad]
  }

  get damageTotal() {
    const d = this.damage;
    const max = Math.max(d.front, d.rear, d.left, d.right, d.susp);
    const avg = (d.front + d.rear + d.left + d.right + d.susp) / 5;
    return Math.min(1, 0.55 * max + 0.45 * avg);
  }

  resetDamage() {
    for (const k in this.damage) this.damage[k] = 0;
    for (const k in this.lastHit) this.lastHit[k] = [-9, 0];
  }

  /**
   * Golpe con normal (nx, nz) que apunta del obstáculo hacia el auto, a `speed` m/s de impacto.
   * Daña la zona que pegó; los roces suaves (< 4 m/s) no hacen nada.
   */
  applyImpact(nx, nz, speed, factor = 1) {
    if (!this.damageOn || speed <= 5) return 0; // toques de menos de ~18 km/h no dañan
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const f = nx * sy + nz * cy; // + desde atrás, - desde adelante
    const r = nx * -cy + nz * sy; // + hacia la derecha del auto
    const d = this.damage;
    const zone = Math.abs(f) >= Math.abs(r) ? (f < 0 ? 'front' : 'rear') : (r < 0 ? 'right' : 'left');
    // Rebotes y roces seguidos contra lo mismo no suman (salvo que el golpe nuevo sea más fuerte).
    const [t0, v0] = this.lastHit[zone];
    if (this.simTime - t0 < 0.6 && speed < v0 * 1.25) return 0;
    this.lastHit[zone] = [this.simTime, speed];
    // Crece más que proporcional: 30 km/h ≈ 3 %, 60 ≈ 19 %, 90 ≈ 43 %, 120 km/h ≈ 90 % de la zona.
    const amount = 0.6 * Math.pow((speed - 5) / 25, 1.5) * factor;
    d[zone] = Math.min(1, d[zone] + amount);
    if (amount > 0.08) d.susp = Math.min(1, d.susp + amount * 0.25);
    return amount;
  }

  /** Reparación (parado en boxes o en un mirador): baja `rate` por segundo en cada zona. */
  repair(dt, rate = 0.14) {
    let any = false;
    for (const k in this.damage) if (this.damage[k] > 0) { this.damage[k] = Math.max(0, this.damage[k] - rate * dt); any = true; }
    return any;
  }

  reset(x, z, yaw) {
    this.pos.set(x, this.terrain.heightAt(x, z) + 0.3, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.yawRate = 0;
    this.steer = 0;
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  step(dt, inp) {
    const T = this.terrain;
    this.simTime += dt;
    const pos = this.pos, vel = this.vel;
    const gap = pos.y - T.heightAt(pos.x, pos.z);
    this.contact = gap < 0.3; // margen = recorrido de la suspensión
    const n = T.normalAt(pos.x, pos.z, this.normal);

    // Volante: rápido a baja velocidad (horquillas), más suave a alta (rectas, menos zigzag).
    // Al soltar o contravolantear vuelve rápido al centro, así un toque corto no deja el auto girando.
    const spd = Math.abs(this.forwardSpeed);
    const returning = Math.abs(inp.steer) < Math.abs(this.steer) || inp.steer * this.steer < 0;
    const rate = returning ? 13 : lerp(11, 5, clamp(spd / 35, 0, 1));
    this.steer += (inp.steer - this.steer) * Math.min(1, dt * rate);

    if (this.contact) {
      this.airTime = 0;
      // Superficie: agarre y freno propios (asfalto, camino, pasto, monte, roca, ripio, agua...).
      const sf = T.surfaceAt ? T.surfaceAt(pos.x, pos.z) : null;
      const road = (this.road = sf ? sf.grip : T.roadAt(pos.x, pos.z));
      const sand = 1 - road;
      this.surface = sf ? sf.kind : road > 0.9 ? 'camino' : 'arena';
      const rollDrag = sf ? 0.5 + sf.drag : 0.5 + 3.5 * sand;
      const visc = sf ? sf.visc : 0;

      // Ejes del auto proyectados sobre el plano del suelo.
      const fwd = _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      fwd.addScaledVector(n, -fwd.dot(n)).normalize();
      const right = _right.crossVectors(fwd, n);

      let vF = vel.dot(fwd), vR = vel.dot(right);
      const vF0 = vF, vR0 = vR;

      let a = 0;
      if (inp.throttle > 0) {
        if (vF < -0.5) a += BRAKE * inp.throttle;
        else a += ENGINE * inp.throttle * (1 - 0.3 * clamp(vF / 45, 0, 1)) * (1 - 0.2 * sand) * (1 - 0.45 * this.damageTotal);
      }
      if (inp.brake > 0) {
        if (vF > 0.5) a -= BRAKE * inp.brake;
        else if (vF > -MAX_REVERSE) a -= REVERSE * inp.brake;
      }
      // En pendientes casi verticales las ruedas no traccionan: se resbala hacia abajo.
      if (n.y < 0.6) a *= Math.max(0, (n.y - 0.45) / 0.15);
      a -= AERO * (1 + 0.8 * this.damageTotal) * vF * Math.abs(vF);
      a -= rollDrag * Math.sign(vF) * Math.min(1, Math.abs(vF)); // la arena / el monte / el agua frenan
      a -= visc * vF; // y más cuanto más rápido (agua, monte)
      if (inp.handbrake) a -= Math.sign(vF) * 5 * Math.min(1, Math.abs(vF));
      vF += a * dt;
      this.longAccel += (a - this.longAccel) * Math.min(1, dt * 6);
      if (!inp.throttle && !inp.brake && Math.abs(vF) < 0.3) vF *= 0.9;

      // Agarre lateral: con freno de mano o en arena el auto derrapa más.
      const grip = (inp.handbrake ? 1.5 : 7) * (0.7 + 0.3 * road) * (1 - 0.3 * this.damage.susp);
      vR *= Math.exp(-grip * dt);

      vel.addScaledVector(fwd, vF - vF0).addScaledVector(right, vR - vR0);
      this.forwardSpeed = vF;

      // Dirección: modelo de bicicleta con límite de aceleración lateral.
      const speed = Math.abs(vF);
      const maxAngle = lerp(0.6, 0.13, clamp(speed / 40, 0, 1));
      let target = -(vF / WHEELBASE) * Math.tan(this.steer * maxAngle);
      const lim = (inp.handbrake ? 34 : 19.5) / Math.max(speed, 1);
      target = clamp(target, -lim, lim) * (inp.handbrake ? 1.35 : 1);
      // Con un costado golpeado (tren delantero torcido) el auto tira hacia ese lado.
      target += (this.damage.left - this.damage.right) * 0.2 * Math.min(1, speed / 15) * Math.sign(vF);
      // Autocorrección muy ligera: sin tocar el volante, endereza hacia la dirección de la ruta.
      if (this.assist && this.track && Math.abs(inp.steer) < 0.05 && vF > 8) {
        const q = this.track.nearest(pos.x, pos.z, 14);
        if (q && q.dist < q.half + 1.5) {
          const want = Math.atan2(this.track.tx[q.i], this.track.tz[q.i]);
          let err = Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw));
          if (Math.abs(err) > Math.PI / 2) err = Math.atan2(Math.sin(want + Math.PI - this.yaw), Math.cos(want + Math.PI - this.yaw));
          if (Math.abs(err) < 0.35) target += clamp(err * 1.5, -0.15, 0.15);
        }
      }
      this.yawRate += (target - this.yawRate) * Math.min(1, dt * 8.5); // inercia al girar
    } else {
      // En el aire: un poco de control para "acomodar" el auto.
      this.airTime += dt;
      this.longAccel *= 1 - Math.min(1, dt * 4);
      this.yawRate += (-this.steer * 1.1 - this.yawRate) * Math.min(1, dt * 2);
    }
    this.yaw += this.yawRate * dt;
    this.wheelRot += (this.forwardSpeed / 0.55) * dt;

    vel.y -= G * dt;
    pos.addScaledVector(vel, dt);

    // Límites del mundo.
    const lim = T.limits;
    if (pos.x < lim.minX) { pos.x = lim.minX; vel.x = 0; } else if (pos.x > lim.maxX) { pos.x = lim.maxX; vel.x = 0; }
    if (pos.z < lim.minZ) { pos.z = lim.minZ; vel.z = 0; } else if (pos.z > lim.maxZ) { pos.z = lim.maxZ; vel.z = 0; }

    // Contacto con el suelo: no atravesarlo y quitar la velocidad que "entra" en él.
    const g2 = T.heightAt(pos.x, pos.z);
    if (pos.y < g2) {
      pos.y = g2;
      const n2 = T.normalAt(pos.x, pos.z, _n2);
      const vn = vel.dot(n2);
      if (vn < 0) {
        const hard = -vn > 9;
        vel.addScaledVector(n2, -vn * (hard ? 1.1 : 1)); // pequeño rebote en caídas fuertes
        if (hard) vel.multiplyScalar(0.96);
        this.landImpact = Math.max(this.landImpact, -vn);
        if (this.damageOn && -vn > 10) this.damage.susp = Math.min(1, this.damage.susp + (-vn - 10) * 0.012);
      }
    }
    this.colliders?.resolve(this);
  }

  /** Estado compacto para enviar por red. */
  serialize() {
    return { p: this.pos.toArray(), v: this.vel.toArray(), y: this.yaw, s: this.steer };
  }
}
