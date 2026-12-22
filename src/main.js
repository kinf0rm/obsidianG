import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildWorld } from './world.js';
import { FX } from './fx.js';
import { AudioEngine } from './audio.js';
import { createPost } from './post.js';
import { Player } from './player.js';
import { WeaponSystem, WEAPON_DEFS } from './weaponSystem.js';
import { Enemy } from './enemies.js';
import { UI } from './ui.js';
import { clamp, damp, formatTime, pointSegmentDistance, rand } from './utils.js';
import { makeGlowTexture } from './textures.js';

/* ------------------------------------------------------------------ */
/*  Wave definitions                                                    */
/* ------------------------------------------------------------------ */

const WAVES = [
  { title: 'ВОЛНА 1', sub: 'ПЕРЕХВАТ // ШТУРМОВЫЕ ШАССИ', raider: 6, stalker: 0, titan: 0, maxAlive: 4, interval: 1.15, intro: 2.3, spawnDelay: 1.2 },
  { title: 'ВОЛНА 2', sub: 'ПЕРЕХВАТ // БЕГУНЫ В СЕКТОРЕ', raider: 6, stalker: 3, titan: 0, maxAlive: 5, interval: 1.0, intro: 2.5, spawnDelay: 0.8 },
  { title: 'ВОЛНА 3', sub: 'ПЕРЕХВАТ // СМЕШАННАЯ ГРУППА', raider: 6, stalker: 5, titan: 0, maxAlive: 5, interval: 0.95, intro: 2.5, spawnDelay: 0.8 },
  { title: 'ВОЛНА 4', sub: 'ПЕРЕХВАТ // ПЛОТНЫЙ ЗАСЛОН', raider: 5, stalker: 7, titan: 0, maxAlive: 6, interval: 0.9, intro: 2.5, spawnDelay: 0.8 },
  { title: 'ВОЛНА 5', sub: 'ТЯЖЁЛОЕ ШАССИ // ЛИКВИДИРОВАТЬ', raider: 4, stalker: 4, titan: 1, maxAlive: 6, interval: 1.0, intro: 3.2, spawnDelay: 1.0 },
];

function buildQueue(w) {
  const q = [];
  const r = [], s = [];
  for (let i = 0; i < w.raider; i++) r.push('raider');
  for (let i = 0; i < w.stalker; i++) s.push('stalker');
  if (w.titan) q.push('titan');
  // Interleave so both archetypes stay in play (stalkers arrive in the second half)
  while (r.length || s.length) {
    if (r.length) q.push(r.shift());
    if (s.length && (q.length % 2 === 1 || !r.length)) q.push(s.shift());
    if (r.length && s.length && q.length % 3 === 0) q.push(s.shift());
  }
  return q;
}

/* ------------------------------------------------------------------ */
/*  Pickup models (built once, cloned per drop)                         */
/* ------------------------------------------------------------------ */

function rboxMesh(mat, w, h, d, r, x, y, z) {
  const m = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, Math.min(w, h, d) * 0.45)), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  return m;
}

function makePickupTemplate(kind, glowTex) {
  const g = new THREE.Group();
  const glowMat = new THREE.SpriteMaterial({
    map: glowTex, color: kind === 'medkit' ? 0x66ffa8 : 0xffb43a, blending: THREE.AdditiveBlending,
    transparent: true, opacity: 0.34, depthWrite: false, toneMapped: false,
  });
  const glow = new THREE.Sprite(glowMat);
  glow.scale.setScalar(1.5);
  glow.position.y = 0.02;
  g.add(glow);

  if (kind === 'medkit') {
    const body = new THREE.MeshStandardMaterial({ color: 0xd6d2c2, roughness: 0.55, metalness: 0.12, envMapIntensity: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x232624, roughness: 0.6, metalness: 0.35, envMapIntensity: 0.8 });
    const red = new THREE.MeshStandardMaterial({ color: 0x3a0806, emissive: 0xff3a26, emissiveIntensity: 2.8, roughness: 0.4 });
    const bodyMesh = rboxMesh(body, 0.34, 0.23, 0.2, 0.035, 0, 0, 0);
    g.add(bodyMesh);
    g.add(rboxMesh(dark, 0.352, 0.04, 0.212, 0.012, 0, 0.082, 0));
    g.add(rboxMesh(dark, 0.14, 0.032, 0.045, 0.01, 0, 0.135, 0));
    for (const sz of [1, -1]) {
      const z = sz * 0.102;
      g.add(rboxMesh(red, 0.13, 0.038, 0.012, 0.004, 0, 0.0, z));
      g.add(rboxMesh(red, 0.038, 0.13, 0.012, 0.004, 0, 0.0, z));
    }
  } else {
    const olive = new THREE.MeshStandardMaterial({ color: 0x4c4c2b, roughness: 0.56, metalness: 0.32, envMapIntensity: 0.85 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24261a, roughness: 0.6, metalness: 0.35, envMapIntensity: 0.8 });
    const amber = new THREE.MeshStandardMaterial({ color: 0x3a2406, emissive: 0xffae2c, emissiveIntensity: 2.7, roughness: 0.4 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc79a45, roughness: 0.3, metalness: 1.0, envMapIntensity: 1.3 });
    g.add(rboxMesh(olive, 0.36, 0.22, 0.2, 0.03, 0, 0, 0));
    g.add(rboxMesh(dark, 0.372, 0.036, 0.212, 0.012, 0, 0.086, 0));
    for (const sz of [1, -1]) {
      g.add(rboxMesh(amber, 0.21, 0.046, 0.012, 0.004, 0, -0.012, sz * 0.102));
    }
    for (let i = 0; i < 4; i++) {
      g.add(rboxMesh(brass, 0.042, 0.052, 0.042, 0.014, -0.105 + i * 0.07, 0.128, -0.045));
    }
    g.add(rboxMesh(dark, 0.2, 0.03, 0.04, 0.01, 0, 0.125, 0.06));
  }
  return g;
}

