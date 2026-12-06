// De texto a fonemas (castellano rioplatense): "la horquilla derecha" → "l a o r k 'i S a D e r 'e C a"
// Fonemas: ver PH en synth.mjs. ' marca la vocal tónica; , es pausa.
// Rioplatense: ll/y → sh (S), seseo (c/z → s), b/d/g suaves entre vocales (B D G), s final se mantiene.

const UNSTRESSED = new Set(['el', 'la', 'los', 'las', 'lo', 'le', 'les', 'un', 'una', 'unos', 'de', 'del', 'a', 'al', 'en', 'y', 'e', 'o', 'u', 'que', 'se', 'me', 'te', 'nos', 'por', 'con', 'sin', 'mi', 'tu', 'su', 'mis', 'tus', 'sus', 'para', 'pero', 'si', 'como', 'cuando', 'donde']);
const ACC = { á: 'a', é: 'e', í: 'i', ó: 'o', ú: 'u' };

/** Una palabra → [{ p, v (vocal), s (tónica) }] */
function word(w) {
  w = w.toLowerCase();
  const out = [];
  let i = 0;
  const peek = (k = 0) => w[i + k] || '';
  while (i < w.length) {
    const c = w[i], n = peek(1);
    if ('aeiouáéíóúü'.includes(c)) { out.push({ p: ACC[c] || (c === 'ü' ? 'u' : c), v: true, acc: !!ACC[c] }); i++; continue; }
    if (c === 'c' && n === 'h') { out.push({ p: 'C' }); i += 2; continue; }
    if (c === 'l' && n === 'l') { out.push({ p: 'S' }); i += 2; continue; }
    if (c === 'r' && n === 'r') { out.push({ p: 'R' }); i += 2; continue; }
    if (c === 'q' && n === 'u') { out.push({ p: 'k' }); i += 2; continue; }
    if (c === 'g' && n === 'u' && 'eéií'.includes(peek(2))) { out.push({ p: 'g' }); i += 2; continue; }
    if (c === 'c') { out.push({ p: 'eéií'.includes(n) ? 's' : 'k' }); i++; continue; }
    if (c === 'g') { out.push({ p: 'eéií'.includes(n) ? 'x' : 'g' }); i++; continue; }
    if (c === 'z') { out.push({ p: 's' }); i++; continue; }
    if (c === 'j') { out.push({ p: 'x' }); i++; continue; }
    if (c === 'h') { i++; continue; }
    if (c === 'v') { out.push({ p: 'b' }); i++; continue; }
    if (c === 'ñ') { out.push({ p: 'n' }, { p: 'j' }); i++; continue; }
    if (c === 'x') { out.push({ p: 'k' }, { p: 's' }); i++; continue; }
    if (c === 'y') { if (i === w.length - 1 || !'aeiouáéíóú'.includes(n)) out.push({ p: 'i', v: true }); else out.push({ p: 'S' }); i++; continue; }
    if (c === 'r') { const prev = out[out.length - 1]; out.push({ p: i === 0 || (prev && 'nls'.includes(prev.p)) ? 'R' : 'r' }); i++; continue; }
    if ('bdfklmnpst'.includes(c)) { out.push({ p: c }); i++; continue; }
    if (c === 'w') { out.push({ p: 'w' }); i++; continue; }
    i++; // otro signo
  }
  // i/u átonas junto a otra vocal → semivocales (j/w): "cuatro", "cierra", "seis"
  for (let k = 0; k < out.length; k++) {
    const o = out[k];
    if (!o.v || o.acc || (o.p !== 'i' && o.p !== 'u')) continue;
    const nb = (out[k - 1]?.v) || (out[k + 1]?.v);
    if (nb) { const other = out[k + 1]?.v ? out[k + 1] : out[k - 1]; if (other.p !== 'i' && other.p !== 'u' || k < out.length - 1) { o.p = o.p === 'i' ? 'j' : 'w'; o.v = false; } }
  }
  // acento: con tilde, esa; si no, llana si termina en vocal, n o s; si no, aguda
  const vs = out.map((o, k) => (o.v ? k : -1)).filter((k) => k >= 0);
  if (vs.length && !UNSTRESSED.has(w)) {
    let st = out.findIndex((o) => o.acc);
    if (st < 0) {
      const last = w[w.length - 1];
      st = /[aeiouns]/.test(last) && vs.length > 1 ? vs[vs.length - 2] : vs[vs.length - 1];
    }
    out[st].s = true;
  }
  return out;
}

/** Texto → fonemas para speak(). */
export function g2p(text) {
  const toks = [];
  const parts = text.replace(/[¿¡"()]/g, ' ').split(/([,.;:!?…]|\s+)/).filter((t) => t && t.trim());
  for (const t of parts) {
    if (/^[,.;:!?…]$/.test(t)) { const q = /[,;:]/.test(t) ? ',' : '.'; while (toks.length && /^[,.|]$/.test(toks[toks.length - 1])) toks.pop(); if (toks.length) toks.push(q); continue; }
    if (toks.length && !/^[,.]$/.test(toks[toks.length - 1])) toks.push('|'); // límite de palabra
    for (const o of word(t)) toks.push((o.s ? "'" : '') + o.p);
  }
  while (/^[,.|]$/.test(toks[toks.length - 1])) toks.pop();
  // b/d/g suaves salvo después de pausa o nasal (y la d después de l)
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k], prev = toks[k - 1] === '|' ? toks[k - 2] : toks[k - 1];
    if (!/^[bdg]$/.test(t) || k === 0 || prev === ',' || prev === '.' || prev === 'm' || prev === 'n' || (t === 'd' && prev === 'l')) continue;
    toks[k] = t.toUpperCase();
  }
  // r antes de consonante en la misma palabra: fuerte ("larga", "horquilla", "cuerpo")
  if (process.env.RR0 !== '1') for (let k = 0; k < toks.length - 1; k++) if (toks[k] === 'r' && toks[k + 1] && !/^'?[aeiouwj]$/.test(toks[k + 1]) && !/^[,.|]$/.test(toks[k + 1])) toks[k] = 'R';
  // porteño: la s antes de consonante se aspira ("ehtá", "mihmo"); antes de vocal o pausa queda s
  for (let k = 0; k < toks.length - 1; k++) {
    if (toks[k] !== 's' || process.env.H0 === '1') continue;
    const nx = toks[k + 1] === '|' ? toks[k + 2] : toks[k + 1];
    if (nx && !/^'?[aeiouwj]$/.test(nx) && !/^[,.]$/.test(nx)) toks[k] = 'h';
  }
  return toks.join(' ');
}

if (process.argv[1]?.endsWith('g2p.mjs')) console.log(g2p(process.argv.slice(2).join(' ') || 'Cuatro derecha larga, horquilla izquierda. ¡Ojo, vacas en el camino!'));
