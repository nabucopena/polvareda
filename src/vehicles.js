// Fichas de los vehículos: todo lo que distingue a uno de otro en la física, el dibujo y la cámara.
// La física (carSim.js) lee estos valores; el trophy truck conserva los de siempre.

export const TRUCK = {
  id: 'truck',
  name: 'Trophy truck',
  model: 'truck',
  mass: 2400, // kg (choques entre autos)
  // Gravedad real (9,81) como todo el juego. Para que siga andando igual que con la gravedad
  // "arcade" de antes (24), la suspensión, el balanceo y el vuelco están compensados abajo.
  gH: 9.81,
  // Suspensión
  axleF: 1.75, axleR: 1.75, // distancia de cada eje al centro de gravedad (m)
  track: 1.2, // medio ancho de trocha (posición lateral de las ruedas, m)
  frontFrac: 0.5, // parte del peso sobre el eje delantero
  // resorte ~1,3 Hz (antes 1,6 con la gravedad de 24: un poco más blanda, como pidió) y recorrido largo
  sag: 0.15, travel: 0.72, bump: 260, dampC: 1.3, dampR: 1.95,
  pitchI: 1.7, rollSI: 0.72, longTransfer: 0.35, latTransfer: 0.69,
  // Vuelco: centro de gravedad alto, trocha ancha -> vuelca pasando ~46°
  cgH: 1.15, halfW: 1.2, rollI: 1.25, tripG: 2.7,
  // Motor y frenos "arcade" (m/s²). Reversa hasta 30 km/h.
  engine: 19, brake: 34, reverse: 6, maxReverse: 8.3, aero: 0.0035,
  // Dirección
  wheelbase: 3.0, steerMax: [0.6, 0.13], latLimit: 19.5, grip: 7, airSteer: 1.1,
  wheelR: 0.58, flatDrop: 0.12,
  // Choques: dos círculos (trompa y cola)
  carR: 1.15, colF: 1.35, colR: -1.35,
  // Cámara de cabina (en coordenadas del auto) y punto al que mira
  eye: [0, 2.08, 1.32], look: [0, 1.2, 22],
  roof: 2.35, hood: [0, 1.7, 1.9], // techo (para el piloto que empuja) y capó (humo del motor)
};

/**
 * Renault 12 TS argentino (IKA-Renault, Santa Isabel, 1977–1994), con los datos de época:
 * - Motor 1397 cc (76 × 77 mm), 90 CV SAE / 74 CV DIN a 5500 rpm, 125 Nm a 3500 rpm, Solex 34 EIES.
 * - Tracción delantera, motor longitudinal por delante del eje. Caja manual de 4:
 *   3,61 · 2,26 · 1,48 · 1,03 · reversa 3,07 · diferencial 3,77. Cubiertas 155 SR 13.
 * - 922 kg; distancia entre ejes 2441 mm; trochas 1312 mm; largo 4375, ancho 1635, alto 1435 mm.
 * - Adelante independiente con resortes y barra estabilizadora; atrás eje rígido con resortes y barra.
 *   Frenos: discos de 238 mm adelante, tambores atrás, sin servo ni ABS. Dirección a cremallera.
 * - Parabrisas-Corsa (julio 1977): 0–100 km/h en 15,3 s; 1000 m en 36 s; máxima 149,7 km/h;
 *   de 120 km/h a 0 en 76,1 m. "Se va de trompa" en curva, levantando el pie se cruza la cola y se
 *   lleva de costado; muy cómodo en pozos y buena tracción en tierra para ser de tracción delantera.
 * - Dirección a cremallera sin asistencia, 3,5 vueltas de tope a tope; diámetro de giro 10,7 m
 *   (Shannons / Unique Cars, prueba del R12 australiano, misma carrocería y tren delantero).
 */
