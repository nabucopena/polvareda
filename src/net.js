import Peer from 'peerjs';
import { TURN_CREDENTIALS_URL, STUN_SERVERS } from './netconfig.js';

// Conexión directa entre navegadores (WebRTC) sin servidor propio.
// El servidor público y gratuito de PeerJS sólo se usa para que los navegadores se "encuentren"
// (intercambian una dirección); después los datos de la carrera viajan directo entre jugadores.
// Topología estrella: el que crea la sala es el anfitrión y reenvía los mensajes a los demás.

const PREFIX = 'polvareda-v1-';
let iceCache = null;
/** STUN + (si está configurado) TURN de Metered. Si el TURN no responde, se sigue sólo con STUN. */
async function peerOptions() {
  if (!iceCache) {
    let turn = [];
    if (TURN_CREDENTIALS_URL) {
      try {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 4000);
        const r = await fetch(TURN_CREDENTIALS_URL, { signal: ctl.signal });
        clearTimeout(t);
        if (r.ok) turn = (await r.json()).filter((s) => s && s.urls);
      } catch { /* sin TURN */ }
    }
    iceCache = [...STUN_SERVERS, ...turn];
  }
  return { debug: 0, config: { iceServers: iceCache } };
}

/** Servidores STUN/TURN para las conexiones directas de la malla (src/mesh.js). */
export async function iceServers() {
  return (await peerOptions()).config.iceServers;
}

export function randomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 5; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

export class Host {
  constructor() {
    this.conns = new Map();
    this.onJoin = this.onData = this.onLeave = this.onError = null;
  }

  /** `fixed`: tomar ese código (el que hereda la sala cuando se va el anfitrión). */
  async open(fixed = null) {
    const opts = await peerOptions();
    return new Promise((resolve, reject) => {
      const attempt = (n) => {
        const code = fixed || randomCode();
        const peer = new Peer(PREFIX + code, opts);
        let opened = false;
        peer.on('open', () => {
          opened = true;
          this.peer = peer;
          this.code = code;
          resolve(code);
        });
        peer.on('error', (e) => {
          if (!opened && e.type === 'unavailable-id' && n < 5 && !fixed) { peer.destroy(); attempt(n + 1); }
          else if (!opened) { peer.destroy(); reject(e); }
          else console.warn('[sala] error no fatal del anfitrión:', e.type); // no corta a nadie
        });
        peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
        peer.on('connection', (conn) => this.accept(conn));
      };
      attempt(0);
    });
  }

  accept(conn) {
    let gone = false;
    const leave = () => {
      if (gone) return;
      gone = true;
      this.conns.delete(conn.peer);
      this.onLeave?.(conn.peer);
    };
    conn.on('open', () => {
      this.conns.set(conn.peer, conn);
      this.onJoin?.(conn.peer);
    });
    conn.on('data', (d) => this.onData?.(conn.peer, d));
    conn.on('close', leave);
    conn.on('error', (e) => console.warn('[sala] error en la conexión con', conn.peer, e?.type || e));
  }

  send(id, msg) {
    const c = this.conns.get(id);
    if (c?.open) c.send(msg);
  }

  broadcast(msg, except = null) {
    for (const [id, c] of this.conns) if (id !== except && c.open) c.send(msg);
  }

  kick(id) {
    this.conns.get(id)?.close();
  }

  close() {
    this.peer?.destroy();
  }
}

export class Client {
  constructor() {
    this.onData = this.onClose = null;
  }

  /** Se puede volver a llamar (reconexión, anfitrión nuevo): reusa el mismo Peer, así el id no cambia. */
  async join(code) {
    const opts = await peerOptions();
    try { this.conn?.close(); } catch { /* ya cerrada */ }
    this.conn = null;
    const reuse = this.peer && !this.peer.destroyed && this.peer.open;
    return new Promise((resolve, reject) => {
      const peer = reuse ? this.peer : (this.peer = new Peer(opts));
      let done = false;
      const fail = (err) => { if (!done) { done = true; reject(err); if (!reuse) peer.destroy(); } };
      let stage = 'servicio';
      const timer = setTimeout(() => {
        const ice = this.conn?.peerConnection?.iceConnectionState;
        if (stage === 'servicio') fail(new Error('No se pudo contactar el servicio de salas (¿hay internet?).'));
        else fail(new Error('Se encontró la sala, pero los navegadores no lograron conectarse directo' +
          (ice ? ` (estado: ${ice})` : '') + '. Suele pasar con redes que bloquean conexiones directas o probando dos pestañas en la misma compu.'));
      }, 15000);
      const connect = () => {
        stage = 'conexion';
        const conn = (this.conn = peer.connect(PREFIX + code.toUpperCase(), { reliable: true, serialization: 'json' }));
        conn.on('open', () => { done = true; clearTimeout(timer); this.onPeerError = null; resolve(); });
        conn.on('data', (d) => this.onData?.(d));
        // Sólo un cierre real del canal con el anfitrión cuenta como desconexión.
        conn.on('close', () => {
          if (!done || this.conn !== conn) return; // la vieja, cerrada a propósito al reconectar
          const ice = conn.peerConnection?.iceConnectionState;
          this.onClose?.(ice && ice !== 'closed' ? `canal cerrado, red: ${ice}` : 'el anfitrión cerró la sala o se fue');
        });
        conn.on('error', (e) => console.warn('[sala] error en la conexión:', e?.type || e));
      };
      if (reuse) {
        // el Peer ya existe: sus errores van a este intento
        this.onPeerError = (e) => { if (e.type === 'peer-unavailable') fail(new Error('La sala no existe o ya se cerró.')); };
        connect();
        return;
      }
      peer.on('open', connect);
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); }); // se cayó el servicio de salas, no la partida
      peer.on('error', (e) => {
        if (this.onPeerError) { this.onPeerError(e); return; }
        if (e.type === 'peer-unavailable') fail(new Error('La sala no existe o ya se cerró.'));
        else if (!done) fail(new Error('Error de conexión: ' + e.type));
        else console.warn('[sala] error no fatal:', e.type); // ya conectados: no sacar al jugador
      });
    });
  }

  send(msg) {
    if (this.conn?.open) this.conn.send(msg);
  }

  close() {
    this.peer?.destroy();
  }
}

