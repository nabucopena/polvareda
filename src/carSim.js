import { Vector3 } from 'three';
import { clamp, lerp, makeNoise2D } from './noise.js';

// Física arcade del vehículo. No toca nada gráfico: recibe entradas, avanza a paso fijo
// y su estado (pos, vel, yaw...) es serializable -> base para el multijugador.

const G = 24; // gravedad "arcade": el auto pesa y cae firme
const G_AIR = G * 1.25; // en el aire, algo más: los saltos se sienten pesados, no lunares
// Suspensión (por unidad de masa): larga y blanda, como un trophy truck.
const AXLE = 1.75, TRACK = 1.2; // posición de las ruedas (m)
const SAG = 0.24; // cuánto se hunde parado (m) -> también es lo que cuelga la rueda en el aire
const SPRING = G / (4 * SAG); // resorte por rueda
const TRAVEL = 0.72; // compresión hasta el tope de goma (m)
const BUMP = 260; // tope de goma
const DAMP_C = 1.6, DAMP_R = 2.4; // amortiguador: comprimiendo / extendiendo (se endurece al fondo)
const PITCH_I = 2.6, ROLL_SI = 1.1; // inercia de cabeceo y de inclinación de la carrocería
const ENGINE = 19; // aceleración del motor (m/s²)
const BRAKE = 34;
const REVERSE = 8;
const MAX_REVERSE = 12;
const AERO = 0.0035; // arrastre -> velocidad máxima ~220 km/h en camino (como un trophy truck)
const WHEELBASE = 3.0;
// Vuelco: el auto pivota sobre las ruedas de un costado.
const CG_H = 1.15; // altura del centro de gravedad (m)
const HALF_W = 1.2; // medio ancho de trocha (m) -> pasa el punto de no retorno a ~50°
const ROLL_I = 3.0; // inercia efectiva de rolido (m²)
const PUSH_TIME = 3.0; // lo que tarda el piloto en enderezarlo (s)
const TRIP_G = 2.7; // tope de fuerza lateral en suelo blando (en g) derrapando de costado: "tropezar"

const _fwd = new Vector3();
const _right = new Vector3();
const _n2 = new Vector3();

