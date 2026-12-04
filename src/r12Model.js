import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { part, B } from './geom.js';

// Renault 12 TS (fase 2, la argentina de fines de los 70 y los 80), low-poly, a escala real.
// Coordenadas del auto: +z adelante, +x izquierda (lado del piloto), y arriba; el origen es el piso
// debajo del centro de gravedad: eje delantero en z = +0,98, trasero en z = −1,46 (2,44 m entre ejes).
// Largo 4,37 m (z de −2,53 a +1,88 con paragolpes), ancho 1,63 m, alto 1,43 m.

export const R12_WHEEL_R = 0.285; // 155 SR 13
const ZF = 0.98, ZR = -1.46, ARCH = 0.37, WC = R12_WHEEL_R;
const BW = 1.62; // ancho de carrocería
const CX = 0.715; // costados de la cabina (se angosta arriba de la cintura)

const CHROME = 0xc9ced3, BLACK = 0x18181a, RUBBER = 0x141416, SEAM = 0x2a2a2c;
const DASH = 0x1d1b1a, VINYL = 0x3b2f27, LINER = 0xc9bfac;

/** Perfil lateral (z, y) extruido a lo ancho; admite agujeros (ventanas). x = corrimiento lateral. */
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

/** Placa entre dos puntos del perfil ([z, y]), con ancho en x (techo, vidrios). */
function slab(list, [z1, y1], [z2, y2], width, thick, hex, x = 0) {
  const dz = z2 - z1, dy = y2 - y1, len = Math.hypot(dz, dy);
  return part(list, B(width, thick, len), hex, x, (y1 + y2) / 2, (z1 + z2) / 2, Math.atan2(-dy, dz));
}

/** Arco de rueda: puntos de un semicírculo sobre la rueda (de adelante hacia atrás o al revés). */
function arch(zc, forward) {
  const out = [];
  for (let k = 0; k <= 8; k++) {
    const t = forward ? Math.PI - (k / 8) * Math.PI : (k / 8) * Math.PI;
    out.push([zc + ARCH * Math.cos(t), WC + ARCH * Math.sin(t)]);
  }
  return out;
}

// Cintura: sube de adelante hacia atrás (la "cuña" del 12)
const belt = (z) => 0.905 + ((0.42 - z) / 2.14) * 0.135;
// Tapa del baúl: sigue la caída de la luneta, de 1,04 m al pie de la luneta a 0,87 m en la cola
const TZ = -1.72;
const trunkY = (z) => 1.04 + (z - TZ) * 0.23;
// Perfil de la cabina y sus ventanas (la de atrás termina con el quiebre hacia la columna C ancha)
const CABIN = [[0.47, 0.875], [0.44, 0.905], [-0.24, 1.4], [-1.3, 1.425], [-1.74, 1.035], [-1.74, 0.99]];
const WIN_F = [[0.31, 0.935], [-0.21, 1.345], [-0.62, 1.36], [-0.62, 0.985]];
const WIN_R = [[-0.72, 0.992], [-0.72, 1.36], [-1.1, 1.375], [-1.3, 1.2], [-1.42, 1.06], [-1.42, 1.04]];
const SX = BW / 2 + 0.02; // cara exterior de los costados

