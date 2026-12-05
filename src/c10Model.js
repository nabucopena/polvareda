import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';
import { r12GaugeTexture, r12Arm, r12Hand } from './r12Model.js';
import { falconGearLever } from './falconModel.js';

// Chevrolet C-10 argentina de 1966 (General Motors Argentina, San Martín), low-poly, a escala real.
// Coordenadas del auto: +z adelante, +x izquierda (lado del piloto), y arriba; el origen es el piso
// debajo del centro de gravedad: eje delantero en z = +1,26, trasero en z = −1,66 (2,92 m entre ejes).
// Largo 4,91 m (z de −2,9 a +2,03 con paragolpes), ancho 2,0, alto 1,86 m, despeje 21 cm.
// Lo que la distingue (fotos de la 1964–66): trompa ancha y chata con el capó plano entre los
// guardabarros; parrilla ancha de barras horizontales con los dos faros redondos en las puntas;
// cabina con parabrisas plano y luneta grande; caja "Stepside": la caja angosta (paredes lisas por
// dentro) con los guardabarros traseros redondos por fuera, estribos adelante y atrás de ellos, y
// los faritos traseros redondos en los guardabarros.

export const C10_WHEEL_R = 0.36; // 6.50 × 16
const ZF = 1.26, ZR = -1.66, WC = C10_WHEEL_R, ARCH = 0.45;
const FW = 1.92; // ancho de la trompa (guardabarros delanteros)
const CABW = 1.78; // ancho de la cabina
const BEDW = 1.36; // ancho de la caja por fuera (1,26 por dentro)
const FZ = 1.98; // frente de la chapa
const CAB_F = 0.62, CAB_R = -0.96; // cabina
const BED_F = -1.04, BED_R = -2.84; // caja
const BELT = 1.25;

const CHROME = 0xc9ced3, BLACK = 0x18181a, RUBBER = 0x141416, SEAM = 0x2a2a2c, WOOD = 0x6e5236;
const DASH = 0x2c2a28, CLOTH = 0x5e4c3a, LINER = 0xb9b2a4;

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
function plate(list, pts, z, hex, thick = 0.02) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, z - thick / 2);
  return part(list, geo, hex);
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const mirrorPts = (pts) => pts.map(([x, y]) => [-x, y]).reverse();
function taper(geo) { // la cabina se angosta un poco arriba
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, (pos.getY(i) - 1.28) / 0.58));
    if (t > 0 && pos.getZ(i) < CAB_F + 0.05 && pos.getZ(i) > CAB_R - 0.05) pos.setX(i, pos.getX(i) * (1 - 0.08 * t));
  }
  pos.needsUpdate = true;
  return geo;
}
function arcPts(zc, r, a0, a1, n = 8) {
  const out = [];
  for (let k = 0; k <= n; k++) { const t = a0 + ((a1 - a0) * k) / n; out.push([zc + r * Math.cos(t), WC + r * Math.sin(t)]); }
  return out;
}

// Trompa (capó + guardabarros delanteros) y parte baja de la cabina, de costado
const FRONT = [[FZ, 0.55], [ZF + ARCH, 0.55], ...arcPts(ZF, ARCH, 0, Math.PI), [CAB_F, 0.55], [CAB_F, BELT], [CAB_F + 0.06, 1.2], [1.6, 1.18], [1.9, 1.16], [FZ, 1.12]];
const CAB_LOW = [[CAB_F, 0.5], [CAB_F, BELT], [CAB_R, BELT], [CAB_R, 0.5]];
const CABIN = [[CAB_F, BELT], [CAB_F - 0.03, 1.28], [0.2, 1.8], [0.12, 1.84], [-0.84, 1.86], [-0.92, 1.82], [CAB_R, 1.3], [CAB_R, BELT]];
const WIN = [[0.5, 1.32], [0.2, 1.74], [-0.5, 1.76], [-0.5, 1.32]];
const VENT = 0.36; // ventiletes: el parante a esta z
// Guardabarros trasero (por fuera de la caja), con el arco de la rueda
const RF_F = ZR + 0.56, RF_R = ZR - 0.62; // punta delantera y trasera del guardabarros
const RFENDER = [[RF_F, 0.58], [ZR + 0.42, 0.86], [ZR + 0.2, 0.99], [ZR - 0.2, 1.01], [ZR - 0.46, 0.93], [ZR - 0.6, 0.72], [RF_R, 0.5],
  [ZR - ARCH, WC], ...arcPts(ZR, ARCH, Math.PI, 0, 8), [ZR + ARCH, WC], [RF_F - 0.02, 0.5]];

