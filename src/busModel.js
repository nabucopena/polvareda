import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';
import { r12GaugeTexture, r12Arm, r12Hand } from './r12Model.js';

// Colectivo urbano porteño sobre chasis Mercedes-Benz LO 1114 (Virrey del Pino, 1970–88), con la
// carrocería "frontal" de los años 70 que le hacían los carroceros de acá: caja recta y alta, frente
// plano con el parabrisas de dos hojas y el cartel de recorrido arriba, el motor adentro al lado del
// chofer (el "cajón"), puerta de adelante delante del eje y la de atrás en el medio, del lado derecho;
// pintura de dos colores con molduras cromadas y fileteado, ruedas traseras duales.
// Coordenadas: +z adelante, +x izquierda (el chofer va a la izquierda), y arriba; origen en el piso
// debajo del centro de gravedad. Eje delantero en z = +2,9 y trasero en z = −1,93 (4,83 m entre
// ejes). Largo 8,6 m (z de −3,85 a +4,75), ancho 2,48, alto 2,9 m.

export const BUS_WHEEL_R = 0.49; // 9.00 × 20
const ZF = 2.9, ZR = -1.93, WC = BUS_WHEEL_R, ARCH = 0.6;
const FZ = 4.72, RZ = -3.82; // frente y cola de la caja
const HW = 1.24; // medio ancho
const FLOOR = 0.86, SKIRT = 0.42, BELT = 1.42, WTOP = 2.32, ROOF = 2.86;

const CHROME = 0xc9ced3, BLACK = 0x18181a, SEAM = 0x2a2a2c;
const CREAM = 0xeee4c8, ROOFC = 0xf2efe6, STRIPE = 0xc8a23a;
const DASH = 0x2a2a2c, SEAT = 0x6a3a2a, SEAT_D = 0x4a281c, FLOORC = 0x3c3a36, LINER = 0xd8d2c2;

function extrude(list, pts, width, hex, { holes = [], x = 0 } = {}) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 4 });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  geo.translate(x, 0, 0);
  return part(list, geo, hex);
}
function plate(list, pts, z, hex, thick = 0.02, holes = []) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, z - thick / 2);
  return part(list, geo, hex);
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
const disc = (cx, cy, r, n = 14) => Array.from({ length: n }, (_, k) => [cx + r * Math.cos((k / n) * Math.PI * 2), cy + r * Math.sin((k / n) * Math.PI * 2)]);
function arch(zc) {
  const out = [];
  for (let k = 0; k <= 10; k++) { const t = (k / 10) * Math.PI; out.push([zc + ARCH * Math.cos(t), WC + 0.04 + ARCH * Math.sin(t)]); }
  return out;
}
// el techo se redondea en las puntas de arriba (la caja no es un ladrillo)
function roundTop(geo) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i), x = pos.getX(i);
    const t = Math.min(1, Math.max(0, (y - 2.6) / 0.27));
    if (t > 0 && Math.abs(x) > 0.6) pos.setX(i, x * (1 - 0.035 * t * t));
  }
  pos.needsUpdate = true;
  return geo;
}

// ---- costados: ventanillas (entre parantes) y puertas del lado derecho
const PILLARS = [3.42, 2.5, 1.55, 0.6, -0.25, -1.1, -2.0, -2.9, -3.62]; // z de los parantes, de adelante hacia atrás
const DOOR_F = [3.62, 4.52], DOOR_R = [-1.08, -0.27]; // puertas (lado derecho, −x)
const winsFor = (right) => {
  const out = [];
  for (let i = 0; i + 1 < PILLARS.length; i++) {
    let z1 = PILLARS[i] - 0.05, z2 = PILLARS[i + 1] + 0.05;
    if (right && z1 > DOOR_R[0] && z2 < DOOR_R[1] + 0.1) continue; // la puerta de atrás ocupa ese hueco
    out.push([z1, z2]);
  }
  out.unshift(right ? null : [4.5, 3.48]); // ventanilla del chofer (izquierda)
  return out.filter(Boolean);
};
const winPts = ([z1, z2]) => [[z1, BELT + 0.06], [z1, WTOP], [z2, WTOP], [z2, BELT + 0.06]];
const doorPts = ([z1, z2]) => [[z2, SKIRT + 0.02], [z2, WTOP + 0.06], [z1, WTOP + 0.06], [z1, SKIRT + 0.02]];

