import { Vector3 } from 'three';
import { VEHICLES } from './vehicles.js';
import { Host, Client, LocalHost, LocalClient, WsHost, WsClient } from './net.js';

// ?local=1 -> transporte de prueba entre pestañas (sin red).
export const LOCAL_TEST = new URLSearchParams(location.search).has('local');

/**
 * Cómo se conectan los jugadores. Lo decide main.js al arrancar:
 *  { kind: 'relay', url }  servidor propio (server.js) en red local u online -> lo más confiable
 *  { kind: 'p2p' }         conexión directa entre navegadores (PeerJS), p. ej. en GitHub Pages
 */
export const transport = { kind: 'p2p', url: null };
const makeHost = () => (LOCAL_TEST ? new LocalHost() : transport.kind === 'relay' ? new WsHost(transport.url) : new Host());
const makeClient = () => (LOCAL_TEST ? new LocalClient() : transport.kind === 'relay' ? new WsClient(transport.url) : new Client());

export const COLORS = ['#e8622c', '#2c7be8', '#2fb35a', '#e8c12c', '#b04ae0', '#e83a5a', '#1fc2c2', '#f2f2f2'];
export const MAX_PLAYERS = 8;
const SEND_HZ = 25;

const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'Piloto';
const r2 = (v) => Math.round(v * 100) / 100;
// coordenadas razonables (la Cuesta mide ~9 km de punta a punta: antes el tope de 5 km cortaba la señal)
const ok3 = (a) => Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x) && Math.abs(x) < 50000);
const num = (x) => (Number.isFinite(x) ? x : 0);

/**
 * Auto de otro jugador. Se mueve por "dead reckoning": a partir del último estado recibido
 * se predice dónde está ahora (posición + velocidad × antigüedad) y se corrige suavemente.
 * Expone los mismos campos que CarSim para que CarView y los choques lo traten igual.
 */
/** Evento de animal recibido, validado (índice, tipo, hora y empujón razonables). */
function okAnimal(m) {
  if (!Number.isInteger(m.a) || m.a < 0 || m.a > 2000 || !Number.isFinite(m.te) || m.te < 0 || m.te > 1e5) return null;
  if (m.e !== 'hurry' && m.e !== 'hit') return null;
  const f = (v, lim) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
  return { a: m.a, e: m.e, te: m.te, kx: f(m.kx, 1), kz: f(m.kz, 1), v: f(m.v, 10) };
}

export class RemoteCar {
  constructor(terrain) {
    this.terrain = terrain;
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
    this.last = null;
    this._p = new Vector3();
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }

