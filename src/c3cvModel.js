import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';
import { r12GaugeTexture, r12Arm, r12Hand } from './r12Model.js';

// Citroën 3CV argentino (el 2CV con motor de 602 cc), low-poly, a escala real.
// Coordenadas del auto: +z adelante, +x izquierda (lado del piloto), y arriba; el origen es el piso
// debajo del centro de gravedad: eje delantero en z = +1,03, trasero en z = −1,37 (2,40 m entre ejes).
// Largo 3,86 m con paragolpes (z de −2,12 a +1,74), ancho 1,48 m (guardabarros), alto 1,60 m.
// Lo que lo distingue (sacado de fotos): techo en arco de punta a punta con la capota de lona negra,
// capó angosto con nervaduras que cae hacia la parrilla rectangular, faros redondos sueltos entre el
// capó y los guardabarros, guardabarros redondeados separados (los de atrás tapan la mitad de la
// rueda), cuatro puertas y una ventanita atrás ("seis luces"), paragolpes de caño finito.

export const C3CV_WHEEL_R = 0.29; // 125–135 × 15
const ZF = 1.03, ZR = -1.37, WC = C3CV_WHEEL_R;
const SX = 0.64; // costados de la carrocería (las puertas)
const ARCH = 0.37;

const CHROME = 0xc9ced3, BLACK = 0x18181a, RUBBER = 0x141416, SEAM = 0x2a2a2c, CANVAS = 0x1d1d1f;
const DASH = 0x55585c, CLOTH = 0x3b3a3c, CLOTH_D = 0x2c2b2d, LINER = 0xb9b3a6;

function extrude(list, pts, width, hex, { holes = [], bevel = 0, x = 0, shape: fn } = {}) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const depth = Math.max(0.005, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 6 });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  if (fn) fn(geo);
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

// La cabina se angosta mucho hacia el techo (el 2CV es casi una gota vista de frente).
const taperAt = (y) => 1 - 0.24 * Math.min(1, Math.max(0, (y - 0.95) / 0.65));
function taper(geo) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * taperAt(pos.getY(i)));
  pos.needsUpdate = true;
  return geo;
}

function arch(zc, r, forward) {
  const out = [];
  for (let k = 0; k <= 10; k++) {
    const t = forward ? Math.PI - (k / 10) * Math.PI : (k / 10) * Math.PI;
    out.push([zc + r * Math.cos(t), WC + r * Math.sin(t)]);
  }
  return out;
}

// Techo: un arco de punta a punta (medido sobre fotos de costado, la distancia entre ejes como regla)
const ROOF = [[0.45, 1.0], [0.21, 1.49], [-0.2, 1.57], [-0.7, 1.6], [-1.1, 1.55], [-1.42, 1.41], [-1.68, 1.17]];
// Luneta: en la parte de atrás de la capota, entre el techo y la tapa del baúl
const LUN = [[-1.42, 1.41], [-1.68, 1.17]];
const CABIN = [[0.47, 0.95], ...ROOF, [-1.74, 1.09], [-1.74, 0.95]];
const WIN_F = [[0.37, 1.0], [0.2, 1.38], [-0.33, 1.49], [-0.33, 1.0]];
const WIN_R = [[-0.4, 1.0], [-0.4, 1.5], [-0.97, 1.48], [-0.97, 1.0]];
const WIN_Q = [[-1.04, 1.0], [-1.04, 1.46], [-1.36, 1.36], [-1.5, 1.12], [-1.5, 1.0]];
// Capó: nariz baja, sube hasta el parabrisas
const HOOD = [[1.66, 0.36], [1.66, 0.74], [1.56, 0.8], [1.3, 0.87], [0.95, 0.94], [0.62, 0.99], [0.49, 1.005], [0.49, 0.36]];
const hoodY = (z) => { for (let i = 1; i < HOOD.length - 1; i++) { const [z1, y1] = HOOD[i], [z2, y2] = HOOD[i + 1]; if (z <= z1 && z >= z2) return y1 + ((y2 - y1) * (z - z1)) / (z2 - z1); } return 1; };
// el capó se angosta hacia la trompa
function hoodTaper(geo) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) { const z = pos.getZ(i); if (z > 0.6) pos.setX(i, pos.getX(i) * (1 - (0.24 * (z - 0.6)) / 1.06)); }
  pos.needsUpdate = true;
}
const FENDER_F = [[1.68, 0.42], [1.64, 0.62], [1.52, 0.76], [1.3, 0.84], [1.03, 0.86], [0.8, 0.82], [0.6, 0.71], [0.47, 0.56], [0.42, 0.34], [ZF - ARCH + 0.02, 0.34], ...arch(ZF, ARCH - 0.02, true).slice(1, -1), [ZF + ARCH - 0.02, 0.34], [1.6, 0.34]];
const FENDER_R = [[-0.84, 0.38], [-0.88, 0.56], [-1.0, 0.69], [-1.2, 0.75], [-1.45, 0.76], [-1.72, 0.7], [-1.93, 0.56], [-2.0, 0.42], [-1.96, 0.38]];

