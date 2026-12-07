import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';
import { r12GaugeTexture, r12Arm, r12Hand } from './r12Model.js';

// IKA Torino 380 W cupé (Industrias Kaiser Argentina, Santa Isabel, 1967–), low-poly, a escala real.
// Coordenadas del auto: +z adelante, +x izquierda (lado del piloto), y arriba; el origen es el piso
// debajo del centro de gravedad: eje delantero en z = +1,225, trasero en z = −1,498 (2,723 m entre
// ejes). Largo 4,72 m (z de −2,57 a +2,16 con paragolpes), ancho 1,78 m, alto ~1,38 m.
// Lo que lo distingue: el cupé "hard-top" de dos puertas SIN parante del medio (carrocería retocada
// por Pininfarina), capó largo, cuatro faros redondos dentro de la parrilla ancha, techo que cae en
// una luneta larga hasta un baúl corto, la cadera del guardabarros trasero y los faros traseros
// horizontales a todo lo ancho.

export const TORINO_WHEEL_R = 0.326; // 7.35 × 15 (40,06 km/h cada 1000 rpm en 4ª con el 3,07)
const ZF = 1.225, ZR = -1.498, ARCH = 0.405, WC = TORINO_WHEEL_R;
const BW = 1.76;
const CX = 0.72;
const SX = BW / 2 + 0.01;

const CHROME = 0xc9ced3, BLACK = 0x18181a, RUBBER = 0x141416, SEAM = 0x2a2a2c;
const DASH = 0x221e1b, WOOD = 0x6b4426, CLOTH = 0x2b2726, CLOTH_D = 0x201d1c, LINER = 0xc9c2b4;

function extrude(list, pts, width, hex, { holes = [], bevel = 0, x = 0, steps = 1, warp = null } = {}) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const depth = Math.max(0.005, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, steps, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  if (warp) {
    const pos = geo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); warp(v); pos.setXYZ(i, v.x, v.y, v.z); }
    geo.computeVertexNormals();
  }
  geo.translate(x, 0, 0);
  return part(list, geo, hex);
}

function slab(list, [z1, y1], [z2, y2], width, thick, hex, x = 0) {
  const dz = z2 - z1, dy = y2 - y1, len = Math.hypot(dz, dy);
  return part(list, B(width, thick, len), hex, x, (y1 + y2) / 2, (z1 + z2) / 2, Math.atan2(-dy, dz));
}

function plate(list, pts, z, hex, thick = 0.02) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, z - thick / 2);
  return part(list, geo, hex);
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const disc = (cx, cy, r, n = 14) => Array.from({ length: n }, (_, k) => [cx + r * Math.cos((k / n) * Math.PI * 2), cy + r * Math.sin((k / n) * Math.PI * 2)]);
const clamp01 = (t) => Math.min(1, Math.max(0, t));

// Los costados se meten un poco arriba (la cabina se angosta hacia el techo)
function taper(geo) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * (1 - 0.12 * clamp01((pos.getY(i) - 0.88) / 0.48)));
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}
const HW = 0.88;
function hoodWarp(v) { // capó combado con las puntas redondeadas
  const u = Math.min(1, Math.abs(v.x) / HW);
  if (v.y > 0.78) v.y -= 0.03 * u ** 4 * clamp01((v.z - 0.6) / 0.35);
  if (v.z > 1.85) v.z -= 0.05 * u ** 6 * clamp01((v.z - 1.85) / 0.3);
}

function arch(zc) {
  const out = [];
  for (let k = 0; k <= 8; k++) { const t = (k / 8) * Math.PI; out.push([zc + ARCH * Math.cos(t), WC + ARCH * Math.sin(t)]); }
  return out;
}