  place(x, z, yaw) {
    this.pos.set(x, this.terrain.heightAt(x, z), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.last = null;
  }

  setState(m, now) {
    const prev = this.last;
    const s = { p: m.p, v: m.v, yaw: m.y, steer: m.st, t: now };
    if (prev) {
      const dt = Math.max(0.02, (now - prev.t) / 1000);
      let dy = s.yaw - prev.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yawRate = dy / dt;
      if (prev.v[1] < -9 && s.v[1] > -2) this.landImpact = -prev.v[1];
    } else {
      this.pos.fromArray(s.p);
      this.yaw = s.yaw;
    }
    this.last = s;
    if (Array.isArray(m.ro) && m.ro.length === 3) {
      const [r, st, tm] = m.ro;
      this.rollTarget = Number.isFinite(r) ? r : 0;
      this.overState = ['ok', 'tumble', 'over', 'push'][st] || 'ok';
      this.overTimer = Number.isFinite(tm) ? tm : 0;
    } else { this.rollTarget = 0; this.overState = 'ok'; }
    if (Number.isFinite(m.li)) {
      const li = m.li | 0;
      this.lamps = { lights: Math.min(2, li & 3), high: !!(li & 4), brake: !!(li & 8), reverse: !!(li & 16), sigL: !!(li & 32), sigR: !!(li & 64), horn: !!(li & 128), wipers: Math.min(2, (li >> 8) & 3) };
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

  update(dt, now) {
    const L = this.last;
    if (!L) return;
    const age = Math.min((now - L.t) / 1000, 0.3);
    const p = this._p.set(L.p[0] + L.v[0] * age, L.p[1] + L.v[1] * age, L.p[2] + L.v[2] * age);
    if (p.distanceToSquared(this.pos) > 64) this.pos.copy(p);
    else this.pos.lerp(p, Math.min(1, dt * 12));
    const g = this.terrain.heightAt(this.pos.x, this.pos.z);
    if (this.pos.y < g) this.pos.y = g;
    this.vel.fromArray(L.v);
    let dy = L.yaw + this.yawRate * age - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 12);
    this.steer = L.steer;
    this.roll += ((this.rollTarget || 0) - this.roll) * Math.min(1, dt * 12);
    if (this.overState === 'push') this.overTimer = Math.max(0, this.overTimer - dt);
    this.contact = this.pos.y - g < 0.4;
    this.forwardSpeed = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
    this.wheelRot += (this.forwardSpeed / 0.55) * dt;
  }
}

/**
 * Sesión de juego en red. El anfitrión mantiene la lista oficial de jugadores y reenvía
 * los estados; cada jugador simula su propio auto (sin esperar al servidor = sin lag al manejar).
 *
 * Mensajes:  hello · welcome · lobby · car (cambio de vehículo) · start · s (estado) · fin · left · full
 */
const okCar = (c) => (VEHICLES.some((v) => v.id === c) ? c : 'truck');

export class Session {
  constructor({ isHost, name, color, car = 'truck', track = 'desierto', damage = true, night = false }) {
    this.myCar = okCar(car);
    this.track = track;
    this.damage = damage; // opción "daño por golpes" (la decide el anfitrión)
    this.night = night; // de noche (lo decide el anfitrión)
    this.visible = true; // la sala aparece en la lista de salas abiertas del servidor
    this.isHost = isHost;
    this.myName = cleanName(name);
    this.myColor = COLORS.includes(color) ? color : COLORS[0];
    this.selfId = isHost ? 'host' : null;
    this.players = new Map(); // id -> { id, name, color, state, progress, finishTime }
    this.phase = 'lobby'; // lobby | racing
    this.sendTimer = 0;
    // Reloj común: cada invitado estima la diferencia entre su reloj y el del anfitrión.
    this.offset = 0; // ms a sumar al reloj local para obtener el del anfitrión
    this.clockSamples = [];
    this.hostOrder = null; // orden oficial que manda el anfitrión (los invitados lo muestran tal cual)
    this.orderTimer = 0;
    // Callbacks hacia el juego:
    this.onLobby = this.onStart = this.onPlayerState = this.onPlayerLeft = this.onFinish = this.onClosed = this.onTrack = null;
  }

  // ---------- Anfitrión ----------
  async host() {
    const h = (this.net = makeHost());
    h.onLost = (why) => this.onClosed?.(`Se cerró la sala: ${why}.`);
    const code = await h.open();
    this.code = code;
    this.players.set('host', { id: 'host', name: this.myName, color: this.myColor, car: this.myCar, progress: 0, finishTime: null });
    h.onData = (id, m) => this.hostReceive(id, m);
    h.onLeave = (id) => {
      if (!this.players.has(id)) return;
      this.players.delete(id);
      h.broadcast({ t: 'left', id });
      this.onPlayerLeft?.(id);
      this.broadcastLobby();
    };
    this.broadcastLobby(); // avisa al servidor que la sala existe (lista de salas abiertas)
    return code;
  }

  hostReceive(id, m) {
    if (!m || typeof m !== 'object') return;
    const h = this.net;
    if (m.t === 'hello') {
      if (this.players.size >= MAX_PLAYERS) { h.send(id, { t: 'full' }); setTimeout(() => h.kick(id), 300); return; }
      const used = new Set([...this.players.values()].map((p) => p.color));
      let color = COLORS.includes(m.color) && !used.has(m.color) ? m.color : COLORS.find((c) => !used.has(c));
      this.players.set(id, { id, name: cleanName(m.name), color, car: okCar(m.car), progress: 0, finishTime: null, waiting: this.phase === 'racing' });
      h.send(id, { t: 'welcome', id, phase: this.phase });
      this.broadcastLobby();
      return;
    }
    const p = this.players.get(id);
    if (!p) return;
    if (m.t === 'ping' && Number.isFinite(m.c)) { h.send(id, { t: 'pong', c: m.c, h: performance.now() }); return; }
    if (m.t === 'car') { p.car = okCar(m.car); this.broadcastLobby(); return; }
    if (m.t === 's' && ok3(m.p) && ok3(m.v)) {
      const out = { t: 's', id, p: m.p, v: m.v, y: num(m.y), st: num(m.st), pr: num(m.pr), dm: Array.isArray(m.dm) ? m.dm.slice(0, 5).map(num) : undefined, ro: Array.isArray(m.ro) ? m.ro.slice(0, 3).map(num) : undefined, li: num(m.li), sv: Array.isArray(m.sv) ? m.sv.slice(0, 3).map(num) : undefined, hx: Array.isArray(m.hx) ? m.hx.slice(0, 2).map(num) : undefined };
      p.progress = out.pr;
      this.onPlayerState?.(id, out);
      h.broadcast(out, id);
    } else if (m.t === 'an') {
      const ev = okAnimal(m);
      if (ev) { this.onAnimal?.(ev); h.broadcast({ t: 'an', ...ev }, id); }
    } else if (m.t === 'fin' && Number.isFinite(m.time) && m.time > 0) {
      p.finishTime = m.time;
      h.broadcast({ t: 'fin', id, time: m.time });
      this.onFinish?.(id, m.time);
    }
  }

  /** Cambiar de vehículo (en la sala de espera). */
  setCar(car) {
    this.myCar = okCar(car);
    if (this.isHost) { this.players.get('host').car = this.myCar; this.broadcastLobby(); }
    else this.net?.send({ t: 'car', car: this.myCar });
  }

  broadcastLobby() {
    const players = [...this.players.values()].map(({ id, name, color, car, waiting }) => ({ id, name, color, car, waiting: !!waiting }));
    this.net.broadcast({ t: 'lobby', players, phase: this.phase, track: this.track });
    this.net.sendInfo?.({ name: this.myName, track: this.track, phase: this.phase, visible: this.visible });
    this.onLobby?.();
  }

  /** Sólo el anfitrión: largar (o relargar) la carrera para todos. */
  startRace() {
    this.phase = 'racing';
    const order = [...this.players.keys()];
    for (const p of this.players.values()) { p.finishTime = null; p.progress = 0; p.waiting = false; }
    // Largada a una hora fija del reloj del anfitrión: todos largan en el mismo instante,
    // aunque el aviso les llegue con distinto retraso o estén terminando de cargar la pista.
    const at = performance.now() + 4500;
    this.hostOrder = null;
    // semilla común de la carrera (clima, animales): la misma para todos
    this.raceSeed = Math.floor(Math.random() * 4294967296);
    this.net.broadcast({ t: 'start', order, track: this.track, at, damage: this.damage, night: this.night, seed: this.raceSeed });
    this.broadcastLobby();
    this.onStart?.(order, this.track, at, this.damage, this.night);
  }

  /** Sólo el anfitrión: cambiar de pista (los invitados la cargan solos). */
  setTrack(id) {
    this.track = id;
    this.phase = 'lobby';
    this.broadcastLobby();
  }

  // ---------- Invitado ----------
  async join(code) {
    const c = (this.net = makeClient());
    this.code = code.toUpperCase();
    c.onClose = (why) => this.reconnect(why);
    let welcomed;
    const ready = new Promise((res, rej) => { welcomed = { res, rej }; });
    c.onData = (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'welcome') { this.selfId = m.id; this.phase = m.phase; welcomed.res(); }
      else if (m.t === 'full') welcomed.rej(new Error('La sala está llena (máximo 8).'));
      else this.clientReceive(m);
    };
    await c.join(code);
    c.send({ t: 'hello', name: this.myName, color: this.myColor, car: this.myCar });
    await ready;
    this.startClockSync();
  }

  /** El invitado perdió la conexión: reintenta una vez antes de volver al menú. */
  async reconnect(why) {
    if (this.closed) return;
    if (this.retrying) { this.onClosed?.(`Se cortó la conexión con el anfitrión (${why}).`); return; }
    this.retrying = true;
    this.onReconnecting?.();
    try { this.net.close(); } catch { /* nada */ }
    try {
      await this.join(this.code);
      this.retrying = false;
      this.onReconnected?.();
    } catch (e) {
      this.onClosed?.(`Se cortó la conexión con el anfitrión (${why}). Al reintentar: ${e.message}`);
    }
  }

  /** Mide el reloj del anfitrión varias veces y se queda con la medición de menor demora. */
  startClockSync() {
    const ping = () => this.net.send({ t: 'ping', c: performance.now() });
    for (let k = 0; k < 6; k++) setTimeout(ping, k * 150);
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(ping, 2000);
  }

  clientReceive(m) {
    if (m.t === 'pong' && Number.isFinite(m.c) && Number.isFinite(m.h)) {
      const now = performance.now(), rtt = now - m.c;
      if (rtt >= 0 && rtt < 3000) {
        this.clockSamples.push({ rtt, off: m.h + rtt / 2 - now });
        if (this.clockSamples.length > 12) this.clockSamples.shift();
        this.offset = this.clockSamples.reduce((a, b) => (b.rtt < a.rtt ? b : a)).off;
        this.rtt = Math.min(...this.clockSamples.map((x) => x.rtt));
      }
      return;
    }
    if (m.t === 'order' && Array.isArray(m.ids)) {
      this.hostOrder = m.ids.filter((x) => typeof x === 'string');
      if (m.fin && typeof m.fin === 'object') {
        for (const [id, t] of Object.entries(m.fin)) { const p = this.players.get(id); if (p && Number.isFinite(t)) p.finishTime = t; }
      }
      return;
    }
    if (m.t === 'lobby') {
      const keep = new Map();
      for (const pl of m.players) {
        const old = this.players.get(pl.id);
        keep.set(pl.id, { ...(old || { progress: 0, finishTime: null }), id: pl.id, name: cleanName(pl.name), color: COLORS.includes(pl.color) ? pl.color : COLORS[0], car: okCar(pl.car), waiting: pl.waiting });
      }
      for (const id of this.players.keys()) if (!keep.has(id)) this.onPlayerLeft?.(id);
      this.players = keep;
      this.phase = m.phase;
      if (typeof m.track === 'string' && m.track !== this.track) { this.track = m.track; this.onTrack?.(m.track); }
      this.onLobby?.();
    } else if (m.t === 'start' && Array.isArray(m.order)) {
      this.phase = 'racing';
      for (const p of this.players.values()) { p.finishTime = null; p.progress = 0; p.waiting = false; }
      if (typeof m.track === 'string') this.track = m.track;
      this.raceSeed = Number.isFinite(m.seed) ? m.seed >>> 0 : Math.floor((m.at || 0) / 1000);
      this.hostOrder = null;
      const at = Number.isFinite(m.at) ? m.at - this.offset : performance.now() + 4000; // a mi reloj
      this.onStart?.(m.order, this.track, at, m.damage !== false, m.night === true);
    } else if (m.t === 's' && m.id !== this.selfId && ok3(m.p) && ok3(m.v)) {
      const p = this.players.get(m.id);
      if (p) { p.progress = m.pr; this.onPlayerState?.(m.id, m); }
    } else if (m.t === 'an') {
      const ev = okAnimal(m);
      if (ev) this.onAnimal?.(ev);
    } else if (m.t === 'fin') {
      const p = this.players.get(m.id);
      if (p) { p.finishTime = m.time; this.onFinish?.(m.id, m.time); }
    } else if (m.t === 'left') {
      this.players.delete(m.id);
      this.onPlayerLeft?.(m.id);
      this.onLobby?.();
    }
  }

  // ---------- Ambos ----------
  /** Llamar cada cuadro: envía el estado del auto propio ~20 veces por segundo. */
  tick(dt, sim, progress) {
    const me = this.players.get(this.selfId);
    if (me) me.progress = progress;
    // El anfitrión es el árbitro: cada 1/4 s manda el orden oficial y los tiempos de llegada.
    if (this.isHost && this.phase === 'racing' && (this.orderTimer -= dt) <= 0) {
      this.orderTimer = 0.25;
      const st = this.computeStandings();
      const fin = {};
      for (const p of st) if (p.finishTime != null) fin[p.id] = p.finishTime;
      this.net.broadcast({ t: 'order', ids: st.map((p) => p.id), fin });
    }
    this.sendTimer += dt;
    if (this.sendTimer < 1 / SEND_HZ) return;
    this.sendTimer = 0;
    const msg = {
      t: 's',
      p: [r2(sim.pos.x), r2(sim.pos.y), r2(sim.pos.z)],
      v: [r2(sim.vel.x), r2(sim.vel.y), r2(sim.vel.z)],
      y: r2(sim.yaw), st: r2(sim.steer), pr: r2(progress),
      dm: [sim.damage.front, sim.damage.rear, sim.damage.left, sim.damage.right, sim.damage.susp].map(r2),
      ro: [r2(sim.roll), ['ok', 'tumble', 'over', 'push'].indexOf(sim.overState), r2(sim.overTimer)],
      // luces: 0 apagadas · 1 posición · 2 bajas, + 4 altas, + 8 freno, + 16 retroceso, + 32/64 guiños,
      // + 128 bocina, + 256 × limpiaparabrisas (0–2), + 1024 × ruedas pinchadas (un bit por rueda)
      li: (sim.lights || 0) + (sim.highBeam ? 4 : 0) + (sim.braking ? 8 : 0) + (sim.reversing ? 16 : 0) + (sim.sigBits || 0) * 32
        + (sim.hornOn ? 128 : 0) + (sim.wiperMode || 0) * 256 + (sim.flat || []).reduce((b, f, k) => b + (f > 0.3 ? 1024 << k : 0), 0),
      sv: sim.service ? sim.service.map((v) => Math.round(v * 100) / 100) : undefined, // cambiando la rueda o echando agua
      hx: sim.heat && (sim.heat[0] > 0 || sim.heat[1] > 0) ? sim.heat.map(r2) : undefined, // vapor del radiador y humo de frenos
    };
    if (this.isHost) this.net.broadcast({ ...msg, id: 'host' });
    else this.net.send(msg);
  }

  /** Algo le pasó a un animal (bocina cerca o choque): que lo vean igual todos. */
  sendAnimal(ev) {
    const m = { t: 'an', a: ev.a, e: ev.e, te: ev.te, kx: ev.kx, kz: ev.kz, v: ev.v };
    if (this.isHost) this.net.broadcast(m);
    else this.net.send(m);
  }

  finish(time) {
    const me = this.players.get(this.selfId);
    if (me) me.finishTime = time;
    if (this.isHost) this.net.broadcast({ t: 'fin', id: 'host', time });
    else this.net.send({ t: 'fin', time });
  }

  /** Jugadores ordenados por posición. Los invitados muestran el orden oficial del anfitrión. */
  standings() {
    if (!this.isHost && this.hostOrder) {
      const out = this.hostOrder.map((id) => this.players.get(id)).filter((p) => p && !p.waiting);
      for (const p of this.players.values()) if (!p.waiting && !out.includes(p)) out.push(p);
      return out;
    }
    return this.computeStandings();
  }

  computeStandings() {
    return [...this.players.values()].filter((p) => !p.waiting).sort((a, b) => {
      if (a.finishTime != null || b.finishTime != null) {
        if (a.finishTime == null) return 1;
        if (b.finishTime == null) return -1;
        return a.finishTime - b.finishTime;
      }
      return b.progress - a.progress;
    });
  }

  close() {
    this.closed = true;
    clearInterval(this.pingTimer);
    this.net?.close();
  }
}
