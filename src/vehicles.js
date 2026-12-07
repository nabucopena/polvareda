// Fichas de los vehículos: todo lo que distingue a uno de otro en la física, el dibujo y la cámara.
// La física (carSim.js) lee estos valores; el trophy truck conserva los de siempre.

export const TRUCK = {
  id: 'truck',
  name: 'Trophy truck',
  model: 'truck',
  mass: 2400, // kg (choques entre autos)
  // Resistencia al daño (1 = normal): chasis de largueros y chapa gruesa; suspensión de camión
  tough: { body: 1.6, susp: 1.5 },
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
  // Monocasco común; el tren delantero aguanta bien el ripio (corría el Turismo Carretera / rally)
  tough: { body: 1.0, susp: 1.05 },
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
    displ: 1.397, // litros (rozamiento interno: calor a muchas vueltas)
    idle: 850, redline: 6200, upshift: 5900, downshift: 2600, launch: 2600, shiftTime: 0.45,
    eff: 0.88, // pérdidas de la transmisión
    roll: 0.15, // resistencia a la rodadura en asfalto (m/s²)
    aero: 0.00052, // ½·ρ·Cd·A / m
    offroad: 0.25, // cuánto lo frena el suelo blando, comparado con el truck (cubiertas finitas: se hunde menos)
    brakeMu: 0.70, // frena con todo el agarre (76 m desde 120 km/h)
  },
  carR: 0.82, colF: 0.95, colR: -1.65,
  eye: [0.36, 1.17, -0.66], look: [0.36, 0.9, 22],
  roof: 1.42, hood: [0, 0.95, 1.35],
};

/**
 * Peugeot 504 SL argentino (SAFRAR / Sevel, El Palomar), como el de la prueba de Corsa n.º 739
 * (julio de 1980, más de 10.000 km):
 * - Motor XN1: 1971 cc (88 × 81 mm), 96 CV SAE a 5000 rpm (unos 82 CV DIN), ~16,5 mkg a 3000 rpm,
 *   compresión 8,35:1, carburador Solex 34 EIES. Bloque de hierro, tapa de aluminio, cámaras hemisféricas.
 * - Motor adelante y TRACCIÓN TRASERA. Caja de 4 al piso (francesa): 3,55 · 2,10 · 1,36 · 1:1 ·
 *   reversa 3,63 · diferencial 9:35 (3,89). 30,62 km/h cada 1000 rpm en 4ª -> rueda de 0,316 m
 *   (cubiertas 165 × 380, Fate Maxiradial). En la prueba: 47 / 86 / 130 km/h a 6500 rpm en 1ª–3ª.
 * - Adelante McPherson con barra; atrás EJE RÍGIDO con resortes y barra ("zapatea el tren trasero").
 *   Discos adelante, tambores atrás. Dirección a cremallera, giro entre cordones de 5,20 m de radio.
 * - Ficha de fábrica: 2740 mm entre ejes, trochas 1420/1360 mm, largo 4490, ancho 1690, alto 1460 mm,
 *   ~1170 kg.
 * - Medido por Corsa: máxima 157,9 km/h; 0–100 en 14,43 s; 400 m en 20,05 s; 1000 m en 36,47 s;
 *   frenando: 60–0 en 25,6 m, 80–0 en 47,5, 100–0 en 65,5, 120–0 en 94,9 m. "El auto va siempre
 *   derecho, bien impostado"; dirección "muy suave y precisa"; algo lento pasando los 80 km/h.
 */
export const P504 = {
  id: 'p504',
  name: 'Peugeot 504 SL',
  model: 'p504',
  mass: 1250, // 1170 kg + piloto
  // Robusto: ganó el Safari y la Vuelta de Sudamérica; suspensión para caminos malos
  tough: { body: 1.2, susp: 1.3 },
  gH: 9.81,
  // Motor adelante, tracción atrás: 54 % del peso adelante. 2,74 m entre ejes.
  axleF: 1.26, axleR: 1.48, track: 0.70, frontFrac: 0.54,
  // Suspensión blanda y de mucho recorrido (el 504 ganó el Safari tres veces): flota, se inclina
  // algo más que el 12 y copia muy bien los pozos.
  sag: 0.18, travel: 0.36, bump: 230, dampC: 1.2, dampR: 1.85,
  pitchI: 1.75, rollSI: 0.5, longTransfer: 0.5, latTransfer: 0.32,
  // Vuelco: centro de gravedad a 0,55 m, media trocha 0,70 m
  cgH: 0.55, halfW: 0.70, rollI: 1.2, tripG: 2.4,
  dig: 1,
  rigidRear: true,
  flatDrop: 0.08,
  engine: 0, brake: 0, reverse: 0, maxReverse: 7, aero: 0,
  wheelbase: 2.74,
  steerMaxAngle: 0.49, // ~28° en las ruedas: unos 10,4 m de diámetro de giro (5,20 m de radio)
  // Volante grande, sin asistencia: 4 vueltas de tope a tope.
  steerWheel: { turns: 4, rate: 600, rateBack: 760, parked: 0.6 },
  understeer: 0.005, // apenas subvirador: con el motor adelante "va siempre derecho"
  latMu: 0.82, // cubiertas radiales 165 un poco más anchas que las del 12
  grip: 6, airSteer: 0.4,
  wheelR: 0.316,
  drive: {
    fwd: false, // tracción trasera
    gears: [3.55, 2.1, 1.36, 1.0], reverseRatio: 3.63, final: 3.89,
    // par neto (Nm): ~150 Nm entre 2500 y 3500 rpm (unos 82 CV DIN a 5000)
    torque: [[800, 100], [1500, 134], [2500, 160], [3000, 164], [4000, 156], [5000, 126], [5600, 106], [6200, 88], [6600, 70]],
    displ: 1.971, // litros (rozamiento interno: calor a muchas vueltas)
    idle: 800, redline: 6600, upshift: 6400, downshift: 2400, launch: 3000, shiftTime: 0.5,
    eff: 0.88,
    // inercia del motor y las ruedas, relativa al auto: rueda más grande y auto más pesado que el 12
    // (≈ 0,0025 · (1000·0,285²)/(1250·0,316²)), con un volante de motor de 2 litros algo más pesado
    inertia: 0.0019,
    roll: 0.15,
    aero: 0.00042, // Cd ~0,43, 1,95 m², 1250 kg
    offroad: 0.25,
    brakeMu: 0.57, // discos y tambores: ~64 m desde 100 km/h (Corsa midió 65,5)
    voice: { bright: 0.82, body: 1.15 }, // un 2 litros: más grave y más lleno que el 1.4 del 12
  },
  carR: 0.85, colF: 1.25, colR: -1.55,
  eye: [0.37, 1.18, -0.55], look: [0.37, 0.9, 22],
  roof: 1.45, hood: [0, 0.97, 1.6],
};

