import { chromium } from 'playwright-core';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

/* Rough performance probe: frame pacing + renderer counters during a live firefight. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const query = process.argv[2] || 'debug=1';
const W = Number(process.argv[3] || 1600), H = Number(process.argv[4] || 900);
const perfFile = process.env.PERF_FILE || 'index.html';
const url = pathToFileURL(path.resolve(root, perfFile)).href + '?' + query;

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--enable-gpu-rasterization', '--ignore-gpu-blocklist'],
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => !!window.__shooter, null, { timeout: 60000 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
await sleep(900);
await page.click('#btn-start');
await sleep(500);

// Make the run repeatable: keep the player alive and let the first wave engage.
await page.evaluate(() => {
  const s = window.__shooter, g = s.game, P = g.player;
  g.player.god = true;
  window.__perf = { frames: [], samples: [] };
  const raf = window.requestAnimationFrame.bind(window);
  // Sum renderer.info across every render() call in a frame (arena, bloom, output, grade, viewmodel).
  g.renderer.info.autoReset = false;
  window.requestAnimationFrame = (cb) => raf((t) => {
    const st = window.__perf;
    if (st.last != null && g.state === 'playing') st.frames.push(t - st.last);
    st.last = t;
    g.renderer.info.reset();
    cb(t);
  });
  // Instrument renderer.info snapshots once per second.
  window.__perfTimer = setInterval(() => {
    const info = g.renderer.info;
    window.__perf.samples.push({
      t: +g.time.toFixed(1),
      calls: info.render.calls, tris: info.render.triangles, lines: info.render.lines, points: info.render.points,
      geo: info.memory.geometries, tex: info.memory.textures, prog: info.programs ? info.programs.length : 0,
      enemies: g.enemies.length,
    });
  }, 1000);
});

const setup = process.env.PERF_SETUP || '';
if (setup) await page.evaluate(setup);

await sleep(4000);
// Firefight: hold the trigger and keep swinging the view.
await page.evaluate(() => { window.__shooter.fire(true); });
for (let i = 0; i < 12; i++) {
  await page.mouse.move(600 + (i % 2 ? 120 : -120), 420);
  await sleep(250);
}
await page.evaluate(() => { window.__shooter.fire(false); });
await sleep(1500);

const res = await page.evaluate(() => {
  const s = window.__shooter, g = s.game, P = window.__perf, info = g.renderer.info;
  clearInterval(window.__perfTimer);
  const f = P.frames.slice().sort((a, b) => a - b);
  const q = (p) => f.length ? +f[Math.min(f.length - 1, Math.floor(f.length * p))].toFixed(2) : 0;
  let meshes = 0, lights = 0, casters = 0, shadowLights = 0;
  g.scene.traverse((o) => {
    if (o.isMesh) { meshes++; if (o.castShadow) casters++; }
    if (o.isLight) { lights++; if (o.castShadow) shadowLights++; }
  });
  return {
    frames: f.length, avg: +(f.reduce((a, b) => a + b, 0) / Math.max(1, f.length)).toFixed(2),
    p50: q(0.5), p95: q(0.95), max: q(1),
    gameTime: +g.time.toFixed(1), stats: g.stats, lowFx: g.lowFx, dpr: g.dpr,
    render: { calls: info.render.calls, tris: info.render.triangles, lines: info.render.lines, points: info.render.points },
    memory: { geo: info.memory.geometries, tex: info.memory.textures, programs: info.programs ? info.programs.length : 0 },
    scene: { meshes, lights, casters, shadowLights },
    samples: P.samples,
  };
});
console.log('viewport', W + 'x' + H, 'query', query);
console.log('frames', res.frames, 'avg ms', res.avg, 'p50', res.p50, 'p95', res.p95, 'max', res.max, '| game t', res.gameTime, 'lowFx', res.lowFx, 'dpr', res.dpr);
console.log('last-second renderer:', JSON.stringify(res.render));
console.log('memory:', JSON.stringify(res.memory));
console.log('scene:', JSON.stringify(res.scene));
console.log('stats:', JSON.stringify(res.stats));
console.log('samples:', res.samples.map((x) => `${x.t}s c${x.calls} t${x.tris} g${x.geo} x${x.tex} p${x.prog} e${x.enemies}`).join(' | '));
await browser.close();
