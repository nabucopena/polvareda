import { VEHICLES } from './vehicles.js';
import { Host, Client, LocalHost, LocalClient, WsHost, WsClient, iceServers } from './net.js';
import { Mesh } from './mesh.js';
export { RemoteCar } from './remoteCar.js';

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

/** Evento de animal recibido, validado (índice, tipo, hora y empujón razonables). */
function okAnimal(m) {
  if (!Number.isInteger(m.a) || m.a < 0 || m.a > 2000 || !Number.isFinite(m.te) || m.te < 0 || m.te > 1e5) return null;
  if (m.e !== 'hurry' && m.e !== 'hit') return null;
  const f = (v, lim) => (Number.isFinite(v) ? Math.max(-lim, Math.min(lim, v)) : 0);
  return { a: m.a, e: m.e, te: m.te, kx: f(m.kx, 1), kz: f(m.kz, 1), v: f(m.v, 10) };
}


const okCar = (c) => (VEHICLES.some((v) => v.id === c) ? c : 'truck');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AWAY_MS = 25000; // cuánto se le guarda el lugar a un jugador que se desconectó en carrera

/**
 * Sesión de juego en red. El anfitrión mantiene la lista oficial de jugadores, la largada, el orden y
 * los tiempos; cada jugador simula su propio auto (sin esperar a nadie = sin lag al manejar).
 *
 * Los estados de los autos van directo entre jugadores por la malla (src/mesh.js) cuando se puede; el
 * anfitrión reenvía por la sala sólo a los pares que no lograron conectarse directo.
 * Cada estado lleva la hora común de la sala (`ts`) y un número (`n`): los repetidos se descartan.
 *
 * Si el anfitrión se va, sigue el primero de la lista (el orden en que entraron): con el servidor lo
 * decide el servidor; directo (PeerJS) o entre pestañas, el sucesor toma el código de la sala y los
 * demás se vuelven a conectar a él con el mismo id. La carrera no se corta.
 *
 * Mensajes de sala:  hello · welcome · lobby · car · start · s (estado) · order · fin · left · full ·
 *                    ping/pong (reloj) · sig (señalización de la malla) · lk (enlaces directos abiertos) · an (animal)
 */
export class Session {
  constructor({ isHost, name, color, car = 'truck', track = 'desierto', damage = true, night = false, fog = true }) {
    this.myCar = okCar(car);
    this.track = track;
    this.damage = damage; // opción "daño por golpes" (la decide el anfitrión)
    this.night = night; // de noche (lo decide el anfitrión)
    this.fog = fog; // niebla y nubes (lo decide el anfitrión)
    this.visible = true; // la sala aparece en la lista de salas abiertas del servidor
    this.isHost = isHost;
    this.myName = cleanName(name);
    this.myColor = COLORS.includes(color) ? color : COLORS[0];
    this.selfId = isHost ? 'host' : null;
    this.hostId = isHost ? 'host' : null;
    this.players = new Map(); // id -> { id, name, color, car, progress, finishTime, waiting, away }
    this.phase = 'lobby'; // lobby | racing
    this.sendTimer = 0;
    this.seq = 0; // número del último estado mandado
    this.lastN = new Map(); // id -> { n, ts } último estado aceptado de cada uno
    this.direct = new Map(); // (anfitrión) id -> Set de ids con los que tiene enlace directo
    this.meshTimer = 0;
    this.linksSent = '';
    this.linksTimer = 0;
    // Reloj común: la hora del anfitrión. Cada invitado estima la diferencia con su reloj; si después
    // le toca ser anfitrión conserva esa diferencia, así la hora de la sala sigue igual para todos.
    this.offset = 0; // ms a sumar al reloj local para obtener el de la sala
    this.clockSamples = [];
    this.hostOrder = null; // orden oficial que manda el anfitrión (los invitados lo muestran tal cual)
    this.orderTimer = 0;
    // Callbacks hacia el juego:
    this.onLobby = this.onStart = this.onPlayerState = this.onPlayerLeft = this.onFinish = this.onClosed = this.onTrack = null;
    this.onHostChange = this.onReconnecting = this.onReconnected = null;
  }

  /** Hora común de la sala (ms). */
  hostNow() {
    return performance.now() + this.offset;
  }