/**
 * Citroën 3CV argentino (Citroën Argentina, Barracas, 1969–1979): el 2CV con el motor de 602 cc.
 * Fuentes: citroenet.org.uk (tabla de los fabricados en Argentina), autoweb.com.ar, Wikipedia
 * (2CV y Dyane), ficha del 2CV6 de vandepeutte.com (pesos por eje), yellowgrey.com (cajas).
 * - Motor bóxer de 2 cilindros enfriado por aire, 602 cc (74 × 70), 8,5:1: 32 CV a 6750 rpm y
 *   4,2 mkg a 3500 (el 2CV6 francés: 29 ch DIN a 7000, 39 Nm a 3500). Tracción delantera.
 * - Caja de 4 (la del 2CV6): 5,203 · 2,657 · 1,786 · 1,316, diferencial 8:33 (4,125).
 *   La palanca sale del tablero. Cubiertas 125–135 × 15 (5.00 × 15): radio ~0,29 m.
 * - ~585 kg: 343 adelante y 242 atrás (59 % adelante: el motor cuelga delante del eje).
 *   2,40 m entre ejes, trochas 1,26 m, ancho 1,48, alto 1,60, Cd ~0,51.
 * - Suspensión: brazos empujados adelante y arrastrados atrás que tiran de un tubo con resortes,
 *   uno por lado: la rueda de adelante y la de atrás del MISMO lado comparten resorte. Copia los
 *   pozos como ninguno, cabecea y se inclina muchísimo (sin barra estabilizadora) pero agarra.
 * - Tambores en las 4, cremallera, 10,7 m de giro. Máxima ~110 km/h; 0–96 en ~31 s (Dyane 6).
 */
export const C3CV = {
  id: 'c3cv',
  name: 'Citroën 3CV',
  model: 'c3cv',
  mass: 665, // 585 kg + piloto
  // Chapa finísima y capota de lona: se abolla con nada. Pero la suspensión de brazos largos se
  // hizo para cruzar un campo arado: aguanta piedras, pozos y saltos como pocas.
  tough: { body: 0.65, susp: 1.35 },
  gH: 9.81,
  // 57 % del peso adelante con el piloto; 2,40 m entre ejes.
  axleF: 1.03, axleR: 1.37, track: 0.63, frontFrac: 0.57,
  // Muy blanda (~0,95 Hz) y de recorrido larguísimo; el resorte de cada lado es compartido entre
  // la rueda de adelante y la de atrás (interlink): cabecea frenando y se inclina en las curvas.
  sag: 0.28, travel: 0.46, bump: 160, dampC: 0.95, dampR: 1.45, interlink: 0.65,
  // (con brazos tirados el centro de rolido queda casi en el piso: toda la altura del centro de
  // gravedad hace palanca, por eso se inclina tanto más que el 12)
  pitchI: 1.3, rollSI: 0.38, longTransfer: 0.55, latTransfer: 0.5,
  // Vuelco: centro de gravedad a 0,56 m, media trocha 0,63 m. Se inclina mucho pero no vuelca fácil.
  cgH: 0.56, halfW: 0.63, rollI: 0.95, tripG: 2.4,
  dig: 0.8, // cubiertas finitas y altas: se clava menos de costado
  flatDrop: 0.07,
  engine: 0, brake: 0, reverse: 0, maxReverse: 6, aero: 0,
  wheelbase: 2.4,
  steerMaxAngle: 0.47, // ~27°: 10,7 m de diámetro de giro
  // Volante finito sin asistencia, dirección directa y liviana (auto liviano)
  steerWheel: { turns: 2.5, rate: 560, rateBack: 700, parked: 0.75 },
  understeer: 0.0095, // se va de trompa (motor colgado adelante, tracción delantera)
  latMu: 0.72, // cubiertas angostas 125/135
  grip: 6, airSteer: 0.4,
  wheelR: 0.29,
  drive: {
    fwd: true,
    airCooled: true, // no tiene radiador: el bidón no hace falta
    gears: [5.203, 2.657, 1.786, 1.316], reverseRatio: 5.203, final: 4.125,
    // par neto (Nm): ~38 Nm a 3500, ~22 kW a 6750
    torque: [[800, 23], [1500, 31], [2500, 37], [3500, 39.5], [4500, 38.5], [5500, 36], [6500, 32.5], [7000, 30], [7300, 23]],
    displ: 0.602, // litros (rozamiento interno: calor a muchas vueltas)
    idle: 850, redline: 7000, upshift: 6600, downshift: 3000, launch: 3200, shiftTime: 0.5,
    eff: 0.9, // caja y diferencial juntos, sin cardán
    // motor y volante chicos (~0,07 kg·m²) frente a 665 kg con ruedas de 0,29 m; con relaciones tan
    // cortas (21:1 en primera) igual pesa casi como medio auto más en primera
    inertia: 0.0012,
    roll: 0.17, // cubiertas finitas y altas
    aero: 0.00077, // ½·1,2·0,51·1,67 m² / 665 kg: el aire lo frena mucho
    offroad: 0.22,
    brakeMu: 0.6, // tambores en las 4 y cubiertas finitas
    voice: { bright: 1.15, body: 0.8, cyl: 2 }, // bóxer de dos: una explosión por vuelta, el "tac-tac" del 2CV
  },
  carR: 0.78, colF: 0.95, colR: -1.35,
  eye: [0.33, 1.28, -0.38], look: [0.33, 0.98, 22],
  roof: 1.58, hood: [0, 0.98, 1.5],
};

