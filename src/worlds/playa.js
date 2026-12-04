import * as THREE from 'three';
import { Track, SURF_ASPHALT } from '../track.js';
import { Colliders } from '../collide.js';
import { finishTexture } from '../props.js';
import { smoothstep } from '../noise.js';

// Playa de maniobras: un predio chato para probar cada auto, con una prueba en cada rincón.
// Alrededor, un circuito de asfalto (para dar vueltas y medir frenadas en la recta de largada).
// Adentro (+z = norte):
//  - Sur, asfalto: skidpad (círculo de 20 m), slalom de conos, banda de clavos (pincha seguro),
//    muro de hormigón para chocar y marcas cada 10 m para frenar.
//  - Noreste, tierra: serrucho, salto, vado (agua baja y honda), pedregal (piedras filosas)
//    y el muro bajo para volcar (se llega derrapando de costado).
//  - Noroeste: pendientes del 10, 20 y 30 % (arrancar en subida, freno de mano), barro, arena
//    suelta y la rampa de vuelco (con las ruedas de un lado arriba, el auto se va de costado).

const HALF = 140, CELL = 1; // grilla de 280 m × 280 m, cada 1 m
const A = 100, R = 22; // circuito: rectángulo de 200 m con esquinas de 22 m de radio

const S = {
  asfalto: { kind: 'asfalto', grip: 1, drag: 0, visc: 0 },
  camino: { kind: 'camino', grip: 0.85, drag: 0.2, visc: 0 },
  tierra: { kind: 'tierra', grip: 0.75, drag: 0.35, visc: 0 },
  ripio: { kind: 'ripio', grip: 0.7, drag: 0.5, visc: 0 },
  barro: { kind: 'barro', grip: 0.55, drag: 1.4, visc: 0.06 },
  arena: { kind: 'arena', grip: 0.45, drag: 1.8, visc: 0.02 },
  pasto: { kind: 'pasto', grip: 0.6, drag: 0.7, visc: 0 },
  vado: { kind: 'vado', grip: 0.7, drag: 2.5, visc: 0.2 },
  agua: { kind: 'agua', grip: 0.55, drag: 3.2, visc: 0.35 },
};
const COLOR = {
  asfalto: 0x3c3d41, camino: 0xa68660, tierra: 0x9b7350, ripio: 0x8d877c, barro: 0x5e4630,
  arena: 0xdcc08c, pasto: 0x7d8f4a, vado: 0x6b5a45, agua: 0x5a4a3a,
};

