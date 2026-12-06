import * as THREE from 'three';

// Animales sueltos en el camino (vacas, burros, guanacos). En la sala todos ven los mismos: los
// encuentros salen de una semilla común y la posición de cada animal es una función de la hora de
// carrera (que es la misma para todos) y de los eventos que le pasaron: "alguien tocó bocina cerca"
// (se apura a salir del camino) o "alguien lo chocó" (sale despedido y después se va). Los eventos
// viajan por la red y se aplican en orden de hora, así que también sirven para la repetición.

const SPECIES = {
  vaca: { r: 1.25, h: 1.35, len: 2.1, body: [0x2b2522, 0x7a4a2a, 0xe8e2d8, 0x5a3a24], legs: 0x2a2420, neck: 0.5, mass: 0.9, walk: 0.8,
    react: [1.5, 3.2], flee: 1.3, ignore: 0.3, wrong: 0.35 }, // la vaca mira, piensa y sale caminando (a veces para el otro lado)
  burro: { r: 0.95, h: 1.1, len: 1.6, body: [0x7d7468, 0x5e554b, 0x9a8f80], legs: 0x4a443c, neck: 0.55, mass: 0.45, walk: 1.0,
    react: [1.0, 2.6], flee: 1.7, ignore: 0.55, wrong: 0.3 }, // el burro: terco, muchas veces ni se mueve
  guanaco: { r: 0.9, h: 1.15, len: 1.5, body: [0xb07a45, 0xa36d3a], legs: 0x8a5a30, neck: 1.0, mass: 0.4, walk: 1.3,
    react: [0.4, 1.0], flee: 4.2, ignore: 0, wrong: 0.2 }, // el guanaco es arisco: se va rápido
};
const HURRY = 3.2; // m/s saliendo del camino después de un choque (asustado)
const HORN_R = 50; // m: hasta dónde los apura la bocina
const KNOCK_T = 1.2; // s que dura el empujón de un choque

function buildAnimal(kind, colorIdx) {
  const S = SPECIES[kind];
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: S.body[colorIdx % S.body.length] });
  const legMat = new THREE.MeshLambertMaterial({ color: S.legs });
  const bodyH = S.h * 0.42, legH = S.h - bodyH;
  const body = new THREE.Mesh(new THREE.BoxGeometry(S.len * 0.42, bodyH, S.len), mat);
  body.position.y = legH + bodyH / 2;
  g.add(body);
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.22, S.neck, 0.26), mat);
  neck.position.set(0, legH + bodyH * 0.8 + S.neck * 0.35, S.len * 0.46);
  neck.rotation.x = kind === 'guanaco' ? 0.15 : 0.9;
  g.add(neck);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.5), mat);
  head.position.set(0, neck.position.y + Math.cos(neck.rotation.x) * S.neck * 0.5, neck.position.z + Math.sin(neck.rotation.x) * S.neck * 0.5 + 0.12);
  g.add(head);
  if (kind === 'vaca') for (const sx of [-1, 1]) { const h = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.06), new THREE.MeshLambertMaterial({ color: 0xe6dcc6 })); h.position.set(sx * 0.14, head.position.y + 0.2, head.position.z - 0.12); g.add(h); }
  if (kind === 'burro') for (const sx of [-1, 1]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.08), mat); e.position.set(sx * 0.1, head.position.y + 0.26, head.position.z - 0.15); e.rotation.z = sx * 0.25; g.add(e); }
  const legs = [];
  for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]]) {
    const pivot = new THREE.Group();
    pivot.position.set(sx * S.len * 0.15, legH, sz * S.len * 0.38);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.13, legH, 0.13), legMat);
    leg.position.y = -legH / 2;
    pivot.add(leg);
    g.add(pivot);
    legs.push(pivot);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, legs };
}

export class Animals {
  constructor(scene) {
    this.scene = scene;
    this.animals = []; // todos los de la pista (con o sin dibujo)
    this.encounters = [];
  }

  /** Saca los dibujos (no los datos). */
  clearMeshes() {
    for (const a of this.animals) if (a.mesh) this.dropMesh(a);
  }

  dropMesh(a) {
    this.scene.remove(a.mesh.group);
    a.mesh.group.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    a.mesh = null;
  }