/**
 * Ford Falcon Sprint argentino (Ford Motor Argentina, General Pacheco), el de la prueba de Corsa
 * n.º 602 (diciembre de 1977, releída en testdelayer.com.ar), con la carrocería de 1978–81.
 * - Motor 221 (3.6): seis en línea, 3620 cc (93,47 × 87,88), 8,1:1, siete bancadas, Holley
 *   Argelite 2300 de doble boca: 166 HP a 4500 rpm, 31 mkg a 3000. "Muy elástico" desde 1500 rpm.
 * - Caja de 4 AL PISO: 2,85 · 2,02 · 1,35 · 1:1, reversa 2,85; diferencial 3,07. 37,91 km/h cada
 *   1000 rpm en 4ª -> rueda de 0,309 m (Fate radial 175 SR 14, llantas cromadas 14 × 5 JJ).
 *   Corsa la estiró a 5000 rpm: 71 / 110 / 164 km/h en 1ª–3ª.
 * - Adelante parrillas con espirales y barra; atrás EJE RÍGIDO con elásticos y SIN barra (la
 *   prueba lo marca como defecto: "zapatea" en el empedrado y la cola se desacomoda en curvas
 *   rápidas). Discos adelante con servo, tambores atrás: los mejores frenos de un Falcon.
 *   Dirección de sector y sinfín 19,9:1.
 * - 1281 kg en orden de marcha; 2,781 m entre ejes, trochas 1,412 / 1,384 m, largo 4,73, ancho
 *   1,79, alto 1,40 m.
 * - Medido por Corsa: máxima 179,6 km/h; 0–60 5,5 s, 0–100 10,8, 0–120 15,4, 0–140 20,3, 0–160
 *   28,5; 1000 m en 32,5 s; frenando 100–0 en 52,7 m y 140–0 en 113.
 */
export const FALCON = {
  id: 'falcon',
  name: 'Ford Falcon Sprint',
  model: 'falcon',
  mass: 1356, // 1281 kg + piloto
  // Chapa gruesa y paragolpes de hierro; el eje rígido con elásticos aguanta ("su fama para caminos
  // malos está bien ganada")
  tough: { body: 1.35, susp: 1.2 },
  gH: 9.81,
  // Seis en línea largo adelante, tracción atrás: ~55 % adelante. 2,78 m entre ejes.
  axleF: 1.25, axleR: 1.53, track: 0.7, frontFrac: 0.55,
  // Más firme que el De Luxe (barra adelante, radiales), pero atrás sin barra: la cola baila
  sag: 0.18, travel: 0.3, bump: 240, dampC: 1.1, dampR: 1.65,
  pitchI: 1.9, rollSI: 0.5, longTransfer: 0.55, latTransfer: 0.36,
  cgH: 0.55, halfW: 0.7, rollI: 1.25, tripG: 2.4,
  dig: 1,
  rigidRear: true, // eje rígido con elásticos
  flatDrop: 0.08,
  engine: 0, brake: 0, reverse: 0, maxReverse: 7, aero: 0,
  wheelbase: 2.78,
  steerMaxAngle: 0.49, // ~28°: ~11,8 m de giro
  // Dirección más directa que la del De Luxe (19,9:1): unas 3,6 vueltas
  steerWheel: { turns: 3.6, rate: 600, rateBack: 740, parked: 0.5 },
  understeer: 0.0065,
  latMu: 0.84, // radiales 175 SR 14
  grip: 6, airSteer: 0.4,
  wheelR: 0.309,
  drive: {
    fwd: false, // tracción trasera
    gears: [2.85, 2.02, 1.35, 1.0], reverseRatio: 2.85, final: 3.07,
    // par neto (Nm): ~285 entre 2500 y 3200 rpm (31 mkg a 3000), ~166 HP brutos a 4500
    torque: [[600, 175], [1200, 225], [2000, 255], [3000, 265], [3600, 252], [4200, 228], [4600, 205], [5000, 172], [5300, 135]],
    displ: 3.62,
    idle: 650, redline: 5000, upshift: 4900, downshift: 1700, launch: 2000, shiftTime: 0.45,
    eff: 0.9,
    inertia: 0.0016, // seis cilindros con volante pesado
    roll: 0.15,
    aero: 0.00043, // Cd ~0,47 × 2,05 m² / 1356 kg
    offroad: 0.25,
    brakeMu: 0.68, // discos con servo: 52,7 m de 100 a 0
    voice: { bright: 0.75, body: 1.3, cyl: 6 }, // el seis grande: grave y lleno
  },
  carR: 0.9, colF: 1.3, colR: -1.7,
  eye: [0.38, 1.13, -0.55], look: [0.38, 0.88, 22],
  roof: 1.4, hood: [0, 0.92, 1.7],
};