// ---- Zonas (rectángulos [x0, x1, z0, z1])
const inR = (x, z, [x0, x1, z0, z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
const SLOPES = [[-86, -75, 0.1], [-74, -63, 0.2], [-62, -51, 0.3]]; // carriles: x0, x1, pendiente
const SLOPE_Z0 = 14, SLOPE_H = 3;
const WHOOPS = [8, 38, 12, 80];
const JUMP = [48, 62, 12, 26];
const POOL = [44, 74, 36, 56];
const STONES = [44, 74, 62, 84];
const MUD = [-48, -32, 10, 58];
const SAND = [-48, -6, 64, 86];
const WEDGE = [-26, -14, 14, 58]; // rampa de vuelco: sube hacia +x y corta en seco
const WATER_Y = -0.12;

function poolDepth(x, z) {
  const [x0, x1, z0, z1] = POOL;
  const e = Math.min(x - x0, x1 - x, z - z0, z1 - z); // distancia al borde
  if (e <= 0) return 0;
  return 0.75 * smoothstep(0, 5, e); // orillas de 5 m, hasta 75 cm en el medio
}

function slopeH(x, z) {
  for (const [x0, x1, g] of SLOPES) {
    if (x < x0 || x > x1) continue;
    const run = SLOPE_H / g, top = SLOPE_Z0 + run, down = top + 8;
    const up = (z - SLOPE_Z0) * g, dn = SLOPE_H - (z - down) * g;
    return Math.max(0, Math.min(up, SLOPE_H, dn));
  }
  return 0;
}

function heightFn(x, z) {
  let h = 0;
  const e = Math.max(Math.abs(x), Math.abs(z));
  h += smoothstep(116, 136, e) * 7; // terraplén alrededor del predio
  h += slopeH(x, z);
  if (inR(x, z, WHOOPS)) {
    const fx = smoothstep(WHOOPS[0], WHOOPS[0] + 2, x) * smoothstep(WHOOPS[1], WHOOPS[1] - 2, x);
    h += 0.24 * (1 - Math.cos(((z - WHOOPS[2]) / 7) * Math.PI * 2)) * fx;
  }
  if (inR(x, z, JUMP)) {
    const fx = smoothstep(JUMP[0], JUMP[0] + 1.5, x) * smoothstep(JUMP[1], JUMP[1] - 1.5, x);
    h += (z <= 24 ? ((z - 12) / 12) * 1.4 : Math.max(0, 1.4 * (25 - z))) * fx; // sube 1,4 m y corta
  }
  h -= poolDepth(x, z);
  if (inR(x, z, WEDGE)) {
    const fz = smoothstep(WEDGE[2], WEDGE[2] + 8, z) * smoothstep(WEDGE[3], WEDGE[3] - 6, z);
    const w = x <= -18 ? (x - WEDGE[0]) / 8 : Math.max(0, 1 - (x + 18) / 1); // 1,7 m en 8 m (~12°… más el borde)
    h += 1.7 * Math.max(0, w) * fz;
  }
  return h;
}

/** Circuito alrededor: rectángulo redondeado, muestreado cada ~2 m, en sentido antihorario. */
function loopTrack() {
  const pts = [];
  const seg = (x0, z0, x1, z1) => { const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 2); for (let k = 0; k < n; k++) pts.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n]); };
  const arc = (cx, cz, a0) => { const n = Math.ceil((R * Math.PI) / 2 / 2); for (let k = 0; k < n; k++) { const a = a0 + ((k / n) * Math.PI) / 2; pts.push([cx + R * Math.cos(a), cz + R * Math.sin(a)]); } };
  const L = A - R;
  seg(-L, -A, L, -A); arc(L, -L, -Math.PI / 2);
  seg(A, -L, A, L); arc(L, L, 0);
  seg(L, A, -L, A); arc(-L, L, Math.PI / 2);
  seg(-A, L, -A, -L); arc(-L, -L, Math.PI);
  const n = pts.length;
  const x = new Float32Array(n), z = new Float32Array(n), h = new Float32Array(n);
  let length = 0;
  for (let i = 0; i < n; i++) {
    x[i] = pts[i][0]; z[i] = pts[i][1];
    const j = (i + 1) % n;
    length += Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]);
  }
  return new Track({ x, z, h, half: new Float32Array(n).fill(6), surf: new Uint8Array(n).fill(SURF_ASPHALT), open: false, length });
}

class PlayaTerrain {
  constructor(track) {
    this.track = track;
    this.res = (2 * HALF) / CELL;
    const N = (this.N = this.res + 1);
    this.half = HALF;
    this.h = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.h[j * N + i] = heightFn(-HALF + i * CELL, -HALF + j * CELL);
    this.limits = { minX: -124, maxX: 124, minZ: -124, maxZ: 124 };
    this.mesh = this.buildMesh();
  }

  heightAt(x, z) {
    const N = this.N;
    let gx = (x + this.half) / CELL, gz = (z + this.half) / CELL;
    gx = gx < 0 ? 0 : gx > this.res - 1e-4 ? this.res - 1e-4 : gx;
    gz = gz < 0 ? 0 : gz > this.res - 1e-4 ? this.res - 1e-4 : gz;
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const h00 = this.h[j * N + i], h10 = this.h[j * N + i + 1];
    const h01 = this.h[(j + 1) * N + i], h11 = this.h[(j + 1) * N + i + 1];
    if (fx >= fz) return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    return h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  }

  normalAt(x, z, out, e = 0.5) {
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
    return out.set(hl - hr, 2 * e, hd - hu).normalize();
  }

  kindAt(x, z) {
    const q = this.track.nearest(x, z, 10);
    if (q && q.dist <= q.half + 0.3) return 'asfalto';
    const d = poolDepth(x, z);
    if (d > 0.5) return 'agua';
    if (d > 0.12) return 'vado';
    if (Math.abs(x) > 92 || Math.abs(z) > 92) return 'pasto';
    if (z < 2) return 'asfalto';
    if (x >= 0) return inR(x, z, STONES) ? 'ripio' : 'tierra';
    if (inR(x, z, MUD)) return 'barro';
    if (inR(x, z, SAND)) return 'arena';
    return 'camino';
  }

  surfaceAt(x, z) { return S[this.kindAt(x, z)]; }
  roadAt(x, z) { return this.surfaceAt(x, z).grip; }

