import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';
import { r12GaugeTexture, r12Arm, r12Hand } from './r12Model.js';

// Ford Falcon Sprint argentino (el 3.6 de fines de los 70, la carrocería de 1978–1981), low-poly,
// a escala real. Del De Luxe cambia lo que dice la prueba de Corsa n.º 602: butacas con consola y
// palanca al piso, interior todo negro, cuentavueltas, volante de cuero, espejos en los guardabarros
// y llantas cromadas de 14" con cubiertas radiales 175 SR 14.
// Coordenadas del auto: +z adelante, +x izquierda (lado del piloto), y arriba; el origen es el piso
// debajo del centro de gravedad: eje delantero en z = +1,25, trasero en z = −1,53 (2,78 m entre ejes).
// Largo 4,73 m (z de −2,62 a +2,21 con paragolpes), ancho 1,79 m, alto 1,40 m.
// Lo que lo distingue (sacado de fotos): capó larguísimo y chato, parrilla negra de barras verticales
// de lado a lado con los faros rectangulares en las puntas (los del De Luxe) y los giros ámbar que
// doblan la esquina, techo bajo y largo, baúl largo y chato, faros traseros horizontales anchos,
// moldura cromada con centro negro a lo largo del costado y paragolpes cromados con tacos negros.

export const FALCON_WHEEL_R = 0.309; // 175 SR 14 (37,91 km/h cada 1000 rpm en 4ª con el 3,07)
const ZF = 1.25, ZR = -1.53, ARCH = 0.41, WC = FALCON_WHEEL_R;
const BW = 1.78; // ancho de carrocería
const CX = 0.73; // costados de la cabina: arrancan bien adentro, con hombro de chapa (fotos de frente y de atrás: ~80 % del ancho)
const SX = BW / 2 + 0.01; // cara exterior de los costados

const CHROME = 0xc9ced3, BLACK = 0x18181a, RUBBER = 0x141416, SEAM = 0x2a2a2c;
const DASH = 0x1e1c1b, WOOD = 0x2c2a29, CLOTH = 0x2a2827, CLOTH_D = 0x1f1d1c, LINER = 0x3a3836; // interior todo negro

function extrude(list, pts, width, hex, { holes = [], bevel = 0, x = 0, steps = 1, warp = null } = {}) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const depth = Math.max(0.005, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, steps, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 4 });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  if (warp) { // deformar (en coordenadas del auto): comba, puntas redondeadas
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

/** Placa plana de contorno libre, vista de frente (puntos [x, y]), apoyada en z. */
function plate(list, pts, z, hex, thick = 0.02) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, z - thick / 2);
  return part(list, geo, hex);
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

const clamp01 = (t) => Math.min(1, Math.max(0, t));
// Sección redondeada: los costados tienen panza a la altura de la moldura (y = 0,62) y se meten
// hacia el zócalo y hacia la cintura; arriba de la cintura la cabina se sigue angostando al techo.
const BULGE_Y = 0.62;
function sideScale(y) {
  const yb = Math.min(Math.max(y, 0.32), 0.89);
  const g = 1 - 0.035 * ((yb - BULGE_Y) / 0.29) ** 2;
  return g * (1 - 0.1 * clamp01((y - 0.9) / 0.5));
}
function taper(geo) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) * sideScale(pos.getY(i)));
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}
// Capó y baúl: comba (bajan hacia los costados) y puntas redondeadas vistas desde arriba.
const HW = 0.89;
function hoodWarp(v) {
  const u = Math.min(1, Math.abs(v.x) / HW);
  if (v.y > 0.8) v.y -= 0.035 * u ** 4 * clamp01((v.z - 0.62) / 0.35);
  if (v.z > 1.85) v.z -= 0.06 * u ** 6 * clamp01((v.z - 1.85) / 0.3);
}
function trunkWarp(v) {
  const u = Math.min(1, Math.abs(v.x) / HW);
  if (v.y > 0.8) v.y -= 0.03 * u ** 4 * clamp01((-1.8 - v.z) / 0.3);
  if (v.z < -2.3) v.z += 0.06 * u ** 6 * clamp01((-2.3 - v.z) / 0.3);
}
/** Techo combado con los bordes redondeados (sección en x, y; a lo largo de z). */
function roof(list, z0, z1, y0, y1, half, hex) {
  const sec = [[-half, -0.025], [half, -0.025], [half, 0], [half - 0.03, 0.022], [half - 0.1, 0.038], [half - 0.3, 0.048], [0, 0.052],
    [-half + 0.3, 0.048], [-half + 0.1, 0.038], [-half + 0.03, 0.022], [-half, 0]];
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(sec.map(([x, y]) => new THREE.Vector2(x, y))), { depth: z1 - z0, bevelEnabled: false });
  geo.rotateX(Math.atan2(y0 - y1, z1 - z0));
  geo.translate(0, y0, z0);
  return part(list, geo, hex);
}
// Arco de la rueda trasera cortado a la altura de la panza
const ARC_DZ = Math.sqrt(ARCH * ARCH - (BULGE_Y - FALCON_WHEEL_R) ** 2);
function arcPts(zc, a0, a1, n = 6) {
  const out = [];
  for (let k = 0; k <= n; k++) { const a = a0 + ((a1 - a0) * k) / n; out.push([zc + ARCH * Math.cos(a), FALCON_WHEEL_R + ARCH * Math.sin(a)]); }
  return out;
}

