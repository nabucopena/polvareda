// Niveles de calidad. Todo se puede cambiar en caliente (excepto el antialias, que se
// decide al arrancar). En modo "auto" baja de nivel solo si los FPS no alcanzan.

export const LEVELS = {
  alta: { label: 'Alta', pixelRatio: 2, shadows: 2048, density: 1, dust: 1, fogFar: 750, far: 1600, antialias: true },
  media: { label: 'Media', pixelRatio: 1, shadows: 1024, density: 0.7, dust: 0.7, fogFar: 650, far: 1200, antialias: true },
  baja: { label: 'Baja', pixelRatio: 0.75, shadows: 0, density: 0.35, dust: 0.4, fogFar: 420, far: 520, antialias: false },
};
const ORDER = ['alta', 'media', 'baja'];
const KEY = 'polvareda.quality';

export class Quality {
  constructor() {
    const saved = localStorage.getItem(KEY);
    this.auto = !saved || saved === 'auto';
    this.level = this.auto ? (localStorage.getItem(KEY + '.auto') || 'alta') : saved;
    if (!LEVELS[this.level]) this.level = 'alta';
    this.samples = [];
    this.cooldown = 4; // segundos antes de empezar a medir
    this.onChange = null;
  }

  get settings() {
    return LEVELS[this.level];
  }

  get name() {
    return (this.auto ? 'Auto · ' : '') + this.settings.label;
  }

  /** Tecla Q: auto -> alta -> media -> baja -> auto ... */
  cycle() {
    if (this.auto) { this.auto = false; this.level = 'alta'; }
    else if (this.level === 'baja') { this.auto = true; this.level = 'alta'; localStorage.removeItem(KEY + '.auto'); }
    else this.level = ORDER[ORDER.indexOf(this.level) + 1];
    localStorage.setItem(KEY, this.auto ? 'auto' : this.level);
    this.samples = [];
    this.cooldown = 3;
    this.onChange?.(this.settings);
  }

  /** Llamar cada cuadro con el dt real. */
  measure(dt) {
    if (!this.auto || document.hidden) return;
    if (this.cooldown > 0) { this.cooldown -= dt; return; }
    this.samples.push(dt);
    if (this.samples.length < 150) return;
    const sorted = [...this.samples].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    this.samples = [];
    if (1 / median < 42 && this.level !== 'baja') {
      this.level = ORDER[ORDER.indexOf(this.level) + 1];
      localStorage.setItem(KEY + '.auto', this.level);
      this.cooldown = 3;
      this.onChange?.(this.settings);
    }
  }
}
