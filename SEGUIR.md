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
  - `rev-check.mjs`: velocidad en reversa.
  - `manual-check.mjs`: caja manual y frenos.
  - `downshift-check.mjs`: rebajes y freno motor.
  - `temp-check.mjs`: temperatura del motor.
- El servidor online es Render, plan gratis: https://polvareda.onrender.com/ (`RELAY_URL` en `src/netconfig.js`).

## Mapa del código

| Archivo | Qué tiene |
|---|---|
| `src/main.js` | Loop, cámaras, HUD, luces y faros (patrón ECE con cookies), clima, polvo (`carDust`, `applyDustFog`), teclas (`handleKeys`), multijugador del lado del juego |
| `src/carSim.js` | Física: paso fijo de 1/120 s, suspensión por rueda, caja auto/manual (`shift`), motor (`initMechanics`, `updateMechanics`: llave, temperatura, radiador), pinchaduras y auxilio (`spareChange`) |
| `src/vehicles.js` | Fichas: `truck` (arcade) y `r12` (Renault 12 TS realista, calibrado con la prueba Parabrisas 1977) |
| `src/carView.js` | Modelos 3D: luces, tablero (relojes y testigos), espejos con render target, limpiaparabrisas y vidrio sucio, palanca, eje rígido, ruedas pinchadas |
| `src/r12Model.js` | Geometría del R12 y su interior |
| `src/audio.js` | Todo el sonido sintetizado con Web Audio: motor, chillido, bocina (propia y ajena), arranque, relé |
| `src/effects.js` | `Dust` (partículas cortas) y `DustCloud` (nube que queda colgada, `densityAt`) |
| `src/input.js` | Acciones configurables (`ACTIONS`), guardadas en `localStorage` con la clave `polvareda.keys`. Al agregar una acción nueva, se le dan sus teclas por defecto si están libres |
| `src/mp.js` | Sala y estado remoto. El campo `li` lleva bits: luces, altas, freno, reversa, guiños, bocina (128), limpia (256·modo) y ruedas pinchadas (1024<<k) |
| `src/heightFog.js` | Niebla de altura dentro del shader de niebla de three.js |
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
9. ~~Animales cruzando~~ ✔ (`src/animals.js`: vacas y burros en la Cuesta, guanacos en el desierto; la bocina los apura; son locales a cada jugador).

Nota: el modo automático no dejó hacer commit desde la sesión, así que esto quedó sin commit. Preguntar antes de subir.

Otros pendientes viejos:

- Arreglar el vado de la Quebrada del Yaguareté y revisar Los Colorados, para volver a mostrarlas en el selector.
- Faros de los autos remotos: hoy alumbran con un cono simple, no con el patrón ECE.
