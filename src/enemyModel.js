import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Gameplay / visual definitions for the three hostile chassis. */
export const ENEMY_TYPES = {
  raider: {
    id: 'raider', name: 'ШТУРМОВИК', hp: 96, speed: 2.45, scale: 1.0, radius: 0.42, score: 100,
    ranged: true, melee: false, burst: 3, shotDamage: 9, aimTime: 0.68, shotInterval: 0.135,
    cooldown: [1.45, 2.25], spread: 0.032, projSpeed: 30, prefRange: [6.5, 15], visor: 0xff3520,
    palette: { primary: 0x2c3742, secondary: 0x171b20, accent: 0x6e2a22, dark: 0x0a0c0e, visor: 0xff3520, core: 0xff5a2a },
  },
  stalker: {
    id: 'stalker', name: 'БЕГУН', hp: 58, speed: 5.1, scale: 0.93, radius: 0.38, score: 130,
    ranged: false, melee: true, meleeRange: 1.95, meleeDamage: 11, meleeWindup: 0.26, meleeCooldown: 0.72,
    visor: 0xffa629,
    palette: { primary: 0x333a2c, secondary: 0x191b16, accent: 0x7c6220, dark: 0x0b0c0b, visor: 0xffac2e, core: 0xffb43a },
  },
  titan: {
    id: 'titan', name: 'ТИТАН', hp: 1250, speed: 1.42, scale: 1.5, radius: 0.68, score: 1000,
    ranged: true, melee: true, boss: true, burst: 5, shotDamage: 15, aimTime: 0.98, shotInterval: 0.15,
    cooldown: [1.9, 2.55], spread: 0.05, projSpeed: 25, prefRange: [5.5, 18],
    meleeRange: 3.0, meleeDamage: 26, meleeWindup: 0.55, meleeCooldown: 1.7, visor: 0xff5a20,
    palette: { primary: 0x3a3f45, secondary: 0x181a1d, accent: 0x7a3a16, dark: 0x0a0b0c, visor: 0xff5a20, core: 0xff7a1e },
  },
};

const geoCache = new Map();
function cachedGeo(key, make) {
  let g = geoCache.get(key);
  if (!g) { g = make(); geoCache.set(key, g); }
  return g;
}
const rbGeo = (w, h, d, r = 0.03, seg = 2) => cachedGeo(`rb|${w}|${h}|${d}|${r}|${seg}`, () => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, Math.min(w, h, d) * 0.48)));
const boxGeo = (w, h, d) => cachedGeo(`box|${w}|${h}|${d}`, () => new THREE.BoxGeometry(w, h, d));
const cylGeo = (rt, rb, h, seg = 10) => cachedGeo(`cyl|${rt}|${rb}|${h}|${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1));
const sphGeo = (r, seg = 10) => cachedGeo(`sph|${r}|${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(6, Math.floor(seg * 0.7))));
const torusGeo = (r, tube, rSeg, tSeg) => cachedGeo(`tor|${r}|${tube}|${rSeg}|${tSeg}`, () => new THREE.TorusGeometry(r, tube, rSeg, tSeg));

function add(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, opts = {}) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = opts.shadow !== false;
  m.receiveShadow = opts.receive !== false;
  parent.add(m);
  return m;
}
const rb = (parent, mat, w, h, d, r, x, y, z, rx = 0, ry = 0, rz = 0, opts = {}) => add(parent, rbGeo(w, h, d, r), mat, x, y, z, rx, ry, rz, opts);
const bx = (parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0, opts = {}) => add(parent, boxGeo(w, h, d), mat, x, y, z, rx, ry, rz, opts);
const cl = (parent, mat, rt, rBottom, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 10, opts = {}) => add(parent, cylGeo(rt, rBottom, h, seg), mat, x, y, z, rx, ry, rz, opts);
const sp = (parent, mat, r, x, y, z, seg = 10, opts = {}) => add(parent, sphGeo(r, seg), mat, x, y, z, 0, 0, 0, opts);