/** Carrocería pintada + cromados + interior (una sola malla con colores por vértice). */
export function c3cvBody(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.7).getHex();
  // Capó angosto (con el frente de la parrilla)
  extrude(p, HOOD, 1.02, paint, { bevel: 0.03, shape: hoodTaper });
  // nervaduras del capó: cinco, a lo largo
  for (const x of [-0.3, -0.15, 0, 0.15, 0.3]) {
    for (let i = 1; i < 5; i++) {
      const [z1, z2] = [HOOD[i][0], HOOD[i + 1][0]];
      const k1 = 1 - (0.24 * Math.max(0, z1 - 0.6)) / 1.06, k2 = 1 - (0.24 * Math.max(0, z2 - 0.6)) / 1.06;
      const g = slab([], [z1, hoodY(z1) + 0.033], [z2, hoodY(z2) + 0.033], 0.022, 0.014, shade);
      p.push(g); g.translate(x * (k1 + k2) / 2, 0, 0);
    }
  }
  // Guardabarros delanteros redondeados (separados, abrazan la rueda)
  for (const s of [-1, 1]) extrude(p, FENDER_F, 0.24, paint, { bevel: 0.045, x: s * 0.625 });
  // Guardabarros traseros: tapan la mitad de arriba de la rueda (pollera)
  for (const s of [-1, 1]) extrude(p, FENDER_R, 0.15, paint, { bevel: 0.045, x: s * 0.695 });
  // Torpedo: costado entre el guardabarros delantero y la puerta, debajo del capó
  for (const s of [-1, 1]) extrude(p, [[0.47, 0.32], [0.47, 0.99], [0.62, 0.985], [0.7, 0.97], [0.7, 0.32]], 0.04, paint, { x: s * (SX - 0.03) });
  // Costados debajo de la cintura (puertas), con el hueco de la rueda de atrás
  for (const s of [-1, 1]) extrude(p, [[0.47, 0.32], [0.47, 0.95], [-1.74, 0.95], [-1.74, 0.32], ...arch(ZR, ARCH, false).reverse()], 0.04, paint, { x: s * (SX - 0.02) });
  // Pasaruedas oscuros (que no se vea a través) y el piso
  for (const [z, w] of [[ZF, 1.1], [ZR, 1.1]]) part(p, B(w, 0.34, ARCH * 2), 0x0e0e0f, 0, WC + 0.24, z);
  part(p, B(SX * 2 - 0.06, 0.04, 2.2), BLACK, 0, 0.32, -0.62); // piso
  part(p, B(SX * 2 - 0.04, 0.05, 0.5), 0x0e0e0f, 0, 0.36, 1.25); // debajo del capó (motor)
  // Cola: la tapa del baúl sigue el arco del techo hasta el paragolpes
  // (la pared de adentro no pasa del borde de abajo de la luneta: por ahí se ve atrás y en el espejo)
  extrude(p, [[-1.68, 1.17], [-1.76, 1.08], [-1.9, 0.88], [-2.0, 0.66], [-2.04, 0.48], [-2.04, 0.32], [-1.68, 0.32]], SX * 2, paint, { bevel: 0.02 });
  for (const x of [-0.5, 0.5]) slab(p, [-1.7, 1.15], [-2.0, 0.66], 0.012, 0.012, SEAM, x); // bordes de la tapa
  // marco de goma de la luneta, cosido a la lona
  for (const x of [-0.42, 0.42]) slab(p, LUN[0], LUN[1], 0.03, 0.03, RUBBER, x);
  slab(p, [LUN[1][0] + 0.01, LUN[1][1] + 0.012], [LUN[1][0] - 0.01, LUN[1][1] - 0.012], 0.86, 0.03, RUBBER);
  // Cabina: costados con ventanillas y la capota
  for (const s of [-1, 1]) {
    extrude(p, CABIN, 0.04, paint, { holes: [WIN_F, WIN_R, WIN_Q], x: s * (SX - 0.02) });
    extrude(p, CABIN, 0.02, LINER, { holes: [WIN_F, WIN_R, WIN_Q], x: s * (SX - 0.055) });
    for (const w of [WIN_F, WIN_R, WIN_Q]) for (let i = 0; i < w.length; i++) { // burletes de goma
      const [a, b] = [w[i], w[(i + 1) % w.length]];
      if (a[1] < 1.01 && b[1] < 1.01) continue;
      slab(p, a, b, 0.03, 0.012, RUBBER, s * (SX + 0.002));
    }
  }
  // techo: chapa adelante, la capota de lona negra arrollable hasta la luneta
  for (let i = 1; i < ROOF.length - 2; i++) slab(p, ROOF[i], ROOF[i + 1], SX * 2 + 0.01, 0.03, CANVAS);
  // a los costados de la luneta, la lona baja hasta el baúl
  for (const s of [-1, 1]) slab(p, LUN[0], LUN[1], 0.24, 0.03, CANVAS, s * 0.53);
  slab(p, [0.21, 1.5], [0.15, 1.52], SX * 2 + 0.02, 0.035, paint); // marco de arriba del parabrisas
  // ---- Puertas y detalles de chapa
  for (const s of [-1, 1]) {
    const x = s * (SX + 0.004);
    for (const z of [0.42, -0.36, -1.0]) part(p, B(0.012, 0.6, 0.012), SEAM, x, 0.66, z); // juntas de puertas
    part(p, B(0.012, 0.012, 1.42), SEAM, x, 0.36, -0.29); // borde de abajo
    part(p, B(0.015, 0.05, 1.44), BLACK, x, 0.34, -0.29); // zócalo
    for (const z of [0.33, -0.48]) part(p, B(0.03, 0.022, 0.12), CHROME, x + s * 0.01, 0.9, z); // manijas
    for (const z of [0.4, -0.38]) for (const y of [0.55, 0.85]) part(p, B(0.02, 0.05, 0.03), 0x9aa0a6, x + s * 0.008, y, z); // bisagras a la vista
    part(p, B(0.01, 0.02, 2.1), shade, x, 0.95, -0.63); // cintura
  }
  // ---- Trompa: parrilla rectangular con varillas horizontales y marco cromado
  part(p, B(0.6, 0.24, 0.02), 0x0b0b0c, 0, 0.58, 1.698);
  for (let k = 0; k < 6; k++) part(p, B(0.58, 0.008, 0.012), CHROME, 0, 0.485 + k * 0.038, 1.708);
  for (const y of [0.46, 0.7]) part(p, B(0.62, 0.014, 0.02), CHROME, 0, y, 1.71);
  for (const x of [-0.31, 0.31]) part(p, B(0.014, 0.25, 0.02), CHROME, x, 0.58, 1.71);
  part(p, B(0.08, 0.05, 0.02), CHROME, 0, 0.76, 1.69); // escudito (sin marca)
  part(p, B(0.8, 0.12, 0.08), paint, 0, 0.38, 1.64); // pollera de abajo
  // Faros redondos sueltos, sobre un soporte entre el capó y los guardabarros
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.1, 0.085, 0.16, 14).rotateX(Math.PI / 2), paint, s * 0.49, 0.86, 1.34);
    part(p, new THREE.CylinderGeometry(0.102, 0.102, 0.02, 14).rotateX(Math.PI / 2), CHROME, s * 0.49, 0.86, 1.42); // aro
    part(p, B(0.05, 0.1, 0.06), BLACK, s * 0.49, 0.77, 1.3); // pie del faro
  }
  part(p, B(1.0, 0.03, 0.05), BLACK, 0, 0.74, 1.3); // barra que los sostiene
  // Paragolpes de caño finito, con los tacos verticales
  for (const [z, y] of [[1.74, 0.42], [-2.12, 0.44]]) {
    part(p, new THREE.CylinderGeometry(0.025, 0.025, 1.38, 8).rotateZ(Math.PI / 2), CHROME, 0, y, z);
    for (const s of [-1, 1]) {
      part(p, new THREE.CylinderGeometry(0.02, 0.02, 0.18, 6), CHROME, s * 0.36, y + 0.05, z + Math.sign(z) * 0.01); // tacos
      part(p, B(0.03, 0.03, 0.1), BLACK, s * 0.36, y, z - Math.sign(z) * 0.06); // soportes
    }
  }
  // Patentes (las negras de antes)
  for (const [y, z] of [[0.42, 1.775], [0.62, -2.06]]) {
    part(p, B(0.42, 0.13, 0.012), 0xe8e8e8, 0, y, z);
    part(p, B(0.39, 0.105, 0.016), 0x111113, 0, y, z + Math.sign(z) * 0.004);
    for (let k = 0; k < 6; k++) part(p, B(0.03, 0.055, 0.018), 0xe8e8e8, -0.14 + k * 0.056 + (k > 2 ? 0.02 : 0), y, z + Math.sign(z) * 0.006);
  }
  // Espejo exterior en la puerta del piloto, escape y las bocas de aire del motor
  part(p, B(0.015, 0.12, 0.015), BLACK, 0.67, 1.0, 0.38);
  { const g = new THREE.CylinderGeometry(0.022, 0.022, 0.2, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, -0.45, 0.26, -2.0); }
  slab(p, [0.5, 1.012], [0.46, 1.0], 1.0, 0.03, BLACK); // rejilla de ventilación al pie del parabrisas
  // ---- Interior
  part(p, B(SX * 2 - 0.08, 0.03, 0.2), DASH, 0, 0.86, 0.36); // tablero: una bandeja finita de lado a lado
  part(p, B(SX * 2 - 0.08, 0.16, 0.03), DASH, 0, 0.93, 0.445); // frente del tablero, contra el parabrisas
  slab(p, [0.455, 1.0], [0.43, 1.012], SX * 2 - 0.08, 0.02, DASH); // borde de arriba (tapa el capó)
  part(p, B(0.22, 0.1, 0.08), DASH, 0.12, 0.92, 0.33); // caja del velocímetro, arriba del tablero
  part(p, B(0.24, 0.02, 0.1), DASH, 0.12, 0.975, 0.34); // visera de la caja
  slab(p, [0.17, 1.5], [-1.45, 1.38], SX * 2 - 0.14, 0.012, LINER); // tela del techo
  for (const s of [-1, 1]) {
    slab(p, [0.46, 1.0], [0.2, 1.48], 0.05, 0.04, LINER, s * (SX - 0.07)); // parantes del parabrisas
    part(p, B(0.04, 0.42, 0.07), LINER, s * (SX - 0.08), 1.2, -0.37); // parante del medio
    part(p, B(0.025, 0.55, 2.0), CLOTH_D, s * (SX - 0.07), 0.62, -0.38); // paneles de puerta
  }
  for (const x of [0.33, -0.33]) { // butacas de caño con la tela tensada (como hamacas)
    part(p, B(0.46, 0.08, 0.46), CLOTH, x, 0.52, -0.42);
    const back = B(0.46, 0.55, 0.06); back.rotateX(0.24);
    part(p, back, CLOTH, x, 0.84, -0.7);
    for (const e of [-1, 1]) part(p, new THREE.CylinderGeometry(0.012, 0.012, 0.45, 5).rotateX(Math.PI / 2), 0x8b8f94, x + e * 0.23, 0.48, -0.42); // caños
  }
  part(p, B(1.1, 0.08, 0.46), CLOTH, 0, 0.52, -1.26); // asiento de atrás
  { const back = B(1.1, 0.5, 0.06); back.rotateX(0.28); part(p, back, CLOTH, 0, 0.8, -1.52); }
  part(p, B(0.06, 0.02, 0.06), 0x141416, 0.0, 0.86, 0.26); // base de la palanca en el tablero
  return taper(mergeGeometries(p));
}

