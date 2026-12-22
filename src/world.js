import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  makeFloorTextures, makeWallTextures, makeMetalTextures, makeHazardTexture, makeCrateTexture,
  makeContainerTexture, makeSignTexture, makePaintStripeTexture, makeFloorNumberTexture,
  makeGlowTexture, makeSmokeTexture, makeBulletHoleTexture, makeLightConeTexture,
  makeScreenTexture, canvasTexture,
} from './textures.js';
import { clamp } from './utils.js';

const TAU = Math.PI * 2;

/** BoxGeometry with UVs scaled in world units so tiling surfaces never stretch. */
export function worldBoxGeometry(w, h, d, scale = 0.25, offset = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const face = Math.floor(i / 4);
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let u, v;
    if (face === 0 || face === 1) {
      u = (z + d / 2) * scale + offset + face * 3.17;
      v = (y + h / 2) * scale + offset;
    } else if (face === 2 || face === 3) {
      u = (x + w / 2) * scale + offset;
      v = (z + d / 2) * scale + offset + face * 1.31;
    } else {
      u = (x + w / 2) * scale + offset + face * 2.13;
      v = (y + h / 2) * scale + offset;
    }
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;
  return g;
}

const signMatCache = new Map();
function signPlane(texture, w, h, brightness = 0.95, glow = false) {
  // Sign boards never change at runtime; identical textures share a material so they can be batched.
  const key = `${texture.uuid}|${brightness}|${glow}`;
  let mat = signMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({
      map: texture, side: THREE.FrontSide, transparent: false,
      color: new THREE.Color(brightness, brightness, brightness),
    });
    if (glow) mat.color.multiplyScalar(1.3);
    signMatCache.set(key, mat);
  }
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  return m;
}

