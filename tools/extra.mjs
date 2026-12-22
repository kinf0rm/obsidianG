import { chromium } from 'playwright-core';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'shots');
fs.mkdirSync(shots, { recursive: true });
const base = pathToFileURL(path.join(root, 'index.html')).href;
const only = process.argv[2] || 'all';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, label, extra = '') => {
  if (!cond) { failures++; console.log('  FAIL:', label, extra); } else console.log('  ok:', label, extra);
};

async function open(query, viewport = { width: 1600, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const logs = [];
  page.on('console', (m) => { const t = m.text(); if (!/DevTools/.test(t)) logs.push(`[${m.type()}] ${t}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.stack || e.message}`));
  page.on('dialog', (d) => d.dismiss());
  await page.goto(base + query, { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.__shooter, null, { timeout: 60000 });
  await sleep(900);
  const shot = async (name) => { await page.screenshot({ path: path.join(shots, name + '.png') }); console.log('  shot', name); };
  const ev = (fn, arg) => page.evaluate(fn, arg);
  return { ctx, page, logs, shot, ev };
}

/* ------------------------------------------------------------------ */
if (only === 'all' || only === 'titan') {
  console.log('\n== titan + pickups ==');
  const { ctx, page, logs, shot, ev } = await open('?debug=1');
  await page.click('#btn-start');
  await sleep(400);
  await ev(() => {
    const s = window.__shooter, g = s.game;
    g.spawnQueue.length = 0;
    for (const e of g.enemies.slice()) g.onEnemyRemoved(e);
    g.wavePhase = 'idle';
    g.player.hp = 42;
    g.spawnPickup('medkit', -0.35, 9.6);
    g.spawnPickup('ammo', 0.45, 9.6);
    s.aimAt(0.05, 0.7, 9.6);
  });
  await sleep(500);
  await shot('40-pickups');
  const pick = await ev(async () => {
    const s = window.__shooter, g = s.game;
    const before = { hp: g.player.hp, rifleRes: s.weapon.ammo.rifle.reserve, pistolRes: s.weapon.ammo.pistol.reserve, shotgunRes: s.weapon.ammo.shotgun.reserve, pickups: g.pickups.length };
    g.player.pos.x = 0.05; g.player.pos.z = 10.0;
    await new Promise((r) => setTimeout(r, 500));
    return { before, after: { hp: g.player.hp, rifleRes: s.weapon.ammo.rifle.reserve, pistolRes: s.weapon.ammo.pistol.reserve, shotgunRes: s.weapon.ammo.shotgun.reserve, pickups: g.pickups.length } };
  });
  console.log('  pickup:', JSON.stringify(pick));
  check(pick.after.hp === 77 && pick.after.pickups === 0, 'medkit + ammo collected');
  check(pick.after.rifleRes - pick.before.rifleRes === 45 && pick.after.pistolRes - pick.before.pistolRes === 15 && pick.after.shotgunRes - pick.before.shotgunRes === 6, 'ammo pickup tops up all three weapons');

  await ev(() => {
    const s = window.__shooter, g = s.game;
    g.player.pos.x = 0; g.player.pos.z = 11.5;
    g.player.hp = 100; g.player.god = true;
    window.__titan = s.spawnAt('titan', 0.4, 5.2, 'player');
    s.aimAt(0.4, 2.2, 5.2);
  });
  await sleep(1400);
  await shot('41-titan');
  console.log('  boss bar hidden:', await ev(() => document.getElementById('boss-bar').classList.contains('hidden')));
  await ev(() => {
    const s = window.__shooter;
    window.__aim = setInterval(() => { if (window.__titan.alive) s.aimAt(window.__titan.pos.x, 2.45, window.__titan.pos.z); }, 16);
    s.ads(true);
  });
  await sleep(300);
  await ev(() => window.__shooter.fire(true));
  await sleep(700);
  await shot('42-titan-fight');
  await sleep(500);
  await ev(() => { window.__shooter.fire(false); clearInterval(window.__aim); });
  const t = await ev(() => {
    const s = window.__shooter, g = s.game, e = window.__titan;
    return { hp: +e.hp.toFixed(1), max: e.maxHp, barW: document.getElementById('boss-fill').style.width, alive: e.alive, shots: s.stats.shotsFired, hits: s.stats.shotsHit };
  });
  console.log('  titan:', JSON.stringify(t));
  check(t.hp < t.max && t.alive, 'titan takes damage', JSON.stringify(t));
  check(parseFloat(t.barW) < 100 && parseFloat(t.barW) > 0, 'boss bar reflects damage', t.barW);
  await ev(() => {
    const s = window.__shooter, g = s.game;
    window.__aim = setInterval(() => { if (window.__titan.alive) s.aimAt(window.__titan.pos.x, 2.45, window.__titan.pos.z); }, 16);
    s.fire(true);
  });
  await sleep(450);
  await shot('43-titan-lowhp');
  await ev(() => { const s = window.__shooter; s.fire(false); s.ads(false); clearInterval(window.__aim); window.__titan.takeDamage(1e6, 'torso', window.__titan.center(new (window.__game.camera.position.constructor)()), new (window.__game.camera.position.constructor)(0, 0, -1)); });
  await sleep(500);
  await shot('44-titan-killed');
  await sleep(900);
  const after = await ev(() => ({ bossHidden: document.getElementById('boss-bar').classList.contains('hidden'), kills: window.__shooter.stats.kills, score: window.__shooter.stats.score, pickups: window.__game.pickups.map((p) => p.kind) }));
  console.log('  after titan:', JSON.stringify(after));
  check(after.kills >= 1 && after.pickups.length === 4, 'titan kill gives score + loot');
  await sleep(3300);
  check(await ev(() => document.getElementById('boss-bar').classList.contains('hidden')), 'boss bar hidden after titan removed');
  console.log('  console:', logs.join(' | ') || 'clean');
  await ctx.close();
}

/* ------------------------------------------------------------------ */
if (only === 'all' || only === 'lowfx') {
  console.log('\n== lowfx ==');
  const { ctx, page, logs, shot, ev } = await open('?debug=1&lowfx=1');
  await ev(() => window.__shooter.start());
  await sleep(1300);
  await shot('45-lowfx');
  const info = await ev(() => ({ lowFx: window.__game.lowFx, dpr: window.__game.dpr, samples: window.__game.post.composer.renderTarget1.samples }));
  console.log('  info:', JSON.stringify(info));
  check(info.lowFx === true && info.dpr === 1, 'lowfx applied');
  await ev(() => {
    const s = window.__shooter, g = s.game;
    g.spawnQueue.length = 0;
    for (const e of g.enemies.slice()) g.onEnemyRemoved(e);
    g.wavePhase = 'idle';
    s.spawnAt('raider', -1.2, 7.5, 'player');
    g.waveStatusText = 'ТРЕНИРОВКА // ЗАЧИСТИТЕ СЕКТОР';
  });
  await sleep(1200);
  await ev(() => window.__shooter.fire(true));
  await sleep(180);
  await shot('46-lowfx-fight');
  await ev(() => window.__shooter.fire(false));
  console.log('  console:', logs.join(' | ') || 'clean');
  await ctx.close();
}

/* ------------------------------------------------------------------ */
if (only === 'all' || only === 'narrow') {
  console.log('\n== narrow 1280x720 ==');
  const { ctx, page, logs, shot, ev } = await open('?debug=1', { width: 1280, height: 720 });
  await shot('47-narrow-menu');
  await page.click('#btn-start');
  await sleep(1200);
  await ev(() => {
    const s = window.__shooter, g = s.game;
    g.spawnQueue.length = 0;
    for (const e of g.enemies.slice()) g.onEnemyRemoved(e);
    g.wavePhase = 'idle';
    g.waveStatusText = 'ЗАЧИСТИТЕ СЕКТОР';
    s.spawnAt('stalker', -0.8, 8.2, 'player');
    s.spawnAt('raider', 1.6, 6.6, 'player');
    s.ads(true);
  });
  await sleep(1300);
  await shot('48-narrow-ads');
  await ev(() => window.__shooter.ads(false));
  await sleep(400);
  await shot('49-narrow-hip');
  console.log('  console:', logs.join(' | ') || 'clean');
  await ctx.close();
}

/* ------------------------------------------------------------------ */
if (only === 'all' || only === 'lock') {
  console.log('\n== real pointer lock ==');
  const { ctx, page, logs, shot, ev } = await open('');
  await shot('50-reallock-menu');
  await page.mouse.move(800, 450);
  await page.click('#btn-start');
  await sleep(900);
  const s1 = await ev(() => ({ state: window.__shooter.state, locked: document.pointerLockElement === document.getElementById('scene'), freeLook: window.__game.freeLook, toast: document.getElementById('toasts').textContent }));
  console.log('  after start:', JSON.stringify(s1));
  check(s1.locked, 'pointer locked after click', JSON.stringify(s1));
  const yaw0 = await ev(() => window.__shooter.player.yaw);
  await page.mouse.move(950, 430, { steps: 8 });
  await sleep(200);
  const yaw1 = await ev(() => window.__shooter.player.yaw);
  check(Math.abs(yaw1 - yaw0) > 0.01, 'mouse movement turns view', `dyaw=${(yaw1 - yaw0).toFixed(3)}`);
  await page.mouse.down();
  await sleep(250);
  await page.mouse.up();
  await sleep(150);
  const fired = await ev(() => window.__shooter.stats.shotsFired);
  check(fired > 0, 'LMB fires', `shots=${fired}`);
  await page.mouse.down({ button: 'right' });
  await sleep(450);
  const ads = await ev(() => window.__shooter.weapon.adsBlend);
  await shot('51-reallock-ads');
  await page.mouse.up({ button: 'right' });
  check(ads > 0.8, 'RMB aims', `ads=${ads.toFixed(2)}`);

  // Pause (in headless the browser's own Esc-to-unlock shortcut can't be triggered by synthetic keys,
  // so use the game's P hotkey; it runs the same pause() path that pointerlockchange triggers on Esc).
  await page.keyboard.press('KeyP');
  await sleep(500);
  const s2 = await ev(() => ({ state: window.__shooter.state, locked: !!document.pointerLockElement }));
  console.log('  after P:', JSON.stringify(s2));
  check(s2.state === 'paused' && !s2.locked, 'pause releases cursor and opens pause screen');
  await shot('52-reallock-pause');
  await page.click('#btn-resume');
  await sleep(1300);
  const s3 = await ev(() => ({ state: window.__shooter.state, locked: document.pointerLockElement === document.getElementById('scene'), freeLook: window.__game.freeLook, toast: document.getElementById('toasts').textContent }));
  console.log('  after resume:', JSON.stringify(s3));
  check(s3.state === 'playing' && s3.locked, 'resume re-locks pointer', JSON.stringify(s3));
  // Keyboard movement W (face straight down the open lane first)
  await ev(() => { const p = window.__shooter.player; p.yaw = 0; p.pitch = 0; p.recoil.x = 0; p.recoil.y = 0; p.pos.x = 0; p.pos.z = 12.5; p.vel.x = 0; p.vel.z = 0; });
  const p0 = await ev(() => ({ x: window.__shooter.player.pos.x, z: window.__shooter.player.pos.z }));
  await page.keyboard.down('KeyW');
  await sleep(500);
  await page.keyboard.up('KeyW');
  const p1 = await ev(() => ({ x: window.__shooter.player.pos.x, z: window.__shooter.player.pos.z }));
  check(p1.z < p0.z - 0.5, 'W moves forward', `dz=${(p1.z - p0.z).toFixed(2)}`);
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await sleep(600);
  const sp = await ev(() => ({ sprinting: window.__shooter.player.sprinting, speed: window.__shooter.player.speedH }));
  await shot('53-reallock-sprint');
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  console.log('  sprint:', JSON.stringify(sp));
  check(sp.sprinting && sp.speed > 6, 'Shift+W sprints', JSON.stringify(sp));
  await page.keyboard.press('Space');
  await sleep(120);
  const air = await ev(() => ({ y: window.__shooter.player.pos.y, ground: window.__shooter.player.onGround }));
  check(air.y > 0.2 && !air.ground, 'Space jumps', JSON.stringify(air));
  await sleep(700);
  await page.keyboard.down('ControlLeft');
  await sleep(400);
  const crouch = await ev(() => ({ crouched: window.__shooter.player.crouched, eye: window.__shooter.player.eye }));
  await shot('54-reallock-crouch');
  await page.keyboard.up('ControlLeft');
  check(crouch.crouched && crouch.eye < 1.25, 'Ctrl crouches', JSON.stringify(crouch));
  await sleep(300);
  console.log('  console:', logs.join(' | ') || 'clean');
  await ctx.close();
}

console.log('\nfailures:', failures);
await browser.close();