  // ---------- Anfitrión ----------
  async host() {
    const h = makeHost();
    const code = await h.open();
    this.code = code;
    this.players.set('host', { id: 'host', name: this.myName, color: this.myColor, car: this.myCar, progress: 0, finishTime: null });
    this.useHost(h);
    this.broadcastLobby(); // avisa al servidor que la sala existe (lista de salas abiertas)
    this.startMesh();
    return code;
  }

  useHost(h) {
    this.net = h;
    h.onLost = (why) => this.onClosed?.(`Se cerró la sala: ${why}.`);
    h.onData = (id, m) => this.hostReceive(id, m);
    h.onLeave = (id) => {
      const p = this.players.get(id);
      if (!p) return;
      // en carrera se le guarda el lugar un rato por si vuelve (corte de red, cambio de anfitrión)
      if (this.phase === 'racing' && !p.waiting) { p.away = performance.now(); this.broadcastLobby(); }
      else this.removePlayer(id);
    };
  }

  removePlayer(id) {
    if (!this.players.has(id) || id === this.selfId) return;
    this.players.delete(id);
    this.lastN.delete(id);
    this.direct.delete(id);
    if (this.isHost) this.net.broadcast({ t: 'left', id });
    this.onPlayerLeft?.(id);
    if (this.isHost) this.broadcastLobby();
    else this.onLobby?.();
    this.syncMesh();
  }

  hostReceive(id, m) {
    if (!m || typeof m !== 'object') return;
    const h = this.net;
    if (m.t === 'hello') {
      const back = this.players.get(id);
      if (back) {
        // vuelve alguien que ya estaba (se le cortó la red o cambió el anfitrión): conserva su lugar
        back.away = 0;
        h.send(id, { t: 'welcome', id, phase: this.phase, host: this.selfId, back: true });
        this.broadcastLobby();
        return;
      }
      if (this.players.size >= MAX_PLAYERS) { h.send(id, { t: 'full' }); setTimeout(() => h.kick(id), 300); return; }
      const used = new Set([...this.players.values()].map((p) => p.color));
      let color = COLORS.includes(m.color) && !used.has(m.color) ? m.color : COLORS.find((c) => !used.has(c));
      this.players.set(id, { id, name: cleanName(m.name), color, car: okCar(m.car), progress: 0, finishTime: null, waiting: this.phase === 'racing' });
      this.lastN.delete(id);
      h.send(id, { t: 'welcome', id, phase: this.phase, host: this.selfId });
      this.broadcastLobby();
      return;
    }
    const p = this.players.get(id);
    if (!p) return;
    if (p.away) { p.away = 0; this.broadcastLobby(); }
    if (m.t === 'ping' && Number.isFinite(m.c)) { h.send(id, { t: 'pong', c: m.c, h: this.hostNow() }); return; }
    if (m.t === 'car') { p.car = okCar(m.car); this.broadcastLobby(); return; }
    if (m.t === 's') this.gotState(id, m);
    else if (m.t === 'sig' && typeof m.to === 'string') {
      if (m.to === this.selfId) this.mesh?.signal(id, m.d);
      else if (this.players.has(m.to)) h.send(m.to, { t: 'sig', from: id, d: m.d });
    } else if (m.t === 'lk' && Array.isArray(m.ids)) {
      this.direct.set(id, new Set(m.ids.filter((x) => typeof x === 'string').slice(0, MAX_PLAYERS)));
    } else if (m.t === 'an') {
      const ev = okAnimal(m);
      if (ev) { this.onAnimal?.(ev); h.broadcast({ t: 'an', ...ev }, id); }
    } else if (m.t === 'fin' && Number.isFinite(m.time) && m.time > 0) {
      p.finishTime = m.time;
      h.broadcast({ t: 'fin', id, time: m.time });
      this.onFinish?.(id, m.time);
    }
  }

  /** ¿`a` y `b` se hablan directo? (el anfitrión decide así a quién reenviarle cada estado) */
  linked(a, b) {
    if (a === this.selfId) return !!this.mesh?.isOpen(b);
    if (b === this.selfId) return !!this.mesh?.isOpen(a);
    return !!(this.direct.get(a)?.has(b) && this.direct.get(b)?.has(a));
  }

