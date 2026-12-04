import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';
import { r12GaugeTexture, r12Arm, r12Hand } from './r12Model.js';

// Peugeot 504 SL sedán (el argentino de fines de los 70 y los 80), low-poly, a escala real.
// Coordenadas del auto: +z adelante, +x izquierda (lado del piloto), y arriba; el origen es el piso
// debajo del centro de gravedad: eje delantero en z = +1,26, trasero en z = −1,48 (2,74 m entre ejes).
// Largo 4,49 m (z de −2,40 a +2,13 con paragolpes), ancho 1,69 m, alto 1,46 m.
// Lo que lo distingue: capó largo y chato, faros trapezoidales que "miran" hacia abajo en el centro,
// parrilla ancha entre ellos, cintura recta, luneta inclinada y baúl alto con faros en las esquinas.

export const P504_WHEEL_R = 0.316; // 165 × 380 (Fate Maxiradial)
const ZF = 1.26, ZR = -1.48, ARCH = 0.405, WC = P504_WHEEL_R;
const BW = 1.68; // ancho de carrocería
const CX = 0.74; // costados de la cabina (se angosta arriba de la cintura)
const SX = BW / 2 + 0.02; // cara exterior de los costados

const CHROME = 0xc9ced3, BLACK = 0x18181a, RUBBER = 0x141416, SEAM = 0x2a2a2c;
const DASH = 0x1c1a19, CLOTH = 0x5a4636, CLOTH_D = 0x47372b, LINER = 0xcfc5b2;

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

// La cabina se angosta hacia el techo (los costados se inclinan hacia adentro, como en el real):
// todo lo que está arriba de la cintura se va achicando en x hasta un 15 % en el techo.
function taper(geo) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.max(0, (pos.getY(i) - 0.95) / 0.5));
    if (t > 0) pos.setX(i, pos.getX(i) * (1 - 0.15 * t));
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

// Cintura: sube suave hasta el pie de la luneta; de ahí el baúl y los guardabarros caen hasta la
// cola (la "cola caída" del 504, que lo distingue del 505 de cola recta).
const belt = (z) => 0.93 + ((0.62 - z) / 2.34) * 0.1;
const TZ = -1.72; // pie de la luneta
const trunkY = (z) => 1.0 + (z - TZ) * 0.3; // 1,0 m al pie de la luneta, ~0,82 al final de la tapa
// Medido sobre una foto de costado (distancia entre ejes como regla): parabrisas de ~45°, techo largo de 1,5 m.
const CABIN = [[0.66, 0.905], [0.62, 0.935], [0.2, 1.43], [-1.3, 1.45], [-1.72, 1.0], [-1.72, 0.97]];
const WIN_F = [[0.49, 0.968], [0.17, 1.375], [-0.45, 1.385], [-0.45, 0.99]];
const WIN_R = [[-0.53, 0.995], [-0.53, 1.385], [-1.06, 1.395], [-1.33, 1.13], [-1.43, 1.0]];
// Faros delanteros: trapecio más alto afuera, el borde de arriba baja hacia la parrilla ([x, y], lado izquierdo)
const HEAD = [[0.42, 0.61], [0.78, 0.59], [0.78, 0.76], [0.42, 0.735]];
// Giros debajo de cada faro, del mismo ancho
const IND = [[0.42, 0.548], [0.78, 0.53], [0.78, 0.572], [0.42, 0.588]];
// Faros traseros: trapecio en la esquina, más alto afuera
const TAIL = [[0.42, 0.6], [0.8, 0.565], [0.8, 0.775], [0.42, 0.755]];
const mirrorPts = (pts) => pts.map(([x, y]) => [-x, y]).reverse();
// trozo de un trapecio entre dos x (para partir el faro trasero en rojo, giro y retroceso)
function cut(pts, x0, x1) {
  const yAt = (a, b, x) => a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);
  const [bl, br, tr, tl] = pts;
  return [[x0, yAt(bl, br, x0)], [x1, yAt(bl, br, x1)], [x1, yAt(tl, tr, x1)], [x0, yAt(tl, tr, x0)]];
}