function arch(zc, forward) {
  const out = [];
  for (let k = 0; k <= 8; k++) {
    const t = forward ? Math.PI - (k / 8) * Math.PI : (k / 8) * Math.PI;
    out.push([zc + ARCH * Math.cos(t), WC + ARCH * Math.sin(t)]);
  }
  return out;
}

const BELT = 0.89; // cintura recta de punta a punta
const TZ = -1.78; // pie de la luneta
// Medido sobre fotos de costado (la distancia entre ejes como regla): parabrisas bastante acostado,
// techo largo y casi chato, luneta inclinada que cae al baúl.
const CABIN = [[0.6, BELT], [0.55, 0.92], [0.07, 1.345], [-0.03, 1.375], [-1.14, 1.4], [-1.3, 1.385], [-1.45, 1.31], [TZ, 0.96], [TZ, BELT]];
const WIN_F = [[0.44, 0.95], [0.04, 1.31], [-0.62, 1.335], [-0.62, 0.95]];
const WIN_R = [[-0.7, 0.95], [-0.7, 1.335], [-1.2, 1.345], [-1.38, 1.26], [-1.38, 0.95]];
// Ópticas vistas de frente ([x, y], lado izquierdo)
const HEAD = rect(0.6, 0.52, 0.83, 0.68); // faros rectangulares del De Luxe
const IND = [[0.835, 0.52], [0.885, 0.52], [0.885, 0.68], [0.835, 0.68]]; // giros en la esquina
const TAIL = rect(0.42, 0.6, 0.86, 0.76); // traseros horizontales
const mirrorPts = (pts) => pts.map(([x, y]) => [-x, y]).reverse();