export function c10Body(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.72).getHex();
  extrude(p, FRONT, FW, paint, { bevel: 0.025 });
  for (const s of [-1, 1]) extrude(p, CAB_LOW, 0.05, paint, { x: s * (CABW / 2 - 0.025) }); // puertas (la cabina es hueca)
  part(p, B(CABW, 0.6, 0.04), paint, 0, 0.85, CAB_R + 0.02); // pared de atrás de la cabina, abajo
  for (const s of [-1, 1]) {
    extrude(p, CABIN, 0.04, paint, { holes: [WIN], x: s * (CABW / 2 - 0.02) });
    extrude(p, CABIN, 0.02, LINER, { holes: [WIN], x: s * (CABW / 2 - 0.06) });
    for (let i = 0; i < WIN.length; i++) slab(p, WIN[i], WIN[(i + 1) % WIN.length], 0.04, 0.016, CHROME, s * (CABW / 2 - 0.004));
    slab(p, [VENT, 1.32], [VENT, 1.66], 0.03, 0.02, CHROME, s * (CABW / 2 - 0.004)); // parante del ventilete
    // guardabarros traseros por fuera de la caja
    extrude(p, RFENDER, 0.3, paint, { x: s * (BEDW / 2 + 0.15), bevel: 0.02 });
    // estribos entre la cabina y el guardabarros, y atrás del guardabarros
    part(p, B(0.28, 0.035, CAB_R - RF_F + 0.06), BLACK, s * (BEDW / 2 + 0.15), 0.52, (CAB_R + RF_F) / 2);
    part(p, B(0.26, 0.03, 0.2), BLACK, s * (BEDW / 2 + 0.15), 0.52, RF_R - 0.1);
    // pliegue a lo largo del guardabarros delantero y la puerta
    part(p, B(0.012, 0.03, FZ - CAB_F - 0.05), shade, s * (FW / 2 + 0.004), 1.0, (FZ + CAB_F) / 2);
    part(p, B(0.012, 0.03, CAB_F - CAB_R), shade, s * (CABW / 2 + 0.004), 1.0, (CAB_F + CAB_R) / 2);
    // juntas de la puerta y manija
    for (const z of [CAB_F - 0.06, -0.62]) part(p, B(0.012, BELT - 0.5, 0.012), SEAM, s * (CABW / 2 + 0.004), (BELT + 0.5) / 2, z);
    part(p, B(0.02, 0.025, 0.12), CHROME, s * (CABW / 2 + 0.012), BELT - 0.06, -0.52);
  }
  slab(p, [0.12, 1.84], [-0.86, 1.86], CABW - 0.04, 0.04, paint); // techo
  slab(p, [0.2, 1.8], [0.12, 1.84], CABW - 0.04, 0.035, paint);
  slab(p, [-0.86, 1.86], [-0.94, 1.82], CABW - 0.04, 0.035, paint);
  // cara de atrás de la cabina con la luneta (vidrio aparte)
  part(p, B(CABW - 0.06, 0.06, 0.03), paint, 0, 1.33, CAB_R + 0.03);
  for (const s of [-1, 1]) part(p, B(0.16, 0.5, 0.03), paint, s * (CABW / 2 - 0.1), 1.56, CAB_R + 0.03);
  part(p, B(CABW - 0.06, 0.07, 0.03), paint, 0, 1.79, CAB_R + 0.03);
  // juntas del capó
  for (const x of [-0.7, 0.7]) slab(p, [CAB_F + 0.08, 1.205], [1.92, 1.165], 0.012, 0.012, SEAM, x);
  // ---- caja: piso, paredes lisas, frente y portón
  part(p, B(BEDW, 0.05, BED_F - BED_R), WOOD, 0, 0.86, (BED_F + BED_R) / 2); // piso de tablas
  for (let k = -2; k <= 2; k++) part(p, B(0.03, 0.055, BED_F - BED_R), 0x9a9da2, k * 0.26, 0.865, (BED_F + BED_R) / 2); // flejes
  part(p, B(BEDW, 0.5, 0.2), BLACK, 0, 0.6, (BED_F + BED_R) / 2 + 0.6); // larguero/chasis debajo
  for (const s of [-1, 1]) {
    part(p, B(0.05, 0.48, BED_F - BED_R), paint, s * (BEDW / 2 - 0.025), 1.08, (BED_F + BED_R) / 2);
    part(p, B(0.08, 0.03, BED_F - BED_R), shade, s * (BEDW / 2 - 0.03), 1.33, (BED_F + BED_R) / 2); // borde
    part(p, B(0.06, 0.12, 0.06), shade, s * (BEDW / 2 - 0.03), 1.36, BED_R + 0.05); // postes del portón
  }
  part(p, B(BEDW, 0.48, 0.05), paint, 0, 1.08, BED_F - 0.025); // frente de la caja
  part(p, B(BEDW - 0.04, 0.46, 0.04), paint, 0, 1.08, BED_R + 0.02); // portón
  part(p, B(BEDW - 0.2, 0.02, 0.012), shade, 0, 1.2, BED_R); // nervio del portón
  // chasis a la vista entre la cabina y la caja y debajo
  part(p, B(0.9, 0.18, 4.6), 0x101010, 0, 0.45, -0.4);
  // ---- trompa: parrilla ancha de barras horizontales, con los faros en las puntas
  part(p, B(1.78, 0.36, 0.02), 0x0e0e0f, 0, 0.88, FZ + 0.02);
  for (let k = 0; k < 6; k++) part(p, B(1.72, 0.016, 0.016), CHROME, 0, 0.73 + k * 0.058, FZ + 0.032);
  part(p, B(1.8, 0.03, 0.03), CHROME, 0, 1.07, FZ + 0.03);
  part(p, B(1.8, 0.03, 0.03), CHROME, 0, 0.69, FZ + 0.03);
  part(p, B(0.012, 0.32, 0.016), CHROME, 0, 0.88, FZ + 0.034);
  for (const s of [-1, 1]) part(p, new THREE.CylinderGeometry(0.11, 0.11, 0.025, 16).rotateX(Math.PI / 2), CHROME, s * 0.72, 0.88, FZ + 0.035); // aros de los faros
  // paragolpes cromados
  part(p, B(FW + 0.04, 0.14, 0.1), CHROME, 0, 0.56, FZ + 0.07);
  part(p, B(BEDW + 0.5, 0.1, 0.09), CHROME, 0, 0.56, BED_R - 0.08);
  // patentes
  for (const [y, z] of [[0.56, FZ + 0.125], [0.82, BED_R - 0.02]]) {
    part(p, B(0.4, 0.12, 0.012), 0xe8e8e8, 0, y, z);
    part(p, B(0.37, 0.095, 0.016), 0x111113, 0, y, z + Math.sign(z) * 0.004);
    for (let k = 0; k < 6; k++) part(p, B(0.028, 0.05, 0.018), 0xe8e8e8, -0.13 + k * 0.052 + (k > 2 ? 0.02 : 0), y, z + Math.sign(z) * 0.006);
  }
  // espejo de brazo largo
  part(p, B(0.16, 0.015, 0.015), CHROME, 0.96, 1.3, 0.5);
  part(p, B(0.02, 0.12, 0.1), CHROME, 1.04, 1.36, 0.5);
  { const g = new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, -0.45, 0.32, -2.65); }
  for (const z of [ZF, ZR]) part(p, B(z > 0 ? 1.0 : 0.95, 0.5, ARCH * 2 + 0.02), 0x0e0e0f, 0, WC + 0.2, z); // pasaruedas
  // ---- interior
  part(p, B(CABW - 0.08, 0.26, 0.3), DASH, 0, 1.2, 0.45); // tablero de chapa
  part(p, B(CABW - 0.1, 0.03, 0.34), paint, 0, 1.34, 0.44); // tablero pintado del color de afuera, arriba
  part(p, B(0.5, 0.12, 0.02), 0x121212, 0.42, 1.27, 0.295); // fondo de los relojes
  slab(p, [0.13, 1.82], [-0.85, 1.84], CABW - 0.1, 0.012, LINER);
  for (const s of [-1, 1]) {
    slab(p, [CAB_F - 0.03, 1.28], [0.2, 1.8], 0.06, 0.06, paint, s * (CABW / 2 - 0.06)); // parantes del parabrisas
    part(p, B(0.03, 0.62, 1.05), DASH, s * (CABW / 2 - 0.05), 0.85, -0.05); // paneles de puerta (chapa)
  }
  part(p, B(1.55, 0.14, 0.52), CLOTH, 0, 0.78, -0.58); // banco corrido
  { const back = B(1.55, 0.55, 0.12); back.rotateX(0.16); part(p, back, CLOTH, 0, 1.1, -0.86); }
  for (let k = -3; k <= 3; k++) part(p, B(0.012, 0.145, 0.53), 0x4a3c2e, k * 0.2, 0.782, -0.58);
  part(p, B(CABW - 0.06, 0.04, 1.5), BLACK, 0, 0.52, -0.15); // piso de la cabina
  return taper(mergeGeometries(p));
}

