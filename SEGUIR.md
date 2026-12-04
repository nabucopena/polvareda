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
| `src/mp.js` | Sala y estado remoto. El campo `li` lleva bits: luces, altas, freno, reversa, guiños, bocina (128), limpia (256·modo) y ruedas pinchadas (1024<<k) |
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
    - Pendiente: animación del cambio de rueda (y quizás la del bidón).
18. 504 de frente: cabina que se angosta hacia el techo (`taper` en p504Model), trompa del color del auto, faros más altos, giros abajo de los faros.

El usuario probó el 504 y dice que se maneja muy bien (2026-12-04). Trompa alta de 1,4° (`rake` en MODELS de carView), medida en fotos.

Otros pendientes viejos:

- Arreglar el vado de la Quebrada del Yaguareté y revisar Los Colorados, para volver a mostrarlas en el selector.
- Faros de los autos remotos: hoy alumbran con un cono simple, no con el patrón ECE.