/** Carrocería pintada + cromados + interior (una sola malla con colores por vértice). */
export function falconBody(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.7).getHex();
  // Trompa: capó larguísimo y chato que baja apenas hacia adelante; frente vertical.
  extrude(p, [[2.15, 0.34], [ZF + ARCH, 0.32], ...arch(ZF, false), [0.6, 0.32], [0.6, BULGE_Y], [0.6, BELT], [0.62, 0.905], [1.2, 0.895], [1.8, 0.875], [2.1, 0.86], [2.16, 0.83], [2.16, BULGE_Y], [2.16, 0.36]], BW, paint, { bevel: 0.02, steps: 14, warp: hoodWarp });
  // Baúl largo y chato, cola recta
  extrude(p, [[-2.1, 0.32], [-2.56, 0.36], [-2.6, 0.5], [-2.6, 0.84], [-2.57, 0.9], [-2.3, 0.92], [TZ, 0.935], [TZ, 0.8], [-2.1, 0.7], [-2.1, BULGE_Y]], BW, paint, { bevel: 0.02, steps: 14, warp: trunkWarp });
  // Costados (puertas y guardabarros traseros), con el arco de la rueda de atrás
  // (en tres pedazos, para que tengan vértices a la altura de la panza)
  const a0 = Math.asin((BULGE_Y - FALCON_WHEEL_R) / ARCH);
  for (const s of [-1, 1]) {
    const o = { x: s * (SX - 0.025) };
    extrude(p, [[0.6, 0.32], [0.6, BULGE_Y], [ZR + ARC_DZ, BULGE_Y], ...arcPts(ZR, a0, 0, 4), [ZR + ARCH, 0.32]], 0.05, paint, o);
    extrude(p, [[0.6, BULGE_Y], [0.6, BELT], [TZ, BELT], [-2.1, 0.92], [-2.1, BULGE_Y], ...arcPts(ZR, Math.PI - a0, a0, 8)], 0.05, paint, o);
    extrude(p, [[ZR - ARCH, 0.32], ...arcPts(ZR, Math.PI, Math.PI - a0, 4), [-2.1, BULGE_Y], [-2.1, 0.32]], 0.05, paint, o);
  }
  for (const z of [ZF, ZR]) {
    part(p, B(1.12, 0.48, ARCH * 2 + 0.02), 0x0e0e0f, 0, WC + 0.15, z); // pasaruedas
    for (const s of [-1, 1]) {
      part(p, B(0.02, 0.5, ARCH * 2 + 0.02), 0x0e0e0f, s * 0.63, WC + 0.16, z);
      part(p, B(0.24, 0.03, ARCH * 2 + 0.02), 0x0e0e0f, s * 0.76, WC + ARCH + 0.01, z);
    }
  }
  part(p, B(BW - 0.08, 0.04, 2.7), BLACK, 0, 0.32, -0.6); // piso
  part(p, B(CX * 2 - 0.04, 0.03, 0.2), CLOTH_D, 0, 0.95, -1.68); // estante de la luneta
  // Cabina: costados con ventanillas, techo y canaletas
  for (const s of [-1, 1]) {
    extrude(p, CABIN, 0.04, paint, { holes: [WIN_F, WIN_R], x: s * CX });
    extrude(p, CABIN, 0.02, LINER, { holes: [WIN_F, WIN_R], x: s * (CX - 0.035) });
    for (const w of [WIN_F, WIN_R]) for (let i = 0; i < w.length; i++) { // marcos cromados
      const [a, b] = [w[i], w[(i + 1) % w.length]];
      if (a[1] < 0.96 && b[1] < 0.96) continue;
      slab(p, a, b, 0.04, 0.014, CHROME, s * (CX + 0.016));
    }
    slab(p, [0.0, 1.355], [-1.22, 1.385], 0.012, 0.02, SEAM, s * (CX + 0.016)); // canaleta
    slab(p, [0.58, BELT + 0.012], [TZ + 0.02, BELT + 0.012], 0.03, 0.025, CHROME, s * (CX + 0.01)); // burlete cromado de la cintura
  }
  for (const s of [-1, 1]) part(p, B(SX - CX + 0.02, 0.025, 0.6 - TZ), paint, (s * (SX + CX)) / 2, BELT, (0.6 + TZ) / 2); // hombro arriba de las puertas
  roof(p, -1.2, 0.0, 1.4, 1.372, CX + 0.005, paint); // techo combado
  slab(p, [0.08, 1.342], [-0.04, 1.374], CX * 2 + 0.01, 0.03, paint); // borde redondeado arriba del parabrisas
  slab(p, [-1.16, 1.4], [-1.32, 1.383], CX * 2 + 0.01, 0.035, paint); // caída redondeada hacia la luneta
  slab(p, [-1.3, 1.385], [-1.46, 1.31], CX * 2 + 0.01, 0.035, paint);
  // ---- Detalles de chapa
  for (const x of [-0.82, 0.82]) slab(p, [0.62, 0.905], [2.1, 0.843], 0.012, 0.012, SEAM, x); // juntas del capó (siguen la comba)
  slab(p, [0.6, 0.915], [0.7, 0.91], 1.4, 0.016, BLACK); // rejilla de ventilación al pie del parabrisas
  for (const x of [-0.8, 0.8]) slab(p, [TZ - 0.04, 0.94], [-2.52, 0.895], 0.012, 0.012, SEAM, x); // tapa del baúl
  for (const s of [-1, 1]) {
    const x = s * (SX + 0.004);
    // (sin la moldura cromada del De Luxe: el Sprint va de color liso)
    part(p, B(0.012, 0.02, 4.55), BLACK, x + s * 0.004, 0.62, -0.2);
    // pliegue de la cintura
    part(p, B(0.01, 0.018, 4.6), shade, x, 0.84, -0.2);
    // juntas de las puertas
    for (const z of [0.6, -0.66, -1.4]) part(p, B(0.012, BELT - 0.32, 0.012), SEAM, x, (BELT + 0.32) / 2, z);
    part(p, B(0.015, 0.06, ZF - ZR - ARCH * 2 - 0.04), BLACK, x, 0.34, (ZF + ZR) / 2); // zócalo
    for (const z of [0.0, -1.2]) part(p, B(0.02, 0.03, 0.13), BLACK, x + s * 0.006, BELT - 0.06, z); // manijas embutidas
    part(p, B(0.014, 0.04, 0.09), CHROME, x + s * 0.006, 0.7, 1.95); // emblema en el guardabarros
    if (s < 0) part(p, new THREE.CylinderGeometry(0.05, 0.05, 0.012, 10).rotateZ(Math.PI / 2), CHROME, x - 0.004, 0.8, -2.2); // tapa del tanque
  }
  // ---- Trompa: parrilla negra de barras verticales de lado a lado, marco cromado
  part(p, B(1.18, 0.17, 0.02), 0x0b0b0c, 0, 0.6, 2.19);
  for (let k = 0; k <= 22; k++) part(p, B(0.01, 0.15, 0.014), 0x2a2a2c, -0.57 + k * (1.14 / 22), 0.6, 2.198);
  for (const y of [0.515, 0.685]) part(p, B(1.2, 0.012, 0.02), CHROME, 0, y, 2.2);
  part(p, B(0.09, 0.045, 0.02), CHROME, 0, 0.6, 2.205); // escudito (sin marca)
  for (const s of [-1, 1]) { // marco cromado de cada faro
    const pts = s > 0 ? HEAD : mirrorPts(HEAD);
    plate(p, pts.map(([x, y]) => [x + Math.sign(x) * (Math.abs(x) > 0.7 ? 0.012 : -0.012), y + (y > 0.6 ? 0.012 : -0.012)]), 2.19, CHROME, 0.012);
  }
  // Paragolpes cromados con tacos de goma negra
  for (const [z, y] of [[2.19, 0.42], [-2.63, 0.44]]) {
    part(p, B(BW + 0.03, 0.11, 0.08), CHROME, 0, y, z);
    for (const s of [-1, 1]) part(p, B(0.08, 0.11, 0.32), CHROME, s * (SX - 0.02), y, z - Math.sign(z) * 0.14);
    for (const s of [-1, 1]) part(p, B(0.09, 0.16, 0.07), RUBBER, s * 0.36, y, z + Math.sign(z) * 0.04);
  }
  // Patentes (las negras de antes)
  for (const [y, z] of [[0.42, 2.24], [0.67, -2.628]]) {
    part(p, B(0.42, 0.13, 0.012), 0xe8e8e8, 0, y, z);
    part(p, B(0.39, 0.105, 0.016), 0x111113, 0, y, z + Math.sign(z) * 0.004);
    for (let k = 0; k < 6; k++) part(p, B(0.03, 0.055, 0.018), 0xe8e8e8, -0.14 + k * 0.056 + (k > 2 ? 0.02 : 0), y, z + Math.sign(z) * 0.006);
  }
  // Espejos del Sprint en los guardabarros delanteros (lo que más lo distingue de afuera) y escape
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.008, 0.012, 0.09, 6), CHROME, s * 0.8, 0.93, 1.72);
    part(p, B(0.11, 0.07, 0.05), CHROME, s * 0.8, 1.0, 1.72);
    part(p, B(0.1, 0.06, 0.008), 0x6a7880, s * 0.8, 1.0, 1.694);
  }
  { const g = new THREE.CylinderGeometry(0.028, 0.028, 0.26, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, -0.55, 0.25, -2.5); }
  // ---- Interior
  part(p, B(SX * 2 - 0.18, 0.15, 0.4), DASH, 0, 0.83, 0.36); // tablero
  part(p, B(SX * 2 - 0.2, 0.05, 0.012), WOOD, 0, 0.8, 0.155); // franja de madera
  part(p, B(0.48, 0.07, 0.14), DASH, 0.38, 0.93, 0.2); // capelina de los relojes
  part(p, B(0.44, 0.12, 0.02), 0x161414, 0.38, 0.85, 0.15); // fondo de los relojes
  slab(p, [0.01, 1.35], [-1.22, 1.38], CX * 2 - 0.06, 0.012, LINER); // tapizado del techo
  for (const x of [0.38, -0.38]) { const v = B(0.42, 0.015, 0.17); v.rotateX(0.25); part(p, v, LINER, x, 1.32, -0.06); } // parasoles
  for (const s of [-1, 1]) {
    slab(p, [0.55, 0.93], [0.03, 1.36], 0.07, 0.06, LINER, s * (CX - 0.05)); // columnas A
    part(p, B(0.05, 0.4, 0.1), LINER, s * (CX - 0.04), 1.14, -0.66); // columnas B
    part(p, B(0.03, 0.58, 1.62), CLOTH_D, s * (SX - 0.08), 0.6, -0.27); // paneles de puerta (sin asomar por el arco de atrás)
    part(p, B(0.07, 0.05, 0.4), 0x4a3826, s * (SX - 0.12), 0.7, -0.2); // apoyabrazos
  }
  // butacas adelante (con consola grande al medio) y banco de atrás
  for (const x of [0.38, -0.38]) {
    part(p, B(0.52, 0.13, 0.54), CLOTH, x, 0.47, -0.62);
    const back = B(0.52, 0.66, 0.12); back.rotateX(0.2); part(p, back, CLOTH, x, 0.83, -0.94);
    for (const dx of [-0.12, 0.12]) part(p, B(0.012, 0.135, 0.55), CLOTH_D, x + dx, 0.472, -0.62); // costuras
  }
  part(p, B(0.22, 0.16, 0.7), 0x1a1918, 0, 0.44, -0.3); // consola central (ahí sale la palanca)
  part(p, B(0.12, 0.012, 0.14), 0x101010, 0.0, 0.525, -0.18); // fuelle de la palanca
  part(p, B(0.2, 0.12, 0.05), 0x1a1918, 0, 0.72, 0.17); // consolita del tablero: aceite y amperímetro
  for (const dx of [-0.05, 0.05]) part(p, new THREE.CylinderGeometry(0.03, 0.03, 0.02, 12).rotateX(Math.PI / 2), 0x0e0e0e, dx, 0.72, 0.145);
  part(p, B(1.42, 0.13, 0.52), CLOTH, 0, 0.47, -1.48);
  { const back = B(1.42, 0.55, 0.13); back.rotateX(0.27); part(p, back, CLOTH, 0, 0.77, -1.74); }
  return taper(mergeGeometries(p));
}

