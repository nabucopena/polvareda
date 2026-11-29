# Polvareda — rally del desierto (prototipo)

Juego de carreras off-road 3D para navegador, inspirado en las carreras del desierto de Baja California.
Versión 0.1: una pista, una camioneta, 3 vueltas contra reloj.

## Cómo correrlo

```bash
npm install
npm run dev        # abre http://localhost:5173
npm run build      # genera dist/ (archivos estáticos para subir a cualquier hosting)
```

## Controles

| Acción | Teclado | Joystick |
|---|---|---|
| Acelerar | W / ↑ | Gatillo derecho |
| Frenar / reversa | S / ↓ | Gatillo izquierdo |
| Doblar | A D / ← → | Stick izquierdo |
| Freno de mano | Espacio | A |
| Volver a la pista | R | Y |
| Cambiar cámara | C | X |
| Sonido on/off | M | — |
| Reiniciar | Enter | Start |

## Estructura

| Archivo | Qué hace |
|---|---|
| `src/main.js` | Arma la escena, bucle principal (física a 120 Hz fija), cámara y HUD |
| `src/carSim.js` | Física arcade del vehículo. **Sin gráficos**: reutilizable en un servidor |
| `src/carView.js` | Modelo 3D low-poly, suspensión y rebote visual |
| `src/track.js` | Circuito (spline), perfil con saltos y whoops, búsqueda del punto más cercano |
| `src/terrain.js` | Mapa de alturas del desierto; la física usa la misma superficie que se dibuja |
| `src/props.js` | Cactus, rocas, estacas, arcos de control y llegada |
| `src/effects.js` | Cielo y partículas de polvo |
| `src/race.js` | Cuenta regresiva, controles en orden, vueltas, mejor vuelta (localStorage) |
| `src/input.js` / `src/audio.js` | Teclado + Gamepad API; motor sintetizado con Web Audio |

Todo el mundo se genera a partir de una semilla (`SEED` en `main.js`), así que todos los jugadores
obtienen exactamente la misma pista sin descargar nada.

## Hoja de ruta hacia el multijugador

1. **Servidor** Node.js con WebSockets (`ws`, o Colyseus si queremos salas y matchmaking listos).
2. Cada cliente simula su propio auto y envía `carSim.serialize()` ~20 veces por segundo.
   El servidor reenvía a los demás; los autos remotos se dibujan con `CarView` interpolando
   entre los dos últimos estados (unos 100 ms de retraso; no se nota).
3. El servidor valida vueltas/controles para la clasificación (evitar trampas obvias).
4. Más adelante: colisiones entre autos, sala de espera, nombres/colores, fantasma de la mejor vuelta.

## Ideas siguientes (un jugador)

- Pista más larga tipo "etapa" punto a punto, con más variedad (lecho de río seco, pueblo, cañón).
- Daño / pinchazos, nitro, más vehículos (buggy, moto, trophy truck).
- Mejor sonido (samples), música, gráficos (sombras de nubes, huellas persistentes).
