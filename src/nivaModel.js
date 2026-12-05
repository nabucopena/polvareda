import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';
import { r12GaugeTexture, r12Arm, r12Hand } from './r12Model.js';

// Lada Niva 1600 (VAZ-2121), low-poly, a escala real.
// Coordenadas del auto: +z adelante, +x izquierda (lado del piloto), y arriba; el origen es el piso
// debajo del centro de gravedad: eje delantero en z = +0,99, trasero en z = −1,21 (2,20 m entre ejes).
// Largo 3,74 m (z de −2,03 a +1,75 con paragolpes), ancho 1,68, alto 1,64 m, despeje 22 cm.
// Lo que lo distingue (fotos): una caja corta y alta de tres puertas; capó chato; parrilla negra de
// barras horizontales de lado a lado con los faros redondos metidos en marcos cuadrados en las
// puntas y los giros abajo; guardabarros con los arcos marcados; parabrisas bastante parado; techo
// chato y largo; ventanilla de atrás grande con la punta de arriba redondeada; portón trasero casi
// vertical con los faros abajo, en las esquinas; paragolpes de caño cromado.

export const NIVA_WHEEL_R = 0.335; // 175/80 R16
const ZF = 0.99, ZR = -1.21, ARCH = 0.4, WC = NIVA_WHEEL_R;
const BW = 1.66; // ancho de carrocería
const SX = BW / 2 + 0.01;
const CX = 0.8; // costados de la cabina: el Niva casi no se angosta arriba
const BELT = 1.0;
const FZ = 1.7, RZ = -2.0; // frente y cola de la chapa

const CHROME = 0xc9ced3, BLACK = 0x18181a, RUBBER = 0x141416, SEAM = 0x2a2a2c;
const DASH = 0x1e1e20, CLOTH = 0x55524c, CLOTH_D = 0x403e3a, LINER = 0xbdb8ac;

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
// apenas se angosta arriba de la cintura
function taper(geo) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, (pos.getY(i) - 1.0) / 0.64));
    if (t > 0) pos.setX(i, pos.getX(i) * (1 - 0.06 * t));
  }
  pos.needsUpdate = true;
  return geo;
}
function arch(zc) {
  const out = [];
  for (let k = 0; k <= 8; k++) { const t = (k / 8) * Math.PI; out.push([zc + ARCH * Math.cos(t), WC + ARCH * Math.sin(t)]); }
  return out;
}

// Perfil de costado (z, y)
// trompa (maciza) y costados de la cabina (la cabina es hueca: si no, desde adentro se ve la tapa)
const LOWER = [[FZ, 0.42], [ZF + ARCH, 0.42], ...arch(ZF), [0.56, 0.42], [0.56, BELT], [0.6, 1.05], [1.3, 1.045], [1.62, 1.03], [FZ, 0.99], [FZ + 0.01, 0.6]];
const SIDE = [[0.57, 0.42], [ZR + ARCH, 0.4], ...arch(ZR), [RZ, 0.42], [RZ - 0.02, 0.5], [RZ - 0.02, BELT], [0.57, BELT]];
const CABIN = [[0.6, BELT], [0.56, 1.05], [0.06, 1.6], [-0.02, 1.625], [-1.72, 1.63], [-1.8, 1.6], [RZ + 0.02, 1.06], [RZ + 0.02, BELT]];
const WIN_F = [[0.47, 1.08], [0.1, 1.53], [-0.55, 1.545], [-0.55, 1.08]];
const WIN_R = [[-0.66, 1.08], [-0.66, 1.545], [-1.48, 1.55], [-1.6, 1.5], [-1.74, 1.12], [-1.74, 1.08]];
// Ópticas vistas de frente
const HEAD_C = [0.6, 0.83], HEAD_R = 0.085;
const IND = rect(0.52, 0.6, 0.72, 0.67); // giros abajo de los faros
const TAIL = rect(0.5, 0.6, 0.78, 0.76); // traseros en las esquinas de abajo