/** Volante deportivo forrado en cuero, de tres rayos de aluminio. Plano XY, eje z adelante. */
export function falconSteeringWheel() {
  const p = [], DARK = 0x1a1817, R = 0.19;
  part(p, new THREE.TorusGeometry(R, 0.017, 5, 24), DARK);
  { const g = B(0.026, R - 0.05, 0.012); part(p, g, 0x9aa0a6, 0, -0.025 - (R - 0.05) / 2, 0); } // rayo de abajo
  for (const s of [-1, 1]) {
    const a = -0.1;
    const x1 = s * 0.05, y1 = -0.02, x2 = s * (R - 0.004) * Math.cos(a), y2 = (R - 0.004) * Math.sin(a);
    const L = Math.hypot(x2 - x1, y2 - y1), g = B(L, 0.026, 0.014);
    g.rotateZ(Math.atan2(y2 - y1, x2 - x1));
    part(p, g, 0x9aa0a6, (x1 + x2) / 2, (y1 + y2) / 2, 0);
  }
  part(p, B(0.11, 0.07, 0.04), 0x242120, 0, -0.025, 0); // maza
  part(p, B(0.03, 0.02, 0.01), 0xb9bec4, 0, -0.025, -0.022); // escudito
  // columna de dirección: sale de atrás de la maza, en el mismo eje, hasta abajo del tablero
  part(p, new THREE.CylinderGeometry(0.026, 0.032, 0.36, 12).rotateX(Math.PI / 2), DARK, 0, -0.01, 0.2);
  return mergeGeometries(p);
}