/** Carrocería pintada + cromados + interior (una sola malla con colores por vértice). */
export function p504Body(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.62).getHex();
  // Trompa: capó largo y chato que baja apenas hacia adelante; frente casi vertical.
  extrude(p, [[2.05, 0.28], [ZF + ARCH, 0.27], ...arch(ZF, false), [0.62, 0.27], [0.62, belt(0.62)], [0.95, 0.935], [1.3, 0.91], [1.6, 0.875], [1.82, 0.845], [1.97, 0.815], [2.05, 0.795], [2.09, 0.772], [2.09, 0.33]], BW, paint, { bevel: 0.02 });
  // Baúl alto, de tapa casi horizontal, y la cola recta.
  extrude(p, [[-1.92, 0.27], [-2.32, 0.31], [-2.38, 0.48], [-2.38, 0.74], [-2.36, 0.8], [-2.31, trunkY(-2.31)], [TZ, trunkY(TZ)], [TZ, 0.75], [-1.92, 0.68]], BW, paint, { bevel: 0.03 });
  // Costados (puertas y guardabarros traseros), con el arco de la rueda de atrás.
  for (const s of [-1, 1]) extrude(p, [[0.62, 0.27], [0.62, belt(0.62)], [TZ, belt(TZ)], [-1.92, trunkY(-1.92)], [-1.92, 0.27], ...arch(ZR, false).reverse(), [ZR + ARCH, 0.27]], 0.05, paint, { x: s * (SX - 0.025) });
  for (const z of [ZF, ZR]) {
    part(p, B(1.04, 0.48, ARCH * 2 + 0.02), 0x0e0e0f, 0, WC + 0.13, z); // pasaruedas
    for (const s of [-1, 1]) { // costado interior y techo del pasaruedas (que no se vea el interior)
      part(p, B(0.02, 0.5, ARCH * 2 + 0.02), 0x0e0e0f, s * 0.59, WC + 0.15, z);
      part(p, B(0.22, 0.03, ARCH * 2 + 0.02), 0x0e0e0f, s * 0.7, WC + ARCH + 0.01, z);
      for (const e of [-1, 1]) part(p, B(0.22, 0.46, 0.02), 0x0e0e0f, s * 0.7, WC + 0.18, z + e * (ARCH + 0.01)); // puntas
    }
  }
  part(p, B(BW - 0.08, 0.04, 2.5), BLACK, 0, 0.27, -0.66); // piso
  part(p, B(CX * 2 - 0.04, 0.03, 0.18), CLOTH_D, 0, 0.985, -1.63); // estante de la luneta
  // Cabina: costados con ventanas, techo y canaletas
  for (const s of [-1, 1]) {
    extrude(p, CABIN, 0.04, paint, { holes: [WIN_F, WIN_R], x: s * CX });
    extrude(p, CABIN, 0.02, LINER, { holes: [WIN_F, WIN_R], x: s * (CX - 0.035) });
    for (const w of [WIN_F, WIN_R]) for (let i = 0; i < w.length; i++) { // marcos cromados
      const [a, b] = [w[i], w[(i + 1) % w.length]];
      if (a[1] < 1.01 && b[1] < 1.01) continue;
      slab(p, a, b, 0.04, 0.014, CHROME, s * (CX + 0.016)); // al ras del costado
    }
    slab(p, [0.18, 1.415], [-1.3, 1.435], 0.012, 0.02, SEAM, s * (CX + 0.016)); // canaleta (fina, al ras)
    slab(p, [0.6, belt(0.6) + 0.012], [TZ + 0.02, belt(TZ + 0.02) + 0.012], 0.03, 0.025, RUBBER, s * (CX + 0.005)); // burlete
  }
  slab(p, [0.2, 1.43], [-1.31, 1.45], CX * 2 + 0.01, 0.04, paint); // techo
  for (const s of [-1, 1]) slab(p, [0.19, 1.415], [-1.3, 1.435], 0.06, 0.04, paint, s * (CX - 0.02));
  // ---- Detalles de chapa
  for (const x of [-0.78, 0.78]) slab(p, [0.63, belt(0.63) + 0.004], [1.97, 0.81], 0.012, 0.012, SEAM, x); // juntas del capó
  slab(p, [0.63, 0.938], [0.78, 0.936], BW - 0.2, 0.012, SEAM);
  slab(p, [0.66, 0.942], [0.76, 0.94], 1.3, 0.014, BLACK); // rejilla de ventilación al pie del parabrisas
  for (const x of [-0.74, 0.74]) slab(p, [TZ - 0.04, trunkY(TZ - 0.04) + 0.004], [-2.28, trunkY(-2.28) + 0.004], 0.012, 0.012, SEAM, x); // tapa del baúl
  slab(p, [-2.365, 0.795], [-2.37, 0.785], 1.48, 0.012, SEAM);
  for (const s of [-1, 1]) {
    const x = s * (SX + 0.004);
    // moldura cromada sobre el zócalo, entre las ruedas
    slab(p, [ZF - ARCH - 0.03, 0.34], [ZR + ARCH + 0.03, 0.34], 0.012, 0.03, CHROME, x + s * 0.004);
    // pliegue de la cintura: sigue recto y baja con la cola
    slab(p, [2.0, 0.8], [-1.6, 0.84], 0.01, 0.018, shade, x);
    slab(p, [-1.6, 0.84], [-2.3, 0.77], 0.01, 0.018, shade, x);
    // juntas de las puertas
    part(p, B(0.012, belt(0.6) - 0.3, 0.012), SEAM, x, (belt(0.6) + 0.3) / 2, 0.6);
    part(p, B(0.012, belt(-0.49) - 0.3, 0.012), SEAM, x, (belt(-0.49) + 0.3) / 2, -0.49);
    part(p, B(0.012, belt(-1.4) - 0.6, 0.012), SEAM, x, (belt(-1.4) + 0.6) / 2, -1.4);
    part(p, B(0.015, 0.06, ZF - ZR - ARCH * 2 - 0.04), BLACK, x, 0.3, (ZF + ZR) / 2); // zócalo
    for (const z of [-0.3, -1.23]) part(p, B(0.03, 0.025, 0.15), CHROME, x + s * 0.01, belt(z) - 0.065, z); // manijas
    // tapa del tanque (sólo a la derecha)
    if (s < 0) part(p, new THREE.CylinderGeometry(0.05, 0.05, 0.012, 10).rotateZ(Math.PI / 2), CHROME, x - 0.004, 0.8, -1.95);
  }
  // ---- Trompa: parrilla ancha de varillas horizontales entre los faros, marco cromado
  // (la trompa es del color del auto; sólo la parrilla es negra, con marco cromado)
  part(p, B(0.8, 0.15, 0.02), 0x0b0b0c, 0, 0.67, 2.116);
  for (let k = 0; k < 5; k++) part(p, B(0.78, 0.008, 0.012), CHROME, 0, 0.612 + k * 0.029, 2.128);
  for (const y of [0.6, 0.742]) part(p, B(0.82, 0.012, 0.02), CHROME, 0, y, 2.13);
  for (const x of [-0.405, 0.405]) part(p, B(0.012, 0.154, 0.02), CHROME, x, 0.671, 2.13);
  part(p, B(0.03, 0.06, 0.02), CHROME, 0, 0.67, 2.138); // escudito (sin marca)
  for (const s of [-1, 1]) { // aro cromado de cada faro
    const pts = s > 0 ? HEAD : mirrorPts(HEAD);
    const grow = pts.map(([x, y]) => [x + Math.sign(x) * 0.012 * (Math.abs(x) > 0.5 ? 1 : -1), y + (y > 0.65 ? 0.014 : -0.014)]);
    plate(p, grow, 2.122, CHROME, 0.012);
    plate(p, (s > 0 ? IND : mirrorPts(IND)).map(([x, y]) => [x + Math.sign(x) * 0.01 * (Math.abs(x) > 0.5 ? 1 : -1), y + (y > 0.56 ? 0.008 : -0.008)]), 2.115, CHROME, 0.012);
  }
  // Paragolpes cromados finos con goma y puntas que envuelven las esquinas
  for (const [z, y] of [[2.14, 0.45], [-2.42, 0.46]]) {
    part(p, B(BW + 0.02, 0.09, 0.08), CHROME, 0, y, z);
    part(p, B(BW + 0.03, 0.03, 0.09), RUBBER, 0, y + 0.005, z);
    for (const s of [-1, 1]) part(p, B(0.07, 0.09, 0.3), CHROME, s * (SX - 0.02), y, z - Math.sign(z) * 0.13);
    for (const s of [-1, 1]) part(p, B(0.07, 0.13, 0.06), RUBBER, s * 0.42, y, z + Math.sign(z) * 0.04); // tacos de goma
  }
  // Patentes (las negras de antes)
  for (const [y, z] of [[0.45, 2.19], [0.66, -2.42]]) {
    part(p, B(0.42, 0.13, 0.012), 0xe8e8e8, 0, y, z);
    part(p, B(0.39, 0.105, 0.016), 0x111113, 0, y, z + Math.sign(z) * 0.004);
    for (let k = 0; k < 6; k++) part(p, B(0.03, 0.055, 0.018), 0xe8e8e8, -0.14 + k * 0.056 + (k > 2 ? 0.02 : 0), y, z + Math.sign(z) * 0.006);
  }
  // Espejo exterior del piloto y antena
  part(p, B(0.02, 0.02, 0.1), BLACK, 0.86, 0.99, 0.42);
  { const g = new THREE.CylinderGeometry(0.004, 0.006, 1.0, 4); g.rotateX(-0.12); part(p, g, CHROME, 0.78, 1.32, 1.5); }
  { const g = new THREE.CylinderGeometry(0.027, 0.027, 0.24, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, -0.5, 0.24, -2.3); } // escape
  // ---- Interior
  part(p, B(CX * 2 - 0.06, 0.13, 0.42), DASH, 0, 0.875, 0.33); // tablero
  part(p, B(0.42, 0.06, 0.12), DASH, 0.37, 0.965, 0.18); // capelina de los relojes
  for (const dx of [-0.08, 0.08]) part(p, new THREE.CylinderGeometry(0.056, 0.056, 0.022, 16).rotateX(Math.PI / 2 - 0.36), 0x2a2827, 0.37 + dx, 0.915, 0.126); // biseles de los relojes
  part(p, B(0.3, 0.12, 0.05), 0x242120, -0.05, 0.82, 0.13); // consola de la radio (sin radio, con tapa) y la calefacción
  part(p, B(0.18, 0.03, 0.03), 0x3a3634, -0.05, 0.85, 0.105);
  slab(p, [0.19, 1.395], [-1.3, 1.415], CX * 2 - 0.06, 0.012, LINER); // tapizado del techo
  part(p, B(CX * 2 - 0.02, 0.07, 0.09), LINER, 0, 1.39, 0.15); // travesaño del techo
  for (const x of [0.37, -0.37]) { const v = B(0.42, 0.015, 0.17); v.rotateX(0.25); part(p, v, LINER, x, 1.375, 0.07); } // parasoles
  part(p, B(0.02, 0.05, 0.02), BLACK, 0, 1.38, 0.1);
  for (const s of [-1, 1]) {
    slab(p, [0.62, 0.95], [0.2, 1.42], 0.07, 0.06, LINER, s * (CX - 0.05)); // columnas A
    part(p, B(0.05, 0.43, 0.1), LINER, s * (CX - 0.04), 1.19, -0.49); // columnas B
    part(p, B(0.03, 0.62, 1.58), CLOTH_D, s * (SX - 0.08), 0.62, -0.25); // paneles de puerta (hasta el arco de atrás)
    part(p, B(0.07, 0.05, 0.42), 0x2c231d, s * (SX - 0.12), 0.73, -0.15); // apoyabrazos
  }
  for (const x of [0.37, -0.37]) { // butacas anatómicas con apoyacabezas
    part(p, B(0.5, 0.13, 0.52), CLOTH, x, 0.47, -0.52);
    const back = B(0.5, 0.64, 0.12); back.rotateX(0.2);
    part(p, back, CLOTH, x, 0.81, -0.84);
    part(p, B(0.26, 0.17, 0.09), CLOTH, x, 1.22, -0.93);
  }
  part(p, B(1.14, 0.14, 0.52), CLOTH, 0, 0.48, -1.36); // asiento trasero (entre los pasaruedas)
  { const back = B(1.14, 0.56, 0.13); back.rotateX(0.27); part(p, back, CLOTH, 0, 0.78, -1.62); }
  part(p, B(0.2, 0.14, 0.62), 0x1d1b1a, 0.0, 0.45, -0.24); // consola central (ahí va el freno de mano)
  part(p, B(0.1, 0.03, 0.12), 0x141416, 0.04, 0.525, -0.12); // fuelle de la palanca
  part(p, B(0.04, 0.03, 0.2), 0x141416, -0.02, 0.53, -0.42); // freno de mano escondido en la consola
  return taper(mergeGeometries(p));
}