/**
 * Volante del 3CV (pieza aparte: gira): aro finito negro con dos rayos en V que bajan hacia las
 * 4 y las 8 desde una maza triangular, como en las fotos. Plano XY, eje z hacia adelante.
 */
export function c3cvSteeringWheel() {
  const p = [], DARK = 0x161515, R = 0.2;
  part(p, new THREE.TorusGeometry(R, 0.013, 5, 24), DARK);
  for (const s of [-1, 1]) {
    const a = -0.72; // hacia las 4 y las 8
    const x1 = s * 0.03, y1 = -0.03, x2 = s * (R - 0.004) * Math.cos(a), y2 = (R - 0.004) * Math.sin(a);
    const L = Math.hypot(x2 - x1, y2 - y1), g = B(L, 0.018, 0.012);
    g.rotateZ(Math.atan2(y2 - y1, x2 - x1));
    part(p, g, DARK, (x1 + x2) / 2, (y1 + y2) / 2, 0);
  }
  { // maza triangular, con la punta para abajo
    const sh = new THREE.Shape([new THREE.Vector2(-0.055, 0.02), new THREE.Vector2(0.055, 0.02), new THREE.Vector2(0, -0.06)]);
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.035, bevelEnabled: false });
    g.translate(0, 0, -0.035);
    part(p, g, 0x222120);
  }
  // columna: sale de atrás de la maza, en el mismo eje, hasta el tablero
  part(p, new THREE.CylinderGeometry(0.022, 0.028, 0.42, 10).rotateX(Math.PI / 2), DARK, 0, 0, 0.23);
  return mergeGeometries(p);
}

