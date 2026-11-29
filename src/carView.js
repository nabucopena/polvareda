import * as THREE from 'three';
import { clamp } from './noise.js';

// Modelo low-poly de una camioneta de desierto (diseño propio) + animación visual.

const WHEEL_R = 0.55;

function box(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

export class CarView {
  constructor(color = 0xe8622c) {
    const std = (c, extra = {}) => new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.7, ...extra });
    const paint = std(color, { roughness: 0.45 });
    const white = std(0xf2efe8, { roughness: 0.5 });
    const dark = std(0x26262a);
    const glass = std(0x22303a, { roughness: 0.2, metalness: 0.3 });
    const metal = std(0x9aa0a6, { metalness: 0.6, roughness: 0.4 });
    const tire = std(0x1b1b1b, { roughness: 0.95 });
    const light = new THREE.MeshStandardMaterial({ color: 0xfff4c2, emissive: 0xffe28a, emissiveIntensity: 0.8 });

    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    const b = this.body;

    b.add(box(1.9, 0.45, 4.9, dark, 0, 0.95, 0)); // chasis
    b.add(box(2.25, 0.55, 2.6, paint, 0, 1.35, -0.15)); // carrocería central
    const hood = box(2.1, 0.4, 1.7, paint, 0, 1.28, 1.95);
    hood.rotation.x = 0.08;
    b.add(hood);
    b.add(box(2.15, 0.12, 0.5, white, 0, 1.18, 2.75)); // paragolpes
    b.add(box(1.85, 0.75, 1.5, glass, 0, 1.98, 0.05)); // cabina
    b.add(box(1.9, 0.1, 1.6, white, 0, 2.4, 0.05)); // techo
    b.add(box(2.28, 0.18, 2.62, white, 0, 1.5, -0.15)); // franja blanca
    b.add(box(2.0, 0.35, 1.9, paint, 0, 1.25, -2.1)); // caja trasera
    // Jaula antivuelco trasera.
    for (const x of [-0.85, 0.85]) {
      const bar = box(0.1, 0.1, 2.0, metal, x, 1.95, -1.55);
      bar.rotation.x = -0.35;
      b.add(bar);
    }
    // Rueda de auxilio en la caja.
    const spare = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.35, 12), tire);
    spare.position.set(0, 1.55, -2.1);
    spare.castShadow = true;
    b.add(spare);
    // Barra de luces en el techo.
    b.add(box(1.7, 0.16, 0.16, dark, 0, 2.52, 0.7));
    for (let i = -3; i <= 3; i += 2) b.add(box(0.28, 0.12, 0.05, light, i * 0.22, 2.52, 0.79));
    // Guardabarros.
    for (const [x, z] of [[-1.15, 1.75], [1.15, 1.75], [-1.15, -1.75], [1.15, -1.75]]) {
      b.add(box(0.55, 0.12, 1.4, dark, x, 1.32, z));
    }

    // Ruedas: pivote (giro de dirección) > spinner (rotación) > malla.
    this.wheels = [];
    const tireGeo = new THREE.CylinderGeometry(WHEEL_R, WHEEL_R, 0.45, 14);
    tireGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.47, 6);
    hubGeo.rotateZ(Math.PI / 2);
    for (const [x, z, front] of [[1.15, 1.75, true], [-1.15, 1.75, true], [1.15, -1.75, false], [-1.15, -1.75, false]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, WHEEL_R, z);
      const spinner = new THREE.Group();
      const t = new THREE.Mesh(tireGeo, tire);
      t.castShadow = true;
      spinner.add(t, new THREE.Mesh(hubGeo, metal));
      pivot.add(spinner);
      this.root.add(pivot);
      this.wheels.push({ pivot, spinner, front, attach: new THREE.Vector3(x, WHEEL_R, z), offset: 0 });
    }

    this.bodyOff = 0;
    this.bodyVel = 0;
    this._q = new THREE.Quaternion();
    this._m = new THREE.Matrix4();
    this._up = new THREE.Vector3(0, 1, 0);
    this._n = new THREE.Vector3();
    this._f = new THREE.Vector3();
    this._x = new THREE.Vector3();
    this._w = new THREE.Vector3();
    this.first = true;
  }

  update(sim, terrain, dt) {
    const root = this.root;
    root.position.copy(sim.pos);

    // Orientación: alinear con el suelo (muestreo amplio) o, en el aire, volver lento a horizontal
    // inclinando la trompa según la velocidad vertical.
    const up = this._up;
    if (sim.contact) {
      terrain.normalAt(sim.pos.x, sim.pos.z, this._n, 1.8);
      up.lerp(this._n, 1 - Math.exp(-14 * dt));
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
    else root.quaternion.slerp(this._q, 1 - Math.exp(-18 * dt));
    root.updateMatrixWorld(true);

    // Suspensión visual de cada rueda.
    for (const w of this.wheels) {
      const p = this._w.copy(w.attach).applyMatrix4(root.matrixWorld);
      const ground = terrain.heightAt(p.x, p.z) + 0.55;
      const target = clamp((ground - p.y) / Math.max(up.y, 0.5), -0.45, 0.3);
      w.offset += (target - w.offset) * Math.min(1, dt * 25);
      w.pivot.position.y = w.attach.y + w.offset;
      if (w.front) w.pivot.rotation.y = -sim.steer * 0.45;
      w.spinner.rotation.x = sim.wheelRot;
    }

    // Rebote de la carrocería al aterrizar.
    if (sim.landImpact > 0) {
      this.bodyVel -= Math.min(sim.landImpact, 20) * 0.25;
      sim.landImpact = 0;
    }
    this.bodyVel += (-this.bodyOff * 120 - this.bodyVel * 12) * dt;
    this.bodyOff += this.bodyVel * dt;
    this.bodyOff = clamp(this.bodyOff, -0.35, 0.25);
    this.body.position.y = this.bodyOff;
    // Leve rolido al doblar.
    this.body.rotation.z = clamp(sim.yawRate * sim.forwardSpeed * 0.004, -0.08, 0.08);
  }

  /** Posición mundial de las ruedas traseras (para el polvo). */
  rearWheelPositions(out) {
    for (let i = 0; i < 2; i++) {
      const w = this.wheels[2 + i];
      out[i].set(w.attach.x, 0.15, w.attach.z).applyMatrix4(this.root.matrixWorld);
    }
    return out;
  }
}