/** Volante grande de dos rayos con la maza acolchada. Plano XY, eje z adelante. */
export function p504SteeringWheel() {
  const p = [];
  part(p, new THREE.TorusGeometry(0.195, 0.015, 5, 20), 0x1a1817);
  for (const s of [-1, 1]) { const g = B(0.15, 0.03, 0.018); g.rotateZ(s * -0.32); part(p, g, 0x1a1817, s * 0.105, -0.03, 0); }
  part(p, B(0.12, 0.085, 0.045), 0x242120, 0, -0.01, 0);
  // columna de dirección: sale de atrás de la maza, en el mismo eje, hasta abajo del tablero (gira con el volante, pero es redonda)
  part(p, new THREE.CylinderGeometry(0.024, 0.03, 0.34, 12).rotateX(Math.PI / 2), 0x1a1817, 0, -0.015, 0.19);
  return mergeGeometries(p);
}

/**
 * Relojes: cuentavueltas a la izquierda y velocímetro a la derecha, grandes; entre los dos, la
 * temperatura del agua. (No tiene manómetro de aceite: Corsa lo extrañaba.)
 */
export const P504_GAUGES = [
  { kind: 'rpm', pos: [0.45, 0.915, 0.114], r: 0.05, min: 0, max: 7, step: 1, minor: 0.5, red: 6, label: 'x1000 rpm', sweep: 4.4 },
  { kind: 'speed', pos: [0.29, 0.915, 0.114], r: 0.05, min: 0, max: 200, step: 20, minor: 10, label: 'km/h', sweep: 4.4 },
  { kind: 'temp', pos: [0.37, 0.9, 0.113], r: 0.022, min: 40, max: 130, step: 45, minor: 15, red: 115, sweep: 1.7, marks: [[40, 'C'], [130, 'H']], label: '°C agua' },
];
export const P504_GAUGE_TILT = 0.36;
export const P504_TELLTALES = [
  ['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['temp', 0xff2a1a], ['hand', 0xff2a1a], ['turnR', 0x3cff4a],
];
export const P504_TELL_POS = { x0: 0.42, dx: -0.0167, y: 0.962, z: 0.118, size: 0.0105 };
export const p504GaugeTexture = r12GaugeTexture;

export function p504GearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.009, 0.011, 0.32, 6).translate(0, 0.16, 0), 0x2a2a2c);
  part(p, new THREE.SphereGeometry(0.027, 8, 6).translate(0, 0.33, 0), 0x141416);
  return mergeGeometries(p);
}
export const P504_LEVER_BASE = [0.04, 0.53, -0.12];
export const p504Arm = r12Arm, p504Hand = r12Hand;
export const P504_WHEEL_HUB = [0.37, 0.9, -0.06], P504_COLUMN_TILT = 0.42; // el aro con la parte de arriba más lejos y la columna bajando al tablero