// Cintura: recta y baja hasta la puerta; atrás sube en la "cadera" del guardabarros trasero
function belt(z) {
  if (z > -1.0) return 0.86;
  if (z > -1.45) return 0.86 + ((-1.0 - z) / 0.45) * 0.05;
  return 0.91 - ((-1.45 - z) / 1.0) * 0.03;
}
const BELT_Z = [0.58, 0.0, -1.0, -1.2, -1.45, -1.9, -2.2];
const TZ = -1.92; // pie de la luneta: el techo cae largo hasta el baúl corto
const trunkY = (z) => 0.9 - (TZ - z) * 0.08;
const CABIN = [[0.58, 0.86], [0.55, 0.885], [0.05, 1.3], [-0.05, 1.335], [-0.9, 1.35], [-1.12, 1.325], [-1.55, 1.08], [TZ, 0.9], [TZ, 0.86]];
// Ventanillas: la de la puerta grande y la trasera, sin parante entre las dos (sólo los vidrios)
const WIN_F = [[0.44, 0.9], [0.04, 1.27], [-0.86, 1.3], [-0.86, 0.9]];
const WIN_R = [[-0.9, 0.9], [-0.9, 1.3], [-1.08, 1.29], [-1.42, 1.06], [-1.48, 0.93]];
// Cuatro faros redondos dentro de la parrilla, dos por lado ([x, y], lado izquierdo)
const HEADS = [[0.53, 0.63], [0.72, 0.63]], HEAD_R = 0.072;
const TAIL = rect(0.36, 0.62, 0.84, 0.73); // traseros horizontales anchos
const mirrorPts = (pts) => pts.map(([x, y]) => [-x, y]).reverse();

