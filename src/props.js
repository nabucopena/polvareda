import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD_HALF } from './track.js';
import { mulberry32 } from './noise.js';

// Decorado: cactus, rocas, estacas de señalización, arcos de control y de largada.

function cactusGeometry() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.32, 0.4, 5, 7);
  trunk.translate(0, 2.5, 0);
  parts.push(trunk);
  for (const [side, h, len] of [[1, 2.2, 1.6], [-1, 3.0, 1.2]]) {
    const arm = new THREE.CylinderGeometry(0.2, 0.22, 0.9, 6);
    arm.rotateZ(Math.PI / 2);
    arm.translate(side * 0.65, h, 0);
    parts.push(arm);
    const up = new THREE.CylinderGeometry(0.2, 0.22, len, 6);
    up.translate(side * 1.05, h + len / 2 - 0.1, 0);
    parts.push(up);
  }
  return mergeGeometries(parts);
}

function finishTexture() {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 128;
  const g = c.getContext('2d');
  const s = 32;
  for (let y = 0; y < 128; y += s) for (let x = 0; x < 1024; x += s) {
    g.fillStyle = ((x + y) / s) % 2 ? '#111' : '#fff';
    g.fillRect(x, y, s, s);
  }
  g.fillStyle = '#e8622c';
  g.fillRect(200, 16, 624, 96);
  g.fillStyle = '#fff';
  g.font = 'bold 72px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('POLVAREDA', 512, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildProps(scene, terrain, track, checkpoints) {
  const rand = mulberry32(99);
  const dummy = new THREE.Object3D();

  // Cactus
  const cactusMat = new THREE.MeshStandardMaterial({ color: 0x5f8a3e, flatShading: true, roughness: 0.9 });
  const cacti = new THREE.InstancedMesh(cactusGeometry(), cactusMat, 500);
  let nc = 0;
  for (let k = 0; k < 4000 && nc < 500; k++) {
    const x = (rand() - 0.5) * 880, z = (rand() - 0.5) * 880;
    const q = track.nearest(x, z, 20);
    if (q && q.dist < 16) continue;
    dummy.position.set(x, terrain.heightAt(x, z) - 0.2, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    const s = 0.6 + rand() * 0.8;
    dummy.scale.set(s, s * (0.8 + rand() * 0.5), s);
    dummy.updateMatrix();
    cacti.setMatrixAt(nc++, dummy.matrix);
  }
  cacti.count = nc;
  cacti.castShadow = true;
  scene.add(cacti);

  // Rocas
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x8c6a52, flatShading: true, roughness: 1 });
  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), rockMat, 450);
  let nr = 0;
  for (let k = 0; k < 4000 && nr < 450; k++) {
    const x = (rand() - 0.5) * 900, z = (rand() - 0.5) * 900;
    const q = track.nearest(x, z, 20);
    if (q && q.dist < 13) continue;
    const s = 0.4 + rand() ** 3 * 4;
    dummy.position.set(x, terrain.heightAt(x, z) - s * 0.3, z);
    dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    dummy.scale.set(s * (0.8 + rand() * 0.6), s * (0.5 + rand() * 0.4), s);
    dummy.updateMatrix();
    rocks.setMatrixAt(nr++, dummy.matrix);
  }
  rocks.count = nr;
  rocks.castShadow = true;
  rocks.receiveShadow = true;
  scene.add(rocks);

  // Estacas a los costados del camino (rojo/blanco alternado).
  const stakeMat = new THREE.MeshStandardMaterial({ flatShading: true, roughness: 0.6 });
  const stakeGeo = new THREE.BoxGeometry(0.18, 1.6, 0.18);
  stakeGeo.translate(0, 0.8, 0);
  const every = 12;
  const count = Math.ceil(track.n / every) * 2;
  const stakes = new THREE.InstancedMesh(stakeGeo, stakeMat, count);
  const red = new THREE.Color(0xd8332a), white = new THREE.Color(0xf4f1ea);
  let ns = 0;
  for (let i = 0; i < track.n; i += every) {
    for (const side of [-1, 1]) {
      const px = track.x[i] + track.tz[i] * side * (ROAD_HALF + 1.2);
      const pz = track.z[i] - track.tx[i] * side * (ROAD_HALF + 1.2);
      dummy.position.set(px, terrain.heightAt(px, pz), pz);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      stakes.setMatrixAt(ns, dummy.matrix);
      stakes.setColorAt(ns, (i / every) % 2 ? red : white);
      ns++;
    }
  }
  stakes.count = ns;
  stakes.castShadow = true;
  scene.add(stakes);

  // Arcos: largada/llegada (índice 0) y puntos de control.
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x333338, flatShading: true });
  const cpMat = new THREE.MeshStandardMaterial({ color: 0x2c7be8, flatShading: true });
  const finishMat = new THREE.MeshStandardMaterial({ map: finishTexture() });
  const gates = [];
  for (const i of checkpoints) {
    const g = new THREE.Group();
    const y = track.h[i];
    g.position.set(track.x[i], y, track.z[i]);
    g.rotation.y = Math.atan2(track.tx[i], track.tz[i]);
    const span = ROAD_HALF * 2 + 4;
    for (const s of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8, 0.5), poleMat);
      pole.position.set((s * span) / 2, 2, 0);
      pole.castShadow = true;
      g.add(pole);
    }
    const isFinish = i === 0;
    const banner = new THREE.Mesh(new THREE.BoxGeometry(span, isFinish ? 2.2 : 1.2, 0.3), isFinish ? finishMat : cpMat);
    banner.position.y = 6;
    banner.castShadow = true;
    g.add(banner);
    scene.add(g);
    gates.push(g);
  }
  return { gates };
}