function makeGun(M, visorMat, heavy) {
  const g = new THREE.Group();
  const s = heavy ? 1.22 : 0.9;
  g.scale.setScalar(s);
  // receiver
  rb(g, M.secondary, 0.072, 0.11, 0.4, 0.02, 0, 0, 0.09);
  rb(g, M.primary, 0.078, 0.05, 0.24, 0.015, 0, 0.065, 0.06);
  // barrel + handguard
  rb(g, M.dark, 0.06, 0.066, 0.27, 0.015, 0, 0.012, 0.41);
  cl(g, M.secondary, 0.021, 0.021, 0.24, 0, 0.018, 0.62, Math.PI / 2, 0, 0, 10);
  cl(g, M.primary, 0.036, 0.032, 0.085, 0, 0.018, 0.77, Math.PI / 2, 0, 0, 10);
  for (let i = 0; i < 3; i++) cl(g, M.dark, 0.039, 0.039, 0.012, 0, 0.018, 0.745 + i * 0.025, Math.PI / 2, 0, 0, 10);
  // stock
  rb(g, M.secondary, 0.05, 0.1, 0.2, 0.02, 0, -0.006, -0.19);
  rb(g, M.dark, 0.06, 0.13, 0.035, 0.014, 0, -0.02, -0.3);
  // grip + magazine
  rb(g, M.dark, 0.042, 0.12, 0.052, 0.015, 0, -0.105, -0.035, -0.28, 0, 0);
  rb(g, M.secondary, 0.04, 0.16, 0.08, 0.012, 0, -0.105, 0.11, 0.16, 0, 0);
  bx(g, M.dark, 0.044, 0.02, 0.09, 0, -0.188, 0.13, 0.16, 0, 0);
  // glowing power cell / scope
  if (!heavy) {
    rb(g, M.secondary, 0.045, 0.045, 0.12, 0.012, 0, 0.115, 0.07);
    bx(g, visorMat, 0.008, 0.022, 0.08, 0.026, 0.1, 0.1, 0, 0, 0, { shadow: false });
    cl(g, visorMat, 0.016, 0.016, 0.018, 0, 0.018, 0.815, Math.PI / 2, 0, 0, 8, { shadow: false });
  } else {
    // heavy drum mag + heat shroud
    cl(g, M.secondary, 0.115, 0.115, 0.085, 0, -0.12, 0.14, 0, 0, Math.PI / 2, 14);
    cl(g, M.dark, 0.06, 0.06, 0.18, 0, 0.018, 0.48, Math.PI / 2, 0, 0, 10);
    for (let i = 0; i < 4; i++) cl(g, visorMat, 0.063, 0.063, 0.013, 0, 0.018, 0.42 + i * 0.038, Math.PI / 2, 0, 0, 10, { shadow: false });
    bx(g, visorMat, 0.012, 0.035, 0.15, 0.04, 0.06, 0.12, 0, 0, 0, { shadow: false });
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.018, heavy ? 0.86 : 0.82);
  g.add(muzzle);
  return { group: g, muzzle };
}

function makeMaterials(palette, type) {
  const mk = (color, metalness, roughness, env = 0.65) => new THREE.MeshStandardMaterial({ color, metalness, roughness, envMapIntensity: env });
  const mats = {
    primary: mk(palette.primary, 0.62, type === 'stalker' ? 0.58 : 0.5),
    secondary: mk(palette.secondary, 0.5, 0.64, 0.55),
    accent: mk(palette.accent, 0.52, 0.55, 0.58),
    dark: mk(palette.dark, 0.4, 0.78, 0.4),
    visor: new THREE.MeshStandardMaterial({ color: 0x050505, emissive: palette.visor, emissiveIntensity: 5.2, metalness: 0.3, roughness: 0.3, envMapIntensity: 0.4 }),
    core: new THREE.MeshStandardMaterial({ color: 0x0c0604, emissive: palette.core, emissiveIntensity: 4.2, metalness: 0.2, roughness: 0.4, envMapIntensity: 0.3 }),
  };
  return mats;
}

/**
 * Builds the articulated hostile model. Front faces local +Z (lookAt style).
 */