/** Carrocería pintada + cromados + interior (una sola malla con colores por vértice). */
export function torinoBody(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.68).getHex();
  // Trompa: capó largo que baja hacia adelante, frente casi vertical
  extrude(p, [[2.12, 0.32], [ZF + ARCH, 0.31], ...arch(ZF), [0.58, 0.31], [0.58, 0.86], [0.62, 0.87], [1.2, 0.855], [1.7, 0.835], [2.05, 0.815], [2.12, 0.79], [2.13, 0.72], [2.13, 0.36]], BW, paint, { bevel: 0.02, steps: 12, warp: hoodWarp });
  // Baúl corto con la cola cortada y el panel de los faros
  extrude(p, [[-2.0, 0.31], [-2.5, 0.35], [-2.54, 0.5], [-2.54, 0.8], [-2.52, trunkY(-2.52)], [TZ, trunkY(TZ)], [TZ, 0.78], [-2.0, 0.68]], BW, paint, { bevel: 0.02 });
  // Costados: la puerta larga y el guardabarros trasero con la cadera
  for (const s of [-1, 1]) extrude(p, [[0.58, 0.31], ...BELT_Z.map((z) => [z, belt(z)]), [-2.2, 0.31], ...arch(ZR).reverse(), [ZR + ARCH, 0.31]], 0.05, paint, { x: s * (SX - 0.025) });
  for (const z of [ZF, ZR]) {
    part(p, B(1.1, 0.48, ARCH * 2 + 0.02), 0x0e0e0f, 0, WC + 0.15, z); // pasaruedas
    for (const s of [-1, 1]) {
      part(p, B(0.02, 0.5, ARCH * 2 + 0.02), 0x0e0e0f, s * 0.62, WC + 0.16, z);
      part(p, B(0.24, 0.03, ARCH * 2 + 0.02), 0x0e0e0f, s * 0.75, WC + ARCH + 0.01, z);
    }
  }
  part(p, B(BW - 0.08, 0.04, 2.6), BLACK, 0, 0.31, -0.6); // piso
  part(p, B(CX * 2 - 0.04, 0.03, 0.22), CLOTH_D, 0, 0.9, -1.8); // estante de la luneta
  // Cabina: costados con las ventanillas (sin parante), techo y canaletas
  for (const s of [-1, 1]) {
    extrude(p, CABIN, 0.04, paint, { holes: [WIN_F, WIN_R], x: s * CX });
    extrude(p, CABIN, 0.02, LINER, { holes: [WIN_F, WIN_R], x: s * (CX - 0.035) });
    for (const w of [WIN_F, WIN_R]) for (let i = 0; i < w.length; i++) { // marcos cromados (finos: es hard-top)
      const [a, b] = [w[i], w[(i + 1) % w.length]];
      if (a[1] < 0.92 && b[1] < 0.92) continue;
      slab(p, a, b, 0.03, 0.01, CHROME, s * (CX + 0.016));
    }
    slab(p, [0.0, 1.315], [-0.9, 1.335], 0.012, 0.018, SEAM, s * (CX + 0.016)); // canaleta
    for (let i = 0; i + 1 < BELT_Z.length - 2; i++) { // burlete cromado de la cintura
      const z1 = BELT_Z[i], z2 = BELT_Z[i + 1];
      slab(p, [z1, belt(z1) + 0.012], [z2, belt(z2) + 0.012], 0.03, 0.02, CHROME, s * (CX + 0.01));
    }
  }
  for (const s of [-1, 1]) part(p, B(SX - CX + 0.02, 0.025, 1.58), paint, (s * (SX + CX)) / 2, 0.86, -0.21); // hombro sobre la puerta
  slab(p, [0.05, 1.31], [-0.9, 1.35], CX * 2 + 0.01, 0.04, paint); // techo
  slab(p, [-0.88, 1.35], [-1.13, 1.325], CX * 2 + 0.01, 0.04, paint);
  // parantes de atrás anchos a los costados de la luneta (la luneta queda al medio, a la vista)
  for (const sx of [-1, 1]) slab(p, [-1.1, 1.33], [TZ + 0.02, 0.9], 0.07, 0.035, paint, sx * (CX - 0.025));
  slab(p, [-1.1, 1.333], [-1.16, 1.31], CX * 2 + 0.01, 0.03, paint); // borde del techo sobre la luneta
  // ---- Detalles de chapa
  for (const x of [-0.8, 0.8]) slab(p, [0.62, 0.874], [2.05, 0.8], 0.012, 0.012, SEAM, x); // juntas del capó
  slab(p, [0.59, 0.88], [0.69, 0.875], 1.38, 0.016, BLACK); // rejilla al pie del parabrisas
  for (const x of [-0.78, 0.78]) slab(p, [TZ - 0.04, trunkY(TZ - 0.04) + 0.004], [-2.48, trunkY(-2.48) + 0.004], 0.012, 0.012, SEAM, x); // tapa del baúl
  for (const s of [-1, 1]) {
    const x = s * (SX + 0.004);
    slab(p, [2.1, 0.62], [-2.5, 0.64], 0.012, 0.02, CHROME, x + s * 0.004); // moldura cromada de punta a punta
    slab(p, [2.1, 0.79], [-1.0, 0.8], 0.01, 0.016, shade, x); // pliegue alto
    for (const z of [0.58, -1.05]) part(p, B(0.012, belt(z) - 0.32, 0.012), SEAM, x, (belt(z) + 0.32) / 2, z); // la puerta larga
    part(p, B(0.015, 0.06, ZF - ZR - ARCH * 2 - 0.04), BLACK, x, 0.33, (ZF + ZR) / 2); // zócalo
    part(p, B(0.025, 0.03, 0.14), CHROME, x + s * 0.008, 0.8, -0.85); // manija
    part(p, B(0.014, 0.035, 0.12), CHROME, x + s * 0.006, 0.72, 1.85); // insignia "380 W" en el guardabarros
  }
  // ---- Trompa: parrilla ancha de barras horizontales con los cuatro faros redondos adentro
  part(p, B(1.62, 0.2, 0.02), 0x0b0b0c, 0, 0.63, 2.142);
  for (let k = 0; k < 6; k++) part(p, B(0.6, 0.008, 0.012), 0x8d9298, 0, 0.555 + k * 0.03, 2.154);
  for (const y of [0.525, 0.735]) part(p, B(1.64, 0.014, 0.02), CHROME, 0, y, 2.156);
  for (const x of [-0.81, 0.81]) part(p, B(0.014, 0.22, 0.02), CHROME, x, 0.63, 2.156);
  part(p, B(0.08, 0.06, 0.02), 0xb03020, 0, 0.63, 2.16); // escudito rojo al medio (sin marca)
  for (const s of [-1, 1]) for (const [hx, hy] of HEADS) plate(p, disc(s * hx, hy, HEAD_R + 0.013), 2.15, CHROME, 0.012); // aros cromados
  // Paragolpes cromados finos que envuelven las esquinas
  for (const [z, y] of [[2.16, 0.43], [-2.58, 0.44]]) {
    part(p, B(BW + 0.03, 0.09, 0.07), CHROME, 0, y, z);
    for (const s of [-1, 1]) part(p, B(0.07, 0.09, 0.32), CHROME, s * (SX - 0.02), y, z - Math.sign(z) * 0.14);
  }
  part(p, B(BW - 0.14, 0.13, 0.012), 0xb9bec4, 0, 0.675, -2.566); // panel cromado entre los traseros
  // Faros antiniebla de iodo debajo del paragolpes (venían de fábrica)
  for (const s of [-1, 1]) { part(p, new THREE.CylinderGeometry(0.055, 0.055, 0.06, 12).rotateX(Math.PI / 2), BLACK, s * 0.42, 0.33, 2.12); }
  // Patentes
  for (const [y, z] of [[0.33, 2.17], [0.53, -2.572]]) {
    part(p, B(0.42, 0.13, 0.012), 0xe8e8e8, 0, y, z);
    part(p, B(0.39, 0.105, 0.016), 0x111113, 0, y, z + Math.sign(z) * 0.004);
    for (let k = 0; k < 6; k++) part(p, B(0.03, 0.055, 0.018), 0xe8e8e8, -0.14 + k * 0.056 + (k > 2 ? 0.02 : 0), y, z + Math.sign(z) * 0.006);
  }
  // Espejo, antena y doble escape
  part(p, B(0.02, 0.02, 0.1), CHROME, 0.88, 0.94, 0.4);
  { const g = new THREE.CylinderGeometry(0.004, 0.006, 0.95, 4); g.rotateX(-0.12); part(p, g, CHROME, -0.8, 1.25, 1.5); }
  for (const x of [-0.42, -0.55]) { const g = new THREE.CylinderGeometry(0.028, 0.028, 0.24, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, x, 0.25, -2.45); }
  // ---- Interior: tablero enchapado en madera, butacas y consola con la palanca al piso
  part(p, B(SX * 2 - 0.18, 0.14, 0.4), DASH, 0, 0.8, 0.34); // tablero
  part(p, B(SX * 2 - 0.22, 0.1, 0.012), WOOD, 0, 0.8, 0.135); // enchapado de madera
  part(p, B(0.46, 0.07, 0.13), DASH, 0.38, 0.89, 0.19); // capelina de los relojes
  part(p, B(0.44, 0.12, 0.02), 0x141210, 0.38, 0.82, 0.14);
  slab(p, [0.0, 1.31], [-0.9, 1.33], CX * 2 - 0.06, 0.012, LINER); // tapizado del techo
  for (const x of [0.38, -0.38]) { const v = B(0.42, 0.015, 0.16); v.rotateX(0.25); part(p, v, LINER, x, 1.29, -0.06); }
  for (const s of [-1, 1]) {
    slab(p, [0.55, 0.9], [0.04, 1.31], 0.06, 0.05, LINER, s * (CX - 0.05)); // columnas A (finas)
    part(p, B(0.03, 0.56, 1.5), CLOTH_D, s * (SX - 0.08), 0.6, -0.2); // paneles de las puertas largas
    part(p, B(0.07, 0.05, 0.4), 0x2c231d, s * (SX - 0.12), 0.7, -0.15);
  }
  for (const x of [0.38, -0.38]) { // butacas
    part(p, B(0.5, 0.13, 0.52), CLOTH, x, 0.45, -0.62);
    const back = B(0.5, 0.64, 0.12); back.rotateX(0.22); part(p, back, CLOTH, x, 0.8, -0.93);
  }
  part(p, B(1.3, 0.13, 0.48), CLOTH, 0, 0.45, -1.5); // asiento trasero
  { const back = B(1.3, 0.5, 0.12); back.rotateX(0.35); part(p, back, CLOTH, 0, 0.72, -1.76); }
  part(p, B(0.22, 0.15, 0.7), 0x1a1918, 0, 0.42, -0.3); // consola
  part(p, B(0.12, 0.012, 0.14), 0x101010, 0, 0.5, -0.18); // fuelle
  return taper(mergeGeometries(p));
}

