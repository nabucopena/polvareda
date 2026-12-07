import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';
import { r12GaugeTexture, r12Arm, r12Hand } from './r12Model.js';

// Unimog 406 (U 84) con cabina cerrada, low-poly, a escala real.
// Coordenadas: +z adelante, +x izquierda (el chofer), y arriba; origen en el piso debajo del centro
// de gravedad. Eje delantero en z = +1,047 y trasero en z = −1,333 (2,38 m entre ejes). Largo
// ~4,16 m (z de −2,28 a +1,88 con el paragolpes), ancho 2,0 (cabina) / 2,13 (ruedas), alto 2,3.
// Lo que lo distingue: el capó angosto y corto con la parrilla de ranuras, los guardabarros
// delanteros chatos y separados (las ruedas enormes asoman abajo) con los faros redondos en la
// punta, la cabina cuadrada de vidrios planos, la caja volcadora de barandas bajas atrás, el
// chasis alto sobre los ejes pórtico (las cajas de engranajes bajan hasta las mazas) y los
// espirales a la vista. Paragolpes con la placa para implementos y los ganchos.

export const UNIMOG_WHEEL_R = 0.48; // 10.5 – 20
const ZF = 1.047, ZR = -1.333, WC = UNIMOG_WHEEL_R;
const CABW = 1.96, CAB_F = 0.74, CAB_R = -0.36; // la cabina va casi sobre el eje delantero
const FLOOR = 1.12, BELT = 1.6, ROOF = 2.28;
const HOOD_W = 0.98, HOOD_Z = 1.72, HOOD_Y = 1.5;
const BED_F = -0.3, BED_R = -2.2, BED_Y = 1.22, BEDW = 1.94; // caja de 1,9 m (la de fábrica: 1950 × 1890)

const BLACK = 0x18181a, SEAM = 0x2a2a2c, CHROME = 0xb8bdc2, RUBBER = 0x141416;
const DASH = 0x2a2a2a, SEAT = 0x3a3632, LINER = 0x6a6a62, FRAME = 0x1e1e1e, SPRING = 0xd8b22a;

function extrude(list, pts, width, hex, { holes = [], x = 0 } = {}) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 4 });
  geo.translate(0, 0, -width / 2);
  geo.rotateY(-Math.PI / 2);
  geo.translate(x, 0, 0);
  return part(list, geo, hex);
}
function slab(list, [z1, y1], [z2, y2], width, thick, hex, x = 0) {
  const dz = z2 - z1, dy = y2 - y1, len = Math.hypot(dz, dy);
  return part(list, B(width, thick, len), hex, x, (y1 + y2) / 2, (z1 + z2) / 2, Math.atan2(-dy, dz));
}
function plate(list, pts, z, hex, thick = 0.02, holes = []) {
  const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, y]) => new THREE.Vector2(x, y))));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  geo.translate(0, 0, z - thick / 2);
  return part(list, geo, hex);
}
const rect = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// costado de la cabina con la puerta y su ventanilla (vidrios planos, esquinas apenas redondeadas)
const CAB_SIDE = [[CAB_F, FLOOR - 0.05], [CAB_F, BELT], [CAB_F - 0.1, ROOF - 0.04], [CAB_R + 0.04, ROOF - 0.04], [CAB_R, ROOF - 0.12], [CAB_R, FLOOR - 0.05]];
const WIN = [[CAB_F - 0.06, BELT + 0.04], [CAB_F - 0.15, ROOF - 0.12], [CAB_R + 0.12, ROOF - 0.12], [CAB_R + 0.12, BELT + 0.04]];
const WS_HOLE = rect(-CABW / 2 + 0.1, BELT + 0.04, CABW / 2 - 0.1, ROOF - 0.12);

