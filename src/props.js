import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ROAD_HALF } from './track.js';
import { mulberry32 } from './noise.js';
import { part, B } from './geom.js';

// Decorado por zona: cactus (dunas), pilares de roca (cañón), arbustos y árboles (monte),
// rocas en todas. Todo instanciado: un draw call por tipo de objeto.

export function cactusGeo() {
  const p = [];
  const g = 0x5f8a3e;
  part(p, new THREE.CylinderGeometry(0.32, 0.4, 5, 7), g, 0, 2.5, 0);
  for (const [side, h, len] of [[1, 2.2, 1.6], [-1, 3.0, 1.2]]) {
    const arm = new THREE.CylinderGeometry(0.2, 0.22, 0.9, 6);
    arm.rotateZ(Math.PI / 2);
    part(p, arm, g, side * 0.65, h, 0);
    part(p, new THREE.CylinderGeometry(0.2, 0.22, len, 6), g, side * 1.05, h + len / 2 - 0.1, 0);
  }
  return mergeGeometries(p);
}

export function treeGeo() {
  const p = [];
  part(p, new THREE.CylinderGeometry(0.25, 0.4, 3, 6), 0x6b4a2f, 0, 1.5, 0);
  const c1 = new THREE.IcosahedronGeometry(1.9, 0);
  c1.scale(1, 0.7, 1);
  part(p, c1, 0x5d7a35, 0, 3.6, 0);
  const c2 = new THREE.IcosahedronGeometry(1.3, 0);
  part(p, c2, 0x6e8c3f, 0.8, 4.4, 0.3);
  return mergeGeometries(p);
}

export function pillarGeo() {
  const p = [];
  part(p, new THREE.CylinderGeometry(1.5, 2.1, 7, 7), 0xb5602f, 0, 3.5, 0);
  part(p, new THREE.CylinderGeometry(1.2, 1.5, 3.5, 7), 0xcf8048, 0, 8.7, 0);
  const cap = new THREE.DodecahedronGeometry(1.7, 0);
  cap.scale(1.2, 0.5, 1.2);
  part(p, cap, 0x8a4426, 0, 10.6, 0);
  return mergeGeometries(p);
}

export function bushGeo() {
  const p = [];
  const a = new THREE.IcosahedronGeometry(1, 0);
  a.scale(1.3, 0.7, 1.3);
  part(p, a, 0x7d8a45, 0, 0.4, 0);
  const b = new THREE.IcosahedronGeometry(0.7, 0);
  part(p, b, 0x8f9a52, 0.6, 0.6, 0.2);
  return mergeGeometries(p);
}

export function rockGeo() {
  const p = [];
  part(p, new THREE.DodecahedronGeometry(1, 0), 0xffffff);
  return mergeGeometries(p);
}

export function stakeGeo() {
  const p = [];
  part(p, B(0.18, 1.6, 0.18), 0xffffff, 0, 0.8, 0);
  return mergeGeometries(p);
}