/** Velocímetro (en el 3CV, una caja arriba del tablero): sin cuentavueltas ni temperatura. */
export const C3CV_GAUGES = [
  { kind: 'speed', pos: [0.12, 0.925, 0.288], r: 0.045, min: 0, max: 130, step: 20, minor: 10, label: 'km/h', sweep: 3.6 },
];
export const C3CV_GAUGE_TILT = 0.2;
export const C3CV_TELLTALES = [['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['turnR', 0x3cff4a]];
export const C3CV_TELL_POS = { x0: 0.18, dx: -0.03, y: 0.888, z: 0.29, size: 0.01 };
export const c3cvGaugeTexture = r12GaugeTexture;

/**
 * Palanca de cambios del tablero: sale horizontal hacia el piloto, dobla para arriba y termina en
 * un pomo. Se empuja y se tira (adelante/atrás) y se gira para cambiar de plano. Origen = la base.
 */
export function c3cvGearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.008, 0.008, 0.26, 6).rotateX(Math.PI / 2).translate(0, 0, -0.13), 0x2a2a2c);
  part(p, new THREE.CylinderGeometry(0.008, 0.008, 0.07, 6).translate(0, 0.03, -0.26), 0x2a2a2c);
  part(p, new THREE.SphereGeometry(0.022, 8, 6).translate(0, 0.07, -0.26), 0xd6d8da); // pomo blanco
  return mergeGeometries(p);
}
export const C3CV_LEVER_BASE = [0.04, 0.875, 0.27];
// Marchas: [plano (giro), adelante/atrás]. R y 1ª a la izquierda (R empujando, 1ª tirando),
// 2ª y 3ª en línea en el medio, 4ª girando a la derecha y empujando.
export const C3CV_LEVER_POS = { '-1': [-0.12, 0.22], 0: [0, 0], 1: [-0.12, -0.22], 2: [0, 0.22], 3: [0, -0.22], 4: [0.12, 0.22] };
export const c3cvArm = r12Arm, c3cvHand = r12Hand;
export const C3CV_WHEEL_HUB = [0.33, 1.0, 0.04], C3CV_COLUMN_TILT = 0.62; // volante bastante acostado, de colectivo

