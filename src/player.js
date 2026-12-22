import { clamp, damp, lerp } from './utils.js';

/**
 * First-person controller: input state, movement on the arena floor, jumping,
 * crouching, sprinting, view bob, landing dip, recoil and camera placement.
 */
export class Player {
  constructor(game) {
    this.game = game;
    this.pos = { x: 0, y: 0, z: 12.5 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.keys = new Set();
    this.input = { fire: false, ads: false };

    this.radius = 0.42;
    this.eyeStand = 1.66;
    this.eyeCrouch = 1.1;
    this.baseFov = 74;
    this.sensitivity = 1;

    this.recoil = { x: 0, y: 0 };
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.sprintAllowed = true;

    this.reset();
  }

  reset() {
    this.pos.x = 0; this.pos.y = 0; this.pos.z = 12.5;
    this.vel.x = 0; this.vel.y = 0; this.vel.z = 0;
    this.yaw = 0;
    this.pitch = -0.015;
    this.hp = 100;
    this.maxHp = 100;

    this.crouched = false;
    this.crouchToggle = false;
    this.onGround = true;
    this.vy = 0;
    this.sprinting = false;
    this.sprintBlocked = false;

    this.eye = this.eyeStand;
    this.landDip = 0;
    this.bobPhase = 0;
    this.bobAmt = 0;
    this.speedH = 0;

    this.recoil.x = 0; this.recoil.y = 0;
    this.shakeAmp = 0; this.shakeT = 0; this.shakeDur = 1;
    this.strafe = 0; this.roll = 0;
    this.invuln = 0;
    this.lastDamageT = -10;
    this.dead = false;
    this.deadT = 0;
    this.adsBlend = 0;
    this.stepDist = 0;
    this.mouseDX = 0; this.mouseDY = 0;
    this.fov = this.baseFov;
    this.sprintAllowed = true;
    this.input.fire = false;
    this.input.ads = false;
    this.keys.clear();
    this.landedThisFrame = false;
  }

  /** Mouse look. dx / dy are raw mouse deltas in pixels. */
  look(dx, dy) {
    if (this.dead) return;
    const zoom = this.fov / this.baseFov;
    const s = 0.0021 * this.sensitivity * lerp(1, 0.72, this.adsBlend) * zoom;
    this.yaw -= dx * s;
    this.pitch = clamp(this.pitch - dy * s, -1.45, 1.45);
    this.mouseDX += dx;
    this.mouseDY += dy;
  }

  jump() {
    if (this.dead || !this.onGround) return;
    this.vy = 7.1;
    this.onGround = false;
    this.pos.y = 0.0001;
    this.crouched = false;
    this.crouchToggle = false;
    this.landDip = 0;
    this.bobAmt *= 0.4;
  }

  addRecoil(up, side, persist = 0.34) {
    this.recoil.x += up;
    this.recoil.y += side;
    this.pitch = clamp(this.pitch + up * persist, -1.45, 1.45);
  }

  applyFov(fov) {
    const cam = this.game.camera;
    this.fov = fov;
    if (Math.abs(cam.fov - fov) > 0.02) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  /* ------------------------------------------------------------------ */

  updateMovement(dt) {
    if (this.dead) return;
    const k = this.keys, inp = this.input;
    const world = this.game.world;

    this.invuln = Math.max(0, this.invuln - dt);
    this.landedThisFrame = false;

    const ctrl = k.has('ControlLeft') || k.has('ControlRight');
    const wantCrouch = ctrl || this.crouchToggle;
    if (this.onGround) this.crouched = wantCrouch;

    const fwd = k.has('KeyW'), back = k.has('KeyS'), left = k.has('KeyA'), right = k.has('KeyD');
    const shift = k.has('ShiftLeft') || k.has('ShiftRight');

    // Sprint: only straight ahead, never while aiming, firing, crouched or busy.
    const wantSprint = shift && fwd && !back && !left && !right && !this.crouched &&
      !inp.fire && !inp.ads && !this.sprintBlocked && this.onGround && this.adsBlend < 0.35 && this.sprintAllowed;
    if (wantSprint && !this.sprinting) this.crouchToggle = false;
    this.sprinting = wantSprint;

    // Wish direction in world space. yaw = 0 faces -Z.
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const fx = -sy, fz = -cy;
    const rx = cy, rz = -sy;
    let inF = (fwd ? 1 : 0) - (back ? 1 : 0);
    let inR = (right ? 1 : 0) - (left ? 1 : 0);
    if (this.sprinting) { inF = 1; inR = 0; }
    let wl = Math.hypot(inF, inR);
    let wx = 0, wz = 0;
    if (wl > 0.001) {
      inF /= wl; inR /= wl;
      wx = fx * inF + rx * inR;
      wz = fz * inF + rz * inR;
    }

    let speed = this.crouched ? 2.75 : this.sprinting ? 8.1 : 5.3;
    speed *= lerp(1, this.game.weapon.adsMoveMult(), this.adsBlend);
    if (inF < 0 && wl > 0) speed *= 0.86;

    const accel = this.onGround ? 12 : 2.8;
    this.vel.x = damp(this.vel.x, wx * speed, accel, dt);
    this.vel.z = damp(this.vel.z, wz * speed, accel, dt);

    // Vertical motion
    this.vy -= 21.5 * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= 0) {
      if (!this.onGround) {
        const impact = -this.vy;
        this.landDip = Math.min(0.17, 0.035 + impact * 0.013);
        this.landedThisFrame = true;
        this.game.audio.footstep(this.crouched, false, 0);
      }
      this.pos.y = 0;
      this.vy = 0;
      this.onGround = true;
    } else {
      this.onGround = false;
    }

    // Horizontal move + collisions
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    world.resolveCircle(this.pos, this.radius);

    // Keep the player from walking through androids
    for (const e of this.game.enemies) {
      if (!e.alive) continue;
      const dx = this.pos.x - e.pos.x, dz = this.pos.z - e.pos.z;
      const d = Math.hypot(dx, dz);
      const minD = this.radius + e.radius + 0.05;
      if (d > 0.0001 && d < minD) {
        const push = minD - d;
        this.pos.x += (dx / d) * push;
        this.pos.z += (dz / d) * push;
      }
    }
    world.resolveCircle(this.pos, this.radius);

    this.speedH = Math.hypot(this.vel.x, this.vel.z);

    // View bob only while grounded
    const bobTarget = this.onGround ? clamp(this.speedH / 5.3, 0, 1.5) : 0;
    this.bobAmt = damp(this.bobAmt, bobTarget, 9, dt);
    if (this.onGround && this.speedH > 0.35) {
      this.bobPhase += dt * (this.sprinting ? 12.4 : 9.1) * (0.55 + 0.45 * Math.min(1.4, this.speedH / 5.3));
    }

    // Eye height + landing dip
    this.eye = damp(this.eye, this.crouched ? this.eyeCrouch : this.eyeStand, 11, dt);
    this.landDip = damp(this.landDip, 0, 7.5, dt);

    // Strafe lean
    const lean = this.crouched ? 0 : inR;
    this.strafe = damp(this.strafe, lean, 8, dt);

    // Recoil recovery (the persistent climb already lives in pitch)
    this.recoil.x = damp(this.recoil.x, 0, 10, dt);
    this.recoil.y = damp(this.recoil.y, 0, 10, dt);

    // Camera shake decay
    this.shakeAmp = damp(this.shakeAmp, 0, 6.5, dt);
    this.shakeT += dt;

    // Footsteps
    if (this.onGround && this.speedH > 1.1) {
      this.stepDist += this.speedH * dt;
      const stride = this.sprinting ? 2.6 : this.crouched ? 1.55 : 2.05;
      if (this.stepDist >= stride) {
        this.stepDist = 0;
        this.game.audio.footstep(this.crouched, this.sprinting, (Math.random() - 0.5) * 0.25);
        if (this.sprinting) this.game.shake(0.03, 0.1);
      }
    } else {
      this.stepDist = Math.min(this.stepDist, 1.0);
    }
  }

  /** Places the world camera from the current aim, recoil, shake and bob. */
  applyCamera(dt) {
    const cam = this.game.camera;
    const ads = this.adsBlend * this.adsBlend * (3 - 2 * this.adsBlend);

    let drop = 0, dRoll = 0, dPitch = 0;
    if (this.dead) {
      const k = clamp(this.deadT / 1.15, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      drop = e * (this.eye - 0.34);
      dRoll = e * 0.95;
      dPitch = -e * 0.24;
    }

    const bobY = -Math.abs(Math.sin(this.bobPhase)) * 0.024 * this.bobAmt * (1 - 0.78 * ads);
    const bobX = Math.cos(this.bobPhase) * 0.012 * this.bobAmt * (1 - 0.8 * ads);
    const rollBob = Math.sin(this.bobPhase) * 0.0045 * this.bobAmt * (1 - 0.8 * ads);
    const lean = -this.strafe * 0.014 * (1 - 0.65 * ads);

    const sh = this.shakeAmp;
    const st = this.shakeT;
    const shP = (Math.sin(st * 49.3 + 1.7) * 0.6 + Math.sin(st * 83.1) * 0.4) * sh * 0.055;
    const shY = (Math.sin(st * 57.9 + 0.4) * 0.6 + Math.sin(st * 71.3 + 2.1) * 0.4) * sh * 0.055;
    const shR = Math.sin(st * 63.7 + 0.9) * sh * 0.045;

    // Strafe/lateral bob perpendicular to the view direction
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    cam.position.set(
      this.pos.x + rx * bobX,
      this.pos.y + this.eye + bobY - this.landDip - drop,
      this.pos.z + rz * bobX,
    );
    this.roll = lean + rollBob + dRoll + shR;
    cam.rotation.set(this.pitch + this.recoil.x + dPitch + shP, this.yaw + this.recoil.y + shY, this.roll);
    cam.updateMatrixWorld(true);
  }
}