/** Relojes del Sprint: velocímetro y cuentavueltas grandes, la temperatura al medio. */
export const FALCON_GAUGES = [
  { kind: 'rpm', pos: [0.465, 0.86, 0.138], r: 0.052, min: 0, max: 6, step: 1, minor: 0.5, red: 5, label: 'x1000 rpm', sweep: 4.2 },
  { kind: 'speed', pos: [0.295, 0.86, 0.138], r: 0.052, min: 0, max: 200, step: 20, minor: 10, label: 'km/h', sweep: 4.2 },
  { kind: 'temp', pos: [0.38, 0.835, 0.138], r: 0.022, min: 40, max: 130, step: 45, minor: 15, red: 115, sweep: 1.7, marks: [[40, 'C'], [130, 'H']], label: '°C agua' },
];
export const FALCON_GAUGE_TILT = 0.15;
export const FALCON_TELLTALES = [['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['temp', 0xff2a1a], ['hand', 0xff2a1a], ['turnR', 0x3cff4a]];
export const FALCON_TELL_POS = { x0: 0.53, dx: -0.02, y: 0.835, z: 0.14, size: 0.011 };
export const falconGaugeTexture = r12GaugeTexture;

/** Palanca de cuatro al piso en la consola (la del Sprint). Origen = el pie. */
export function falconGearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.009, 0.011, 0.3, 6).translate(0, 0.15, 0), 0x2a2a2c);
  part(p, new THREE.SphereGeometry(0.028, 8, 6).translate(0, 0.31, 0), 0x141416);
  return mergeGeometries(p);
}
export const FALCON_LEVER_BASE = [0.0, 0.52, -0.18];
/** Palanca de columna de tres (la usa la C-10). Origen = el pie, en la columna. */
export function columnGearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.007, 0.009, 0.24, 6).rotateZ(Math.PI / 2).translate(-0.12, 0, 0), 0xb9bec4);
  part(p, new THREE.SphereGeometry(0.02, 8, 6).translate(-0.245, 0, 0), 0x141416);
  return mergeGeometries(p);
}
export const falconArm = r12Arm, falconHand = r12Hand;
export const FALCON_WHEEL_HUB = [0.38, 0.87, -0.04], FALCON_COLUMN_TILT = 0.45;