function sidePanel(right) {
  // contorno del costado con los arcos de las ruedas
  return [[FZ, SKIRT], [ZF + ARCH + 0.04, SKIRT], ...arch(ZF), [ZF - ARCH - 0.04, SKIRT], [ZR + ARCH + 0.04, SKIRT], ...arch(ZR), [ZR - ARCH - 0.04, SKIRT],
    [RZ, SKIRT], [RZ, ROOF - 0.02], [FZ, ROOF - 0.02]];
}

/** Carrocería pintada (abajo del color del jugador, arriba crema) + cromados + interior. */
export function busBody(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.7).getHex();
  for (const s of [1, -1]) {
    const right = s < 0, x = s * (HW - 0.025);
    const holes = [...winsFor(right).map(winPts), ...(right ? [doorPts(DOOR_F), doorPts(DOOR_R)] : [])];
    // chapa de abajo (color) y de arriba (crema), como dos pieles con los mismos huecos
    extrude(p, sidePanel(right), 0.05, paint, { holes, x });
    // la piel crema arranca en la cintura: los huecos de las puertas se recortan ahí (no pueden salirse del borde)
    const cut = ([z1, z2]) => [[z2, BELT + 0.01], [z2, WTOP + 0.06], [z1, WTOP + 0.06], [z1, BELT + 0.01]];
    extrude(p, [[FZ, BELT - 0.03], [FZ, ROOF - 0.02], [RZ, ROOF - 0.02], [RZ, BELT - 0.03]], 0.012, CREAM, { holes: [...winsFor(right).map(winPts), ...(right ? [cut(DOOR_F), cut(DOOR_R)] : [])], x: x + s * 0.026 });
    extrude(p, sidePanel(right), 0.02, LINER, { holes, x: s * (HW - 0.07) }); // tapizado de adentro
    const xo = s * (HW + 0.012);
    // molduras cromadas a lo largo (la de la cintura y la de abajo) y el fileteado entre ellas
    part(p, B(0.02, 0.035, FZ - RZ), CHROME, xo + s * 0.006, BELT, (FZ + RZ) / 2);
    part(p, B(0.02, 0.03, FZ - RZ), CHROME, xo + s * 0.006, 0.98, (FZ + RZ) / 2);
    part(p, B(0.01, 0.025, FZ - RZ - 0.4), STRIPE, xo + s * 0.004, 1.18, (FZ + RZ) / 2);
    part(p, B(0.01, 0.012, FZ - RZ - 0.6), 0xb02a1e, xo + s * 0.004, 1.22, (FZ + RZ) / 2);
    part(p, B(0.012, 0.05, FZ - RZ), shade, xo, SKIRT + 0.04, (FZ + RZ) / 2); // zócalo
    // "gotero" cromado sobre las ventanillas
    part(p, B(0.05, 0.02, FZ - RZ - 0.2), CHROME, s * (HW + 0.02), WTOP + 0.1, (FZ + RZ) / 2 - 0.05);
    // parantes negros entre los vidrios
    for (const z of PILLARS) if (!(right && z < DOOR_R[1] + 0.1 && z > DOOR_R[0] - 0.1)) part(p, B(0.03, WTOP - BELT - 0.04, 0.1), BLACK, xo, (WTOP + BELT + 0.04) / 2, z);
    // marcos de las ventanillas corredizas (la mitad de arriba se abre)
    for (const w of winsFor(right)) part(p, B(0.026, 0.025, Math.abs(w[0] - w[1])), 0x9a9da2, xo, 2.02, (w[0] + w[1]) / 2);
  }
  // puertas plegadizas de dos hojas (vidrio arriba, chapa abajo), un poco metidas adentro
  for (const D of [DOOR_F, DOOR_R]) {
    const w = (D[1] - D[0]) / 2;
    for (let k = 0; k < 2; k++) {
      const zc = D[0] + w * (k + 0.5);
      part(p, B(0.03, 0.85, w - 0.03), paint, -(HW - 0.08), SKIRT + 0.46, zc);
      for (const y of [1.06, 1.48, WTOP + 0.02]) part(p, B(0.034, 0.04, w - 0.03), 0x8d9298, -(HW - 0.075), y, zc);
      for (const dz of [-1, 1]) part(p, B(0.034, WTOP - SKIRT, 0.03), 0x8d9298, -(HW - 0.075), (WTOP + SKIRT) / 2 + 0.02, zc + dz * (w / 2 - 0.02));
    }
    part(p, B(0.6, 0.18, D[1] - D[0] - 0.04), 0x2a2826, -(HW - 0.38), SKIRT + 0.12, (D[0] + D[1]) / 2); // escalón
  }
  // techo, frente y cola
  part(p, B(HW * 2, 0.06, FZ - RZ), ROOFC, 0, ROOF, (FZ + RZ) / 2);
  part(p, B(HW * 2 - 0.3, 0.05, 0.9), 0xd8d4c8, 0, ROOF + 0.05, -0.6); // escotilla/ventilación
  // ---- frente plano: parabrisas de dos hojas, cartel de recorrido arriba, faros abajo en las puntas
  const WS = [rect(-HW + 0.1, 1.38, -0.03, 2.38), rect(0.03, 1.38, HW - 0.1, 2.38)]; // las dos hojas del parabrisas
  plate(p, rect(-HW, SKIRT, HW, ROOF - 0.02), FZ, paint, 0.05, WS);
  plate(p, rect(-HW, 1.3, HW, ROOF - 0.02), FZ + 0.03, CREAM, 0.012, WS);
  plate(p, rect(-HW + 0.05, FLOOR, HW - 0.05, ROOF - 0.05), FZ - 0.035, 0x3a3836, 0.012, WS); // revestimiento de adentro
  for (const x of [0, HW - 0.07, -HW + 0.07]) part(p, B(x ? 0.16 : 0.1, 1.06, 0.06), 0x1c1c1e, x, 1.88, FZ - 0.06); // parantes por dentro
  for (const [x0, y0, x1, y1] of [[-HW + 0.08, 2.36, HW - 0.08, 2.4], [-HW + 0.08, 1.36, HW - 0.08, 1.4], [-HW + 0.08, 1.36, -HW + 0.12, 2.4], [HW - 0.12, 1.36, HW - 0.08, 2.4], [-0.04, 1.36, 0.04, 2.4]])
    part(p, B(x1 - x0, y1 - y0, 0.03), BLACK, (x0 + x1) / 2, (y0 + y1) / 2, FZ + 0.05); // burletes y parante del medio
  part(p, B(1.94, 0.3, 0.03), 0x0b0b0c, 0, 2.6, FZ + 0.045); // cartel de recorrido
  for (let k = 0; k < 7; k++) part(p, B(0.1 + (k % 3) * 0.04, 0.12, 0.01), 0xf2d27a, -0.72 + k * 0.24, 2.6, FZ + 0.062); // número y recorrido (luces)
  part(p, B(HW * 2 + 0.02, 0.05, 0.12), CHROME, 0, 2.79, FZ + 0.06); // visera
  part(p, B(HW * 2 - 0.1, 0.03, 0.02), CHROME, 0, 1.3, FZ + 0.045);
  // parrilla del radiador al medio (el motor está adelante) y faros redondos dobles en las puntas
  part(p, B(0.9, 0.32, 0.02), 0x0e0e0f, 0, 0.88, FZ + 0.035);
  for (let k = 0; k < 6; k++) part(p, B(0.86, 0.018, 0.016), CHROME, 0, 0.75 + k * 0.052, FZ + 0.045);
  part(p, B(0.94, 0.03, 0.03), CHROME, 0, 1.06, FZ + 0.045);
  part(p, B(0.06, 0.05, 0.02), 0xc9ced3, 0, 1.15, FZ + 0.05); // estrella (sin marca: un disco)
  for (const s of [-1, 1]) for (const hx of [0.88, 0.62]) plate(p, disc(s * hx, 0.86, 0.105), FZ + 0.04, CHROME, 0.02);
  // fileteado en el frente (debajo del parabrisas)
  part(p, B(HW * 2 - 0.2, 0.025, 0.012), STRIPE, 0, 1.2, FZ + 0.05);
  part(p, B(HW * 2 - 0.4, 0.012, 0.012), 0xb02a1e, 0, 1.24, FZ + 0.05);
  // paragolpes
  part(p, B(HW * 2 + 0.06, 0.16, 0.12), CHROME, 0, 0.56, FZ + 0.08);
  part(p, B(HW * 2 + 0.04, 0.14, 0.1), CHROME, 0, 0.55, RZ - 0.07);
  // cola: luneta de dos vidrios, faros chicos abajo en las puntas
  const LUN = [rect(-HW + 0.2, 1.66, -0.03, 2.4), rect(0.03, 1.66, HW - 0.2, 2.4)];
  plate(p, rect(-HW, SKIRT, HW, ROOF - 0.02), RZ, paint, 0.05, LUN);
  plate(p, rect(-HW, BELT, HW, ROOF - 0.02), RZ - 0.03, CREAM, 0.012, LUN);
  plate(p, rect(-HW + 0.05, FLOOR, HW - 0.05, ROOF - 0.05), RZ + 0.035, LINER, 0.012, LUN);
  part(p, B(0.06, 0.75, 0.03), BLACK, 0, 2.03, RZ - 0.05);
  part(p, B(HW * 2 - 0.1, 0.03, 0.02), CHROME, 0, BELT, RZ - 0.045);
  part(p, B(1.0, 0.16, 0.02), 0x0b0b0c, 0, 2.6, RZ - 0.04); // número de la línea atrás
  for (let k = 0; k < 3; k++) part(p, B(0.12, 0.1, 0.01), 0xf2d27a, -0.16 + k * 0.16, 2.6, RZ - 0.055);
  // patentes
  for (const [y, z] of [[0.7, FZ + 0.05], [0.8, RZ - 0.05]]) {
    part(p, B(0.4, 0.12, 0.012), 0xe8e8e8, 0, y, z);
    part(p, B(0.37, 0.095, 0.016), 0x111113, 0, y, z + Math.sign(z) * 0.004);
    for (let k = 0; k < 6; k++) part(p, B(0.028, 0.05, 0.018), 0xe8e8e8, -0.13 + k * 0.052 + (k > 2 ? 0.02 : 0), y, z + Math.sign(z) * 0.006);
  }
  // espejos de brazo largo a los dos lados, adelante
  for (const s of [-1, 1]) {
    part(p, B(0.3, 0.02, 0.02), CHROME, s * (HW + 0.15), 2.1, FZ - 0.05);
    part(p, B(0.02, 0.4, 0.02), CHROME, s * (HW + 0.3), 1.9, FZ - 0.05);
  }
  // pasaruedas, chasis y escape
  for (const z of [ZF, ZR]) part(p, B(HW * 2 - 0.1, 0.62, ARCH * 2 + 0.1), 0x0e0e0f, 0, WC + 0.36, z);
  part(p, B(0.9, 0.24, 8.0), 0x101010, 0, 0.56, 0.4);
  { const g = new THREE.CylinderGeometry(0.045, 0.045, 0.4, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, -0.7, 0.38, RZ + 0.1); }
  // ---- interior: piso, asientos de a dos con el pasillo al medio, caños, el cajón del motor
  part(p, B(HW * 2 - 0.1, 0.05, FZ - RZ - 0.1), FLOORC, 0, FLOOR, (FZ + RZ) / 2);
  part(p, B(HW * 2 - 0.1, 0.02, FZ - RZ - 0.1), LINER, 0, ROOF - 0.05, (FZ + RZ) / 2);
  part(p, B(HW * 2 - 0.12, 0.42, 0.45), DASH, 0, 1.38, FZ - 0.28); // tablero a todo lo ancho
  part(p, B(0.62, 0.16, 0.04), 0x141414, 0.72, 1.55, FZ - 0.52); // fondo de los relojes
  part(p, B(0.72, 0.62, 1.15), 0x3a3836, -0.05, FLOOR + 0.31, ZF - 0.05); // cajón del motor (el OM 352 entre el chofer y la puerta)
  part(p, B(0.74, 0.04, 1.17), 0x2a2826, -0.05, FLOOR + 0.63, ZF - 0.05);
  part(p, B(0.5, 0.12, 0.5), SEAT, 0.72, FLOOR + 0.42, 3.45); // asiento del chofer
  { const back = B(0.5, 0.62, 0.1); back.rotateX(0.14); part(p, back, SEAT, 0.72, FLOOR + 0.78, 3.17); }
  part(p, B(0.2, 0.45, 0.25), 0x3a3a3c, -0.62, FLOOR + 0.5, 3.35); // máquina de boletos
  part(p, B(0.16, 0.12, 0.2), 0x9a8a4a, -0.62, FLOOR + 0.78, 3.35);
  for (let z = 2.0; z > RZ + 0.5; z -= 0.78) {
    for (const s of [-1, 1]) {
      if (s < 0 && z < DOOR_R[1] + 0.35 && z > DOOR_R[0] - 0.1) continue; // frente a la puerta de atrás no hay asientos
      const xc = s * (HW - 0.48);
      part(p, B(0.86, 0.1, 0.44), SEAT, xc, FLOOR + 0.43, z);
      const back = B(0.86, 0.5, 0.08); back.rotateX(0.12); part(p, back, SEAT_D, xc, FLOOR + 0.72, z - 0.24);
      part(p, B(0.86, 0.025, 0.025), CHROME, xc, FLOOR + 0.98, z - 0.27); // agarradera
      part(p, B(0.05, 0.38, 0.3), 0x2a2a2c, xc, FLOOR + 0.2, z);
    }
  }
  part(p, B(0.86, 0.1, 0.44), SEAT, 0, FLOOR + 0.43, RZ + 0.35); // asiento largo del fondo
  part(p, B(HW * 2 - 0.15, 0.1, 0.44), SEAT, 0, FLOOR + 0.43, RZ + 0.35);
  { const back = B(HW * 2 - 0.15, 0.55, 0.08); back.rotateX(0.1); part(p, back, SEAT_D, 0, FLOOR + 0.75, RZ + 0.12); }
  for (const s of [-1, 1]) part(p, B(0.03, 0.03, FZ - RZ - 1.4), CHROME, s * 0.42, ROOF - 0.25, (FZ + RZ) / 2 - 0.4); // pasamanos del techo
  for (const z of [3.55, 2.3, DOOR_R[1] + 0.05, DOOR_R[0] - 0.05]) {
    const g = new THREE.CylinderGeometry(0.018, 0.018, ROOF - FLOOR, 6); part(p, g, 0xd6b04a, -0.42, (ROOF + FLOOR) / 2, z); // caños verticales
  }
  return roundTop(mergeGeometries(p));
}

