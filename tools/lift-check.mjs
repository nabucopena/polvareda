// Transferencia de carga y rebajes: qué hace la cola de cada auto (node tools/lift-check.mjs)
// 1) En curva cerca del límite: seguir acelerando, levantar el pie o frenar suave.
// 2) Rebajar de 3ª a 2ª a lo bruto vs con punta-taco (toque de acelerador), en asfalto y en tierra.
import * as THREE from 'three';
import { CarSim } from '../src/carSim.js';
import { R12, P504 } from '../src/vehicles.js';

const mkT = (grip, kind) => ({ heightAt: () => 0, normalAt: (x, z, n) => (n || new THREE.Vector3()).set(0, 1, 0), roadAt: () => grip, surfaceAt: () => ({ grip, kind, drag: 0, visc: 0 }), limits: { minX: -1e5, maxX: 1e5, minZ: -1e5, maxZ: 1e5 } });
const inp = (o) => Object.assign({ throttle: 0, brake: 0, pedal: 0, steer: 0, handbrake: false, noReverse: false }, o);
const dt = 1 / 120;

function car(spec, T, gear, kmh) {
  const s = new CarSim(T, spec); s.manual = true; s.setSpec(spec); s.reset(0, 0, 0); s.gear = gear;
  s.vel.set(0, 0, kmh / 3.6); s.forwardSpeed = kmh / 3.6;
  return s;
}
// deriva: ángulo entre hacia dónde apunta y hacia dónde va (grados, + = cola afuera)
const slip = (s) => { const f = new THREE.Vector3(Math.sin(s.yaw), 0, Math.cos(s.yaw)); const v = s.vel.clone().setY(0); const a = Math.atan2(f.clone().cross(v).y, f.dot(v)); return (a * 180) / Math.PI; };

for (const spec of [R12, P504]) {
  console.log(`\n== ${spec.id} ==`);
  // volante para quedar a ~80 % del agarre en la curva (cada auto tiene otra dirección)
  const want = (T, kmh) => (Number(process.env.GRIP) || 0.8) * spec.latMu * Math.pow(T.roadAt(), 0.7) * 9.81 / (kmh / 3.6);
  const steerFor = (T, kmh) => { let lo = 0, hi = 1; for (let k = 0; k < 14; k++) { const m = (lo + hi) / 2; const s = car(spec, T, 3, kmh); for (let i = 0; i < 360; i++) s.step(dt, inp({ throttle: 0.55, steer: m })); if (Math.abs(s.yawRate) < want(T, kmh)) lo = m; else hi = m; } return lo; };
  for (const [label, T, kmh] of [['asfalto', mkT(1, 'asfalto'), 70], ['tierra', mkT(0.62, 'camino'), 55]]) {
    const steer = steerFor(T, kmh);
    for (const act of ['sigue acelerando', 'levanta el pie', 'frena suave']) {
      const s = car(spec, T, 3, kmh);
      // entra a la curva manteniendo velocidad
      for (let i = 0; i < 360; i++) s.step(dt, inp({ throttle: 0.55, steer }));
      const y0 = s.yawRate, ov0 = s.rearOver;
      let maxOver = 0, maxSlip = 0;
      for (let i = 0; i < 120; i++) {
        const o = act === 'sigue acelerando' ? { throttle: 0.55, steer } : act === 'levanta el pie' ? { throttle: 0, steer } : { throttle: 0, brake: 0.35, pedal: 0.35, steer };
        s.step(dt, inp(o));
        maxOver = Math.max(maxOver, s.rearOver); maxSlip = Math.max(maxSlip, Math.abs(slip(s)));
      }
      console.log(`${label} ${kmh} km/h, ${act.padEnd(16)}: giro ${y0.toFixed(2)}→${s.yawRate.toFixed(2)} rad/s · cola afuera máx ${maxOver.toFixed(2)} (antes ${ov0.toFixed(2)}) · deriva máx ${maxSlip.toFixed(1)}°`);
    }
  }
  for (const [label, T] of [['asfalto', mkT(1, 'asfalto')], ['tierra', mkT(0.62, 'camino')]]) for (const [g, kmh] of [[3, 70], [3, 95], [2, 55]]) {
    for (const blip of [false, true]) {
      const s = car(spec, T, g, kmh);
      for (let i = 0; i < 60; i++) s.step(dt, inp({}));
      const v0 = s.forwardSpeed; s.shift(-1);
      let maxSpin = 0, maxDec = 0, prev = s.forwardSpeed;
      for (let i = 0; i < 120; i++) {
        s.step(dt, inp({ throttle: blip && s.shiftT > 0 ? 0.6 : 0 }));
        maxSpin = Math.max(maxSpin, s.spin); maxDec = Math.max(maxDec, (prev - s.forwardSpeed) / dt); prev = s.forwardSpeed;
      }
      console.log(`rebaje ${g}ª→${g - 1}ª a ${kmh} km/h en ${label}${blip ? ' con punta-taco' : ' a lo bruto  '}: retiene hasta ${(maxDec / 9.81).toFixed(2)} g · patinan ${maxSpin.toFixed(2)} · pierde ${((v0 - s.forwardSpeed) * 3.6).toFixed(1)} km/h en 1 s`);
    }
  }
}
