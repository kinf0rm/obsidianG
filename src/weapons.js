import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeCanvas, canvasTexture } from './textures.js';

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function rbox(parent, mat, w, h, d, x, y, z, opt = {}) {
  const r = opt.r ?? Math.min(w, h, d) * 0.18;
  const geo = new RoundedBoxGeometry(w, h, d, opt.seg ?? 2, Math.min(r, Math.min(w, h, d) * 0.48));
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(opt.rx ?? 0, opt.ry ?? 0, opt.rz ?? 0);
  parent.add(m);
  return m;
}
function cyl(parent, mat, rTop, rBot, h, x, y, z, rx = 0, ry = 0, rz = 0, seg = 16) {
  const geo = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  parent.add(m);
  return m;
}
function armSegment(parent, mat, wrist, elbow, rWrist, rElbow, seg = 12) {
  const a = new THREE.Vector3(...wrist), b = new THREE.Vector3(...elbow);
  const dir = b.clone().sub(a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(rElbow, rWrist, len, seg, 1);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  parent.add(m);
  return m;
}
function makeReticleTexture() {
  const s = 128, c = makeCanvas(s, s), ctx = c.getContext('2d');
  ctx.clearRect(0, 0, s, s);
  const cx = s / 2, cy = s / 2;
  // glow
  let g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 26);
  g.addColorStop(0, 'rgba(255,70,40,0.55)'); g.addColorStop(0.35, 'rgba(255,40,20,0.2)'); g.addColorStop(1, 'rgba(255,30,10,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
  // ring
  ctx.strokeStyle = 'rgba(255,80,55,0.95)'; ctx.lineWidth = 3.2;
  ctx.beginPath(); ctx.arc(cx, cy, 36, 0, Math.PI * 2); ctx.stroke();
  // dot
  ctx.fillStyle = '#ffd9cc'; ctx.beginPath(); ctx.arc(cx, cy, 4.6, 0, Math.PI * 2); ctx.fill();
  // ticks
  ctx.strokeStyle = 'rgba(255,95,70,0.85)'; ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const a = i * Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44);
    ctx.lineTo(cx + Math.cos(a) * 55, cy + Math.sin(a) * 55);
    ctx.stroke();
  }
  const t = canvasTexture(c, { srgb: true, repeat: false });
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeMaterials() {
  return {
    steel: new THREE.MeshStandardMaterial({ color: 0x23272c, metalness: 0.92, roughness: 0.34, envMapIntensity: 1.05 }),
    steelDark: new THREE.MeshStandardMaterial({ color: 0x101214, metalness: 0.82, roughness: 0.48, envMapIntensity: 0.9 }),
    wornSteel: new THREE.MeshStandardMaterial({ color: 0x3f4449, metalness: 0.95, roughness: 0.28, envMapIntensity: 1.2 }),
    polymer: new THREE.MeshStandardMaterial({ color: 0x16181a, metalness: 0.08, roughness: 0.8, envMapIntensity: 0.45 }),
    earth: new THREE.MeshStandardMaterial({ color: 0x4d4335, metalness: 0.12, roughness: 0.76, envMapIntensity: 0.5 }),
    earthDark: new THREE.MeshStandardMaterial({ color: 0x332c23, metalness: 0.12, roughness: 0.8, envMapIntensity: 0.45 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x0b0c0d, metalness: 0.05, roughness: 0.95, envMapIntensity: 0.25 }),
    glove: new THREE.MeshStandardMaterial({ color: 0x1d1e1e, metalness: 0.05, roughness: 0.88, envMapIntensity: 0.35 }),
    glovePad: new THREE.MeshStandardMaterial({ color: 0x2d2e2c, metalness: 0.1, roughness: 0.68, envMapIntensity: 0.4 }),
    sleeve: new THREE.MeshStandardMaterial({ color: 0x2c312c, metalness: 0.02, roughness: 0.93, envMapIntensity: 0.25 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xc79a45, metalness: 1.0, roughness: 0.26, envMapIntensity: 1.35 }),
    lens: new THREE.MeshStandardMaterial({ color: 0x9fb6c9, metalness: 0.9, roughness: 0.08, emissive: 0x2a3a48, emissiveIntensity: 0.35, envMapIntensity: 1.5 }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x7fa3c4, metalness: 0.1, roughness: 0.06, transparent: true, opacity: 0.13, depthWrite: false, envMapIntensity: 1.4 }),
    dotGreen: new THREE.MeshStandardMaterial({ color: 0x061006, emissive: 0x4dff8a, emissiveIntensity: 3.5, roughness: 0.4 }),
    hull: new THREE.MeshStandardMaterial({ color: 0x7d1414, metalness: 0.08, roughness: 0.58, envMapIntensity: 0.5 }),
    bead: new THREE.MeshStandardMaterial({ color: 0x2a1c04, emissive: 0xffb233, emissiveIntensity: 3.2, roughness: 0.35 }),
    bladeEdge: new THREE.MeshStandardMaterial({ color: 0xa4adb4, metalness: 1.0, roughness: 0.16, envMapIntensity: 1.5 }),
    accent: new THREE.MeshStandardMaterial({ color: 0xc9521a, metalness: 0.35, roughness: 0.5, emissive: 0x4a1604, emissiveIntensity: 0.8, envMapIntensity: 0.7 }),
  };
}