/** Volante grande, casi acostado (dirección hidráulica ZF), de dos rayos. */
export function busSteeringWheel() {
  const p = [], R = 0.24, DARK = 0x1a1817;
  part(p, new THREE.TorusGeometry(R, 0.016, 5, 28), DARK);
  for (const s of [-1, 1]) { const g = B(R - 0.05, 0.03, 0.016); part(p, g, DARK, s * (0.05 + (R - 0.05) / 2), -0.01, 0); }
  part(p, new THREE.CylinderGeometry(0.06, 0.06, 0.04, 12).rotateX(Math.PI / 2), 0x242120, 0, -0.01, 0);
  part(p, new THREE.CylinderGeometry(0.035, 0.04, 0.5, 10).rotateX(Math.PI / 2), DARK, 0, -0.01, 0.27);
  return mergeGeometries(p);
}

export const BUS_GAUGES = [
  { kind: 'speed', pos: [0.84, 1.55, FZ - 0.545], r: 0.06, min: 0, max: 120, step: 20, minor: 10, label: 'km/h', sweep: 4.0 },
  { kind: 'rpm', pos: [0.6, 1.55, FZ - 0.545], r: 0.05, min: 0, max: 3.5, step: 0.5, minor: 0.25, red: 2.8, label: 'x1000 rpm', sweep: 4.0 },
  { kind: 'temp', pos: [0.72, 1.5, FZ - 0.545], r: 0.022, min: 40, max: 130, step: 45, minor: 15, red: 115, sweep: 1.7, marks: [[40, 'C'], [130, 'H']], label: '°C agua' },
];
export const BUS_GAUGE_TILT = 0.35;
export const BUS_TELLTALES = [['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['temp', 0xff2a1a], ['hand', 0xff2a1a], ['turnR', 0x3cff4a]];
export const BUS_TELL_POS = { x0: 0.9, dx: -0.03, y: 1.615, z: FZ - 0.545, size: 0.012 };
export const busGaugeTexture = r12GaugeTexture;

/** Palanca larga de la caja de cinco, al piso a la derecha del chofer. Origen = el pie. */
export function busGearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.012, 0.015, 0.62, 6).translate(0, 0.31, 0), 0x2a2a2c);
  part(p, new THREE.SphereGeometry(0.035, 8, 6).translate(0, 0.64, 0), 0x111111);
  return mergeGeometries(p);
}
export const BUS_LEVER_BASE = [0.36, FLOOR + 0.05, 3.62];
// MB G 3/36 de cinco: R arriba a la izquierda, 1-2, 3-4, 5 a la derecha
export const BUS_LEVER_POS = { '-1': [-0.26, 0.2], 0: [0, 0], 1: [-0.13, -0.2], 2: [-0.13, 0.2], 3: [0, -0.2], 4: [0, 0.2], 5: [0.13, -0.2] };
export const busArm = r12Arm, busHand = r12Hand;
export const BUS_WHEEL_HUB = [0.72, 1.72, 4.02], BUS_COLUMN_TILT = 1.05;

