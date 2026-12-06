import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';
import { r12GaugeTexture, r12Arm, r12Hand } from './r12Model.js';

// Dodge 1500 sedán (Chrysler Fevre, 1971–80; el Hillman Avenger hecho en la Argentina), low-poly,
// a escala real. Coordenadas del auto: +z adelante, +x izquierda (lado del piloto), y arriba; el
// origen es el piso debajo del centro de gravedad: eje delantero en z = +1,145, trasero en
// z = −1,345 (2,49 m entre ejes). Largo 4,12 m (z de −2,2 a +1,95 con paragolpes), ancho 1,59 m,
// alto 1,36 m.
// Lo que lo distingue: trompa corta y chata con parrilla negra a todo lo ancho y los faros
// rectangulares en las puntas; la cintura recta que pega un salto hacia arriba en la puerta de
// atrás (el "palo de hockey"), techo largo, luneta inclinada, baúl corto y los faros traseros
// verticales en las esquinas.

export const D1500_WHEEL_R = 0.278; // 5.60 × 13
const ZF = 1.145, ZR = -1.345, ARCH = 0.36, WC = D1500_WHEEL_R;
const BW = 1.57; // ancho de carrocería
const CX = 0.68; // costados de la cabina
const SX = BW / 2 + 0.02;

const CHROME = 0xc9ced3, BLACK = 0x18181a, RUBBER = 0x141416, SEAM = 0x2a2a2c;
const DASH = 0x1c1a19, CLOTH = 0x3e3a36, CLOTH_D = 0x2f2c29, LINER = 0xcfc8b8;

function extrude(list, pts, width, hex, { holes = [], bevel = 0, x = 0 } = {}) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const depth = Math.max(0.005, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  geo.translate(x, 0, 0);
  return part(list, geo, hex);
}

function slab(list, [z1, y1], [z2, y2], width, thick, hex, x = 0) {
  const dz = z2 - z1, dy = y2 - y1, len = Math.hypot(dz, dy);
  return part(list, B(width, thick, len), hex, x, (y1 + y2) / 2, (z1 + z2) / 2, Math.atan2(-dy, dz));
}

/** Placa plana de contorno libre, vista de frente (puntos [x, y]), apoyada en z. */
function plate(list, pts, z, hex, thick = 0.02) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, z - thick / 2);
  return part(list, geo, hex);
}

// La cabina se angosta hacia el techo (costados inclinados hacia adentro)
function taper(geo) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, (pos.getY(i) - 0.9) / 0.46));
    if (t > 0) pos.setX(i, pos.getX(i) * (1 - 0.13 * t));
  }
  pos.needsUpdate = true;
  return geo;
}

function arch(zc, forward) {
  const out = [];
  for (let k = 0; k <= 8; k++) {
    const t = forward ? Math.PI - (k / 8) * Math.PI : (k / 8) * Math.PI;
    out.push([zc + ARCH * Math.cos(t), WC + ARCH * Math.sin(t)]);
  }
  return out;
}