export function nivaBody(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.72).getHex();
  extrude(p, LOWER, BW, paint, { bevel: 0.025 });
  for (const s of [-1, 1]) extrude(p, SIDE, 0.05, paint, { x: s * (BW / 2 - 0.025) });
  part(p, B(BW, BELT - 0.42, 0.04), paint, 0, (BELT + 0.42) / 2, RZ - 0.02); // cola, abajo del portón
  // arcos marcados (el reborde de los guardabarros)
  for (const z of [ZF, ZR]) for (const s of [-1, 1]) {
    const pts = arch(z);
    for (let i = 0; i < pts.length - 1; i++) slab(p, pts[i], pts[i + 1], 0.05, 0.05, shade, s * (SX + 0.01));
  }
  for (const z of [ZF, ZR]) { // pasaruedas
    part(p, B(1.0, 0.5, ARCH * 2 + 0.02), 0x0e0e0f, 0, WC + 0.18, z);
    for (const s of [-1, 1]) part(p, B(0.02, 0.5, ARCH * 2), 0x0e0e0f, s * 0.6, WC + 0.18, z);
  }
  part(p, B(BW - 0.08, 0.04, 3.4), BLACK, 0, 0.42, -0.2); // piso
  for (const s of [-1, 1]) {
    extrude(p, CABIN, 0.04, paint, { holes: [WIN_F, WIN_R], x: s * CX });
    extrude(p, CABIN, 0.02, LINER, { holes: [WIN_F, WIN_R], x: s * (CX - 0.035) });
    for (const w of [WIN_F, WIN_R]) for (let i = 0; i < w.length; i++) { // burletes negros
      const [a, b] = [w[i], w[(i + 1) % w.length]];
      slab(p, a, b, 0.045, 0.018, RUBBER, s * (CX + 0.012));
    }
    slab(p, [-0.02, 1.61], [-1.72, 1.615], 0.014, 0.022, SEAM, s * (CX + 0.016)); // canaleta
    part(p, B(SX - CX + 0.02, 0.02, 0.58 - RZ), paint, (s * (SX + CX)) / 2, BELT, (0.58 + RZ) / 2); // hombro arriba de la puerta
  }
  slab(p, [0.06, 1.6], [-0.02, 1.625], CX * 2 + 0.01, 0.035, paint);
  slab(p, [-0.02, 1.625], [-1.72, 1.635], CX * 2 + 0.01, 0.04, paint); // techo chato
  slab(p, [-1.72, 1.635], [-1.82, 1.6], CX * 2 + 0.01, 0.04, paint);
  // marco del portón alrededor de la luneta
  for (const s of [-1, 1]) slab(p, [-1.81, 1.58], [RZ + 0.01, 1.06], 0.08, 0.03, paint, s * (CX - 0.04));
  slab(p, [RZ + 0.01, 1.04], [RZ + 0.01, 1.1], CX * 2 - 0.04, 0.04, paint);
  // ---- detalles de chapa
  for (const s of [-1, 1]) {
    const x = s * (SX + 0.004);
    for (const z of [0.6, -0.6]) part(p, B(0.012, BELT - 0.42, 0.012), SEAM, x, (BELT + 0.42) / 2, z); // puerta
    part(p, B(0.014, 0.03, 0.12), BLACK, x + s * 0.006, BELT - 0.07, -0.42); // manija
    part(p, B(0.012, 0.025, 3.2), shade, x, 0.86, -0.15); // nervio a lo largo del costado
    part(p, B(0.03, 0.06, ZF - ZR - ARCH * 2 - 0.06), BLACK, x - s * 0.01, 0.45, (ZF + ZR) / 2); // zócalo
    if (s < 0) part(p, new THREE.CylinderGeometry(0.045, 0.045, 0.012, 10).rotateZ(Math.PI / 2), SEAM, x - 0.004, 0.86, -1.72); // tapa del tanque
  }
  for (const x of [-0.6, 0.6]) slab(p, [0.62, 1.055], [1.62, 1.04], 0.012, 0.012, SEAM, x); // juntas del capó
  part(p, B(0.5, 0.012, 0.9), shade, 0, 1.054, 1.1); // el capó levantado al medio
  slab(p, [0.58, 1.06], [0.68, 1.058], 1.3, 0.016, BLACK); // rejilla al pie del parabrisas
  // ---- trompa: parrilla negra de barras horizontales de lado a lado
  part(p, B(1.5, 0.22, 0.02), 0x0b0b0c, 0, 0.83, FZ + 0.025);
  for (let k = 0; k < 5; k++) part(p, B(0.86, 0.016, 0.014), 0x3a3a3c, 0, 0.75 + k * 0.04, FZ + 0.035);
  part(p, B(0.08, 0.05, 0.02), CHROME, 0, 0.83, FZ + 0.045); // escudito (sin marca)
  for (const s of [-1, 1]) { // marcos cuadrados cromados de los faros
    const cx = s * HEAD_C[0];
    part(p, B(0.24, 0.24, 0.02), CHROME, cx, HEAD_C[1], FZ + 0.03);
    part(p, B(0.21, 0.21, 0.02), 0x111113, cx, HEAD_C[1], FZ + 0.036);
  }
  // paragolpes de caño cromado con tacos negros
  for (const [z, y, w] of [[FZ + 0.06, 0.52, BW - 0.04], [RZ - 0.07, 0.5, BW - 0.04]]) {
    part(p, B(w, 0.09, 0.07), CHROME, 0, y, z);
    for (const s of [-1, 1]) part(p, B(0.07, 0.09, 0.2), CHROME, s * (w / 2 - 0.03), y, z - Math.sign(z) * 0.09);
    for (const s of [-1, 1]) part(p, B(0.08, 0.13, 0.06), RUBBER, s * 0.32, y, z + Math.sign(z) * 0.04);
  }
  // patentes
  for (const [y, z] of [[0.52, FZ + 0.11], [0.68, RZ - 0.05]]) {
    part(p, B(0.4, 0.12, 0.012), 0xe8e8e8, 0, y, z);
    part(p, B(0.37, 0.095, 0.016), 0x111113, 0, y, z + Math.sign(z) * 0.004);
    for (let k = 0; k < 6; k++) part(p, B(0.028, 0.05, 0.018), 0xe8e8e8, -0.13 + k * 0.052 + (k > 2 ? 0.02 : 0), y, z + Math.sign(z) * 0.006);
  }
  part(p, B(0.03, 0.03, 0.12), BLACK, 0.85, 1.12, 0.42); // espejo exterior
  { const g = new THREE.CylinderGeometry(0.026, 0.026, 0.24, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, -0.5, 0.36, -1.95); }
  // ---- interior
  part(p, B(CX * 2 - 0.04, 0.2, 0.36), DASH, 0, 1.0, 0.4); // tablero
  part(p, B(0.42, 0.07, 0.14), DASH, 0.36, 1.145, 0.25); // capelina de los relojes
  part(p, B(0.38, 0.12, 0.02), 0x111111, 0.36, 1.06, 0.205);
  slab(p, [0.03, 1.59], [-1.72, 1.6], CX * 2 - 0.06, 0.012, LINER); // tapizado del techo
  for (const x of [0.38, -0.38]) { const v = B(0.34, 0.015, 0.13); v.rotateX(0.12); part(p, v, LINER, x, 1.578, 0.03); }
  for (const s of [-1, 1]) {
    slab(p, [0.56, 1.06], [0.06, 1.59], 0.06, 0.06, LINER, s * (CX - 0.05)); // columnas A
    part(p, B(0.03, 0.55, 1.1), CLOTH_D, s * (SX - 0.08), 0.75, 0.0); // paneles de puerta
    // butacas separadas adelante
    part(p, B(0.5, 0.12, 0.5), CLOTH, s * 0.36, 0.62, -0.5);
    { const back = B(0.5, 0.62, 0.11); back.rotateX(0.18); part(p, back, CLOTH, s * 0.36, 0.97, -0.8); }
    part(p, B(0.3, 0.16, 0.08), CLOTH, s * 0.36, 1.36, -0.86); // apoyacabezas
  }
  part(p, B(1.3, 0.12, 0.48), CLOTH, 0, 0.6, -1.32); // banco de atrás
  { const back = B(1.3, 0.55, 0.11); back.rotateX(0.2); part(p, back, CLOTH, 0, 0.92, -1.58); }
  part(p, B(0.28, 0.14, 1.1), DASH, 0, 0.5, -0.05); // túnel con las palancas
  part(p, B(0.012, 0.22, 0.012), 0x111111, 0.1, 0.65, -0.05); // palanca de la reductora
  part(p, new THREE.SphereGeometry(0.022, 6, 5), 0x111111, 0.1, 0.77, -0.05);
  part(p, B(0.012, 0.18, 0.012), 0x111111, 0.12, 0.62, -0.14); // palanca del bloqueo del central
  part(p, new THREE.SphereGeometry(0.018, 6, 5), 0xc23a1a, 0.12, 0.72, -0.14);
  return taper(mergeGeometries(p));
}

