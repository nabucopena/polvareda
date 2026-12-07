// Teclado + joystick (Gamepad API). Produce un objeto de entrada simple.
// Las teclas son configurables: cada acción tiene una lista de teclas (KeyboardEvent.code), que se
// guarda en el navegador. Esc (menú) y Enter quedan fijas.

export const ACTIONS = [
  { id: 'throttle', group: 'Manejo', label: 'Acelerar', keys: ['KeyW', 'ArrowUp'] },
  { id: 'reverse', group: 'Manejo', label: 'Frenar / reversa (en las manuales no hace nada; en el Dodge automático sólo frena)', keys: ['KeyS', 'ArrowDown'] },
  { id: 'brake', group: 'Manejo', label: 'Freno de pedal (sólo frena, nunca pone reversa)', keys: ['Space'] },
  { id: 'handbrake', group: 'Manejo', label: 'Freno de mano (traba las ruedas de atrás)', keys: ['KeyB'] },
  { id: 'left', group: 'Manejo', label: 'Doblar a la izquierda', keys: ['KeyA', 'ArrowLeft'] },
  { id: 'right', group: 'Manejo', label: 'Doblar a la derecha', keys: ['KeyD', 'ArrowRight'] },
  { id: 'ignition', group: 'Auto', label: 'Llave: apagar el motor / arrancar', keys: ['KeyI'] },
  { id: 'horn', group: 'Auto', label: 'Bocina', keys: ['KeyF'] },
  { id: 'spare', group: 'Auto', label: 'Poner el auxilio (parado, con una rueda pinchada)', keys: ['KeyU'] },
  { id: 'water', group: 'Auto', label: 'Echarle agua al motor recalentado (parado; un bidón, se recarga en boxes)', keys: ['KeyO'] },
  { id: 'wipers', group: 'Auto', label: 'Limpiaparabrisas: apagado → lento → rápido', keys: ['KeyJ'] },
  { id: 'aux', group: 'Auto', label: 'Luces auxiliares (las de rally de cada auto)', keys: ['KeyG'] },
  { id: 'shiftUp', group: 'Caja manual (autos de época)', label: 'Subir un cambio (R → N → 1ª … última)', keys: ['KeyE'] },
  { id: 'shiftDown', group: 'Caja manual (autos de época)', label: 'Bajar un cambio', keys: ['KeyQ'] },
  { id: 'diff', group: 'Tracción (Niva, Unimog)', label: 'Niva: central libre → trabado → con reductora (parado). Unimog: 4x2 → 4x4 → 4x4 con bloqueos', keys: ['KeyY'] },
  { id: 'lights', group: 'Luces', label: 'Luces: apagadas → posición → bajas', keys: ['KeyL'] },
  { id: 'high', group: 'Luces', label: 'Altas (se suman a las bajas)', keys: ['KeyK'] },
  { id: 'signalL', group: 'Luces', label: 'Guiño izquierdo (se corta solo al enderezar)', keys: ['KeyZ'] },
  { id: 'signalR', group: 'Luces', label: 'Guiño derecho', keys: ['KeyX'] },
  { id: 'hazard', group: 'Luces', label: 'Balizas', keys: ['KeyH'] },
  { id: 'notes', group: 'Juego', label: 'Copiloto: carteles con las curvas que vienen', keys: ['KeyN'] },
  { id: 'reset', group: 'Juego', label: 'Empujar el auto volcado', keys: ['KeyR'] },
  { id: 'camera', group: 'Juego', label: 'Cambiar cámara', keys: ['KeyC'] },
  { id: 'mirror', group: 'Juego', label: 'Espejo: sólo en cabina → siempre → apagado', keys: ['KeyV'] },
  { id: 'assist', group: 'Juego', label: 'Autocorrección en rectas', keys: ['KeyT'] },
  { id: 'sound', group: 'Juego', label: 'Sonido', keys: ['KeyM'] },
  { id: 'quality', group: 'Juego', label: 'Calidad gráfica', keys: ['KeyP'] },
  { id: 'netinfo', group: 'Juego', label: 'Panel de red (multijugador): ping, pérdida y cómo te llega cada jugador', keys: ['F3'] },
];
const STORE = 'polvareda.keys';