  /** Arma los encuentros de toda la pista con la semilla (igual en todas las máquinas de la sala). */
  setup(track, terrain, seed, kinds, startIndex) {
    this.clearMeshes();
    this.animals = []; this.encounters = [];
    this.terrain = terrain; this.track = track;
    if (!kinds?.length) return;
    let x = (seed >>> 0) || 1;
    const rnd = () => ((x = (x * 1664525 + 1013904223) >>> 0) / 4294967296);
    const n = track.n, step = track.step;
    const end = track.open ? n - Math.round(150 / step) : startIndex + n - Math.round(300 / step);
    for (let at = startIndex + (700 + rnd() * 1500) / step; at < end; at += (1200 + rnd() * 2000) / step) {
      const i = track.wrap(Math.round(at));
      const kind = kinds[Math.floor(rnd() * kinds.length)];
      const count = kind === 'vaca' ? 1 + Math.floor(rnd() * 3) : 1 + Math.floor(rnd() * 2);
      const half = track.half[i] || 6, side = rnd() < 0.5 ? -1 : 1, crossing = rnd() < 0.7;
      const tx = track.tx[i], tz = track.tz[i];
      const enc = { i, kind, seen: false, first: this.animals.length, count };
      this.encounters.push(enc);
      for (let k = 0; k < count; k++) {
        const along = (k - (count - 1) / 2) * 3.2 + (rnd() - 0.5) * 2;
        const s0 = side * (crossing ? half + 2 + rnd() * 4 : half * (0.3 + rnd() * 0.9));
        const s1 = -side * (half + 3 + rnd() * 5);
        const S = SPECIES[kind];
        this.animals.push({
          id: this.animals.length, kind, S, enc, col: Math.floor(rnd() * 8),
          cx: track.x[i] + tx * along, cz: track.z[i] + tz * along, tx, tz, nx: -tz, nz: tx, half,
          s0, s1, crossing, walk: S.walk * (0.8 + rnd() * 0.4),
          g1: 6 + rnd() * 25, g2: 6 + rnd() * 25, off: rnd() * 80, wob: rnd() * 6,
          events: [], yaw: Math.atan2(tx, tz) + (crossing ? 0 : rnd() * 6), mesh: null, phase: rnd() * 6, cool: 0, deaf: 0,
          react: S.react[0] + rnd() * (S.react[1] - S.react[0]), flee: S.flee * (0.8 + rnd() * 0.4), wrong: rnd() < S.wrong,
        });
      }
    }
  }

  /** Aplica un evento (propio o de otro jugador): { a, e: 'hurry'|'hit', te, kx, kz, v }. Devuelve si lo tomó. */
  apply(ev) {
    const a = this.animals[ev.a];
    if (!a || !Number.isFinite(ev.te)) return false;
    if (ev.e === 'hurry' && a.events.some((o) => o.te <= ev.te + 0.5)) return false; // ya se estaba yendo
    a.events.push({ e: ev.e === 'hit' ? 'hit' : 'hurry', te: ev.te, kx: +ev.kx || 0, kz: +ev.kz || 0, v: Math.min(10, Math.max(0, +ev.v || 0)) });
    a.events.sort((p, q) => p.te - q.te);
    return true;
  }

  /** Posición lateral (respecto del centro del encuentro) del ciclo normal: pastar, cruzar, pastar, volver. */
  cycleXZ(a, t, out) {
    let s, al = 0;
    if (a.crossing) {
      const T = Math.abs(a.s1 - a.s0) / a.walk, P = a.g1 + T + a.g2 + T;
      const ph = (((t + a.off) % P) + P) % P;
      if (ph < a.g1) s = a.s0;
      else if (ph < a.g1 + T) s = a.s0 + (a.s1 - a.s0) * ((ph - a.g1) / T);
      else if (ph < a.g1 + T + a.g2) s = a.s1;
      else s = a.s1 + (a.s0 - a.s1) * ((ph - a.g1 - T - a.g2) / T);
    } else { s = a.s0 + 0.8 * Math.sin(t * 0.09 + a.wob); al = 1.2 * Math.sin(t * 0.06 + a.wob * 2); }
    out.x = a.cx + a.nx * s + a.tx * al; out.z = a.cz + a.nz * s + a.tz * al;
    return out;
  }

  /** Dónde está el animal a la hora t (aplicando los eventos hasta esa hora). */
  posAt(a, t, out) {
    this.cycleXZ(a, t, out);
    let mode = null;
    for (const ev of a.events) {
      if (ev.te > t) break;
      const p = mode ? this.modeXZ(a, mode, ev.te, { x: 0, z: 0 }) : this.cycleXZ(a, ev.te, { x: 0, z: 0 });
      mode = { ...ev, px: p.x, pz: p.z };
    }
    if (mode) this.modeXZ(a, mode, t, out);
    return out;
  }

  /** Después de un evento: el empujón (si fue un choque) y luego salir del camino por el lado más cerca. */
  modeXZ(a, m, t, out) {
    let px = m.px, pz = m.pz, t0 = m.te;
    if (m.e === 'hit') {
      const tau = Math.min(t - m.te, KNOCK_T), d = (m.v * (1 - Math.exp(-3 * tau))) / 3;
      px += m.kx * d; pz += m.kz * d;
      if (t - m.te <= KNOCK_T) { out.x = px; out.z = pz; return out; }
      t0 = m.te + KNOCK_T;
    }
    // con la bocina: se queda mirando un rato (react) y después sale a su paso (flee), a veces
    // cruzando para el otro lado; chocado sale asustado y rápido por el lado más cerca
    const horn = m.e !== 'hit';
    if (horn) t0 += a.react;
    if (t < t0) { out.x = px; out.z = pz; return out; }
    const s = (px - a.cx) * a.nx + (pz - a.cz) * a.nz;
    const exitS = (s >= 0 ? 1 : -1) * (horn && a.wrong ? -1 : 1) * (a.half + 8);
    const ex = px + a.nx * (exitS - s), ez = pz + a.nz * (exitS - s);
    const L = Math.hypot(ex - px, ez - pz), go = Math.min(L, (horn ? a.flee : HURRY) * (t - t0));
    out.x = L > 0 ? px + ((ex - px) / L) * go : px; out.z = L > 0 ? pz + ((ez - pz) / L) * go : pz;
    return out;
  }