/** Carrocería pintada + cromados + interior (todo con colores por vértice: una sola malla). */
export function r12Body(paint) {
  const p = [];
  const shade = new THREE.Color(paint).multiplyScalar(0.62).getHex(); // sombra de los pliegues de la chapa
  // Trompa (capó y motor): el capó baja bastante hacia adelante; frente casi vertical.
  extrude(p, [[1.84, 0.26], [ZF + ARCH, 0.26], ...arch(ZF, false), [0.42, 0.26], [0.42, belt(0.42)], [1.0, 0.875], [1.62, 0.79], [1.8, 0.75], [1.84, 0.72]], BW, paint, { bevel: 0.02 });
  // Baúl corto que cae hacia atrás, y la cola.
  extrude(p, [[-1.86, 0.26], [-2.48, 0.3], [-2.54, 0.5], [-2.53, 0.82], [-2.5, 0.855], [-2.44, trunkY(-2.44)], [TZ, trunkY(TZ)], [TZ, 0.7], [-1.86, 0.62]], BW, paint, { bevel: 0.02 });
  // Puertas: chapas finas a los costados (la cabina queda hueca para la vista de adentro).
  // (contorno: arriba de adelante hacia atrás, abajo de atrás hacia adelante pasando por el arco trasero)
  for (const s of [-1, 1]) extrude(p, [[0.42, 0.26], [0.42, belt(0.42)], [TZ, belt(TZ)], [-1.86, trunkY(-1.86)], [-1.86, 0.26], ...arch(ZR, false).reverse(), [ZR + ARCH, 0.26]], 0.05, paint, { x: s * (SX - 0.025) });
  // Pasaruedas oscuros (si no, por el arco se ve a través del auto)
  for (const z of [ZF, ZR]) part(p, B(1.0, 0.46, ARCH * 2 + 0.02), 0x0e0e0f, 0, WC + 0.12, z);
  // Piso y estante de la luneta
  part(p, B(BW - 0.08, 0.04, 2.3), BLACK, 0, 0.27, -0.72);
  part(p, B(CX * 2 - 0.04, 0.03, 0.2), VINYL, 0, 1.025, -1.62);
  // Cabina: costados con las ventanas caladas (columnas A, B y la C ancha), techo y canaletas.
  for (const s of [-1, 1]) {
    extrude(p, CABIN, 0.04, paint, { holes: [WIN_F, WIN_R], x: s * CX });
    extrude(p, CABIN, 0.02, LINER, { holes: [WIN_F, WIN_R], x: s * (CX - 0.035) }); // tapizado de adentro
    for (const w of [WIN_F, WIN_R]) for (let i = 0; i < w.length; i++) { // marcos cromados
      const [a, b] = [w[i], w[(i + 1) % w.length]];
      if (a[1] < 0.98 && b[1] < 0.98) continue; // abajo: burlete negro
      slab(p, a, b, 0.05, 0.02, CHROME, s * (CX + 0.02));
    }
    slab(p, [-0.22, 1.405], [-1.29, 1.43], 0.03, 0.03, SEAM, s * (CX + 0.01)); // canaleta
    slab(p, [0.4, belt(0.4) + 0.012], [TZ + 0.02, belt(TZ + 0.02) + 0.012], 0.03, 0.025, RUBBER, s * (CX + 0.005)); // burlete de la cintura
    part(p, B(0.012, 0.045, 0.16), BLACK, s * (CX + 0.022), 1.16, -1.5); // rejilla de la columna C
  }
  slab(p, [-0.2, 1.405], [-1.31, 1.43], CX * 2 + 0.03, 0.04, paint); // techo
  for (const s of [-1, 1]) slab(p, [-0.21, 1.39], [-1.3, 1.415], 0.08, 0.04, paint, s * (CX - 0.02)); // borde redondeado
  // ---- Detalles de chapa
  // capó: nervio central y juntas; rejilla, limpiaparabrisas
  slab(p, [0.5, belt(0.5) + 0.012], [1.72, 0.775], 0.12, 0.02, paint);
  for (const x of [-0.76, 0.76]) slab(p, [0.43, belt(0.43) + 0.003], [1.78, 0.755], 0.012, 0.012, SEAM, x);
  slab(p, [0.43, 0.912], [0.6, 0.904], BW - 0.2, 0.012, SEAM);
  for (const x of [0.32, -0.18]) slab(p, [0.48, 0.92], [0.34, 1.0], 0.5, 0.012, BLACK, x);
  // baúl: juntas de la tapa
  for (const x of [-0.72, 0.72]) slab(p, [TZ - 0.04, trunkY(TZ - 0.04) + 0.003], [-2.42, trunkY(-2.42) + 0.003], 0.012, 0.012, SEAM, x);
  slab(p, [-2.47, 0.86], [-2.47, 0.845], 1.44, 0.012, SEAM);
  for (const s of [-1, 1]) {
    const x = s * (SX + 0.004);
    // pliegue lateral: desde el faro hacia atrás, sube sobre la rueda trasera hasta el faro trasero
    const crease = [[1.82, 0.7], [0.9, 0.71], [-0.9, 0.72], [-1.3, 0.74], [-1.7, 0.78], [-2.5, 0.8]];
    for (let i = 0; i < crease.length - 1; i++) slab(p, crease[i], crease[i + 1], 0.012, 0.022, shade, x);
    // juntas de las puertas
    part(p, B(0.012, belt(0.42) - 0.3, 0.012), SEAM, x, (belt(0.42) + 0.3) / 2, 0.42);
    part(p, B(0.012, belt(-0.68) - 0.3, 0.012), SEAM, x, (belt(-0.68) + 0.3) / 2, -0.68);
    part(p, B(0.012, belt(-1.07) - 0.67, 0.012), SEAM, x, (belt(-1.07) + 0.67) / 2, -1.07);
    // zócalo negro y moldura de goma entre las ruedas
    for (const [z0, z1] of [[ZF - ARCH - 0.02, ZR + ARCH + 0.02]]) {
      part(p, B(0.015, 0.06, z0 - z1), BLACK, x, 0.29, (z0 + z1) / 2);
      part(p, B(0.02, 0.04, z0 - z1), RUBBER, x + s * 0.004, 0.52, (z0 + z1) / 2);
    }
    for (const z of [-0.12, -1.0]) part(p, B(0.03, 0.03, 0.14), CHROME, x + s * 0.01, belt(z) - 0.06, z); // manijas
  }
  // ---- Trompa (fase 2): frente negro de lado a lado con los faros adentro, varillas y rombo
  part(p, B(1.54, 0.21, 0.03), BLACK, 0, 0.625, 1.865);
  for (const s of [-1, 1]) part(p, B(0.39, 0.215, 0.02), CHROME, s * 0.52, 0.63, 1.875);
  for (const y of [0.585, 0.63, 0.675]) part(p, B(0.6, 0.012, 0.02), CHROME, 0, y, 1.888);
  { const g = B(0.075, 0.075, 0.02); g.rotateZ(Math.PI / 4); part(p, g, CHROME, 0, 0.63, 1.895); }
  // Paragolpes cromados con goma, y sus puntas que envuelven las esquinas
  for (const [z, y] of [[1.93, 0.45], [-2.62, 0.47]]) {
    part(p, B(BW + 0.04, 0.11, 0.1), CHROME, 0, y, z);
    part(p, B(BW + 0.05, 0.035, 0.11), RUBBER, 0, y, z);
    for (const s of [-1, 1]) part(p, B(0.08, 0.11, 0.34), CHROME, s * (SX - 0.01), y, z - Math.sign(z) * 0.15);
  }
  // Patentes negras con letras blancas (las de antes)
  for (const [y, z] of [[0.36, 1.985], [0.67, -2.575]]) {
    part(p, B(0.42, 0.13, 0.012), 0xe8e8e8, 0, y, z);
    part(p, B(0.39, 0.105, 0.016), 0x111113, 0, y, z + Math.sign(z) * 0.004);
    for (let k = 0; k < 6; k++) part(p, B(0.03, 0.055, 0.018), 0xe8e8e8, -0.14 + k * 0.056 + (k > 2 ? 0.02 : 0), y, z + Math.sign(z) * 0.006);
  }
  // Espejo del lado del piloto y antena en el guardabarros
  part(p, B(0.02, 0.02, 0.1), BLACK, 0.83, 0.96, 0.3);
  { const g = new THREE.CylinderGeometry(0.004, 0.006, 1.0, 4); g.rotateX(-0.12); part(p, g, CHROME, 0.72, 1.3, 1.2); }
  { const g = new THREE.CylinderGeometry(0.025, 0.025, 0.22, 6); g.rotateX(Math.PI / 2); part(p, g, 0x56585c, -0.45, 0.24, -2.52); } // escape
  // ---- Interior (se ve desde la cabina y a través de los vidrios)
  part(p, B(CX * 2 - 0.06, 0.12, 0.4), DASH, 0, 0.88, 0.22); // tablero
  part(p, B(0.36, 0.07, 0.1), DASH, 0.36, 0.955, 0.07); // capelina de los relojes
  for (const dx of [-0.075, 0.075]) part(p, new THREE.CylinderGeometry(0.047, 0.047, 0.02, 14).rotateX(Math.PI / 2 - 0.36), CHROME, 0.36 + dx, 0.915, 0.025); // aros de los relojes (las caras van aparte: se iluminan)
  part(p, B(CX * 2 - 0.02, 0.07, 0.09), 0xb3a996, 0, 1.36, -0.2); // travesaño del techo sobre el parabrisas
  for (const x of [0.36, -0.36]) { const v = B(0.4, 0.015, 0.17); v.rotateX(0.25); part(p, v, LINER, x, 1.34, -0.12); } // parasoles
  part(p, B(0.02, 0.05, 0.02), BLACK, 0, 1.335, -0.13); // pie del espejo (el espejo va aparte: refleja)
  for (const s of [-1, 1]) {
    slab(p, [0.43, 0.92], [-0.22, 1.39], 0.07, 0.06, 0xb3a996, s * (CX - 0.05)); // columnas A tapizadas
    part(p, B(0.05, 0.42, 0.1), 0xb3a996, s * (CX - 0.04), 1.17, -0.67); // columnas B
    part(p, B(0.03, 0.6, 1.45), VINYL, s * (SX - 0.08), 0.62, -0.345); // paneles de puerta (hasta el arco de atrás)
    part(p, B(0.07, 0.05, 0.4), 0x2c231d, s * (SX - 0.12), 0.72, -0.2); // apoyabrazos
  }
  for (const x of [0.36, -0.36]) { // butacas delanteras
    part(p, B(0.48, 0.12, 0.5), VINYL, x, 0.47, -0.62);
    const back = B(0.48, 0.62, 0.11); back.rotateX(0.18);
    part(p, back, VINYL, x, 0.8, -0.92);
  }
  part(p, B(1.3, 0.13, 0.5), VINYL, 0, 0.47, -1.36); // asiento trasero
  { const back = B(1.3, 0.55, 0.12); back.rotateX(0.25); part(p, back, VINYL, 0, 0.76, -1.6); }
  part(p, B(0.16, 0.12, 0.5), 0x1d1b1a, 0.0, 0.44, -0.12); part(p, B(0.1, 0.03, 0.12), 0x141416, 0.03, 0.505, -0.22); // túnel y fuelle de la palanca (la palanca va aparte)
  return mergeGeometries(p);
}

