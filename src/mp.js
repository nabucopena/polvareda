import { Vector3 } from 'three';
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
const SEND_HZ = 20;

const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14) || 'Piloto';
const r2 = (v) => Math.round(v * 100) / 100;
const ok3 = (a) => Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x) && Math.abs(x) < 5000);
const num = (x) => (Number.isFinite(x) ? x : 0);

/**
 * Auto de otro jugador. Se mueve por "dead reckoning": a partir del último estado recibido
 * se predice dónde está ahora (posición + velocidad × antigüedad) y se corrige suavemente.
 * Expone los mismos campos que CarSim para que CarView y los choques lo traten igual.
 */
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
    this.contact = this.pos.y - g < 0.4;
    this.forwardSpeed = this.vel.x * Math.sin(this.yaw) + this.vel.z * Math.cos(this.yaw);
    this.wheelRot += (this.forwardSpeed / 0.55) * dt;
  }
}

/**
 * Sesión de juego en red. El anfitrión mantiene la lista oficial de jugadores y reenvía
 * los estados; cada jugador simula su propio auto (sin esperar al servidor = sin lag al manejar).
 *
 * Mensajes:  hello · welcome · lobby · start · s (estado) · fin · left · full
 */
export class Session {
  constructor({ isHost, name, color, track = 'desierto' }) {
    this.track = track;
    this.isHost = isHost;
    this.myName = cleanName(name);
    this.myColor = COLORS.includes(color) ? color : COLORS[0];
    this.selfId = isHost ? 'host' : null;
    this.players = new Map(); // id -> { id, name, color, state, progress, finishTime }
    this.phase = 'lobby'; // lobby | racing
    this.sendTimer = 0;
    // Callbacks hacia el juego:
    this.onLobby = this.onStart = this.onPlayerState = this.onPlayerLeft = this.onFinish = this.onClosed = this.onTrack = null;
  }

  // ---------- Anfitrión ----------
  async host() {
    const h = (this.net = makeHost());
    h.onLost = (why) => this.onClosed?.(`Se cerró la sala: ${why}.`);
    const code = await h.open();
    this.code = code;
    this.players.set('host', { id: 'host', name: this.myName, color: this.myColor, progress: 0, finishTime: null });
    h.onData = (id, m) => this.hostReceive(id, m);
    h.onLeave = (id) => {
      if (!this.players.has(id)) return;
      this.players.delete(id);
      h.broadcast({ t: 'left', id });
      this.onPlayerLeft?.(id);
      this.broadcastLobby();
    };
    return code;
  }

  hostReceive(id, m) {
    if (!m || typeof m !== 'object') return;
    const h = this.net;
    if (m.t === 'hello') {
      if (this.players.size >= MAX_PLAYERS) { h.send(id, { t: 'full' }); setTimeout(() => h.kick(id), 300); return; }
      const used = new Set([...this.players.values()].map((p) => p.color));
      let color = COLORS.includes(m.color) && !used.has(m.color) ? m.color : COLORS.find((c) => !used.has(c));
      this.players.set(id, { id, name: cleanName(m.name), color, progress: 0, finishTime: null, waiting: this.phase === 'racing' });
      h.send(id, { t: 'welcome', id, phase: this.phase });
      this.broadcastLobby();
      return;
    }
    const p = this.players.get(id);
    if (!p) return;
    if (m.t === 's' && ok3(m.p) && ok3(m.v)) {
      const out = { t: 's', id, p: m.p, v: m.v, y: num(m.y), st: num(m.st), pr: num(m.pr) };
      p.progress = out.pr;
      this.onPlayerState?.(id, out);
      h.broadcast(out, id);
    } else if (m.t === 'fin' && Number.isFinite(m.time) && m.time > 0) {
      p.finishTime = m.time;
      h.broadcast({ t: 'fin', id, time: m.time });
      this.onFinish?.(id, m.time);
    }
  }

  broadcastLobby() {
    const players = [...this.players.values()].map(({ id, name, color, waiting }) => ({ id, name, color, waiting: !!waiting }));
    this.net.broadcast({ t: 'lobby', players, phase: this.phase, track: this.track });
    this.onLobby?.();
  }

  /** Sólo el anfitrión: largar (o relargar) la carrera para todos. */
  startRace() {
    this.phase = 'racing';
    const order = [...this.players.keys()];
    for (const p of this.players.values()) { p.finishTime = null; p.progress = 0; p.waiting = false; }
    this.net.broadcast({ t: 'start', order, track: this.track });
    this.broadcastLobby();
    this.onStart?.(order, this.track);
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
    c.send({ t: 'hello', name: this.myName, color: this.myColor });
    await ready;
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

  clientReceive(m) {
    if (m.t === 'lobby') {
      const keep = new Map();
      for (const pl of m.players) {
        const old = this.players.get(pl.id);
        keep.set(pl.id, { ...(old || { progress: 0, finishTime: null }), id: pl.id, name: cleanName(pl.name), color: COLORS.includes(pl.color) ? pl.color : COLORS[0], waiting: pl.waiting });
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
      this.onStart?.(m.order, this.track);
    } else if (m.t === 's' && m.id !== this.selfId && ok3(m.p) && ok3(m.v)) {
      const p = this.players.get(m.id);
      if (p) { p.progress = m.pr; this.onPlayerState?.(m.id, m); }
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
    this.sendTimer += dt;
    if (this.sendTimer < 1 / SEND_HZ) return;
    this.sendTimer = 0;
    const msg = {
      t: 's',
      p: [r2(sim.pos.x), r2(sim.pos.y), r2(sim.pos.z)],
      v: [r2(sim.vel.x), r2(sim.vel.y), r2(sim.vel.z)],
      y: r2(sim.yaw), st: r2(sim.steer), pr: r2(progress),
    };
    if (this.isHost) this.net.broadcast({ ...msg, id: 'host' });
    else this.net.send(msg);
  }

  finish(time) {
    const me = this.players.get(this.selfId);
    if (me) me.finishTime = time;
    if (this.isHost) this.net.broadcast({ t: 'fin', id: 'host', time });
    else this.net.send({ t: 'fin', time });
  }

  /** Jugadores ordenados por posición en carrera. */
  standings() {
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
    this.net?.close();
  }
}