function buildRifle(M, reticleTex) {
  const g = new THREE.Group();
  g.name = 'rifle';
  /* receiver group */
  // upper / lower receivers
  rbox(g, M.steel, 0.076, 0.086, 0.34, 0, 0.025, -0.075, { r: 0.013 });
  rbox(g, M.steelDark, 0.068, 0.072, 0.235, 0, -0.036, -0.04, { r: 0.012 });
  rbox(g, M.steelDark, 0.062, 0.072, 0.095, 0, -0.068, -0.108, { r: 0.01, rx: -0.12 });
  // ejection port & dust cover on right side
  rbox(g, M.rubber, 0.008, 0.03, 0.075, 0.039, 0.036, -0.082, { r: 0.003 });
  rbox(g, M.wornSteel, 0.012, 0.026, 0.016, 0.041, 0.036, -0.045, { r: 0.004 });
  // charging handle
  rbox(g, M.steelDark, 0.058, 0.014, 0.034, 0, 0.064, 0.062, { r: 0.005 });
  // selector + pins
  cyl(g, M.wornSteel, 0.011, 0.011, 0.012, -0.041, -0.025, 0.02, 0, 0, Math.PI / 2, 10);
  rbox(g, M.wornSteel, 0.012, 0.01, 0.034, -0.047, -0.022, 0.006, { r: 0.004, rx: 0.5 });
  for (const pz of [-0.085, 0.03]) for (const px of [-0.038, 0.038]) {
    cyl(g, M.wornSteel, 0.0065, 0.0065, 0.006, px, -0.036, pz, 0, 0, Math.PI / 2, 8);
  }
  // trigger guard + trigger
  rbox(g, M.steelDark, 0.012, 0.007, 0.078, 0, -0.088, 0.022, { r: 0.003 });
  rbox(g, M.steelDark, 0.012, 0.03, 0.007, 0, -0.074, -0.016, { r: 0.003, rx: 0.25 });
  rbox(g, M.wornSteel, 0.008, 0.032, 0.012, 0, -0.058, -0.002, { r: 0.003, rx: 0.25 });

  /* handguard + rail */
  rbox(g, M.earth, 0.068, 0.076, 0.315, 0, 0.027, -0.392, { r: 0.016, seg: 3 });
  // M-LOK slots both sides
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      rbox(g, M.rubber, 0.005, 0.018, 0.048, sx * 0.0345, 0.026, -0.295 - i * 0.052, { r: 0.002 });
    }
  }
  // bottom sling / hand stop
  rbox(g, M.earthDark, 0.046, 0.012, 0.24, 0, -0.014, -0.4, { r: 0.005 });
  // top rail (base + teeth)
  rbox(g, M.steelDark, 0.038, 0.012, 0.56, 0, 0.073, -0.18, { r: 0.004 });
  for (let i = 0; i < 22; i++) {
    rbox(g, M.steelDark, 0.043, 0.009, 0.018, 0, 0.083, 0.085 - i * 0.0295, { r: 0.003 });
  }

  /* barrel, gas block, muzzle brake */
  cyl(g, M.steel, 0.0105, 0.0105, 0.23, 0, 0.027, -0.635, Math.PI / 2, 0, 0, 14);
  rbox(g, M.steelDark, 0.032, 0.052, 0.038, 0, 0.043, -0.575, { r: 0.007 });
  cyl(g, M.steel, 0.021, 0.021, 0.09, 0, 0.027, -0.768, Math.PI / 2, 0, 0, 16);
  for (const z of [-0.742, -0.765, -0.788]) {
    cyl(g, M.steelDark, 0.0235, 0.0235, 0.007, 0, 0.027, z, Math.PI / 2, 0, 0, 16);
  }
  rbox(g, M.rubber, 0.047, 0.011, 0.022, 0, 0.027, -0.772, { r: 0.004 });
  cyl(g, M.rubber, 0.013, 0.013, 0.01, 0, 0.027, -0.814, Math.PI / 2, 0, 0, 12);

  /* stock */
  cyl(g, M.steel, 0.017, 0.017, 0.21, 0, 0.027, 0.15, Math.PI / 2, 0, 0, 12);
  cyl(g, M.steelDark, 0.024, 0.024, 0.02, 0, 0.027, 0.095, Math.PI / 2, 0, 0, 12);
  rbox(g, M.polymer, 0.052, 0.098, 0.19, 0, -0.006, 0.262, { r: 0.016 });
  rbox(g, M.earth, 0.056, 0.028, 0.17, 0, 0.052, 0.258, { r: 0.012 });
  rbox(g, M.rubber, 0.06, 0.135, 0.036, 0, -0.015, 0.368, { r: 0.012 });
  rbox(g, M.polymer, 0.06, 0.055, 0.07, 0, 0.048, 0.13, { r: 0.01 });
  // QD sling points
  cyl(g, M.wornSteel, 0.009, 0.009, 0.006, 0.032, 0.012, 0.31, 0, 0, Math.PI / 2, 8);

  /* grip */
  rbox(g, M.polymer, 0.042, 0.118, 0.054, 0, -0.12, 0.052, { r: 0.014, rx: -0.34 });
  rbox(g, M.rubber, 0.036, 0.012, 0.058, 0, -0.178, 0.073, { r: 0.005, rx: -0.34 });
  for (let i = 0; i < 4; i++) rbox(g, M.rubber, 0.044, 0.007, 0.012, 0, -0.092 - i * 0.018, 0.018 + i * 0.006, { r: 0.002, rx: -0.34 });

  /* magazine (animated on reload) */
  const mag = new THREE.Group();
  mag.position.set(0, -0.086, -0.108);
  g.add(mag);
  rbox(mag, M.steelDark, 0.036, 0.11, 0.072, 0, -0.055, 0, { r: 0.008, rx: 0.1 });
  rbox(mag, M.steelDark, 0.035, 0.085, 0.07, 0.006, -0.138, 0.017, { r: 0.008, rx: 0.28 });
  rbox(mag, M.polymer, 0.044, 0.014, 0.08, 0.012, -0.18, 0.031, { r: 0.005, rx: 0.28 });
  for (let i = 0; i < 4; i++) rbox(mag, M.steel, 0.04, 0.007, 0.076, 0.001, -0.02 - i * 0.032, 0.001 + i * 0.004, { r: 0.002, rx: 0.1 });

  /* vertical foregrip + weapon light */
  rbox(g, M.polymer, 0.038, 0.098, 0.048, 0, -0.058, -0.39, { r: 0.014, rx: 0.16 });
  rbox(g, M.rubber, 0.042, 0.016, 0.052, 0, -0.01, -0.39, { r: 0.005 });
  cyl(g, M.steelDark, 0.018, 0.018, 0.1, 0.055, 0.04, -0.5, Math.PI / 2, 0, 0, 14);
  cyl(g, M.wornSteel, 0.023, 0.023, 0.028, 0.055, 0.04, -0.558, Math.PI / 2, 0, 0, 14);
  cyl(g, M.lens, 0.018, 0.018, 0.006, 0.055, 0.04, -0.574, Math.PI / 2, 0, 0, 14);
  rbox(g, M.steelDark, 0.02, 0.03, 0.05, 0.041, 0.045, -0.52, { r: 0.006 });

  /* holographic sight — sight axis is local y = 0.137 */
  const SY = 0.137, SZ = -0.07;
  rbox(g, M.steelDark, 0.058, 0.022, 0.09, 0, 0.097, SZ, { r: 0.006 });
  cyl(g, M.wornSteel, 0.009, 0.009, 0.062, -0.036, 0.097, SZ, 0, 0, Math.PI / 2, 8);
  // hooded housing
  rbox(g, M.steel, 0.066, 0.014, 0.048, 0, SY - 0.03, SZ, { r: 0.005 });
  rbox(g, M.steel, 0.066, 0.014, 0.048, 0, SY + 0.03, SZ, { r: 0.005 });
  rbox(g, M.steel, 0.013, 0.064, 0.048, -0.029, SY, SZ, { r: 0.005 });
  rbox(g, M.steel, 0.013, 0.064, 0.048, 0.029, SY, SZ, { r: 0.005 });
  rbox(g, M.steelDark, 0.018, 0.038, 0.058, 0.04, SY, SZ, { r: 0.006 });
  rbox(g, M.rubber, 0.012, 0.014, 0.014, 0.052, SY + 0.008, SZ + 0.01, { r: 0.004 });
  // glass + reticle
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.046, 0.048), M.glass);
  glass.position.set(0, SY, SZ + 0.004);
  g.add(glass);
  const retMat = new THREE.MeshBasicMaterial({
    map: reticleTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    toneMapped: false, color: new THREE.Color(2.1, 1.25, 1.05),
  });
  const reticle = new THREE.Mesh(new THREE.PlaneGeometry(0.034, 0.034), retMat);
  reticle.position.set(0, SY, SZ + 0.009);
  reticle.renderOrder = 5;
  g.add(reticle);

  /* back-up iron sights folded on rail */
  rbox(g, M.steelDark, 0.03, 0.016, 0.04, 0, 0.098, 0.03, { r: 0.005 });

  /* right hand + forearm */
  rbox(g, M.glove, 0.078, 0.1, 0.074, 0.024, -0.128, 0.068, { r: 0.026, rx: -0.34, rz: -0.1 });
  rbox(g, M.glovePad, 0.062, 0.042, 0.052, 0.052, -0.102, 0.036, { r: 0.016, rx: -0.3, rz: -0.25 });
  for (let i = 0; i < 3; i++) {
    rbox(g, M.glove, 0.023, 0.064, 0.024, -0.006 - i * 0.002, -0.13 - i * 0.002, 0.012 + i * 0.023, { r: 0.009, rx: -0.62, rz: 0.12 });
  }
  rbox(g, M.glove, 0.028, 0.065, 0.03, -0.031, -0.085, 0.06, { r: 0.012, rx: -0.7, rz: 0.35 });
  rbox(g, M.glovePad, 0.084, 0.05, 0.09, 0.038, -0.168, 0.106, { r: 0.018, rx: -0.55, rz: -0.15 });
  armSegment(g, M.sleeve, [0.042, -0.175, 0.115], [0.25, -0.36, 0.45], 0.045, 0.062);
  rbox(g, M.glovePad, 0.086, 0.14, 0.046, 0.07, -0.2, 0.16, { r: 0.02, rx: -0.95, rz: -0.42 });

  /* left hand supporting the handguard + forearm */
  rbox(g, M.glove, 0.086, 0.038, 0.12, -0.004, -0.044, -0.38, { r: 0.016, rx: 0.06 });
  for (let i = 0; i < 3; i++) {
    rbox(g, M.glove, 0.026, 0.076, 0.026, 0.042, -0.018, -0.422 + i * 0.031, { r: 0.011, rz: -0.28, rx: 0.04 });
  }
  rbox(g, M.glove, 0.027, 0.068, 0.03, -0.046, -0.006, -0.35, { r: 0.012, rz: 0.5, rx: -0.25 });
  rbox(g, M.glovePad, 0.07, 0.03, 0.075, -0.006, -0.066, -0.39, { r: 0.012, rx: 0.1 });
  rbox(g, M.glovePad, 0.086, 0.062, 0.085, -0.018, -0.088, -0.312, { r: 0.022, rx: 0.25, rz: 0.15 });
  armSegment(g, M.sleeve, [-0.022, -0.094, -0.29], [-0.3, -0.3, 0.12], 0.043, 0.058);

  return {
    group: g, mag, reticle,
    muzzle: new THREE.Vector3(0, 0.027, -0.83),
    eject: new THREE.Vector3(0.05, 0.045, -0.075),
    sightY: SY, sightZ: SZ,
    hipPos: new THREE.Vector3(0.185, -0.19, -0.43),
    hipRot: new THREE.Euler(0.005, -0.045, -0.035),
    adsPos: new THREE.Vector3(0, -SY, -0.285),
    adsRot: new THREE.Euler(0, 0, 0),
  };
}