export const R12 = {
  id: 'r12',
  name: 'Renault 12 TS',
  model: 'r12',
  mass: 1000, // 922 kg + piloto
  gH: 9.81, // gravedad real para lo horizontal: sube la Cuesta como uno de verdad
  // Motor adelante: 60 % del peso en el eje delantero. Centro de gravedad a 0,98 m del eje
  // delantero y 1,46 m del trasero (2,44 m entre ejes).
  axleF: 0.98, axleR: 1.46, track: 0.656, frontFrac: 0.6,
  // Suspensión blanda y de buen recorrido (famosa por cómoda), amortiguada suave: flota y se inclina.
  // Con gravedad real: ~1,2 Hz (blanda, de auto cómodo), ~5° de inclinación doblando al límite y
  // ~2,5° de cabeceo frenando fuerte (las barras estabilizadoras frenan el balanceo).
  sag: 0.17, travel: 0.33, bump: 220, dampC: 1.25, dampR: 1.9,
  pitchI: 1.6, rollSI: 0.45, longTransfer: 0.5, latTransfer: 0.3,
  // Vuelco: centro de gravedad a 0,53 m, media trocha 0,656 m -> vuelca pasando ~51°.
  // Inercia de rolido sobre las ruedas de un costado (m²): (ancho² + alto²)/12 + trocha/2² + altura CG².
  cgH: 0.53, halfW: 0.656, rollI: 1.1, tripG: 2.4,
  dig: 1, // derrapando de costado en tierra se clava y puede volcar
  rigidRear: true, // atrás, eje rígido (las dos ruedas unidas)
  flatDrop: 0.075, // cuánto baja una esquina con la cubierta pinchada (155 SR 13)
  // Motor, caja y frenos reales (ver drive). Reversa hasta 25 km/h (como la maneja una persona).
  engine: 0, brake: 0, reverse: 0, maxReverse: 7, aero: 0,
  wheelbase: 2.44,
  steerMaxAngle: 0.44, // rad en las ruedas (~25°): giro de 10,7 m. Con 630° de volante: relación ~25:1
  // Volante: 3,5 vueltas de tope a tope; a mano se gira ~1,6 vueltas por segundo (en movimiento),
  // ~1 vuelta/s parado (pesa), y al soltarlo vuelve a ~2 vueltas/s.
  steerWheel: { turns: 3.5, rate: 580, rateBack: 720, parked: 0.6 },
  understeer: 0.0075, // rad por m/s² de aceleración lateral (≈ 4°/g): subvirador, como todo tracción delantera
  latMu: 0.8, // agarre de las cubiertas en asfalto (en g)
  grip: 6, airSteer: 0.4,
  wheelR: 0.285,
  drive: {
    fwd: true,
    gears: [3.61, 2.26, 1.48, 1.03], reverseRatio: 3.07, final: 3.77,
    // par motor (Nm) según rpm
    torque: [[800, 70], [1500, 92], [2500, 112], [3500, 125], [4500, 116], [5500, 94.5], [6000, 84], [6300, 70]],
    idle: 850, redline: 6200, upshift: 5900, downshift: 2600, launch: 2600, shiftTime: 0.45,
    eff: 0.88, // pérdidas de la transmisión
    roll: 0.15, // resistencia a la rodadura en asfalto (m/s²)
    aero: 0.00052, // ½·ρ·Cd·A / m
    offroad: 0.25, // cuánto lo frena el suelo blando, comparado con el truck (cubiertas finitas: se hunde menos)
    brakeMu: 0.70, // frena con todo el agarre (76 m desde 120 km/h)
    dragTorque: 15, dragPerRpm: 0.004, // freno motor: par que resiste el motor al soltar (Nm)
  },
  carR: 0.82, colF: 0.95, colR: -1.65,
  eye: [0.36, 1.17, -0.66], look: [0.36, 0.9, 22],
  roof: 1.42, hood: [0, 0.95, 1.35],
};

export const VEHICLES = [TRUCK, R12];
export const vehicleById = (id) => VEHICLES.find((v) => v.id === id) || TRUCK;
