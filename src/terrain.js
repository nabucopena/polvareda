import * as THREE from 'three';
import { ROAD_HALF } from './track.js';
import { smoothstep, lerp } from './noise.js';

export const WORLD = 1000; // lado del mapa (m)
export const CELL = 2; // resolución de la grilla (m)

/** Altura "natural" del desierto: lomas grandes + crestas de dunas + rugosidad. */
export function makeBaseHeight(noise) {
  return (x, z) => {
    let h = noise(x * 0.0035, z * 0.0035) * 26;
    h += noise(x * 0.009 + 13.1, z * 0.009 - 7.7) * 9;
    const r = 1 - Math.abs(noise(x * 0.016 - 3.3, z * 0.011 + 8.1));
    h += r * r * 7;
    h += noise(x * 0.06, z * 0.06) * 0.8;
    return h;
  };
}

/**
 * Mapa de alturas horneado en una grilla. La física consulta la MISMA superficie
 * de triángulos que se dibuja, así lo que ves es exactamente donde apoyan las ruedas.
 */
export class Terrain {
  constructor(baseHeight, track, noise) {
    this.track = track;
    const res = (this.res = WORLD / CELL);
    const N = (this.N = res + 1);
    this.half = WORLD / 2;
    this.h = new Float32Array(N * N);
    this.road = new Float32Array(N * N);

    for (let j = 0; j < N; j++) {
      const z = -this.half + j * CELL;
      for (let i = 0; i < N; i++) {
        const x = -this.half + i * CELL;
        let h = baseHeight(x, z);
        let road = 0;
        const q = track.nearest(x, z, ROAD_HALF + 20);
        if (q) {
          const w = 1 - smoothstep(ROAD_HALF, ROAD_HALF + 18, q.dist);
          h = lerp(h, q.h, w);
          road = 1 - smoothstep(ROAD_HALF - 1.5, ROAD_HALF + 2, q.dist);
        }
        // Montañas en el borde para cerrar el mundo.
        const e = Math.max(Math.abs(x), Math.abs(z));
        h += smoothstep(420, 500, e) * 45;
        this.h[j * N + i] = h;
        this.road[j * N + i] = road;
      }
    }
    this.mesh = this.buildMesh(noise);
  }

  buildMesh(noise) {
    const N = this.N, res = this.res;
    const pos = new Float32Array(N * N * 3);
    const col = new Float32Array(N * N * 3);
    const sand = new THREE.Color(0xe0b77c);
    const sandDark = new THREE.Color(0xc99457);
    const dirt = new THREE.Color(0x8a5f3c);
    const rut = new THREE.Color(0x6b4529);
    const rock = new THREE.Color(0xa77b58);
    const c = new THREE.Color();
    const n = new THREE.Vector3();

    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        const x = -this.half + i * CELL, z = -this.half + j * CELL;
        pos[k * 3] = x;
        pos[k * 3 + 1] = this.h[k];
        pos[k * 3 + 2] = z;

        const v = noise(x * 0.05 + 40, z * 0.05) * 0.5 + 0.5;
        c.copy(sand).lerp(sandDark, v * 0.8);
        this.normalAt(x, z, n, 2);
        c.lerp(rock, smoothstep(0.85, 0.65, n.y)); // laderas empinadas más rojizas
        const r = this.road[k];
        if (r > 0) {
          // Huellas de ruedas: dos franjas más oscuras dentro del camino.
          const q = this.track.nearest(x, z, ROAD_HALF + 3);
          let d = dirt;
          if (q && Math.abs(Math.abs(q.dist) - 2.2) < 0.9 && q.dist < ROAD_HALF - 1) d = rut;
          c.lerp(d, r * 0.95);
        }
        col[k * 3] = c.r;
        col[k * 3 + 1] = c.g;
        col[k * 3 + 2] = c.b;
      }
    }

    const idx = new Uint32Array(res * res * 6);
    let p = 0;
    for (let j = 0; j < res; j++) {
      for (let i = 0; i < res; i++) {
        const a = j * N + i, b = (j + 1) * N + i + 1, cc = j * N + i + 1, d = (j + 1) * N + i;
        idx[p++] = a; idx[p++] = b; idx[p++] = cc;
        idx[p++] = a; idx[p++] = d; idx[p++] = b;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Altura exacta sobre el triángulo de la grilla (coincide con la malla). */
  heightAt(x, z) {
    const N = this.N;
    let gx = (x + this.half) / CELL, gz = (z + this.half) / CELL;
    gx = gx < 0 ? 0 : gx > this.res - 1e-4 ? this.res - 1e-4 : gx;
    gz = gz < 0 ? 0 : gz > this.res - 1e-4 ? this.res - 1e-4 : gz;
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const h00 = this.h[j * N + i], h10 = this.h[j * N + i + 1];
    const h01 = this.h[(j + 1) * N + i], h11 = this.h[(j + 1) * N + i + 1];
    if (fx >= fz) return h00 + (h10 - h00) * fx + (h11 - h10) * fz;
    return h00 + (h11 - h01) * fx + (h01 - h00) * fz;
  }

  normalAt(x, z, out, e = 1) {
    const hl = this.heightAt(x - e, z), hr = this.heightAt(x + e, z);
    const hd = this.heightAt(x, z - e), hu = this.heightAt(x, z + e);
    return out.set(hl - hr, 2 * e, hd - hu).normalize();
  }

  /** 1 = camino de tierra compacta, 0 = arena suelta. */
  roadAt(x, z) {
    const N = this.N;
    const i = Math.round((x + this.half) / CELL), j = Math.round((z + this.half) / CELL);
    if (i < 0 || j < 0 || i >= N || j >= N) return 0;
    return this.road[j * N + i];
  }
}