/** Carrocería pintada + chasis, ejes pórtico a la vista, espirales, caja e interior. */
export function unimogBody(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.7).getHex();
  // ---- chasis de largueros (bajan un poco adelante) y travesaños
  for (const s of [-1, 1]) {
    part(p, B(0.1, 0.2, 3.95), FRAME, s * 0.42, 0.98, -0.25);
    // espirales y amortiguadores sobre cada punta de eje (a la vista, entre el chasis y el eje)
    for (const z of [ZF, ZR]) {
      for (let k = 0; k < 6; k++) part(p, new THREE.TorusGeometry(0.1, 0.018, 4, 10).rotateX(Math.PI / 2), SPRING, s * 0.5, 0.74 + k * 0.045, z + (z > 0 ? -0.18 : 0.18));
      part(p, B(0.05, 0.3, 0.05), 0x333333, s * 0.62, 0.8, z + (z > 0 ? 0.16 : -0.16));
    }
  }
  for (const z of [1.65, 0.6, -0.4, -1.3, -2.15]) part(p, B(0.84, 0.12, 0.08), FRAME, 0, 0.98, z);
  // tubos de empuje: van de cada eje a la caja, al medio (el árbol de transmisión va adentro)
  slab(p, [ZF - 0.05, 0.72], [0.15, 0.82], 0.12, 0.12, 0x2a2a2c);
  slab(p, [ZR + 0.05, 0.72], [-0.35, 0.82], 0.12, 0.12, 0x2a2a2c);
  part(p, B(0.42, 0.34, 0.6), 0x2a2a2c, 0, 0.85, -0.1); // caja de cambios al medio del chasis
  // barras Panhard (el eje de costado)
  slab(p, [ZF + 0.12, 0.7], [ZF + 0.12, 0.92], 0.04, 0.04, 0x333333, 0.3);
  part(p, B(0.9, 0.04, 0.04), 0x333333, 0, 0.8, ZF + 0.12);
  part(p, B(0.9, 0.04, 0.04), 0x333333, 0, 0.8, ZR - 0.12);
  // ---- capó angosto y corto, con la parrilla de ranuras al frente
  extrude(p, [[CAB_F, 1.0], [CAB_F, HOOD_Y + 0.02], [1.2, HOOD_Y], [HOOD_Z - 0.04, HOOD_Y - 0.04], [HOOD_Z, HOOD_Y - 0.08], [HOOD_Z, 1.0]], HOOD_W, paint);
  plate(p, rect(-HOOD_W / 2 + 0.06, 1.06, HOOD_W / 2 - 0.06, HOOD_Y - 0.12), HOOD_Z + 0.012, 0x0e0e0f, 0.012);
  for (let k = 0; k < 7; k++) part(p, B(HOOD_W - 0.16, 0.022, 0.02), shade, 0, 1.1 + k * 0.042, HOOD_Z + 0.02); // ranuras
  part(p, B(0.08, 0.08, 0.02), CHROME, 0, HOOD_Y - 0.06, HOOD_Z + 0.024); // estrella (un disco, sin marca)
  for (const x of [-0.3, 0.3]) slab(p, [CAB_F + 0.05, HOOD_Y + 0.025], [HOOD_Z - 0.05, HOOD_Y - 0.035], 0.012, 0.01, SEAM, x); // bisagras/juntas
  // ---- guardabarros delanteros chatos, separados del capó, con los faros redondos en la punta
  for (const s of [-1, 1]) {
    const xc = s * 0.83;
    extrude(p, [[CAB_F, 1.08], [CAB_F, 1.2], [HOOD_Z - 0.06, 1.2], [HOOD_Z, 1.14], [HOOD_Z, 1.02], [HOOD_Z - 0.3, 1.0], [ZF + 0.25, 1.0], [CAB_F + 0.05, 1.08]], 0.48, paint, { x: xc });
    part(p, new THREE.CylinderGeometry(0.11, 0.11, 0.08, 14).rotateX(Math.PI / 2), shade, xc, 1.11, HOOD_Z - 0.02); // casco del faro
    part(p, new THREE.CylinderGeometry(0.105, 0.105, 0.02, 14).rotateX(Math.PI / 2), CHROME, xc, 1.11, HOOD_Z + 0.02);
    part(p, B(0.2, 0.012, 0.6), shade, xc, 1.205, (HOOD_Z + CAB_F) / 2 + 0.2); // pliegue
    // estribo de la cabina (sube alto: dos escalones)
    part(p, B(0.3, 0.03, 0.42), BLACK, s * (CABW / 2 - 0.05), 0.72, CAB_F - 0.55);
    part(p, B(0.26, 0.03, 0.36), BLACK, s * (CABW / 2 - 0.05), 0.42, CAB_F - 0.55);
  }
  // ---- cabina cuadrada
  for (const s of [-1, 1]) {
    extrude(p, CAB_SIDE, 0.04, paint, { holes: [WIN], x: s * (CABW / 2 - 0.02) });
    extrude(p, CAB_SIDE, 0.015, LINER, { holes: [WIN], x: s * (CABW / 2 - 0.06) });
    const xo = s * (CABW / 2 + 0.004);
    for (const z of [CAB_F - 0.02, CAB_R + 0.06]) part(p, B(0.012, BELT - FLOOR + 0.05, 0.012), SEAM, xo, (BELT + FLOOR) / 2 - 0.02, z); // la puerta
    part(p, B(0.03, 0.03, 0.14), CHROME, xo + s * 0.01, BELT - 0.08, CAB_R + 0.2); // manija
    for (let i = 0; i < WIN.length; i++) slab(p, WIN[i], WIN[(i + 1) % WIN.length], 0.035, 0.016, BLACK, xo); // burletes
    part(p, B(0.012, 0.02, CAB_F - CAB_R), shade, xo, BELT - 0.02, (CAB_F + CAB_R) / 2); // pliegue de la cintura
  }
  // frente de la cabina con el parabrisas plano de una pieza (el capó tapa la parte de abajo)
  plate(p, rect(-CABW / 2, FLOOR - 0.05, CABW / 2, ROOF - 0.04), CAB_F - 0.01, paint, 0.04, [WS_HOLE]);
  plate(p, rect(-CABW / 2 + 0.05, BELT, CABW / 2 - 0.05, ROOF - 0.06), CAB_F - 0.035, LINER, 0.012, [WS_HOLE]); // revestimiento de adentro
  for (const [x0, y0, x1, y1] of [[-CABW / 2 + 0.08, ROOF - 0.14, CABW / 2 - 0.08, ROOF - 0.1], [-CABW / 2 + 0.08, BELT + 0.02, CABW / 2 - 0.08, BELT + 0.06], [-CABW / 2 + 0.08, BELT + 0.02, -CABW / 2 + 0.12, ROOF - 0.1], [CABW / 2 - 0.12, BELT + 0.02, CABW / 2 - 0.08, ROOF - 0.1]])
    part(p, B(x1 - x0, y1 - y0, 0.02), BLACK, (x0 + x1) / 2, (y0 + y1) / 2, CAB_F + 0.012);
  // techo y espalda de la cabina con la luneta chica
  part(p, B(CABW, 0.05, CAB_F - CAB_R - 0.06), paint, 0, ROOF - 0.02, (CAB_F + CAB_R) / 2 - 0.05);
  part(p, B(CABW - 0.1, 0.03, CAB_F - CAB_R - 0.2), shade, 0, ROOF + 0.01, (CAB_F + CAB_R) / 2 - 0.05); // nervio del techo
  plate(p, rect(-CABW / 2, FLOOR - 0.05, CABW / 2, ROOF - 0.08), CAB_R + 0.02, paint, 0.04, [rect(-0.5, BELT + 0.1, 0.5, ROOF - 0.25)]);
  // ---- caja de atrás: piso de chapa con barandas bajas que se rebaten
  part(p, B(BEDW, 0.06, BED_F - BED_R), paint, 0, BED_Y, (BED_F + BED_R) / 2);
  for (const s of [-1, 1]) {
    part(p, B(0.04, 0.38, BED_F - BED_R), paint, s * (BEDW / 2 - 0.02), BED_Y + 0.22, (BED_F + BED_R) / 2);
    for (let k = 0; k < 3; k++) part(p, B(0.012, 0.02, BED_F - BED_R - 0.1), shade, s * (BEDW / 2 + 0.002), BED_Y + 0.1 + k * 0.12, (BED_F + BED_R) / 2); // nervios
    for (const z of [BED_F - 0.3, (BED_F + BED_R) / 2, BED_R + 0.3]) part(p, B(0.03, 0.06, 0.03), BLACK, s * (BEDW / 2 + 0.01), BED_Y + 0.36, z); // ganchos de la lona
  }
  part(p, B(BEDW, 0.38, 0.04), paint, 0, BED_Y + 0.22, BED_F); // frente de la caja
  part(p, B(BEDW, 0.38, 0.04), paint, 0, BED_Y + 0.22, BED_R); // compuerta
  for (let k = 0; k < 3; k++) part(p, B(BEDW - 0.1, 0.02, 0.012), shade, 0, BED_Y + 0.1 + k * 0.12, BED_R - 0.022);
  // auxilio parado en la caja, contra el frente
  { const g = new THREE.CylinderGeometry(WC, WC, 0.26, 16).rotateZ(Math.PI / 2).rotateY(Math.PI / 2); part(p, g, RUBBER, 0, BED_Y + 0.5, BED_F - 0.2);
    const h = new THREE.CylinderGeometry(0.28, 0.28, 0.28, 12).rotateZ(Math.PI / 2).rotateY(Math.PI / 2); part(p, h, 0x7a7d80, 0, BED_Y + 0.5, BED_F - 0.2); }
  // guardabarros traseros: chapas chatas sobre las ruedas, debajo de la caja
  for (const s of [-1, 1]) part(p, B(0.5, 0.04, 1.05), shade, s * 0.83, BED_Y - 0.06, ZR);
  // ---- paragolpes de chapa con la placa para implementos, ganchos y la toma de fuerza
  part(p, B(2.0, 0.22, 0.14), BLACK, 0, 0.82, 1.8);
  part(p, B(0.9, 0.36, 0.04), shade, 0, 0.82, 1.88); // placa de implementos
  for (const x of [-0.75, 0.75]) part(p, new THREE.TorusGeometry(0.05, 0.015, 4, 8, Math.PI).rotateY(Math.PI / 2), 0xb03020, x, 0.7, 1.88); // ganchos
  part(p, new THREE.CylinderGeometry(0.035, 0.035, 0.14, 6).rotateX(Math.PI / 2), 0x555555, 0, 0.64, 1.89); // toma de fuerza
  part(p, B(1.8, 0.14, 0.1), BLACK, 0, 0.88, BED_R - 0.08); // atrás
  part(p, new THREE.CylinderGeometry(0.035, 0.035, 0.16, 6).rotateX(Math.PI / 2), 0x555555, 0, 0.72, BED_R - 0.1);
  // patentes
  for (const [y, z] of [[0.82, 1.9], [0.98, BED_R - 0.14]]) {
    part(p, B(0.4, 0.12, 0.012), 0xe8e8e8, 0, y + 0.18, z);
    part(p, B(0.37, 0.095, 0.016), 0x111113, 0, y + 0.18, z + Math.sign(z) * 0.004);
  }
  // espejos de brazo, toma de aire alta a la izquierda (al costado del parabrisas) y escape
  for (const s of [-1, 1]) {
    part(p, B(0.22, 0.02, 0.02), BLACK, s * (CABW / 2 + 0.1), 1.95, CAB_F - 0.05);
    part(p, B(0.02, 0.3, 0.02), BLACK, s * (CABW / 2 + 0.2), 1.85, CAB_F - 0.05);
  }
  part(p, new THREE.CylinderGeometry(0.07, 0.07, 0.75, 8), BLACK, 0.6, 1.95, CAB_F + 0.06);
  part(p, new THREE.CylinderGeometry(0.09, 0.07, 0.12, 8), BLACK, 0.6, 2.36, CAB_F + 0.06);
  { const g = new THREE.CylinderGeometry(0.035, 0.035, 0.6, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, -0.6, 0.86, -1.9); }
  // ---- interior: tablero de chapa, dos asientos, palancas en el piso (cambios, grupos, reversa)
  part(p, B(CABW - 0.08, 0.04, CAB_F - CAB_R - 0.05), 0x2c2c2c, 0, FLOOR, (CAB_F + CAB_R) / 2);
  part(p, B(CABW - 0.1, 0.3, 0.22), DASH, 0, BELT - 0.08, CAB_F - 0.14);
  part(p, B(CABW - 0.1, 0.025, 0.26), paint, 0, BELT + 0.06, CAB_F - 0.14);
  part(p, B(0.5, 0.14, 0.02), 0x121212, 0.42, BELT - 0.02, CAB_F - 0.26);
  part(p, B(0.34, 0.5, 0.5), 0x2a2a2a, 0, FLOOR + 0.25, CAB_F - 0.32); // túnel del motor (va adentro de la cabina)
  for (const x of [0.45, -0.45]) {
    part(p, B(0.5, 0.12, 0.46), SEAT, x, FLOOR + 0.38, CAB_F - 0.77);
    const back = B(0.5, 0.55, 0.1); back.rotateX(0.12); part(p, back, SEAT, x, FLOOR + 0.7, CAB_F - 1.04);
  }
  slab(p, [CAB_F - 0.1, ROOF - 0.07], [CAB_R + 0.05, ROOF - 0.07], CABW - 0.1, 0.012, LINER);
  for (const [x, z, h] of [[0.12, 0.2, 0.36], [0.2, 0.28, 0.3], [-0.12, 0.22, 0.32]]) { // palanca de grupos, de reversa y de tracción/bloqueos
    part(p, new THREE.CylinderGeometry(0.008, 0.01, h, 6).translate(0, FLOOR + h / 2, 0), 0x2a2a2c, x, 0, z);
    part(p, new THREE.SphereGeometry(0.022, 6, 5).translate(0, FLOOR + h, 0), x < 0 ? 0xb03020 : 0x111111, x, 0, z);
  }
  return mergeGeometries(p);
}

