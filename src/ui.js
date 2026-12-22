import { clamp, formatTime } from './utils.js';
import { WEAPON_DEFS } from './weaponSystem.js';

const PX_PER_DEG = 3.8;
const CARDINALS = { 0: 'С', 45: 'СВ', 90: 'В', 135: 'ЮВ', 180: 'Ю', 225: 'ЮЗ', 270: 'З', 315: 'СЗ' };

function loadNum(key, def) {
  try {
    const v = parseFloat(localStorage.getItem(key));
    return Number.isFinite(v) ? v : def;
  } catch { return def; }
}
function saveNum(key, v) {
  try { localStorage.setItem(key, String(v)); } catch { /* storage may be unavailable on file:// */ }
}

export class UI {
  constructor(game) {
    this.game = game;
    const $ = (id) => document.getElementById(id);
    this.el = {
      hud: $('hud'), menu: $('menu'), pause: $('pause'), end: $('end'), endCard: $('end-card'), boot: $('boot'),
      waveLabel: $('wave-label'), enemyCount: $('enemy-count'), waveStatus: $('wave-status'),
      compassStrip: $('compass-strip'),
      score: $('score'), kills: $('kills'), accuracy: $('accuracy'), timer: $('timer'),
      crosshair: $('crosshair'), hitmarker: $('hitmarker'),
      reloadHint: $('reload-hint'), reloadFill: $('reload-fill'), reloadText: $('reload-text'),
      vitals: $('vitals'), hpState: $('hp-state'), hpValue: $('hp-value'), hpFill: $('hp-fill'), stance: $('stance-label'),
      weaponClass: $('weapon-class'), weaponName: $('weapon-name'), weaponCaliber: $('weapon-caliber'),
      ammoBlock: $('ammo-block'), ammoMag: $('ammo-mag'), ammoReserve: $('ammo-reserve'),
      slots: Array.from(document.querySelectorAll('.weapon-slots .slot')),
      killFeed: $('kill-feed'), toasts: $('toasts'),
      announce: $('announce'), aKicker: $('announce-kicker'), aTitle: $('announce-title'), aSub: $('announce-sub'),
      bossBar: $('boss-bar'), bossFill: $('boss-fill'),
      scopeVignette: $('scope-vignette'), lowHp: $('low-hp-fx'), damageFx: $('damage-fx'),
      endKicker: $('end-kicker'), endTitle: $('end-title'), endSub: $('end-sub'), endRating: $('end-rating'),
      endScore: $('end-score'), endKills: $('end-kills'), endAccuracy: $('end-accuracy'), endTime: $('end-time'),
      endWaves: $('end-waves'), endHeadshots: $('end-headshots'),
      bootSub: $('boot-sub'), fatal: $('fatal'), fatalText: $('fatal-text'),
    };
    this.cache = {};
    this.damageFlash = 0;
    this.buildCompass();
    this.initSliders();
  }

  /* ------------------------------------------------------------------ */

  setText(key, el, value) {
    if (!el) return;
    if (this.cache[key] !== value) {
      this.cache[key] = value;
      el.textContent = value;
    }
  }

  buildCompass() {
    const strip = this.el.compassStrip;
    if (!strip) return;
    strip.innerHTML = '';
    for (let a = -360; a <= 720; a += 15) {
      const norm = ((a % 360) + 360) % 360;
      const major = norm % 45 === 0;
      const tick = document.createElement('i');
      tick.className = 'c-tick' + (major ? ' major' : '');
      tick.style.left = `${(a + 360) * PX_PER_DEG}px`;
      strip.appendChild(tick);
      if (major) {
        const lab = document.createElement('span');
        const card = CARDINALS[norm];
        lab.className = 'c-label' + (card && card.length === 1 ? ' card' : '');
        lab.textContent = card || '';
        lab.style.left = `${(a + 360) * PX_PER_DEG}px`;
        if (card && card.length === 1) lab.style.color = 'var(--amber-hot)';
        strip.appendChild(lab);
      }
    }
  }