const _pv = new THREE.Vector3();
const _pn = new THREE.Vector3();
const _pc = new THREE.Vector3();
const _ph = new THREE.Vector3();

/* ================================================================== */

class Game {
  constructor() {
    this.WAVES = WAVES;
    this.canvas = document.getElementById('scene');
    const params = new URLSearchParams(location.search);
    this.debugLock = params.has('debug');
    this.forceLowFx = params.has('lowfx');

    /* ---------- renderer ---------- */
    const renderer = new THREE.WebGLRenderer({
      canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false, alpha: false,
    });
    this.renderer = renderer;
    let rname = '';
    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      rname = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    } catch { /* ignore */ }
    this.isSoftwareGL = /swiftshader|llvmpipe|software|basic render/i.test(rname);
    this.lowFx = this.forceLowFx || this.isSoftwareGL;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.lowFx ? 1 : 1.6);

    renderer.setPixelRatio(this.dpr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.autoClear = true;

    /* ---------- scene ---------- */
    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(0x05080a);
    scene.fog = new THREE.FogExp2(0x070b0f, 0.02);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new RoomEnvironment();
    const envRT = pmrem.fromScene(envScene, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.36;
    if (envScene.dispose) envScene.dispose();
    pmrem.dispose();

    const camera = (this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.045, 170));
    camera.rotation.order = 'YXZ';
    scene.add(camera);

    /* ---------- systems ---------- */
    this.audio = new AudioEngine();
    this.world = buildWorld(scene);
    this.fx = new FX(scene);
    this.player = new Player(this);
    this.weapon = new WeaponSystem(this);
    this.weapon.setAspect(window.innerWidth / window.innerHeight);
    this.ui = new UI(this);

    this.post = createPost(renderer, scene, camera, window.innerWidth, window.innerHeight, this.dpr, { lowFx: this.lowFx });

    this.time = 0;
    this.clockTime = 0;
    this.menuT = 0;
    this.state = 'menu';
    this.pointerLocked = false;
    this.freeLook = false;
    this.muted = false;
    this.enemies = [];
    this.pickups = [];
    this.lastGate = -1;
    this.glows = [];
    this.damagePulse = 0;
    this.waveIndex = 0;
    this.waveDef = null;
    this.wavePhase = 'idle';
    this.waveTimer = 0;
    this.waveStatusText = 'ОЖИДАНИЕ';
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.flowT = 0;
    this.flowPX = 999; this.flowPZ = 999;
    this.stats = this.freshStats();
    this.deathTimer = 0;
    this.victoryT = 0;
    this.endShown = false;

    this.glowTex = makeGlowTexture(64, 0.12, 1);
    this.pickupTemplates = { medkit: makePickupTemplate('medkit', this.glowTex), ammo: makePickupTemplate('ammo', this.glowTex) };

    this.initProjectiles();
    this.bindInput();
    this.bindButtons();
  }

  freshStats() {
    return { score: 0, kills: 0, headshots: 0, shotsFired: 0, shotsHit: 0, time: 0, damageTaken: 0, wavesCleared: 0 };
  }

  /* ================================================================ */
  /*  Projectiles                                                      */
  /* ================================================================ */

  initProjectiles() {
    this.projGeo = new THREE.SphereGeometry(0.055, 8, 6);
    this.projectiles = [];
    for (let i = 0; i < 28; i++) {
      const group = new THREE.Group();
      const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 0.85, 0.35), toneMapped: false, fog: false });
      const core = new THREE.Mesh(this.projGeo, coreMat);
      const haloMat = new THREE.SpriteMaterial({
        map: this.glowTex, color: 0xff6a2a, blending: THREE.AdditiveBlending, transparent: true,
        opacity: 0.95, depthWrite: false, toneMapped: false, fog: false,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.scale.setScalar(0.62);
      group.add(core);
      group.add(halo);
      group.visible = false;
      this.scene.add(group);
      this.projectiles.push({
        active: false, group, coreMat, haloMat, pos: new THREE.Vector3(), prev: new THREE.Vector3(),
        vel: new THREE.Vector3(), speed: 0, dmg: 0, life: 0, kind: 'raider', owner: null, radius: 0.07,
      });
    }
    this.projCursor = 0;
  }

  spawnEnemyProjectile(origin, dir, dmg, speed, kind, owner) {
    let p = null;
    for (let k = 0; k < this.projectiles.length; k++) {
      const q = this.projectiles[(this.projCursor + k) % this.projectiles.length];
      if (!q.active) {
        p = q;
        this.projCursor = (this.projCursor + k + 1) % this.projectiles.length;
        break;
      }
    }
    if (!p) return;
    p.active = true;
    p.pos.copy(origin);
    p.prev.copy(origin);
    p.vel.copy(dir).normalize();
    p.speed = speed;
    p.dmg = dmg;
    p.life = 5.0;
    p.kind = kind;
    p.owner = owner;
    const titan = kind === 'titan';
    p.coreMat.color.setRGB(titan ? 3.4 : 2.8, titan ? 1.5 : 0.82, titan ? 0.5 : 0.32);
    p.haloMat.color.set(titan ? 0xff8a3a : 0xff5826);
    p.radius = titan ? 0.1 : 0.07;
    p.group.position.copy(origin);
    p.group.visible = true;
    const halo = p.group.children[1];
    halo.scale.setScalar(titan ? 0.95 : 0.62);
    p.group.children[0].scale.setScalar(titan ? 1.4 : 1.0);
  }

  killProjectile(p) {
    p.active = false;
    p.group.visible = false;
  }

  updateProjectiles(dt) {
    const P = this.player, world = this.world, fx = this.fx;
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { this.killProjectile(p); continue; }
      p.prev.copy(p.pos);
      const step = p.speed * dt;
      p.pos.addScaledVector(p.vel, step);

      const wh = world.raycastWorld(p.prev, p.vel, step + 0.05);
      if (wh) {
        _pv.copy(p.prev).addScaledVector(p.vel, Math.max(0, wh.distance));
        const col = p.kind === 'titan' ? [1.0, 0.58, 0.24] : [1.0, 0.46, 0.22];
        fx.sparksBurst(_pv, _pn.copy(p.vel).negate(), 7, { color: col, speed: 4.2, cone: 0.95, life: 0.38, spread: 0.05 });
        fx.smokePuff(_pv, { size0: 0.06, size1: 0.45, life: 0.55, opacity: 0.18, color: 0x5a544c, drag: 2.4 });
        fx.flash(_pv, 8, 0xff7a3a, 0.08, 6);
        this.killProjectile(p);
        continue;
      }

      // Player: two stacked spheres (torso + head) tested against the travelled segment.
      const feetY = P.pos.y;
      _pc.set(P.pos.x, feetY + (P.crouched ? 0.68 : 1.06), P.pos.z);
      _ph.set(P.pos.x, feetY + P.eye - 0.06, P.pos.z);
      const dBody = pointSegmentDistance(_pc, p.prev, p.pos);
      const dHead = P.eye > 0.85 ? pointSegmentDistance(_ph, p.prev, p.pos) : 99;
      if (dBody < P.radius * 0.86 + p.radius || dHead < 0.2 + p.radius) {
        const hitPoint = dBody < dHead ? _pc : _ph;
        fx.sparksBurst(hitPoint, _pn.copy(p.vel).negate(), 9, { color: [1.0, 0.42, 0.22], speed: 4.6, cone: 1.0, life: 0.42, spread: 0.14 });
        fx.flash(hitPoint, 10, 0xff5a30, 0.08, 6);
        this.killProjectile(p);
        this.damagePlayer(p.dmg, p.prev, p.owner);
        continue;
      }

      if (p.pos.y < 0.035) {
        _pv.set(p.pos.x, 0.04, p.pos.z);
        fx.sparksBurst(_pv, _pn.set(0, 1, 0), 6, { color: [1, 0.5, 0.24], speed: 3.6, cone: 1.0, life: 0.35, spread: 0.06 });
        this.killProjectile(p);
        continue;
      }
      p.group.position.copy(p.pos);
    }
  }

  /* ================================================================ */
  /*  Player damage / death                                            */
  /* ================================================================ */

  damagePlayer(amount, fromPos, source) {
    if (this.state !== 'playing') return;
    const P = this.player;
    if (P.dead || P.god || P.invuln > 0) return;
    const dmg = Math.max(1, Math.round(amount * 0.82)); // armored vest absorbs ~18%
    P.hp -= dmg;
    P.invuln = 0.06;
    P.lastDamageT = this.time;
    this.stats.damageTaken += dmg;
    this.damagePulse = Math.min(1.2, this.damagePulse + 0.32 + dmg * 0.022);
    P.shakeAmp = Math.min(1.25, Math.max(P.shakeAmp, 0.32 + dmg * 0.03));
    P.shakeT = 0;
    this.audio.playerHit();
    this.ui.flashDamage();
    if (P.hp <= 0) {
      P.hp = 0;
      this.onPlayerDeath();
    }
    void fromPos; void source;
  }

  onPlayerDeath() {
    if (this.state !== 'playing') return;
    const P = this.player;
    P.dead = true;
    P.deadT = 0;
    P.input.fire = false;
    P.input.ads = false;
    P.keys.clear();
    P.sprinting = false;
    this.state = 'dead';
    this.deathTimer = 0;
    this.endShown = false;
    this.damagePulse = 1.1;
    this.audio.setAmbientLevel(0.25);
    this.ui.el.scopeVignette.style.opacity = '0';
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  onVictory() {
    if (this.state !== 'playing') return;
    this.state = 'victory';
    this.victoryT = 0;
    this.endShown = false;
    const P = this.player;
    P.input.fire = false;
    P.input.ads = false;
    P.keys.clear();
    P.sprinting = false;
    this.audio.setAmbientLevel(0.3);
    this.audio.waveClear();
    this.ui.el.scopeVignette.style.opacity = '0';
    this.ui.el.hud.classList.add('hidden');
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /* ================================================================ */
  /*  Enemy callbacks                                                  */
  /* ================================================================ */

  onEnemyKilled(enemy, zone, dir) {
    if (this.state !== 'playing') return;
    const head = zone === 'head';
    const s = this.stats;
    const gained = enemy.def.score + (head ? 25 : 0);
    s.score += gained;
    s.kills += 1;
    if (head) s.headshots += 1;

    this.ui.killFeed(enemy.def.name, gained, head, enemy.isBoss);
    this.audio.kill();

    const center = enemy.center(new THREE.Vector3());
    const scale = enemy.isBoss ? 1.9 : enemy.type === 'stalker' ? 0.55 : 0.8;
    const col = enemy.type === 'titan' ? [1.0, 0.5, 0.2] : enemy.type === 'stalker' ? [1.0, 0.68, 0.25] : [1.0, 0.74, 0.46];
    this.fx.explosion(center, { scale, color: col });
    this.fx.sparksBurst(center, new THREE.Vector3(0, 1, 0), enemy.isBoss ? 48 : 12, {
      color: col, speed: enemy.isBoss ? 9.5 : 5.2, cone: 1.25, life: 0.85, spread: enemy.isBoss ? 1.0 : 0.5,
    });
    const pan = clamp((enemy.pos.x - this.player.pos.x) / 15, -0.8, 0.8);
    this.audio.explosion(pan, enemy.isBoss);
    this.shake(enemy.isBoss ? 1.15 : 0.22, enemy.isBoss ? 0.9 : 0.3);

    if (enemy.isBoss) {
      if (enemy.laser) enemy.laser.visible = false;
      this.ui.toast('<b>ТИТАН</b> НЕЙТРАЛИЗОВАН', 'good');
    }
    this.dropLoot(enemy);
    void dir;
  }

  onEnemyRemoved(enemy) {
    enemy.removeFromScene();
    const i = this.enemies.indexOf(enemy);
    if (i >= 0) this.enemies.splice(i, 1);
  }

  /* ================================================================ */
  /*  Pickups                                                          */
  /* ================================================================ */

  spawnPickup(kind, x, z) {
    if (this.pickups.length >= 12) return;
    const tmp = { x, z };
    this.world.resolveCircle(tmp, 0.32);
    const group = this.pickupTemplates[kind].clone(true);
    group.position.set(tmp.x, 0.62, tmp.z);
    this.scene.add(group);
    const p = {
      kind, x: tmp.x, z: tmp.z, group, t: 0, life: 45, seed: Math.random() * 6.28,
      glow: group.children[0],
    };
    this.pickups.push(p);
  }

  removePickupAt(i, poof = true) {
    const p = this.pickups[i];
    if (!p) return;
    if (poof) {
      this.fx.sparksBurst(new THREE.Vector3(p.x, 0.7, p.z), new THREE.Vector3(0, 1, 0), 8, {
        color: p.kind === 'medkit' ? [0.45, 1.0, 0.68] : [1.0, 0.72, 0.28], speed: 2.6, cone: 1.3, life: 0.45, spread: 0.3,
      });
    }
    this.scene.remove(p.group);
    this.pickups.splice(i, 1);
  }

  updatePickups(dt, time) {
    const P = this.player;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.life -= dt;
      p.t += dt;
      if (p.life <= 0) { this.removePickupAt(i, false); continue; }
      const g = p.group;
      const bob = Math.sin(time * 2.1 + p.seed) * 0.07;
      g.position.set(p.x, 0.6 + bob, p.z);
      g.rotation.y = time * 1.25 + p.seed;
      g.visible = p.life > 7 || Math.sin(time * 16 + p.seed) > -0.35;
      const pulse = 1.55 + Math.sin(time * 3.4 + p.seed) * 0.22;
      p.glow.scale.set(pulse, pulse, 1);

      if (P.dead) continue;
      const dx = p.x - P.pos.x, dz = p.z - P.pos.z;
      if (dx * dx + dz * dz > 1.22 * 1.22 || P.pos.y > 0.85) continue;

      if (p.kind === 'medkit') {
        if (P.hp >= P.maxHp - 0.5) continue;
        const heal = Math.min(35, P.maxHp - P.hp);
        P.hp += heal;
        this.audio.pickup(true);
        this.ui.toast(`<b>+${Math.round(heal)}</b> ЗДОРОВЬЯ · АПТЕЧКА`, 'good');
        this.removePickupAt(i);
      } else {
        const am = this.weapon.ammo;
        const addR = Math.min(45, WEAPON_DEFS.rifle.reserveMax - am.rifle.reserve);
        const addP = Math.min(15, WEAPON_DEFS.pistol.reserveMax - am.pistol.reserve);
        const addS = Math.min(6, WEAPON_DEFS.shotgun.reserveMax - am.shotgun.reserve);
        if (addR <= 0 && addP <= 0 && addS <= 0) continue;
        am.rifle.reserve += addR;
        am.pistol.reserve += addP;
        am.shotgun.reserve += addS;
        this.audio.pickup(false);
        const parts = [];
        if (addR > 0) parts.push(`AR-7 <b>+${addR}</b>`);
        if (addP > 0) parts.push(`P-9 <b>+${addP}</b>`);
        if (addS > 0) parts.push(`SG-12 <b>+${addS}</b>`);
        this.ui.toast(`БОЕПРИПАСЫ · ${parts.join(' · ')}`, 'good');
        this.removePickupAt(i);
      }
    }
  }

  ammoLow() {
    const a = this.weapon.ammo;
    const r = a.rifle.mag + a.rifle.reserve, p = a.pistol.mag + a.pistol.reserve;
    const s = a.shotgun.mag + a.shotgun.reserve;
    return r < 42 || (r + p) < 22 || (r + p + s) < 36 || s < 4;
  }

  dropLoot(enemy) {
    const x = enemy.pos.x, z = enemy.pos.z;
    if (enemy.isBoss) {
      this.spawnPickup('medkit', x + 0.9, z + 0.4);
      this.spawnPickup('ammo', x - 0.9, z + 0.3);
      this.spawnPickup('ammo', x, z - 0.9);
      this.spawnPickup('medkit', x + 0.1, z + 1.1);
      return;
    }
    const lowHp = this.player.hp < 55;
    let medP = enemy.type === 'stalker' ? 0.14 : 0.21;
    if (lowHp) medP += 0.18;
    let ammoP = 0.5;
    if (this.ammoLow()) ammoP += 0.3;
    if (Math.random() < medP) this.spawnPickup('medkit', x + rand(0.4, -0.4), z + rand(0.4, -0.4));
    if (Math.random() < ammoP) this.spawnPickup('ammo', x + rand(0.4, -0.4), z + rand(0.4, -0.4));
  }

  /* ================================================================ */
  /*  Waves                                                            */
  /* ================================================================ */

  countAlive() {
    let n = 0;
    for (const e of this.enemies) if (e.alive) n++;
    return n;
  }

  enemiesRemaining() {
    return this.countAlive() + this.spawnQueue.length;
  }

  startWave(index) {
    this.waveIndex = index;
    const w = WAVES[index - 1];
    this.waveDef = w;
    this.spawnQueue = buildQueue(w);
    this.wavePhase = 'intro';
    this.waveTimer = w.intro;
    this.spawnTimer = w.spawnDelay;
    this.waveStatusText = index === 5 ? 'УГРОЗА ВЫСШЕГО КЛАССА' : 'ПОДГОТОВКА К ВЫСАДКЕ';
    const last = index >= WAVES.length;
    this.ui.announce(
      last ? `УГРОЗА ВЫСШЕГО КЛАССА // ВОЛНА ${index} ИЗ ${WAVES.length}` : `СЕКТОР B-07 // ВОЛНА ${index} ИЗ ${WAVES.length}`,
      w.title, w.sub, last,
    );
    if (last) this.audio.alarm(); else this.audio.ui();
  }

  chooseGate(type) {
    const gs = this.world.gates, P = this.player.pos;
    let best = 0, bestScore = -1e9;
    for (let i = 0; i < gs.length; i++) {
      if (type === 'titan' && i > 1) continue;
      const g = gs[i];
      const dist = Math.hypot(g.x - P.x, g.z - P.z);
      let score = Math.min(dist, 24) * 0.5 + Math.random() * 4;
      if (i === this.lastGate) score -= 8;
      if (dist < 7) score -= 14;
      for (const e of this.enemies) {
        if (e.alive && Math.hypot(e.pos.x - g.x, e.pos.z - g.z) < 2.6) { score -= 5; break; }
      }
      if (score > bestScore) { bestScore = score; best = i; }
    }
    return best;
  }

  spawnEnemy(type) {
    const gi = this.chooseGate(type);
    const g = this.world.gates[gi];
    const x = g.x + rand(0.3, -0.3), z = g.z + rand(0.3, -0.3);
    const e = new Enemy(this, type, x, z, this.waveIndex);
    this.enemies.push(e);
    this.world.triggerGate(gi);
    this.lastGate = gi;

    const P = this.player.pos;
    const dir = new THREE.Vector3(P.x - g.x, 0, P.z - g.z).normalize();
    const gp = new THREE.Vector3(g.x, 1.5, g.z);
    this.fx.flash(gp, 26, 0xff4a26, 0.4, 12);
    this.fx.smokePuff(new THREE.Vector3(g.x, 0.4, g.z), { size0: 0.4, size1: 1.9, life: 1.1, opacity: 0.26, color: 0x7a746a, vel: new THREE.Vector3(dir.x * 1.4, 0.5, dir.z * 1.4), drag: 1.8 });

    if (type === 'titan') {
      this.ui.announce('ТЯЖЁЛАЯ ЦЕЛЬ // ПРОТОТИП', 'ТИТАН', 'ЛИКВИДИРОВАТЬ · КРИТИЧЕСКАЯ УГРОЗА', true);
      this.audio.alarm();
      this.audio.explosion(0, true);
      this.shake(0.6, 0.9);
    }
  }

  waveCleared() {
    const last = this.waveIndex >= WAVES.length;
    this.stats.wavesCleared = this.waveIndex;
    const bonus = 100 * this.waveIndex;
    this.stats.score += bonus;
    this.ui.toast(`<b>+${bonus}</b> ЗА ЗАЧИЩЕНИЕ ВОЛНЫ`, 'good');
    // Field repair between waves
    const P = this.player;
    if (P.hp < P.maxHp) {
      const heal = Math.min(15, P.maxHp - P.hp);
      P.hp += heal;
      this.ui.toast(`<b>+${Math.round(heal)}</b> ЗДОРОВЬЯ · ЭКСПРЕСС-РЕМОНТ`, 'good');
    }
    this.wavePhase = 'cleared';
    this.waveTimer = last ? 2.9 : 3.2;
    this.waveStatusText = 'СЕКТОР ЗАЧИЩЕН';
    this.ui.announce(
      last ? 'ПРОТОКОЛ ВЫПОЛНЕН' : `ВОЛНА ${this.waveIndex} ИЗ ${WAVES.length} // ЗАЧИЩЕНО`,
      last ? 'СЕКТОР ЗАЧИЩЕН' : 'ВОЛНА ОТБИТА',
      last ? 'ТЯЖЁЛОЕ ШАССИ «ТИТАН» НЕЙТРАЛИЗОВАНО' : 'ПЕРЕДЫШКА · СЛЕДУЮЩАЯ ГРУППА УЖЕ НА ПОДХОДЕ',
      false,
    );
    this.audio.waveClear();
  }

  updateWave(dt) {
    const w = this.waveDef;
    if (!w) return;
    const alive = this.countAlive();

    if (this.wavePhase === 'intro') {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.wavePhase = 'spawning';
        this.waveStatusText = 'ПРОТИВНИК В СЕКТОРЕ';
        this.spawnTimer = 0;
      } else if (this.waveTimer < w.intro - 0.9) {
        this.waveStatusText = 'ВЫСАДКА ПРОТИВНИКА';
      }
    } else if (this.wavePhase === 'spawning') {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && (alive < w.maxAlive || alive === 0)) {
        const type = this.spawnQueue.shift();
        if (type) {
          this.spawnEnemy(type);
          this.spawnTimer = w.interval * (0.8 + Math.random() * 0.5);
        }
        if (!this.spawnQueue.length) {
          this.wavePhase = 'fighting';
          this.waveStatusText = 'ЗАЧИСТИТЕ СЕКТОР';
        }
      }
    } else if (this.wavePhase === 'fighting') {
      if (alive === 0) this.waveCleared();
    } else if (this.wavePhase === 'cleared') {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        if (this.waveIndex >= WAVES.length) this.onVictory();
        else this.startWave(this.waveIndex + 1);
      }
    }
  }

  /* ================================================================ */
  /*  State transitions                                                */
  /* ================================================================ */

  clearField() {
    for (const e of this.enemies) if (!e.removed) e.removeFromScene();
    this.enemies.length = 0;
    while (this.pickups.length) this.removePickupAt(this.pickups.length - 1, false);
    for (const p of this.projectiles) this.killProjectile(p);
  }

  resetRun() {
    this.clearField();
    this.fx.reset();
    for (const g of this.world.gates) g.flash = 0;
    this.player.reset();
    this.weapon.reset();
    this.stats = this.freshStats();
    this.time = 0;
    this.damagePulse = 0;
    this.waveIndex = 0;
    this.waveDef = null;
    this.wavePhase = 'idle';
    this.waveTimer = 0;
    this.waveStatusText = 'ОЖИДАНИЕ';
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.lastGate = -1;
    this.deathTimer = 0;
    this.victoryT = 0;
    this.endShown = false;
    this.flowT = 0;
    this.flowPX = 999; this.flowPZ = 999;
    this.world.computeFlow(this.player.pos.x, this.player.pos.z);
    this.ui.cache = {};
    this.ui.damageFlash = 0;
    this.ui.el.damageFx.style.opacity = '0';
    this.ui.el.lowHp.style.opacity = '0';
    this.ui.el.scopeVignette.style.opacity = '0';
  }

  requestLock(attempt = 0) {
    if (this.debugLock) return;
    if (this.state !== 'playing') return;
    clearTimeout(this._lockTimer);
    try {
      const res = this.canvas.requestPointerLock();
      if (res && res.catch) res.catch(() => this.onLockError(attempt));
    } catch { this.onLockError(attempt); }
  }

  onLockError(attempt = 0) {
    if (this.state !== 'playing' || this.freeLook) return;
    // Browsers enforce a short cooldown after Esc releases the cursor; retry
    // before falling back to the lock-free look mode.
    if (attempt < 2 && !this.pointerLocked) {
      clearTimeout(this._lockTimer);
      this._lockTimer = setTimeout(() => {
        if (this.state === 'playing' && !this.pointerLocked) this.requestLock(attempt + 1);
      }, attempt === 0 ? 280 : 650);
      return;
    }
    this.freeLook = true;
    this.ui.toast('ЗАХВАТ КУРСОРА НЕДОСТУПЕН · РЕЖИМ СВОБОДНОГО ОБЗОРА (ESC — ПАУЗА)', 'bad');
  }

  startGame() {
    this.audio.init();
    this.audio.setVolume(this.muted ? 0 : this.ui.vol);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.resetRun();
    this.state = 'playing';
    this.lastT = performance.now();
    this.ui.showScreen('playing');
    this.ui.syncVolumeSliders();
    this.audio.setAmbientLevel(0.55);
    this.audio.ui();
    this.requestLock();
    this.startWave(1);
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    const P = this.player;
    P.input.fire = false;
    P.input.ads = false;
    P.keys.clear();
    P.sprintBlocked = false;
    P.sprinting = false;
    this.weapon.ads = false;
    this.weapon.prevFire = true;
    this.ui.showScreen('paused');
    this.audio.setAmbientLevel(0.1);
    this.audio.ui();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.audio.init();
    this.audio.setAmbientLevel(0.55);
    this.audio.ui();
    const P = this.player;
    P.input.fire = false;
    P.input.ads = false;
    P.keys.clear();
    this.weapon.prevFire = true;
    this.state = 'playing';
    this.lastT = performance.now();
    this.ui.showScreen('playing');
    this.requestLock();
  }

  toMenu() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.clearField();
    this.fx.reset();
    this.player.reset();
    this.weapon.reset();
    this.stats = this.freshStats();
    this.waveIndex = 0;
    this.waveDef = null;
    this.wavePhase = 'idle';
    this.spawnQueue = [];
    this.state = 'menu';
    this.ui.cache = {};
    this.ui.damageFlash = 0;
    this.ui.el.damageFx.style.opacity = '0';
    this.ui.el.lowHp.style.opacity = '0';
    this.ui.el.scopeVignette.style.opacity = '0';
    this.ui.showScreen('menu');
    this.audio.setAmbientLevel(0.34);
  }

  toggleMute() {
    this.muted = !this.muted;
    this.audio.init();
    this.audio.setVolume(this.muted ? 0 : this.ui.vol);
    this.ui.toast(this.muted ? 'ЗВУК ВЫКЛЮЧЕН' : 'ЗВУК ВКЛЮЧЁН');
  }

  shake(amp, dur = 0.2) {
    const P = this.player;
    if (amp >= P.shakeAmp * 0.6) {
      P.shakeAmp = Math.min(1.5, Math.max(P.shakeAmp, amp));
      P.shakeDur = dur;
    }
  }

  /* ================================================================ */
  /*  Input                                                            */
  /* ================================================================ */

  setFire(down) {
    const P = this.player;
    P.input.fire = down;
    if (down) P.sprintBlocked = true;
    else P.sprintBlocked = false;
  }

  bindInput() {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      if (code === 'KeyM' && !e.repeat) { this.toggleMute(); return; }

      if (this.state === 'paused') {
        if (code === 'Escape' && !e.repeat) this.resume();
        return;
      }
      if (this.state !== 'playing') return;

      if (code === 'Escape') {
        if (!this.pointerLocked || this.debugLock) this.pause();
        return;
      }
      if (code === 'Space' || code === 'Tab' || code === 'AltLeft') e.preventDefault();
      if (e.repeat) return;
      const P = this.player;
      P.keys.add(code);
      if (code === 'Space') P.jump();
      else if (code === 'KeyC') { P.crouchToggle = !P.crouchToggle; if (!P.crouchToggle && P.crouched) P.crouched = false; }
      else if (code === 'KeyR') this.weapon.tryReload();
      else if (code === 'Digit1') this.weapon.queueSwitch('rifle');
      else if (code === 'Digit2') this.weapon.queueSwitch('pistol');
      else if (code === 'Digit3') this.weapon.queueSwitch('shotgun');
      else if (code === 'KeyQ') this.weapon.queueSwitch(this.weapon.alternateTarget());
      else if (code === 'KeyV') this.weapon.tryMelee();
      else if (code === 'KeyP') this.pause();
    });

    window.addEventListener('keyup', (e) => {
      this.player.keys.delete(e.code);
    });

    const onMouseDown = (e) => {
      if (this.state !== 'playing') return;
      if (e.button === 0) { this.setFire(true); }
      else if (e.button === 2) { this.player.input.ads = true; }
    };
    const onMouseUp = (e) => {
      if (e.button === 0) this.player.input.fire = false;
      else if (e.button === 2) this.player.input.ads = false;
    };
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('contextmenu', (e) => e.preventDefault());

    window.addEventListener('mousemove', (e) => {
      if (this.state !== 'playing' || this.debugLock) return;
      if (!this.pointerLocked && !this.freeLook) return;
      const dx = e.movementX || 0, dy = e.movementY || 0;
      if (dx || dy) this.player.look(dx, dy);
    });

    window.addEventListener('wheel', (e) => {
      if (this.state !== 'playing' || e.deltaY === 0) return;
      this.weapon.queueSwitch(this.weapon.cycle(e.deltaY > 0 ? 1 : -1));
    }, { passive: true });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (this.pointerLocked) {
        this.freeLook = false;
      } else if (this.state === 'playing' && !this.debugLock && !this.freeLook) {
        this.pause();
      }
      if (!this.pointerLocked) {
        this.player.input.fire = false;
        this.player.input.ads = false;
        this.player.sprintBlocked = false;
      }
    });
    document.addEventListener('pointerlockerror', () => this.onLockError());

    window.addEventListener('blur', () => {
      this.player.keys.clear();
      this.player.input.fire = false;
      this.player.input.ads = false;
      this.player.sprintBlocked = false;
    });

    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing' && !this.debugLock) this.pause();
    });

    window.addEventListener('resize', () => this.onResize());
  }

  bindButtons() {
    const click = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', (e) => { e.preventDefault(); fn(); });
    };
    click('btn-start', () => this.startGame());
    click('btn-resume', () => this.resume());
    click('btn-restart-pause', () => this.startGame());
    click('btn-menu-pause', () => this.toMenu());
    click('btn-again', () => this.startGame());
    click('btn-menu-end', () => this.toMenu());
  }

  onResize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, this.lowFx ? 1 : 1.6);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h, this.dpr);
    this.weapon.setAspect(w / h);
  }

  /* ================================================================ */
  /*  Frame update                                                     */
  /* ================================================================ */

  updatePlaying(dt) {
    this.time += dt;
    this.stats.time += dt;
    const P = this.player, cam = this.camera, w = this.weapon;

    // Navigation flow field follows the player (throttled by time / movement)
    this.flowT -= dt;
    const moved = Math.hypot(this.flowPX - P.pos.x, this.flowPZ - P.pos.z);
    if (this.flowT <= 0 || moved > 1.2) {
      this.world.computeFlow(P.pos.x, P.pos.z);
      this.flowT = 0.28;
      this.flowPX = P.pos.x; this.flowPZ = P.pos.z;
    }

    P.updateMovement(dt);
    this.updateWave(dt);

    const list = this.enemies.slice();
    for (const e of list) {
      if (!e.removed) e.update(dt, this.time);
    }

    this.updateProjectiles(dt);
    this.updatePickups(dt, this.time);

    // Viewmodel & world camera
    P.applyCamera(dt);
    w.update(dt);

    this.fx.update(dt);
    this.world.update(dt, this.time);

    // Post-processing uniforms
    this.damagePulse = damp(this.damagePulse, 0, 3.4, dt);
    const u = this.post.grade.uniforms;
    u.uTime.value = this.clockTime;
    u.uDamage.value = clamp(this.damagePulse, 0, 1);
    u.uLowHp.value = clamp(1 - P.hp / 35, 0, 1);
    u.uFlash.value = 0;

    this.ui.update(dt, this.time);
    this.audio.update(dt, true);
    void cam;
  }

  updateMenu(dt) {
    this.menuT += dt;
    const t = this.menuT;
    const cam = this.camera;
    cam.position.set(1.15 + Math.sin(t * 0.08) * 1.5, 1.8 + Math.sin(t * 0.13) * 0.06, 11.2);
    cam.rotation.set(0.03 + Math.sin(t * 0.11) * 0.012, -0.07 + Math.sin(t * 0.07) * 0.1, Math.sin(t * 0.09) * 0.008);
    if (Math.abs(cam.fov - 68) > 0.01) { cam.fov = 68; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
    this.world.update(dt, this.clockTime);
    this.fx.update(dt);
    this.post.grade.uniforms.uTime.value = this.clockTime;
    this.post.grade.uniforms.uDamage.value = 0;
    this.post.grade.uniforms.uLowHp.value = 0;
    this.audio.update(dt, false);
  }

  updateDead(dt) {
    this.player.deadT += dt;
    this.player.applyCamera(dt);
    this.fx.update(dt * 0.35);
    this.world.update(dt, this.clockTime);
    this.ui.updateEffects(dt);
    const u = this.post.grade.uniforms;
    u.uTime.value = this.clockTime;
    u.uDamage.value = clamp(0.25 + this.damagePulse * 0.8, 0, 1);
    u.uLowHp.value = 0;
    this.deathTimer += dt;
    if (this.deathTimer > 1.35 && !this.endShown) {
      this.endShown = true;
      this.ui.el.damageFx.style.opacity = '0';
      this.ui.el.lowHp.style.opacity = '0';
      this.ui.showEnd('lose', this.stats);
    }
  }

  updateVictory(dt) {
    this.victoryT += dt;
    const P = this.player;
    P.pitch = damp(P.pitch, 0.02, 1.6, dt);
    P.yaw = damp(P.yaw, 0, 0.8, dt);
    P.recoil.x = damp(P.recoil.x, 0, 4, dt);
    P.recoil.y = damp(P.recoil.y, 0, 4, dt);
    P.shakeAmp = damp(P.shakeAmp, 0, 3, dt);
    P.applyCamera(dt);
    this.weapon.adsBlend = damp(this.weapon.adsBlend, 0, 8, dt);
    P.applyFov(damp(P.fov, 74, 3, dt));
    this.fx.update(dt * 0.4);
    this.world.update(dt, this.clockTime);
    this.ui.updateEffects(dt);
    const u = this.post.grade.uniforms;
    u.uTime.value = this.clockTime;
    u.uDamage.value = 0;
    u.uLowHp.value = 0;
    if (this.victoryT > 1.7 && !this.endShown) {
      this.endShown = true;
      this.ui.showEnd('win', this.stats);
    }
  }

  render() {
    this.post.render();
    if (this.state === 'playing' || this.state === 'paused') this.weapon.renderVM(this.renderer);
  }

  frame(dt) {
    this.clockTime += dt;
    switch (this.state) {
      case 'playing': this.updatePlaying(dt); break;
      case 'menu': this.updateMenu(dt); break;
      case 'dead': this.updateDead(dt); break;
      case 'victory': this.updateVictory(dt); break;
      case 'paused':
      default:
        this.post.grade.uniforms.uTime.value = this.clockTime;
        break;
    }
    this.render();
  }

  loop(now) {
    if (!this._running) return;
    let dt = (now - this.lastT) / 1000;
    if (!(dt > 0)) dt = 0.0001;
    if (dt > 0.05) dt = 0.05;
    this.lastT = now;
    try {
      this.frame(dt);
    } catch (err) {
      console.error(err);
      if (!this._errShown) {
        this._errShown = true;
        showFatal(err);
      }
      return;
    }
    requestAnimationFrame((t) => this.loop(t));
  }

  start() {
    this._running = true;
    this.lastT = performance.now();
    this.ui.showScreen('menu');
    this.world.computeFlow(this.player.pos.x, this.player.pos.z);
    this.updateMenu(0);
    requestAnimationFrame((t) => this.loop(t));
  }
}