/** Volante de tres rayos con aro de madera. Plano XY, eje z adelante. */
export function torinoSteeringWheel() {
  const p = [], R = 0.19;
  part(p, new THREE.TorusGeometry(R, 0.015, 5, 24), WOOD);
  { const g = B(0.024, R - 0.05, 0.012); part(p, g, 0xa8adb2, 0, -0.025 - (R - 0.05) / 2, 0); }
  for (const s of [-1, 1]) { const g = B(R - 0.05, 0.024, 0.012); part(p, g, 0xa8adb2, s * (0.025 + (R - 0.05) / 2), -0.01, 0); }
  part(p, B(0.1, 0.07, 0.04), 0x242120, 0, -0.02, 0);
  part(p, new THREE.CylinderGeometry(0.026, 0.032, 0.36, 12).rotateX(Math.PI / 2), 0x1a1817, 0, -0.01, 0.2);
  return mergeGeometries(p);
}

/** Relojes: velocímetro y cuentavueltas grandes; al medio temperatura (aceite y nafta no se ven). */
export const TORINO_GAUGES = [
  { kind: 'rpm', pos: [0.465, 0.83, 0.122], r: 0.052, min: 0, max: 6, step: 1, minor: 0.5, red: 5, label: 'x1000 rpm', sweep: 4.2 },
  { kind: 'speed', pos: [0.295, 0.83, 0.122], r: 0.052, min: 0, max: 220, step: 20, minor: 10, label: 'km/h', sweep: 4.2 },
  { kind: 'temp', pos: [0.38, 0.805, 0.122], r: 0.022, min: 40, max: 130, step: 45, minor: 15, red: 115, sweep: 1.7, marks: [[40, 'C'], [130, 'H']], label: '°C agua' },
];
export const TORINO_GAUGE_TILT = 0.15;
export const TORINO_TELLTALES = [['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['temp', 0xff2a1a], ['hand', 0xff2a1a], ['turnR', 0x3cff4a]];
export const TORINO_TELL_POS = { x0: 0.53, dx: -0.02, y: 0.88, z: 0.122, size: 0.011 };
export const torinoGaugeTexture = r12GaugeTexture;

/** Palanca de la ZF de cuatro al piso, en la consola. Origen = el pie. */
export function torinoGearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.009, 0.011, 0.28, 6).translate(0, 0.14, 0), 0x2a2a2c);
  part(p, new THREE.SphereGeometry(0.027, 8, 6).translate(0, 0.29, 0), WOOD);
  return mergeGeometries(p);
}
export const TORINO_LEVER_BASE = [0.0, 0.5, -0.18];
export const torinoArm = r12Arm, torinoHand = r12Hand;
export const TORINO_WHEEL_HUB = [0.38, 0.84, -0.06], TORINO_COLUMN_TILT = 0.45;

