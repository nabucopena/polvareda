import * as THREE from 'three';

// Luces auxiliares de cada auto (se prenden con G), copiadas de lo que se usaba de verdad en esos autos
// para correr de noche. Cada lámpara: [x, y, z] en el auto (+x izquierda, +z adelante).
//  beam: 'drive' largo alcance (haz finito y lejos) · 'fog' antiniebla (ancho, chato, bajo) ·
//        'flood' de techo (ancho y alto: alumbra las banquinas y la curva siguiente)
//  cd:   candelas de CADA lado (un largo alcance halógeno de rally de los 70/80: 150.000–200.000 cd por lámpara)
//         (la luz del juego son dos focos, uno por lado, que suman las lámparas de ese lado)
export const AUX = {
  // Renault 12 de rally y del TC 2000 de los 70: dos Cibié Oscar redondos parados sobre el paragolpes, entre los faros
  r12: { label: 'dos Cibié Oscar de largo alcance en el paragolpes', shape: 'round', r: 0.085, depth: 0.1, beam: 'drive', cd: 180000, lamps: [[0.25, 0.6, 1.99], [-0.25, 0.6, 1.99]] },
  // Peugeot 504 del Safari y del Codasur: cuatro redondos en una barra delante de la parrilla
  p504: { label: 'cuatro redondos en una barra delante de la parrilla, como los del Safari', shape: 'round', r: 0.075, depth: 0.09, beam: 'drive', cd: 320000, lamps: [[0.16, 0.55, 2.22], [0.42, 0.55, 2.22], [-0.16, 0.55, 2.22], [-0.42, 0.55, 2.22]] },
  // Dodge 1500 de rally (Vuelta de la Manzana, Codasur): dos Cibié rectangulares en el paragolpes
  d1500: { label: 'dos Cibié rectangulares sobre el paragolpes', shape: 'rect', w: 0.2, h: 0.11, depth: 0.1, beam: 'drive', cd: 170000, lamps: [[0.27, 0.56, 2.0], [-0.27, 0.56, 2.0]] },
  // 2CV / 3CV de raid: dos antinieblas Marchal amarillos chiquitos parados sobre el caño del paragolpes
  c3cv: { label: 'dos antinieblas Marchal amarillos sobre el paragolpes', shape: 'round', r: 0.06, depth: 0.08, beam: 'fog', cd: 30000, color: 0xffd27a, lamps: [[0.2, 0.52, 1.79], [-0.2, 0.52, 1.79]] },
  // Falcon del Turismo Carretera: dos Hella grandes redondos en el paragolpes
  falcon: { label: 'dos Hella redondos grandes sobre el paragolpes, como en el TC', shape: 'round', r: 0.1, depth: 0.11, beam: 'drive', cd: 200000, lamps: [[0.36, 0.43, 2.32], [-0.36, 0.43, 2.32]] },
  // Torino de la Marathon de la Route y del TC: dos redondos grandes sobre el paragolpes (además de los de iodo de fábrica)
  torino: { label: 'dos Marchal redondos grandes sobre el paragolpes, como en Nürburgring', shape: 'round', r: 0.095, depth: 0.11, beam: 'drive', cd: 210000, lamps: [[0.3, 0.55, 2.24], [-0.3, 0.55, 2.24]] },
  // colectivo: dos faros de largo alcance redondos debajo del paragolpes
  bus: { label: 'dos redondos de largo alcance debajo del paragolpes', shape: 'round', r: 0.08, depth: 0.1, beam: 'drive', cd: 150000, lamps: [[0.45, 0.4, 4.82], [-0.45, 0.4, 4.82]] },
  // Unimog: dos faros de trabajo arriba de la cabina
  unimog: { label: 'dos faros de trabajo arriba de la cabina', shape: 'rect', w: 0.22, h: 0.14, depth: 0.12, beam: 'flood', cd: 110000, bar: true, lamps: [[0.5, 2.36, 0.62], [-0.5, 2.36, 0.62]] },
  // Niva de expedición y del Dakar: barra en el portaequipaje del techo con cuatro redondos
  niva: { label: 'cuatro redondos en una barra sobre el techo, como los Niva del Dakar', shape: 'round', r: 0.08, depth: 0.1, beam: 'flood', cd: 140000, bar: true, lamps: [[0.18, 1.74, 0.12], [0.5, 1.74, 0.12], [-0.18, 1.74, 0.12], [-0.5, 1.74, 0.12]] },
  // C-10 de campo: dos faros rectangulares de trabajo arriba de la cabina
  c10: { label: 'dos rectangulares de campo arriba de la cabina', shape: 'rect', w: 0.26, h: 0.14, depth: 0.12, beam: 'flood', cd: 110000, bar: true, lamps: [[0.42, 1.98, 0.24], [-0.42, 1.98, 0.24]] },
  // trophy truck: barra larga de LED en el techo (diseño propio, como los de la Baja 1000)
  truck: { label: 'barra de luces en el techo', shape: 'rect', w: 0.5, h: 0.1, depth: 0.1, beam: 'drive', cd: 260000, bar: true, lamps: [[0.3, 2.42, 0.9], [-0.3, 2.42, 0.9]] },
};

const housingMat = new THREE.MeshLambertMaterial({ color: 0x15161a });
const chromeMat = new THREE.MeshLambertMaterial({ color: 0xb8bcc2 });

/** Arma las lámparas (carcasa + vidrio) y devuelve { group, lens: [materiales], glowAt: [[x,y,z]...] }. */
export function buildAux(model) {
  const A = AUX[model];
  if (!A) return null;
  const g = new THREE.Group();
  const lensMat = new THREE.MeshBasicMaterial({ color: 0x9a9890 });
  const glowAt = [];
  for (const [x, y, z] of A.lamps) {
    let house, lens;
    if (A.shape === 'round') {
      house = new THREE.Mesh(new THREE.CylinderGeometry(A.r * 1.08, A.r * 0.8, A.depth, 14), housingMat);
      lens = new THREE.Mesh(new THREE.CircleGeometry(A.r * 0.92, 16), lensMat);
      house.rotation.x = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(A.r, A.r * 0.1, 5, 16), chromeMat);
      rim.position.set(x, y, z + A.depth / 2);
      g.add(rim);
    } else {
      house = new THREE.Mesh(new THREE.BoxGeometry(A.w * 1.1, A.h * 1.2, A.depth), housingMat);
      lens = new THREE.Mesh(new THREE.PlaneGeometry(A.w, A.h), lensMat);
    }
    house.position.set(x, y, z);
    lens.position.set(x, y, z + A.depth / 2 + 0.002);
    // soporte hasta el paragolpes o la barra
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.08, 0.03), housingMat);
    leg.position.set(x, y - (A.r ?? A.h / 2) - 0.03, z - 0.01);
    g.add(house, lens, leg);
    glowAt.push([x, y, z + A.depth / 2 + 0.03]);
  }
  if (A.bar) {
    const xs = A.lamps.map((p) => p[0]);
    const w = Math.max(...xs) - Math.min(...xs) + 0.3;
    const [, y, z] = A.lamps[0];
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 0.04), housingMat);
    bar.position.set(0, y - (A.r ?? A.h / 2) - 0.07, z - 0.01);
    g.add(bar);
  }
  return { group: g, lensMat, glowAt, color: A.color ?? 0xfff3dc };
}
