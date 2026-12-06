import * as THREE from 'three';

/** Cielo con degradé (esfera que sigue a la cámara). */
export function makeSky(horizon, zenith) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: { horizon: { value: new THREE.Color(horizon) }, zenith: { value: new THREE.Color(zenith) } },
    vertexShader: `varying vec3 vDir;
      void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 horizon; uniform vec3 zenith; varying vec3 vDir;
      void main(){ float t = clamp(vDir.y * 1.4, 0.0, 1.0);
        gl_FragColor = vec4(mix(horizon, zenith, pow(t, 0.55)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1200, 24, 12), mat);
  sky.renderOrder = -1;
  return sky;
}

/** Nubes de polvo con partículas (pool fijo, sin crear objetos por cuadro). */
export class Dust {
  constructor(max = 900, color = 0xd9bd92) {
    this.max = max;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.alpha = new Float32Array(max);
    this.size = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.next = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { color: { value: new THREE.Color(color) }, uScale: { value: (innerHeight / 2) * Math.min(devicePixelRatio, 2) } },
      vertexShader: `attribute float aAlpha; attribute float aSize; varying float vA; uniform float uScale;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0);
          // el polvo pegado a la cámara se desvanece: si no, en la vista de cabina tapa todo
          vA = aAlpha * smoothstep(1.5, 6.0, -mv.z);
          gl_PointSize = aSize * uScale / max(-mv.z, 0.1); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 color; varying float vA;
        void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c, c) * 4.0;
          if (d > 1.0) discard; gl_FragColor = vec4(color, vA * (1.0 - d));
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
  }

  emit(p, vx, vy, vz, size = 1.5, life = 1.6) {
    const i = this.next;
    this.next = (this.next + 1) % this.max;
    this.pos[i * 3] = p.x + (Math.random() - 0.5) * 0.6;
    this.pos[i * 3 + 1] = p.y;
    this.pos[i * 3 + 2] = p.z + (Math.random() - 0.5) * 0.6;
    this.vel[i * 3] = vx + (Math.random() - 0.5) * 2;
    this.vel[i * 3 + 1] = vy + Math.random() * 1.5;
    this.vel[i * 3 + 2] = vz + (Math.random() - 0.5) * 2;
    this.size[i] = size;
    this.life[i] = 0;
    this.maxLife[i] = life * (0.7 + Math.random() * 0.6);
  }

  update(dt) {
    const drag = Math.exp(-2.5 * dt);
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] >= this.maxLife[i]) { this.alpha[i] = 0; continue; }
      this.life[i] += dt;
      const t = this.life[i] / this.maxLife[i];
      this.vel[i * 3] *= drag; this.vel[i * 3 + 1] *= drag; this.vel[i * 3 + 2] *= drag;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += (this.vel[i * 3 + 1] + 0.6) * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += dt * 2.5;
      this.alpha[i] = 0.45 * (1 - t) * Math.min(1, t * 8);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }
}

/**
 * Nube de polvo que queda colgada detrás de los autos en tierra (como en un rally: el de atrás
 * maneja a ciegas si va pegado). Partículas grandes y tenues que duran 10–16 s, crecen y se corren
 * con el viento. densityAt() dice cuánto polvo hay en un punto (para bajar la visibilidad).
 */
export class DustCloud extends Dust {
  constructor(max = 500, color = 0xd9bd92) {
    super(max, color);
    this.owner = new Int8Array(max); // 0: mi auto · 1: otro
    this.size0 = new Float32Array(max); // tamaño al nacer (para repartir el polvo al agrandarse)
    this.floor = new Float32Array(max); // altura del piso donde nació (no baja de ahí)
    this.wind = new THREE.Vector2(0.8, 0.3);
    this.mat.vertexShader = this.mat.vertexShader.replace('smoothstep(1.5, 6.0, -mv.z)', 'smoothstep(0.6, 4.0, -mv.z)');
  }

  emitCloud(p, vx, vy, vz, size, life, owner, floorY = p.y - 0.6) {
    const i = this.next;
    this.emit(p, vx, vy, vz, size, life);
    this.owner[i] = owner;
    this.size0[i] = size;
    this.floor[i] = floorY;
  }

  update(dt) {
    const drag = Math.exp(-0.8 * dt), wx = this.wind.x, wz = this.wind.y;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] >= this.maxLife[i]) { this.alpha[i] = 0; continue; }
      this.life[i] += dt;
      const L = this.life[i], t = L / this.maxLife[i];
      const o = i * 3;
      // se frena y termina yendo con el viento
      this.vel[o] = wx + (this.vel[o] - wx) * drag;
      this.vel[o + 2] = wz + (this.vel[o + 2] - wz) * drag;
      // primero sube con el remolino del auto y después se va asentando despacio
      this.vel[o + 1] = this.vel[o + 1] * drag + (L < 2 ? 0.15 : -0.05) * (1 - drag);
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] = Math.max(this.floor[i] + this.size[i] * 0.25, this.pos[o + 1] + this.vel[o + 1] * dt);
      this.pos[o + 2] += this.vel[o + 2] * dt;
      // se abre (más rápido al principio) y el mismo polvo queda repartido en más aire
      this.size[i] += dt * 0.9 / Math.sqrt(1 + L * 0.4);
      const spread = (this.size0[i] / this.size[i]) ** 1.5;
      this.alpha[i] = 0.36 * Math.min(1, L * 1.5) * spread * Math.min(1, (1 - t) * 4);
      // el polvo recién largado por mi auto queda justo entre el auto y la cámara de atrás: se ve de a poco
      if (this.owner[i] === 0) this.alpha[i] *= Math.min(1, Math.max(0.15, (L - 0.5) / 2.5));
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }

  /** Polvo alrededor de un punto (0 limpio … ~1 no se ve nada). Mi propio polvo cuenta sólo
   *  cuando tiene más de `ownAge` s (o sea, si me paro y me alcanza). */
  densityAt(x, y, z, ownAge = 3) {
    let d = 0;
    for (let i = 0; i < this.max; i++) {
      const a = this.alpha[i];
      if (a <= 0.01 || (this.owner[i] === 0 && this.life[i] < ownAge)) continue;
      const r = this.size[i] * 0.8, o = i * 3;
      const dx = this.pos[o] - x, dy = this.pos[o + 1] - y, dz = this.pos[o + 2] - z;
      const q = dx * dx + dy * dy + dz * dz;
      if (q < r * r) d += a * (1 - Math.sqrt(q) / r) * 2.2;
    }
    return 1 - Math.exp(-d); // satura suave: muchas nubes juntas no pasan de golpe a "no se ve nada"
  }
}