  buildMesh() {
    const N = this.N, res = this.res;
    const pos = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3);
    const c = new THREE.Color();
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, x = -HALF + i * CELL, z = -HALF + j * CELL;
      pos[k * 3] = x; pos[k * 3 + 1] = this.h[k]; pos[k * 3 + 2] = z;
      c.set(COLOR[this.kindAt(x, z)]);
      const v = 0.94 + 0.06 * Math.sin(x * 12.9898 + z * 78.233) * Math.sin(x * 0.7 - z * 1.3); // grano
      c.multiplyScalar(v);
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    }
    const idx = new Uint32Array(res * res * 6);
    let p = 0;
    for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
      const a = j * N + i, b = (j + 1) * N + i + 1, cc = j * N + i + 1, d = (j + 1) * N + i;
      idx[p++] = a; idx[p++] = b; idx[p++] = cc;
      idx[p++] = a; idx[p++] = d; idx[p++] = b;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Cartel con texto (fondo oscuro, letras claras) sobre dos postes. */
function sign(group, terrain, x, z, text, rotY = 0) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#1d3d6b'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#f2efe8'; g.lineWidth = 6; g.strokeRect(8, 8, 496, 112);
  g.fillStyle = '#f2efe8'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 64; g.font = `bold ${size}px system-ui, sans-serif`;
  while (g.measureText(text).width > 470 && size > 20) { size -= 4; g.font = `bold ${size}px system-ui, sans-serif`; }
  g.fillText(text, 256, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Group();
  s.position.set(x, terrain.heightAt(x, z), z);
  s.rotation.y = rotY;
  const board = new THREE.Mesh(new THREE.BoxGeometry(4, 1, 0.08), [0, 0, 0, 0, 1, 1].map((k) => (k ? new THREE.MeshLambertMaterial({ map: tex }) : new THREE.MeshLambertMaterial({ color: 0x1d3d6b }))));
  board.position.y = 2.3;
  s.add(board);
  for (const px of [-1.6, 1.6]) {
    const pole = new THREE.Mesh(new THREE.BoxGeometry(0.1, 2.3, 0.1), new THREE.MeshLambertMaterial({ color: 0x8a8f95 }));
    pole.position.set(px, 1.15, 0);
    s.add(pole);
  }
  group.add(s);
}

/** Franja chata pintada sobre el piso (sigue el terreno llano: sólo para zonas planas). */
function paint(group, w, d, x, z, color, y = 0.02, rotY = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshLambertMaterial({ color, polygonOffset: true, polygonOffsetFactor: -2 }));
  m.rotation.set(-Math.PI / 2, 0, rotY);
  m.position.set(x, y, z);
  group.add(m);
  return m;
}

