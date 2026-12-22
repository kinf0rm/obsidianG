import * as THREE from 'three';
import { makeBulletHoleTexture, makeGlowTexture, makeSmokeTexture } from './textures.js';
import { rand } from './utils.js';

const UP = new THREE.Vector3(0, 1, 0);
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

/** Pooled visual effects: sparks, tracers, brass casings, smoke, bullet holes, flashes. */
export class FX {
  constructor(scene) {
    this.scene = scene;
    this.bulletHoleTex = makeBulletHoleTexture();
    this.glowTex = makeGlowTexture(64, 0.15, 1);
    this.smokeTex = makeSmokeTexture();

    /* ---------------- decals (single InstancedMesh, ring buffer) ---------------- */
    this.decalGeo = new THREE.PlaneGeometry(1, 1);
    this.decalMat = new THREE.MeshBasicMaterial({
      map: this.bulletHoleTex, transparent: true, opacity: 0.96, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, color: 0xd6d2cc,
    });
    this.maxDecals = 80;
    this.decalMesh = new THREE.InstancedMesh(this.decalGeo, this.decalMat, this.maxDecals);
    this.decalMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.decalMesh.frustumCulled = false;
    this.decalMesh.renderOrder = 2;
    this.decalMesh.visible = false;
    this.decalMesh.count = 0;
    for (let i = 0; i < this.maxDecals; i++) this.decalMesh.setMatrixAt(i, ZERO_MATRIX);
    this.decalMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.decalMesh);
    this.decalCursor = 0;
    this.decalCount = 0;
    this._decalDummy = new THREE.Object3D();

    /* ---------------- sparks (Points) ---------------- */
    this.maxSparks = 600;
    this.sparkPos = new Float32Array(this.maxSparks * 3);
    this.sparkCol = new Float32Array(this.maxSparks * 3);
    this.sparkVel = new Float32Array(this.maxSparks * 3);
    this.sparkBase = new Float32Array(this.maxSparks * 3);
    this.sparkLife = new Float32Array(this.maxSparks);
    this.sparkMax = new Float32Array(this.maxSparks);
    this.sparkCursor = 0;
    for (let i = 0; i < this.maxSparks; i++) this.sparkPos[i * 3 + 1] = -100;
    const sg = new THREE.BufferGeometry();
    this._sparkPosAttr = new THREE.BufferAttribute(this.sparkPos, 3);
    this._sparkColAttr = new THREE.BufferAttribute(this.sparkCol, 3);
    sg.setAttribute('position', this._sparkPosAttr);
    sg.setAttribute('color', this._sparkColAttr);
    const sm = new THREE.PointsMaterial({
      map: this.glowTex, size: 0.085, sizeAttenuation: true, transparent: true,
      vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 1,
    });
    this.sparks = new THREE.Points(sg, sm);
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 6;
    scene.add(this.sparks);

