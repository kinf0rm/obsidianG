import * as THREE from 'three';
import { buildEnemyModel, ENEMY_TYPES } from './enemyModel.js';
import { clamp, dampAngle, rand, randInt, TAU } from './utils.js';

const ZONE_MULT = { head: 3.0, torso: 1.0, limb: 0.72 };
const UP = new THREE.Vector3(0, 1, 0);

/**
 * A hostile combat chassis. Owns its model, animation, navigation and AI.
 * The game object supplies: world, fx, audio, player, time, wave,
 * spawnEnemyProjectile(), damagePlayer(), onEnemyKilled(), onEnemyRemoved().
 */
export class Enemy {
  constructor(game, type, x, z, wave = 1) {
    this.game = game;
    this.type = type;
    this.def = ENEMY_TYPES[type];
    this.wave = wave;
    const model = buildEnemyModel(type);
    this.model = model;
    this.root = model.root;
    this.rig = model.rig;
    this.mats = model.mats;
    this.scene = game.scene;
    this.scene.add(this.root);

    this.pos = new THREE.Vector3(x, 0, z);
    this.root.position.set(x, 0, z);
    this.radius = this.def.radius;
    this.maxHp = Math.round(this.def.hp * (this.def.boss ? 1 : 1 + (wave - 1) * 0.085));
    this.hp = this.maxHp;
    this.alive = true;
    this.removed = false;
    this.state = 'spawn';
    this.spawnT = 0.62;
    this.deathT = 0;
    this.isBoss = !!this.def.boss;

    // flash / stagger
    this.hitFlash = 0;
    this.stagger = 0;
    this.staggerResist = this.def.boss ? 0.25 : 1;
    this.knock = new THREE.Vector2();

    // AI
    this.los = false; this.senseT = Math.random() * 0.12;
    this.cooldown = 0.9 + Math.random() * 1.2;
    this.aimT = 0; this.burstLeft = 0; this.shootT = 0; this.aimPause = 0;
    this.firing = false; this.aimTotal = 1;
    this.strafeDir = Math.random() > 0.5 ? 1 : -1;
    this.strafeT = 1 + Math.random() * 2;
    this.attack = null;
    this.meleeCd = 0.4 + Math.random() * 0.6;
    this.phase = Math.random() * TAU;
    this.animPhase = Math.random() * TAU;
    this.moveAmp = 0;
    this.gunRecoil = 0;
    this.gunKick = 0;
    this.moved = 0;
    this.alertT = 0;

    // hit registration
    for (const m of model.hitMeshes) m.userData.enemy = this;
    this.hittable = true;

    // laser designator (ranged units)
    this.laser = null; this.laserT = 0; this.laserOrigin = new THREE.Vector3(); this.laserEnd = new THREE.Vector3();
    if (this.def.ranged) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 0, 1]), 3));
      const m = new THREE.LineBasicMaterial({
        color: this.def.boss ? 0xff7a2a : 0xff3a2a, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      this.laser = new THREE.Line(g, m);
      this.laser.frustumCulled = false;
      this.laser.renderOrder = 4;
      this.laser.visible = false;
      this.scene.add(this.laser);
    }

    // face the player at spawn
    const p = game.player.pos;
    this.root.rotation.y = Math.atan2(p.x - x, p.z - z);
    this.root.scale.setScalar(this.def.scale * 0.5);
    this._tmpA = new THREE.Vector3();
    this._tmpB = new THREE.Vector3();
    this._tmpC = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this.game.fx.sparksBurst(this._tmpA.set(x, 1.0, z), UP, 14, {
      color: this.def.boss ? [1.0, 0.45, 0.15] : [1.0, 0.25, 0.12], speed: 4, cone: 1.2, life: 0.5, spread: 0.7,
    });
  }

  eye(out) {
    return out.set(this.pos.x, 1.55 * this.def.scale, this.pos.z);
  }
  chest(out) {
    return out.set(this.pos.x, 1.22 * this.def.scale, this.pos.z);
  }
  center(out) {
    return out.set(this.pos.x, 1.15 * this.def.scale, this.pos.z);
  }

  /* ---------------------------------------------------------------- */
  /*  Damage                                                            */
  /* ---------------------------------------------------------------- */

  takeDamage(amount, zone, hitPoint, dir) {
    if (!this.alive || this.state === 'spawn') return { killed: false, dmg: 0, zone };
    const mult = ZONE_MULT[zone] ?? 1;
    const dmg = amount * mult;
    this.hp -= dmg;
    this.hitFlash = 1;
    this.stagger = Math.max(this.stagger, (this.def.boss ? 0.07 : 0.24) * this.staggerResist);
    const kx = dir.x, kz = dir.z;
    const kl = Math.hypot(kx, kz) || 1;
    const force = this.def.boss ? 0.15 : (zone === 'head' ? 0.55 : 0.85);
    this.knock.x += (kx / kl) * force;
    this.knock.y += (kz / kl) * force;
    if (zone === 'head' && !this.def.boss) this.aimPause = Math.max(this.aimPause, 0.28);
    if (this.hp <= 0) {
      this.die(hitPoint, dir, zone);
      return { killed: true, dmg, zone };
    }
    return { killed: false, dmg, zone };
  }

  die(hitPoint, dir, zone) {
    this.alive = false;
    this.state = 'dying';
    this.hittable = false;
    this.deathT = 0;
    this.firing = false; this.burstLeft = 0; this.attack = null;
    if (this.laser) this.laser.visible = false;
    this.fallSide = (Math.random() > 0.5 ? 1 : -1) * 0.25;
    this.game.onEnemyKilled(this, zone, dir);
  }

  removeFromScene() {
    this.scene.remove(this.root);
    if (this.laser) {
      this.scene.remove(this.laser);
      this.laser.geometry.dispose();
      this.laser.material.dispose();
    }
    // Geometry is cached/shared module-wide in enemyModel.js, so only per-enemy materials are disposed here.
    for (const k of Object.keys(this.mats)) this.mats[k].dispose();
    this.removed = true;
  }

  /* ---------------------------------------------------------------- */
  /*  Main update                                                       */
  /* ---------------------------------------------------------------- */

  update(dt, time) {
    if (this.removed) return;

    // hit flash on shared body materials
    if (this.hitFlash > 0.005) {
      this.hitFlash = Math.max(0, this.hitFlash - dt * 9.5);
      const f = this.hitFlash;
      for (const m of this.model.flashMats) {
        m.emissive.setRGB(1.0, 0.48, 0.22);
        m.emissiveIntensity = f * 2.1;
      }
    }

    if (this.state === 'dying') {
      this.updateDying(dt);
      return;
    }
    if (this.state === 'spawn') {
      this.spawnT -= dt;
      const s = clamp(1 - this.spawnT / 0.62, 0, 1);
      const e = 1 - Math.pow(1 - s, 3);
      this.root.scale.setScalar(this.def.scale * (0.5 + 0.5 * e));
      this.mats.visor.emissiveIntensity = 2 + 5 * e;
      if (this.spawnT <= 0) {
        this.state = 'active';
        this.root.scale.setScalar(this.def.scale);
        this.hittable = true;
      }
      return;
    }

    const world = this.game.world, player = this.game.player, def = this.def, P = player.pos;
    let dx = P.x - this.pos.x, dz = P.z - this.pos.z;
    let dist = Math.hypot(dx, dz) || 0.0001;
    const nx = dx / dist, nz = dz / dist;

    // face the player
    const targetYaw = Math.atan2(dx, dz);
    this.root.rotation.y = dampAngle(this.root.rotation.y, targetYaw, def.boss ? 3.6 : def.ranged ? 8.5 : 12, dt);

    // line of sight (throttled)
    this.senseT -= dt;
    if (this.senseT <= 0) {
      this.senseT = 0.11 + Math.random() * 0.07;
      const eye = this.eye(this._tmpA);
      const target = this._tmpB.set(P.x, P.y + (player.crouched ? 0.78 : 1.16), P.z);
      this.los = world.hasLOS(eye, target);
    }

    // timers
    this.stagger = Math.max(0, this.stagger - dt);
    this.aimPause = Math.max(0, this.aimPause - dt);
    this.cooldown -= dt;
    this.meleeCd -= dt;
    this.strafeT -= dt;
    this.gunRecoil *= Math.exp(-dt * 16);
    this.knock.multiplyScalar(Math.exp(-dt * 9));

    // desired movement
    let vx = 0, vz = 0;
    let desiredSpeed = 0;
    const speedBase = def.speed * (def.boss ? 1 : 1 + Math.min(0.24, (this.wave - 1) * (def.ranged ? 0.03 : 0.045)));
    const speed = speedBase * (def.ranged && (this.firing) ? 0.35 : 1) * (this.stagger > 0 ? 0.25 : 1);

    const flow = world.getFlowDir(this.pos.x, this.pos.z, P.x, P.z);

    /* ---------- melee / charged attack ---------- */
    let attacking = false;
    if (this.attack) {
      attacking = true;
      const a = this.attack;
      a.t += dt;
      if (!a.hit && a.t >= a.windup) {
        a.hit = true;
        const reach = def.boss ? def.meleeRange + 0.55 : def.meleeRange + 0.5;
        if (dist < reach && this.los) {
          this.game.damagePlayer(def.meleeDamage, this.pos, this);
        }
        if (def.boss) {
          // ground slam shockwave dust
          const fx = this.game.fx;
          const gx = this.pos.x + nx * 1.2, gz = this.pos.z + nz * 1.2;
          fx.smokePuff(this._tmpA.set(gx, 0.2, gz), { size0: 0.5, size1: 2.4, life: 1.0, opacity: 0.32, color: 0x77736b, vel: this._tmpB.set(0, 0.5, 0) });
          fx.sparksBurst(this._tmpC.set(gx, 0.12, gz), UP, 14, { color: [1, 0.55, 0.2], speed: 4, cone: 1.2, life: 0.5, spread: 0.5 });
          this.game.shake(0.5, 0.35);
          this.game.audio.titanStep(clamp(dx / 12, -1, 1));
        }
      }
      if (a.t >= a.dur) {
        this.meleeCd = a.cdAfter * (0.85 + Math.random() * 0.3);
        this.attack = null;
        attacking = false;
      }
    } else if (def.melee || def.boss) {
      const reach = def.meleeRange;
      if (this.los && dist < reach && this.meleeCd <= 0 && this.aimPause <= 0) {
        // titan can be interrupted while winding up a shot, then chooses melee
        this.attack = { t: 0, windup: def.meleeWindup, hit: false, dur: def.meleeWindup + (def.boss ? 0.55 : 0.34), type: 'melee', cdAfter: def.meleeCooldown };
        this.firing = false;
        this.burstLeft = 0;
        attacking = true;
      }
    }

    if (!attacking) {
      if (!def.ranged) {
        /* ---------------- Stalker chase ---------------- */
        let mx = flow.x, mz = flow.z;
        if (this.los && dist < 7.5) {
          // weave while closing in for a harder target
          const weave = Math.sin(time * 5.2 + this.phase) * 0.42;
          mx += -nz * weave; mz += nx * weave;
          const l = Math.hypot(mx, mz) || 1; mx /= l; mz /= l;
        }
        vx = mx * speed; vz = mz * speed; desiredSpeed = speed;
      } else {
        /* ---------------- Ranged combat ---------------- */
        if (this.firing) {
          if (this.aimT > 0) {
            this.aimT -= dt;
            // slight strafing while locking on
            const s = this.strafeDir * speed * 0.28;
            vx = -nz * s; vz = nx * s;
            if (this.aimT <= 0) this.shootT = 0;
          } else if (this.burstLeft > 0) {
            this.shootT -= dt;
            // stand mostly still while firing burst, micro-strafe
            const s = this.strafeDir * speed * 0.16;
            vx = -nz * s; vz = nx * s;
            if (this.shootT <= 0) {
              this.fireShot(nx, nz, dist);
              this.shootT = def.shotInterval;
              this.burstLeft--;
              if (this.burstLeft <= 0) {
                this.firing = false;
                this.cooldown = rand(def.cooldown[1], def.cooldown[0]) * (0.85 + Math.random() * 0.3);
              }
            }
          } else {
            this.firing = false;
          }
        } else {
          // decide movement
          if (!this.los || dist > def.prefRange[1]) {
            vx = flow.x * speed; vz = flow.z * speed; desiredSpeed = speed;
          } else if (dist < def.prefRange[0]) {
            vx = -nx * speed * 0.85; vz = -nz * speed * 0.85; desiredSpeed = speed * 0.85;
          } else {
            if (this.strafeT <= 0) { this.strafeT = 1.4 + Math.random() * 2.4; if (Math.random() < 0.6) this.strafeDir *= -1; }
            // tangential strafe with a slight distance correction toward the sweet spot
            const ideal = (def.prefRange[0] + def.prefRange[1]) * 0.5;
            const corr = clamp((ideal - dist) * 0.18, -0.35, 0.35);
            vx = (-nz * this.strafeDir + nx * corr) * speed * 0.62;
            vz = (nx * this.strafeDir + nz * corr) * speed * 0.62;
            desiredSpeed = speed * 0.62;
          }
          // start a new burst
          if (this.los && dist < 30 && this.cooldown <= 0 && this.aimPause <= 0) {
            this.firing = true;
            this.burstLeft = def.burst;
            this.aimTotal = def.aimTime * (def.boss ? 0.9 + Math.min(0.2, this.wave * 0.02) : 0.92 + Math.random() * 0.16);
            this.aimT = this.aimTotal;
            this.laserT = 0;
          }
        }
      }
    }

    // integrate + collisions
    const oldX = this.pos.x, oldZ = this.pos.z;
    this.pos.x += (vx + this.knock.x) * dt;
    this.pos.z += (vz + this.knock.y) * dt;

    // separation from other enemies and the player
    for (const o of this.game.enemies) {
      if (o === this || !o.alive) continue;
      const ox = this.pos.x - o.pos.x, oz = this.pos.z - o.pos.z;
      const d = Math.hypot(ox, oz);
      const minD = this.radius + o.radius + (this.isBoss || o.isBoss ? 0.55 : 0.14);
      if (d > 0.0001 && d < minD) {
        const push = (minD - d) * (o.isBoss ? 0.85 : 0.5);
        this.pos.x += (ox / d) * push; this.pos.z += (oz / d) * push;
      }
    }
    {
      const px = this.pos.x - P.x, pz = this.pos.z - P.z;
      const d = Math.hypot(px, pz);
      const minD = this.radius + player.radius + 0.1;
      if (d > 0.0001 && d < minD) {
        this.pos.x += (px / d) * (minD - d) * 0.85;
        this.pos.z += (pz / d) * (minD - d) * 0.85;
      }
    }
    world.resolveCircle(this.pos, this.radius * 0.94);
    this.root.position.set(this.pos.x, 0, this.pos.z);

    // if direct strafing/backing got stuck, flip direction next think
    const movedDist = Math.hypot(this.pos.x - oldX, this.pos.z - oldZ);
    if (desiredSpeed > 0.2 && movedDist < desiredSpeed * dt * 0.25 && this.strafeT > 0.3) {
      this.strafeDir *= -1; this.strafeT = 1.2 + Math.random() * 1.4;
    }

    this.animate(dt, time, movedDist / Math.max(dt, 0.0001), desiredSpeed, dist);
    this.updateLaser(dt, time, nx, nz, dist);
  }

  /* ---------------------------------------------------------------- */
  /*  Shooting                                                          */
  /* ---------------------------------------------------------------- */

  fireShot(nx, nz, dist) {
    const def = this.def, game = this.game, player = game.player, P = player.pos;
    this.root.updateMatrixWorld(true);
    // Scratch vector is consumed synchronously below: spawnEnemyProjectile / fx copy their inputs.
    const muzzle = this.rig.gunMuzzle.getWorldPosition(this._tmpA);
    // target point: centre mass with accuracy degradation at long range / when player moves
    const pSpeed = Math.hypot(player.vel.x, player.vel.z);
    const extra = def.spread * (1 + clamp(dist / 28, 0, 0.6) + (pSpeed > 3.5 ? 0.35 : 0) + Math.max(0, 0.9 - (this.wave || 1) * 0.06));
    const ty = P.y + (player.crouched ? 0.82 : 1.16);
    const target = this._tmpB.set(P.x + rand(1, -1) * extra * dist, ty + rand(0.85, -0.75) * extra * dist, P.z + rand(1, -1) * extra * dist);
    const dir = this._tmpDir.copy(target).sub(muzzle).normalize();
    game.spawnEnemyProjectile(muzzle, dir, def.shotDamage, def.projSpeed, def.boss ? 'titan' : 'raider', this, extra);
    this.gunRecoil = 1;
    game.fx.flash(muzzle, def.boss ? 26 : 12, def.boss ? 0xff7a2a : 0xff5a32, 0.07, def.boss ? 11 : 7);
    game.fx.sparksBurst(muzzle, dir, 3, { color: def.boss ? [1, 0.5, 0.2] : [1, 0.35, 0.2], speed: 3.5, cone: 0.25, life: 0.22, spread: 0.02 });
    game.audio.enemyShot(def.boss ? 'titan' : 'raider', clamp((this.pos.x - P.x) / 14, -0.85, 0.85));
    void nx; void nz;
  }

  updateLaser(dt, time, nx, nz, dist) {
    const laser = this.laser;
    if (!laser) return;
    const def = this.def;
    let targetOpacity = 0;
    const show = this.firing && this.los;
    if (show) {
      const aimF = this.aimT > 0 ? 1 - this.aimT / Math.max(0.01, this.aimTotal) : 1;
      targetOpacity = (this.aimT > 0 ? 0.16 + 0.55 * aimF : 0.55 + Math.sin(time * 55) * 0.15);
      // blink faster just before firing
      if (this.aimT > 0 && this.aimT < 0.22) targetOpacity *= 0.55 + 0.45 * (Math.sin(time * 45) > 0 ? 1 : 0.25);
    }
    const mat = laser.material;
    mat.opacity += (targetOpacity - mat.opacity) * Math.min(1, dt * (show ? 20 : 12));
    if (mat.opacity < 0.015 && !show) { laser.visible = false; return; }
    laser.visible = true;
    this.laserT -= dt;
    if (this.laserT <= 0) {
      this.laserT = 0.05;
      this.root.updateMatrixWorld(true);
      const org = this.rig.gunMuzzle.getWorldPosition(this.laserOrigin);
      const tp = this.game.player.pos;
      const tgt = this._tmpC.set(tp.x, tp.y + (this.game.player.crouched ? 0.82 : 1.16), tp.z);
      const dir = this._tmpDir.copy(tgt).sub(org);
      const full = dir.length(); dir.divideScalar(full || 1);
      const hit = this.game.world.raycastWorld(org, dir, full + 0.5);
      let endDist = full;
      if (hit && hit.distance < full) endDist = Math.max(0.2, hit.distance - 0.05);
      this.laserEnd.copy(org).addScaledVector(dir, endDist);
      const arr = laser.geometry.attributes.position.array;
      arr[0] = org.x; arr[1] = org.y; arr[2] = org.z;
      arr[3] = this.laserEnd.x; arr[4] = this.laserEnd.y; arr[5] = this.laserEnd.z;
      laser.geometry.attributes.position.needsUpdate = true;
    }
    void nx; void nz; void dist;
  }

  /* ---------------------------------------------------------------- */
  /*  Animation                                                         */
  /* ---------------------------------------------------------------- */

  animate(dt, time, actualSpeed, desiredSpeed, dist) {
    const rig = this.rig, def = this.def, heavy = this.type === 'titan', stalker = this.type === 'stalker';
    const moveTarget = def.ranged
      ? clamp(desiredSpeed / Math.max(0.5, def.speed), 0, 1)
      : clamp(actualSpeed / Math.max(0.5, def.speed), 0, 1);
    this.moveAmp += (moveTarget - this.moveAmp) * Math.min(1, dt * 9);
    const amp = this.moveAmp;
    const freq = stalker ? 12.5 : heavy ? 4.6 : 7.4;
    this.animPhase += dt * (2.6 + amp * freq);
    const ph = this.animPhase;
    const swing = Math.sin(ph) * amp;

    // legs
    const legAmp = (stalker ? 0.82 : heavy ? 0.42 : 0.58) * Math.min(1, 0.12 + amp);
    rig.hipL.rotation.x = swing * legAmp;
    rig.hipR.rotation.x = -swing * legAmp;
    rig.hipL.rotation.z = 0.025;
    rig.hipR.rotation.z = -0.025;
    const bendL = Math.max(0, -Math.sin(ph - 0.45)) * (stalker ? 1.08 : 0.86) * amp;
    const bendR = Math.max(0, Math.sin(ph - 0.45)) * (stalker ? 1.08 : 0.86) * amp;
    rig.kneeL.rotation.x = bendL + 0.06;
    rig.kneeR.rotation.x = bendR + 0.06;

    // torso bob / lean
    const bob = Math.abs(Math.sin(ph)) * (stalker ? 0.045 : heavy ? 0.05 : 0.032) * amp;
    let torsoY = 1.07 + bob;
    let torsoPitch = stalker ? 0.16 + amp * 0.11 : heavy ? 0.06 : 0.035;
    let torsoYaw = Math.sin(ph) * amp * (stalker ? 0.11 : 0.045);
    let torsoRoll = Math.cos(ph) * amp * (stalker ? 0.045 : 0.025);
    let headPitch = -torsoPitch * 0.7;

    // arms
    const S = rig.shoulderL, SR = rig.shoulderR, EL = rig.elbowL, ER = rig.elbowR;
    if (stalker) {
      S.rotation.x = -0.18 - swing * 0.62;
      SR.rotation.x = -0.18 + swing * 0.62;
      S.rotation.z = 0.32 + Math.abs(swing) * 0.08;
      SR.rotation.z = -0.32 - Math.abs(swing) * 0.08;
      EL.rotation.x = -0.74 - Math.max(0, -swing) * 0.35;
      ER.rotation.x = -0.74 - Math.max(0, swing) * 0.35;
    } else {
      // rifle-ready stance with subtle life
      const sway = Math.sin(ph) * amp * 0.035;
      S.rotation.x = (heavy ? -0.95 : -1.08) + sway;
      SR.rotation.x = (heavy ? -0.78 : -0.92) - sway;
      S.rotation.z = heavy ? 0.5 : 0.62;
      SR.rotation.z = heavy ? -0.36 : -0.42;
      EL.rotation.x = heavy ? -1.15 : -1.26;
      ER.rotation.x = heavy ? -1.35 : -1.48;
      // gun recoil
      rig.gun.position.z = rig.gunBaseZ - this.gunRecoil * 0.085;
      rig.gun.rotation.x = -0.02 - this.gunRecoil * 0.045;
      if (this.aimT > 0 && this.firing) {
        // raise rifle slightly while locking on
        SR.rotation.x -= 0.06; S.rotation.x -= 0.05;
        torsoYaw += Math.sin(time * 2.2 + this.phase) * 0.025;
      }
    }

    // melee attacks override arm animation
    if (this.attack) {
      const a = this.attack;
      if (a.t < a.windup) {
        const p = a.t / a.windup;
        const ease = p * p * (3 - 2 * p);
        SR.rotation.x = -0.2 - ease * (heavy ? 2.0 : 2.35);
        SR.rotation.z = heavy ? -0.35 - ease * 0.35 : -0.3 - ease * 0.2;
        ER.rotation.x = -0.7 - ease * 0.4;
        if (heavy) {
          S.rotation.x = -0.2 - ease * 1.75;
          S.rotation.z = 0.4 + ease * 0.3;
          EL.rotation.x = -0.75 - ease * 0.3;
        } else {
          S.rotation.x = 0.35 + ease * 0.7;
        }
        torsoPitch = (stalker ? 0.12 : 0.03) - ease * (heavy ? 0.24 : 0.2);
        torsoYaw = (heavy ? -0.2 : -0.4) * ease;
        torsoY = 1.07 - (heavy ? 0.05 : 0.02) * ease;
      } else {
        const q = clamp((a.t - a.windup) / (a.dur - a.windup), 0, 1);
        const e = 1 - Math.pow(1 - q, 2.2);
        SR.rotation.x = (heavy ? -2.2 : -2.55) + e * (heavy ? 1.5 : 2.8);
        SR.rotation.z = heavy ? -0.7 + e * 0.45 : -0.5 + e * 0.35;
        ER.rotation.x = -1.1 + e * 0.5;
        if (heavy) {
          S.rotation.x = -1.95 + e * 1.3;
          S.rotation.z = 0.7 - e * 0.4;
          EL.rotation.x = -1.05 + e * 0.4;
          torsoY = 1.07 - 0.14 * Math.sin(q * Math.PI);
        } else {
          S.rotation.x = 1.05 - e * 1.2;
          torsoY = 1.07 - 0.06 * Math.sin(q * Math.PI);
        }
        torsoPitch = (stalker ? 0.12 : 0.03) + Math.sin(q * Math.PI) * (heavy ? 0.34 : 0.3);
        torsoYaw = (heavy ? -0.2 : -0.4) + e * (heavy ? 0.45 : 0.75);
      }
    }

    // head tracks player a little
    const yawDiff = 0;
    rig.torso.position.y = torsoY;
    rig.torso.rotation.x = torsoPitch;
    rig.torso.rotation.y = torsoYaw;
    rig.torso.rotation.z = torsoRoll;
    rig.head.rotation.x = headPitch + clamp((1.16 - (rig.torso.position.y + 0.4)) * 0.0, -0.2, 0.2);
    rig.head.rotation.y = -torsoYaw * 0.55 + yawDiff;
    rig.head.rotation.z = -torsoRoll * 0.5;
    rig.body.position.y = 0;

    // emissive pulses
    const pulse = 0.5 + 0.5 * Math.sin(time * 4.2 + this.phase);
    let visorI = 4.1 + pulse * 0.7;
    if (this.firing) {
      if (this.aimT > 0) visorI = 4.2 + (1 - this.aimT / Math.max(0.01, this.aimTotal)) * 3.6 + Math.sin(time * 40) * 0.5;
      else visorI = 6.8 + Math.sin(time * 38) * 1.2;
    }
    if (this.attack) visorI = 7.5;
    this.mats.visor.emissiveIntensity = visorI;
    this.mats.core.emissiveIntensity = (heavy ? 4.2 : 3.4) + pulse * 1.5 + (this.attack ? 2.0 : 0);
    // blades flare during attack
    if (stalker) { void dist; }
  }

  updateDying(dt) {
    this.deathT += dt;
    const rig = this.rig;
    const fall = 1 - Math.pow(1 - clamp(this.deathT / (this.def.boss ? 0.85 : 0.55), 0, 1), 3);
    rig.body.rotation.x = -1.48 * fall;
    rig.body.rotation.z = this.fallSide * fall;
    rig.body.position.y = Math.sin(fall * Math.PI) * 0.08;
    // arms go limp
    rig.shoulderL.rotation.x += ((this.type === 'stalker' ? -0.1 : -0.35) - rig.shoulderL.rotation.x) * Math.min(1, dt * 5);
    rig.shoulderR.rotation.x += ((this.type === 'stalker' ? -0.1 : -0.35) - rig.shoulderR.rotation.x) * Math.min(1, dt * 5);
    rig.elbowL.rotation.x += ((this.type === 'stalker' ? -0.2 : -0.45) - rig.elbowL.rotation.x) * Math.min(1, dt * 5);
    rig.elbowR.rotation.x += ((this.type === 'stalker' ? -0.2 : -0.45) - rig.elbowR.rotation.x) * Math.min(1, dt * 5);
    rig.kneeL.rotation.x += (0.35 - rig.kneeL.rotation.x) * Math.min(1, dt * 5);
    rig.kneeR.rotation.x += (0.2 - rig.kneeR.rotation.x) * Math.min(1, dt * 5);
    this.mats.visor.emissiveIntensity = Math.max(0.05, 5.2 * (1 - clamp(this.deathT / 0.9, 0, 1)));
    this.mats.core.emissiveIntensity = Math.max(0.02, 4.2 * (1 - clamp(this.deathT / 1.3, 0, 1)));
    const sinkAt = this.def.boss ? 2.5 : 1.9;
    if (this.deathT > sinkAt) {
      rig.body.position.y -= dt * (this.deathT - sinkAt) * 0.55;
    }
    if (this.deathT > (this.def.boss ? 3.9 : 3.0)) {
      this.game.onEnemyRemoved(this);
    }
  }
}