function buildPistol(M, reticleTex) {
  void reticleTex;
  const g = new THREE.Group();
  g.name = 'pistol';
  const slide = new THREE.Group();
  g.add(slide);

  // slide
  rbox(slide, M.steel, 0.039, 0.047, 0.208, 0, 0.03, -0.055, { r: 0.01, seg: 3 });
  rbox(slide, M.steelDark, 0.041, 0.012, 0.06, 0, 0.045, 0.02, { r: 0.004 });
  // serrations
  for (const sx of [-1, 1]) for (let i = 0; i < 5; i++) {
    rbox(slide, M.rubber, 0.004, 0.032, 0.008, sx * 0.0205, 0.031, 0.006 + i * 0.011, { r: 0.0018, rz: sx * 0.12 });
  }
  // ejection port
  rbox(slide, M.rubber, 0.006, 0.018, 0.046, 0.0205, 0.038, -0.062, { r: 0.003 });
  // sights
  rbox(slide, M.steelDark, 0.007, 0.013, 0.016, 0, 0.058, -0.148, { r: 0.002 });
  const frontDot = new THREE.Mesh(new THREE.SphereGeometry(0.0036, 8, 6), M.dotGreen);
  frontDot.position.set(0, 0.062, -0.141); slide.add(frontDot);
  for (const sx of [-1, 1]) {
    rbox(slide, M.steelDark, 0.014, 0.014, 0.018, sx * 0.014, 0.058, 0.037, { r: 0.003 });
    const d = new THREE.Mesh(new THREE.SphereGeometry(0.0034, 8, 6), M.dotGreen);
    d.position.set(sx * 0.011, 0.062, 0.028); slide.add(d);
  }
  // barrel + guide rod
  cyl(slide, M.steelDark, 0.0115, 0.0115, 0.024, 0, 0.031, -0.168, Math.PI / 2, 0, 0, 14);
  cyl(slide, M.rubber, 0.008, 0.008, 0.006, 0, 0.031, -0.181, Math.PI / 2, 0, 0, 12);
  cyl(slide, M.wornSteel, 0.006, 0.006, 0.03, 0, 0.012, -0.165, Math.PI / 2, 0, 0, 10);

  // frame
  rbox(g, M.polymer, 0.036, 0.034, 0.19, 0, -0.004, -0.045, { r: 0.008 });
  rbox(g, M.polymer, 0.036, 0.026, 0.075, 0, 0.012, 0.02, { r: 0.006 });
  // accessory rail + light
  rbox(g, M.steelDark, 0.03, 0.018, 0.08, 0, -0.023, -0.113, { r: 0.005 });
  for (let i = 0; i < 4; i++) rbox(g, M.rubber, 0.032, 0.005, 0.006, 0, -0.032, -0.085 - i * 0.018, { r: 0.002 });
  cyl(g, M.steelDark, 0.017, 0.017, 0.065, 0, -0.05, -0.11, Math.PI / 2, 0, 0, 14);
  cyl(g, M.lens, 0.014, 0.014, 0.006, 0, -0.05, -0.145, Math.PI / 2, 0, 0, 14);
  // trigger guard
  rbox(g, M.polymer, 0.012, 0.008, 0.078, 0, -0.084, -0.012, { r: 0.003 });
  rbox(g, M.polymer, 0.012, 0.042, 0.008, 0, -0.063, -0.048, { r: 0.003, rx: 0.2 });
  rbox(g, M.wornSteel, 0.007, 0.03, 0.011, 0, -0.058, -0.018, { r: 0.003, rx: 0.24 });
  // takedown lever / slide stop
  rbox(g, M.wornSteel, 0.008, 0.008, 0.04, -0.022, 0.008, -0.02, { r: 0.003 });
  rbox(g, M.wornSteel, 0.006, 0.012, 0.03, -0.021, 0.012, 0.015, { r: 0.003, rx: 0.2 });

  // grip
  rbox(g, M.polymer, 0.04, 0.132, 0.058, 0, -0.086, 0.022, { r: 0.013, rx: -0.27, seg: 3 });
  rbox(g, M.rubber, 0.044, 0.014, 0.066, 0, -0.15, 0.002, { r: 0.005 });
  for (const sx of [-1, 1]) {
    rbox(g, M.earthDark, 0.006, 0.086, 0.042, sx * 0.0205, -0.088, 0.032, { r: 0.003, rx: -0.27 });
    for (let i = 0; i < 5; i++) rbox(g, M.rubber, 0.005, 0.005, 0.038, sx * 0.023, -0.058 - i * 0.014, 0.033 - i * 0.0038, { r: 0.0015, rx: -0.27 });
  }

  // right hand wrapped around the grip
  rbox(g, M.glove, 0.074, 0.104, 0.072, 0.031, -0.118, 0.066, { r: 0.026, rx: -0.32, rz: -0.12 });
  rbox(g, M.glovePad, 0.054, 0.046, 0.064, 0.058, -0.105, 0.026, { r: 0.016, rz: -0.3, rx: -0.3 });
  for (let i = 0; i < 3; i++) {
    rbox(g, M.glove, 0.022, 0.06, 0.025, -0.002 - i * 0.002, -0.115 - i * 0.015, -0.006 + i * 0.004, { r: 0.009, rx: -0.45, rz: 0.22 });
  }
  rbox(g, M.glove, 0.027, 0.07, 0.03, -0.022, -0.075, 0.065, { r: 0.012, rx: -0.55, rz: 0.46 });
  rbox(g, M.glovePad, 0.082, 0.05, 0.085, 0.044, -0.164, 0.11, { r: 0.018, rx: -0.55, rz: -0.2 });
  armSegment(g, M.sleeve, [0.046, -0.17, 0.12], [0.25, -0.35, 0.44], 0.045, 0.06);
  rbox(g, M.glovePad, 0.084, 0.14, 0.046, 0.07, -0.2, 0.16, { r: 0.02, rx: -0.95, rz: -0.42 });

  // left support hand cupping the right
  rbox(g, M.glove, 0.06, 0.088, 0.07, -0.038, -0.128, 0.055, { r: 0.024, rx: -0.36, rz: 0.2 });
  rbox(g, M.glovePad, 0.05, 0.05, 0.062, -0.058, -0.145, 0.03, { r: 0.016, rz: 0.3, rx: -0.3 });
  for (let i = 0; i < 3; i++) {
    rbox(g, M.glove, 0.05, 0.024, 0.022, 0.0, -0.115 - i * 0.028, -0.004, { r: 0.009, rz: 0.22, rx: -0.15 });
  }
  rbox(g, M.glove, 0.026, 0.056, 0.07, -0.02, -0.075, 0.004, { r: 0.012, rx: -0.2, rz: -0.15 });
  rbox(g, M.glovePad, 0.092, 0.075, 0.088, -0.04, -0.17, 0.095, { r: 0.024, rx: 0.2, rz: 0.2 });
  armSegment(g, M.sleeve, [-0.05, -0.185, 0.11], [-0.29, -0.34, 0.40], 0.044, 0.06);

  const mag = new THREE.Group();
  mag.position.set(0, -0.152, 0.001);
  g.add(mag);
  rbox(mag, M.steelDark, 0.033, 0.1, 0.045, 0, -0.032, 0.0, { r: 0.007, rx: -0.27 });
  rbox(mag, M.polymer, 0.04, 0.013, 0.056, 0, -0.084, -0.012, { r: 0.004 });

  return {
    group: g, slide, mag, reticle: null,
    muzzle: new THREE.Vector3(0, 0.031, -0.195),
    eject: new THREE.Vector3(0.035, 0.052, -0.055),
    hipPos: new THREE.Vector3(0.165, -0.17, -0.39),
    hipRot: new THREE.Euler(0.01, -0.05, -0.03),
    adsPos: new THREE.Vector3(0, -0.064, -0.32),
    adsRot: new THREE.Euler(0, 0, 0),
  };
}

