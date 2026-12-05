// Choques en 2D (vista desde arriba): el auto son dos círculos (trompa y cola),
// los objetos del escenario son círculos con altura. Simple, barato y estable.

const CAR_R = 1.15; // radio máximo de cada círculo del auto (el truck; el R12 es más chico)
const CAR_OFF = 1.35; // distancia de cada círculo al centro (si el auto no trae ficha)
// Círculos del auto según su ficha: [adelante, atrás] y radio.
const circles = (car) => { const S = car.spec; return S ? [S.colF, S.colR, S.carR] : [CAR_OFF, -CAR_OFF, CAR_R]; };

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

  /** opts: { breakable, mesh, idx, spikes (pincha), trip (muro bajo que hace volcar) } — si mesh/idx están, el choque sólo cuenta mientras esa
   *  instancia sea visible (en calidad baja se muestran menos objetos). */
  add(x, z, r, h, opts = {}) {
    const c = { x, z, r, top: this.terrain.heightAt(x, z) + h, spikes: !!opts.spikes, trip: !!opts.trip, breakable: opts.breakable || null, mesh: opts.mesh || null, idx: opts.idx ?? 0, down: false };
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
    const [oF, oR, carR] = circles(sim);
    for (let s = -1; s <= 1; s += 2) {
      const off = s > 0 ? oF : oR;
      const cx = sim.pos.x + sx * off, cz = sim.pos.z + sz * off;
      const b = this.grid.get(this.key(Math.floor(cx / this.cell), Math.floor(cz / this.cell)));
      if (!b) continue;
      for (const c of b) {
        if (c.down || sim.pos.y > c.top || (c.mesh && c.idx >= c.mesh.count)) continue;
        const dx = cx - c.x, dz = cz - c.z;
        const minD = c.r + carR;
        const d2 = dx * dx + dz * dz;
        if (d2 >= minD * minD) continue;
        const d = Math.sqrt(d2) || 0.001;
        const nx = dx / d, nz = dz / d;
        if (c.spikes) { sim.spikeHit?.(s > 0); continue; } // banda de clavos: se pasa por arriba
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
          if (c.trip) sim.curbTrip?.(nx, nz, -vn); // muro bajo: las ruedas pegan abajo y el auto rola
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
  const [aF, aR, aRad] = circles(me), [bF, bR, bRad] = circles(other);
  let best = 0, nx = 0, nz = 0, side = 0;
  for (let i = -1; i <= 1; i += 2) {
    const oa = i > 0 ? aF : aR;
    const px = me.pos.x + ax * oa, pz = me.pos.z + az * oa;
    for (let j = -1; j <= 1; j += 2) {
      const ob = j > 0 ? bF : bR;
      const qx = other.pos.x + bx * ob, qz = other.pos.z + bz * ob;
      const dx = px - qx, dz = pz - qz;
      const d = Math.hypot(dx, dz);
      const pen = aRad + bRad - d;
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
  // impulso con restitución 0.35, repartido según las masas (el truck pesa más del doble que el R12)
  const mA = me.spec?.mass ?? 2400, mB = other.spec?.mass ?? 2400;
  const j = -vn * (mB / (mA + mB)) * (1 + 0.35);
  me.vel.x += nx * j;
  me.vel.z += nz * j;
  me.yawRate += (ax * nz - az * nx) * j * 0.08 * side;
  // Lo que rompe es el cambio de velocidad de cada uno: el liviano se lleva la peor parte
  // (con masas iguales queda igual que antes). Entre autos daña menos, para que no convenga chocar a propósito.
  me.applyImpact?.(nx, nz, -vn * ((2 * mB) / (mA + mB)), 0.6);
  me.rollImpulse?.(nx, nz, -vn * 0.7);
  return -vn;
}
