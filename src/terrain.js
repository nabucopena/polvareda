import * as THREE from 'three';
import { ROAD_HALF } from './track.js';
import { smoothstep, lerp } from './noise.js';

export const WORLD = 1000; // lado del mapa (m)
export const CELL = 2; // resolución de la grilla (m)

const C = (hex) => new THREE.Color(hex);
// Colores por zona: [suelo A, suelo B, camino, huella]
const PALETTE = [
  [C(0xe0b77c), C(0xc99457), C(0x8a5f3c), C(0x6b4529)], // dunas
  [C(0xc4703f), C(0x9a4a2a), C(0x8d4e2f), C(0x6a3520)], // cañón
  [C(0xa8915e), C(0x6f7d3e), C(0x7a5e3a), C(0x5a4229)], // monte
  [C(0xefe9dc), C(0xddd3bf), C(0xa48c66), C(0x7f6a4c)], // salar
];
const ROCK = C(0x9c6446);

/**
 * Mapa de alturas horneado en una grilla. La física consulta la MISMA superficie
 * de triángulos que se dibuja, así lo que ves es exactamente donde apoyan las ruedas.
 */
export class Terrain {
  constructor(baseHeight, track, noise, biomeW) {
    this.track = track;
    this.biomeW = biomeW;
    const res = (this.res = WORLD / CELL);
    const N = (this.N = res + 1);
    this.half = WORLD / 2;
    this.h = new Float32Array(N * N);
    this.road = new Float32Array(N * N); // marca visual del camino
    this.grip = new Float32Array(N * N); // agarre: 1 camino/salar, 0 arena suelta
    const w = new Float32Array(4);

    for (let j = 0; j < N; j++) {
      const z = -this.half + j * CELL;
      for (let i = 0; i < N; i++) {
        const x = -this.half + i * CELL;
        let h = baseHeight(x, z);
        let road = 0;
        const q = track.nearest(x, z, ROAD_HALF + 20);
        if (q) {
          const wt = 1 - smoothstep(ROAD_HALF, ROAD_HALF + 18, q.dist);
          h = lerp(h, q.h, wt);
          road = 1 - smoothstep(ROAD_HALF - 1.5, ROAD_HALF + 2, q.dist);
        }
        const e = Math.max(Math.abs(x), Math.abs(z));
        h += smoothstep(420, 500, e) * 45; // montañas del borde
        const k = j * N + i;
        this.h[k] = h;
        this.road[k] = road;
        biomeW(x, z, w);
        this.grip[k] = Math.max(road, 0.9 * w[3], 0.45 * w[2], 0.3 * w[1]);
      }
    }
    this.mesh = this.buildMesh(noise);
  }

  buildMesh(noise) {
    const N = this.N, res = this.res;
    const pos = new Float32Array(N * N * 3);
    const col = new Float32Array(N * N * 3);
    const c = new THREE.Color(), tmp = new THREE.Color(), acc = new THREE.Color();
    const n = new THREE.Vector3();
    const w = new Float32Array(4);

    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const k = j * N + i;
        const x = -this.half + i * CELL, z = -this.half + j * CELL;
        const h = this.h[k];
        pos[k * 3] = x;
        pos[k * 3 + 1] = h;
        pos[k * 3 + 2] = z;

        this.biomeW(x, z, w);
        const v = noise(x * 0.05 + 40, z * 0.05) * 0.5 + 0.5;
        const v2 = noise(x * 0.02 - 30, z * 0.02 + 11) * 0.5 + 0.5;
        this.normalAt(x, z, n, 2);
        const r = this.road[k];
        let rut = false;
        if (r > 0) {
          const q = this.track.nearest(x, z, ROAD_HALF + 3);
          rut = !!q && Math.abs(q.dist - 2.2) < 0.9;
        }
        acc.setRGB(0, 0, 0);
        for (let b = 0; b < 4; b++) {
          if (w[b] <= 0) continue;
          const P = PALETTE[b];
          if (b === 1) {
            // Cañón: estratos de roca según la altura.
            const s = Math.sin(h * 0.45 + v * 2) * 0.5 + 0.5;
            c.copy(P[0]).lerp(P[1], s * 0.8);
          } else if (b === 2) {
            c.copy(P[0]).lerp(P[1], smoothstep(0.45, 0.7, v2) * 0.8 + v * 0.15);
          } else {
            c.copy(P[0]).lerp(P[1], v * 0.8);
          }
          if (r > 0) c.lerp(rut ? P[3] : P[2], r * 0.95);
          acc.r += c.r * w[b]; acc.g += c.g * w[b]; acc.b += c.b * w[b];
        }
        // Laderas empinadas: roca.
        tmp.copy(acc).lerp(ROCK, smoothstep(0.8, 0.55, n.y) * (1 - r));
        col[k * 3] = tmp.r;
        col[k * 3 + 1] = tmp.g;
        col[k * 3 + 2] = tmp.b;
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
    geo.computeBoundingSphere();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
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

  /** Agarre del suelo: 1 = camino o salar compacto, 0 = arena suelta. */
  roadAt(x, z) {
    const N = this.N;
    const i = Math.round((x + this.half) / CELL), j = Math.round((z + this.half) / CELL);
    if (i < 0 || j < 0 || i >= N || j >= N) return 0;
    return this.grip[j * N + i];
  }
}