// ---------------------------------------------------------------------------
// Transporte de prueba entre pestañas del mismo navegador (BroadcastChannel).
// Misma interfaz que Host/Client. Se activa con ?local=1 en la URL: sirve para probar
// el multijugador en una sola compu sin depender de la red.

// Cerrar la pestaña no avisa a nadie: los dos lados se mandan un latido por segundo y a los 4 s sin
// noticias dan al otro por ido (como pasa con una conexión de verdad que se corta).
export class LocalHost {
  constructor() {
    this.conns = new Map(); // id -> hora del último latido
    this.onJoin = this.onData = this.onLeave = this.onError = null;
  }

  async open(fixed = null) {
    this.code = fixed || randomCode();
    this.ch = new BroadcastChannel('polvareda-local-' + this.code);
    this.ch.onmessage = ({ data: m }) => {
      if (m.to !== 'host') return;
      if (m.type === 'connect') {
        const known = this.conns.has(m.from);
        this.conns.set(m.from, performance.now());
        this.ch.postMessage({ to: m.from, type: 'accept' });
        if (!known) this.onJoin?.(m.from);
      } else if (!this.conns.has(m.from)) return;
      else if (m.type === 'data') { this.conns.set(m.from, performance.now()); this.onData?.(m.from, m.data); }
      else if (m.type === 'hb') this.conns.set(m.from, performance.now());
      else if (m.type === 'close' && this.conns.delete(m.from)) this.onLeave?.(m.from);
    };
    this.hb = setInterval(() => {
      const now = performance.now();
      for (const [id, t] of this.conns) {
        if (now - t > 4000) { this.conns.delete(id); this.onLeave?.(id); continue; }
        this.ch.postMessage({ to: id, type: 'hb' });
      }
    }, 1000);
    return this.code;
  }

  send(id, msg) {
    if (this.conns.has(id)) this.ch.postMessage({ to: id, type: 'data', data: msg });
  }

  broadcast(msg, except = null) {
    for (const id of this.conns.keys()) if (id !== except) this.send(id, msg);
  }

  kick(id) {
    this.ch.postMessage({ to: id, type: 'close' });
    if (this.conns.delete(id)) this.onLeave?.(id);
  }

  close() {
    clearInterval(this.hb);
    for (const id of this.conns.keys()) this.ch.postMessage({ to: id, type: 'close' });
    this.ch?.close();
  }
}

export class LocalClient {
  constructor() {
    this.onData = this.onClose = null;
    this.id = 'L' + Math.random().toString(36).slice(2, 10);
  }

  /** Se puede volver a llamar (anfitrión nuevo): el id no cambia. */
  join(code) {
    clearInterval(this.hb);
    this.ch?.close();
    const ch = (this.ch = new BroadcastChannel('polvareda-local-' + code.toUpperCase()));
    return new Promise((resolve, reject) => {
      let ok = false;
      const timer = setTimeout(() => { if (!ok) { ch.close(); reject(new Error('La sala local no existe (¿está abierta en otra pestaña?).')); } }, 3000);
      let heard = performance.now();
      ch.onmessage = ({ data: m }) => {
        if (m.to !== this.id) return;
        heard = performance.now();
        if (m.type === 'accept') {
          if (ok) return;
          ok = true; clearTimeout(timer); resolve();
          this.hb = setInterval(() => {
            if (performance.now() - heard > 4000) { clearInterval(this.hb); ch.close(); this.onClose?.('el anfitrión no responde'); return; }
            ch.postMessage({ to: 'host', from: this.id, type: 'hb' });
          }, 1000);
        } else if (m.type === 'data') this.onData?.(m.data);
        else if (m.type === 'close') { clearInterval(this.hb); ch.close(); this.onClose?.('el anfitrión cerró la sala o se fue'); }
      };
      ch.postMessage({ to: 'host', from: this.id, type: 'connect' });
    });
  }

