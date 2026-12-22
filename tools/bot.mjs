import { chromium } from 'playwright-core';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

/* An in-page bot that plays a full run with real rules (no cheats) to validate
   the whole wave pipeline and give a rough idea of difficulty. */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'shots');
fs.mkdirSync(shots, { recursive: true });
const url = pathToFileURL(path.join(root, 'index.html')).href + '?debug=1';
const maxMs = Number(process.argv[2] || 300000);

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => { const t = m.text(); if (!/DevTools/.test(t)) logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.stack || e.message}`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (fn, arg) => page.evaluate(fn, arg);
const shot = async (name) => { await page.screenshot({ path: path.join(shots, name + '.png') }); console.log('  shot', name); };

await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__shooter, null, { timeout: 60000 });
await sleep(800);
await page.click('#btn-start');
await sleep(400);

await ev(() => {
  const s = window.__shooter, g = s.game;
  const P = g.player, W = s.weapon;
  const st = {
    target: null, aiT: 0, strafeT: 0, strafeDir: 1, fireHoldT: 0, restT: 0, tapT: 0,
    noiseT: 0, errY: 0, errP: 0, reactT: 0, movingToPickup: null, jumpT: 2, shots: 0,
    skipPick: new Set(), stuckT: 0, stuckGoal: null,
  };
  st.on = true;
  window.__bot = st;
  const rnd = (a, b) => a + Math.random() * (b - a);

  function los(e) {
    const from = { x: P.pos.x, y: P.pos.y + P.eye, z: P.pos.z };
    const to = { x: e.pos.x, y: 1.2 * e.def.scale, z: e.pos.z };
    return g.world.hasLOS(from, to);
  }

  function pickTarget() {
    let best = null, bestD = 1e9;
    for (const e of g.enemies) {
      if (!e.alive || !e.hittable || e.state !== 'active') continue;
      const d = Math.hypot(e.pos.x - P.pos.x, e.pos.z - P.pos.z);
      const visible = los(e);
      const score = d + (visible ? 0 : 30) + (e.type === 'stalker' ? -2.5 : 0) + (e.isBoss ? 6 : 0);
      if (score < bestD) { bestD = score; best = e; }
    }
    return best;
  }

  function pickGoal() {
    const needMed = P.hp < 88, rifleAmmo = W.ammo.rifle.mag + W.ammo.rifle.reserve, pistolAmmo = W.ammo.pistol.mag + W.ammo.pistol.reserve, shotgunRes = W.ammo.shotgun.reserve;
    const needAmmo = rifleAmmo < 110 || pistolAmmo < 30 || shotgunRes < 12;
    let best = null, bestD = 1e9;
    for (const p of g.pickups) {
      if (p.life < 3) continue;
      if (p.kind === 'medkit' && !needMed) continue;
      if (p.kind === 'ammo' && !needAmmo) continue;
      if (st.skipPick.has(p)) continue;
      const d = Math.hypot(p.x - P.pos.x, p.z - P.pos.z);
      if (d < bestD) { bestD = d; best = p; }
    }
    return best;
  }

  function setYawPitch(desYaw, desPitch, rate, dt) {
    let dy = desYaw - P.yaw;
    while (dy > Math.PI) dy -= Math.PI * 2;
    while (dy < -Math.PI) dy += Math.PI * 2;
    const k = 1 - Math.exp(-rate * dt);
    P.yaw += dy * k;
    P.pitch += (desPitch - P.pitch) * k;
  }

  function clearMove() { for (const c of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) P.keys.delete(c); }
  function key(c, on) { if (on) P.keys.add(c); else P.keys.delete(c); }

  let last = performance.now();
  st.timer = setInterval(() => {
    const now = performance.now();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (g.state !== 'playing' || !st.on) { clearMove(); g.setFire(false); return; }

    st.aiT -= dt; st.strafeT -= dt; st.noiseT -= dt; st.reactT -= dt; st.jumpT -= dt;
    if (st.aiT <= 0) {
      st.aiT = 0.12;
      const t = pickTarget();
      if (t !== st.target) { st.target = t; st.reactT = rnd(0.16, 0.3); st.fireHoldT = 0; }
    }
    if (st.noiseT <= 0) {
      st.noiseT = rnd(0.3, 0.55);
      st.errY = rnd(-0.013, 0.013); st.errP = rnd(-0.009, 0.009);
    }
    if (st.strafeT <= 0) {
      st.strafeT = rnd(0.45, 1.05);
      st.strafeDir = Math.random() < 0.5 ? 1 : -1;
    }

    const t = st.target;
    const valid = t && t.alive && t.hittable && g.enemies.includes(t);
    if (!valid) st.target = null;

    // dry weapon -> next one in the cycle that still has ammo (pistol before shotgun)
    if (!W.isBusy()) {
      const cur = W.ammo[W.current];
      if (cur.mag + cur.reserve === 0) {
        for (const k of ['rifle', 'pistol', 'shotgun']) {
          const a = W.ammo[k];
          if (k !== W.current && a.mag + a.reserve > 0) { s.switchTo(k); break; }
        }
      }
    }

    const goal = pickGoal();
    clearMove();
    let wantFire = false, wantAds = false;

    const collectMode = !valid && (!!goal || g.wavePhase === 'cleared' || g.wavePhase === 'intro');
    if (valid) {
      const head = (t.type === 'stalker' || t.type === 'raider') && Math.hypot(t.pos.x - P.pos.x, t.pos.z - P.pos.z) < 17;
      const ay = (head ? 1.8 : 1.2) * t.def.scale;
      const cx = P.pos.x, cy = P.pos.y + P.eye, cz = P.pos.z;
      const dx = t.pos.x - cx, dz = t.pos.z - cz;
      const horiz = Math.hypot(dx, dz);
      const desYaw = Math.atan2(-dx, -dz) + st.errY;
      const desPitch = Math.atan2(ay - cy, horiz) + st.errP;
      setYawPitch(desYaw, desPitch, 13, dt);

      const d = horiz;
      const vis = los(t);
      wantAds = d > 4.5 && !W.reloading;

      // aim error check for trigger discipline
      const yawErrRaw = desYaw - P.yaw;
      const curYawErr = Math.abs(Math.atan2(Math.sin(yawErrRaw), Math.cos(yawErrRaw))), curPitchErr = Math.abs(desPitch - P.pitch);
      const aimed = curYawErr < 0.035 && curPitchErr < 0.04;

      // keep a comfortable distance and strafe; hold still for accurate bursts in the open
      if (d > 10) key('KeyW', true);
      else if (d < 5.5) key('KeyS', true);
      if (!(vis && aimed && d > 5)) key(st.strafeDir > 0 ? 'KeyD' : 'KeyA', true);
      if (aimed && st.reactT <= 0 && !W.isBusy()) {
        if (W.current === 'rifle') {
          st.restT -= dt;
          if (st.restT <= 0) {
            st.fireHoldT += dt;
            wantFire = true;
            if (st.fireHoldT > 0.34) { st.fireHoldT = 0; st.restT = 0.16; wantFire = false; }
          }
        } else {
          st.fireHoldT += dt;
          if (st.fireHoldT >= 0.24) { st.fireHoldT = 0; wantFire = true; }
        }
      }
    } else if (collectMode) {
      // no fight: walk to a needed pickup, otherwise toward the arena centre
      let gx = 0, gz = 7.5, label = 'center';
      if (goal) { gx = goal.x; gz = goal.z; label = goal.kind; }
      const dx = gx - P.pos.x, dz = gz - P.pos.z;
      const d = Math.hypot(dx, dz);
      st.movingToPickup = label;
      // give up on a pickup we cannot reach
      const gd = Math.hypot(gx - P.pos.x, gz - P.pos.z);
      if (goal && st.stuckGoal === goal && gd > 0.9) {
        st.stuckT += dt;
        if (st.stuckT > 1.4) { st.skipPick.add(goal); st.stuckT = 0; st.stuckGoal = null; }
      } else { st.stuckGoal = goal; st.stuckT = 0; }
      if (d > 0.5) {
        setYawPitch(Math.atan2(-dx, -dz), -0.05, 8, dt);
        key('KeyW', true);
      }
      // top up magazine during lulls
      const a = W.ammo[W.current];
      if (!W.isBusy() && a.mag < (W.current === 'rifle' ? 20 : 7) && a.reserve > 0) s.reload();
    }

    // Jump over nothing in particular when strafing in combat (dodges shots)
    if (valid && st.jumpT <= 0 && P.onGround) { P.jump(); st.jumpT = rnd(1.4, 3.0); }

    g.setFire(wantFire);
    s.ads(wantAds);
  }, 30);
});

const t0 = Date.now();
let lastLine = '';
let shot5 = false, shot61 = false;
let done = false;
while (!done && Date.now() - t0 < maxMs) {
  await sleep(1000);
  const info = await ev(() => {
    const s = window.__shooter, g = s.game, W = s.weapon, b = window.__bot;
    let boss = null;
    for (const e of g.enemies) if (e.isBoss) boss = e;
    return {
      t: +g.time.toFixed(1), state: s.state, wave: g.waveIndex, phase: g.wavePhase, rem: g.enemiesRemaining(),
      hp: Math.round(g.player.hp), pos: [+g.player.pos.x.toFixed(1), +g.player.pos.z.toFixed(1)],
      kills: s.stats.kills, hs: s.stats.headshots, shots: s.stats.shotsFired, hits: s.stats.shotsHit,
      score: s.stats.score, weapon: W.current, mag: W.ammo[W.current].mag, res: W.ammo[W.current].reserve,
      rres: W.ammo.rifle.reserve, pres: W.ammo.pistol.reserve, sres: W.ammo.shotgun.reserve, reloading: W.reloading, busy: W.isBusy(),
      target: b.target ? b.target.type : null, go: b.movingToPickup, pickups: g.pickups.length,
      boss: boss ? Math.round(boss.hp) : null, wavesCleared: s.stats.wavesCleared, endShown: g.endShown,
      act: g.enemies.filter((e) => e.alive && e.state === 'active').length, q: g.spawnQueue.length,
    };
  });
  const line = `t=${info.t} w${info.wave}/${info.phase} rem=${info.rem} hp=${info.hp} kills=${info.kills} hs=${info.hs} acc=${info.shots ? Math.round(100 * info.hits / info.shots) : 0}% ${info.weapon} ${info.mag}/${info.res} (r${info.rres} p${info.pres} s${info.sres}) pick=${info.pickups} boss=${info.boss} pos=${info.pos}`;
  if (line !== lastLine) { console.log(line); lastLine = line; }
  if (info.phase === 'intro' && info.wave >= 5 && !shot5) { shot5 = true; await shot('60-bot-wave5'); }
  if (info.state === 'dead' || info.state === 'victory') { done = true; break; }
  if (info.phase === 'cleared' && info.wavesCleared >= 5 && !shot61) { shot61 = true; }
}
if (!done) console.log('TIMEOUT: run did not finish in', maxMs, 'ms');
await sleep(3200);
await shot('61-bot-final');

const final = await ev(() => {
  const s = window.__shooter, g = s.game;
  window.__bot.on = false;
  return {
    state: s.state, time: +g.time.toFixed(1), stats: { ...s.stats }, endShown: g.endShown,
    endTitle: document.getElementById('end-title').textContent,
    endVisible: !document.getElementById('end').classList.contains('hidden'),
    rating: document.getElementById('end-rating').textContent,
  };
});
await sleep(300);
await shot('62-bot-end');
console.log('FINAL', JSON.stringify(final));
console.log('console:', logs.slice(0, 15).join(' | ') || 'clean');
await browser.close();
