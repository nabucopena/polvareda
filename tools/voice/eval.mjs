// ¿Se entiende? Genera cada frase, se la pasa al reconocedor (whisper.cpp) y compara con lo esperado.
// node tools/voice/eval.mjs   (necesita whisper-cli y ~/.cache/whisper/ggml-small.bin)
import { execSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';
import { speak, intercom, wav } from './synth.mjs';
import { PHRASES } from './phrases.mjs';
const T = process.env.CLAUDE_JOB_DIR ? join(process.env.CLAUDE_JOB_DIR, 'tmp') : tmpdir();
const NUM = { 1: 'uno', 2: 'dos', 3: 'tres', 4: 'cuatro', 5: 'cinco', 6: 'seis', 50: 'cincuenta', 100: 'cien', 150: 'ciento cincuenta', 200: 'doscientos' };
const norm = (s) => s.replace(/\d+/g, (d) => ' ' + (NUM[d] || d) + ' ').toLowerCase().replace(/en seguida/g, 'enseguida').replace(/\bh/g, '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zñ ]/g, ' ').replace(/\s+/g, ' ').trim();
// todas en un solo audio (sueltas el reconocedor no tiene contexto y alucina); se mide cuántas palabras reconoce, en orden
const SR = 22050, gap = new Float32Array(Math.round(0.8 * SR));
const parts = PHRASES.map(([, ph], k) => { const x = speak(ph, { seed: k + 1 }); return process.argv.includes('--casco') ? intercom(x, k + 9) : x; });
const all = new Float32Array(parts.reduce((a, p) => a + p.length + gap.length, 0));
let at = 0; for (const p of parts) { all.set(p, at); at += p.length + gap.length; }
const f = join(T, 'eval.wav');
wav(f, all);
execSync(`ffmpeg -loglevel error -y -i ${f} -ar 16000 ${f}.16.wav`);
const out = execSync(`whisper-cli -m ${homedir()}/.cache/whisper/ggml-small.bin -l es -nt -np -f ${f}.16.wav 2>/dev/null`, { encoding: 'utf8' });
const got = norm(out).split(' '), want = PHRASES.map(([t]) => norm(t)).join(' ').split(' ');
// alineación (LCS) palabra por palabra
const L = Array.from({ length: want.length + 1 }, () => new Int16Array(got.length + 1));
for (let i = want.length - 1; i >= 0; i--) for (let j = got.length - 1; j >= 0; j--) L[i][j] = want[i] === got[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
const hit = new Set(); for (let i = 0, j = 0; i < want.length && j < got.length;) { if (want[i] === got[j]) { hit.add(i); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++; }
console.log('dice:   ' + got.join(' '));
console.log('marcas: ' + want.map((w, i) => (hit.has(i) ? w : '[' + w + ']')).join(' '));
console.log(`palabras reconocidas ${hit.size}/${want.length} (${Math.round((100 * hit.size) / want.length)} %)`);
