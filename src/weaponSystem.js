import * as THREE from 'three';
import { createWeaponModels } from './weapons.js';
import { clamp, damp, lerp, rand } from './utils.js';
import { makeMuzzleFlashTexture } from './textures.js';

/** Firearm tuning. All angles in radians, distances in metres, times in seconds. */
export const WEAPON_DEFS = {
  rifle: {
    key: 'rifle', name: 'AR-7 «ВЕКТОР»', short: 'ВЕКТОР', slot: 1, cls: 'ОСНОВНОЕ ОРУЖИЕ', caliber: '5.56×45 · АВТОМАТИЧЕСКИЙ ОГОНЬ',
    magSize: 30, reserveStart: 150, reserveMax: 270, auto: true, rpm: 700, dmg: 24,
    rangeFull: 24, rangeMin: 52, dmgMin: 0.62,
    spreadHip: 0.0125, spreadAds: 0.0022, spreadMove: 0.0075, bloom: 0.0034, bloomPerShot: 0.0021, bloomMax: 0.017, bloomDecay: 0.06,
    recoilUp: 0.0086, recoilSide: 0.0034,
    adsFov: 50, adsMoveMult: 0.6, reloadTime: 1.95, equipTime: 0.52, switchOut: 0.24, switchOutTime: 0.24,
    magInAt: 0.62, boltAt: 0.86, tracerBright: 1.0,
    kickBack: 0.055, kickRot: 0.055, vmFov: 51,
    flashSize: 1.0, flashPower: 22, flashRange: 10, flashTime: 0.052,
    smokeSize: 0.34, smokeLife: 0.55, smokeOpacity: 0.11, shakeAmp: 0.05, shakeDur: 0.08,
  },
  pistol: {
    key: 'pistol', name: 'P-9 «КОБРА»', short: 'КОБРА', slot: 2, cls: 'ЗАПАСНОЕ ОРУЖИЕ', caliber: '9×19 · ПОЛУАВТОМАТИЧЕСКИЙ ОГОНЬ',
    magSize: 12, reserveStart: 48, reserveMax: 108, auto: false, rpm: 430, dmg: 38,
    rangeFull: 14, rangeMin: 38, dmgMin: 0.58,
    spreadHip: 0.0095, spreadAds: 0.0026, spreadMove: 0.0065, bloom: 0.006, bloomPerShot: 0.0048, bloomMax: 0.022, bloomDecay: 0.11,
    recoilUp: 0.0185, recoilSide: 0.0062,
    adsFov: 62, adsMoveMult: 0.78, reloadTime: 1.35, equipTime: 0.4, switchOut: 0.2, switchOutTime: 0.2,
    magInAt: 0.58, boltAt: 0.82, tracerBright: 0.8,
    kickBack: 0.05, kickRot: 0.11, vmFov: 47,
    flashSize: 0.78, flashPower: 15, flashRange: 7, flashTime: 0.052,
    smokeSize: 0.34, smokeLife: 0.55, smokeOpacity: 0.11, shakeAmp: 0.08, shakeDur: 0.1,
  },
  shotgun: {
    key: 'shotgun', name: 'SG-12 «ЖНЕЦ»', short: 'ЖНЕЦ', slot: 3, cls: 'ТЯЖЁЛОЕ ОРУЖИЕ', caliber: '12×70 · КАРТЕЧЬ · ПОМПОВЫЙ',
    magSize: 6, reserveStart: 24, reserveMax: 48, auto: false, rpm: 68, dmg: 12, pellets: 9,
    rangeFull: 8, rangeMin: 26, dmgMin: 0.22,
    spreadHip: 0.052, spreadAds: 0.036, spreadMove: 0.008, bloom: 0.01, bloomPerShot: 0, bloomMax: 0.02, bloomDecay: 0.09,
    recoilUp: 0.06, recoilSide: 0.014,
    adsFov: 62, adsMoveMult: 0.72, reloadTime: 0.55, equipTime: 0.62, switchOut: 0.28, switchOutTime: 0.28,
    magInAt: 0.62, boltAt: 0.88, tracerBright: 0.9,
    kickBack: 0.14, kickRot: 0.24, vmFov: 52,
    shellReload: true, pumpTime: 0.46, pumpDelay: 0.14, pumpTravel: 0.088,
    flashSize: 1.3, flashPower: 34, flashRange: 12, flashTime: 0.07,
    smokeSize: 0.62, smokeLife: 0.8, smokeOpacity: 0.2, shakeAmp: 0.17, shakeDur: 0.17,
  },
};

export const WEAPON_ORDER = ['rifle', 'pistol', 'shotgun'];

/** Close-quarters strike available with any weapon (key V). */
export const MELEE_DEF = {
  damage: 80, range: 2.9, cone: 0.72, cooldown: 0.62,
  dur: 0.46, windup: 0.09, slash: 0.12, hitAt: 0.12, knock: 1.6,
};

const _origin = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _end = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _point = new THREE.Vector3();
const _casingPos = new THREE.Vector3();
const _casingVel = new THREE.Vector3();
const _casSpin = new THREE.Vector3();
const _ray = new THREE.Raycaster();
const UP = new THREE.Vector3(0, 1, 0);

export class WeaponSystem {
  constructor(game) {
    this.game = game;
    this.models = createWeaponModels();

    /* Viewmodel lives in its own scene so it never clips into walls and keeps
       consistent studio lighting independent from the arena. */
    this.vmScene = new THREE.Scene();
    this.vmScene.environment = game.scene.environment;
    this.vmCamera = new THREE.PerspectiveCamera(51, 16 / 9, 0.01, 12);
    this.vmScene.add(this.vmCamera);
    this.root = new THREE.Group();
    this.vmCamera.add(this.root);

    const hemi = new THREE.HemisphereLight(0xfff1de, 0x1c2026, 0.5);
    this.vmScene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff0dd, 2.3);
    key.position.set(-0.6, 0.9, 0.6);
    this.vmScene.add(key);
    const rim = new THREE.DirectionalLight(0x86aee6, 1.5);
    rim.position.set(1.0, 0.35, -0.8);
    this.vmScene.add(rim);
    const low = new THREE.DirectionalLight(0xffa458, 0.55);
    low.position.set(0.7, -0.7, 0.45);
    this.vmScene.add(low);

