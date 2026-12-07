import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from './noise.js';
import { part, B } from './geom.js';
import { roughAt } from './carSim.js';
import { TRUCK } from './vehicles.js';
import { buildAux } from './auxLights.js';
import { r12Body, r12Glass, r12Lights, r12Wheel, r12SteeringWheel, R12_WHEEL_HUB, R12_COLUMN_TILT, R12_GAUGES, R12_GAUGE_TILT, R12_TELLTALES, R12_TELL_POS, r12GaugeTexture, r12GearLever, R12_LEVER_BASE, r12Arm, r12Hand } from './r12Model.js';
import * as P5 from './p504Model.js';
import * as C3 from './c3cvModel.js';
import * as FA from './falconModel.js';
import * as NV from './nivaModel.js';
import * as CD from './c10Model.js';
import * as DG from './d1500Model.js';
import * as TO from './torinoModel.js';
import * as BU from './busModel.js';
import * as UM from './unimogModel.js';

const clampN = (v, a, b) => Math.min(b, Math.max(a, v));
// Halos de luces por modelo: [x, y, z] (x + = izquierda). Los giros van por lado.
const mirrorX = (list) => list.flatMap(([x, y, z]) => [[x, y, z], [-x, y, z]]);
const GLOWS = {
  r12: {
    head: mirrorX([[0.52, 0.63, 1.915]]), tail: mirrorX([[0.6, 0.75, -2.59]]), rev: mirrorX([[0.315, 0.75, -2.588]]),
    amberL: [[0.64, 0.37, 1.9], [0.4, 0.75, -2.59], [0.82, 0.62, 1.55]], amberR: [[-0.64, 0.37, 1.9], [-0.4, 0.75, -2.59], [-0.82, 0.62, 1.55]],
  },
  p504: {
    head: mirrorX([[0.6, 0.675, 2.15]]), tail: mirrorX([[0.69, 0.67, -2.43]]), rev: mirrorX([[0.45, 0.67, -2.43]]),
    amberL: [[0.6, 0.56, 2.14], [0.53, 0.67, -2.43], [0.87, 0.64, 1.85]], amberR: [[-0.6, 0.56, 2.14], [-0.53, 0.67, -2.43], [-0.87, 0.64, 1.85]],
  },
  d1500: {
    head: mirrorX([[0.62, 0.62, 1.99]]), tail: mirrorX([[0.685, 0.76, -2.22]]), rev: mirrorX([[0.685, 0.575, -2.22]]),
    amberL: [[0.59, 0.38, 1.98], [0.685, 0.63, -2.22], [0.81, 0.62, 1.55]], amberR: [[-0.59, 0.38, 1.98], [-0.685, 0.63, -2.22], [-0.81, 0.62, 1.55]],
  },
  c3cv: {
    head: mirrorX([[0.49, 0.86, 1.45]]), tail: mirrorX([[0.5, 0.6, -2.07]]), rev: mirrorX([[0.12, 0.53, -2.07]]),
    amberL: [[0.66, 0.66, 1.64], [0.5, 0.68, -2.05]], amberR: [[-0.66, 0.66, 1.64], [-0.5, 0.68, -2.05]],
  },
  c10: {
    head: mirrorX([[0.72, 0.88, 2.05]]), tail: mirrorX([[0.83, 0.8, -2.28]]), rev: [[-0.83, 0.66, -2.31]],
    amberL: [[0.54, 0.77, 2.03], [0.83, 0.66, -2.31]], amberR: [[-0.54, 0.77, 2.03], [-0.83, 0.66, -2.31]],
  },
  niva: {
    head: mirrorX([[0.6, 0.83, 1.76]]), tail: mirrorX([[0.69, 0.68, -2.05]]), rev: mirrorX([[0.56, 0.64, -2.05]]),
    amberL: [[0.62, 0.635, 1.74], [0.56, 0.72, -2.05], [0.85, 0.72, 1.45]], amberR: [[-0.62, 0.635, 1.74], [-0.56, 0.72, -2.05], [-0.85, 0.72, 1.45]],
  },
  falcon: {
    head: mirrorX([[0.715, 0.6, 2.2]]), tail: mirrorX([[0.71, 0.68, -2.63]]), rev: [[-0.43, 0.68, -2.63]],
    amberL: [[0.86, 0.6, 2.18], [0.51, 0.68, -2.63], [0.9, 0.6, 2.05]], amberR: [[-0.86, 0.6, 2.18], [-0.51, 0.68, -2.63], [-0.9, 0.6, 2.05]],
  },
  unimog: {
    head: mirrorX([[0.83, 1.11, 1.77]]), tail: mirrorX([[0.78, 0.98, -2.36]]), rev: [[-0.48, 0.98, -2.36]],
    amberL: [[0.83, 1.28, 1.64], [0.62, 0.98, -2.36]], amberR: [[-0.83, 1.28, 1.64], [-0.62, 0.98, -2.36]],
  },
  bus: {
    head: mirrorX([[0.88, 0.86, 4.8], [0.62, 0.86, 4.8]]), tail: mirrorX([[1.05, 1.07, -3.9]]), rev: mirrorX([[0.82, 0.78, -3.9]]),
    amberL: [[1.08, 0.86, 4.79], [1.05, 0.82, -3.9], [1.27, 0.98, 4.32]], amberR: [[-1.08, 0.86, 4.79], [-1.05, 0.82, -3.9], [-1.27, 0.98, 4.32]],
  },
  torino: {
    head: mirrorX([[0.53, 0.63, 2.18], [0.72, 0.63, 2.18]]), tail: mirrorX([[0.67, 0.675, -2.6]]), rev: mirrorX([[0.37, 0.675, -2.6]]),
    amberL: [[0.71, 0.425, 2.17], [0.45, 0.675, -2.6], [0.89, 0.6, 1.98]], amberR: [[-0.71, 0.425, 2.17], [-0.45, 0.675, -2.6], [-0.89, 0.6, 1.98]],
  },
  truck: {
    head: mirrorX([[0.72, 1.22, 2.73]]), tail: mirrorX([[0.82, 1.3, -2.69]]), rev: [[0, 1.3, -2.69]],
    amberL: [[1.0, 1.3, -2.69], [1.02, 1.12, 2.62]], amberR: [[-1.0, 1.3, -2.69], [-1.02, 1.12, 2.62]],
  },
};
// Parabrisas del R12 ([z, y] abajo y arriba, ancho) y escobillas: [x del eje, largo].
export const R12_WINDSHIELD = { bottom: [0.435, 0.91], top: [-0.225, 1.39], width: 1.36, wipers: [[-0.04, 0.64], [-0.6, 0.58]], sweep: 1.72 };
// Espejos del R12: centro, tamaño del vidrio (m) y a qué punto apunta (para lo que refleja).
export const R12_MIRRORS = [
  { name: 'inner', pos: [0, 1.295, -0.14], size: [0.2, 0.058], aim: [0, 1.36, -3.2], straight: true },
  { name: 'side', pos: [0.9, 1.0, 0.24], size: [0.12, 0.08], aim: [1.6, 1.05, -12], chrome: true },
];
export const P504_WINDSHIELD = { bottom: [0.62, 0.94], top: [0.2, 1.43], width: 1.3, wipers: [[-0.02, 0.5], [-0.62, 0.46]], sweep: 1.72 };
export const P504_MIRRORS = [
  { name: 'inner', pos: [0, 1.335, 0.13], size: [0.22, 0.06], aim: [0, 1.4, -3.2], straight: true },
  { name: 'side', pos: [0.94, 1.03, 0.38], size: [0.13, 0.085], aim: [1.65, 1.08, -12], chrome: true },
];
export const D1500_WINDSHIELD = { bottom: [0.55, 0.87], top: [0.02, 1.33], width: 1.3, wipers: [[-0.02, 0.48], [-0.6, 0.45]], sweep: 1.72 };
export const D1500_MIRRORS = [
  { name: 'inner', pos: [0, 1.255, -0.02], size: [0.2, 0.058], aim: [0, 1.3, -3.2], straight: true },
  { name: 'side', pos: [0.86, 0.95, 0.36], size: [0.12, 0.08], aim: [1.6, 1.0, -12], chrome: true },
];
export const C3CV_WINDSHIELD = { bottom: [0.45, 1.0], top: [0.21, 1.49], width: 1.05, wipers: [[0.02, 0.44], [-0.48, 0.42]], sweep: 1.6 };
export const C3CV_MIRRORS = [
  { name: 'inner', pos: [0, 1.39, 0.17], size: [0.18, 0.055], aim: [0, 1.25, -3.2], straight: true }, // mira por la luneta (más baja que el techo)
  { name: 'side', pos: [0.72, 1.07, 0.38], size: [0.1, 0.075], aim: [1.4, 1.1, -12], chrome: true },
];
export const C10_WINDSHIELD = { bottom: [0.6, 1.28], top: [0.2, 1.8], width: 1.62, wipers: [[0.02, 0.62], [-0.68, 0.6]], sweep: 1.7 };
export const C10_MIRRORS = [
  { name: 'inner', pos: [0, 1.72, 0.18], size: [0.2, 0.06], aim: [0, 1.5, -3.2], straight: true },
  { name: 'side', pos: [1.04, 1.36, 0.5], size: [0.1, 0.12], aim: [1.8, 1.3, -12], chrome: true },
];
export const NIVA_WINDSHIELD = { bottom: [0.56, 1.05], top: [0.06, 1.6], width: 1.45, wipers: [[0.02, 0.58], [-0.62, 0.55]], sweep: 1.7 };
export const NIVA_MIRRORS = [
  { name: 'inner', pos: [0, 1.52, 0.04], size: [0.2, 0.06], aim: [0, 1.4, -3.2], straight: true },
  { name: 'side', pos: [0.88, 1.13, 0.42], size: [0.12, 0.1], aim: [1.6, 1.15, -12], chrome: false },
];
export const FALCON_WINDSHIELD = { bottom: [0.56, 0.92], top: [0.06, 1.345], width: 1.3, wipers: [[0.02, 0.56], [-0.64, 0.52]], sweep: 1.72 };
export const FALCON_MIRRORS = [
  { name: 'inner', pos: [0, 1.29, -0.02], size: [0.22, 0.06], aim: [0, 1.32, -3.2], straight: true },
  { name: 'side', pos: [0.95, 1.0, 0.42], size: [0.13, 0.085], aim: [1.7, 1.05, -12], chrome: true },
];
export const TORINO_WINDSHIELD = { bottom: [0.55, 0.885], top: [0.05, 1.3], width: 1.3, wipers: [[0.02, 0.55], [-0.64, 0.52]], sweep: 1.72 };
export const TORINO_MIRRORS = [
  { name: 'inner', pos: [0, 1.255, 0.0], size: [0.22, 0.06], aim: [0, 1.0, -3.2], straight: true }, // mira por la luneta inclinada
  { name: 'side', pos: [0.93, 0.98, 0.4], size: [0.13, 0.085], aim: [1.7, 1.0, -12], chrome: true },
];
export const UNIMOG_WINDSHIELD = { bottom: [0.75, 1.64], top: [0.75, 2.16], width: 1.76, wipers: [[0.45, 0.45], [-0.45, 0.45]], sweep: 1.72 };
export const UNIMOG_MIRRORS = [
  { name: 'side', pos: [1.18, 1.85, 0.69], size: [0.14, 0.2], aim: [2.0, 1.6, -12], chrome: false },
  { name: 'right', pos: [-1.18, 1.85, 0.69], size: [0.14, 0.2], aim: [-2.0, 1.6, -12], chrome: false },
];
export const BUS_WINDSHIELD = { bottom: [4.775, 1.38], top: [4.765, 2.38], width: 2.2, wipers: [[0.55, 0.85], [-0.55, 0.85]], sweep: 1.72 };
export const BUS_MIRRORS = [ // espejos grandes de brazo largo, uno de cada lado
  { name: 'side', pos: [1.54, 1.9, 4.64], size: [0.2, 0.32], aim: [2.6, 1.6, -14], chrome: true },
  { name: 'right', pos: [-1.54, 1.9, 4.64], size: [0.2, 0.32], aim: [-2.6, 1.6, -14], chrome: true },
];
// Lo propio de cada auto con ficha real (carrocería, interior, tablero, vidrios, espejos).
const KITS = {
  r12: {
    body: r12Body, glass: r12Glass, lights: r12Lights, wheel: r12Wheel, sw: r12SteeringWheel, hub: R12_WHEEL_HUB, colTilt: R12_COLUMN_TILT,
    gauges: R12_GAUGES, gaugeTilt: R12_GAUGE_TILT, tells: R12_TELLTALES, tellPos: R12_TELL_POS, gaugeTex: r12GaugeTexture,
    lever: r12GearLever, leverBase: R12_LEVER_BASE, arm: r12Arm, hand: r12Hand, windshield: R12_WINDSHIELD, mirrors: R12_MIRRORS,
    blobShift: 0.3, dashGlow: 0xa8d8b8, needle: 0xff7a2a,
  },
  p504: {
    body: P5.p504Body, glass: P5.p504Glass, lights: P5.p504Lights, wheel: P5.p504Wheel, sw: P5.p504SteeringWheel, hub: P5.P504_WHEEL_HUB, colTilt: P5.P504_COLUMN_TILT,
    gauges: P5.P504_GAUGES, gaugeTilt: P5.P504_GAUGE_TILT, tells: P5.P504_TELLTALES, tellPos: P5.P504_TELL_POS, gaugeTex: P5.p504GaugeTexture,
    lever: P5.p504GearLever, leverBase: P5.P504_LEVER_BASE, arm: P5.p504Arm, hand: P5.p504Hand, windshield: P504_WINDSHIELD, mirrors: P504_MIRRORS,
    blobShift: 0.15, dashGlow: 0xff5a3a, needle: 0xf2efe6, // iluminación rojiza "como en el 604"
  },
  d1500: {
    body: DG.d1500Body, glass: DG.d1500Glass, lights: DG.d1500Lights, wheel: DG.d1500Wheel, sw: DG.d1500SteeringWheel, hub: DG.D1500_WHEEL_HUB, colTilt: DG.D1500_COLUMN_TILT,
    gauges: DG.D1500_GAUGES, gaugeTilt: DG.D1500_GAUGE_TILT, tells: DG.D1500_TELLTALES, tellPos: DG.D1500_TELL_POS, gaugeTex: DG.d1500GaugeTexture,
    lever: DG.d1500GearLever, leverBase: DG.D1500_LEVER_BASE, leverPos: DG.D1500_LEVER_POS, autoLever: true, arm: DG.d1500Arm, hand: DG.d1500Hand,
    windshield: D1500_WINDSHIELD, mirrors: D1500_MIRRORS,
    blobShift: 0.1, dashGlow: 0x9fd0e8, needle: 0xff6a2a,
  },
  c3cv: {
    body: C3.c3cvBody, glass: C3.c3cvGlass, lights: C3.c3cvLights, wheel: C3.c3cvWheel, sw: C3.c3cvSteeringWheel, hub: C3.C3CV_WHEEL_HUB, colTilt: C3.C3CV_COLUMN_TILT,
    gauges: C3.C3CV_GAUGES, gaugeTilt: C3.C3CV_GAUGE_TILT, tells: C3.C3CV_TELLTALES, tellPos: C3.C3CV_TELL_POS, gaugeTex: C3.c3cvGaugeTexture,
    lever: C3.c3cvGearLever, leverBase: C3.C3CV_LEVER_BASE, leverPos: C3.C3CV_LEVER_POS, dashLever: true, arm: C3.c3cvArm, hand: C3.c3cvHand,
    windshield: C3CV_WINDSHIELD, mirrors: C3CV_MIRRORS,
    blobShift: -0.2, dashGlow: 0xa8d0e8, needle: 0xff4a2a,
  },
  c10: {
    body: CD.c10Body, glass: CD.c10Glass, lights: CD.c10Lights, wheel: CD.c10Wheel, sw: CD.c10SteeringWheel, hub: CD.C10_WHEEL_HUB, colTilt: CD.C10_COLUMN_TILT,
    gauges: CD.C10_GAUGES, gaugeTilt: CD.C10_GAUGE_TILT, tells: CD.C10_TELLTALES, tellPos: CD.C10_TELL_POS, gaugeTex: CD.c10GaugeTexture,
    lever: CD.c10GearLever, leverBase: CD.C10_LEVER_BASE, leverPos: CD.C10_LEVER_POS, columnLever: true, arm: CD.c10Arm, hand: CD.c10Hand,
    windshield: C10_WINDSHIELD, mirrors: C10_MIRRORS,
    blobShift: -0.4, dashGlow: 0xd8e8c8, needle: 0xff5a2a,
  },
  niva: {
    body: NV.nivaBody, glass: NV.nivaGlass, lights: NV.nivaLights, wheel: NV.nivaWheel, sw: NV.nivaSteeringWheel, hub: NV.NIVA_WHEEL_HUB, colTilt: NV.NIVA_COLUMN_TILT,
    gauges: NV.NIVA_GAUGES, gaugeTilt: NV.NIVA_GAUGE_TILT, tells: NV.NIVA_TELLTALES, tellPos: NV.NIVA_TELL_POS, gaugeTex: NV.nivaGaugeTexture,
    lever: NV.nivaGearLever, leverBase: NV.NIVA_LEVER_BASE, arm: NV.nivaArm, hand: NV.nivaHand,
    windshield: NIVA_WINDSHIELD, mirrors: NIVA_MIRRORS,
    blobShift: 0.1, dashGlow: 0xffb070, needle: 0xffffff,
  },
  unimog: {
    body: UM.unimogBody, glass: UM.unimogGlass, lights: UM.unimogLights, wheel: UM.unimogWheel, sw: UM.unimogSteeringWheel, hub: UM.UNIMOG_WHEEL_HUB, colTilt: UM.UNIMOG_COLUMN_TILT,
    gauges: UM.UNIMOG_GAUGES, gaugeTilt: UM.UNIMOG_GAUGE_TILT, tells: UM.UNIMOG_TELLTALES, tellPos: UM.UNIMOG_TELL_POS, gaugeTex: UM.unimogGaugeTexture,
    lever: UM.unimogGearLever, leverBase: UM.UNIMOG_LEVER_BASE, leverPos: UM.UNIMOG_LEVER_POS, arm: UM.unimogArm, hand: UM.unimogHand,
    windshield: UNIMOG_WINDSHIELD, mirrors: UNIMOG_MIRRORS,
    blobShift: 0, dashGlow: 0xb8e0c8, needle: 0xffffff,
  },
  bus: {
    body: BU.busBody, glass: BU.busGlass, lights: BU.busLights, wheel: BU.busWheel, wheelRear: BU.busWheelRear, sw: BU.busSteeringWheel, hub: BU.BUS_WHEEL_HUB, colTilt: BU.BUS_COLUMN_TILT,
    gauges: BU.BUS_GAUGES, gaugeTilt: BU.BUS_GAUGE_TILT, tells: BU.BUS_TELLTALES, tellPos: BU.BUS_TELL_POS, gaugeTex: BU.busGaugeTexture,
    lever: BU.busGearLever, leverBase: BU.BUS_LEVER_BASE, leverPos: BU.BUS_LEVER_POS, arm: BU.busArm, hand: BU.busHand,
    windshield: BUS_WINDSHIELD, mirrors: BUS_MIRRORS,
    blobShift: -0.5, dashGlow: 0xb8e0c8, needle: 0xffffff,
  },
  torino: {
    body: TO.torinoBody, glass: TO.torinoGlass, lights: TO.torinoLights, wheel: TO.torinoWheel, sw: TO.torinoSteeringWheel, hub: TO.TORINO_WHEEL_HUB, colTilt: TO.TORINO_COLUMN_TILT,
    gauges: TO.TORINO_GAUGES, gaugeTilt: TO.TORINO_GAUGE_TILT, tells: TO.TORINO_TELLTALES, tellPos: TO.TORINO_TELL_POS, gaugeTex: TO.torinoGaugeTexture,
    lever: TO.torinoGearLever, leverBase: TO.TORINO_LEVER_BASE, arm: TO.torinoArm, hand: TO.torinoHand,
    windshield: TORINO_WINDSHIELD, mirrors: TORINO_MIRRORS,
    blobShift: 0.15, dashGlow: 0xffc890, needle: 0xffffff,
  },
  falcon: {
    body: FA.falconBody, glass: FA.falconGlass, lights: FA.falconLights, wheel: FA.falconWheel, sw: FA.falconSteeringWheel, hub: FA.FALCON_WHEEL_HUB, colTilt: FA.FALCON_COLUMN_TILT,
    gauges: FA.FALCON_GAUGES, gaugeTilt: FA.FALCON_GAUGE_TILT, tells: FA.FALCON_TELLTALES, tellPos: FA.FALCON_TELL_POS, gaugeTex: FA.falconGaugeTexture,
    lever: FA.falconGearLever, leverBase: FA.FALCON_LEVER_BASE, arm: FA.falconArm, hand: FA.falconHand,
    windshield: FALCON_WINDSHIELD, mirrors: FALCON_MIRRORS,
    blobShift: 0.2, dashGlow: 0x9fd4a8, needle: 0xff7a2a,
  },
};
const GLOW_COLOR = { head: 0xfff0d0, tail: 0xff2a14, rev: 0xffffff, amberL: 0xffa020, amberR: 0xffa020 };
let glowTex = null;
function makeGlowTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Camioneta de desierto tipo "trophy truck" (diseño propio), low-poly.
// Carrocería = 1 malla (colores por vértice) + 1 malla de luces + calcomanías + 4 ruedas + 4 amortiguadores.

