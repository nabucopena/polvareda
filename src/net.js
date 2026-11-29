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

  async open() {
    const opts = await peerOptions();
    return new Promise((resolve, reject) => {
      const attempt = (n) => {
        const code = randomCode();
        const peer = new Peer(PREFIX + code, opts);
        let opened = false;
        peer.on('open', () => {
          opened = true;
          this.peer = peer;
          this.code = code;
          resolve(code);
        });
        peer.on('error', (e) => {
          if (!opened && e.type === 'unavailable-id' && n < 5) { peer.destroy(); attempt(n + 1); }
          else if (!opened) reject(e);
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

  async join(code) {
    const opts = await peerOptions();
    return new Promise((resolve, reject) => {
      const peer = (this.peer = new Peer(opts));
      let done = false;
      const fail = (err) => { if (!done) { done = true; reject(err); peer.destroy(); } };
      let stage = 'servicio';
      const timer = setTimeout(() => {
        const ice = this.conn?.peerConnection?.iceConnectionState;
        if (stage === 'servicio') fail(new Error('No se pudo contactar el servicio de salas (¿hay internet?).'));
        else fail(new Error('Se encontró la sala, pero los navegadores no lograron conectarse directo' +
          (ice ? ` (estado: ${ice})` : '') + '. Suele pasar con redes que bloquean conexiones directas o probando dos pestañas en la misma compu.'));
      }, 15000);
      peer.on('open', () => {
        stage = 'conexion';
        const conn = (this.conn = peer.connect(PREFIX + code.toUpperCase(), { reliable: true, serialization: 'json' }));
        conn.on('open', () => { done = true; clearTimeout(timer); resolve(); });
        conn.on('data', (d) => this.onData?.(d));
        // Sólo un cierre real del canal con el anfitrión cuenta como desconexión.
        conn.on('close', () => {
          if (!done) return;
          const ice = conn.peerConnection?.iceConnectionState;
          this.onClose?.(ice && ice !== 'closed' ? `canal cerrado, red: ${ice}` : 'el anfitrión cerró la sala o se fue');
        });
        conn.on('error', (e) => console.warn('[sala] error en la conexión:', e?.type || e));
      });
      peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); }); // se cayó el servicio de salas, no la partida
      peer.on('error', (e) => {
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

export class LocalHost {
  constructor() {
    this.conns = new Map();
    this.onJoin = this.onData = this.onLeave = this.onError = null;
  }

  async open() {
    this.code = randomCode();
    this.ch = new BroadcastChannel('polvareda-local-' + this.code);
    this.ch.onmessage = ({ data: m }) => {
      if (m.to !== 'host') return;
      if (m.type === 'connect') {
        this.conns.set(m.from, true);
        this.ch.postMessage({ to: m.from, type: 'accept' });
        this.onJoin?.(m.from);
      } else if (m.type === 'data' && this.conns.has(m.from)) this.onData?.(m.from, m.data);
      else if (m.type === 'close' && this.conns.delete(m.from)) this.onLeave?.(m.from);
    };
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
    for (const id of this.conns.keys()) this.ch.postMessage({ to: id, type: 'close' });
    this.ch?.close();
  }
}

export class LocalClient {
  constructor() {
    this.onData = this.onClose = null;
    this.id = 'L' + Math.random().toString(36).slice(2, 10);
  }

  join(code) {
    this.ch = new BroadcastChannel('polvareda-local-' + code.toUpperCase());
    return new Promise((resolve, reject) => {
      let ok = false;
      const timer = setTimeout(() => { if (!ok) reject(new Error('La sala local no existe (¿está abierta en otra pestaña?).')); }, 3000);
      this.ch.onmessage = ({ data: m }) => {
        if (m.to !== this.id) return;
        if (m.type === 'accept') { ok = true; clearTimeout(timer); resolve(); }
        else if (m.type === 'data') this.onData?.(m.data);
        else if (m.type === 'close') this.onClose?.();
      };
      this.ch.postMessage({ to: 'host', from: this.id, type: 'connect' });
    });
  }

  send(msg) {
    this.ch?.postMessage({ to: 'host', from: this.id, type: 'data', data: msg });
  }

  close() {
    this.ch?.postMessage({ to: 'host', from: this.id, type: 'close' });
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
        if (m.t === 'hosted') { opened = true; clearTimeout(timer); this.code = m.code; resolve(m.code); }
        else if (m.t === 'join') { this.conns.set(m.id, true); this.onJoin?.(m.id); }
        else if (m.t === 'data' && this.conns.has(m.from)) this.onData?.(m.from, m.data);
        else if (m.t === 'leave' && this.conns.delete(m.id)) this.onLeave?.(m.id);
      };
      ws.onclose = () => {
        if (!opened) { clearTimeout(timer); reject(new Error('No se pudo conectar con el servidor.')); }
        else if (!this.closing) this.onLost?.('se perdió la conexión con el servidor');
      };
    });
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
        if (m.t === 'joined') { joined = true; clearTimeout(timer); resolve(); }
        else if (m.t === 'error') { clearTimeout(timer); reject(new Error(m.code === 'full' ? 'La sala está llena (máximo 8).' : 'La sala no existe o ya se cerró.')); }
        else if (m.t === 'data') this.onData?.(m.data);
        else if (m.t === 'closed') { this.hostGone = true; }
      };
      ws.onclose = () => {
        if (!joined) { clearTimeout(timer); reject(new Error('No se pudo conectar con el servidor.')); return; }
        if (!this.closing) this.onClose?.(this.hostGone ? 'el anfitrión cerró la sala' : 'se perdió la conexión con el servidor');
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
