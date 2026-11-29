import * as THREE from 'three';
import { makeNoise2D } from '../noise.js';
import { makeBiomeWeights, makeBaseHeight } from '../biomes.js';
import { Track } from '../track.js';
import { Terrain } from '../terrain.js';
import { buildProps, finishTexture } from '../props.js';
import { Colliders } from '../collide.js';

// Circuito del desierto (procedural, idéntico en todos los navegadores gracias a la semilla).
export function buildDesert() {
  const SEED = 2026;
  const noise = makeNoise2D(SEED);
  const biomeW = makeBiomeWeights(noise);
  const baseHeight = makeBaseHeight(noise, biomeW);
  const track = Track.procedural(baseHeight, SEED);
  const terrain = new Terrain(baseHeight, track, noise, biomeW);
  terrain.limits = { minX: -485, maxX: 485, minZ: -485, maxZ: 485 };
  const colliders = new Colliders(terrain);
  const group = new THREE.Group();
  group.add(terrain.mesh);
  const n = track.n;
  const checkpoints = [Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4), 0];
  const props = buildProps(group, terrain, track, checkpoints, colliders);
  const repairZones = [buildBoxes(group, track, terrain)];
  return {
    id: 'desierto',
    name: 'Desierto',
    credit: '',
    track, terrain, colliders, group,
    open: false, laps: 3, startIndex: 3, checkpoints,
    theme: { horizon: 0xecd9b8, zenith: 0x5f9ad8, hemiSky: 0xcfe3ff, hemiGround: 0xb38a5c, sun: 0xfff0d8, fogScale: 1, mist: null },
    repairZones,
    setDensity: props.setDensity,
    resetBreakables: props.resetBreakables,
    update() {},
    dispose() {
      group.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose(); m.dispose(); });
      });
    },
  };
}

/** Boxes: toldo y cartel al costado de la recta final. Parado debajo, el auto se repara. */
function buildBoxes(group, track, terrain) {
  const i = track.n - 28; // antes de la línea de llegada: parar cuesta tiempo
  const rx = -track.tz[i], rz = track.tx[i];
  const off = track.half[i] + 5;
  const x = track.x[i] + rx * off, z = track.z[i] + rz * off;
  const y = terrain.heightAt(x, z);
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = Math.atan2(track.tx[i], track.tz[i]);
  const pole = new THREE.MeshLambertMaterial({ color: 0x333338 });
  for (const [px, pz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.15, 3.6, 0.15), pole);
    m.position.set(px, 1.8, pz);
    g.add(m);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(8.6, 0.25, 8.6), new THREE.MeshLambertMaterial({ color: 0x2c7be8 }));
  roof.position.y = 3.7;
  roof.castShadow = true;
  g.add(roof);
  const sign = new THREE.Mesh(new THREE.BoxGeometry(8.6, 1.1, 0.1), new THREE.MeshLambertMaterial({ map: finishTexture('BOXES') }));
  sign.position.set(0, 4.4, 0);
  sign.rotation.y = Math.PI / 2;
  g.add(sign);
  const pad = new THREE.Mesh(new THREE.CircleGeometry(5.5, 24), new THREE.MeshLambertMaterial({ color: 0x5a5550, polygonOffset: true, polygonOffsetFactor: -3 }));
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.15;
  g.add(pad);
  group.add(g);
  return { x, z, r: 6, name: 'BOXES' };
}
