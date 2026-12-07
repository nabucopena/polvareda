import { Vector3 } from 'three';
import { clamp, lerp, makeNoise2D } from './noise.js';
import { TRUCK } from './vehicles.js';

// Física arcade del vehículo. No toca nada gráfico: recibe entradas, avanza a paso fijo
// y su estado (pos, vel, yaw...) es serializable -> base para el multijugador.

const G = 9.81; // gravedad real (saltos, suspensión, pendientes, vuelco)
const G_AIR = G;
// Lo demás (suspensión, motor, dirección, vuelco) sale de la ficha del vehículo (vehicles.js).
// spec.gH es la gravedad para lo horizontal: real en los dos (queda en la ficha por si hiciera falta).
// Cuánto se clava el auto en el suelo derrapando de costado (R12): tierra suelta sí, asfalto no.
// Cuánto "ara" cada suelo a una cubierta que va de costado (en g, además del rozamiento): en tierra
// compactada o asfalto nada (patina y listo); en suelo blando la rueda se hunde y empuja tierra.
// Para volcar hace falta pasar ~1,2 g de costado (medio ancho de trocha / altura del centro de gravedad).
const DIG = { asfalto: 0, vado: 0, camino: 0, ripio: 0.5, roca: 0.4, tierra: 1.0, pasto: 0.8, monte: 1.3, arena: 1.6, barro: 0.8, agua: 0.3, hielo: 0 };
const PUSH_TIME = 3.0; // lo que tarda el piloto en enderezarlo (s)
const TAU2 = Math.PI * 2;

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

/** Par motor (Nm) interpolado de la curva [[rpm, Nm], ...]. */
function torqueAt(curve, rpm) {
  if (rpm <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [r1, t1] = curve[i];
    if (rpm <= r1) { const [r0, t0] = curve[i - 1]; return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0); }
  }
  return 0; // pasado el corte
}

const BRAKE_HEAT_CAP = 4500; // J/°C de discos, tambores y pastillas
/**
 * Aire según la altura sobre el mar (atmósfera estándar). Devuelve la densidad relativa a la del
 * nivel del mar (arrastre y radiador) y la potencia relativa de un motor sin turbo, que va con la
 * presión y un poco mejor con el aire más frío: p/√T. A 3.300 m queda en ~0,70.
 */
export function airAt(alt) {
  const tr = Math.max(0.5, 1 - 2.25577e-5 * alt); // T / T0
  const pr = tr ** 5.2559; // p / p0
  return { rho: pr / tr, power: pr / Math.sqrt(tr) };
}
const WATER_TIME = 8;
// Hidroplaneo: velocidad a la que una cubierta flota del todo sobre agua honda (fórmula de la NASA,
// v = 6,36·√p con p en kPa; ~180 kPa de presión → ~85 km/h). Con poca agua el dibujo la saca.
const HYDRO_V = (6.36 * Math.sqrt(180)) / 3.6;
const TIRE_W = 0.165; // ancho de la cubierta (m) // segundos para echarle el bidón de agua al radiador
const SPARE_TIME = 6; // segundos para poner el auxilio (en la realidad, unos minutos)

/**
 * Par que hace falta para girar el motor sin acelerar (Nm): rozamiento interno (presión media
 * de fricción ≈ 0,97 + 0,15·N + 0,05·N² bar, N en miles de rpm, Heywood) más el bombeo con la mariposa
 * cerrada (~1 bar: el múltiple queda casi en vacío). T = pme · cilindrada / 4π. Crece con las vueltas:
 * pasado de vueltas después de rebajar, retiene todavía más.
 */
export function motoringTorque(D, rpm) {
  const N = rpm / 1000;
  return ((0.97 + 0.15 * N + 0.05 * N * N + 1.0) * 1e5 * (D.displ ?? 1.5) * 1e-3) / (4 * Math.PI);
}