  initSliders() {
    const g = this.game;
    this.sens = clamp(loadNum('obsidian_sens', 1), 0.3, 2.5);
    this.vol = clamp(loadNum('obsidian_vol', 0.7), 0, 1);

    const applySens = () => {
      g.player.sensitivity = this.sens;
      const fill = ((this.sens - 0.3) / 2.2) * 100 + '%';
      for (const inp of document.querySelectorAll('.js-sens')) { inp.value = String(this.sens); inp.style.setProperty('--fill', fill); }
      for (const out of document.querySelectorAll('.js-sens-out')) out.textContent = this.sens.toFixed(2);
    };
    const applyVol = () => {
      g.audio.setVolume(this.vol);
      const fill = this.vol * 100 + '%';
      for (const inp of document.querySelectorAll('.js-vol')) { inp.value = String(this.vol); inp.style.setProperty('--fill', fill); }
      for (const out of document.querySelectorAll('.js-vol-out')) out.textContent = Math.round(this.vol * 100) + '%';
    };
    for (const inp of document.querySelectorAll('.js-sens')) {
      inp.addEventListener('input', () => {
        this.sens = clamp(parseFloat(inp.value), 0.3, 2.5);
        applySens();
      });
      inp.addEventListener('change', () => saveNum('obsidian_sens', this.sens));
    }
    for (const inp of document.querySelectorAll('.js-vol')) {
      inp.addEventListener('input', () => {
        this.vol = clamp(parseFloat(inp.value), 0, 1);
        applyVol();
        if (this.vol > 0) g.muted = false;
      });
      inp.addEventListener('change', () => saveNum('obsidian_vol', this.vol));
    }
    applySens();
    applyVol();
  }

  syncVolumeSliders() {
    const fill = this.vol * 100 + '%';
    for (const inp of document.querySelectorAll('.js-vol')) { inp.value = String(this.vol); inp.style.setProperty('--fill', fill); }
    for (const out of document.querySelectorAll('.js-vol-out')) out.textContent = Math.round(this.vol * 100) + '%';
  }

  /* ------------------------------------------------------------------ */
  /*  Overlays                                                            */
  /* ------------------------------------------------------------------ */

  /** state: 'menu' | 'playing' | 'paused' | 'dead' | 'victory' */
  showScreen(state) {
    const e = this.el;
    e.menu.classList.toggle('hidden', state !== 'menu');
    e.pause.classList.toggle('hidden', state !== 'paused');
    if (state !== 'dead' && state !== 'victory') e.end.classList.add('hidden');
    e.hud.classList.toggle('hidden', state === 'menu' || state === 'dead' || state === 'victory');
    e.boot.classList.add('done');
  }

  showEnd(result, stats) {
    const e = this.el;
    const win = result === 'win';
    e.endCard.className = 'modal-card end-card ' + (win ? 'win' : 'lose');
    const acc = stats.shotsFired ? stats.shotsHit / stats.shotsFired : 0;
    let rating;
    if (win) {
      if (acc >= 0.5) rating = 'S';
      else if (acc >= 0.38) rating = 'A';
      else if (acc >= 0.27) rating = 'B';
      else rating = 'C';
    } else {
      rating = stats.wavesCleared >= 3 ? 'C' : stats.wavesCleared >= 2 ? 'D' : 'E';
    }
    e.endKicker.textContent = win ? 'ПРОТОКОЛ ВЫПОЛНЕН // ОТЧЁТ ОБ ОПЕРАЦИИ' : 'СИГНАЛ ПОТЕРЯН // ОТЧЁТ ОБ ОПЕРАЦИИ';
    e.endTitle.textContent = win ? 'СЕКТОР ЗАЧИЩЕН' : 'ОПЕРАТИВНИК ПОГИБ';
    e.endSub.textContent = win
      ? 'Периметр удержан. Все пять волн отбиты, тяжёлое шасси «Титан» нейтрализовано. Эвакуационная группа уже на подходе.'
      : `Периметр пал на ${Math.min(stats.wavesCleared + 1, 5)}-й волне. Система «Страж» восстановила контроль над сектором B-07.`;
    e.endRating.textContent = rating;
    e.endScore.textContent = stats.score.toLocaleString('ru-RU');
    e.endKills.textContent = String(stats.kills);
    e.endAccuracy.textContent = Math.round(acc * 100) + '%';
    e.endTime.textContent = formatTime(stats.time);
    e.endWaves.textContent = `${stats.wavesCleared} / ${this.game.WAVES.length}`;
    e.endHeadshots.textContent = String(stats.headshots);
    e.end.classList.remove('hidden');
    e.hud.classList.add('hidden');
  }

  /* ------------------------------------------------------------------ */
  /*  Transient HUD messages                                              */
  /* ------------------------------------------------------------------ */

