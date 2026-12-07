# Para seguir (notas de traspaso entre sesiones)

Leé esto primero si venís a continuar el trabajo. Actualizalo al terminar cada pedido.

## Cómo trabajar con el usuario

- Escribe en castellano rioplatense: respondé igual.
- Prueba el juego y opina sobre la sensación de manejo. No hay que asumir que algo "se siente bien": hay que preguntarle.
- **Nunca hacer commit ni push sin que lo pida.** Cada push a `main` publica en GitHub Pages: https://nabucopena.github.io/polvareda/
- Pide las cosas de a una. Al terminar cada una, contar qué se hizo, cómo se probó y preguntar si se sube.
- Probar en el navegador con clics y teclas reales, y mirar capturas. `element.click()` sobre algo tapado da falsos positivos.

## Correr y probar

- `npm run dev`: Vite. En modo DEV existe `window.__game` (sim, view, cloud, remotes, W, camera, etc.) para inspeccionar desde la consola.
- `npm run lan`: compila y levanta `server.js` (relevo WebSocket para multijugador) en :8080. Usá `PORT=8099` si está ocupado. Para probar, una pestaña crea la sala y la otra entra con `?sala=CODIGO`.
- `npx vite build`: hay que correrlo siempre antes de dar algo por terminado.
- Pruebas de física por consola, todas con `node tools/<archivo>`:
  - `car-check.mjs p504` (o `r12`): mediciones como las de las revistas (0–100, 400 m, 1000 m, máxima, frenadas) y sobreviraje acelerando en curva.
  - `rev-check.mjs`: velocidad en reversa.
  - `manual-check.mjs`: caja manual y frenos.
  - `downshift-check.mjs`: rebajes y freno motor.
  - `temp-check.mjs`: temperatura del motor.
  - `alt-check.mjs`: la altura (0–100, máxima, subida al 8 %, temperatura) a 0, 2.200 y 3.322 m.
  - `hydro-check.mjs`: hidroplaneo con un charco de un solo lado y de lado a lado, a varias velocidades.
  - `crowd-check.mjs`: el público con autos que pasan, se salen hacia la gente o vienen de a tres.
  - `roll-check.mjs`: vuelcos con freno de mano y derrapando de costado en cada suelo.
  - `cuesta-bot.mjs`: piloto automático con la física del juego; se usa desde la consola del navegador con la pista cargada (`(await import('/tools/cuesta-bot.mjs')).run(__game.W, 'p504')`). Tiempos en la Cuesta completa (2026-12-04): R12 ~22:50, 504 ~22:00 (descontando dos trabadas del piloto contra pircas en el km 6,9 y el 23,45).
  - `lift-check.mjs`: en curva cerca del límite (`GRIP=0.95`), qué hace la cola al seguir acelerando, levantar el pie o frenar; y rebajes a lo bruto vs con punta-taco.
- El servidor online es Render, plan gratis: https://polvareda.onrender.com/ (`RELAY_URL` en `src/netconfig.js`).

## Mapa del código

| Archivo | Qué tiene |
|---|---|
| `src/main.js` | Loop, cámaras, HUD, luces y faros (patrón ECE con cookies), clima, polvo (`carDust`, `applyDustFog`), teclas (`handleKeys`), multijugador del lado del juego |
| `src/carSim.js` | Física: paso fijo de 1/120 s, suspensión por rueda, caja auto/manual (`shift`), motor (`initMechanics`, `updateMechanics`: llave, temperatura, radiador), pinchaduras y auxilio (`spareChange`) |
| `src/vehicles.js` | Fichas: `truck` (arcade), `r12` (Renault 12 TS, prueba Parabrisas 1977, tracción delantera) y `p504` (Peugeot 504 SL, prueba Corsa n.º 739 de 1980, tracción trasera: `drive.fwd: false`). `drive.inertia` = inercia del motor y las ruedas relativa al auto; `drive.voice` = timbre del motor |
| `src/carView.js` | Modelos 3D: luces, tablero (relojes y testigos), espejos con render target, limpiaparabrisas y vidrio sucio, palanca, eje rígido, ruedas pinchadas |
| `src/r12Model.js`, `src/p504Model.js` | Geometría del R12 y del 504 con su interior. `carView.js` toma lo de cada uno de `KITS` (carrocería, tablero, espejos, parabrisas…): para otro auto real, agregar su kit |
| `src/audio.js` | Todo el sonido sintetizado con Web Audio: motor, chillido, bocina (propia y ajena), arranque, relé |
| `src/effects.js` | `Dust` (partículas cortas) y `DustCloud` (nube que queda colgada, `densityAt`) |
| `src/input.js` | Acciones configurables (`ACTIONS`), guardadas en `localStorage` con la clave `polvareda.keys`. Al agregar una acción nueva, se le dan sus teclas por defecto si están libres |
| `src/mp.js` | Sesión de sala: jugadores, largada, orden, estados (`ts` hora de la sala, `n` número), reenvío, sucesión del anfitrión. El campo `li` lleva bits: luces, altas, freno, reversa, guiños, bocina (128), limpia (256·modo) y ruedas pinchadas (1024<<k) |
| `src/mesh.js` | Malla WebRTC entre cada par de jugadores (canal sin reenvíos), señalizada por la sala |
| `src/remoteCar.js` | Auto de otro jugador: predicción con la hora de envío, velocidad y aceleración; el salto se descuenta de a poco |
| `src/net.js` | Transportes de la sala: PeerJS, pestañas (`?local=1`) y servidor WebSocket (`server.js`) |
| `src/heightFog.js` | Niebla de altura dentro del shader de niebla de three.js |
| `src/worlds/playa.js` | Playa de maniobras: skidpad, slalom, banda de clavos (`spikes` en collide → `spikeHit`), muro de hormigón, muro bajo para volcar (`trip` → `curbTrip`), pedregal, vado, serrucho, salto, pendientes 10/20/30 %, barro, arena, rampa de vuelco, boxes |
| `src/worlds/`, `src/tracks/` | Pistas. Cuesta del Obispo con datos reales; Quebrada del Yaguareté y Los Colorados ocultas del selector |

## Decisiones que ya tomó el usuario

- **No quiere** nafta ni consumo de combustible (internamente se usa sólo para calentar el motor).
- **No quiere** embrague ni que el motor se cale, luz de patente o interior, ni variantes del R12.
- En caja manual, la tecla de frenar/reversa (S) no hace nada: sólo frena Espacio.
- El espejo interior va derecho (no girado hacia el piloto).
- Los brazos del piloto no se ven desde la cabina.
- Hay un solo auxilio (U, 6 s parado). Si se usó, se sigue con la rueda pinchada hasta boxes.
- La lista de controles va siempre a la izquierda mientras se juega, con las teclas configuradas.
- Nada de servidores pagos.

## Próxima tanda (pedida el 2026-12-04, para hacer ese mismo día desde la siguiente sesión de 5 horas)

Ideas que el usuario eligió. Hacerlas de a una, probarlas y preguntar antes de subir cada una. Los efectos tienen que salir de la física, no de trucos.

Le gustaron (hacer primero):

