// Público (node tools/crowd-check.mjs): ¿alguien se mete al camino o queda debajo de un auto?
// Camino recto a lo largo de z, 8 m de ancho (|x| < 4). Gente a la derecha (x < 0) a 3–7 m del borde.
import { Crowd } from '../src/crowd.js';
const scene = { add() {}, remove() {} };
const camera = { position: { x: 0, z: 0 } };
const mk = () => {
  const c = new Crowd(scene); c.terrain = { heightAt: () => 0 };
  for (let k = 0; k < 8; k++) {
    const hx = -(7 + (k % 4)), hz = -10 + k * 3;
    c.people.push({ hx, hz, x: hx, z: hz, nx: -1, nz: 0, ax: 0, az: 1, face: Math.PI / 2, yaw: Math.PI / 2, state: 'idle', tx: 0, tz: 0, scared: 0, cheer: 0, phase: 0, seed: k + 1, mesh: null });
  }
  return c;
};
const car = (x, z, vx, vz) => ({ pos: { x, z }, vel: { x: vx, z: vz }, yaw: Math.atan2(vx, vz) });
function run(name, cars, steps = 600, turn = null) {
  const c = mk(), dt = 1 / 60;
  let minD = Infinity, inRoad = 0;
  for (let i = 0; i < steps; i++) {
    for (const k of cars) { if (turn) turn(k, i * dt); k.pos.x += k.vel.x * dt; k.pos.z += k.vel.z * dt; k.yaw = Math.atan2(k.vel.x, k.vel.z); }
    c.update(dt, camera, cars);
    for (const p of c.people) {
      if (p.x > -4) inRoad++;
      for (const k of cars) {
        const fx = Math.sin(k.yaw), fz = Math.cos(k.yaw), rx = p.x - k.pos.x, rz = p.z - k.pos.z;
        const u = Math.max(-2.2, Math.min(2.2, rx * fx + rz * fz));
        minD = Math.min(minD, Math.hypot(rx - fx * u, rz - fz * u));
      }
    }
  }
  const home = c.people.filter((p) => p.state === 'idle').length;
  console.log(`${name.padEnd(46)} más cerca de una carrocería: ${minD.toFixed(2)} m · cuadros en el camino: ${inRoad} · de vuelta en su lugar: ${home}/8`);
}
run('pasa por el camino a 100 km/h', [car(0, -120, 0, 28)]);
run('pasa por el borde derecho a 100 km/h', [car(-3, -120, 0, 28)]);
run('se sale y va derecho a la gente a 80 km/h', [car(0, -60, -6, 21)]);
run('pasa por afuera de la gente (más allá) a 80', [car(-14, -80, 0, 22)]);
run('cruzado, derrapando hacia afuera a 70', [car(2, -50, -10, 17)]);
run('tres autos seguidos a 1 s, por el borde', [car(-2, -100, 0, 25), car(-1, -125, 0, 25), car(-3, -150, 0, 25)], 900);
run('tres autos, el del medio se sale hacia ellos', [car(0, -100, 0, 25), car(0, -125, -5, 24), car(1, -150, 0, 25)], 900);
const aim = (x0, z0, tx, tz, v) => { const L = Math.hypot(tx - x0, tz - z0); return car(x0, z0, ((tx - x0) / L) * v, ((tz - z0) / L) * v); };
run('apuntado a una persona desde el camino a 80', [aim(0, -40, -9, -4, 22)]);
run('apuntado a una persona desde el camino a 120', [aim(2, -60, -8, 2, 33)]);
run('apuntado de frente al grupo, desde afuera', [aim(-9, -70, -9, 0, 22)]);
run('apuntado en diagonal desde atrás de la gente', [aim(-30, -30, -8, 5, 20)]);
run('tres autos apuntados al grupo uno detrás del otro', [aim(0, -40, -9, -4, 22), aim(0, -65, -8, 2, 22), aim(0, -90, -10, 8, 22)], 900);
