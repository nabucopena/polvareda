import * as THREE from 'three';

// Utilidad: agrega una pieza con color por vértice a una lista, para fusionarlas después
// en una sola geometría (menos draw calls = más rápido en compus lentas).
const _c = new THREE.Color();

export function part(list, src, hex, x = 0, y = 0, z = 0, rx = 0) {
  // Todas no indexadas, para poder fusionar cajas/cilindros con poliedros.
  const geo = src.index ? src.toNonIndexed() : src;
  geo.deleteAttribute('uv');
  geo.clearGroups();
  if (rx) geo.rotateX(rx);
  geo.translate(x, y, z);
  _c.set(hex);
  const n = geo.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  list.push(geo);
  return geo;
}

export const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
