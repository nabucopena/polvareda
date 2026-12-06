// Sala de 4 jugadores con la sesión real (src/mp.js) y un WebRTC simulado (node tools/mesh-check.mjs).
// La sala va por BroadcastChannel (como ?local=1). Se prueba:
//  - que cada uno reciba los autos de todos, directo por la malla o por el anfitrión si el par no conecta;
//  - que el anfitrión sólo reenvíe lo necesario;
//  - que si el anfitrión desaparece de golpe en carrera, el siguiente tome la sala y nadie se pierda.
// Con --servidor la sala va por server.js (hay que haber compilado: npm run build).
const RELAY = process.argv.includes('--servidor');
globalThis.location = { search: RELAY ? '' : '?local=1', href: 'http://localhost/' };
let server = null;
if (RELAY) {
  const { spawn } = await import('node:child_process');
  server = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: '8137' }, stdio: 'ignore' });
  process.on('exit', () => server.kill());
  await new Promise((r) => setTimeout(r, 800));
}

// ---- WebRTC simulado: dos RTCPeerConnection se conectan cuando intercambiaron oferta, respuesta y
// algún candidato, salvo que el par esté "bloqueado" (como dos redes que no se dejan conectar directo)
const BLOCK = new Set();
let pcs = 0;
class FakeChannel {
  constructor(pc) { this.pc = pc; this.readyState = 'connecting'; this.bufferedAmount = 0; this.sent = 0; }
  send(s) { if (this.readyState !== 'open') throw new Error('cerrado'); this.sent++; const o = this.other; setTimeout(() => o.readyState === 'open' && o.onmessage?.({ data: s }), 5); }
}
class FakePC {
  constructor() { this.id = ++pcs; this.connectionState = 'new'; this.remoteDescription = null; this.localDescription = null; this.gotCand = false; }
  createDataChannel() { return (this.ch = new FakeChannel(this)); }
  async createOffer() { return { type: 'offer', sdp: 'pc' + this.id + ':' + FakePC.owner.get(this) }; }
  async createAnswer() { return { type: 'answer', sdp: 'pc' + this.id + ':' + FakePC.owner.get(this) }; }
  async setLocalDescription(d) { this.localDescription = d; setTimeout(() => this.onicecandidate?.({ candidate: { toJSON: () => ({ c: 'pc' + this.id }) } }), 3); }
  async setRemoteDescription(d) { this.remoteDescription = d; this.peer = FakePC.all.get(+d.sdp.split(':')[0].slice(2)); this.tryOpen(); }
  async addIceCandidate() { this.gotCand = true; this.tryOpen(); }
  tryOpen() {
    const o = this.peer;
    if (!o || !this.remoteDescription || !this.gotCand || !o.remoteDescription || !o.gotCand || this.connectionState === 'connected') return;
    const nm = (id) => players.find((p) => p.selfId === id)?.myName;
    const key = [nm(FakePC.owner.get(this)), nm(FakePC.owner.get(o))].sort().join('|');
    if (BLOCK.has(key)) return; // nunca conecta: lo corta el timeout de la malla
    for (const p of [this, o]) { p.connectionState = 'connected'; p.ch.readyState = 'open'; }
    this.ch.other = o.ch; o.ch.other = this.ch;
    setTimeout(() => { this.ch.onopen?.(); o.ch.onopen?.(); }, 1);
  }
  close() { if (this.connectionState === 'closed') return; this.connectionState = 'closed'; if (this.ch) this.ch.readyState = 'closed'; const o = this.ch?.other; if (o && o.readyState === 'open') { o.readyState = 'closed'; setTimeout(() => o.onclose?.(), 1); } }
  async getStats() { return new Map(); }
}
FakePC.all = new Map();
FakePC.owner = new Map();
let creating = null; // a qué jugador pertenece la próxima RTCPeerConnection
globalThis.RTCPeerConnection = class extends FakePC { constructor(c) { super(c); FakePC.all.set(this.id, this); FakePC.owner.set(this, creating?.()); } };

