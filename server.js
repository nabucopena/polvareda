// ============================================================================
//  SERVIDOR DE POLVAREDA (red local u online)
//  Uso:   npm run lan        (compila el juego y arranca el servidor)
//         npm start          (sólo arranca; usa lo compilado en dist/)
//  Después, cada compu de la red abre la dirección que se muestra (http://IP:8080).
//
//  Sirve el juego y reenvía los mensajes de cada sala por WebSocket (/ws).
//  No simula nada: cada jugador simula su auto y el anfitrión es el árbitro.
// ============================================================================
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

let PORT = +process.env.PORT || 8080;
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'dist');
const MAX_GUESTS = 7;

if (!fs.existsSync(path.join(ROOT, 'index.html'))) {
  console.error('No encuentro el juego compilado (dist/). Corré primero:  npm run build   (o directamente: npm run lan)');
  process.exit(1);
}

function lanUrls() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(`http://${a.address}:${PORT}`);
  }
  return out;
}

// ------------------------------------------------------------ archivos del juego
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};
const server = http.createServer((req, res) => {
  const url = decodeURIComponent((req.url || '/').split('?')[0]);
  if (url === '/rooms.json') {
    // salas abiertas (las que el anfitrión dejó visibles), para entrar sin link
    const list = [];
    for (const [code, r] of rooms) {
      if (!r.info || !r.info.visible) continue;
      list.push({ code, name: r.info.name, track: r.info.track, players: r.guests.size + 1, phase: r.info.phase });
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
    return res.end(JSON.stringify(list));
  }
  if (url === '/relay.json') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify({ relay: true, lan: lanUrls() }));
  }
  const file = path.normalize(path.join(ROOT, url === '/' ? 'index.html' : url));
  if (!file.startsWith(ROOT + path.sep) && file !== ROOT) { res.writeHead(404); return res.end('No encontrado'); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('No encontrado'); }
    const cache = file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': cache });
    res.end(data);
  });
});

// ------------------------------------------------------------ salas
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
const rooms = new Map(); // código -> { host, guests: Map(id -> ws), next }
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => {
  let c;
  do { c = Array.from({ length: 5 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join(''); } while (rooms.has(c));
  return c;
};
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

wss.on('connection', (ws) => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    const room = ws.room && rooms.get(ws.room);
    if (m.t === 'host' && !ws.room) {
      const code = newCode();
      rooms.set(code, { host: ws, guests: new Map(), next: 1 });
      ws.room = code; ws.role = 'host';
      send(ws, { t: 'hosted', code });
    } else if (m.t === 'join' && !ws.room) {
      const r = rooms.get(String(m.code || '').toUpperCase());
      if (!r) return send(ws, { t: 'error', code: 'no-room' });
      if (r.guests.size >= MAX_GUESTS) return send(ws, { t: 'error', code: 'full' });
      const id = 'g' + r.next++;
      r.guests.set(id, ws);
      ws.room = String(m.code).toUpperCase(); ws.role = 'guest'; ws.id = id;
      send(ws, { t: 'joined', id });
      send(r.host, { t: 'join', id });
    } else if (m.t === 'send' && room) {
      if (ws.role === 'host') {
        if (m.to) send(room.guests.get(m.to), { t: 'data', data: m.data });
        else for (const [id, g] of room.guests) if (id !== m.except) send(g, { t: 'data', data: m.data });
      } else send(room.host, { t: 'data', from: ws.id, data: m.data });
    } else if (m.t === 'info' && room && ws.role === 'host') {
      const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
      room.info = {
        name: clean(m.name, 14) || 'Piloto',
        track: clean(m.track, 24),
        phase: m.phase === 'racing' ? 'racing' : 'lobby',
        visible: m.visible !== false,
      };
      if (typeof m.heir === 'string') room.heir = m.heir; // quién sigue si se va el anfitrión
    } else if (m.t === 'kick' && room && ws.role === 'host') {
      room.guests.get(m.id)?.close();
    }
  });
  ws.on('close', () => {
    const room = ws.room && rooms.get(ws.room);
    if (!room) return;
    if (ws.role === 'host') {
      // Se fue el anfitrión: la sala pasa al que él había anotado como sucesor (o al primero que entró).
      // La carrera sigue: el nuevo anfitrión ya tiene la lista de jugadores, los tiempos y el orden.
      if (!room.guests.size) { rooms.delete(ws.room); return; }
      const heirId = room.guests.has(room.heir) ? room.heir : room.guests.keys().next().value;
      const heir = room.guests.get(heirId);
      room.guests.delete(heirId);
      room.host = heir;
      room.heir = null;
      heir.role = 'host';
      send(heir, { t: 'promoted', guests: [...room.guests.keys()] });
      for (const g of room.guests.values()) send(g, { t: 'hostchange', id: heirId });
    } else if (room.guests.delete(ws.id)) send(room.host, { t: 'leave', id: ws.id });
  });
});

// Latido: detecta conexiones muertas (un anfitrión que se quedó sin red se reemplaza en ~8–16 s)
// y mantiene vivos los proxies de los hostings.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false;
    ws.ping();
  }
}, 8000);

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && !process.env.PORT) { PORT++; server.listen(PORT); }
  else throw e;
});
server.listen(PORT, () => {
  console.log('\n  Polvareda está corriendo.\n');
  console.log(`  En esta compu:        http://localhost:${PORT}`);
  for (const u of lanUrls()) console.log(`  En las demás de la red: ${u}`);
  console.log('\n  (Si macOS pregunta si "node" puede aceptar conexiones entrantes, respondé que sí.)\n');
});