/** Volante grande de cuatro rayos, bastante acostado (de camión). */
export function unimogSteeringWheel() {
  const p = [], R = 0.21, DARK = 0x1a1817;
  part(p, new THREE.TorusGeometry(R, 0.015, 5, 26), DARK);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4, g = B(R - 0.04, 0.022, 0.014);
    g.translate((R - 0.04) / 2 + 0.03, 0, 0); g.rotateZ(a); part(p, g, DARK);
  }
  part(p, new THREE.CylinderGeometry(0.045, 0.045, 0.04, 12).rotateX(Math.PI / 2), 0x242120);
  part(p, new THREE.CylinderGeometry(0.03, 0.036, 0.45, 12).rotateX(Math.PI / 2), DARK, 0, 0, 0.24);
  return mergeGeometries(p);
}

export const UNIMOG_GAUGES = [
  { kind: 'speed', pos: [0.5, BELT - 0.02, CAB_F - 0.272], r: 0.055, min: 0, max: 100, step: 20, minor: 10, label: 'km/h', sweep: 4.0 },
  { kind: 'rpm', pos: [0.32, BELT - 0.02, CAB_F - 0.272], r: 0.045, min: 0, max: 3.5, step: 0.5, minor: 0.25, red: 2.8, label: 'x1000 rpm', sweep: 4.0 },
  { kind: 'temp', pos: [0.62, BELT - 0.05, CAB_F - 0.272], r: 0.02, min: 40, max: 130, step: 45, minor: 15, red: 115, sweep: 1.7, marks: [[40, 'C'], [130, 'H']], label: '°C agua' },
];
export const UNIMOG_GAUGE_TILT = 0.2;
export const UNIMOG_TELLTALES = [['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['temp', 0xff2a1a], ['hand', 0xff2a1a], ['turnR', 0x3cff4a]];
export const UNIMOG_TELL_POS = { x0: 0.25, dx: -0.025, y: BELT + 0.035, z: CAB_F - 0.272, size: 0.011 };
export const unimogGaugeTexture = r12GaugeTexture;

/** Palanca de cambios larga, en el piso entre los asientos. Origen = el pie. */
export function unimogGearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.01, 0.013, 0.5, 6).translate(0, 0.25, 0), 0x2a2a2c);
  part(p, new THREE.SphereGeometry(0.03, 8, 6).translate(0, 0.52, 0), 0x111111);
  return mergeGeometries(p);
}
export const UNIMOG_LEVER_BASE = [0.18, FLOOR + 0.02, 0.34];
// cuatro marchas en dos grupos: la misma H dos veces (grupo bajo 1-2, alto 3-6); reversas a la izquierda
export const UNIMOG_LEVER_POS = { '-2': [-0.24, -0.2], '-1': [-0.24, 0.2], 0: [0, 0], 1: [-0.12, 0.2], 2: [-0.12, -0.2], 3: [-0.12, 0.2], 4: [-0.12, -0.2], 5: [0.12, 0.2], 6: [0.12, -0.2] };
export const unimogArm = r12Arm, unimogHand = r12Hand;
export const UNIMOG_WHEEL_HUB = [0.42, 1.68, 0.44], UNIMOG_COLUMN_TILT = 0.85;