// Rugosidad fina del suelo que sólo sienten las ruedas (pozos, piedras, ondulaciones de pocos cm):
// el camino nunca es una mesa. Amplitud (m) según el tipo de suelo.
const _rough = makeNoise2D(71);
const ROUGH = { asfalto: 0.006, camino: 0.04, mojado: 0.04, vado: 0.05, ripio: 0.07, tierra: 0.09, pasto: 0.08, monte: 0.12, roca: 0.16, barro: 0.07, arena: 0.06, agua: 0.04, hielo: 0.012 };
export function roughAt(x, z, amp) {
  if (!amp) return 0;
  // ondulaciones largas (el auto cabecea y se balancea) + pozos y piedras cortos (sacude)
  return amp * (_rough(x * 0.09 + 31, z * 0.09) * 1.6 + _rough(x * 0.2 - 11, z * 0.2) * 1.0 + _rough(x * 0.42, z * 0.42) * 0.55 + _rough(x * 1.05 + 7, z * 1.05) * 0.35 + _rough(x * 2.3 - 3, z * 2.3) * 0.2);
}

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
    // Vuelco: roll > 0 = inclinado hacia la derecha. overState: ok | tumble | over | push
    this.roll = 0;
    this.rollRate = 0;
    this.aLatF = 0;
    this.tripF = 0;
    this.pitch = 0; this.pitchRate = 0; this.sRoll = 0; this.sRollRate = 0;
    this.comp = [0, 0, 0, 0]; this.firstSusp = true; this.load = 1; this.roughAmp = 0.04;
    this.overState = 'ok';
    this.overTimer = 0;
    this.overTarget = 0;
    this.pushFrom = 0;
    this.lastQuarter = 0;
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

  /**
   * Rolido sobre el suelo: cuerpo rígido que pivota sobre las ruedas de un costado.
   * Empujan la fuerza lateral de las cubiertas y la pendiente de costado; la gravedad lo devuelve.
   */
  rollDynamics(dt, aTires, right, n, steer = 0, trip = 0) {
    // Sólo cuenta la fuerza lateral de las cubiertas: en una ladera ya incluye la gravedad
    // (las cubiertas son las que sostienen el auto para que no se deslice).
    const gN = G * n.y;
    const A = aTires; // + empuja a volcar hacia la derecha
    const side = this.roll !== 0 ? Math.sign(this.roll) : Math.sign(A) || 1;
    const p = side * this.roll;
    let As = side * A;
    // Recuperar: en dos ruedas, girar hacia el lado al que se cae saca casi toda la fuerza
    // que lo empuja a volcar (las cubiertas dejan de "clavarse").
    const recover = p > 0.02 ? Math.max(0, steer * side) : 0;
    if (As > 0) As *= 1 - 0.9 * recover;
    // En dos ruedas las cubiertas de adentro se descargan y las de afuera patinan: la fuerza que
    // lo empuja a volcar cae a medida que se levanta (hace falta un golpe fuerte para darlo vuelta).
    // (Salvo derrapando de costado: ahí la cubierta se clava en el suelo blando y sí lo vuelca.)
    if (As > 0 && p > 0.05) As *= lerp(clamp(1 - (p - 0.05) / 0.8, 0.55, 1), 1, trip);
    const c = Math.cos(p), sn = Math.sin(p);
    let acc = (As * (CG_H * c + HALF_W * sn) - gN * (HALF_W * c - CG_H * sn)) / ROLL_I;
    let rate = side * this.rollRate + acc * dt;
    let np = p + rate * dt;
    rate *= Math.exp(-(1.2 + 2.5 * recover) * dt); // amortiguación (suspensión, cubiertas)
    if (np <= 0 && rate <= 0) { np = 0; rate = 0; } // apoyado en las cuatro ruedas
    this.roll = side * np;
    this.rollRate = side * rate;
    if (np > 1.3) this.beginTumble(); // pasó el punto de no retorno: vuelca
  }

  beginTumble() {
    if (this.overState !== 'ok') return;
    this.overState = 'tumble';
    const s = Math.sign(this.roll) || 1;
    this.rollRate = s * Math.max(Math.abs(this.rollRate), 3.0);
    this.lastQuarter = 0;
    this.overTimer = 0;
    if (this.damageOn) this.damage.susp = Math.min(1, this.damage.susp + 0.08);
  }

  /**
   * Pisar una planta chica: casi no frena, pero castiga el tren delantero y las ruedas
   * (zona "susp"), más cuanto más rápido.
   */
  plantHit(harm = 1) {
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp < 4) return;
    this.vel.x *= 0.985; this.vel.z *= 0.985;
    if (!this.damageOn) return;
    // harm: el pajonal casi no hace nada, el monte espinoso pincha y dobla
    this.damage.susp = Math.min(1, this.damage.susp + (0.004 + sp * 0.0009) * harm);
    this.damage.front = Math.min(1, this.damage.front + 0.003 * harm);
  }

  /**
   * Pasar por arriba de una piedra: sacudón (salta la rueda, se mueve la carrocería) y golpe a las
   * ruedas y la suspensión, más fuerte cuanto más rápido y más grande la piedra. Despacio no rompe.
   */
  stoneHit(c, size) {
    if (c.hitAt !== undefined && this.simTime - c.hitAt < 0.8) return;
    c.hitAt = this.simTime;
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp < 2 || this.overState !== 'ok' || !this.contact) return;
    const k = Math.min(1, sp / 25) * size;
    this.vel.y += 1.6 * k;
    const side = Math.random() < 0.5 ? -1 : 1;
    this.pitchRate -= 1.2 * k; this.sRollRate += side * 1.1 * k;
    this.vel.x *= 1 - 0.02 * size; this.vel.z *= 1 - 0.02 * size;
    this.landImpact = Math.max(this.landImpact, 2 + 5 * k);
    if (this.damageOn && sp > 8) this.damage.susp = Math.min(1, this.damage.susp + (sp - 8) * 0.0022 * size);
  }

  /** Volcado y quieto: el piloto empieza a empujar ya (en vez de esperar). */
  startPush() {
    if (this.overState !== 'over') return false;
    this.overTimer = 0;
    return true;
  }

  /** Golpe lateral: puede hacer rolar el auto (hacia el lado del golpe). */
  rollImpulse(nx, nz, speed) {
    if (this.overState !== 'ok' || speed < 4) return;
    const r = nx * -Math.cos(this.yaw) + nz * Math.sin(this.yaw); // + la normal apunta a la derecha del auto
    if (Math.abs(r) < 0.5) return; // golpe de frente o de atrás: no hace rolar
    this.rollRate += -Math.sign(r) * speed * 0.035 * Math.abs(r);
  }

  /** Volcado: da vueltas, queda quieto y el piloto lo endereza. Sin control del auto. */
  stepOverturned(dt) {
    const vel = this.vel, TAU = Math.PI * 2;
    if (this.overState === 'tumble') {
      this.roll += this.rollRate * dt;
      this.rollRate *= Math.exp(-1.1 * dt);
      const decay = Math.exp(-2.2 * dt);
      vel.x *= decay; vel.z *= decay;
      // cada cuarto de vuelta golpea el suelo: daño
      const quarter = Math.floor(Math.abs(this.roll) / (Math.PI / 2));
      if (quarter > this.lastQuarter) {
        this.lastQuarter = quarter;
        if (this.damageOn) {
          this.damage.susp = Math.min(1, this.damage.susp + 0.05);
          const side = this.roll > 0 ? 'right' : 'left';
          this.damage[side] = Math.min(1, this.damage[side] + 0.05);
        }
        this.landImpact = Math.max(this.landImpact, 8);
      }
      this.overTimer += dt;
      // termina cuando casi deja de girar (o a los 3 s como máximo, por ejemplo en una ladera)
      if ((Math.abs(this.rollRate) < 1.2 && Math.hypot(vel.x, vel.z) < 6) || this.overTimer > 3) {
        const target = Math.round(this.roll / (Math.PI / 2)) * (Math.PI / 2);
        const m = ((target % TAU) + TAU) % TAU;
        if (m < 0.01 || m > TAU - 0.01) { // cayó sobre las ruedas: ¡se enderezó solo!
          this.overState = 'ok'; this.roll = 0; this.rollRate = 0;
        } else { this.overState = 'over'; this.overTarget = target; this.overTimer = 1.5; this.rollRate = 0; }
      }
    } else if (this.overState === 'over') {
      this.roll += (this.overTarget - this.roll) * Math.min(1, dt * 8);
      vel.x = 0; vel.z = 0; // volcado no se desliza
      this.overTimer -= dt;
      if (this.overTimer <= 0) {
        this.overState = 'push';
        this.overTimer = PUSH_TIME;
        this.pushFrom = Math.atan2(Math.sin(this.roll), Math.cos(this.roll)); // por el camino más corto
      }
    } else if (this.overState === 'push') {
      vel.x = 0; vel.z = 0;
      this.overTimer -= dt;
      const t = 1 - Math.max(0, this.overTimer) / PUSH_TIME;
      const k = t < 0.3 ? 0 : (t - 0.3) / 0.7; // primero se baja y se acomoda, después empuja
      this.roll = this.pushFrom * (1 - k * k * (3 - 2 * k));
      if (this.overTimer <= 0) { this.overState = 'ok'; this.roll = 0; this.rollRate = 0; this.landImpact = Math.max(this.landImpact, 4); }
    }
    this.yawRate = 0;
    this.steer *= 0.9;
    this.forwardSpeed = 0;
    this.longAccel = 0;
  }

  /** Reparación (parado en boxes o en un mirador): baja `rate` por segundo en cada zona. */
  repair(dt, rate = 0.14) {
    let any = false;
    for (const k in this.damage) if (this.damage[k] > 0) { this.damage[k] = Math.max(0, this.damage[k] - rate * dt); any = true; }
    return any;
  }

  reset(x, z, yaw) {
    this.roll = 0; this.rollRate = 0; this.overState = 'ok'; this.overTimer = 0;
    this.pos.set(x, this.terrain.heightAt(x, z) + 0.05, z);
    this.vel.set(0, 0, 0);
    this.pitch = 0; this.pitchRate = 0; this.sRoll = 0; this.sRollRate = 0; this.firstSusp = true;
    this.yaw = yaw;
    this.yawRate = 0;
    this.steer = 0;
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  /**
   * Suspensión: un resorte y un amortiguador por rueda, de recorrido largo (trophy truck).
   * La carrocería sube/baja (vel.y), cabecea (pitch) y se inclina (sRoll) según cómo apoya
   * cada rueda; al caer de un salto se comprime de a poco y sólo hace tope al final del recorrido.
   * Devuelve la carga total (1 = el peso del auto apoyado).
   */
  suspension(dt) {
    const T = this.terrain, pos = this.pos;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const sp = Math.sin(this.pitch), sr = Math.sin(this.sRoll);
    let F = 0, Mp = 0, Mr = 0, worst = 0, hit = 0;
    for (let k = 0; k < 4; k++) {
      const fz = k < 2 ? AXLE : -AXLE, sx = k % 2 ? TRACK : -TRACK;
      const wx = pos.x + sy * fz - cy * sx, wz = pos.z + cy * fz + sy * sx;
      const g = T.heightAt(wx, wz) + roughAt(wx, wz, this.roughAmp);
      const yb = pos.y + fz * sp - sx * sr; // punto de la carrocería sobre esa rueda
      const c = g + SAG - yb; // compresión (0 = rueda recién apoyada)
      const cd = this.firstSusp ? 0 : (c - this.comp[k]) / dt;
      this.comp[k] = c;
      if (c <= 0) continue;
      const deep = c / TRAVEL; // progresivo: blando arriba (pozos), firme al fondo (caídas)
      let f = SPRING * c * (1 + 0.8 * deep * deep) + (cd > 0 ? DAMP_C * (1 + 3 * deep * deep) : DAMP_R) * cd;
      if (c > TRAVEL) { f += BUMP * (c - TRAVEL) + 6 * Math.max(0, cd); hit = Math.max(hit, cd); } // tope de goma
      f = Math.max(0, f);
      F += f; Mp += f * fz; Mr -= f * sx;
      worst = Math.max(worst, c);
    }
    this.firstSusp = false;
    // Más allá del tope: la carrocería no atraviesa el suelo (golpe seco, daña la suspensión).
    if (worst > TRAVEL + 0.25) {
      pos.y += worst - (TRAVEL + 0.25);
      const vn = -this.vel.y;
      if (vn > 0) {
        this.vel.y = 0;
        this.landImpact = Math.max(this.landImpact, vn + 4);
        if (this.damageOn && vn > 6) this.damage.susp = Math.min(1, this.damage.susp + (vn - 6) * 0.02);
        if (this.overState === 'ok' && Math.abs(this.roll) > 1.0) this.beginTumble();
      }
    }
    if (hit > 3) this.landImpact = Math.max(this.landImpact, hit);
    // Transferencia de peso: frenando se clava de trompa, acelerando se sienta atrás; en curva se inclina.
    Mp += this.longAccel * 0.55;
    Mr += this.aLatF * 0.45;
    this.pitchRate += (Mp / PITCH_I) * dt;
    this.sRollRate += (Mr / ROLL_SI) * dt;
    if (F <= 0) { // en el aire: la carrocería vuelve sola a ponerse derecha, despacio
      this.pitchRate += (-this.pitch * 2 - this.pitchRate * 0.8) * dt;
      this.sRollRate += (-this.sRoll * 3 - this.sRollRate * 1.5) * dt;
    }
    this.pitch = clamp(this.pitch + this.pitchRate * dt, -0.7, 0.7);
    this.sRoll = clamp(this.sRoll + this.sRollRate * dt, -0.5, 0.5);
    return F / G;
  }

  step(dt, inp) {
    const T = this.terrain;
    this.simTime += dt;
    const pos = this.pos, vel = this.vel;
    const load = this.suspension(dt);
    this.load = load;
    this.contact = load > 0.02;
    const n = T.normalAt(pos.x, pos.z, this.normal, 1.5);

    const overturned = this.overState !== 'ok';
    if (overturned) this.stepOverturned(dt);
    // Volante: rápido a baja velocidad (horquillas), más suave a alta (rectas, menos zigzag).
    // Al soltar o contravolantear vuelve rápido al centro, así un toque corto no deja el auto girando.
    const spd = Math.abs(this.forwardSpeed);
    const returning = Math.abs(inp.steer) < Math.abs(this.steer) || inp.steer * this.steer < 0;
    const rate = returning ? 13 : lerp(11, 5, clamp(spd / 35, 0, 1));
    this.steer += (inp.steer - this.steer) * Math.min(1, dt * rate);

    if (this.contact && !overturned) {
      this.airTime = 0;
      // Cuánto apoyan las ruedas: rebotando o colgando, agarran y traccionan menos.
      const lf = Math.min(1, load) ** 0.6;
      // Superficie: agarre y freno propios (asfalto, camino, pasto, monte, roca, ripio, agua...).
      const sf = T.surfaceAt ? T.surfaceAt(pos.x, pos.z) : null;
      const road = (this.road = sf ? sf.grip : T.roadAt(pos.x, pos.z));
      const sand = 1 - road;
      this.surface = sf ? sf.kind : road > 0.9 ? 'camino' : 'arena';
      this.roughAmp = ROUGH[this.surface] ?? 0.05;
      const rollDrag = sf ? 0.4 + sf.drag : 0.4 + 2.4 * sand;
      const visc = sf ? sf.visc : 0;

      // Ejes horizontales del auto (la suspensión se ocupa de lo vertical).
      const fwd = _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const right = _right.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
      let vF = vel.x * fwd.x + vel.z * fwd.z, vR = vel.x * right.x + vel.z * right.z;
      const vF0 = vF, vR0 = vR;
      // La pendiente empuja cuesta abajo (la parte de la gravedad a lo largo del suelo).
      const gF = G * n.y * (n.x * fwd.x + n.z * fwd.z) * lf, gR = G * n.y * (n.x * right.x + n.z * right.z) * lf;
      vF += gF * dt; vR += gR * dt;
      // Fricción estática: en laderas razonables (< ~37°) las cubiertas sostienen el auto de costado,
      // y sin acelerar se queda frenado en vez de deslizarse cuesta abajo.
      if (n.y > 0.8 && !inp.handbrake) {
        vR -= gR * dt * clamp(1 - Math.abs(vR) / 8, 0, 1);
        if (!inp.throttle && Math.abs(vF) < 2.5) { vF -= gF * dt; vF *= Math.exp(-5 * dt); }
      }

      let a = 0;
      if (inp.throttle > 0) {
        if (vF < -0.5) a += BRAKE * inp.throttle * lf;
        else a += ENGINE * inp.throttle * (1 - 0.22 * clamp(vF / 55, 0, 1)) * (1 - 0.15 * sand) * (1 - 0.4 * this.damageTotal) * lf;
      }
      if (inp.brake > 0) {
        if (vF > 0.5) a -= BRAKE * inp.brake * lf;
        else if (vF > -MAX_REVERSE) a -= REVERSE * inp.brake * lf;
      }
      // En pendientes casi verticales las ruedas no traccionan: se resbala hacia abajo.
      if (n.y < 0.6) a *= Math.max(0, (n.y - 0.45) / 0.15);
      a -= AERO * (1 + 0.8 * this.damageTotal) * vF * Math.abs(vF);
      a -= rollDrag * Math.sign(vF) * Math.min(1, Math.abs(vF)) * lf; // la arena / el monte / el agua frenan
      a -= visc * vF * lf; // y más cuanto más rápido (agua, monte)
      if (inp.handbrake) a -= Math.sign(vF) * 5 * Math.min(1, Math.abs(vF)) * lf;
      vF += a * dt;
      this.longAccel += (a - this.longAccel) * Math.min(1, dt * 6);
      if (!inp.throttle && !inp.brake && Math.abs(vF) < 0.3) vF *= 0.9;

      // Agarre lateral: con freno de mano o en arena el auto derrapa más; con poco apoyo, también.
      const grip = (inp.handbrake ? 1.5 : 7) * (0.7 + 0.3 * road) * (1 - 0.3 * this.damage.susp) * lf;
      const vRbefore = vR;
      vR *= Math.exp(-grip * dt);
      // Fuerza lateral real de las cubiertas (con tope según el suelo). En suelo blando, derrapando
      // de costado, la cubierta se clava: el auto "tropieza" (así vuelcan los autos de rally).
      // Tropezar sólo pasa derrapando de costado rápido; doblando normal el tope es el del camino,
      // y nunca más de lo que el suelo aguanta según la inclinación (en laderas muy empinadas patina).
      const soft = sf ? !(sf.kind === 'asfalto' || sf.kind === 'camino' || sf.kind === 'vado') : road <= 0.9;
      const slide = clamp((Math.abs(vRbefore) - 3) / 6, 0, 1);
      const capG = (soft ? 0.85 + (TRIP_G - 0.85) * slide : 0.85) * n.y;
      const aTires = clamp((vRbefore - vR) / dt, -capG * G, capG * G);
      // Suavizada: un pozo o una loma sueltos no vuelcan, hace falta una fuerza sostenida.
      this.aLatF += (aTires - this.aLatF) * Math.min(1, dt / 0.1);
      this.tripF += ((soft ? slide : 0) - this.tripF) * Math.min(1, dt / 0.25);
      this.rollDynamics(dt, this.aLatF, right, n, inp.steer, this.tripF);

      vel.x += fwd.x * (vF - vF0) + right.x * (vR - vR0);
      vel.z += fwd.z * (vF - vF0) + right.z * (vR - vR0);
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
      // Sin apoyo la dirección no muerde: el giro sigue con su inercia.
      this.yawRate += (target - this.yawRate) * Math.min(1, dt * 8.5 * lf);
    } else if (!overturned) {
      // En el aire: un poco de control para "acomodar" el auto. El rolido sigue con su inercia.
      this.airTime += dt;
      this.roll += this.rollRate * dt;
      this.rollRate *= Math.exp(-1.6 * dt);
      this.longAccel *= 1 - Math.min(1, dt * 4);
      this.aLatF *= 1 - Math.min(1, dt * 4);
      this.yawRate += (-this.steer * 1.1 - this.yawRate) * Math.min(1, dt * 2);
    }
    this.yaw += this.yawRate * dt;
    this.wheelRot += (this.forwardSpeed / 0.55) * dt;

    // Vertical: peso contra lo que empujan los resortes.
    vel.y += (load * G - (this.contact ? G : G_AIR)) * dt;
    pos.addScaledVector(vel, dt);

    // Límites del mundo.
    const lim = T.limits;
    if (pos.x < lim.minX) { pos.x = lim.minX; vel.x = 0; } else if (pos.x > lim.maxX) { pos.x = lim.maxX; vel.x = 0; }
    if (pos.z < lim.minZ) { pos.z = lim.minZ; vel.z = 0; } else if (pos.z > lim.maxZ) { pos.z = lim.maxZ; vel.z = 0; }
    this.colliders?.resolve(this);
  }

  /** Estado compacto para enviar por red. */
  serialize() {
    return { p: this.pos.toArray(), v: this.vel.toArray(), y: this.yaw, s: this.steer };
  }
}
