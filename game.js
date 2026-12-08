'use strict';
(function () {
  const $ = (s) => document.querySelector(s);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rndRange = (a, b) => a + Math.random() * (b - a);

  /* ================= MAP ================= */
  const MAP_STR = [
    "########################",
    "#......................#",
    "#..####........####....#",
    "#..#..#........#..#....#",
    "#..#..#...##...#..#....#",
    "#..####...#....####....#",
    "#.........#............#",
    "#....==...###...==.....#",
    "#....==..............#.#",
    "#....................#.#",
    "#....##........##......#",
    "#....##........##......#",
    "#......................#",
    "#..==...######...==....#",
    "#..==...#....#...==....#",
    "#.......#....#.........#",
    "#.......######.........#",
    "#......................#",
    "#...####.......####....#",
    "#...#..............#...#",
    "#...#..............#...#",
    "#...####.......####....#",
    "#......................#",
    "########################"
  ];
  const MAP_W = MAP_STR[0].length;
  const MAP_H = MAP_STR.length;
  const grid = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const ch = MAP_STR[y][x];
      grid[y * MAP_W + x] = ch === '#' ? 1 : ch === '=' ? 2 : 0;
    }
  }
  const isWall = (x, y) => {
    const ix = x | 0, iy = y | 0;
    if (ix < 0 || iy < 0 || ix >= MAP_W || iy >= MAP_H) return 1;
    return grid[iy * MAP_W + ix];
  };
  const collides = (x, y, r) =>
    !!isWall(x - r, y - r) || !!isWall(x + r, y - r) || !!isWall(x - r, y + r) || !!isWall(x + r, y + r);

  function los(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0;
    const d = Math.hypot(dx, dy);
    const steps = Math.ceil(d / 0.22);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (isWall(x0 + dx * t, y0 + dy * t)) return false;
    }
    return true;
  }

  /* ================= CONFIG ================= */
  const CFG = {
    moveSpeed: 3.0,
    playerRadius: 0.28,
    maxHealth: 100,
    magSize: 30,
    startReserve: 150,
    fireInterval: 0.105,
    reloadTime: 1.5,
    damage: 34,
    lookSens: 0.0026,
    pitchLimit: 0.30,
    breather: 5.0,
    maxAlive: 9
  };

  const ENEMY = {
    walker:  { hp: 62,  speed: 1.60, tex: 'walker',  scale: 0.95, dmg: 9,  range: 0.95, cd: 0.85, score: 100 },
    shooter: { hp: 46,  speed: 1.25, tex: 'shooter', scale: 0.92, dmg: 13, range: 8.0,  cd: 1.45, score: 160 },
    heavy:   { hp: 165, speed: 1.05, tex: 'heavy',   scale: 1.18, dmg: 19, range: 1.15, cd: 1.10, score: 300 }
  };

  /* ================= TEXTURES ================= */
  function hash(x, y) {
    let n = (x * 374761393 + y * 668265263) | 0;
    n = (n ^ (n >> 13)) * 1274126177;
    return ((n ^ (n >> 16)) >>> 0) / 4294967295;
  }
  const TS = 64;
  function makeWallTex(fn) {
    const t = new Uint32Array(TS * TS);
    for (let y = 0; y < TS; y++) {
      for (let x = 0; x < TS; x++) {
        const c = fn(x, y);
        t[y * TS + x] = (255 << 24) | ((c[2] | 0) << 16) | ((c[1] | 0) << 8) | (c[0] | 0);
      }
    }
    return t;
  }
  const concreteFn = (x, y) => {
    let v = 80 + hash(x, y) * 26 + hash(x >> 2, y >> 2) * 14;
    const bx = x % 32, by = y % 16;
    if (by < 2) v *= 0.45;
    if ((x + ((y / 16) | 0) * 16) % 32 < 2) v *= 0.55;
    if (hash(x * 3 + 7, y * 5 + 11) > 0.93) v *= 0.72;
    if (hash(x * 11 + 3, y * 13 + 5) > 0.97) v *= 1.18;
    return [v * 1.0, v * 0.98, v * 0.92];
  };
  const crateFn = (x, y) => {
    const edge = x < 3 || x > 60 || y < 3 || y > 60;
    const band = (x >= 25 && x <= 30) || (x >= 55 && x <= 60);
    const plank = y % 16;
    let v = 76 + hash(x >> 1, y) * 20 + hash(x, y >> 2) * 10;
    if (plank < 2) v *= 0.42;
    if (hash(x >> 4, y * 3) > 0.85) v *= 0.86;
    let r = (v + 26) | 0, g = (v * 0.58) | 0, b = (v * 0.36) | 0;
    if (edge) { r = 44; g = 34; b = 24; }
    if (band) { const m = 96 + hash(x, y) * 24; r = m; g = m * 0.96; b = m * 0.9; }
    return [r, g, b];
  };

  const wallTex = [makeWallTex(concreteFn), makeWallTex(crateFn)];

  function shadeSet(data, levels) {
    const out = [];
    for (let l = 0; l < levels; l++) {
      const f = 1 - l * 0.118;
      const a = new Uint32Array(data.length);
      for (let i = 0; i < data.length; i++) {
        const c = data[i];
        const al = c >>> 24;
        if (al < 8) { a[i] = 0; continue; }
        const r = ((c & 255) * f) | 0;
        const g = (((c >> 8) & 255) * f) | 0;
        const b = (((c >> 16) & 255) * f) | 0;
        a[i] = (al << 24) | (b << 16) | (g << 8) | r;
      }
      out.push(a);
    }
    return out;
  }
  const wallShades = [shadeSet(wallTex[0], 8), shadeSet(wallTex[1], 8)];

  /* ================= SPRITES ================= */
  function makeSprite(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    draw(g, w, h);
    const img = g.getImageData(0, 0, w, h);
    return { w, h, data: new Uint32Array(img.data.buffer.slice(0)) };
  }
  function rect(g, x, y, w, h, col) { g.fillStyle = col; g.fillRect(x, y, w, h); }

  function soldier(pal) {
    return makeSprite(40, 60, (g) => {
      rect(g, 12, 4, 16, 12, pal.helmet);
      rect(g, 13, 14, 14, 6, pal.face);
      rect(g, 15, 16, 4, 2, pal.eye);
      rect(g, 22, 16, 4, 2, pal.eye);
      rect(g, 10, 20, 20, 22, pal.vest);
      rect(g, 12, 22, 16, 5, pal.strap);
      rect(g, 12, 34, 16, 4, pal.strap);
      rect(g, 4, 21, 7, 16, pal.arm);
      rect(g, 29, 21, 7, 16, pal.arm);
      rect(g, 2, 34, 36, 5, pal.gun);
      rect(g, 33, 30, 4, 12, pal.gun);
      rect(g, 10, 42, 8, 15, pal.legs);
      rect(g, 22, 42, 8, 15, pal.legs);
      rect(g, 9, 56, 10, 4, pal.boot);
      rect(g, 21, 56, 10, 4, pal.boot);
    });
  }
  const spriteTex = {
    walker: soldier({ helmet: '#39424c', face: '#9a7850', eye: '#ff3b30', vest: '#4d5544', strap: '#2b2f26', arm: '#414838', gun: '#171a1f', legs: '#282e35', boot: '#14171b' }),
    shooter: soldier({ helmet: '#5a3630', face: '#a8825a', eye: '#ffd21f', vest: '#74492f', strap: '#3a2418', arm: '#513423', gun: '#121417', legs: '#2e2320', boot: '#111011' }),
    heavy: soldier({ helmet: '#3b444e', face: '#8d6c4c', eye: '#ff5a1f', vest: '#5d6452', strap: '#343a2e', arm: '#4a5142', gun: '#16191d', legs: '#2f353b', boot: '#13161a' }),
    med: makeSprite(24, 24, (g) => {
      rect(g, 2, 4, 20, 18, '#e8e8ea');
      rect(g, 2, 4, 20, 3, '#b9b9c0');
      rect(g, 10, 8, 4, 12, '#d3352b');
      rect(g, 6, 12, 12, 4, '#d3352b');
    }),
    ammo: makeSprite(24, 24, (g) => {
      rect(g, 2, 6, 20, 16, '#4c5334');
      rect(g, 2, 6, 20, 3, '#6a7448');
      rect(g, 5, 11, 4, 8, '#d9b45a');
      rect(g, 10, 11, 4, 8, '#d9b45a');
      rect(g, 15, 11, 4, 8, '#d9b45a');
    }),
    bolt: makeSprite(12, 12, (g) => {
      const grd = g.createRadialGradient(6, 6, 0, 6, 6, 6);
      grd.addColorStop(0, '#fffbe8');
      grd.addColorStop(0.45, '#ffb347');
      grd.addColorStop(1, 'rgba(255,90,20,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(6, 6, 6, 0, 7); g.fill();
    })
  };
  const spriteShades = {};
  for (const k in spriteTex) spriteShades[k] = shadeSet(spriteTex[k].data, 8);
  const flashShades = {};
  for (const k in spriteTex) {
    const src = spriteTex[k].data;
    const a = new Uint32Array(src.length);
    for (let i = 0; i < src.length; i++) {
      const c = src[i]; const al = c >>> 24;
      if (al < 8) { a[i] = 0; continue; }
      a[i] = (al << 24) | (200 << 16) | (200 << 8) | 210;
    }
    flashShades[k] = a;
  }

  /* ================= AUDIO ================= */
  const Sound = {
    ctx: null, master: null, noise: null, on: true,
    init() {
      if (this.ctx) return;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { this.on = false; return; }
      try {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.5;
        this.master.connect(this.ctx.destination);
        const len = Math.floor(this.ctx.sampleRate * 0.4);
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.noise = buf;
      } catch (e) { this.on = false; }
    },
    resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
    env(node, t0, a, d, peak) {
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + a);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
      node.connect(g); g.connect(this.master);
      return g;
    },
    burst(t0, dur, freq, q, peak) {
      const s = this.ctx.createBufferSource(); s.buffer = this.noise;
      const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      s.connect(f); this.env(f, t0, 0.004, dur, peak); s.start(t0); s.stop(t0 + dur + 0.05);
    },
    tone(t0, dur, f0, f1, type, peak) {
      const o = this.ctx.createOscillator(); o.type = type || 'square';
      o.frequency.setValueAtTime(f0, t0);
      if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
      this.env(o, t0, 0.006, dur, peak || 0.12); o.start(t0); o.stop(t0 + dur + 0.05);
    },
    play(name) {
      if (!this.on || !this.ctx) return;
      const t = this.ctx.currentTime;
      try {
        if (name === 'shot') { this.burst(t, 0.11, 1400, 0.9, 0.55); this.tone(t, 0.09, 160, 60, 'sine', 0.22); }
        else if (name === 'hit') { this.tone(t, 0.035, 1500, 900, 'square', 0.1); }
        else if (name === 'kill') { this.tone(t, 0.22, 320, 70, 'sawtooth', 0.14); }
        else if (name === 'hurt') { this.burst(t, 0.18, 260, 0.6, 0.4); this.tone(t, 0.16, 120, 50, 'sine', 0.2); }
        else if (name === 'reload') { this.tone(t, 0.03, 220, 160, 'square', 0.13); this.tone(t + 0.32, 0.05, 340, 200, 'square', 0.13); }
        else if (name === 'empty') { this.tone(t, 0.04, 110, 80, 'square', 0.1); }
        else if (name === 'wave') { this.tone(t, 0.16, 620, 620, 'sine', 0.13); this.tone(t + 0.18, 0.22, 880, 880, 'sine', 0.13); }
        else if (name === 'pick') { this.tone(t, 0.1, 520, 950, 'sine', 0.12); }
        else if (name === 'die') { this.tone(t, 0.7, 300, 40, 'sawtooth', 0.18); }
      } catch (e) {}
    }
  };

  /* ================= STATE ================= */
  const stage = $('#stage');
  const sceneCanvas = $('#scene');
  const sceneCtx = sceneCanvas.getContext('2d', { alpha: false });
  const fxCanvas = $('#fx');
  const fxCtx = fxCanvas.getContext('2d');

  let W = 320, H = 180, buf = null, buf32 = null, img = null, zbuf = null;
  let cssW = 360, cssH = 200, dpr = 1, pitchPx = 0, planeLen = 0.78;
  let ceilRow = null, floorRow = null;

  let posX = 11.5, posY = 11.5, dirAngle = 0, dirX = 1, dirY = 0, planeX = 0, planeY = 0;
  let pitch = 0;
  let walkPhase = 0, moveAmt = 0, bobT = 0;

  const game = {
    state: 'menu',
    wave: 1, score: 0, best: 0,
    health: CFG.maxHealth,
    ammo: CFG.magSize, reserve: CFG.startReserve,
    reloading: 0, fireCd: 0, spread: 0, recoil: 0, muzzle: 0,
    hitMarker: 0, dmgFlash: 0, kills: 0,
    toSpawn: [], spawnCd: 0, waveClearTimer: 0, waveDone: false,
    bannerT: 0, popupT: 0, alive: 0
  };

  let enemies = [];
  let pickups = [];
  let bolts = [];

  try { game.best = parseInt(localStorage.getItem('hisar_best') || '0', 10) || 0; } catch (e) { game.best = 0; }

  /* ================= INPUT ================= */
  const input = {
    fwd: 0, strafe: 0,
    stickId: null, stickBaseX: 0, stickBaseY: 0, stickDX: 0, stickDY: 0,
    lookId: null, lookLastX: 0, lookLastY: 0,
    firing: false,
    keys: Object.create(null)
  };

  const stickBase = $('#stickBase');
  const stickKnob = $('#stickKnob');
  const STICK_R = 46;

  function hideStick() {
    stickBase.classList.remove('on');
    stickBase.style.left = '-200px';
    stickBase.style.top = '-200px';
    input.stickDX = 0; input.stickDY = 0;
  }

  function onDown(e) {
    if (game.state !== 'playing') return;
    const x = e.clientX, y = e.clientY;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (x < cssW * 0.45 && input.stickId === null) {
      input.stickId = e.pointerId;
      input.stickBaseX = x; input.stickBaseY = y;
      stickBase.style.left = x + 'px';
      stickBase.style.top = y + 'px';
      stickBase.classList.add('on');
      stickKnob.style.transform = 'translate(0,0)';
      input.stickDX = 0; input.stickDY = 0;
    } else if (input.lookId === null) {
      input.lookId = e.pointerId;
      input.lookLastX = x; input.lookLastY = y;
    }
  }
  function onMove(e) {
    if (e.pointerId === input.stickId) {
      let dx = e.clientX - input.stickBaseX;
      let dy = e.clientY - input.stickBaseY;
      const d = Math.hypot(dx, dy);
      if (d > STICK_R) { dx = dx / d * STICK_R; dy = dy / d * STICK_R; }
      input.stickDX = dx / STICK_R;
      input.stickDY = dy / STICK_R;
      stickKnob.style.transform = 'translate(' + dx.toFixed(1) + 'px,' + dy.toFixed(1) + 'px)';
    } else if (e.pointerId === input.lookId) {
      const dx = e.clientX - input.lookLastX;
      const dy = e.clientY - input.lookLastY;
      input.lookLastX = e.clientX;
      input.lookLastY = e.clientY;
      dirAngle += dx * CFG.lookSens * 1.35;
      pitch = clamp(pitch - dy * CFG.lookSens * 0.85, -CFG.pitchLimit, CFG.pitchLimit);
    }
  }
  function onUp(e) {
    if (e.pointerId === input.stickId) { input.stickId = null; hideStick(); }
    if (e.pointerId === input.lookId) { input.lookId = null; }
  }

  stage.addEventListener('pointerdown', onDown, { passive: true });
  window.addEventListener('pointermove', onMove, { passive: true });
  window.addEventListener('pointerup', onUp, { passive: true });
  window.addEventListener('pointercancel', onUp, { passive: true });
  stage.addEventListener('contextmenu', (e) => e.preventDefault());

  const fireBtn = $('#fireBtn');
  const setFire = (v) => { input.firing = v; };
  fireBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); setFire(true); });
  fireBtn.addEventListener('pointerup', (e) => { e.stopPropagation(); setFire(false); });
  fireBtn.addEventListener('pointercancel', () => setFire(false));
  fireBtn.addEventListener('pointerleave', () => setFire(false));
  const reloadBtn = $('#reloadBtn');
  reloadBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); startReload(); });

  window.addEventListener('keydown', (e) => {
    input.keys[e.code] = true;
    if (e.code === 'KeyR') startReload();
    if (e.code === 'Escape' || e.code === 'KeyP') togglePause();
    if (e.code === 'Space') { setFire(true); e.preventDefault(); }
  });
  window.addEventListener('keyup', (e) => {
    input.keys[e.code] = false;
    if (e.code === 'Space') setFire(false);
  });

  /* ================= SIZING ================= */
  function buildSkyFloor() {
    ceilRow = new Uint32Array(H);
    floorRow = new Uint32Array(H);
    const horizon = H * 0.5;
    for (let y = 0; y < H; y++) {
      if (y < horizon) {
        const t = y / Math.max(1, horizon);
        ceilRow[y] = pack(lerp(8, 30, t * t), lerp(11, 36, t * t), lerp(16, 48, t * t));
      } else {
        const t = (y - horizon) / Math.max(1, H - horizon);
        floorRow[y] = pack(lerp(46, 15, t), lerp(39, 13, t), lerp(32, 11, t));
      }
    }
  }
  function pack(r, g, b) {
    return (255 << 24) | ((clamp(b, 0, 255) | 0) << 16) | ((clamp(g, 0, 255) | 0) << 8) | (clamp(r, 0, 255) | 0);
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    cssW = Math.max(200, rect.width);
    cssH = Math.max(160, rect.height);
    const aspect = cssW / cssH;
    const area = 80000;
    H = Math.round(Math.sqrt(area / aspect));
    W = Math.round(H * aspect);
    H = clamp(H, 120, 420);
    W = clamp(W, 140, 720);
    sceneCanvas.width = W;
    sceneCanvas.height = H;
    buf = new Uint8ClampedArray(W * H * 4);
    buf32 = new Uint32Array(buf.buffer);
    img = new ImageData(buf, W, H);
    zbuf = new Float32Array(W);
    planeLen = clamp(aspect * 0.36, 0.52, 0.86);
    buildSkyFloor();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    fxCanvas.width = Math.round(cssW * dpr);
    fxCanvas.height = Math.round(cssH * dpr);
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 250));

  /* ================= GAME LOGIC ================= */
  function resetGame() {
    posX = 11.5; posY = 11.5; dirAngle = 0; pitch = 0;
    game.score = 0; game.health = CFG.maxHealth;
    game.ammo = CFG.magSize; game.reserve = CFG.startReserve;
    game.reloading = 0; game.fireCd = 0; game.spread = 0; game.recoil = 0;
    game.kills = 0; game.dmgFlash = 0; game.hitMarker = 0;
    game.waveDone = false; game.waveClearTimer = 0;
    enemies = []; pickups = []; bolts = [];
    startWave(1);
  }

  function startWave(n) {
    game.wave = n;
    game.waveDone = false;
    game.waveClearTimer = 0;
    game.toSpawn = waveComp(n);
    game.spawnCd = 0.6;
    banner('الموجة ' + n, 1.6);
    Sound.play('wave');
  }

  function waveComp(n) {
    const list = [];
    const walkers = Math.min(3 + n, 13);
    for (let i = 0; i < walkers; i++) list.push('walker');
    if (n >= 2) for (let i = 0; i < Math.min(n - 1, 8); i++) list.push('shooter');
    if (n >= 4) for (let i = 0; i < Math.floor(n / 4); i++) list.push('heavy');
    for (let i = list.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = list[i]; list[i] = list[j]; list[j] = t;
    }
    return list;
  }

  const SPAWNS = [
    [2.5, 2.5], [21.5, 2.5], [2.5, 21.5], [21.5, 21.5],
    [12.5, 2.5], [12.5, 21.5], [2.5, 11.5], [21.5, 11.5],
    [7.5, 17.5], [16.5, 6.5], [17.5, 17.5], [6.5, 6.5]
  ];
  function spawnEnemy(type) {
    let best = null, bestD = -1;
    for (let i = 0; i < 8; i++) {
      const s = SPAWNS[(Math.random() * SPAWNS.length) | 0];
      const d = Math.hypot(s[0] - posX, s[1] - posY);
      if (d > bestD) { bestD = d; best = s; }
      if (d > 7) break;
    }
    if (!best) return;
    const cfg = ENEMY[type];
    const scaleHp = 1 + 0.07 * (game.wave - 1);
    const scaleSp = 1 + 0.015 * (game.wave - 1);
    enemies.push({
      type, x: best[0] + rndRange(-0.3, 0.3), y: best[1] + rndRange(-0.3, 0.3),
      hp: cfg.hp * scaleHp, maxHp: cfg.hp * scaleHp,
      speed: cfg.speed * scaleSp,
      cd: rndRange(0.4, 1.2), flash: 0, dying: 0, scale: cfg.scale,
      vOff: 0, strafeDir: Math.random() < 0.5 ? 1 : -1, strafeT: rndRange(0.5, 1.5)
    });
  }

  function aliveCount() {
    let n = 0;
    for (let i = 0; i < enemies.length; i++) if (!enemies[i].dying) n++;
    return n;
  }

  function moveEnt(e, dx, dy, r) {
    const nx = e.x + dx;
    if (!collides(nx, e.y, r)) e.x = nx;
    const ny = e.y + dy;
    if (!collides(e.x, ny, r)) e.y = ny;
  }

  function shoot() {
    game.ammo--;
    game.fireCd = CFG.fireInterval;
    game.recoil = 1;
    game.muzzle = 0.06;
    game.spread = Math.min(0.055, game.spread + 0.011);
    Sound.play('shot');
    const spreadAng = (Math.random() * 2 - 1) * (0.004 + game.spread);
    const ang = dirAngle + spreadAng;
    const ax = Math.cos(ang), ay = Math.sin(ang);

    let target = null, targetD = 1e9;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.dying) continue;
      const dx = e.x - posX, dy = e.y - posY;
      const d = Math.hypot(dx, dy);
      if (d > 24 || d < 0.05) continue;
      let da = Math.atan2(dy, dx) - ang;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      const halfW = Math.atan2(0.34 * e.scale, d);
      if (Math.abs(da) > halfW) continue;
      if (!los(posX, posY, e.x, e.y)) continue;
      if (d < targetD) { targetD = d; target = e; }
    }
    if (target) {
      target.hp -= CFG.damage;
      target.flash = 0.09;
      game.hitMarker = 0.12;
      Sound.play('hit');
      if (target.hp <= 0) killEnemy(target);
    } else {
      const wd = wallDistance(ax, ay);
      if (wd < 2.2) {
        // close wall: dust puff via spread bump only
      }
    }
  }

  function wallDistance(ax, ay) {
    let d = 0;
    while (d < 26) {
      d += 0.12;
      if (isWall(posX + ax * d, posY + ay * d)) return d;
    }
    return 26;
  }

  function killEnemy(e) {
    e.dying = 0.55;
    game.score += ENEMY[e.type].score;
    game.kills++;
    Sound.play('kill');
    popup('+' + ENEMY[e.type].score);
    const r = Math.random();
    if (r < 0.16) pickups.push({ type: 'ammo', x: e.x, y: e.y, t: 22, bob: Math.random() * 6 });
    else if (r < 0.26) pickups.push({ type: 'med', x: e.x, y: e.y, t: 22, bob: Math.random() * 6 });
  }

  function startReload() {
    if (game.state !== 'playing') return;
    if (game.reloading > 0) return;
    if (game.ammo >= CFG.magSize || game.reserve <= 0) return;
    game.reloading = CFG.reloadTime;
    Sound.play('reload');
    reloadBtn.classList.add('busy');
  }

  function hurtPlayer(dmg) {
    if (game.state !== 'playing') return;
    game.health -= dmg;
    game.dmgFlash = 1;
    Sound.play('hurt');
    if (game.health <= 0) {
      game.health = 0;
      playerDied();
    }
  }

  function playerDied() {
    game.state = 'dead';
    setFire(false);
    Sound.play('die');
    if (game.score > game.best) {
      game.best = game.score;
      try { localStorage.setItem('hisar_best', String(game.best)); } catch (e) {}
    }
    $('#finalScore').textContent = game.score;
    $('#finalWave').textContent = game.wave;
    $('#bestScore').textContent = game.best;
    show('deadScreen');
    if (navigator.vibrate) { try { navigator.vibrate(200); } catch (e) {} }
  }

  function updatePlayer(dt) {
    let fwd = 0, strafe = 0;
    const k = input.keys;
    if (k['KeyW'] || k['ArrowUp']) fwd += 1;
    if (k['KeyS'] || k['ArrowDown']) fwd -= 1;
    if (k['KeyA']) strafe -= 1;
    if (k['KeyD']) strafe += 1;
    if (k['ArrowLeft']) dirAngle -= 1.9 * dt;
    if (k['ArrowRight']) dirAngle += 1.9 * dt;
    fwd += -input.stickDY;
    strafe += input.stickDX;

    const mag = Math.hypot(fwd, strafe);
    if (mag > 1) { fwd /= mag; strafe /= mag; }
    moveAmt = Math.min(1, Math.hypot(fwd, strafe));

    if (moveAmt > 0.02) {
      const sp = CFG.moveSpeed * dt;
      const dx = (Math.cos(dirAngle) * fwd - Math.sin(dirAngle) * strafe) * sp;
      const dy = (Math.sin(dirAngle) * fwd + Math.cos(dirAngle) * strafe) * sp;
      moveEnt({ get x() { return posX; }, set x(v) { posX = v; }, get y() { return posY; }, set y(v) { posY = v; } }, dx, dy, CFG.playerRadius);
      walkPhase += dt * 9 * moveAmt;
    }
    bobT += dt;

    if (game.fireCd > 0) game.fireCd -= dt;
    if (game.reloading > 0) {
      game.reloading -= dt;
      if (game.reloading <= 0) {
        const need = CFG.magSize - game.ammo;
        const take = Math.min(need, game.reserve);
        game.ammo += take;
        game.reserve -= take;
        reloadBtn.classList.remove('busy');
      }
    }
    if (input.firing && game.fireCd <= 0 && game.reloading <= 0) {
      if (game.ammo > 0) shoot();
      else {
        if (game.reserve > 0) startReload();
        else { Sound.play('empty'); game.fireCd = 0.35; }
      }
    }
    game.spread = Math.max(0, game.spread - dt * 0.09);
    game.recoil = Math.max(0, game.recoil - dt * 5.5);
    game.muzzle = Math.max(0, game.muzzle - dt);
    game.hitMarker = Math.max(0, game.hitMarker - dt);
    game.dmgFlash = Math.max(0, game.dmgFlash - dt * 2.2);
    if (game.bannerT > 0) game.bannerT -= dt;
    if (game.popupT > 0) game.popupT -= dt;
  }

  function updateEnemies(dt) {
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.dying > 0) {
        e.dying -= dt;
        e.vOff = (0.55 - Math.max(0, e.dying)) * 0.9;
        e.scale = Math.max(0.3, ENEMY[e.type].scale * (e.dying / 0.55));
        if (e.dying <= 0) enemies.splice(i, 1);
        continue;
      }
      if (e.flash > 0) e.flash -= dt;
      const cfg = ENEMY[e.type];
      const dx = posX - e.x, dy = posY - e.y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const ux = dx / dist, uy = dy / dist;
      const see = dist < 18 && los(e.x, e.y, posX, posY);

      if (cfg.range > 3) {
        if (!see || dist > cfg.range * 0.8) {
          moveEnt(e, ux * e.speed * dt, uy * e.speed * dt, 0.3);
        } else if (dist < cfg.range * 0.45) {
          moveEnt(e, -ux * e.speed * 0.7 * dt, -uy * e.speed * 0.7 * dt, 0.3);
        } else {
          e.strafeT -= dt;
          if (e.strafeT <= 0) { e.strafeT = rndRange(0.7, 1.6); e.strafeDir *= -1; }
          moveEnt(e, -uy * e.strafeDir * e.speed * 0.55 * dt, ux * e.strafeDir * e.speed * 0.55 * dt, 0.3);
        }
      } else {
        moveEnt(e, ux * e.speed * dt, uy * e.speed * dt, 0.3);
      }

      e.cd -= dt;
      if (see && dist < cfg.range && e.cd <= 0) {
        e.cd = cfg.cd * rndRange(0.85, 1.2);
        if (cfg.range > 3) {
          bolts.push({ x: e.x + ux * 0.35, y: e.y + uy * 0.35, vx: ux * 6.5, vy: uy * 6.5, life: 3 });
          Sound.play('shot');
        } else {
          hurtPlayer(cfg.dmg);
        }
      }
    }
    // separation
    for (let i = 0; i < enemies.length; i++) {
      const a = enemies[i];
      if (a.dying) continue;
      for (let j = i + 1; j < enemies.length; j++) {
        const b = enemies[j];
        if (b.dying) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.001 && d < 0.62) {
          const push = (0.62 - d) * 0.5;
          const px = dx / d * push, py = dy / d * push;
          moveEnt(a, -px, -py, 0.28);
          moveEnt(b, px, py, 0.28);
        }
      }
    }
  }

  function updateBolts(dt) {
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.x += b.vx * dt; b.y += b.vy * dt; b.life -= dt;
      if (b.life <= 0 || isWall(b.x, b.y)) { bolts.splice(i, 1); continue; }
      if (Math.hypot(b.x - posX, b.y - posY) < 0.42) {
        hurtPlayer(13);
        bolts.splice(i, 1);
      }
    }
  }

  function updatePickups(dt) {
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.t -= dt;
      p.bob += dt * 3;
      if (p.t <= 0) { pickups.splice(i, 1); continue; }
      if (Math.hypot(p.x - posX, p.y - posY) < 0.6) {
        if (p.type === 'ammo') { game.reserve += 20; popup('+20 طلقة'); }
        else { game.health = Math.min(CFG.maxHealth, game.health + 22); popup('+22 صحة'); }
        Sound.play('pick');
        pickups.splice(i, 1);
      }
    }
  }

  function updateWaves(dt) {
    if (game.toSpawn.length > 0) {
      game.spawnCd -= dt;
      if (game.spawnCd <= 0 && aliveCount() < CFG.maxAlive) {
        spawnEnemy(game.toSpawn.pop());
        game.spawnCd = rndRange(0.35, 0.9);
      }
    } else if (!game.waveDone && aliveCount() === 0) {
      game.waveDone = true;
      game.waveClearTimer = CFG.breather;
      const bonus = 250 + game.wave * 100;
      game.score += bonus;
      game.reserve += 40;
      game.health = Math.min(CFG.maxHealth, game.health + 15);
      banner('خلصت الموجة ' + game.wave + '  +' + bonus, 2.6);
      Sound.play('wave');
    }
    if (game.waveDone) {
      game.waveClearTimer -= dt;
      if (game.waveClearTimer <= 0) startWave(game.wave + 1);
      else if (game.waveClearTimer < 3.2 && game.bannerT <= 0) {
        banner('الموجة ' + (game.wave + 1) + ' جاية', 0.6);
      }
    }
  }

  function update(dt) {
    updatePlayer(dt);
    updateEnemies(dt);
    updateBolts(dt);
    updatePickups(dt);
    updateWaves(dt);
    const dl = Math.hypot(dirX, dirY) || 1;
    dirX = Math.cos(dirAngle); dirY = Math.sin(dirAngle);
    planeX = -dirY * planeLen; planeY = dirX * planeLen;
    pitchPx = pitch * H;
  }

  /* ================= RENDER ================= */
  function renderWorld() {
    const horizon = H * 0.5 + pitchPx;
    const hy = clamp(Math.round(horizon), 0, H);
    for (let y = 0; y < hy; y++) buf32.fill(ceilRow[y], y * W, y * W + W);
    for (let y = hy; y < H; y++) buf32.fill(floorRow[y], y * W, y * W + W);

    for (let x = 0; x < W; x++) {
      const cameraX = (2 * x) / W - 1;
      const rdx = dirX + planeX * cameraX;
      const rdy = dirY + planeY * cameraX;
      let mapX = posX | 0, mapY = posY | 0;
      const ddx = Math.abs(1 / (rdx || 1e-6));
      const ddy = Math.abs(1 / (rdy || 1e-6));
      let stepX, stepY, sdx, sdy;
      if (rdx < 0) { stepX = -1; sdx = (posX - mapX) * ddx; } else { stepX = 1; sdx = (mapX + 1 - posX) * ddx; }
      if (rdy < 0) { stepY = -1; sdy = (posY - mapY) * ddy; } else { stepY = 1; sdy = (mapY + 1 - posY) * ddy; }
      let hit = 0, side = 0, tile = 0, guard = 0;
      while (!hit && guard++ < 120) {
        if (sdx < sdy) { sdx += ddx; mapX += stepX; side = 0; }
        else { sdy += ddy; mapY += stepY; side = 1; }
        if (mapX < 0 || mapY < 0 || mapX >= MAP_W || mapY >= MAP_H) { tile = 1; hit = 1; break; }
        tile = grid[mapY * MAP_W + mapX];
        if (tile) hit = 1;
      }
      let dist = side === 0 ? sdx - ddx : sdy - ddy;
      if (!(dist > 0.05)) dist = 0.05;
      zbuf[x] = dist;
      const lineH = H / dist;
      const drawStart = horizon - lineH * 0.5;
      const wallX = side === 0 ? (posY + dist * rdy) : (posX + dist * rdx);
      let texX = ((wallX - Math.floor(wallX)) * TS) | 0;
      if ((side === 0 && rdx > 0) || (side === 1 && rdy < 0)) texX = TS - 1 - texX;
      let lvl = Math.min(7, (dist * 1.25) | 0) + (side ? 1 : 0);
      if (lvl > 7) lvl = 7;
      const texArr = wallShades[tile === 2 ? 1 : 0][lvl];
      const step = TS / lineH;
      let y0 = Math.floor(drawStart);
      let y1 = Math.ceil(drawStart + lineH);
      let texPos = 0;
      if (y0 < 0) { texPos = -y0 * step; y0 = 0; }
      if (y1 > H) y1 = H;
      let p = y0 * W + x;
      for (let y = y0; y < y1; y++) {
        const ty = texPos & 63;
        buf32[p] = texArr[(ty << 6) + texX];
        texPos += step;
        p += W;
      }
    }
  }

  function renderSprites() {
    const list = [];
    const invDet = 1 / (planeX * dirY - dirX * planeY);
    function project(s) {
      const spx = s.x - posX, spy = s.y - posY;
      const tX = invDet * (dirY * spx - dirX * spy);
      const tY = invDet * (-planeY * spx + planeX * spy);
      return { tX, tY };
    }
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      const pr = project(e);
      if (pr.tY > 0.15) list.push({ kind: 'enemy', ref: e, tX: pr.tX, tY: pr.tY });
    }
    for (let i = 0; i < pickups.length; i++) {
      const p = pickups[i];
      const pr = project(p);
      if (pr.tY > 0.15) list.push({ kind: 'pickup', ref: p, tX: pr.tX, tY: pr.tY });
    }
    for (let i = 0; i < bolts.length; i++) {
      const b = bolts[i];
      const pr = project(b);
      if (pr.tY > 0.15) list.push({ kind: 'bolt', ref: b, tX: pr.tX, tY: pr.tY });
    }
    list.sort((a, b) => b.tY - a.tY);

    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      let texKey, scale, vOff, shades = null, flash = false;
      if (it.kind === 'enemy') {
        const e = it.ref;
        texKey = ENEMY[e.type].tex;
        scale = e.scale;
        vOff = e.vOff;
        shades = spriteShades[texKey];
        flash = e.flash > 0;
      } else if (it.kind === 'pickup') {
        texKey = it.ref.type === 'ammo' ? 'ammo' : 'med';
        scale = 0.42;
        vOff = 0.30 + Math.sin(it.ref.bob) * 0.04;
        shades = spriteShades[texKey];
      } else {
        texKey = 'bolt';
        scale = 0.12;
        vOff = 0.0;
        shades = spriteShades[texKey];
      }
      const tex = spriteTex[texKey];
      const tY = it.tY;
      const screenX = (W * 0.5) * (1 + it.tX / tY);
      const hPx = Math.abs(H / tY) * scale;
      const wPx = hPx * (tex.w / tex.h);
      if (wPx < 0.6 || hPx < 0.6) continue;
      const drawStartY = H * 0.5 + pitchPx - hPx * 0.5 + (vOff * H) / tY;
      let lvl = Math.min(7, (tY * 1.25) | 0);
      const data = flash ? flashShades[texKey] : shades[lvl];
      const x0 = Math.floor(screenX - wPx / 2);
      const x1 = Math.ceil(screenX + wPx / 2);
      const sy0 = Math.max(0, Math.floor(drawStartY));
      const sy1 = Math.min(H, Math.ceil(drawStartY + hPx));
      const stepY = tex.h / hPx;
      for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
        if (tY >= zbuf[x]) continue;
        const texX = ((x - x0) * tex.w / wPx) | 0;
        if (texX < 0 || texX >= tex.w) continue;
        let texYf = (sy0 - drawStartY) * stepY;
        let p = sy0 * W + x;
        for (let y = sy0; y < sy1; y++) {
          const ty = texYf | 0;
          if (ty >= 0 && ty < tex.h) {
            const c = data[ty * tex.w + texX];
            if ((c >>> 24) > 110) buf32[p] = c;
          }
          texYf += stepY;
          p += W;
        }
      }
    }
  }

  function renderFx() {
    const w = cssW, h = cssH;
    fxCtx.clearRect(0, 0, w, h);
    drawWeapon(w, h);
    drawCrosshair(w, h);
  }

  function drawWeapon(w, h) {
    const s = Math.min(w, h) / 560;
    const bob = Math.sin(walkPhase) * 5 * s * moveAmt;
    const rec = game.recoil * 18 * s;
    const sway = Math.cos(bobT * 1.15) * 2.5 * s * (1 - moveAmt * 0.45);
    const cx = w * 0.72 + sway;
    const cy = h + bob + rec * 0.55;
    fxCtx.save();
    fxCtx.translate(cx, cy);
    fxCtx.rotate(-0.055 + rec * 0.0022);
    fxCtx.scale(s, s);
    const poly = (pts, fill) => {
      fxCtx.beginPath();
      fxCtx.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) fxCtx.lineTo(pts[i][0], pts[i][1]);
      fxCtx.closePath();
      fxCtx.fillStyle = fill;
      fxCtx.fill();
    };
    // ---- stock + grip ----
    poly([[-26, -70], [34, -70], [50, 46], [-46, 46]], '#1c2026');
    poly([[-26, -70], [34, -70], [40, -40], [-32, -40]], '#252a31');
    // ---- magazine ----
    poly([[6, -78], [40, -78], [54, -12], [18, -6]], '#20252b');
    poly([[10, -74], [36, -74], [46, -20], [22, -16]], '#2b3138');
    // ---- receiver ----
    fxCtx.fillStyle = '#2a2f36';
    fxCtx.fillRect(-40, -186, 80, 112);
    fxCtx.fillStyle = '#333941';
    fxCtx.fillRect(-40, -186, 80, 12);
    fxCtx.fillStyle = '#1a1e23';
    fxCtx.fillRect(-40, -86, 80, 10);
    // ejection port
    fxCtx.fillStyle = '#14181c';
    fxCtx.fillRect(10, -160, 22, 30);
    // ---- handguard ----
    fxCtx.fillStyle = '#31373e';
    fxCtx.fillRect(-26, -300, 52, 120);
    fxCtx.fillStyle = '#3b4249';
    fxCtx.fillRect(-26, -300, 12, 120);
    fxCtx.fillStyle = '#22272c';
    for (let i = 0; i < 5; i++) fxCtx.fillRect(-24, -292 + i * 22, 48, 6);
    // ---- barrel ----
    fxCtx.fillStyle = '#3d444b';
    fxCtx.fillRect(-9, -392, 18, 96);
    fxCtx.fillStyle = '#4d555d';
    fxCtx.fillRect(-9, -392, 6, 96);
    // muzzle brake
    fxCtx.fillStyle = '#2b3137';
    fxCtx.fillRect(-13, -412, 26, 26);
    fxCtx.fillStyle = '#151a1e';
    fxCtx.fillRect(-13, -412, 26, 6);
    // front sight
    fxCtx.fillStyle = '#171c20';
    fxCtx.fillRect(-3, -424, 6, 16);
    // ---- hands ----
    fxCtx.fillStyle = '#a97f50';
    fxCtx.beginPath(); fxCtx.ellipse(-14, -262, 26, 30, 0.25, 0, 7); fxCtx.fill();
    fxCtx.fillStyle = '#8d6741';
    fxCtx.beginPath(); fxCtx.ellipse(-6, -236, 22, 16, 0.15, 0, 7); fxCtx.fill();
    fxCtx.fillStyle = '#a97f50';
    fxCtx.beginPath(); fxCtx.ellipse(26, -74, 30, 34, -0.15, 0, 7); fxCtx.fill();
    fxCtx.fillStyle = '#8d6741';
    fxCtx.beginPath(); fxCtx.ellipse(18, -50, 26, 18, -0.1, 0, 7); fxCtx.fill();
    // sleeve
    fxCtx.fillStyle = '#3a4230';
    poly([[40, -40], [96, -6], [86, 50], [34, 30]], '#39412f');
    // ---- muzzle flash ----
    if (game.muzzle > 0) {
      const f = clamp(game.muzzle / 0.06, 0, 1);
      fxCtx.globalAlpha = f;
      const grd = fxCtx.createRadialGradient(0, -424, 2, 0, -424, 80);
      grd.addColorStop(0, '#fffdf0');
      grd.addColorStop(0.3, '#ffd15a');
      grd.addColorStop(0.65, 'rgba(255,140,30,.55)');
      grd.addColorStop(1, 'rgba(255,90,10,0)');
      fxCtx.fillStyle = grd;
      fxCtx.beginPath(); fxCtx.arc(0, -424, 80, 0, 7); fxCtx.fill();
      fxCtx.globalAlpha = 1;
    }
    fxCtx.restore();
  }

  function drawCrosshair(w, h) {
    const cx = w / 2, cy = h / 2;
    const gap = 7 + game.spread * 900;
    const len = 8;
    fxCtx.save();
    fxCtx.lineWidth = 2;
    fxCtx.strokeStyle = 'rgba(240,208,137,.92)';
    fxCtx.shadowColor = 'rgba(0,0,0,.85)';
    fxCtx.shadowBlur = 4;
    fxCtx.beginPath();
    fxCtx.moveTo(cx - gap - len, cy); fxCtx.lineTo(cx - gap, cy);
    fxCtx.moveTo(cx + gap, cy); fxCtx.lineTo(cx + gap + len, cy);
    fxCtx.moveTo(cx, cy - gap - len); fxCtx.lineTo(cx, cy - gap);
    fxCtx.moveTo(cx, cy + gap); fxCtx.lineTo(cx, cy + gap + len);
    fxCtx.stroke();
    fxCtx.fillStyle = 'rgba(255,255,255,.85)';
    fxCtx.fillRect(cx - 1, cy - 1, 2, 2);
    if (game.hitMarker > 0) {
      fxCtx.strokeStyle = 'rgba(255,90,70,.95)';
      fxCtx.lineWidth = 2.5;
      const g2 = 6, l2 = 9;
      fxCtx.beginPath();
      fxCtx.moveTo(cx - g2 - l2, cy - g2 - l2); fxCtx.lineTo(cx - g2, cy - g2);
      fxCtx.moveTo(cx + g2, cy - g2); fxCtx.lineTo(cx + g2 + l2, cy - g2 - l2);
      fxCtx.moveTo(cx - g2 - l2, cy + g2 + l2); fxCtx.lineTo(cx - g2, cy + g2);
      fxCtx.moveTo(cx + g2, cy + g2); fxCtx.lineTo(cx + g2 + l2, cy + g2 + l2);
      fxCtx.stroke();
    }
    fxCtx.restore();
  }

  function render() {
    renderWorld();
    renderSprites();
    sceneCtx.putImageData(img, 0, 0);
    renderFx();
  }

  /* ================= UI ================= */
  const el = {
    waveNum: $('#waveNum'), scoreNum: $('#scoreNum'), hpFill: $('#hpFill'), hpText: $('#hpText'),
    ammoMag: $('#ammoMag'), ammoRes: $('#ammoRes'), ammoWrap: $('#ammoWrap'),
    banner: $('#banner'), popup: $('#popup'), dmg: $('#dmgVignette'), hud: $('#hud'), controls: $('#controls')
  };
  let lastHud = {};

  function banner(text, secs) {
    el.banner.textContent = text;
    el.banner.classList.add('on');
    game.bannerT = secs;
  }
  function popup(text) {
    el.popup.textContent = text;
    el.popup.classList.add('on');
    game.popupT = 0.5;
  }

  function updateHud() {
    if (lastHud.wave !== game.wave) { el.waveNum.textContent = game.wave; lastHud.wave = game.wave; }
    if (lastHud.score !== game.score) { el.scoreNum.textContent = game.score; lastHud.score = game.score; }
    const hp = Math.round(game.health);
    if (lastHud.hp !== hp) {
      el.hpFill.style.width = clamp(hp, 0, 100) + '%';
      el.hpFill.style.background = hp > 60 ? 'linear-gradient(90deg,#6fd08a,#a8e063)'
        : hp > 30 ? 'linear-gradient(90deg,#e8c05a,#f0d089)' : 'linear-gradient(90deg,#e05a4a,#ff8a7a)';
      el.hpText.textContent = hp;
      lastHud.hp = hp;
    }
    const am = game.reloading > 0 ? '..' : String(game.ammo);
    if (lastHud.ammo !== am) { el.ammoMag.textContent = am; lastHud.ammo = am; }
    if (lastHud.res !== game.reserve) { el.ammoRes.textContent = '/ ' + game.reserve; lastHud.res = game.reserve; }
    const low = game.ammo <= 6 && game.reloading <= 0;
    if (lastHud.low !== low) { el.ammoWrap.classList.toggle('low', low); lastHud.low = low; }
    if (game.bannerT <= 0 && el.banner.classList.contains('on')) el.banner.classList.remove('on');
    if (game.popupT <= 0 && el.popup.classList.contains('on')) el.popup.classList.remove('on');
    const dmgOp = game.dmgFlash > 0 ? clamp(game.dmgFlash, 0, 1) * 0.85 : 0;
    if (Math.abs((lastHud.dmg || 0) - dmgOp) > 0.03) { el.dmg.style.opacity = dmgOp; lastHud.dmg = dmgOp; }
  }

  function show(id) {
    ['startScreen', 'pauseScreen', 'deadScreen', 'rotateScreen'].forEach((s) => {
      $('#' + s).classList.toggle('hidden', s !== id);
    });
  }
  function hideScreens() {
    ['startScreen', 'pauseScreen', 'deadScreen', 'rotateScreen'].forEach((s) => $('#' + s).classList.add('hidden'));
  }

  function isPortrait() { return cssH > cssW * 1.02; }

  function beginPlay() {
    Sound.init();
    Sound.resume();
    hideScreens();
    el.hud.style.display = '';
    el.controls.style.display = '';
    resetGame();
    game.state = 'playing';
    lastHud = {};
    if (isPortrait() && !beginPlay.allowPortrait) {
      game.state = 'paused';
      show('rotateScreen');
    }
    if (stage.requestFullscreen) {
      stage.requestFullscreen().then(() => {
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
        setTimeout(resize, 120);
      }).catch(() => {});
    }
  }

  function togglePause() {
    if (game.state === 'playing') {
      game.state = 'paused';
      setFire(false);
      input.stickId = null; input.lookId = null; hideStick();
      show('pauseScreen');
    } else if (game.state === 'paused') {
      hideScreens();
      game.state = 'playing';
    }
  }

  $('#startBtn').addEventListener('click', beginPlay);
  $('#resumeBtn').addEventListener('click', () => { hideScreens(); game.state = 'playing'; });
  $('#restartBtn').addEventListener('click', () => { hideScreens(); beginPlay(); });
  $('#restartBtn2').addEventListener('click', () => { hideScreens(); beginPlay(); });
  $('#pauseBtn').addEventListener('click', togglePause);
  $('#playAnywayBtn').addEventListener('click', () => { beginPlay.allowPortrait = true; hideScreens(); game.state = 'playing'; resize(); });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'playing') togglePause();
  });

  /* ================= LOOP ================= */
  let last = 0, fpsAcc = 0, fpsN = 0, fpsAvg = 0;
  function frame(t) {
    requestAnimationFrame(frame);
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
    last = t;
    if (game.state === 'playing') update(dt);
    else { dirX = Math.cos(dirAngle); dirY = Math.sin(dirAngle); planeX = -dirY * planeLen; planeY = dirX * planeLen; pitchPx = pitch * H; }
    render();
    updateHud();
    fpsAcc += dt; fpsN++;
    if (fpsAcc >= 1) { fpsAvg = fpsN / fpsAcc; fpsAcc = 0; fpsN = 0; }
  }

  /* ================= BOOT ================= */
  resize();
  show('startScreen');
  el.hud.style.display = 'none';
  el.controls.style.display = 'none';
  requestAnimationFrame(frame);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }

  window.__hisar = {
    debug() {
      return {
        state: game.state, wave: game.wave, score: game.score, health: Math.round(game.health),
        ammo: game.ammo, reserve: game.reserve, enemies: aliveCount(), bolts: bolts.length,
        pickups: pickups.length, kills: game.kills, px: +posX.toFixed(2), py: +posY.toFixed(2),
        dir: +dirAngle.toFixed(2), pitch: +pitch.toFixed(2), W, H, cssW, cssH, fps: Math.round(fpsAvg)
      };
    },
    start() { beginPlay.allowPortrait = true; beginPlay(); },
    hurt(n) { hurtPlayer(n || 20); },
    addEnemy(type) { spawnEnemy(type || 'walker'); },
    setWave(n) { game.wave = n - 1; game.toSpawn = []; game.waveDone = true; game.waveClearTimer = 0.05; }
  };
})();