// Cintura: casi recta desde el parabrisas; en la puerta de atrás sube de golpe hasta el pie de la
// columna trasera y de ahí baja suave hasta el baúl.
const TZ = -1.6; // pie de la luneta
const trunkY = (z) => 0.97 + (z - TZ) * 0.14; // 0,97 al pie de la luneta, ~0,90 en la cola
function belt(z) {
  if (z > -0.88) return 0.86 + (0.55 - z) * 0.03;
  const b0 = 0.86 + 1.43 * 0.03; // 0,903
  if (z > -1.22) return b0 + ((-0.88 - z) / 0.34) * 0.12; // el salto
  return b0 + 0.12 + ((-1.22 - z) / (-1.22 - TZ)) * (trunkY(TZ) - b0 - 0.12);
}
const BELT_Z = [0.55, 0.2, -0.3, -0.88, -1.0, -1.1, -1.22, -1.4, TZ];
const CABIN = [[0.58, 0.85], [0.55, 0.862], [0.02, 1.33], [-1.12, 1.355], [-1.58, 1.0], [-1.6, 0.96]];
const WIN_F = [[0.44, 0.9], [0.07, 1.285], [-0.5, 1.3], [-0.5, 0.9]];
const WIN_R = [[-0.57, 0.9], [-0.57, 1.3], [-1.06, 1.3], [-1.27, 1.075], [-1.2, 1.01], [-0.88, 0.912]];
// Faros delanteros rectangulares en las puntas de la parrilla ([x, y], lado izquierdo)
const HEAD = [[0.5, 0.565], [0.74, 0.565], [0.74, 0.68], [0.5, 0.68]];
// Giros: debajo del paragolpes
const IND = [[0.5, 0.36], [0.68, 0.36], [0.68, 0.4], [0.5, 0.4]];
// Faros traseros verticales en las esquinas: rojo arriba, giro al medio, retroceso abajo
const TAIL = { x0: 0.6, x1: 0.77, red: [0.66, 0.86], amber: [0.6, 0.66], rev: [0.55, 0.6] };
const rect = (x0, x1, y0, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const mirrorPts = (pts) => pts.map(([x, y]) => [-x, y]).reverse();

/** Carrocería pintada + cromados + interior (una sola malla con colores por vértice). */
export function d1500Body(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.62).getHex();
  // Trompa corta: capó chato que baja apenas; frente casi vertical
  extrude(p, [[1.86, 0.29], [ZF + ARCH, 0.28], ...arch(ZF, false), [0.55, 0.28], [0.55, belt(0.55)], [0.85, 0.855], [1.2, 0.84], [1.5, 0.82], [1.72, 0.8], [1.86, 0.78], [1.91, 0.75], [1.93, 0.7], [1.93, 0.34]], BW, paint, { bevel: 0.02 });
  // Baúl corto
  extrude(p, [[-1.72, 0.28], [-2.12, 0.32], [-2.17, 0.48], [-2.17, 0.84], [-2.15, trunkY(-2.15)], [TZ, trunkY(TZ)], [TZ, 0.75], [-1.72, 0.68]], BW, paint, { bevel: 0.03 });
  // Costados con el salto de la cintura y el arco de atrás
  for (const s of [-1, 1]) extrude(p, [[0.55, 0.28], ...BELT_Z.map((z) => [z, belt(z)]), [-1.72, trunkY(-1.72)], [-1.72, 0.28], ...arch(ZR, false).reverse(), [ZR + ARCH, 0.28]], 0.05, paint, { x: s * (SX - 0.025) });
  for (const z of [ZF, ZR]) {
    part(p, B(0.96, 0.44, ARCH * 2 + 0.02), 0x0e0e0f, 0, WC + 0.12, z); // pasaruedas
    for (const s of [-1, 1]) {
      part(p, B(0.02, 0.46, ARCH * 2 + 0.02), 0x0e0e0f, s * 0.53, WC + 0.14, z);
      part(p, B(0.24, 0.03, ARCH * 2 + 0.02), 0x0e0e0f, s * 0.66, WC + ARCH + 0.01, z);
      for (const e of [-1, 1]) part(p, B(0.24, 0.42, 0.02), 0x0e0e0f, s * 0.66, WC + 0.17, z + e * (ARCH + 0.01));
    }
  }
  part(p, B(BW - 0.08, 0.04, 2.3), BLACK, 0, 0.28, -0.6); // piso
  part(p, B(CX * 2 - 0.04, 0.03, 0.16), CLOTH_D, 0, 0.965, -1.52); // estante de la luneta
  // Cabina: costados con ventanas, techo y canaletas
  for (const s of [-1, 1]) {
    extrude(p, CABIN, 0.04, paint, { holes: [WIN_F, WIN_R], x: s * CX });
    extrude(p, CABIN, 0.02, LINER, { holes: [WIN_F, WIN_R], x: s * (CX - 0.035) });
    for (const w of [WIN_F, WIN_R]) for (let i = 0; i < w.length; i++) { // marcos cromados (sólo arriba de la cintura)
      const [a, b] = [w[i], w[(i + 1) % w.length]];
      if (a[1] < 0.95 && b[1] < 0.95) continue;
      slab(p, a, b, 0.04, 0.014, CHROME, s * (CX + 0.016));
    }
    slab(p, [0.0, 1.318], [-1.12, 1.343], 0.012, 0.02, SEAM, s * (CX + 0.016)); // canaleta
    for (let i = 0; i + 1 < BELT_Z.length - 1; i++) { // burlete siguiendo el salto
      const z1 = BELT_Z[i], z2 = BELT_Z[i + 1];
      slab(p, [z1, belt(z1) + 0.01], [z2, belt(z2) + 0.01], 0.03, 0.022, RUBBER, s * (CX + 0.005));
    }
  }
  slab(p, [0.02, 1.33], [-1.13, 1.355], CX * 2 + 0.01, 0.04, paint); // techo
  for (const s of [-1, 1]) slab(p, [0.01, 1.318], [-1.12, 1.343], 0.06, 0.04, paint, s * (CX - 0.02));
  // ---- Detalles de chapa
  for (const x of [-0.72, 0.72]) slab(p, [0.56, belt(0.56) + 0.004], [1.85, 0.785], 0.012, 0.012, SEAM, x); // juntas del capó
  slab(p, [0.58, 0.868], [0.68, 0.866], 1.24, 0.014, BLACK); // rejilla al pie del parabrisas
  for (const x of [-0.7, 0.7]) slab(p, [TZ - 0.04, trunkY(TZ - 0.04) + 0.004], [-2.1, trunkY(-2.1) + 0.004], 0.012, 0.012, SEAM, x); // tapa del baúl
  for (const s of [-1, 1]) {
    const x = s * (SX + 0.004);
    // moldura cromada fina a la altura de las manijas, de punta a punta
    slab(p, [1.88, 0.72], [-2.12, 0.72], 0.01, 0.014, CHROME, x + s * 0.004);
    slab(p, [1.9, 0.55], [-2.14, 0.56], 0.01, 0.016, shade, x); // pliegue bajo
    // juntas de las puertas (la de atrás sigue el salto)
    part(p, B(0.012, belt(0.55) - 0.3, 0.012), SEAM, x, (belt(0.55) + 0.3) / 2, 0.55);
    part(p, B(0.012, belt(-0.53) - 0.3, 0.012), SEAM, x, (belt(-0.53) + 0.3) / 2, -0.53);
    part(p, B(0.012, belt(-1.25) - 0.62, 0.012), SEAM, x, (belt(-1.25) + 0.62) / 2, -1.25);
    slab(p, [-1.25, 0.62], [-1.05, 0.3], 0.012, 0.012, SEAM, x);
    part(p, B(0.015, 0.06, ZF - ZR - ARCH * 2 - 0.04), BLACK, x, 0.31, (ZF + ZR) / 2); // zócalo
    for (const z of [-0.32, -1.12]) part(p, B(0.03, 0.025, 0.13), CHROME, x + s * 0.01, 0.79, z); // manijas
    if (s < 0) part(p, new THREE.CylinderGeometry(0.045, 0.045, 0.012, 10).rotateZ(Math.PI / 2), CHROME, x - 0.004, 0.8, -1.85); // tanque
  }
  // ---- Trompa: parrilla negra a todo lo ancho con barras finas, marco cromado y los faros en las puntas
  part(p, B(1.52, 0.16, 0.02), 0x0b0b0c, 0, 0.622, 1.958);
  for (let k = 0; k < 4; k++) part(p, B(0.96, 0.008, 0.012), 0x55585c, 0, 0.575 + k * 0.032, 1.97);
  for (const y of [0.548, 0.698]) part(p, B(1.54, 0.012, 0.02), CHROME, 0, y, 1.971);
  part(p, B(0.06, 0.04, 0.02), CHROME, 0, 0.625, 1.975); // escudito al medio (sin marca)
  for (const s of [-1, 1]) {
    const pts = s > 0 ? HEAD : mirrorPts(HEAD);
    plate(p, pts.map(([x, y]) => [x + Math.sign(x) * (Math.abs(x) > 0.6 ? 0.012 : -0.012), y + (y > 0.62 ? 0.012 : -0.012)]), 1.966, CHROME, 0.012);
  }
  // Paragolpes cromados finos con puntas que envuelven
  for (const [z, y] of [[1.96, 0.46], [-2.2, 0.47]]) {
    part(p, B(BW + 0.02, 0.08, 0.07), CHROME, 0, y, z);
    for (const s of [-1, 1]) part(p, B(0.06, 0.08, 0.26), CHROME, s * (SX - 0.02), y, z - Math.sign(z) * 0.11);
    for (const s of [-1, 1]) part(p, B(0.05, 0.12, 0.05), RUBBER, s * 0.36, y - 0.01, z + Math.sign(z) * 0.035); // tacos
  }
  part(p, B(BW - 0.1, 0.1, 0.03), shade, 0, 0.36, 1.945); // faldón debajo del paragolpes
  // Patentes
  for (const [y, z] of [[0.36, 1.97], [0.66, -2.206]]) {
    part(p, B(0.42, 0.13, 0.012), 0xe8e8e8, 0, y, z);
    part(p, B(0.39, 0.105, 0.016), 0x111113, 0, y, z + Math.sign(z) * 0.004);
    for (let k = 0; k < 6; k++) part(p, B(0.03, 0.055, 0.018), 0xe8e8e8, -0.14 + k * 0.056 + (k > 2 ? 0.02 : 0), y, z + Math.sign(z) * 0.006);
  }
  // Espejo del piloto, antena y escape
  part(p, B(0.02, 0.02, 0.09), BLACK, 0.8, 0.92, 0.38);
  { const g = new THREE.CylinderGeometry(0.004, 0.006, 0.95, 4); g.rotateX(-0.12); part(p, g, CHROME, -0.72, 1.25, 1.35); }
  { const g = new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, -0.45, 0.24, -2.1); }
  // ---- Interior
  part(p, B(CX * 2 - 0.06, 0.12, 0.38), DASH, 0, 0.8, 0.32); // tablero
  part(p, B(0.4, 0.06, 0.1), DASH, 0.35, 0.885, 0.17); // capelina de los relojes
  for (const dx of [-0.075, 0.075]) part(p, new THREE.CylinderGeometry(0.052, 0.052, 0.022, 16).rotateX(Math.PI / 2 - 0.3), 0x2a2827, 0.35 + dx, 0.84, 0.12);
  part(p, B(0.28, 0.1, 0.05), 0x242120, -0.04, 0.76, 0.14); // radio y calefacción
  slab(p, [0.0, 1.31], [-1.12, 1.335], CX * 2 - 0.06, 0.012, LINER); // tapizado del techo
  for (const x of [0.35, -0.35]) { const v = B(0.4, 0.015, 0.16); v.rotateX(0.25); part(p, v, LINER, x, 1.29, -0.05); } // parasoles
  for (const s of [-1, 1]) {
    slab(p, [0.55, 0.88], [0.02, 1.32], 0.07, 0.06, LINER, s * (CX - 0.05)); // columnas A
    part(p, B(0.05, 0.4, 0.1), LINER, s * (CX - 0.04), 1.1, -0.53); // columnas B
    part(p, B(0.03, 0.56, 1.5), CLOTH_D, s * (SX - 0.08), 0.6, -0.25); // paneles de puerta
    part(p, B(0.07, 0.05, 0.38), 0x2c231d, s * (SX - 0.12), 0.7, -0.15);
  }
  for (const x of [0.35, -0.35]) { // butacas con respaldo alto
    part(p, B(0.48, 0.12, 0.5), CLOTH, x, 0.45, -0.52);
    const back = B(0.48, 0.66, 0.11); back.rotateX(0.2);
    part(p, back, CLOTH, x, 0.8, -0.82);
  }
  part(p, B(1.08, 0.13, 0.5), CLOTH, 0, 0.46, -1.3); // asiento trasero
  { const back = B(1.08, 0.52, 0.12); back.rotateX(0.27); part(p, back, CLOTH, 0, 0.75, -1.54); }
  part(p, B(0.2, 0.13, 0.6), 0x1d1b1a, 0.0, 0.42, -0.22); // túnel / consola
  part(p, B(0.08, 0.012, 0.2), 0x2a2a2c, 0.0, 0.49, -0.15); // guía del selector (P R N D 3 2)
  part(p, B(0.04, 0.03, 0.2), 0x141416, -0.02, 0.5, -0.45); // freno de mano
  return taper(mergeGeometries(p));
}