export function finishTexture(text = 'POLVAREDA') {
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
  g.fillText(text, 512, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function buildProps(scene, terrain, track, checkpoints, colliders) {
  const rand = mulberry32(99);
  const dummy = new THREE.Object3D();
  const tmpM = new THREE.Matrix4(), flatM = new THREE.Matrix4().makeScale(1.3, 0.12, 1.3);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const w = new Float32Array(4);
  const decor = []; // { mesh, total } -> se reduce en calidad baja

  /**
   * Distribuye `max` instancias. `density[b]` = probabilidad de aceptar en cada zona.
   * `place(x, z, s, mesh, idx)` puede registrar choques. El orden es aleatorio, así que
   * mostrar sólo las primeras N instancias reduce la densidad de forma pareja.
   */
  function scatter(geo, max, density, minRoad, scaleFn, opts = {}) {
    const mesh = new THREE.InstancedMesh(geo, mat, max);
    let n = 0;
    const items = [];
    for (let k = 0; k < max * 40 && n < max; k++) {
      const x = (rand() - 0.5) * 900, z = (rand() - 0.5) * 900;
      terrain.biomeW(x, z, w);
      const pAcc = w[0] * density[0] + w[1] * density[1] + w[2] * density[2] + w[3] * density[3];
      if (rand() > pAcc) continue;
      const q = track.nearest(x, z, minRoad + 4);
      if (q && q.dist < minRoad) continue;
      const s = scaleFn();
      const y = terrain.heightAt(x, z) - (opts.sink || 0) * s;
      dummy.position.set(x, y, z);
      if (opts.tumble) dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      else dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      const sy = opts.flat ? s * (0.5 + rand() * 0.4) : s * (0.85 + rand() * 0.3);
      dummy.scale.set(s, sy, s);
      dummy.updateMatrix();
      items.push({ x, z, s, m: dummy.matrix.clone(), c: opts.color ? opts.color(w).clone() : null });
      n++;
    }
    // Los que chocan van primero: la calidad baja sólo saca de los de atrás (pura decoración), así
    // los obstáculos son los mismos en todas las calidades.
    const solidOf = (it) => (opts.solid ? opts.solid(it.s) : !!opts.collide);
    const solids = items.filter(solidOf), rest = items.filter((it) => !solidOf(it));
    [...solids, ...rest].forEach((it, idx) => {
      mesh.setMatrixAt(idx, it.m);
      if (it.c) mesh.setColorAt(idx, it.c);
      opts.collide?.(it.x, it.z, it.s, mesh, idx);
    });
    mesh.count = n;
    mesh.castShadow = !!opts.shadow;
    mesh.receiveShadow = !!opts.receive;
    scene.add(mesh);
    if (opts.decor !== false) decor.push({ mesh, total: n, solid: solids.length });
    return mesh;
  }

  scatter(cactusGeo(), 450, [1, 0.3, 0.25, 0.02], 16, () => 0.6 + rand() * 0.8, {
    shadow: true,
    collide: (x, z, s, mesh, idx) => colliders.add(x, z, 0.45 * s, 5 * s, { mesh, idx }),
  });

  const rockCols = [new THREE.Color(0x8c6a52), new THREE.Color(0xa0522d), new THREE.Color(0x7d6b55), new THREE.Color(0xb7ad9c)];
  const rc = new THREE.Color();
  scatter(rockGeo(), 550, [0.35, 1, 0.5, 0.2], 13, () => 0.4 + rand() ** 3 * 4, {
    tumble: true, flat: true, sink: 0.3, shadow: true, receive: true,
    color: (wt) => {
      rc.setRGB(0, 0, 0);
      for (let b = 0; b < 4; b++) { rc.r += rockCols[b].r * wt[b]; rc.g += rockCols[b].g * wt[b]; rc.b += rockCols[b].b * wt[b]; }
      return rc;
    },
    solid: (s) => s > 1.0,
    collide: (x, z, s, mesh, idx) => { if (s > 1.0) colliders.add(x, z, s * 0.85, s * 0.7, { mesh, idx }); },
  });

  scatter(pillarGeo(), 70, [0, 1, 0, 0.05], 22, () => 0.7 + rand() * 0.9, {
    shadow: true, decor: false,
    collide: (x, z, s) => colliders.add(x, z, 1.9 * s, 12 * s),
  });

  scatter(bushGeo(), 900, [0.12, 0.15, 1, 0.04], 9, () => 0.6 + rand() * 0.9, {
    sink: 0.15,
    // arbusto chico: se aplasta al pisarlo y daña las ruedas, casi sin frenar
    collide: (x, z, s, mesh, idx) => { mesh.getMatrixAt(idx, tmpM); colliders.add(x, z, 0.7 * s, 1.2, { mesh, idx, breakable: { kind: 'plant', mesh, idx, matrix: tmpM.clone() } }); },
  });

  scatter(treeGeo(), 260, [0, 0.04, 1, 0], 16, () => 0.8 + rand() * 0.6, {
    shadow: true,
    collide: (x, z, s, mesh, idx) => colliders.add(x, z, 0.45 * s, 6 * s, { mesh, idx }),
  });

  // Estacas a los costados del camino (rojo/blanco). Se voltean al pisarlas.
  const every = 12;
  const stakes = new THREE.InstancedMesh(stakeGeo(), mat, Math.ceil(track.n / every) * 2);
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
      colliders.add(px, pz, 0.15, 1.6, { breakable: { mesh: stakes, idx: ns, matrix: dummy.matrix.clone() } });
      ns++;
    }
  }
  stakes.count = ns;
  stakes.castShadow = true;
  scene.add(stakes);

  colliders.onBreak = (c, sim) => {
    const b = c.breakable;
    if (b.kind === 'plant') { // aplastar
      tmpM.copy(b.matrix).multiply(flatM);
      b.mesh.setMatrixAt(b.idx, tmpM);
      b.mesh.instanceMatrix.needsUpdate = true;
      return;
    }
    dummy.position.set(c.x, terrain.heightAt(c.x, c.z) + 0.1, c.z);
    dummy.rotation.set(Math.PI / 2 - 0.1, Math.atan2(sim.vel.x, sim.vel.z), 0, 'YXZ');
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    b.mesh.setMatrixAt(b.idx, dummy.matrix);
    b.mesh.instanceMatrix.needsUpdate = true;
  };

  function resetBreakables() {
    for (const c of colliders.breakables) {
      if (!c.down) continue;
      c.down = false;
      c.breakable.mesh.setMatrixAt(c.breakable.idx, c.breakable.matrix);
      c.breakable.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // Arcos: largada/llegada (índice 0) y puntos de control.
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x333338 });
  const cpMat = new THREE.MeshLambertMaterial({ color: 0x2c7be8 });
  const finishMat = new THREE.MeshLambertMaterial({ map: finishTexture() });
  const span = ROAD_HALF * 2 + 4;
  for (const i of checkpoints) {
    const g = new THREE.Group();
    g.position.set(track.x[i], track.h[i], track.z[i]);
    g.rotation.y = Math.atan2(track.tx[i], track.tz[i]);
    for (const s of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.BoxGeometry(0.5, 8, 0.5), poleMat);
      pole.position.set((s * span) / 2, 2, 0);
      pole.castShadow = true;
      g.add(pole);
      const px = track.x[i] + track.tz[i] * s * (span / 2);
      const pz = track.z[i] - track.tx[i] * s * (span / 2);
      colliders.add(px, pz, 0.4, 8);
    }
    const isFinish = i === 0;
    const banner = new THREE.Mesh(new THREE.BoxGeometry(span, isFinish ? 2.2 : 1.2, 0.3), isFinish ? finishMat : cpMat);
    banner.position.y = 6;
    banner.castShadow = true;
    g.add(banner);
    scene.add(g);
  }

  function setDensity(d) {
    for (const { mesh, total, solid = 0 } of decor) mesh.count = solid + Math.floor((total - solid) * d);
  }

  return { setDensity, resetBreakables };
}