/** Volante grande y finito de dos rayos (desmultiplicación alta: muchas vueltas). */
export function c10SteeringWheel() {
  const p = [], DARK = 0x1a1817, R = 0.22;
  part(p, new THREE.TorusGeometry(R, 0.013, 5, 26), DARK);
  for (const s of [-1, 1]) {
    const x1 = s * 0.05, y1 = -0.015, x2 = s * (R - 0.004) * Math.cos(-0.12), y2 = (R - 0.004) * Math.sin(-0.12);
    const L = Math.hypot(x2 - x1, y2 - y1), g = B(L, 0.024, 0.014);
    g.rotateZ(Math.atan2(y2 - y1, x2 - x1));
    part(p, g, DARK, (x1 + x2) / 2, (y1 + y2) / 2, 0);
  }
  part(p, new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12).rotateX(Math.PI / 2), 0x242120, 0, -0.01, 0);
  part(p, new THREE.CylinderGeometry(0.02, 0.02, 0.01, 10).rotateX(Math.PI / 2), CHROME, 0, -0.01, -0.022);
  part(p, new THREE.CylinderGeometry(0.03, 0.036, 0.42, 12).rotateX(Math.PI / 2), DARK, 0, -0.01, 0.23);
  return mergeGeometries(p);
}

// La de verdad tiene el velocímetro lineal; acá, uno redondo grande y la temperatura al lado
export const C10_GAUGES = [
  { kind: 'speed', pos: [0.42, 1.27, 0.288], r: 0.055, min: 0, max: 160, step: 20, minor: 10, label: 'km/h', sweep: 4.0 },
  { kind: 'temp', pos: [0.58, 1.27, 0.288], r: 0.03, min: 40, max: 130, step: 45, minor: 15, red: 115, sweep: 1.7, marks: [[40, 'C'], [130, 'H']], label: '°C agua' },
];
export const C10_GAUGE_TILT = 0.12;
export const C10_TELLTALES = [['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['temp', 0xff2a1a], ['hand', 0xff2a1a], ['turnR', 0x3cff4a]];
export const C10_TELL_POS = { x0: 0.3, dx: -0.02, y: 1.25, z: 0.29, size: 0.011 };
export const c10GaugeTexture = r12GaugeTexture;
export const c10GearLever = falconGearLever; // "tres en la columna"
export const C10_LEVER_BASE = [0.34, 1.17, 0.12];
export const C10_LEVER_POS = { '-1': [-0.12, 0.22], 0: [0, 0], 1: [-0.12, -0.22], 2: [0.12, 0.22], 3: [0.12, -0.22] };
export const c10Arm = r12Arm, c10Hand = r12Hand;
export const C10_WHEEL_HUB = [0.4, 1.2, 0.06], C10_COLUMN_TILT = 0.62; // volante de camión, bastante acostado

export function c10Glass() {
  const p = [], glass = 0x2c3a44;
  slab(p, [CAB_F - 0.02, 1.28], [0.2, 1.8], CABW - 0.12, 0.012, glass); // parabrisas
  part(p, B(CABW - 0.38, 0.4, 0.012), glass, 0, 1.56, CAB_R + 0.035); // luneta grande
  extrude(p, WIN, CABW - 0.03, glass);
  return taper(mergeGeometries(p));
}

export function c10Lights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR;
    part(head, new THREE.CylinderGeometry(0.09, 0.09, 0.02, 16).rotateX(Math.PI / 2), 0xffffff, s * 0.72, 0.88, FZ + 0.045);
    plate(amber, s > 0 ? rect(0.48, 0.74, 0.6, 0.8) : mirrorPts(rect(0.48, 0.74, 0.6, 0.8)), FZ + 0.04, 0xc87a1a); // giros en la parrilla
    // faritos traseros redondos en la cola de los guardabarros
    const tx = s * (BEDW / 2 + 0.15);
    part(tail, new THREE.CylinderGeometry(0.055, 0.055, 0.03, 12).rotateX(Math.PI / 2), 0xffffff, tx, 0.8, ZR - 0.585);
    part(amber, new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10).rotateX(Math.PI / 2), 0xc87a1a, tx, 0.66, ZR - 0.625);
    if (s < 0) part(rev, new THREE.CylinderGeometry(0.03, 0.03, 0.03, 10).rotateX(Math.PI / 2), 0xffffff, tx, 0.66, ZR - 0.627);
  }
  part(rev, B(0.01, 0.01, 0.01), 0x333333, 0, 0.4, ZR); // (para que no quede vacía)
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