1. ✔ (hecho, falta que lo pruebe el usuario) `airAt()` en carSim con la atmósfera estándar: `altitude0` (altura sobre el mar de la altura 0 de la pista; la Cuesta arranca a 3.322 m según Copernicus) más `pos.y`. Potencia × p/√T (69 % arriba, 78 % abajo), arrastre × densidad, radiador × densidad^0,8. Tablero: "3.320 m sobre el mar · motor al 69 %". Prueba: `tools/alt-check.mjs` (R12 0–100: 14,9 s al nivel del mar, 22,1 s arriba). Las demás pistas quedan a nivel del mar (falta la altura real de Los Colorados).
   Pedido original — **Altura sobre el motor:** con el aire más fino el motor rinde menos (en la Cuesta, a 3.000 m, ~25 % menos). Que salga de la densidad del aire según la altura real de la pista, y que también afecte al radiador (enfría menos).
2. ✔ (hecho, falta que lo pruebe el usuario) Charcos en `src/puddles.js`: en los bajos del perfil, adentro de las curvas y en manchas sueltas, sólo en asfalto, dentro del camino. `filmAt(x, z)` da los mm de agua; `sim.waterFilm` lo usa por rueda. Cada cubierta flota según la profundidad (desde ~1 mm) y la velocidad (fórmula de la NASA, ~85 km/h con 180 kPa): adelante flotando el volante no hace nada, atrás la cola se va, y el agua frena cada rueda (un charco de un lado tira hacia ese lado, ~2° en 20 m a 95 km/h). Se ven como un brillo claro (de noche oscuro) y las ruedas levantan agua. Prueba: `tools/hydro-check.mjs`. En la Cuesta km 0–5 hay 12 charcos.
   Pedido original — **Hidroplaneo:** con lluvia fuerte, en asfalto, a más de ~90 km/h una rueda flota sobre el agua y el auto tira para ese lado. Que dependa de la velocidad, del agua en el camino (`sim.wet`) y de cada rueda.
3. ✔ (hecho, falta que lo pruebe el usuario) `src/crowd.js`: grupos de 4 a 9 personas en curvas de más de ~50° (cada ~200 m como mínimo, no en todas), 3/4 del lado de afuera, a 3–7 m del borde, nunca en barrancos (±2,5 m de la altura del camino). Igual en toda la sala (pista + `raceSeed`). Miran la trayectoria de cada auto 1,6 s adelante (propio, de la sala, automático y en la repetición): si va a pasar a menos de ~4,5 m, corren de costado; si igual se acerca, se tiran. No hay choque con la gente. Saludan con los brazos y saltan cuando pasa un auto. Cuesta km 0–5: 31 personas; tirando el auto derecho a 80 km/h, nadie queda a menos de 6 m.
   Arreglo (el usuario vio gente corriendo al camino y autos que la pisaban): ahora escapan siempre hacia afuera del camino (y a lo largo, lejos de donde pasa el auto), sumando el escape de todos los autos que vienen (pesa más el que llega antes); a último momento se tiran de costado a la trayectoria; y nunca quedan a menos de 1,45 m del eje de una carrocería. Prueba: `tools/crowd-check.mjs` (12 casos, incluidos tres autos seguidos: nadie pisa el camino, lo más cerca 2,8 m).
   Pedido original — **Público en las curvas:** gente en las horquillas que se corre si te abrís. Que no sea macabro: siempre llegan a correrse. En multijugador, igual para todos (como los animales: semilla común).
4. ✔ (hecho, falta que lo pruebe el usuario) `DustCloud` en effects.js: vive de 15 a 45 s según la tierra (arena y tierra suelta, más), se abre y se ralea (el mismo polvo en más aire: alfa × (tamaño inicial/tamaño)^1,5), sube 2 s y después se asienta sin pasar el piso. 1.400 partículas. La brisa sale de `raceSeed` y la hora de carrera: igual para toda la sala. De paso: el automático se caía en pistas sin `surfaceAt` (el desierto) y no aparecía.
   Pedido original — **Polvo que queda flotando:** el polvo del de adelante ya existe (`DustCloud`, ítem 2 del plan anterior). Lo nuevo: que quede suspendido más tiempo, que lo mueva el viento y que se asiente de a poco, así pasar a alguien depende de cuánto polvo levanta.
5. ✔ en parte (posiciones, ver "Multijugador: red nueva" abajo; falta medir el resto con dos personas) **Multijugador: sincronizar lo más posible.** Revisar posiciones, choques, roturas, clima, animales y el polvo entre jugadores. Medir el desfase con dos pestañas y con el servidor de Render (RTT ~210 ms).
6. **Fantasma de tu mejor vuelta** ("en algún momento"): como el automático, pero con la grabación de tu récord (`ReplayRecorder` ya graba).

Pueden ser (después de las de arriba):

7. **Embrague que se recalienta:** arrancar en subida patinándolo mucho rato lo calienta y patina solo, con olor a quemado. Ojo: el usuario no quiere embrague manual ni calado; tiene que pasar solo con la caja actual.
8. **Barro que se pega:** después de un vado o un barrial las ruedas agarran menos hasta que se limpian andando.
9. **Etapas de varios tramos:** encadenar los tramos de la Cuesta con un tiempo de service entre tramos; lo que no se arregla sigue roto.
10. **Hora del día:** largar al atardecer con el sol bajo que encandila en ciertas curvas. Al usuario le parece complicada.
11. **Presión de cubiertas en boxes:** menos presión da más agarre en tierra y más riesgo de pinchar. Al usuario le parece que complica las cosas: dejarla para el final.

12. **Guardar las grabaciones** (pedido el 2026-12-05): poder guardar la repetición de una carrera y volver a verla después (hoy `ReplayRecorder` sólo vive hasta la próxima carrera).

Descartada: largadas escalonadas en multijugador ("la idea es que los otros estén ahí").

Otros pendientes de antes: faros de los autos de los otros jugadores, mejorar la línea del automático (se traba contra pircas en el km 6,9 y el 23,45 de la Cuesta), Yaguareté y Colorados.

## Plan en curso (pedido el 2026-12-04)

Hecho, falta que el usuario lo pruebe y diga qué le parece:

1. ~~Subir todo~~ ✔
2. ~~Polvo del auto de adelante~~ ✔ (`DustCloud` + `applyDustFog`; en lo más espeso se ven unos 28 m). Falta probarlo en multijugador real.
3. ~~Frenos que se recalientan (R12)~~ ✔ (`brakeT`, `brakeFade` en carSim; aviso y humo en main; prueba: `tools/brake-check.mjs`).
4. ~~Copiloto con carteles~~ ✔ (`src/pacenotes.js` arma las notas a partir de la forma de la pista; tecla N; cartel a la derecha).
5. ~~Repetición con cámaras de TV~~ ✔ (`src/replay.js`; botón "Ver repetición" en resultados; ←/→ auto, C cámara, Espacio pausa, W/S ±5 s, Esc salir).
6. ~~Clima que cambia en la etapa~~ ✔ (`planWeather`/`weatherAt` en main; misma semilla en la sala; la lluvia moja el camino: `sim.wet` baja el agarre).
7. ~~Distancia al de adelante y al de atrás~~ ✔ (multijugador, debajo de la posición; segundos = hace cuánto pasó el de adelante por ahí). Falta probarlo con dos personas.
8. ~~Motor que se ahoga en los vados~~ ✔ (`wetIgn`: tose, y a ~60 km/h en agua se para hasta que se seca; prueba: `tools/water-check.mjs`).
9. ~~Animales cruzando~~ ✔ (`src/animals.js`: vacas y burros en la Cuesta, guanacos en el desierto; la bocina los apura). Iguales en toda la sala: posición = función de la hora de carrera + eventos (bocina, choque) que viajan por la red (mensaje `an`); semilla común `raceSeed` que manda el anfitrión en `start`.