function stripeTexture(a, b, n = 8) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 32;
  const g = c.getContext('2d');
  for (let k = 0; k < n; k++) { g.fillStyle = k % 2 ? b : a; g.fillRect((k * 256) / n, 0, 256 / n + 1, 32); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildPlaya() {
  const track = loopTrack();
  const terrain = new PlayaTerrain(track);
  const colliders = new Colliders(terrain);
  const group = new THREE.Group();
  group.add(terrain.mesh);
  const n = track.n;
  const startIndex = 12;
  const checkpoints = [Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4), 0];

  // ---- Circuito: línea de largada y marcas de frenada cada 10 m en la recta (sur, hacia +x)
  const fin = paint(group, 1.2, 12, track.x[0], track.z[0], 0xffffff);
  fin.material = new THREE.MeshLambertMaterial({ map: finishTexture(''), polygonOffset: true, polygonOffsetFactor: -2 });
  for (let k = 1; k <= 12; k++) paint(group, 0.25, 11, track.x[0] + k * 10, -A, k % 5 ? 0xd8d8d8 : 0xf0c020);
  sign(group, terrain, 30, -A + 9, 'FRENADAS: RAYA CADA 10 m');

  // ---- Skidpad: círculo pintado de 20 m de radio
  { const ring = new THREE.Mesh(new THREE.RingGeometry(19.8, 20.2, 96), new THREE.MeshLambertMaterial({ color: 0xf2efe8, polygonOffset: true, polygonOffsetFactor: -2 }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(-50, 0.02, -45); group.add(ring);
    sign(group, terrain, -50, -45, 'SKIDPAD 20 m'); colliders.add(-50, -45, 0.2, 3); }

  // ---- Conos (slalom cada 15 m y uno que otro suelto): se voltean al pisarlos
  const coneGeo = new THREE.ConeGeometry(0.22, 0.7, 10);
  coneGeo.translate(0, 0.35, 0);
  const conePos = [];
  for (let k = 0; k < 6; k++) conePos.push([12, -82 + k * 15]);
  for (const [cx, cz] of [[-50, -23], [-50, -67], [-28, -45], [-72, -45]]) conePos.push([cx, cz]); // marcas del skidpad
  const cones = new THREE.InstancedMesh(coneGeo, new THREE.MeshLambertMaterial({ color: 0xff6a1a }), conePos.length);
  const dummy = new THREE.Object3D();
  conePos.forEach(([cx, cz], k) => {
    dummy.position.set(cx, terrain.heightAt(cx, cz), cz); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    cones.setMatrixAt(k, dummy.matrix);
    colliders.add(cx, cz, 0.25, 0.7, { breakable: { kind: 'cone', mesh: cones, idx: k, matrix: dummy.matrix.clone() } });
  });
  cones.castShadow = true;
  group.add(cones);
  sign(group, terrain, 18, -90, 'SLALOM');

  // ---- Banda de clavos: cruza un carril de asfalto; pincha (a veces revienta) las ruedas que pasan
  { const x0 = 46, x1 = 74, z = -22;
    const strip = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.06, 0.9), new THREE.MeshLambertMaterial({ map: stripeTexture('#f0c020', '#151515', 16) }));
    strip.position.set((x0 + x1) / 2, 0.03, z); group.add(strip);
    const spikes = new THREE.InstancedMesh(new THREE.ConeGeometry(0.025, 0.08, 4), new THREE.MeshLambertMaterial({ color: 0xb0b4b8 }), 2 * (x1 - x0) * 3);
    let k = 0;
    for (let x = x0 + 0.25; x < x1; x += 0.5) for (const dz of [-0.3, 0, 0.3]) { dummy.position.set(x, 0.1, z + dz); dummy.updateMatrix(); spikes.setMatrixAt(k++, dummy.matrix); }
    spikes.count = k; group.add(spikes);
    for (let x = x0 + 0.5; x < x1; x += 1) colliders.add(x, z, 0.5, 0.4, { spikes: true });
    sign(group, terrain, (x0 + x1) / 2, z - 10, 'BANDA DE CLAVOS (PINCHA)'); }

  // ---- Muro de hormigón para chocar (y frenar contra algo)
  { const x = -82, z0 = -84, z1 = -14;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, z1 - z0), new THREE.MeshLambertMaterial({ color: 0xb9b4aa }));
    wall.position.set(x, 0.6, (z0 + z1) / 2); wall.castShadow = true; group.add(wall);
    for (let z = z0 + 0.4; z <= z1; z += 0.8) colliders.add(x, z, 0.4, 1.2);
    sign(group, terrain, x + 6, z1 + 4, 'MURO PARA CHOCAR', Math.PI / 2); }

  // ---- Muro bajo para volcar: un cordón de 40 cm al borde de la tierra. Derrapando de costado,
  // las ruedas pegan en el cordón y el auto se da vuelta.
  { const x = 82, z0 = 8, z1 = 86;
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, z1 - z0), new THREE.MeshLambertMaterial({ map: stripeTexture('#d8352a', '#f2efe8', 40) }));
    curb.material.map.rotation = Math.PI / 2; curb.material.map.center.set(0.5, 0.5);
    curb.position.set(x, terrain.heightAt(x, (z0 + z1) / 2) + 0.2, (z0 + z1) / 2); curb.castShadow = true; group.add(curb);
    for (let z = z0 + 0.3; z <= z1; z += 0.6) colliders.add(x, z, 0.3, 0.45, { trip: true });
    sign(group, terrain, 70, 6, 'MURO BAJO: DERRAPÁ DE COSTADO PARA VOLCAR'); }

  // ---- Pedregal: piedras filosas que pinchan a más de ~35 km/h
  { const [x0, x1, z0, z1] = STONES;
    const geo = new THREE.DodecahedronGeometry(0.22, 0);
    const list = [];
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 160; k++) list.push([x0 + 2 + rnd() * (x1 - x0 - 4), z0 + 2 + rnd() * (z1 - z0 - 4), 0.7 + rnd() * 0.9]);
    const stones = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ color: 0x8b847a, flatShading: true }), list.length);
    list.forEach(([sx, sz, sc], k) => {
      dummy.position.set(sx, terrain.heightAt(sx, sz) + 0.06 * sc, sz); dummy.rotation.set(rnd() * 3, rnd() * 3, 0); dummy.scale.set(sc, sc * 0.6, sc); dummy.updateMatrix();
      stones.setMatrixAt(k, dummy.matrix);
      colliders.add(sx, sz, 0.2 * sc, 0.3, { breakable: { kind: 'stone', size: 1.2 * sc } });
    });
    dummy.scale.set(1, 1, 1);
    group.add(stones);
    sign(group, terrain, (x0 + x1) / 2, z0 - 3, 'PEDREGAL'); }

  // ---- Vado: agua quieta (baja en las orillas, honda en el medio)
  { const [x0, x1, z0, z1] = POOL;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 - 1.2, z1 - z0 - 1.2), new THREE.MeshLambertMaterial({ color: 0x5f7f8f, transparent: true, opacity: 0.7, depthWrite: false }));
    water.rotation.x = -Math.PI / 2; water.position.set((x0 + x1) / 2, WATER_Y, (z0 + z1) / 2); water.renderOrder = 1;
    group.add(water);
    sign(group, terrain, (x0 + x1) / 2, z0 - 4, 'VADO (EL MEDIO ES HONDO)'); }

  sign(group, terrain, (WHOOPS[0] + WHOOPS[1]) / 2, WHOOPS[2] - 4, 'SERRUCHO');
  sign(group, terrain, (JUMP[0] + JUMP[1]) / 2, JUMP[2] - 4, 'SALTO');
  sign(group, terrain, -68, SLOPE_Z0 - 5, 'PENDIENTES 10 % · 20 % · 30 %');
  for (const [x0, x1, g] of SLOPES) paint(group, x1 - x0 - 1, 1.5, (x0 + x1) / 2, SLOPE_Z0 - 1.5, 0xf2efe8).material.color.set(g === 0.1 ? 0x3cbf4a : g === 0.2 ? 0xf0c020 : 0xd8352a);
  sign(group, terrain, (MUD[0] + MUD[1]) / 2, MUD[2] - 3, 'BARRO');
  sign(group, terrain, (SAND[0] + SAND[1]) / 2, SAND[2] - 3, 'ARENA SUELTA');
  sign(group, terrain, (WEDGE[0] + WEDGE[1]) / 2 - 4, WEDGE[2] - 4, 'RAMPA DE VUELCO: UN LADO ARRIBA');

  // ---- Boxes en la recta de largada: parado debajo se repara (y se recupera el auxilio)
  const repairZones = [buildBoxes(group, track, terrain)];

  // conos: se voltean al pisarlos y vuelven a su lugar al reiniciar
  colliders.onBreak = (c, sim) => {
    const b = c.breakable;
    dummy.position.set(c.x, terrain.heightAt(c.x, c.z) + 0.2, c.z);
    dummy.rotation.set(Math.PI / 2, Math.atan2(sim.vel.x, sim.vel.z), 0, 'YXZ');
    dummy.updateMatrix();
    b.mesh.setMatrixAt(b.idx, dummy.matrix);
    b.mesh.instanceMatrix.needsUpdate = true;
  };
  function resetBreakables() {
    for (const c of colliders.breakables) {
      if (!c.down) continue;
      c.down = false;
      c.breakable.mesh.setMatrixAt(c.breakable.idx, c.breakable.matrix);
      c.breakable.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return {
    id: 'playa',
    name: 'Playa de maniobras',
    credit: '',
    track, terrain, colliders, group,
    open: false, laps: 3, startIndex, checkpoints,
    animals: [], // sin animales sueltos
    theme: { horizon: 0xdfe6ea, zenith: 0x5f9ad8, hemiSky: 0xcfe3ff, hemiGround: 0x8a7a5c, sun: 0xfff0d8, fogScale: 1.6, mist: null },
    repairZones,
    setDensity() {},
    resetBreakables,
    update() {},
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose(); m.dispose(); });
      });
    },
  };
}

function buildBoxes(group, track, terrain) {
  const x = 0, z = -A + 14; // adentro de la recta de largada
  const g = new THREE.Group();
  g.position.set(x, terrain.heightAt(x, z), z);
  const pole = new THREE.MeshLambertMaterial({ color: 0x333338 });
  for (const [px, pz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.15, 3.6, 0.15), pole);
    m.position.set(px, 1.8, pz);
    g.add(m);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.25, 8.6), new THREE.MeshLambertMaterial({ color: 0x2c7be8 }));
  roof.position.y = 3.7;
  roof.castShadow = true;
  g.add(roof);
  const sg = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.1, 0.1), new THREE.MeshLambertMaterial({ map: finishTexture('BOXES') }));
  sg.position.set(0, 4.4, -4.3);
  g.add(sg);
  group.add(g);
  return { x, z, r: 6, name: 'BOXES' };
}
