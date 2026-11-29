// Servidores para la conexión entre jugadores.
//
// STUN (gratis, públicos): ayudan a que los navegadores se conecten directo.
// TURN (retransmisión): se usa SÓLO cuando la conexión directa no es posible (redes que la bloquean).
// Con Metered / Open Relay (plan gratuito): creá una app y pegá acá la URL de credenciales, que tiene la forma
//   https://TU-APP.metered.live/api/v1/turn/credentials?apiKey=TU_CLAVE
// (Es una clave pensada para usarse desde el navegador: lo peor que puede pasar es que alguien use tu cupo gratuito.)
export const TURN_CREDENTIALS_URL = '';

// Servidor de retransmisión online (server.js publicado, p. ej. en Render). Si el juego se abre desde
// ese mismo servidor no hace falta: se detecta solo. Sirve para que la versión de GitHub Pages lo use.
// Ejemplo: 'https://polvareda.onrender.com/'
export const RELAY_URL = 'https://polvareda.onrender.com/';

export const STUN_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