10. ~~Peugeot 504 SL~~ ✔ (ficha real; da 0–100 en 15,5 s, 1000 m en 36,5, 159 km/h, 100–0 en 63 m; con tracción trasera, a fondo en curva la cola sale).
11. ~~Playa de maniobras~~ ✔ (pista "Playa de maniobras — pruebas").
12. ~~Silueta del R12~~ ✔ (el techo llega hasta arriba de la rueda trasera y el baúl cae, comparado con una foto de costado).
13. Silueta del 504 sedán: medida sobre una foto de costado tomando la distancia entre ejes como regla. Parabrisas de z 0,62 a 0,20 (~45°), techo hasta −1,30, luneta hasta −1,72 con cola caída, capó convexo. Columna B en −0,49. El usuario mandó también un plano que es de un 505, no de un 504.
14. Vidrios: desde la cabina el auto propio los tiene casi transparentes (`glassMat` propio por auto, opacidad 0,06); desde afuera siguen oscuros (0,38). El usuario se quejó de que el parabrisas oscuro era incómodo.

15. Física sin trucos (sin subir): la cola se cruza cuando a las de atrás les piden más de lo que pueden (`rearOver`), por transferencia de carga (`longAccel`) y círculo de fricción (tracción, freno motor `engBrake`, frenos `aBrake`). Se sacó el truco `liftT`. Rebajes: al soltar el embrague el motor sube de vueltas con su inercia (`syncing`) y eso retiene; si pasa el agarre patinan las motrices. Con acelerador mientras se pasa el cambio, el motor sube (punta-taco).
16. Tren desalineado y pinchadas tiran mucho menos: entran como un ángulo de dirección torcido (`pull`).
17. Carteles: arriba al medio debajo del espejo (`#topc`): roturas fijas hasta boxes (`#breaks`), avisos del momento (`#carWarn`) y copiloto en una línea. El usuario pidió que no tapen la vista.
19. Vuelco: el suelo blando "ara" (`DIG`, en g) y esa fuerza entra al rolido con la gravedad en contra; antes se sumaba un giro directo y volcaba igual en cualquier tierra. Camino compactado y ripio ya no vuelcan con freno de mano; tierra suelta y arena sí, cruzado y rápido.
20. Correr contra el automático (opción del menú, sólo práctica): `src/bot.js` maneja el mismo auto con la misma física, como fantasma (no choca). Tablero: "Automático adelante/atrás: x s" en tramos; en circuitos, en qué vuelta va. Su tiempo sale en los resultados.
21. Bidón de agua (tecla O, parado): en 8 s baja el motor recalentado a ~86 °C y rellena el radiador. Uno por carrera, se recarga en boxes. Sin bidón, enfriar solo tarda ~45 s (~3 min con el radiador roto).
    - Animaciones (`updateService` en carView; `sim.service` = [tipo, avance, rueda]): el piloto se baja por su puerta y rodea el auto por la trompa o la cola si hace falta. Rueda: se agacha, el gato levanta esa esquina (la diagonal queda apoyada), la pinchada sale y queda acostada en el piso, entra el auxilio, baja y vuelve. Bidón: va adelante, lo levanta y lo inclina, sale vapor del capó. Viaja por la red (`sv` en el mensaje `s`) y se graba en la repetición.
22. Volante: la inclinación estaba al revés en los dos autos (arriba del aro hacia el piloto). Ahora `COLUMN_TILT` = +0,42 y la columna va dentro de la geometría del volante, en su eje, desde atrás de la maza hacia el tablero (antes era un tubo aparte que asomaba abajo del centro). El del R12 ahora es el del TS, como en las fotos: cuatro rayos (dos casi horizontales arriba de la maza y dos en diagonal hacia las 4 y las 8), maza rectangular con el rombo.
18. 504 de frente: cabina que se angosta hacia el techo (`taper` en p504Model), trompa del color del auto, faros más altos, giros abajo de los faros.

El usuario probó el 504 y dice que se maneja muy bien (2026-12-04). Trompa alta de 1,4° (`rake` en MODELS de carView), medida en fotos.

Otros pendientes viejos:

- Arreglar el vado de la Quebrada del Yaguareté y revisar Los Colorados, para volver a mostrarlas en el selector.
- Faros de los autos remotos: hoy alumbran con un cono simple, no con el patrón ECE.

## 3CV (Citroën 3CV argentino): hecho, falta que lo pruebe el usuario
- Ficha `C3CV` en `vehicles.js`, modelo en `src/c3cvModel.js` (techo en arco con capota de lona, capó con nervaduras, faros sueltos, guardabarros redondeados, seis ventanillas, volante de dos rayos en V, velocímetro en una caja arriba del tablero, palanca que sale del tablero: R y 1ª a la izquierda, 2ª/3ª en línea, 4ª a la derecha).
- Física nueva: `interlink` en `carSim.suspension` (el resorte de cada rueda mezcla su compresión con la de la otra rueda del mismo lado) y `drive.airCooled` (sin radiador: no pierde agua, la turbina sopla siempre, el bidón no hace falta). El sonido usa `voice.cyl = 2` (una explosión por vuelta).
- Prueba: `tools/c3cv-check.mjs` → 0–96 en 29 s (real 31), máxima 108 km/h (~110), 9° de inclinación al límite (el 12: 4°), 6° de cabeceo frenando, y con la interconexión 22 % menos sacudón de cabeceo en serrucho.
### Datos de la investigación
Datos (fuentes: citroenet.org.uk tabla de fabricados en Argentina, autoweb.com.ar, Wikipedia en/fr 2CV y Dyane, vandepeutte.com ficha 2CV6, yellowgrey.com cajas, 2cv-legende.com):
- 3CV argentino (1969–1979/82): 602 cc bóxer de 2 cilindros enfriado por aire, 74 × 70, 8,5:1; 32 CV a 6750 rpm (probablemente SAE; el 2CV6 francés da 29 ch DIN a 7000), 4,2 mkg a 3500. Cubiertas 5.00 × 15 (125–135). Tambores en las 4. Cremallera. Amortiguadores hidráulicos (en vez de los de fricción del 2CV viejo).
- Peso: ~550–590 kg en vacío (el Ami 8 "pesa 150 kg más": 700 kg). Ficha 2CV6: 585 kg = 343 adelante / 242 atrás → 59 % adelante (motor colgado delante del eje). Con piloto: ~56–57 %.
- Medidas: 2,40 m entre ejes, trochas 1,26 m, ancho 1,48, alto ~1,57–1,60, Cd ~0,51.
- Caja de 4 (2CV6 / 602 cc): 5,203 · 2,657 · 1,786 · 1,316, diferencial 8:33 (4,125). Tracción delantera. Máxima ~110–115 km/h; Dyane 6: 0–96 km/h en 30,8 s.
- Suspensión: brazos tirados (adelante empujados, atrás arrastrados) que actúan sobre un tubo longitudinal por lado con dos resortes: la rueda de adelante y la de atrás del MISMO lado comparten resorte (interconexión delante-atrás, no entre lados). Consecuencias: muy blanda en los pozos y casi sin rigidez al cabeceo (cuando una rueda sube la otra del mismo lado baja), mucha inclinación en las curvas (sin barra estabilizadora), recorrido muy largo. Al inclinarse, la distancia entre ejes crece del lado de afuera. "Batteurs" (amortiguadores de inercia) en las ruedas.
- Para el juego: mass ~665, frontFrac 0,57, axleF ~1,03 / axleR ~1,37, track 0,63, wheelR ~0,29, aero ~0,00078, latMu ~0,7 (cubierta finita). Falta en `carSim.suspension` un parámetro de interconexión (p. ej. `interlink: 0,7`): el resorte de cada rueda usa una mezcla de su propia compresión y la de la otra rueda del mismo lado (pesada por el reparto de peso), así cabecea blando sin cambiar la altura estática. Datos que no encontré: recorrido en mm, frecuencia, ángulo de inclinación medido.

