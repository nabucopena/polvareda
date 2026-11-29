# Polvareda — rally del desierto

Juego de carreras off-road 3D para navegador, inspirado en las carreras del desierto de Baja California.
Una pista de ~2 km que atraviesa cuatro zonas (dunas, cañón rojo, monte y salar), 3 vueltas,
modo práctica y **multijugador con amigos por link** (hasta 8, con choques entre autos).

## Cómo correrlo

```bash
npm install
npm run dev        # abre http://localhost:5173
npm run build      # genera dist/ (archivos estáticos para subir a cualquier hosting gratuito)
```

## Controles

| Acción | Teclado | Joystick |
|---|---|---|
| Acelerar | W / ↑ | Gatillo derecho |
| Frenar / reversa | S / ↓ | Gatillo izquierdo |
| Doblar | A D / ← → | Stick izquierdo |
| Freno de mano | Espacio | A |
| Volver a la pista | R | Y |
| Cambiar cámara (cerca / lejos / capó) | C | X |
| Calidad gráfica (auto/alta/media/baja) | Q | — |
| Menú / panel de la sala | Esc | — |
| Sonido on/off | M | — |
| Reiniciar | Enter | Start |

## Estructura

| Archivo | Qué hace |
|---|---|
| `src/main.js` | Menú, sala, bucle principal (física a 120 Hz fija), cámara, HUD |
| `src/mp.js` / `src/net.js` | Sesión multijugador (jugadores, autos remotos) y conexión WebRTC / prueba local |
| `src/collide.js` | Choques contra el escenario y entre autos |
| `src/biomes.js` | Zonas del mapa y su relieve |
| `src/quality.js` | Niveles de calidad y ajuste automático según FPS |
| `src/carSim.js` | Física arcade del vehículo. **Sin gráficos**: reutilizable en un servidor |
| `src/carView.js` | Modelo 3D low-poly, suspensión y rebote visual |
| `src/track.js` | Circuito (spline), perfil con saltos y whoops, búsqueda del punto más cercano |
| `src/terrain.js` | Mapa de alturas del desierto; la física usa la misma superficie que se dibuja |
| `src/props.js` | Cactus, rocas, pilares, arbustos, árboles, estacas (se voltean), arcos |
| `src/effects.js` | Cielo y partículas de polvo |
| `src/race.js` | Cuenta regresiva, controles en orden, vueltas, mejor vuelta (localStorage) |
| `src/input.js` / `src/audio.js` | Teclado + Gamepad API; motor sintetizado con Web Audio |

Todo el mundo se genera a partir de una semilla (`SEED` en `main.js`), así que todos los jugadores
obtienen exactamente la misma pista sin descargar nada.

## Jugar en red local (lo más confiable)

Igual que en el proyecto 2D: una compu hace de servidor y las demás de la misma red (Wi-Fi o cable) se conectan.

1. En la compu anfitriona, en esta carpeta, la primera vez: `npm install`. Después, cada vez: `npm run lan`.
2. El servidor muestra una dirección tipo `http://192.168.x.x:8080`. En la anfitriona también sirve `http://localhost:8080`.
3. "Crear sala con amigos" y pasar el link (ya trae la dirección de red, no "localhost").
- Si macOS pregunta si `node` puede aceptar conexiones entrantes, respondé que sí.
- Si el puerto 8080 está ocupado, usa el siguiente libre y lo muestra.

## Multijugador (cómo funciona)

- **Con servidor (`server.js`, red local u online):** cada navegador se conecta sólo al servidor por WebSocket y
  el servidor reenvía los mensajes de cada sala. Funciona en cualquier red. El juego lo detecta solo
  (al abrirse desde ese servidor). Para publicarlo online gratis está `render.yaml` (Render, plan gratuito);
  para que la versión de GitHub Pages use un servidor online, poner su dirección en `RELAY_URL` (`src/netconfig.js`).
- **Sin servidor (GitHub Pages):** conexión directa entre navegadores (WebRTC/PeerJS). Puede fallar en
  redes que bloquean conexiones directas.


## Jugar online

- **https://polvareda.onrender.com/** — el juego y el servidor de salas (Render, plan gratuito).
- **https://nabucopena.github.io/polvareda/** — la misma versión; usa el servidor de Render para las salas.
- En el plan gratuito el servidor se duerme tras 15 min sin uso: la primera persona espera ~1 min.
  Demora medida desde Argentina hasta el servidor: ~210 ms ida y vuelta.

## Publicarlo gratis

`npm run build` y subir la carpeta `dist/` a GitHub Pages, Netlify o Cloudflare Pages.
Los amigos sólo necesitan el link de la sala.

## Ideas siguientes

- Etapa larga punto a punto, más vehículos (buggy, moto, trophy truck), daño y pinchazos.
- Fantasma de la mejor vuelta. Sonidos de choque y derrape, música.

## Pistas

- **Desierto — circuito:** 2 km procedurales, 3 vueltas (dunas, cañón, monte y salar).
- **Cuesta del Obispo (Salta):** 23,7 km reales de la RP33, de la Piedra del Molino a la quebrada de Escoipe,
  una sola pasada. Importada del proyecto 2D con `node tools/import-cuesta.mjs ../videojuego_autos_2`.

- **Camino de los Colorados (RP42):** 15,5 km de tierra entre cerros colorados, en los dos sentidos
  (hacia el oeste baja 185 m; hacia el este sube). Armada con `node tools/build-track.mjs colorados`
  a partir de dos puntos: ruta más corta por los caminos de OpenStreetMap, relieve Copernicus,
  imagen Sentinel-2 y clasificación del terreno. Mismos créditos de datos que la Cuesta.

### Créditos de datos (Cuesta del Obispo)

- Trazado del camino, río, arroyos, caminos, edificios y miradores: © colaboradores de
  [OpenStreetMap](https://www.openstreetmap.org/copyright), bajo licencia ODbL.
- Alturas: Copernicus DEM GLO-30 (© DLR e.V. 2010-2014 y © Airbus Defence and Space GmbH 2014-2018, provisto
  bajo COPERNICUS por la Unión Europea y la ESA), leído de AWS Open Data. (Antes: SRTM de la NASA.)
- Colores del terreno: imagen satelital [Sentinel-2 cloudless 2016](https://s2maps.eu) de EOX IT Services GmbH
  (contiene datos modificados de Copernicus Sentinel 2016), bajo licencia CC BY 4.0. Reproyectada a 5 m y usada
  para colorear y clasificar el terreno (pasto, monte, roca, tierra suelta, ripio, agua): `node tools/cuesta-terrain.mjs`.