function buildShotgun(M) {
  const g = new THREE.Group();
  g.name = 'shotgun';

  /* receiver: dark steel body, ejection port on the right, loading port below */
  rbox(g, M.steel, 0.062, 0.104, 0.27, 0, 0.012, -0.065, { r: 0.016 });
  rbox(g, M.steelDark, 0.044, 0.03, 0.16, 0, -0.044, -0.02, { r: 0.01 });
  rbox(g, M.steelDark, 0.05, 0.02, 0.036, 0, 0.058, 0.076, { r: 0.006 });
  // ejection port + bolt on the right side
  rbox(g, M.rubber, 0.008, 0.034, 0.085, 0.03, 0.03, -0.1, { r: 0.003 });
  rbox(g, M.wornSteel, 0.012, 0.024, 0.055, 0.032, 0.03, -0.105, { r: 0.004 });
  // loading port + shell lifter underneath
  rbox(g, M.rubber, 0.03, 0.006, 0.07, 0, -0.058, -0.045, { r: 0.002 });
  rbox(g, M.wornSteel, 0.024, 0.006, 0.045, 0, -0.063, -0.04, { r: 0.002, rx: 0.28 });
  // receiver pins
  for (const pz of [-0.155, 0.018]) for (const px of [-0.031, 0.031]) {
    cyl(g, M.wornSteel, 0.006, 0.006, 0.006, px, -0.018, pz, 0, 0, Math.PI / 2, 8);
  }
  // cross-bolt safety + trigger guard + trigger
  cyl(g, M.wornSteel, 0.007, 0.007, 0.064, 0, -0.07, 0.04, 0, 0, Math.PI / 2, 10);
  cyl(g, M.hull, 0.0085, 0.0085, 0.008, -0.034, -0.07, 0.04, 0, 0, Math.PI / 2, 10);
  rbox(g, M.steelDark, 0.014, 0.006, 0.08, 0, -0.112, 0.012, { r: 0.0025 });
  rbox(g, M.steelDark, 0.014, 0.035, 0.006, 0, -0.098, -0.026, { r: 0.0025, rx: 0.2 });
  rbox(g, M.steelDark, 0.014, 0.026, 0.006, 0, -0.098, 0.05, { r: 0.0025, rx: -0.2 });
  rbox(g, M.wornSteel, 0.008, 0.034, 0.012, 0, -0.082, -0.004, { r: 0.003, rx: 0.28 });

  /* top rail + ghost-ring rear sight; sight axis is local y = SY, z = SZ */
  const SY = 0.112, SZ = 0.05;
  rbox(g, M.steelDark, 0.034, 0.014, 0.265, 0, 0.072, -0.065, { r: 0.004 });
  for (let i = 0; i < 10; i++) {
    rbox(g, M.steelDark, 0.038, 0.008, 0.016, 0, 0.083, 0.048 - i * 0.026, { r: 0.003 });
  }
  rbox(g, M.steelDark, 0.026, 0.028, 0.026, 0, 0.096, SZ, { r: 0.005 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0038, 8, 20), M.steelDark);
  ring.position.set(0, SY, SZ);
  g.add(ring);
  for (const sx of [-1, 1]) rbox(g, M.steelDark, 0.006, 0.036, 0.02, sx * 0.021, SY + 0.002, SZ, { r: 0.002 });

  /* worn steel barrel, tube magazine, barrel clamp, muzzle */
  cyl(g, M.wornSteel, 0.0155, 0.0155, 0.66, 0, 0.03, -0.53, Math.PI / 2, 0, 0, 18);
  rbox(g, M.steel, 0.03, 0.036, 0.05, 0, 0.031, -0.213, { r: 0.009 });
  cyl(g, M.steelDark, 0.019, 0.019, 0.03, 0, 0.03, -0.845, Math.PI / 2, 0, 0, 18);
  cyl(g, M.rubber, 0.012, 0.012, 0.008, 0, 0.03, -0.861, Math.PI / 2, 0, 0, 14);
  cyl(g, M.steelDark, 0.014, 0.014, 0.5, 0, -0.005, -0.45, Math.PI / 2, 0, 0, 14);
  cyl(g, M.wornSteel, 0.017, 0.017, 0.022, 0, -0.005, -0.703, Math.PI / 2, 0, 0, 14);
  cyl(g, M.wornSteel, 0.005, 0.005, 0.022, 0, -0.029, -0.7, 0, 0, 0, 8);
  rbox(g, M.steelDark, 0.044, 0.072, 0.022, 0, 0.013, -0.668, { r: 0.008 });
  cyl(g, M.wornSteel, 0.005, 0.005, 0.05, 0, 0.013, -0.668, 0, 0, Math.PI / 2, 8);

  /* front sight ramp with a bright bead on the sight line */
  rbox(g, M.steelDark, 0.026, 0.016, 0.06, 0, 0.052, -0.8, { r: 0.005 });
  rbox(g, M.steelDark, 0.008, 0.058, 0.012, 0, 0.082, -0.8, { r: 0.003 });
  for (const sx of [-1, 1]) rbox(g, M.steelDark, 0.004, 0.05, 0.014, sx * 0.012, 0.09, -0.8, { r: 0.0015 });
  const bead = new THREE.Mesh(new THREE.SphereGeometry(0.0058, 10, 8), M.bead);
  bead.position.set(0, SY, -0.8);
  g.add(bead);

  /* matte polymer stock + recoil pad + grip */
  rbox(g, M.polymer, 0.052, 0.082, 0.235, 0, 0.0, 0.185, { r: 0.018, rx: 0.07 });
  rbox(g, M.polymer, 0.05, 0.036, 0.2, 0, 0.046, 0.185, { r: 0.014, rx: 0.07 });
  rbox(g, M.rubber, 0.056, 0.13, 0.036, 0, -0.004, 0.318, { r: 0.012, rx: 0.07 });
  cyl(g, M.wornSteel, 0.008, 0.008, 0.006, 0.03, 0.012, 0.255, 0, 0, Math.PI / 2, 8);
  rbox(g, M.polymer, 0.042, 0.115, 0.056, 0, -0.102, 0.09, { r: 0.014, rx: -0.32 });
  rbox(g, M.rubber, 0.036, 0.012, 0.058, 0, -0.16, 0.111, { r: 0.005, rx: -0.32 });
  for (let i = 0; i < 4; i++) rbox(g, M.rubber, 0.044, 0.007, 0.012, 0, -0.074 - i * 0.018, 0.056 + i * 0.006, { r: 0.002, rx: -0.32 });

  /* side saddle shell carrier on the left of the receiver: five red 12-gauge shells */
  rbox(g, M.earthDark, 0.012, 0.07, 0.145, -0.037, 0.012, -0.075, { r: 0.005 });
  for (let i = 0; i < 5; i++) {
    const z = -0.125 + i * 0.025;
    cyl(g, M.hull, 0.0082, 0.0082, 0.044, -0.052, -0.006, z, 0, 0, 0, 10);
    cyl(g, M.brass, 0.0086, 0.0086, 0.018, -0.052, 0.025, z, 0, 0, 0, 10);
  }
  rbox(g, M.steelDark, 0.014, 0.008, 0.14, -0.055, 0.014, -0.075, { r: 0.0025 });
  rbox(g, M.steelDark, 0.014, 0.008, 0.14, -0.055, -0.014, -0.075, { r: 0.0025 });

  /* right hand on the grip + forearm */
  rbox(g, M.glove, 0.078, 0.1, 0.074, 0.024, -0.118, 0.106, { r: 0.026, rx: -0.32, rz: -0.1 });
  rbox(g, M.glovePad, 0.062, 0.042, 0.052, 0.052, -0.092, 0.074, { r: 0.016, rx: -0.3, rz: -0.25 });
  for (let i = 0; i < 3; i++) {
    rbox(g, M.glove, 0.023, 0.064, 0.024, -0.006 - i * 0.002, -0.12 - i * 0.002, 0.05 + i * 0.023, { r: 0.009, rx: -0.62, rz: 0.12 });
  }
  rbox(g, M.glove, 0.028, 0.065, 0.03, -0.031, -0.075, 0.098, { r: 0.012, rx: -0.7, rz: 0.35 });
  rbox(g, M.glovePad, 0.084, 0.05, 0.09, 0.038, -0.158, 0.144, { r: 0.018, rx: -0.55, rz: -0.15 });
  armSegment(g, M.sleeve, [0.042, -0.165, 0.153], [0.25, -0.34, 0.48], 0.045, 0.062);
  rbox(g, M.glovePad, 0.086, 0.14, 0.046, 0.07, -0.19, 0.198, { r: 0.02, rx: -0.95, rz: -0.42 });

  /* ribbed pump fore-end + left support hand; the whole group slides on its local Z */
  const pump = new THREE.Group();
  pump.name = 'pump';
  pump.position.set(0, 0, -0.42);
  pump.userData.restZ = -0.42;
  g.add(pump);
  rbox(pump, M.polymer, 0.054, 0.056, 0.185, 0, -0.01, 0, { r: 0.018, seg: 3 });
  rbox(pump, M.earthDark, 0.046, 0.012, 0.15, 0, -0.04, 0, { r: 0.005 });
  for (let i = 0; i < 6; i++) {
    rbox(pump, M.rubber, 0.06, 0.06, 0.012, 0, -0.011, -0.07 + i * 0.028, { r: 0.004 });
  }
  // action bars running back toward the receiver
  for (const sx of [-1, 1]) rbox(pump, M.wornSteel, 0.007, 0.012, 0.2, sx * 0.03, 0.02, 0.105, { r: 0.003 });
  rbox(pump, M.steelDark, 0.066, 0.014, 0.026, 0, 0.016, 0.082, { r: 0.005 });
  // left hand gripping the fore-end + sleeve
  rbox(pump, M.glove, 0.088, 0.04, 0.12, -0.004, -0.06, 0.0, { r: 0.016, rx: 0.06 });
  for (let i = 0; i < 3; i++) {
    rbox(pump, M.glove, 0.026, 0.078, 0.026, 0.04, -0.032, -0.042 + i * 0.031, { r: 0.011, rz: -0.28, rx: 0.04 });
  }
  rbox(pump, M.glove, 0.027, 0.07, 0.03, -0.044, -0.024, 0.032, { r: 0.012, rz: 0.5, rx: -0.25 });
  rbox(pump, M.glovePad, 0.07, 0.03, 0.075, -0.006, -0.084, -0.008, { r: 0.012, rx: 0.1 });
  rbox(pump, M.glovePad, 0.088, 0.062, 0.088, -0.018, -0.106, 0.07, { r: 0.022, rx: 0.25, rz: 0.15 });
  armSegment(pump, M.sleeve, [-0.022, -0.112, 0.092], [-0.3, -0.3, 0.5], 0.043, 0.058);

  return {
    group: g, pump,
    muzzle: new THREE.Vector3(0, 0.03, -0.86),
    eject: new THREE.Vector3(0.045, 0.045, -0.07),
    sightY: SY, sightZ: SZ,
    hipPos: new THREE.Vector3(0.2, -0.2, -0.44),
    hipRot: new THREE.Euler(0.005, -0.04, -0.03),
    adsPos: new THREE.Vector3(0, -SY, -0.285),
    adsRot: new THREE.Euler(0, 0, 0),
  };
}