/**
 * Lada Niva 1600 (VAZ-2121), el que se vendió mucho en Argentina en los 90.
 * Fuentes: Wikipedia en/de/ru (ВАЗ-2121), con datos de fábrica.
 * - Motor 1570 cc (79 × 80), 8,5:1, carburador de doble boca: 80 CV DIN (58,8 kW) a 5400 rpm,
 *   116–118 Nm a 3000–3400.
 * - Caja de 4 (la del 2106): 3,242 · 1,989 · 1,289 · 1:1, reversa 3,34. Caja de transferencia de
 *   dos velocidades: alta 1,2 y reductora 2,135. Diferencial 4,3.
 * - 4x4 PERMANENTE con diferencial central (de engranajes, reparte 50/50) que se traba con una
 *   palanca. Los diferenciales de los ejes son libres.
 * - Adelante parrillas con espirales y barra; atrás eje rígido con espirales, cuatro brazos y barra
 *   Panhard. Discos adelante con servo, tambores atrás. Dirección de tornillo sin asistencia; giro de
 *   ~11 m.
 * - 2,20 m entre ejes, trochas 1,43 / 1,40 m, largo 3,74, ancho 1,68, alto 1,64 m, despeje 220 mm,
 *   1150 kg (~640 adelante / 510 atrás). Cubiertas 175/80 R16. Cd 0,536.
 * - Máxima 130–132 km/h, 0–100 en 20–23 s. Trepa 58 %, ángulos de ataque/salida 32°/37°, vadea 51 cm.
 */
export const NIVA = {
  id: 'niva',
  name: 'Lada Niva 1600 4x4',
  model: 'niva',
  mass: 1225, // 1150 kg + piloto
  // Monocasco, pero hecho para caminos rusos: chapa gruesa y suspensión dura de matar
  tough: { body: 1.15, susp: 1.4 },
  gH: 9.81,
  // ~55 % adelante, 2,20 m entre ejes: corto, cabecea y salta más que un sedán
  axleF: 0.99, axleR: 1.21, track: 0.71, frontFrac: 0.55,
  // Recorrido largo y resortes medianos (~1,3 Hz), amortiguado firme
  sag: 0.15, travel: 0.4, bump: 230, dampC: 1.3, dampR: 2.0,
  pitchI: 1.15, rollSI: 0.5, longTransfer: 0.55, latTransfer: 0.5,
  // Alto (1,64 m) y angosto: centro de gravedad a ~0,66 m, vuelca antes que un sedán
  cgH: 0.66, halfW: 0.71, rollI: 1.3, tripG: 2.4,
  dig: 0.9,
  rigidRear: true,
  flatDrop: 0.09,
  engine: 0, brake: 0, reverse: 0, maxReverse: 7, aero: 0,
  wheelbase: 2.2,
  steerMaxAngle: 0.56, // ~32°: ~11 m de giro con 2,2 m entre ejes
  steerWheel: { turns: 3.3, rate: 560, rateBack: 680, parked: 0.5 }, // sin asistencia: pesada parado
  understeer: 0.009, // alto y con las cuatro empujando: subvira
  latMu: 0.74, // 175/80 R16 de dibujo mixto: en asfalto agarra menos, en tierra bien
  grip: 6, airSteer: 0.4,
  wheelR: 0.335,
  drive: {
    fwd: false, awd: true, split: 0.5, // diferencial central 50/50, se traba (tecla)
    transfer: [1.2, 2.135], // alta / reductora
    gears: [3.242, 1.989, 1.289, 1.0], reverseRatio: 3.34, final: 4.3,
    // par neto (Nm): ~116 a 3000–3400, 80 CV DIN a 5400
    torque: [[800, 80], [1500, 98], [2500, 112], [3200, 117], [4000, 114], [4800, 108], [5400, 102], [5900, 90], [6200, 78]],
    displ: 1.57, // litros (rozamiento interno: calor a muchas vueltas)
    idle: 850, redline: 6000, upshift: 5600, downshift: 2400, launch: 2400, shiftTime: 0.5,
    eff: 0.82, // caja de transferencia y dos diferenciales: pierde más que un 4x2
    inertia: 0.0016, // las ruedas grandes y los árboles de transmisión pesan
    roll: 0.2, // cubiertas de taco
    aero: 0.00055, // Cd 0,536 × 2,3 m² / 1225 kg: una heladera
    offroad: 0.16, // cubiertas altas y finas, ruedas grandes: se hunde poco en la arena
    brakeMu: 0.66,
    voice: { bright: 0.95, body: 1.05, cyl: 4 },
  },
  carR: 0.84, colF: 0.8, colR: -0.85,
  eye: [0.36, 1.43, -0.48], look: [0.36, 1.1, 22],
  roof: 1.64, hood: [0, 1.12, 1.25],
};

/**
 * Chevrolet C-10 argentina de 1966 (General Motors Argentina, San Martín), la de la prueba de
 * Parabrisas n.º 63 (febrero–marzo de 1966), según la ficha y la nota de archivodeautos.
 * - Motor 230: seis en línea, 3789 cc (98,43 × 82,55), 7:1, siete bancadas, 125 HP SAE a 4000 rpm
 *   (unos 95 CV netos).
 * - Caja de 3 en la columna, primera sin sincronizar: 2,798 · 1,687 · 1:1, reversa 3,798.
 *   Diferencial 3,73. Cubiertas 6.50 × 16.
 * - Adelante independiente (parrillas desiguales con espirales); atrás eje rígido con DOS BRAZOS,
 *   barra Panhard y espirales (no elásticos, a diferencia de la F-100). Tambores en las cuatro.
 * - 2,92 m entre ejes, largo 4,91, ancho 2,0, alto 1,86 m, despeje 208 mm, carga 598 kg.
 * - En la prueba: 0–100 en 18 s, máxima 129,6 km/h (61 y 110 km/h en 1ª y 2ª), de 100 a 0 en
 *   71,8 m (tambores), ~7 km/l. "Más parecida a un auto grande que a un camión liviano"; muy
 *   estable; dirección muy desmultiplicada (muchas vueltas para estacionar) pero liviana.
 */
