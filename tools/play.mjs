import { chromium } from 'playwright-core';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'shots');
fs.mkdirSync(shots, { recursive: true });
const url = pathToFileURL(path.join(root, 'index.html')).href + '?debug=1';
const only = process.argv[2] || 'all';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const context = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
const page = await context.newPage();
const logs = [];
page.on('console', (m) => { const t = m.text(); if (!/DevTools/.test(t)) logs.push(`[${m.type()}] ${t}`); });
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.stack || e.message}`));

const shot = async (name) => { await page.screenshot({ path: path.join(shots, name + '.png') }); console.log('  shot', name); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ev = (fn, arg) => page.evaluate(fn, arg);
let failures = 0;
const check = (cond, label, extra = '') => {
  if (!cond) { failures++; console.log('  FAIL:', label, extra); } else console.log('  ok:', label, extra);
};

async function section(name, fn) {
  if (only !== 'all' && only !== name) return;
  console.log(`\n== ${name} ==`);
  try { await fn(); } catch (e) { failures++; console.log('  SECTION ERROR:', e.message); }
}

await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__shooter, null, { timeout: 60000 });
await sleep(1500);

await section('menu', async () => {
  check(await ev(() => window.__shooter.state === 'menu'), 'state menu');
  await shot('10-menu');
  await page.click('#btn-start');
  await sleep(500);
  check(await ev(() => window.__shooter.state === 'playing'), 'started with real click');
  await sleep(700);
  await shot('11-wave1-intro');
});

// Put the game into a calm "training" state where only the enemies we spawn exist.
await ev(() => {
  const s = window.__shooter, g = s.game;
  if (s.state !== 'playing') return;
  g.spawnQueue.length = 0;
  for (const e of g.enemies.slice()) g.onEnemyRemoved(e);
  g.wavePhase = 'idle';
  g.waveStatusText = 'ТРЕНИРОВКА // ЗАЧИСТИТЕ СЕКТОР';
  window.__aim = (e, y, on = true) => {
    clearInterval(window.__aimI);
    if (!on) return;
    window.__aimI = setInterval(() => {
      if (!e.alive || !g.enemies.includes(e)) { clearInterval(window.__aimI); return; }
      s.aimAt(e.pos.x, y * e.def.scale, e.pos.z);
    }, 16);
  };
});

await section('rifle', async () => {
  await ev(() => {
    const s = window.__shooter;
    window.__dummy = s.spawnAt('raider', 2.2, 7.2, 'player');
    s.ads(true);
  });
  await sleep(950);
  await ev(() => { window.__aim(window.__dummy, 1.22); });
  await sleep(350);
  await shot('12-rifle-ads-aim');
  await ev(() => window.__shooter.fire(true));
  await sleep(150);
  await shot('13-rifle-firing');
  await sleep(140);
  await shot('14-rifle-kill');
  await sleep(450);
  await ev(() => { window.__shooter.fire(false); window.__aim(null, 0, false); });
  const r = await ev(() => {
    const s = window.__shooter;
    return { stats: { ...s.stats }, ammo: { ...s.weapon.ammo.rifle }, enemies: s.enemies.map((e) => ({ t: e.type, hp: +e.hp.toFixed(1), alive: e.alive, score: e.score })) };
  });
  console.log('  result', JSON.stringify(r));
  check(r.stats.kills === 1, 'raider killed with rifle', `kills=${r.stats.kills}`);
  check(r.stats.shotsFired >= 4 && r.stats.shotsHit >= 4, 'hit registration works', `${r.stats.shotsHit}/${r.stats.shotsFired}`);
  await sleep(2600);
  await shot('15-after-kill');
});

await section('pistol', async () => {
  await sleep(800);
  await ev(() => { window.__aim(null, 0, false); window.__pistolDummy = window.__shooter.spawnAt('raider', -1.9, 8.0, 'player'); window.__shooter.ads(false); });
  await page.keyboard.press('Digit2');
  await sleep(950);
  check(await ev(() => window.__shooter.weapon.current === 'pistol' && window.__shooter.weapon.switchPhase === 0), 'switched to pistol (real key)');
  await ev(() => window.__shooter.ads(true));
  await sleep(350);
  await ev(() => window.__aim(window.__pistolDummy, 1.79));
  await sleep(200);
  await shot('16-pistol-ads');
  await ev(() => window.__shooter.fire(true));
  await sleep(70);
  await ev(() => window.__shooter.fire(false));
  await sleep(200);
  await shot('17-pistol-kill');
  await sleep(300);
  const r = await ev(() => {
    const s = window.__shooter;
    return { stats: { ...s.stats }, mag: s.weapon.ammo.pistol.mag, enemy: { hp: window.__pistolDummy.hp, alive: window.__pistolDummy.alive } };
  });
  console.log('  result', JSON.stringify(r));
  check(r.stats.headshots === 1, 'pistol headshot one-shot', `headshots=${r.stats.headshots} hp=${r.enemy.hp}`);
  check(r.mag === 11, 'semi-auto fired exactly one round', `mag=${r.mag}`);
  await ev(() => window.__aim(null, 0, false));
});

await section('reload', async () => {
  await page.keyboard.press('Digit1');
  await sleep(1000);
  await ev(() => window.__shooter.ads(false));
  const before = await ev(() => ({ ...window.__shooter.weapon.ammo.rifle }));
  await ev(() => window.__shooter.fire(true));
  await sleep(320);
  await ev(() => window.__shooter.fire(false));
  await sleep(150);
  const mid = await ev(() => ({ ...window.__shooter.weapon.ammo.rifle }));
  await page.keyboard.press('KeyR');
  await sleep(600);
  await shot('18-reloading');
  const during = await ev(() => ({ reloading: window.__shooter.weapon.reloading, f: window.__shooter.weapon.reloadT / window.__shooter.weapon.reloadDur }));
  await sleep(1700);
  const after = await ev(() => ({ ...window.__shooter.weapon.ammo.rifle, reloading: window.__shooter.weapon.reloading }));
  console.log('  ammo', JSON.stringify({ before, mid, during, after }));
  check(during.reloading, 'reload in progress (R key)', `f=${during.f.toFixed(2)}`);
  check(after.mag === 30 && !after.reloading, 'mag filled after reload', JSON.stringify(after));
  check(after.reserve === before.reserve - (30 - mid.mag), 'reserve consumed correctly');
});

await section('shotgun', async () => {
  await sleep(500);
  await ev(() => { window.__aim(null, 0, false); });
  await page.keyboard.press('Digit3');
  await sleep(1050);
  check(await ev(() => window.__shooter.weapon.current === 'shotgun' && window.__shooter.weapon.switchPhase === 0), 'switched to shotgun (real key 3)');
  check(await ev(() => {
    const sl = document.querySelector('.weapon-slots .slot.active');
    return sl && sl.dataset.slot === 'shotgun' && document.getElementById('weapon-name').textContent.includes('SG-12');
  }), 'HUD shows slot 3 + SG-12');
  await ev(() => { window.__sgDummy = window.__shooter.spawnAt('raider', 0.6, 10.0, 'player'); });
  await sleep(900);
  await ev(() => { const s = window.__shooter; window.__aim(window.__sgDummy, 1.2); s.ads(true); });
  await sleep(420);
  await shot('15b-shotgun-ads');
  const before = await ev(() => {
    const s = window.__shooter;
    return { shots: s.stats.shotsFired, hits: s.stats.shotsHit, mag: s.weapon.ammo.shotgun.mag, reserve: s.weapon.ammo.shotgun.reserve, hp: window.__sgDummy.hp };
  });
  await ev(() => window.__shooter.fire(true));
  await sleep(80);
  const mid = await ev(() => {
    const s = window.__shooter, w = s.weapon;
    return { shots: s.stats.shotsFired, hits: s.stats.shotsHit, mag: w.ammo.shotgun.mag, reserve: w.ammo.shotgun.reserve, pump: w.pumpActive, pumpT: w.pumpT, hp: window.__sgDummy.hp, alive: window.__sgDummy.alive };
  });
  await shot('15c-shotgun-blast');
  await ev(() => window.__shooter.fire(false));
  const after = await ev(() => {
    const s = window.__shooter, w = s.weapon;
    return { shots: s.stats.shotsFired, hits: s.stats.shotsHit, mag: w.ammo.shotgun.mag, reserve: w.ammo.shotgun.reserve, hp: window.__sgDummy.hp, alive: window.__sgDummy.alive, acc: document.getElementById('accuracy').textContent };
  });
  console.log('  blast', JSON.stringify({ before, mid, after }));
  check(after.mag === before.mag - 1 && after.reserve === before.reserve, 'one shell consumed per shot');
  check(after.shots === before.shots + 1 && after.hits === before.hits + 1, 'buckshot counts as one shot and one hit', `${after.hits}/${after.shots} ${after.acc}`);
  check(after.hits <= after.shots, 'accuracy never exceeds 100%');
  check(!after.alive || after.hp < before.hp, 'close-range blast damages the raider', `hp ${before.hp} -> ${after.hp}`);
  check(mid.pump, 'pump action cycles after the shot', `pumpT=${mid.pumpT.toFixed(2)}`);

  // Shell-by-shell loading
  await sleep(1000);
  await ev(() => {
    const s = window.__shooter, w = s.weapon;
    s.ads(false); window.__aim(null, 0, false);
    w.ammo.shotgun.mag = 2; w.ammo.shotgun.reserve = 20; w.reloading = false; w.reloadT = 0; w.reloadStage = 0;
  });
  await page.keyboard.press('KeyR');
  await sleep(760);
  const r1 = await ev(() => ({ ...window.__shooter.weapon.ammo.shotgun, reloading: window.__shooter.weapon.reloading, stage: window.__shooter.weapon.reloadStage, text: document.getElementById('reload-text').textContent }));
  check(r1.mag === 3 && r1.reserve === 19 && r1.reloading, 'shell-by-shell reload inserts one shell at a time', JSON.stringify(r1));
  await shot('15d-shotgun-reload');
  const preFire = await ev(() => ({ ...window.__shooter.weapon.ammo.shotgun, reloading: window.__shooter.weapon.reloading }));
  await ev(() => window.__shooter.fire(true));
  await sleep(100);
  await ev(() => window.__shooter.fire(false));
  const r2 = await ev(() => ({ ...window.__shooter.weapon.ammo.shotgun, reloading: window.__shooter.weapon.reloading }));
  check(preFire.reloading && !r2.reloading && r2.mag === preFire.mag - 1 && r2.reserve === preFire.reserve, 'firing interrupts shotgun reload', JSON.stringify({ preFire, r2 }));
  await sleep(700);
  const preTop = await ev(() => ({ ...window.__shooter.weapon.ammo.shotgun }));
  await page.keyboard.press('KeyR');
  await sleep(2500);
  const r3 = await ev(() => ({ ...window.__shooter.weapon.ammo.shotgun, reloading: window.__shooter.weapon.reloading }));
  check(r3.mag === 6 && !r3.reloading && r3.reserve === preTop.reserve - (6 - preTop.mag), 'reload fills the tube from reserve', JSON.stringify({ preTop, r3 }));

  // Q cycles through all three weapons
  const cyc = await ev(() => {
    const w = window.__shooter.weapon;
    return { cur: w.current, next: w.alternateTarget(), prev: w.cycle(-1), order: [w.alternateTarget(), w.cycle(2)] };
  });
  check(cyc.cur === 'shotgun' && cyc.next === 'rifle' && cyc.prev === 'pistol', 'Q / wheel cycle spans rifle → pistol → shotgun', JSON.stringify(cyc));
});

await section('melee', async () => {
  await ev(() => { window.__shooter.ads(false); window.__aim(null, 0, false); });
  await page.keyboard.press('Digit1');
  await sleep(1050);
  await ev(() => {
    const s = window.__shooter, g = s.game, P = g.player;
    P.hp = 100;
    s.weapon.ammo.rifle.mag = 12;
    window.__meleeDummy = s.spawnAt('stalker', P.pos.x, P.pos.z - 2.0, 'player');
    window.__meleeHp0 = window.__meleeDummy.hp;
    window.__aimM = setInterval(() => {
      const e = window.__meleeDummy;
      if (e && e.alive) s.aimAt(e.pos.x, 1.15 * e.def.scale, e.pos.z);
    }, 16);
  });
  await sleep(780);
  await ev(() => window.__shooter.reload());
  await sleep(220);
  const rl0 = await ev(() => ({ reloading: window.__shooter.weapon.reloading }));
  await page.keyboard.press('KeyV');
  await sleep(130);
  const mid = await ev(() => {
    const w = window.__shooter.weapon;
    return { active: w.meleeActive, knife: !!w.knife && w.knife.group.visible, gunHidden: !w.models[w.current].group.visible, cd: w.meleeCd, reloading: w.reloading };
  });
  await shot('15e-melee-swing');
  check(mid.active && mid.knife && mid.gunHidden, 'V swings the knife and hides the gun', JSON.stringify(mid));
  check(mid.cd > 0, 'melee cooldown is ticking', `cd=${mid.cd.toFixed(2)}`);
  check(rl0.reloading && !mid.reloading, 'melee cancels an in-progress reload');
  await sleep(520);
  const res = await ev(() => {
    clearInterval(window.__aimM);
    const s = window.__shooter, w = s.weapon, e = window.__meleeDummy;
    return {
      hp: e.hp, alive: e.alive, hp0: window.__meleeHp0,
      last: w.meleeLast ? { hit: w.meleeLast.hit, zone: w.meleeLast.zone, killed: w.meleeLast.killed } : null,
      active: w.meleeActive, knife: w.knife.group.visible, gun: w.models[w.current].group.visible,
    };
  });
  console.log('  strike', JSON.stringify(res));
  check(res.last && res.last.hit, 'melee strike connects at close range', JSON.stringify(res));
  check(!res.alive || res.hp <= res.hp0 - 57, 'melee deals heavy damage', `hp ${res.hp0} -> ${res.hp}`);
  check(!res.active && !res.knife && res.gun, 'knife hides and firearm returns after the swing');
  const cd = await ev(() => {
    const w = window.__shooter.weapon;
    w.meleeCd = 0.4;
    const blocked = w.tryMelee();
    w.meleeCd = 0;
    return blocked;
  });
  check(cd === false, 'melee cooldown blocks an immediate second swing');
  await sleep(500);
  await shot('15f-after-melee');
});

await section('enemies', async () => {
  await ev(() => {
    const s = window.__shooter, g = s.game;
    for (const e of g.enemies.slice()) if (e.hp > 0) g.onEnemyRemoved(e);
    g.player.hp = 100;
    const e1 = s.spawnAt('raider', 0.4, 6.4, 'player');
    const e2 = s.spawnAt('stalker', -2.1, 6.2, 'player');
    window.__foes = [e1, e2];
    s.aimAt(0.2, 1.3, 7.2);
  });
  await sleep(1000);
  await shot('19-enemies-approach');
  await sleep(900);
  await shot('20-enemies-attack');
  await sleep(1600);
  await shot('21-enemies-attack-2');
  const r = await ev(() => {
    const s = window.__shooter, g = s.game;
    return {
      hp: g.player.hp, state: s.state,
      foes: window.__foes.map((e) => ({ t: e.type, hp: e.hp, alive: e.alive, state: e.state, x: +e.pos.x.toFixed(1), z: +e.pos.z.toFixed(1), attack: e.attack && e.attack.kind })),
      proj: g.projectiles.filter((p) => p.active).length, dmgTaken: s.stats.damageTaken,
    };
  });
  console.log('  result', JSON.stringify(r));
  check(r.hp < 100 || r.state === 'dead', 'player takes damage from androids', `hp=${r.hp}`);
  await sleep(500);
});

await section('pause', async () => {
  if (await ev(() => window.__shooter.state !== 'playing')) { console.log('  skipped (not playing)'); return; }
  await page.keyboard.press('Escape');
  await sleep(400);
  check(await ev(() => window.__shooter.state === 'paused'), 'Escape pauses');
  await shot('22-pause');
  await page.click('#btn-resume');
  await sleep(400);
  check(await ev(() => window.__shooter.state === 'playing'), 'resume button works');
});

await section('lowhp-death', async () => {
  await ev(() => {
    const s = window.__shooter, g = s.game;
    for (const e of g.enemies.slice()) g.onEnemyRemoved(e);
    g.spawnQueue.length = 0;
    g.wavePhase = 'idle';
    g.player.hp = 22;
    g.player.invuln = 0;
    g.player.dead = false;
    s.aimAt(0, 1.4, 5);
  });
  await sleep(500);
  await shot('23-lowhp');
  await ev(() => window.__shooter.damage(60));
  await sleep(500);
  await shot('24-dying');
  await sleep(1500);
  const r = await ev(() => ({ state: window.__shooter.state, endVisible: !document.getElementById('end').classList.contains('hidden'), title: document.getElementById('end-title').textContent, rating: document.getElementById('end-rating').textContent }));
  console.log('  result', JSON.stringify(r));
  check(r.state === 'dead' && r.endVisible, 'death screen shown');
  await shot('25-death-screen');
  await page.click('#btn-again');
  await sleep(900);
  const r2 = await ev(() => ({ state: window.__shooter.state, hp: window.__shooter.player.hp, enemies: window.__shooter.enemies.length }));
  check(r2.state === 'playing' && r2.hp === 100, 'restart after death', JSON.stringify(r2));
});

await section('waves', async () => {
  // Real wave progression: skip intro, let wave 1 spawn, kill everything, check wave 2 announcement.
  await ev(() => { const g = window.__game; g.waveTimer = 0.01; });
  await sleep(1200);
  await shot('26-wave1-spawns');
  await ev(() => { const s = window.__shooter; s.killAll(); });
  await sleep(500);
  // Stop further spawns, then kill everything alive once spawn animations (invulnerable phase) finish.
  await ev(() => { const g = window.__game; g.spawnQueue.length = 0; g.waveTimer = 0.01; });
  for (let i = 0; i < 15; i++) {
    const left = await ev(() => {
      const g = window.__game, s = window.__shooter;
      if (!g.enemies.some((e) => e.alive && e.state !== 'active')) s.killAll();
      return g.enemies.filter((e) => e.alive).length;
    });
    if (left === 0) break;
    await sleep(150);
  }
  // The wave flips to "cleared" once the spawn timer ticks out; wait for it explicitly.
  let cleared = null;
  for (let i = 0; i < 30; i++) {
    cleared = await ev(() => ({ phase: window.__game.wavePhase, cleared: window.__shooter.stats.wavesCleared }));
    if (cleared.phase === 'cleared') break;
    await sleep(100);
  }
  console.log('  after clearing:', JSON.stringify(cleared));
  check(cleared.phase === 'cleared' && cleared.cleared === 1, 'wave 1 counted as cleared', JSON.stringify(cleared));
  await sleep(300);
  await shot('27-wave-cleared');
  await sleep(3300);
  const w2 = await ev(() => ({ wave: window.__game.waveIndex, phase: window.__game.wavePhase, label: document.getElementById('wave-label').textContent, title: document.getElementById('announce-title').textContent }));
  console.log('  wave 2:', JSON.stringify(w2));
  check(w2.wave === 2, 'wave 2 started automatically', JSON.stringify(w2));
  await sleep(300);
  await shot('28-wave2-announce');
});

await section('victory', async () => {
  await ev(() => {
    const s = window.__shooter, g = s.game;
    for (const e of g.enemies.slice()) g.onEnemyRemoved(e);
    g.spawnQueue.length = 0;
    g.wavePhase = 'idle';
    g.waveIndex = 5;
    g.stats.wavesCleared = 5;
    g.stats.score += 3400;
    g.stats.kills += 30;
    g.stats.headshots += 7;
    g.stats.shotsFired += 260; g.stats.shotsHit += 122;
    g.onVictory();
  });
  await sleep(800);
  await shot('29-victory-fade');
  await sleep(1500);
  const r = await ev(() => ({ state: window.__shooter.state, title: document.getElementById('end-title').textContent, rating: document.getElementById('end-rating').textContent, score: document.getElementById('end-score').textContent, hidden: document.getElementById('end').classList.contains('hidden') }));
  console.log('  result', JSON.stringify(r));
  check(r.state === 'victory' && !r.hidden, 'victory screen shown');
  await shot('30-victory-screen');
  await page.click('#btn-menu-end');
  await sleep(500);
  check(await ev(() => window.__shooter.state === 'menu'), 'back to menu');
});

console.log('\nconsole messages:', logs.length ? '\n' + logs.slice(0, 30).join('\n') : 'none');
console.log('failures:', failures);
await browser.close();
