import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from './noise.js';
import { part, B } from './geom.js';
import { roughAt } from './carSim.js';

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

export class CarView {
  constructor(color = 0xe8622c, accent = 0xf2efe8, number = 7) {
    this.suitColor = color;
    this.object = new THREE.Group(); // contenedor: auto + sombra + nombre
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.object.add(this.root);
    this.root.add(this.body);

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.15 });
    this.mat = mat;
    const bodyMesh = new THREE.Mesh(bodyGeometry(color, accent), mat);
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
    sharedLights ??= lightsGeometry();
    this.body.add(new THREE.Mesh(sharedLights, lightMat));

    // Número en las puertas.
    this.numTex = numberTexture(number);
    const decal = new THREE.MeshLambertMaterial({ map: this.numTex, transparent: true, alphaTest: 0.5 });
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.55), decal);
      d.position.set(s * (W / 2 + 0.06), 1.42, 0.25);
      d.rotation.y = (s * Math.PI) / 2;
      this.body.add(d);
    }

    // Ruedas y amortiguadores.
    shockGeo ??= (() => { const g = new THREE.CylinderGeometry(0.07, 0.07, 1, 6); g.translate(0, 0.5, 0); return g; })();
    shockMat ??= new THREE.MeshLambertMaterial({ color: 0xd9a21b });
    this.wheels = [];
    const wg = getWheelGeo();
    for (const [x, z, front] of [[WX, WZ, true], [-WX, WZ, true], [WX, -WZ, false], [-WX, -WZ, false]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, WHEEL_R, z);
      const spinner = new THREE.Mesh(wg, mat);
      spinner.castShadow = true;
      pivot.add(spinner);
      this.root.add(pivot);
      const shock = new THREE.Mesh(shockGeo, shockMat);
      this.root.add(shock);
      this.wheels.push({
        pivot, spinner, front, shock, offset: 0,
        attach: V(x, WHEEL_R, z),
        top: V(Math.sign(x) * 0.62, 1.78, z - Math.sign(z) * 0.25),
      });
    }

    const blobGeo = new THREE.PlaneGeometry(3.4, 5.9);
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
    for (let i = 0; i < P.length; i += 3) {
      let x = Bp[i], y = Bp[i + 1], z = Bp[i + 2];
      // "ruido" según la posición: vértices repetidos se mueven igual (no se abren grietas)
      const h = Math.abs(Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453) % 1;
      const h2 = Math.abs(Math.sin(x * 4.1 + y * 9.7 + z * 3.3) * 9631.17) % 1;
      let hit = 0; // cuánto le pegaron a este vértice (para la pintura)
      if (d.front > 0 && z > 0.9) { const t = Math.min(1, (z - 0.9) / 1.7); z -= d.front * 0.75 * t * (0.5 + 0.9 * h); y -= d.front * 0.3 * t * h2; x *= 1 + d.front * 0.12 * t * (h - 0.5); hit = Math.max(hit, d.front * t); }
      if (d.rear > 0 && z < -0.9) { const t = Math.min(1, (-0.9 - z) / 1.5); z += d.rear * 0.65 * t * (0.5 + 0.9 * h); y -= d.rear * 0.22 * t * h2; hit = Math.max(hit, d.rear * t); }
      if (d.left > 0 && x > 0.35) { const t = Math.min(1, (x - 0.35) / 0.7); x -= d.left * 0.55 * t * (0.4 + 1.0 * h); y -= d.left * 0.12 * t * h2; hit = Math.max(hit, d.left * t); }
      if (d.right > 0 && x < -0.35) { const t = Math.min(1, (-0.35 - x) / 0.7); x += d.right * 0.55 * t * (0.4 + 1.0 * h); y -= d.right * 0.12 * t * h2; hit = Math.max(hit, d.right * t); }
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
    // --- Vuelco: rotar alrededor del eje longitudinal y levantar para que la parte más baja toque el suelo.
    const roll = sim.roll || 0;
    if (roll !== 0) {
      this._qr.setFromAxisAngle(this._zAxis, roll);
      root.quaternion.multiply(this._qr);
      const sn = Math.sin(roll), cs = Math.cos(roll);
      let low = Infinity;
      for (const x of [-1.3, 1.3]) for (const y of [0, 2.6]) low = Math.min(low, x * sn + y * cs);
      root.position.y += Math.max(0, -low);
    }
    root.updateMatrixWorld(true);
    this.updateDriver(sim, terrain, dt);

    // --- Ruedas: buscan el suelo; los amortiguadores se estiran entre rueda y chasis.
    for (const w of this.wheels) {
      const p = this._w.copy(w.attach).applyMatrix4(root.matrixWorld);
      const ground = terrain.heightAt(p.x, p.z) + roughAt(p.x, p.z, sim.roughAmp) + WHEEL_R;
      const target = Math.abs(roll) > 0.3 ? -0.6 : clamp((ground - p.y) / Math.max(up.y, 0.5), -0.6, 0.3); // volcado: ruedas colgando
      w.offset += (target - w.offset) * Math.min(1, dt * 22);
      w.pivot.position.y = w.attach.y + w.offset;
      if (w.front) w.pivot.rotation.y = -sim.steer * 0.45;
      // suspensión dañada: ruedas torcidas (comba)
      w.pivot.rotation.z = sim.damage ? Math.sign(w.attach.x) * sim.damage.susp * (w.front ? 0.32 : 0.18) : 0;
      w.spinner.rotation.x = sim.wheelRot;
      const bot = this._a.set(w.attach.x * 0.8, w.pivot.position.y, w.attach.z);
      const dir = this._w.subVectors(w.top, bot);
      const len = dir.length();
      w.shock.position.copy(bot);
      w.shock.quaternion.setFromUnitVectors(_up0, dir.divideScalar(len));
      w.shock.scale.set(1, len, 1);
    }

    // --- Cabeceo al acelerar/frenar y rolido al doblar (más marcados: suspensión blanda).
    const pitchT = clamp(-(sim.longAccel || 0) * 0.006, -0.09, 0.09);
    const rollT = clamp(sim.yawRate * sim.forwardSpeed * 0.007, -0.12, 0.12);
    this.pitch += (pitchT - this.pitch) * Math.min(1, dt * 5);
    this.roll += (rollT - this.roll) * Math.min(1, dt * 5);
    this.body.rotation.set(this.pitch, 0, this.roll);
    this.body.position.y = -this.susp * 0.35; // la carrocería se hunde un poco más que las ruedas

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
    const st = sim.overState;
    const exiting = st === 'over' && sim.overTimer < 0.9;
    if (!exiting && st !== 'push') { if (this.driver) { this.driver.visible = false; this.driver.userData.wasVisible = false; } return; }
    if (!this.driver) { this.driver = makeDriver(this.suitColor); this.object.add(this.driver); }
    const d = this.driver, U = d.userData;
    d.visible = true;
    // lado desde el que empuja: hacia donde apunta el techo (aplanado)
    const roofP = this._a.set(0, 2.35, 0).applyMatrix4(this.root.matrixWorld);
    const dir = this._w.set(roofP.x - sim.pos.x, 0, roofP.z - sim.pos.z);
    if (dir.lengthSq() < 0.25) dir.set(-Math.cos(sim.yaw), 0, Math.sin(sim.yaw)); // patas arriba: de costado
    dir.normalize();
    // borde del auto que más sobresale hacia ese lado: ahí apoya las manos, parado justo afuera
    let best = -Infinity;
    const P = this._dp ||= new THREE.Vector3();
    for (const cx of [-1.25, 1.25]) for (const cy of [0.3, 2.45]) {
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
      if (o.isMesh && ![wheelGeo, sharedLights, shockGeo].includes(o.geometry) && o !== this.blob) o.geometry.dispose();
      if (o.isSprite) o.material.map.dispose();
    });
    this.numTex.dispose();
    this.mat.dispose();
  }
}