export const C10 = {
  id: 'c10',
  name: 'Chevrolet C-10 (1966)',
  model: 'c10',
  mass: 1640, // ~1565 kg vacía + piloto
  // Chasis de largueros y chapa de camioneta
  tough: { body: 1.5, susp: 1.35 },
  gH: 9.81,
  // Vacía: ~58 % adelante (el seis largo y la cabina; la caja pesa poco)
  axleF: 1.23, axleR: 1.69, track: 0.8, frontFrac: 0.58,
  // Blanda adelante y atrás (espirales, "como un auto grande"); vacía, la cola salta en los pozos
  sag: 0.17, travel: 0.32, bump: 280, dampC: 1.05, dampR: 1.55,
  pitchI: 2.6, rollSI: 0.6, longTransfer: 0.6, latTransfer: 0.58,
  // Alta: centro de gravedad a ~0,72 m
  cgH: 0.72, halfW: 0.8, rollI: 1.6, tripG: 2.4,
  dig: 1,
  rigidRear: true,
  flatDrop: 0.1,
  engine: 0, brake: 0, reverse: 0, maxReverse: 7, aero: 0,
  wheelbase: 2.92,
  steerMaxAngle: 0.45, // ~13 m de giro
  // "gran desmultiplicación": unas 5,5 vueltas de tope a tope, liviana
  steerWheel: { turns: 5.5, rate: 640, rateBack: 700, parked: 0.6 },
  understeer: 0.011,
  latMu: 0.7, // cubiertas de lona de camioneta
  grip: 6, airSteer: 0.4,
  wheelR: 0.36,
  drive: {
    fwd: false, // tracción trasera
    gears: [2.798, 1.687, 1.0], reverseRatio: 3.798, final: 3.73,
    // par neto (Nm): ~240 a 1800–2000, ~95 CV a 4000
    torque: [[600, 195], [1200, 240], [2000, 252], [2800, 242], [3500, 220], [4000, 188], [4500, 150], [4800, 118]],
    displ: 3.789, // litros (rozamiento interno: calor a muchas vueltas)
    idle: 550, redline: 4700, upshift: 4400, downshift: 1500, launch: 1600, shiftTime: 0.6,
    eff: 0.88,
    inertia: 0.0016,
    roll: 0.18,
    aero: 0.00068, // Cd ~0,6 × 3,1 m² / 1640 kg: una pared
    offroad: 0.22,
    brakeMu: 0.55, // tambores y la cola liviana que se traba: 72 m de 100 a 0
    voice: { bright: 0.62, body: 1.4, cyl: 6 },
  },
  carR: 0.98, colF: 1.1, colR: -1.9,
  eye: [0.4, 1.53, -0.45], look: [0.4, 1.2, 22],
  roof: 1.86, hood: [0, 1.2, 1.6],
};

/**
 * Dodge 1500 automático (Chrysler Fevre Argentina, San Justo), el de la prueba de Corsa n.º 463
 * (abril de 1975, releída en testdelayer.com.ar). El 1500 es el Hillman Avenger inglés hecho acá.
 * - Motor 1498 cc (86,1 × 64,3), 8:1, carburador Stromberg CDS 150, válvulas a la cabeza con el
 *   árbol en el block: 72 HP SAE a 5400 rpm, 12,2 kgm SAE a 3200.
 * - Caja automática Borg Warner 45 de CUATRO marchas (la del Avenger, importada de Inglaterra):
 *   convertidor de tres elementos que multiplica el par de 2:1 a 1:1, embragues y frenos de discos
 *   en aceite. 3,00 · 1,94 · 1,35 · 1:1, reversa 4,69; diferencial 3,89. Palanca P R N D 3 2;
 *   a fondo rebaja enseguida (kickdown). Cambia como mucho a 45 / 75 / 110 km/h (unas 5000–5500
 *   rpm). 26,91 km/h cada 1000 rpm en 4ª -> rueda de 0,278 m (cubiertas 5.60 × 13).
 * - Tracción trasera; adelante McPherson con barra, atrás eje rígido con espirales y cuatro brazos.
 *   Discos de 241 mm adelante y tambores atrás, con servo. Cremallera 17,6:1, 3,66 vueltas, giro de
 *   ~8,8 m. 2490 mm entre ejes, trochas 1295 / 1300 mm, largo 4,09, ancho 1,59, alto 1,36 m;
 *   ~920 kg con 54 % adelante (ficha del 1500 manual).
 * - Medido por Corsa: máxima 143,65 km/h; 0–60 en 7,5 s, 0–100 en 18 s, 0–120 en 32 s, 1000 m en
 *   41 s; frenando 100–0 en 56,7 m y 120–0 en 78,3. "Notablemente más silencioso" que el manual;
 *   en D camina solo en el semáforo; ágil, muy buena dirección (8,8) y estabilidad (9,2); en las
 *   bajadas sin acelerar "se queda muerto": hay que bajar a 3 o 2 para que retenga.
 */