/** Volante negro de dos rayos con la maza ancha (bocina). */
export function nivaSteeringWheel() {
  const p = [], DARK = 0x161616, R = 0.19;
  part(p, new THREE.TorusGeometry(R, 0.015, 5, 22), DARK);
  for (const s of [-1, 1]) {
    const x1 = s * 0.06, y1 = -0.02, x2 = s * (R - 0.004) * Math.cos(-0.35), y2 = (R - 0.004) * Math.sin(-0.35);
    const L = Math.hypot(x2 - x1, y2 - y1), g = B(L, 0.035, 0.016);
    g.rotateZ(Math.atan2(y2 - y1, x2 - x1));
    part(p, g, DARK, (x1 + x2) / 2, (y1 + y2) / 2, 0);
  }
  part(p, B(0.14, 0.09, 0.045), 0x202020, 0, -0.02, 0);
  part(p, new THREE.CylinderGeometry(0.028, 0.034, 0.34, 12).rotateX(Math.PI / 2), DARK, 0, -0.01, 0.19);
  return mergeGeometries(p);
}

export const NIVA_GAUGES = [
  { kind: 'speed', pos: [0.42, 1.06, 0.193], r: 0.048, min: 0, max: 160, step: 20, minor: 10, label: 'km/h', sweep: 4.2 },
  { kind: 'rpm', pos: [0.29, 1.06, 0.193], r: 0.04, min: 0, max: 7, step: 1, minor: 0.5, red: 6, label: 'x1000 rpm', sweep: 4.2 },
  { kind: 'temp', pos: [0.53, 1.06, 0.193], r: 0.022, min: 40, max: 130, step: 45, minor: 15, red: 115, sweep: 1.7, marks: [[40, 'C'], [130, 'H']], label: '°C agua' },
];
export const NIVA_GAUGE_TILT = 0.2;
export const NIVA_TELLTALES = [['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['temp', 0xff2a1a], ['hand', 0xff2a1a], ['turnR', 0x3cff4a]];
export const NIVA_TELL_POS = { x0: 0.47, dx: -0.02, y: 1.115, z: 0.195, size: 0.011 };
export const nivaGaugeTexture = r12GaugeTexture;

/** Palanca de cambios larga, al piso, con pomo negro. Origen = el pie. */
export function nivaGearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.008, 0.011, 0.36, 6).translate(0, 0.18, 0), 0x1a1a1a);
  part(p, new THREE.SphereGeometry(0.026, 8, 6).translate(0, 0.37, 0), 0x0d0d0d);
  part(p, new THREE.CylinderGeometry(0.05, 0.06, 0.05, 8).translate(0, 0.02, 0), 0x111111); // fuelle
  return mergeGeometries(p);
}
export const NIVA_LEVER_BASE = [0.02, 0.57, 0.08];
export const nivaArm = r12Arm, nivaHand = r12Hand;
export const NIVA_WHEEL_HUB = [0.36, 1.1, -0.02], NIVA_COLUMN_TILT = 0.5; // volante parado, de camioneta