export function busGlass() {
  const p = [], glass = 0x2c3a44;
  part(p, B(HW * 2 - 0.26, 0.96, 0.012), glass, 0, 1.88, FZ + 0.052); // parabrisas (dos hojas)
  part(p, B(HW * 2 - 0.4, 0.74, 0.012), glass, 0, 2.03, RZ - 0.052); // luneta
  for (const s of [1, -1]) {
    for (const w of winsFor(s < 0)) part(p, B(0.012, WTOP - BELT - 0.08, Math.abs(w[0] - w[1]) - 0.02), glass, s * (HW - 0.03), (WTOP + BELT + 0.06) / 2, (w[0] + w[1]) / 2);
  }
  for (const D of [DOOR_F, DOOR_R]) part(p, B(0.012, 0.8, D[1] - D[0] - 0.08), glass, -(HW - 0.075), 1.88, (D[0] + D[1]) / 2);
  return mergeGeometries(p);
}

export function busLights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR;
    for (const hx of [0.88, 0.62]) plate(head, disc(s * hx, 0.86, 0.085), FZ + 0.055, 0xffffff);
    plate(amber, disc(s * 1.08, 0.86, 0.05), FZ + 0.05, 0xc87a1a); // giros afuera de los faros
    part(amber, B(0.02, 0.06, 0.14), 0xc87a1a, s * (HW + 0.015), 0.98, FZ - 0.4); // al costado
    // atrás: faros verticales chicos en las puntas (posición/freno arriba, giro abajo)
    plate(tail, s > 0 ? rect(0.95, 0.95, 1.15, 1.2) : rect(-1.15, 0.95, -0.95, 1.2), RZ - 0.055, 0xffffff);
    plate(amber, s > 0 ? rect(0.95, 0.72, 1.15, 0.92) : rect(-1.15, 0.72, -0.95, 0.92), RZ - 0.056, 0xc87a1a);
    plate(rev, s > 0 ? rect(0.75, 0.72, 0.9, 0.85) : rect(-0.9, 0.72, -0.75, 0.85), RZ - 0.056, 0xffffff);
  }
  // luces de gálibo arriba (las chiquitas naranjas en las puntas del techo)
  for (const s of [-1, 1]) part(tail, B(0.06, 0.04, 0.03), 0xffffff, s * 1.1, ROOF - 0.08, RZ - 0.04);
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