export class CarSim {
  constructor(terrain, spec = TRUCK) {
    this.terrain = terrain;
    this.setSpec(spec);
    this.lights = 0; this.highBeam = false; this.braking = false; this.reversing = false; // luces (las maneja main.js)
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
    // 4x4 (drive.awd): diferencial central trabado y reductora
    this.centerLock = false; // (drive.partTime, Unimog: tracción delantera conectada)
    this.lowRange = false;
    this.axleLock = false; // bloqueos de diferencial de los ejes (drive.axleLocks)
    this.wLoad = [1, 1, 1, 1]; // carga de cada rueda (para los diferenciales abiertos)
    this.axOpen = [1, 1]; // qué parte del agarre de cada eje sirve con el diferencial abierto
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

  /** Cambia de vehículo (física). */
  setSpec(spec) {
    this.spec = spec;
    this.initMechanics(spec);
    this.gear = this.manual ? 0 : 1; this.rpm = spec.drive ? spec.drive.idle : 0; this.shiftT = 0; this.spin = 0; this.rearOver = 0;
    this.prevThrottle = 0; this.aDrive = 0; this.aBrake = 0; this.engBrake = 0; this.syncing = false; this.wheelDeg = 0;
    // Ángulo de vuelco propio: el centro de gravedad pasa por encima de las ruedas de un costado.
    this.tipAngle = Math.atan2(spec.halfW, spec.cgH);
    this.wasContact = true;
  }

  /** Relación de la caja de transferencia (4x4: alta o reductora; los demás, 1). */
  get transfer() { const T = this.spec.drive?.transfer; return T ? (this.lowRange ? T[1] : T[0]) : 1; }

  /**
   * Cuánto del peso pueden usar las ruedas motrices para empujar (fracción de m·g), con la carga
   * corrida hacia atrás `lt` (fracción). 4x4 con el diferencial central libre: reparte la fuerza en
   * una proporción fija (split), así que manda el eje que primero patina (en una loma con el de
   * adelante en el aire, casi nada). Trabado: los dos ejes juntos, todo el peso.
   */
  driveCap(lt) {
    const S = this.spec, D = S.drive;
    const fl = clamp(S.frontFrac - lt, 0.15, 0.85), rl = 1 - fl;
    if (D.axleLocks) {
      // Diferencial abierto en un eje: empuja sólo lo que aguanta la rueda más liviana (la otra, si
      // queda colgando, gira en el aire). Trabado, las dos juntas. Sin diferencial central (part-time):
      // con la delantera conectada los dos ejes van juntos.
      const kf = this.axleLock ? 1 : this.axOpen[0], kr = this.axleLock ? 1 : this.axOpen[1];
      return this.centerLock ? Math.min(1, fl * kf + rl * kr) : clamp(rl, 0.3, 0.8) * kr;
    }
    if (D.awd) {
      if (this.centerLock) return 1;
      const sp = D.split ?? 0.5;
      return Math.min(1, fl / sp, rl / (1 - sp));
    }
    return D.fwd ? clamp(fl, 0.3, 0.8) : clamp(rl, 0.3, 0.8);
  }
  /** Qué parte del empuje hacen las ruedas de adelante. */
  frontDrive(lt = 0) {
    const S = this.spec, D = S.drive;
    if (!D) return 0;
    if (D.partTime && !this.centerLock) return 0;
    if (D.awd) return this.centerLock ? clamp(S.frontFrac - lt, 0.15, 0.85) : (D.split ?? 0.5);
    return D.fwd ? 1 : 0;
  }

  /** Resistencia al daño del auto (spec.tough; 1 = normal). */
  get toughBody() { return this.spec.tough?.body ?? 1; }
  get toughSusp() { return this.spec.tough?.susp ?? 1; }

  get damageTotal() {
    const d = this.damage;
    const max = Math.max(d.front, d.rear, d.left, d.right, d.susp);
    const avg = (d.front + d.rear + d.left + d.right + d.susp) / 5;
    return Math.min(1, 0.55 * max + 0.45 * avg);
  }

  resetDamage() {
    for (const k in this.damage) this.damage[k] = 0;
    for (const k in this.lastHit) this.lastHit[k] = [-9, 0];
    this.flat = [0, 0, 0, 0]; this.flatRate = [0, 0, 0, 0];
    this.coolant = 1;
  }

  /**
   * Motor y auxiliares: llave de contacto, temperatura del agua, radiador y cubiertas.
   * (La temperatura sólo en autos con ficha real; pinchaduras en todos.)
   */
  initMechanics(spec) {
    const D = spec.drive;
    this.engineOn = true; this.ignition = true; this.cranking = 0; this.crankT = 0;
    // automática: cada largada con la palanca en D (con caja de palanca, como las manuales)
    this.autoMax = D?.gears.length;
    if (D?.converter && this.manual) this.gear = 1;
    this.fuelFlow = 0; // litros por hora que quema el motor (para saber cuánto calor hace)
    this.temp = D ? 84 : 0; // °C del agua (motor ya caliente)
    this.coolant = 1; this.fan = false; this.seized = false;
    this.leakCoolant = 0;
    this.flat = [0, 0, 0, 0]; this.flatRate = [0, 0, 0, 0]; this.newFlat = -1;
    this.spare = true; this.changing = 0; this.changeWheel = -1; // un auxilio en el baúl
    this.water = true; this.watering = 0; // un bidón de agua en el baúl
    this.squeal = 0; this.axlePhi = 0;
    this.wetIgn = 0; this.misfire = 1; this.drowned = false; // distribuidor mojado (cruzando agua rápido)
    this.brakeT = 40; this.brakeP = 0; this.brakeFade = 1; // frenos: °C de discos/tambores, potencia que reciben (W), cuánto frenan (0–1)
  }

  /** Llave: con el motor andando lo apaga; apagado (o muerto), le da arranque. Devuelve qué hizo. */
  toggleIgnition() {
    if (this.engineOn || this.cranking > 0) { this.engineOn = false; this.ignition = false; this.cranking = 0; return 'off'; }
    this.ignition = true;
    this.crankT = 0;
    this.cranking = this.spec.drive ? (this.temp > 60 ? 0.6 : 1.2) : 0.5; // caliente arranca enseguida
    return 'crank';
  }

  /** Pinchadura de la rueda k (0 del. der., 1 del. izq., 2 tras. der., 3 tras. izq.): reventón o pérdida lenta. */
  puncture(k, blowout) {
    if (!this.damageOn || this.flat[k] > 0 || this.flatRate[k] > 0) return;
    this.flatRate[k] = blowout ? 3 : 0.06 + Math.random() * 0.08;
    this.newFlat = k;
  }

  /**
   * Cambiar la rueda pinchada por el auxilio: sólo parado y si todavía hay auxilio. Tarda SPARE_TIME
   * segundos (gato, llave de rueda, auxilio) y el auto no se mueve. Llamarla de nuevo, cancela.
   */
  spareChange() {
    if (this.changing > 0) { this.changing = 0; return 'cancel'; }
    const k = this.flat.findIndex((f, i) => f > 0.3 && f === Math.max(...this.flat));
    if (k < 0) return 'noflat';
    if (!this.spare) return 'nospare';
    if (Math.abs(this.forwardSpeed) > 1 || this.overState !== 'ok') return 'moving';
    this.changing = SPARE_TIME; this.changeWheel = k; this.changeTotal = SPARE_TIME;
    return 'start';
  }

  /**
   * Echarle el bidón de agua al motor recalentado: sólo parado. Enfría de golpe y rellena el
   * radiador (si está roto, igual sigue perdiendo). Un bidón por carrera; se recarga en boxes.
   */
  pourWater() {
    if (this.watering > 0) { this.watering = 0; return 'cancel'; }
    if (this.spec.drive?.airCooled) return 'aircooled';
    if (!this.water) return 'nowater';
    if (this.temp < 100 && this.coolant > 0.95) return 'cold';
    if (Math.abs(this.forwardSpeed) > 1 || this.overState !== 'ok') return 'moving';
    this.watering = WATER_TIME; this.waterTotal = WATER_TIME;
    return 'start';
  }

  /** Qué está haciendo el piloto afuera (para el dibujo, la red y la repetición): [tipo, avance, rueda]. */
  get service() {
    if (this.changing > 0) return [1, 1 - this.changing / (this.changeTotal || SPARE_TIME), this.changeWheel];
    if (this.watering > 0) return [2, 1 - this.watering / (this.waterTotal || WATER_TIME), 0];
    return null;
  }

  updateMechanics(dt) {
    if (this.watering > 0) {
      this.watering -= dt;
      this.vel.x = 0; this.vel.z = 0;
      this.temp -= ((this.temp - 80) / 4) * dt; // el agua fría saca el calor del block
      if (this.watering <= 0) {
        this.watering = 0;
        this.temp = Math.min(this.temp, 86);
        this.coolant = 1;
        this.water = false;
        this.waterDone = true;
      }
    }
    if (this.changing > 0) {
      this.changing -= dt;
      this.vel.x = 0; this.vel.z = 0;
      if (this.changing <= 0) {
        this.changing = 0;
        this.flat[this.changeWheel] = 0; this.flatRate[this.changeWheel] = 0;
        this.spare = false;
        this.spareDone = true;
      }
    }
    const D = this.spec.drive, d = this.damage;
    for (let k = 0; k < 4; k++) if (this.flatRate[k] > 0) this.flat[k] = Math.min(1, this.flat[k] + this.flatRate[k] * dt);
    // burro de arranque
    if (this.cranking > 0) {
      this.crankT += dt;
      this.rpm = 200 + 60 * Math.sin(this.crankT * 38);
      const canRun = !this.seized && this.wetIgn < 0.55; // con el distribuidor mojado no arranca
      if (this.crankT >= this.cranking && canRun) { this.cranking = 0; this.engineOn = true; this.rpm = D ? D.idle + 500 : 0; }
      else if (this.crankT > 2.5) { this.cranking = 0; this.rpm = 0; } // no arranca: recalentado
    } else if (!this.engineOn && D) this.rpm = Math.max(0, this.rpm - 2500 * dt);
    if (!D) return;
    // Agua: cruzando un vado rápido el agua salta al motor y moja el distribuidor (clásico de los
    // autos de carburador): primero tose y falla, y si se moja mucho se para y no arranca hasta que
    // se seca (más rápido con el motor caliente).
    const water = this.contact && (this.surface === 'agua' || this.surface === 'vado') ? (this.surface === 'agua' ? 1 : 0.6) : 0;
    const splashIn = water * Math.max(0, this.speed - 6) / 10; // a más de ~20 km/h entra agua
    this.wetIgn = clamp(this.wetIgn + splashIn * 0.6 * dt - (0.02 + (this.engineOn ? 0.02 * clamp((this.temp - 60) / 30, 0, 1) : 0)) * dt * (water ? 0.2 : 1), 0, 1);
    if (this.engineOn) {
      // falla: cortes al azar, más seguidos cuanto más mojado
      if (this.wetIgn > 0.2 && Math.random() < (this.wetIgn - 0.2) * 6 * dt) this.missT = 0.08 + Math.random() * 0.25 * this.wetIgn;
      this.missT = Math.max(0, (this.missT || 0) - dt);
      this.misfire = this.missT > 0 ? 0.15 : 1 - 0.4 * clamp((this.wetIgn - 0.2) / 0.5, 0, 1);
      if (this.wetIgn > 0.8) { this.engineOn = false; this.drowned = true; this.misfire = 1; }
    } else this.misfire = 1;
    if (this.drowned && this.wetIgn < 0.55) this.drowned = false;
    // radiador: con la trompa golpeada pierde agua (y con un golpe fuerte se rompe el electroventilador)
    // (enfriado por aire, como el 3CV: no tiene radiador que perder; la turbina va con el motor)
    this.leakCoolant = this.damageOn && !D.airCooled ? clamp((d.front - 0.2) / 0.8, 0, 1) * 0.012 : 0;
    this.coolant = Math.max(0.05, this.coolant - this.leakCoolant * dt);
    // Temperatura: ~30 % de la energía de la nafta va al agua; el radiador la saca según el aire que
    // pasa (velocidad + electroventilador) y el termostato abre de 82 a 92 °C.
    const amb = this.ambient ?? 20;
    const heat = this.engineOn ? this.heatKW ?? 0 : 0; // kW (de burn)
    if (D.airCooled) this.fan = this.engineOn; // turbina en el cigüeñal: sopla siempre
    else if (this.temp > 98) this.fan = true; else if (this.temp < 93) this.fan = false;
    const fanOk = !(this.damageOn && d.front > 0.6);
    const air = 0.25 + Math.min(1.4, this.speed / 25) + (this.fan && fanOk && this.ignition ? 0.8 : 0);
    const open = clamp((this.temp - 82) / 10, 0.04, 1);
    const cool = (0.43 * air * open * this.coolant ** 1.5 * (this.temp - amb) + 0.04 * (this.temp - amb)) * (this.airRho ?? 1) ** 0.8; // el aire fino saca menos calor
    this.temp += ((heat - cool) / (60 * (0.4 + 0.6 * this.coolant))) * dt;
    if (this.temp > 128 && this.engineOn) { this.engineOn = false; this.seized = true; } // se planta
    if (this.seized && this.temp < 95) this.seized = false;
    // Frenos: ~7 kJ/°C entre discos y tambores; el aire los enfría más cuanto más rápido se va.
    // En una bajada larga frenando todo el tiempo pasan los 300 °C en un par de minutos; usando
    // el freno motor (una marcha más corta) casi no se calientan.
    const bCool = (4 + 0.7 * this.speed) * (this.brakeT - amb);
    this.brakeT += ((this.brakeP - bCool) / BRAKE_HEAT_CAP) * dt;
    this.brakeFade = 1 - 0.6 * clamp((this.brakeT - 300) / 350, 0, 1);
    this.brakeP = 0; // (lo vuelve a poner la próxima frenada)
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
    const amount = (0.6 * Math.pow((speed - 5) / 25, 1.5) * factor) / this.toughBody;
    d[zone] = Math.min(1, d[zone] + amount);
    if (amount > 0.08) d.susp = Math.min(1, d.susp + amount * 0.25);
    // golpe de costado fuerte: revienta una cubierta de ese lado
    if (amount > 0.12 && (zone === 'left' || zone === 'right') && Math.random() < 0.5) this.puncture((zone === 'left' ? 1 : 0) + (Math.random() < 0.5 ? 2 : 0), true);
    return amount;
  }

  /**
   * Rolido sobre el suelo: cuerpo rígido que pivota sobre las ruedas de un costado.
   * Empujan la fuerza lateral de las cubiertas y la pendiente de costado; la gravedad lo devuelve.
   */
  rollDynamics(dt, aTires, right, n, steer = 0, trip = 0) {
    // Sólo cuenta la fuerza lateral de las cubiertas: en una ladera ya incluye la gravedad
    // (las cubiertas son las que sostienen el auto para que no se deslice).
    const S = this.spec, CG_H = S.cgH, HALF_W = S.halfW;
    const gN = S.gH * n.y;
    const A = aTires; // + empuja a volcar hacia la derecha
    const side = this.roll !== 0 ? Math.sign(this.roll) : this.rollRate !== 0 ? Math.sign(this.rollRate) : Math.sign(A) || 1;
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
    let acc = (As * (CG_H * c + HALF_W * sn) - gN * (HALF_W * c - CG_H * sn)) / S.rollI;
    let rate = side * this.rollRate + acc * dt;
    let np = p + rate * dt;
    rate *= Math.exp(-(1.2 + 2.5 * recover) * dt); // amortiguación (suspensión, cubiertas)
    if (np <= 0 && rate <= 0) { np = 0; rate = 0; } // apoyado en las cuatro ruedas
    this.roll = side * np;
    this.rollRate = side * rate;
    if (np > this.tipAngle + 0.12) this.beginTumble(); // pasó su punto de no retorno: vuelca
  }

  beginTumble() {
    if (this.overState !== 'ok') return;
    this.overState = 'tumble';
    const s = Math.sign(this.roll) || 1;
    this.rollRate = s * Math.max(Math.abs(this.rollRate), 3.0);
    this.lastQuarter = 0;
    this.overTimer = 0;
    if (this.damageOn) this.damage.susp = Math.min(1, this.damage.susp + 0.08 / this.toughSusp);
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
    this.damage.susp = Math.min(1, this.damage.susp + ((0.004 + sp * 0.0009) * harm) / this.toughSusp);
    this.damage.front = Math.min(1, this.damage.front + (0.003 * harm) / this.toughBody);
    if (harm >= 1.5 && Math.random() < 0.018 * harm * Math.min(1, sp / 15)) this.puncture(Math.floor(Math.random() * 4), Math.random() < 0.15); // espinas (a veces revienta)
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
    this.vel.y += 1.0 * k;
    const side = Math.random() < 0.5 ? -1 : 1;
    this.pitchRate -= 1.2 * k; this.sRollRate += side * 1.1 * k;
    this.vel.x *= 1 - 0.02 * size; this.vel.z *= 1 - 0.02 * size;
    this.landImpact = Math.max(this.landImpact, 2 + 5 * k);
    if (this.damageOn && sp > 7) this.damage.susp = Math.min(1, this.damage.susp + ((sp - 7) * 0.0022 * size) / this.toughSusp);
    // una piedra filosa, rápido: puede pinchar (más las de adelante, que la pisan primero)
    if (sp > 9 && Math.random() < 0.1 * size * Math.min(1, (sp - 9) / 15)) this.puncture(Math.random() < 0.65 ? (side > 0 ? 1 : 0) : (side > 0 ? 3 : 2), Math.random() < 0.25);
  }

  /** Banda de clavos debajo de un eje (front: el de adelante): pincha esas ruedas, a veces revientan. */
  spikeHit(front) {
    if (!this.contact || Math.hypot(this.vel.x, this.vel.z) < 1.2) return;
    for (const k of front ? [0, 1] : [2, 3]) if (Math.random() < 0.012) this.puncture(k, Math.random() < 0.4);
  }

  /**
   * Muro bajo (cordón): pegarle de costado frena las ruedas de abajo de golpe y la carrocería sigue:
   * el auto rola sobre el cordón (como cuando se clava derrapando en tierra).
   */
  curbTrip(nx, nz, speed) {
    if (this.overState !== 'ok' || speed < 2.5) return;
    const r = nx * -Math.cos(this.yaw) + nz * Math.sin(this.yaw);
    if (Math.abs(r) < 0.5) return; // de frente o de cola no rola
    const S = this.spec;
    this.rollRate += -Math.sign(r) * speed * Math.abs(r) * (S.cgH / (S.rollI || 1.2)) * 1.5;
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
    const n = this.normal;
    // En una ladera la gravedad lo sigue llevando cuesta abajo (rodando si cae de costado).
    const ny = n.y, steep = clamp((0.94 - ny) / 0.2, 0, 1); // 0 en llano · 1 pasando ~40°
    if (this.overState === 'tumble') {
      const gx = this.spec.gH * ny * n.x, gz = this.spec.gH * ny * n.z;
      vel.x += gx * steep * 0.85 * dt; vel.z += gz * steep * 0.85 * dt;
      // cuesta abajo hacia el costado al que rueda: sigue rodando (la velocidad y el giro van juntos)
      const lat = gx * -Math.cos(this.yaw) + gz * Math.sin(this.yaw); // + cuesta abajo a la derecha
      const s0 = Math.sign(this.rollRate) || Math.sign(this.roll) || 1;
      if (lat * s0 > 0) this.rollRate += s0 * Math.abs(lat) * steep * 0.5 * dt;
      this.rollRate = clamp(this.rollRate, -7, 7);
      this.roll += this.rollRate * dt;
      this.rollRate *= Math.exp(-1.1 * (1 - 0.6 * steep) * dt);
      const decay = Math.exp(-2.2 * (1 - 0.7 * steep) * dt);
      vel.x *= decay; vel.z *= decay;
      // cada cuarto de vuelta golpea el suelo: daño
      const quarter = Math.floor(Math.abs(this.roll) / (Math.PI / 2));
      if (quarter > this.lastQuarter) {
        this.lastQuarter = quarter;
        if (this.damageOn) {
          this.damage.susp = Math.min(1, this.damage.susp + 0.05 / this.toughSusp);
          const side = this.roll > 0 ? 'right' : 'left';
          this.damage[side] = Math.min(1, this.damage[side] + 0.05 / this.toughBody);
        }
        this.landImpact = Math.max(this.landImpact, 8);
      }
      this.overTimer += dt;
      // termina cuando casi deja de girar; en una ladera empinada sigue rodando hasta llegar a algo
      // más tendido (con un máximo de 8 s, por si queda en una pared)
      if ((Math.abs(this.rollRate) < 1.2 && Math.hypot(vel.x, vel.z) < 6) || (this.overTimer > 3 && steep < 0.5) || this.overTimer > 8) {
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
        // En una ladera lo deja mirando cuesta abajo, así no vuelve a volcar apenas arranca.
        this.yawFrom = this.yaw; this.yawTo = this.yaw;
        const hx = n.x, hz = n.z, hl = Math.hypot(hx, hz);
        if (hl > 0.34) { // más de ~20°
          const down = Math.atan2(hx, hz);
          const side = Math.abs(Math.sin(down - this.yaw)); // 1 = la ladera le queda de costado
          if (side > 0.4) this.yawTo = this.yaw + Math.atan2(Math.sin(down - this.yaw), Math.cos(down - this.yaw));
        }
      }
    } else if (this.overState === 'push') {
      vel.x = 0; vel.z = 0;
      this.overTimer -= dt;
      const t = 1 - Math.max(0, this.overTimer) / PUSH_TIME;
      const k = t < 0.3 ? 0 : (t - 0.3) / 0.7; // primero se baja y se acomoda, después empuja
      const e = k * k * (3 - 2 * k);
      this.roll = this.pushFrom * (1 - e);
      if (this.yawTo !== undefined) this.yaw = this.yawFrom + (this.yawTo - this.yawFrom) * e;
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
    // cambio de rueda y radiador: se arreglan con todo lo demás
    if (this.flat.some((f) => f > 0) || this.coolant < 1 || !this.spare) { any = true; this.flat = [0, 0, 0, 0]; this.flatRate = [0, 0, 0, 0]; this.spare = true; this.coolant = Math.min(1, this.coolant + 0.3 * dt); }
    if (!this.water) { any = true; this.water = true; }
    return any;
  }

  reset(x, z, yaw) {
    this.roll = 0; this.rollRate = 0; this.overState = 'ok'; this.overTimer = 0;
    this.pos.set(x, this.terrain.heightAt(x, z) + 0.05, z);
    this.vel.set(0, 0, 0);
    this.pitchRate = 0; this.sRollRate = 0; this.firstSusp = true;
    // La carrocería ya apoyada sobre el terreno (si no, en una ladera cae torcida y rebota).
    const S = this.spec, T = this.terrain, sy = Math.sin(yaw), cy = Math.cos(yaw);
    const h = (fz, sx) => T.heightAt(x + sy * fz - cy * sx, z + cy * fz + sy * sx);
    const hF = (h(S.axleF, S.track) + h(S.axleF, -S.track)) / 2, hR = (h(-S.axleR, S.track) + h(-S.axleR, -S.track)) / 2;
    const hP = (h(S.axleF, S.track) + h(-S.axleR, S.track)) / 2, hN = (h(S.axleF, -S.track) + h(-S.axleR, -S.track)) / 2;
    this.pitch = clamp(Math.atan((hF - hR) / (S.axleF + S.axleR)), -1.1, 1.1);
    this.sRoll = clamp(Math.atan((hN - hP) / (2 * S.track)), -1.1, 1.1);
    this.pos.y = (hF * S.axleR + hR * S.axleF) / (S.axleF + S.axleR) + 0.02;
    this.comp = [S.sag, S.sag, S.sag, S.sag];
    this.wasContact = true;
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
    const sp = Math.tan(this.pitch), sr = Math.tan(this.sRoll); // altura de la carrocería sobre cada rueda (vertical)
    const S = this.spec, SAG = S.sag, TRAVEL = S.travel;
    let F = 0, Mp = 0, Mr = 0, worst = 0, hit = 0;
    const cs = this._cs ??= [0, 0, 0, 0];
    this.compV ??= [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const fz = k < 2 ? S.axleF : -S.axleR, sx = k % 2 ? S.track : -S.track;
      // cada eje lleva su parte del peso: resorte y amortiguador en proporción
      const share = 2 * (k < 2 ? S.frontFrac : 1 - S.frontFrac);
      const SPRING = (share * G) / (4 * SAG);
      const wx = pos.x + sy * fz - cy * sx, wz = pos.z + cy * fz + sy * sx;
      let g = T.heightAt(wx, wz) + roughAt(wx, wz, this.roughAmp);
      // rueda pinchada: esa esquina baja (la cubierta se aplasta) y golpea una vez por vuelta
      if (this.flat[k] > 0) g -= this.flat[k] * (S.flatDrop ?? 0.07) * (0.85 + 0.15 * Math.sin(this.wheelRot + k * 1.7));
      const yb = pos.y + fz * sp - sx * sr; // punto de la carrocería sobre esa rueda
      const c = g + SAG - yb; // compresión (0 = rueda recién apoyada)
      this.compV[k] = this.firstSusp ? 0 : (c - this.comp[k]) / dt;
      this.comp[k] = c;
      cs[k] = c;
    }
    for (let k = 0; k < 4; k++) {
      const c = cs[k];
      if (c <= 0) { this.wLoad[k] = 0; continue; }
      const fz = k < 2 ? S.axleF : -S.axleR, sx = k % 2 ? S.track : -S.track;
      const share = 2 * (k < 2 ? S.frontFrac : 1 - S.frontFrac);
      const SPRING = (share * G) / (4 * SAG);
      const cd = this.compV[k];
      // Suspensión interconectada (2CV / 3CV): la rueda de adelante y la de atrás del mismo lado
      // tiran del mismo resorte. Cuando una sube, empuja a la otra para abajo: el resorte "ve" el
      // promedio de las dos, así que cabecea muy blando pero apoya igual de firme.
      const L = S.interlink || 0;
      const ce = L ? (1 - L) * c + L * 0.5 * (c + Math.max(0, cs[k ^ 2])) : c;
      const deep = c / TRAVEL; // progresivo: blando arriba (pozos), firme al fondo (caídas)
      let f = SPRING * ce * (1 + 0.8 * deep * deep) + share * (cd > 0 ? S.dampC * (1 + 3 * deep * deep) : S.dampR) * cd;
      if (c > TRAVEL) { f += S.bump * (c - TRAVEL) + 6 * Math.max(0, cd); hit = Math.max(hit, cd); } // tope de goma
      f = Math.max(0, f);
      this.wLoad[k] = f;
      F += f; Mp += f * fz; Mr -= f * sx;
      worst = Math.max(worst, c);
    }
    this.firstSusp = false;
    // diferenciales abiertos: 2 × la rueda más liviana sobre la suma del eje (suavizado: los pozos chicos no cuentan tanto)
    for (let ax = 0; ax < 2; ax++) {
      const a = this.wLoad[ax * 2], b = this.wLoad[ax * 2 + 1], sum = a + b;
      const v = sum > 1e-6 ? clamp((2 * Math.min(a, b)) / sum, 0, 1) : 1;
      this.axOpen[ax] += (v - this.axOpen[ax]) * Math.min(1, dt * 6);
    }
    // Eje rígido atrás (R12): las dos ruedas van unidas. Cuando una sola pasa por un pozo o una loma,
    // el eje se inclina, las cubiertas "barren" de costado y la cola salta un poco hacia un lado
    // (sobre todo en serrucho y en curva con pozos). El eje inclinado también se ve en las ruedas.
    if (S.rigidRear) {
      const phi = clamp((this.comp[3] - this.comp[2]) / (2 * S.track), -0.25, 0.25);
      const dphi = clamp(phi - this.axlePhi, -0.04, 0.04);
      this.axlePhi = phi;
      if (F > 0 && this.overState === 'ok') this.yaw += (S.wheelR * dphi * 0.8) / S.wheelbase;
    }
    // Más allá del tope: la carrocería no atraviesa el suelo (golpe seco, daña la suspensión).
    if (worst > TRAVEL + 0.25) {
      pos.y += worst - (TRAVEL + 0.25);
      const vn = -this.vel.y;
      if (vn > 0) {
        this.vel.y = 0;
        this.landImpact = Math.max(this.landImpact, vn + 4);
        // (con gravedad real, 3,8 m/s de caída ≈ 0,75 m de altura)
        if (this.damageOn && vn > 3.8) this.damage.susp = Math.min(1, this.damage.susp + ((vn - 3.8) * 0.031) / this.toughSusp);
        if (vn > 5.5 && Math.random() < 0.25) this.puncture(Math.floor(Math.random() * 4), true); // caída muy fuerte
        if (this.overState === 'ok' && Math.abs(this.roll) > this.tipAngle * 0.8) this.beginTumble();
      }
    }
    if (hit > 3) this.landImpact = Math.max(this.landImpact, hit);
    // Transferencia de peso: frenando se clava de trompa, acelerando se sienta atrás; en curva se inclina.
    Mp += this.longAccel * S.longTransfer;
    Mr += this.aLatF * S.latTransfer;
    this.pitchRate += (Mp / S.pitchI) * dt;
    this.sRollRate += (Mr / S.rollSI) * dt;
    if (F <= 0) { // en el aire: la carrocería vuelve sola a ponerse derecha, despacio
      this.pitchRate += (-this.pitch * 2 - this.pitchRate * 0.8) * dt;
      this.sRollRate += (-this.sRoll * 3 - this.sRollRate * 1.5) * dt;
    }
    // Topes amplios (la carrocería sigue a laderas de hasta ~65°) y sin quedar "pegada" al tope:
    // al llegar se anula la velocidad hacia ese lado.
    this.pitch += this.pitchRate * dt; this.sRoll += this.sRollRate * dt;
    if (Math.abs(this.pitch) > 1.15) { this.pitch = Math.sign(this.pitch) * 1.15; if (this.pitchRate * this.pitch > 0) this.pitchRate = 0; }
    if (Math.abs(this.sRoll) > 1.15) { this.sRoll = Math.sign(this.sRoll) * 1.15; if (this.sRollRate * this.sRoll > 0) this.sRollRate = 0; }
    return F / G;
  }

  step(dt, inp) {
    const T = this.terrain;
    this.simTime += dt;
    const air = airAt((this.altitude0 ?? 0) + this.pos.y); // cuánto aire hay donde está el auto
    this.airRho = air.rho; this.airPower = air.power;
    this.updateMechanics(dt);
    // motor apagado: el acelerador no hace nada y la tecla de reversa sólo frena
    if (!this.engineOn) inp = { ...inp, throttle: 0, noReverse: true, pedal: inp.pedal ?? inp.brake };
    if (this.changing > 0 || this.watering > 0) inp = { ...inp, throttle: 0, brake: 1, pedal: 1, noReverse: true, steer: 0 }; // cambiando la rueda o echando agua: quieto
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
    const SW = this.spec.steerWheel;
    if (SW) {
      // Volante de verdad (R12): 3,5 vueltas de tope a tope = 630° para cada lado, cremallera sin asistencia.
      // A más velocidad el piloto usa menos volante para doblar lo mismo (por eso el tope baja con la velocidad).
      // Se gira a mano a una velocidad máxima (parado cuesta más: sin asistencia pesa) y al soltarlo
      // vuelve solo, más rápido, por el avance de las ruedas.
      const lock = SW.turns * 180;
      const want = inp.steer * lock / (1 + (spd * spd) / 300);
      const back = Math.abs(want) < Math.abs(this.wheelDeg) || want * this.wheelDeg < 0;
      const rate = (back ? SW.rateBack : SW.rate) * (spd < 2 && !back ? SW.parked : 1);
      this.wheelDeg += clamp(want - this.wheelDeg, -rate * dt, rate * dt);
      this.steer = this.wheelDeg / lock; // fracción del giro total de las ruedas
    } else {
      const returning = Math.abs(inp.steer) < Math.abs(this.steer) || inp.steer * this.steer < 0;
      const rate = returning ? 13 : lerp(11, 5, clamp(spd / 35, 0, 1));
      this.steer += (inp.steer - this.steer) * Math.min(1, dt * rate);
    }

    const S = this.spec, D = S.drive, gH = S.gH;
    // Al despegar con un costado más alto (loma, piedra, banquina), el giro de la carrocería sigue en el aire.
    if (this.wasContact && !this.contact && !overturned) this.rollRate += this.sRollRate * 0.8;
    this.wasContact = this.contact;
    // Apoyado con la carrocería inclinada más allá de su ángulo de vuelco (una rueda arriba de algo): se cae.
    if (this.contact && !overturned && Math.abs(this.sRoll + this.roll) > this.tipAngle + 0.08) {
      if (!this.roll) this.roll = Math.sign(this.sRoll) * 0.05;
      this.rollRate += Math.sign(this.roll) * 1.5;
      this.beginTumble();
    }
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
      const gF = gH * n.y * (n.x * fwd.x + n.z * fwd.z) * lf, gR = gH * n.y * (n.x * right.x + n.z * right.z) * lf;
      // agarre de las cubiertas en este suelo (en g), para los autos con ficha real
      // mojado (llueve): el asfalto pierde ~30 % de agarre; la tierra, menos
      const wetK = 1 - (this.wet || 0) * (this.surface === 'asfalto' ? 0.3 : 0.12);
      const mu = D ? S.latMu * Math.pow(Math.max(road, 0.05), 0.7) * wetK : 0;
      // Hidroplaneo: cada cubierta, según el agua que tiene abajo y la velocidad. Una cubierta que
      // flota no dobla ni frena, y el agua la frena como a un esquí: si es de un solo lado, tira.
      let hydF = 0, hydR = 0, hydD = 0, hydYaw = 0;
      this.hydro = 0;
      const vAbs0 = Math.abs(vel.x * fwd.x + vel.z * fwd.z);
      if (D && this.waterFilm && (this.wet || 0) > 0.05 && this.surface === 'asfalto' && vAbs0 > 10) {
        const lx = Math.cos(this.yaw), lz = -Math.sin(this.yaw); // hacia la izquierda del auto
        let dragL = 0, dragR = 0;
        for (let k = 0; k < 4; k++) {
          const fz = k < 2 ? S.axleF : -S.axleR, sx = k % 2 ? S.track : -S.track;
          const film = 0.4 * this.wet + this.wet * this.waterFilm(pos.x + fwd.x * fz + lx * sx, pos.z + fwd.z * fz + lz * sx); // mm
          const deep = clamp((film - 1) / 3, 0, 1); // hasta ~1 mm el dibujo de la cubierta la desagota
          const x = clamp((vAbs0 / HYDRO_V - 0.62) / 0.38, 0, 1);
          const loss = 0.92 * deep * x * x * (3 - 2 * x);
          if (k < 2) hydF += loss / 2; else hydR += loss / 2;
          // el agua que la cubierta tiene que correr: ½·ρ·v²·(alto × ancho)
          const drag = 0.5 * 1000 * vAbs0 * vAbs0 * (film / 1000) * TIRE_W * 1.5; // (el rocío se lleva más que el agua corrida)
          if (sx > 0) dragL += drag; else dragR += drag;
        }
        hydD = (dragL + dragR) / S.mass;
        hydYaw = ((dragL - dragR) * S.track) / (S.mass * S.wheelbase * S.wheelbase * 0.3); // rad/s² (I ≈ m·L²·0,3)
        this.hydro = Math.max(hydF, hydR);
      }
      const muD = mu * (1 - (D && D.awd ? (hydF + hydR) / 2 : D && D.fwd ? hydF : hydR)); // lo que pueden empujar las motrices
      vF += gF * dt; vR += gR * dt;
      let vRg = vR; // para medir todo lo que hacen las cubiertas de costado (también sostener en la ladera)
      // Fricción estática: en laderas razonables (< ~37°) las cubiertas sostienen el auto de costado,
      // y sin acelerar se queda frenado en vez de deslizarse cuesta abajo.
      if (n.y > 0.8 && !inp.handbrake) {
        vR -= gR * dt * clamp(1 - Math.abs(vR) / 8, 0, 1);
        if (!inp.throttle && !this.pedalBrake(inp) && Math.abs(vF) < 2.5 && !this.creeping()) { vF -= gF * dt; vF *= Math.exp(-5 * dt); } // sin pedales (no frena la reversa)
      }

      let a = 0;
      if (D) {
        a = this.driveAccel(dt, inp, vF, muD, lf);
        a -= Math.sign(vF) * hydD; // el agua frena
        if (n.y < 0.6) a *= Math.max(0, (n.y - 0.45) / 0.15);
        a -= D.aero * (this.airRho ?? 1) * (1 + 0.5 * this.damageTotal) * vF * Math.abs(vF); // con aire fino, menos arrastre
        a -= (D.roll + (sf ? sf.drag : 2.4 * sand) * D.offroad) * Math.sign(vF) * Math.min(1, Math.abs(vF)) * lf;
        a -= visc * D.offroad * vF * lf;
        // freno de mano: traseras (en un 4x4 con el central trabado, frena también las de adelante)
        const hbAll = D.awd && this.centerLock;
        if (inp.handbrake) a -= Math.sign(vF) * (hbAll ? 0.75 : 0.3) * mu * gH * Math.min(1, Math.abs(vF)) * lf;
        // Central trabado en piso duro: doblando, las ruedas de adelante recorren más que las de atrás
        // y algo tiene que patinar (las cubiertas "barren"): frena y empuja la trompa hacia afuera.
        if (D.awd && this.centerLock && this.surface === "asfalto") a -= Math.sign(vF) * 1.4 * Math.abs(this.steer) * mu * Math.min(1, Math.abs(vF) / 3) * lf;
        if (D.axleLocks && this.axleLock && this.surface === "asfalto") a -= Math.sign(vF) * 1.0 * Math.abs(this.steer) * mu * Math.min(1, Math.abs(vF) / 3) * lf;
      } else {
        if (inp.throttle > 0) {
          if (vF < -0.5) a += S.brake * inp.throttle * lf;
          else a += S.engine * inp.throttle * (1 - 0.22 * clamp(vF / 55, 0, 1)) * (1 - 0.15 * sand) * (1 - 0.4 * this.damageTotal) * lf;
        }
        if (inp.brake > 0) {
          if (vF > 0.5) a -= S.brake * inp.brake * lf;
          else if (inp.noReverse) { if (vF < -0.5) a += S.brake * inp.brake * lf; } // freno de pedal yendo marcha atrás
          else if (vF > -S.maxReverse) a -= S.reverse * inp.brake * lf;
        }
        // En pendientes casi verticales las ruedas no traccionan: se resbala hacia abajo.
        if (n.y < 0.6) a *= Math.max(0, (n.y - 0.45) / 0.15);
        a -= S.aero * (1 + 0.8 * this.damageTotal) * vF * Math.abs(vF);
        a -= rollDrag * Math.sign(vF) * Math.min(1, Math.abs(vF)) * lf; // la arena / el monte / el agua frenan
        a -= visc * vF * lf; // y más cuanto más rápido (agua, monte)
        if (inp.handbrake) a -= Math.sign(vF) * 5 * Math.min(1, Math.abs(vF)) * lf;
      }
      vF += a * dt;
      this.longAccel += (a - this.longAccel) * Math.min(1, dt * 6);
      if (!inp.throttle && !this.pedalBrake(inp) && Math.abs(vF) < 0.3 && !this.creeping()) vF *= 0.9;

      this.prevThrottle = inp.throttle;
      // La cola se cruza cuando a las cubiertas de atrás les piden más de lo que pueden dar:
      // - Transferencia de carga: acelerando el peso se va atrás; levantando el pie o frenando se va
      //   adelante y la cola queda con menos carga para el mismo trabajo de costado (por eso un
      //   tracción delantera liviano "cierra" la curva al soltar el acelerador o frenando en la curva).
      // - Círculo de fricción: lo que las de atrás gastan en empujar (tracción trasera), en retener
      //   (freno motor, un rebaje brusco) o en frenar no les queda para sostener el costado.
      let rearOver = 0;
      if (D) {
        const rf0 = 1 - S.frontFrac;
        const rf = clamp(rf0 + (this.longAccel / gH) * (S.cgH / S.wheelbase), 0.15, 0.8);
        const cap = Math.max(0.5, mu * gH * rf);
        const rs = 1 - this.frontDrive(); // lo que empujan (o retienen) las de atrás
        const uDrive = rs <= 0 ? 0 : Math.max((this.aDrive * rs) / cap, (this.spin || 0) * Math.min(1, rs * 2), (this.engBrake * rs) / cap);
        const uBrake = (this.aBrake * (D.rearBrake ?? 0.3)) / cap;
        const u = clamp(Math.max(uDrive, uBrake), 0, 1);
        const rearCap = Math.sqrt(Math.max(0.05, 1 - u * u)) * (1 - hydR); // lo que les queda para el costado (flotando, nada)
        const latUse = Math.abs(this.yawRate * vF) / Math.max(0.5, mu * gH);
        const rearUse = (latUse * rf0) / rf; // lo que les toca sostener, sobre la carga que tienen
        rearOver = clamp((rearUse - rearCap) / 0.4, 0, 1) * clamp((Math.abs(vF) - 3) / 5, 0, 1);
      }
      this.rearOver += (rearOver - (this.rearOver || 0)) * Math.min(1, dt * 6); // la cola sale y vuelve de a poco
      const flatMax = Math.max(...this.flat), flatSum = this.flat[0] + this.flat[1] + this.flat[2] + this.flat[3];
      const grip = (1 - 0.5 * (hydF + hydR)) * (inp.handbrake ? (D ? 1.2 : 1.5) : S.grip) * (0.7 + 0.3 * road) * (1 - 0.5 * this.damage.susp) * (1 - 0.3 * flatMax) * wetK * lf * (1 - 0.5 * (this.rearOver || 0));
      // cubiertas pinchadas: frenan (se arrastran) y tiran el auto hacia su lado
      if (flatSum > 0) vF -= Math.sign(vF) * Math.min(Math.abs(vF), flatSum * 0.9 * dt);
      const vRbefore = vR;
      // Chillido de cubiertas: patinando de costado, en el lugar o frenando al límite, sólo en asfalto
      // (en el camino de tierra apenas; en tierra suelta no chillan).
      const loud = this.surface === 'asfalto' ? 1 : this.surface === 'camino' || this.surface === 'vado' ? 0.25 : 0;
      const brakeLim = D && this.pedalBrake(inp) > 0.9 && Math.abs(vF) > 4 && this.gear >= 0 ? 0.45 : 0;
      const sqLat = Math.max(clamp((Math.abs(vRbefore) - 1.6) / 4, 0, 1), inp.handbrake && Math.abs(vF) > 3 ? 0.6 : 0);
      const sqSpin = this.spin || 0;
      this.squeal = loud * Math.max(sqLat, sqSpin, brakeLim);
      // qué está haciendo chillar a las cubiertas: de costado, patinando al acelerar o frenando trabadas
      this.squealKind = sqLat >= sqSpin && sqLat >= brakeLim ? 'lat' : sqSpin >= brakeLim ? 'spin' : 'lock';
      vR *= Math.exp(-grip * dt);
      // Autos con ficha real: las cubiertas no frenan el costado más de lo que agarra el suelo
      // (en tierra suelta un derrape dura; en asfalto se corta enseguida).
      if (D) { const maxDv = mu * (1 - 0.5 * (hydF + hydR)) * gH * n.y * lf * dt; if (Math.abs(vRbefore - vR) > maxDv) vR = vRbefore - Math.sign(vRbefore - vR) * maxDv; }
      // Fuerza lateral real de las cubiertas (con tope según el suelo). En suelo blando, derrapando
      // de costado, la cubierta se clava: el auto "tropieza" (así vuelcan los autos de rally).
      // Tropezar sólo pasa derrapando de costado rápido; doblando normal el tope es el del camino,
      // y nunca más de lo que el suelo aguanta según la inclinación (en laderas muy empinadas patina).
      let soft = sf ? !(sf.kind === 'asfalto' || sf.kind === 'camino' || sf.kind === 'vado') : road <= 0.9;
      const slide = clamp((Math.abs(vRbefore) - 3) / 6, 0, 1);
      let aDig = 0;
      if (S.dig) {
        // Derrapando de costado en suelo blando las ruedas aran: frenan el costado con una fuerza que
        // depende del suelo. Esa fuerza, sumada al rozamiento, es la que puede darlo vuelta (entra en
        // el rolido con la gravedad en contra). En asfalto o tierra compactada no: patina antes.
        const plow = (DIG[this.surface] ?? (road <= 0.9 ? 0.8 : 0)) * S.dig;
        soft = Math.min(1, plow);
        const dslide = clamp((Math.abs(vRbefore) - 3) / 3, 0, 1); // de ~11 a ~22 km/h de costado ya ara del todo
        if (plow > 0 && dslide > 0 && this.overState === 'ok') {
          const dv = Math.min(Math.abs(vR), dslide * plow * gH * dt);
          vR -= Math.sign(vR) * dv;
          vRg -= Math.sign(vR) * dv; // (va aparte de lo que hacen las cubiertas)
          aDig = (Math.sign(vRbefore) * dv) / dt;
        }
      }
      const cap0 = D ? S.latMu : 0.85;
      const capG = (soft ? cap0 + (S.tripG - cap0) * slide * soft : cap0) * n.y;
      // Todo lo que empujan las cubiertas de costado: doblar + sostener el auto en la ladera.
      const aT = clamp((vRg - vR) / dt, -capG * gH, capG * gH);
      // La gravedad a lo largo de la ladera, medida sobre el plano del suelo (no en horizontal):
      // de costado en una ladera de θ° empuja G·sen θ. Así, quieto, vuelca pasando ~46°.
      const rn = n.x * right.x + n.z * right.z;
      const aTires = aT + aDig + gH * n.y * rn * (1 / Math.sqrt(Math.max(0.05, 1 - rn * rn)) - 1) * lf;
      // Suavizada: un pozo o una loma sueltos no vuelcan, hace falta una fuerza sostenida.
      this.aLatF += (aTires - this.aLatF) * Math.min(1, dt / 0.1);
      this.tripF += ((soft ? slide * soft : 0) - this.tripF) * Math.min(1, dt / 0.25);
      this.rollDynamics(dt, this.aLatF, right, n, inp.steer, this.tripF);

      vel.x += fwd.x * (vF - vF0) + right.x * (vR - vR0);
      vel.z += fwd.z * (vF - vF0) + right.z * (vR - vR0);
      this.forwardSpeed = vF;

      // Dirección: modelo de bicicleta con límite de aceleración lateral.
      const speed = Math.abs(vF);
      let target;
      if (D) {
        // Ángulo de ruedas real (giro de 10,8 m) que el piloto usa de a poco a alta velocidad,
        // con el subviraje propio de un tracción delantera (la trompa se abre).
        // ángulo de las ruedas = ángulo del volante / relación de la cremallera
        target = -(vF * Math.tan(this.steer * S.steerMaxAngle)) / (S.wheelbase + S.understeer * vF * vF);
        let lim = (mu * gH * n.y) / Math.max(speed, 1);
        const fs = this.frontDrive();
        if (fs > 0) {
          // Acelerando a fondo en curva, las ruedas delanteras gastan agarre en traccionar: se abre más.
          // (y un rebaje brusco que las hace patinar: la trompa se va derecho)
          const use = Math.max(clamp((this.aDrive * fs) / Math.max(0.5, mu * gH * S.frontFrac), 0, 1), (this.spin || 0) * Math.min(1, fs * 2));
          lim *= Math.sqrt(Math.max(0.3, 1 - use * use));
        }
        // Sin agarre atrás la cola se cruza; se corrige contravolanteando o con el acelerador.
        const over = this.rearOver || 0;
        target *= 1 + 0.7 * over;
        lim *= 1 + 0.9 * over;
        // Freno de mano: las traseras se traban y la cola sale; el giro ya no lo limita el agarre de adelante.
        // (4x4 con el central trabado: se traban las cuatro y sigue derecho)
        if (inp.handbrake) lim *= D.awd && this.centerLock ? 1 : 2.2;
        // central trabado en piso duro: cuesta doblar (las ruedas barren)
        if (D.awd && this.centerLock && this.surface === "asfalto") target /= 1 + 0.6 * Math.abs(this.steer);
        // bloqueos de los ejes puestos: las dos ruedas de cada eje giran igual y el auto quiere ir derecho
        if (D.axleLocks && this.axleLock) target /= 1 + (this.surface === "asfalto" ? 1.2 : 0.45) * Math.abs(this.steer);
        // ruedas de adelante flotando: el volante no hace nada
        target *= 1 - hydF; lim *= Math.max(0.08, 1 - hydF);
        target = clamp(target, -lim, lim) * (inp.handbrake ? 1.25 : 1);
      } else {
        const maxAngle = lerp(0.6, 0.13, clamp(speed / 40, 0, 1));
        target = -(vF / S.wheelbase) * Math.tan(this.steer * maxAngle);
        const lim = (inp.handbrake ? 34 : 19.5) / Math.max(speed, 1);
        target = clamp(target, -lim, lim) * (inp.handbrake ? 1.35 : 1);
      }
      // Tren delantero desalineado por un golpe de costado, o una rueda pinchada (frena más de un lado):
      // es como llevar el volante un poco torcido. Entra por la misma geometría de la dirección, así
      // que tira poco y se corrige con una mano (un golpe fuerte: ~0,5° de convergencia).
      const pull = (this.damage.left - this.damage.right) * 0.009 + (this.flat[1] + this.flat[3] - this.flat[0] - this.flat[2]) * 0.02;
      if (pull) target += (vF * Math.tan(pull) * Math.min(1, speed / 8)) / (S.wheelbase + (S.understeer ?? 0.006) * vF * vF);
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
      // (flotando, las cubiertas casi no frenan el giro: sigue con su inercia y con lo que tira el agua)
      // Muy cruzado (derrapando de costado, el trompo del freno de mano) la dirección ya no manda:
      // la carrocería sigue girando por su inercia y el roce de las cubiertas la frena de a poco.
      // (antes el giro se ataba a la velocidad hacia adelante, que de costado es cero: llegando a
      // 90° el auto se frenaba de golpe y quedaba clavado de costado)
      const beta = Math.atan2(Math.abs(vR), Math.abs(vF));
      const bt = clamp((beta - 0.35) / 0.55, 0, 1);
      const sideK = bt * bt * (3 - 2 * bt) * clamp((Math.hypot(vF, vR) - 1.5) / 3, 0, 1);
      const ex = (target - this.yawRate) * Math.min(1, dt * 8.5 * lf * (1 - 0.5 * (this.rearOver || 0)) * (1 - 0.85 * Math.max(hydF, hydR)));
      // de costado: el roce de las cubiertas lleva el giro hacia lo que pide la dirección a ritmo
      // parejo (frena el trompo en ~1/3 s en vez de cortarlo de golpe o dejarlo seguir de largo)
      const capSlide = (6 * mu * n.y * lf + 0.5) * (1 - 0.85 * Math.max(hydF, hydR)) * dt;
      let dYaw = ex + (clamp(target - this.yawRate, -capSlide, capSlide) - ex) * sideK;
      // tope: lo que puede frenar (o empujar) el giro el rozamiento de las cuatro ruedas; entra antes
      // (desde ~11° de cruce) para que tampoco se "acomode" de golpe al quedar yendo marcha atrás
      const capK = clamp((beta - 0.2) / 0.4, 0, 1) * clamp((Math.hypot(vF, vR) - 1.5) / 3, 0, 1);
      if (capK > 0) {
        const capYaw = (6 * mu * n.y * lf + 0.5 + 75 * (1 - capK) ** 3) * dt;
        dYaw = clamp(dYaw, -capYaw, capYaw);
      }
      this.yawRate += dYaw;
      this.yawRate += hydYaw * dt;
    } else if (!overturned) {
      // En el aire: un poco de control para "acomodar" el auto. El rolido sigue con su inercia.
      this.airTime += dt;
      this.roll += this.rollRate * dt;
      this.rollRate *= Math.exp(-1.6 * dt);
      this.longAccel *= 1 - Math.min(1, dt * 4);
      this.aLatF *= 1 - Math.min(1, dt * 4);
      this.yawRate += (-this.steer * S.airSteer - this.yawRate) * Math.min(1, dt * 2);
      if (D) { this.aDrive = 0; if (this.engineOn) this.updateRpmFree(dt, inp); }
    }
    this.yaw += this.yawRate * dt;
    this.wheelRot += (this.forwardSpeed / S.wheelR) * dt;

    // Vertical: peso contra lo que empujan los resortes.
    vel.y += (load * G - (this.contact ? G : G_AIR)) * dt;
    pos.addScaledVector(vel, dt);

    // Límites del mundo.
    const lim = T.limits;
    if (pos.x < lim.minX) { pos.x = lim.minX; vel.x = 0; } else if (pos.x > lim.maxX) { pos.x = lim.maxX; vel.x = 0; }
    if (pos.z < lim.minZ) { pos.z = lim.minZ; vel.z = 0; } else if (pos.z > lim.maxZ) { pos.z = lim.maxZ; vel.z = 0; }
    this.colliders?.resolve(this);
  }

  /**
   * Motor + caja automática de 4 + tracción delantera (fichas con `drive`). Devuelve la aceleración
   * longitudinal (m/s²) de motor y frenos; deja rpm, marcha y patinamiento para el sonido y el tablero.
   */
  driveAccel(dt, inp, vF, mu, lf) {
    const S = this.spec, D = S.drive, gH = S.gH;
    const wheelRpm = (Math.abs(vF) / S.wheelR) * 60 / TAU2;
    // Marcha: freno con el auto parado = reversa; acelerador = adelante.
    // Caja automática: freno con el auto parado = reversa; acelerador = adelante.
    // Manual: los cambios los pasa el piloto (shift); el freno sólo frena y el acelerador empuja
    // hacia donde vaya la marcha puesta (también en reversa). Punto muerto = 0.
    if (!this.manual) {
      if (inp.brake > 0 && vF < 0.5 && !inp.throttle && !inp.noReverse) this.gear = -1;
      else if (inp.throttle > 0 && vF > -0.5 && this.gear < 1) this.gear = 1;
    }
    if (this.shiftT > 0) this.shiftT -= dt;
    if (this.gear === 0 || !this.engineOn) { // punto muerto (o motor apagado): no empuja ni frena con el motor
      if (this.engineOn) this.updateRpmFree(dt, inp, 6);
      this.burn(D, this.engineOn ? this.rpm : 0, 0, inp.throttle > 0 ? 0.15 : 0);
      this.aDrive = 0; this.engBrake = 0; this.syncing = false;
      const bk = this.manual ? this.pedalBrake(inp) : inp.brake;
      const aN = bk > 0 && Math.abs(vF) > 0.3 ? bk * D.brakeMu * (mu / S.latMu) * gH * lf * this.brakeFade : 0;
      this.aBrake = aN;
      this.brakeP = S.mass * aN * Math.abs(vF);
      return -Math.sign(vF) * aN;
    }
    const conv = D.converter;
    if (this.gear >= 1 && conv) {
      // Automática con convertidor (Borg Warner 45 del Dodge 1500): pasa los cambios según la
      // velocidad y cuánto se pisa (pisando poco, temprano; a fondo, cerca del corte); a fondo
      // rebaja enseguida (kickdown) si la marcha de abajo no pasa el motor de vueltas. La palanca
      // en 3 o 2 no deja pasar de esa marcha (y rebaja, para frenar con el motor en las bajadas).
      const gr = D.gears, rpmAt = (g) => wheelRpm * gr[g - 1] * D.final * this.transfer;
      const ped = clamp(inp.throttle, 0, 1), top = Math.min(gr.length, this.autoMax ?? gr.length);
      const up = conv.upLight + (D.upshift - conv.upLight) * ped ** 1.6;
      const down = conv.downLight + (D.downshift - conv.downLight) * ped;
      if (this.shiftT <= 0) {
        if (this.gear > top && rpmAt(top) < D.redline - 200) { this.gear--; this.shiftT = D.shiftTime; }
        else if (this.gear < top && rpmAt(this.gear) > up && vF > 0) { this.gear++; this.shiftT = D.shiftTime; }
        else if (this.gear > 1 && (rpmAt(this.gear) < down || (ped > 0.9 && rpmAt(this.gear - 1) < conv.kickdown)) && rpmAt(this.gear - 1) < up - 300) { this.gear--; this.shiftT = D.shiftTime; }
      }
    } else if (this.gear >= 1 && !this.manual) {
      const gr = D.gears, rpmAt = (g) => wheelRpm * gr[g - 1] * D.final * this.transfer;
      if (this.shiftT <= 0) {
        if (this.gear < gr.length && rpmAt(this.gear) > D.upshift && vF > 0) { this.gear++; this.shiftT = D.shiftTime; this.syncing = true; }
        else if (this.gear > 1 && rpmAt(this.gear) < D.downshift && rpmAt(this.gear - 1) < D.upshift - 400) { this.gear--; this.shiftT = D.shiftTime * 0.7; this.syncing = true; }
      }
    }
    const ratio = (this.gear < 0 ? (D.reverseRatios?.[-this.gear - 1] ?? D.reverseRatio) : D.gears[this.gear - 1]) * D.final * this.transfer;
    const pedal = this.manual ? inp.throttle : this.gear < 0 ? (inp.noReverse ? 0 : inp.brake) : inp.throttle;
    // rpm: las ruedas mandan; arrancando, el embrague patina y deja subir el motor.
    let rpm = wheelRpm * ratio;
    const rpmWheels = rpm;
    // (en manual el embrague lo maneja solo: patina en cualquier marcha hasta que el motor tira)
    // Convertidor de par: el motor se despega de las ruedas en cualquier marcha; parado y a fondo
    // se queda en las vueltas de "stall" y multiplica el par hasta 2:1, bajando a 1:1 cuando la
    // turbina alcanza a la bomba. Siempre resbala un poco (por eso el automático gasta algo más).
    let convTR = 1;
    if (conv) {
      rpm = Math.max(rpm * (1 + 0.035 * pedal), D.idle + (conv.stall - D.idle) * pedal ** 0.8);
      const sr = clamp(rpmWheels / Math.max(1, rpm), 0, 1);
      convTR = sr >= conv.couple ? 1 : conv.ratio - (conv.ratio - 1) * (sr / conv.couple);
    } else if (this.gear === 1 || this.gear < 0 || this.manual) rpm = Math.max(rpm, D.idle + (D.launch - D.idle) * pedal);
    // embrague patinando: el motor va suelto de las ruedas y su inercia no las frena
    const slipping = rpm > rpmWheels + 150;
    rpm = Math.max(rpm, D.idle);
    // embragando: sin acelerar el motor cae; con un toque de acelerador sube (punta-taco)
    const shifting = this.shiftT > 0 && !conv; // (la automática cambia sin cortar: embragues en aceite)
    if (shifting) this.rpm = rpm = pedal > 0.05 ? Math.min(D.redline, this.rpm + 9000 * pedal * dt) : Math.max(D.idle, this.rpm - 2500 * dt);
    let a = 0, Tm = 0;
    this.spin = 0;
    // Al soltar el embrague después de un cambio, el motor tiene que ponerse en las vueltas nuevas: su
    // inercia la llevan (o la frenan) las ruedas motrices. Rebajando sin igualar vueltas eso retiene
    // al auto de golpe y, si pasa el agarre, las ruedas patinan hasta que el motor alcanza.
    let synced = false;
    if (conv) this.syncing = false; // el convertidor se traga la diferencia de vueltas
    if (this.syncing && this.shiftT <= 0 && this.gear >= 1) {
      const mis = rpm - this.rpm;
      // (subiendo de marcha el motor baja de vueltas solo y lo que sobra se va en calor en el embrague)
      if (mis < 150 || Math.abs(vF) < 2) this.syncing = false;
      else {
        const Ie = 0.5 * (D.inertia ?? 0.0025) * S.mass * S.wheelR * S.wheelR; // kg·m²: motor y volante (sin las ruedas, ~la mitad)
        const k = (D.eff * ratio) / (S.wheelR * S.mass); // de torque en el motor a aceleración del auto
        let dRpm = mis * Math.min(1, dt / 0.25); // el embrague agarra en ~1/4 s
        let aS = ((Ie * dRpm * TAU2) / 60 / dt) * k; // > 0: el auto retiene
        const lt = (this.longAccel / gH) * (S.cgH / S.wheelbase);
        const aMax = mu * gH * (D.awd ? this.driveCap(-lt) : clamp(D.fwd ? S.frontFrac + lt : 1 - S.frontFrac - lt, 0.15, 0.85)) * lf;
        if (Math.abs(aS) > aMax) {
          this.spin = clamp((Math.abs(aS) - aMax) / aMax, 0, 1); // patinan (o se traban un instante)
          aS = Math.sign(aS) * aMax;
          dRpm = ((aS / k) * dt * 60) / TAU2 / Ie;
        }
        this.rpm += dRpm;
        a -= Math.sign(vF) * aS;
        this.engBrake = Math.max(0, aS);
        synced = true;
      }
    }
    if (!synced) { if (!shifting) this.rpm += (rpm - this.rpm) * Math.min(1, dt * 15); this.engBrake = 0; }
    // Arrastre en D: con el motor en ralentí el convertidor igual empuja (el auto "camina" solo
    // si no se lo frena), cada vez menos hasta que las ruedas alcanzan las vueltas de ralentí.
    if (conv && this.gear !== 0 && !pedal && !this.pedalBrake(inp) && this.engineOn && !this.hold) {
      const sr = clamp(rpmWheels / D.idle, 0, 1);
      const ac = (conv.creep * (1 - sr) * convTR * ratio * D.eff) / (S.wheelR * S.mass);
      a += this.gear < 0 ? -ac : ac; this.aDrive = ac; // (en R también camina, para atrás)
    }
    if ((this.shiftT <= 0 || conv) && pedal > 0 && rpm < D.redline + 100) {
      const T = (Tm = torqueAt(D.torque, rpm) * pedal * convTR * (conv && this.shiftT > 0 ? 0.55 : 1) * (1 - 0.6 * this.damageTotal ** 1.3) * (this.misfire ?? 1) * (this.airPower ?? 1)); // en la altura entra menos aire al motor
      const rotF = 1.04 + (slipping ? 0 : (D.inertia ?? 0.0025) * ratio * ratio); // inercia del motor, la caja y las ruedas (patinando el embrague, sólo las ruedas)
      let ad = (T * ratio * D.eff) / (S.wheelR * S.mass * rotF);
      // Tracción delantera: acelerando se descarga la trompa y patina antes. Tracción trasera: al revés,
      // el peso se va atrás y las ruedas que empujan muerden más.
      const lt = (Math.max(0, this.longAccel) / gH) * (S.cgH / S.wheelbase);
      // en pendiente las ruedas apoyan con g·cos y empujan a lo largo del suelo (el auto se mueve en el plano): n.y²
      const aMax = mu * gH * this.driveCap(lt) * lf * this.normal.y ** 2;
      if (ad > aMax) { this.spin = clamp((ad - aMax) / aMax, 0, 1); ad = aMax * 0.92; }
      a += this.gear < 0 ? -ad : ad;
      this.aDrive = ad;
    } else if (!(conv && this.gear !== 0 && !pedal)) this.aDrive = 0;
    if (this.gear < 0 && vF < -S.maxReverse * -this.gear) a = Math.max(a, 0);
    // Freno motor al soltar el acelerador (en marcha y andando)
    // Lo que quema: ralentí ~0,9 l/h más ~0,4 l por kWh entregado (300 g/kWh, carburador de época).
    // A 100 km/h da ~7,5 l/100 km. Sirve para saber cuánto calor le llega al agua.
    this.burn(D, this.rpm, (Tm * this.rpm * Math.PI) / 30 / 1000, pedal);
    // El motor sin acelerar frena con su rozamiento y el bombeo contra la mariposa cerrada (ver
    // motoringTorque: ~42 Nm a 4600 rpm en el 1,4 del 12, ~95 Nm a 3500 en el 3,8 de la C-10),
    // multiplicado por la relación de la marcha: rebajando retiene mucho más.
    if (!pedal && this.gear !== 0 && Math.abs(vF) > 1 && this.shiftT <= 0) {
      const Tb = motoringTorque(D, this.rpm);
      // (con convertidor retiene bastante menos: la turbina arrastra a la bomba resbalando)
      const aE = ((Tb * ratio * D.eff) / (S.wheelR * S.mass * (1.04 + (D.inertia ?? 0.0025) * ratio * ratio))) * lf * (conv ? conv.engBrake : 1);
      a -= Math.sign(vF) * aE;
      this.engBrake += aE;
    }
    // Frenos (discos adelante, tambores atrás, sin ABS): todo el agarre del suelo
    // Recalentados (más de ~300 °C) las pastillas pierden rozamiento: frenan cada vez menos.
    const brakeIn = this.manual ? this.pedalBrake(inp) : this.gear < 0 ? Math.max(inp.throttle, inp.noReverse ? inp.brake : 0) : inp.brake;
    this.brakeP = 0; this.aBrake = 0;
    if (brakeIn > 0 && Math.abs(vF) > 0.3) {
      const aB = (this.aBrake = brakeIn * D.brakeMu * (mu / S.latMu) * gH * lf * this.brakeFade);
      a -= Math.sign(vF) * aB;
      this.brakeP = S.mass * aB * Math.abs(vF); // lo que se vuelve calor en los frenos
    }
    return a;
  }

  /** En el aire: el motor se dispara si acelerás (las ruedas giran libres). */
  updateRpmFree(dt, inp, k = 3) {
    const D = this.spec.drive;
    const want = inp.throttle > 0 ? D.redline : Math.max(D.idle, this.rpm * 0.9);
    this.rpm += (want - this.rpm) * Math.min(1, dt * k);
    this.spin = 0;
  }

  /**
   * Lo que quema el motor y el calor que le llega al agua (kW), con el rozamiento interno de verdad:
   * presión media de fricción de un motor naftero ≈ 0,97 + 0,15·N + 0,05·N² bar (N en miles de rpm,
   * Heywood), más el bombeo con la mariposa cerrada (~0,6 bar). Esa potencia perdida crece con el
   * cuadrado de las vueltas: ir mucho rato cerca del corte en una marcha corta calienta mucho más que
   * llevar la misma velocidad en una marcha larga. Rendimiento indicado ~37 % (carburador de época;
   * con eso el R12 gasta ~10 l/100 km a 100 sostenidos);
   * ~30 % de la energía de la nafta va al agua. Sin acelerar y con la marcha puesta, las ruedas mueven
   * el motor: quema lo del ralentí, pero el rozamiento igual calienta.
   */
  burn(D, rpm, pBrake, pedal) {
    if (!rpm) { this.fuelFlow = 0; this.heatKW = 0; return; }
    const displ = D.displ ?? 1.5;
    const pf = (r, open) => { const N = r / 1000; return ((0.97 + 0.15 * N + 0.05 * N * N + 0.6 * (1 - open) ** 1.5) * displ * r) / 1200; }; // kW
    const pIdle = pf(D.idle, 0);
    let fuelKW, heat;
    if (pedal > 0.05 || pBrake > 0.5) {
      fuelKW = (Math.max(0, pBrake) + pf(rpm, pedal)) / 0.37;
      heat = 0.3 * fuelKW;
    } else {
      fuelKW = pIdle / 0.37 * Math.min(1.6, (rpm / D.idle) ** 0.3);
      heat = 0.3 * fuelKW + 0.45 * Math.max(0, pf(rpm, 0) - pIdle);
    }
    this.fuelFlow = (fuelKW * 3600) / 32000; // l/h
    this.heatKW = heat;
  }

  /** Freno de pedal: en manual sólo el pedal (espacio); en la automática de palanca también S/↓
   * (frena siempre, nunca pone la marcha atrás). */
  pedalBrake(inp) {
    if (!this.manual) return inp.brake;
    return this.spec.drive?.converter ? Math.max(inp.pedal ?? 0, inp.brake ?? 0) : inp.pedal ?? inp.brake;
  }

  /** Automática en D (o 3, 2) o R, motor en marcha y sin pedales: el convertidor la hace caminar. */
  creeping() {
    // (sim.hold: en la largada, antes de la señal, el piloto lo tiene frenado)
    return !!(this.spec.drive?.converter && this.engineOn && (this.manual ? this.gear !== 0 : this.gear >= 1) && !this.hold);
  }

  /**
   * Caja manual: pasa un cambio (+1 sube, −1 baja). Orden R · N · 1 · 2 · 3 · 4. No entra la reversa
   * andando para adelante (ni la primera yendo para atrás), ni un cambio abajo que pase el motor de
   * vueltas: la caja "rasca" y queda donde estaba. Devuelve false si no entró.
   */
  shift(dir) {
    const D = this.spec.drive;
    if (D?.converter) { // automática: palanca R · N · D · 3 · 2 (E la empuja hacia R, Q la trae hacia 2)
      const n = D.gears.length;
      const pos = this.gear === -1 ? 0 : this.gear === 0 ? 1 : 2 + n - (this.autoMax ?? n);
      const np = clamp(pos - dir, 0, 2 + n - 2);
      if (np === pos) return false;
      const vF = this.forwardSpeed;
      if (np === 0 && vF > 1) return false; // la R, sólo parado
      if (np >= 2 && pos < 2 && vF < -1) return false; // a D yendo para atrás, no
      if (np === 0) this.gear = -1;
      else if (np === 1) this.gear = 0;
      else { this.autoMax = n - (np - 2); if (this.gear < 1) this.gear = 1; }
      this.shiftT = np <= 1 && pos <= 1 ? 0 : D.shiftTime * 0.5; // (engrana con un tirón chico)
      return true;
    }
    if (!D || !this.manual) return false;
    const g = clamp(this.gear + dir, -(D.reverseRatios?.length ?? 1), D.gears.length);
    if (g === this.gear) return false;
    const vF = this.forwardSpeed;
    if (g < 0 && vF > 1) return false;
    if (g >= 1 && vF < -1) return false;
    if (g >= 1) {
      const rpm = (Math.max(0, vF) / this.spec.wheelR) * 60 / TAU2 * D.gears[g - 1] * D.final * this.transfer;
      if (rpm > D.redline + 600) return false;
    }
    this.gear = g;
    this.shiftT = g === 0 ? 0 : D.shiftTime * 0.6;
    this.syncing = g >= 1;
    return true;
  }

  /** Estado compacto para enviar por red. */
  serialize() {
    return { p: this.pos.toArray(), v: this.vel.toArray(), y: this.yaw, s: this.steer };
  }
}
