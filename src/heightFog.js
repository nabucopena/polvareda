import * as THREE from 'three';
import { smoothstep } from './noise.js';

// Niebla de altura: una capa de nubes apoyada sobre las zonas altas. Cada píxel suma cuánta nube
// cruza el rayo entre la cámara y él, así que desde abajo se ven los cerros metidos en la nube y,
// manejando adentro, se ve a pocas decenas de metros. Se agrega a la niebla común de three.js
// (todos los materiales con fog la usan, sin tocarlos uno por uno).

export const HF = {
  a: { value: new THREE.Vector4(0, 1, 0, 0) }, // base de la nube (y), borde suave (m), densidad (1/m), encendida
  color: { value: new THREE.Color(0xc5ccd1) },
  t: { value: 0 }, // tiempo (s): los bancos se mueven con el viento
  // bancos de niebla a ras del suelo (clima "niebla"): cuánto cubren (0–1), espesor (1/m), altura del
  // suelo de referencia (la de la cámara: los bancos se apoyan en el valle y no tapan los cerros), encendida
  b: { value: new THREE.Vector4(0, 0, 0, 0) },
  // nube a media ladera (mar de nubes): base (y), techo (y), borde suave (m), espesor (1/m; 0 = apagada)
  m: { value: new THREE.Vector4(0, 0, 1, 0) },
};