/**
 * Volante del R12 TS (pieza aparte: gira): cuatro rayos, como en las fotos del auto. Maza rectangular
 * con el rombo de Renault; de arriba de la maza salen dos rayos casi horizontales y de abajo dos en
 * diagonal hacia las 4 y las 8. Plano XY, eje z hacia adelante (el piloto mira desde z negativo).
 */
export function r12SteeringWheel() {
  const p = [], DARK = 0x1a1817, R = 0.185;
  part(p, new THREE.TorusGeometry(R, 0.017, 5, 22), DARK);
  const spoke = (x1, y1, x2, y2, w) => {
    const L = Math.hypot(x2 - x1, y2 - y1), g = B(L, w, 0.016);
    g.rotateZ(Math.atan2(y2 - y1, x2 - x1));
    part(p, g, DARK, (x1 + x2) / 2, (y1 + y2) / 2, 0);
  };
  for (const s of [-1, 1]) {
    const up = 0.17; // ángulo de los de arriba sobre la horizontal
    spoke(s * 0.06, 0.022, s * (R - 0.004) * Math.cos(up), (R - 0.004) * Math.sin(up), 0.026);
    const dn = -0.92; // los de abajo, hacia las 4 y las 8
    spoke(s * 0.045, -0.055, s * (R - 0.004) * Math.cos(dn), (R - 0.004) * Math.sin(dn), 0.024);
  }
  part(p, B(0.135, 0.1, 0.045), 0x242120, 0, -0.012, 0); // maza
  const logo = B(0.024, 0.024, 0.004); logo.rotateZ(Math.PI / 4); logo.scale(0.75, 1.15, 1);
  part(p, logo, 0xa8aaad, 0, -0.008, -0.024); // rombo
  // columna de dirección: sale de atrás de la maza, en el mismo eje, hasta abajo del tablero (gira con el volante, pero es redonda)
  part(p, new THREE.CylinderGeometry(0.03, 0.036, 0.34, 12).rotateX(Math.PI / 2), DARK, 0, 0, 0.19);
  return mergeGeometries(p);
}
/**
 * Relojes del tablero (centro, radio, escala). Mirando hacia el piloto. Velocímetro y cuentavueltas
 * grandes; entre los dos, la temperatura del agua, chico.
 */