export function c3cvGlass() {
  const p = [];
  const glass = 0x2c3a44;
  slab(p, [0.45, 1.0], [0.21, 1.49], SX * 2 - 0.03, 0.012, glass); // parabrisas
  slab(p, LUN[0], LUN[1], 0.84, 0.012, glass); // luneta
  for (const w of [WIN_F, WIN_R, WIN_Q]) extrude(p, w, SX * 2 - 0.02, glass);
  return taper(mergeGeometries(p));
}

/** Ópticas separadas: faros, traseros (posición + freno), retroceso y giros de cada lado. */
export function c3cvLights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR;
    part(head, new THREE.CylinderGeometry(0.088, 0.088, 0.02, 14).rotateX(Math.PI / 2), 0xffffff, s * 0.49, 0.86, 1.425);
    part(amber, B(0.08, 0.05, 0.03), 0xc87a1a, s * 0.66, 0.66, 1.62); // giros adelante, en los guardabarros
    part(tail, B(0.11, 0.08, 0.02), 0xffffff, s * 0.5, 0.6, -2.055); // traseros chiquitos, abajo de la tapa
    part(amber, B(0.11, 0.05, 0.02), 0xc87a1a, s * 0.5, 0.68, -2.035);
    part(rev, B(0.05, 0.03, 0.02), 0xffffff, s * 0.12, 0.53, -2.06); // luz de patente / retroceso
  }
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

/** Rueda 125 × 15: cubierta finita y alta, llanta de chapa y taza chiquita. Eje = x. */
export function c3cvWheel() {
  const p = [];
  const R = C3CV_WHEEL_R, w = 0.064;
  const prof = [[0.19, -w], [0.24, -w - 0.005], [0.27, -w + 0.015], [R, -0.026], [R, 0.026], [0.27, w - 0.015], [0.24, w + 0.005], [0.19, w]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  part(p, new THREE.LatheGeometry(prof, 18), 0x1c1c1e);
  part(p, new THREE.CylinderGeometry(0.19, 0.19, 0.11, 14), 0xa7abb0);
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.07, 0.08, 0.02, 10), CHROME, 0, s * 0.06, 0); // taza chiquita
    for (let k = 0; k < 3; k++) { // tuercas y agujeros (para que se note que gira)
      const g = new THREE.CylinderGeometry(0.016, 0.016, 0.02, 6);
      g.translate(Math.cos((k / 3) * Math.PI * 2) * 0.13, s * 0.058, Math.sin((k / 3) * Math.PI * 2) * 0.13);
      part(p, g, 0x3a3c40);
    }
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