/** Volante de dos rayos, chico. Plano XY, eje z adelante. */
export function d1500SteeringWheel() {
  const p = [];
  part(p, new THREE.TorusGeometry(0.185, 0.015, 5, 20), 0x1a1817);
  for (const s of [-1, 1]) { const g = B(0.15, 0.028, 0.018); g.rotateZ(s * -0.22); part(p, g, 0x1a1817, s * 0.1, -0.015, 0); }
  part(p, B(0.1, 0.08, 0.045), 0x242120, 0, -0.01, 0);
  part(p, new THREE.CylinderGeometry(0.024, 0.03, 0.32, 12).rotateX(Math.PI / 2), 0x1a1817, 0, -0.015, 0.18);
  return mergeGeometries(p);
}

/** Relojes: velocímetro grande y, al lado, temperatura del agua (el 1500 no traía cuentavueltas). */
export const D1500_GAUGES = [
  { kind: 'speed', pos: [0.425, 0.84, 0.112], r: 0.048, min: 0, max: 180, step: 20, minor: 10, label: 'km/h', sweep: 4.4 },
  { kind: 'temp', pos: [0.275, 0.84, 0.112], r: 0.03, min: 40, max: 130, step: 45, minor: 15, red: 115, sweep: 1.7, marks: [[40, 'C'], [130, 'H']], label: '°C agua' },
];
export const D1500_GAUGE_TILT = 0.3;
export const D1500_TELLTALES = [['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['temp', 0xff2a1a], ['hand', 0xff2a1a], ['turnR', 0x3cff4a]];
export const D1500_TELL_POS = { x0: 0.4, dx: -0.0167, y: 0.892, z: 0.118, size: 0.0105 };
export const d1500GaugeTexture = r12GaugeTexture;

/** Selector de la automática en la consola: varilla corta con manija en T. Origen = el pie. */
export function d1500GearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.01, 0.012, 0.18, 6).translate(0, 0.09, 0), 0x2a2a2c);
  part(p, B(0.1, 0.035, 0.04).translate(0, 0.19, 0), 0x141416);
  part(p, B(0.02, 0.015, 0.02).translate(0.035, 0.212, 0), 0x8d9298); // botón de traba
  return mergeGeometries(p);
}
export const D1500_LEVER_BASE = [0.0, 0.49, -0.15];
// adelante/atrás según la posición: R adelante del todo, D al medio, 2 atrás (x = inclinación)
export const D1500_LEVER_POS = { '-1': [0, 0.3], 0: [0, 0.18], D: [0, 0.06], 3: [0, -0.06], 2: [0, -0.18] };
export const d1500Arm = r12Arm, d1500Hand = r12Hand;
export const D1500_WHEEL_HUB = [0.35, 0.83, -0.1], D1500_COLUMN_TILT = 0.42;