export const R12_GAUGES = [
  { kind: 'speed', pos: [0.435, 0.915, 0.012], r: 0.042, min: 0, max: 180, step: 20, minor: 10, label: 'km/h', sweep: 4.4 },
  { kind: 'rpm', pos: [0.285, 0.915, 0.012], r: 0.042, min: 0, max: 7, step: 1, minor: 0.5, red: 6, label: 'x1000 rpm', sweep: 4.4 },
  { kind: 'temp', pos: [0.36, 0.915, 0.011], r: 0.022, min: 40, max: 130, step: 45, minor: 15, red: 115, sweep: 1.7, marks: [[40, 'C'], [130, 'H']], label: '°C agua' },
];
export const R12_GAUGE_TILT = 0.36;
/** Testigos (luces chicas arriba de los relojes): tipo, color prendido. */
export const R12_TELLTALES = [
  ['turnL', 0x3cff4a], ['high', 0x3a6bff], ['oil', 0xff2a1a], ['batt', 0xff2a1a], ['temp', 0xff2a1a], ['hand', 0xff2a1a], ['turnR', 0x3cff4a],
];
export const R12_TELL_POS = { x0: 0.41, dx: -0.0167, y: 0.968, z: 0.017, size: 0.0105 };

/** Cara de un reloj dibujada en un canvas: fondo negro, rayas y números blancos (de noche se iluminan). */
export function r12GaugeTexture(g) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#0c0c0d'; x.fillRect(0, 0, 256, 256);
  x.translate(128, 128);
  const ang = (v) => -g.sweep / 2 + ((v - g.min) / (g.max - g.min)) * g.sweep; // desde arriba, sentido horario
  const col = (v) => (g.red != null && v >= g.red ? '#e0412e' : g.amberBelow != null && v <= g.amberBelow ? '#f0a020' : '#f2f0ea');
  const small = !!g.marks;
  for (let v = g.min; v <= g.max + 1e-6; v += g.minor) {
    const major = Math.abs((v - g.min) / g.step - Math.round((v - g.min) / g.step)) < 1e-6;
    const a = ang(v);
    x.save(); x.rotate(a);
    x.fillStyle = col(v);
    x.fillRect(-(major ? 4 : 2.5), -118, major ? 8 : 5, major ? 28 : 16);
    x.restore();
    if (major && !small) {
      x.font = 'bold 26px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(Math.round(v)), Math.sin(a) * 76, -Math.cos(a) * 76);
    }
  }
  x.textAlign = 'center'; x.textBaseline = 'middle';
  if (small) {
    x.font = 'bold 44px sans-serif';
    for (const [v, t] of g.marks) { const a = ang(v); x.fillStyle = col(v); x.fillText(t, Math.sin(a) * 66, -Math.cos(a) * 66 + 6); }
    x.fillStyle = '#c9c6bd'; x.font = '30px sans-serif'; x.fillText(g.label, 0, 62);
  } else {
    x.fillStyle = '#c9c6bd'; x.font = '15px sans-serif'; x.fillText(g.label, 0, 52);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Palanca de cambios (pieza aparte: se mueve). El origen es la base, en el piso del túnel. */
export function r12GearLever() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.009, 0.011, 0.34, 6).translate(0, 0.17, 0), 0x2a2a2c);
  part(p, new THREE.SphereGeometry(0.026, 8, 6).translate(0, 0.35, 0), 0x141416); // pomo
  return mergeGeometries(p);
}
export const R12_LEVER_BASE = [0.03, 0.5, -0.22];

