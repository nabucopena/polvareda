// Charcos en el asfalto cuando llueve. El agua se junta donde el camino no la deja correr:
// en los bajos del perfil (una hondonada entre dos subidas), del lado de adentro de las curvas
// (el peralte la manda ahí) y en las huellas gastadas por las ruedas. En tierra el suelo la chupa
// o se hace barro, así que sólo hay charcos en el asfalto.
// La profundidad está en milímetros de agua con el camino empapado (sim.wet = 1).

/** Ruido suave y repetible a lo largo del camino (igual en todas las compus de la sala). */
function along(i, seed) {
  const x = i * 0.013;
  return 0.5 + 0.22 * Math.sin(x * 2.1 + seed) + 0.18 * Math.sin(x * 5.3 + seed * 2.7) + 0.1 * Math.sin(x * 11.9 + seed * 5.1);
}

/**
 * Arma los charcos de una pista. asphalt(i): si el punto i del eje es asfalto.
 * Devuelve { depth, side, width } por punto del eje y filmAt(x, z) → mm de agua (con wet = 1).
 */
export function buildPuddles(track, asphalt) {
  const n = track.n, step = track.step;
  const depth = new Float32Array(n), side = new Float32Array(n), width = new Float32Array(n);
  const win = Math.max(3, Math.round(15 / step));
  const at = (i) => (track.open ? Math.max(0, Math.min(n - 1, i)) : ((i % n) + n) % n);
  for (let i = 0; i < n; i++) {
    if (!asphalt(i)) continue;
    // bajo del perfil: cuánto más abajo está que el promedio de ±15 m
    let s = 0; for (let j = -win; j <= win; j++) s += track.h[at(i + j)];
    const sag = s / (2 * win + 1) - track.h[i];
    let d = Math.max(0, (sag - 0.04) * 70); // 10 cm de hondonada → ~4 mm
    // huellas y parches gastados: manchas sueltas
    const r = along(i, 1.7);
    if (r > 0.78) d += (r - 0.78) * 28;
    if (d < 0.3) continue;
    depth[i] = Math.min(9, d);
    // de qué lado: adentro de la curva (adonde la manda el peralte); en recta, una de las huellas
    const a = at(i - 2), b = at(i + 2);
    const turn = (track.tx[b] - track.tx[a]) * track.tz[i] - (track.tz[b] - track.tz[a]) * track.tx[i]; // + hacia s+
    const half = track.half[i];
    side[i] = Math.abs(turn) > 0.004 ? Math.sign(turn) * half * 0.55 : (along(i, 4.2) > 0.5 ? 1 : -1) * half * 0.35;
    width[i] = half * (0.16 + 0.22 * along(i, 8.9)) + Math.min(1, depth[i] * 0.12); // medio ancho del charco
    // que no se salga del camino (en la banquina el agua se va)
    side[i] = Math.max(-half + width[i] * 0.7, Math.min(half - width[i] * 0.7, side[i]));
  }
  // que no empiecen y terminen de golpe
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let j = -4; j <= 4; j++) { s += depth[at(i + j)]; c++; } sm[i] = s / c; }
  depth.set(sm);
  // las puntas que agregó el suavizado toman el lado y el ancho del charco vecino
  for (let i = 0; i < n; i++) {
    if (!depth[i] || width[i]) continue;
    for (let j = 1; j <= 4; j++) {
      const k = [at(i - j), at(i + j)].find((q) => width[q]);
      if (k != null) { width[i] = width[k]; side[i] = side[k]; break; }
    }
  }
  // lado y ancho parejos a lo largo de cada charco (si no, zigzaguea)
  for (const arr of [side, width]) {
    const src = arr.slice();
    for (let i = 0; i < n; i++) {
      if (!depth[i]) continue;
      let s = 0, c = 0;
      for (let j = -8; j <= 8; j++) { const k = at(i + j); if (depth[k]) { s += src[k]; c++; } }
      arr[i] = s / c;
    }
  }
  /** Metros a la "izquierda" del eje según la tangente (la misma convención que side). */
  const offset = (i, x, z) => (x - track.x[i]) * track.tz[i] - (z - track.z[i]) * track.tx[i];
  function filmAt(x, z) {
    const q = track.nearest(x, z, 12);
    if (!q) return 0;
    const i = q.i, d = depth[i];
    if (!d) return 0;
    const u = (offset(i, x, z) - side[i]) / Math.max(0.5, width[i]);
    return u * u < 1 ? d * (1 - u * u) : 0;
  }
  return { depth, side, width, filmAt, offset };
}