export function unimogGlass() {
  const p = [], glass = 0x2c3a44;
  part(p, B(CABW - 0.2, ROOF - BELT - 0.16, 0.012), glass, 0, (ROOF + BELT - 0.08) / 2, CAB_F + 0.005);
  part(p, B(1.0, ROOF - BELT - 0.35, 0.012), glass, 0, (ROOF + BELT - 0.15) / 2, CAB_R + 0.0);
  extrude(p, WIN, CABW - 0.03, glass);
  return mergeGeometries(p);
}

export function unimogLights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR;
    part(head, new THREE.CylinderGeometry(0.09, 0.09, 0.02, 14).rotateX(Math.PI / 2), 0xffffff, s * 0.83, 1.11, HOOD_Z + 0.035);
    part(amber, new THREE.CylinderGeometry(0.035, 0.035, 0.04, 10).rotateX(Math.PI / 2), 0xc87a1a, s * 0.83, 1.28, HOOD_Z - 0.1); // giros arriba del guardabarros
    // atrás, faros en el paragolpes
    part(tail, B(0.12, 0.08, 0.03), 0xffffff, s * 0.78, 0.98, BED_R - 0.14);
    part(amber, B(0.08, 0.08, 0.03), 0xc87a1a, s * 0.62, 0.98, BED_R - 0.14);
    if (s < 0) part(rev, B(0.07, 0.07, 0.03), 0xffffff, s * 0.48, 0.98, BED_R - 0.14);
  }
  part(rev, B(0.01, 0.01, 0.01), 0x333333, 0, 0.5, 0);
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