function wheelGeo(dual) {
  const p = [];
  const R = BUS_WHEEL_R, w = 0.12;
  const one = (dx) => {
    const prof = [[0.3, -w], [0.38, -w - 0.008], [0.45, -w + 0.02], [R, -0.06], [R, 0.06], [0.45, w - 0.02], [0.38, w + 0.008], [0.3, w]]
      .map(([r, y]) => new THREE.Vector2(r, y + dx));
    part(p, new THREE.LatheGeometry(prof, 18), 0x1c1c1e);
    part(p, new THREE.CylinderGeometry(0.3, 0.3, w * 2, 14).translate(0, dx, 0), 0x8a1e1a); // llanta de chapa pintada
  };
  if (dual) { one(-0.135); one(0.135); } else one(0);
  for (const s of [-1, 1]) {
    const y = s * (dual ? 0.26 : 0.125);
    part(p, new THREE.CylinderGeometry(0.15, 0.16, 0.03, 12), 0x6a6c70, 0, y, 0); // maza
    for (let k = 0; k < 8; k++) { // tuercas (para que se note que gira)
      const g = new THREE.CylinderGeometry(0.016, 0.016, 0.03, 6);
      g.translate(Math.cos((k / 8) * Math.PI * 2) * 0.12, y + s * 0.01, Math.sin((k / 8) * Math.PI * 2) * 0.12);
      part(p, g, 0x303030);
    }
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
/** Rueda 9.00 × 20 de llanta de chapa. Eje = x. */
export const busWheel = () => wheelGeo(false);
/** Atrás, duales (dos cubiertas por lado). */
export const busWheelRear = () => wheelGeo(true);