## Ford Falcon De Luxe (1978–81): hecho, falta que lo pruebe el usuario
- El usuario eligió la versión "Standard / De Luxe": la de familia o taxi, con el 3.0, caja de 3 en la columna y banco corrido.
- Ficha `FALCON` en `vehicles.js` (las fuentes están en el comentario).
  - Motor 188 3.0: 84 CV DIN a 4000 rpm, ~183 Nm a 2000. Seis en línea (`voice.cyl = 6`).
  - Caja de 3: 2,99 · 1,75 · 1, diferencial 3,50. Tracción trasera, eje rígido con elásticos.
  - Blanda y sin barra estabilizadora. Dirección lenta, sin asistencia (4,4 vueltas).
- Modelo en `src/falconModel.js`:
  - capó largo y chato, con comba y las puntas redondeadas vistas desde arriba;
  - costados con panza a la altura de la moldura cromada (`sideScale`);
  - techo combado con los bordes redondeados;
  - cabina angosta con hombro de chapa (~80 % del ancho, como en las fotos);
  - parrilla negra de barras verticales, con faros rectangulares (los del De Luxe) y giros que doblan la esquina;
  - faros traseros horizontales anchos;
  - interior: banco corrido, volante grande de dos rayos y palanca en la columna (`columnLever` en el kit de carView).
- Medidas: 1,79 m de ancho, 4,73 m de largo, 2,78 m entre ejes, trochas 1,41 / 1,38 m.
- Prueba (`tools/c3cv-check.mjs`): 0–100 en 16,5 s y máxima de 154 km/h (cambio de 0,5 s en la columna).
  - todofalcon dice 14,8 s, pero es una tabla sin fuente.
  - Medidos: el de 1962 tardó 24 s (Parabrisas). El 3.0 Max Econo de 1990, con 106 CV DIN y caja de 4, tardó 13,9 s.
  - Con 84 CV y caja de 3, unos 16–17 s es lo coherente. No se le inventó potencia.
- El usuario pidió: "fijate bien el ancho" y "es más redondeada". Las dos cosas están hechas.

## Resistencia al daño de cada auto (hecho)
- Nuevo campo `tough: { body, susp }` en cada ficha (1 = normal):
  | Auto | Carrocería | Suspensión |
  |---|---|---|
  | Camión | 1,6 | 1,5 |
  | Falcon | 1,35 | 1,15 |
  | 504 | 1,2 | 1,3 |
  | R12 | 1,0 | 1,05 |
  | 3CV | 0,65 (chapa finita) | 1,35 (se hizo para el campo) |
- `carSim` divide por esos valores todo el daño:
  - golpes y vuelcos → `body`;
  - pozos, piedras, matas y caídas → `susp`.
- Choque entre autos (`collide.js`): el daño sale del cambio de velocidad de cada uno, `2·m_otro/(m_yo+m_otro)`, así que el liviano se lleva la peor parte. Con masas iguales queda igual que antes.
- Prueba: `node tools/damage-check.mjs`.
  - Pared a 60 km/h: camión 12 %, Falcon 14 %, 504 16 %, R12 19 %, 3CV 29 %.
  - 3CV contra el camión, de frente a 45 + 45 km/h: el 3CV queda con 88 % y el camión con 2,5 %.

## Daño en multijugador
- Ya viajaban por la red y se ven en los autos de los demás: las abolladuras, el parabrisas rajado, el humo del motor dañado y las ruedas pinchadas (`dm` y `li`).
- Nuevo: `hx` = [vapor del radiador roto, humo de frenos], para el vapor del capó y el humo de las ruedas de adelante. El vapor de echar agua ya iba con `sv`.
- En `main.js`: `heatOf()` y `heatFx()` sirven igual para el auto propio y para los remotos.
- Las abolladuras ya dependen de la resistencia de cada auto: el mismo golpe le hace más daño al 3CV y eso se ve en la chapa. No hace falta un factor aparte, porque contaría dos veces.

## Lada Niva 1600 4x4: hecho, falta que lo pruebe el usuario
- Ficha `NIVA` en `vehicles.js` (las fuentes están en el comentario).
  - Motor 1570 cc de 80 CV DIN.
  - Caja de 4: 3,242 · 1,989 · 1,289 · 1; diferencial 4,3.
  - Transferencia: alta 1,2, reductora 2,135.
  - 1150 kg, 2,20 m entre ejes, cubiertas 175/80 R16.
- Modelo en `src/nivaModel.js`:
  - una caja corta y alta, con la cabina hueca por dentro;
  - parrilla negra de barras horizontales, con los faros redondos en marcos cuadrados;
  - arcos de rueda marcados, portón casi vertical y faros traseros en las esquinas de abajo;
  - butacas separadas, con las palancas de la reductora y del bloqueo en el túnel.
- Física nueva en `carSim`:
  - `drive.awd` con `split` (cuánto empuja cada eje con el diferencial central libre) y `drive.transfer` [alta, reductora];
  - `this.centerLock` y `this.lowRange`;
  - `driveCap(lt)`: libre, manda el eje que patina primero; trabado, usa todo el peso;
  - `frontDrive()`: qué parte empujan las de adelante (sirve para la cola que se cruza y para la trompa que se abre);
  - con el central trabado en asfalto las cubiertas "barren": frena y cuesta doblar;
  - con el central trabado, el freno de mano traba las cuatro.
- Tecla Y (`diff`): libre (4H) → trabado (4H🔒) → trabado con reductora (4L🔒, sólo parado) → libre. El tablero muestra "4H/4L".
- Arreglo para todos los autos: con el embrague patinando, la inercia del motor ya no frena a las ruedas (`slipping`). Antes, arrancando en subida, no tenían fuerza. Los 0–100 bajaron unos 0,3 s.
- Prueba `node tools/niva-check.mjs`:
  - tierra suelta al 25 %: los 4x2 se van para atrás y el Niva sube 80 m en 20 s;
  - arena al 15 %: el Niva hace 92 m, el R12 14;
  - 0–100 en 21,5 s (datos: 20–23) y máxima de 134 km/h (132).

## Chevrolet C-10 1966: hecha, falta que la pruebe el usuario
- El usuario pidió "una C10 de la época". La única ficha completa que encontré es la de 1966 (Parabrisas n.º 63, vía archivodeautos), así que es esa.
- Ficha `C10` en `vehicles.js`:
  - motor 230 de 3789 cc, 125 HP SAE;
  - caja de 3 en la columna (2,798 · 1,687 · 1), diferencial 3,73, cubiertas 6.50 × 16;
  - atrás eje rígido con espirales y barra Panhard (no elásticos); tambores en las cuatro.
- Modelo en `src/c10Model.js`:
  - trompa ancha y chata, con parrilla de barras horizontales y los faros redondos en las puntas;
  - caja Stepside: guardabarros traseros por fuera, estribos y faritos redondos en los guardabarros;
  - piso de madera; banco corrido; tablero pintado del color de afuera; volante grande.
- Prueba: 0–100 en 18,8 s (prueba de época: 18), máxima de 133 km/h (129,6) y 39 m para frenar de 80 (40,9).