/** Rueda 10.5 – 20 de tacos de tractor (en V) con llanta de chapa. Eje = x. */
export function unimogWheel() {
  const p = [];
  const R = UNIMOG_WHEEL_R, w = 0.14;
  const prof = [[0.27, -w], [0.36, -w - 0.01], [0.43, -w + 0.02], [R - 0.03, -w + 0.03], [R - 0.03, w - 0.03], [0.43, w - 0.02], [0.36, w + 0.01], [0.27, w]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  part(p, new THREE.LatheGeometry(prof, 18), 0x1c1c1e);
  // tacos en V
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * Math.PI * 2;
    for (const s of [-1, 1]) {
      const g = B(0.035, 0.12, 0.05); // radial × a lo ancho × a lo largo
      g.rotateX(s * 0.6); g.translate(R - 0.015, s * 0.065, 0); g.rotateY(a);
      part(p, g, RUBBER);
    }
  }
  part(p, new THREE.CylinderGeometry(0.27, 0.27, w * 2, 14), 0xb03020); // llanta roja
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.14, 0.15, 0.04, 10), 0x8a1e1a, 0, s * 0.14, 0); // maza
    for (let k = 0; k < 6; k++) {
      const g = new THREE.CylinderGeometry(0.018, 0.018, 0.03, 6);
      g.translate(Math.cos((k / 6) * Math.PI * 2) * 0.1, s * 0.16, Math.sin((k / 6) * Math.PI * 2) * 0.1);
      part(p, g, 0x303030);
    }
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
