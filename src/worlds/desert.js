import * as THREE from 'three';
import { makeNoise2D } from '../noise.js';
import { makeBiomeWeights, makeBaseHeight } from '../biomes.js';
import { Track } from '../track.js';
import { Terrain } from '../terrain.js';
import { buildProps } from '../props.js';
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
  return {
    id: 'desierto',
    name: 'Desierto',
    credit: '',
    track, terrain, colliders, group,
    open: false, laps: 3, startIndex: 3, checkpoints,
    theme: { horizon: 0xecd9b8, zenith: 0x5f9ad8, hemiSky: 0xcfe3ff, hemiGround: 0xb38a5c, sun: 0xfff0d8, fogScale: 1, mist: null },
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