## Multijugador: red nueva (pedido el 2026-12-05): hecho, falta probarlo con otra persona
El usuario pidió resolver los cinco puntos flojos, conectar a los invitados entre sí, fijar quién sigue como anfitrión, y ver opciones que no dependan de Render.
- **Estados con hora y número:** cada estado lleva `ts` (hora de la sala) y `n` (número). Los repetidos o viejos se descartan (`Session.gotState` y `RemoteCar`).
  - La hora de la sala es la del anfitrión (`hostNow()`). El que hereda la sala conserva su diferencia de reloj, así la hora no salta.
- **Auto remoto (`src/remoteCar.js`):** se predice desde el último estado con el tiempo real desde que se mandó, más velocidad y aceleración. Cuando llega uno nuevo, el salto se descuenta de a poco (la mitad en ~0,08 s); si es de más de 6 m se corrige de una.
  - También tiene `delay` para dibujarlo en el pasado interpolando. Se descartó porque da más error y no es más suave: chocarías contra un auto que no ves.
  - `node tools/net-check.mjs` mide antes y ahora con cuatro redes simuladas. Error medio: directo 1,41 → 0,01 m; Render 2,81 → 0,12 m; datos móviles malos 3,56 → 0,15 m (con tirones en 74 % → 1 % de los cuadros).
- **Malla (`src/mesh.js`):** una RTCPeerConnection por par, con un canal `negotiated` sin orden ni reenvíos. La señalización va por la sala (mensajes `sig`), así que no hace falta otro servidor.
  - Inicia el de id menor. Si no conecta en 15 s, se reintenta a los 20 s. Cada invitado manda `lk` (con quiénes está conectado directo) y el anfitrión sólo reenvía a los pares sin enlace directo.
  - TURN: `TURN_CREDENTIALS_URL` en netconfig (vacío; sin él, el par que no conecta sigue por la sala).
- **Sucesión del anfitrión:** sigue el primero de la lista (el que entró antes). La carrera no se corta.
  - Por servidor: `server.js` pasa la sala (`promoted` / `hostchange`); el anfitrión le avisa al servidor quién sigue (`heir` en `info`).
  - PeerJS y pestañas: el sucesor toma el mismo código y los demás se vuelven a conectar con el mismo id. Durante 25 s se les guarda el lugar (`away`).
  - El servidor revisa cada 8 s si las conexiones siguen vivas (antes, cada 25 s).
- **Pestañas (`?local=1`):** ahora se mandan un latido; cerrar una pestaña se nota a los 4 s.
- **Panel de red, tecla F3** (sólo en sala): cómo llega cada jugador (directo / por la sala / por el anfitrión), ping, pérdida, antigüedad del último estado y cuánto corrige.
- **Pruebas:**
  - `node tools/mesh-check.mjs` (pestañas) y `node tools/mesh-check.mjs --servidor` (server.js, antes `npm run build`): sesión real de 4 jugadores con WebRTC simulado, dos pares que no conectan directo, y el anfitrión que desaparece en carrera.
    - Resultado: todos reciben a todos; el sucesor toma la sala a los 4,8 s por pestañas y 0,1 s por servidor.
  - En Chrome con tres pestañas (`?local=1`): sucesión en la sala de espera y en carrera, con el panel F3.
- **Hallazgo:** en la compu del usuario, Chrome no logra conectar WebRTC ni siquiera entre dos conexiones dentro de la misma página (ICE queda en "new" o "checking"). Probable causa: macOS sin permiso de "Red local" para Chrome (Ajustes del Sistema › Privacidad y seguridad › Red local). Explica por qué PeerJS falló en noviembre. Entre dos casas distintas debería andar; si no anda, sigue por la sala.
- **Render:** el servidor tiene que redesplegarse para la sucesión por servidor (Render lo hace solo al subir a main). Con el servidor viejo, si se va el anfitrión los invitados reintentan 30 s y vuelven al menú, como antes.
- **Opciones sin Render.** Decisión del usuario (2026-12-05): por ahora se sigue con Render; las opciones quedan anotadas para más adelante (recomendada: Cloudflare).
  - Cloudflare Workers + Durable Objects (plan gratis): mismo protocolo que server.js, no se duerme (Render gratis se duerme a los 15 min y tarda ~1 min en despertar), y está más cerca.
  - Señalización sin servidor (estilo Trystero: Nostr, MQTT o BitTorrent públicos): sin servidor propio, pero depende de terceros y no hay respaldo si la conexión directa falla.
  - PeerJS (ya está) + TURN de Cloudflare (1000 GB/mes gratis; necesita un worker chico para sacar credenciales).

## Cuesta en subida, auto en la lista de pilotos y caja manual (pedido el 2026-12-05): hecho
- **Cuesta del Obispo en subida** (`cuesta-r`, más los tramos `cuesta-r-1` a `cuesta-r-5` en `src/worlds/index.js`): la misma pista dada vuelta con `reverseTrackData`, sobre su propia base (`realBase('cuesta-r')`).
  - Los tramos son los de la bajada recorridos al revés (la columna `kmDown` dice cuál es cuál).
  - Va de la quebrada (2.200 m) al abra (3.320 m): sube 1.125 m en 23,5 km. `altitude` sigue en 3322 porque la altura 0 de la pista es la del abra.
- **Lista de pilotos (HUD, multijugador):** debajo de cada nombre, en chico, el auto (`#board .who small`).
- **Caja manual:** ya andaba en todos los autos reales con G. `node tools/manual-all-check.mjs` lo comprueba: todas las marchas entran y el 0–100 queda igual o un poco mejor que con la automática.
  - La descripción del R12 decía "automática en el juego"; se corrigió, y el menú ahora dice en cada auto real que se cambia con G.
  - Falta que el usuario diga si quería que los autos reales sean SÓLO manuales.
- **Tiempos del automático** (los corrí en la consola con `Bot`, f = 0,85):
  - Subida completa: truck 17:35 · 504 23:56 · R12 24:25 · Falcon 24:58 · C-10 25:50 · Niva 27:09 · 3CV 29:16.
  - En subida el Niva cae al penúltimo puesto: le falta motor, no agarre.
  - Falta medir la bajada completa: la prueba no esperó a que cargara la pista y midió la subida dos veces.
- `tools/c3cv-check.mjs` ahora incluye al truck.

## Polvo, pestaña oculta, largada limpia, caja manual, calor, freno motor, cabina y luces auxiliares (pedido el 2026-12-05): hecho, sin subir
- **Polvo** (`carDust` en main.js):
  - Sale de lo que hacen las cubiertas: rodando ∝ velocidad, más m/s de patinamiento (de costado, ruedas que giran en falso con `sim.spin`, ruedas trabadas frenando fuerte).
  - Más con auto pesado (√masa), casi nada con lluvia o piso mojado. Un tipo de suelo más suelto larga más.
  - Más espeso y más grande (pool de nubes 2600). Adentro de la nube se ve a unos 14 m.
  - Prueba: a 15 m detrás del automático, densidad 0,8–1 (casi no se ve); a 40 m, 0,1. Sigue a 60 cuadros por segundo.
- **Pestaña en segundo plano:** el navegador frena `requestAnimationFrame`. Un Worker da un pulso cada 33 ms y `hiddenStep` sigue simulando y mandando el estado (sólo en sala).
  - `mp.js` descuenta el intervalo de envío en vez de ponerlo en 0: ahora salen 25 estados por segundo de verdad (antes 15–20).
  - Probado con dos pestañas `?local=1` simulando la oculta: 25/s y el auto se sigue moviendo.