    /* ---------------- tracers ---------------- */
    this.tracerGeo = new THREE.CylinderGeometry(0.0075, 0.0075, 1, 5, 1);
    this.tracers = [];
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffd28a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false, fog: false,
      });
      const mesh = new THREE.Mesh(this.tracerGeo, mat);
      mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 5;
      scene.add(mesh);
      this.tracers.push({ mesh, mat, life: 0, max: 0.06 });
    }
    this.tracerCursor = 0;

    /* ---------------- casings (single InstancedMesh, ring buffer) ---------------- */
    this.casingGeo = new THREE.CylinderGeometry(0.0085, 0.0085, 0.034, 8, 1);
    this.casingMat = new THREE.MeshStandardMaterial({ color: 0xd2a247, metalness: 1.0, roughness: 0.28, envMapIntensity: 1.4 });
    this.casingCount = 30;
    this.casingMesh = new THREE.InstancedMesh(this.casingGeo, this.casingMat, this.casingCount);
    this.casingMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.casingMesh.frustumCulled = false;
    this.casingMesh.visible = false;
    for (let i = 0; i < this.casingCount; i++) this.casingMesh.setMatrixAt(i, ZERO_MATRIX);
    this.casingMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.casingMesh);
    this.casings = [];
    for (let i = 0; i < this.casingCount; i++) {
      this.casings.push({
        px: 0, py: -10, pz: 0, rx: 0, ry: 0, rz: 0,
        vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0,
        life: 0, bounces: 0,
      });
    }
    this.casingCursor = 0;
    this._casingDummy = new THREE.Object3D();

    /* ---------------- smoke puffs ---------------- */
    this.smoke = [];
    for (let i = 0; i < 26; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.smokeTex, transparent: true, opacity: 0, depthWrite: false, color: 0xa9aaa4,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false; sp.renderOrder = 3;
      scene.add(sp);
      this.smoke.push({ sp, mat, vel: new THREE.Vector3(), life: 0, max: 1, size0: 0.2, size1: 1.2, opacity: 0.3, drag: 1.4 });
    }
    this.smokeCursor = 0;

    /* ---------------- dynamic flash lights ---------------- */
    this.flashes = [];
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffb060, 0, 14, 2);
      l.position.set(0, -10, 0);
      scene.add(l);
      this.flashes.push({ light: l, life: 0, max: 0.15, peak: 0 });
    }
    this.flashCursor = 0;

    this._v = new THREE.Vector3();
    this._p = new THREE.Vector3();
    this._vel = new THREE.Vector3();
  }

  /* ------------------------------------------------------------ */

  bulletHole(point, normal, size = 0.16) {
    const d = this._decalDummy;
    d.position.copy(point).addScaledVector(normal, 0.015 + Math.random() * 0.006);
    this._v.copy(point).add(normal);
    d.lookAt(this._v);
    d.rotateZ(Math.random() * Math.PI * 2);
    const s = size * (0.8 + Math.random() * 0.5);
    d.scale.set(s, s, 1);
    d.updateMatrix();
    const i = this.decalCursor;
    this.decalCursor = (i + 1) % this.maxDecals;
    this.decalMesh.setMatrixAt(i, d.matrix);
    this.decalMesh.instanceMatrix.needsUpdate = true;
    if (this.decalCount < this.maxDecals) this.decalCount++;
    this.decalMesh.count = this.decalCount;
    this.decalMesh.visible = true;
  }

  _sparkAt(px, py, pz, vx, vy, vz, r, g, b, life) {
    const i = this.sparkCursor;
    this.sparkCursor = (this.sparkCursor + 1) % this.maxSparks;
    const k = i * 3;
    this.sparkPos[k] = px; this.sparkPos[k + 1] = py; this.sparkPos[k + 2] = pz;
    this.sparkVel[k] = vx; this.sparkVel[k + 1] = vy; this.sparkVel[k + 2] = vz;
    this.sparkBase[k] = r; this.sparkBase[k + 1] = g; this.sparkBase[k + 2] = b;
    this.sparkCol[k] = r; this.sparkCol[k + 1] = g; this.sparkCol[k + 2] = b;
    this.sparkLife[i] = life; this.sparkMax[i] = life;
  }

  spark(pos, vel, color, life) {
    this._sparkAt(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, color[0], color[1], color[2], life);
  }

  sparksBurst(pos, normal, count = 8, opts = {}) {
    const { color = [1.0, 0.62, 0.24], speed = 5, cone = 0.75, life = 0.55, spread = 0.05 } = opts;
    const cr = color[0], cg = color[1], cb = color[2];
    const v = this._v;
    for (let i = 0; i < count; i++) {
      const rx = Math.random() * 2 - 1, ry = Math.random() * 2 - 1, rz = Math.random() * 2 - 1;
      v.set(rx, ry, rz).normalize().multiplyScalar(cone).add(normal).normalize();
      const sp = speed * (0.35 + Math.random() * 0.85);
      const vx = v.x * sp + (Math.random() - 0.5) * 1.2;
      const vy = v.y * sp + Math.random() * 1.4;
      const vz = v.z * sp + (Math.random() - 0.5) * 1.2;
      const lifeR = life * (0.5 + Math.random() * 0.8);
      const px = pos.x + (Math.random() - 0.5) * spread;
      const py = pos.y + (Math.random() - 0.5) * spread;
      const pz = pos.z + (Math.random() - 0.5) * spread;
      this._sparkAt(px, py, pz, vx, vy, vz, cr, cg, cb, lifeR);
    }
  }

  tracer(start, end, bright = 1) {
    const t = this.tracers[this.tracerCursor];
    this.tracerCursor = (this.tracerCursor + 1) % this.tracers.length;
    const dir = this._v.subVectors(end, start);
    const len = dir.length();
    if (len < 1.2) return;
    dir.divideScalar(len);
    t.mesh.position.copy(start).addScaledVector(dir, len * 0.5);
    t.mesh.quaternion.setFromUnitVectors(UP, dir);
    t.mesh.scale.set(1, len, 1);
    t.mesh.visible = true;
    t.life = t.max = 0.055 + Math.random() * 0.015;
    t.mat.opacity = 0.7 * bright;
    t.mat.color.setRGB(1.6, 1.15, 0.62);
  }

  smokePuff(pos, opts = {}) {
    const { size0 = 0.18, size1 = 0.85, life = 0.8, opacity = 0.3, color = 0xa9aaa4, vel = null, drag = 1.8 } = opts;
    const s = this.smoke[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % this.smoke.length;
    s.sp.position.copy(pos);
    s.sp.visible = true;
    s.sp.scale.setScalar(size0);
    s.mat.color.set(color);
    s.mat.opacity = opacity;
    s.mat.rotation = Math.random() * Math.PI * 2;
    if (vel) s.vel.copy(vel);
    else s.vel.set((Math.random() - 0.5) * 0.35, 0.35 + Math.random() * 0.35, (Math.random() - 0.5) * 0.35);
    s.life = s.max = life;
    s.size0 = size0; s.size1 = size1; s.opacity = opacity; s.drag = drag;
  }

  casing(pos, vel, spin) {
    const idx = this.casingCursor;
    this.casingCursor = (idx + 1) % this.casings.length;
    const c = this.casings[idx];
    c.px = pos.x; c.py = pos.y; c.pz = pos.z;
    c.vx = vel.x; c.vy = vel.y; c.vz = vel.z;
    c.sx = spin.x; c.sy = spin.y; c.sz = spin.z;
    c.life = 6.0; c.bounces = 0;
    c.rx = Math.random() * 6; c.ry = Math.random() * 6; c.rz = Math.random() * 6;
    const d = this._casingDummy;
    d.position.set(c.px, c.py, c.pz);
    d.rotation.set(c.rx, c.ry, c.rz);
    d.scale.set(1, 1, 1);
    d.updateMatrix();
    this.casingMesh.setMatrixAt(idx, d.matrix);
    this.casingMesh.instanceMatrix.needsUpdate = true;
    this.casingMesh.visible = true;
  }

  flash(pos, intensity = 30, color = 0xffa050, duration = 0.12, distance = 14) {
    const f = this.flashes[this.flashCursor];
    this.flashCursor = (this.flashCursor + 1) % this.flashes.length;
    f.light.position.copy(pos);
    f.light.color.set(color);
    f.light.distance = distance;
    f.light.intensity = intensity;
    f.peak = intensity; f.life = f.max = duration;
  }

  explosion(pos, opts = {}) {
    const { scale = 1, color = [1, 0.55, 0.2] } = opts;
    this.flash(pos, 55 * scale, 0xff8a3a, 0.25, 16 * scale);
    this.sparksBurst(pos, UP, Math.round(26 * scale), { color, speed: 7.5 * scale, cone: 1.1, life: 0.9, spread: 0.3 });
    const puffs = Math.round(5 * scale);
    for (let i = 0; i < puffs; i++) {
      const p = this._p.set(pos.x + rand(0.4, -0.4) * scale, pos.y + rand(0.5, -0.2) * scale, pos.z + rand(0.4, -0.4) * scale);
      this.smokePuff(p, {
        size0: 0.35 * scale, size1: 1.7 * scale, life: 1.2 + Math.random() * 0.8, opacity: 0.28,
        color: 0x55524c, vel: this._vel.set((Math.random() - 0.5) * 1.4, 0.6 + Math.random() * 0.8, (Math.random() - 0.5) * 1.4), drag: 1.5,
      });
    }
  }

  reset() {
    for (let i = 0; i < this.maxDecals; i++) this.decalMesh.setMatrixAt(i, ZERO_MATRIX);
    this.decalMesh.instanceMatrix.needsUpdate = true;
    this.decalMesh.count = 0;
    this.decalMesh.visible = false;
    this.decalCursor = 0;
    this.decalCount = 0;

    this.sparkLife.fill(0);
    for (let i = 0; i < this.maxSparks; i++) { this.sparkPos[i * 3 + 1] = -100; this.sparkCol[i * 3] = this.sparkCol[i * 3 + 1] = this.sparkCol[i * 3 + 2] = 0; }
    this._sparkPosAttr.needsUpdate = true;
    this._sparkColAttr.needsUpdate = true;

    for (const t of this.tracers) { t.life = 0; t.mesh.visible = false; }

    for (let i = 0; i < this.casingCount; i++) this.casingMesh.setMatrixAt(i, ZERO_MATRIX);
    this.casingMesh.instanceMatrix.needsUpdate = true;
    this.casingMesh.visible = false;
    this.casingCursor = 0;
    for (const c of this.casings) { c.life = 0; c.bounces = 0; c.vx = c.vy = c.vz = 0; c.sx = c.sy = c.sz = 0; }

    for (const s of this.smoke) { s.life = 0; s.sp.visible = false; }
    for (const f of this.flashes) { f.life = 0; f.light.intensity = 0; }
  }

  update(dt) {
    // Sparks
    const p = this.sparkPos, v = this.sparkVel, c = this.sparkCol, b = this.sparkBase;
    let changed = false;
    for (let i = 0; i < this.maxSparks; i++) {
      if (this.sparkLife[i] <= 0) continue;
      changed = true;
      this.sparkLife[i] -= dt;
      const k = i * 3;
      if (this.sparkLife[i] <= 0) {
        p[k + 1] = -100; c[k] = c[k + 1] = c[k + 2] = 0;
        continue;
      }
      v[k + 1] -= 13.5 * dt;
      v[k] *= 1 - 1.2 * dt; v[k + 2] *= 1 - 1.2 * dt;
      p[k] += v[k] * dt; p[k + 1] += v[k + 1] * dt; p[k + 2] += v[k + 2] * dt;
      if (p[k + 1] < 0.025 && v[k + 1] < 0) {
        p[k + 1] = 0.025; v[k + 1] *= -0.38; v[k] *= 0.68; v[k + 2] *= 0.68;
      }
      const f = Math.min(1, this.sparkLife[i] / this.sparkMax[i]);
      const glow = 0.35 + 0.65 * f;
      c[k] = b[k] * glow; c[k + 1] = b[k + 1] * glow; c[k + 2] = b[k + 2] * glow;
    }
    if (changed) {
      this._sparkPosAttr.needsUpdate = true;
      this._sparkColAttr.needsUpdate = true;
    }

    // Tracers
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      if (t.life <= 0) { t.mesh.visible = false; continue; }
      const f = t.life / t.max;
      t.mat.opacity = 0.72 * f;
      t.mesh.scale.x = t.mesh.scale.z = 0.65 + f * 0.5;
    }

    // Casings
    const cms = this.casingMesh;
    const dummy = this._casingDummy;
    let casingDirty = false;
    let casingAny = false;
    for (let i = 0; i < this.casings.length; i++) {
      const cs = this.casings[i];
      if (cs.life <= 0) continue;
      cs.life -= dt;
      cs.vy -= 14.5 * dt;
      cs.px += cs.vx * dt; cs.py += cs.vy * dt; cs.pz += cs.vz * dt;
      cs.rx += cs.sx * dt; cs.ry += cs.sy * dt; cs.rz += cs.sz * dt;
      if (cs.py < 0.017) {
        cs.py = 0.017;
        if (cs.vy < -0.8 && cs.bounces < 3) {
          cs.vy = -cs.vy * 0.36;
          cs.vx *= 0.55; cs.vz *= 0.55;
          cs.sx *= 0.5; cs.sy *= 0.5; cs.sz *= 0.5;
          cs.bounces++;
        } else {
          cs.vx = cs.vy = cs.vz = 0;
          cs.sx = cs.sy = cs.sz = 0;
          cs.rx = Math.PI / 2; cs.rz = Math.random() * 0.4;
        }
      }
      casingDirty = true;
      if (cs.life <= 0) {
        cms.setMatrixAt(i, ZERO_MATRIX);
      } else {
        casingAny = true;
        dummy.position.set(cs.px, cs.py, cs.pz);
        dummy.rotation.set(cs.rx, cs.ry, cs.rz);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        cms.setMatrixAt(i, dummy.matrix);
      }
    }
    if (casingDirty) cms.instanceMatrix.needsUpdate = true;
    if (cms.visible !== casingAny) cms.visible = casingAny;

    // Smoke
    for (const s of this.smoke) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { s.sp.visible = false; continue; }
      const f = 1 - s.life / s.max;
      s.vel.multiplyScalar(Math.max(0, 1 - s.drag * dt));
      s.sp.position.addScaledVector(s.vel, dt);
      const sc = s.size0 + (s.size1 - s.size0) * Math.sqrt(f);
      s.sp.scale.setScalar(sc);
      s.mat.opacity = s.opacity * Math.sin(Math.min(1, f * 1.15) * Math.PI) * (1 - f * 0.25);
      s.mat.rotation += dt * 0.35;
    }

    // Flash lights
    for (const f of this.flashes) {
      if (f.life <= 0) continue;
      f.life -= dt;
      if (f.life <= 0) { f.light.intensity = 0; continue; }
      f.light.intensity = f.peak * (f.life / f.max) ** 2;
    }
  }
}
