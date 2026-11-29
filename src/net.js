import Peer from 'peerjs';

// Conexión directa entre navegadores (WebRTC) sin servidor propio.
// El servidor público y gratuito de PeerJS sólo se usa para que los navegadores se "encuentren"
// (intercambian una dirección); después los datos de la carrera viajan directo entre jugadores.
// Topología estrella: el que crea la sala es el anfitrión y reenvía los mensajes a los demás.

const PREFIX = 'polvareda-v1-';
const OPTS = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
  },
};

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

  open() {
    return new Promise((resolve, reject) => {
      const attempt = (n) => {
        const code = randomCode();
        const peer = new Peer(PREFIX + code, OPTS);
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
          else this.onError?.(e);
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
    conn.on('error', leave);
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

  join(code) {
    return new Promise((resolve, reject) => {
      const peer = (this.peer = new Peer(OPTS));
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
        conn.on('close', () => { if (done) this.onClose?.(); });
        conn.on('error', () => { if (done) this.onClose?.(); });
      });
      peer.on('error', (e) => {
        if (e.type === 'peer-unavailable') fail(new Error('La sala no existe o ya se cerró.'));
        else if (!done) fail(new Error('Error de conexión: ' + e.type));
        else this.onClose?.();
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