  /** Llegó el estado de un auto (por la sala o por la malla). */
  gotState(id, m) {
    if (id === this.selfId || !ok3(m.p) || !ok3(m.v)) return;
    const p = this.players.get(id);
    if (!p) return;
    const n = Number.isInteger(m.n) ? m.n : null, ts = Number.isFinite(m.ts) ? m.ts : null;
    const last = this.lastN.get(id);
    // repetido (llegó por los dos caminos) o más viejo que el último; salvo que el otro haya vuelto a
    // empezar la cuenta (recargó la página)
    if (n != null && last && n <= last.n && !(ts != null && ts > last.ts + 2000)) return;
    if (n != null) this.lastN.set(id, { n, ts: ts ?? 0 });
    const out = { t: 's', id, p: m.p, v: m.v, y: num(m.y), st: num(m.st), pr: num(m.pr), dm: Array.isArray(m.dm) ? m.dm.slice(0, 5).map(num) : undefined, ro: Array.isArray(m.ro) ? m.ro.slice(0, 3).map(num) : undefined, li: num(m.li), sv: Array.isArray(m.sv) ? m.sv.slice(0, 3).map(num) : undefined, hx: Array.isArray(m.hx) ? m.hx.slice(0, 2).map(num) : undefined, ts: ts ?? undefined, n: n ?? undefined };
    p.progress = out.pr;
    this.onPlayerState?.(id, out);
    if (this.isHost) for (const g of this.players.keys()) if (g !== id && g !== this.selfId && !this.linked(id, g)) this.net.send(g, out);
  }

  /** Cambiar de vehículo (en la sala de espera). */
  setCar(car) {
    this.myCar = okCar(car);
    if (this.isHost) { this.players.get(this.selfId).car = this.myCar; this.broadcastLobby(); }
    else this.net?.send({ t: 'car', car: this.myCar });
  }

  /** Quién toma la sala si se va el anfitrión: el primero de la lista (el que entró antes). */
  heir() {
    for (const id of this.players.keys()) if (id !== this.hostId && !this.players.get(id).waiting) return id;
    for (const id of this.players.keys()) if (id !== this.hostId) return id;
    return null;
  }

  broadcastLobby() {
    const players = [...this.players.values()].map(({ id, name, color, car, waiting, away }) => ({ id, name, color, car, waiting: !!waiting, away: !!away }));
    this.net.broadcast({ t: 'lobby', players, phase: this.phase, track: this.track, host: this.selfId });
    this.net.sendInfo?.({ name: this.myName, track: this.track, phase: this.phase, visible: this.visible, heir: this.heir() });
    this.onLobby?.();
    this.syncMesh();
  }

  /** Sólo el anfitrión: largar (o relargar) la carrera para todos. */
  startRace() {
    this.phase = 'racing';
    const order = [...this.players.keys()];
    for (const p of this.players.values()) { p.finishTime = null; p.progress = 0; p.waiting = false; }
    // Largada a una hora fija del reloj de la sala: todos largan en el mismo instante,
    // aunque el aviso les llegue con distinto retraso o estén terminando de cargar la pista.
    const at = this.hostNow() + 4500;
    this.hostOrder = null;
    // semilla común de la carrera (clima, animales): la misma para todos
    this.raceSeed = Math.floor(Math.random() * 4294967296);
    this.net.broadcast({ t: 'start', order, track: this.track, at, damage: this.damage, night: this.night, fog: this.fog, seed: this.raceSeed });
    this.broadcastLobby();
    this.onStart?.(order, this.track, at - this.offset, this.damage, this.night, this.fog);
  }

  /** Sólo el anfitrión: cambiar de pista (los invitados la cargan solos). */
  setTrack(id) {
    this.track = id;
    this.phase = 'lobby';
    this.broadcastLobby();
  }