/** Brazo y mano del piloto (pieza aparte): cilindro de largo 1 en +z (se estira hasta la mano). */
export function r12Arm() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.038, 0.045, 1, 7).rotateX(Math.PI / 2).translate(0, 0, 0.5), 0x2f4a6b); // manga
  return mergeGeometries(p);
}
export function r12Hand() {
  const p = [];
  part(p, B(0.05, 0.085, 0.035), 0xc89a78); // mano cerrada sobre el aro
  part(p, B(0.04, 0.03, 0.03).translate(0, -0.05, -0.01), 0xc89a78); // pulgar/muñeca
  return mergeGeometries(p);
}

export const R12_WHEEL_HUB = [0.36, 0.9, -0.16], R12_COLUMN_TILT = 0.42; // el aro con la parte de arriba más lejos y la columna bajando al tablero

/** Vidrios (malla aparte, semitransparente: desde la cabina se ve a través del parabrisas). */
export function r12Glass() {
  const p = [];
  const glass = 0x2c3a44;
  slab(p, [0.435, 0.91], [-0.225, 1.39], CX * 2 - 0.02, 0.012, glass); // parabrisas
  slab(p, [-1.31, 1.415], [-1.72, 1.04], CX * 2 - 0.04, 0.012, glass); // luneta (cae hacia el baúl)
  for (const w of [WIN_F, WIN_R]) extrude(p, w, CX * 2 - 0.01, glass); // ventanillas (de lado a lado)
  return mergeGeometries(p);
}