  send(msg) {
    try { this.ch?.postMessage({ to: 'host', from: this.id, type: 'data', data: msg }); } catch { /* cerrado */ }
  }

  close() {
    clearInterval(this.hb);
    try { this.ch?.postMessage({ to: 'host', from: this.id, type: 'close' }); } catch { /* cerrado */ }
    this.ch?.close();
  }
}

// ---------------------------------------------------------------------------
// Transporte por servidor de retransmisión (WebSocket): server.js en red local u online.
// Cada navegador sólo se conecta al servidor (como cualquier página web): no hay que
// atravesar routers, así que funciona en cualquier red. Misma interfaz que Host/Client.

const wsUrl = (base) => {
  const u = new URL(base, location.href);
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  u.pathname = u.pathname.replace(/\/[^/]*$/, '/') + 'ws';
  u.search = '';
  return u.toString();
};

export class WsHost {
  constructor(base) {
    this.url = wsUrl(base);
    this.conns = new Map();
    this.onJoin = this.onData = this.onLeave = this.onError = this.onLost = null;
  }

  open() {
    return new Promise((resolve, reject) => {
      const ws = (this.ws = new WebSocket(this.url));
      let opened = false;
      const timer = setTimeout(() => { if (!opened) { ws.close(); reject(new Error('El servidor no responde.')); } }, 10000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'host' }));
      ws.onmessage = (ev) => {
        let m;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'hosted') { opened = true; clearTimeout(timer); this.code = m.code; this.bind(ws); resolve(m.code); }
      };
      ws.onclose = () => { if (!opened) { clearTimeout(timer); reject(new Error('No se pudo conectar con el servidor.')); } };
    });
  }

  bind(ws) {
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.t === 'join') { this.conns.set(m.id, true); this.onJoin?.(m.id); }
      else if (m.t === 'data' && this.conns.has(m.from)) this.onData?.(m.from, m.data);
      else if (m.t === 'leave' && this.conns.delete(m.id)) this.onLeave?.(m.id);
    };
    ws.onclose = () => { if (!this.closing) this.onLost?.('se perdió la conexión con el servidor'); };
  }

  /** El servidor me pasó la sala (se fue el anfitrión): misma conexión, ahora como anfitrión. */
  static adopt(ws, url, code, guests) {
    const h = Object.create(WsHost.prototype);
    h.url = url;
    h.ws = ws;
    h.code = code;
    h.conns = new Map(guests.map((id) => [id, true]));
    h.onJoin = h.onData = h.onLeave = h.onError = h.onLost = null;
    h.bind(ws);
    return h;
  }

  send(id, msg) {
    if (this.conns.has(id) && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'send', to: id, data: msg }));
  }

  broadcast(msg, except = null) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'send', to: null, except, data: msg }));
  }

  kick(id) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'kick', id }));
  }

  /** Datos de la sala para la lista de salas abiertas del servidor. */
  sendInfo(info) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'info', ...info }));
  }

  close() {
    this.closing = true;
    this.ws?.close();
  }
}

export class WsClient {
  constructor(base) {
    this.url = wsUrl(base);
    this.onData = this.onClose = null;
  }

  join(code) {
    return new Promise((resolve, reject) => {
      const ws = (this.ws = new WebSocket(this.url));
      let joined = false;
      const timer = setTimeout(() => { if (!joined) { ws.close(); reject(new Error('El servidor no responde.')); } }, 10000);
      ws.onopen = () => ws.send(JSON.stringify({ t: 'join', code: code.toUpperCase() }));
      ws.onmessage = (ev) => {
        let m;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (m.t === 'joined') { joined = true; clearTimeout(timer); this.code = code.toUpperCase(); this.myId = m.id; resolve(); }
        else if (m.t === 'promoted' && Array.isArray(m.guests)) {
          // se fue el anfitrión y el servidor me eligió: desde ahora esta conexión es la del anfitrión
          this.promoted = true;
          this.onPromoted?.(WsHost.adopt(ws, this.url, this.code, m.guests.filter((x) => typeof x === 'string')));
        }
        else if (m.t === 'hostchange' && typeof m.id === 'string') this.onHostChange?.(m.id);
        else if (m.t === 'error') { clearTimeout(timer); reject(new Error(m.code === 'full' ? 'La sala está llena (máximo 8).' : 'La sala no existe o ya se cerró.')); }
        else if (m.t === 'data') this.onData?.(m.data);
        else if (m.t === 'closed') { this.hostGone = true; }
      };
      ws.onclose = () => {
        if (!joined) { clearTimeout(timer); reject(new Error('No se pudo conectar con el servidor.')); return; }
        if (!this.closing && !this.promoted) this.onClose?.(this.hostGone ? 'el anfitrión cerró la sala' : 'se perdió la conexión con el servidor');
      };
    });
  }

  send(msg) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ t: 'send', data: msg }));
  }

  close() {
    this.closing = true;
    this.ws?.close();
  }
}