export const D1500 = {
  id: 'd1500',
  name: 'Dodge 1500 automático',
  model: 'd1500',
  mass: 1020, // ~940 kg con la automática + piloto
  tough: { body: 0.95, susp: 1.05 }, // monocasco liviano; corrió rally y TC 2000
  gH: 9.81,
  // 54 % adelante, 2,49 m entre ejes
  axleF: 1.145, axleR: 1.345, track: 0.649, frontFrac: 0.54,
  // Ni tan blando como el 12 ni tan firme: "algo duro" en el empedrado, estable y ágil
  sag: 0.15, travel: 0.3, bump: 220, dampC: 1.3, dampR: 1.95,
  pitchI: 1.5, rollSI: 0.45, longTransfer: 0.5, latTransfer: 0.3,
  cgH: 0.52, halfW: 0.649, rollI: 1.05, tripG: 2.4,
  dig: 1,
  rigidRear: true,
  flatDrop: 0.07,
  engine: 0, brake: 0, reverse: 0, maxReverse: 6.5, aero: 0,
  wheelbase: 2.49,
  steerMaxAngle: 0.6, // ~34°: 8,8 m de giro (muy maniobrable, 9,5 en la prueba)
  // Cremallera directa: 3,66 vueltas de tope a tope, volante chico
  steerWheel: { turns: 3.66, rate: 600, rateBack: 740, parked: 0.65 },
  understeer: 0.006, // equilibrado: tracción trasera y auto liviano
  latMu: 0.76, // cubiertas convencionales angostas 5.60 × 13
  grip: 6, airSteer: 0.4,
  wheelR: 0.278,
  drive: {
    fwd: false, // tracción trasera
    gears: [3.0, 1.94, 1.35, 1.0], reverseRatio: 4.69, final: 3.89,
    // par neto (Nm): ~110 a 3200 rpm, ~59 CV DIN (72 HP SAE) a 5400
    torque: [[700, 60], [1500, 80], [2500, 96], [3200, 102], [4000, 99], [4800, 89], [5400, 79], [5900, 64], [6200, 50]],
    displ: 1.498,
    idle: 750, redline: 6000, upshift: 5400, downshift: 3200, launch: 2400, shiftTime: 0.35,
    // Convertidor: a fondo y parado el motor se queda en ~2300 rpm (stall), multiplica hasta 2:1 y
    // acopla cuando la turbina llega al 85 % de la bomba. Pisando poco pasa a ~2000 rpm y rebaja
    // a ~1300; a fondo rebaja si la marcha de abajo queda por debajo de 4800. Retiene poco sin acelerar.
    converter: { stall: 2300, ratio: 2.0, couple: 0.85, upLight: 2000, downLight: 1300, kickdown: 4800, creep: 13, engBrake: 0.5 },
    eff: 0.85, // convertidor y bomba de aceite: pierde más que una manual
    inertia: 0.0024,
    roll: 0.15,
    aero: 0.00042, // Cd ~0,40 × 1,8 m² / 1020 kg
    offroad: 0.25,
    brakeMu: 0.65, // discos con servo: 56,7 m de 100 a 0
    voice: { bright: 0.95, body: 0.95, cyl: 4 },
  },
  carR: 0.8, colF: 0.85, colR: -0.95,
  eye: [0.35, 1.1, -0.6], look: [0.35, 0.85, 22],
  roof: 1.36, hood: [0, 0.88, 1.4],
};

/**
 * IKA Torino 380 W cupé (Industrias Kaiser Argentina, 1967), el de la prueba de Parabrisas n.º 80
 * (agosto de 1967, releída en testdelayer.com.ar); medidas y suspensión de la de Automundo n.º 108
 * (Torino 380 de un carburador).
 * - Motor Tornado Interceptor 230: seis en línea con árbol de levas a la cabeza, 3770 cc
 *   (84,94 × 111,12), 7,5:1, TRES Weber 45 DCOE de doble boca: 176 HP a 4500 rpm; límite de
 *   fábrica 4600, "tiraditas" a 5000–5100. Elástico desde 1000–1500 rpm, tranquilo, no nervioso.
 * - Caja ZF de 4 al piso, sincronizada: 2,83 · 1,85 · 1,38 · 1:1, reversa 3,15; diferencial 3,07.
 *   40,06 km/h cada 1000 rpm en 4ª -> rueda de 0,326 m (7.35 × 15, Pirelli Cinturato).
 * - Adelante parrillas con espirales y barra; atrás eje rígido con espirales y cuatro brazos.
 *   Discos adelante con un servo "más que generoso", tambores atrás. Dirección Saginaw de bolas
 *   recirculantes 16:1; radio de giro 5,95 m.
 * - Cupé hard-top de dos puertas sin parante: 2,723 m entre ejes, trochas 1,44 / 1,432 m, largo
 *   4,72, ancho 1,78, alto 1,42 m. Peso no publicado en las pruebas (~1270 kg), más adelante.
 * - Medido por Parabrisas: máxima 199,39 km/h; 0–60 4,7 s, 0–100 10,3, 0–120 13,8, 0–140 18,8;
 *   frenando 100–0 en 51 m y 140–0 en 100. Suspensión dura; "marcado subviraje" en curvas
 *   rápidas, y en tierra flota y subvira más; estable con viento cruzado; cola liviana descargado.
 */