  /** Me toca ser el anfitrión (se fue el anterior). `h`: la conexión de anfitrión ya abierta. */
  becomeHost(h, viaServer) {
    const old = this.hostId;
    this.isHost = true;
    this.hostId = this.selfId;
    clearInterval(this.pingTimer);
    this.clockSamples = [];
    this.hostOrder = null;
    this.orderTimer = 0;
    this.useHost(h);
    const now = performance.now();
    // directo o entre pestañas los demás se tienen que volver a conectar: se les guarda el lugar
    if (!viaServer) for (const [id, p] of this.players) if (id !== this.selfId && id !== old) p.away = now;
    if (old && old !== this.selfId) this.removePlayer(old);
    this.broadcastLobby();
    this.onHostChange?.(true);
  }

  // ---------- Invitado ----------
  async join(code) {
    const c = (this.net = makeClient());
    this.code = code.toUpperCase();
    this.wireClient(c);
    await this.connectGuest();
    this.startMesh();
  }

  wireClient(c) {
    c.onClose = (why) => this.lostHost(why);
    c.onPromoted = (h) => this.becomeHost(h, true); // servidor: me pasó la sala
    c.onHostChange = (id) => this.hostChanged(id); // servidor: la sala pasó a otro
    c.onData = (m) => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'welcome') {
        this.selfId = m.id;
        this.phase = m.phase;
        this.hostId = typeof m.host === 'string' ? m.host : 'host';
        this.welcomeWait?.res();
      } else if (m.t === 'full') this.welcomeWait?.rej(new Error('La sala está llena (máximo 8).'));
      else this.clientReceive(m);
    };
  }

  /** Conectarse (o volver a conectarse) a la sala y presentarse. */
  async connectGuest() {
    const c = this.net;
    const ready = new Promise((res, rej) => { this.welcomeWait = { res, rej }; });
    await c.join(this.code);
    c.send({ t: 'hello', name: this.myName, color: this.myColor, car: this.myCar });
    await Promise.race([ready, sleep(10000).then(() => { throw new Error('El anfitrión no respondió.'); })]);
    this.welcomeWait = null;
    this.startClockSync();
    if (this.mesh && this.mesh.selfId !== this.selfId) { this.mesh.close(); this.mesh = null; this.startMesh(); }
  }

  /** Servidor: la sala pasó a otro jugador. */
  hostChanged(id) {
    const old = this.hostId;
    this.hostId = id;
    this.clockSamples = [];
    this.startClockSync();
    if (old && old !== id) this.removePlayer(old);
    this.onHostChange?.(false);
  }

  /**
   * Se cortó la conexión con el anfitrión. Si me toca sucederlo (y no lo veo por la malla: si lo veo,
   * el que se cortó soy yo), tomo el código de la sala; si no, me vuelvo a conectar al código (al
   * anfitrión de siempre o al nuevo) hasta que alguno conteste.
   */
  async lostHost(why) {
    if (this.closed || this.recovering) return;
    this.recovering = true;
    const old = this.hostId;
    const heir = [...this.players.keys()].find((id) => id !== old && !this.players.get(id).waiting) ?? null;
    const mine = heir === this.selfId && transport.kind !== 'relay';
    this.onReconnecting?.(mine);
    const until = performance.now() + 30000;
    let err = '';
    while (!this.closed && performance.now() < until) {
      if (mine && !this.mesh?.isOpen(old)) {
        const h = makeHost();
        try {
          await h.open(this.code);
          try { this.net.close(); } catch { /* ya cerrada */ }
          this.recovering = false;
          this.becomeHost(h, false);
          return;
        } catch (e) { err = e?.type || e?.message || String(e); try { h.close(); } catch { /* nada */ } }
      }
      try {
        await this.connectGuest();
        this.recovering = false;
        this.onReconnected?.();
        return;
      } catch (e) { err = e?.message || String(e); }
      await sleep(700 + Math.random() * 600);
    }
    this.recovering = false;
    if (!this.closed) this.onClosed?.(`Se cortó la conexión con el anfitrión (${why}).${err ? ' Al reintentar: ' + err : ''}`);
  }

  /** Mide el reloj del anfitrión varias veces y se queda con la medición de menor demora. */
  startClockSync() {
    const ping = () => { if (!this.isHost) this.net.send({ t: 'ping', c: performance.now() }); };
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
    if (m.t === 'lobby' && Array.isArray(m.players)) {
      const keep = new Map();
      for (const pl of m.players) {
        if (!pl || typeof pl.id !== 'string') continue;
        const old = this.players.get(pl.id);
        keep.set(pl.id, { ...(old || { progress: 0, finishTime: null }), id: pl.id, name: cleanName(pl.name), color: COLORS.includes(pl.color) ? pl.color : COLORS[0], car: okCar(pl.car), waiting: !!pl.waiting, away: !!pl.away });
      }
      for (const id of this.players.keys()) if (!keep.has(id)) { this.lastN.delete(id); this.onPlayerLeft?.(id); }
      this.players = keep;
      this.phase = m.phase;
      if (typeof m.host === 'string') this.hostId = m.host;
      if (typeof m.track === 'string' && m.track !== this.track) { this.track = m.track; this.onTrack?.(m.track); }
      this.onLobby?.();
      this.syncMesh();
    } else if (m.t === 'start' && Array.isArray(m.order)) {
      this.phase = 'racing';
      for (const p of this.players.values()) { p.finishTime = null; p.progress = 0; p.waiting = false; }
      if (typeof m.track === 'string') this.track = m.track;
      this.raceSeed = Number.isFinite(m.seed) ? m.seed >>> 0 : Math.floor((m.at || 0) / 1000);
      this.damage = m.damage !== false; // por si después me toca ser el anfitrión
      this.night = m.night === true;
      this.fog = m.fog !== false; // un anfitrión con la versión vieja no la manda: con niebla
      this.hostOrder = null;
      const at = Number.isFinite(m.at) ? m.at - this.offset : performance.now() + 4000; // a mi reloj
      this.onStart?.(m.order, this.track, at, this.damage, this.night, this.fog);
    } else if (m.t === 's' && typeof m.id === 'string') {
      this.gotState(m.id, m);
    } else if (m.t === 'sig' && typeof m.from === 'string') {
      this.mesh?.signal(m.from, m.d);
    } else if (m.t === 'an') {
      const ev = okAnimal(m);
      if (ev) this.onAnimal?.(ev);
    } else if (m.t === 'fin') {
      const p = this.players.get(m.id);
      if (p) { p.finishTime = m.time; this.onFinish?.(m.id, m.time); }
    } else if (m.t === 'left' && typeof m.id === 'string') {
      this.removePlayer(m.id);
    }
  }

  // ---------- Malla ----------
  async startMesh() {
    if (this.mesh || typeof RTCPeerConnection === 'undefined' || !this.selfId) return;
    let ice = [];
    if (!LOCAL_TEST) { try { ice = await iceServers(); } catch { /* sólo directo en la red */ } }
    if (this.mesh || this.closed) return;
    const mesh = (this.mesh = new Mesh(this.selfId, (to, d) => this.sendSig(to, d), ice));
    mesh.onMessage = (from, m) => { if (m.t === 's') this.gotState(from, m); };
    mesh.onChange = () => this.reportLinks();
    this.syncMesh();
  }

  sendSig(to, d) {
    if (this.isHost) this.net.send(to, { t: 'sig', from: this.selfId, d });
    else this.net.send({ t: 'sig', to, d });
  }

  syncMesh() {
    this.mesh?.want([...this.players.keys()]);
  }

  /** (invitado) Le cuenta al anfitrión con quiénes tiene enlace directo. */
  reportLinks(force = false) {
    if (this.isHost || !this.mesh) return;
    const ids = this.mesh.openIds().sort();
    const k = ids.join(',');
    if (!force && k === this.linksSent) return;
    this.linksSent = k;
    this.net.send({ t: 'lk', ids });
  }

  // ---------- Ambos ----------
  /** Llamar cada cuadro: envía el estado del auto propio 25 veces por segundo. */
  tick(dt, sim, progress) {
    const me = this.players.get(this.selfId);
    if (me) me.progress = progress;
    if (this.isHost) {
      // El anfitrión es el árbitro: cada 1/4 s manda el orden oficial y los tiempos de llegada.
      if (this.phase === 'racing' && (this.orderTimer -= dt) <= 0) {
        this.orderTimer = 0.25;
        const st = this.computeStandings();
        const fin = {};
        for (const p of st) if (p.finishTime != null) fin[p.id] = p.finishTime;
        this.net.broadcast({ t: 'order', ids: st.map((p) => p.id), fin });
      }
      // los que se desconectaron y no volvieron
      const now = performance.now();
      for (const [id, p] of this.players) if (p.away && now - p.away > AWAY_MS) this.removePlayer(id);
    }
    if ((this.meshTimer -= dt) <= 0) { this.meshTimer = 2; this.syncMesh(); }
    if ((this.linksTimer -= dt) <= 0) { this.linksTimer = 3; this.reportLinks(true); }
    this.sendTimer += dt;
    if (this.sendTimer < 1 / SEND_HZ) return;
    this.sendTimer = Math.min(this.sendTimer - 1 / SEND_HZ, 1 / SEND_HZ); // descontar (no poner en 0): con cuadros de 16 o 33 ms igual salen 25 por segundo
    const msg = {
      t: 's',
      id: this.selfId,
      n: ++this.seq,
      ts: Math.round(this.hostNow()),
      p: [r2(sim.pos.x), r2(sim.pos.y), r2(sim.pos.z)],
      v: [r2(sim.vel.x), r2(sim.vel.y), r2(sim.vel.z)],
      y: r2(sim.yaw), st: r2(sim.steer), pr: r2(progress),
      dm: [sim.damage.front, sim.damage.rear, sim.damage.left, sim.damage.right, sim.damage.susp].map(r2),
      ro: [r2(sim.roll), ['ok', 'tumble', 'over', 'push'].indexOf(sim.overState), r2(sim.overTimer)],
      // luces: 0 apagadas · 1 posición · 2 bajas, + 4 altas, + 8 freno, + 16 retroceso, + 32/64 guiños,
      // + 128 bocina, + 256 × limpiaparabrisas (0–2), + 1024 × ruedas pinchadas (un bit por rueda), + 16384 auxiliares
      li: (sim.lights || 0) + (sim.highBeam ? 4 : 0) + (sim.braking ? 8 : 0) + (sim.reversing ? 16 : 0) + (sim.sigBits || 0) * 32
        + (sim.hornOn ? 128 : 0) + (sim.wiperMode || 0) * 256 + (sim.flat || []).reduce((b, f, k) => b + (f > 0.3 ? 1024 << k : 0), 0) + (sim.aux ? 16384 : 0),
      sv: sim.service ? sim.service.map((v) => Math.round(v * 100) / 100) : undefined, // cambiando la rueda o echando agua
      hx: sim.heat && (sim.heat[0] > 0 || sim.heat[1] > 0) ? sim.heat.map(r2) : undefined, // vapor del radiador y humo de frenos
    };
    // directo a los que tengo enlace; por la sala sólo si hace falta
    const str = this.mesh ? JSON.stringify(msg) : null;
    let viaRoom = false;
    for (const id of this.players.keys()) {
      if (id === this.selfId) continue;
      if (this.mesh?.sendTo(id, str)) continue;
      if (this.isHost) this.net.send(id, msg);
      else viaRoom = true;
    }
    if (viaRoom && !this.recovering) this.net.send(msg);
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
    if (this.isHost) this.net.broadcast({ t: 'fin', id: this.selfId, time });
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

  /** Para el panel de red: cómo me llega cada jugador. */
  netInfo() {
    const rows = [];
    for (const p of this.players.values()) {
      if (p.id === this.selfId) continue;
      const L = this.mesh?.links.get(p.id);
      const direct = !!this.mesh?.isOpen(p.id);
      const via = direct ? 'directo' + (L.kind ? ` (${L.kind})` : '')
        : this.isHost || p.id === this.hostId ? 'por la sala' : 'por el anfitrión';
      const rtt = direct ? L.rtt : p.id === this.hostId ? this.rtt : null;
      rows.push({ id: p.id, name: p.name, color: p.color, via, rtt, away: !!p.away, host: p.id === this.hostId, trying: !!L && !L.dead && !L.open });
    }
    const heir = this.heir();
    return { rows, isHost: this.isHost, heir: heir === this.selfId ? 'vos' : this.players.get(heir)?.name || '—', clockRtt: this.rtt ?? null };
  }

  close() {
    this.closed = true;
    clearInterval(this.pingTimer);
    this.mesh?.close();
    this.net?.close();
  }
}