/* ------------------------------------------------------------------ */
/*  Debug / automation API (also handy for tinkering in the console)    */
/* ------------------------------------------------------------------ */

function createDebug(game) {
  return {
    game,
    get state() { return game.state; },
    get player() { return game.player; },
    get weapon() { return game.weapon; },
    get stats() { return game.stats; },
    get enemies() { return game.enemies; },
    start: () => game.startGame(),
    pause: () => game.pause(),
    resume: () => game.resume(),
    toMenu: () => game.toMenu(),
    look: (dx, dy) => game.player.look(dx, dy),
    aimAt: (x, y, z) => {
      const cam = game.camera;
      const dx = x - cam.position.x, dy = y - cam.position.y, dz = z - cam.position.z;
      game.player.yaw = Math.atan2(-dx, -dz);
      game.player.pitch = Math.atan2(dy, Math.hypot(dx, dz));
    },
    key: (code, down = true) => {
      if (down) {
        game.player.keys.add(code);
        if (code === 'Space') game.player.jump();
      } else game.player.keys.delete(code);
    },
    fire: (down = true) => game.setFire(down),
    ads: (down = true) => { game.player.input.ads = down; },
    reload: () => game.weapon.tryReload(),
    melee: () => game.weapon.tryMelee(),
    switchTo: (k) => game.weapon.queueSwitch(k),
    spawn: (type, gateIdx) => {
      if (typeof gateIdx === 'number') {
        const g = game.world.gates[gateIdx];
        const e = new Enemy(game, type, g.x, g.z, Math.max(1, game.waveIndex));
        game.enemies.push(e);
        return e;
      }
      game.spawnEnemy(type);
      return game.enemies[game.enemies.length - 1];
    },
    spawnAt: (type, x, z, face) => {
      const e = new Enemy(game, type, x, z, Math.max(1, game.waveIndex));
      if (face === 'player') e.root.rotation.y = Math.atan2(game.player.pos.x - x, game.player.pos.z - z);
      game.enemies.push(e);
      return e;
    },
    damage: (n) => game.damagePlayer(n, null, null),
    killAll: () => {
      for (const e of game.enemies.slice()) {
        if (e.alive) e.takeDamage(1e6, 'torso', e.center(new THREE.Vector3()), new THREE.Vector3(0, 0, -1));
      }
    },
    endWave: () => { game.killAll(); game.spawnQueue.length = 0; game.spawnTimer = 0; },
    skip: (sec = 1) => { game.waveTimer = Math.min(game.waveTimer, 0.01); game.spawnTimer = Math.min(game.spawnTimer, 0.01); void sec; },
    forceVictory: () => game.onVictory(),
    setGod: (on) => { game.player.god = on; },
    giveAmmo: (n = 999) => {
      const a = game.weapon.ammo;
      for (const k of Object.keys(WEAPON_DEFS)) a[k].reserve = Math.min(WEAPON_DEFS[k].reserveMax, a[k].reserve + n);
    },
  };
}

/* ------------------------------------------------------------------ */
/*  Startup                                                          */
/* ------------------------------------------------------------------ */

function showFatal(err) {
  const fatal = document.getElementById('fatal');
  const txt = document.getElementById('fatal-text');
  const boot = document.getElementById('boot');
  if (boot) boot.classList.add('done');
  if (fatal) fatal.classList.remove('hidden');
  if (txt) txt.textContent = String((err && err.stack) || err || 'Неизвестная ошибка');
}

function boot() {
  try {
    const game = new Game();
    window.__shooter = createDebug(game);
    window.__game = game;
    game.start();
  } catch (err) {
    console.error(err);
    showFatal(err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(() => setTimeout(boot, 20)));
} else {
  requestAnimationFrame(() => setTimeout(boot, 20));
}

void formatTime;