export function buildEnemyModel(type) {
  const def = ENEMY_TYPES[type];
  const heavy = type === 'titan', light = type === 'stalker';
  const M = makeMaterials(def.palette, type);
  const hit = [];
  const zone = (mesh, z) => { mesh.userData.zone = z; hit.push(mesh); return mesh; };

  const root = new THREE.Group();
  root.name = `enemy_${type}`;
  root.scale.setScalar(def.scale);
  const body = new THREE.Group();
  root.add(body);

  // Pivots returned through rig
  const rig = { root, body, hipL: null, hipR: null, kneeL: null, kneeR: null, shoulderL: null, shoulderR: null, elbowL: null, elbowR: null, torso: null, head: null, gun: null, gunMuzzle: null, gunBaseZ: 0, bladeL: null, bladeR: null };

  /* ---------------- legs ---------------- */
  const mkLeg = (side) => {
    const sx = side; // -1 left, +1 right
    const hip = new THREE.Group();
    hip.position.set(sx * 0.135, 0.93, 0);
    body.add(hip);
    zone(rb(hip, M.primary, 0.158, 0.4, 0.18, 0.055, 0, -0.2, 0), 'limb');
    // thigh plate
    zone(rb(hip, M.accent, 0.135, 0.23, 0.06, 0.03, sx * 0.006, -0.19, 0.098), 'limb');
    if (heavy) {
      zone(rb(hip, M.secondary, 0.205, 0.3, 0.21, 0.05, sx * 0.02, -0.17, -0.01), 'limb');
    }
    sp(hip, M.dark, 0.078, 0, -0.42, 0.005, 10);
    const knee = new THREE.Group();
    knee.position.set(0, -0.42, 0.005);
    hip.add(knee);
    zone(rb(knee, M.accent, 0.15, 0.145, 0.09, 0.04, 0, 0.0, 0.06), 'limb');
    zone(rb(knee, M.primary, 0.132, 0.4, 0.148, 0.045, 0, -0.2, 0), 'limb');
    zone(rb(knee, M.secondary, 0.105, 0.27, 0.05, 0.022, 0, -0.205, 0.088), 'limb');
    if (heavy) zone(rb(knee, M.secondary, 0.175, 0.28, 0.18, 0.045, 0, -0.19, -0.005), 'limb');
    // boot
    zone(rb(knee, M.dark, 0.16, 0.115, 0.3, 0.04, 0, -0.44, 0.058), 'limb');
    zone(rb(knee, M.primary, 0.155, 0.05, 0.15, 0.02, 0, -0.445, 0.16), 'limb');
    if (side < 0) { rig.hipL = hip; rig.kneeL = knee; } else { rig.hipR = hip; rig.kneeR = knee; }
  };
  mkLeg(-1); mkLeg(1);

  /* ---------------- pelvis ---------------- */
  zone(rb(body, M.secondary, 0.34, 0.18, 0.24, 0.06, 0, 0.99, 0), 'torso');
  zone(rb(body, M.primary, 0.15, 0.17, 0.065, 0.03, 0, 0.96, 0.12), 'limb');
  // belt pouches
  for (const sx of [-1, 1]) {
    zone(rb(body, M.dark, 0.1, 0.11, 0.085, 0.025, sx * 0.17, 0.95, 0.07, 0, sx * 0.35, 0), 'limb');
  }
  if (heavy) {
    for (const sx of [-1, 1]) {
      zone(rb(body, M.accent, 0.13, 0.34, 0.07, 0.03, sx * 0.23, 0.85, 0.015, 0, 0, sx * 0.16), 'limb');
    }
    zone(rb(body, M.accent, 0.21, 0.2, 0.075, 0.03, 0, 0.91, 0.135), 'limb');
  }

  /* ---------------- torso ---------------- */
  const torso = new THREE.Group();
  torso.position.set(0, 1.07, 0);
  body.add(torso);
  rig.torso = torso;
  zone(rb(torso, M.dark, 0.3, 0.2, 0.22, 0.06, 0, 0.06, -0.01), 'torso');
  zone(rb(torso, M.primary, 0.46, 0.43, 0.29, 0.085, 0, 0.31, 0), 'torso');
  zone(rb(torso, M.accent, 0.34, 0.255, 0.08, 0.035, 0, 0.335, 0.15), 'torso');
  zone(rb(torso, M.secondary, 0.26, 0.085, 0.24, 0.035, 0, 0.52, 0.01), 'torso');
  // abdominal plates
  for (let i = 0; i < (heavy ? 3 : 2); i++) {
    zone(rb(torso, M.secondary, 0.25, 0.055, 0.06, 0.02, 0, 0.12 + i * 0.07, 0.115), 'torso');
  }
  // chest lights
  if (heavy) {
    add(torso, cylGeo(0.085, 0.085, 0.04, 16), M.dark, 0, 0.37, 0.195, Math.PI / 2, 0, 0);
    add(torso, torusGeo(0.062, 0.014, 8, 20), M.accent, 0, 0.37, 0.222, 0, 0, 0, { shadow: false });
    const core = add(torso, cylGeo(0.052, 0.052, 0.03, 16), M.core, 0, 0.37, 0.22, Math.PI / 2, 0, 0, { shadow: false });
    rig.coreMesh = core;
    // side vents
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 3; i++) bx(torso, M.core, 0.012, 0.022, 0.075, sx * 0.225, 0.32 + i * 0.036, 0.07, 0, 0, 0, { shadow: false });
    }
  } else {
    bx(torso, M.visor, 0.065, 0.022, 0.018, 0.105, 0.4, 0.193, 0, 0, 0, { shadow: false });
    bx(torso, M.secondary, 0.085, 0.035, 0.02, 0.105, 0.4, 0.185, 0, 0, 0, { shadow: false });
    bx(torso, M.visor, 0.028, 0.022, 0.018, -0.1, 0.4, 0.193, 0, 0, 0, { shadow: false });
  }
  // backpack
  if (heavy) {
    zone(rb(torso, M.secondary, 0.46, 0.42, 0.25, 0.07, 0, 0.33, -0.23), 'torso');
    zone(rb(torso, M.accent, 0.32, 0.09, 0.1, 0.03, 0, 0.5, -0.3), 'torso');
    for (const sx of [-1, 1]) {
      cl(torso, M.dark, 0.055, 0.065, 0.28, 0.15, 0.59, -0.27, 0.25, 0, 0, 10);
      cl(torso, M.dark, 0.07, 0.07, 0.04, sx * 0.15, 0.71, -0.305, 0.25, 0, 0, 10);
      bx(torso, M.core, 0.018, 0.11, 0.08, sx * 0.24, 0.31, -0.22, 0, 0, 0, { shadow: false });
    }
  } else if (!light) {
    zone(rb(torso, M.secondary, 0.32, 0.34, 0.16, 0.055, 0, 0.31, -0.195), 'torso');
    zone(rb(torso, M.dark, 0.2, 0.1, 0.07, 0.03, 0, 0.44, -0.29), 'torso');
    cl(torso, M.dark, 0.009, 0.009, 0.3, 0.15, 0.66, -0.2, 0, 0, 0.1, 6);
    bx(torso, M.accent, 0.05, 0.04, 0.05, 0.167, 0.8, -0.2, 0, 0, 0, { shadow: false });
  } else {
    // light harness and power pack
    zone(rb(torso, M.secondary, 0.26, 0.24, 0.13, 0.045, 0, 0.32, -0.175), 'torso');
    bx(torso, M.core, 0.03, 0.13, 0.02, 0, 0.33, -0.245, 0, 0, 0, { shadow: false });
    for (const sx of [-1, 1]) {
      bx(torso, M.dark, 0.04, 0.34, 0.03, sx * 0.14, 0.32, 0.155, 0, 0, sx * -0.1);
    }
  }

  /* ---------------- head ---------------- */
  const head = new THREE.Group();
  head.position.set(0, 0.58, 0.01);
  torso.add(head);
  rig.head = head;
  zone(cl(head, M.dark, 0.07, 0.08, 0.11, 0, 0.02, 0, 0, 0, 0, 10), 'head');
  // helmet shell
  zone(rb(head, M.primary, heavy ? 0.28 : 0.245, heavy ? 0.27 : 0.25, heavy ? 0.29 : 0.26, 0.075, 0, 0.15, -0.005), 'head');
  // top crest
  zone(rb(head, heavy ? M.accent : M.secondary, heavy ? 0.11 : 0.085, 0.055, heavy ? 0.28 : 0.25, 0.025, 0, heavy ? 0.29 : 0.283, -0.01), 'head');
  if (heavy) {
    zone(rb(head, M.accent, 0.34, 0.08, 0.11, 0.03, 0, 0.19, 0.125), 'head');
    for (const sx of [-1, 1]) {
      zone(rb(head, M.secondary, 0.09, 0.2, 0.2, 0.035, sx * 0.16, 0.12, 0), 'head');
    }
  }
  // ear modules
  for (const sx of [-1, 1]) {
    zone(cl(head, M.dark, 0.052, 0.052, 0.07, sx * (heavy ? 0.155 : 0.135), 0.13, 0.0, 0, 0, Math.PI / 2, 12), 'head');
    cl(head, heavy ? M.accent : M.secondary, 0.035, 0.035, 0.076, sx * (heavy ? 0.158 : 0.138), 0.13, 0.0, 0, 0, Math.PI / 2, 12);
    if (sx > 0 && !heavy) cl(head, M.dark, 0.008, 0.008, 0.22, 0.15, 0.28, -0.04, 0, 0, 0.08, 6);
  }
  // jaw / respirator
  zone(rb(head, M.secondary, 0.2, 0.115, 0.13, 0.04, 0, 0.055, 0.075), 'head');
  zone(rb(head, M.dark, heavy ? 0.13 : 0.1, 0.075, 0.055, 0.02, 0, 0.06, 0.15), 'head');
  for (const sx of [-1, 1]) {
    zone(cl(head, M.dark, 0.035, 0.042, 0.06, sx * 0.078, 0.06, 0.155, Math.PI / 2, 0, 0, 10), 'head');
  }
  // visor band
  zone(rb(head, M.dark, 0.225, 0.092, 0.06, 0.025, 0, 0.142, 0.122), 'head');
  zone(rb(head, M.visor, 0.19, 0.046, 0.032, 0.012, 0, 0.146, 0.143, 0, 0, 0, { shadow: false }), 'head');
  for (const sx of [-1, 1]) {
    zone(rb(head, M.visor, 0.022, 0.038, 0.075, 0.01, sx * 0.11, 0.143, 0.1, 0, sx * 0.62, 0, { shadow: false }), 'head');
  }

  /* ---------------- arms ---------------- */
  const mkArm = (side) => {
    const sx = side; // -1 left (+x rotation conventions above), +1 right
    const shoulder = new THREE.Group();
    shoulder.position.set(sx * 0.325, 0.4, 0);
    torso.add(shoulder);
    // pauldron
    rb(shoulder, heavy ? M.accent : M.primary, heavy ? 0.3 : 0.195, heavy ? 0.22 : 0.165, heavy ? 0.34 : 0.23, 0.06, sx * 0.025, 0.025, 0);
    rb(shoulder, heavy ? M.primary : M.accent, heavy ? 0.26 : 0.16, heavy ? 0.075 : 0.055, heavy ? 0.3 : 0.19, 0.03, sx * 0.03, 0.1, 0);
    sp(shoulder, M.dark, heavy ? 0.105 : 0.078, 0, -0.03, 0, 10);
    // upper arm
    rb(shoulder, M.primary, heavy ? 0.17 : 0.115, 0.3, heavy ? 0.18 : 0.13, 0.045, 0, -0.165, 0);
    if (heavy) rb(shoulder, M.secondary, 0.19, 0.16, 0.2, 0.04, 0, -0.12, 0);
    const elbow = new THREE.Group();
    elbow.position.set(0, -0.32, 0);
    shoulder.add(elbow);
    sp(elbow, M.dark, heavy ? 0.09 : 0.062, 0, 0, 0, 10);
    rb(elbow, M.primary, heavy ? 0.155 : 0.105, 0.28, heavy ? 0.165 : 0.12, 0.04, 0, -0.145, 0);
    rb(elbow, M.accent, heavy ? 0.14 : 0.095, heavy ? 0.19 : 0.155, 0.05, 0.02, 0, -0.13, heavy ? 0.09 : 0.068);
    // hand
    rb(elbow, M.dark, heavy ? 0.16 : 0.1, heavy ? 0.16 : 0.115, heavy ? 0.17 : 0.105, 0.04, 0, heavy ? -0.34 : -0.32, 0.005);
    if (side < 0) { rig.shoulderL = shoulder; rig.elbowL = elbow; } else { rig.shoulderR = shoulder; rig.elbowR = elbow; }
    return { shoulder, elbow };
  };
  mkArm(-1); mkArm(1);

  // Arm poses
  if (def.ranged) {
    rig.shoulderR.rotation.set(-0.92, 0.08, -0.42);
    rig.elbowR.rotation.set(-1.48, 0, 0.15);
    rig.shoulderL.rotation.set(-1.08, -0.15, 0.62);
    rig.elbowL.rotation.set(-1.26, 0, -0.1);
    if (heavy) {
      rig.shoulderR.rotation.set(-0.78, 0.08, -0.36);
      rig.elbowR.rotation.set(-1.35, 0, 0.12);
      rig.shoulderL.rotation.set(-0.95, -0.1, 0.5);
      rig.elbowL.rotation.set(-1.15, 0, -0.08);
    }
  } else {
    rig.shoulderR.rotation.set(-0.18, 0, -0.3);
    rig.elbowR.rotation.set(-0.72, 0, 0);
    rig.shoulderL.rotation.set(-0.18, 0, 0.3);
    rig.elbowL.rotation.set(-0.72, 0, 0);
    // forearm blades
    const bladeMat = M.core;
    for (const [elbow, sx] of [[rig.elbowR, 1], [rig.elbowL, -1]]) {
      const blade = new THREE.Group();
      elbow.add(blade);
      rb(blade, M.secondary, 0.032, 0.52, 0.085, 0.015, 0, -0.52, 0.06, 0.22, 0, 0);
      bx(blade, bladeMat, 0.014, 0.5, 0.026, sx * 0.0, -0.55, 0.11, 0.22, 0, 0, { shadow: false });
      bx(blade, M.dark, 0.05, 0.07, 0.11, 0, -0.29, 0.025);
      if (sx > 0) rig.bladeR = blade; else rig.bladeL = blade;
    }
  }

  // weapon for ranged units — mounted in front of the chest
  if (def.ranged) {
    const gun = makeGun(M, M.visor, heavy);
    gun.group.position.set(heavy ? 0.12 : 0.095, heavy ? 0.17 : 0.12, 0.16);
    gun.group.rotation.x = -0.02;
    torso.add(gun.group);
    rig.gun = gun.group;
    rig.gunMuzzle = gun.muzzle;
    rig.gunBaseZ = gun.group.position.z;
  }

  // Shared geometries are immutable and cached module-wide (never disposed per enemy);
  // materials are owned per enemy because hit flash / visor / core emissive are animated per enemy.
  const flashMats = [M.primary, M.secondary, M.accent, M.dark];

  /* ------------------------------------------------------------------ */
  /* Merge direct-child meshes of every rigid rig part by material +     */
  /* shadow flag. Geometry is cached and shared between enemies, so the  */
  /* merge bakes a clone per part; animation only moves the parent group.*/
  /* ------------------------------------------------------------------ */
  const hitSet = new Set(hit);
  const parts = [body, torso, head, rig.hipL, rig.hipR, rig.kneeL, rig.kneeR, rig.shoulderL, rig.shoulderR, rig.elbowL, rig.elbowR, rig.bladeL, rig.bladeR, rig.gun].filter(Boolean);
  for (const grp of parts) {
    const buckets = new Map();
    for (const ch of grp.children) {
      if (!ch.isMesh) continue;
      const key = ch.material.uuid + '|' + (ch.castShadow ? 1 : 0);
      let b = buckets.get(key);
      if (!b) { b = { mat: ch.material, cast: ch.castShadow, receive: ch.receiveShadow, meshes: [] }; buckets.set(key, b); }
      b.meshes.push(ch);
    }
    for (const b of buckets.values()) {
      if (b.meshes.length < 2) continue;
      // All direct children of a rig part share one hit zone, if any.
      let zoneName = null;
      for (const m of b.meshes) if (m.userData.zone) { zoneName = m.userData.zone; break; }
      const geos = [];
      for (const m of b.meshes) {
        m.updateMatrix();
        const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const name of Object.keys(src.attributes)) {
          if (name !== 'position' && name !== 'normal' && name !== 'uv') src.deleteAttribute(name);
        }
        src.applyMatrix4(m.matrix);
        geos.push(src);
      }
      const merged = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, b.mat);
      mesh.castShadow = b.cast;
      mesh.receiveShadow = b.receive;
      if (zoneName) mesh.userData.zone = zoneName;
      grp.add(mesh);
      if (zoneName) hitSet.add(mesh);
      for (const m of b.meshes) { grp.remove(m); hitSet.delete(m); }
    }
  }
  hit.length = 0;
  for (const m of hitSet) hit.push(m);

  return {
    type, def, root, body, rig, mats: M, flashMats,
    hitMeshes: hit, visorMat: M.visor, coreMat: M.core,
    height: 1.86,
  };
}
