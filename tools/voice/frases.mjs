// node tools/voice/frases.mjs  → arma el banco con tu lectura una sola vez y dice varias frases (out/tv-N.wav)
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileSync } from 'node:fs';
import { buildHMM, SOURCES, voz3, say } from './units.mjs';
import { wav } from './synth.mjs';
const DIR = dirname(fileURLToPath(import.meta.url));
const FRASES = process.argv.slice(2).length ? process.argv.slice(2) : [
  'cuatro derecha larga', 'tres izquierda se cierra', 'izquierda', 'horquilla derecha', 'cresta, cien, cinco izquierda',
  'ojo, vacas en el camino', 'frenar, dos derecha', 'cuidado, piedras en la curva', 'el auto anda bien',
];
const bank = buildHMM([...SOURCES, ...voz3()]);
const list = [];
FRASES.forEach((f, i) => {
  const r = say(f, bank, { natural: true, midJoin: process.env.MJ !== '0', smooth: process.env.SM !== '0', mono: process.env.MONO ? +process.env.MONO : 0 });
  const name = `tv-${i + 1}.wav`;
  wav(join(DIR, 'out', name), r.x);
  list.push(`${name}\t${f}`);
});
writeFileSync(join(DIR, 'out', 'tv-lista.txt'), list.join('\n') + '\n');