    this.flashTex = makeMuzzleFlashTexture();
    this.muzzles = {};
    this.rest = {};
    this._targets = [];

    for (const keyName of WEAPON_ORDER) {
      const m = this.models[keyName];
      this.root.add(m.group);
      m.group.traverse((o) => {
        if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; }
      });
      const size = keyName === 'shotgun' ? 0.3 : keyName === 'rifle' ? 0.27 : 0.19;
      const fm = new THREE.Mesh(
        new THREE.PlaneGeometry(size, size),
        new THREE.MeshBasicMaterial({
          map: this.flashTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
          depthTest: true, toneMapped: false, color: new THREE.Color(2.0, 1.35, 0.78), side: THREE.DoubleSide, fog: false,
        }),
      );
      fm.position.copy(m.muzzle);
      fm.position.z -= 0.04;
      fm.visible = false;
      fm.renderOrder = 8;
      m.group.add(fm);
      this.muzzles[keyName] = fm;
      this.rest[keyName] = {
        mag: m.mag ? m.mag.position.clone() : null,
        slide: m.slide ? m.slide.position.clone() : null,
        pump: m.pump ? m.pump.position.clone() : null,
      };
    }

    /* Melee knife shares the same viewmodel scene and is only shown mid-swing. */
    this.knife = this.models.knife || null;
    if (this.knife) {
      this.root.add(this.knife.group);
      this.knife.group.traverse((o) => {
        if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; o.receiveShadow = false; }
      });
      this.knife.group.visible = false;
    }

    this.reset();
  }

  def() { return WEAPON_DEFS[this.current]; }
  ammoState() { return this.ammo[this.current]; }
  adsMoveMult() { return lerp(1, this.def().adsMoveMult, this.adsBlend); }
  isBusy() { return this.reloading || this.switchPhase !== 0 || this.meleeActive; }

  reset() {
    this.current = 'rifle';
    this.ammo = {};
    for (const k of WEAPON_ORDER) {
      this.ammo[k] = { mag: WEAPON_DEFS[k].magSize, reserve: WEAPON_DEFS[k].reserveStart };
    }
    this.ads = false;
    this.adsBlend = 0;
    this.fireCool = 0;
    this.prevFire = true;
    this.bloom = 0;
    this.reloading = false;
    this.reloadT = 0;
    this.reloadDur = 1;
    this.reloadStage = 0;
    this.switchPhase = 0;
    this.switchT = 0;
    this.switchTarget = null;
    this.kick = 0;
    this.kickRot = 0;
    this.kickSide = 0;
    this.swayX = 0;
    this.swayY = 0;
    this.muzzleT = 0;
    this.muzzleScale = 1;
    this.sprintBlend = 0;
    this.reloadBlend = 0;
    this.slideKick = 0;
    this.idleT = 0;
    this.lastShotT = -10;
    this.autoReloadIn = 0;
    this.dryCool = 0;
    this.spreadNow = 0.01;
    this.vmFov = 51;

    // shotgun pump action
    this.pumpT = 0;
    this.pumpActive = false;
    this.pumpSound = false;

    // melee
    this.meleeActive = false;
    this.meleeT = 0;
    this.meleeCd = 0;
    this.meleeHitDone = false;
    this.meleeRecover = 0;
    this.meleeLast = null;

    for (const k of WEAPON_ORDER) {
      const m = this.models[k];
      m.group.visible = k === this.current;
      const fm = this.muzzles[k];
      if (fm) fm.visible = false;
      if (m.mag && this.rest[k].mag) { m.mag.position.copy(this.rest[k].mag); m.mag.visible = true; m.mag.rotation.x = 0; }
      if (m.slide) m.slide.position.copy(this.rest[k].slide);
      if (m.pump && this.rest[k].pump) m.pump.position.copy(this.rest[k].pump);
    }
    if (this.knife) this.knife.group.visible = false;
    this.poseModel(0, true);
  }

  /* ------------------------------------------------------------------ */
  /*  External requests (from input events)                               */
  /* ------------------------------------------------------------------ */

  tryReload() {
    if (this.switchPhase !== 0 || this.meleeActive) return false;
    const d = this.def(), a = this.ammo[this.current];
    if (this.reloading || a.mag >= d.magSize || a.reserve <= 0) return false;
    this.reloading = true;
    this.reloadT = 0;
    this.reloadDur = d.reloadTime;
    this.reloadStage = 0;
    this.autoReloadIn = 0;
    this.game.audio.reload(this.current, 0);
    return true;
  }

  queueSwitch(key) {
    if (!WEAPON_DEFS[key] || this.meleeActive) return;
    if (this.switchPhase === 0) {
      if (key === this.current) return;
      this.switchTarget = key;
      this.switchPhase = 1; // 1 = lowering, 2 = raising
      this.switchT = 0;
      this.reloading = false;
      this.reloadT = 0;
      this.ads = false;
      this.autoReloadIn = 0;
      this.pumpActive = false;
      this.pumpT = 0;
      this.game.audio.weaponSwitch();
      return;
    }
    if (this.switchPhase === 1) {
      if (key === this.current) { this.switchTarget = null; this.switchPhase = 0; this.switchT = 0; }
      else this.switchTarget = key;
      return;
    }
    // currently raising: allow chaining into a new lower
    if (key === this.current) return;
    this.switchTarget = key;
    this.switchPhase = 1;
    this.switchT = 0;
    this.reloading = false;
    this.pumpActive = false;
    this.pumpT = 0;
    this.game.audio.weaponSwitch();
  }

  /** Weapon reached by cycling dir steps (+1 next, -1 previous, 0 current). */
  cycle(dir = 1) {
    const from = this.switchPhase === 1 && this.switchTarget ? this.switchTarget : this.current;
    const n = WEAPON_ORDER.length;
    let i = WEAPON_ORDER.indexOf(from);
    if (i < 0) i = 0;
    const step = dir > 0 ? 1 : dir < 0 ? -1 : 0;
    return WEAPON_ORDER[(i + step + n) % n];
  }

  /** Which weapon a Q press should land on (next in the cycle). */
  alternateTarget() { return this.cycle(1); }

  /* ------------------------------------------------------------------ */
  /*  Melee                                                               */
  /* ------------------------------------------------------------------ */

  tryMelee() {
    const g = this.game, p = g.player;
    if (g.state !== 'playing' || p.dead || this.switchPhase !== 0 || this.meleeActive || this.meleeCd > 0) return false;
    // Swinging the knife cancels an in-progress reload.
    if (this.reloading) { this.reloading = false; this.reloadT = 0; this.reloadDur = 1; this.reloadStage = 0; }
    this.autoReloadIn = 0;
    this.meleeActive = true;
    this.meleeT = 0;
    this.meleeHitDone = false;
    this.meleeRecover = 0;
    this.meleeCd = MELEE_DEF.cooldown;
    this.meleeLast = null;
    const gun = this.models[this.current];
    gun.group.visible = false;
    this.muzzles[this.current].visible = false;
    if (this.knife) this.knife.group.visible = true;
    g.audio.meleeSwing();
    g.shake(0.04, 0.08);
    return true;
  }

  meleeStrike() {
    const g = this.game, p = g.player, cam = g.camera, M = MELEE_DEF;
    cam.getWorldDirection(_fwd);
    _origin.copy(cam.position);
    _right.set(1, 0, 0).applyQuaternion(cam.quaternion);

    const targets = this._targets;
    targets.length = 0;
    for (const e of g.enemies) {
      if (!e.alive || !e.hittable) continue;
      e.root.updateMatrixWorld(true);
      for (const m of e.model.hitMeshes) targets.push(m);
    }
    let eHit = null;
    if (targets.length) {
      _ray.set(_origin, _fwd);
      _ray.near = 0.05;
      _ray.far = M.range;
      const hits = _ray.intersectObjects(targets, false);
      if (hits.length) eHit = hits[0];
    }
    const wh = g.world.raycastWorld(_origin, _fwd, M.range + 0.4);

    let enemy = null, zone = 'torso';
    if (eHit && (!wh || eHit.distance < wh.distance + 0.25)) {
      enemy = eHit.object.userData.enemy;
      zone = eHit.object.userData.zone || 'torso';
      _point.copy(eHit.point);
    } else {
      // Aim assist: a nearby hostile just off the crosshair still catches the blade.
      let best = null, bestScore = Infinity;
      const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
      for (const e of g.enemies) {
        if (!e.alive || !e.hittable) continue;
        const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.25 + e.radius + 0.85) continue;
        const dot = (dx * fx + dz * fz) / Math.max(dist, 0.001);
        if (dot < Math.cos(M.cone)) continue;
        const score = dist - dot * 0.6;
        if (score < bestScore) { bestScore = score; best = e; }
      }
      if (best) {
        enemy = best;
        if (!best.isBoss && p.pitch > 0.14 && p.pitch < 0.7 && Math.hypot(best.pos.x - p.pos.x, best.pos.z - p.pos.z) < 2.2) zone = 'head';
        _point.copy(best.center(this._meleePoint || (this._meleePoint = new THREE.Vector3())));
        _point.y = zone === 'head' ? best.eye(new THREE.Vector3()).y : _point.y;
      }
    }

    if (enemy) {
      _dir.copy(_fwd);
      const res = enemy.takeDamage(M.damage, zone, _point, _dir);
      if (enemy.alive) {
        const kb = (enemy.isBoss ? 0.25 : M.knock * 0.85) * enemy.staggerResist;
        enemy.knock.x += _dir.x * kb;
        enemy.knock.y += _dir.z * kb;
        enemy.stagger = Math.max(enemy.stagger, 0.42 * enemy.staggerResist);
      }
      _normal.copy(_dir).negate();
      const pal = enemy.type === 'stalker' ? [1.0, 0.68, 0.28] : enemy.type === 'titan' ? [1.0, 0.52, 0.24] : [1.0, 0.8, 0.6];
      g.fx.sparksBurst(_point, _normal, (res.killed || zone === 'head') ? 18 : 12, { color: pal, speed: 5.2, cone: 0.95, life: 0.46, spread: 0.09 });
      g.fx.smokePuff(_point, { size0: 0.06, size1: 0.38, life: 0.5, opacity: 0.16, color: 0x2a2c2d, drag: 2.5 });
      const kind = res.killed ? (zone === 'head' ? 'kill head' : 'kill') : (zone === 'head' ? 'head' : 'hit');
      g.ui.hitmarker(kind);
      g.audio.hitMarker(zone === 'head');
      g.audio.meleeHit(zone === 'head');
      g.audio.impact('robot', clamp((enemy.pos.x - p.pos.x) / 12, -0.7, 0.7));
      g.shake((res.killed || zone === 'head') ? 0.16 : 0.1, 0.12);
      this.meleeLast = { hit: true, zone, killed: !!res.killed, enemy };
    } else if (wh) {
      _point.copy(wh.point);
      if (wh.face) {
        _normal.copy(wh.face.normal).transformDirection(wh.object.matrixWorld);
        if (_normal.dot(_fwd) > 0) _normal.negate();
      } else _normal.copy(_fwd).negate();
      g.fx.sparksBurst(_point, _normal, 6, { color: [1.0, 0.72, 0.38], speed: 4.3, cone: 0.78, life: 0.4, spread: 0.05 });
      g.fx.bulletHole(_point, _normal, 0.1);
      g.audio.impact('concrete', clamp(_normal.dot(_right) * 0.35, -0.5, 0.5));
      g.audio.meleeHit(false);
      g.shake(0.07, 0.1);
      this.meleeLast = { hit: false, zone: null, killed: false, enemy: null };
    } else {
      this.meleeLast = { hit: false, zone: null, killed: false, enemy: null };
    }
  }

  /* ------------------------------------------------------------------ */

  currentSpread() {
    const d = this.def(), p = this.game.player;
    const moveF = clamp(p.speedH / 5.3, 0, 1.6) * (p.onGround ? 1 : 1.9);
    let s = lerp(d.spreadHip, d.spreadAds, this.adsBlend)
      + d.spreadMove * moveF * (1 - 0.65 * this.adsBlend)
      + this.bloom * (1 - 0.5 * this.adsBlend);
    if (p.crouched) s *= 0.8;
    return s;
  }

  update(dt) {
    const g = this.game, p = g.player, cam = g.camera;
    const d = this.def();

    this.idleT += dt;
    this.fireCool = Math.max(0, this.fireCool - dt);
    this.dryCool = Math.max(0, this.dryCool - dt);
    this.meleeCd = Math.max(0, this.meleeCd - dt);
    this.bloom = Math.max(0, this.bloom - dt * (d.bloomDecay + this.bloom * 3.0));
    this.kick = damp(this.kick, 0, 17, dt);
    this.kickRot = damp(this.kickRot, 0, 15, dt);
    this.kickSide = damp(this.kickSide, 0, 15, dt);
    this.slideKick = damp(this.slideKick, 0, 26, dt);
    this.muzzleT = Math.max(0, this.muzzleT - dt);
    if (this.meleeRecover > 0) this.meleeRecover = damp(this.meleeRecover, 0, 11, dt);

    /* ---------- melee swing ---------- */
    if (this.meleeActive) {
      this.meleeT += dt;
      if (!this.meleeHitDone && this.meleeT >= MELEE_DEF.hitAt) {
        this.meleeHitDone = true;
        this.meleeStrike();
      }
      if (this.meleeT >= MELEE_DEF.dur) {
        this.meleeActive = false;
        this.meleeT = 0;
        this.meleeRecover = 1;
        if (this.knife) this.knife.group.visible = false;
        this.models[this.current].group.visible = true;
      } else {
        this.models[this.current].group.visible = false;
        this.muzzles[this.current].visible = false;
        if (this.knife) this.knife.group.visible = true;
      }
    }

    /* ---------- shotgun pump action ---------- */
    if (this.pumpActive) {
      this.pumpT += dt;
      if (!this.pumpSound && this.pumpT >= (d.pumpDelay ?? 0.14)) {
        this.pumpSound = true;
        g.audio.shotgunPump();
      }
      if (this.pumpT >= d.pumpTime) {
        this.pumpActive = false;
        this.pumpT = 0;
      }
    }

    /* ---------- weapon switching ---------- */
    if (this.switchPhase !== 0) {
      this.switchT += dt;
      if (this.switchPhase === 1) {
        if (this.switchT >= d.switchOutTime) {
          if (this.switchTarget) {
            this.models[this.current].group.visible = false;
            this.muzzles[this.current].visible = false;
            this.current = this.switchTarget;
            this.switchTarget = null;
            this.models[this.current].group.visible = true;
            const nr = this.rest[this.current];
            const nm = this.models[this.current];
            if (nm.mag && nr.mag) { nm.mag.position.copy(nr.mag); nm.mag.visible = true; nm.mag.rotation.x = 0; }
            if (nm.slide && nr.slide) nm.slide.position.copy(nr.slide);
            if (nm.pump && nr.pump) nm.pump.position.copy(nr.pump);
            this.kick = 0; this.kickRot = 0; this.kickSide = 0; this.bloom = 0;
            this.prevFire = true;
            this.switchPhase = 2;
            this.switchT = 0;
          } else {
            this.switchPhase = 0; this.switchT = 0;
          }
        }
      } else if (this.switchT >= this.def().equipTime) {
        this.switchPhase = 0; this.switchT = 0;
      }
    }

    /* ---------- ADS ---------- */
    const canAds = !this.reloading && this.switchPhase === 0 && !p.sprinting && !p.dead && !this.meleeActive;
    this.ads = !!p.input.ads && canAds;
    const adsRate = this.ads ? 16 : 13;
    this.adsBlend = clamp(damp(this.adsBlend, this.ads ? 1 : 0, adsRate, dt), 0, 1);
    p.adsBlend = this.adsBlend;

    /* ---------- reloading ---------- */
    if (this.reloading) {
      this.reloadT += dt;
      const f = this.reloadT / this.reloadDur;
      const a = this.ammo[this.current];
      const dr = this.def();
      if (dr.shellReload) {
        // Shell-by-shell loading: cycles until the magazine is full, reserve is dry or the player fires.
        if (this.reloadStage === 0 && f >= 0.15) this.reloadStage = 1;
        if (this.reloadStage === 1 && f >= dr.magInAt) {
          this.reloadStage = 2;
          if (a.mag < dr.magSize && a.reserve > 0) {
            a.mag += 1;
            a.reserve -= 1;
            g.audio.reload(this.current, 1);
          }
        }
        if (f >= 1) {
          if (a.mag < dr.magSize && a.reserve > 0 && this.reloadStage >= 2) {
            this.reloadT = 0;
            this.reloadDur = dr.reloadTime;
            this.reloadStage = 0;
          } else {
            this.reloading = false;
            this.reloadT = 0;
            this.reloadDur = 1;
            this.reloadStage = 0;
          }
        }
      } else {
        if (this.reloadStage === 0 && f >= 0.1) {
          this.reloadStage = 1;
        }
        if (this.reloadStage === 1 && f >= dr.magInAt) {
          this.reloadStage = 2;
          const need = dr.magSize - a.mag;
          const take = Math.min(need, a.reserve);
          a.mag += take;
          a.reserve -= take;
          g.audio.reload(this.current, 1);
        }
        if (this.reloadStage === 2 && f >= dr.boltAt) {
          this.reloadStage = 3;
          g.audio.reload(this.current, 2);
        }
        if (f >= 1) {
          this.reloading = false;
          this.reloadT = 0;
          this.reloadDur = 1;
          this.reloadStage = 0;
        }
      }
    } else if (this.autoReloadIn > 0) {
      this.autoReloadIn -= dt;
      if (this.autoReloadIn <= 0) {
        const a = this.ammo[this.current];
        if (a.mag <= 0 && a.reserve > 0) this.tryReload();
      }
    }

    /* ---------- firing ---------- */
    const fireHeld = !!p.input.fire && g.state === 'playing' && !p.dead;
    const trigger = d.auto ? fireHeld : (fireHeld && !this.prevFire);
    // Firing interrupts a shell-by-shell reload once at least one shell is in the tube.
    if (trigger && this.reloading && d.shellReload && this.ammo[this.current].mag > 0) {
      this.reloading = false;
      this.reloadT = 0;
      this.reloadDur = 1;
      this.reloadStage = 0;
    }
    const canFire = this.fireCool <= 0 && !this.reloading && this.switchPhase === 0 && !p.sprinting && !this.meleeActive;
    if (trigger && canFire) {
      const a = this.ammo[this.current];
      if (a.mag > 0) {
        a.mag -= 1;
        this.fireCool = 60 / d.rpm;
        this.fireShot();
        if (a.mag <= 0) this.autoReloadIn = 0.34;
      } else if (this.dryCool <= 0) {
        g.audio.dryFire();
        g.audio.emptyMag();
        this.dryCool = 0.3;
        if (a.reserve > 0) this.autoReloadIn = Math.min(this.autoReloadIn > 0 ? this.autoReloadIn : 0.12, 0.12);
        else {
          let alt = null;
          const base = WEAPON_ORDER.indexOf(this.current);
          for (let k = 1; k < WEAPON_ORDER.length; k++) {
            const kk = WEAPON_ORDER[(base + k) % WEAPON_ORDER.length];
            const aa = this.ammo[kk];
            if (aa.mag + aa.reserve > 0) { alt = kk; break; }
          }
          if (alt) g.ui.toast(`${d.short} ПУСТ · <b>${WEAPON_DEFS[alt].slot}</b> — ${WEAPON_DEFS[alt].short}`, 'bad');
        }
      }
      this.prevFire = true;
    }
    if (!fireHeld) this.prevFire = false;

    /* ---------- camera FOV + viewmodel pose ---------- */
    const adsEase = this.adsBlend * this.adsBlend * (3 - 2 * this.adsBlend);
    p.applyFov(lerp(p.baseFov, d.adsFov, adsEase) + this.sprintBlend * 2.2);

    const sprTarget = p.sprinting ? 1 : 0;
    this.sprintBlend = damp(this.sprintBlend, sprTarget, 9, dt);
    this.reloadBlend = damp(this.reloadBlend, this.reloading ? 1 : 0, 12, dt);

    this.spreadNow = this.currentSpread();
    this.poseModel(dt, false);

    // Viewmodel camera FOV: the weapon drifts up to the eye in ADS without
    // magnifying the housing too aggressively (keeps the sight picture open).
    const vmTarget = lerp(d.vmFov, d.adsFov * 0.92 + 3, adsEase) + this.sprintBlend * 2.5;
    this.vmFov = damp(this.vmFov, vmTarget, 14, dt);
    if (Math.abs(this.vmCamera.fov - this.vmFov) > 0.02) {
      this.vmCamera.fov = this.vmFov;
      this.vmCamera.updateProjectionMatrix();
    }

    // Sprinting is allowed again only when the weapon is ready next frame.
    p.sprintAllowed = !this.reloading && this.switchPhase === 0 && !this.meleeActive;
  }

  /* ------------------------------------------------------------------ */
  /*  Hitscan shot (single ray or multi-pellet buckshot)                  */
  /* ------------------------------------------------------------------ */

  fireShot() {
    const g = this.game, p = g.player, cam = g.camera, d = this.def();
    const s = g.stats;
    s.shotsFired++;

    const pellets = d.pellets || 1;
    const spread = this.currentSpread();
    const maxWorldDecals = d.pellets ? 4 : 1;
    const maxSmokes = d.pellets ? 2 : 1;
    let decals = 0, smokes = 0;

    cam.getWorldDirection(_fwd);
    _right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    _up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    _origin.copy(cam.position);

    // Muzzle in world space (viewmodel is in camera space)
    const model = this.models[this.current];
    model.group.updateMatrix();
    _muzzle.copy(model.muzzle).applyMatrix4(model.group.matrix).applyMatrix4(cam.matrixWorld);

    // Gather enemy hit meshes once per trigger pull
    const targets = this._targets;
    targets.length = 0;
    for (const e of g.enemies) {
      if (!e.alive || !e.hittable) continue;
      e.root.updateMatrixWorld(true);
      for (const m of e.model.hitMeshes) targets.push(m);
    }

    let anyEnemyHit = false, hitRank = 0, hitHead = false;
    let nearestRobot = Infinity, robotPan = 0, nearestWorld = Infinity, worldPan = 0;

    for (let pi = 0; pi < pellets; pi++) {
      // Direction with spread
      const ang = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * spread;
      _dir.copy(_fwd).addScaledVector(_right, Math.cos(ang) * rr).addScaledVector(_up, Math.sin(ang) * rr).normalize();

      // World ray
      const wh = g.world.raycastWorld(_origin, _dir, 140);

      // Enemy ray
      let eHit = null;
      if (targets.length) {
        _ray.set(_origin, _dir);
        _ray.near = 0.05;
        _ray.far = 140;
        const hits = _ray.intersectObjects(targets, false);
        if (hits.length) eHit = hits[0];
      }
      const worldDist = wh ? wh.distance : 140;

      if (eHit && eHit.distance < worldDist) {
        /* ---------- android hit ---------- */
        const enemy = eHit.object.userData.enemy;
        const zone = eHit.object.userData.zone || 'torso';
        _point.copy(eHit.point);

        const falloff = d.dmgMin + (1 - d.dmgMin) * (1 - clamp((eHit.distance - d.rangeFull) / (d.rangeMin - d.rangeFull), 0, 1));
        const res = enemy.takeDamage(d.dmg * falloff, zone, _point, _dir);
        const pal = enemy.type === 'stalker' ? [1.0, 0.68, 0.28] : enemy.type === 'titan' ? [1.0, 0.52, 0.24] : [1.0, 0.8, 0.6];
        _normal.copy(_dir).negate();
        const sparkN = d.pellets ? (zone === 'head' ? 5 : 4) : (zone === 'head' ? 10 : 7);
        g.fx.sparksBurst(_point, _normal, sparkN, { color: pal, speed: 5.6, cone: 0.92, life: 0.48, spread: 0.07 });
        if (smokes < maxSmokes) {
          smokes++;
          g.fx.smokePuff(_point, { size0: 0.07, size1: 0.36, life: 0.5, opacity: 0.16, color: 0x2a2c2d, drag: 2.6 });
        }
        anyEnemyHit = true;
        if (zone === 'head') hitHead = true;
        const rank = res && res.killed ? (zone === 'head' ? 3 : 2) : (zone === 'head' ? 1 : 0);
        if (rank >= hitRank) hitRank = rank;
        if (eHit.distance < nearestRobot) {
          nearestRobot = eHit.distance;
          robotPan = clamp((enemy.pos.x - p.pos.x) / 12, -0.7, 0.7);
        }
        g.fx.tracer(_muzzle, _point, d.tracerBright);
      } else if (wh) {
        /* ---------- world hit ---------- */
        _point.copy(wh.point);
        if (wh.face) {
          _normal.copy(wh.face.normal).transformDirection(wh.object.matrixWorld);
          if (_normal.dot(_dir) > 0) _normal.negate();
        } else {
          _normal.copy(_dir).negate();
        }
        if (decals < maxWorldDecals) {
          decals++;
          g.fx.bulletHole(_point, _normal, 0.16);
          g.fx.sparksBurst(_point, _normal, d.pellets ? 4 : 6, { color: [1.0, 0.72, 0.38], speed: 4.3, cone: 0.78, life: 0.42, spread: 0.05 });
          const sv = _casingVel.copy(_normal).multiplyScalar(0.75 + Math.random() * 0.4);
          sv.y += 0.35; sv.x += rand(0.3, -0.3); sv.z += rand(0.3, -0.3);
          if (smokes < maxSmokes) {
            smokes++;
            g.fx.smokePuff(_casingPos.copy(_point).addScaledVector(_normal, 0.04), {
              size0: 0.09, size1: 0.55, life: 0.65, opacity: 0.2, color: 0x9a958b, vel: sv, drag: 2.4,
            });
          }
        }
        if (wh.distance < nearestWorld) {
          nearestWorld = wh.distance;
          worldPan = clamp(_normal.dot(_right) * 0.35 + (wh.distance < 12 ? 0.1 : -0.05), -0.7, 0.7);
        }
        g.fx.tracer(_muzzle, _point, d.tracerBright);
      } else {
        // clean miss into the distance
        _end.copy(_origin).addScaledVector(_dir, 90);
        g.fx.tracer(_muzzle, _end, d.tracerBright);
      }
    }

    if (anyEnemyHit) {
      s.shotsHit++;
      const kind = hitRank === 3 ? 'kill head' : hitRank === 2 ? 'kill' : hitRank === 1 ? 'head' : 'hit';
      g.ui.hitmarker(kind);
      g.audio.hitMarker(hitHead);
    }
    if (nearestRobot < Infinity) g.audio.impact('robot', robotPan);
    if (nearestWorld < Infinity) g.audio.impact('concrete', worldPan);

    /* ---------- weapon feedback ---------- */
    const adsF = lerp(1, 0.66, this.adsBlend);
    const up = d.recoilUp * adsF * (p.crouched ? 0.85 : 1);
    const side = rand(d.recoilSide, -d.recoilSide) * adsF;
    p.addRecoil(up, side, 0.34);
    this.kick = Math.min(1.35, this.kick + 0.5);
    this.kickRot = Math.min(1.5, this.kickRot + 0.85);
    this.kickSide = clamp(side * 5.5, -0.25, 0.25);
    this.bloom = Math.min(d.bloomMax, this.bloom + d.bloomPerShot);
    this.slideKick = 1;
    this.muzzleT = d.flashTime;
    this.muzzleScale = 0.82 + Math.random() * 0.45;
    this.lastShotT = this.idleT;

    // Pump-action cycling starts after each shell
    if (d.pumpTime) {
      this.pumpActive = true;
      this.pumpT = 0;
      this.pumpSound = false;
    }

    // Muzzle flash plane
    const fm = this.muzzles[this.current];
    fm.rotation.z = Math.random() * Math.PI * 2;
    const fs = this.muzzleScale * d.flashSize;
    fm.scale.set(fs * (0.85 + Math.random() * 0.35), fs, fs);
    fm.visible = true;

    // Light + smoke + casing
    g.fx.flash(_muzzle, d.flashPower, 0xffb060, d.flashTime + 0.02, d.flashRange);
    g.fx.smokePuff(_muzzle, {
      size0: 0.05, size1: d.smokeSize, life: d.smokeLife, opacity: d.smokeOpacity, color: 0xbdb8ad,
      vel: _casingVel.copy(_fwd).multiplyScalar(0.45).addScaledVector(_up, 0.22), drag: 3,
    });

    _casingPos.copy(model.eject).applyMatrix4(model.group.matrix).applyMatrix4(cam.matrixWorld);
    _casingVel.copy(_right).multiplyScalar(rand(3.1, 2.0))
      .addScaledVector(_up, rand(2.5, 1.6))
      .addScaledVector(_fwd, rand(0.5, -0.3));
    _casSpin.set(rand(26, 12), rand(22, 8), rand(24, 10));
    g.fx.casing(_casingPos, _casingVel, _casSpin);

    g.audio.playerShot(this.current);
    g.shake(d.shakeAmp, d.shakeDur);
  }

  /* ------------------------------------------------------------------ */
  /*  Viewmodel animation                                                 */
  /* ------------------------------------------------------------------ */

  poseModel(dt, snap) {
    const g = this.game, p = g.player, d = this.def();
    const model = this.models[this.current];
    const group = model.group;
    const a = this.adsBlend;
    const ae = a * a * (3 - 2 * a);

    // Mouse sway targets come from accumulated look deltas.
    const mdx = p.mouseDX, mdy = p.mouseDY;
    p.mouseDX = 0; p.mouseDY = 0;
    if (dt > 0) {
      const sw = 1 - 0.72 * ae;
      const tsx = clamp(-mdx * 0.0011, -0.055, 0.055) * sw;
      const tsy = clamp(mdy * 0.0011, -0.045, 0.045) * sw;
      this.swayX = damp(this.swayX, tsx, 11, dt);
      this.swayY = damp(this.swayY, tsy, 11, dt);
    }

    if (snap) {
      group.position.copy(model.hipPos);
      group.rotation.copy(model.hipRot);
      group.updateMatrix();
      if (this.knife) { this.knife.group.visible = false; this.poseKnife(0); }
      return;
    }

    let px = lerp(model.hipPos.x, model.adsPos.x, ae);
    let py = lerp(model.hipPos.y, model.adsPos.y, ae);
    let pz = lerp(model.hipPos.z, model.adsPos.z, ae);
    let rx = lerp(model.hipRot.x, model.adsRot.x, ae);
    let ry = lerp(model.hipRot.y, model.adsRot.y, ae);
    let rz = lerp(model.hipRot.z, model.adsRot.z, ae);

    // Idle breathing (fades in ADS)
    const quiet = 1 - 0.72 * ae;
    const breath = Math.sin(this.idleT * 1.55);
    py += breath * 0.0034 * quiet;
    rx += Math.sin(this.idleT * 1.1 + 0.6) * 0.0038 * quiet;
    ry += Math.sin(this.idleT * 0.82) * 0.0032 * quiet;

    // Movement bob
    const bw = p.bobAmt * (1 - 0.84 * ae);
    const bobX = Math.sin(p.bobPhase) * 0.011 * bw * (1 + this.sprintBlend * 0.5);
    const bobY = -Math.abs(Math.cos(p.bobPhase)) * 0.010 * bw;
    px += bobX;
    py += bobY - p.landDip * 0.35;

    // Look sway
    px += this.swayX * 0.26;
    py -= this.swayY * 0.22;
    ry += this.swayX * 1.5;
    rx += this.swayY * 1.35;
    rz += -this.swayX * 0.9;

    // Sprint carry pose
    const sb = this.sprintBlend;
    px += -0.05 * sb;
    py += -0.05 * sb;
    pz += 0.02 * sb;
    rx += -0.2 * sb;
    ry += 0.44 * sb;
    rz += 0.17 * sb;

    // Recoil kick
    pz += this.kick * d.kickBack * (1 - 0.3 * ae);
    rx -= this.kickRot * d.kickRot * (1 - 0.45 * ae);
    ry += this.kickSide * 0.16;
    py += this.kick * 0.012;

    // Shotgun pump cycling nudges the whole gun slightly
    if (this.pumpActive && d.pumpTime) {
      const pp = clamp(this.pumpT / d.pumpTime, 0, 1);
      const pk = Math.sin(clamp((pp - 0.04) / 0.92, 0, 1) * Math.PI);
      py += pk * 0.008 * (1 - 0.5 * ae);
      rz += pk * 0.025 * (1 - 0.5 * ae);
      rx += pk * 0.02 * (1 - 0.5 * ae);
    }

    // Reload pose
    if (this.reloadBlend > 0.001) {
      const f = clamp(this.reloadT / Math.max(0.01, this.reloadDur), 0, 1);
      const e = Math.sin(Math.min(1, f * 1.03) * Math.PI) * this.reloadBlend;
      const dip = Math.sin(f * Math.PI * 2);
      if (d.shellReload) {
        // keep the loading port tilted up toward the camera while feeding shells
        const load = 0.72 + 0.28 * (1 - f);
        px += 0.03 * e * load;
        py += (-0.07 - 0.015 * dip) * e * load;
        pz += 0.02 * e;
        rx += (0.24 + 0.035 * dip) * e * load;
        ry += -0.2 * e * load;
        rz += (0.36 + 0.04 * dip) * e * load;
      } else {
        px += 0.028 * e;
        py += (-0.075 - 0.02 * dip) * e;
        pz += 0.02 * e;
        rx += (0.18 + 0.05 * dip) * e;
        ry += -0.16 * e;
        rz += (0.32 + 0.05 * dip) * e;
      }
    }

    // Switch pose (lower / raise)
    if (this.switchPhase !== 0) {
      const dur = this.switchPhase === 1 ? d.switchOutTime : d.equipTime;
      let e = clamp(this.switchT / Math.max(0.01, dur), 0, 1);
      if (this.switchPhase === 2) e = 1 - e;
      e = e * e * (3 - 2 * e);
      py -= 0.36 * e;
      rx -= 0.62 * e;
      ry += 0.2 * e;
      rz += 0.1 * e;
      px += 0.02 * e;
    }

    // Melee recovery: the gun comes back up from below after the slash
    if (this.meleeRecover > 0.001) {
      const e = this.meleeRecover * this.meleeRecover * (3 - 2 * this.meleeRecover);
      py -= 0.3 * e;
      px += 0.04 * e;
      rx -= 0.55 * e;
      ry += 0.26 * e;
      rz += 0.12 * e;
    }

    group.position.set(px, py, pz);
    group.rotation.set(rx, ry, rz);
    group.updateMatrix();

    /* ----- magazine / slide / pump animation ----- */
    const rest = this.rest[this.current];
    if (model.mag && rest.mag) {
      if (this.reloading && !d.shellReload) {
        const f = clamp(this.reloadT / Math.max(0.01, this.reloadDur), 0, 1);
        if (f < 0.11) {
          model.mag.visible = true;
          model.mag.position.copy(rest.mag);
        } else if (f < 0.34) {
          const k = (f - 0.11) / 0.23;
          const e = k * k;
          model.mag.visible = true;
          model.mag.position.set(rest.mag.x, rest.mag.y - 0.5 * e, rest.mag.z - 0.03 * e);
          model.mag.rotation.x = 0.35 * e;
        } else if (f < 0.5) {
          model.mag.visible = false;
        } else if (f < 0.72) {
          const k = (f - 0.5) / 0.22;
          const e = 1 - (1 - k) * (1 - k);
          model.mag.visible = true;
          model.mag.position.set(rest.mag.x, rest.mag.y - 0.5 * (1 - e), rest.mag.z - 0.03 * (1 - e));
          model.mag.rotation.x = 0.35 * (1 - e);
        } else {
          model.mag.visible = true;
          model.mag.position.copy(rest.mag);
          model.mag.rotation.x = 0;
        }
      } else {
        model.mag.visible = true;
        model.mag.position.copy(rest.mag);
        model.mag.rotation.x = 0;
      }
    }
    if (model.slide && rest.slide) {
      let z = rest.slide.z + 0.042 * this.slideKick;
      if (this.reloading && !d.shellReload) {
        const f = clamp(this.reloadT / Math.max(0.01, this.reloadDur), 0, 1);
        if (f > 0.8 && f < 0.92) z = rest.slide.z + 0.042;
      }
      model.slide.position.set(rest.slide.x, rest.slide.y, z);
    }
    if (model.pump && rest.pump) {
      if (this.pumpActive && d.pumpTime) {
        const pp = clamp(this.pumpT / d.pumpTime, 0, 1);
        const pk = Math.sin(clamp((pp - 0.04) / 0.92, 0, 1) * Math.PI);
        model.pump.position.set(rest.pump.x, rest.pump.y, rest.pump.z + pk * (d.pumpTravel ?? 0.085));
      } else {
        model.pump.position.copy(rest.pump);
      }
    }

    /* ----- muzzle flash lifetime ----- */
    const fm = this.muzzles[this.current];
    if (fm) {
      if (this.muzzleT > 0) {
        fm.visible = true;
        const k = clamp(this.muzzleT / (d.flashTime || 0.052), 0, 1);
        fm.material.opacity = Math.min(1, 0.35 + k * 0.9);
      } else if (fm.visible) {
        fm.visible = false;
      }
    }

    /* ----- melee knife ----- */
    if (this.knife) {
      if (this.meleeActive) {
        this.knife.group.visible = true;
        this.poseKnife(this.meleeT);
      } else {
        this.knife.group.visible = false;
      }
    }
  }

  poseKnife(t) {
    const k = this.knife;
    if (!k) return;
    const D = MELEE_DEF;
    const g = k.group;
    // Rest pose: right hand at the lower-right, blade angled up-left across the view.
    let px = 0.24, py = -0.14, pz = -0.40;
    let rx = 0.35, ry = 0.75, rz = 0.55;

    // subtle sway
    px += this.swayX * 0.3;
    py -= this.swayY * 0.25;

    const smooth = (v) => { const c = clamp(v, 0, 1); return c * c * (3 - 2 * c); };
    const wind = D.windup, slashEnd = wind + D.slash;
    if (t < wind) {
      // short pull-back toward the right shoulder
      const e = smooth(t / wind);
      px += 0.08 * e; py += 0.06 * e; pz += 0.05 * e;
      rx += 0.12 * e; ry -= 0.18 * e; rz -= 0.15 * e;
    } else if (t < slashEnd) {
      // fast diagonal cut from right to left
      const e = 1 - Math.pow(1 - clamp((t - wind) / D.slash, 0, 1), 2.2);
      px += lerp(0.08, -0.40, e); py += lerp(0.06, -0.06, e); pz += lerp(0.05, -0.12, e);
      rx += lerp(0.12, -0.30, e); ry += lerp(-0.18, -0.22, e); rz += lerp(-0.15, 0.32, e);
    } else {
      // return to the ready position
      const e = smooth((t - slashEnd) / Math.max(0.01, D.dur - slashEnd));
      px += lerp(-0.40, 0, e); py += lerp(-0.06, 0, e); pz += lerp(-0.12, 0.03, e);
      rx += lerp(-0.30, 0, e); ry += lerp(-0.22, 0, e); rz += lerp(0.32, 0, e);
    }
    g.position.set(px, py, pz);
    g.rotation.set(rx, ry, rz);
  }

  setAspect(aspect) {
    this.vmCamera.aspect = aspect;
    this.vmCamera.updateProjectionMatrix();
  }

  /** Draws the first-person weapon on top of the finished post-processed frame. */
  renderVM(renderer) {
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(this.vmScene, this.vmCamera);
    renderer.autoClear = true;
  }
}

void UP;
