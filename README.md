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

## Multijugador (cómo funciona)

- **Sin servidor propio:** los navegadores se conectan directo entre sí (WebRTC, con la librería PeerJS).
  El servidor público y gratuito de PeerJS se usa sólo para que se "encuentren" al entrar a la sala.
- El que crea la sala es el **anfitrión**: reenvía los datos a los demás y es quien larga la carrera.
  Si cierra la pestaña, la sala se termina.
- Cada jugador simula su propio auto (sin lag al manejar) y manda su estado 20 veces por segundo.
  Los autos de los demás se predicen con su velocidad y se corrigen suavemente.
- Choques entre autos: cada uno resuelve el choque de su auto; como el otro hace lo mismo, el resultado es simétrico.
- **Limitación conocida:** sin un servidor TURN (pago), algunas redes muy restrictivas (empresas, ciertos
  celulares compartiendo datos) no permiten la conexión directa. En redes hogareñas normales funciona.
- **Probar en una sola compu:** abrí `http://localhost:5173/?local=1`, creá la sala y abrí el link en otra
  pestaña o ventana (usa un canal interno del navegador, no la red). Para ver los dos autos moverse a la vez,
  usá dos *ventanas* visibles: Chrome frena las pestañas en segundo plano.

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

### Créditos de datos (Cuesta del Obispo)

- Trazado del camino, río, arroyos, caminos, edificios y miradores: © colaboradores de
  [OpenStreetMap](https://www.openstreetmap.org/copyright), bajo licencia ODbL.
- Alturas: SRTM (NASA), obtenidas con [OpenTopoData](https://www.opentopodata.org/).
- Colores del terreno: imagen satelital [Sentinel-2 cloudless 2016](https://s2maps.eu) de EOX IT Services GmbH
  (contiene datos modificados de Copernicus Sentinel 2016), bajo licencia CC BY 4.0. Estilizados para el juego.