/**
 * Ópticas, separadas para poder prenderlas: faros (posición/bajas/altas), traseros (posición y
 * freno: lámpara de dos filamentos), retroceso, y giros de cada lado (guiños y balizas). Cada una es una geometría.
 */
export function r12Lights() {
  const head = [], tail = [], rev = [], amberL = [], amberR = [];
  for (const s of [-1, 1]) {
    const amber = s > 0 ? amberL : amberR; // +x = izquierda
    part(head, B(0.34, 0.17, 0.02), 0xffffff, s * 0.52, 0.63, 1.885); // faros rectangulares
    part(amber, B(0.15, 0.06, 0.03), 0xc87a1a, s * 0.62, 0.37, 1.87); // giros en el paragolpes
    part(tail, B(0.3, 0.17, 0.02), 0xffffff, s * 0.6, 0.75, -2.57); // faros traseros (posición + freno)
    part(amber, B(0.11, 0.17, 0.022), 0xc87a1a, s * 0.4, 0.75, -2.568); // giros traseros
    part(rev, B(0.07, 0.17, 0.022), 0xffffff, s * 0.315, 0.75, -2.567); // retroceso
  }
  return { head: mergeGeometries(head), tail: mergeGeometries(tail), rev: mergeGeometries(rev), amberL: mergeGeometries(amberL), amberR: mergeGeometries(amberR) };
}

/** Rueda: cubierta 155 SR 13 con llanta de chapa y taza cromada. Eje = x. */
export function r12Wheel() {
  const p = [];
  const R = R12_WHEEL_R, w = 0.078;
  const prof = [[0.17, -w], [0.235, -w - 0.006], [0.27, -w + 0.02], [R, -0.03], [R, 0.03], [0.27, w - 0.02], [0.235, w + 0.006], [0.17, w]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  part(p, new THREE.LatheGeometry(prof, 16), 0x1c1c1e);
  part(p, new THREE.CylinderGeometry(0.17, 0.17, 0.13, 12), 0x8a8f95); // llanta de chapa
  for (const s of [-1, 1]) {
    part(p, new THREE.CylinderGeometry(0.135, 0.15, 0.02, 12), CHROME, 0, s * 0.07, 0); // taza
    part(p, new THREE.CylinderGeometry(0.045, 0.045, 0.02, 8), 0x9aa0a6, 0, s * 0.082, 0);
  }
  for (let k = 0; k < 4; k++) { // relieve de la taza (para que se note que gira)
    const g = B(0.03, 0.015, 0.1); g.translate(0, 0, 0.08); g.rotateY((k / 4) * Math.PI * 2);
    part(p, g.translate(0, 0.08, 0), 0x6d7278);
    const g2 = B(0.03, 0.015, 0.1); g2.translate(0, 0, 0.08); g2.rotateY((k / 4) * Math.PI * 2);
    part(p, g2.translate(0, -0.08, 0), 0x6d7278);
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2);
  return geo;
}
