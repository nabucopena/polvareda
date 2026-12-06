// node tools/voice/say.mjs "texto"  → tools/voice/out/frase.wav (y frase-casco.wav)
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { speak, intercom, wav } from './synth.mjs';
import { g2p } from './g2p.mjs';
const DIR = dirname(fileURLToPath(import.meta.url));
const text = process.argv.slice(2).join(' ');
const ph = g2p(text);
console.log(ph);
const x = speak(ph, { seed: 5 });
wav(join(DIR, 'out', 'frase.wav'), x);
wav(join(DIR, 'out', 'frase-casco.wav'), intercom(x, 11));