export function p504Glass() {
  const p = [];
  const glass = 0x2c3a44;
  slab(p, [0.62, 0.94], [0.2, 1.43], CX * 2 - 0.02, 0.012, glass); // parabrisas
  slab(p, [-1.31, 1.44], [-1.71, 1.01], CX * 2 - 0.04, 0.012, glass); // luneta
  for (const w of [WIN_F, WIN_R]) extrude(p, w, CX * 2 - 0.01, glass);
  return taper(mergeGeometries(p));
}

/** Ópticas separadas: faros, traseros (posición + freno), retroceso y giros de cada lado. */
export function p504Lights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR;
    const side = (pts) => (s > 0 ? pts : mirrorPts(pts));
    plate(head, side(HEAD.map(([x, y]) => [x + (x > 0.5 ? -0.005 : 0.005), y + (y > 0.65 ? -0.006 : 0.006)])), 2.13, 0xffffff);
    plate(amber, side(IND), 2.12, 0xc87a1a); // giros abajo de los faros
    plate(tail, side(cut(TAIL, 0.58, 0.8)), -2.415, 0xffffff);
    plate(amber, side(cut(TAIL, 0.48, 0.58)), -2.416, 0xc87a1a);
    plate(rev, side(cut(TAIL, 0.42, 0.48)), -2.417, 0xffffff);
  }
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