const WHEEL_R = 0.58;
const W = 2.1; // ancho de carrocería
const WX = 1.2; // posición lateral de las ruedas
const WZ = 1.75; // posición longitudinal de los ejes
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------- utilidades de modelado ----------

/** Extruye un perfil lateral (puntos [z, y]) a lo ancho del auto. */
function sideExtrude(list, pts, width, hex, bevel = 0.04) {
  const shape = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1,
  });
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-Math.PI / 2); // x del perfil -> eje longitudinal (z) del auto
  return part(list, geo, hex);
}

/** Tubo entre dos puntos. */
function tube(list, a, b, r, hex, seg = 6) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, dir.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.normalize()));
  const m = a.clone().add(b).multiplyScalar(0.5);
  return part(list, g, hex, m.x, m.y, m.z);
}

/** Placa plana entre dos puntos del perfil ([z, y]), con ancho en x. */
/** Rajaduras de un parabrisas (textura con transparencia): tres impactos con rayos y anillos. */
function crackTexture() {
  const c = document.createElement('canvas');
  const w = (c.width = 1024), h = (c.height = 512);
  const g = c.getContext('2d');
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  g.strokeStyle = 'rgba(235,242,245,.9)';
  g.shadowColor = 'rgba(0,0,0,.4)';
  g.shadowBlur = 2;
  // (u desde la izquierda del vidrio vista de afuera, v desde arriba)
  for (const [cx, cy, n] of [[0.7, 0.42, 11], [0.3, 0.3, 8], [0.5, 0.6, 6]]) {
    const ox = cx * w, oy = cy * h;
    for (let k = 0; k < n; k++) {
      let x = ox, y = oy, a = (k / n) * Math.PI * 2 + rnd() * 0.5;
      g.lineWidth = 2.2;
      g.beginPath(); g.moveTo(x, y);
      const L = (0.12 + rnd() * 0.25) * w;
      for (let s = 0; s < L; s += 16) { a += (rnd() - 0.5) * 0.5; x += Math.cos(a) * 16; y += Math.sin(a) * 16; g.lineTo(x, y); }
      g.stroke();
    }
    g.lineWidth = 1.4;
    for (const r of [22, 42]) { g.beginPath(); for (let t = 0; t <= 1.001; t += 0.08) { const rr = r * (0.8 + rnd() * 0.4), aa = t * Math.PI * 2; g.lineTo(ox + Math.cos(aa) * rr, oy + Math.sin(aa) * rr); } g.stroke(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const smooth01 = (u) => { const k = Math.min(1, Math.max(0, u)); return k * k * (3 - 2 * k); };

function slab(list, [z1, y1], [z2, y2], width, thick, hex, x = 0, out = 0) {
  const dz = z2 - z1, dy = y2 - y1, len = Math.hypot(dz, dy);
  const nY = dz / len, nZ = -dy / len; // normal hacia "afuera"
  return part(list, B(width, thick, len), hex, x, (y1 + y2) / 2 + nY * out, (z1 + z2) / 2 + nZ * out, Math.atan2(-dy, dz));
}

function tireGeo() {
  const prof = [[0.36, -0.25], [0.5, -0.27], [0.56, -0.21], [WHEEL_R, -0.08], [WHEEL_R, 0.08], [0.56, 0.21], [0.5, 0.27], [0.36, 0.25]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  return new THREE.LatheGeometry(prof, 18);
}

let wheelGeo = null;
function getWheelGeo() {
  if (wheelGeo) return wheelGeo;
  const p = [];
  part(p, tireGeo(), 0x1c1c1e);
  part(p, new THREE.CylinderGeometry(0.37, 0.37, 0.3, 10), 0x6f767e); // llanta (hundida)
  part(p, new THREE.CylinderGeometry(0.39, 0.39, 0.05, 10), 0x2a2a2e, 0, 0.21, 0); // aro beadlock
  part(p, new THREE.CylinderGeometry(0.39, 0.39, 0.05, 10), 0x2a2a2e, 0, -0.21, 0);
  part(p, new THREE.CylinderGeometry(0.11, 0.13, 0.48, 6), 0x2a2a2e); // maza
  for (let k = 0; k < 5; k++) { // rayos
    const a = (k / 5) * Math.PI * 2;
    const g = B(0.08, 0.36, 0.3);
    g.translate(0, 0, 0.18);
    g.rotateY(a);
    part(p, g, 0xb9c0c8);
  }
  const geo = mergeGeometries(p);
  geo.rotateZ(Math.PI / 2); // eje de la rueda = x
  return (wheelGeo = geo);
}

function bodyGeometry(paint, accent) {
  const p = [];
  const dark = 0x232326, glass = 0x1d2a33, metal = 0x9aa1a8, trim = 0x3a3a3f;

  // Silueta principal: caja trasera, cabina, parabrisas, capó y trompa.
  sideExtrude(p, [[-2.55, 0.85], [-2.6, 1.42], [-0.78, 1.48], [-0.62, 2.32], [0.42, 2.38], [1.3, 1.66], [2.4, 1.4], [2.8, 1.12], [2.6, 0.85]], W, paint, 0.05);
  // Zócalo oscuro y franja de color.
  sideExtrude(p, [[-2.62, 0.8], [-2.62, 1.0], [2.66, 1.0], [2.56, 0.8]], W + 0.04, trim, 0);
  sideExtrude(p, [[-2.62, 1.06], [-2.62, 1.16], [2.62, 1.16], [2.66, 1.06]], W + 0.05, accent, 0);
  // Ventanas laterales, parabrisas y luneta.
  sideExtrude(p, [[-0.5, 1.72], [-0.42, 2.22], [0.36, 2.27], [1.1, 1.72]], W + 0.05, glass, 0);
  slab(p, [0.4, 2.35], [1.25, 1.68], W - 0.3, 0.04, glass, 0, 0.04);
  slab(p, [-0.66, 2.25], [-0.71, 1.85], W - 0.5, 0.04, glass, 0, 0.04);
  // Franjas sobre techo y capó.
  for (const x of [-0.28, 0.28]) {
    slab(p, [-0.6, 2.33], [0.42, 2.39], 0.22, 0.03, accent, x, 0.04);
    slab(p, [1.35, 1.65], [2.38, 1.41], 0.22, 0.03, accent, x, 0.05);
  }
  // Toma de aire en el capó y parrilla.
  slab(p, [1.6, 1.62], [2.05, 1.52], 0.7, 0.12, dark, 0, 0.08);
  part(p, B(1.3, 0.24, 0.06), dark, 0, 1.0, 2.7);
  // Chasis, cubre-cárter y paragolpes tubular.
  part(p, B(1.6, 0.26, 4.7), dark, 0, 0.78, 0);
  slab(p, [2.25, 0.62], [2.95, 0.95], 1.3, 0.06, metal);
  tube(p, V(-1.0, 1.02, 2.95), V(1.0, 1.02, 2.95), 0.06, metal);
  for (const x of [-0.7, 0.7]) tube(p, V(x, 1.02, 2.95), V(x, 1.15, 2.55), 0.05, metal);
  tube(p, V(-1.05, 1.0, -2.75), V(1.05, 1.0, -2.75), 0.06, metal);
  // Guardabarros ensanchados sobre cada rueda.
  for (const z of [WZ, -WZ]) for (const x of [-WX, WX]) {
    slab(p, [z - 0.9, 1.08], [z - 0.4, 1.46], 0.52, 0.08, dark, x);
    slab(p, [z - 0.4, 1.46], [z + 0.45, 1.46], 0.52, 0.08, dark, x);
    slab(p, [z + 0.45, 1.46], [z + 0.92, 1.1], 0.52, 0.08, dark, x);
  }
  // Jaula antivuelco sobre la caja.
  for (const x of [-0.8, 0.8]) {
    tube(p, V(x, 2.3, -0.62), V(x, 1.48, -2.45), 0.05, metal);
    tube(p, V(x, 1.92, -1.5), V(x, 1.48, -1.5), 0.045, metal);
  }
  tube(p, V(-0.8, 2.3, -0.62), V(0.8, 2.3, -0.62), 0.05, metal);
  tube(p, V(-0.8, 1.92, -1.5), V(0.8, 1.92, -1.5), 0.045, metal);
  // Rueda de auxilio acostada en la caja.
  const spare = tireGeo();
  spare.scale(0.85, 0.85, 0.85);
  part(p, spare, 0x1c1c1e, 0, 1.68, -1.95);
  part(p, new THREE.CylinderGeometry(0.3, 0.3, 0.3, 8), 0x8d949c, 0, 1.68, -1.95);
  // Barra de luces (carcasa) y espejos.
  part(p, B(1.75, 0.2, 0.2), dark, 0, 2.58, 0.5);
  for (const x of [-0.7, 0.7]) tube(p, V(x, 2.4, 0.4), V(x, 2.5, 0.5), 0.03, dark);
  for (const x of [-1.13, 1.13]) part(p, B(0.1, 0.12, 0.2), dark, x, 1.82, 1.05);
  // Antena con banderín (clásico del desierto).
  tube(p, V(0.85, 1.5, -2.45), V(0.85, 3.7, -2.62), 0.015, dark, 4);
  part(p, B(0.02, 0.28, 0.42), 0xff7a1a, 0.85, 3.55, -2.85);
  return mergeGeometries(p);
}

function lightsGeometry() {
  const p = [];
  for (let k = -2.5; k <= 2.5; k += 1) part(p, B(0.24, 0.13, 0.04), 0xfff6d0, k * 0.27, 2.58, 0.61);
  for (const x of [-0.72, 0.72]) slab(p, [2.55, 1.28], [2.72, 1.16], 0.36, 0.05, 0xfff2c0, x, 0.03);
  for (const x of [-0.82, 0.82]) part(p, B(0.3, 0.14, 0.04), 0xff2a1a, x, 1.3, -2.66);
  return mergeGeometries(p);
}

// ---------- texturas generadas ----------
let blobTex = null;
function getBlobTex() {
  if (blobTex) return blobTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return (blobTex = new THREE.CanvasTexture(c));
}

function numberTexture(num) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = '#111';
  g.stroke();
  g.fillStyle = '#111';
  g.font = 'bold 72px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(num), 64, 70);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeLabel(text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = 'bold 34px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,.6)';
  g.strokeText(text, 128, 32);
  g.fillStyle = color;
  g.fillText(text, 128, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  s.scale.set(4, 1, 1);
  s.renderOrder = 10;
  return s;
}

const _up0 = V(0, 1, 0);
let sharedLights = null, shockGeo = null, shockMat = null, lightMat = null;

/** Piloto low-poly (mameluco del color del auto y casco blanco), con brazos y piernas articulados. */
function makeDriver(suit) {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const body = new THREE.Group(); // gira desde la cadera (para inclinarse al empujar)
  body.position.y = 0.92;
  const p = [];
  part(p, B(0.46, 0.62, 0.28), suit, 0, 0.33, 0); // torso
  part(p, new THREE.SphereGeometry(0.17, 8, 6), 0xf4f1ea, 0, 0.82, 0); // casco
  part(p, B(0.2, 0.08, 0.05), 0x22303a, 0, 0.82, 0.15); // visera
  const torso = new THREE.Mesh(mergeGeometries(p), mat);
  torso.castShadow = true;
  body.add(torso);
  const arms = new THREE.Group(); // hombros: se levantan para apoyar las manos en el auto
  arms.position.y = 0.58;
  const a = [];
  for (const sx of [-0.3, 0.3]) {
    part(a, B(0.11, 0.11, 0.62), suit, sx, 0, 0.3);
    part(a, B(0.12, 0.12, 0.1), 0x2a2a2e, sx, 0, 0.64); // guantes
  }
  const armMesh = new THREE.Mesh(mergeGeometries(a), mat);
  armMesh.castShadow = true;
  arms.add(armMesh);
  body.add(arms);
  g.add(body);
  const legs = [];
  for (const sx of [-0.12, 0.12]) {
    const lg = [];
    part(lg, B(0.16, 0.9, 0.2), 0x2a2a2e, 0, -0.45, 0);
    part(lg, B(0.17, 0.1, 0.28), 0x111111, 0, -0.88, 0.04); // botas
    const leg = new THREE.Mesh(mergeGeometries(lg), mat);
    leg.castShadow = true;
    const hip = new THREE.Group();
    hip.position.set(sx, 0.92, 0);
    hip.add(leg);
    g.add(hip);
    legs.push(hip);
  }
  g.userData = { legs, body, arms };
  return g;
}

// Medidas de cada modelo para el dibujo: ruedas, abolladuras, vuelco y el piloto que empuja.
const MODELS = {
  truck: { wheelR: WHEEL_R, halfW: 1.3, top: 2.6, roof: 2.35, pushY: 2.45, wheelMin: -0.6, wheelMax: 0.3, blob: [3.4, 5.9],
    dent: { f0: 0.9, fl: 1.7, r0: -0.9, rl: 1.5, s0: 0.35, sl: 0.7, k: 1 }, decal: [W / 2 + 0.06, 1.42, 0.25, 0.55] },
  r12: { wheelR: 0.285, halfW: 0.82, top: 1.45, roof: 1.42, pushY: 1.4, wheelMin: -0.22, wheelMax: 0.16, blob: [2.0, 4.8],
    dent: { f0: 0.7, fl: 1.2, r0: -1.3, rl: 1.25, s0: 0.3, sl: 0.5, k: 0.55 }, decal: [0.82, 0.68, -0.38, 0.36] },
  p504: { wheelR: 0.316, halfW: 0.85, top: 1.48, roof: 1.45, pushY: 1.42, wheelMin: -0.24, wheelMax: 0.17, blob: [2.05, 5.0], rake: [0.025, 0], // trompa alta: en fotos ~12 cm de hueco sobre la rueda adelante y ~5 atrás
    dent: { f0: 0.95, fl: 1.18, r0: -1.25, rl: 1.17, s0: 0.3, sl: 0.5, k: 0.55 }, decal: [0.865, 0.7, -0.12, 0.36] },
  d1500: { wheelR: 0.278, halfW: 0.8, top: 1.38, roof: 1.36, pushY: 1.34, wheelMin: -0.22, wheelMax: 0.15, blob: [1.95, 4.6],
    dent: { f0: 0.8, fl: 1.13, r0: -1.25, rl: 0.95, s0: 0.3, sl: 0.5, k: 0.55 }, decal: [0.81, 0.64, -0.2, 0.34] },
  c10: { wheelR: 0.36, halfW: 0.98, top: 1.86, roof: 1.86, pushY: 1.8, wheelMin: -0.26, wheelMax: 0.2, blob: [2.1, 5.1],
    dent: { f0: 1.35, fl: 0.7, r0: -2.1, rl: 0.8, s0: 0.35, sl: 0.6, k: 0.55 }, decal: [0.905, 0.9, -0.1, 0.36] },
  niva: { wheelR: 0.335, halfW: 0.84, top: 1.64, roof: 1.64, pushY: 1.6, wheelMin: -0.26, wheelMax: 0.2, blob: [1.9, 4.0],
    dent: { f0: 0.95, fl: 0.8, r0: -1.35, rl: 0.7, s0: 0.3, sl: 0.55, k: 0.5 }, decal: [0.855, 0.76, -0.05, 0.34] },
  unimog: { wheelR: 0.48, halfW: 1.07, top: 2.3, roof: 2.28, pushY: 2.1, wheelMin: -0.3, wheelMax: 0.22, blob: [2.3, 4.4], portal: 0.2,
    dent: { f0: 1.3, fl: 0.6, r0: -1.9, rl: 0.4, s0: 0.5, sl: 0.6, k: 0.5 }, decal: [0.995, 1.36, 0.17, 0.36] },
  bus: { wheelR: 0.49, halfW: 1.24, top: 2.9, roof: 2.86, pushY: 2.7, wheelMin: -0.2, wheelMax: 0.14, blob: [2.9, 9.2],
    dent: { f0: 3.2, fl: 1.6, r0: -2.6, rl: 1.3, s0: 0.5, sl: 0.8, k: 0.6 }, decal: [1.268, 0.72, 0.9, 0.42] },
  torino: { wheelR: 0.326, halfW: 0.89, top: 1.38, roof: 1.36, pushY: 1.34, wheelMin: -0.24, wheelMax: 0.17, blob: [2.15, 5.2],
    dent: { f0: 1.2, fl: 0.95, r0: -1.6, rl: 0.97, s0: 0.3, sl: 0.55, k: 0.55 }, decal: [0.9, 0.7, -0.35, 0.36] },
  falcon: { wheelR: 0.309, halfW: 0.9, top: 1.4, roof: 1.4, pushY: 1.38, wheelMin: -0.24, wheelMax: 0.17, blob: [2.15, 5.2],
    dent: { f0: 1.2, fl: 1.0, r0: -1.6, rl: 1.03, s0: 0.3, sl: 0.55, k: 0.55 }, decal: [0.915, 0.66, -0.25, 0.36] },
  // 3CV: suspensión de recorrido larguísimo (las ruedas cuelgan mucho al levantarse)
  c3cv: { wheelR: 0.29, halfW: 0.74, top: 1.6, roof: 1.58, pushY: 1.55, wheelMin: -0.3, wheelMax: 0.2, blob: [1.85, 4.3],
    dent: { f0: 0.9, fl: 0.85, r0: -1.4, rl: 0.72, s0: 0.3, sl: 0.45, k: 0.55 }, decal: [0.665, 0.64, -0.02, 0.3] },
};
const kitShared = {}; // geometrías compartidas entre autos del mismo modelo

export class CarView {
  constructor(color = 0xe8622c, accent = 0xf2efe8, number = 7, spec = TRUCK) {
    this.spec = spec;
    const M = (this.M = MODELS[spec.model] || MODELS.truck);
    const kit = (this.kit = KITS[spec.model] || null);
    const isR12 = !!kit; // auto con ficha real (R12, 504): interior, tablero, ópticas separadas
    const sh = kit ? (kitShared[spec.model] ??= {}) : null;
    this.suitColor = color;
    this.object = new THREE.Group(); // contenedor: auto + sombra + nombre
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.object.add(this.root);
    this.root.add(this.body);

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.15 });
    this.mat = mat;
    const bodyMesh = new THREE.Mesh(isR12 ? kit.body(color) : bodyGeometry(color, accent), mat);
    bodyMesh.castShadow = true;
    this.body.add(bodyMesh);
    // Para las abolladuras: posiciones originales de la carrocería.
    this.bodyGeo = bodyMesh.geometry;
    this.basePos = Float32Array.from(this.bodyGeo.attributes.position.array);
    this.baseCol = this.bodyGeo.attributes.color ? Float32Array.from(this.bodyGeo.attributes.color.array) : null;
    this.dentApplied = { front: 0, rear: 0, left: 0, right: 0 };
    this._lean = new THREE.Quaternion();
    this._leanE = new THREE.Euler();

    lightMat ??= new THREE.MeshBasicMaterial({ vertexColors: true });
    if (isR12) {
      sh.lights ??= kit.lights();
      sh.glass ??= kit.glass();
      sh.glassMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.38, roughness: 0.1, metalness: 0.3, depthWrite: false });
      // ópticas con material propio (cada auto prende las suyas)
      const L = sh.lights;
      this.lamps = {};
      for (const k of ['head', 'tail', 'rev', 'amberL', 'amberR']) {
        const m = new THREE.Mesh(L[k], new THREE.MeshBasicMaterial({ vertexColors: true }));
        this.lamps[k] = m; this.body.add(m);
      }
      // relojes del tablero: caras con material propio (de noche se iluminan) y agujas que se mueven
      sh.gaugeTex ??= kit.gauges.map((g) => kit.gaugeTex(g));
      // (geometría de radio 1: cada reloj se escala a su tamaño)
      sh.gaugeGeo ??= new THREE.CircleGeometry(1, 24);
      sh.needleGeo ??= (() => { const g = new THREE.BoxGeometry(0.08, 0.9, 0.05); g.translate(0, 0.35, 0.05); return g; })();
      this.dashMats = [];
      this.needles = {};
      this.needleMat = new THREE.MeshLambertMaterial({ color: kit.needle, emissive: 0x000000 });
      kit.gauges.forEach((g, k) => {
        const face = new THREE.Group();
        face.position.set(...g.pos);
        face.rotation.set(kit.gaugeTilt, Math.PI, 0);
        face.scale.set(g.r, g.r, g.r);
        const fm = new THREE.MeshLambertMaterial({ map: sh.gaugeTex[k], emissiveMap: sh.gaugeTex[k], emissive: 0x000000 });
        this.dashMats.push(fm);
        face.add(new THREE.Mesh(sh.gaugeGeo, fm));
        const nd = new THREE.Mesh(sh.needleGeo, this.needleMat);
        face.add(nd);
        this.needles[g.kind] = { mesh: nd, g, v: g.min };
        this.body.add(face);
      });
      // testigos: cuadraditos que se prenden (guiños, altas, aceite, carga, temperatura, freno de mano)
      sh.tellGeo ??= new THREE.PlaneGeometry(kit.tellPos.size, kit.tellPos.size * 0.75);
      this.tells = {};
      kit.tells.forEach(([kind, color], k) => {
        const m = new THREE.Mesh(sh.tellGeo, new THREE.MeshBasicMaterial({ color: 0x151515 }));
        m.position.set(kit.tellPos.x0 + k * kit.tellPos.dx, kit.tellPos.y, kit.tellPos.z);
        m.rotation.set(kit.gaugeTilt, Math.PI, 0);
        m.userData.on = new THREE.Color(color);
        m.userData.off = new THREE.Color(color).multiplyScalar(0.025);
        m.material.color.copy(m.userData.off);
        this.tells[kind] = m;
        this.body.add(m);
      });
      this.tellKey = '';
      // palanca de cambios (se mueve con la marcha)
      sh.lever ??= kit.lever();
      this.lever = new THREE.Mesh(sh.lever, mat);
      this.lever.position.set(...kit.leverBase);
      this.lever.rotation.order = 'ZXY';
      this.leverAng = { x: 0, z: 0 };
      this.body.add(this.lever);
      // volante que gira con la dirección (3,5 vueltas de tope a tope)
      sh.sw ??= kit.sw();
      const col = new THREE.Group();
      col.position.set(...kit.hub);
      col.rotation.x = kit.colTilt;
      this.steeringWheel = new THREE.Mesh(sh.sw, mat);
      col.add(this.steeringWheel);
      this.body.add(col);
      // manos del piloto sobre el aro (a las 10 y 2) y brazos hasta los hombros. Las manos acompañan
      // al volante y, cuando giró mucho, se vuelven a agarrar más arriba (como se maneja de verdad).
      sh.hand ??= kit.hand();
      sh.arm ??= kit.arm();
      this.handGroup = new THREE.Group();
      col.add(this.handGroup);
      this.hands = [1, -1].map((s) => {
        const h = new THREE.Mesh(sh.hand, mat);
        h.position.set(s * 0.165, 0.075, -0.012);
        h.rotation.z = s * 0.95;
        this.handGroup.add(h);
        const arm = new THREE.Mesh(sh.arm, mat);
        arm.userData.shoulder = new THREE.Vector3(spec.eye[0] + s * 0.19, spec.eye[1] - 0.19, spec.eye[2] - 0.16);
        this.body.add(arm);
        return { h, arm };
      });
      this._hw = new THREE.Vector3();
      this.glassMat = sh.glassMat.clone(); // propio de este auto: desde la cabina se aclara
      const gl = new THREE.Mesh(sh.glass, this.glassMat);
      gl.renderOrder = 2;
      this.body.add(gl);
      // Limpiaparabrisas: dos escobillas en tándem, apoyadas en el parabrisas (marco del vidrio:
      // x = costado del auto, y = subiendo por el vidrio desde abajo, z = hacia afuera).
      const WS = kit.windshield;
      const d = new THREE.Vector3(0, WS.top[1] - WS.bottom[1], WS.top[0] - WS.bottom[0]).normalize();
      const out = new THREE.Vector3(1, 0, 0).cross(d);
      this.wsFrame = new THREE.Group();
      this.wsFrame.position.set(0, WS.bottom[1], WS.bottom[0]);
      this.wsFrame.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), d, out));
      this.body.add(this.wsFrame);
      sh.wiperGeo ??= (() => {
        const p = [];
        part(p, B(1, 0.006, 0.008).translate(0.5, 0, 0.012), 0x111112); // brazo
        part(p, B(0.94, 0.014, 0.018).translate(0.53, 0.012, 0.008), 0x0b0b0c); // escobilla de goma
        return mergeGeometries(p);
      })();
      this.wipers = WS.wipers.map(([sx, len]) => {
        const w = new THREE.Mesh(sh.wiperGeo, mat);
        w.position.set(sx, 0.045, 0.006);
        w.scale.set(len, 1, 1);
        this.wsFrame.add(w);
        return w;
      });
      this.wiperT = 0; this.wiperAng = 0;
      // Parabrisas rajado: las rajaduras están dibujadas en el vidrio (se ven desde adentro y desde
      // afuera) y aparecen con los golpes de adelante.
      sh.crackTex ??= crackTexture();
      const wsLen = Math.hypot(WS.top[1] - WS.bottom[1], WS.top[0] - WS.bottom[0]);
      this.crackMat = new THREE.MeshBasicMaterial({ map: sh.crackTex, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
      this.crack = new THREE.Mesh(new THREE.PlaneGeometry(WS.width * 0.96, wsLen * 0.94), this.crackMat);
      this.crack.position.set(0, wsLen / 2, 0.002);
      this.crack.renderOrder = 3;
      this.crack.visible = false;
      this.wsFrame.add(this.crack);
      // Espejos: interior (arriba al centro del parabrisas) y exterior del lado del piloto. Acá van la
      // carcasa y un vidrio oscuro; en el auto propio main.js le pone al vidrio lo que refleja.
      sh.mirrorBox ??= new THREE.BoxGeometry(1, 1, 1);
      sh.mirrorGlass ??= (() => { const g = new THREE.PlaneGeometry(1, 1); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i)); return g; })();
      const eye = new THREE.Vector3(...spec.eye);
      this.mirrors = kit.mirrors.map((cfg) => {
        const M = new THREE.Vector3(...cfg.pos), [w, h] = cfg.size;
        const toEye = eye.clone().sub(M).normalize();
        // el interior se ve derecho (sin girarlo de costado); el exterior mira al piloto
        const face = cfg.straight ? new THREE.Vector3(0, toEye.y, toEye.z).normalize() : toEye.clone();
        const g = new THREE.Group();
        g.position.copy(M);
        g.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(face, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)));
        sh.chromeMat ??= new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.25, metalness: 0.8 });
        sh.shellMat ??= new THREE.MeshLambertMaterial({ color: 0x18181a });
        const shell = new THREE.Mesh(sh.mirrorBox, cfg.chrome ? sh.chromeMat : sh.shellMat);
        shell.scale.set(w + 0.016, h + 0.016, 0.03);
        shell.position.z = -0.0155;
        const glass = new THREE.Mesh(sh.mirrorGlass, new THREE.MeshBasicMaterial({ color: 0x3a4148 }));
        glass.scale.set(w, h, 1);
        glass.position.z = 0.001;
        g.add(shell, glass);
        this.body.add(g);
        return { ...cfg, group: g, glass, shell };
      });
    } else {
      sharedLights ??= lightsGeometry();
      this.body.add(new THREE.Mesh(sharedLights, lightMat));
    }

    // Halos de las luces (sprites aditivos): se notan de noche y, más chicos, de día.
    const G = GLOWS[spec.model] || GLOWS.truck;
    glowTex ??= makeGlowTex();
    this.glow = {};
    for (const k of Object.keys(G)) {
      const m = new THREE.SpriteMaterial({ map: glowTex, color: GLOW_COLOR[k], blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
      const list = [];
      for (const [x, y, z, side] of G[k]) {
        const sp = new THREE.Sprite(m);
        sp.position.set(x, y, z);
        sp.visible = false;
        sp.userData.sharedMap = true;
        this.body.add(sp);
        list.push(sp);
      }
      this.glow[k] = { m, list };
    }
    // Luces auxiliares (G): cada auto las suyas, ver auxLights.js
    this.aux = buildAux(spec.model);
    if (this.aux) {
      this.body.add(this.aux.group);
      const m = new THREE.SpriteMaterial({ map: glowTex, color: this.aux.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
      this.aux.glows = this.aux.glowAt.map(([x, y, z]) => {
        const sp = new THREE.Sprite(m);
        sp.position.set(x, y, z);
        sp.visible = false;
        sp.userData.sharedMap = true;
        this.body.add(sp);
        return sp;
      });
      this.aux.glowMat = m;
    }
    this.setLamps({ lights: 0, high: false, brake: false, reverse: false, blinkL: false, blinkR: false }, false);

    // Número en las puertas.
    this.numTex = numberTexture(number);
    const decal = new THREE.MeshLambertMaterial({ map: this.numTex, transparent: true, alphaTest: 0.5 });
    const [dx, dy, dz, ds] = M.decal;
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(ds, ds), decal);
      d.position.set(s * dx, dy, dz);
      d.rotation.y = (s * Math.PI) / 2;
      this.body.add(d);
    }

    // Ruedas y amortiguadores.
    shockGeo ??= (() => { const g = new THREE.CylinderGeometry(0.07, 0.07, 1, 6); g.translate(0, 0.5, 0); return g; })();
    shockMat ??= new THREE.MeshLambertMaterial({ color: 0xd9a21b });
    this.wheels = [];
    const wg = isR12 ? (sh.wheel ??= kit.wheel()) : getWheelGeo();
    const wgR = isR12 && kit.wheelRear ? (sh.wheelRear ??= kit.wheelRear()) : wg; // duales atrás (colectivo)
    this.wheelGeoRef = wg; this.wheelMat = mat;
    const wx = isR12 ? spec.track : WX, wzF = isR12 ? spec.axleF : WZ, wzR = isR12 ? spec.axleR : WZ, wr = M.wheelR;
    for (const [x, z, front] of [[wx, wzF, true], [-wx, wzF, true], [wx, -wzR, false], [-wx, -wzR, false]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, wr, z);
      const spinner = new THREE.Mesh(front ? wg : wgR, mat);
      spinner.castShadow = true;
      pivot.add(spinner);
      this.root.add(pivot);
      const shock = new THREE.Mesh(shockGeo, shockMat);
      shock.visible = !isR12; // en el 12 los amortiguadores quedan escondidos en los pasaruedas
      this.root.add(shock);
      this.wheels.push({
        pivot, spinner, front, shock, offset: 0,
        attach: V(x, wr, z),
        top: V(Math.sign(x) * 0.62, 1.78, z - Math.sign(z) * 0.25),
      });
    }

    // R12: eje rígido trasero (se ve abajo, une las dos ruedas de atrás)
    if (isR12 && spec.rigidRear) {
      // ejes pórtico (Unimog): el tubo va más arriba que el centro de la rueda y en cada punta hay una
      // caja de engranajes que baja hasta la maza; los dos ejes son rígidos
      const P = M.portal || 0, axMat = new THREE.MeshLambertMaterial({ color: 0x222224 });
      const mk = (z) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(P ? 0.07 : 0.035, P ? 0.07 : 0.035, wx * 2 - (P ? 0.5 : 0.1), 6), axMat); m.rotation.order = 'ZXY'; m.position.set(0, wr + P, z); this.root.add(m); return m; };
      this.axle = mk(-wzR);
      if (P) {
        this.axleF = mk(wzF);
        sh.portalBox ??= new THREE.BoxGeometry(0.16, P + 0.22, 0.3).translate(0, P / 2, 0);
        for (const w of this.wheels) { // la caja del pórtico gira con la dirección pero no con la rueda
          const b = new THREE.Mesh(sh.portalBox, axMat);
          b.position.x = -Math.sign(w.attach.x) * 0.2;
          w.pivot.add(b);
        }
      }
    }

    const blobGeo = new THREE.PlaneGeometry(M.blob[0], M.blob[1]);
    if (isR12) blobGeo.translate(0, kit.blobShift, 0); // sobresale más atrás que adelante
    blobGeo.rotateX(-Math.PI / 2);
    this.blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: getBlobTex(), transparent: true, depthWrite: false }));
    this.blob.renderOrder = 1;
    this.blob.visible = false;
    this.object.add(this.blob);

    this.label = null;
    // Suspensión visual: la carrocería "flota" sobre el terreno con un resorte.
    this.susp = 0;
    this.suspVel = 0;
    this.prevY = null;
    this.slowVy = 0;
    this.pitch = 0;
    this.roll = 0;
    this._q = new THREE.Quaternion();
    this._m = new THREE.Matrix4();
    this._up = V(0, 1, 0);
    this._n = V(0, 0, 0);
    this._f = V(0, 0, 0);
    this._x = V(0, 0, 0);
    this._w = V(0, 0, 0);
    this._a = V(0, 0, 0);
    this._qr = new THREE.Quaternion();
    this._dc = new THREE.Vector3();
    this.baseQ = new THREE.Quaternion();
    this._zAxis = V(0, 0, 1);
    this.driver = null;
    this.first = true;
  }

  /**
   * Prende las ópticas (sólo el R12 las tiene separadas). st: { lights: 0 apagadas · 1 posición ·
   * 2 bajas, high: altas, brake: frenando, reverse: en reversa }.
   */
  /**
   * Luces del auto: st = { lights 0 apagadas · 1 posición · 2 bajas, high, brake, reverse, blinkL,
   * blinkR (guiño prendido en este instante) }. night: de noche los halos son grandes y el tablero se ilumina.
   */
  setLamps(st, night = true) {
    const key = st.lights * 8 + (st.high ? 4 : 0) + (st.brake ? 2 : 0) + (st.reverse ? 1 : 0) + (st.blinkL ? 32 : 0) + (st.blinkR ? 64 : 0) + (night ? 128 : 0) + (this.inCabin ? 256 : 0) + (st.aux ? 512 : 0);
    if (key === this.lampKey) return;
    this.lampKey = key;
    const n = night ? 1 : 0.45;
    const glow = (k, side, on, size, op) => {
      const g = this.glow[k];
      if (!g) return;
      g.m.opacity = op * (night ? 1 : 0.6);
      for (const sp of g.list) {
        const vis = on && (side == null || Math.sign(sp.position.x) === side);
        sp.visible = vis;
        if (vis) sp.scale.setScalar(size * n);
      }
    };
    glow('head', null, st.lights >= 1 && !this.inCabin, // desde adentro no se ven (asomarían por el capó)
      st.lights >= 2 ? (st.high ? 1.1 : 0.75) : 0.22, st.lights >= 2 ? 0.9 : 0.5);
    if (this.aux) {
      this.aux.lensMat.color.set(st.aux ? (this.aux.color === 0xfff3dc ? 0xffffff : this.aux.color) : 0x9a9890);
      this.aux.glowMat.opacity = night ? 1 : 0.6;
      for (const sp of this.aux.glows) { sp.visible = !!st.aux && !this.inCabin; sp.scale.setScalar(1.25 * n); }
    }
    glow('tail', null, st.brake || st.lights >= 1, st.brake ? 0.62 : 0.34, st.brake ? 1 : 0.55);
    glow('rev', null, st.reverse, 0.45, 0.8);
    glow('amberL', null, st.blinkL, 0.5, 1);
    glow('amberR', null, st.blinkR, 0.5, 1);
    // tablero: se ilumina con las luces prendidas (posición o bajas), sólo se nota de noche
    if (this.dashMats) {
      const lit = night && st.lights >= 1;
      for (const m of this.dashMats) m.emissive.set(lit ? this.kit.dashGlow : 0x000000);
      this.needleMat.emissive.set(lit ? 0xff6a1a : 0x000000);
    }
    const L = this.lamps;
    if (!L) return;
    L.amberL.material.color.set(st.blinkL ? 0xffb030 : 0x7a4a14);
    L.amberR.material.color.set(st.blinkR ? 0xffb030 : 0x7a4a14);
    // faros: vidrio apagado · posición (lamparita tenue) · bajas · altas (más blanco y brillante)
    L.head.material.color.set(st.lights >= 2 ? (st.high ? 0xffffff : 0xfff1cc) : st.lights === 1 ? 0xb9ae8e : 0x8e9399);
    // traseros: rojo oscuro apagado · posición · freno (más fuerte, con o sin luces)
    L.tail.material.color.set(st.brake ? 0xff3a26 : st.lights >= 1 ? 0xb01c14 : 0x4a1210);
    L.rev.material.color.set(st.reverse ? 0xffffff : 0x8a8a8a);
  }

  /**
   * Limpiaparabrisas y vidrio (sólo el auto propio). mode 0 apagado · 1 lento · 2 rápido. rain 0–1,
   * dirt: cuánta tierra le llega al vidrio por segundo (0–1), splash: agua y barro de un vado (0–1).
   */
  updateGlass(dt, mode, rain, dirt, splash, night, speed = 0) {
    if (!this.wipers) return;
    const WS = this.kit.windshield;
    const prevAng = this.wiperAng;
    this.animateWipers(dt, mode);
    // vidrio: una textura con las gotas y la tierra, por dentro del parabrisas
    if (!this.glassFx) {
      const c = document.createElement('canvas');
      c.width = 512; c.height = 300;
      const len = Math.hypot(WS.top[0] - WS.bottom[0], WS.top[1] - WS.bottom[1]);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(WS.width, len), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      m.position.set(0, len / 2, -0.009);
      m.renderOrder = 3;
      this.wsFrame.add(m);
      this.glassFx = { c, g: c.getContext('2d'), tex, m, len, fade: 0 };
    }
    const F = this.glassFx, g = F.g, W = F.c.width, H = F.c.height;
    const px = (sx) => ((sx + WS.width / 2) / WS.width) * W, py = (sy) => (1 - sy / F.len) * H, k = W / WS.width;
    let dirty = false;
    // gotas de lluvia (más cuanto más rápido se va) y salpicaduras de barro en los vados
    const drops = rain * (25 + Math.min(40, Math.abs(speed) * 1.5)) * dt + splash * 160 * dt;
    for (let n = Math.floor(drops) + (Math.random() < drops % 1 ? 1 : 0); n > 0; n--) {
      const mud = splash > 0 && Math.random() < 0.6;
      const r = (mud ? 3 + Math.random() * 7 : 1.5 + Math.random() * 3.5);
      const x = Math.random() * W, y = Math.random() * H;
      g.fillStyle = mud ? 'rgba(110,88,62,0.55)' : 'rgba(205,220,232,0.32)';
      g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      if (!mud) { g.fillStyle = 'rgba(255,255,255,0.35)'; g.beginPath(); g.arc(x - r * 0.3, y - r * 0.3, r * 0.35, 0, Math.PI * 2); g.fill(); }
      dirty = true;
    }
    // polvo: se va asentando de a poco andando por tierra
    if (dirt > 0) {
      F.dust = (F.dust || 0) + dirt * dt;
      if (F.dust > 0.15) { g.fillStyle = `rgba(160,132,98,${Math.min(0.05, F.dust * 0.08)})`; g.fillRect(0, 0, W, H); F.dust = 0; dirty = true; }
    }
    // sin lluvia las gotas se secan despacio
    F.fade += dt;
    if (F.fade > 0.5) {
      F.fade = 0;
      if (rain < 0.05) { g.globalCompositeOperation = 'destination-out'; g.fillStyle = 'rgba(0,0,0,0.035)'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'source-over'; dirty = true; }
    }
    // lo que barrieron las escobillas desde el cuadro anterior queda limpio
    if (this.wiperAng !== prevAng) {
      const a0 = Math.min(prevAng, this.wiperAng) - 0.02, a1 = Math.max(prevAng, this.wiperAng) + 0.02;
      g.globalCompositeOperation = 'destination-out';
      g.fillStyle = 'rgba(0,0,0,0.92)';
      for (const [sx, len] of WS.wipers) {
        const cx = px(sx), cy = py(0.045);
        g.beginPath();
        g.arc(cx, cy, (len + 0.02) * k, -a1, -a0);
        g.arc(cx, cy, 0.12 * k, -a0, -a1, true);
        g.closePath(); g.fill();
      }
      g.globalCompositeOperation = 'source-over';
      dirty = true;
    }
    if (dirty) F.tex.needsUpdate = true;
    F.m.material.color.setScalar(night ? 0.35 : 1);
  }

  /** Escobillas: van y vuelven (lento ~45 por minuto, rápido ~65); al apagarlas terminan la pasada. */
  animateWipers(dt, mode) {
    if (!this.wipers) return;
    if (mode > 0 || this.wiperT > 0) {
      this.wiperT += dt / (mode === 2 ? 0.92 : 1.35);
      if (mode === 0 && this.wiperT >= 1) this.wiperT = 0;
      else this.wiperT %= 1;
    }
    this.wiperAng = this.kit.windshield.sweep * (0.5 - 0.5 * Math.cos(this.wiperT * Math.PI * 2));
    for (const w of this.wipers) w.rotation.z = this.wiperAng;
  }

  /** Testigos del tablero: st = { turnL, turnR, high, oil, batt, temp, hand } (booleanos). */
  setTells(st) {
    if (!this.tells) return;
    let key = '';
    for (const k in this.tells) key += st[k] ? '1' : '0';
    if (key === this.tellKey) return;
    this.tellKey = key;
    for (const k in this.tells) { const m = this.tells[k]; m.material.color.copy(st[k] ? m.userData.on : m.userData.off); }
  }

  setName(name, cssColor) {
    if (this.label) this.object.remove(this.label);
    this.label = makeLabel(name, cssColor);
    this.object.add(this.label);
  }

  setBlobShadow(on) {
    this.blob.visible = on;
  }

  /**
   * Daño a la vista: abolladuras profundas y desparejas en la zona golpeada, pintura raspada
   * (gris del metal y negro de los golpes) y piezas hundidas. Sólo recalcula si cambió.
   */
  applyDamage(d) {
    const A = this.dentApplied;
    if (Math.abs(d.front - A.front) < 0.02 && Math.abs(d.rear - A.rear) < 0.02 && Math.abs(d.left - A.left) < 0.02 && Math.abs(d.right - A.right) < 0.02) return;
    Object.assign(A, { front: d.front, rear: d.rear, left: d.left, right: d.right });
    const P = this.bodyGeo.attributes.position.array, Bp = this.basePos;
    const Ca = this.bodyGeo.attributes.color, Cb = this.baseCol;
    const Dz = this.M.dent, K = Dz.k;
    for (let i = 0; i < P.length; i += 3) {
      let x = Bp[i], y = Bp[i + 1], z = Bp[i + 2];
      // "ruido" según la posición: vértices repetidos se mueven igual (no se abren grietas)
      const h = Math.abs(Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453) % 1;
      const h2 = Math.abs(Math.sin(x * 4.1 + y * 9.7 + z * 3.3) * 9631.17) % 1;
      let hit = 0; // cuánto le pegaron a este vértice (para la pintura)
      if (d.front > 0 && z > Dz.f0) { const t = Math.min(1, (z - Dz.f0) / Dz.fl); z -= d.front * 0.75 * K * t * (0.5 + 0.9 * h); y -= d.front * 0.3 * K * t * h2; x *= 1 + d.front * 0.12 * t * (h - 0.5); hit = Math.max(hit, d.front * t); }
      if (d.rear > 0 && z < Dz.r0) { const t = Math.min(1, (Dz.r0 - z) / Dz.rl); z += d.rear * 0.65 * K * t * (0.5 + 0.9 * h); y -= d.rear * 0.22 * K * t * h2; hit = Math.max(hit, d.rear * t); }
      if (d.left > 0 && x > Dz.s0) { const t = Math.min(1, (x - Dz.s0) / Dz.sl); x -= d.left * 0.55 * K * t * (0.4 + 1.0 * h); y -= d.left * 0.12 * K * t * h2; hit = Math.max(hit, d.left * t); }
      if (d.right > 0 && x < -Dz.s0) { const t = Math.min(1, (-Dz.s0 - x) / Dz.sl); x += d.right * 0.55 * K * t * (0.4 + 1.0 * h); y -= d.right * 0.12 * K * t * h2; hit = Math.max(hit, d.right * t); }
      P[i] = x; P[i + 1] = y; P[i + 2] = z;
      if (Cb) {
        // pintura: raspones grises y golpes oscuros donde pegó
        const k = Math.min(1, hit * 1.6) * (0.35 + 0.65 * h2);
        const dark = h > 0.6 ? 0.18 : 0.5;
        Ca.array[i] = Cb[i] + (dark - Cb[i]) * k;
        Ca.array[i + 1] = Cb[i + 1] + (dark * 0.97 - Cb[i + 1]) * k;
        Ca.array[i + 2] = Cb[i + 2] + (dark * 0.92 - Cb[i + 2]) * k;
      }
    }
    this.bodyGeo.attributes.position.needsUpdate = true;
    if (Cb) Ca.needsUpdate = true;
  }

  update(sim, terrain, dt) {
    const root = this.root;
    if (sim.damage) this.applyDamage(sim.damage);

    const physical = sim.pitch !== undefined; // el auto propio trae suspensión física (los remotos no)
    // --- Suspensión: filtra los saltos bruscos de altura (pozos, whoops) y los devuelve con un resorte.
    if (this.prevY === null || this.first || Math.abs(sim.pos.y - this.prevY) > 3) {
      this.prevY = sim.pos.y; this.susp = 0; this.suspVel = 0; this.slowVy = 0;
    }
    const dy = sim.pos.y - this.prevY;
    this.prevY = sim.pos.y;
    if (dt > 0) {
      this.slowVy += (dy / dt - this.slowVy) * Math.min(1, dt * 5);
      if (sim.contact) this.susp -= dy - this.slowVy * dt; // sólo la parte "rápida" del movimiento
      if (sim.landImpact > 0) {
        this.suspVel -= Math.min(sim.landImpact, 22) * 0.16;
        sim.landImpact = 0;
      }
      this.suspVel += (-38 * this.susp - 6.5 * this.suspVel) * dt; // resorte blando, poco amortiguado
      this.susp = clamp(this.susp + this.suspVel * dt, -0.42, 0.32);
    }
    root.position.set(sim.pos.x, sim.pos.y + (physical ? 0 : this.susp), sim.pos.z);
    if (physical) sim.landImpact = 0;

    // --- Orientación: alinear con el suelo; en el aire volver lento a horizontal.
    const up = this._up;
    if (physical) {
      // cabeceo e inclinación de la carrocería: los calcula la suspensión
      this._leanE.set(-sim.pitch, sim.yaw, sim.sRoll, 'YXZ');
      this._q.setFromEuler(this._leanE);
      up.set(0, 1, 0).applyQuaternion(this._q);
    } else if (sim.contact) {
      terrain.normalAt(sim.pos.x, sim.pos.z, this._n, 2.2);
      up.lerp(this._n, 1 - Math.exp(-7 * dt));
    } else {
      this._n.set(0, 1, 0);
      up.lerp(this._n, 1 - Math.exp(-1.5 * dt));
    }
    up.normalize();
    if (!physical) {
      const f = this._f.set(Math.sin(sim.yaw), 0, Math.cos(sim.yaw));
      if (!sim.contact) f.y = clamp(sim.vel.y / Math.max(sim.speed, 1), -0.6, 0.6) * 0.5;
      f.addScaledVector(up, -f.dot(up)).normalize();
      this._m.makeBasis(this._x.crossVectors(up, f), up, f);
      this._q.setFromRotationMatrix(this._m);
    }
    // La orientación "base" (apoyada en el suelo) se suaviza aparte; el vuelco se aplica encima
    // en cada cuadro sin acumularse.
    if (this.first) { this.baseQ.copy(this._q); this.first = false; }
    else this.baseQ.slerp(this._q, 1 - Math.exp(-(physical ? 40 : 12) * dt));
    root.quaternion.copy(this.baseQ);
    if (sim.damage) {
      // suspensión rota / costado golpeado: la carrocería queda caída y con la trompa hundida
      const dm = sim.damage, sag = dm.susp * 0.06;
      this._leanE.set(-(dm.front - dm.rear) * 0.05 - sag * 0.4, 0, (dm.right - dm.left) * 0.07 + sag * 0.5);
      root.quaternion.multiply(this._lean.setFromEuler(this._leanE));
    }
    // --- Cambiando una rueda: el gato levanta esa esquina (la de la diagonal queda apoyada)
    const svc = sim.service || null;
    this.svc = svc;
    if (svc && svc[0] === 1 && this.wheels.length === 4) {
      const t = svc[1], w = this.wheels[(svc[2] | 0) ^ 1];
      const L = 0.09 * smooth01((t - 0.25) / 0.1) * (1 - smooth01((t - 0.75) / 0.1));
      if (L > 0) {
        const halfT = Math.abs(w.attach.x), halfL = Math.max(0.5, (this.wheels[0].attach.z - this.wheels[2].attach.z) / 2);
        this._leanE.set((-Math.sign(w.attach.z) * L) / (4 * halfL), 0, (Math.sign(w.attach.x) * L) / (4 * halfT));
        root.quaternion.multiply(this._lean.setFromEuler(this._leanE));
        root.position.y += L / 2;
      }
    }
    // --- Vuelco: rotar alrededor del eje longitudinal y levantar para que la parte más baja toque el suelo.
    const roll = sim.roll || 0;
    if (roll !== 0) {
      this._qr.setFromAxisAngle(this._zAxis, roll);
      root.quaternion.multiply(this._qr);
      const sn = Math.sin(roll), cs = Math.cos(roll);
      let low = Infinity;
      for (const x of [-this.M.halfW, this.M.halfW]) for (const y of [0, this.M.top]) low = Math.min(low, x * sn + y * cs);
      root.position.y += Math.max(0, -low);
    }
    if (this.crack) { // parabrisas rajado según el golpe de adelante
      const f = sim.damage ? clamp(((sim.damage.front || 0) - 0.12) * 1.5, 0, 0.9) : 0;
      this.crackMat.opacity = f;
      this.crack.visible = f > 0.01;
    }
    if (this.needles) { // agujas, con algo de inercia (sin contacto, la de temperatura cae)
      const ign = sim.ignition !== false;
      const vals = { speed: Math.abs(sim.speed || 0) * 3.6, rpm: (sim.rpm || 0) / 1000, temp: ign ? sim.temp ?? 85 : 40 };
      for (const k in this.needles) {
        const nd = this.needles[k], g = nd.g;
        nd.v += (clampN(vals[k], g.min, g.max + (g.max - g.min) * 0.03) - nd.v) * Math.min(1, dt * (k === 'temp' ? 2 : 8));
        nd.mesh.rotation.z = g.sweep / 2 - ((nd.v - g.min) / (g.max - g.min)) * g.sweep;
      }
    }
    if (this.steeringWheel) {
      const a = (sim.steer || 0) * (this.spec.steerWheel?.turns || 3.5) * Math.PI;
      this.steeringWheel.rotation.z = a;
      // las manos siguen al aro hasta ~70° y después se vuelven a agarrar
      const step = 1.2;
      this.handGroup.rotation.z = a - Math.round(a / step) * step;
    }
    if (this.lever) { // palanca: R · 1 · 2 (izquierda) — 3 · 4 (derecha), adelante/atrás
      // (automática: la palanca va derecho adelante/atrás según R · N · D · 3 · 2)
      const D = this.spec.drive;
      const gear = this.kit.autoLever ? (sim.gear === -1 ? -1 : sim.gear === 0 ? 0 : (sim.autoMax ?? 99) >= (D?.gears.length ?? 4) ? 'D' : sim.autoMax) : sim.gear ?? 1;
      // (rotation.z negativo inclina el pomo hacia la izquierda del auto, donde están 1ª y 2ª)
      const pos = (this.kit.leverPos || { '-1': [-0.24, 0.22], 0: [0, 0], 1: [-0.12, 0.22], 2: [-0.12, -0.22], 3: [0.12, 0.22], 4: [0.12, -0.22] })[gear] || [0, 0];
      const k = Math.min(1, dt * 14);
      // primero va al centro (punto muerto) y después a la marcha, como se pasa un cambio
      const sideOk = Math.abs(this.leverAng.z - pos[0]) < 0.02;
      const wantX = sideOk ? pos[1] : 0;
      if (Math.abs(this.leverAng.x) < 0.04) this.leverAng.z += (pos[0] - this.leverAng.z) * k;
      this.leverAng.x += (wantX - this.leverAng.x) * k;
      if (this.kit.columnLever) { // en la columna: se tira/empuja (plano) y se sube/baja (marcha)
        this.lever.rotation.set(0, this.leverAng.z * 1.6, -this.leverAng.x * 1.3);
      } else if (this.kit.dashLever) { // palanca del tablero: se empuja/tira a lo largo y se gira para cambiar de plano
        this.lever.position.z = this.kit.leverBase[2] + this.leverAng.x * 0.25;
        this.lever.rotation.set(0, 0, -this.leverAng.z * 2.5);
      } else this.lever.rotation.set(this.leverAng.x, 0, this.leverAng.z);
    }
    root.updateMatrixWorld(true);
    // brazos y manos: sólo desde afuera (desde la cabina tapan la vista, sobre todo girando a fondo)
    // vidrios: desde afuera oscuros; desde adentro casi transparentes, como en la camioneta
    if (this.glassMat && this.glassMat.userData.cab !== this.inCabin) {
      this.glassMat.userData.cab = this.inCabin;
      this.glassMat.opacity = this.inCabin ? 0.06 : 0.38;
      this.glassMat.color.setScalar(this.inCabin ? 1.6 : 1);
    }
    if (this.hands) { this.handGroup.visible = !this.inCabin; for (const { arm } of this.hands) arm.visible = !this.inCabin; }
    if (this.hands && !this.inCabin) for (const { h, arm } of this.hands) { // brazo: del hombro a la mano
      h.getWorldPosition(this._hw);
      this.body.worldToLocal(this._hw);
      arm.position.copy(arm.userData.shoulder);
      arm.scale.set(1, 1, Math.max(0.05, arm.position.distanceTo(this._hw) - 0.03));
      arm.lookAt(this._hw.applyMatrix4(this.body.matrixWorld));
      arm.updateMatrixWorld();
    }
    this.updateDriver(sim, terrain, dt);

    // --- Ruedas: buscan el suelo; los amortiguadores se estiran entre rueda y chasis.
    this.wheels.forEach((w, i) => {
      const p = this._w.copy(w.attach).applyMatrix4(root.matrixWorld);
      let flat = sim.flat ? sim.flat[i ^ 1] : 0; // (la física numera derecha/izquierda al revés)
      // cambio de rueda: la pinchada sale hacia afuera y entra el auxilio (sano)
      let out = 0;
      if (svc && svc[0] === 1 && ((svc[2] | 0) ^ 1) === i) {
        const t = svc[1];
        out = t < 0.5 ? 0.45 * smooth01((t - 0.35) / 0.13) : 0.45 * (1 - smooth01((t - 0.5) / 0.15));
        if (t >= 0.5) flat = 0;
      }
      w.spinner.position.x = Math.sign(w.attach.x) * out;
      const ground = terrain.heightAt(p.x, p.z) + roughAt(p.x, p.z, sim.roughAmp) + this.M.wheelR - flat * (this.spec.flatDrop ?? 0.07);
      const target = Math.abs(roll) > 0.3 ? this.M.wheelMin : clamp((ground - p.y) / Math.max(up.y, 0.5), this.M.wheelMin, this.M.wheelMax); // volcado: ruedas colgando
      w.offset += (target - w.offset) * Math.min(1, dt * 22);
      w.pivot.position.y = w.attach.y + w.offset;
      if (w.front) w.pivot.rotation.y = -sim.steer * (this.spec.steerMaxAngle || 0.45);
      // suspensión dañada: ruedas torcidas (comba)
      w.pivot.rotation.z = sim.damage ? Math.sign(w.attach.x) * sim.damage.susp * (w.front ? 0.32 : 0.18) : 0;
      if (!w.front && this.axle) w.pivot.rotation.z += sim.axlePhi || 0; // eje rígido: las dos se inclinan juntas
      // pinchada: la cubierta se aplasta abajo
      w.pivot.scale.y = 1 - 0.18 * flat;
      w.spinner.rotation.x = sim.wheelRot;
      const bot = this._a.set(w.attach.x * 0.8, w.pivot.position.y, w.attach.z);
      const dir = this._w.subVectors(w.top, bot);
      const len = dir.length();
      w.shock.position.copy(bot);
      w.shock.quaternion.setFromUnitVectors(_up0, dir.divideScalar(len));
      w.shock.scale.set(1, len, 1);
    });
    for (const [ax, i] of [[this.axle, 2], [this.axleF, 0]]) {
      if (!ax) continue;
      const a = this.wheels[i].pivot.position.y, b = this.wheels[i + 1].pivot.position.y;
      ax.position.y = (a + b) / 2 + (this.M.portal || 0);
      ax.rotation.set(0, 0, Math.PI / 2 + Math.atan2(a - b, this.spec.track * 2));
    }

    // --- Cabeceo al acelerar/frenar y rolido al doblar (más marcados: suspensión blanda).
    const pitchT = clamp(-(sim.longAccel || 0) * 0.006, -0.09, 0.09);
    const rollT = clamp(sim.yawRate * sim.forwardSpeed * 0.007, -0.12, 0.12);
    this.pitch += (pitchT - this.pitch) * Math.min(1, dt * 5);
    this.roll += (rollT - this.roll) * Math.min(1, dt * 5);
    // rake: algunos autos van de fábrica con la trompa más alta (el 504: resortes largos adelante)
    this.body.rotation.set(this.pitch - (this.M.rake?.[0] ?? 0), 0, this.roll);
    this.body.position.y = -this.susp * 0.35 + (this.M.rake?.[1] ?? 0); // la carrocería se hunde un poco más que las ruedas

    if (this.blob.visible) {
      const g = terrain.heightAt(sim.pos.x, sim.pos.z);
      this.blob.position.set(sim.pos.x, g + 0.08, sim.pos.z);
      this.blob.rotation.y = sim.yaw;
      const s = clamp(1 - (sim.pos.y - g) * 0.08, 0.4, 1);
      this.blob.scale.set(s, 1, s);
      this.blob.material.opacity = s;
    }
    if (this.label) this.label.position.set(sim.pos.x, sim.pos.y + 4.2, sim.pos.z);
  }

  /**
   * Piloto: cuando el auto queda volcado se baja (aparece agachado y se incorpora), camina hasta
   * el techo y lo empuja con las manos apoyadas, siguiéndolo mientras el auto se endereza.
   */
  updateDriver(sim, terrain, dt) {
    if (this.updateService(sim, terrain, dt)) return;
    if (this.oldWheel) this.oldWheel.visible = false;
    if (this.can) this.can.visible = false;
    const st = sim.overState;
    const exiting = st === 'over' && sim.overTimer < 0.9;
    if (!exiting && st !== 'push') { if (this.driver) { this.driver.visible = false; this.driver.userData.wasVisible = false; } return; }
    if (!this.driver) { this.driver = makeDriver(this.suitColor); this.object.add(this.driver); }
    const d = this.driver, U = d.userData;
    d.visible = true;
    // lado desde el que empuja: hacia donde apunta el techo (aplanado)
    const roofP = this._a.set(0, this.M.roof, 0).applyMatrix4(this.root.matrixWorld);
    const dir = this._w.set(roofP.x - sim.pos.x, 0, roofP.z - sim.pos.z);
    if (dir.lengthSq() < 0.25) dir.set(-Math.cos(sim.yaw), 0, Math.sin(sim.yaw)); // patas arriba: de costado
    dir.normalize();
    // borde del auto que más sobresale hacia ese lado: ahí apoya las manos, parado justo afuera
    let best = -Infinity;
    const P = this._dp ||= new THREE.Vector3();
    for (const cx of [-this.M.halfW + 0.05, this.M.halfW - 0.05]) for (const cy of [0.3, this.M.pushY]) {
      const c = this._dc.set(cx, cy, 0).applyMatrix4(this.root.matrixWorld);
      const proj = (c.x - sim.pos.x) * dir.x + (c.z - sim.pos.z) * dir.z;
      if (proj > best) { best = proj; P.copy(c); }
    }
    const pushX = sim.pos.x + dir.x * (best + 0.5), pushZ = sim.pos.z + dir.z * (best + 0.5);
    let x, z, walk = 0, crouch = 0, lean = 0;
    if (exiting) {
      // se baja: agachado al lado del auto, se va incorporando
      const t = 1 - sim.overTimer / 0.9;
      x = pushX + dir.x * 1.6; z = pushZ + dir.z * 1.6;
      crouch = 1 - t;
    } else {
      const t = 1 - Math.max(0, sim.overTimer) / 3; // 0 -> 1 durante el empuje
      if (t < 0.3) { // camina hasta el techo
        const k = t / 0.3;
        x = pushX + dir.x * 1.6 * (1 - k); z = pushZ + dir.z * 1.6 * (1 - k);
        walk = 1;
      } else { x = pushX; z = pushZ; lean = 0.35; walk = 0.25; } // empuja y acompaña al auto
    }
    // suavizar: cuando el auto gira cambia el borde más saliente y no tiene que "saltar"
    if (U.px === undefined || !U.wasVisible) { U.px = x; U.pz = z; }
    const kpos = Math.min(1, dt * 5);
    U.px += (x - U.px) * kpos; U.pz += (z - U.pz) * kpos;
    x = U.px; z = U.pz;
    U.wasVisible = true;
    const gy = terrain.heightAt(x, z);
    d.position.set(x, gy - crouch * 0.45, z);
    d.rotation.y = Math.atan2(-dir.x, -dir.z); // mirando al auto
    const ph = performance.now() / 160;
    U.legs.forEach((l, k) => { l.rotation.x = (k ? 1 : -1) * Math.sin(ph) * 0.55 * walk - crouch * 1.2; });
    U.body.rotation.x = lean + crouch * 0.5;
    // brazos: apuntan al punto de empuje (o cuelgan mientras camina/se baja)
    const shoulderY = gy + 0.92 + 0.58;
    const reach = Math.hypot(P.x - x, P.z - z);
    const aim = Math.atan2(P.y - shoulderY, Math.max(0.3, reach));
    const target = walk === 1 || crouch > 0 ? 1.2 : -aim - lean; // -x levanta los brazos
    U.arms.rotation.x += (target - U.arms.rotation.x) * Math.min(1, dt * 10);
  }

  /**
   * El piloto afuera del auto: cambiando una rueda (se baja, va a la rueda, se agacha, el gato
   * levanta, sale la pinchada y entra el auxilio, baja y vuelve) o echándole agua al motor con el
   * bidón (va adelante del auto, echa el agua y vuelve). Devuelve si está afuera.
   */
  updateService(sim, terrain, dt) {
    const svc = this.svc;
    if (!svc) return false;
    const kind = svc[0], t = svc[1];
    const tire = kind === 1;
    const P = tire ? [0.1, 0.25, 0.85, 0.97] : [0.08, 0.25, 0.85, 0.97]; // se baja · llega · termina · se sube
    if (t >= P[3]) { if (this.driver) this.driver.visible = false; this.svcHide(); return true; }
    if (!this.driver) { this.driver = makeDriver(this.suitColor); this.object.add(this.driver); }
    const d = this.driver, U = d.userData;
    d.visible = true;
    // lugares, en coordenadas del auto (x + a la izquierda, z + adelante)
    const side = Math.sign(this.spec.eye?.[0] || 0.36) || 1;
    const door = [side * (this.M.halfW + 0.45), -0.2];
    let spot, face;
    if (tire) {
      const w = this.wheels[(svc[2] | 0) ^ 1];
      spot = [Math.sign(w.attach.x) * (Math.abs(w.attach.x) + 0.75), w.attach.z];
      face = [-Math.sign(w.attach.x), 0];
    } else {
      spot = [side * 0.25, this.M.blob[1] / 2 + 0.45];
      face = [0, -1];
    }
    // camino: si el lugar queda del otro lado o adelante, rodea el auto por la trompa o por la cola
    const path = [door];
    const endZ = this.M.blob[1] / 2 + 0.5, cornerX = this.M.halfW + 0.45;
    if (Math.sign(spot[0]) !== side || !tire) {
      const zz = (tire ? Math.sign(spot[1]) : 1) * endZ;
      path.push([side * cornerX, zz]);
      if (tire) path.push([-side * cornerX, zz]);
    }
    path.push(spot);
    let lx, lz, walk = 0, crouch = 0, lean = 0, arms = 1.2, fx = face[0], fz = face[1];
    if (t < P[0]) { [lx, lz] = door; crouch = 1 - t / P[0]; fx = side; fz = 0; }
    else if (t < P[1] || t >= P[2]) {
      const going = t < P[1];
      const k = going ? (t - P[0]) / (P[1] - P[0]) : 1 - (t - P[2]) / (P[3] - P[2]);
      // recorrer la polilínea según la fracción del largo total
      let total = 0; const seg = [];
      for (let q = 1; q < path.length; q++) { const L = Math.hypot(path[q][0] - path[q - 1][0], path[q][1] - path[q - 1][1]); seg.push(L); total += L; }
      let dist = k * total, q = 0;
      while (q < seg.length - 1 && dist > seg[q]) { dist -= seg[q]; q++; }
      const a = path[q], b = path[q + 1], u = seg[q] ? Math.min(1, dist / seg[q]) : 1;
      lx = a[0] + (b[0] - a[0]) * u; lz = a[1] + (b[1] - a[1]) * u;
      walk = 1;
      const dx = (b[0] - a[0]) * (going ? 1 : -1), dz = (b[1] - a[1]) * (going ? 1 : -1), L = Math.hypot(dx, dz) || 1;
      fx = dx / L; fz = dz / L;
    } else {
      [lx, lz] = spot;
      const ph = performance.now() / 180;
      if (tire) { crouch = 0.75; lean = 0.35; arms = 0.75 + Math.sin(ph) * 0.12; } // agachado trabajando con la llave
      else { lean = 0.2; arms = -0.15; } // parado, con el bidón levantado
    }
    // a coordenadas del mundo (girando con el auto; el gato no lo inclina)
    const c = Math.cos(sim.yaw), s = Math.sin(sim.yaw);
    const x = sim.pos.x + lx * c + lz * s, z = sim.pos.z - lx * s + lz * c;
    const wfx = fx * c + fz * s, wfz = -fx * s + fz * c;
    const gy = terrain.heightAt(x, z);
    d.position.set(x, gy - crouch * 0.45, z);
    d.rotation.y = Math.atan2(wfx, wfz);
    const ph = performance.now() / 160;
    U.legs.forEach((l, k) => { l.rotation.x = (k ? 1 : -1) * Math.sin(ph) * 0.55 * walk - crouch * 1.2; });
    U.body.rotation.x = lean + crouch * 0.5;
    U.arms.rotation.x += (arms - U.arms.rotation.x) * Math.min(1, dt * 8);
    // la rueda pinchada, acostada en el piso al lado del auto (después va al baúl)
    if (tire && t >= 0.5) {
      if (!this.oldWheel) {
        this.oldWheel = new THREE.Mesh(this.wheelGeoRef, this.wheelMat);
        this.oldWheel.castShadow = true;
        this.object.add(this.oldWheel);
      }
      const w = this.wheels[(svc[2] | 0) ^ 1];
      const ox = Math.sign(w.attach.x) * (Math.abs(w.attach.x) + 0.95), oz = w.attach.z - 0.7;
      const wx = sim.pos.x + ox * c + oz * s, wz = sim.pos.z - ox * s + oz * c;
      this.oldWheel.visible = true;
      this.oldWheel.position.set(wx, terrain.heightAt(wx, wz) + 0.1, wz);
      this.oldWheel.rotation.set(0, sim.yaw, Math.PI / 2); // el eje para arriba: acostada
    } else if (this.oldWheel) this.oldWheel.visible = false;
    // el bidón: en las manos, inclinado mientras echa el agua
    if (!tire) {
      if (!this.can) {
        const g = new THREE.BoxGeometry(0.17, 0.3, 0.26);
        this.can = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0xc0392b }));
        this.can.castShadow = true;
        this.can.position.set(0, 0, 0.66);
      }
      if (this.can.parent !== U.arms) U.arms.add(this.can);
      this.can.visible = true;
      const pouring = t >= P[1] && t < P[2];
      this.can.rotation.x += ((pouring ? 1.1 : 0) - this.can.rotation.x) * Math.min(1, dt * 4);
    } else if (this.can) this.can.visible = false;
    return true;
  }

  svcHide() {
    if (this.oldWheel) this.oldWheel.visible = false;
    if (this.can) this.can.visible = false;
  }

  /** Echando agua (para el vapor): dónde cae el agua, o null. */
  pourPoint(out) {
    const svc = this.svc;
    if (!svc || svc[0] !== 2 || svc[1] < 0.25 || svc[1] >= 0.85) return null;
    return out.set(0, (this.spec.hood?.[1] ?? 1) - 0.05, this.M.blob[1] / 2 - 0.4).applyMatrix4(this.root.matrixWorld);
  }

  /** Posición mundial de las ruedas delanteras (humo de los frenos recalentados). */
  frontWheelPositions(out) {
    for (let i = 0; i < 2; i++) {
      const w = this.wheels[i];
      out[i].set(w.attach.x, 0.3, w.attach.z).applyMatrix4(this.root.matrixWorld);
    }
    return out;
  }

  /** Posición mundial de las ruedas traseras (para el polvo). */
  rearWheelPositions(out) {
    for (let i = 0; i < 2; i++) {
      const w = this.wheels[2 + i];
      out[i].set(w.attach.x, 0.15, w.attach.z).applyMatrix4(this.root.matrixWorld);
    }
    return out;
  }

  dispose() {
    this.object.traverse((o) => {
      const shared = [wheelGeo, sharedLights, shockGeo, ...Object.values(kitShared).flatMap((sh) => [sh.wheel, sh.glass, sh.sw, sh.gaugeGeo, sh.needleGeo, sh.tellGeo, sh.lever, sh.hand, sh.arm, sh.mirrorBox, sh.mirrorGlass, sh.wiperGeo, ...Object.values(sh.lights || {})])];
      if (o.isMesh && !shared.includes(o.geometry) && o !== this.blob) o.geometry.dispose();
      if (o.isMesh && this.lamps && Object.values(this.lamps).includes(o)) o.material.dispose();
      if (o.isSprite && !o.userData.sharedMap) o.material.map.dispose();
    });
    this.numTex.dispose();
    this.mat.dispose();
    for (const g of Object.values(this.glow)) g.m.dispose();
    if (this.aux) { this.aux.lensMat.dispose(); this.aux.glowMat.dispose(); this.aux.group.traverse((o) => o.geometry?.dispose()); }
    for (const m of this.dashMats || []) m.dispose();
    this.needleMat?.dispose();
    for (const m of Object.values(this.tells || {})) m.material.dispose();
    for (const m of this.mirrors || []) m.glass.material.dispose();
    this.glassMat?.dispose();
    if (this.glassFx) { this.glassFx.tex.dispose(); this.glassFx.m.material.dispose(); this.glassFx.m.geometry.dispose(); }
  }
}