  announce(kicker, title, sub, danger = false) {
    const e = this.el;
    e.aKicker.textContent = kicker;
    e.aTitle.textContent = title;
    e.aSub.textContent = sub;
    e.announce.className = 'announce' + (danger ? ' danger' : '');
    void e.announce.offsetWidth; // restart CSS animation
    e.announce.classList.add('show');
  }

  toast(html, cls = '') {
    const box = this.el.toasts;
    if (!box) return;
    const div = document.createElement('div');
    div.className = 'toast ' + cls;
    div.innerHTML = html;
    box.appendChild(div);
    while (box.children.length > 4) box.removeChild(box.firstChild);
    const kill = () => { if (div.parentNode === box) box.removeChild(div); };
    div.addEventListener('animationend', kill);
    setTimeout(kill, 3200);
  }

  killFeed(name, score, head, boss = false) {
    const box = this.el.killFeed;
    if (!box) return;
    const div = document.createElement('div');
    div.className = 'kill-item' + (head ? ' head' : '') + (boss ? ' boss' : '');
    div.innerHTML = `${name}${head ? ' · В ГОЛОВУ' : ''}<b>+${score}</b>`;
    box.appendChild(div);
    while (box.children.length > 5) box.removeChild(box.firstChild);
    const kill = () => { if (div.parentNode === box) box.removeChild(div); };
    div.addEventListener('animationend', kill);
    setTimeout(kill, 3600);
  }

  hitmarker(kind) {
    const h = this.el.hitmarker;
    h.className = 'hitmarker';
    void h.offsetWidth;
    h.className = 'hitmarker show ' + kind;
  }

  flashDamage() {
    this.damageFlash = Math.min(1.15, this.damageFlash + 0.55);
  }

  /* ------------------------------------------------------------------ */
  /*  Per-frame update                                                    */
  /* ------------------------------------------------------------------ */