export function torinoGlass() {
  const p = [];
  const glass = 0x2c3a44;
  slab(p, [0.55, 0.885], [0.05, 1.3], CX * 2 - 0.02, 0.012, glass); // parabrisas
  slab(p, [-1.13, 1.32], [TZ + 0.03, 0.91], CX * 2 - 0.1, 0.012, glass); // luneta larga
  for (const w of [WIN_F, WIN_R]) extrude(p, w, CX * 2 - 0.01, glass);
  return taper(mergeGeometries(p));
}

/** Ópticas separadas: faros, traseros (posición + freno), retroceso y giros de cada lado. */
export function torinoLights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR;
    const side = (pts) => (s > 0 ? pts : mirrorPts(pts));
    for (const [hx, hy] of HEADS) plate(head, disc(s * hx, hy, HEAD_R), 2.158, 0xffffff);
    plate(amber, side(rect(0.62, 0.4, 0.8, 0.45)), 2.15, 0xc87a1a); // giros debajo del paragolpes
    part(amber, B(0.02, 0.05, 0.12), 0xc87a1a, s * 0.875, 0.6, 1.98); // al costado
    plate(tail, side(rect(0.5, 0.62, 0.84, 0.73)), -2.574, 0xffffff);
    plate(amber, side(rect(0.4, 0.62, 0.5, 0.73)), -2.575, 0xc87a1a);
    plate(rev, side(rect(0.34, 0.62, 0.4, 0.73)), -2.576, 0xffffff);
  }
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

/** Rueda 7.35 × 15 con taza cromada grande y aro. Eje = x. */
export function torinoWheel() {
  const p = [];
  const R = TORINO_WHEEL_R, w = 0.09;
  const prof = [[0.2, -w], [0.26, -w - 0.006], [0.3, -w + 0.02], [R, -0.035], [R, 0.035], [0.3, w - 0.02], [0.26, w + 0.006], [0.2, w]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  part(p, new THREE.LatheGeometry(prof, 16), 0x1c1c1e);
  part(p, new THREE.CylinderGeometry(0.2, 0.2, 0.16, 14), 0x7d8288);
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.17, 0.18, 0.02, 14), CHROME, 0, s * 0.08, 0); // taza
    part(p, new THREE.CylinderGeometry(0.05, 0.05, 0.022, 10), 0xb03020, 0, s * 0.088, 0); // centro rojo
    for (let k = 0; k < 6; k++) { // aletas (para que se note que gira)
      const g = B(0.1, 0.012, 0.016); g.rotateY((k / 6) * Math.PI); g.translate(0, s * 0.09, 0);
      part(p, g, 0x8d9298);
    }
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
