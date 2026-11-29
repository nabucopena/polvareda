// Teclado + joystick (Gamepad API). Produce un objeto de entrada simple,
// el mismo formato que en el futuro se enviará al servidor.

const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

export class Input {
  constructor() {
    this.down = new Set();
    this.pressed = new Set();
    this.state = { throttle: 0, brake: 0, steer: 0, handbrake: false };
    this.padPrev = {};
    this.onFirstInput = null;
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return; // escribiendo el nombre, no manejando
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      this.onFirstInput?.();
    });
    addEventListener('keyup', (e) => this.down.delete(e.code));
    addEventListener('blur', () => this.down.clear());
    addEventListener('pointerdown', () => this.onFirstInput?.());
  }

  poll() {
    const d = this.down;
    let throttle = d.has('KeyW') || d.has('ArrowUp') ? 1 : 0;
    let brake = d.has('KeyS') || d.has('ArrowDown') ? 1 : 0;
    let steer = (d.has('KeyD') || d.has('ArrowRight') ? 1 : 0) - (d.has('KeyA') || d.has('ArrowLeft') ? 1 : 0);
    let handbrake = d.has('Space');

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p) continue;
      const ax = p.axes[0] || 0;
      if (Math.abs(ax) > 0.12) steer = Math.sign(ax) * (Math.abs(ax) - 0.12) / 0.88;
      throttle = Math.max(throttle, p.buttons[7]?.value || 0);
      brake = Math.max(brake, p.buttons[6]?.value || 0);
      handbrake = handbrake || !!p.buttons[0]?.pressed;
      const edge = (btn, code) => {
        const now = !!p.buttons[btn]?.pressed;
        const k = p.index + ':' + btn;
        if (now && !this.padPrev[k]) { this.pressed.add(code); this.onFirstInput?.(); }
        this.padPrev[k] = now;
      };
      edge(9, 'Enter');
      edge(3, 'KeyR');
      edge(2, 'KeyC');
      if (throttle > 0.1) this.onFirstInput?.();
    }
    Object.assign(this.state, { throttle, brake, steer, handbrake });
    return this.state;
  }

  wasPressed(code) {
    return this.pressed.has(code);
  }

  endFrame() {
    this.pressed.clear();
  }
}