export function buildWorld(scene) {
  const root = new THREE.Group();
  root.name = 'arena';
  scene.add(root);

  const solids = [];
  const colliders = [];
  const gates = [];
  const dust = { pos: null, vel: null, points: null, count: 0 };
  const animated = [];

  /* ================================================================ */
  /*  Materials                                                        */
  /* ================================================================ */

  const floorMaps = makeFloorTextures();
  for (const t of Object.values(floorMaps)) { t.repeat.set(11, 8); t.needsUpdate = true; }
  const wallMaps = makeWallTextures();
  const metalMaps = makeMetalTextures();

  const floorMat = new THREE.MeshStandardMaterial({
    map: floorMaps.map, bumpMap: floorMaps.bumpMap, bumpScale: 0.11,
    roughnessMap: floorMaps.roughnessMap, roughness: 1.0, metalness: 0.08,
    color: 0xa4a5a2, envMapIntensity: 0.55,
  });
  const wallMat = new THREE.MeshStandardMaterial({
    map: wallMaps.map, bumpMap: wallMaps.bumpMap, bumpScale: 0.075,
    roughnessMap: wallMaps.roughnessMap, roughness: 1.0, metalness: 0.04,
    color: 0xa2a7ab, envMapIntensity: 0.3,
  });
  const wallDarkMat = new THREE.MeshStandardMaterial({
    map: wallMaps.map, bumpMap: wallMaps.bumpMap, bumpScale: 0.075,
    roughnessMap: wallMaps.roughnessMap, roughness: 1.0, metalness: 0.05,
    color: 0x646b70, envMapIntensity: 0.25,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    map: metalMaps.map, bumpMap: metalMaps.bumpMap, bumpScale: 0.045,
    roughnessMap: metalMaps.roughnessMap, roughness: 0.95, metalness: 0.82,
    color: 0x77818b, envMapIntensity: 0.8,
  });
  const blackMetalMat = new THREE.MeshStandardMaterial({
    map: metalMaps.map, bumpMap: metalMaps.bumpMap, bumpScale: 0.03,
    roughnessMap: metalMaps.roughnessMap, roughness: 0.8, metalness: 0.7,
    color: 0x2c3238, envMapIntensity: 0.65,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    map: metalMaps.map, bumpMap: metalMaps.bumpMap, bumpScale: 0.05,
    roughnessMap: metalMaps.roughnessMap, roughness: 1.0, metalness: 0.45,
    color: 0x7a4a33, envMapIntensity: 0.45,
  });
  const pipeGreenMat = new THREE.MeshStandardMaterial({
    map: metalMaps.map, bumpMap: metalMaps.bumpMap, bumpScale: 0.04,
    roughnessMap: metalMaps.roughnessMap, roughness: 0.9, metalness: 0.45,
    color: 0x45564c, envMapIntensity: 0.5,
  });
  const concreteLightMat = new THREE.MeshStandardMaterial({
    map: wallMaps.map, bumpMap: wallMaps.bumpMap, bumpScale: 0.07,
    roughnessMap: wallMaps.roughnessMap, roughness: 1.0, metalness: 0.03,
    color: 0xb9b8b0, envMapIntensity: 0.3,
  });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x0c0e10, roughness: 0.92, metalness: 0.05 });

  const hazardTex = makeHazardTexture();
  const paintYellow = makePaintStripeTexture('#d2a11d', 3);
  const paintWhite = makePaintStripeTexture('#c9c7b8', 5);
  const paintRed = makePaintStripeTexture('#a63424', 9);
  const crateMaps = new Map();
  const containerMats = new Map();

  /* ================================================================ */
  /*  Generic builders                                                 */
  /* ================================================================ */

  const addSolid = (mesh, cast = true, parent = root) => {
    mesh.castShadow = cast; mesh.receiveShadow = true;
    solids.push(mesh);
    if (!mesh.parent) parent.add(mesh);
    return mesh;
  };
  const addMesh = (geo, mat, x = 0, y = 0, z = 0, opts = {}) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (opts.rx) m.rotation.x = opts.rx;
    if (opts.ry) m.rotation.y = opts.ry;
    if (opts.rz) m.rotation.z = opts.rz;
    m.castShadow = opts.cast !== false;
    m.receiveShadow = opts.receive !== false;
    (opts.parent || root).add(m);
    if (opts.solid) solids.push(m);
    return m;
  };
  const box = (w, h, d, mat, x, y, z, opts = {}) => {
    const geo = opts.raw ? new THREE.BoxGeometry(w, h, d) : worldBoxGeometry(w, h, d, opts.uv ?? 0.25, opts.uvOff ?? 0);
    return addMesh(geo, mat, x, y, z, opts);
  };
  const addCollider = (minX, maxX, minZ, maxZ, h = 3, label = '') => {
    colliders.push({ minX, maxX, minZ, maxZ, h, label });
  };
  const hazardMatCache = new Map();
  const hazardStripMat = (repeat, bright = 1) => {
    const key = `${repeat}|${bright}`;
    if (hazardMatCache.has(key)) return hazardMatCache.get(key);
    const t = hazardTex.clone(); t.repeat.set(repeat, 1); t.needsUpdate = true;
    const m = new THREE.MeshStandardMaterial({
      map: t, roughness: 0.72, metalness: 0.15, color: new THREE.Color(bright, bright, bright),
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    hazardMatCache.set(key, m);
    return m;
  };
  /** Hazard-striped flat strip facing +Z (rotate / position to place). */
  const hazardStrip = (w, h, x, y, z, ry = 0, repeat = Math.max(1, Math.round(w / 1.6))) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), hazardStripMat(repeat));
    m.position.set(x, y, z); m.rotation.y = ry;
    m.receiveShadow = true;
    root.add(m);
    return m;
  };
  const floorStripeMatCache = new Map();
  const floorStripe = (tex, w, d, x, z, rz = 0, opacity = 0.9) => {
    const key = `${tex.uuid}|${opacity}`;
    let mat = floorStripeMatCache.get(key);
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        map: tex, transparent: true, opacity, roughness: 0.86, metalness: 0.0,
        depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
        color: 0xbcbcb4,
      });
      floorStripeMatCache.set(key, mat);
    }
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2; m.rotation.z = rz;
    m.position.set(x, 0.012, z);
    m.receiveShadow = true;
    root.add(m);
    return m;
  };
  const sign = (tex, w, h, x, y, z, ry = 0, brightness = 0.95, glow = false, parent = root) => {
    const m = signPlane(tex, w, h, brightness, glow);
    m.position.set(x, y, z); m.rotation.y = ry;
    parent.add(m);
    return m;
  };
  const plate = (w, h, d, mat, x, y, z, ry = 0) => {
    // thin backing board behind a sign plane
    return box(w, h, d, mat, x, y, z, { ry, cast: false });
  };

  /* ================================================================ */
  /*  Shell: floor, walls, ceiling, structural beams                   */
  /* ================================================================ */

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(44, 32), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  root.add(floor); solids.push(floor);

  const ceiling = box(45.4, 0.4, 33.4, wallDarkMat, 0, 7.2, 0, { uv: 0.25, cast: false, solid: true });
  ceiling.name = 'ceiling';
  // thick structural walls
  addSolid(box(45.4, 7.2, 0.7, wallMat, 0, 3.5, -16.35, { uv: 0.25, uvOff: 0.13 }), false).name = 'wallN';
  addSolid(box(45.4, 7.2, 0.7, wallMat, 0, 3.5, 16.35, { uv: 0.25, uvOff: 0.41 }), false).name = 'wallS';
  addSolid(box(0.7, 7.2, 32.0, wallMat, -22.35, 3.5, 0, { uv: 0.25, uvOff: 0.77 }), false).name = 'wallW';
  addSolid(box(0.7, 7.2, 32.0, wallMat, 22.35, 3.5, 0, { uv: 0.25, uvOff: 0.29 }), false).name = 'wallE';

  // Wainscot cladding + trim along the perimeter
  const trimN = box(44, 1.15, 0.09, blackMetalMat, 0, 0.575, -15.955, { uv: 0.5, cast: false });
  const trimS = box(44, 1.15, 0.09, blackMetalMat, 0, 0.575, 15.955, { uv: 0.5, cast: false });
  const trimW = box(0.09, 1.15, 32, blackMetalMat, -21.955, 0.575, 0, { uv: 0.5, cast: false });
  const trimE = box(0.09, 1.15, 32, blackMetalMat, 21.955, 0.575, 0, { uv: 0.5, cast: false });
  void trimN; void trimS; void trimW; void trimE;
  // rubbed-metal kick plates
  box(44, 0.16, 0.025, darkMetalMat, 0, 0.08, -15.9, { uv: 0.8, cast: false });
  box(44, 0.16, 0.025, darkMetalMat, 0, 0.08, 15.9, { uv: 0.8, cast: false });
  box(0.025, 0.16, 32, darkMetalMat, -21.9, 0.08, 0, { uv: 0.8, cast: false });
  box(0.025, 0.16, 32, darkMetalMat, 21.9, 0.08, 0, { uv: 0.8, cast: false });

  // Ceiling trusses (I-beams) running across the hall
  const trussZs = [-12, -8, -4, 0, 4, 8, 12];
  for (const z of trussZs) {
    box(44, 0.3, 0.2, darkMetalMat, 0, 6.35, z, { uv: 0.4, cast: false });
    box(44, 0.055, 0.46, darkMetalMat, 0, 6.18, z, { uv: 0.4, cast: false });
    box(44, 0.055, 0.36, darkMetalMat, 0, 6.52, z, { uv: 0.4, cast: false });
  }
  // Longitudinal purlins
  for (const x of [-14, -7, 0, 7, 14]) {
    box(0.16, 0.22, 32, blackMetalMat, x, 6.62, 0, { uv: 0.4, cast: false });
  }

  // Wall pilasters (concrete columns breaking up long walls)
  for (const z of [-11, -6.5, 0.8, 6.4, 11.2]) {
    for (const sx of [-1, 1]) {
      box(0.62, 7.0, 0.95, wallDarkMat, sx * 21.75, 3.5, z, { uv: 0.3, uvOff: z * 0.07, cast: false });
      hazardStrip(0.64, 0.42, sx * 21.43, 1.36, z, sx * Math.PI / 2, 1).material.side = THREE.DoubleSide;
    }
  }
  for (const x of [-16.5, -8.2, 8.2, 16.5]) {
    for (const sz of [-1, 1]) {
      box(0.95, 7.0, 0.62, wallDarkMat, x, 3.5, sz * 15.75, { uv: 0.3, uvOff: x * 0.06, cast: false });
    }
  }

  // Overhead pipes along north and west walls
  const pipeGeo = (radius, len) => {
    const g = new THREE.CylinderGeometry(radius, radius, len, 12, 1);
    return g;
  };
  const pipeAlongX = (radius, len, x, y, z, mat) => {
    const m = addMesh(pipeGeo(radius, len), mat, x, y, z, { rz: Math.PI / 2, cast: false });
    return m;
  };
  const pipeAlongZ = (radius, len, x, y, z, mat) => {
    const m = addMesh(pipeGeo(radius, len), mat, x, y, z, { rx: Math.PI / 2, cast: false });
    return m;
  };
  pipeAlongX(0.14, 43.5, 0, 5.62, -15.55, pipeGreenMat);
  pipeAlongX(0.09, 43.5, 0, 5.34, -15.5, rustMat);
  pipeAlongX(0.07, 43.5, 0, 5.15, -15.52, darkMetalMat);
  pipeAlongX(0.11, 43.5, 0, 5.78, 15.55, darkMetalMat);
  pipeAlongX(0.08, 43.5, 0, 5.52, 15.52, pipeGreenMat);
  pipeAlongZ(0.13, 31.5, -21.55, 5.7, 0, pipeGreenMat);
  pipeAlongZ(0.085, 31.5, -21.52, 5.42, 0, rustMat);
  pipeAlongZ(0.11, 31.5, 21.55, 5.74, 0, darkMetalMat);
  pipeAlongZ(0.075, 31.5, 21.52, 5.46, 0, pipeGreenMat);
  // pipe brackets + flanges
  for (const x of [-18, -12, -6, 0, 6, 12, 18]) {
    box(0.14, 0.82, 0.2, blackMetalMat, x, 5.5, -15.58, { cast: false });
  }
  for (const z of [-12, -6, 0, 6, 12]) {
    box(0.2, 0.9, 0.12, blackMetalMat, -21.58, 5.55, z, { cast: false });
    box(0.2, 0.88, 0.12, blackMetalMat, 21.58, 5.55, z, { cast: false });
  }
  const flangeGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.07, 14);
  for (const x of [-14.2, -2.4, 7.8, 15.4]) {
    addMesh(flangeGeo, darkMetalMat, x, 5.62, -15.55, { rz: Math.PI / 2, cast: false });
  }
  // Vertical downpipes
  for (const [x, z] of [[-21.55, 5.0], [-21.56, -13.6], [21.55, 13.1], [21.55, -13.0]]) {
    addMesh(pipeGeo(0.11, 4.6), pipeGreenMat, x, 3.1, z, { cast: false });
    addMesh(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 12), darkMetalMat, x, 4.7, z, { cast: false });
    addMesh(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 12), darkMetalMat, x, 1.0, z, { cast: false });
  }
  // Ceiling vents
  for (const [x, z] of [[-12, 0], [11, -8], [6, 8]]) {
    box(2.2, 0.12, 1.2, blackMetalMat, x, 6.98, z, { cast: false });
    for (let i = -3; i <= 3; i++) box(2.0, 0.08, 0.08, darkMetalMat, x, 6.9, z + i * 0.15, { cast: false });
  }

  /* ================================================================ */
  /*  Floor markings, hazard zones, puddles                            */
  /* ================================================================ */

  // main painted lanes
  floorStripe(paintYellow, 0.16, 26, -3.55, -1.2, 0, 0.75);
  floorStripe(paintYellow, 0.16, 26, 3.55, -1.2, 0, 0.75);
  floorStripe(paintYellow, 0.16, 10, -8.0, 2.8, Math.PI / 2, 0.55);
  floorStripe(paintWhite, 0.22, 6.5, 0, -13.2, Math.PI / 2, 0.6); // stop line before gates
  floorStripe(paintRed, 0.18, 8.8, -12, -12.4, 0, 0.62);
  floorStripe(paintRed, 0.18, 8.8, 12, -12.4, 0, 0.62);
  floorStripe(paintRed, 0.18, 12.5, -17.5, -2.6, Math.PI / 2, 0.56);
  floorStripe(paintRed, 0.18, 12.5, 17.5, -2.6, Math.PI / 2, 0.56);
  // hazard thresholds at gates
  floorStripe(hazardTex, 4.4, 0.7, -12, -14.9, 0, 0.92);
  floorStripe(hazardTex, 4.4, 0.7, 12, -14.9, 0, 0.92);
  floorStripe(hazardTex, 0.7, 4.4, -20.9, -4.5, 0, 0.92);
  floorStripe(hazardTex, 0.7, 4.4, 20.9, -4.5, 0, 0.92);
  // big bay number in front of spawn
  const bayNum = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 3.6),
    new THREE.MeshBasicMaterial({
      map: makeFloorNumberTexture('B-07'), transparent: true, opacity: 0.5,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, color: 0xb0aa98,
    })
  );
  bayNum.rotation.x = -Math.PI / 2; bayNum.rotation.z = Math.PI;
  bayNum.position.set(0, 0.014, 9.25);
  root.add(bayNum);
  // hazard square around pillars
  for (const [px, pz] of [[-8, -4], [8, -4], [-8, 6], [8, 6]]) {
    floorStripe(hazardTex, 2.0, 0.22, px, pz - 0.86, 0, 0.8);
    floorStripe(hazardTex, 2.0, 0.22, px, pz + 0.86, 0, 0.8);
    floorStripe(hazardTex, 0.22, 2.0, px - 0.86, pz, 0, 0.8);
    floorStripe(hazardTex, 0.22, 2.0, px + 0.86, pz, 0, 0.8);
  }
  // drain grates
  for (const [x, z, rz] of [[-6.2, 3.8, 0.2], [6.8, -5.2, -0.3], [1.2, -11.8, 0.05], [-11.5, 12.6, 1.57]]) {
    const g = addMesh(new THREE.PlaneGeometry(0.62, 1.1), blackMetalMat, x, 0.009, z, { rx: -Math.PI / 2, rz, cast: false });
    g.material = blackMetalMat;
    for (let i = -3; i <= 3; i++) {
      box(0.54, 0.012, 0.045, darkMetalMat, x, 0.018, z + i * 0.13, { ry: rz, cast: false, receive: false });
    }
  }
  // dark wet puddles (glossy patches)
  const puddleMat = new THREE.MeshStandardMaterial({
    color: 0x0a0d10, roughness: 0.06, metalness: 0.55, transparent: true, opacity: 0.5,
    envMapIntensity: 1.6, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  for (const [x, z, sx, sz, rot] of [[-6.1, 4.5, 1.5, 0.7, 0.4], [8.8, -2.6, 1.1, 0.55, -0.3], [-11.2, -10.4, 1.9, 0.8, 0.2], [2.4, 7.6, 1.3, 0.65, 0.7], [12.5, 4.4, 1.0, 0.5, 0.1]]) {
    const p = new THREE.Mesh(new THREE.CircleGeometry(1, 28), puddleMat);
    p.rotation.x = -Math.PI / 2; p.rotation.z = rot;
    p.position.set(x, 0.007, z);
    p.scale.set(sx, sz, 1);
    root.add(p);
  }

  /* ================================================================ */
  /*  Lighting: hanging fixtures, cones, emergency beacons              */
  /* ================================================================ */

  const coneTex = makeLightConeTexture();
  const coneMat = new THREE.MeshBasicMaterial({
    map: coneTex, transparent: true, opacity: 0.075, color: 0x9db9e8,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });

  const diffuserMats = new Map();
  const addFixture = (x, z, horizontal, { intensity = 250, shadow = false, cone = true, color = 0xd4e2ff } = {}) => {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    if (!horizontal) g.rotation.y = Math.PI / 2;
    root.add(g);
    // suspension rods
    box(0.045, 0.55, 0.045, blackMetalMat, -1.15, 6.75, 0, { parent: g, cast: false });
    box(0.045, 0.55, 0.045, blackMetalMat, 1.15, 6.75, 0, { parent: g, cast: false });
    // housing
    box(3.45, 0.16, 0.4, blackMetalMat, 0, 6.45, 0, { parent: g, uv: 0.6 });
    box(3.3, 0.04, 0.3, darkMetalMat, 0, 6.54, 0, { parent: g, uv: 0.6, cast: false });
    // emissive diffuser panels
    const emKey = `em|${color}`;
    let emMat = diffuserMats.get(emKey);
    if (!emMat) {
      emMat = new THREE.MeshStandardMaterial({
        color: 0x0a0c0e, emissive: color, emissiveIntensity: 5.5, roughness: 0.4, metalness: 0,
      });
      diffuserMats.set(emKey, emMat);
    }
    for (const ox of [-0.86, 0.86]) {
      box(1.42, 0.045, 0.22, emMat, ox, 6.355, 0, { parent: g, raw: true, cast: false });
    }
    // protective wire cage under diffuser
    for (let i = -3; i <= 3; i++) box(0.02, 0.035, 0.34, blackMetalMat, i * 0.5, 6.32, 0, { parent: g, cast: false });
    // spotlight
    const spot = new THREE.SpotLight(color, intensity, 26, 1.08, 0.82, 1.65);
    spot.position.set(x, 6.3, z);
    spot.target.position.set(x, 0, z + (horizontal ? 0 : 0));
    scene.add(spot); scene.add(spot.target);
    if (shadow) {
      spot.castShadow = true;
      spot.shadow.mapSize.set(1024, 1024);
      spot.shadow.camera.near = 0.6;
      spot.shadow.camera.far = 24;
      spot.shadow.bias = -0.0006;
      spot.shadow.normalBias = 0.045;
      spot.shadow.radius = 3;
    }
    if (cone) {
      const h = 5.55, rad = 2.95;
      const cm = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 28, 1, true), coneMat);
      cm.position.set(x, 6.3 - h / 2, z);
      cm.renderOrder = 4;
      root.add(cm);
    }
    return spot;
  };

  addFixture(-10.6, 4.6, false, { intensity: 300, shadow: true, cone: true });
  addFixture(10.6, 4.6, false, { intensity: 300, shadow: true, cone: true });
  addFixture(-10.6, -7.4, false, { intensity: 260, shadow: false, cone: true });
  addFixture(10.6, -7.4, false, { intensity: 260, shadow: false, cone: true });
  addFixture(0, -11.8, true, { intensity: 200, shadow: false, cone: true });
  addFixture(0, 10.4, true, { intensity: 230, shadow: false, cone: true, color: 0xe2e8f5 });

  // subtle warm fill so the far corners never go pitch black
  const fill1 = new THREE.PointLight(0xffb072, 22, 22, 2);
  fill1.position.set(-15, 4.8, 11); scene.add(fill1);
  const fill2 = new THREE.PointLight(0xff8a52, 18, 22, 2);
  fill2.position.set(15.5, 4.8, -12); scene.add(fill2);

  /* ================================================================ */
  /*  Dust motes floating through the light beams                      */
  /* ================================================================ */

  {
    const N = 850;
    const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = -21 + Math.random() * 42;
      pos[i * 3 + 1] = 0.3 + Math.random() * 6.2;
      pos[i * 3 + 2] = -15 + Math.random() * 30;
      vel[i * 3] = (Math.random() - 0.5) * 0.09;
      vel[i * 3 + 1] = (Math.random() - 0.35) * 0.06;
      vel[i * 3 + 2] = (Math.random() - 0.5) * 0.09;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      map: makeGlowTexture(64, 0.1, 1), size: 0.075, sizeAttenuation: true, transparent: true,
      opacity: 0.32, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xd7e2f4,
    });
    const points = new THREE.Points(geo, mat);
    points.frustumCulled = false;
    root.add(points);
    dust.pos = pos; dust.vel = vel; dust.points = points; dust.count = N;
  }

  /* ================================================================ */
  /*  Structural pillars, cover and props                              */
  /* ================================================================ */

  const pillarPositions = [[-8, -4], [8, -4], [-8, 6], [8, 6]];
  for (const [px, pz] of pillarPositions) {
    addSolid(box(1.12, 7.0, 1.12, wallMat, px, 3.5, pz, { uv: 0.25, uvOff: px * 0.13 + pz * 0.21 }));
    box(1.42, 0.38, 1.42, wallDarkMat, px, 0.19, pz, { uv: 0.4 });
    box(1.3, 0.16, 1.3, darkMetalMat, px, 0.78, pz, { uv: 0.6 });
    box(1.28, 0.2, 1.28, blackMetalMat, px, 5.2, pz, { uv: 0.6 });
    // hazard collar for high visibility
    const hw = 1.135, hy = 1.32, hh = 0.46, off = 0.58;
    hazardStrip(hw, hh, px, hy, pz + off, 0, 1);
    hazardStrip(hw, hh, px, hy, pz - off, Math.PI, 1);
    hazardStrip(hw, hh, px - off, hy, pz, -Math.PI / 2, 1);
    hazardStrip(hw, hh, px + off, hy, pz, Math.PI / 2, 1);
    // steel corner guards
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      box(0.1, 0.78, 0.1, blackMetalMat, px + sx * 0.54, 0.39, pz + sz * 0.54, { uv: 0.8 });
    }
    addCollider(px - 0.58, px + 0.58, pz - 0.58, pz + 0.58, 7, 'pillar');
  }

  // Jersey-style concrete barriers
  const addBarrier = (cx, cz, len, alongX = true) => {
    const L = alongX ? len : 0.86, D = alongX ? 0.86 : len;
    box(L, 0.32, D, concreteLightMat, cx, 0.16, cz, { uv: 0.55, uvOff: cx * 0.07 + cz * 0.11 });
    const midW = alongX ? len : 0.6, midD = alongX ? 0.6 : len;
    box(midW, 0.48, midD, concreteLightMat, cx, 0.56, cz, { uv: 0.55, uvOff: cx * 0.07 + cz * 0.11 + 0.3 });
    const topW = alongX ? len : 0.4, topD = alongX ? 0.4 : len;
    box(topW, 0.3, topD, concreteLightMat, cx, 0.95, cz, { uv: 0.55, uvOff: cx * 0.07 + cz * 0.11 + 0.6 });
    // end hazard markers
    const ey = 0.95, eh = 0.24;
    if (alongX) {
      hazardStrip(0.34, eh, cx + len / 2 + 0.012, ey, cz, Math.PI / 2, 1);
      hazardStrip(0.34, eh, cx - len / 2 - 0.012, ey, cz, -Math.PI / 2, 1);
    } else {
      hazardStrip(0.34, eh, cx, ey, cz + len / 2 + 0.012, 0, 1);
      hazardStrip(0.34, eh, cx, ey, cz - len / 2 - 0.012, Math.PI, 1);
    }
    addCollider(cx - (alongX ? len / 2 : 0.44), cx + (alongX ? len / 2 : 0.44), cz - (alongX ? 0.44 : len / 2), cz + (alongX ? 0.44 : len / 2), 1.12, 'barrier');
  };
  addBarrier(-3.3, 2.6, 3.2, true);
  addBarrier(3.7, 1.2, 3.0, false);
  addBarrier(-5.6, -7.6, 3.0, true);
  addBarrier(6.2, -8.8, 3.2, false);
  addBarrier(-4.9, 8.9, 2.8, false);

  /* ---------------------------- crates ---------------------------- */

  const crateMatCache = new Map();
  const crateMaterial = (label, base) => {
    const key = `${label}|${base}`;
    if (crateMatCache.has(key)) return crateMatCache.get(key);
    const map = makeCrateTexture({ seed: key.length * 17 + 3, base, label });
    const mat = new THREE.MeshStandardMaterial({
      map, bumpMap: metalMaps.bumpMap, bumpScale: 0.035, roughnessMap: metalMaps.roughnessMap,
      roughness: 0.92, metalness: 0.24, envMapIntensity: 0.42, color: 0xcfcfc8,
    });
    crateMatCache.set(key, mat);
    return mat;
  };

  const addCrate = (x, z, size, opts = {}) => {
    const { ry = 0, base = '#3f483c', label = 'ОБСИДИАН-7', baseY = 0, solid = true, collider = true, frame = true } = opts;
    const cy = baseY + size / 2;
    const mat = crateMaterial(label, base);
    const body = addMesh(new THREE.BoxGeometry(size, size, size), mat, x, cy, z, { ry, solid, cast: true });
    const c = Math.cos(ry), s = Math.sin(ry);
    const toWorld = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    if (frame) {
      const e = size / 2 - 0.035;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const [wx, wz] = toWorld(sx * e, sz * e);
        box(0.085, size + 0.03, 0.085, blackMetalMat, wx, cy, wz, { ry, uv: 0.9 });
      }
      for (const sz of [-1, 1]) {
        const [wx, wz] = toWorld(0, sz * e);
        box(size + 0.045, 0.075, 0.085, blackMetalMat, wx, cy + (size / 2 - 0.04), wz, { ry, uv: 0.9 });
        box(size + 0.045, 0.075, 0.085, blackMetalMat, wx, cy - (size / 2 - 0.04), wz, { ry, uv: 0.9 });
      }
      for (const sx of [-1, 1]) {
        const [wx, wz] = toWorld(sx * e, 0);
        box(0.085, 0.075, size + 0.045, blackMetalMat, wx, cy + (size / 2 - 0.04), wz, { ry, uv: 0.9 });
        box(0.085, 0.075, size + 0.045, blackMetalMat, wx, cy - (size / 2 - 0.04), wz, { ry, uv: 0.9 });
      }
    }
    if (collider) {
      const ext = size * 0.5 * (Math.abs(c) + Math.abs(s)) + 0.015;
      addCollider(x - ext, x + ext, z - ext, z + ext, cy + size / 2, 'crate');
    }
    return body;
  };

  // West-north supply stack
  addCrate(-15.0, -10.1, 1.9, { ry: 0.08, base: '#3f483c', label: 'БОЕПРИПАСЫ' });
  addCrate(-12.85, -10.45, 1.35, { ry: -0.22, base: '#4a3a2e', label: 'ОПТИКА' });
  addCrate(-15.05, -10.05, 1.15, { ry: -0.12, base: '#303a44', label: 'ОБСИДИАН-7', baseY: 1.9, collider: false });
  // East-north stack
  addCrate(13.75, -10.0, 1.75, { ry: -0.09, base: '#303a44', label: 'ИМУЩЕСТВО 07' });
  addCrate(15.55, -10.1, 1.3, { ry: 0.18, base: '#3f483c', label: 'СЕКТОР B' });
  addCrate(13.75, -10.0, 1.05, { ry: 0.26, base: '#4a3a2e', label: 'ОБСИДИАН-7', baseY: 1.75, collider: false });
  // West-south stack near container
  addCrate(-15.1, 7.0, 2.0, { ry: 0.06, base: '#303a44', label: 'СЕКТОР B' });
  addCrate(-12.9, 6.3, 1.4, { ry: -0.18, base: '#4a3a2e', label: 'БОЕПРИПАСЫ' });
  addCrate(-15.1, 6.95, 1.2, { ry: -0.1, base: '#3f483c', label: 'ОБСИДИАН-7', baseY: 2.0, collider: false });
  // East-south stack
  addCrate(14.9, 10.1, 1.85, { ry: 0.05, base: '#4a3a2e', label: 'ОПТИКА' });
  addCrate(13.0, 10.6, 1.25, { ry: -0.24, base: '#3f483c', label: 'СЕКТОР B' });
  addCrate(14.9, 10.05, 1.1, { ry: 0.22, base: '#303a44', label: 'ИМУЩЕСТВО 07', baseY: 1.85, collider: false });
  // Center-left double crate
  addCrate(-1.95, -7.0, 1.45, { ry: 0.1, base: '#3f483c', label: 'БОЕПРИПАСЫ' });
  addCrate(-0.35, -7.2, 1.15, { ry: -0.16, base: '#303a44', label: 'СЕКТОР B' });
  // Scattered singles
  addCrate(9.25, 4.2, 1.3, { ry: 0.2, base: '#4a3a2e', label: 'ОПТИКА' });
  addCrate(-9.4, 11.7, 1.45, { ry: -0.08, base: '#303a44', label: 'СЕКТОР B' });
  addCrate(8.7, 11.8, 1.25, { ry: 0.14, base: '#3f483c', label: 'ИМУЩЕСТВО 07' });
  addCrate(-17.2, -12.6, 1.3, { ry: 0.3, base: '#4a3a2e', label: 'БОЕПРИПАСЫ' });

  /* -------------------------- containers -------------------------- */

  const containerMaterial = (color, seed) => {
    const key = `${color}|${seed}`;
    if (containerMats.has(key)) return containerMats.get(key);
    const map = makeContainerTexture(color, seed);
    const side = new THREE.MeshStandardMaterial({
      map, bumpMap: metalMaps.bumpMap, bumpScale: 0.07, roughnessMap: metalMaps.roughnessMap,
      roughness: 1.0, metalness: 0.5, color: 0xc9c9c2, envMapIntensity: 0.55,
    });
    const top = new THREE.MeshStandardMaterial({
      map: metalMaps.map, bumpMap: metalMaps.bumpMap, bumpScale: 0.04, roughnessMap: metalMaps.roughnessMap,
      roughness: 0.95, metalness: 0.6, color: 0x4b5156, envMapIntensity: 0.5,
    });
    const mats = [side, side, top, top, side, side];
    containerMats.set(key, mats);
    return mats;
  };

  const addContainer = (x, z, w, h, d, color, seed) => {
    const mats = containerMaterial(color, seed);
    const body = addMesh(new THREE.BoxGeometry(w, h, d), mats, x, h / 2, z, { solid: true });
    body.name = 'container';
    // corner castings
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      box(0.22, 0.22, 0.22, blackMetalMat, x + sx * (w / 2 - 0.09), h / 2 + sy * (h / 2 - 0.09), z + sz * (d / 2 - 0.09), { raw: true });
    }
    // locking bars on the door end (+z)
    const fz = z + d / 2 + 0.025;
    for (const bx of [-0.95, -0.32, 0.32, 0.95]) {
      const b = addMesh(new THREE.CylinderGeometry(0.028, 0.028, h - 0.42, 8), darkMetalMat, x + bx, h / 2, fz, {});
      b.rotation.z = 0.0;
      box(0.12, 0.05, 0.07, blackMetalMat, x + bx, 0.58, fz + 0.02, { cast: false });
      box(0.12, 0.05, 0.07, blackMetalMat, x + bx, h - 0.58, fz + 0.02, { cast: false });
    }
    box(0.035, h - 0.35, 0.045, blackMetalMat, x, h / 2, fz, { cast: false });
    // stenciled id on top & side
    const idTex = makeSignTexture(['OBS-7', 'ГРУЗОВОЙ КОНТЕЙНЕР'], {
      width: 512, height: 160, bg: 'rgba(0,0,0,0)', fg: 'rgba(232,226,205,0.72)', accent: 'rgba(232,226,205,0.5)',
      border: false, align: 'center',
    });
    // CanvasTexture is non-transparent for bg 'rgba(0,0,0,0)' fill; skip extra decal, texture already carries markings.
    void idTex;
    addCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h, 'container');
    return body;
  };
  addContainer(-18.0, 2.4, 2.8, 2.9, 6.4, '#27484f', 4);
  addContainer(18.0, -6.4, 2.8, 2.9, 6.4, '#5a3025', 9);

  /* ---------------------------- barrels --------------------------- */

  const barrelMatCache = new Map();
  const barrelMat = (color) => {
    if (barrelMatCache.has(color)) return barrelMatCache.get(color);
    const m = new THREE.MeshStandardMaterial({
      map: metalMaps.map, bumpMap: metalMaps.bumpMap, bumpScale: 0.055,
      roughnessMap: metalMaps.roughnessMap, roughness: 1.0, metalness: 0.48,
      color: new THREE.Color(color), envMapIntensity: 0.55,
    });
    barrelMatCache.set(color, m);
    return m;
  };
  const addBarrel = (x, z, color = '#4b5f6a', hazardBand = false) => {
    const r = 0.32, h = 0.95;
    const body = addMesh(new THREE.CylinderGeometry(r, r, h, 18, 1), barrelMat(color), x, h / 2, z, { solid: true });
    for (const ry of [0.27, 0.68]) {
      addMesh(new THREE.CylinderGeometry(r + 0.018, r + 0.018, 0.045, 18, 1), darkMetalMat, x, ry, z, { cast: false });
    }
    addMesh(new THREE.CylinderGeometry(r * 0.92, r * 0.92, 0.025, 18, 1), darkMetalMat, x, h + 0.005, z, { cast: false });
    addMesh(new THREE.CylinderGeometry(0.045, 0.045, 0.04, 10, 1), blackMetalMat, x + r * 0.45, h + 0.035, z - r * 0.2, { cast: false });
    if (hazardBand) {
      const t = hazardTex.clone(); t.repeat.set(3, 1); t.needsUpdate = true;
      const hm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, metalness: 0.2 });
      const band = addMesh(new THREE.CylinderGeometry(r + 0.006, r + 0.006, 0.2, 18, 1, true), hm, x, 0.475, z, { cast: false });
      void band;
    }
    addCollider(x - 0.34, x + 0.34, z - 0.34, z + 0.34, 0.96, 'barrel');
    return body;
  };
  addBarrel(-20.3, -13.4, '#4b5f6a', true);
  addBarrel(-19.55, -13.0, '#7a2d24', true);
  addBarrel(-20.45, -12.45, '#6b6130', false);
  addBarrel(-20.2, 13.1, '#4b5f6a', false);
  addBarrel(-19.4, 13.55, '#7a2d24', true);
  addBarrel(20.1, 13.5, '#6b6130', false);
  addBarrel(20.85, 12.85, '#4b5f6a', true);
  addBarrel(20.1, -13.4, '#7a2d24', true);
  addBarrel(20.9, -12.65, '#6b6130', false);
  addBarrel(19.1, 15.1, '#4b5f6a', false);

  /* --------------------- control racks & signs -------------------- */

  const screenMats = [];
  const ledMats = [];
  const addRack = (x, z, variant = 0) => {
    const w = 2.05, h = 2.25, d = 0.78;
    addSolid(box(w, h, d, blackMetalMat, x, h / 2, z, { uv: 0.55 }));
    box(w + 0.1, 0.1, d + 0.1, darkMetalMat, x, h + 0.05, z, { uv: 0.6 });
    box(w - 0.2, 0.08, d - 0.1, darkMetalMat, x, 0.04, z, { uv: 0.6 });
    const tex = makeScreenTexture(variant);
    const sm = new THREE.MeshBasicMaterial({ map: tex, toneMapped: true, color: new THREE.Color(1.4, 1.4, 1.4) });
    screenMats.push(sm);
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.67), sm);
    sc.position.set(x - 0.2, 1.5, z + d / 2 + 0.012);
    root.add(sc);
    box(1.47, 0.79, 0.035, blackMetalMat, x - 0.2, 1.5, z + d / 2 - 0.02, { cast: false });
    // indicator LEDs
    for (let i = 0; i < 7; i++) {
      const col = i % 3 === 0 ? 0xff3b25 : i % 3 === 1 ? 0x42ff9a : 0xffb236;
      const lm = new THREE.MeshStandardMaterial({ color: 0x050505, emissive: col, emissiveIntensity: 3.2, roughness: 0.5 });
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.03, 0.02), lm);
      led.position.set(x + 0.58, 1.85 - i * 0.13, z + d / 2 + 0.02);
      root.add(led);
      ledMats.push({ mat: lm, rate: 1.5 + Math.random() * 4, phase: Math.random() * TAU, base: 2.2 + Math.random() * 2.5 });
    }
    // side vents
    for (let i = 0; i < 6; i++) box(0.02, 0.035, 0.5, darkMetalMat, x + w / 2 + 0.005, 0.65 + i * 0.09, z, { cast: false });
    addCollider(x - w / 2, x + w / 2, z - d / 2, z + d / 2, h, 'rack');
  };
  addRack(-4.4, -15.18, 0);
  addRack(4.4, -15.18, 1);

  // North wall sector stencil
  plate(6.5, 1.78, 0.08, blackMetalMat, 0, 5.35, -15.94);
  sign(makeSignTexture(['СЕКТОР B-07', 'ОБЪЕКТ «ОБСИДИАН» // УРОВЕНЬ -4'], {
    width: 1024, height: 256, bg: '#14181b', fg: '#d4d1c4', accent: '#d5a327', align: 'center', border: true,
  }), 6.25, 1.56, 0, 5.35, -15.885, 0, 0.86);
  // West wall warnings
  sign(makeSignTexture(['ОПАСНАЯ ЗОНА', 'ВХОД ТОЛЬКО ПО ПРОПУСКАМ'], {
    width: 768, height: 192, bg: '#c49a23', fg: '#141414', accent: '#141414', align: 'center', border: true,
  }), 4.8, 1.2, -21.9, 3.9, 9.9, Math.PI / 2, 0.74);
  sign(makeSignTexture(['НЕ ВХОДИТЬ', 'ПРОТОКОЛ ИЗОЛЯЦИИ 07-А'], {
    width: 768, height: 192, bg: '#1b1110', fg: '#e4d7cc', accent: '#d84831', align: 'center', border: true,
  }), 4.4, 1.1, -21.9, 3.7, -11.4, Math.PI / 2, 0.9);
  // East wall signage
  sign(makeSignTexture(['ЗОНА ПОГРУЗКИ', 'ПРОЕЗД СВОБОДЕН // 5 КМ/Ч'], {
    width: 768, height: 192, bg: '#c49a23', fg: '#141414', accent: '#141414', align: 'center', border: true,
  }), 4.4, 1.1, 21.9, 3.7, 2.8, -Math.PI / 2, 0.72);
  sign(makeSignTexture(['ВНИМАНИЕ', 'ВЕДЁТСЯ ВИДЕОНАБЛЮДЕНИЕ'], {
    width: 768, height: 192, bg: '#12171b', fg: '#d7d4c8', accent: '#d5a327', align: 'center', border: true,
  }), 4.4, 1.1, 21.9, 3.8, 10.9, -Math.PI / 2, 0.9);
  // Small pillar plates (one shared texture → one batched draw call)
  {
    const plateTex = makeSignTexture(['B-07'], { width: 256, height: 128, bg: '#191d20', fg: '#d5d2c5', accent: '#d5a327', align: 'center', border: true });
    for (const [px, pz, ry] of [[-8, -4, 0], [8, -4, 0], [-8, 6, 0], [8, 6, 0]]) {
      sign(plateTex, 0.62, 0.31, px, 3.0, pz + 0.568, ry, 0.85);
    }
  }

  // Sealed blast door on the south wall behind the spawn
  {
    const dz = 15.9;
    box(4.7, 4.8, 0.2, darkMetalMat, 0, 2.4, dz, { uv: 0.35 });
    box(0.36, 4.9, 0.42, blackMetalMat, -2.5, 2.45, dz - 0.1);
    box(0.36, 4.9, 0.42, blackMetalMat, 2.5, 2.45, dz - 0.1);
    hazardStrip(0.26, 4.5, -2.5, 2.45, dz - 0.32, Math.PI, 2);
    hazardStrip(0.26, 4.5, 2.5, 2.45, dz - 0.32, Math.PI, 2);
    box(5.4, 0.4, 0.44, blackMetalMat, 0, 5.05, dz - 0.1);
    hazardStrip(5.0, 0.28, 0, 5.05, dz - 0.33, Math.PI, 4);
    // door leaves seam + ribs
    box(0.05, 4.2, 0.04, blackMetalMat, 0, 2.3, dz - 0.115, { cast: false });
    for (let i = 0; i < 5; i++) box(4.7, 0.055, 0.045, blackMetalMat, 0, 0.6 + i * 0.85, dz - 0.11, { cast: false });
    const seamMat = new THREE.MeshStandardMaterial({ color: 0x120402, emissive: 0xff5a22, emissiveIntensity: 2.4, roughness: 0.5 });
    box(0.035, 3.8, 0.03, seamMat, 0, 2.4, dz - 0.135, { raw: true, cast: false });
    animated.push({ type: 'pulseMat', mat: seamMat, base: 2.2, amp: 0.9, speed: 1.8, phase: 0.4 });
    // locking wheel
    const wheel = addMesh(new THREE.TorusGeometry(0.52, 0.065, 10, 28), rustMat, 0, 1.75, dz - 0.2, { cast: false });
    void wheel;
    for (let i = 0; i < 3; i++) {
      box(1.0, 0.09, 0.09, rustMat, 0, 1.75, dz - 0.2, { rz: (i * Math.PI) / 3, cast: false });
    }
    addMesh(new THREE.CylinderGeometry(0.15, 0.15, 0.13, 16), darkMetalMat, 0, 1.75, dz - 0.23, { rx: Math.PI / 2, cast: false });
    // big stencil sign
    const doorSign = makeSignTexture(['B-07', 'ГЕРМОЗАТВОР // ЗАКРЫТ'], {
      width: 768, height: 256, bg: '#252b30', fg: '#e0ddcf', accent: '#e0ac25', align: 'center', border: true,
    });
    sign(doorSign, 3.4, 1.15, 0, 3.95, dz - 0.125, Math.PI, 0.86);
    // amber beacon
    const beaconMat = new THREE.MeshStandardMaterial({ color: 0x1a1003, emissive: 0xff9a1e, emissiveIntensity: 3.8, roughness: 0.4 });
    box(0.5, 0.14, 0.16, beaconMat, 0, 5.55, dz - 0.24, { raw: true, cast: false });
    const pl = new THREE.PointLight(0xffa030, 20, 10, 2);
    pl.position.set(0, 5.2, 14.5); scene.add(pl);
    animated.push({ type: 'lightPulse', light: pl, base: 12, amp: 9, speed: 1.4, phase: 0 });
    animated.push({ type: 'pulseMat', mat: beaconMat, base: 3.4, amp: 1.6, speed: 1.4, phase: 1.2 });
  }

  /* ================================================================ */
  /*  Spawn gates                                                      */
  /* ================================================================ */

  const addGate = (cfg) => {
    const { x, z, ry, label, index, spawnX, spawnZ } = cfg;
    const g = new THREE.Group();
    g.position.set(x, 0, z); g.rotation.y = ry;
    root.add(g);
    const localBox = (w, h, d, mat, lx, ly, lz, opts = {}) => box(w, h, d, mat, lx, ly, lz, { ...opts, parent: g });
    const localHazard = (w, h, lx, ly, lz, repeat = 1) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), hazardStripMat(repeat));
      m.position.set(lx, ly, lz); g.add(m); return m;
    };
    // recessed bulkhead
    localBox(3.5, 3.25, 0.26, blackMetalMat, 0, 1.6, 0.02, { uv: 0.6, cast: false });
    // reinforced leaves
    localBox(1.2, 2.72, 0.14, darkMetalMat, -0.62, 1.4, 0.14, { uv: 0.9 });
    localBox(1.2, 2.72, 0.14, darkMetalMat, 0.62, 1.4, 0.14, { uv: 0.9 });
    // horizontal ribs
    for (let i = 0; i < 4; i++) {
      localBox(2.42, 0.06, 0.05, blackMetalMat, 0, 0.5 + i * 0.62, 0.225, { cast: false });
    }
    // glowing seam between the doors
    const seamMat = new THREE.MeshStandardMaterial({ color: 0x160302, emissive: 0xff2a16, emissiveIntensity: 3.0, roughness: 0.5 });
    localBox(0.05, 2.62, 0.035, seamMat, 0, 1.4, 0.225, { raw: true, cast: false });
    // hazard side rails
    localBox(0.34, 3.3, 0.42, blackMetalMat, -1.74, 1.65, 0.14, { uv: 0.6 });
    localBox(0.34, 3.3, 0.42, blackMetalMat, 1.74, 1.65, 0.14, { uv: 0.6 });
    localHazard(0.24, 2.9, -1.74, 1.65, 0.355, 2);
    localHazard(0.24, 2.9, 1.74, 1.65, 0.355, 2);
    // header beam
    localBox(3.9, 0.44, 0.5, blackMetalMat, 0, 3.38, 0.14, { uv: 0.5 });
    localHazard(3.5, 0.3, 0, 3.38, 0.395, 4);
    // light bar
    localBox(2.3, 0.17, 0.26, blackMetalMat, 0, 3.82, 0.2, { cast: false });
    const barMat = new THREE.MeshStandardMaterial({ color: 0x1a0302, emissive: 0xff2a15, emissiveIntensity: 4.0, roughness: 0.35 });
    localBox(1.95, 0.085, 0.1, barMat, 0, 3.82, 0.36, { raw: true, cast: false });
    // hazard floor threshold integrated into local floor slightly above
    const th = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 0.55), hazardStripMat(2));
    th.rotation.x = -Math.PI / 2; th.position.set(0, 0.016, 0.62); th.receiveShadow = true; g.add(th);
    // status sign
    const st = makeSignTexture([label, 'СЕКТОР B-07 // ШЛЮЗ'], {
      width: 512, height: 160, bg: '#101418', fg: '#ffd58a', accent: '#ffbf58', align: 'center', border: true,
    });
    const signMesh = signPlane(st, 2.15, 0.67, 1.2, true);
    signMesh.position.set(0, 4.42, 0.16); g.add(signMesh);
    // warning stripe panel above sign
    localHazard(1.4, 0.13, 0, 4.9, 0.1, 1);
    // local point light
    const light = new THREE.PointLight(0xff2d19, 16, 11, 2);
    light.position.set(0, 3.3, 1.2);
    g.add(light);
    // red side indicator lamps
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x180202, emissive: 0xff3b1f, emissiveIntensity: 3.2, roughness: 0.4 });
    localBox(0.11, 0.34, 0.08, lampMat, -1.74, 2.75, 0.38, { raw: true, cast: false });
    localBox(0.11, 0.34, 0.08, lampMat, 1.74, 2.75, 0.38, { raw: true, cast: false });
    gates.push({ group: g, light, seamMat, barMat, lampMat, flash: 0, x: spawnX, z: spawnZ, index, label, baseIntensity: 16 });
  };

  addGate({ x: -12, z: -15.9, ry: 0, label: 'ШЛЮЗ 01', index: 0, spawnX: -12, spawnZ: -13.85 });
  addGate({ x: 12, z: -15.9, ry: 0, label: 'ШЛЮЗ 02', index: 1, spawnX: 12, spawnZ: -13.85 });
  addGate({ x: -21.9, z: -4.5, ry: Math.PI / 2, label: 'ШЛЮЗ 03', index: 2, spawnX: -19.9, spawnZ: -4.5 });
  addGate({ x: 21.9, z: -4.5, ry: -Math.PI / 2, label: 'ШЛЮЗ 04', index: 3, spawnX: 20.35, spawnZ: -4.5 });

  /* ================================================================ */
  /*  Static batching                                                  */
  /* ================================================================ */
  /* Hundreds of individually-built prop meshes are baked into one       */
  /* merged BufferGeometry per material. Animated materials (LEDs, gate  */
  /* seams, beacons, screens) are left alone. Solids keep an invisible   */
  /* proxy mesh so world raycasts and collisions behave exactly as       */
  /* before.                                                             */
  {
    const dynamic = new Set();
    for (const l of ledMats) dynamic.add(l.mat);
    for (const a of animated) if (a.mat) dynamic.add(a.mat);
    for (const gt of gates) { dynamic.add(gt.seamMat); dynamic.add(gt.barMat); dynamic.add(gt.lampMat); }
    dynamic.add(coneMat);

    root.updateMatrixWorld(true);
    const byMat = new Map();
    root.traverse((o) => {
      if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh) return;
      const mat = o.material;
      if (!mat || Array.isArray(mat) || !mat.isMaterial || dynamic.has(mat)) return;
      const geo = o.geometry;
      if (!geo || !geo.attributes || !geo.attributes.position || !geo.attributes.normal || !geo.attributes.uv) return;
      let arr = byMat.get(mat);
      if (!arr) { arr = []; byMat.set(mat, arr); }
      arr.push(o);
    });

    const solidSet = new Set(solids);
    for (const [mat, list] of byMat) {
      if (list.length < 2) continue;
      const parts = [];
      let cast = false, receive = false, order = 0;
      for (const m of list) {
        const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const name of Object.keys(src.attributes)) {
          if (name !== 'position' && name !== 'normal' && name !== 'uv') src.deleteAttribute(name);
        }
        src.applyMatrix4(m.matrixWorld);
        parts.push(src);
        if (m.castShadow) cast = true;
        if (m.receiveShadow) receive = true;
        if (m.renderOrder > order) order = m.renderOrder;
      }
      const merged = mergeGeometries(parts, false);
      for (const p of parts) p.dispose();
      if (!merged) continue;
      merged.computeBoundingBox();
      merged.computeBoundingSphere();
      const batch = new THREE.Mesh(merged, mat);
      batch.name = 'batch:' + mat.type;
      batch.castShadow = cast;
      batch.receiveShadow = receive;
      batch.renderOrder = order;
      batch.matrixAutoUpdate = false;
      root.add(batch);
      for (const m of list) {
        if (solidSet.has(m)) {
          // Invisible raycast proxy: still hit by Raycaster, skipped by the renderer.
          m.visible = false;
          m.castShadow = false;
          m.receiveShadow = false;
        } else if (m.parent) {
          m.parent.remove(m);
        }
      }
    }
  }

  /* ================================================================ */
  /*  Collision / navigation grid                                      */
  /* ================================================================ */

  const bounds = { minX: -21.45, maxX: 21.45, minZ: -15.45, maxZ: 15.45 };
  const CELL = 0.75;
  const cols = Math.floor((bounds.maxX - bounds.minX) / CELL);
  const rows = Math.floor((bounds.maxZ - bounds.minZ) / CELL);
  const blocked = new Uint8Array(cols * rows);
  const distField = new Uint16Array(cols * rows);
  const queue = new Int32Array(cols * rows);
  const PAD = 0.62;
  for (let iz = 0; iz < rows; iz++) {
    for (let ix = 0; ix < cols; ix++) {
      const cx = bounds.minX + (ix + 0.5) * CELL;
      const cz = bounds.minZ + (iz + 0.5) * CELL;
      let b = 0;
      for (let c = 0; c < colliders.length; c++) {
        const col = colliders[c];
        if (cx > col.minX - PAD && cx < col.maxX + PAD && cz > col.minZ - PAD && cz < col.maxZ + PAD) { b = 1; break; }
      }
      blocked[iz * cols + ix] = b;
    }
  }

  const cellIx = (x) => clamp(Math.floor((x - bounds.minX) / CELL), 0, cols - 1);
  const cellIz = (z) => clamp(Math.floor((z - bounds.minZ) / CELL), 0, rows - 1);
  const cellCenterX = (ix) => bounds.minX + (ix + 0.5) * CELL;
  const cellCenterZ = (iz) => bounds.minZ + (iz + 0.5) * CELL;

  const nearestFree = (ix, iz, maxRing = 9) => {
    if (!blocked[iz * cols + ix]) return iz * cols + ix;
    let best = -1, bestD = Infinity;
    for (let dz = -maxRing; dz <= maxRing; dz++) {
      for (let dx = -maxRing; dx <= maxRing; dx++) {
        const nx = ix + dx, nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        if (blocked[nz * cols + nx]) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = nz * cols + nx; }
      }
    }
    return best;
  };

  let flowTargetKey = '';
  const computeFlow = (tx, tz) => {
    distField.fill(0xffff);
    const ix = cellIx(tx), iz = cellIz(tz);
    const start = nearestFree(ix, iz, 10);
    if (start < 0) return distField;
    let head = 0, tail = 0;
    queue[tail++] = start;
    distField[start] = 0;
    while (head < tail) {
      const id = queue[head++];
      const x = id % cols, z = (id / cols) | 0;
      const nd = distField[id] + 1;
      if (x > 0) { const n = id - 1; if (!blocked[n] && distField[n] === 0xffff) { distField[n] = nd; queue[tail++] = n; } }
      if (x < cols - 1) { const n = id + 1; if (!blocked[n] && distField[n] === 0xffff) { distField[n] = nd; queue[tail++] = n; } }
      if (z > 0) { const n = id - cols; if (!blocked[n] && distField[n] === 0xffff) { distField[n] = nd; queue[tail++] = n; } }
      if (z < rows - 1) { const n = id + cols; if (!blocked[n] && distField[n] === 0xffff) { distField[n] = nd; queue[tail++] = n; } }
    }
    flowTargetKey = `${ix},${iz}`;
    return distField;
  };

  const _flow = { x: 0, z: 0 };
  /** Unit steering vector following the distance field toward the player. */
  const getFlowDir = (px, pz, tx, tz, out = _flow) => {
    const ix = cellIx(px), iz = cellIz(pz);
    let id = iz * cols + ix;
    let curDist = distField[id];
    if (blocked[id] || curDist === 0xffff) {
      // Stand in (or next to) blocked space: aim for the best nearby reachable cell.
      let best = -1, bestD = Infinity;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) {
        const nx = ix + dx, nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        const nid = nz * cols + nx;
        if (blocked[nid] || distField[nid] === 0xffff) continue;
        const score = distField[nid] + dx * dx + dz * dz;
        if (score < bestD) { bestD = score; best = nid; }
      }
      if (best < 0) { out.x = 0; out.z = 0; return out; }
      const bx = cellCenterX(best % cols), bz = cellCenterZ((best / cols) | 0);
      const vx = bx - px, vz = bz - pz, l = Math.hypot(vx, vz) || 1;
      out.x = vx / l; out.z = vz / l;
      return out;
    }
    if (curDist === 0) {
      // On the goal cell: go straight to the exact goal.
      const vx = tx - px, vz = tz - pz, l = Math.hypot(vx, vz);
      out.x = l > 0.05 ? vx / l : 0; out.z = l > 0.05 ? vz / l : 0;
      return out;
    }
    let bestId = id, bestD = curDist;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = ix + dx, nz = iz + dz;
        if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) continue;
        const nid = nz * cols + nx;
        if (blocked[nid]) continue;
        if (dx && dz && (blocked[iz * cols + nx] || blocked[nz * cols + ix])) continue;
        if (distField[nid] < bestD) { bestD = distField[nid]; bestId = nid; }
      }
    }
    if (bestId === id) { out.x = 0; out.z = 0; return out; }
    const bx = cellCenterX(bestId % cols), bz = cellCenterZ((bestId / cols) | 0);
    const vx = bx - px, vz = bz - pz, l = Math.hypot(vx, vz) || 1;
    out.x = vx / l; out.z = vz / l;
    return out;
  };

  /** Push a circle (player / enemy / pickup test) out of arena bounds and colliders. */
  const resolveCircle = (pos, radius) => {
    for (let pass = 0; pass < 2; pass++) {
      for (let c = 0; c < colliders.length; c++) {
        const col = colliders[c];
        const nx = clamp(pos.x, col.minX, col.maxX);
        const nz = clamp(pos.z, col.minZ, col.maxZ);
        let dx = pos.x - nx, dz = pos.z - nz;
        const d2 = dx * dx + dz * dz;
        if (d2 >= radius * radius) continue;
        if (d2 > 1e-9) {
          const d = Math.sqrt(d2), push = radius - d;
          dx /= d; dz /= d;
          pos.x += dx * push; pos.z += dz * push;
        } else {
          // Centre inside the rectangle: exit through the closest face
          const dl = pos.x - col.minX, dr = col.maxX - pos.x;
          const dt = pos.z - col.minZ, db = col.maxZ - pos.z;
          const m = Math.min(dl, dr, dt, db);
          if (m === dl) pos.x = col.minX - radius;
          else if (m === dr) pos.x = col.maxX + radius;
          else if (m === dt) pos.z = col.minZ - radius;
          else pos.z = col.maxZ + radius;
        }
      }
      pos.x = clamp(pos.x, bounds.minX + radius, bounds.maxX - radius);
      pos.z = clamp(pos.z, bounds.minZ + radius, bounds.maxZ - radius);
    }
    return pos;
  };

  /* ================================================================ */
  /*  Ray queries                                                      */
  /* ================================================================ */

  const raycaster = new THREE.Raycaster();
  const raycastWorld = (origin, dir, far = 120) => {
    raycaster.set(origin, dir);
    raycaster.near = 0.001;
    raycaster.far = far;
    const hits = raycaster.intersectObjects(solids, false);
    return hits.length ? hits[0] : null;
  };
  const _losDir = new THREE.Vector3();
  const hasLOS = (from, to) => {
    _losDir.subVectors(to, from);
    const len = _losDir.length();
    if (len < 0.05) return true;
    _losDir.divideScalar(len);
    raycaster.set(from, _losDir);
    raycaster.near = 0.05;
    raycaster.far = len - 0.08;
    return raycaster.intersectObjects(solids, false).length === 0;
  };

  const triggerGate = (index) => {
    const g = gates[index];
    if (g) g.flash = 1;
  };

  const update = (dt, time) => {
    // dust motes drift and wrap around the hall
    if (dust.pos) {
      const p = dust.pos, v = dust.vel;
      for (let i = 0; i < dust.count; i++) {
        const j = i * 3;
        p[j] += v[j] * dt; p[j + 1] += v[j + 1] * dt; p[j + 2] += v[j + 2] * dt;
        if (p[j] > 21.5) p[j] = -21.5; else if (p[j] < -21.5) p[j] = 21.5;
        if (p[j + 2] > 15.5) p[j + 2] = -15.5; else if (p[j + 2] < -15.5) p[j + 2] = 15.5;
        if (p[j + 1] > 6.6) p[j + 1] = 0.25; else if (p[j + 1] < 0.2) p[j + 1] = 6.5;
      }
      dust.points.geometry.attributes.position.needsUpdate = true;
    }
    for (const g of gates) {
      g.flash = Math.max(0, g.flash - dt * 1.9);
      const pulse = 0.72 + 0.28 * Math.sin(time * 2.1 + g.index * 1.9);
      const f = g.flash;
      g.light.intensity = g.baseIntensity * pulse + f * 42;
      g.seamMat.emissiveIntensity = 2.4 + 1.4 * pulse + f * 9;
      g.barMat.emissiveIntensity = 3.2 + 1.5 * pulse + f * 5;
      g.lampMat.emissiveIntensity = 2.4 + 1.3 * pulse + f * 6;
    }
    for (const a of animated) {
      const w = 0.5 + 0.5 * Math.sin(time * a.speed + a.phase);
      if (a.type === 'pulseMat') a.mat.emissiveIntensity = a.base + a.amp * w;
      else if (a.type === 'lightPulse') a.light.intensity = a.base + a.amp * w;
    }
    for (const l of ledMats) {
      l.mat.emissiveIntensity = Math.sin(time * l.rate + l.phase) > 0.15 ? l.base : 0.35;
    }
  };

  return {
    root, solids, colliders, bounds, gates, floorY: 0, ceilingY: 7,
    update, resolveCircle, raycastWorld, hasLOS, computeFlow, getFlowDir, triggerGate,
    getFlowKey: () => flowTargetKey,
    /** Debug helper: returns grid cell centres blocked status and flow info. */
    debugGrid: () => ({ cols, rows, blocked: Array.from(blocked), dist: Array.from(distField) }),
    spawnStands: () => gates.map((g) => {
      const ix = cellIx(g.x), iz = cellIz(g.z);
      return { label: g.label, cell: [ix, iz], blocked: !!blocked[iz * cols + ix], x: g.x, z: g.z };
    }),
  };
}