/** Llanta de chapa de 16" con taza chica y cubierta 6.50 × 16 de camioneta. Eje = x. */
export function c10Wheel() {
  const p = [];
  const R = C10_WHEEL_R, w = 0.09;
  const prof = [[0.21, -w], [0.28, -w - 0.006], [0.33, -w + 0.02], [R, -0.04], [R, 0.04], [0.33, w - 0.02], [0.28, w + 0.006], [0.21, w]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  part(p, new THREE.LatheGeometry(prof, 16), 0x1c1c1e);
  part(p, new THREE.CylinderGeometry(0.21, 0.21, 0.16, 14), 0xc9c0a8); // llanta pintada (crema)
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.17, 0.17, 0.02, 14), 0xb8af98, 0, s * 0.078, 0);
    part(p, new THREE.CylinderGeometry(0.09, 0.1, 0.04, 12), CHROME, 0, s * 0.095, 0); // taza
    for (let k = 0; k < 6; k++) { // tuercas (para que se note que gira)
      const g = new THREE.CylinderGeometry(0.013, 0.013, 0.02, 6);
      g.translate(Math.cos((k / 6) * Math.PI * 2) * 0.13, s * 0.088, Math.sin((k / 6) * Math.PI * 2) * 0.13);
      part(p, g, 0x404040);
    }
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