- **Largada:** `prepareRace` apaga siempre luces, altas, guiños, balizas, bocina, limpias, auxiliares y diferencial trabado/reductora. También de noche.
- **Caja:** los autos de época son SIEMPRE manuales: se sacó la tecla G de caja y `polvareda.manual`. El truck sigue automático.
- **Calor por mal uso** (`burn()` en carSim.js): rozamiento interno de verdad (fmep de Heywood ∝ N²) más bombeo.
  - Ir mucho rato cerca del corte en una marcha corta calienta más: R12 a 50 km/h en llano, 1ª 93 °C contra 4ª 84 °C.
  - Ahogado en marcha larga en subida también calienta: 4ª 92 °C contra 3ª 89 °C.
  - Pruebas: `node tools/heat-gear-check.mjs` y `node tools/temp-check.mjs`.
- **Freno motor** (`motoringTorque` en carSim.js): mismo rozamiento más ~1 bar de bombeo con la mariposa cerrada, según la cilindrada (`displ` en vehicles.js).
  - Antes era la mitad en los seis cilindros. Ahora ~42 Nm a 4600 rpm en el R12 y ~95 Nm a 3500 en la C-10.
  - `node tools/engbrake-check.mjs` da 0,11–0,15 g. El 0–100 no cambió.
- **Vista de cabina:** el ojo estaba bien ubicado (1,17 m de alto, ~55 cm del volante). El campo visual era de 76° de alto (110° de ancho, un gran angular).
  - Ahora es de 62° más 0,14° por m/s.
- **Luces auxiliares** (G, `src/auxLights.js`): cada auto las suyas.
  - R12: dos Cibié Oscar sobre el paragolpes. 504: cuatro redondos tipo Safari. 3CV: dos antinieblas Marchal amarillos. Falcon: dos Hella grandes tipo TC. Niva: barra de techo con cuatro. C-10: dos rectangulares en la cabina. Truck: barra de techo.
  - Haces: largo alcance, antiniebla y de techo (máscaras `AUX_BEAMS`). Un foco por lado.
  - Por red van en el bit 16384 de `li`, y se ven en las repeticiones.

## Niebla en bancos y animales más tercos (2026-12-06), sin subir
- **Niebla** (heightFog.js `hfBank`/`fogBankAt`, main.js updateWeather): la niebla del clima (zonas `weather` y la que entra durante la etapa) ya no achica la vista pareja alrededor: son bancos de 100–300 m a ras del suelo (techo ~25 m sobre la altura del terreno bajo la cámara), con aire limpio entre medio, que el viento corre despacio. Más niebla = cubren más (hasta ~60 %) y son más espesos (adentro se ve a ~40–60 m). La niebla común sólo se acerca un poco afuera y mucho adentro de un banco. La capa de nubes de la parte de arriba de la Cuesta (fogAlt, `hfDens`) también va en bancos sueltos de 150–400 m con huecos limpios (antes era pareja), y adentro es más espesa (0,11 × max en vez de 0,075).
- **Nube a media bajada** (Cuesta, `fogMid` en cuesta.js, `hfMid` en heightFog.js): mar de nubes entre 330 y 530 m bajo la cumbre (km ~8,5–13 de la bajada), techo ondulado y casi sin huecos. Desde el km ~7–8 se ve abajo en el valle, se entra y se sale por abajo. La nube de la cumbre se subió (base a −290, llena desde −90: hasta el km ~7) para que quede un claro entre las dos. Vale también en subida.
- **Rendimiento de la niebla** (2026-12-06, sin subir): la versión subida (03cb3b0) era muy pesada en la Cuesta (16 muestras × ruido de seno de dos nubes por píxel, en cada material). Ahora: el ruido sale de una textura de 256×256 que se repite (una lectura por muestra; `nAt` es la misma cuenta en JS), 6 muestras sólo en el pedazo del rayo que pasa por alturas con nube, y los bancos 7 muestras sólo debajo de su techo. Medido con los relojes de la placa (EXT_disjoint_timer_query) a resolución ×2: dentro de la nube del medio la vista principal bajó de ~69 ms a ~10–16; sin nube ~8. Las mediciones varían mucho entre tandas (la placa se calienta): comparar siempre dentro de la misma tanda.
- **Espejos de cabina**: cada uno dibuja la escena entera. Ahora el interior se actualiza un cuadro sí y uno no y los exteriores se turnan (cada uno 1 de cada 4); el retrovisor de la vista de afuera, uno sí y uno no. Achicar el `far` de los espejos corta el cielo: no se hizo.
- **La nube moja** (main.js updateWeather, `mist`): cuanto más espesa la nube o el banco de niebla donde está el auto, más se moja el camino (`sim.wet`) y el parabrisas; sin lluvia se seca en ~45 s (con lluvia, 120). En la nube del medio: ~0,4 de mojado a los 20 s.
- **Animales** (animals.js): con la bocina se quedan mirando antes de moverse (vaca 1,5–3 s, burro 1–2,6 s, guanaco 0,4–1 s), salen a su paso (vaca ~1,3 m/s, burro 1,7, guanaco 4,2) y algunos cruzan para el otro lado (vaca 35 %). Hay que estar a menos de 50 m (antes 75). A veces no le dan bola y hay que volver a tocar (vaca 30 %, burro 55 %). Chocados siguen saliendo rápido.
- Probado en la Cuesta km 10–15 con niebla forzada (bancos y claros) y una vaca: tardó ~9 s en despejar el camino.

## Fuera del camino más difícil (2026-12-06), sin subir
- Pedido: en la Cuesta convenía cortar por el cerro con la Niva. El usuario no quiere penalidades ni volver al camino: que sea más difícil.
- **Daño** (carSim.js): el usuario no quiere que cada golpe rompa más, sino que el daño llegue más lejos. Los golpes rompen lo mismo que antes, pero muy golpeado el auto pierde hasta 60 % de fuerza (antes 35 %; curva d^1.3, así lo poco golpeado casi no cambia) y la suspensión rota saca hasta 50 % de agarre (antes 30 %). Las matas espinosas pinchan 3 veces más (a veces revientan) y las piedras dañan desde 25 km/h.
- **Cuesta** (cuesta.js): el doble de monte espinoso y de piedras hasta ~260 m del camino.
- **Sin "volver a la pista":** R sólo empuja el auto volcado. El que se va del camino vuelve manejando.
- **Pirca:** más baja (55 cm), choca hasta su altura (antes 40 cm más: no se podía saltar), de costado hace rolar, y tiene huecos de 4 a 16 m. (Vale para todas las pistas armadas con cuesta.js.)
- Probado: `tools/damage-check.mjs` y que la Cuesta carga sin errores. No probado manejando fuera del camino con la Niva.

## Pista nueva: Médanos de la costa (2026-12-06), sin subir
- Circuito de 2,7 km, 3 vueltas: recta en la playa firme (largada), cortadero norte (cresta ciega), rodea el médano grande, orilla de la laguna, pinar con dos horquillas, médanos bajos y cortadero sur con curva cerrada antes de la largada. Parador junto a la recta: parando ahí se arregla el auto.
- Se arma con `node tools/route-medanos.mjs --build` → `src/tracks/medanos.json` + `medanos-sat.jpg` (sin `--build`: el boceto en `.cache/medanos/trazado.html`). Se juega con buildCuesta, igual que el Yaguareté.
- Cambios para que funcione: `Track.fromPolyline` acepta `closed` (circuito en vueltas); buildCuesta arma la largada y los controles de un circuito (`data.closed`, `laps`, `id`, `animals`). Nuevos suelos del camino: arena firme (`sand`) y arena suelta (`softsand`). Nuevos tipos de terreno: arena mojada de la orilla (9) y piso del pinar (10). Vegetación nueva: pinos, pasto de médano y juncos (zonas playa/medanos/pinar/laguna). `extras.lakes` dibuja el mar y la laguna.
- Probado en el navegador: carga sin errores, cuenta las vueltas, se ven la playa, los médanos, la laguna y el pinar. R12 en la playa: 83 km/h a los 12 s. Falta probarla dando vueltas enteras manejando.