/** Rueda 165 × 380 con llanta de chapa y taza chata. Eje = x. */
export function p504Wheel() {
  const p = [];
  const R = P504_WHEEL_R, w = 0.083;
  const prof = [[0.19, -w], [0.255, -w - 0.006], [0.29, -w + 0.02], [R, -0.032], [R, 0.032], [0.29, w - 0.02], [0.255, w + 0.006], [0.19, w]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  part(p, new THREE.LatheGeometry(prof, 16), 0x1c1c1e);
  part(p, new THREE.CylinderGeometry(0.19, 0.19, 0.14, 12), 0x8a8f95);
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.11, 0.13, 0.02, 12), 0xb9bec4, 0, s * 0.075, 0); // taza chica
    part(p, new THREE.CylinderGeometry(0.04, 0.04, 0.02, 8), 0x8d9298, 0, s * 0.087, 0);
    for (let k = 0; k < 4; k++) { // agujeros de la llanta (para que se note que gira)
      const g = new THREE.CylinderGeometry(0.018, 0.018, 0.02, 6);
      g.translate(Math.cos((k / 4) * Math.PI * 2) * 0.155, s * 0.072, Math.sin((k / 4) * Math.PI * 2) * 0.155);
      part(p, g, 0x2a2c2f);
    }
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