export const TORINO = {
  id: 'torino',
  name: 'IKA Torino 380 W',
  model: 'torino',
  mass: 1345, // ~1270 kg + piloto
  tough: { body: 1.25, susp: 1.2 }, // monocasco robusto (ganó la Marathon de la Route en Nürburgring)
  gH: 9.81,
  axleF: 1.225, axleR: 1.498, track: 0.72, frontFrac: 0.55,
  // Dura (más de lo que se espera de un auto así) y se inclina en las curvas rápidas
  sag: 0.15, travel: 0.3, bump: 240, dampC: 1.35, dampR: 2.0,
  pitchI: 1.85, rollSI: 0.52, longTransfer: 0.5, latTransfer: 0.34,
  cgH: 0.53, halfW: 0.72, rollI: 1.25, tripG: 2.4,
  dig: 1,
  rigidRear: true,
  flatDrop: 0.08,
  engine: 0, brake: 0, reverse: 0, maxReverse: 7, aero: 0,
  wheelbase: 2.723,
  steerMaxAngle: 0.46, // ~12 m de giro (radio 5,95)
  steerWheel: { turns: 3.6, rate: 600, rateBack: 740, parked: 0.5 },
  understeer: 0.0095, // "marcado subviraje"
  latMu: 0.82, // Cinturato
  grip: 6, airSteer: 0.4,
  wheelR: 0.326,
  drive: {
    fwd: false,
    gears: [2.83, 1.85, 1.38, 1.0], reverseRatio: 3.15, final: 3.07,
    // par neto (Nm): mucho abajo (30 mkg a 2000 en el de un carburador), ~176 HP brutos a 4500
    torque: [[600, 170], [1200, 212], [2000, 238], [2800, 248], [3500, 246], [4200, 236], [4700, 224], [5100, 202], [5400, 160]],
    displ: 3.77,
    idle: 700, redline: 5100, upshift: 5000, downshift: 1800, launch: 2100, shiftTime: 0.4,
    eff: 0.9,
    inertia: 0.0016,
    roll: 0.15,
    aero: 0.00036, // cupé bajo: Cd ~0,42 × 1,95 m² / 1345 kg
    offroad: 0.25,
    brakeMu: 0.7,
    voice: { bright: 0.85, body: 1.25, cyl: 6 }, // seis con árbol a la cabeza y tres Weber: más ronco y con más chispa
  },
  carR: 0.9, colF: 1.3, colR: -1.65,
  eye: [0.38, 1.1, -0.62], look: [0.38, 0.86, 22],
  roof: 1.36, hood: [0, 0.88, 1.7],
};

/**
 * Colectivo Mercedes-Benz LO 1114 (Mercedes-Benz Argentina, Virrey del Pino, 1970–88; más de
 * 29.000 hechos), con carrocería urbana "frontal" de los 70. El chasis es el del camión L 1114
 * hecho acá; la carrocería la ponía cada carrocero (El Detalle, La Favorita, San Juan, El Cóndor…).
 * - Motor OM 352: seis en línea diésel de inyección directa, 5675 cc (97 × 128), 17:1. 130 CV DIN
 *   (147 SAE) a 2800 rpm, regulado; 37 mkg DIN (41 SAE) a 2000 (ficha del LPO 1113 brasileño, el
 *   mismo conjunto, y la del OF 1114 argentino).
 * - Caja MB G 3/36-5/8,98 de cinco sincronizadas: 8,98 · 4,769 · 2,754 · 1,66 · 1:1, reversa 8,29
 *   (Wikipedia, OF 1114). Diferencial simple; el LO 1114 traía 40:7 (5,714) o 49:7 (7,0): con el
 *   5,714 y cubiertas 9.00 × 20 (r ≈ 0,49 m) da ~90 km/h a 2800 (la ficha del LPO: 90,1).
 *   "Jamás usé la primera", dice un chofer: arranca en segunda.
 * - Entre ejes 4,20 / 4,83 / 5,17 m (este, el de 4,83: largo ~8,6 m), ancho 2,48, alto ~2,9.
 *   Chasis vacío ~3300 kg, con la carrocería y el chofer ~7200 kg; bruto 11.000.
 * - Elásticos adelante y atrás con amortiguadores y barras; frenos hidráulicos de dos circuitos con
 *   servo de aire (tambores); dirección hidráulica ZF 8062; giro de ~17,7 m de diámetro.
 */
export const BUS = {
  id: 'bus',
  name: 'Colectivo Mercedes LO 1114',
  model: 'bus',
  mass: 7200,
  tough: { body: 2.2, susp: 2.0 }, // chasis de camión
  gH: 9.81,
  // vacío lleva más peso atrás: el motor adelante, pero toda la caja y la cola larga
  axleF: 2.9, axleR: 1.93, track: 0.95, frontFrac: 0.4,
  // elásticos de camión: duro y saltón vacío, se hamaca en los pozos
  sag: 0.1, travel: 0.22, bump: 320, dampC: 1.4, dampR: 2.0,
  pitchI: 3.5, rollSI: 0.75, longTransfer: 0.5, latTransfer: 0.75,
  // centro de gravedad alto (~1,2 m): en las curvas se inclina mucho y puede volcar
  cgH: 1.2, halfW: 0.95, rollI: 2.6, tripG: 2.0,
  dig: 1,
  rigidRear: true,
  flatDrop: 0.12,
  engine: 0, brake: 0, reverse: 0, maxReverse: 6, aero: 0,
  wheelbase: 4.83,
  steerMaxAngle: 0.6, // ~17,7 m de giro
  steerWheel: { turns: 5, rate: 520, rateBack: 560, parked: 0.75 }, // hidráulica: liviana pero lenta
  understeer: 0.016,
  latMu: 0.72, // cubiertas de lona de camión
  grip: 6, airSteer: 0.3,
  wheelR: 0.49,
  drive: {
    fwd: false,
    gears: [8.98, 4.769, 2.754, 1.66, 1.0], reverseRatio: 8.29, final: 5.714,
    // par neto (Nm): ~360 a 1600–2000, 130 CV a 2800; el regulador corta arriba de 2800
    torque: [[600, 230], [1000, 300], [1400, 345], [2000, 360], [2400, 345], [2800, 318], [2950, 200], [3050, 60]],
    displ: 5.675,
    idle: 600, redline: 2900, upshift: 2750, downshift: 1300, launch: 1100, shiftTime: 0.9,
    eff: 0.86,
    inertia: 0.0009, // motor y volante grandes, pero 7 toneladas
    roll: 0.09, // cubiertas de camión infladas duras
    aero: 0.00047, // Cd ~0,8 × 7 m² / 7200 kg
    offroad: 0.22,
    brakeMu: 0.5, // tambores con servo de aire
    voice: { bright: 0.35, body: 1.7, cyl: 6 }, // diésel grave
  },
  // cuatro círculos para los choques (es largo)
  carR: 1.3, colF: 3.45, colR: -2.52, colZ: [3.45, 1.15, -1.15, -2.52],
  eye: [0.72, 2.12, 3.62], look: [0.72, 1.85, 30],
  roof: 2.86, hood: [0, 1.25, 4.85],
  camBack: 5, camUp: 1.4, // la cámara de atrás más lejos y más alta
};

