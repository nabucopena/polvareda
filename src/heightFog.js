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
};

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
	float hfDens( vec3 p ) {
		float d = smoothstep( hfA.x, hfA.x + hfA.y, p.y );
		// bancos: más espesa en unos lados que en otros, y se va moviendo
		float b = 0.9 + 0.25 * sin( p.x * 0.0023 + hfT * 0.03 ) * sin( p.z * 0.0019 - hfT * 0.025 + 1.3 )
			+ 0.12 * sin( p.x * 0.011 + p.z * 0.007 + hfT * 0.12 );
		return d * max( b, 0.0 );
	}`,
);
C.fog_fragment = C.fog_fragment.replace(
  'gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );',
  `if ( hfA.w > 0.5 ) {
		vec3 hfRd = vFogWorld - cameraPosition;
		float hfOd = 0.0;
		for ( int i = 0; i < 6; i ++ ) hfOd += hfDens( cameraPosition + hfRd * ( ( float( i ) + 0.5 ) / 6.0 ) );
		hfOd *= hfA.z * length( hfRd ) / 6.0;
		gl_FragColor.rgb = mix( gl_FragColor.rgb, hfColor, 1.0 - exp( - hfOd ) );
	}
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );`,
);

// Los uniformes se comparten (mismo objeto) entre todos los materiales que usan niebla.
const prevBC = THREE.Material.prototype.onBeforeCompile;
THREE.Material.prototype.onBeforeCompile = function (shader, renderer) {
  if (shader.uniforms && shader.uniforms.fogColor) {
    shader.uniforms.hfA = HF.a; shader.uniforms.hfColor = HF.color; shader.uniforms.hfT = HF.t;
  }
  prevBC.call(this, shader, renderer);
};

/** Lo mismo que el shader, en JS: cuánta nube hay en un punto (para el cielo, las luces y el sonido). */
export function hfDensityAt(x, y, z) {
  const A = HF.a.value, t = HF.t.value;
  if (A.w < 0.5) return 0;
  const d = smoothstep(A.x, A.x + A.y, y);
  const b = 0.9 + 0.25 * Math.sin(x * 0.0023 + t * 0.03) * Math.sin(z * 0.0019 - t * 0.025 + 1.3) + 0.12 * Math.sin(x * 0.011 + z * 0.007 + t * 0.12);
  return d * Math.max(b, 0);
}