  update(dt, time) {
    const e = this.el, g = this.game, p = g.player, w = g.weapon, s = g.stats;

    if (s) {
      this.setText('score', e.score, Math.round(s.score).toLocaleString('ru-RU'));
      this.setText('kills', e.kills, String(s.kills));
      this.setText('accuracy', e.accuracy, (s.shotsFired ? Math.round((s.shotsHit / s.shotsFired) * 100) : 0) + '%');
      this.setText('timer', e.timer, formatTime(s.time));
    }

    // Wave header
    const waveNo = clamp(g.waveIndex || 1, 1, g.WAVES.length);
    this.setText('waveLabel', e.waveLabel, `ВОЛНА ${waveNo} / ${g.WAVES.length}`);
    this.setText('enemyCount', e.enemyCount, `ЦЕЛЕЙ: ${g.enemiesRemaining()}`);
    this.setText('waveStatus', e.waveStatus, g.waveStatusText || '');

    // Compass
    let heading = ((-p.yaw * 180) / Math.PI) % 360;
    if (heading < 0) heading += 360;
    if (this.cache.heading === undefined || Math.abs(this.cache.heading - heading) > 0.05) {
      this.cache.heading = heading;
      if (e.compassStrip) e.compassStrip.style.transform = `translateX(${(-(heading + 360) * PX_PER_DEG).toFixed(2)}px)`;
    }

    // Vitals
    const frac = clamp(p.hp / p.maxHp, 0, 1);
    this.setText('hpValue', e.hpValue, String(Math.max(0, Math.ceil(p.hp))));
    if (this.cache.hpFrac !== frac) {
      this.cache.hpFrac = frac;
      e.hpFill.style.width = (frac * 100).toFixed(1) + '%';
    }
    const vCls = frac <= 0.3 ? 'crit' : frac <= 0.6 ? 'warn' : '';
    if (this.cache.vCls !== vCls) {
      this.cache.vCls = vCls;
      e.vitals.classList.remove('warn', 'crit');
      if (vCls) e.vitals.classList.add(vCls);
      e.hpState.textContent = vCls === 'crit' ? 'КРИТИЧЕСКОЕ' : vCls === 'warn' ? 'ПОВРЕЖДЕНИЕ' : 'НОРМА';
    }
    this.setText('stance', e.stance, p.crouched ? 'НИЗКАЯ СТОЙКА · ПРИСЕД' : p.sprinting ? 'БЕГ · УСКОРЕНИЕ' : p.dead ? 'СИГНАЛ ПОТЕРЯН' : 'ПОЛНЫЙ РОСТ');

    // Weapon block
    const d = WEAPON_DEFS[w.current];
    const a = w.ammo[w.current];
    this.setText('wCls', e.weaponClass, d.cls);
    this.setText('wName', e.weaponName, d.name);
    this.setText('wCal', e.weaponCaliber, d.caliber);
    this.setText('ammoMag', e.ammoMag, String(a.mag));
    this.setText('ammoRes', e.ammoReserve, String(a.reserve));
    const low = a.mag <= Math.ceil(d.magSize * 0.25);
    if (this.cache.low !== low) {
      this.cache.low = low;
      e.ammoBlock.classList.toggle('low', low);
    }
    if (this.cache.slot !== w.current) {
      this.cache.slot = w.current;
      for (const sl of e.slots) sl.classList.toggle('active', sl.dataset.slot === w.current);
    }

    // Crosshair
    const gap = clamp(5 + w.spreadNow * 820 + w.bloom * 420, 5, 46);
    if (this.cache.gap === undefined || Math.abs(this.cache.gap - gap) > 0.35) {
      this.cache.gap = gap;
      e.crosshair.style.setProperty('--gap', gap.toFixed(1) + 'px');
    }
    const adsCls = w.adsBlend > 0.55;
    const chCls = 'crosshair' + (adsCls ? ' ads-' + w.current : '') + (p.sprinting ? ' sprinting' : '');
    if (this.cache.chCls !== chCls) {
      this.cache.chCls = chCls;
      e.crosshair.className = chCls;
    }

    // Reload indicator
    const showReload = w.reloading;
    if (this.cache.showReload !== showReload) {
      this.cache.showReload = showReload;
      e.reloadHint.classList.toggle('show', showReload);
    }
    if (showReload) {
      const rf = clamp(w.reloadT / Math.max(0.01, w.reloadDur), 0, 1);
      e.reloadFill.style.width = (rf * 100).toFixed(0) + '%';
      const rText = w.current === 'shotgun'
        ? (rf < 0.62 ? 'ЗАРЯДКА ПАТРОНА' : 'ДОСЫЛКА ПАТРОНА')
        : (rf < 0.12 ? 'ИЗВЛЕЧЕНИЕ МАГАЗИНА' : rf < 0.62 ? 'ЗАМЕНА МАГАЗИНА' : rf < 0.86 ? 'ДОСЫЛКА МАГАЗИНА' : 'ПЕРЕЗАРЯДКА');
      this.setText('reloadText', e.reloadText, rText);
    }

    // Boss bar
    let boss = null;
    for (const en of g.enemies) { if (en.isBoss) { boss = en; break; } }
    const bossOn = !!boss;
    if (this.cache.bossOn !== bossOn) {
      this.cache.bossOn = bossOn;
      e.bossBar.classList.toggle('hidden', !bossOn);
    }
    if (boss) {
      const bw = clamp(boss.hp / boss.maxHp, 0, 1);
      const bwPct = (bw * 100).toFixed(1);
      if (this.cache.bossW !== bwPct) {
        this.cache.bossW = bwPct;
        e.bossFill.style.width = bwPct + '%';
      }
    }

    // Screen-space effects
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.5);
    const dfOp = (Math.min(1, this.damageFlash) * 0.85).toFixed(2);
    if (this.cache.dfOp !== dfOp) {
      this.cache.dfOp = dfOp;
      e.damageFx.style.opacity = dfOp;
    }
    const lowOp = frac < 0.35 ? clamp(0.4 + (0.35 - frac) * 1.6, 0, 0.9) : 0;
    const lowStr = lowOp.toFixed(2);
    if (this.cache.lowStr !== lowStr) {
      this.cache.lowStr = lowStr;
      e.lowHp.style.opacity = lowStr;
    }
    const scopeOp = w.adsBlend * (w.current === 'rifle' ? 0.9 : w.current === 'shotgun' ? 0.34 : 0.45);
    const scopeStr = scopeOp.toFixed(2);
    if (this.cache.scopeStr !== scopeStr) {
      this.cache.scopeStr = scopeStr;
      e.scopeVignette.style.opacity = scopeStr;
    }
  }

  /** Screen-space flashes keep decaying even when gameplay is frozen (death). */
  updateEffects(dt) {
    const e = this.el;
    this.damageFlash = Math.max(0, this.damageFlash - dt * 1.5);
    const dfOp = (Math.min(1, this.damageFlash) * 0.85).toFixed(2);
    if (this.cache.dfOp !== dfOp) {
      this.cache.dfOp = dfOp;
      e.damageFx.style.opacity = dfOp;
    }
  }
}
