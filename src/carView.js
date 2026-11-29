import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from './noise.js';
import { part, B } from './geom.js';

// Modelo low-poly de una camioneta de desierto (diseño propio) + animación visual.
// Toda la carrocería es UNA malla con colores por vértice (1 draw call) y 4 ruedas.

const WHEEL_R = 0.55;

let wheelGeo = null;
function getWheelGeo() {
  if (wheelGeo) return wheelGeo;
  const parts = [];
  const tire = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.45, 12);
  tire.rotateZ(Math.PI / 2);
  part(parts, tire, 0x1b1b1b, 0, 0, 0);
  const hub = new THREE.CylinderGeometry(0.25, 0.25, 0.47, 6);
  hub.rotateZ(Math.PI / 2);
  part(parts, hub, 0x9aa0a6, 0, 0, 0);
  return (wheelGeo = mergeGeometries(parts));
}

function bodyGeometry(paint, accent) {
  const p = [];
  const white = accent, dark = 0x26262a, glass = 0x22303a, metal = 0x9aa0a6;
  part(p, B(1.9, 0.45, 4.9), dark, 0, 0.95, 0); // chasis
  part(p, B(2.25, 0.55, 2.6), paint, 0, 1.35, -0.15); // carrocería
  part(p, B(2.1, 0.4, 1.7), paint, 0, 1.28, 1.95, 0.08); // capó
  part(p, B(2.15, 0.12, 0.5), white, 0, 1.18, 2.75); // paragolpes
  part(p, B(1.85, 0.75, 1.5), glass, 0, 1.98, 0.05); // cabina
  part(p, B(1.9, 0.1, 1.6), white, 0, 2.4, 0.05); // techo
  part(p, B(2.28, 0.18, 2.62), white, 0, 1.5, -0.15); // franja
  part(p, B(2.0, 0.35, 1.9), paint, 0, 1.25, -2.1); // caja
  for (const x of [-0.85, 0.85]) part(p, B(0.1, 0.1, 2.0), metal, x, 1.95, -1.55, -0.35); // jaula
  const spare = new THREE.CylinderGeometry(0.5, 0.5, 0.35, 10);
  part(p, spare, 0x1b1b1b, 0, 1.55, -2.1);
  part(p, B(1.7, 0.16, 0.16), dark, 0, 2.52, 0.7); // barra de luces
  part(p, B(1.5, 0.1, 0.06), 0xfff2b0, 0, 2.52, 0.79);
  for (const [x, z] of [[-1.15, 1.75], [1.15, 1.75], [-1.15, -1.75], [1.15, -1.75]]) part(p, B(0.55, 0.12, 1.4), dark, x, 1.32, z);
  return mergeGeometries(p);
}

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