/**
 * Mercedes-Benz Unimog 406 (Gaggenau, 1963–89; 37.069 hechos), el U 84 con cabina cerrada.
 * - Motor OM 353 (la familia del OM 352 del colectivo): seis en línea diésel de inyección
 *   directa, 5675 cc, 84 PS DIN (62 kW) a 2550 rpm (régimen nominal), 25,9 kpm (254 Nm) DIN.
 *   La caja aguanta 27 kpm: por eso nunca le dieron más. Sin carga el regulador lo deja subir
 *   hasta ~2900 (foros: estos motores cortan entre 2900 y 3100).
 * - Caja UG-2/27 totalmente sincronizada, de cuatro marchas en dos grupos = 6 adelante
 *   (14,53 · 8,66 · 4,50 · 2,69 · 1,65 · 1:1, foro pirate4x4) y DOS REVERSAS por un grupo de
 *   inversión aparte que sólo anda con el grupo bajo (relaciones supuestas, como 1ª y 2ª).
 * - Ejes PÓRTICO: el tubo va por arriba del centro de la rueda y en cada punta una caja de
 *   engranajes baja hasta la maza (27:13) — de ahí el despeje enorme (~44 cm) —; diferencial
 *   22:7. Total de serie 6,527. Con 10.5–20 (r ≈ 0,48 m): ~71 km/h a 2550 en 6ª y ~80 al corte
 *   (Traktorenlexikon: 80 km/h; foro: 72 a 2550 con 12.5–20).
 * - Tracción trasera con la delantera conectable y bloqueos de diferencial en los dos ejes, por
 *   garras con mando neumático: se ponen andando. No hay diferencial central.
 * - Suspensión: espirales con amortiguadores en los cuatro, ejes guiados por TUBOS DE EMPUJE (el
 *   árbol de transmisión va adentro) y barras Panhard: los ejes se cruzan muchísimo y las ruedas
 *   siguen apoyadas. Frenos hidráulicos con servo de aire (discos desde 1973), dirección asistida.
 * - 2380 mm entre ejes, largo ~4,16 m, ancho ~2,13, alto ~2,33, trocha 1,555; ~3600 kg.
 */
export const UNIMOG = {
  id: 'unimog',
  name: 'Unimog 406 (U 84)',
  model: 'unimog',
  mass: 3700, // ~3600 kg + chofer
  tough: { body: 1.9, susp: 2.3 }, // chasis de largueros, ejes de tractor
  gH: 9.81,
  // ~56 % adelante (el motor largo sobre el eje, la caja vacía)
  axleF: 1.047, axleR: 1.333, track: 0.78, frontFrac: 0.56,
  // espirales largos y blandos, mucho recorrido: copia todo y no se cae de las piedras
  sag: 0.17, travel: 0.42, bump: 260, dampC: 1.25, dampR: 1.9,
  pitchI: 2.2, rollSI: 0.65, longTransfer: 0.55, latTransfer: 0.6,
  // alto (ejes pórtico): centro de gravedad a ~1 m; angosto para lo alto que es
  cgH: 1.0, halfW: 0.78, rollI: 1.9, tripG: 2.2,
  dig: 1,
  rigidRear: true,
  flatDrop: 0.08,
  engine: 0, brake: 0, reverse: 0, maxReverse: 2.5, aero: 0, // R1 ~9 km/h, R2 ~18
  wheelbase: 2.38,
  steerMaxAngle: 0.5, // ~12 m de giro
  steerWheel: { turns: 4.5, rate: 520, rateBack: 600, parked: 0.6 },
  understeer: 0.012,
  latMu: 0.66, // cubiertas de taco de tractor: en asfalto patinan, en barro muerden
  grip: 6, airSteer: 0.3,
  wheelR: 0.48,
  drive: {
    fwd: false, awd: true, partTime: true, axleLocks: true,
    gears: [14.53, 8.66, 4.5, 2.69, 1.65, 1.0], reverseRatios: [14.0, 8.4], reverseRatio: 14.0,
    final: 6.527, // pórtico 27:13 × diferencial 22:7
    // par neto (Nm): 254 a ~1600, 84 PS a 2550; el regulador corta de ahí hasta ~2900
    torque: [[600, 185], [1000, 230], [1400, 250], [1600, 254], [2000, 249], [2300, 240], [2550, 232], [2750, 160], [2900, 30]],
    displ: 5.675,
    idle: 600, redline: 2750, upshift: 2550, downshift: 1200, launch: 1100, shiftTime: 0.8,
    eff: 0.8, // dos reducciones más en cada rueda
    inertia: 0.0014,
    roll: 0.18, // tacos
    aero: 0.00051, // Cd ~0,75 × 4,2 m² / 3700 kg
    offroad: 0.08, // ruedas grandes y despeje: lo que mejor anda fuera del camino
    brakeMu: 0.6,
    voice: { bright: 0.4, body: 1.55, cyl: 6 },
  },
  carR: 1.05, colF: 0.85, colR: -1.2,
  eye: [0.42, 1.98, 0.1], look: [0.42, 1.6, 22],
  roof: 2.3, hood: [0, 1.55, 1.8],
  camBack: 1.2, camUp: 0.5,
};

// (el colectivo, BUS, queda deshabilitado por ahora)
export const VEHICLES = [TRUCK, R12, P504, D1500, C3CV, FALCON, TORINO, NIVA, C10, UNIMOG];
export const vehicleById = (id) => VEHICLES.find((v) => v.id === id) || TRUCK;