  /**
   * ctx: { t (hora de carrera), camera, sim (o null en la repetición), horn, interact (choques y
   * bocina propios), send(ev), onHit(rel, nx, nz, mass), onSee(kind) }
   */
  update(dt, ctx) {
    if (!this.animals.length) return;
    const cam = ctx.camera.position, t = ctx.t, sim = ctx.sim;
    const P = this._p || (this._p = { x: 0, z: 0 }), Q = this._q || (this._q = { x: 0, z: 0 });
    for (const a of this.animals) {
      this.posAt(a, t, P);
      const dc = Math.hypot(P.x - cam.x, P.z - cam.z);
      // dibujarlo sólo cerca de la cámara
      if (dc < 320 && !a.mesh) { a.mesh = buildAnimal(a.kind, a.col); this.scene.add(a.mesh.group); }
      else if (dc > 420 && a.mesh) this.dropMesh(a);
      if (ctx.interact && sim) {
        const ds = Math.hypot(P.x - sim.pos.x, P.z - sim.pos.z);
        // aviso recién cuando están cerca y adelante: a ~3 s de llegar (nunca a menos de 45 m)
        if (!a.enc.seen && ds < Math.max(45, sim.speed * 3.2)) {
          const ahead = (P.x - sim.pos.x) * Math.sin(sim.yaw) + (P.z - sim.pos.z) * Math.cos(sim.yaw);
          if (ahead > 5) { a.enc.seen = true; ctx.onSee?.(a.kind); }
        }
        a.deaf -= dt;
        if (ctx.horn && ds < HORN_R && a.deaf <= 0 && !a.events.length) {
          // algunos no le dan bola: hay que volver a tocar en un rato
          if (Math.random() < a.S.ignore) a.deaf = 1.5 + Math.random() * 1.5;
          else { const ev = { a: a.id, e: 'hurry', te: t }; if (this.apply(ev)) ctx.send?.(ev); }
        }
        // choque contra los dos círculos del auto (trompa y cola)
        a.cool -= dt;
        if (a.cool <= 0 && ds < 6) {
          const SP = sim.spec, fx = Math.sin(sim.yaw), fz = Math.cos(sim.yaw);
          let hd = Infinity, hx = 0, hz = 0;
          for (const off of [SP.colF ?? 1, SP.colR ?? -1]) {
            const cx = P.x - (sim.pos.x + fx * off), cz = P.z - (sim.pos.z + fz * off), dd = Math.hypot(cx, cz);
            if (dd < hd) { hd = dd; hx = cx; hz = cz; }
          }
          if (hd < a.S.r * 0.75 + (SP.carR ?? 1)) {
            const nx = hx / (hd || 1), nz = hz / (hd || 1); // del auto hacia el animal
            const rel = sim.vel.x * nx + sim.vel.z * nz;
            if (rel > 0.5) {
              a.cool = 1.5;
              const ev = { a: a.id, e: 'hit', te: t, kx: nx, kz: nz, v: Math.min(9, rel * 0.6 + 2) };
              this.apply(ev); ctx.send?.(ev);
              ctx.onHit?.(rel, -nx, -nz, a.S.mass);
              const lose = Math.min(rel, rel * a.S.mass * 0.55); // el auto pierde velocidad según el peso
              sim.vel.x -= nx * lose; sim.vel.z -= nz * lose;
            }
          }
        }
      }
      if (!a.mesh) continue;
      // dibujo: posición, hacia dónde mira y patas según cuánto se mueve
      this.posAt(a, t - 0.15, Q);
      const vx = (P.x - Q.x) / 0.15, vz = (P.z - Q.z) / 0.15, sp = Math.hypot(vx, vz);
      if (sp > 0.2) { let dy = Math.atan2(vx, vz) - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); a.yaw += dy * Math.min(1, dt * 5); }
      const g = a.mesh.group;
      g.position.set(P.x, this.terrain.heightAt(P.x, P.z), P.z);
      g.rotation.y = a.yaw;
      a.phase += sp * dt * 3.2;
      const sw = sp > 0.2 ? Math.sin(a.phase) * Math.min(0.7, 0.25 + sp * 0.12) : 0;
      const L = a.mesh.legs;
      L[0].rotation.x = L[3].rotation.x = sw;
      L[1].rotation.x = L[2].rotation.x = -sw;
    }
  }
}