export function falconGlass() {
  const p = [];
  const glass = 0x2c3a44;
  slab(p, [0.56, 0.92], [0.06, 1.345], CX * 2 - 0.02, 0.012, glass); // parabrisas
  slab(p, [-1.45, 1.31], [TZ + 0.02, 0.97], CX * 2 - 0.04, 0.012, glass); // luneta
  for (const w of [WIN_F, WIN_R]) extrude(p, w, CX * 2 - 0.01, glass);
  return taper(mergeGeometries(p));
}

/** Ópticas separadas: faros, traseros (posición + freno), retroceso y giros de cada lado. */
export function falconLights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR;
    const side = (pts) => (s > 0 ? pts : mirrorPts(pts));
    plate(head, side(rect(0.61, 0.53, 0.82, 0.67)), 2.2, 0xffffff);
    plate(amber, side(IND), 2.196, 0xc87a1a); // giros que doblan la esquina
    part(amber, B(0.02, 0.15, 0.12), 0xc87a1a, s * 0.888, 0.6, 2.08);
    plate(tail, side(rect(0.56, 0.6, 0.86, 0.76)), -2.628, 0xffffff);
    plate(amber, side(rect(0.46, 0.6, 0.56, 0.76)), -2.629, 0xc87a1a);
    if (s < 0) plate(rev, side(rect(0.4, 0.6, 0.46, 0.76)), -2.63, 0xffffff); // retroceso en una esquina
  }
  plate(rev, rect(0.4, 0.6, 0.42, 0.62), -2.61, 0x333333); // (para que la geometría no quede vacía)
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

/** Rueda 175 SR 14 con la llanta deportiva cromada del Sprint (14 × 5 JJ, cinco ventanas). Eje = x. */
export function falconWheel() {
  const p = [];
  const R = FALCON_WHEEL_R, w = 0.085;
  const prof = [[0.18, -w], [0.25, -w - 0.006], [0.29, -w + 0.02], [R, -0.034], [R, 0.034], [0.29, w - 0.02], [0.25, w + 0.006], [0.18, w]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  part(p, new THREE.LatheGeometry(prof, 16), 0x1c1c1e);
  part(p, new THREE.CylinderGeometry(0.18, 0.18, 0.15, 14), CHROME); // llanta cromada
  for (const s of [-1, 1]) {
    for (let k = 0; k < 5; k++) { // cinco ventanas
      const g = new THREE.CylinderGeometry(0.035, 0.035, 0.022, 8);
      g.translate(Math.cos((k / 5) * Math.PI * 2 + 0.6) * 0.125, s * 0.074, Math.sin((k / 5) * Math.PI * 2 + 0.6) * 0.125);
      part(p, g, 0x1a1a1c);
    }
    part(p, new THREE.CylinderGeometry(0.045, 0.045, 0.03, 10), 0x2a2a2c, 0, s * 0.082, 0); // centro
    for (let k = 0; k < 5; k++) { // tuercas cromadas (para que se note que gira)
      const g = new THREE.CylinderGeometry(0.012, 0.012, 0.02, 6);
      g.translate(Math.cos((k / 5) * Math.PI * 2) * 0.08, s * 0.084, Math.sin((k / 5) * Math.PI * 2) * 0.08);
      part(p, g, CHROME);
    }
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