const { Session, transport } = await import('../src/mp.js');
if (RELAY) { transport.kind = 'relay'; transport.url = 'http://localhost:8137/'; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// el Mesh pide RTCPeerConnection en start(): anotamos de qué jugador es
const { Mesh } = await import('../src/mesh.js');
const start0 = Mesh.prototype.start;
Mesh.prototype.start = function (id, ini) { creating = () => this.selfId; try { return start0.call(this, id, ini); } finally { creating = null; } };
const own = () => {};

// Beto y Caro no logran conectarse directo, ni Caro con Dani
BLOCK.add('Beto|Caro');
BLOCK.add('Caro|Dani');
const players = [];
const host = new Session({ isHost: true, name: 'Ana' });
own(host);
const code = await host.host();
players.push(host);
for (const n of ['Beto', 'Caro', 'Dani']) {
  const g = new Session({ isHost: false, name: n });
  own(g);
  await g.join(code);
  players.push(g);
  await sleep(100);
}
const [A, B, C, D] = players;

// quién recibe a quién, por dónde
const got = new Map(); // receptor -> Map(emisor -> cantidad)
for (const s of players) {
  got.set(s, new Map());
  s.onPlayerState = (id) => { const m = got.get(s); m.set(id, (m.get(id) || 0) + 1); };
}
let roomMsgs = 0;
for (const s of players) {
  const n = s.net;
  if (n.broadcast) { const b = n.broadcast.bind(n), sd = n.send.bind(n); n.send = (id, m) => { if (m.t === 's') roomMsgs++; sd(id, m); }; n.broadcast = (m, e) => { if (m.t === 's') roomMsgs++; b(m, e); }; }
  else { const sd = n.send.bind(n); n.send = (m) => { if (m.t === 's') roomMsgs++; sd(m); }; }
}
const sims = new Map(players.map((s, k) => [s, { pos: { x: k * 4, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 10 }, yaw: 0, steer: 0, damage: { front: 0, rear: 0, left: 0, right: 0, susp: 0 }, roll: 0, overState: 'ok', overTimer: 0 }]));
let alive = new Set(players);
const ticker = setInterval(() => { for (const s of alive) { const sim = sims.get(s); sim.pos.z += 0.4; s.tick(0.04, sim, sim.pos.z); } }, 40);

A.startRace();
await sleep(20000); // la malla se arma (los pares bloqueados fallan a los 15 s)
const name = (id) => players.find((s) => s.selfId === id)?.myName || id;
const report = (title) => {
  console.log('—', title);
  for (const s of alive) {
    const m = got.get(s);
    const parts = [...alive].filter((o) => o !== s).map((o) => `${o.myName} ${m.get(o.selfId) || 0}${s.mesh?.isOpen(o.selfId) ? ' (directo)' : ' (sala)'}`);
    console.log(`  ${s.myName}${s.isHost ? ' [anfitrión]' : ''} recibió: ${parts.join(' · ')}`);
  }
};
for (const m of got.values()) m.clear();
roomMsgs = 0;
await sleep(4000);
report('4 s de carrera con la malla armada (B–C y C–D sin conexión directa)');
console.log(`  estados por la sala en esos 4 s: ${roomMsgs} (todo por la sala serían ~1200; sin pares bloqueados, 0)`);

// el anfitrión desaparece sin avisar
if (RELAY) { A.net.closing = true; A.net.ws.close(); } else { clearInterval(A.net.hb); A.net.ch.onmessage = null; A.net.ch.close(); }
A.mesh.close(); A.closed = true;
alive.delete(A);
for (const m of got.values()) m.clear();
const t0 = performance.now();
let tookOver = null;
while (performance.now() - t0 < 15000) {
  await sleep(100);
  const h = [...alive].find((s) => s.isHost);
  if (h && !tookOver) tookOver = { who: h.myName, at: performance.now() - t0 };
  if (tookOver && [...alive].every((s) => s.hostId === [...alive].find((x) => x.isHost).selfId && !s.recovering)) break;
}
console.log(`— se fue el anfitrión: ${tookOver ? `${tookOver.who} tomó la sala a los ${(tookOver.at / 1000).toFixed(1)} s` : 'NADIE tomó la sala'}`);
const nh = [...alive].find((s) => s.isHost);
console.log(`  jugadores para el nuevo anfitrión: ${[...nh.players.values()].map((p) => p.name + (p.away ? ' (sin conexión)' : '') + (p.waiting ? ' (espera)' : '')).join(', ')} · fase ${nh.phase}`);
for (const m of got.values()) m.clear();
await sleep(4000);
report('4 s después del cambio');
let ok = true;
for (const s of alive) for (const o of alive) if (o !== s && !(got.get(s).get(o.selfId) > 50)) { ok = false; console.log(`  FALLA: ${s.myName} casi no recibe a ${o.myName}`); }
console.log(ok ? 'OK: todos reciben a todos' : 'HAY FALLAS');
clearInterval(ticker);
for (const s of alive) s.close();
setTimeout(() => process.exit(ok ? 0 : 1), 300);