## Polvo detrás de otro auto: sin cortina (2026-12-06), sin subir
- Problema: al entrar en la nube de otro auto la niebla del mundo se cerraba a 14 m y teñía de marrón todo el paisaje (también lo que no tenía polvo), y bombeaba: la densidad en un solo punto saltaba de 0,2 a 1 en medio segundo y la visión iba de 420 a 17 m ("cortina marrón que baja").
- Ahora (`applyDustFog` en main.js, `DustCloud` en effects.js): la densidad se promedia en la cámara y 6, 14 y 25 m hacia donde mira, cambia de a poco y satura suave; la niebla queda en bruma (no baja de 70 m, tiñe a lo sumo 60 %). El polvo espeso lo dibujan las partículas: ya no se apagan hasta 12 m de la cámara sino a menos de 4 m. El polvo recién largado por el propio auto aparece de a poco (no tapa la cámara de atrás). Nube algo menos densa (emisión 13 en vez de 20 por s a fondo, opacidad 0,36).
- Probado siguiendo al automático por el Desierto: el polvo se ve sobre el camino, el paisaje no se tiñe y la visión queda entre 315 y 390 m sin saltos. No probado de cerca detrás de otro auto en multijugador.

## Copiloto: vuelven los carteles (2026-12-06), sin subir
- Se probó que el copiloto cantara las notas con la voz del navegador (`speechSynthesis`) y sin carteles; al usuario no le gustó esa voz y pidió volver a los carteles. main.js y pacenotes.js quedaron como en el último commit (carteles, N los prende/apaga).
- **Animales:** el cartel sale recién cuando están cerca y adelante (a ~3 s de llegar, nunca a menos de 45 m), en `animals.js`. Antes salía a 150 m en cualquier dirección.
- **Voz propia (en pausa desde el 2026-12-06):** el usuario no quiere la voz del navegador; mientras tanto, carteles. Lo probado está en `tools/voice/` (los audios y `rec/`, `out/` no se suben):
  - `synth.mjs`: voz armada desde cero por formantes. Ajustada con "cuatro derecha larga": rr de dos toques en "larga", g suave "de atrás", t suave, cua de un tirón (sigue sonando "pua"). `robot.mjs` la hace robótica.
  - `units.mjs` + `frases.mjs`: voz armada con pedazos de la voz del usuario (lectura de 8 min, `rec/voz3.wav`). Alineado con HMM entrenados con la propia grabación, uniones en medio del sonido, curva de tono continua. "cuatro derecha larga" se entiende bien; "izquierda" y frases largas, a medias. Correr con `RR0=1`.
  - `guion.md` (largo) y `guion-corto.md` (118 palabras) para grabar al usuario en tono de copiloto: es lo que falta para que la voz con sus pedazos ande bien.
  - El reconocedor (whisper) no sirve para juzgar frases cortas: inventa. Lo que vale es lo que escucha el usuario.

## Dodge 1500 automático, niebla opcional, freno de mano (2026-12-06)
- **Dodge 1500 automático** (`D1500` en vehicles.js, dibujo en `src/d1500Model.js`): datos de la prueba de Corsa n.º 463 (abril 1975, en testdelayer.com.ar): 1.5 de 72 HP SAE, Borg Warner 45 de 4 (3,00 · 1,94 · 1,35 · 1, dif. 3,89), rueda 0,278 m. `node tools/d1500-check.mjs` lo compara con la prueba (0–100 17,3 s contra 18; máxima 144,7 contra 143,65; cambia a 49/75/108 contra 45/75/110; frena 56,4 m de 100 a 0). El tramo de 100 a 120 km/h le sale más rápido que en la prueba (28 s contra 32 de 0 a 120).
- **Caja automática con convertidor** (`drive.converter` en carSim): stall 2300 rpm, multiplica 2:1 → 1:1, cambia según cuánto se pisa, kickdown, arrastra en D sin pedales (~3,6 km/h en llano), retiene la mitad con el motor. Palanca R · N · D · 3 · 2 como en las manuales (`sim.manual = true`; `shift(+1)`/E la empuja hacia R, `shift(-1)`/Q hacia 2; la R entra sólo parado; `sim.autoMax` limita la marcha en 3 y 2). Se larga en D. El freno (espacio y también S/↓) sólo frena, nunca pone reversa (`pedalBrake`). En D y en R camina solo sin pedales. El bot lo maneja en el modo automático viejo (`manual = false`). Tablero: "D 2ª", "3 3ª", "N", "R".
- **Niebla y nubes opcional**: casilla en el menú (`polvareda.fog`, prendida por defecto). Apagada no hay nube de cumbre ni la del medio, ni bancos del clima ni neblina de la quebrada (y no moja); lluvia y viento siguen. Es sólo de cada uno (no va por la red).
- **Trompo con freno de mano** (todos los autos): el giro de la carrocería estaba atado a la velocidad hacia adelante; al quedar de costado (90°) esa velocidad es cero y el giro se frenaba de golpe (~480°/s²) y el auto quedaba clavado de costado. Ahora, muy cruzado, el roce de las cubiertas lleva el giro hacia lo que pide la dirección a ritmo parejo (~6·mu rad/s², unos 275°/s²), y el freno de mano hace girar menos (×1,25 en vez de ×1,6; tope ×2,2 en vez de ×3). Desde 60 km/h con el volante a fondo: tirón de 0,4 s → ~20°, 0,8 s → ~60°, mantenido → ~90–105°. `HB=0.8 node tools/handbrake-check.mjs [auto] [km/h] [suelo]` lo muestra cuadro por cuadro. Las curvas normales no cambian (car-check da igual).
- **Largada del automático**: en la cuenta regresiva `sim.hold` lo tiene frenado (si no, en D caminaba solo antes de la señal).