// Ruido para los bancos y las nubes, calculado una vez en una imagen de 256×256 que se repite
// (32 celdas de ruido por lado y una segunda octava al doble): en el shader cuesta una sola lectura
// por muestra en vez de cuatro hashes con seno (eso era lo que hacía pesada la niebla).
const NT = 256, NCELL = 32;
const NOISE = (() => {
  const fr = (v) => v - Math.floor(v);
  const lat = (i, j, per, seed) => fr(Math.sin(((i % per) + per) % per * 127.1 + (((j % per) + per) % per) * 311.7 + seed) * 43758.5453);
  const vn = (x, y, per, seed) => {
    const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = lat(ix, iy, per, seed), b = lat(ix + 1, iy, per, seed), c = lat(ix, iy + 1, per, seed), d = lat(ix + 1, iy + 1, per, seed);
    return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
  };
  const f = new Float32Array(NT * NT), u8 = new Uint8Array(NT * NT * 4);
  for (let j = 0; j < NT; j++) for (let i = 0; i < NT; i++) {
    const x = (i / NT) * NCELL, y = (j / NT) * NCELL;
    const v = 0.62 * vn(x, y, NCELL, 0) + 0.38 * vn(x * 2 + 7.1, y * 2 + 7.1, NCELL * 2, 13.7);
    f[j * NT + i] = v; u8.fill(Math.round(v * 255), (j * NT + i) * 4, (j * NT + i) * 4 + 4);
  }
  const tex = new THREE.DataTexture(u8, NT, NT, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return { f, tex };
})();
HF.noise = { value: NOISE.tex };
/** El mismo ruido en JS (bilineal, igual que la textura): q en celdas de ruido. */
function nAt(qx, qy) {
  let x = (qx / NCELL) * NT - 0.5, y = (qy / NCELL) * NT - 0.5;
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, F = NOISE.f, m = NT - 1;
  const a = F[(iy & m) * NT + (ix & m)], b = F[(iy & m) * NT + ((ix + 1) & m)], c = F[((iy + 1) & m) * NT + (ix & m)], d = F[((iy + 1) & m) * NT + ((ix + 1) & m)];
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}

const C = THREE.ShaderChunk;
C.fog_pars_vertex = C.fog_pars_vertex.replace('varying float vFogDepth;', 'varying float vFogDepth;\n\tvarying vec3 vFogWorld;');
C.fog_vertex = C.fog_vertex.replace(
  'vFogDepth = - mvPosition.z;',
  // posición en el mundo a partir de la de cámara (vale para todos los materiales, también sprites)
  'vFogDepth = - mvPosition.z;\n\tvFogWorld = cameraPosition + ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;',
);
C.fog_pars_fragment = C.fog_pars_fragment.replace(
  'varying float vFogDepth;',
  `varying float vFogDepth;
	varying vec3 vFogWorld;
	uniform vec4 hfA;
	uniform vec3 hfColor;
	uniform float hfT;
	uniform vec4 hfB;
	uniform vec4 hfM;
	uniform sampler2D hfNoiseTex;
	float hfN( vec2 q ) { return texture2D( hfNoiseTex, q / 32.0 ).r; }
	float hfHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
	// bancos: manchas de 100–300 m con aire limpio entre medio, que el viento va corriendo
	float hfBank( vec3 p ) {
		if ( p.y > hfB.z + 26.0 ) return 0.0;
		vec2 q = p.xz / 150.0 + vec2( hfT * 0.016, hfT * 0.009 );
		float n = hfN( q );
		float thr = mix( 0.74, 0.36, hfB.x );
		float c = smoothstep( thr - 0.04, thr + 0.09, n );
		// a ras del suelo: espesa abajo y se afina hacia arriba (techo a ~25 m)
		return c * smoothstep( hfB.z + 26.0, hfB.z - 4.0, p.y );
	}
	// mar de nubes a media ladera: techo ondulado (de arriba se ve como un colchón), casi sin huecos
	float hfMid( vec3 p ) {
		if ( hfM.w <= 0.0 || p.y < hfM.x - 15.0 || p.y > hfM.y + 35.0 ) return 0.0; // fuera de la capa: sin ruido
		vec2 q = p.xz / 260.0 + vec2( hfT * 0.006 + 5.0, hfT * 0.004 - 9.0 );
		float n = hfN( q + 11.3 );
		float top = hfM.y + ( n - 0.5 ) * 70.0, bot = hfM.x + ( n - 0.5 ) * 30.0;
		return smoothstep( bot, bot + hfM.z, p.y ) * ( 1.0 - smoothstep( top - hfM.z, top, p.y ) ) * smoothstep( 0.3, 0.42, n );
	}
	float hfDens( vec3 p ) {
		if ( p.y <= hfA.x ) return 0.0;
		float d = smoothstep( hfA.x, hfA.x + hfA.y, p.y );
		// bancos: nubes sueltas de 150–400 m (como los bancos de abajo) con huecos limpios entre medio,
		// que el viento va corriendo; adentro es muy espesa
		vec2 q = p.xz / 210.0 + vec2( hfT * 0.012 + 31.0, -hfT * 0.008 + 17.0 );
		float n = hfN( q + 5.7 );
		return d * smoothstep( 0.47, 0.6, n );
	}`,
);
C.fog_fragment = C.fog_fragment.replace(
  'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
  `if ( hfA.w > 0.5 ) {
		vec3 hfRd = vFogWorld - cameraPosition;
		float hfL0 = min( length( hfRd ), 2500.0 );
		hfRd = normalize( hfRd ) * hfL0;
		// sólo el pedazo del rayo que pasa por alturas con nube (de la capa del medio para arriba)
		float hfLo = hfM.w > 0.0 ? min( hfA.x, hfM.x - 15.0 ) : hfA.x;
		float hfHi = hfM.w > 0.0 && hfA.z <= 0.0 ? hfM.y + 35.0 : 1e5;
		float t0 = 0.0, t1 = 1.0;
		if ( abs( hfRd.y ) > 1e-3 ) {
			float ta = ( hfLo - cameraPosition.y ) / hfRd.y, tb = ( hfHi - cameraPosition.y ) / hfRd.y;
			t0 = max( 0.0, min( ta, tb ) ); t1 = min( 1.0, max( ta, tb ) );
		} else if ( cameraPosition.y < hfLo || cameraPosition.y > hfHi ) t1 = 0.0;
		if ( t1 > t0 ) {
			float hfOd = 0.0;
			float hfJ0 = hfHash( gl_FragCoord.yx + 0.37 );
			for ( int i = 0; i < 6; i ++ ) {
				vec3 hfP = cameraPosition + hfRd * mix( t0, t1, ( float( i ) + hfJ0 ) / 6.0 );
				hfOd += hfDens( hfP ) * hfA.z + hfMid( hfP ) * hfM.w;
			}
			hfOd *= hfL0 * ( t1 - t0 ) / 6.0;
			gl_FragColor.rgb = mix( gl_FragColor.rgb, hfColor, 1.0 - exp( - hfOd ) );
		}
	}
	if ( hfB.w > 0.5 ) {
		vec3 hfRd = vFogWorld - cameraPosition;
		float hfL = min( length( hfRd ), 900.0 );
		hfRd = normalize( hfRd ) * hfL;
		// sólo el pedazo del rayo por debajo del techo de los bancos
		float hfCe = hfB.z + 26.0, b0 = 0.0, b1 = 1.0;
		if ( abs( hfRd.y ) > 1e-3 ) { float tc = ( hfCe - cameraPosition.y ) / hfRd.y; if ( hfRd.y > 0.0 ) b1 = min( 1.0, tc ); else b0 = max( 0.0, tc ); }
		else if ( cameraPosition.y > hfCe ) b1 = 0.0;
		if ( b1 > b0 ) {
			float hfJ = hfHash( gl_FragCoord.xy ); // desparejo por píxel: sin escalones entre muestras
			float hfOd = 0.0;
			for ( int i = 0; i < 7; i ++ ) hfOd += hfBank( cameraPosition + hfRd * mix( b0, b1, ( float( i ) + hfJ ) / 7.0 ) );
			hfOd *= hfB.y * hfL * ( b1 - b0 ) / 7.0;
			gl_FragColor.rgb = mix( gl_FragColor.rgb, hfColor, 1.0 - exp( - hfOd ) );
		}
	}
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );`,
);

// Los uniformes se comparten (mismo objeto) entre todos los materiales que usan niebla.
const prevBC = THREE.Material.prototype.onBeforeCompile;
THREE.Material.prototype.onBeforeCompile = function (shader, renderer) {
  if (shader.uniforms && shader.uniforms.fogColor) {
    shader.uniforms.hfA = HF.a; shader.uniforms.hfColor = HF.color; shader.uniforms.hfT = HF.t; shader.uniforms.hfB = HF.b; shader.uniforms.hfM = HF.m; shader.uniforms.hfNoiseTex = HF.noise;
  }
  prevBC.call(this, shader, renderer);
};

/**
 * Lo mismo que el shader, en JS: cuán espesa es la nube en un punto, 0–1 (1 = la nube de la cumbre en
 * lo más espeso). Para el cielo, las luces y cuánto moja.
 */
export function hfDensityAt(x, y, z) {
  const A = HF.a.value, M = HF.m.value, t = HF.t.value;
  if (A.w < 0.5) return 0;
  const qx = x / 210 + t * 0.012 + 31, qy = z / 210 - t * 0.008 + 17;
  const n = nAt(qx + 5.7, qy + 5.7);
  let d = smoothstep(A.x, A.x + A.y, y) * smoothstep(0.47, 0.6, n);
  if (M.w > 0) {
    const mx = x / 260 + t * 0.006 + 5, my = z / 260 + t * 0.004 - 9;
    const m = nAt(mx + 11.3, my + 11.3);
    const top = M.y + (m - 0.5) * 70, bot = M.x + (m - 0.5) * 30;
    const mid = smoothstep(bot, bot + M.z, y) * (1 - smoothstep(top - M.z, top, y)) * smoothstep(0.3, 0.42, m);
    d = Math.max(d, (mid * M.w) / Math.max(A.z, 1e-4)); // relativo al espesor de la de la cumbre
  }
  return d;
}

/** Cuánto banco de niebla hay en un punto (0–1), igual que en el shader. */
export function fogBankAt(x, y, z) {
  const B = HF.b.value, t = HF.t.value;
  if (B.w < 0.5) return 0;
  const qx = x / 150 + t * 0.016, qy = z / 150 + t * 0.009;
  const n = nAt(qx, qy);
  const thr = 0.74 + (0.36 - 0.74) * B.x;
  return smoothstep(thr - 0.04, thr + 0.09, n) * smoothstep(B.z + 26, B.z - 4, y);
}