function buildKnife(M) {
  const g = new THREE.Group();
  g.name = 'knife';

  /* handle: dark core, rubber wraps, pommel, accent ring, guard */
  rbox(g, M.polymer, 0.027, 0.036, 0.11, 0, 0.004, 0.002, { r: 0.01, seg: 3 });
  for (let i = 0; i < 5; i++) {
    rbox(g, M.rubber, 0.032, 0.04, 0.012, 0, 0.004, -0.042 + i * 0.021, { r: 0.004 });
  }
  rbox(g, M.steelDark, 0.034, 0.044, 0.014, 0, 0.004, 0.061, { r: 0.006 });
  rbox(g, M.accent, 0.034, 0.042, 0.006, 0, 0.004, 0.05, { r: 0.003 });
  rbox(g, M.steelDark, 0.064, 0.062, 0.016, 0, 0.012, -0.062, { r: 0.006 });
  rbox(g, M.steelDark, 0.018, 0.028, 0.02, 0, -0.016, -0.062, { r: 0.005 });

  /* clip-point blade: extruded profile (u = distance toward the tip, v = height) */
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0, 0.022);
  bladeShape.lineTo(0.172, 0.022);
  bladeShape.lineTo(0.198, 0.018);
  bladeShape.lineTo(0.224, 0.013);
  bladeShape.lineTo(0.244, 0.007);
  bladeShape.lineTo(0.26, 0.002);
  bladeShape.lineTo(0.232, -0.005);
  bladeShape.lineTo(0.196, -0.01);
  bladeShape.lineTo(0.155, -0.0125);
  bladeShape.lineTo(0.103, -0.014);
  bladeShape.lineTo(0.052, -0.015);
  bladeShape.lineTo(0.028, -0.0155);
  bladeShape.lineTo(0.024, -0.021);
  bladeShape.lineTo(0, -0.021);
  bladeShape.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
    depth: 0.006, bevelEnabled: true, bevelThickness: 0.0018, bevelSize: 0.0016, bevelSegments: 1, curveSegments: 1,
  });
  const blade = new THREE.Mesh(bladeGeo, M.wornSteel);
  blade.rotation.y = Math.PI / 2;
  blade.position.set(-0.003, 0.018, -0.07);
  g.add(blade);
  // fuller groove + polished edge highlight
  rbox(g, M.steelDark, 0.011, 0.0055, 0.135, 0, 0.028, -0.1425, { r: 0.002 });
  rbox(g, M.bladeEdge, 0.0078, 0.005, 0.115, 0, 0.0045, -0.1625, { r: 0.0012, rx: 0.024 });

  /* gloved right hand: palm behind the grip, fingers wrapped over, thumb on the left */
  rbox(g, M.glove, 0.05, 0.084, 0.094, 0.028, 0.008, 0.012, { r: 0.022, rz: -0.1, rx: -0.05 });
  rbox(g, M.glovePad, 0.03, 0.062, 0.07, 0.052, 0.01, 0.008, { r: 0.014, rz: -0.15 });
  for (let i = 0; i < 4; i++) {
    rbox(g, M.glove, 0.058, 0.024, 0.023, -0.006, 0.022 - i * 0.002, 0.034 - i * 0.023, { r: 0.01, rz: -0.16 });
    rbox(g, M.glovePad, 0.016, 0.019, 0.021, -0.031, 0.016 - i * 0.002, 0.034 - i * 0.023, { r: 0.006, rz: -0.3 });
  }
  rbox(g, M.glove, 0.022, 0.026, 0.064, -0.022, 0.02, 0.012, { r: 0.01, rx: 0.15, rz: 0.35 });
  rbox(g, M.glovePad, 0.036, 0.038, 0.04, -0.026, 0.03, 0.048, { r: 0.012, rz: 0.2 });
  rbox(g, M.glovePad, 0.078, 0.08, 0.06, 0.03, -0.004, 0.092, { r: 0.022, rx: -0.2, rz: -0.15 });
  armSegment(g, M.sleeve, [0.036, -0.012, 0.118], [0.2, -0.25, 0.42], 0.044, 0.06);
  rbox(g, M.glovePad, 0.084, 0.11, 0.048, 0.056, -0.06, 0.17, { r: 0.02, rx: -0.72, rz: -0.35 });

  return { group: g, tip: new THREE.Vector3(0, 0.02, -0.33) };
}

export function createWeaponModels() {
  const M = makeMaterials();
  const reticleTex = makeReticleTexture();
  const rifle = buildRifle(M, reticleTex);
  const pistol = buildPistol(M, reticleTex);
  const shotgun = buildShotgun(M);
  const knife = buildKnife(M);
  rifle.group.visible = false;
  pistol.group.visible = false;
  return { rifle, pistol, shotgun, knife, materials: M };
}