/** Nombre corto y legible de una tecla. */
export function keyName(code) {
  if (!code) return '—';
  const named = { Space: 'Espacio', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', ShiftLeft: 'Shift izq.', ShiftRight: 'Shift der.', ControlLeft: 'Ctrl izq.', ControlRight: 'Ctrl der.', AltLeft: 'Alt izq.', AltRight: 'Alt der.', Enter: 'Enter', Tab: 'Tab', Backspace: 'Borrar' };
  if (named[code]) return named[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return 'Num ' + code.slice(6);
  return code;
}

export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set();
    this.state = { throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: false };
    this.padPrev = {};
    this.onFirstInput = null;
    this.capture = null; // (code) => void mientras se elige una tecla nueva
    this.loadBindings();
    addEventListener('keydown', (e) => {
      if (this.capture) { e.preventDefault(); const f = this.capture; this.capture = null; f(e.code); return; }
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return; // escribiendo, no manejando
      if (this.gameKeys.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      this.onFirstInput?.();
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    addEventListener('pointerdown', () => this.onFirstInput?.());
  }

  loadBindings() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { saved = {}; }
    this.bindings = {};
    for (const a of ACTIONS) if (Array.isArray(saved[a.id])) this.bindings[a.id] = saved[a.id].filter((k) => typeof k === 'string').slice(0, 2);
    // acciones nuevas (o nunca guardadas): sus teclas de siempre, salvo las que ya usa otra acción
    const used = new Set(Object.values(this.bindings).flat());
    for (const a of ACTIONS) if (!this.bindings[a.id]) this.bindings[a.id] = a.keys.filter((k) => !used.has(k));
    this.refreshGameKeys();
  }

  saveBindings() {
    localStorage.setItem(STORE, JSON.stringify(this.bindings));
    this.refreshGameKeys();
  }

  resetBindings() {
    for (const a of ACTIONS) this.bindings[a.id] = a.keys.slice();
    this.saveBindings();
  }

  /** Asigna `code` a la acción (en el lugar `slot` 0 o 1) y se la saca a cualquier otra acción. */
  bind(id, slot, code) {
    for (const k in this.bindings) this.bindings[k] = this.bindings[k].map((c) => (c === code ? null : c));
    const list = this.bindings[id];
    list[slot] = code;
    for (const k in this.bindings) this.bindings[k] = this.bindings[k].filter(Boolean);
    this.saveBindings();
  }

  refreshGameKeys() {
    // las teclas del juego no hacen scroll ni activan botones de la página
    this.gameKeys = new Set(Object.values(this.bindings).flat());
  }

  /** ¿Está apretada alguna tecla de la acción? */
  held(id) {
    return this.bindings[id].some((c) => this.down.has(c));
  }

  /** ¿Se apretó (recién) alguna tecla de la acción? */
  action(id) {
    return this.bindings[id].some((c) => this.pressed.has(c));
  }

  poll() {
    let throttle = this.held('throttle') ? 1 : 0;
    const rev = this.held('reverse'), pedal = this.held('brake');
    let brake = rev || pedal ? 1 : 0;
    let steer = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    let handbrake = this.held('handbrake');
    let noReverse = pedal && !rev; // el freno de pedal sólo frena: no pone marcha atrás
    let pedalIn = pedal ? 1 : 0; // sólo el freno de pedal (en caja manual es el único que frena)

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const ax = p.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steer = Math.sign(ax) * (Math.abs(ax) - 0.12) / 0.88;
      throttle = Math.max(throttle, p.buttons[7]?.value || 0);
      const lt = p.buttons[6]?.value || 0;
      if (lt > brake) { brake = lt; noReverse = false; }
      pedalIn = Math.max(pedalIn, lt);
      handbrake = handbrake || !!p.buttons[0]?.pressed;
      const edge = (btn, code) => {
        const now = !!p.buttons[btn]?.pressed;
        const k = p.index + ':' + btn;
        if (now && !this.padPrev[k]) { this.pressed.add(code); this.onFirstInput?.(); }
        this.padPrev[k] = now;
      };
      edge(9, 'Enter');
      edge(3, this.bindings.reset[0] || 'KeyR');
      edge(2, this.bindings.camera[0] || 'KeyC');
      if (throttle > 0.1) this.onFirstInput?.();
    }
    Object.assign(this.state, { throttle, brake, pedal: pedalIn, steer, handbrake, noReverse });
    return this.state;
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  endFrame() {
    this.pressed.clear();
  }
}