export function nivaGlass() {
  const p = [], glass = 0x2c3a44;
  slab(p, [0.56, 1.05], [0.06, 1.6], CX * 2 - 0.03, 0.012, glass); // parabrisas
  slab(p, [-1.8, 1.58], [RZ + 0.025, 1.1], CX * 2 - 0.16, 0.012, glass); // luneta del portón
  for (const w of [WIN_F, WIN_R]) extrude(p, w, CX * 2 - 0.01, glass);
  return taper(mergeGeometries(p));
}

export function nivaLights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR;
    const side = (pts) => (s > 0 ? pts : mirrorPts(pts));
    part(head, new THREE.CylinderGeometry(HEAD_R, HEAD_R, 0.02, 14).rotateX(Math.PI / 2), 0xffffff, s * HEAD_C[0], HEAD_C[1], FZ + 0.05);
    plate(amber, side(IND), FZ + 0.03, 0xc87a1a);
    part(amber, B(0.02, 0.05, 0.1), 0xc87a1a, s * (SX + 0.005), 0.72, 1.45); // repetidor en el guardabarros
    plate(tail, side(rect(0.6, 0.6, 0.78, 0.76)), RZ - 0.052, 0xffffff);
    plate(amber, side(rect(0.52, 0.68, 0.6, 0.76)), RZ - 0.053, 0xc87a1a);
    plate(rev, side(rect(0.52, 0.6, 0.6, 0.68)), RZ - 0.054, 0xffffff);
  }
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

/** Llanta de chapa de 16" con agujeros y cubierta alta 175/80. Eje = x. */
export function nivaWheel() {
  const p = [];
  const R = NIVA_WHEEL_R, w = 0.09;
  const prof = [[0.2, -w], [0.27, -w - 0.006], [0.31, -w + 0.02], [R, -0.036], [R, 0.036], [0.31, w - 0.02], [0.27, w + 0.006], [0.2, w]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  part(p, new THREE.LatheGeometry(prof, 16), 0x1c1c1e);
  // taco de la cubierta (para que se note que gira)
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, g = B(0.04, 0.16, 0.016);
    g.rotateY(-a);
    g.translate(Math.cos(a) * (R - 0.003), 0, Math.sin(a) * (R - 0.003));
    part(p, g, 0x242426);
  }
  part(p, new THREE.CylinderGeometry(0.2, 0.2, 0.16, 14), 0x8d9196);
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.17, 0.17, 0.02, 14), 0x9da1a6, 0, s * 0.075, 0);
    for (let k = 0; k < 6; k++) { // agujeros
      const g = new THREE.CylinderGeometry(0.022, 0.022, 0.022, 6);
      g.translate(Math.cos((k / 6) * Math.PI * 2) * 0.12, s * 0.078, Math.sin((k / 6) * Math.PI * 2) * 0.12);
      part(p, g, 0x2a2a2c);
    }
    part(p, new THREE.CylinderGeometry(0.05, 0.05, 0.03, 10), 0x6e7277, 0, s * 0.088, 0); // maza
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