## Falcon Sprint y Torino 380 W (2026-12-06), sin subir
- **El Falcon ahora es el Sprint** (mismo id `falcon`, así no se pierden récords): prueba de Corsa n.º 602 (dic. 1977): 3.6 de 166 HP, caja de 4 al piso (2,85 · 2,02 · 1,35 · 1, dif. 3,07), rueda 0,309 m, 1281 kg. `node tools/car-check.mjs falcon`: 0–100 10,5 s (Corsa 10,8), 1000 m 32,0 (32,5), máxima 179,4 (179,6), 100–0 52,6 m (52,7). El arranque de 0 a 60 sale más rápido que en la prueba (4,4 contra 5,5: Corsa culpa al zapateo de la cola). Dibujo: butacas con consola, palanca al piso, interior negro, cuentavueltas, volante de cuero de tres rayos, espejos en los guardabarros, llantas cromadas de cinco ventanas, sin la moldura cromada del De Luxe. La palanca de columna quedó como `columnGearLever` (la usa la C-10).
- **IKA Torino 380 W cupé** (`TORINO`, `src/torinoModel.js`): prueba de Parabrisas n.º 80 (ago. 1967): Tornado 3.8 con tres Weber, 176 HP, ZF de 4 al piso (2,83 · 1,85 · 1,38 · 1, dif. 3,07), rueda 0,326 m; peso no publicado (~1270 kg supuesto). car-check: máxima 199,0 (199,4), 0–140 18,1 (18,8), 100–0 51,1 (51); 0–100 da 9,6 (10,3). Subvirador marcado (`understeer` 0,0095). Dibujo: cupé hard-top de dos puertas sin parante, cuatro faros redondos en la parrilla, luneta larga, cadera atrás, traseros anchos con panel cromado, antinieblas de iodo, tablero de madera, volante con aro de madera, taza con centro rojo. Auxiliares: dos Marchal redondos (como en Nürburgring).
- **Espejo del Torino**: la chapa de la caída del techo tapaba la luneta entera; ahora son dos parantes anchos a los costados y el espejo de adentro apunta más abajo (luneta muy inclinada).
- **Niebla en las salas la decide el anfitrión** (como daño y noche): casilla `lobbyFog` en la sala, `session.fog` viaja en el mensaje `start` (si no viene, con niebla). En el dibujo se usa `fogOn`: fuera de una sala es la preferencia propia; al largar en sala, la del anfitrión; al volver al menú, otra vez la propia. Probado con dos pestañas (?local=1).

## Récords de todo el servidor (2026-12-07)
- `server.js`: `GET /records.json` y `POST /records` ({track, car, t, name}): guarda el mejor tiempo de cada pista (general, con auto y nombre) y el de cada auto. Valida ids, tiempo entre 15 s y 3 h, un envío cada 3 s por IP, máx. 60 pistas/autos. Persiste en Upstash Redis si Render tiene `UPSTASH_REDIS_REST_URL` y `UPSTASH_REDIS_REST_TOKEN` (clave `polvareda:records`); si no, en `records.json` (en Render se borra al dormirse). Sin firma: cualquiera podría mandar un tiempo falso (alcanza para jugar entre amigos).
- Juego: `race.onLap` manda cada vuelta (en los tramos, el tramo entero) sólo en carrera de verdad (no manejando libre en la sala). Con `vite` (DEV) NO manda tiempos al servidor online, sólo si lo sirve el propio server.js. Panel "Récords" en el menú (pista elegible, general + cada auto), aviso al batir uno, y en los resultados la línea con el récord del servidor.

## Colectivo Mercedes LO 1114 (2026-12-07), sin subir
- Pedido: "colectivo Marcos Rueda, un 1114 el viejo". No encontré ninguna carrocera/colectivo "Marcos Rueda" (ni en BusARG ni en notas del 1114): armé la carrocería urbana "frontal" típica de los 70 (caja recta, frente plano con parabrisas de dos hojas y cartel de recorrido, motor adentro al lado del chofer, puertas plegadizas adelante del eje y al medio del lado derecho, dos colores con molduras cromadas y fileteado, duales atrás). Si el usuario pasa foto/nombre, ajustar `src/busModel.js`.
- Ficha (`BUS`, id `bus`): OM 352 5,7 l, 130 CV DIN a 2800 (regulado), 37 mkg a 2000; caja G 3/36 de 5: 8,98 · 4,769 · 2,754 · 1,66 · 1, reversa 8,29; diferencial 40:7 (5,714); 9.00 × 20 (r 0,49); 4,83 m entre ejes, 8,6 de largo, ~7200 kg. car-check: máxima 91,1 km/h (ficha LPO 1113 con el mismo conjunto: 90,1), 0–60 30 s, 80–0 49,5 m. Fuentes: Parabrisas (7 datos del 1114), Autoweb, Wikipedia OF 1114, viacircular LPO 1113.
- Cambios generales para un vehículo grande: choques con N círculos (`colZ`; collide.js), margen de la grilla 1,32 m, cámara de atrás y del menú más lejos/alta (`camBack`, `camUp`), espejo de pantalla detrás de la cola según `colR`/`roof`, rueda trasera aparte en el kit (`wheelRear`, duales). Espejos del colectivo: los dos de brazo largo (sin interior).

## Unimog 406 (U 84) y colectivo deshabilitado (2026-12-07), sin subir
- El colectivo (`BUS`) sigue en vehicles.js y busModel.js pero fuera de `VEHICLES` (pedido del usuario: "dejalo deshabilitado por ahora"). Un `polvareda.car = 'bus'` guardado cae al trophy truck.
- `UNIMOG` (`src/unimogModel.js`): OM 352 de 84 PS / 254 Nm, regulado a 2800; caja UG-2/27 de 6 en dos grupos (14,53 · 8,66 · 4,50 · 2,69 · 1,65 · 1, foro pirate4x4 — no oficial) y DOS reversas (`reverseRatios`, supuestas 14,0 y 8,4); pórtico 2,07 × diferencial 3,14 = 6,5; 10.5–20 (r 0,48). car-check: máxima 80,4 km/h (U 80 de Wikipedia: 79), 0–60 29,6 s arrancando en 1ª.
- Sim nueva (sólo para `drive.partTime` / `drive.axleLocks`, los demás autos no cambian):
  - `partTime`: sin diferencial central; `centerLock` = delantera conectada (4x2 si no).
  - `axleLocks`: diferencial abierto en cada eje = 2 × la rueda más liviana / suma del eje (`wLoad` desde la suspensión, `axOpen` suavizado); con `axleLock` las dos ruedas juntas pero cuesta doblar (y en asfalto barre).
  - Tecla Y: 4x2 → 4x4 → 4x4 con bloqueos (se ponen andando). HUD "4x2/4x4🔒", reversas "R1/R2".
  - Reversas en general: `gear < 0` (antes `=== -1`), `maxReverse × número de reversa`.
- Dibujo: ejes pórtico con tubo más alto que la maza y la caja de engranajes en cada rueda (`MODELS.unimog.portal`, eje delantero rígido también), espirales amarillos a la vista, tubos de empuje y caja al medio, barras Panhard, capó angosto con ranuras, guardabarros chatos con los faros, cabina cuadrada, caja con barandas, auxilio parado en la caja, paragolpes con placa de implementos y toma de fuerza, tacos en V. Espejos de brazo a los dos lados.
- Medidas revisadas contra la ficha: largo 4,18 m de paragolpes a paragolpes (era 4,42), cabina casi sobre el eje delantero (`CAB_F` 0,74), capó de 1 m, caja de 1,9 m (de fábrica 1950 × 1890), ancho 2,14 sin espejos, alto 2,31 al techo, trocha 1,56, rueda 0,48.
- Motor corregido: OM 353, 84 PS a 2550 (régimen nominal), corta ~2900; final 6,527 (27:13 × 22:7). Máxima 76,5 km/h (Traktorenlexikon 80; foro 72 a 2550).
- Pendiente (todos los autos): el tope de tracción ahora lleva `normal.y²` (en pendiente las ruedas apoyan con g·cos). Antes cualquier 4x4 subía 140 %. `node tools/slope-check.mjs <id>`: Unimog 4x2 25 % · 4x4 50 % · bloqueos 55 % en tierra; Niva 4L 65 %; C-10 25 %. En caminos normales (≤ 15 %) casi no cambia.
- Pendiente de probar jugando: los bloqueos fuera del camino (no hay prueba que cruce ejes).
- Idea para después: aplicar el diferencial abierto a todos los autos (hoy los demás tienen tracción "ideal").
