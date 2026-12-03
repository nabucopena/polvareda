// Choques en 2D (vista desde arriba): el auto son dos círculos (trompa y cola),
// los objetos del escenario son círculos con altura. Simple, barato y estable.

const CAR_R = 1.15; // radio de cada círculo del auto
const CAR_OFF = 1.35; // distancia de cada círculo al centro

export class Colliders {
  constructor(terrain) {
    this.terrain = terrain;
    this.cell = 8;
    this.grid = new Map();
    this.breakables = []; // estacas: se voltean al pisarlas
    this.onBreak = null;
    this.onHit = null; // (intensidad) para sacudir la cámara / sonido
  }

  key(cx, cz) {
    return (cx + 500) * 1000 + (cz + 500);
  }

  /** opts: { breakable, mesh, idx } — si mesh/idx están, el choque sólo cuenta mientras esa
   *  instancia sea visible (en calidad baja se muestran menos objetos). */
  add(x, z, r, h, opts = {}) {
    const c = { x, z, r, top: this.terrain.heightAt(x, z) + h, breakable: opts.breakable || null, mesh: opts.mesh || null, idx: opts.idx ?? 0, down: false };
    if (c.breakable && c.breakable.kind !== 'stone') this.breakables.push(c);
    const cs = this.cell;
    // Se registra en todas las celdas que toca su radio + el radio del auto: así basta con
    // mirar la celda donde está el centro de cada círculo del auto.
    const R = r + CAR_R;
    const x0 = Math.floor((x - R) / cs), x1 = Math.floor((x + R) / cs);
    const z0 = Math.floor((z - R) / cs), z1 = Math.floor((z + R) / cs);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const k = this.key(i, j);
      let b = this.grid.get(k);
      if (!b) this.grid.set(k, (b = []));
      b.push(c);
    }
    return c;
  }

  /** Resuelve los choques del auto `sim` contra el escenario. */
  resolve(sim) {
    const sx = Math.sin(sim.yaw), sz = Math.cos(sim.yaw);
    let hit = 0;
    for (let s = -1; s <= 1; s += 2) {
      const cx = sim.pos.x + sx * CAR_OFF * s, cz = sim.pos.z + sz * CAR_OFF * s;
      const b = this.grid.get(this.key(Math.floor(cx / this.cell), Math.floor(cz / this.cell)));
      if (!b) continue;
      for (const c of b) {
        if (c.down || sim.pos.y > c.top || (c.mesh && c.idx >= c.mesh.count)) continue;
        const dx = cx - c.x, dz = cz - c.z;
        const minD = c.r + CAR_R;
        const d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2) || 0.001;
        const nx = dx / d, nz = dz / d;
        if (c.breakable?.kind === 'stone') { sim.stoneHit?.(c, c.breakable.size); continue; } // se pisa, no se mueve
        if (c.breakable) {
          c.down = true;
          if (c.breakable.kind === 'plant') sim.plantHit?.(c.breakable.harm ?? 1); // planta chica: se aplasta, daña las ruedas
          else { sim.vel.x *= 0.96; sim.vel.z *= 0.96; } // estaca
          this.onBreak?.(c, sim);
          continue;
        }
        sim.pos.x += nx * (minD - d);
        sim.pos.z += nz * (minD - d);
        const vn = sim.vel.x * nx + sim.vel.z * nz;
        if (vn < 0) {
          sim.vel.x -= nx * vn * 1.35; // rebote suave
          sim.vel.z -= nz * vn * 1.35;
          sim.vel.x *= 0.85; // pérdida por el golpe
          sim.vel.z *= 0.85;
          // Golpe descentrado: hace girar el auto.
          const side = sx * nz - sz * nx;
          sim.yawRate += side * -vn * 0.12 * s;
          sim.applyImpact?.(nx, nz, -vn);
          sim.rollImpulse?.(nx, nz, -vn);
          hit = Math.max(hit, -vn);
        }
      }
    }
    if (hit > 2) this.onHit?.(hit);
  }
}

/**
 * Choque entre el auto propio y otro auto (remoto). Cada jugador resuelve SU auto contra los
 * demás; como el otro hace lo mismo del otro lado, el resultado es simétrico (masas iguales).
 * Devuelve la intensidad del golpe (0 si no hubo).
 */
export function collideCars(me, other) {
  if (Math.abs(me.pos.y - other.pos.y) > 1.8) return 0;
  const dxc = me.pos.x - other.pos.x, dzc = me.pos.z - other.pos.z;
  if (dxc * dxc + dzc * dzc > 36) return 0;
  const ax = Math.sin(me.yaw), az = Math.cos(me.yaw);
  const bx = Math.sin(other.yaw), bz = Math.cos(other.yaw);
  let best = 0, nx = 0, nz = 0, side = 0;
  for (let i = -1; i <= 1; i += 2) {
    const px = me.pos.x + ax * CAR_OFF * i, pz = me.pos.z + az * CAR_OFF * i;
    for (let j = -1; j <= 1; j += 2) {
      const qx = other.pos.x + bx * CAR_OFF * j, qz = other.pos.z + bz * CAR_OFF * j;
      const dx = px - qx, dz = pz - qz;
      const d = Math.hypot(dx, dz);
      const pen = 2 * CAR_R - d;
      if (pen > best) {
        best = pen;
        nx = d > 1e-3 ? dx / d : 1;
        nz = d > 1e-3 ? dz / d : 0;
        side = i;
      }
    }
  }
  if (best <= 0) return 0;
  me.pos.x += nx * best * 0.5;
  me.pos.z += nz * best * 0.5;
  const rvx = me.vel.x - other.vel.x, rvz = me.vel.z - other.vel.z;
  const vn = rvx * nx + rvz * nz;
  if (vn >= 0) return 0;
  const j = -vn * 0.5 * (1 + 0.35); // impulso con masas iguales y restitución 0.35
  me.vel.x += nx * j;
  me.vel.z += nz * j;
  me.yawRate += (ax * nz - az * nx) * j * 0.08 * side;
  me.applyImpact?.(nx, nz, -vn, 0.6); // entre autos daña menos (para que no convenga chocar a propósito)
  me.rollImpulse?.(nx, nz, -vn * 0.7);
  return -vn;
}