export function d1500Glass() {
  const p = [];
  const glass = 0x2c3a44;
  slab(p, [0.55, 0.87], [0.02, 1.33], CX * 2 - 0.02, 0.012, glass); // parabrisas
  slab(p, [-1.13, 1.345], [-1.58, 0.99], CX * 2 - 0.04, 0.012, glass); // luneta
  for (const w of [WIN_F, WIN_R]) extrude(p, w, CX * 2 - 0.01, glass);
  return taper(mergeGeometries(p));
}

/** Ópticas separadas: faros, traseros (posición + freno), retroceso y giros de cada lado. */
export function d1500Lights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR;
    const side = (pts) => (s > 0 ? pts : mirrorPts(pts));
    plate(head, side(HEAD), 1.975, 0xffffff);
    plate(amber, side(IND), 1.965, 0xc87a1a);
    plate(tail, side(rect(TAIL.x0, TAIL.x1, ...TAIL.red)), -2.208, 0xffffff);
    plate(amber, side(rect(TAIL.x0, TAIL.x1, ...TAIL.amber)), -2.209, 0xc87a1a);
    plate(rev, side(rect(TAIL.x0, TAIL.x1, ...TAIL.rev)), -2.21, 0xffffff);
  }
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

/** Rueda 5.60 × 13 con llanta de chapa y taza chica. Eje = x. */
export function d1500Wheel() {
  const p = [];
  const R = D1500_WHEEL_R, w = 0.072;
  const prof = [[0.165, -w], [0.225, -w - 0.006], [0.255, -w + 0.02], [R, -0.03], [R, 0.03], [0.255, w - 0.02], [0.225, w + 0.006], [0.165, w]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  part(p, new THREE.LatheGeometry(prof, 16), 0x1c1c1e);
  part(p, new THREE.CylinderGeometry(0.165, 0.165, 0.12, 12), 0x8a8f95);
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.09, 0.1, 0.02, 12), 0xb9bec4, 0, s * 0.065, 0);
    for (let k = 0; k < 4; k++) {
      const g = new THREE.CylinderGeometry(0.016, 0.016, 0.02, 6);
      g.translate(Math.cos((k / 4) * Math.PI * 2) * 0.135, s * 0.062, Math.sin((k / 4) * Math.PI * 2) * 0.135);
      part(p, g, 0x2a2c2f);
    }
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
