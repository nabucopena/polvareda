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
    idle: 800, redline: 6600, upshift: 6400, downshift: 2400, launch: 3000, shiftTime: 0.5,
    eff: 0.88,
    // inercia del motor y las ruedas, relativa al auto: rueda más grande y auto más pesado que el 12
    // (≈ 0,0025 · (1000·0,285²)/(1250·0,316²)), con un volante de motor de 2 litros algo más pesado
    inertia: 0.0019,
    roll: 0.15,
    aero: 0.00042, // Cd ~0,43, 1,95 m², 1250 kg
    offroad: 0.25,
    brakeMu: 0.57, // discos y tambores: ~64 m desde 100 km/h (Corsa midió 65,5)
    dragTorque: 18, dragPerRpm: 0.0045,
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
    idle: 850, redline: 7000, upshift: 6600, downshift: 3000, launch: 3200, shiftTime: 0.5,
    eff: 0.9, // caja y diferencial juntos, sin cardán
    // motor y volante chicos (~0,07 kg·m²) frente a 665 kg con ruedas de 0,29 m; con relaciones tan
    // cortas (21:1 en primera) igual pesa casi como medio auto más en primera
    inertia: 0.0012,
    roll: 0.17, // cubiertas finitas y altas
    aero: 0.00077, // ½·1,2·0,51·1,67 m² / 665 kg: el aire lo frena mucho
    offroad: 0.22,
    brakeMu: 0.6, // tambores en las 4 y cubiertas finitas
    dragTorque: 6, dragPerRpm: 0.0015,
    voice: { bright: 1.15, body: 0.8, cyl: 2 }, // bóxer de dos: una explosión por vuelta, el "tac-tac" del 2CV
  },
  carR: 0.78, colF: 0.95, colR: -1.35,
  eye: [0.33, 1.28, -0.38], look: [0.33, 0.98, 22],
  roof: 1.58, hood: [0, 0.98, 1.5],
};

/**
 * Ford Falcon De Luxe argentino (Ford Motor Argentina, General Pacheco), de la serie 1978–1981:
 * el de familia, con el 3.0 y la caja de 3 en la columna, banco corrido adelante.
 * Fuentes: todofalcon.com.ar (líneas 1970, 1973 y 1978), ficha del Falcon Standard 1978 de
 * archivodeautos.blogspot.com, pruebas de Test del Ayer (Falcon 1962 de Parabrisas: suspensión,
 * comportamiento y frenos; Futura 221 SP de Corsa, 1973: dirección y medidas) y Wikipedia.
 * - Motor 188 (3.0): seis en línea, 3080 cc (93,47 × 74,67), 7,4:1, 84 CV DIN / 116 HP SAE a
 *   4000 rpm, ~183 Nm DIN a 2000. Máxima 155 km/h y 0–100 en 14,8 s según todofalcon.
 * - Caja de 3 en la columna (la "3.03", primera sincronizada) y diferencial Dana 30. Relaciones
 *   no publicadas: las de la 3.03 de Ford (2,99 · 1,75 · 1:1) y diferencial 3,50 (el del Falcon
 *   1962, la única que encontré). Cubiertas 6.95 × 14.
 * - Adelante parrillas con espirales; atrás EJE RÍGIDO con elásticos semielípticos (4 hojas). Sin
 *   barra estabilizadora. Discos adelante con servo, tambores atrás. Dirección de tornillo y bolas
 *   recirculantes, 28:1, sin asistencia; giro de ~11,5–12 m.
 * - 2,78 m entre ejes, trochas 1,41 / 1,38 m, largo 4,73, ancho 1,79, alto 1,40 m; ~1260 kg.
 * - Las pruebas: muy cómodo y blando, los amortiguadores hacen tope fácil; en asfalto subvira
 *   suave, en tierra y ripio la cola se va; la cola salta acelerando en empedrado.
 */
export const FALCON = {
  id: 'falcon',
  name: 'Ford Falcon De Luxe',
  model: 'falcon',
  mass: 1335, // ~1260 kg + piloto
  // Chapa gruesa y paragolpes de hierro ("robustez estructural", prueba de Corsa); el eje rígido
  // con elásticos aguanta, pero la suspensión blanda hace tope fácil
  tough: { body: 1.35, susp: 1.15 },
  gH: 9.81,
  // Seis en línea largo adelante, tracción atrás: ~55 % adelante. 2,78 m entre ejes.
  axleF: 1.25, axleR: 1.53, track: 0.7, frontFrac: 0.55,
  // Blanda (~1,1 Hz) y poco amortiguada: flota, cabecea y hace tope; sin barra, se inclina bastante.
  sag: 0.2, travel: 0.3, bump: 240, dampC: 0.95, dampR: 1.4,
  pitchI: 1.9, rollSI: 0.55, longTransfer: 0.55, latTransfer: 0.38,
  cgH: 0.56, halfW: 0.7, rollI: 1.25, tripG: 2.4,
  dig: 1,
  rigidRear: true, // eje rígido con elásticos
  flatDrop: 0.08,
  engine: 0, brake: 0, reverse: 0, maxReverse: 7, aero: 0,
  wheelbase: 2.78,
  steerMaxAngle: 0.49, // ~28°: ~11,8 m de giro
  // Volante grande y dirección lenta (28:1, sin asistencia): unas 4,4 vueltas de tope a tope
  steerWheel: { turns: 4.4, rate: 600, rateBack: 720, parked: 0.5 },
  understeer: 0.008, // subvirador suave en asfalto
  latMu: 0.76, // cubiertas convencionales 6.95 × 14
  grip: 6, airSteer: 0.4,
  wheelR: 0.322,
  drive: {
    fwd: false, // tracción trasera
    gears: [2.99, 1.75, 1.0], reverseRatio: 3.17, final: 3.5,
    // par neto (Nm): ~183 a 2000 rpm, 84 CV DIN a 4000
    torque: [[650, 140], [1200, 170], [2000, 186], [2800, 182], [3500, 170], [4000, 153], [4400, 134], [4700, 108]],
    idle: 650, redline: 4700, upshift: 4500, downshift: 1500, launch: 1800, shiftTime: 0.5, // palanca en la columna: más lenta que en el piso
    eff: 0.9,
    inertia: 0.0016, // seis cilindros con volante pesado
    roll: 0.16,
    aero: 0.0004, // Cd ~0,45 × 2,0 m² / 1335 kg
    offroad: 0.25,
    brakeMu: 0.62,
    dragTorque: 22, dragPerRpm: 0.005,
    voice: { bright: 0.72, body: 1.25, cyl: 6 }, // seis en línea: grave y parejo
  },
  carR: 0.9, colF: 1.3, colR: -1.7,
  eye: [0.38, 1.13, -0.55], look: [0.38, 0.88, 22],
  roof: 1.4, hood: [0, 0.92, 1.7],
};

export const VEHICLES = [TRUCK, R12, P504, C3CV, FALCON];
export const vehicleById = (id) => VEHICLES.find((v) => v.id === id) || TRUCK;
