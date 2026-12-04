// Notas del copiloto: se arman solas a partir de la forma de la pista (como las que escribe un
// copiloto en el reconocimiento). Cada curva tiene sentido, grado (6 = apenas se dobla … 1 = muy
// cerrada, H = horquilla), si es larga, si se cierra o se abre, y cuántos metros hay hasta la
// siguiente. También marca crestas (no se ve qué hay detrás).

const GRADES = [[15, 'H'], [25, '1'], [40, '2'], [60, '3'], [90, '4'], [140, '5'], [250, '6']];
const gradeOf = (r) => (GRADES.find(([rr]) => r < rr) || [0, null])[1];

/** Notas de una pista: [{ i0, i1, kind: 'curve'|'crest', dir: -1|1, grade, long, tight, open, gap }] (índices de muestra). */
export function buildNotes(track) {
  const n = track.n, step = track.step;
  // rumbo y curvatura suavizada (~12 m) para no tomar como curvas el ruido de los datos
  const head = new Float32Array(n);
  let prev = Math.atan2(track.tx[0], track.tz[0]), acc = prev;
  for (let i = 0; i < n; i++) {
    const a = Math.atan2(track.tx[i], track.tz[i]);
    let d = a - prev; d = Math.atan2(Math.sin(d), Math.cos(d));
    acc += d; prev = a; head[i] = acc;
  }
  const w = Math.max(3, Math.round(12 / step)); // ±12 m: el radio de la curva, no los quiebres del trazado
  const kap = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = track.wrap(i - w), b = track.wrap(i + w);
    const span = track.open ? (b - a) * step : 2 * w * step;
    if (span <= 0) continue;
    // ángulo entre la dirección de atrás y la de adelante (+ = dobla a la izquierda)
    const cr = track.tz[a] * track.tx[b] - track.tx[a] * track.tz[b], dt = track.tx[a] * track.tx[b] + track.tz[a] * track.tz[b];
    kap[i] = Math.atan2(cr, dt) / span;
  }
  // tramos con curvatura del mismo signo por encima de 1/250 m
  const minK = 1 / 250;
  const runs = [];
  let cur = null;
  for (let i = 0; i < n; i++) {
    const s = Math.abs(kap[i]) > minK ? Math.sign(kap[i]) : 0;
    if (s && cur && cur.s === s) cur.i1 = i;
    else if (s) runs.push((cur = { s, i0: i, i1: i }));
    else cur = null;
  }
  // unir los separados por menos de 15 m (una curva que "respira")
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    if (last && last.s === r.s && (r.i0 - last.i1) * step < 15) last.i1 = r.i1;
    else merged.push({ ...r });
  }
  const notes = [];
  for (const r of merged) {
    const ang = Math.abs(head[r.i1] - head[r.i0]);
    if (ang < 0.21) continue; // menos de 12°: no se canta
    let maxK = 0, at = r.i0;
    for (let i = r.i0; i <= r.i1; i++) if (Math.abs(kap[i]) > maxK) { maxK = Math.abs(kap[i]); at = i; }
    const grade = gradeOf(1 / maxK);
    if (!grade) continue;
    const len = (r.i1 - r.i0) * step, third = (r.i1 - r.i0) / 3;
    const kStart = Math.abs(kap[Math.min(r.i1, r.i0 + Math.round(third / 2))]), kEnd = Math.abs(kap[Math.max(r.i0, r.i1 - Math.round(third / 2))]);
    notes.push({
      kind: 'curve', i0: r.i0, i1: r.i1, dir: r.s > 0 ? 1 : -1, grade,
      // (el rumbo crece doblando a la izquierda del que maneja, que mira hacia +t)
      long: len > 70 && ang > 1.2,
      tight: at > r.i0 + 2 * third && kEnd > kStart * 1.5,
      open: at < r.i0 + third && kStart > kEnd * 1.5,
    });
  }
  // crestas: lomas en las que la pista cae del otro lado (sólo en pistas con alturas)
  if (track.h) {
    const c = Math.round(18 / step);
    for (let i = c; i < n - c; i++) {
      const conv = track.h[i] - (track.h[i - c] + track.h[i + c]) / 2;
      if (conv > 1.1 && conv >= track.h[i - 1] - (track.h[i - 1 - c] + track.h[i - 1 + c]) / 2 && conv >= track.h[i + 1] - (track.h[i + 1 - c] + track.h[i + 1 + c]) / 2) {
        const last = notes.filter((o) => o.kind === 'crest').pop();
        if (!last || (i - last.i0) * step > 60) notes.push({ kind: 'crest', i0: i, i1: i });
      }
    }
  }
  notes.sort((a, b) => a.i0 - b.i0);
  // metros hasta la nota siguiente (si es muy poco, se canta "y" / "en seguida")
  for (let k = 0; k < notes.length; k++) {
    const nx = notes[k + 1] || (track.open ? null : notes[0]);
    if (!nx) { notes[k].gap = null; continue; }
    let d = (nx.i0 - notes[k].i1) * step;
    if (d < 0) d += n * step;
    notes[k].gap = d;
  }
  return notes;
}

const ARROW = { '-1': '↱', 1: '↰' };

/** Texto de una nota para el cartel. El sentido: dir 1 = izquierda (ver buildNotes). */
export function noteHtml(o) {
  if (o.kind === 'crest') return '<span class="pn-big">⌒</span> <span class="pn-word">cresta</span>';
  const side = o.dir === 1 ? 'izquierda' : 'derecha';
  const mods = [o.long && 'larga', o.tight && 'se cierra', o.open && 'se abre'].filter(Boolean).join(' · ');
  const g = o.grade === 'H' ? 'horquilla' : o.grade;
  return `<span class="pn-big">${ARROW[o.dir]}</span> <span class="pn-grade">${g}</span> <span class="pn-word">${side}</span>${mods ? ` <span class="pn-mod">${mods}</span>` : ''}`;
}

export const gapText = (d) => (d == null ? '' : d < 25 ? 'y' : d < 60 ? 'en seguida' : `${d > 300 ? Math.round(d / 100) * 100 : Math.round(d / 10) * 10}`);