export class CarView {
  constructor(color = 0xe8622c, accent = 0xf2efe8) {
    this.object = new THREE.Group(); // contenedor: auto + sombra + nombre
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.object.add(this.root);
    this.root.add(this.body);

    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const bodyMesh = new THREE.Mesh(bodyGeometry(color, accent), mat);
    bodyMesh.castShadow = true;
    this.body.add(bodyMesh);

    this.wheels = [];
    const wg = getWheelGeo();
    for (const [x, z, front] of [[1.15, 1.75, true], [-1.15, 1.75, true], [1.15, -1.75, false], [-1.15, -1.75, false]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, WHEEL_R, z);
      const spinner = new THREE.Mesh(wg, mat);
      spinner.castShadow = true;
      pivot.add(spinner);
      this.root.add(pivot);
      this.wheels.push({ pivot, spinner, front, attach: new THREE.Vector3(x, WHEEL_R, z), offset: 0 });
    }

    const blobGeo = new THREE.PlaneGeometry(3.4, 5.8);
    blobGeo.rotateX(-Math.PI / 2);
    this.blob = new THREE.Mesh(blobGeo, new THREE.MeshBasicMaterial({ map: getBlobTex(), transparent: true, depthWrite: false }));
    this.blob.renderOrder = 1;
    this.blob.visible = false;
    this.object.add(this.blob);

    this.label = null;
    this.bodyOff = 0;
    this.bodyVel = 0;
    this.pitch = 0;
    this._q = new THREE.Quaternion();
    this._m = new THREE.Matrix4();
    this._up = new THREE.Vector3(0, 1, 0);
    this._n = new THREE.Vector3();
    this._f = new THREE.Vector3();
    this._x = new THREE.Vector3();
    this._w = new THREE.Vector3();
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

  update(sim, terrain, dt) {
    const root = this.root;
    root.position.copy(sim.pos);

    // Orientación: alinear con el suelo o, en el aire, volver lento a horizontal
    // inclinando la trompa según la velocidad vertical.
    const up = this._up;
    if (sim.contact) {
      terrain.normalAt(sim.pos.x, sim.pos.z, this._n, 1.8);
      up.lerp(this._n, 1 - Math.exp(-12 * dt));
    } else {
      this._n.set(0, 1, 0);
      up.lerp(this._n, 1 - Math.exp(-1.5 * dt));
    }
    up.normalize();
    const f = this._f.set(Math.sin(sim.yaw), 0, Math.cos(sim.yaw));
    if (!sim.contact) {
      const hs = Math.max(sim.speed, 1);
      f.y = clamp(sim.vel.y / hs, -0.6, 0.6) * 0.5;
    }
    f.addScaledVector(up, -f.dot(up)).normalize();
    const x = this._x.crossVectors(up, f);
    this._m.makeBasis(x, up, f);
    this._q.setFromRotationMatrix(this._m);
    if (this.first) { root.quaternion.copy(this._q); this.first = false; }
    else root.quaternion.slerp(this._q, 1 - Math.exp(-14 * dt));
    root.updateMatrixWorld(true);

    // Suspensión visual de cada rueda.
    for (const w of this.wheels) {
      const p = this._w.copy(w.attach).applyMatrix4(root.matrixWorld);
      const ground = terrain.heightAt(p.x, p.z) + WHEEL_R;
      const target = clamp((ground - p.y) / Math.max(up.y, 0.5), -0.45, 0.3);
      w.offset += (target - w.offset) * Math.min(1, dt * 25);
      w.pivot.position.y = w.attach.y + w.offset;
      if (w.front) w.pivot.rotation.y = -sim.steer * 0.45;
      w.spinner.rotation.x = sim.wheelRot;
    }

    // Peso: la carrocería se hunde al aterrizar y cabecea al acelerar / frenar.
    if (sim.landImpact > 0) {
      this.bodyVel -= Math.min(sim.landImpact, 20) * 0.22;
      sim.landImpact = 0;
    }
    this.bodyVel += (-this.bodyOff * 90 - this.bodyVel * 11) * dt;
    this.bodyOff = clamp(this.bodyOff + this.bodyVel * dt, -0.35, 0.25);
    this.body.position.y = this.bodyOff;
    const pitchTarget = clamp(-(sim.longAccel || 0) * 0.0045, -0.07, 0.07);
    this.pitch += (pitchTarget - this.pitch) * Math.min(1, dt * 6);
    this.body.rotation.x = this.pitch;
    this.body.rotation.z = clamp(sim.yawRate * sim.forwardSpeed * 0.005, -0.09, 0.09);

    if (this.blob.visible) {
      const g = terrain.heightAt(sim.pos.x, sim.pos.z);
      const hgt = sim.pos.y - g;
      this.blob.position.set(sim.pos.x, g + 0.08, sim.pos.z);
      this.blob.rotation.y = sim.yaw;
      const s = clamp(1 - hgt * 0.08, 0.4, 1);
      this.blob.scale.set(s, 1, s);
      this.blob.material.opacity = s;
    }
    if (this.label) this.label.position.set(sim.pos.x, sim.pos.y + 3.6, sim.pos.z);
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
      if (o.isMesh && o.geometry !== wheelGeo && o !== this.blob) o.geometry.dispose();
      if (o.isSprite) o.material.map.dispose();
    });
  }
}
