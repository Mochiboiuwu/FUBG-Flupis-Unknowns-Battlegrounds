// ── DOM refs ──────────────────────────────────────────────────────────────────
const canvas = document.querySelector("#game");
const fpsCounter = document.querySelector("#fps-counter");
const fpsState = { frames: 0, elapsed: 0 };
const startScreen = document.querySelector("#start-screen");
const gameOverScreen = document.querySelector("#game-over-screen");
const startButton = document.querySelector("#start-button");
const practiceButton = document.querySelector("#practice-button");
const restartButton = document.querySelector("#restart-button");
const healthFill = document.querySelector("#health-fill");
const shieldFill = document.querySelector("#shield-fill");
const healthText = document.querySelector("#health-text");
const shieldText = document.querySelector("#shield-text");
const weaponName = document.querySelector("#weapon-name");
const ammoText = document.querySelector("#ammo-text");
const botCount = document.querySelector("#bot-count");
const killCount = document.querySelector("#kill-count");
const zoneText = document.querySelector("#zone-text");
const lootPrompt = document.querySelector("#loot-prompt");
const feed = document.querySelector("#message-feed");
const endKicker = document.querySelector("#end-kicker");
const endTitle = document.querySelector("#end-title");
const endStats = document.querySelector("#end-stats");
const mapCanvas = document.querySelector("#map-canvas");
const mapCtx = mapCanvas.getContext("2d");
const adsCanvas = document.querySelector("#ads-canvas");
const adsCtx = adsCanvas.getContext("2d");

// ── Constants ─────────────────────────────────────────────────────────────────
const WORLD_SIZE = 2400;
const HALF_WORLD = WORLD_SIZE / 2;
const PLAYER_HEIGHT = 4.2;
const GRAVITY = 38;
const BOT_COUNT = 50;
const LOOT_COUNT = 220;
const BUILDING_COUNT = 110;
const TREE_COUNT = 550;
const ROCK_COUNT = 260;
const DEG = Math.PI / 180;

const WATER_BODIES = [
  { x: -200, z: 140,  r: 58 },
  { x: 380,  z: -310, r: 44 },
  { x: -520, z: 450,  r: 72 },
  { x: 600,  z: 300,  r: 50 },
  { x: -100, z: -500, r: 38 },
  { x: 820,  z: -100, r: 46 },
];

// ── Input ─────────────────────────────────────────────────────────────────────
const keys = new Set();
const pointer = { locked: false, dx: 0, dy: 0 };
const mouse = { down: false };

// ── Three.js globals ──────────────────────────────────────────────────────────
const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const sensoryRaycaster = new THREE.Raycaster();
const tmpVec = new THREE.Vector3();
const tmpQuat = new THREE.Quaternion();

// Camera smoothing
const camSmooth = new THREE.Vector3();
let camSmoothInit = false;

// ══════════════════════════════ AUDIO ENGINE ══════════════════════════════════
let audioCtx = null;
let footstepTimer = 0;
let swimSoundTimer = 0;
let zoneBuzzTimer  = 0;

function getAudio() {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  }
  if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}

// ── Internal helpers ──────────────────────────────────────────────────────────
function _noiseBuf(ctx, dur) {
  const sr  = ctx.sampleRate;
  const buf = ctx.createBuffer(1, Math.ceil(sr * dur), sr);
  const d   = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function _noiseNode(ctx, dur) {
  const src = ctx.createBufferSource();
  src.buffer = _noiseBuf(ctx, dur);
  return src;
}

function _gain(ctx, val) {
  const g = ctx.createGain(); g.gain.value = val; return g;
}

function _gainEnv(ctx, peak, decay) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, ctx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + decay);
  return g;
}

function _lpf(ctx, freq) {
  const f = ctx.createBiquadFilter(); f.type = "lowpass";  f.frequency.value = freq; return f;
}
function _hpf(ctx, freq) {
  const f = ctx.createBiquadFilter(); f.type = "highpass"; f.frequency.value = freq; return f;
}

function _osc(ctx, type, freq, peak, decay) {
  const osc = ctx.createOscillator();
  const g   = _gainEnv(ctx, peak, decay);
  osc.type = type; osc.frequency.value = freq;
  osc.connect(g); osc.start(); osc.stop(ctx.currentTime + decay);
  return g;
}

// ── Weapon shots ──────────────────────────────────────────────────────────────
// Each weapon is layered: crack (high-freq transient) + bang (mid body) + boom (low tail)
const GUN_CFG = {
  fists:   { crackDec: 60, crackVol: 0.18, bangFreq: 220, bangDec: 0.06, bangVol: 0.22, boomFreq: 0,   boomVol: 0, dur: 0.08, lp: 1200, vol: 0.45 },
  pistol:  { crackDec: 32, crackVol: 0.90, bangFreq: 160, bangDec: 0.18, bangVol: 0.55, boomFreq: 90,  boomVol: 0.30, dur: 0.22, lp: 3200, vol: 0.78, ring: { f: 1800, v: 0.12, d: 0.10 } },
  smg:     { crackDec: 40, crackVol: 0.70, bangFreq: 200, bangDec: 0.12, bangVol: 0.45, boomFreq: 70,  boomVol: 0.18, dur: 0.14, lp: 2800, vol: 0.62 },
  ar:      { crackDec: 22, crackVol: 0.88, bangFreq: 120, bangDec: 0.20, bangVol: 0.60, boomFreq: 65,  boomVol: 0.35, dur: 0.22, lp: 2200, vol: 0.80 },
  rifle:   { crackDec: 18, crackVol: 0.92, bangFreq: 100, bangDec: 0.25, bangVol: 0.65, boomFreq: 58,  boomVol: 0.40, dur: 0.28, lp: 1800, vol: 0.85 },
  sniper:  { crackDec: 8,  crackVol: 1.10, bangFreq: 75,  bangDec: 0.50, bangVol: 0.80, boomFreq: 42,  boomVol: 0.65, dur: 0.65, lp: 1200, vol: 1.00, ring: { f: 280, v: 0.35, d: 0.45 } },
  shotgun: { crackDec: 10, crackVol: 1.10, bangFreq: 80,  bangDec: 0.40, bangVol: 0.90, boomFreq: 38,  boomVol: 0.80, dur: 0.60, lp: 900,  vol: 1.00 },
  lmg:     { crackDec: 20, crackVol: 0.85, bangFreq: 110, bangDec: 0.22, bangVol: 0.62, boomFreq: 60,  boomVol: 0.38, dur: 0.24, lp: 2000, vol: 0.82 },
};

function playShootSound(weaponId) {
  const ctx = getAudio(); if (!ctx) return;
  const c = GUN_CFG[weaponId] || GUN_CFG.ar;
  const now = ctx.currentTime;
  const master = _gain(ctx, c.vol);
  master.connect(ctx.destination);

  // Crack — broadband noise, very fast envelope
  const crack  = _noiseNode(ctx, c.dur);
  const crackG = ctx.createGain();
  crackG.gain.setValueAtTime(c.crackVol, now);
  crackG.gain.exponentialRampToValueAtTime(0.0001, now + c.dur * 0.25);
  const crackHp = _hpf(ctx, 1800);
  crack.connect(crackHp); crackHp.connect(crackG); crackG.connect(master);
  crack.start();

  // Bang — mid-freq filtered noise body
  const bang  = _noiseNode(ctx, c.dur);
  const bangG = ctx.createGain();
  bangG.gain.setValueAtTime(c.bangVol, now);
  bangG.gain.exponentialRampToValueAtTime(0.0001, now + c.dur * 0.6);
  const bangLp = _lpf(ctx, c.lp);
  const bangHp = _hpf(ctx, 180);
  bang.connect(bangHp); bangHp.connect(bangLp); bangLp.connect(bangG); bangG.connect(master);
  bang.start();

  // Boom — low oscillator tail
  if (c.boomFreq > 0) {
    const boomOsc = ctx.createOscillator();
    const boomG   = ctx.createGain();
    boomOsc.type = "sine"; boomOsc.frequency.value = c.boomFreq;
    boomG.gain.setValueAtTime(c.boomVol, now);
    boomG.gain.exponentialRampToValueAtTime(0.0001, now + c.dur * 0.85);
    boomOsc.connect(boomG); boomG.connect(master);
    boomOsc.start(); boomOsc.stop(now + c.dur);
  }

  // Optional metallic ring (pistol, sniper)
  if (c.ring) {
    const rOsc = ctx.createOscillator();
    const rG   = _gainEnv(ctx, c.ring.v, c.ring.d);
    rOsc.type = "sine"; rOsc.frequency.value = c.ring.f;
    rOsc.connect(rG); rG.connect(master);
    rOsc.start(); rOsc.stop(now + c.ring.d);
  }

  // Shotgun: second overlapping layer for spread width
  if (weaponId === "shotgun") {
    const s2 = _noiseNode(ctx, 0.45);
    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.65, now + 0.01);
    g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
    const lp2 = _lpf(ctx, 600);
    s2.connect(lp2); lp2.connect(g2); g2.connect(master);
    s2.start();
  }
}

// ── Footsteps ─────────────────────────────────────────────────────────────────
function playFootstep(inWater, crouching, sprinting) {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;

  if (inWater) {
    // Underwater splash: short noise through lowpass + oscillation
    const n = _noiseNode(ctx, 0.12);
    const g = _gainEnv(ctx, crouching ? 0.10 : 0.22, 0.12);
    const lp = _lpf(ctx, 700);
    const osc = ctx.createOscillator();
    const og  = _gainEnv(ctx, 0.08, 0.08);
    osc.type = "sine"; osc.frequency.value = 420;
    n.connect(lp); lp.connect(g); g.connect(ctx.destination);
    osc.connect(og); og.connect(ctx.destination);
    n.start(); osc.start(); osc.stop(now + 0.1);
    return;
  }

  const vol  = crouching ? 0.14 : sprinting ? 0.38 : 0.28;
  const dec  = crouching ? 70   : sprinting ? 40   : 55;
  const lp   = crouching ? 800  : sprinting ? 1400 : 1000;

  // Low thud (impact body)
  const thud = _noiseNode(ctx, 0.10);
  const tg   = ctx.createGain();
  tg.gain.setValueAtTime(vol, now);
  tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.10);
  const tLp = _lpf(ctx, lp);
  const tHp = _hpf(ctx, 60);
  thud.connect(tHp); tHp.connect(tLp); tLp.connect(tg); tg.connect(ctx.destination);
  thud.start();

  // Surface click (varies by context)
  const click = _noiseNode(ctx, 0.04);
  const cg    = ctx.createGain();
  cg.gain.setValueAtTime(vol * 0.5, now);
  cg.gain.exponentialRampToValueAtTime(0.0001, now + 0.04);
  const cHp = _hpf(ctx, 1200);
  click.connect(cHp); cHp.connect(cg); cg.connect(ctx.destination);
  click.start();

  // Sub-bass bump for running
  if (sprinting) {
    const bOsc = ctx.createOscillator();
    const bG   = _gainEnv(ctx, 0.15, 0.08);
    bOsc.type = "sine"; bOsc.frequency.setValueAtTime(90, now);
    bOsc.frequency.exponentialRampToValueAtTime(40, now + 0.08);
    bOsc.connect(bG); bG.connect(ctx.destination);
    bOsc.start(); bOsc.stop(now + 0.08);
  }
}

// ── Swim sound (called in a loop) ─────────────────────────────────────────────
function sfxSwim() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const n  = _noiseNode(ctx, 0.18);
  const g  = _gainEnv(ctx, 0.12, 0.18);
  const lp = _lpf(ctx, 500);
  const osc = ctx.createOscillator();
  const og  = _gainEnv(ctx, 0.05, 0.12);
  osc.type = "sine"; osc.frequency.value = 300 + Math.random() * 80;
  n.connect(lp); lp.connect(g); g.connect(ctx.destination);
  osc.connect(og); og.connect(ctx.destination);
  n.start(); osc.start(); osc.stop(now + 0.15);
}

// ── Jump / Land ───────────────────────────────────────────────────────────────
function sfxJump() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g   = _gainEnv(ctx, 0.14, 0.12);
  osc.type = "sine";
  osc.frequency.setValueAtTime(160, now);
  osc.frequency.exponentialRampToValueAtTime(80, now + 0.12);
  osc.connect(g); g.connect(ctx.destination);
  osc.start(); osc.stop(now + 0.13);
  // Cloth rustle
  const n = _noiseNode(ctx, 0.08);
  const ng = _gainEnv(ctx, 0.07, 0.08);
  const hp = _hpf(ctx, 2000);
  n.connect(hp); hp.connect(ng); ng.connect(ctx.destination);
  n.start();
}

function sfxLand(hard) {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const vol = hard ? 0.55 : 0.32;
  const n  = _noiseNode(ctx, 0.18);
  const g  = _gainEnv(ctx, vol, 0.18);
  const lp = _lpf(ctx, 600);
  const hp = _hpf(ctx, 50);
  n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(ctx.destination);
  n.start();
  const osc = ctx.createOscillator();
  const og  = _gainEnv(ctx, vol * 0.5, 0.15);
  osc.type = "sine";
  osc.frequency.setValueAtTime(hard ? 85 : 110, now);
  osc.frequency.exponentialRampToValueAtTime(30, now + 0.15);
  osc.connect(og); og.connect(ctx.destination);
  osc.start(); osc.stop(now + 0.18);
}

// ── Hit sounds ────────────────────────────────────────────────────────────────
function playHitSound() { // hit dealt to enemy
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  // Meaty impact thwack
  const n = _noiseNode(ctx, 0.07);
  const g = _gainEnv(ctx, 0.35, 0.07);
  const lp = _lpf(ctx, 900);
  const hp = _hpf(ctx, 150);
  n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(ctx.destination);
  n.start();
  const osc = ctx.createOscillator();
  const og  = _gainEnv(ctx, 0.15, 0.06);
  osc.type = "sine"; osc.frequency.setValueAtTime(320, now);
  osc.frequency.exponentialRampToValueAtTime(100, now + 0.06);
  osc.connect(og); og.connect(ctx.destination);
  osc.start(); osc.stop(now + 0.07);
}

function sfxHitReceived() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  // Sharp pain thud + body impact
  const n  = _noiseNode(ctx, 0.15);
  const g  = _gainEnv(ctx, 0.55, 0.15);
  const lp = _lpf(ctx, 500);
  n.connect(lp); lp.connect(g); g.connect(ctx.destination);
  n.start();
  // High-pitched ringing (ear damage)
  const osc = ctx.createOscillator();
  const og  = _gainEnv(ctx, 0.12, 0.40);
  osc.type = "sine"; osc.frequency.value = 3800;
  osc.connect(og); og.connect(ctx.destination);
  osc.start(); osc.stop(now + 0.42);
}

function sfxKill() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  // Short satisfying low thud + high sting
  const n  = _noiseNode(ctx, 0.20);
  const g  = _gainEnv(ctx, 0.40, 0.20);
  const lp = _lpf(ctx, 700);
  n.connect(lp); lp.connect(g); g.connect(ctx.destination);
  n.start();
  [600, 900, 1400].forEach((freq, i) => {
    const o  = ctx.createOscillator();
    const og = _gainEnv(ctx, 0.10, 0.18 - i * 0.04);
    o.type = "sine"; o.frequency.value = freq;
    o.connect(og); og.connect(ctx.destination);
    o.start(now + i * 0.035); o.stop(now + 0.22);
  });
}

function sfxDeath() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  // Low rumble fade + heartbeat stopping
  const n  = _noiseNode(ctx, 1.4);
  const g  = ctx.createGain();
  g.gain.setValueAtTime(0.50, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 1.4);
  const lp = _lpf(ctx, 300);
  n.connect(lp); lp.connect(g); g.connect(ctx.destination);
  n.start();
  [0, 0.30].forEach(offset => {
    const o = ctx.createOscillator();
    const og= _gainEnv(ctx, 0.30, 0.28);
    o.type = "sine"; o.frequency.setValueAtTime(55, now + offset);
    o.frequency.exponentialRampToValueAtTime(28, now + offset + 0.28);
    o.connect(og); og.connect(ctx.destination);
    o.start(now + offset); o.stop(now + offset + 0.30);
  });
  // High ringing fade
  const rOsc = ctx.createOscillator();
  const rG   = ctx.createGain();
  rG.gain.setValueAtTime(0.18, now + 0.05);
  rG.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
  rOsc.type = "sine"; rOsc.frequency.value = 2400;
  rOsc.connect(rG); rG.connect(ctx.destination);
  rOsc.start(now + 0.05); rOsc.stop(now + 1.3);
}

// ── Reload sounds ─────────────────────────────────────────────────────────────
const RELOAD_CFG = {
  fists:   { out: null,                                   in: null,                                    bolt: null },
  pistol:  { out: { lp: 2800, dec: 0.06, vol: 0.55 },   in: { lp: 3200, dec: 0.05, vol: 0.60 },    bolt: { lp: 4000, dec: 0.04, vol: 0.70, slideFreq: 280 } },
  smg:     { out: { lp: 2000, dec: 0.08, vol: 0.48 },   in: { lp: 2400, dec: 0.07, vol: 0.52 },    bolt: { lp: 3000, dec: 0.06, vol: 0.60, slideFreq: 240 } },
  ar:      { out: { lp: 1800, dec: 0.10, vol: 0.52 },   in: { lp: 2000, dec: 0.09, vol: 0.56 },    bolt: { lp: 2800, dec: 0.08, vol: 0.65, slideFreq: 200 } },
  rifle:   { out: { lp: 1600, dec: 0.10, vol: 0.55 },   in: { lp: 1800, dec: 0.09, vol: 0.58 },    bolt: { lp: 2600, dec: 0.09, vol: 0.68, slideFreq: 180 } },
  sniper:  { out: { lp: 1400, dec: 0.12, vol: 0.60 },   in: { lp: 1600, dec: 0.11, vol: 0.62 },    bolt: { lp: 2000, dec: 0.14, vol: 0.80, slideFreq: 140, heavy: true } },
  shotgun: { out: { lp: 1200, dec: 0.10, vol: 0.58 },   in: { lp: 1400, dec: 0.10, vol: 0.62 },    bolt: { lp: 1800, dec: 0.12, vol: 0.75, slideFreq: 160 } },
  lmg:     { out: { lp: 1400, dec: 0.14, vol: 0.60 },   in: { lp: 1600, dec: 0.13, vol: 0.65 },    bolt: { lp: 2200, dec: 0.11, vol: 0.72, slideFreq: 170 } },
};

function _reloadClick(cfg) {
  const ctx = getAudio(); if (!ctx || !cfg) return;
  const now = ctx.currentTime;
  const n  = _noiseNode(ctx, cfg.dec + 0.04);
  const g  = _gainEnv(ctx, cfg.vol, cfg.dec);
  const lp = _lpf(ctx, cfg.lp);
  const hp = _hpf(ctx, 300);
  n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(ctx.destination);
  n.start();
  // Metallic click transient
  const o = ctx.createOscillator();
  const og= _gainEnv(ctx, cfg.vol * 0.5, cfg.dec * 0.5);
  o.type = "triangle"; o.frequency.value = cfg.lp * 0.6;
  o.connect(og); og.connect(ctx.destination);
  o.start(); o.stop(now + cfg.dec * 0.6);
}

function sfxReloadOut(weaponId) {
  const c = RELOAD_CFG[weaponId]; if (!c?.out) return;
  _reloadClick(c.out);
}

function sfxReloadIn(weaponId) {
  const c = RELOAD_CFG[weaponId]; if (!c?.in) return;
  const ctx = getAudio(); if (!ctx) return;
  _reloadClick(c.in);
  // Satisfying snap click on insert
  setTimeout(() => {
    const ctx2 = getAudio(); if (!ctx2) return;
    const now = ctx2.currentTime;
    const o = ctx2.createOscillator();
    const g = _gainEnv(ctx2, 0.45, 0.04);
    o.type = "square"; o.frequency.setValueAtTime(800, now);
    o.frequency.exponentialRampToValueAtTime(200, now + 0.04);
    o.connect(g); g.connect(ctx2.destination);
    o.start(); o.stop(now + 0.05);
  }, 60);
}

function sfxReloadBolt(weaponId) {
  const c = RELOAD_CFG[weaponId]; if (!c?.bolt) return;
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  // Slide/bolt noise
  const n  = _noiseNode(ctx, c.bolt.dec + 0.06);
  const g  = _gainEnv(ctx, c.bolt.vol, c.bolt.dec + 0.06);
  const lp = _lpf(ctx, c.bolt.lp);
  const hp = _hpf(ctx, 400);
  n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(ctx.destination);
  n.start();
  // Metallic scrape sweep
  const o = ctx.createOscillator();
  const og= _gainEnv(ctx, c.bolt.vol * 0.65, c.bolt.dec);
  o.type = "sawtooth";
  o.frequency.setValueAtTime(c.bolt.slideFreq * 2, now);
  o.frequency.exponentialRampToValueAtTime(c.bolt.slideFreq * 0.5, now + c.bolt.dec);
  o.connect(og); og.connect(ctx.destination);
  o.start(); o.stop(now + c.bolt.dec + 0.02);
  // Heavy bolt slam for sniper/shotgun
  if (c.bolt.heavy) {
    const nh = _noiseNode(ctx, 0.12);
    const gh = _gainEnv(ctx, 0.70, 0.12);
    const lph = _lpf(ctx, 500);
    nh.connect(lph); lph.connect(gh); gh.connect(ctx.destination);
    nh.start(now + 0.05);
  }
}

// ── Pickup ────────────────────────────────────────────────────────────────────
function sfxPickup() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  [0, 0.06, 0.12].forEach((offset, i) => {
    const o = ctx.createOscillator();
    const g = _gainEnv(ctx, 0.12, 0.10);
    o.type = "sine";
    o.frequency.value = [880, 1100, 1320][i];
    o.connect(g); g.connect(ctx.destination);
    o.start(now + offset); o.stop(now + offset + 0.12);
  });
}

// ── Zone damage ───────────────────────────────────────────────────────────────
function sfxZoneDamage() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const o1 = ctx.createOscillator();
  const o2 = ctx.createOscillator();
  const g  = ctx.createGain();
  g.gain.setValueAtTime(0.20, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
  o1.type = "sawtooth"; o1.frequency.value = 55;
  o2.type = "sawtooth"; o2.frequency.value = 57.5; // slight detune for buzz
  const lp = _lpf(ctx, 400);
  o1.connect(lp); o2.connect(lp); lp.connect(g); g.connect(ctx.destination);
  o1.start(); o1.stop(now + 0.36);
  o2.start(); o2.stop(now + 0.36);
}

// ── Grenade sounds ────────────────────────────────────────────────────────────
function sfxGrenadeThrow() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const n  = _noiseNode(ctx, 0.18);
  const g  = ctx.createGain();
  g.gain.setValueAtTime(0.22, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
  const hp = _hpf(ctx, 1200);
  const lp = _lpf(ctx, 4000);
  n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(ctx.destination);
  n.start();
}

function sfxGrenadeBounce() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const o  = ctx.createOscillator();
  const g  = _gainEnv(ctx, 0.40, 0.10);
  o.type = "triangle";
  o.frequency.setValueAtTime(700, now);
  o.frequency.exponentialRampToValueAtTime(200, now + 0.10);
  o.connect(g); g.connect(ctx.destination);
  o.start(); o.stop(now + 0.11);
  const n  = _noiseNode(ctx, 0.06);
  const ng = _gainEnv(ctx, 0.25, 0.06);
  const hp = _hpf(ctx, 800);
  n.connect(hp); hp.connect(ng); ng.connect(ctx.destination);
  n.start();
}

function playGrenadeBlast() {
  const ctx = getAudio(); if (!ctx) return;
  const now = ctx.currentTime;
  const dur = 0.80;

  // Sub-bass boom
  const bOsc = ctx.createOscillator();
  const bG   = ctx.createGain();
  bG.gain.setValueAtTime(1.0, now);
  bG.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
  bOsc.type = "sine"; bOsc.frequency.setValueAtTime(48, now);
  bOsc.frequency.exponentialRampToValueAtTime(18, now + 0.55);
  bOsc.connect(bG); bG.connect(ctx.destination);
  bOsc.start(); bOsc.stop(now + 0.56);

  // Mid-crack body
  const n  = _noiseNode(ctx, dur);
  const g  = ctx.createGain();
  g.gain.setValueAtTime(1.0, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
  const lp = _lpf(ctx, 800);
  const hp = _hpf(ctx, 80);
  n.connect(hp); hp.connect(lp); lp.connect(g); g.connect(ctx.destination);
  n.start();

  // High transient crack
  const nc  = _noiseNode(ctx, 0.08);
  const gc  = _gainEnv(ctx, 0.90, 0.08);
  const hpc = _hpf(ctx, 2000);
  nc.connect(hpc); hpc.connect(gc); gc.connect(ctx.destination);
  nc.start();
}

// ── Weapons ───────────────────────────────────────────────────────────────────
const WEAPONS = {
  fists:   { id: "fists",   name: "Faust",           damage: 8,  range: 8,   fireRate: 2.2,  spread: 0.11,  magazine: 0,   reserve: 0,   reload: 0.1,  bulletSpeed: 0,   color: 0xffffff, recoil: 0.020 },
  pistol:  { id: "pistol",  name: "Pistole",          damage: 22, range: 95,  fireRate: 3.4,  spread: 0.026, magazine: 12,  reserve: 48,  reload: 1.1,  bulletSpeed: 220, color: 0xffe08a, recoil: 0.035 },
  smg:     { id: "smg",     name: "SMG",              damage: 14, range: 72,  fireRate: 10.5, spread: 0.050, magazine: 30,  reserve: 120, reload: 1.45, bulletSpeed: 260, color: 0x8bd6ff, recoil: 0.025 },
  ar:      { id: "ar",      name: "Sturmgewehr",      damage: 25, range: 130, fireRate: 7.0,  spread: 0.032, magazine: 30,  reserve: 120, reload: 1.60, bulletSpeed: 300, color: 0x88ff88, recoil: 0.038 },
  rifle:   { id: "rifle",   name: "Ranger Rifle",     damage: 31, range: 155, fireRate: 5.4,  spread: 0.010, magazine: 25,  reserve: 100, reload: 1.75, bulletSpeed: 320, color: 0xffb14a, recoil: 0.045 },
  sniper:  { id: "sniper",  name: "Scharfschuetze",   damage: 85, range: 380, fireRate: 0.8,  spread: 0.004, magazine: 5,   reserve: 20,  reload: 2.8,  bulletSpeed: 500, color: 0xddeeff, recoil: 0.120 },
  shotgun: { id: "shotgun", name: "Breacher",         damage: 10, range: 42,  fireRate: 1.1,  spread: 0.105, magazine: 6,   reserve: 30,  reload: 2.05, bulletSpeed: 180, color: 0xff7b6b, recoil: 0.075, pellets: 7 },
  lmg:     { id: "lmg",     name: "LMG",              damage: 18, range: 110, fireRate: 12.0, spread: 0.065, magazine: 100, reserve: 200, reload: 3.50, bulletSpeed: 280, color: 0xff9933, recoil: 0.028 },
};

// Bot weapon preference ranking (higher = better, used when deciding to swap loot)
const WEAPON_TIER = { fists: 0, pistol: 1, shotgun: 2, smg: 3, ar: 5, lmg: 5, rifle: 6, sniper: 7 };
// Per-weapon ideal engagement distance for tactical positioning
const WEAPON_RANGE_IDEAL = { fists: 6, pistol: 32, shotgun: 22, smg: 38, ar: 70, lmg: 65, rifle: 95, sniper: 150 };

const LOOT_TABLE = [
  { type: "weapon", weapon: "pistol",  weight: 7 },
  { type: "weapon", weapon: "smg",     weight: 5 },
  { type: "weapon", weapon: "ar",      weight: 5 },
  { type: "weapon", weapon: "rifle",   weight: 4 },
  { type: "weapon", weapon: "sniper",  weight: 2 },
  { type: "weapon", weapon: "shotgun", weight: 4 },
  { type: "weapon", weapon: "lmg",     weight: 2 },
  { type: "ammo", weapon: "pistol",  amount: 24,  weight: 7 },
  { type: "ammo", weapon: "smg",     amount: 60,  weight: 6 },
  { type: "ammo", weapon: "ar",      amount: 60,  weight: 6 },
  { type: "ammo", weapon: "rifle",   amount: 50,  weight: 5 },
  { type: "ammo", weapon: "sniper",  amount: 10,  weight: 3 },
  { type: "ammo", weapon: "shotgun", amount: 12,  weight: 5 },
  { type: "ammo", weapon: "lmg",     amount: 100, weight: 4 },
  { type: "shield", amount: 35, weight: 6 },
  { type: "medkit", amount: 45, weight: 4 },
  { type: "grenade", kind: "frag",  amount: 1, weight: 5 },
  { type: "grenade", kind: "smoke", amount: 1, weight: 4 },
  { type: "backpack", level: 1, weight: 5 },
  { type: "backpack", level: 2, weight: 3 },
  { type: "backpack", level: 3, weight: 1 },
];

// ── State ─────────────────────────────────────────────────────────────────────
const state = {
  running: false,
  phase: "menu",
  elapsed: 0,
  kills: 0,
  messages: [],
  nearestLoot: null,
  inWater: false,
  outsideZone: false,
  zone: {
    center: new THREE.Vector3(0, 0, 0),
    radius: 950,
    targetRadius: 950,
    shrinkTimer: 42,
    damageTimer: 0,
  },
  player: {
    position: new THREE.Vector3(0, 86, 0),
    velocity: new THREE.Vector3(),
    yaw: 0,
    pitch: -0.42,
    health: 100,
    shield: 0,
    grounded: false,
    parachute: true,
    noiseTimer: 0,
    lastShotPosition: new THREE.Vector3(),
    inventory: {
      primary: null,
      secondary: null,
      activeSlot: "primary",
      grenadeSlot: null,   // { kind: "frag"|"smoke", amount: N }
      armorSlot: null,     // placeholder – no armor items yet
      backpack: 0,         // 0 = no backpack, 1–3 = level
      items: [],           // general bag items (overflow grenades, etc.)
      ammo: { pistol: 0, smg: 0, ar: 0, rifle: 0, sniper: 0, shotgun: 0, lmg: 0 },
    },
    current: null,
    reloadTimer: 0,
    fireCooldown: 0,
    recoilAccum: 0,
    aiming: false,
    crouchAmt: 0,
  },
};
state.player.current = createWeaponInstance("fists");

// ── Graphics Settings ─────────────────────────────────────────────────────────
// Central config object — hook a settings UI into this later
const graphicsSettings = {
  aa:             "taa_high",  // off | msaa | taa_low | taa_med | taa_high
  ssao:           "off",       // off | low | med | high
  textureQuality: "512",       // 256 | 512 | 1024 | 2048 | 4096  (px per texture)
  shadowSize:     2048,        // 528 | 720 | 1024 | 2048 | 4096 | 6000 | 8000
  shadowSoftness: "pcfsoft",   // basic | pcf | pcfsoft | vsm
  reflections:    "off",       // off | low | med | high | ultra
  pbr:            "off",       // off | on
  grassDensity:   "high",      // off | low | med | high
  renderScale:    1.0,
  fogDensity:     0.0010,
};
// Restore saved settings (written on every "Übernehmen" in the settings panel)
try {
  const saved = JSON.parse(localStorage.getItem("fubg-graphics") || "{}");
  for (const k of Object.keys(graphicsSettings)) if (k in saved) graphicsSettings[k] = saved[k];
} catch (e) { /* corrupted storage — keep defaults */ }
// Clamp to sane maxima — the old 8000er shadows / "8K" textures tanked every GPU
// (a 8000² shadow map alone is 256 MB redrawn per frame; 4096² canvas textures
// take minutes to generate in JS). Old saved values are migrated down.
if (Number(graphicsSettings.shadowSize) > 4096) graphicsSettings.shadowSize = 4096;
if (parseInt(graphicsSettings.textureQuality) > 2048) graphicsSettings.textureQuality = "2048";

// ── Renderer ──────────────────────────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
// antialias: false because TAA handles AA; enabling both wastes GPU and blurs TAA jitter
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false; // TAA pipeline manages clearing manually

// ── TAA (Temporal Anti-Aliasing — Very High) ──────────────────────────────────
// Halton low-discrepancy sequence for stable sub-pixel jitter across N frames
function halton(i, b) {
  let f = 1, r = 0;
  while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); }
  return r;
}
let TAA_N = 16; // mutable — settings menu changes this
const taaJitter = Array.from({ length: TAA_N }, (_, k) => [
  halton(k + 1, 2) - 0.5,  // X: Halton base-2
  halton(k + 1, 3) - 0.5,  // Y: Halton base-3
]);
let taaFrame = 0;
let taaPrevYaw = 0, taaPrevPitch = 0;
const taaPrevCamPos = new THREE.Vector3();
let taaW = 0, taaH = 0;
let taaSceneSamples = 4; // MSAA samples inside the TAA scene target — set by applyAA()
let rtScene, rtHistoryA, rtHistoryB; // rtScene = current frame; A/B = ping-pong history

function makeTaaRT(w, h, msaa, depth = false) {
  return new THREE.WebGLRenderTarget(w, h, {
    samples:    msaa,
    minFilter:  THREE.LinearFilter,
    magFilter:  THREE.LinearFilter,
    format:     THREE.RGBAFormat,
    type:       THREE.UnsignedByteType,
    depthBuffer: depth, // only the scene RT needs depth
  });
}

function initTaaTargets() {
  const dpr = renderer.getPixelRatio() * graphicsSettings.renderScale;
  taaW = Math.floor(window.innerWidth  * dpr);
  taaH = Math.floor(window.innerHeight * dpr);
  if (rtScene)    rtScene.dispose();
  if (rtHistoryA) rtHistoryA.dispose();
  if (rtHistoryB) rtHistoryB.dispose();
  rtScene    = makeTaaRT(taaW, taaH, taaSceneSamples, true); // MSAA inside TAA for sharper geometry edges
  rtHistoryA = makeTaaRT(taaW, taaH, 0);
  rtHistoryB = makeTaaRT(taaW, taaH, 0);
  // Keep texel size uniform in sync with actual RT dimensions
  if (taaBlendMat) taaBlendMat.uniforms.uTexelSize.value.set(1 / taaW, 1 / taaH);
}

// Full-screen blend shader — merges current frame with temporal history
const taaBlendMat = new THREE.ShaderMaterial({
  uniforms: {
    tCurr:      { value: null },
    tPrev:      { value: null },
    uBlend:     { value: 0.25 },
    uTexelSize: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tCurr;
    uniform sampler2D tPrev;
    uniform float uBlend;
    uniform vec2 uTexelSize;
    varying vec2 vUv;
    void main() {
      vec4 curr = texture2D(tCurr, vUv);
      // Full 3x3 neighbourhood min/max for variance clipping (anti-ghosting)
      vec4 nMin = curr, nMax = curr;
      vec4 s;
      s = texture2D(tCurr, vUv + vec2(-1.0,  0.0) * uTexelSize); nMin = min(nMin, s); nMax = max(nMax, s);
      s = texture2D(tCurr, vUv + vec2( 1.0,  0.0) * uTexelSize); nMin = min(nMin, s); nMax = max(nMax, s);
      s = texture2D(tCurr, vUv + vec2( 0.0, -1.0) * uTexelSize); nMin = min(nMin, s); nMax = max(nMax, s);
      s = texture2D(tCurr, vUv + vec2( 0.0,  1.0) * uTexelSize); nMin = min(nMin, s); nMax = max(nMax, s);
      s = texture2D(tCurr, vUv + vec2(-1.0, -1.0) * uTexelSize); nMin = min(nMin, s); nMax = max(nMax, s);
      s = texture2D(tCurr, vUv + vec2( 1.0, -1.0) * uTexelSize); nMin = min(nMin, s); nMax = max(nMax, s);
      s = texture2D(tCurr, vUv + vec2(-1.0,  1.0) * uTexelSize); nMin = min(nMin, s); nMax = max(nMax, s);
      s = texture2D(tCurr, vUv + vec2( 1.0,  1.0) * uTexelSize); nMin = min(nMin, s); nMax = max(nMax, s);
      // Slightly shrink the clamp box — rejects stale history harder (less ghosting)
      vec4 mid = (nMin + nMax) * 0.5;
      nMin = mix(mid, nMin, 0.85);
      nMax = mix(mid, nMax, 0.85);
      vec4 clampedPrev = clamp(texture2D(tPrev, vUv), nMin, nMax);
      gl_FragColor = mix(clampedPrev, curr, uBlend);
    }`,
  depthTest: false, depthWrite: false,
});

// Full-screen blit shader — copies final accumulated frame to screen.
// Doubles as the color-grading pass: filmic tone curve, saturation, vignette.
const taaBlitMat = new THREE.ShaderMaterial({
  uniforms: { tMap: { value: null } },
  vertexShader:   `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tMap;
    varying vec2 vUv;
    // ACES filmic approximation (Narkowicz)
    vec3 aces(vec3 x) {
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }
    void main() {
      vec3 c = texture2D(tMap, vUv).rgb;
      c = aces(c * 0.96);                       // filmic highlight rolloff, slightly dimmed
      float l = dot(c, vec3(0.299, 0.587, 0.114));
      c = mix(vec3(l), c, 0.93);                // desaturate — softer, less garish look
      vec2 q = vUv - 0.5;
      c *= 1.0 - dot(q, q) * 0.32;              // vignette
      gl_FragColor = vec4(c, 1.0);
    }`,
  depthTest: false, depthWrite: false,
});

const _taaFSQuad = new THREE.PlaneGeometry(2, 2);
const _taaBlendMesh = new THREE.Mesh(_taaFSQuad, taaBlendMat);
const _taaBlitMesh  = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), taaBlitMat);
const _taaBlendScene = new THREE.Scene(); _taaBlendScene.add(_taaBlendMesh);
const _taaBlitScene  = new THREE.Scene(); _taaBlitScene.add(_taaBlitMesh);
const _taaOrtho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

initTaaTargets();

// ── Scene ─────────────────────────────────────────────────────────────────────
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x7bb4d6);
scene.fog = new THREE.FogExp2(0x94c4db, 0.0010);

const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 1400);
camera.rotation.order = "YXZ";

const sun = new THREE.DirectionalLight(0xfff8ee, 1.7);
sun.position.set(200, 320, 100);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left   = -260;
sun.shadow.camera.right  =  260;
sun.shadow.camera.top    =  260;
sun.shadow.camera.bottom = -260;
sun.shadow.camera.near   = 1;
sun.shadow.camera.far    = 900;
sun.shadow.bias = -0.0003;
scene.add(sun);
// sun.target is in scene by default; we move it each frame to follow the player
scene.add(new THREE.HemisphereLight(0xc8dff0, 0x565b48, 0.72)); // brighter ground bounce — keeps house ceilings readable
scene.add(new THREE.AmbientLight(0x2e3440, 0.5)); // soft interior fill

// ── Sky dome — procedural gradient + sun disc + animated clouds ──────────────
const skyUniforms = {
  time:   { value: 0 },
  sunDir: { value: new THREE.Vector3(200, 320, 100).normalize() },
};
const skyMat = new THREE.ShaderMaterial({
  uniforms: skyUniforms,
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  vertexShader: `
    varying vec3 vDir;
    void main() {
      vDir = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform float time;
    uniform vec3 sunDir;
    varying vec3 vDir;

    float hash21(vec2 p) {
      p = fract(p * vec2(234.34, 435.345));
      p += dot(p, p + 34.23);
      return fract(p.x * p.y);
    }
    float noise2(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
                 mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 4; i++) { v += noise2(p) * a; p *= 2.13; a *= 0.5; }
      return v;
    }

    void main() {
      vec3 d = normalize(vDir);
      float h = d.y;

      // Vertical gradient — horizon matches the fog color for a seamless blend
      vec3 horizon = vec3(0.58, 0.77, 0.86);
      vec3 mid     = vec3(0.40, 0.65, 0.85);
      vec3 zenith  = vec3(0.16, 0.38, 0.68);
      vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
      col = mix(col, zenith, smoothstep(0.2, 0.75, h));
      col = mix(col, horizon * 0.94, smoothstep(0.0, -0.12, h)); // ground haze below horizon

      float sunAmt = max(dot(d, sunDir), 0.0);
      col += vec3(1.0, 0.75, 0.45) * pow(sunAmt, 6.0) * 0.14;    // warm haze around sun

      // Clouds projected onto a virtual plane, slow drift
      if (h > 0.015) {
        vec2 cuv = d.xz / (h + 0.15);
        vec2 drift = vec2(time * 0.008, time * 0.0045);
        float n = fbm(cuv * 0.9 + drift);
        n += fbm(cuv * 2.6 - drift * 1.7) * 0.35;
        float cov = smoothstep(0.62, 0.95, n);
        float hFade = smoothstep(0.015, 0.12, h);
        vec3 cloudCol = mix(vec3(0.78, 0.82, 0.88), vec3(1.0, 0.99, 0.97), smoothstep(0.6, 1.15, n));
        cloudCol += vec3(1.0, 0.9, 0.7) * pow(sunAmt, 3.0) * 0.18; // sun-lit edges
        col = mix(col, cloudCol, cov * hFade * 0.88);
      }

      // Sun disc + glow (over clouds)
      col += vec3(1.0, 0.93, 0.78) * pow(sunAmt, 900.0) * 2.6;
      col += vec3(1.0, 0.86, 0.60) * pow(sunAmt, 22.0) * 0.16;

      gl_FragColor = vec4(col, 1.0);
    }`,
});
const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(1250, 32, 16), skyMat);
skyMesh.frustumCulled = false;
skyMesh.renderOrder = -1;
scene.add(skyMesh);

const root = new THREE.Group();
scene.add(root);

// ── Arrays ────────────────────────────────────────────────────────────────────
const colliders = [];
const lootItems = [];
const bots = [];
const bullets = [];
const particles = [];
const grenades = [];      // live thrown grenades (frag + smoke)
const smokeClouds = [];   // active smoke clouds that block line-of-sight
let colliderMeshes = [];  // cached c.mesh list for LOS raycasts (rebuilt per world)

// ── Procedural HD Texture Generator ──────────────────────────────────────────
const _texCache = {};
function makeTex(key, size, drawFn) {
  // Scale base size by quality setting (512 = default); hard cap at 2048
  const qScale = Math.min(parseInt(graphicsSettings.textureQuality), 2048) / 512;
  const actualSize = Math.max(64, Math.round(size * qScale));
  const cacheKey = key + "_" + actualSize;
  if (_texCache[cacheKey]) return _texCache[cacheKey];
  const cv = document.createElement("canvas");
  cv.width = cv.height = actualSize;
  const cx = cv.getContext("2d");
  drawFn(cx, actualSize);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  _texCache[cacheKey] = t;
  return t;
}
// Simple pseudo-random value noise (no library needed)
function vnoise(x, y, seed = 0) {
  const n = Math.sin(x * 127.1 + y * 311.7 + seed * 43.3) * 43758.5453;
  return n - Math.floor(n);
}
function fbm(x, y, oct = 4, seed = 0) {
  let v = 0, amp = 0.5, freq = 1, max = 0;
  for (let i = 0; i < oct; i++) {
    v += vnoise(x * freq, y * freq, seed + i) * amp;
    max += amp; amp *= 0.5; freq *= 2.1;
  }
  return v / max;
}
function genNormalMap(heightFn, size) {
  const cv = document.createElement("canvas");
  cv.width = cv.height = size;
  const cx = cv.getContext("2d");
  const img = cx.createImageData(size, size);
  const s = 1 / size;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const ux = x / size, uy = y / size;
      const dx = (heightFn(ux + s, uy) - heightFn(ux - s, uy)) * 6;
      const dy = (heightFn(ux, uy + s) - heightFn(ux, uy - s)) * 6;
      const idx = (y * size + x) * 4;
      img.data[idx]     = Math.floor((-dx * 0.5 + 0.5) * 255);
      img.data[idx + 1] = Math.floor((-dy * 0.5 + 0.5) * 255);
      img.data[idx + 2] = 255;
      img.data[idx + 3] = 255;
    }
  }
  cx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ── Individual texture generators ─────────────────────────────────────────────
function texGrass(key, baseH, baseS, baseL) {
  return makeTex(key, 512, (cx, S) => {
    // Base fill
    cx.fillStyle = `hsl(${baseH},${baseS}%,${baseL}%)`;
    cx.fillRect(0, 0, S, S);
    // Layered color noise via random tiny rects
    for (let i = 0; i < 8000; i++) {
      const x = Math.random() * S, y = Math.random() * S;
      const l = baseL + (Math.random() - 0.5) * 18;
      const s = baseS + (Math.random() - 0.5) * 12;
      cx.fillStyle = `hsla(${baseH + (Math.random()-0.5)*10},${s}%,${l}%,0.18)`;
      cx.fillRect(x, y, 2 + Math.random() * 2, 2 + Math.random() * 2);
    }
    // Grass blades
    for (let i = 0; i < 2800; i++) {
      const x = Math.random() * S, y = Math.random() * S;
      const h2 = 4 + Math.random() * 9;
      const l2 = baseL + (Math.random() - 0.5) * 22;
      cx.strokeStyle = `hsl(${baseH + (Math.random()-0.5)*8},${baseS+5}%,${l2}%)`;
      cx.lineWidth = 0.8 + Math.random() * 0.8;
      cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + (Math.random()-0.5)*3, y - h2); cx.stroke();
    }
    // Subtle dirt patches
    for (let i = 0; i < 14; i++) {
      const px = Math.random() * S, py = Math.random() * S;
      const r = 8 + Math.random() * 18;
      const g = cx.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, "rgba(110,74,38,0.22)");
      g.addColorStop(1, "rgba(110,74,38,0)");
      cx.fillStyle = g; cx.beginPath(); cx.arc(px, py, r, 0, Math.PI*2); cx.fill();
    }
  });
}

function texDirt() {
  return makeTex("dirt", 512, (cx, S) => {
    cx.fillStyle = "#7a5c34";
    cx.fillRect(0, 0, S, S);
    for (let i = 0; i < 12000; i++) {
      const x = Math.random() * S, y = Math.random() * S;
      const v = (Math.random() - 0.5) * 30;
      cx.fillStyle = `rgba(${Math.floor(120+v)},${Math.floor(80+v*0.6)},${Math.floor(40+v*0.3)},0.25)`;
      cx.fillRect(x, y, 1.5 + Math.random()*2, 1.5 + Math.random()*2);
    }
    // Pebbles
    for (let i = 0; i < 60; i++) {
      const px = Math.random()*S, py = Math.random()*S, pr = 1+Math.random()*3;
      cx.fillStyle = `rgba(${100+Math.random()*40},${80+Math.random()*30},${60+Math.random()*20},0.5)`;
      cx.beginPath(); cx.ellipse(px, py, pr, pr*0.7, Math.random()*Math.PI, 0, Math.PI*2); cx.fill();
    }
  });
}

function texAsphalt() {
  return makeTex("asphalt", 512, (cx, S) => {
    cx.fillStyle = "#2c3133";
    cx.fillRect(0, 0, S, S);
    for (let i = 0; i < 16000; i++) {
      const x = Math.random()*S, y = Math.random()*S;
      const v = Math.floor((Math.random()-0.5)*22);
      cx.fillStyle = `rgba(${40+v},${45+v},${48+v},0.3)`;
      cx.fillRect(x, y, 1+Math.random()*1.5, 1+Math.random()*1.5);
    }
    // Gravel specs
    for (let i = 0; i < 200; i++) {
      const px = Math.random()*S, py = Math.random()*S;
      cx.fillStyle = `rgba(${80+Math.random()*40},${80+Math.random()*40},${80+Math.random()*40},0.35)`;
      cx.beginPath(); cx.arc(px, py, 0.5+Math.random()*1.5, 0, Math.PI*2); cx.fill();
    }
  });
}

function texConcrete(key, r, g, b) {
  return makeTex(key, 512, (cx, S) => {
    cx.fillStyle = `rgb(${r},${g},${b})`;
    cx.fillRect(0, 0, S, S);
    // Fine grain noise
    for (let i = 0; i < 18000; i++) {
      const x = Math.random()*S, y = Math.random()*S;
      const v = Math.floor((Math.random()-0.5)*28);
      cx.fillStyle = `rgba(${r+v},${g+v},${b+v},0.22)`;
      cx.fillRect(x, y, 1+Math.random()*2, 1+Math.random()*2);
    }
    // Horizontal form lines (concrete shuttering)
    for (let y = 0; y < S; y += 32 + Math.random()*16) {
      cx.strokeStyle = `rgba(${r-20},${g-20},${b-20},0.18)`;
      cx.lineWidth = 0.8;
      cx.beginPath(); cx.moveTo(0, y); cx.lineTo(S, y); cx.stroke();
    }
    // Random cracks
    for (let i = 0; i < 4; i++) {
      cx.strokeStyle = `rgba(${r-35},${g-35},${b-35},0.28)`;
      cx.lineWidth = 0.7;
      cx.beginPath();
      let cx2 = Math.random()*S, cy2 = Math.random()*S;
      cx.moveTo(cx2, cy2);
      for (let j = 0; j < 6; j++) { cx2+=(Math.random()-0.5)*40; cy2+=(Math.random()-0.5)*40; cx.lineTo(cx2,cy2); }
      cx.stroke();
    }
  });
}

function texBrick() {
  return makeTex("wall2", 512, (cx, S) => {
    cx.fillStyle = "#9a6040";
    cx.fillRect(0, 0, S, S);
    const bW = 64, bH = 28;
    for (let row = 0; row * bH < S + bH; row++) {
      const offset = (row % 2) * bW * 0.5;
      for (let col = -1; col * bW < S + bW; col++) {
        const x = col * bW + offset, y = row * bH;
        // Brick color variation
        const rv = Math.floor((Math.random()-0.5)*22);
        const sv = Math.floor((Math.random()-0.5)*8);
        cx.fillStyle = `rgb(${154+rv},${88+sv+rv*0.3},${58+rv*0.2})`;
        cx.fillRect(x+1.5, y+1.5, bW-3, bH-3);
        // Surface variation on brick
        for (let n = 0; n < 8; n++) {
          const nx = x+1.5+Math.random()*(bW-3), ny = y+1.5+Math.random()*(bH-3);
          cx.fillStyle = `rgba(${Math.random()>0.5?20:220},${80},${40},0.06)`;
          cx.fillRect(nx, ny, 3+Math.random()*5, 2+Math.random()*3);
        }
      }
    }
    // Mortar lines (already the base color, but add slight lighter tone)
    cx.strokeStyle = "rgba(180,150,110,0.5)";
    cx.lineWidth = 1;
    for (let row = 0; row * bH < S + bH; row++) {
      cx.beginPath(); cx.moveTo(0, row*bH); cx.lineTo(S, row*bH); cx.stroke();
      const offset = (row%2)*bW*0.5;
      for (let col = -1; col*bW < S+bW; col++) {
        cx.beginPath(); cx.moveTo(col*bW+offset, row*bH); cx.lineTo(col*bW+offset, (row+1)*bH); cx.stroke();
      }
    }
  });
}

function texRoof(key, dark) {
  return makeTex(key, 512, (cx, S) => {
    const base = dark ? 44 : 82;
    cx.fillStyle = `rgb(${base},${base+2},${base+4})`;
    cx.fillRect(0, 0, S, S);
    // Corrugated / tile lines
    const spacing = dark ? 18 : 24;
    for (let y = 0; y < S; y += spacing) {
      const g = cx.createLinearGradient(0, y, 0, y+spacing);
      g.addColorStop(0,   `rgba(255,255,255,0.06)`);
      g.addColorStop(0.4, `rgba(0,0,0,0.10)`);
      g.addColorStop(1,   `rgba(255,255,255,0.03)`);
      cx.fillStyle = g; cx.fillRect(0, y, S, spacing);
    }
    // Grain
    for (let i = 0; i < 10000; i++) {
      const x = Math.random()*S, y = Math.random()*S;
      const v = (Math.random()-0.5)*18;
      cx.fillStyle = `rgba(${base+v},${base+v},${base+v},0.2)`;
      cx.fillRect(x, y, 1.5, 1.5);
    }
  });
}

function texWood() {
  return makeTex("wood", 512, (cx, S) => {
    cx.fillStyle = "#6b4226";
    cx.fillRect(0, 0, S, S);
    // Vertical grain lines
    for (let i = 0; i < 120; i++) {
      const x = Math.random()*S;
      const w = 0.8 + Math.random()*3;
      const l = 18 + Math.floor((Math.random()-0.5)*16);
      cx.strokeStyle = `rgba(${l < 28 ? 30 : 140},${l < 28 ? 20 : 80},${l < 28 ? 10 : 30},${0.12+Math.random()*0.18})`;
      cx.lineWidth = w;
      cx.beginPath();
      let yy = 0;
      cx.moveTo(x, yy);
      while (yy < S) {
        cx.lineTo(x + (Math.random()-0.5)*4, yy += 8 + Math.random()*12);
      }
      cx.stroke();
    }
    // Knots
    for (let i = 0; i < 3; i++) {
      const kx = Math.random()*S, ky = Math.random()*S, kr = 8+Math.random()*14;
      for (let ring = kr; ring > 1; ring -= 3) {
        cx.strokeStyle = `rgba(40,20,10,${0.08+Math.random()*0.12})`;
        cx.lineWidth = 2; cx.beginPath(); cx.ellipse(kx, ky, ring, ring*0.5, Math.random()*0.4, 0, Math.PI*2); cx.stroke();
      }
    }
  });
}

function texLeaf(key, h, s, l) {
  return makeTex(key, 256, (cx, S) => {
    cx.fillStyle = `hsl(${h},${s}%,${l}%)`;
    cx.fillRect(0, 0, S, S);
    // Leaf cluster blobs
    for (let i = 0; i < 400; i++) {
      const x = Math.random()*S, y = Math.random()*S;
      const r = 3 + Math.random()*9;
      const dl = (Math.random()-0.5)*20;
      const g = cx.createRadialGradient(x-r*0.3,y-r*0.3,0, x,y,r);
      g.addColorStop(0, `hsl(${h+dl*0.3},${s+5}%,${l+dl}%)`);
      g.addColorStop(1, `hsl(${h+dl*0.3},${s}%,${l+dl-8}%)`);
      cx.fillStyle = g; cx.beginPath(); cx.arc(x, y, r, 0, Math.PI*2); cx.fill();
    }
    // Vein lines
    for (let i = 0; i < 20; i++) {
      cx.strokeStyle = `rgba(${l < 35 ? 10 : 80},${l < 35 ? 40 : 120},${l < 35 ? 5 : 20},0.15)`;
      cx.lineWidth = 0.6;
      cx.beginPath();
      const sx = Math.random()*S, sy = Math.random()*S;
      cx.moveTo(sx, sy);
      for (let j = 0; j < 5; j++) cx.lineTo(sx+(Math.random()-0.5)*20, sy+(Math.random()-0.5)*20);
      cx.stroke();
    }
  });
}

function texRock() {
  return makeTex("rock", 512, (cx, S) => {
    cx.fillStyle = "#706f68";
    cx.fillRect(0, 0, S, S);
    // Noise grain
    for (let i = 0; i < 20000; i++) {
      const x = Math.random()*S, y = Math.random()*S;
      const v = (Math.random()-0.5)*38;
      cx.fillStyle = `rgba(${105+v},${104+v},${98+v},0.24)`;
      cx.fillRect(x, y, 1+Math.random()*2.5, 1+Math.random()*2.5);
    }
    // Fracture lines
    for (let i = 0; i < 12; i++) {
      cx.strokeStyle = `rgba(40,38,34,${0.15+Math.random()*0.2})`;
      cx.lineWidth = 0.6+Math.random();
      cx.beginPath();
      let rx = Math.random()*S, ry = Math.random()*S;
      cx.moveTo(rx, ry);
      for (let j = 0; j < 5; j++) { rx+=(Math.random()-0.5)*50; ry+=(Math.random()-0.5)*50; cx.lineTo(rx,ry); }
      cx.stroke();
    }
    // Lichen patches
    for (let i = 0; i < 8; i++) {
      const px = Math.random()*S, py = Math.random()*S, pr = 6+Math.random()*14;
      cx.fillStyle = `rgba(${80+Math.random()*30},${100+Math.random()*30},${60+Math.random()*20},0.18)`;
      cx.beginPath(); cx.arc(px, py, pr, 0, Math.PI*2); cx.fill();
    }
  });
}

function texMetal(key, base, scratchy) {
  return makeTex(key, 256, (cx, S) => {
    cx.fillStyle = `rgb(${base},${base+2},${base+4})`;
    cx.fillRect(0, 0, S, S);
    // Brushed metal streaks
    for (let i = 0; i < 300; i++) {
      const y = Math.random()*S;
      const v = (Math.random()-0.5)*(scratchy?32:14);
      cx.strokeStyle = `rgba(${base+v+30},${base+v+30},${base+v+35},${0.08+Math.random()*0.14})`;
      cx.lineWidth = 0.5+Math.random()*1.2;
      cx.beginPath(); cx.moveTo(0,y); cx.lineTo(S,y+(Math.random()-0.5)*3); cx.stroke();
    }
    // Scratches
    if (scratchy) {
      for (let i = 0; i < 18; i++) {
        cx.strokeStyle = `rgba(200,205,215,${0.06+Math.random()*0.1})`;
        cx.lineWidth = 0.5;
        const sx = Math.random()*S, sy = Math.random()*S;
        cx.beginPath(); cx.moveTo(sx,sy); cx.lineTo(sx+(Math.random()-0.5)*60, sy+(Math.random()-0.5)*20); cx.stroke();
      }
    }
  });
}

// Build all textures once
const T = {
  grass:   texGrass("grass",  102, 30, 27),
  grassDk: texGrass("grassDk",105, 32, 21),
  dirt:    texDirt(),
  asphalt: texAsphalt(),
  wall:    texConcrete("wall",  134, 144, 138),
  wall2:   texBrick(),
  wall3:   texConcrete("wall3", 122, 140, 122),
  roof:    texRoof("roof",  true),
  roof2:   texRoof("roof2", false),
  wood:    texWood(),
  leaf:    texLeaf("leaf",  118, 52, 26),
  leaf2:   texLeaf("leaf2", 112, 56, 34),
  rock:    texRock(),
  metal:   texMetal("metal",   29, true),
  metalAcc:texMetal("metalAcc",58, false),
};

// Normal maps (derived from FBM height functions)
const TN = {
  grass:   genNormalMap((u,v)=>fbm(u*6,v*6,4,0)*0.5+fbm(u*14,v*14,2,5)*0.5, 256),
  concrete:genNormalMap((u,v)=>fbm(u*8,v*8,3,1), 256),
  brick:   genNormalMap((u,v)=>{
    const bx = (u*4)%1, by = (v*8)%1;
    const mortar = (bx<0.07||bx>0.93||by<0.06||by>0.94)?0:1;
    return mortar*0.7 + fbm(u*12,v*12,2,2)*0.3;
  }, 256),
  rock:    genNormalMap((u,v)=>fbm(u*5,v*5,5,3), 256),
  wood:    genNormalMap((u,v)=>fbm(u*2,v*18,3,4)*0.7+fbm(u*16,v*4,2,7)*0.3, 256),
  leaf:    genNormalMap((u,v)=>fbm(u*9,v*9,3,6)*0.6+fbm(u*20,v*20,2,8)*0.4, 128),
  roof:    genNormalMap((u,v)=>{ const row=(v*14)%1; return (row<0.4?row/0.4:1-(row-0.4)/0.6)*0.8+fbm(u*10,v*10,2,9)*0.2; }, 256),
  metal:   genNormalMap((u,v)=>fbm(u*3,v*30,2,10)*0.5+fbm(u*20,v*2,2,11)*0.5, 256),
};

// Roughness maps
const TR = {
  // Roughness maps: white = rough, black = smooth. We want mostly rough (light values).
  grass:   makeTex("r_grass", 256, (cx,S)=>{
    cx.fillStyle="#d8d8d8"; cx.fillRect(0,0,S,S);
    for(let i=0;i<6000;i++){const x=Math.random()*S,y=Math.random()*S,v=(Math.random()-0.5)*30;cx.fillStyle=`rgba(${Math.floor(218+v)},${Math.floor(218+v)},${Math.floor(218+v)},0.35)`;cx.fillRect(x,y,2,2);}
  }),
  concrete:makeTex("r_concrete",256,(cx,S)=>{
    cx.fillStyle="#cccccc"; cx.fillRect(0,0,S,S);
    for(let i=0;i<8000;i++){const x=Math.random()*S,y=Math.random()*S,v=(Math.random()-0.5)*28;cx.fillStyle=`rgba(${Math.floor(205+v)},${Math.floor(205+v)},${Math.floor(205+v)},0.35)`;cx.fillRect(x,y,2,2);}
  }),
  metal:   makeTex("r_metal",256,(cx,S)=>{
    // Metal is matte-brushed, not mirror — keep it light grey
    cx.fillStyle="#b8b8b8"; cx.fillRect(0,0,S,S);
    for(let i=0;i<4000;i++){const x=Math.random()*S,y=Math.random()*S,v=(Math.random()-0.5)*28;cx.fillStyle=`rgba(${Math.floor(185+v)},${Math.floor(185+v)},${Math.floor(185+v)},0.4)`;cx.fillRect(x,y,1.5,1.5);}
  }),
};

// ── AO maps (Ambient Occlusion) — white=lit, black=occluded, used in PBR mode ──
const TAO = {
  grass:    makeTex("ao_grass",256,(cx,S)=>{
    cx.fillStyle="#e0e0e0"; cx.fillRect(0,0,S,S);
    for(let i=0;i<4000;i++){const x=Math.random()*S,y=Math.random()*S,r=Math.floor(Math.random()*70),a=Math.random()*0.35;cx.fillStyle=`rgba(${r},${r},${r},${a})`;cx.beginPath();cx.arc(x,y,Math.random()*4+1,0,Math.PI*2);cx.fill();}
  }),
  concrete: makeTex("ao_concrete",256,(cx,S)=>{
    cx.fillStyle="#c8c8c8"; cx.fillRect(0,0,S,S);
    for(let i=0;i<18;i++){cx.strokeStyle=`rgba(20,20,20,${0.25+Math.random()*0.35})`;cx.lineWidth=1+Math.random()*2;cx.beginPath();let x=Math.random()*S,y=Math.random()*S;cx.moveTo(x,y);for(let j=0;j<6;j++){x+=(Math.random()-0.5)*S*0.35;y+=(Math.random()-0.5)*S*0.35;cx.lineTo(x,y);}cx.stroke();}
  }),
  brick:    makeTex("ao_brick",256,(cx,S)=>{
    cx.fillStyle="#1a1a1a"; cx.fillRect(0,0,S,S);
    const rows=8,bh=S/rows;
    for(let r=0;r<rows;r++){const off=(r%2)*0.5;for(let c=0;c<5;c++){const bx=(c+off-0.5)*S/4+3,by=r*bh+3,bw=S/4-6;cx.fillStyle="#c0c0c0";cx.fillRect(bx,by,bw,bh-6);}}
  }),
  rock:     makeTex("ao_rock",256,(cx,S)=>{
    cx.fillStyle="#888888"; cx.fillRect(0,0,S,S);
    for(let i=0;i<3000;i++){const x=Math.random()*S,y=Math.random()*S,v=Math.floor(Math.random()*100),a=0.45+Math.random()*0.3;cx.fillStyle=`rgba(${v},${v},${v},${a})`;cx.beginPath();cx.arc(x,y,Math.random()*7+1,0,Math.PI*2);cx.fill();}
  }),
  wood:     makeTex("ao_wood",256,(cx,S)=>{
    cx.fillStyle="#c4c4c4"; cx.fillRect(0,0,S,S);
    for(let y=0;y<S;y+=3){const v=Math.floor(60+Math.random()*140);cx.fillStyle=`rgba(${v},${v},${v},0.28)`;cx.fillRect(0,y,S,2);}
  }),
  roof:     makeTex("ao_roof",256,(cx,S)=>{
    cx.fillStyle="#282828"; cx.fillRect(0,0,S,S);
    const rows=14,rh=S/rows;
    for(let r=0;r<rows;r++){cx.fillStyle="#b0b0b0";cx.fillRect(0,r*rh+3,S,Math.max(1,rh-5));}
  }),
  leaf:     makeTex("ao_leaf",128,(cx,S)=>{ cx.fillStyle="#cccccc"; cx.fillRect(0,0,S,S); }),
  metal:    makeTex("ao_metal",256,(cx,S)=>{
    cx.fillStyle="#d8d8d8"; cx.fillRect(0,0,S,S);
    for(let i=0;i<600;i++){const x=Math.random()*S,y=Math.random()*S,v=Math.floor(60+Math.random()*100);cx.fillStyle=`rgba(${v},${v},${v},0.2)`;cx.fillRect(x,y,Math.random()*4+1,1);}
  }),
};

// ── Metalness maps — brightness = metalness factor, used in PBR mode ──────────
const TME = {
  metal:    makeTex("me_metal",256,(cx,S)=>{
    cx.fillStyle="#808080"; cx.fillRect(0,0,S,S);
    for(let y=0;y<S;y++){const v=Math.floor(100+Math.random()*100);cx.fillStyle=`rgba(${v},${v},${v},0.35)`;cx.fillRect(0,y,S,1);}
    for(let i=0;i<60;i++){const x=Math.random()*S,y=Math.random()*S;cx.fillStyle="rgba(40,40,40,0.3)";cx.beginPath();cx.arc(x,y,Math.random()*9+2,0,Math.PI*2);cx.fill();}
  }),
  metalAcc: makeTex("me_metalAcc",256,(cx,S)=>{
    cx.fillStyle="#707070"; cx.fillRect(0,0,S,S);
    for(let y=0;y<S;y++){const v=Math.floor(90+Math.random()*90);cx.fillStyle=`rgba(${v},${v},${v},0.3)`;cx.fillRect(0,y,S,1);}
  }),
};

// ── UV2 helper for aoMap support ───────────────────────────────────────────────
function addUV2ToScene() {
  scene.traverse(obj => {
    if (!obj.isMesh || !obj.geometry) return;
    const uv = obj.geometry.getAttribute('uv');
    if (uv && !obj.geometry.getAttribute('uv2')) {
      obj.geometry.setAttribute('uv2', uv);
    }
  });
}

// ── Materials ─────────────────────────────────────────────────────────────────
function applyTex(mat, map, nmap, rmap, repeat=4) {
  if (map)  { map.repeat.set(repeat,repeat);  map.needsUpdate = true;  mat.map = map; }
  if (nmap) { nmap.repeat.set(repeat,repeat); nmap.needsUpdate = true; mat.normalMap = nmap; mat.normalScale = new THREE.Vector2(0.8,0.8); }
  if (rmap) { rmap.repeat.set(repeat,repeat); rmap.needsUpdate = true; mat.roughnessMap = rmap; }
  mat.needsUpdate = true;
}
const materials = {
  grass:    new THREE.MeshStandardMaterial({ color: 0x6c8a52, roughness: 0.90, vertexColors: true }),
  grassDk:  new THREE.MeshStandardMaterial({ color: 0x49603a, roughness: 0.95 }),
  dirt:     new THREE.MeshStandardMaterial({ color: 0x9a7a52, roughness: 1.00 }),
  asphalt:  new THREE.MeshStandardMaterial({ color: 0x3a4044, roughness: 0.82 }),
  wall:     new THREE.MeshStandardMaterial({ color: 0x909aa0, roughness: 0.82 }),
  wall2:    new THREE.MeshStandardMaterial({ color: 0xb08060, roughness: 0.86 }),
  wall3:    new THREE.MeshStandardMaterial({ color: 0x8aA08a, roughness: 0.80 }),
  roof:     new THREE.MeshStandardMaterial({ color: 0x3c3e42, roughness: 0.78 }),
  roof2:    new THREE.MeshStandardMaterial({ color: 0x6a3f2c, roughness: 0.82 }),
  win:      new THREE.MeshStandardMaterial({ color: 0x6aaec8, roughness: 0.55, metalness: 0.08 }),
  wood:     new THREE.MeshStandardMaterial({ color: 0x7a5030, roughness: 0.92 }),
  leaf:     new THREE.MeshStandardMaterial({ color: 0x3a8045, roughness: 0.96 }),
  leaf2:    new THREE.MeshStandardMaterial({ color: 0x58a048, roughness: 0.94 }),
  rock:     new THREE.MeshStandardMaterial({ color: 0x888078, roughness: 0.98 }),
  bot0:     new THREE.MeshStandardMaterial({ color: 0x9b3535, roughness: 0.88 }),
  bot1:     new THREE.MeshStandardMaterial({ color: 0x35559b, roughness: 0.88 }),
  bot2:     new THREE.MeshStandardMaterial({ color: 0x3a8a42, roughness: 0.88 }),
  armor:    new THREE.MeshStandardMaterial({ color: 0x222831, roughness: 0.82, metalness: 0.08 }),
  helmet:   new THREE.MeshStandardMaterial({ color: 0x1a1f24, roughness: 0.78, metalness: 0.10 }),
  visor:    new THREE.MeshStandardMaterial({ color: 0x33aacc, roughness: 0.40, metalness: 0.10, transparent: true, opacity: 0.72 }),
  gun:      new THREE.MeshStandardMaterial({ color: 0x252a2e, roughness: 0.80, metalness: 0.15 }),
  gunAcc:   new THREE.MeshStandardMaterial({ color: 0x404e58, roughness: 0.75, metalness: 0.12 }),
  zoneFl:   new THREE.MeshBasicMaterial({ color: 0xaa44ff, transparent: true, opacity: 0.12, side: THREE.DoubleSide }),
  zoneWl:   new THREE.MeshBasicMaterial({ color: 0xaa44ff, transparent: true, opacity: 0.14, side: THREE.DoubleSide }),
};
// Apply HD textures
applyTex(materials.grass,   T.grass,   TN.grass,    TR.grass,   60);
applyTex(materials.grassDk, T.grassDk, TN.grass,    TR.grass,   60);
applyTex(materials.dirt,    T.dirt,    TN.rock,     null,       40);
applyTex(materials.asphalt, T.asphalt, TN.concrete, null,       18);
applyTex(materials.wall,    T.wall,    TN.concrete, TR.concrete, 4);
applyTex(materials.wall2,   T.wall2,   TN.brick,    null,        3);
applyTex(materials.wall3,   T.wall3,   TN.concrete, TR.concrete, 4);
applyTex(materials.roof,    T.roof,    TN.roof,     null,        5);
applyTex(materials.roof2,   T.roof2,   TN.roof,     null,        5);
applyTex(materials.wood,    T.wood,    TN.wood,     null,        3);
applyTex(materials.leaf,    T.leaf,    TN.leaf,     null,        2);
applyTex(materials.leaf2,   T.leaf2,   TN.leaf,     null,        2);
applyTex(materials.rock,    T.rock,    TN.rock,     null,        3);
applyTex(materials.gun,     T.metal,   TN.metal,    TR.metal,   2);
applyTex(materials.gunAcc,  T.metalAcc,TN.metal,    TR.metal,   2);

// ── Wind sway for instanced tree crowns ───────────────────────────────────────
// Injected into the leaf materials' vertex shader; only affects instanced meshes.
const leafWind = { value: 0 };
for (const m of [materials.leaf, materials.leaf2]) {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = leafWind; // shared uniform object — updated once per frame
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uWindTime;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec4 _iw = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float _ph = _iw.x * 0.045 + _iw.z * 0.06;
  transformed.x += (sin(uWindTime * 1.5 + _ph) * 0.06 + sin(uWindTime * 2.3 + _ph * 1.7) * 0.03) * position.y;
  transformed.z += (cos(uWindTime * 1.1 + _ph) * 0.05) * position.y;
#endif`);
  };
}

// ── Water shader ──────────────────────────────────────────────────────────────
const waterUniforms = { time: { value: 0 } };
const waterMat = new THREE.ShaderMaterial({
  uniforms: waterUniforms,
  transparent: true,
  vertexShader: `
    varying vec2 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }`,
  fragmentShader: `
    uniform float time;
    varying vec2 vUv;
    varying vec3 vWorld;

    float hash21(vec2 p) {
      p = fract(p * vec2(234.34, 435.345));
      p += dot(p, p + 34.23);
      return fract(p.x * p.y);
    }
    float noise2(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
                 mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    // Layered wave heightfield
    float waveH(vec2 p) {
      float t = time;
      float h = noise2(p * 0.55 + vec2(t * 0.14, t * 0.08)) * 0.55;
      h += noise2(p * 1.7 - vec2(t * 0.11, t * 0.19)) * 0.30;
      h += noise2(p * 4.1 + vec2(t * 0.24, -t * 0.16)) * 0.15;
      return h;
    }

    void main() {
      vec2 p = vWorld.xz * 0.12;
      float h  = waveH(p);
      float e  = 0.09;
      float hx = waveH(p + vec2(e, 0.0));
      float hz = waveH(p + vec2(0.0, e));
      vec3 n = normalize(vec3((h - hx) / e * 0.35, 1.0, (h - hz) / e * 0.35));

      vec3 V = normalize(cameraPosition - vWorld);
      float fres = pow(1.0 - max(dot(V, n), 0.0), 3.0);

      vec3 deep    = vec3(0.045, 0.20, 0.36);
      vec3 shallow = vec3(0.10, 0.42, 0.58);
      vec3 col = mix(deep, shallow, h);

      // Sky reflection via fresnel (matches sky horizon color)
      col = mix(col, vec3(0.58, 0.77, 0.86), fres * 0.7 + 0.06);

      // Sun glint
      vec3 L = normalize(vec3(0.49, 0.78, 0.24));
      vec3 H = normalize(L + V);
      col += vec3(1.0, 0.95, 0.82) * pow(max(dot(n, H), 0.0), 120.0) * 1.2;

      // Shore foam ring near the water edge
      float shore = smoothstep(0.93, 1.0, length(vUv - 0.5) * 2.0);
      float foamN = noise2(vWorld.xz * 1.4 + time * 0.35);
      col += vec3(0.9) * shore * smoothstep(0.35, 0.8, foamN) * 0.5;

      gl_FragColor = vec4(col, 0.86 + fres * 0.1);
    }`,
});

// ── Zone meshes ───────────────────────────────────────────────────────────────
const zoneMesh = (() => {
  const m = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 128), materials.zoneFl);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.18;
  return m;
})();
scene.add(zoneMesh);

// Animated energy-wall shader: dense purple glow at the bottom, rising pulse bands
const zoneUniforms = { time: { value: 0 } };
const zoneWallMat = new THREE.ShaderMaterial({
  uniforms: zoneUniforms,
  transparent: true,
  side: THREE.DoubleSide,
  depthWrite: false,
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform float time;
    varying vec2 vUv;
    void main() {
      float bottomGlow = pow(1.0 - vUv.y, 2.4);
      float band  = sin(vUv.y * 80.0 - time * 2.2) * 0.5 + 0.5;   // rising pulse bands
      float cells = sin(vUv.x * 400.0) * 0.5 + 0.5;               // fine vertical strands
      float alpha = 0.065 + bottomGlow * 0.30;
      alpha *= 0.72 + band * 0.38 + cells * 0.08;
      vec3 col = mix(vec3(0.62, 0.24, 0.95), vec3(0.86, 0.55, 1.0), band * 0.6 + bottomGlow * 0.3);
      gl_FragColor = vec4(col, alpha);
    }`,
});
const zoneWall = (() => {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 96, 1, true), zoneWallMat);
  return m;
})();
scene.add(zoneWall);

// ── Gun rig ───────────────────────────────────────────────────────────────────
const gunRig = new THREE.Group();
const weaponSlot = new THREE.Group(); // swapped per weapon
gunRig.add(weaponSlot);

const muzzleFlash = new THREE.Mesh(
  new THREE.ConeGeometry(0.18, 0.72, 12),
  new THREE.MeshBasicMaterial({ color: 0xffd36c, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
);
muzzleFlash.rotation.x = -Math.PI / 2;
gunRig.add(muzzleFlash);
// Hot white core inside the flash
const muzzleCore = new THREE.Mesh(
  new THREE.ConeGeometry(0.085, 0.46, 8),
  new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
);
muzzleCore.rotation.x = -Math.PI / 2;
gunRig.add(muzzleCore);
const muzzleLight = new THREE.PointLight(0xffb14a, 0, 14);
gunRig.add(muzzleLight);
camera.add(gunRig);
scene.add(camera);

// ── Reload Animation State ────────────────────────────────────────────────────
const reloadAnim = {
  active: false,
  t: 0,
  total: 1,
  weaponId: null,
  magGroup: null,   // sub-mesh that slides out/in
  // sound trigger flags
  didOut: false,
  didIn: false,
  didBolt: false,
};

// Called from setWeaponModel to build a movable magazine mesh per weapon
let _reloadMagGroup = null; // reset each weapon swap

function buildMagMesh(weaponId) {
  const grp = new THREE.Group();
  const magMat = new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.85, metalness: 0.15 });
  const cfg = {
    fists:   null,
    pistol:  { w: 0.07, h: 0.28, d: 0.09, ox: 0,    oy: -0.34, oz: 0.07 },
    smg:     { w: 0.07, h: 0.22, d: 0.06, ox: 0,    oy: -0.30, oz: 0.02 },
    ar:      { w: 0.08, h: 0.30, d: 0.08, ox: 0,    oy: -0.32, oz: 0.05 },
    rifle:   { w: 0.08, h: 0.28, d: 0.08, ox: 0,    oy: -0.30, oz: 0.04 },
    sniper:  { w: 0.06, h: 0.22, d: 0.07, ox: 0,    oy: -0.26, oz: 0.06 },
    shotgun: { w: 0.10, h: 0.12, d: 0.10, ox: 0,    oy: -0.28, oz: -0.08 },
    lmg:     { w: 0.18, h: 0.22, d: 0.10, ox: 0,    oy:  0.20, oz: 0.02 },
  }[weaponId];
  if (!cfg) return null;
  const box = new THREE.Mesh(new THREE.BoxGeometry(cfg.w, cfg.h, cfg.d), magMat);
  box.position.set(cfg.ox, cfg.oy, cfg.oz);
  box.castShadow = true;
  grp.add(box);
  return grp;
}

function updateReloadAnim(dt) {
  if (!reloadAnim.active) return;
  const prev = reloadAnim.t / reloadAnim.total;
  reloadAnim.t = Math.min(reloadAnim.t + dt, reloadAnim.total);
  const p = reloadAnim.t / reloadAnim.total;

  // Sound triggers at specific progress fractions
  if (!reloadAnim.didOut  && p >= 0.12) { reloadAnim.didOut  = true; sfxReloadOut(reloadAnim.weaponId); }
  if (!reloadAnim.didIn   && p >= 0.55) { reloadAnim.didIn   = true; sfxReloadIn(reloadAnim.weaponId); }
  if (!reloadAnim.didBolt && p >= 0.82) { reloadAnim.didBolt = true; sfxReloadBolt(reloadAnim.weaponId); }

  // Gun body tilt (right + slightly down)
  const maxTiltZ = -0.38;
  const maxTiltX =  0.22;
  if (p < 0.35) {
    const t2 = p / 0.35;
    weaponSlot.rotation.z = maxTiltZ * t2;
    weaponSlot.rotation.x = maxTiltX * t2;
  } else if (p < 0.80) {
    weaponSlot.rotation.z = maxTiltZ;
    weaponSlot.rotation.x = maxTiltX;
  } else {
    const t2 = (p - 0.80) / 0.20;
    weaponSlot.rotation.z = maxTiltZ * (1 - t2);
    weaponSlot.rotation.x = maxTiltX * (1 - t2);
  }

  // Magazine animation
  const mg = reloadAnim.magGroup;
  if (mg) {
    if (p < 0.12) {
      mg.position.y = 0; mg.visible = true;
    } else if (p < 0.38) {
      // Drop down
      mg.position.y = -((p - 0.12) / 0.26) * 0.55;
      mg.visible = true;
    } else if (p < 0.54) {
      mg.visible = false; // gone — mid-reload pause
    } else if (p < 0.78) {
      // Slide up new mag
      mg.visible = true;
      mg.position.y = -0.55 * (1 - (p - 0.54) / 0.24);
    } else {
      mg.position.y = 0; mg.visible = true;
    }
  }

  if (p >= 1) {
    reloadAnim.active = false;
    weaponSlot.rotation.set(0, 0, 0);
    if (mg) { mg.position.y = 0; mg.visible = true; }
  }
}

// Build 3D model for each weapon type and swap into weaponSlot
function setWeaponModel(id) {
  for (const c of [...weaponSlot.children]) weaponSlot.remove(c);
  weaponSlot.rotation.set(0, 0, 0); // reset any reload tilt
  reloadAnim.active = false;
  // Build animatable mag mesh and attach to weaponSlot
  _reloadMagGroup = buildMagMesh(id);
  if (_reloadMagGroup) weaponSlot.add(_reloadMagGroup);

  const G = materials.gun, A = materials.gunAcc;

  if (id === "fists") {
    const skinMat  = new THREE.MeshStandardMaterial({ color: 0xc68642, roughness: 0.80 });
    const sleeveMat= new THREE.MeshStandardMaterial({ color: 0x3a4248, roughness: 0.88 });

    // Build one organic fist (palm + fingers + thumb) and place it twice
    function makeFist(ox) {
      // Forearm sleeve
      const fa = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.36, 4, 8), sleeveMat);
      fa.position.set(ox, -0.62, -0.38); fa.rotation.x = -0.18;
      weaponSlot.add(fa);

      // Palm — flattened sphere
      const palm = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), skinMat);
      palm.scale.set(1.0, 0.72, 1.05); palm.position.set(ox, -0.42, -0.56);
      weaponSlot.add(palm);

      // 4 fingers — capsules curled slightly forward
      const fingerOffsets = [-0.055, -0.018, 0.018, 0.055];
      for (let i = 0; i < 4; i++) {
        const seg1 = new THREE.Mesh(new THREE.CapsuleGeometry(0.030, 0.076, 3, 6), skinMat);
        seg1.position.set(ox + fingerOffsets[i], -0.42, -0.70);
        seg1.rotation.x = 0.55; weaponSlot.add(seg1);
        const seg2 = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.060, 3, 6), skinMat);
        seg2.position.set(ox + fingerOffsets[i], -0.46, -0.84);
        seg2.rotation.x = 0.95; weaponSlot.add(seg2);
      }

      // Thumb
      const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.033, 0.082, 3, 6), skinMat);
      th.position.set(ox + (ox < 0 ? -0.10 : 0.10), -0.42, -0.60);
      th.rotation.z = ox < 0 ? -0.7 : 0.7; th.rotation.x = 0.4;
      weaponSlot.add(th);

      // Knuckle bumps
      for (let i = 0; i < 4; i++) {
        const kn = new THREE.Mesh(new THREE.SphereGeometry(0.026, 6, 4), skinMat);
        kn.position.set(ox + fingerOffsets[i], -0.38, -0.65);
        weaponSlot.add(kn);
      }
    }
    makeFist(-0.18);
    makeFist( 0.28);

    muzzleFlash.position.set(0, -999, 0);
    muzzleLight.position.set(0.05, -0.3, -0.6);
    return;
  }

  // Shared gun base position
  const ox = 0.42, oy = -0.34;

  const configs = {
    pistol:  { bW: 0.18, bH: 0.16, bL: 0.62, barL: 0.38, barR: 0.032, gripH: 0.28, stockL: 0,    scopeW: 0,    mzZ: -1.00 },
    smg:     { bW: 0.20, bH: 0.17, bL: 0.82, barL: 0.44, barR: 0.036, gripH: 0.28, stockL: 0.22, scopeW: 0,    mzZ: -1.20 },
    ar:      { bW: 0.22, bH: 0.18, bL: 1.05, barL: 0.56, barR: 0.038, gripH: 0.30, stockL: 0.32, scopeW: 0.12, mzZ: -1.40 },
    rifle:   { bW: 0.22, bH: 0.18, bL: 1.10, barL: 0.62, barR: 0.038, gripH: 0.30, stockL: 0.36, scopeW: 0.14, mzZ: -1.50 },
    sniper:  { bW: 0.20, bH: 0.16, bL: 1.40, barL: 1.00, barR: 0.032, gripH: 0.30, stockL: 0.44, scopeW: 0.22, mzZ: -1.90 },
    shotgun: { bW: 0.28, bH: 0.22, bL: 0.90, barL: 0.50, barR: 0.055, gripH: 0.32, stockL: 0.34, scopeW: 0,    mzZ: -1.30 },
    lmg:     { bW: 0.32, bH: 0.24, bL: 1.15, barL: 0.72, barR: 0.048, gripH: 0.32, stockL: 0.38, scopeW: 0,    mzZ: -1.60 },
  };
  const c = configs[id] || configs.ar;

  function addWS(mesh) { mesh.castShadow = true; weaponSlot.add(mesh); return mesh; }

  // Body
  const body = new THREE.Mesh(new THREE.BoxGeometry(c.bW, c.bH, c.bL), G);
  body.position.set(ox, oy, -0.50 - c.bL / 2);
  addWS(body);

  // Barrel
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(c.barR, c.barR * 0.9, c.barL, 8), G);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(ox, oy, -1.0 - c.bL / 2 - c.barL / 2 + 0.1);
  addWS(barrel);

  // Grip
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.13, c.gripH, 0.14), A);
  grip.position.set(ox, oy - c.gripH / 2 - 0.06, -0.50 - c.bL * 0.35);
  addWS(grip);

  // Stock
  if (c.stockL > 0) {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, c.stockL), A);
    stock.position.set(ox, oy - 0.02, -0.50 - c.bL + c.stockL / 2 + 0.05);
    addWS(stock);
  }

  // Rail / top
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, c.bL * 0.8), A);
  rail.position.set(ox, oy + c.bH / 2 + 0.025, -0.50 - c.bL / 2);
  addWS(rail);

  // Scope (rifles / sniper / ar)
  if (c.scopeW > 0) {
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(c.scopeW / 2, c.scopeW / 2, c.bL * 0.45, 12), A);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(ox, oy + c.bH / 2 + c.scopeW / 2 + 0.04, -0.50 - c.bL * 0.45);
    addWS(scope);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(c.scopeW / 2 - 0.01, 10), new THREE.MeshStandardMaterial({ color: 0x1a3350, roughness: 0.65, metalness: 0.05 }));
    cap.position.set(ox, oy + c.bH / 2 + c.scopeW / 2 + 0.04, -0.50 - c.bL * 0.45 - c.bL * 0.225 + 0.01);
    addWS(cap);
  }

  // LMG bipod
  if (id === "lmg") {
    for (const sx of [-0.08, 0.08]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.36, 6), A);
      leg.position.set(ox + sx, oy - 0.22, -0.50 - c.bL * 0.75);
      leg.rotation.z = sx > 0 ? 0.3 : -0.3;
      addWS(leg);
    }
  }

  // Shotgun pump
  if (id === "shotgun") {
    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.12, 0.24), A);
    pump.position.set(ox, oy - 0.08, -0.50 - c.bL * 0.65);
    addWS(pump);
  }

  // Muzzle flash / light position at barrel tip
  muzzleFlash.position.set(ox, oy, c.mzZ);
  muzzleLight.position.set(ox, oy + 0.06, c.mzZ + 0.3);

  // ── Visible arms ──────────────────────────────────────────────────────────
  const skinMat   = new THREE.MeshStandardMaterial({ color: 0xc68642, roughness: 0.82 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x2e3540, roughness: 0.88 });

  function addArm(px, py, pz, rz, gripZ) {
    // Forearm sleeve (capsule, comes from screen bottom)
    const fa = new THREE.Mesh(new THREE.CapsuleGeometry(0.10, 0.42, 4, 8), sleeveMat);
    fa.position.set(px, py - 0.46, pz + 0.14); fa.rotation.x = -0.25; fa.rotation.z = rz;
    fa.castShadow = true; weaponSlot.add(fa);

    // Hand (flattened sphere gripping the stock)
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.116, 10, 8), skinMat);
    hand.scale.set(1.0, 0.68, 0.88);
    hand.position.set(px, py - 0.22, gripZ); hand.castShadow = true; weaponSlot.add(hand);

    // 4 finger tips curled around grip
    for (let i = 0; i < 4; i++) {
      const fz = i * 0.014 - 0.021;
      const fi = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.055, 3, 6), skinMat);
      fi.position.set(px - 0.10, py - 0.24, gripZ + fz);
      fi.rotation.z = -1.3; fi.castShadow = true; weaponSlot.add(fi);
    }

    // Thumb
    const th = new THREE.Mesh(new THREE.CapsuleGeometry(0.028, 0.058, 3, 6), skinMat);
    th.position.set(px + 0.10, py - 0.18, gripZ - 0.02);
    th.rotation.z = 1.1; th.rotation.x = 0.3; th.castShadow = true; weaponSlot.add(th);
  }

  // Trigger / rear hand (right hand on pistol grip)
  addArm(ox, oy, -0.50 - c.bL * 0.35, 0.06, -0.50 - c.bL * 0.35);

  // Forward hand (left hand under barrel / foregrip)
  if (c.bL > 0.6) {
    addArm(ox - 0.20, oy, -0.50 - c.bL * 0.70, -0.06, -0.50 - c.bL * 0.70);
  }
}

// ═══════════════════════════════ HELPERS ═════════════════════════════════════

function createWeaponInstance(id) {
  const b = WEAPONS[id];
  return { id, name: b.name, ammo: b.magazine, reserve: b.reserve };
}
function randomRange(min, max) { return min + Math.random() * (max - min); }
function randomPoint(radius = HALF_WORLD - 25) {
  const a = Math.random() * Math.PI * 2;
  const d = Math.sqrt(Math.random()) * radius;
  return new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d);
}
function weightedLoot() {
  const total = LOOT_TABLE.reduce((s, x) => s + x.weight, 0);
  let r = Math.random() * total;
  for (const item of LOOT_TABLE) { r -= item.weight; if (r <= 0) return { ...item }; }
  return { ...LOOT_TABLE[0] };
}
function isInWater(pos) {
  for (const wb of WATER_BODIES) {
    const dx = pos.x - wb.x, dz = pos.z - wb.z;
    if (dx * dx + dz * dz < wb.r * wb.r) return true;
  }
  return false;
}
function isDescendant(obj, parent) {
  let n = obj;
  while (n) { if (n === parent) return true; n = n.parent; }
  return false;
}

// ═══════════════════════════════ WORLD BUILD ══════════════════════════════════

// Geometries created per world build — disposed on the next reset to free GPU memory
let _worldGeos = [];
const _dummy = new THREE.Object3D();

// Helper: build an InstancedMesh from a list of matrices
function makeInstanced(geo, mat, matrices, { shadow = true, receive = false } = {}) {
  const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
  for (let i = 0; i < matrices.length; i++) mesh.setMatrixAt(i, matrices[i]);
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = shadow;
  mesh.receiveShadow = receive;
  root.add(mesh);
  return mesh;
}

function resetWorld() {
  for (const c of [...root.children]) root.remove(c);
  for (const g of _worldGeos) g.dispose();
  _worldGeos = [];
  grassChunks = [];
  for (const g of grenades) scene.remove(g.mesh);
  for (const s of smokeClouds) scene.remove(s.group);
  colliders.length = 0; lootItems.length = 0; bots.length = 0;
  bullets.length = 0; particles.length = 0;
  grenades.length = 0; smokeClouds.length = 0;
  buildTerrain(); buildWater(); buildRoads();
  buildBuildings(); buildNature(); buildGrass(); spawnLoot(); spawnBots();
  // Instanced meshes appear once per collider entry — dedupe for LOS raycasts
  colliderMeshes = [...new Set(colliders.map(c => c.mesh))];
  // Rebuilt geometries need uv2 again for AO maps when PBR is active
  if (graphicsSettings.pbr === "on") addUV2ToScene();
}

// ── Grass system ──────────────────────────────────────────────────────────────
const grassUniforms = { time: { value: 0 }, playerPos: { value: new THREE.Vector3() } };

const grassMat = new THREE.ShaderMaterial({
  uniforms: grassUniforms,
  side: THREE.DoubleSide,
  transparent: true,
  alphaTest: 0.18,
  vertexShader: `
    uniform float time;
    uniform vec3 playerPos;
    attribute vec2 grassUv;  // blade UV (0=root,1=tip)
    varying vec2 vUv;
    varying float vHeight;
    varying float vAO;

    void main() {
      // World position of this instance's root
      vec4 wp = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);

      float h = uv.y; // 0 at root, 1 at tip
      vHeight = h;
      vAO = 1.0 - h * 0.45; // darken base for fake AO

      // Wind: two overlapping sine waves, spatially varying phase
      float phase = wp.x * 0.09 + wp.z * 0.06;
      float t = time;
      float windX = sin(phase + t * 1.3) * 0.55 + sin(phase * 2.1 + t * 0.75) * 0.22;
      float windZ = cos(phase * 0.9 + t * 1.05) + cos(phase * 1.7 + t * 1.4) * 0.18;
      // Gust: slow rolling wave
      float gust = sin(wp.x * 0.014 + t * 0.45) * 0.5 + 0.5;
      windX *= 0.65 + gust * 0.7;
      windZ *= 0.65 + gust * 0.7;

      // Player pushes nearby grass away
      vec2 toP = wp.xz - playerPos.xz;
      float dist = length(toP);
      float push = max(0.0, 1.0 - dist / 5.5) * 3.2;
      vec2 pushDir = dist > 0.01 ? normalize(toP) : vec2(0.0);

      // Displace only the tip region (h^2 = natural curve, fixed at root)
      vec3 pos = position;
      float hSq = h * h;
      pos.x += (windX + pushDir.x * push) * hSq;
      pos.z += (windZ + pushDir.y * push) * hSq;

      // Distance fade: collapse far blades to the root point (no fragments emitted)
      float dCam = distance(wp.xz, cameraPosition.xz);
      pos *= 1.0 - smoothstep(180.0, 222.0, dCam);

      vUv = uv;
      gl_Position = projectionMatrix * viewMatrix * instanceMatrix * vec4(pos, 1.0);
    }
  `,
  fragmentShader: `
    varying vec2 vUv;
    varying float vHeight;
    varying float vAO;

    void main() {
      // Blade silhouette: narrow at tip using UV.x distance from center
      float edgeDist = abs(vUv.x - 0.5) * 2.0; // 0=center, 1=edge
      // Tip narrows to a point
      float tipMask = 1.0 - vHeight * edgeDist * 2.2;
      if (tipMask < 0.0) discard;

      // Color gradient: dark green at root, mid-green, straw-yellow at tip
      vec3 rootCol = vec3(0.11, 0.23, 0.09);
      vec3 midCol  = vec3(0.19, 0.37, 0.13);
      vec3 tipCol  = vec3(0.42, 0.51, 0.21);
      vec3 col = mix(rootCol, midCol, min(vHeight * 1.8, 1.0));
      col = mix(col, tipCol, max(0.0, vHeight - 0.55) * 2.2);

      // Fake AO: darken at root
      col *= vAO;

      // Soft alpha edge to avoid harsh clipping
      float alpha = clamp(tipMask * 2.5, 0.0, 1.0);
      gl_FragColor = vec4(col, alpha);
    }
  `,
});

// Blade cross geometry (3 rotated blades per instance) — built once, shared by all chunks
const grassGeo = (() => {
  const bW = 0.07, bH = 1.0;
  const positions = [], uvs = [], indices = [];
  for (let blade = 0; blade < 3; blade++) {
    const angle = (blade / 3) * Math.PI;
    const cx = Math.cos(angle), sx = Math.sin(angle);
    const base = blade * 5;
    // 5 verts: root-L, root-R, mid-L, mid-R, tip — rotated in XZ
    positions.push(
      -bW*cx, 0,        -bW*sx,
       bW*cx, 0,         bW*sx,
      -bW*0.5*cx, bH*0.5, -bW*0.5*sx,
       bW*0.5*cx, bH*0.5,  bW*0.5*sx,
       0,     bH,        0,
    );
    uvs.push(0,0, 1,0, 0,0.5, 1,0.5, 0.5,1);
    indices.push(
      base+0,base+1,base+2,
      base+1,base+3,base+2,
      base+2,base+3,base+4,
    );
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(positions), 3));
  geo.setAttribute("uv",       new THREE.BufferAttribute(new Float32Array(uvs),       2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
})();

// Grass is split into chunks so distant/off-screen chunks skip the GPU entirely
let grassChunks = [];
const GRASS_DENSITY = { off: 0, low: 160000, med: 340000, high: 640000 };
const GRASS_VIEW_DIST = 235; // matches the shader fade-out distance

function buildGrass() {
  grassChunks = [];
  const total = GRASS_DENSITY[graphicsSettings.grassDensity] ?? 640000;
  if (!total) return;
  const N = 10; // 10x10 chunk grid
  const spread = WORLD_SIZE - 100;
  const cell = spread / N;
  const per = Math.max(1, Math.floor(total / (N * N)));
  const dummy = new THREE.Object3D();
  for (let gz = 0; gz < N; gz++) for (let gx = 0; gx < N; gx++) {
    const x0 = -spread / 2 + gx * cell, z0 = -spread / 2 + gz * cell;
    const mesh = new THREE.InstancedMesh(grassGeo, grassMat, per);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false; // manual chunk culling in updateGrassCulling()
    for (let i = 0; i < per; i++) {
      const x = x0 + Math.random() * cell;
      const z = z0 + Math.random() * cell;
      // Sink blades on water, on any road, and inside walk-in houses
      let hide = onRoad(x, z, 0.5);
      if (!hide) for (const wb of WATER_BODIES) {
        const dx = x - wb.x, dz = z - wb.z;
        if (dx*dx + dz*dz < wb.r * wb.r) { hide = true; break; }
      }
      if (!hide) for (const hr of houseRects) {
        if (Math.abs(x - hr.x) < hr.w / 2 && Math.abs(z - hr.z) < hr.d / 2) { hide = true; break; }
      }
      dummy.position.set(x, hide ? -5 : 0.02, z);
      dummy.rotation.y = Math.random() * Math.PI * 2;
      const sw = 0.65 + Math.random() * 0.9;
      const sh = 0.55 + Math.random() * 1.2;
      dummy.scale.set(sw, sh, sw);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.userData.cullCenter = new THREE.Vector3(x0 + cell / 2, 0, z0 + cell / 2);
    mesh.userData.cullRadius = cell * 0.75;
    root.add(mesh);
    grassChunks.push(mesh);
  }
}

const _grassFrustum = new THREE.Frustum();
const _grassProj = new THREE.Matrix4();
const _grassSphere = new THREE.Sphere();
function updateGrassCulling() {
  if (!grassChunks.length) return;
  camera.updateMatrixWorld();
  _grassProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  _grassFrustum.setFromProjectionMatrix(_grassProj);
  for (const m of grassChunks) {
    const c = m.userData.cullCenter, r = m.userData.cullRadius;
    const dx = c.x - camera.position.x, dz = c.z - camera.position.z;
    const maxD = GRASS_VIEW_DIST + r;
    if (dx * dx + dz * dz > maxD * maxD) { m.visible = false; continue; }
    _grassSphere.center.set(c.x, 1, c.z);
    _grassSphere.radius = r + 3;
    m.visible = _grassFrustum.intersectsSphere(_grassSphere);
  }
}

// Rebuild grass after a density change in the settings menu
function applyGrass() {
  for (const m of grassChunks) { root.remove(m); if (m.dispose) m.dispose(); }
  buildGrass();
}

// Interpolated value noise (vnoise is a pure hash — no smoothness), for terrain tinting
function smoothNoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = vnoise(xi, yi, seed), b = vnoise(xi + 1, yi, seed);
  const c = vnoise(xi, yi + 1, seed), d = vnoise(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function smoothFbm(x, y, oct, seed) {
  let val = 0, amp = 0.5, freq = 1, max = 0;
  for (let i = 0; i < oct; i++) { val += smoothNoise(x * freq, y * freq, seed + i) * amp; max += amp; amp *= 0.5; freq *= 2.1; }
  return val / max;
}

function buildTerrain() {
  // Terrain plane with fbm vertex-color mottling: large-scale light/dark and
  // warm/cool patches break up the uniform green without touching the (flat) geometry
  const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, 80, 80);
  _worldGeos.push(geo);
  const posAttr = geo.attributes.position;
  const colors = new Float32Array(posAttr.count * 3);
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i), y = posAttr.getY(i); // plane local = world x/z before rotation
    const broad = smoothFbm(x * 0.003, y * 0.003, 3, 7);      // ~330m meadow patches
    const fine  = smoothFbm(x * 0.012, y * 0.012, 2, 31);     // ~80m variation
    const bright = 0.78 + broad * 0.42 + (fine - 0.5) * 0.18; // ~0.7 .. 1.2
    const warm = smoothFbm(x * 0.0018, y * 0.0018, 2, 59);    // yellowish dried-grass areas
    const wAmt = Math.max(0, warm - 0.55) * 1.4;
    colors[i * 3 + 0] = bright * (1.0 + wAmt * 0.22);
    colors[i * 3 + 1] = bright;
    colors[i * 3 + 2] = bright * (1.0 - wAmt * 0.28);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  const g = new THREE.Mesh(geo, materials.grass);
  g.rotation.x = -Math.PI / 2; g.receiveShadow = true; root.add(g);
  // Ground detail patches (dirt + dark grass) — kept off roads and water
  for (let i = 0; i < 60; i++) {
    const r = randomRange(10, 44), sx = randomRange(0.5, 2.4);
    let pos = null;
    for (let attempt = 0; attempt < 10; attempt++) {
      const cand = randomPoint(HALF_WORLD - 40);
      if (onRoad(cand.x, cand.z, r * Math.max(1, sx) + 2)) continue;
      if (isInWater(cand)) continue;
      pos = cand; break;
    }
    if (!pos) continue;
    const p = new THREE.Mesh(
      new THREE.CircleGeometry(r, 18),
      Math.random() > 0.45 ? materials.dirt : materials.grassDk,
    );
    p.rotation.x = -Math.PI / 2;
    p.rotation.z = Math.random() * Math.PI * 2;
    p.position.copy(pos); p.position.y = 0.06;
    p.scale.x = sx; root.add(p);
  }
  // Distant hill silhouettes around the map edge — gives the horizon some shape.
  // Far outside the play area (radius > HALF_WORLD), purely visual, no colliders.
  const hillGeo = new THREE.ConeGeometry(1, 1, 7);
  hillGeo.translate(0, 0.5, 0); // base sits on the ground
  _worldGeos.push(hillGeo);
  const hillMs = [];
  for (let i = 0; i < 26; i++) {
    const ang = (i / 26) * Math.PI * 2 + Math.random() * 0.2;
    const dist = 1250 + Math.random() * 160; // just outside the playable area
    const w = randomRange(220, 420), h = randomRange(60, 150);
    _dummy.position.set(Math.cos(ang) * dist, 0, Math.sin(ang) * dist);
    _dummy.rotation.set(0, Math.random() * Math.PI, 0);
    _dummy.scale.set(w, h, w); _dummy.updateMatrix();
    hillMs.push(_dummy.matrix.clone());
  }
  _dummy.rotation.set(0, 0, 0);
  const hills = makeInstanced(hillGeo, materials.grassDk, hillMs, { shadow: false });
  hills.frustumCulled = false; // huge spread — cheap enough to always draw
}

function buildWater() {
  for (const wb of WATER_BODIES) {
    const m = new THREE.Mesh(new THREE.CircleGeometry(wb.r, 64), waterMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(wb.x, 0.09, wb.z);
    root.add(m);
  }
}

// Road layout — single source of truth, also used to keep grass and dirt
// patches off the asphalt (they used to spawn right through the roads)
const ROADS = [
  { w: 22, l: WORLD_SIZE, rot: 0,            x: 0,    z: 0    },
  { w: 22, l: WORLD_SIZE, rot: Math.PI / 2,  x: 0,    z: 0    },
  { w: 14, l: 800, rot: Math.PI / 4,  x: 220,  z: 220  },
  { w: 14, l: 800, rot: -Math.PI / 4, x: -220, z: 220  },
  { w: 14, l: 600, rot: 0,            x: 350,  z: -180 },
  { w: 14, l: 600, rot: Math.PI / 2,  x: -350, z: 180  },
];

// Is a world point on (or within `margin` of) any road?
function onRoad(x, z, margin = 0) {
  for (const r of ROADS) {
    const dx = x - r.x, dz = z - r.z;
    const s = Math.sin(r.rot), c = Math.cos(r.rot);
    const along = dx * s + dz * c;
    const perp  = dx * c - dz * s;
    if (Math.abs(along) < r.l / 2 + margin && Math.abs(perp) < r.w / 2 + margin) return true;
  }
  return false;
}

// Road surface: asphalt base (procedural, or the user's asphalt_albedo.png once
// provided) with lane markings drawn on top. One dash cycle per texture tile.
let _roadBaseImage = null;
const _roadCanvas = document.createElement("canvas");
const _roadTextures = [];

function drawRoadCanvas() {
  const S = 512;
  _roadCanvas.width = _roadCanvas.height = S;
  const cx = _roadCanvas.getContext("2d");
  if (_roadBaseImage) {
    cx.drawImage(_roadBaseImage, 0, 0, S, S);
  } else {
    cx.fillStyle = "#33383c";
    cx.fillRect(0, 0, S, S);
    for (let i = 0; i < 9000; i++) {
      cx.fillStyle = `hsla(210,4%,${18 + Math.random() * 18}%,0.4)`;
      cx.fillRect(Math.random() * S, Math.random() * S, 1.5 + Math.random() * 2, 1.5 + Math.random() * 2);
    }
    // Faint cracks
    for (let i = 0; i < 10; i++) {
      cx.strokeStyle = "rgba(20,22,25,0.35)";
      cx.lineWidth = 1;
      let x = Math.random() * S, y = Math.random() * S;
      cx.beginPath(); cx.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 40; y += Math.random() * 30; cx.lineTo(x, y); }
      cx.stroke();
    }
  }
  // Edge lines
  cx.fillStyle = "rgba(222,222,216,0.5)";
  cx.fillRect(S * 0.055, 0, S * 0.012, S);
  cx.fillRect(S * 0.933, 0, S * 0.012, S);
  // Dashed center line (one dash per tile)
  cx.fillStyle = "rgba(228,216,175,0.6)";
  cx.fillRect(S * 0.492, S * 0.08, S * 0.016, S * 0.42);
}

function getRoadTexture(i, r) {
  if (!_roadTextures[i]) {
    const t = new THREE.CanvasTexture(_roadCanvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(1, Math.max(1, Math.round(r.l / 16))); // markings run along the road
    _roadTextures[i] = t;
  }
  return _roadTextures[i];
}
drawRoadCanvas();

// ── User asset textures (assets/textures/*.png) ──────────────────────────────
// Optional drop-in files that replace the procedural textures at runtime.
// Naming and requirements: see assets/textures/README.md
const ASSET_TEXTURE_DEFS = [
  { name: "gras",        mats: ["grass", "grassDk"], repeat: 60 },
  { name: "erde",        mats: ["dirt"],             repeat: 40 },
  { name: "asphalt",     mats: ["asphalt"],          repeat: 18 },
  { name: "wand_beton",  mats: ["wall", "wall3"],    repeat: 4 },
  { name: "wand_ziegel", mats: ["wall2"],            repeat: 3 },
  { name: "dach",        mats: ["roof", "roof2"],    repeat: 5 },
  { name: "holz",        mats: ["wood"],             repeat: 3 },
  { name: "blaetter",    mats: ["leaf", "leaf2"],    repeat: 2 },
  { name: "stein",       mats: ["rock"],             repeat: 3 },
  { name: "metall",      mats: ["gun", "gunAcc"],    repeat: 2 },
];
const _assetTex = {}; // "gras_albedo" → THREE.Texture (only successfully loaded files)

// Re-apply loaded user textures — also called after applyTextureQuality rebuilds
// the procedural set, so user files always win.
function applyAssetOverrides() {
  for (const def of ASSET_TEXTURE_DEFS) {
    const map = _assetTex[`${def.name}_albedo`];
    const nrm = _assetTex[`${def.name}_normal`];
    const rgh = _assetTex[`${def.name}_roughness`];
    if (!map && !nrm && !rgh) continue;
    for (const mName of def.mats) {
      const mat = materials[mName];
      if (!mat) continue;
      if (map) mat.map = map;
      if (nrm) mat.normalMap = nrm;
      if (rgh) mat.roughnessMap = rgh;
      mat.needsUpdate = true;
    }
  }
}

function loadAssetTextures() {
  const loader = new THREE.TextureLoader();
  for (const def of ASSET_TEXTURE_DEFS) {
    for (const type of ["albedo", "normal", "roughness"]) {
      loader.load(
        `assets/textures/${def.name}_${type}.png`,
        (tex) => {
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          tex.repeat.set(def.repeat, def.repeat);
          _assetTex[`${def.name}_${type}`] = tex;
          applyAssetOverrides();
          // Roads redraw their marking overlay on top of the user's asphalt
          if (def.name === "asphalt" && type === "albedo") {
            _roadBaseImage = tex.image;
            drawRoadCanvas();
            _roadTextures.forEach(t => { if (t) t.needsUpdate = true; });
          }
        },
        undefined,
        () => {}, // file not provided — keep the procedural texture
      );
    }
  }
}
loadAssetTextures();

function buildRoads() {
  ROADS.forEach((r, i) => {
    const geo = new THREE.PlaneGeometry(r.w, r.l);
    _worldGeos.push(geo);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: getRoadTexture(i, r), color: 0x8a9094, roughness: 0.88 }));
    m.rotation.x = -Math.PI / 2;
    if (r.rot) m.rotation.z = r.rot;
    m.position.set(r.x, 0.08, r.z);
    m.receiveShadow = true;
    root.add(m);
  });
}

// Walk-in house interiors (filled by buildBuildings, used by buildGrass to keep
// grass out and by loot logic). Doors always face +Z.
let houseRects = [];
// Every building footprint — keeps trees/rocks from spawning inside buildings
let buildingRects = [];

function inBuilding(x, z, margin = 0) {
  for (const b of buildingRects) {
    if (Math.abs(x - b.x) < b.w / 2 + margin && Math.abs(z - b.z) < b.d / 2 + margin) return true;
  }
  return false;
}

function buildBuildings() {
  const towns = [
    new THREE.Vector3(-340,-0,-290), new THREE.Vector3( 400, 0, 260),
    new THREE.Vector3( 110, 0,-500), new THREE.Vector3(-540, 0, 420),
    new THREE.Vector3( 520, 0,-440), new THREE.Vector3(-170, 0, 540),
    new THREE.Vector3( 660, 0, 160), new THREE.Vector3(-700, 0,-220),
    new THREE.Vector3( 200, 0, 700), new THREE.Vector3(-300, 0,-700),
  ];
  // Instanced: one draw call per wall/roof material instead of one per building.
  // Box UVs are 0..1 per face regardless of size, so texturing matches the old look.
  const wallSets = [[], [], []], wallBoxes = [[], [], []];
  const roofSets = [[], []];
  const winMatrices = [];
  const woodMs = []; // house floors + ceilings + door frames, one instanced wood mesh
  const interiorLootSpots = [];
  houseRects = [];
  buildingRects = [];

  // A wall piece = one scaled unit box in the wall material set + its collider box
  const pushWall = (mi, cx, cy, cz, sx, sy, sz) => {
    _dummy.rotation.set(0, 0, 0);
    _dummy.position.set(cx, cy, cz); _dummy.scale.set(sx, sy, sz); _dummy.updateMatrix();
    wallSets[mi].push(_dummy.matrix.clone());
    wallBoxes[mi].push(new THREE.Box3(
      new THREE.Vector3(cx - sx / 2, cy - sy / 2, cz - sz / 2),
      new THREE.Vector3(cx + sx / 2, cy + sy / 2, cz + sz / 2),
    ));
  };
  const pushWood = (cx, cy, cz, sx, sy, sz) => {
    _dummy.rotation.set(0, 0, 0);
    _dummy.position.set(cx, cy, cz); _dummy.scale.set(sx, sy, sz); _dummy.updateMatrix();
    woodMs.push(_dummy.matrix.clone());
  };

  for (let i = 0; i < BUILDING_COUNT; i++) {
    const c = towns[i % towns.length];
    const pos = c.clone().add(new THREE.Vector3(randomRange(-90, 90), 0, randomRange(-70, 70)));
    let w = randomRange(10, 32), d = randomRange(10, 34), h = randomRange(6, 26);
    const mi = Math.floor(Math.random() * 3);
    // Roughly half of the larger buildings are walk-in houses with loot inside
    const enterable = w >= 16 && d >= 16 && Math.random() < 0.5;

    if (enterable) {
      h = randomRange(6.5, 10); // single-storey
      const t = 0.7;            // wall thickness
      const door = 4.2, doorH = 4.9; // opening (player collision box is 2.2 wide, 4.7 tall)
      // Back wall (-z), two side walls, front wall split around the door (+z)
      pushWall(mi, pos.x, h / 2, pos.z - d / 2 + t / 2, w, h, t);
      pushWall(mi, pos.x - w / 2 + t / 2, h / 2, pos.z, t, h, d - 2 * t);
      pushWall(mi, pos.x + w / 2 - t / 2, h / 2, pos.z, t, h, d - 2 * t);
      const seg = (w - door) / 2;
      pushWall(mi, pos.x - door / 2 - seg / 2, h / 2, pos.z + d / 2 - t / 2, seg, h, t);
      pushWall(mi, pos.x + door / 2 + seg / 2, h / 2, pos.z + d / 2 - t / 2, seg, h, t);
      if (h > doorH + 0.3) pushWall(mi, pos.x, doorH + (h - doorH) / 2, pos.z + d / 2 - t / 2, door, h - doorH, t);
      // Wooden floor + ceiling + door frame
      pushWood(pos.x, 0.08, pos.z, w - 2 * t, 0.14, d - 2 * t);
      pushWood(pos.x, h - 0.06, pos.z, w - 2 * t, 0.12, d - 2 * t);
      pushWood(pos.x - door / 2 - 0.15, doorH / 2, pos.z + d / 2 - t / 2, 0.3, doorH, t + 0.2);
      pushWood(pos.x + door / 2 + 0.15, doorH / 2, pos.z + d / 2 - t / 2, 0.3, doorH, t + 0.2);
      pushWood(pos.x, doorH + 0.12, pos.z + d / 2 - t / 2, door + 0.6, 0.28, t + 0.2);
      // Interior loot (main reason to enter)
      const nLoot = 1 + Math.floor(Math.random() * 2);
      for (let k = 0; k < nLoot; k++) {
        interiorLootSpots.push(new THREE.Vector3(
          pos.x + randomRange(-(w / 2 - 3), w / 2 - 3), 0,
          pos.z + randomRange(-(d / 2 - 3), d / 2 - 3),
        ));
      }
      houseRects.push({ x: pos.x, z: pos.z, w, d });
    } else {
      // Solid block (as before)
      pushWall(mi, pos.x, h / 2, pos.z, w, h, d);
    }
    buildingRects.push({ x: pos.x, z: pos.z, w, d });

    const ri = Math.floor(Math.random() * 2);
    _dummy.rotation.set(0, 0, 0);
    _dummy.position.set(pos.x, h + 0.9, pos.z); _dummy.scale.set(w + 1.8, 1.4, d + 1.8); _dummy.updateMatrix();
    roofSets[ri].push(_dummy.matrix.clone());

    // Windows: back always; front only for solid blocks (door side stays clean)
    const n = Math.max(1, Math.floor(w / 6));
    _dummy.scale.set(1, 1, 1);
    for (let k = 0; k < n; k++) {
      const x = pos.x - w / 2 + 3 + k * 5.2, y = Math.min(h - 2, 4.2);
      if (!enterable) {
        _dummy.rotation.set(0, 0, 0);
        _dummy.position.set(x, y, pos.z + d / 2 + 0.04); _dummy.updateMatrix();
        winMatrices.push(_dummy.matrix.clone());
      }
      _dummy.rotation.set(0, Math.PI, 0);
      _dummy.position.set(x, y, pos.z - d / 2 - 0.04); _dummy.updateMatrix();
      winMatrices.push(_dummy.matrix.clone());
    }
    _dummy.rotation.set(0, 0, 0);
  }
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  _worldGeos.push(unitBox);
  const wm = [materials.wall, materials.wall2, materials.wall3];
  wallSets.forEach((set, mi) => {
    if (!set.length) return;
    const mesh = makeInstanced(unitBox, wm[mi], set, { shadow: true, receive: true });
    wallBoxes[mi].forEach(box => colliders.push({ mesh, box }));
  });
  const rm = [materials.roof, materials.roof2];
  roofSets.forEach((set, ri) => { if (set.length) makeInstanced(unitBox, rm[ri], set); });
  if (woodMs.length) makeInstanced(unitBox, materials.wood, woodMs, { shadow: false, receive: true });
  if (winMatrices.length) {
    const winGeo = new THREE.PlaneGeometry(2.2, 2.2);
    _worldGeos.push(winGeo);
    makeInstanced(winGeo, materials.win, winMatrices, { shadow: false });
  }
  // Interior loot — flagged so bots don't try to path through walls for it
  for (const p of interiorLootSpots) createLoot({ ...weightedLoot(), interior: true }, p);
}

// Minimal geometry merger (position/normal/uv/index) — avoids needing BufferGeometryUtils
function mergeGeometries(list) {
  let vCount = 0, iCount = 0;
  for (const g of list) { vCount += g.attributes.position.count; iCount += g.index.count; }
  const pos = new Float32Array(vCount * 3), nor = new Float32Array(vCount * 3), uv = new Float32Array(vCount * 2);
  const idx = new (vCount > 65535 ? Uint32Array : Uint16Array)(iCount);
  let vo = 0, io = 0;
  for (const g of list) {
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    uv.set(g.attributes.uv.array, vo * 2);
    const gi = g.index.array;
    for (let i = 0; i < gi.length; i++) idx[io + i] = gi[i] + vo;
    vo += g.attributes.position.count; io += gi.length;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

function buildNature() {
  // Trees: instanced trunks + layered triple-cone crowns with per-tree color tint.
  // Crowns sway in the wind via the shader injection on the leaf material.
  const trunkMs = [], crownMs = [], tints = [];
  for (let i = 0; i < TREE_COUNT; i++) {
    const pos = randomPoint(HALF_WORLD - 18);
    if (Math.abs(pos.x) < 30 || Math.abs(pos.z) < 30) continue;
    if (isInWater(pos)) continue;
    if (inBuilding(pos.x, pos.z, 1.5)) continue; // no trees growing through houses
    if (onRoad(pos.x, pos.z, 1)) continue;
    const h = randomRange(5, 11);
    _dummy.position.set(pos.x, 0, pos.z);
    _dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    _dummy.scale.set(1, h, 1); _dummy.updateMatrix();
    trunkMs.push(_dummy.matrix.clone());
    const r = randomRange(4, 7.5), ch = randomRange(8, 14);
    _dummy.position.set(pos.x, h * 0.78, pos.z);
    _dummy.scale.set(r, ch, r); _dummy.updateMatrix();
    crownMs.push(_dummy.matrix.clone());
    tints.push(new THREE.Color(0.72 + Math.random() * 0.5, 0.82 + Math.random() * 0.38, 0.7 + Math.random() * 0.4));
  }
  _dummy.rotation.set(0, 0, 0);

  const trunkGeo = new THREE.CylinderGeometry(0.6, 1.2, 1, 7);
  trunkGeo.translate(0, 0.5, 0); // base at y=0, scaled by tree height
  _worldGeos.push(trunkGeo);
  makeInstanced(trunkGeo, materials.wood, trunkMs);

  // Crown: three stacked cones in unit space (height 0..1, radius 1)
  const c1 = new THREE.ConeGeometry(1.0, 0.52, 9);  c1.translate(0, 0.26, 0);
  const c2 = new THREE.ConeGeometry(0.74, 0.46, 9); c2.translate(0, 0.55, 0);
  const c3 = new THREE.ConeGeometry(0.46, 0.40, 9); c3.translate(0, 0.80, 0);
  const crownGeo = mergeGeometries([c1, c2, c3]);
  c1.dispose(); c2.dispose(); c3.dispose();
  _worldGeos.push(crownGeo);
  const crowns = makeInstanced(crownGeo, materials.leaf, crownMs);
  for (let i = 0; i < tints.length; i++) crowns.setColorAt(i, tints[i]);
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;

  // Rocks: one instanced dodecahedron; collider boxes approximated from scale
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  _worldGeos.push(rockGeo);
  const rockMs = [], rockBoxes = [];
  for (let i = 0; i < ROCK_COUNT; i++) {
    const pos = randomPoint(HALF_WORLD - 24);
    if (inBuilding(pos.x, pos.z, 1) || onRoad(pos.x, pos.z, 1)) continue;
    const r = randomRange(2, 5.5), ys = randomRange(0.38, 1.0), y = randomRange(1, 2.5);
    _dummy.position.set(pos.x, y, pos.z);
    _dummy.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
    _dummy.scale.set(r, r * ys, r); _dummy.updateMatrix();
    rockMs.push(_dummy.matrix.clone());
    rockBoxes.push(new THREE.Box3(
      new THREE.Vector3(pos.x - r, 0, pos.z - r),
      new THREE.Vector3(pos.x + r, y + r * ys, pos.z + r),
    ));
  }
  _dummy.rotation.set(0, 0, 0);
  const rocks = makeInstanced(rockGeo, materials.rock, rockMs, { shadow: true, receive: true });
  rockBoxes.forEach(box => colliders.push({ mesh: rocks, box }));
}

function spawnLoot() {
  for (let i = 0; i < LOOT_COUNT; i++) createLoot(weightedLoot(), randomPoint(HALF_WORLD - 36));
}

// Weapon-specific loot models lying flat on the ground
const LOOT_CFGS = {
  pistol:  { len: 1.3, h: 0.28, w: 0.16, barLen: 0.55, barR: 0.048, gripH: 0.40, gripD: 0.13 },
  smg:     { len: 1.8, h: 0.30, w: 0.18, barLen: 0.60, barR: 0.052, gripH: 0.42, gripD: 0.14 },
  ar:      { len: 2.4, h: 0.34, w: 0.20, barLen: 0.80, barR: 0.055, gripH: 0.48, gripD: 0.16 },
  rifle:   { len: 2.6, h: 0.34, w: 0.20, barLen: 0.90, barR: 0.055, gripH: 0.48, gripD: 0.16 },
  sniper:  { len: 3.3, h: 0.28, w: 0.18, barLen: 1.40, barR: 0.044, gripH: 0.46, gripD: 0.14 },
  shotgun: { len: 2.1, h: 0.42, w: 0.27, barLen: 0.70, barR: 0.088, gripH: 0.50, gripD: 0.18 },
  lmg:     { len: 2.8, h: 0.46, w: 0.30, barLen: 0.95, barR: 0.070, gripH: 0.52, gripD: 0.18 },
};

function buildLootWeaponModel(id, group) {
  const c = LOOT_CFGS[id]; if (!c) return;
  const col = WEAPONS[id].color;
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x1d2226, roughness: 0.85, metalness: 0.10 });
  const accentMat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.82, metalness: 0.08 });

  function add(m) { m.castShadow = true; group.add(m); }

  // Main body — centered at origin, lying flat in XZ plane
  const body = new THREE.Mesh(new THREE.BoxGeometry(c.w, c.h, c.len), bodyMat);
  add(body);

  // Barrel extends in -Z from front
  const brl = new THREE.Mesh(new THREE.CylinderGeometry(c.barR, c.barR * 0.88, c.barLen, 7), accentMat);
  brl.rotation.x = Math.PI / 2;
  brl.position.z = -(c.len / 2 + c.barLen / 2);
  add(brl);

  // Grip below body
  const grip = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.58, c.gripH, c.gripD), bodyMat);
  grip.position.set(0, -(c.h / 2 + c.gripH / 2), c.len * 0.18);
  add(grip);

  // Color accent stripe on top
  const accent = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.38, c.h * 0.32, c.len * 0.48), accentMat);
  accent.position.y = c.h * 0.35;
  add(accent);

  // Stock bump at rear
  const stock = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.75, c.h * 0.55, c.len * 0.18), bodyMat);
  stock.position.z = c.len * 0.46;
  add(stock);

  // LMG: box mag on top
  if (id === "lmg") {
    const mag = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.7, c.h * 0.9, c.len * 0.22), accentMat);
    mag.position.set(0, c.h * 0.65, -c.len * 0.1);
    add(mag);
  }
  // Sniper: visible scope cylinder
  if (id === "sniper") {
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, c.len * 0.45, 8), accentMat);
    scope.rotation.x = Math.PI / 2;
    scope.position.set(0, c.h * 0.72, -c.len * 0.08);
    add(scope);
  }
  // Shotgun: thick pump under barrel
  if (id === "shotgun") {
    const pump = new THREE.Mesh(new THREE.BoxGeometry(c.w * 0.8, c.h * 0.38, c.len * 0.22), accentMat);
    pump.position.set(0, -(c.h * 0.3), -c.len * 0.3);
    add(pump);
  }
}

function createLoot(data, pos) {
  const group = new THREE.Group();
  const baseColor = data.type === "weapon"   ? WEAPONS[data.weapon].color
                  : data.type === "shield"   ? 0x4ea1ff
                  : data.type === "grenade"  ? (data.kind === "frag" ? 0x79e07f : 0x59d6c6)
                  : data.type === "backpack" ? 0xb08060
                  : 0xff5d5d;

  if (data.type === "weapon") {
    buildLootWeaponModel(data.weapon, group);
    group.rotation.y = Math.random() * Math.PI * 2;
  } else if (data.type === "grenade") {
    const col = data.kind === "frag" ? 0x4a7040 : 0x405880;
    const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.72, metalness: 0.12 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.68, 8), mat);
    body.castShadow = true; group.add(body);
    const capMat = new THREE.MeshStandardMaterial({ color: 0x888888, roughness: 0.6, metalness: 0.3 });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.32, 0.18, 8), capMat);
    cap.position.y = 0.43; group.add(cap);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.28, 0.06), capMat);
    lever.position.set(0.32, 0.28, 0); group.add(lever);
  } else if (data.type === "backpack") {
    const cols = [0x3a4a5a, 0x3d5a38, 0x50408a];
    const mat = new THREE.MeshStandardMaterial({ color: cols[data.level - 1] || 0x3a4a5a, roughness: 0.88 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 0.65), mat);
    body.castShadow = true; group.add(body);
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });
    [-0.38, 0.38].forEach(x => {
      const s = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.1, 0.06), strapMat);
      s.position.set(x, -0.05, 0.36); group.add(s);
    });
  } else {
    // Ammo / medkit / shield: colored box
    const mat = new THREE.MeshStandardMaterial({ color: baseColor, roughness: 0.88, metalness: 0.06 });
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.7, 1.0), mat);
    box.castShadow = true; group.add(box);
  }

  // Glow ring on ground level
  const glow = new THREE.Mesh(
    new THREE.TorusGeometry(2.0, 0.055, 6, 22),
    new THREE.MeshBasicMaterial({ color: baseColor, transparent: true, opacity: 0.45 }),
  );
  glow.rotation.x = Math.PI / 2; group.add(glow);

  // Weapon models are thin (h ≈ 0.3-0.5), sit just above ground
  const yBase = data.type === "weapon" ? 0.55 : 0.85;
  group.position.set(pos.x, yBase, pos.z);
  group.userData = { data, bob: Math.random() * 100 };
  root.add(group); lootItems.push(group);
}

function dropWeapon(inst, pos) {
  if (!inst || inst.id === "fists") return;
  createLoot({ type: "weapon", weapon: inst.id }, pos.clone().add(new THREE.Vector3((Math.random()-0.5)*3, 0, (Math.random()-0.5)*3)));
}

function spawnBots() {
  const bm = [materials.bot0, materials.bot1, materials.bot2];
  const weps = ["rifle", "smg", "ar", "lmg", "sniper", "shotgun"];
  let spawned = 0, team = 0;
  while (spawned < BOT_COUNT) {
    // Squad of 1-4 bots that share a team and spawn together
    const squadSize = Math.min(BOT_COUNT - spawned, 1 + Math.floor(Math.random() * 4));
    const anchor = randomPoint(HALF_WORLD - 70);
    if (anchor.length() < 150) anchor.setLength(220);
    const squadColor = team % bm.length;
    for (let s = 0; s < squadSize; s++) {
      const pos = anchor.clone().add(new THREE.Vector3(randomRange(-14, 14), 0, randomRange(-14, 14)));
      const bot = createBot(pos, spawned, bm[squadColor], weps[Math.floor(Math.random() * weps.length)]);
      bot.team = team;
      bots.push(bot);
      spawned++;
    }
    team++;
  }
}

function createBot(pos, index, bodyMat, weaponId) {
  const group = new THREE.Group();

  // Skin / cloth / gear materials (vary per bot color)
  const skinMat  = new THREE.MeshStandardMaterial({ color: 0xc49a74, roughness: 0.85 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x2e3340, roughness: 0.90 });
  const bootMat  = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.88 });

  function add(m)           { m.castShadow = true; group.add(m); return m; }
  function cap(r, h, mat)   { return new THREE.Mesh(new THREE.CapsuleGeometry(r, h, 4, 10), mat); }
  function sph(r, mat, sw, sh) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, sw||10, sh||8), mat);
    return m;
  }
  function cyl(rT, rB, h, mat) { return new THREE.Mesh(new THREE.CylinderGeometry(rT, rB, h, 8), mat); }
  function box(w, h, d, mat)   { return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); }

  // ── Torso ──
  const torso = add(cap(0.62, 1.3, bodyMat));
  torso.scale.z = 0.70; torso.position.set(0, 3.5, 0);

  // Chest armor plate
  const chest = add(box(1.48, 1.32, 0.20, materials.armor));
  chest.position.set(0, 3.50, -0.62);

  // Hips / belt
  const hips = add(box(1.10, 0.32, 0.50, pantsMat));
  hips.position.set(0, 2.52, 0);

  // ── Head ──
  const head = add(sph(0.64, skinMat));
  head.scale.y = 1.1; head.position.set(0, 5.44, 0);

  // Ears
  for (const sx of [-1, 1]) {
    const ear = sph(0.14, skinMat); ear.scale.z = 0.5;
    ear.position.set(sx * 0.60, 5.44, 0); add(ear);
  }

  // Neck
  add(cyl(0.17, 0.20, 0.40, skinMat)).position.set(0, 4.88, 0);

  // Helmet (round, slightly flattened)
  const helm = add(sph(0.76, materials.helmet, 14, 10));
  helm.scale.y = 0.78; helm.position.set(0, 5.60, 0.06);

  // Visor strip (curved using a partial sphere arc)
  const visorGeo = new THREE.SphereGeometry(0.72, 10, 5, 0, Math.PI * 2, 0.48, 0.82);
  const visor = add(new THREE.Mesh(visorGeo, materials.visor));
  visor.scale.x = 0.88; visor.position.set(0, 5.70, 0.06);
  visor.rotation.x = 0.30;

  // Shoulder pads (rounded)
  for (const sx of [-1, 1]) {
    const pad = add(sph(0.30, materials.armor, 8, 6));
    pad.scale.set(1.0, 0.72, 0.82); pad.position.set(sx * 1.02, 4.48, 0);
  }

  // ── Arms (pivot at shoulder) ──
  const limbs = {};
  for (const [sx, side] of [[-1, 'L'], [1, 'R']]) {
    const uArmGrp = new THREE.Group();
    uArmGrp.position.set(sx * 1.02, 4.40, 0);
    group.add(uArmGrp);

    const uArmMesh = cap(0.20, 0.76, bodyMat);
    uArmMesh.castShadow = true; uArmMesh.position.y = -0.68; uArmGrp.add(uArmMesh);

    const fArmGrp = new THREE.Group();
    fArmGrp.position.y = -1.18; uArmGrp.add(fArmGrp);

    const fArmMesh = cap(0.17, 0.68, skinMat);
    fArmMesh.castShadow = true; fArmMesh.position.y = -0.54; fArmGrp.add(fArmMesh);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.20, 8, 6), skinMat);
    hand.scale.set(1.0, 0.72, 0.82); hand.castShadow = true;
    hand.position.y = -1.04; fArmGrp.add(hand);

    // Rest arm angle slightly outward
    uArmGrp.rotation.z = sx * 0.18;
    limbs[side + 'UA'] = uArmGrp;
    limbs[side + 'FA'] = fArmGrp;
  }

  // Gun held in right forearm
  const gBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 1.50), materials.gun);
  gBody.castShadow = true; gBody.position.set(0, -1.04, -0.75);
  limbs.RFA.add(gBody);
  const gBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.046, 0.48, 8), materials.gun);
  gBarrel.castShadow = true; gBarrel.rotation.x = Math.PI / 2;
  gBarrel.position.set(0, -1.02, -1.66); limbs.RFA.add(gBarrel);

  // ── Legs (pivot at hip) ──
  for (const [sx, side] of [[-1, 'L'], [1, 'R']]) {
    const uLegGrp = new THREE.Group();
    uLegGrp.position.set(sx * 0.34, 2.52, 0);
    group.add(uLegGrp);

    const uLegMesh = cap(0.23, 0.80, pantsMat);
    uLegMesh.castShadow = true; uLegMesh.position.y = -0.63; uLegGrp.add(uLegMesh);

    const lLegGrp = new THREE.Group();
    lLegGrp.position.y = -1.26; uLegGrp.add(lLegGrp);

    const lLegMesh = cap(0.19, 0.88, pantsMat);
    lLegMesh.castShadow = true; lLegMesh.position.y = -0.63; lLegGrp.add(lLegMesh);

    const boot = box(0.30, 0.22, 0.44, bootMat);
    boot.castShadow = true; boot.position.set(0, -1.22, -0.06); lLegGrp.add(boot);

    limbs[side + 'UL'] = uLegGrp;
    limbs[side + 'LL'] = lLegGrp;
  }

  group.position.copy(pos); root.add(group);
  return {
    id: index, group, limbs,
    walkPhase: Math.random() * Math.PI * 2,
    health: 80 + Math.random() * 44,
    maxHealth: 124,
    shield: Math.random() > 0.45 ? 35 : 0,
    state: "roam",
    speed: randomRange(9, 15),
    aim: randomRange(0.34, 0.72),          // skill: higher = more accurate, leads targets
    fireCooldown: randomRange(0.8, 2.6),
    thinkTimer: 0,
    target: randomPoint(600),
    weapon: weaponId,
    visionRange: randomRange(95, 185),
    hearingRange: randomRange(50, 115),
    reactionTimer: randomRange(0.25, 0.95),
    searchTimer: 0,
    alertness: 0,
    lastKnownPosition: pos.clone(),
    hasVisual: false,
    alive: true,
    targetRef: null,
    // ── Tactical state ──
    team: 0,
    ammo: WEAPONS[weaponId].magazine,       // current magazine
    reserve: WEAPONS[weaponId].reserve,
    reloading: 0,
    // Burst-fire discipline (no blind full-auto)
    burstLeft: 0,
    burstGap: 0,
    aimSettle: 0,                            // accuracy improves the longer they hold an angle
    // Movement tactics
    strafeDir: Math.random() < 0.5 ? -1 : 1,
    strafeTimer: randomRange(0.6, 1.8),
    coverPos: null,
    coverTimer: 0,
    repositionTimer: 0,
    // Crouch / jump
    crouchAmt: 0,
    wantCrouch: false,
    vy: 0, yOff: 0,
    jumpTimer: randomRange(2, 6),
    // Grenades
    frags: Math.random() < 0.7 ? 1 + Math.floor(Math.random() * 2) : 0,
    smokes: Math.random() < 0.55 ? 1 + Math.floor(Math.random() * 2) : 0,
    fragCd: randomRange(3, 8),
    smokeCd: randomRange(4, 10),
    // Looting
    lootTarget: null,
    lootCd: randomRange(1, 4),
  };
}

// ═══════════════════════════════ GAME FLOW ════════════════════════════════════

function startGame(airdrop = true) {
  resetWorld(); camSmoothInit = false;
  taaFrame = 0; // flush TAA history so previous game's frames don't bleed in
  state.running = true;
  state.phase = airdrop ? "drop" : "fight";
  state.elapsed = 0; state.kills = 0;
  state.inWater = false; state.outsideZone = false;
  state.zone.center.set(0, 0, 0);
  state.zone.radius = 950; state.zone.targetRadius = 950;
  state.zone.shrinkTimer = 42; state.zone.damageTimer = 0;
  state.player.position.set(randomRange(-220, 220), airdrop ? 180 : PLAYER_HEIGHT, randomRange(-220, 220));
  state.player.velocity.set(0, 0, 0);
  state.player.yaw = randomRange(-Math.PI, Math.PI);
  state.player.pitch = airdrop ? -0.62 : -0.18;
  state.player.health = 100; state.player.shield = 0;
  state.player.grounded = !airdrop; state.player.parachute = airdrop;
  state.player.noiseTimer = 0;
  state.player.lastShotPosition.copy(state.player.position);
  state.player.inventory.primary = null; state.player.inventory.secondary = null;
  state.player.inventory.activeSlot = "primary";
  state.player.inventory.grenadeSlot = null;
  state.player.inventory.armorSlot = null;
  state.player.inventory.backpack = 0;
  state.player.inventory.items = [];
  for (const k of Object.keys(state.player.inventory.ammo)) state.player.inventory.ammo[k] = 0;
  state.player.current = createWeaponInstance("fists");
  state.player.reloadTimer = 0; state.player.fireCooldown = 0;
  state.player.aiming = false;
  setWeaponModel("fists");
  document.body.classList.remove("zone-danger");
  startScreen.classList.remove("active"); gameOverScreen.classList.remove("active");
  showMessage(airdrop ? "Absprung! Suche einen guten Landeplatz." : "Training gestartet. Loot liegt in der Arena.");
  updateHud(); requestPointer();
}

function requestPointer() { if (!document.pointerLockElement) canvas.requestPointerLock?.(); }

function endGame(won) {
  state.running = false; document.exitPointerLock?.();
  document.body.classList.remove("zone-danger");
  endKicker.textContent = won ? "Victory" : "Runde beendet";
  endTitle.textContent = won ? "Letzter Ueberlebender" : "Eliminiert";
  endStats.textContent = `${state.kills} Kills · ${Math.floor(state.elapsed)}s ueberlebt · ${bots.filter(b => b.alive).length} Bots uebrig`;
  gameOverScreen.classList.add("active");
}

const killFeedEl = document.querySelector("#kill-feed");
const _kfEntries = [];

function addKillFeed(killerLabel, victimLabel, killerIsPlayer, victimIsPlayer) {
  const el = document.createElement("div");
  el.className = "kf-entry";

  const killer = document.createElement("span");
  killer.className = "kf-killer" + (killerIsPlayer ? " is-you" : "");
  killer.textContent = killerLabel;

  const icon = document.createElement("span");
  icon.className = "kf-icon";
  icon.textContent = "☠";

  const victim = document.createElement("span");
  victim.className = "kf-victim" + (victimIsPlayer ? " is-you" : "");
  victim.textContent = victimLabel;

  el.appendChild(killer);
  el.appendChild(icon);
  el.appendChild(victim);
  killFeedEl.appendChild(el);
  _kfEntries.push(el);

  // Keep max 6 entries
  while (_kfEntries.length > 6) _kfEntries.shift().remove();

  // Fade out after 5 s, remove after transition
  setTimeout(() => { el.style.opacity = "0"; el.style.transform = "translateX(14px)"; }, 4500);
  setTimeout(() => { const i = _kfEntries.indexOf(el); if (i !== -1) _kfEntries.splice(i, 1); el.remove(); }, 5100);
}

function showMessage(text) {
  const el = document.createElement("div");
  el.className = "toast"; el.textContent = text;
  feed.appendChild(el); state.messages.push(el);
  while (state.messages.length > 5) state.messages.shift().remove();
  setTimeout(() => { el.style.opacity = "0"; el.style.transform = "translateY(8px)"; }, 3600);
  setTimeout(() => el.remove(), 4300);
}

// ═══════════════════════════════ UPDATE ══════════════════════════════════════

let _hudTimer = 0;

function update(dt) {
  state.elapsed += dt;
  waterUniforms.time.value = state.elapsed;
  grassUniforms.time.value = state.elapsed;
  grassUniforms.playerPos.value.copy(state.player.position);
  skyUniforms.time.value = state.elapsed;
  zoneUniforms.time.value = state.elapsed;
  leafWind.value = state.elapsed;
  skyMesh.position.copy(camera.position); // keep horizon fixed relative to the camera
  updateGrassCulling();
  if (!state.running) { render(); return; }
  updateInput(dt);
  updatePlayer(dt);
  updateCamera(dt);
  updateReloadAnim(dt);
  updateLoot(dt);
  updateBots(dt);
  updateGrenades(dt);
  updateSmoke(dt);
  updateBullets(dt);
  updateParticles(dt);
  updateZone(dt);
  // HUD + minimap at ~15 Hz — DOM writes and 2D canvas redraws are wasted at 60 Hz
  _hudTimer -= dt;
  if (_hudTimer <= 0) { _hudTimer = 0.066; updateHud(); drawMinimap(); }
  updateReflectionCamera(dt);
  render();
  if (bots.every(b => !b.alive)) endGame(true);
  // Hide default crosshair when scoped
  const crosshair = document.querySelector(".crosshair");
  if (crosshair) crosshair.style.opacity = state.player.aiming ? "0" : "1";
}

function updateInput(dt) {
  const p = state.player;
  // Discard mouse deltas when inventory is open — avoids camera spike when pointer lock re-acquires
  if (inventoryOpen) { pointer.dx = 0; pointer.dy = 0; }
  // Clamp deltas to prevent single-frame spikes from high-polling mice (8000 Hz etc.)
  const clampedDx = THREE.MathUtils.clamp(pointer.dx, -300, 300);
  const clampedDy = THREE.MathUtils.clamp(pointer.dy, -300, 300);
  // Scale sensitivity with FOV so zoomed weapons feel proportionally slower
  const fovScale = camera.fov / BASE_FOV;
  if (!inventoryOpen) {
    p.yaw -= clampedDx * 0.0022 * fovScale;
    p.pitch -= clampedDy * 0.0018 * fovScale;
    p.pitch = THREE.MathUtils.clamp(p.pitch, -1.2, 1.2);
  }
  pointer.dx = 0; pointer.dy = 0;
  if (p.fireCooldown > 0) p.fireCooldown -= dt;
  if (p.noiseTimer > 0) p.noiseTimer -= dt;
  // Decay recoil accumulator when not firing
  if (!mouse.down || p.reloadTimer > 0) {
    p.recoilAccum = THREE.MathUtils.damp(p.recoilAccum, 0, 5, dt);
  }
  muzzleFlash.material.opacity = THREE.MathUtils.damp(muzzleFlash.material.opacity, 0, 18, dt);
  muzzleCore.material.opacity = THREE.MathUtils.damp(muzzleCore.material.opacity, 0, 22, dt);
  muzzleLight.intensity = THREE.MathUtils.damp(muzzleLight.intensity, 0, 20, dt);
  if (p.reloadTimer > 0) { p.reloadTimer -= dt; if (p.reloadTimer <= 0) finishReload(); }
  if (mouse.down && p.reloadTimer <= 0) firePlayerWeapon();
}

function updatePlayer(dt) {
  const p = state.player;
  const forward = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
  const right   = new THREE.Vector3( Math.cos(p.yaw), 0, -Math.sin(p.yaw));
  const wish = new THREE.Vector3();
  if (keys.has("KeyW")) wish.add(forward);
  if (keys.has("KeyS")) wish.sub(forward);
  if (keys.has("KeyD")) wish.add(right);
  if (keys.has("KeyA")) wish.sub(right);
  if (wish.lengthSq() > 0) wish.normalize();

  const wasInWater = state.inWater;
  state.inWater = isInWater(p.position);
  // Crouch (hold C / Ctrl) — only on solid ground, can't sprint while crouched
  const crouching = (keys.has("KeyC") || keys.has("ControlLeft")) && p.grounded && !p.parachute && !state.inWater;
  p.crouchAmt = THREE.MathUtils.damp(p.crouchAmt, crouching ? 1 : 0, 12, dt);
  const sprint = (keys.has("ShiftLeft") || keys.has("ShiftRight")) && !crouching;
  const speed = p.parachute ? 22 : state.inWater ? 10 : crouching ? 10 : sprint ? 32 : 21;
  const damp  = state.inWater ? 5 : 9;
  p.velocity.x = THREE.MathUtils.damp(p.velocity.x, wish.x * speed, damp, dt);
  p.velocity.z = THREE.MathUtils.damp(p.velocity.z, wish.z * speed, damp, dt);

  // Footsteps
  const moving = wish.lengthSq() > 0 && !p.parachute && p.grounded;
  if (moving) {
    footstepTimer -= dt;
    if (footstepTimer <= 0) {
      playFootstep(state.inWater, crouching, sprint);
      footstepTimer = crouching ? 0.62 : sprint ? 0.30 : state.inWater ? 0.55 : 0.46;
    }
  } else { footstepTimer = 0; }

  if (p.parachute) {
    p.velocity.y = -10.5;
    if (keys.has("Space")) p.velocity.y = -6.2;
  } else if (state.inWater) {
    const WATER_SURFACE = 1.8;
    if (p.position.y > WATER_SURFACE) {
      p.velocity.y -= GRAVITY * dt;
    } else {
      if (keys.has("Space")) {
        p.velocity.y += 20 * dt;
      } else {
        p.velocity.y -= 7 * dt;
      }
      p.velocity.y = THREE.MathUtils.clamp(p.velocity.y, -4, WATER_SURFACE - 0.1);
      // Swim sound
      swimSoundTimer -= dt;
      if (swimSoundTimer <= 0 && wish.lengthSq() > 0) { sfxSwim(); swimSoundTimer = 0.52; }
    }
  } else {
    p.velocity.y -= GRAVITY * dt;
    if (keys.has("Space") && p.grounded) { p.velocity.y = 15; p.grounded = false; sfxJump(); }
  }

  p.position.addScaledVector(p.velocity, dt);
  p.position.x = THREE.MathUtils.clamp(p.position.x, -HALF_WORLD + 4, HALF_WORLD - 4);
  p.position.z = THREE.MathUtils.clamp(p.position.z, -HALF_WORLD + 4, HALF_WORLD - 4);

  const floor = state.inWater ? 0.8 : PLAYER_HEIGHT;
  if (p.position.y <= floor) {
    const wasAir = !p.grounded;
    const fallSpeed = -p.velocity.y;
    p.position.y = floor; p.velocity.y = 0; p.grounded = true;
    if (wasAir && !state.inWater && fallSpeed > 4) sfxLand(fallSpeed > 14);
    if (p.parachute) { p.parachute = false; state.phase = "fight"; showMessage("Gelandet. Such Loot und bleib in Bewegung."); }
  }
  resolvePlayerCollisions();
}

function resolvePlayerCollisions() {
  const p = state.player;
  const pb = new THREE.Box3(
    new THREE.Vector3(p.position.x - 1.1, 0, p.position.z - 1.1),
    new THREE.Vector3(p.position.x + 1.1, PLAYER_HEIGHT + 0.5, p.position.z + 1.1),
  );
  for (const c of colliders) {
    if (!pb.intersectsBox(c.box)) continue;
    const center = c.box.getCenter(tmpVec);
    const push = new THREE.Vector3(p.position.x - center.x, 0, p.position.z - center.z);
    if (push.lengthSq() < 0.001) push.set(1, 0, 0);
    push.normalize();
    p.position.addScaledVector(push, 0.9);
  }
}

// ADS FOV targets per weapon
const ADS_FOV = { sniper: 9, rifle: 20, ar: 52, pistol: 58, smg: 58, shotgun: 60, lmg: 56, fists: 72 };
const BASE_FOV = 72;

function updateCamera(dt) {
  const p = state.player;
  const bob = state.inWater ? Math.sin(state.elapsed * 3.5) * 0.14 : 0;
  const tgt = p.position.clone(); tgt.y += bob - p.crouchAmt * 1.7;
  if (!camSmoothInit) { camSmooth.copy(tgt); camSmoothInit = true; }
  const alpha = 1 - Math.pow(0.0001, dt);
  camSmooth.lerp(tgt, alpha);
  camera.position.copy(camSmooth);
  camera.rotation.y = p.yaw;
  camera.rotation.x = p.pitch;

  // FOV transition (projection matrix itself is rebuilt in render() for TAA jitter)
  const targetFov = (p.aiming && p.current.id !== "fists") ? (ADS_FOV[p.current.id] ?? 55) : BASE_FOV;
  camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 14, dt);

  // Gun sway — hidden when scoped on sniper/rifle
  const scopeHide = p.aiming && (p.current.id === "sniper" || p.current.id === "rifle");
  gunRig.visible = !scopeHide;
  // Sway and bob are suppressed while aiming for steady iron/red-dot sights
  const swayAmp = p.aiming ? 0 : (keys.size ? 0.018 : 0.004);
  const sway = Math.sin(state.elapsed * 8) * swayAmp;
  const wSway = state.inWater && !p.aiming ? Math.sin(state.elapsed * 2.2) * 0.045 : 0;
  const gunBob = p.aiming ? 0 : Math.sin(state.elapsed * 5) * 0.01;
  // ADS target: bring gun to center-X, but keep it low so the body doesn't block the sight overlay
  // The canvas overlay draws the actual reticle at screen center; the 3D model just needs to stay out of the way
  const targetX = p.aiming ? -0.42 : sway + wSway;
  const targetY = p.aiming ? -0.12 : gunBob;
  gunRig.position.x = THREE.MathUtils.damp(gunRig.position.x, targetX, 18, dt);
  gunRig.position.y = THREE.MathUtils.damp(gunRig.position.y, targetY, 18, dt);
  gunRig.position.z = THREE.MathUtils.damp(gunRig.position.z, 0, 16, dt); // recoil kick recovery

  // Move sun shadow frustum to follow player so shadows always cover nearby area.
  // Snap to the shadow-texel grid — prevents shadow-edge shimmer while moving.
  const pp = state.player.position;
  const texel = 520 / graphicsSettings.shadowSize;
  const sx = Math.round(pp.x / texel) * texel;
  const sz = Math.round(pp.z / texel) * texel;
  sun.position.set(sx + 180, 320, sz + 140);
  sun.target.position.set(sx, 0, sz);
  sun.target.updateMatrixWorld();

  // Draw scope overlay
  drawAdsScope(p);
}

let _adsDrawnFor = ""; // cache key — the overlay is static per weapon+resolution

function drawAdsScope(p) {
  const w = window.innerWidth, h = window.innerHeight;
  if (adsCanvas.width !== w || adsCanvas.height !== h) { adsCanvas.width = w; adsCanvas.height = h; _adsDrawnFor = ""; }

  if (!p.aiming || p.current.id === "fists") {
    adsCanvas.classList.add("hidden");
    _adsDrawnFor = "";
    return;
  }
  adsCanvas.classList.remove("hidden");
  // Skip the full-screen redraw if the same static overlay is already on screen
  const key = `${p.current.id}_${w}x${h}`;
  if (_adsDrawnFor === key) return;
  _adsDrawnFor = key;
  adsCtx.clearRect(0, 0, w, h);

  const cx = w / 2, cy = h / 2;
  const id = p.current.id;

  if (id === "sniper" || id === "rifle") {
    const r = Math.min(w, h) * (id === "sniper" ? 0.26 : 0.31);
    // Black vignette everywhere except the scope circle
    adsCtx.fillStyle = "black";
    adsCtx.fillRect(0, 0, w, h);
    adsCtx.globalCompositeOperation = "destination-out";
    adsCtx.beginPath(); adsCtx.arc(cx, cy, r, 0, Math.PI * 2); adsCtx.fill();
    adsCtx.globalCompositeOperation = "source-over";
    // Scope ring
    adsCtx.strokeStyle = "rgba(30,30,30,0.95)";
    adsCtx.lineWidth = 6;
    adsCtx.beginPath(); adsCtx.arc(cx, cy, r, 0, Math.PI * 2); adsCtx.stroke();
    // Crosshair lines (with gap in center)
    const gap = r * 0.08;
    adsCtx.strokeStyle = "rgba(10,10,10,0.92)";
    adsCtx.lineWidth = 1.2;
    // Horizontal
    adsCtx.beginPath(); adsCtx.moveTo(cx - r, cy); adsCtx.lineTo(cx - gap, cy); adsCtx.stroke();
    adsCtx.beginPath(); adsCtx.moveTo(cx + gap, cy); adsCtx.lineTo(cx + r, cy); adsCtx.stroke();
    // Vertical
    adsCtx.beginPath(); adsCtx.moveTo(cx, cy - r); adsCtx.lineTo(cx, cy - gap); adsCtx.stroke();
    adsCtx.beginPath(); adsCtx.moveTo(cx, cy + gap); adsCtx.lineTo(cx, cy + r); adsCtx.stroke();
    // Center dot
    adsCtx.fillStyle = "rgba(10,10,10,0.85)";
    adsCtx.beginPath(); adsCtx.arc(cx, cy, 2, 0, Math.PI * 2); adsCtx.fill();
    if (id === "sniper") {
      // Mil-dots
      for (let i = -3; i <= 3; i++) {
        if (i === 0) continue;
        const d = i * r * 0.22;
        adsCtx.fillStyle = "rgba(10,10,10,0.8)";
        adsCtx.beginPath(); adsCtx.arc(cx + d, cy, 2.5, 0, Math.PI * 2); adsCtx.fill();
        adsCtx.beginPath(); adsCtx.arc(cx, cy + d, 2.5, 0, Math.PI * 2); adsCtx.fill();
      }
      // Zoom label
      adsCtx.fillStyle = "rgba(200,200,200,0.5)";
      adsCtx.font = "bold 12px monospace";
      adsCtx.fillText("8×", cx - r + 8, cy - r * 0.78);
    } else {
      // Duplex crosshair — thick outer marks
      adsCtx.lineWidth = 3.5;
      adsCtx.strokeStyle = "rgba(10,10,10,0.88)";
      const outerS = r * 0.55, outerE = r * 0.85;
      for (const [ax, ay] of [[1,0],[-1,0],[0,1],[0,-1]]) {
        adsCtx.beginPath();
        adsCtx.moveTo(cx + ax * outerS, cy + ay * outerS);
        adsCtx.lineTo(cx + ax * outerE, cy + ay * outerE);
        adsCtx.stroke();
      }
      adsCtx.fillStyle = "rgba(200,200,200,0.5)";
      adsCtx.font = "bold 12px monospace";
      adsCtx.fillText("4×", cx - r + 8, cy - r * 0.78);
    }

  } else if (id === "ar") {
    // Red dot — small tube outline + dot
    const tr = Math.min(w, h) * 0.06;
    adsCtx.strokeStyle = "rgba(80,80,80,0.55)";
    adsCtx.lineWidth = 3;
    adsCtx.beginPath(); adsCtx.arc(cx, cy, tr, 0, Math.PI * 2); adsCtx.stroke();
    // Red dot
    adsCtx.fillStyle = "rgba(255, 40, 40, 0.92)";
    adsCtx.beginPath(); adsCtx.arc(cx, cy, 3, 0, Math.PI * 2); adsCtx.fill();

  } else {
    // Iron sights — pistol / smg / lmg / shotgun
    // Rear notch (two posts with center gap)
    adsCtx.fillStyle = "rgba(20,20,20,0.82)";
    const ph = 22, pw = 16, gap = 12;
    const py2 = cy + 55;
    adsCtx.fillRect(cx - pw - gap / 2, py2, pw, ph);
    adsCtx.fillRect(cx + gap / 2, py2, pw, ph);
    // Front sight post (thin, centered in gap)
    adsCtx.fillStyle = "rgba(20,20,20,0.88)";
    adsCtx.fillRect(cx - 2, py2 + 3, 4, ph - 5);
    // Front sight dot (white for visibility)
    adsCtx.fillStyle = "rgba(255,255,255,0.7)";
    adsCtx.beginPath(); adsCtx.arc(cx, py2 + 4, 2.5, 0, Math.PI * 2); adsCtx.fill();
  }
}

// ═══════════════════════════════ LOOT ════════════════════════════════════════

function updateLoot(dt) {
  let nearest = null, nearestDist = 999;
  for (const item of lootItems) {
    const d = item.position.distanceTo(state.player.position);
    if (d < nearestDist) { nearest = item; nearestDist = d; }
    // Distant loot: hide and skip the bob animation (saves draw calls + matrix updates)
    const vis = d < 280;
    if (item.visible !== vis) item.visible = vis;
    if (!vis) continue;
    item.userData.bob += dt;
    item.position.y = 1.05 + Math.sin(item.userData.bob * 3) * 0.14;
    item.rotation.y += dt * 1.4;
  }
  state.nearestLoot = nearestDist < 7 ? nearest : null;
  if (state.nearestLoot) {
    lootPrompt.textContent = `E aufnehmen: ${lootLabel(state.nearestLoot.userData.data)}`;
    lootPrompt.classList.remove("hidden");
  } else { lootPrompt.classList.add("hidden"); }
}

function lootLabel(d) {
  if (d.type === "weapon")   return WEAPONS[d.weapon].name;
  if (d.type === "ammo")     return `${d.amount} Munition`;
  if (d.type === "shield")   return `Schild +${d.amount}`;
  if (d.type === "grenade")  return `${d.kind === "frag" ? "Spreng" : "Rauch"}granate ×${d.amount}`;
  if (d.type === "backpack") return `Rucksack Lvl ${d.level}`;
  return `Medkit +${d.amount}`;
}

function pickLoot() {
  const item = state.nearestLoot; if (!item) return;
  const data = item.userData.data;
  const inv = state.player.inventory;
  let picked = true;
  if (data.type === "weapon") { equipWeapon(data.weapon); showMessage(`${WEAPONS[data.weapon].name} aufgenommen.`); }
  else if (data.type === "ammo") {
    if (state.player.current.id === data.weapon) { state.player.current.reserve += data.amount; }
    else { inv.ammo[data.weapon] = (inv.ammo[data.weapon] || 0) + data.amount; }
    showMessage(`${data.amount} Munition für ${WEAPONS[data.weapon].name}.`);
  }
  else if (data.type === "shield") { state.player.shield = Math.min(100, state.player.shield + data.amount); showMessage(`Schild: ${Math.round(state.player.shield)}.`); }
  else if (data.type === "medkit") { state.player.health = Math.min(100, state.player.health + data.amount); showMessage(`Medkit: ${Math.round(state.player.health)} HP.`); }
  else if (data.type === "grenade") {
    if (!inv.grenadeSlot) {
      inv.grenadeSlot = { kind: data.kind, amount: data.amount };
      showMessage(`${lootLabel(data)} → Granadenslot.`);
    } else if (inv.grenadeSlot.kind === data.kind) {
      inv.grenadeSlot.amount += data.amount;
      showMessage(`${lootLabel(data)} (+${data.amount}).`);
    } else if (addToInventory({ ...data })) {
      showMessage(`${lootLabel(data)} → Rucksack.`);
    } else { showMessage("Kein Platz!"); picked = false; }
  }
  else if (data.type === "backpack") {
    if (data.level > inv.backpack) {
      inv.backpack = data.level;
      showMessage(`Rucksack Lvl ${data.level} ausgerüstet.`);
    } else { showMessage(`Schon Rucksack Lvl ${inv.backpack}.`); picked = false; }
  }
  if (!picked) return;
  sfxPickup();
  root.remove(item);
  const idx = lootItems.indexOf(item);
  if (idx !== -1) lootItems.splice(idx, 1);
  state.nearestLoot = null;
}

function inventoryCapacity() {
  return [0, 4, 8, 12][state.player.inventory.backpack] ?? 0;
}

function addToInventory(data) {
  if (inventoryCapacity() === 0) return false;
  if (state.player.inventory.items.length >= inventoryCapacity()) return false;
  state.player.inventory.items.push({ ...data });
  return true;
}

function playerThrowGrenade() {
  const inv = state.player.inventory;
  const p = state.player;
  if (!inv.grenadeSlot || inv.grenadeSlot.amount <= 0) { showMessage("Keine Granaten."); return; }
  const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(p.pitch * 0.4, p.yaw, 0, "YXZ")).normalize();
  const from = p.position.clone().add(new THREE.Vector3(0, 2.2, 0));
  const target = from.clone().addScaledVector(dir, 24);
  throwGrenade(null, target, inv.grenadeSlot.kind, from);
  sfxGrenadeThrow();
  inv.grenadeSlot.amount--;
  if (inv.grenadeSlot.amount <= 0) inv.grenadeSlot = null;
  showMessage("Granate geworfen!");
}

function equipWeapon(id) {
  const inv = state.player.inventory;
  const p = state.player;
  const inst = createWeaponInstance(id);
  if (!inv.primary) { inv.primary = inst; inv.activeSlot = "primary"; }
  else if (!inv.secondary) { inv.secondary = inst; inv.activeSlot = "secondary"; }
  else {
    // Inventory full — drop the currently held weapon before replacing it
    dropWeapon(inv[inv.activeSlot], p.position);
    inv[inv.activeSlot] = inst;
  }
  state.player.current = inv[inv.activeSlot];
  state.player.current.reserve += inv.ammo[id] || 0;
  inv.ammo[id] = 0;
  setWeaponModel(id);
}

function switchSlot(slot) {
  const inv = state.player.inventory;
  if (slot !== "primary" && slot !== "secondary") return;
  if (inv[slot]) {
    inv.activeSlot = slot; state.player.current = inv[slot];
    state.player.reloadTimer = 0;
    state.player.aiming = false;
    setWeaponModel(state.player.current.id);
    showMessage(`${state.player.current.name} ausgeruestet.`);
  }
}

// ═══════════════════════════════ COMBAT ══════════════════════════════════════

function firePlayerWeapon() {
  const p = state.player;
  const weapon = WEAPONS[p.current.id];
  if (p.fireCooldown > 0) return;
  if (p.current.id !== "fists" && p.current.ammo <= 0) { reloadWeapon(); return; }
  p.fireCooldown = 1 / weapon.fireRate;
  if (p.current.id !== "fists") p.current.ammo -= 1;
  p.noiseTimer = p.current.id === "fists" ? 0.35 : 2.8;
  p.lastShotPosition.copy(p.position);
  playMuzzleFlash(weapon);
  playShootSound(weapon.id);
  // ADS reduces spread; sniper/rifle get near-zero spread when aimed
  const adsMulti = p.aiming ? (weapon.id === "sniper" ? 0.05 : weapon.id === "rifle" ? 0.08 : 0.35) : 1.0;
  const pellets = weapon.pellets || 1;
  for (let i = 0; i < pellets; i++) {
    const dir = getAimDir(weapon.spread * adsMulti);
    shootRay(p.position.clone(), dir, weapon, true, null);
    spawnTracer(p.position.clone().addScaledVector(dir, 2.3), dir, weapon.color, weapon.range);
    spawnBurst(p.position.clone().addScaledVector(dir, 2.8), dir, weapon.color);
  }
  spawnShellCasing(p);
  // Progressive recoil — accumulates while holding fire, decays when not shooting
  p.recoilAccum = Math.min(p.recoilAccum + 0.28, 3.2);
  // Recoil AFTER shot so the bullet goes where you aimed
  p.pitch += weapon.recoil * (1 + p.recoilAccum * 0.35);
}

function getAimDir(spread = 0) {
  const dir = new THREE.Vector3(0, 0, -1);
  dir.applyEuler(new THREE.Euler(state.player.pitch, state.player.yaw, 0, "YXZ"));
  dir.x += randomRange(-spread, spread);
  dir.y += randomRange(-spread, spread);
  dir.z += randomRange(-spread, spread);
  return dir.normalize();
}

function playMuzzleFlash(weapon) {
  if (weapon.id === "fists") return;
  muzzleFlash.material.color.setHex(weapon.color);
  muzzleFlash.material.opacity = 0.95;
  muzzleFlash.scale.setScalar(randomRange(0.85, 1.4));
  muzzleFlash.rotation.z = randomRange(0, Math.PI * 2);
  muzzleCore.material.opacity = 0.9;
  muzzleCore.scale.setScalar(randomRange(0.8, 1.25));
  muzzleLight.color.setHex(weapon.color);
  muzzleLight.intensity = 5.5;
  // Recoil kick on the gun model
  gunRig.position.z = Math.min(gunRig.position.z + 0.085, 0.24);
  document.body.classList.remove("shooting");
  void document.body.offsetWidth;
  document.body.classList.add("shooting");
}

function shootRay(origin, dir, weapon, fromPlayer, sourceBot) {
  if (fromPlayer) {
    raycaster.set(origin, dir);
    raycaster.far = weapon.range;
    const targets = bots.filter(b => b.alive).map(b => b.group);
    const hits = raycaster.intersectObjects(targets, true);
    if (hits.length) {
      const bot = bots.find(b => isDescendant(hits[0].object, b.group));
      if (bot) { damageBot(bot, weapon.damage, hits[0].point, "player"); playHitSound(); }
      return true;
    }
  } else {
    // Hit player
    const toP = state.player.position.clone().sub(origin);
    const proj = toP.dot(dir);
    const cl = origin.clone().addScaledVector(dir, proj);
    if (proj > 0 && proj < weapon.range && cl.distanceTo(state.player.position) < 2.2) {
      damagePlayer(weapon.damage * randomRange(0.75, 1.15), sourceBot);
      return true;
    }
    // Bot vs bot — only hits rival teams (no team-mate friendly fire)
    if (sourceBot) {
      for (const other of bots) {
        if (!other.alive || other === sourceBot || other.team === sourceBot.team) continue;
        const toB = other.group.position.clone().sub(origin);
        const pr2 = toB.dot(dir);
        if (pr2 > 0 && pr2 < weapon.range && origin.clone().addScaledVector(dir, pr2).distanceTo(other.group.position) < 2.8) {
          damageBot(other, weapon.damage * randomRange(0.55, 0.85), other.group.position, sourceBot);
          return true;
        }
      }
    }
  }
  return false;
}

function damageBot(bot, amount, point, attacker) {
  let dmg = amount;
  if (bot.shield > 0) { const u = Math.min(bot.shield, dmg); bot.shield -= u; dmg -= u * 0.7; }
  bot.health -= dmg;
  spawnHit(point, 0xffe0a3);
  if (bot.health <= 0) {
    bot.alive = false; root.remove(bot.group);
    const victimLabel = `Bot #${bot.id}`;
    if (attacker === "player") {
      state.kills++;
      sfxKill();
      addKillFeed("Du", victimLabel, true, false);
      showMessage(`Bot #${bot.id} eliminiert · ${bots.filter(b => b.alive).length} verbleiben`);
    } else if (attacker && attacker.team !== undefined) {
      addKillFeed(`Bot #${attacker.id}`, victimLabel, false, false);
    }
    if (Math.random() > 0.35) createLoot(weightedLoot(), bot.group.position.clone());
  } else if (attacker === "player" || (attacker && attacker.team !== undefined)) {
    bot.state = "attack";
    // Turn to face the threat's last position
    if (attacker === "player") bot.lastKnownPosition.copy(state.player.position);
    else bot.lastKnownPosition.copy(attacker.group.position);
    bot.alertness = 1;
  }
}

function damagePlayer(amount, bot, noHitSound = false) {
  let dmg = amount;
  if (state.player.shield > 0) { const u = Math.min(state.player.shield, dmg); state.player.shield -= u; dmg -= u * 0.7; }
  state.player.health -= dmg;
  document.body.classList.remove("damage-flash");
  void document.body.offsetWidth;
  document.body.classList.add("damage-flash");
  if (!noHitSound) sfxHitReceived();
  if (bot) bot.state = "attack";
  if (state.player.health <= 0) {
    sfxDeath();
    if (bot) addKillFeed(`Bot #${bot.id}`, "Du", false, true);
    endGame(false);
  }
}

function reloadWeapon() {
  const p = state.player, w = WEAPONS[p.current.id];
  if (p.current.id === "fists") return;
  if (p.current.ammo >= w.magazine || p.current.reserve <= 0 || p.reloadTimer > 0) return;
  p.reloadTimer = w.reload;
  showMessage("Nachladen...");
  // Start reload animation
  reloadAnim.active   = true;
  reloadAnim.t        = 0;
  reloadAnim.total    = w.reload;
  reloadAnim.weaponId = p.current.id;
  reloadAnim.magGroup = _reloadMagGroup;
  reloadAnim.didOut   = false;
  reloadAnim.didIn    = false;
  reloadAnim.didBolt  = false;
}

function finishReload() {
  const p = state.player, w = WEAPONS[p.current.id];
  const need = w.magazine - p.current.ammo;
  const take = Math.min(need, p.current.reserve);
  p.current.ammo += take; p.current.reserve -= take;
}

// ═══════════════════════════════ BOT AI ══════════════════════════════════════
// Bots fight as teams: they share enemy contacts, take cover, fire in controlled
// bursts, lead their shots, throw frag + smoke grenades, crouch, jump-dodge, and
// loot weapons/ammo on their own.

const _botEye = new THREE.Vector3();
const _tmpA = new THREE.Vector3();
const _tmpB = new THREE.Vector3();

function updateBots(dt) {
  // Pre-pass: each team's freshest enemy contact (for sharing intel / focus fire)
  const teamIntel = {};
  for (const b of bots) {
    if (!b.alive || !b.hasVisual) continue;
    const cur = teamIntel[b.team];
    if (!cur || b.alertness > cur.alertness) {
      teamIntel[b.team] = { pos: b.lastKnownPosition.clone(), alertness: b.alertness, ref: b.targetRef };
    }
  }

  for (const bot of bots) {
    if (!bot.alive) continue;
    bot.thinkTimer -= dt; bot.reactionTimer -= dt;
    bot.alertness = Math.max(0, bot.alertness - dt * 0.16);
    bot.fragCd -= dt; bot.smokeCd -= dt; bot.lootCd -= dt;
    bot.coverTimer -= dt; bot.strafeTimer -= dt; bot.jumpTimer -= dt; bot.repositionTimer -= dt;
    if (bot.reloading > 0) { bot.reloading -= dt; if (bot.reloading <= 0) botFinishReload(bot); }

    // ── Sense: pick the best enemy target (player or rival-team bot) ──
    const enemy = senseBotTarget(bot, dt);

    if (enemy) {
      bot.alertness = Math.min(1, bot.alertness + dt * (enemy.visual ? 1.5 : 0.8));
      bot.lastKnownPosition.copy(enemy.pos);
      bot.searchTimer = enemy.visual ? 5.5 : 3.2;
      bot.targetRef = enemy.ref;
      if (bot.alertness > 0.26 && bot.reactionTimer <= 0 && !state.player.parachute) bot.state = "attack";
    } else {
      // Receive teammate intel — move to support if a squadmate is engaged
      const intel = teamIntel[bot.team];
      if (intel && bot.state !== "attack" && bot.state !== "loot") {
        bot.lastKnownPosition.copy(intel.pos);
        bot.targetRef = intel.ref;
        bot.state = "regroup";
        bot.searchTimer = 4;
      }
      if (bot.state === "attack") {
        bot.searchTimer -= dt;
        if (bot.searchTimer <= 0) { bot.state = "search"; bot.targetRef = null; bot.target = bot.lastKnownPosition.clone().add(new THREE.Vector3(randomRange(-18, 18), 0, randomRange(-18, 18))); bot.thinkTimer = randomRange(1.5, 3.5); }
      } else if (bot.state === "regroup") {
        if (bot.group.position.distanceTo(bot.lastKnownPosition) < 30) { bot.state = "search"; bot.searchTimer = 4; }
      } else if (bot.thinkTimer <= 0) {
        // Calm: loot if worthwhile, else patrol with squad cohesion
        if (bot.lootCd <= 0 && tryStartLooting(bot)) { /* now looting */ }
        else {
          bot.state = Math.random() > 0.16 ? "roam" : "hold";
          bot.target = pickPatrolPoint(bot);
          bot.thinkTimer = randomRange(1.8, 4.8);
        }
      }
    }

    switch (bot.state) {
      case "attack":  updateBotAttack(bot, dt, enemy); break;
      case "search":  updateBotSearch(bot, dt); break;
      case "regroup": updateBotRegroup(bot, dt); break;
      case "loot":    updateBotLoot(bot, dt); break;
      case "roam":    updateBotRoam(bot, dt); break;
      // "hold": stand and watch
    }

    updateBotPhysics(bot, dt);

    // World bounds + zone damage
    bot.group.position.x = THREE.MathUtils.clamp(bot.group.position.x, -HALF_WORLD + 4, HALF_WORLD - 4);
    bot.group.position.z = THREE.MathUtils.clamp(bot.group.position.z, -HALF_WORLD + 4, HALF_WORLD - 4);
    if (bot.group.position.distanceTo(state.zone.center) > state.zone.radius + 4) {
      bot.health -= dt * 5;
      if (bot.health <= 0) { bot.alive = false; root.remove(bot.group); }
    }

    // Shadow LOD: distant bots skip the shadow pass (~15 meshes each; their
    // shadows are sub-texel at that range anyway). Toggle only on state change.
    const castShadows = bot.group.position.distanceToSquared(state.player.position) < 130 * 130;
    if (castShadows !== bot.shadowsOn) {
      bot.shadowsOn = castShadows;
      bot.group.traverse(o => { if (o.isMesh) o.castShadow = castShadows; });
    }

    animateBot(bot, dt);
  }
}

// Smooth-turn helper toward a yaw
function turnBotTo(bot, dirX, dirZ, dt, rate = 9) {
  const want = Math.atan2(dirX, dirZ);
  let d = want - bot.group.rotation.y;
  while (d >  Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  bot.group.rotation.y += d * Math.min(1, rate * dt);
}

// Move with collision-aware slide; returns false if blocked
function moveBot(bot, dir, dist) {
  const np = bot.group.position.clone().addScaledVector(dir, dist);
  // crude collider avoidance
  for (const c of colliders) {
    const cc = c.box.getCenter(_tmpA);
    const r = (c.box.max.x - c.box.min.x) * 0.5 + 2.2;
    const dx = np.x - cc.x, dz = np.z - cc.z;
    if (dx * dx + dz * dz < r * r) {
      // slide around: push outward
      const push = Math.atan2(dx, dz);
      np.x = cc.x + Math.sin(push) * r;
      np.z = cc.z + Math.cos(push) * r;
    }
  }
  bot.group.position.x = np.x;
  bot.group.position.z = np.z;
}

function pickPatrolPoint(bot) {
  // Bias patrol toward the zone center as it shrinks, with squad cohesion
  let anchor = null, count = 0;
  const c = new THREE.Vector3();
  for (const o of bots) {
    if (o.alive && o.team === bot.team && o !== bot) { c.add(o.group.position); count++; }
  }
  if (count > 0 && Math.random() < 0.5) {
    anchor = c.multiplyScalar(1 / count).add(new THREE.Vector3(randomRange(-26, 26), 0, randomRange(-26, 26)));
  } else {
    anchor = randomPoint(Math.max(60, state.zone.radius - 30)).add(state.zone.center);
  }
  return anchor;
}

// ── Targeting / sensing ──────────────────────────────────────────────────────
function senseBotTarget(bot, dt) {
  bot.hasVisual = false;
  let best = null, bestScore = Infinity;

  // Player
  if (!state.player.parachute) {
    const dP = bot.group.position.distanceTo(state.player.position);
    const s = senseEntity(bot, state.player.position, dP, 2.2);
    if (s.detected) {
      const score = dP * (s.visual ? 1 : 1.6);
      if (score < bestScore) { bestScore = score; best = { pos: s.pos, dist: dP, ref: null, visual: s.visual, vel: state.player.velocity, height: 0.0 }; }
    }
  }

  // Rival-team bots: only LOS-test the nearest rival in range (keeps cost O(n), not O(n²))
  let near = null, nearD = bot.visionRange * bot.visionRange;
  for (const o of bots) {
    if (!o.alive || o.team === bot.team) continue;
    const d2 = bot.group.position.distanceToSquared(o.group.position);
    if (d2 < nearD) { nearD = d2; near = o; }
  }
  if (near) {
    const d = Math.sqrt(nearD);
    const s = senseEntity(bot, near.group.position, d, 2.8);
    if (s.detected) {
      const score = d * (s.visual ? 1 : 1.6) + 8; // slight preference to engage the player
      if (score < bestScore) { bestScore = score; best = { pos: s.pos, dist: d, ref: near, visual: s.visual, vel: near.vel || new THREE.Vector3(), height: 4.2 }; }
    }
  }

  if (best && best.visual) { bot.hasVisual = true; bot.aimSettle = Math.min(1, bot.aimSettle + dt * 1.6); }
  else bot.aimSettle = Math.max(0, bot.aimSettle - dt * 1.2);
  return best;
}

function senseEntity(bot, pos, dist, hitR) {
  const toP = _tmpA.copy(pos).sub(bot.group.position); toP.y = 0;
  const dir = toP.lengthSq() > 0 ? toP.normalize() : new THREE.Vector3(0, 0, 1);
  const facing = _tmpB.set(Math.sin(bot.group.rotation.y), 0, Math.cos(bot.group.rotation.y));
  const inCone = facing.dot(dir) > 0.12;
  const visible = dist < bot.visionRange && inCone && hasBotLOS(bot, pos, dist);
  if (visible || dist < 22) return { detected: true, visual: visible, pos: pos.clone() };
  // Hearing (gunfire / sprint) — only meaningful for the player
  if (pos === state.player.position) {
    const shotNoise = state.player.noiseTimer > 0 && state.player.lastShotPosition.distanceTo(bot.group.position) < bot.hearingRange * 1.45;
    const sprintNoise = (keys.has("ShiftLeft") || keys.has("ShiftRight")) && dist < bot.hearingRange * 0.55;
    if (shotNoise || sprintNoise) {
      const unc = shotNoise ? 24 : 12;
      return { detected: true, visual: false, pos: pos.clone().add(new THREE.Vector3(randomRange(-unc, unc), 0, randomRange(-unc, unc))) };
    }
  }
  return { detected: false, visual: false, pos: bot.lastKnownPosition };
}

function hasBotLOS(bot, targetPos, dist) {
  const origin = _botEye.copy(bot.group.position); origin.y += 4.5;
  const dir = _tmpA.copy(targetPos); dir.y += 0.6; dir.sub(origin).normalize();
  sensoryRaycaster.set(origin, dir); sensoryRaycaster.far = dist;
  const hits = sensoryRaycaster.intersectObjects(colliderMeshes, false);
  if (hits.length && hits[0].distance < dist - 2.5) return false;
  // Smoke blocks vision
  if (segmentHitsSmoke(origin, targetPos)) return false;
  return true;
}

// ── Combat ───────────────────────────────────────────────────────────────────
function updateBotAttack(bot, dt, enemy) {
  if (!enemy) {  // lost sight — push to last known
    const toT = _tmpA.copy(bot.lastKnownPosition).sub(bot.group.position); toT.y = 0;
    const dir = toT.lengthSq() > 0 ? toT.normalize() : new THREE.Vector3(1, 0, 0);
    turnBotTo(bot, dir.x, dir.z, dt);
    moveBot(bot, dir, bot.speed * 0.7 * dt);
    return;
  }

  const weapon = WEAPONS[bot.weapon];
  const ideal = WEAPON_RANGE_IDEAL[bot.weapon] ?? 70;
  const toT = _tmpA.copy(enemy.pos).sub(bot.group.position); toT.y = 0;
  const dist = Math.max(0.01, toT.length());
  const dir = toT.clone().normalize();
  turnBotTo(bot, dir.x, dir.z, dt, 12);

  // Perpendicular strafe vector
  const strafe = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(bot.strafeDir);
  if (bot.strafeTimer <= 0) { bot.strafeDir *= (Math.random() < 0.65 ? -1 : 1); bot.strafeTimer = randomRange(0.7, 1.8); }

  // Range management: close in / back off / hold & strafe
  let move = new THREE.Vector3();
  if (dist > ideal * 1.25)      move.add(dir).addScaledVector(strafe, 0.45);   // advance, not straight
  else if (dist < ideal * 0.65) move.addScaledVector(dir, -1).addScaledVector(strafe, 0.6); // peel back
  else                          move.copy(strafe);                            // hold ground, strafe
  if (move.lengthSq() > 0) {
    move.normalize();
    const sp = bot.speed * (enemy.visual ? 0.78 : 0.95) * dt;
    moveBot(bot, move, sp);
  }

  // Crouch when holding/shooting at range with LOS (steadier, smaller target);
  // stand up to push or fall back so they can move fast
  const holdingGround = dist >= ideal * 0.65 && dist <= ideal * 1.25;
  bot.wantCrouch = enemy.visual && dist > 28 && holdingGround;

  // Jump-dodge occasionally at close/mid range under fire
  if (bot.jumpTimer <= 0 && enemy.visual && dist < 55 && bot.yOff < 0.05 && Math.random() < 0.5) {
    bot.vy = 9.5; bot.jumpTimer = randomRange(2.5, 6);
  }

  // ── Grenades ──
  tryThrowGrenades(bot, enemy, dist);

  // ── Shooting: controlled bursts, only with LOS + ammo ──
  bot.fireCooldown -= dt;
  if (!enemy.visual) return;
  if (bot.reloading > 0) return;
  if (bot.ammo <= 0) { startBotReload(bot, weapon); return; }
  if (dist > weapon.range * 1.05) return;
  if (bot.reactionTimer > 0) return;

  // Burst control
  if (bot.burstGap > 0) { bot.burstGap -= dt; return; }
  if (bot.burstLeft <= 0) {
    // start a new burst sized to the weapon
    const auto = weapon.fireRate >= 6;
    bot.burstLeft = weapon.id === "sniper" ? 1
                  : weapon.id === "shotgun" || weapon.id === "pistol" ? 1
                  : auto ? 3 + Math.floor(Math.random() * 4) : 2;
  }

  if (bot.fireCooldown <= 0) {
    botFireShot(bot, weapon, enemy, dist);
    bot.ammo--;
    bot.fireCooldown = 1 / (weapon.fireRate * 0.85);
    bot.burstLeft--;
    if (bot.burstLeft <= 0) bot.burstGap = randomRange(0.35, 0.95); // pause between bursts
    if (bot.ammo <= 0) startBotReload(bot, weapon);
  }
}

function botFireShot(bot, weapon, enemy, dist) {
  const origin = bot.group.position.clone(); origin.y += 4.2 - bot.crouchAmt * 1.1;
  // Lead the target by travel time
  const speed = weapon.bulletSpeed || 300;
  const lead = enemy.vel ? enemy.vel.clone().multiplyScalar(dist / speed) : new THREE.Vector3();
  const aim = enemy.pos.clone().add(lead);
  aim.y += (enemy.height || 0) - 0.2;
  const d3 = aim.sub(origin).normalize();
  // Accuracy: skill + settle + crouch reduce error; distance increases it
  const steady = (bot.aimSettle * 0.4) + (bot.crouchAmt * 0.25);
  const miss = Math.max(0.004, (1 - bot.aim) * 0.34 + dist / 900 - steady * 0.22);
  d3.x += randomRange(-miss, miss); d3.y += randomRange(-miss, miss) * 0.7; d3.z += randomRange(-miss, miss); d3.normalize();
  const pellets = weapon.pellets || 1;
  for (let i = 0; i < pellets; i++) {
    const pd = d3.clone();
    if (pellets > 1) { pd.x += randomRange(-0.06, 0.06); pd.y += randomRange(-0.06, 0.06); pd.z += randomRange(-0.06, 0.06); pd.normalize(); }
    shootRay(origin.clone(), pd, weapon, false, bot);
    spawnTracer(origin.clone(), pd, enemy.ref ? 0xffaa44 : 0xff5d5d, Math.min(weapon.range, dist + 8));
  }
  // Muzzle flash on the bot
  spawnBurst(origin.clone().addScaledVector(d3, 1.6), d3, weapon.color);
}

function startBotReload(bot, weapon) {
  if (bot.reloading > 0) return;
  if (bot.reserve <= 0) {
    // dry — try to loot ammo or fall back to scavenge behavior
    if (bot.lootCd <= 0) tryStartLooting(bot);
    bot.reloading = 0.6; // brief pause
    return;
  }
  bot.reloading = weapon.reload;
  bot.burstLeft = 0; bot.burstGap = 0;
}
function botFinishReload(bot) {
  const weapon = WEAPONS[bot.weapon];
  const need = weapon.magazine - bot.ammo;
  const take = Math.min(need, bot.reserve);
  bot.ammo += take; bot.reserve -= take;
}

// ── Grenades (decision) ──────────────────────────────────────────────────────
function tryThrowGrenades(bot, enemy, dist) {
  // Smoke: cover a retreat / cross open ground / when hurt and exposed
  if (bot.smokes > 0 && bot.smokeCd <= 0 && enemy.visual && dist > 24 && dist < 120 &&
      (bot.health < bot.maxHealth * 0.45 || Math.random() < 0.12)) {
    const mid = bot.group.position.clone().lerp(enemy.pos, 0.55);
    throwGrenade(bot, mid, "smoke");
    bot.smokes--; bot.smokeCd = randomRange(10, 18);
    return;
  }
  // Frag: enemy known but behind cover (no LOS) OR clustered at mid range
  if (bot.frags > 0 && bot.fragCd <= 0 && dist > 16 && dist < 62) {
    const blindFlush = !enemy.visual && bot.alertness > 0.4 && Math.random() < 0.5;
    const pressure   = enemy.visual && Math.random() < 0.10;
    if (blindFlush || pressure) {
      // lead slightly so it lands where they're going
      const lead = enemy.vel ? enemy.vel.clone().multiplyScalar(0.6) : new THREE.Vector3();
      throwGrenade(bot, enemy.pos.clone().add(lead), "frag");
      bot.frags--; bot.fragCd = randomRange(6, 12);
    }
  }
}

// ── Non-combat movement states ───────────────────────────────────────────────
function updateBotRegroup(bot, dt) {
  const toT = _tmpA.copy(bot.lastKnownPosition).sub(bot.group.position); toT.y = 0;
  if (toT.length() < 30 || bot.searchTimer <= 0) { bot.state = "search"; bot.searchTimer = 4; return; }
  const dir = toT.normalize();
  turnBotTo(bot, dir.x, dir.z, dt);
  moveBot(bot, dir, bot.speed * 0.9 * dt);
  bot.searchTimer -= dt;
}

function updateBotSearch(bot, dt) {
  const toT = _tmpA.copy(bot.target).sub(bot.group.position); toT.y = 0;
  if (toT.length() < 6 || bot.thinkTimer <= 0) {
    bot.target = bot.lastKnownPosition.clone().add(new THREE.Vector3(randomRange(-40, 40), 0, randomRange(-40, 40)));
    bot.thinkTimer = randomRange(1.2, 2.8);
  }
  const dir = toT.lengthSq() > 0 ? toT.normalize() : new THREE.Vector3(1, 0, 0);
  turnBotTo(bot, dir.x, dir.z, dt);
  moveBot(bot, dir, bot.speed * 0.5 * dt);
  bot.searchTimer -= dt;
  if (bot.searchTimer <= -4) { bot.state = "roam"; bot.alertness = 0; }
}

function updateBotRoam(bot, dt) {
  const toT = _tmpA.copy(bot.target).sub(bot.group.position); toT.y = 0;
  if (toT.length() < 5) { bot.target = pickPatrolPoint(bot); return; }
  const dir = toT.normalize();
  turnBotTo(bot, dir.x, dir.z, dt);
  moveBot(bot, dir, bot.speed * 0.6 * dt);
}

// ── Autonomous looting ───────────────────────────────────────────────────────
function tryStartLooting(bot) {
  const item = findBotLoot(bot);
  if (!item) { bot.lootCd = randomRange(2, 5); return false; }
  bot.lootTarget = item; bot.state = "loot"; return true;
}

function findBotLoot(bot) {
  let best = null, bestD = 70 * 70;
  for (const item of lootItems) {
    if (item.userData.data.interior) continue; // bots can't path through house walls
    const d = item.position.distanceToSquared(bot.group.position);
    if (d > bestD) continue;
    if (!botWantsLoot(bot, item.userData.data)) continue;
    best = item; bestD = d;
  }
  return best;
}

function botWantsLoot(bot, data) {
  if (data.type === "weapon") return (WEAPON_TIER[data.weapon] ?? 0) > (WEAPON_TIER[bot.weapon] ?? 0);
  if (data.type === "ammo")   return data.weapon === bot.weapon && bot.reserve < WEAPONS[bot.weapon].reserve;
  if (data.type === "shield")  return bot.shield < 60;
  if (data.type === "medkit")  return bot.health < bot.maxHealth * 0.8;
  return false;
}

function updateBotLoot(bot, dt) {
  const item = bot.lootTarget;
  if (!item || lootItems.indexOf(item) === -1) { bot.lootTarget = null; bot.state = "roam"; bot.lootCd = randomRange(1, 3); return; }
  const toT = _tmpA.copy(item.position).sub(bot.group.position); toT.y = 0;
  const d = toT.length();
  if (d < 3.2) {
    applyBotLoot(bot, item.userData.data);
    root.remove(item);
    const idx = lootItems.indexOf(item); if (idx !== -1) lootItems.splice(idx, 1);
    bot.lootTarget = null; bot.state = "roam"; bot.lootCd = randomRange(2, 5);
    return;
  }
  const dir = toT.normalize();
  turnBotTo(bot, dir.x, dir.z, dt);
  moveBot(bot, dir, bot.speed * 0.85 * dt);
}

function applyBotLoot(bot, data) {
  if (data.type === "weapon") {
    bot.weapon = data.weapon;
    bot.ammo = WEAPONS[data.weapon].magazine;
    bot.reserve = WEAPONS[data.weapon].reserve;
  } else if (data.type === "ammo") {
    bot.reserve += data.amount;
  } else if (data.type === "shield") {
    bot.shield = Math.min(100, bot.shield + data.amount);
  } else if (data.type === "medkit") {
    bot.health = Math.min(bot.maxHealth, bot.health + data.amount);
  }
}

// ── Crouch / jump physics ────────────────────────────────────────────────────
function updateBotPhysics(bot, dt) {
  // Track horizontal velocity (used to lead shots at this bot)
  if (!bot._lastPos) bot._lastPos = bot.group.position.clone();
  if (!bot.vel) bot.vel = new THREE.Vector3();
  bot.vel.copy(bot.group.position).sub(bot._lastPos).multiplyScalar(1 / Math.max(dt, 1e-3));
  bot.vel.y = 0;
  bot._lastPos.copy(bot.group.position);

  // Vertical (jump)
  if (bot.vy !== 0 || bot.yOff > 0) {
    bot.yOff += bot.vy * dt;
    bot.vy -= GRAVITY * dt;
    if (bot.yOff <= 0) { bot.yOff = 0; bot.vy = 0; }
  }
  // Crouch lerp
  const target = bot.wantCrouch ? 1 : 0;
  bot.crouchAmt = THREE.MathUtils.damp(bot.crouchAmt, target, 9, dt);
  bot.group.position.y = bot.yOff;
  // Crouch squashes the body down; keep feet grounded
  bot.group.scale.y = 1 - bot.crouchAmt * 0.26;
}

// ── Animation ────────────────────────────────────────────────────────────────
function animateBot(bot, dt) {
  if (!bot.limbs) return;
  const moving = bot.state !== "hold" && bot.state !== "attack" ? 1
               : (bot.state === "attack" ? 0.35 : 0);
  const speed = bot.speed * moving;
  bot.walkPhase += dt * (speed * 0.36 + (bot.yOff > 0.05 ? 0 : 0));
  const swing = (moving > 0 && bot.yOff < 0.05) ? Math.sin(bot.walkPhase) : 0;

  bot.limbs.LUL.rotation.x =  swing * 0.55;
  bot.limbs.RUL.rotation.x = -swing * 0.55;
  bot.limbs.LLL.rotation.x = Math.max(0, -swing) * 0.50 + bot.crouchAmt * 0.5;
  bot.limbs.RLL.rotation.x = Math.max(0,  swing) * 0.50 + bot.crouchAmt * 0.5;

  if (bot.state === "attack" || bot.state === "regroup") {
    bot.limbs.RUA.rotation.x = -0.55;
    bot.limbs.RFA.rotation.x = -0.30;
    bot.limbs.LUA.rotation.x = -0.45;
    bot.limbs.LFA.rotation.x = -0.20;
  } else {
    bot.limbs.LUA.rotation.x = -swing * 0.35;
    bot.limbs.RUA.rotation.x =  swing * 0.35;
    bot.limbs.LFA.rotation.x = 0;
    bot.limbs.RFA.rotation.x = 0;
  }
}

// ═══════════════════════════════ GRENADES & SMOKE ════════════════════════════
function throwGrenade(bot, targetPos, type, fromOverride) {
  const from = fromOverride ? fromOverride.clone() : (bot.group.position.clone().setY(bot.group.position.y + 4.2));
  const geo = new THREE.SphereGeometry(type === "smoke" ? 0.34 : 0.28, 10, 8);
  const mat = new THREE.MeshStandardMaterial({
    color: type === "smoke" ? 0x4a5a44 : 0x33381f, roughness: 0.6, metalness: 0.3,
  });
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.position.copy(from);
  scene.add(mesh);

  // Ballistic solve: pick a lob velocity to land near targetPos
  const flat = targetPos.clone().sub(from); flat.y = 0;
  const range = Math.max(2, flat.length());
  const dirH = flat.normalize();
  const t = THREE.MathUtils.clamp(range / 34, 0.5, 1.8);
  const vy = (0 - from.y) / t + 0.5 * GRAVITY * t;
  const vh = range / t;
  const vel = dirH.multiplyScalar(vh); vel.y = vy;

  const team = bot ? bot.team : -1;
  grenades.push({ mesh, vel, type, owner: bot, team, fuse: type === "smoke" ? 1.4 : randomRange(1.5, 2.2), bounced: 0 });
}

function updateGrenades(dt) {
  for (let i = grenades.length - 1; i >= 0; i--) {
    const g = grenades[i];
    g.vel.y -= GRAVITY * dt;
    g.mesh.position.addScaledVector(g.vel, dt);
    g.mesh.rotation.x += dt * 8; g.mesh.rotation.z += dt * 6;
    // Ground bounce
    if (g.mesh.position.y <= 0.4) {
      g.mesh.position.y = 0.4;
      if (g.bounced < 3 && g.vel.length() > 3) {
        g.vel.y = Math.abs(g.vel.y) * 0.42;
        g.vel.x *= 0.6; g.vel.z *= 0.6; g.bounced++;
        sfxGrenadeBounce();
      } else { g.vel.set(0, 0, 0); }
    }
    g.fuse -= dt;
    if (g.fuse <= 0) {
      if (g.type === "frag") explodeFrag(g);
      else spawnSmokeCloud(g.mesh.position.clone());
      scene.remove(g.mesh);
      grenades.splice(i, 1);
    }
  }
}

function explodeFrag(g) {
  const center = g.mesh.position.clone();
  const R = 16, MAX = 95;
  // Visual blast
  const flash = new THREE.Mesh(_blastGeo,
    new THREE.MeshBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.95 }));
  flash.position.copy(center); scene.add(flash);
  particles.push({ mesh: flash, velocity: new THREE.Vector3(), life: 0.35, expand: 22 });
  for (let i = 0; i < 22; i++) {
    const m = new THREE.Mesh(_sparkGeo,
      new THREE.MeshBasicMaterial({ color: i % 2 ? 0xff7b3a : 0x553322, transparent: true, opacity: 1 }));
    m.scale.setScalar(randomRange(0.12, 0.3));
    m.position.copy(center); scene.add(m);
    particles.push({ mesh: m, velocity: new THREE.Vector3(randomRange(-12, 12), randomRange(2, 16), randomRange(-12, 12)), life: randomRange(0.4, 0.9) });
  }
  // Damage falloff — player
  const dp = center.distanceTo(state.player.position);
  if (dp < R) damagePlayer(MAX * (1 - dp / R), g.owner);
  // Damage bots (including friendly — grenades don't discriminate)
  const grenadeAttacker = g.owner === null ? "player" : g.owner;
  for (const o of bots) {
    if (!o.alive) continue;
    const d = center.distanceTo(o.group.position);
    if (d < R) damageBot(o, MAX * (1 - d / R), o.group.position.clone().add(new THREE.Vector3(0, 4, 0)), grenadeAttacker);
  }
  playGrenadeBlast();
}

function spawnSmokeCloud(center) {
  center.y = 2.4;
  const group = new THREE.Group();
  const puffs = [];
  for (let i = 0; i < 14; i++) {
    const m = new THREE.Mesh(_puffGeo,
      new THREE.MeshStandardMaterial({ color: 0xb8bcc0, roughness: 1, transparent: true, opacity: 0 }));
    m.userData.baseR = randomRange(2.6, 4.2);
    m.position.set(randomRange(-3.5, 3.5), randomRange(-1.2, 3.5), randomRange(-3.5, 3.5));
    group.add(m); puffs.push(m);
  }
  group.position.copy(center); scene.add(group);
  smokeClouds.push({ group, puffs, center, radius: 7.5, life: 14, maxLife: 14, age: 0 });
}

function updateSmoke(dt) {
  for (let i = smokeClouds.length - 1; i >= 0; i--) {
    const s = smokeClouds[i];
    s.age += dt; s.life -= dt;
    const grow = Math.min(1, s.age / 1.6);
    const fade = Math.min(1, s.life / 2.5);
    const op = 0.9 * grow * fade;
    for (const p of s.puffs) {
      p.material.opacity = op * randomRange(0.85, 1);
      p.rotation.y += dt * 0.2;
      p.scale.setScalar(grow * p.userData.baseR);
    }
    if (s.life <= 0) {
      scene.remove(s.group);
      for (const p of s.puffs) p.material.dispose();
      smokeClouds.splice(i, 1);
    }
  }
}

// Segment vs smoke-sphere test (point-to-segment distance per cloud)
function segmentHitsSmoke(a, b) {
  if (smokeClouds.length === 0) return false;
  const ab = _tmpA.copy(b).sub(a);
  const abLen2 = Math.max(1e-4, ab.lengthSq());
  for (const s of smokeClouds) {
    if (s.age < 0.6) continue; // not yet dense
    const t = THREE.MathUtils.clamp(_tmpB.copy(s.center).sub(a).dot(ab) / abLen2, 0, 1);
    const px = a.x + ab.x * t, py = a.y + ab.y * t, pz = a.z + ab.z * t;
    const dx = px - s.center.x, dy = py - s.center.y, dz = pz - s.center.z;
    if (dx * dx + dy * dy + dz * dz < s.radius * s.radius) return true;
  }
  return false;
}

// ═══════════════════════════════ PARTICLES / TRACERS ═════════════════════════

// Shared geometries — scaled per instance instead of rebuilt per spawn (GC relief)
const _tracerGeo = new THREE.CylinderGeometry(0.055, 0.025, 1, 6);
const _sparkGeo  = new THREE.SphereGeometry(1, 6, 4);
const _blastGeo  = new THREE.SphereGeometry(1, 12, 10);
const _puffGeo   = new THREE.SphereGeometry(1, 8, 6);
const _casingGeo = new THREE.BoxGeometry(0.045, 0.045, 0.13);
const _tracerCol = new THREE.Color();

function spawnTracer(origin, dir, color, length) {
  const len = Math.min(length, 65);
  // Additive blending + lightened color = glowing energy-bolt look
  _tracerCol.setHex(color).lerp(new THREE.Color(1, 1, 1), 0.35);
  const mesh = new THREE.Mesh(_tracerGeo, new THREE.MeshBasicMaterial({
    color: _tracerCol, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  mesh.scale.y = len;
  mesh.position.copy(origin.clone().addScaledVector(dir, len / 2));
  tmpQuat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  mesh.quaternion.copy(tmpQuat);
  scene.add(mesh);
  bullets.push({ mesh, life: 0.095, maxLife: 0.095 });
}

// Brass casing ejected to the right of the weapon, tumbling with gravity
function spawnShellCasing(p) {
  if (p.current.id === "fists") return;
  const m = new THREE.Mesh(_casingGeo, new THREE.MeshBasicMaterial({ color: 0xd8a838, transparent: true, opacity: 1 }));
  const right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
  const fwd = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
  m.position.copy(p.position).addScaledVector(fwd, 1.0).addScaledVector(right, 0.45).add(new THREE.Vector3(0, -0.3, 0));
  m.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
  scene.add(m);
  particles.push({
    mesh: m,
    velocity: right.multiplyScalar(randomRange(2.2, 3.6)).add(new THREE.Vector3(0, randomRange(2.4, 3.6), 0)).addScaledVector(fwd, randomRange(-0.4, 0.6)),
    life: randomRange(0.55, 0.8),
    spin: { x: randomRange(-14, 14), y: randomRange(-14, 14) },
  });
}

function updateBullets(dt) {
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i]; b.life -= dt;
    b.mesh.material.opacity = Math.max(0, b.life / b.maxLife) * 0.86;
    if (b.life <= 0) { scene.remove(b.mesh); b.mesh.material.dispose(); bullets.splice(i, 1); }
  }
}

function spawnBurst(origin, dir, color) {
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(_sparkGeo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    m.scale.setScalar(randomRange(0.04, 0.11));
    m.position.copy(origin); scene.add(m);
    const side = new THREE.Vector3(randomRange(-0.8, 0.8), randomRange(-0.5, 0.8), randomRange(-0.8, 0.8));
    particles.push({ mesh: m, velocity: dir.clone().multiplyScalar(randomRange(4, 9)).add(side), life: randomRange(0.08, 0.18) });
  }
}

function spawnHit(point, color) {
  // Glowing sparks
  for (let i = 0; i < 8; i++) {
    const m = new THREE.Mesh(_sparkGeo, new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    m.scale.setScalar(0.09);
    m.position.copy(point); scene.add(m);
    particles.push({ mesh: m, velocity: new THREE.Vector3(randomRange(-3, 3), randomRange(1, 6), randomRange(-3, 3)), life: randomRange(0.25, 0.55) });
  }
  // Brief impact flash
  const f = new THREE.Mesh(_sparkGeo, new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  f.scale.setScalar(0.28);
  f.position.copy(point); scene.add(f);
  particles.push({ mesh: f, velocity: new THREE.Vector3(), life: 0.14, expand: 5.5 });
}

function updateParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i]; p.life -= dt;
    if (p.expand) {
      p.mesh.scale.addScalar(p.expand * dt);
      if (!p.noGravity) p.mesh.material.opacity = Math.max(0, p.life * 2.5);
      else p.mesh.material.opacity = Math.max(0, p.life * 0.55); // smoke: soft fade
      if (p.noGravity) p.mesh.position.addScaledVector(p.velocity, dt);
    } else {
      p.velocity.y -= 18 * dt;
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.mesh.material.opacity = Math.max(0, p.life);
    }
    if (p.spin) { p.mesh.rotation.x += p.spin.x * dt; p.mesh.rotation.y += p.spin.y * dt; }
    if (p.life <= 0) { scene.remove(p.mesh); p.mesh.material.dispose(); particles.splice(i, 1); }
  }
}

// ═══════════════════════════════ ZONE ════════════════════════════════════════

function updateZone(dt) {
  const z = state.zone;
  z.shrinkTimer -= dt;
  if (z.shrinkTimer <= 0) {
    z.targetRadius = Math.max(32, z.targetRadius * 0.78);
    z.center.x += randomRange(-50, 50); z.center.z += randomRange(-50, 50);
    const margin = z.targetRadius + 12;
    z.center.x = THREE.MathUtils.clamp(z.center.x, -HALF_WORLD + margin, HALF_WORLD - margin);
    z.center.z = THREE.MathUtils.clamp(z.center.z, -HALF_WORLD + margin, HALF_WORLD - margin);
    z.shrinkTimer = 42;
    showMessage(`Zone schrumpft auf ${Math.round(z.targetRadius)}m`);
  }
  z.radius = THREE.MathUtils.damp(z.radius, z.targetRadius, 0.18, dt);

  // Floor ring
  zoneMesh.position.x = z.center.x; zoneMesh.position.z = z.center.z;
  zoneMesh.scale.set(z.radius, z.radius, z.radius);

  // Vertical wall — tall cylinder scaled to zone radius
  zoneWall.position.set(z.center.x, 100, z.center.z);
  zoneWall.scale.set(z.radius, 200, z.radius);

  const dist = state.player.position.distanceTo(z.center);
  state.outsideZone = dist > z.radius;
  if (state.outsideZone) {
    document.body.classList.add("zone-danger");
    z.damageTimer += dt;
    if (z.damageTimer > 0.8) {
      z.damageTimer = 0;
      damagePlayer(7 + Math.max(0, 500 - z.radius) * 0.02, undefined, true);
      sfxZoneDamage();
      showMessage("Ausserhalb der Zone!");
    }
  } else {
    document.body.classList.remove("zone-danger");
    z.damageTimer = 0;
  }
}

// ═══════════════════════════════ HUD ═════════════════════════════════════════

function updateHud() {
  const p = state.player;
  healthFill.style.width = `${Math.max(0, p.health)}%`;
  shieldFill.style.width = `${Math.max(0, p.shield)}%`;
  healthText.textContent = `${Math.max(0, Math.round(p.health))}`;
  shieldText.textContent = `${Math.max(0, Math.round(p.shield))}`;
  const isFists = p.current.id === "fists";
  weaponName.textContent = p.reloadTimer > 0
    ? `${p.current.name}…`
    : isFists ? "Faeuste" : p.current.name;
  ammoText.textContent = isFists
    ? "[ ] Slot 1 leer   [ ] Slot 2 leer"
    : `${p.current.ammo} / ${p.current.reserve}`;
  botCount.textContent = `${bots.filter(b => b.alive).length}`;
  killCount.textContent = `${state.kills}`;
  zoneText.textContent = `${Math.round(state.zone.radius)}m`;
}

function drawMinimap() {
  const w = mapCanvas.width, h = mapCanvas.height;
  mapCtx.clearRect(0, 0, w, h);
  mapCtx.fillStyle = "#182024"; mapCtx.fillRect(0, 0, w, h);
  mapCtx.strokeStyle = "rgba(255,255,255,0.14)"; mapCtx.strokeRect(0.5, 0.5, w - 1, h - 1);
  const scale = w / WORLD_SIZE;
  const cx = w / 2 + state.zone.center.x * scale, cz = h / 2 + state.zone.center.z * scale;
  // Water
  mapCtx.fillStyle = "rgba(40,110,180,0.38)";
  for (const wb of WATER_BODIES) {
    mapCtx.beginPath(); mapCtx.arc(w/2 + wb.x * scale, h/2 + wb.z * scale, wb.r * scale, 0, Math.PI*2); mapCtx.fill();
  }
  // Zone circle
  mapCtx.strokeStyle = "#aa44ff"; mapCtx.lineWidth = 2;
  mapCtx.beginPath(); mapCtx.arc(cx, cz, state.zone.radius * scale, 0, Math.PI * 2); mapCtx.stroke();
  // Bots
  for (const bot of bots) {
    if (!bot.alive) continue;
    const x = w/2 + bot.group.position.x * scale, y = h/2 + bot.group.position.z * scale;
    mapCtx.fillStyle = "#ff5d5d"; mapCtx.fillRect(x-2, y-2, 4, 4);
  }
  // Loot
  for (const item of lootItems) {
    mapCtx.fillStyle = "#ffb14a"; mapCtx.fillRect(w/2 + item.position.x*scale - 1, h/2 + item.position.z*scale - 1, 2, 2);
  }
  // Player
  const px = w/2 + state.player.position.x * scale, py = h/2 + state.player.position.z * scale;
  mapCtx.save(); mapCtx.translate(px, py); mapCtx.rotate(-state.player.yaw);
  mapCtx.fillStyle = "#edf3f5"; mapCtx.beginPath(); mapCtx.moveTo(0,-6); mapCtx.lineTo(4,5); mapCtx.lineTo(-4,5); mapCtx.closePath(); mapCtx.fill();
  mapCtx.restore();
}

// ═══════════════════════════════ RENDER ══════════════════════════════════════

function render() {
  const p = state.player;

  // 1 ── Sub-pixel jitter: shift projection by <1 pixel each frame (Halton sequence)
  const [jx, jy] = taaJitter[taaFrame % TAA_N];
  camera.updateProjectionMatrix(); // rebuild clean matrix before jittering
  camera.projectionMatrix.elements[8] += (jx * 2.0) / taaW;
  camera.projectionMatrix.elements[9] += (jy * 2.0) / taaH;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

  // 2 ── Render scene → MSAA render target
  renderer.setRenderTarget(rtScene);
  renderer.clear(true, true, true);
  renderer.render(scene, camera);

  // 3 ── Detect camera movement to reduce ghosting: more history when still, less when moving.
  // Rotation AND translation both count — walking/sprinting used to leave heavy trails.
  const rotated = Math.abs(p.yaw - taaPrevYaw) + Math.abs(p.pitch - taaPrevPitch);
  const translated = camera.position.distanceTo(taaPrevCamPos);
  taaPrevYaw   = p.yaw;
  taaPrevPitch = p.pitch;
  taaPrevCamPos.copy(camera.position);
  // First frame has no valid history → 100% current; still camera → 25%; fast movement → up to 85%
  const blend = (taaFrame === 0) ? 1.0 : Math.min(0.25 + rotated * 10.0 + translated * 1.1, 0.85);

  // 4 ── Blend current + history → rtHistoryB (accumulation target)
  taaBlendMat.uniforms.tCurr.value  = rtScene.texture;
  taaBlendMat.uniforms.tPrev.value  = rtHistoryA.texture;
  taaBlendMat.uniforms.uBlend.value = blend;
  renderer.setRenderTarget(rtHistoryB);
  renderer.clear(false, false, false);
  renderer.render(_taaBlendScene, _taaOrtho);

  // 5 ── Blit accumulated result to screen
  taaBlitMat.uniforms.tMap.value = rtHistoryB.texture;
  renderer.setRenderTarget(null);
  renderer.clear(false, false, false);
  renderer.render(_taaBlitScene, _taaOrtho);

  // 6 ── Swap ping-pong: B becomes next frame's history
  const tmp = rtHistoryA; rtHistoryA = rtHistoryB; rtHistoryB = tmp;
  taaFrame++;
}

function animate() {
  const dt = Math.min(clock.getDelta(), 0.04);
  fpsState.frames++;
  fpsState.elapsed += dt;
  if (fpsState.elapsed >= 0.5) {
    fpsCounter.textContent = `${Math.round(fpsState.frames / fpsState.elapsed)} FPS`;
    fpsState.frames = 0; fpsState.elapsed = 0;
  }
  update(dt);
  requestAnimationFrame(animate);
}

// ═══════════════════════════════ EVENTS ══════════════════════════════════════

window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  initTaaTargets();
  taaFrame = 0; // flush history — old resolution doesn't match new
});
document.addEventListener("pointerlockchange", () => {
  pointer.locked = document.pointerLockElement === canvas;
  if (!pointer.locked) { keys.clear(); mouse.down = false; pointer.dx = 0; pointer.dy = 0; }
});
window.addEventListener("blur", () => { keys.clear(); mouse.down = false; pointer.dx = 0; pointer.dy = 0; });
document.addEventListener("mousemove", (e) => { if (!pointer.locked) return; pointer.dx += e.movementX; pointer.dy += e.movementY; });
document.addEventListener("keydown", (e) => {
  keys.add(e.code);
  if (e.code === "KeyI" || e.code === "Tab") {
    e.preventDefault();
    if (!state.running) return;
    if (inventoryOpen) closeInventory(); else openInventory();
    return;
  }
  if (inventoryOpen) return; // block game keys while inventory is open
  if (e.code === "KeyE") pickLoot();
  if (e.code === "KeyR") reloadWeapon();
  if (e.code === "KeyG" && state.running) playerThrowGrenade();
  if (e.code === "Digit1") switchSlot("primary");
  if (e.code === "Digit2") switchSlot("secondary");
  if (e.code === "Escape") { mouse.down = false; state.player.aiming = false; }
});
document.addEventListener("keyup", (e) => keys.delete(e.code));
canvas.addEventListener("mousedown", (e) => {
  if (inventoryOpen) return;
  if (e.button === 0) { mouse.down = true; requestPointer(); }
  if (e.button === 2 && state.running) state.player.aiming = !state.player.aiming;
});
canvas.addEventListener("mouseup", () => { mouse.down = false; });
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
startButton.addEventListener("click", () => startGame(true));
practiceButton.addEventListener("click", () => startGame(false));
restartButton.addEventListener("click", () => { gameOverScreen.classList.remove("active"); startGame(true); });

// ── Graphics Settings System ──────────────────────────────────────────────────

// CubeCamera for reflections
let reflCubeCamera = null;
let reflPMREM = null;
let reflRT = null; // current PMREM render target — disposed on every refresh (was a huge VRAM leak)

function applyAA() {
  const cfg = {
    off:      { n: 1,  blend: 1.0,  samples: 0 },
    msaa:     { n: 1,  blend: 1.0,  samples: 4 },
    taa_low:  { n: 4,  blend: 0.40, samples: 0 },
    taa_med:  { n: 8,  blend: 0.30, samples: 2 },
    taa_high: { n: 16, blend: 0.25, samples: 4 },
  }[graphicsSettings.aa] ?? { n: 8, blend: 0.30, samples: 2 };
  TAA_N = cfg.n;
  taaBlendMat.uniforms.uBlend.value = cfg.blend;
  if (cfg.samples !== taaSceneSamples) {
    taaSceneSamples = cfg.samples;
    initTaaTargets(); // rebuild render targets with the new MSAA sample count
  }
  taaFrame = 0;
}

function applyShadows() {
  const size = Math.min(graphicsSettings.shadowSize, 4096);
  sun.shadow.mapSize.set(size, size);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  sun.shadow.camera.updateProjectionMatrix();
  const typeMap = {
    basic:   THREE.BasicShadowMap,
    pcf:     THREE.PCFShadowMap,
    pcfsoft: THREE.PCFSoftShadowMap,
    vsm:     THREE.VSMShadowMap,
  };
  renderer.shadowMap.type = typeMap[graphicsSettings.shadowSoftness] ?? THREE.PCFSoftShadowMap;
  renderer.shadowMap.needsUpdate = true;
}

function applyReflections() {
  const mode = graphicsSettings.reflections;
  const reflMats = [materials.win, materials.gun, materials.gunAcc, materials.armor, materials.helmet, materials.visor];

  if (mode === "off") {
    if (reflCubeCamera) { reflCubeCamera.renderTarget.dispose(); reflCubeCamera = null; }
    if (reflRT) { reflRT.dispose(); reflRT = null; }
    reflMats.forEach(m => { m.envMap = null; m.envMapIntensity = 0; m.needsUpdate = true; });
    return;
  }

  const cubeSize = { low: 32, med: 64, high: 128, ultra: 256 }[mode] ?? 64;
  const intensity = { low: 0.18, med: 0.32, high: 0.55, ultra: 1.0 }[mode] ?? 0.32;

  if (!reflCubeCamera || reflCubeCamera.renderTarget.width !== cubeSize) {
    if (reflCubeCamera) reflCubeCamera.renderTarget.dispose();
    reflCubeCamera = new THREE.CubeCamera(0.5, 1600, new THREE.WebGLCubeRenderTarget(cubeSize, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    }));
    scene.add(reflCubeCamera);
    if (!reflPMREM) reflPMREM = new THREE.PMREMGenerator(renderer);
  }

  reflMats.forEach(m => { m.envMapIntensity = intensity; m.needsUpdate = true; });
  // Metalness must be non-zero for envMap to show in MeshStandardMaterial
  if (mode === "ultra") {
    materials.gun.metalness    = 0.55;  materials.gun.roughness    = 0.30;
    materials.gunAcc.metalness = 0.50;  materials.gunAcc.roughness = 0.28;
    materials.win.metalness    = 0.40;  materials.win.roughness    = 0.22;
    materials.helmet.metalness = 0.38;  materials.helmet.roughness = 0.28;
  } else if (mode === "high") {
    materials.gun.metalness = 0.38; materials.gunAcc.metalness = 0.32;
    materials.win.metalness = 0.22; materials.helmet.metalness = 0.20;
  } else {
    materials.gun.metalness = 0.22; materials.gunAcc.metalness = 0.18;
    materials.win.metalness = 0.12; materials.helmet.metalness = 0.12;
  }
  [materials.gun, materials.gunAcc, materials.win, materials.helmet].forEach(m => m.needsUpdate = true);
}

function applyTextureQuality() {
  // Clear only color textures; skip roughness/AO/metalness maps (r_*, ao_*, me_*)
  for (const k of Object.keys(_texCache)) {
    if (k.startsWith('r_') || k.startsWith('ao_') || k.startsWith('me_')) continue;
    _texCache[k].dispose(); delete _texCache[k];
  }
  // Rebuild all textures at new quality
  T.grass    = texGrass("grass",   102, 30, 27);
  T.grassDk  = texGrass("grassDk", 105, 32, 21);
  T.dirt     = texDirt();
  T.asphalt  = texAsphalt();
  T.wall     = texConcrete("wall",  134, 144, 138);
  T.wall2    = texBrick();
  T.wall3    = texConcrete("wall3", 122, 140, 122);
  T.roof     = texRoof("roof",  true);
  T.roof2    = texRoof("roof2", false);
  T.wood     = texWood();
  T.leaf     = texLeaf("leaf",  118, 52, 26);
  T.leaf2    = texLeaf("leaf2", 112, 56, 34);
  T.rock     = texRock();
  T.metal    = texMetal("metal",    29, true);
  T.metalAcc = texMetal("metalAcc", 58, false);
  // Re-apply to materials
  applyTex(materials.grass,   T.grass,   TN.grass,    TR.grass,   60);
  applyTex(materials.grassDk, T.grassDk, TN.grass,    TR.grass,   60);
  applyTex(materials.dirt,    T.dirt,    TN.rock,     null,       40);
  applyTex(materials.asphalt, T.asphalt, TN.concrete, null,       18);
  applyTex(materials.wall,    T.wall,    TN.concrete, TR.concrete, 4);
  applyTex(materials.wall2,   T.wall2,   TN.brick,    null,        3);
  applyTex(materials.wall3,   T.wall3,   TN.concrete, TR.concrete, 4);
  applyTex(materials.roof,    T.roof,    TN.roof,     null,        5);
  applyTex(materials.roof2,   T.roof2,   TN.roof,     null,        5);
  applyTex(materials.wood,    T.wood,    TN.wood,     null,        3);
  applyTex(materials.leaf,    T.leaf,    TN.leaf,     null,        2);
  applyTex(materials.leaf2,   T.leaf2,   TN.leaf,     null,        2);
  applyTex(materials.rock,    T.rock,    TN.rock,     null,        3);
  applyTex(materials.gun,     T.metal,   TN.metal,    TR.metal,   2);
  applyTex(materials.gunAcc,  T.metalAcc,TN.metal,    TR.metal,   2);
  // Re-apply PBR maps after texture rebuild
  if (graphicsSettings.pbr === "on") applyPBR();
  // User-provided asset textures always win over regenerated procedural ones
  applyAssetOverrides();
}

function applyPBR() {
  const on = graphicsSettings.pbr === "on";

  if (on) addUV2ToScene();

  // Normal intensity: stronger in PBR mode
  const ns = on ? 2.0 : 0.8;
  const aoIntensity = on ? 1.1 : 0;

  // All textured standard materials
  const allMats = [
    materials.grass, materials.grassDk, materials.dirt, materials.asphalt,
    materials.wall, materials.wall2, materials.wall3, materials.roof, materials.roof2,
    materials.wood, materials.leaf, materials.leaf2, materials.rock,
    materials.gun, materials.gunAcc,
  ];
  allMats.forEach(m => { if (m.normalScale) m.normalScale.set(ns, ns); });

  // AO map assignment
  const aoMap = {
    grass:    [materials.grass, materials.grassDk],
    concrete: [materials.wall, materials.wall3, materials.asphalt],
    brick:    [materials.wall2],
    rock:     [materials.rock, materials.dirt],
    wood:     [materials.wood],
    roof:     [materials.roof, materials.roof2],
    leaf:     [materials.leaf, materials.leaf2],
    metal:    [materials.gun, materials.gunAcc],
  };
  Object.entries(aoMap).forEach(([key, mats]) => {
    const ao = on ? TAO[key] : null;
    if (ao) ao.needsUpdate = true;
    mats.forEach(m => { m.aoMap = ao; m.aoMapIntensity = aoIntensity; m.needsUpdate = true; });
  });

  // Metalness maps (gun only, no UV2 needed)
  materials.gun.metalnessMap    = on ? TME.metal    : null;
  materials.gunAcc.metalnessMap = on ? TME.metalAcc : null;
  if (on) { TME.metal.needsUpdate = true; TME.metalAcc.needsUpdate = true; }

  // Material value presets
  if (on) {
    materials.gun.metalness     = 0.55; materials.gun.roughness     = 0.28;
    materials.gunAcc.metalness  = 0.45; materials.gunAcc.roughness  = 0.32;
    materials.win.metalness     = 0.35; materials.win.roughness     = 0.18;
    materials.armor.metalness   = 0.22; materials.armor.roughness   = 0.68;
    materials.helmet.metalness  = 0.28; materials.helmet.roughness  = 0.62;
    materials.visor.metalness   = 0.18; materials.visor.roughness   = 0.30;
    materials.rock.roughness    = 0.98; materials.dirt.roughness    = 1.00;
    materials.wall.roughness    = 0.88; materials.wood.roughness    = 0.90;
    materials.grass.roughness   = 0.95; materials.grassDk.roughness = 0.98;
  } else {
    materials.gun.metalness     = 0.15; materials.gun.roughness     = 0.80;
    materials.gunAcc.metalness  = 0.12; materials.gunAcc.roughness  = 0.75;
    materials.win.metalness     = 0.08; materials.win.roughness     = 0.55;
    materials.armor.metalness   = 0.08; materials.armor.roughness   = 0.82;
    materials.helmet.metalness  = 0.10; materials.helmet.roughness  = 0.78;
    materials.visor.metalness   = 0.10; materials.visor.roughness   = 0.40;
    materials.rock.roughness    = 0.98; materials.dirt.roughness    = 1.00;
    materials.wall.roughness    = 0.82; materials.wood.roughness    = 0.92;
    materials.grass.roughness   = 0.90; materials.grassDk.roughness = 0.95;
  }
  [materials.gun, materials.gunAcc, materials.win, materials.armor, materials.helmet,
   materials.visor, materials.rock, materials.dirt, materials.wall, materials.wood,
   materials.grass, materials.grassDk].forEach(m => m.needsUpdate = true);
}

// Refresh the reflection cubemap on a timer. The old code did this EVERY FRAME
// on "ultra" (6 extra full scene renders + PMREM per frame) and never disposed
// the previous PMREM target — a massive frame cost plus a VRAM leak that
// degraded FPS the longer a round ran. Now: sparse refreshes, old target freed.
let _reflTimer = 0;
function updateReflectionCamera(dt) {
  if (!reflCubeCamera || graphicsSettings.reflections === "off") return;
  const interval = { low: 4.0, med: 2.0, high: 0.75, ultra: 0.25 }[graphicsSettings.reflections] ?? 2.0;
  _reflTimer -= dt;
  if (_reflTimer > 0) return;
  _reflTimer = interval;
  reflCubeCamera.position.copy(state.player.position);
  const prevVis = gunRig.visible; gunRig.visible = false;
  reflCubeCamera.update(renderer, scene);
  gunRig.visible = prevVis;
  const rt = reflPMREM.fromCubemap(reflCubeCamera.renderTarget.texture);
  const reflMats = [materials.win, materials.gun, materials.gunAcc, materials.armor, materials.helmet, materials.visor];
  reflMats.forEach(m => { m.envMap = rt.texture; m.needsUpdate = true; });
  if (reflRT) reflRT.dispose();
  reflRT = rt;
}

// ── Settings Panel UI ─────────────────────────────────────────────────────────
const settingsPanel = document.getElementById("settings-panel");
const settingsBtn   = document.getElementById("settings-btn");
const settingsClose = document.getElementById("settings-close");
const settingsApply = document.getElementById("settings-apply");
const spHint        = document.getElementById("sp-hint");
const spBackdrop    = document.getElementById("sp-backdrop");

// Pending = what the user has clicked but not yet applied
const pendingSettings = { ...graphicsSettings };

function openSettings() {
  // Sync pending to current
  Object.assign(pendingSettings, graphicsSettings);
  refreshChips();
  settingsPanel.classList.remove("hidden");
  spHint.textContent = "";
  // Pause game input
  keys.clear(); mouse.down = false;
}
function closeSettings() {
  settingsPanel.classList.add("hidden");
}

settingsBtn.addEventListener("click", openSettings);
settingsClose.addEventListener("click", closeSettings);
spBackdrop.addEventListener("click", closeSettings);

// Mark chip buttons active based on pendingSettings
function refreshChips() {
  document.querySelectorAll(".sp-chips[data-key]").forEach(row => {
    const key = row.dataset.key;
    row.querySelectorAll("button[data-val]").forEach(btn => {
      const val = btn.dataset.val;
      // shadowSize is stored as number, others as string
      const current = String(pendingSettings[key]);
      btn.classList.toggle("sp-active", val === current);
    });
  });
}

// Chip click → update pending
document.querySelectorAll(".sp-chips[data-key] button[data-val]").forEach(btn => {
  btn.addEventListener("click", () => {
    const key  = btn.closest(".sp-chips").dataset.key;
    const val  = btn.dataset.val;
    pendingSettings[key] = (key === "shadowSize" || key === "renderScale") ? Number(val) : val;
    refreshChips();

    // Show hint if texture quality changed (takes a moment to regenerate)
    if (key === "textureQuality") spHint.textContent = "⚠ Texturen werden beim Übernehmen neu generiert";
    else spHint.textContent = "";
  });
});

// Apply button
settingsApply.addEventListener("click", () => {
  const texChanged   = pendingSettings.textureQuality !== graphicsSettings.textureQuality;
  const grassChanged = pendingSettings.grassDensity !== graphicsSettings.grassDensity;
  const scaleChanged = Number(pendingSettings.renderScale) !== Number(graphicsSettings.renderScale);

  Object.assign(graphicsSettings, pendingSettings);

  applyAA();
  applyShadows();
  applyReflections();
  applyPBR();
  if (grassChanged) applyGrass();
  if (scaleChanged) { initTaaTargets(); taaFrame = 0; }
  try { localStorage.setItem("fubg-graphics", JSON.stringify(graphicsSettings)); } catch (e) { /* storage unavailable */ }

  if (texChanged) {
    spHint.textContent = "⏳ Texturen werden generiert…";
    setTimeout(() => {
      applyTextureQuality(); // applyPBR() is called inside after rebuild
      spHint.textContent = "✓ Texturen & PBR aktualisiert";
    }, 32);
  } else {
    spHint.textContent = "✓ Übernommen";
  }

  refreshChips();
});

// Init chips on load
refreshChips();

// ══════════════════════════════ INVENTORY UI ══════════════════════════════════

let inventoryOpen = false;
let invDragFrom = null;  // slot key of item being dragged

const ITEM_ICONS = {
  weapon: "🔫", ammo: "📦", shield: "🛡️", medkit: "💊",
  grenade_frag: "💣", grenade_smoke: "💨", backpack: "🎒",
};
const ITEM_COLORS = {
  weapon: "#7cb0d0", ammo: "#ffb14a", shield: "#59d6c6",
  medkit: "#ff5d5d", grenade: "#79e07f", backpack: "#b08060",
};

function itemIcon(data) {
  if (data.type === "grenade") return data.kind === "frag" ? "💣" : "💨";
  return ITEM_ICONS[data.type] || "?";
}

function itemShortName(data) {
  if (data.type === "weapon")   return WEAPONS[data.weapon]?.name ?? data.weapon;
  if (data.type === "ammo")     return `${WEAPONS[data.weapon]?.name ?? data.weapon} Mun.`;
  if (data.type === "shield")   return `Schild +${data.amount}`;
  if (data.type === "medkit")   return `Medkit +${data.amount}`;
  if (data.type === "grenade")  return (data.kind === "frag" ? "Spreng" : "Rauch") + "granate";
  if (data.type === "backpack") return `Rucksack Lvl ${data.level}`;
  return "?";
}

function itemCount(data) {
  if (data.type === "weapon") {
    const slot = data._slot;
    const inst = slot ? state.player.inventory[slot] : null;
    return inst ? `${inst.ammo}/${inst.reserve}` : "";
  }
  if (data.type === "ammo")    return `×${data.amount}`;
  if (data.type === "grenade") return `×${data.amount}`;
  return "";
}

function makeItemEl(data, fromKey) {
  const el = document.createElement("div");
  el.className = "inv-item";
  el.dataset.type = data.type;
  el.draggable = true;

  const icon = document.createElement("div");
  icon.className = "inv-item-icon";
  icon.textContent = itemIcon(data);

  const name = document.createElement("div");
  name.className = "inv-item-name";
  name.textContent = itemShortName(data);

  const count = document.createElement("div");
  count.className = "inv-item-count";
  const c = itemCount(data);
  if (c) count.textContent = c;

  el.appendChild(icon);
  el.appendChild(name);
  if (c) el.appendChild(count);

  el.addEventListener("dragstart", (e) => {
    invDragFrom = fromKey;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", fromKey);
    el.style.opacity = "0.45";
  });
  el.addEventListener("dragend", () => { el.style.opacity = ""; });

  return el;
}

function makeSlotEl(slotKey, isEmpty) {
  const el = document.createElement("div");
  el.className = "inv-slot" + (isEmpty ? " inv-slot-empty" : "");
  el.dataset.invSlot = slotKey;

  el.addEventListener("dragover", (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    el.classList.add("drag-over");
  });
  el.addEventListener("dragleave", () => el.classList.remove("drag-over"));
  el.addEventListener("drop", (e) => {
    e.preventDefault();
    el.classList.remove("drag-over");
    if (invDragFrom && invDragFrom !== slotKey) {
      performInvDrop(invDragFrom, slotKey);
      invDragFrom = null;
      refreshInventoryUI();
    }
  });
  return el;
}

function getGroundItems() {
  return lootItems.filter(it => it.position.distanceTo(state.player.position) < 20);
}

function openInventory() {
  inventoryOpen = true;
  document.exitPointerLock?.();
  document.getElementById("inv-overlay").classList.remove("hidden");
  refreshInventoryUI();
}

function closeInventory() {
  inventoryOpen = false;
  pointer.dx = 0; pointer.dy = 0; // flush any deltas that built up while unlocked
  document.getElementById("inv-overlay").classList.add("hidden");
  requestPointer();
}

function refreshInventoryUI() {
  const inv = state.player.inventory;

  // ── Ground panel ──
  const groundGrid = document.getElementById("inv-ground-grid");
  groundGrid.innerHTML = "";
  const nearby = getGroundItems();
  document.getElementById("inv-ground-count").textContent = nearby.length ? `(${nearby.length})` : "";
  if (nearby.length === 0) {
    const emp = document.createElement("div");
    emp.className = "inv-empty";
    emp.textContent = "Keine Items in der Nähe";
    groundGrid.appendChild(emp);
  }
  nearby.forEach((item, i) => {
    const slot = makeSlotEl(`ground-${i}`, false);
    slot.appendChild(makeItemEl(item.userData.data, `ground-${i}`));
    groundGrid.appendChild(slot);
  });

  // ── Bag panel ──
  const cap = inventoryCapacity();
  const bagLabel = document.getElementById("inv-bag-label");
  bagLabel.textContent = inv.backpack
    ? `(Lvl ${inv.backpack} · ${inv.items.length}/${cap})`
    : "(kein Rucksack)";

  const bagGrid = document.getElementById("inv-bag-grid");
  bagGrid.innerHTML = "";
  inv.items.forEach((item, i) => {
    const slot = makeSlotEl(`bag-${i}`, false);
    slot.appendChild(makeItemEl(item, `bag-${i}`));
    bagGrid.appendChild(slot);
  });
  for (let i = inv.items.length; i < cap; i++) {
    bagGrid.appendChild(makeSlotEl(`bag-${i}`, true));
  }
  if (cap === 0) {
    const emp = document.createElement("div");
    emp.className = "inv-empty";
    emp.textContent = "Kein Rucksack — finde einen!";
    bagGrid.appendChild(emp);
  }

  // ── Ammo info ──
  const ammoRows = document.getElementById("inv-ammo-rows");
  ammoRows.innerHTML = "";
  let anyAmmo = false;
  for (const [wid, amt] of Object.entries(inv.ammo)) {
    if (amt <= 0) continue;
    anyAmmo = true;
    const row = document.createElement("div");
    row.className = "inv-ammo-row";
    const lbl = document.createElement("span"); lbl.textContent = WEAPONS[wid]?.name ?? wid;
    const val = document.createElement("span"); val.textContent = amt;
    row.appendChild(lbl); row.appendChild(val);
    ammoRows.appendChild(row);
  }
  if (!anyAmmo) {
    const row = document.createElement("div");
    row.className = "inv-ammo-row";
    row.textContent = "—";
    ammoRows.appendChild(row);
  }

  // ── Equipment slots ──
  const equipData = {
    primary:  inv.primary  ? { type: "weapon", weapon: inv.primary.id,  _slot: "primary" }  : null,
    secondary: inv.secondary ? { type: "weapon", weapon: inv.secondary.id, _slot: "secondary" } : null,
    grenade:  inv.grenadeSlot ? { type: "grenade", ...inv.grenadeSlot }  : null,
    armor:    null,
    backpack: inv.backpack ? { type: "backpack", level: inv.backpack }  : null,
  };

  for (const [key, data] of Object.entries(equipData)) {
    const slotEl = document.querySelector(`[data-inv-slot="${key}"]`);
    if (!slotEl) continue;
    slotEl.innerHTML = "";
    if (key === "armor") continue; // locked, no drag handlers needed
    // re-apply drag-over events (innerHTML wipe removed them from children but not slot itself)
    slotEl.classList.toggle("inv-slot-empty", !data);
    if (data) slotEl.appendChild(makeItemEl(data, key));
  }
}

function performInvDrop(fromKey, toKey) {
  const inv = state.player.inventory;
  const p = state.player;

  // Resolve source item & removal function
  let srcData = null;
  const nearby = getGroundItems();

  if (fromKey.startsWith("ground-")) {
    const gi = parseInt(fromKey.split("-")[1]);
    if (gi >= nearby.length) return;
    srcData = { ...nearby[gi].userData.data };
  } else if (fromKey.startsWith("bag-")) {
    const bi = parseInt(fromKey.split("-")[1]);
    if (bi >= inv.items.length) return;
    srcData = { ...inv.items[bi] };
  } else if (fromKey === "primary")  { if (!inv.primary)   return; srcData = { type: "weapon", weapon: inv.primary.id,  _slot: "primary" };  }
  else if (fromKey === "secondary")  { if (!inv.secondary)  return; srcData = { type: "weapon", weapon: inv.secondary.id, _slot: "secondary" }; }
  else if (fromKey === "grenade")    { if (!inv.grenadeSlot) return; srcData = { type: "grenade", ...inv.grenadeSlot }; }
  else if (fromKey === "backpack")   { return; } // can't move equipped backpack

  if (!srcData) return;

  // ── Handle destination ──

  // Ground = drop item
  if (toKey.startsWith("ground-") || toKey === "ground") {
    removeFromSource(fromKey, nearby);
    createLoot(srcData, p.position.clone().add(new THREE.Vector3(randomRange(-2,2), 0, randomRange(-2,2))));
    return;
  }

  // Weapon slots
  if (toKey === "primary" || toKey === "secondary") {
    if (srcData.type !== "weapon") return;
    // Snapshot instances BEFORE any mutation to preserve ammo/reserve
    const srcInst = (fromKey === "primary" || fromKey === "secondary") ? inv[fromKey] : null;
    const dstInst = inv[toKey] || null;
    removeFromSource(fromKey, nearby);
    if (dstInst && fromKey !== toKey) {
      if (fromKey === "primary" || fromKey === "secondary") {
        // swap: put old destination weapon into source slot (preserves its ammo)
        inv[fromKey] = dstInst;
        if (inv.activeSlot === fromKey) { state.player.current = inv[fromKey]; setWeaponModel(inv[fromKey].id); }
      } else {
        dropWeapon(dstInst, p.position);
      }
    }
    // Use snapshotted source instance if it came from a weapon slot (preserves ammo)
    if (srcInst) {
      inv[toKey] = srcInst;
    } else {
      inv[toKey] = createWeaponInstance(srcData.weapon);
      inv[toKey].reserve += inv.ammo[srcData.weapon] || 0;
      inv.ammo[srcData.weapon] = 0;
    }
    if (inv.activeSlot === toKey || !inv[inv.activeSlot === "primary" ? "secondary" : "primary"]) {
      inv.activeSlot = toKey;
      state.player.current = inv[toKey];
      setWeaponModel(inv[toKey].id);
    }
    return;
  }

  // Grenade slot
  if (toKey === "grenade") {
    if (srcData.type !== "grenade") return;
    const old = inv.grenadeSlot ? { type: "grenade", ...inv.grenadeSlot } : null;
    removeFromSource(fromKey, nearby);
    if (old) {
      if (!addToInventory(old)) createLoot(old, p.position.clone());
    }
    inv.grenadeSlot = { kind: srcData.kind, amount: srcData.amount };
    return;
  }

  // Backpack slot
  if (toKey === "backpack") {
    if (srcData.type !== "backpack") return;
    if (srcData.level <= inv.backpack) return;
    removeFromSource(fromKey, nearby);
    inv.backpack = srcData.level;
    showMessage(`Rucksack Lvl ${srcData.level} ausgerüstet.`);
    return;
  }

  // Bag slots
  if (toKey.startsWith("bag-")) {
    if (srcData.type === "weapon" || srcData.type === "backpack") return;
    const cap = inventoryCapacity();
    if (cap === 0) { showMessage("Kein Rucksack!"); return; }
    if (inv.items.length >= cap && !fromKey.startsWith("bag-")) {
      showMessage("Rucksack voll!"); return;
    }
    const bi = parseInt(toKey.split("-")[1]);
    // Swap if target bag slot is occupied
    const targetItem = bi < inv.items.length ? inv.items[bi] : null;

    if (targetItem && fromKey.startsWith("bag-")) {
      // Direct bag↔bag swap — no removeFromSource to avoid index shift
      const fromBi = parseInt(fromKey.split("-")[1]);
      inv.items[bi] = srcData;
      inv.items[fromBi] = targetItem;
      return;
    }

    removeFromSource(fromKey, nearby);

    if (targetItem && fromKey === "grenade") {
      // put target item back to grenade slot
      inv.grenadeSlot = { kind: targetItem.kind, amount: targetItem.amount };
      inv.items[bi] = srcData;
    } else {
      // Simple insert — capacity already checked above
      if (bi < inv.items.length) {
        inv.items.splice(bi, 0, srcData);
      } else {
        inv.items.push(srcData);
      }
    }
    return;
  }
}

function removeFromSource(fromKey, nearby) {
  const inv = state.player.inventory;
  if (fromKey.startsWith("ground-")) {
    const gi = parseInt(fromKey.split("-")[1]);
    const item = nearby[gi];
    if (item) { root.remove(item); const ix = lootItems.indexOf(item); if (ix !== -1) lootItems.splice(ix, 1); }
  } else if (fromKey.startsWith("bag-")) {
    const bi = parseInt(fromKey.split("-")[1]);
    inv.items.splice(bi, 1);
  } else if (fromKey === "primary" || fromKey === "secondary") {
    inv[fromKey] = null;
    if (inv.activeSlot === fromKey) { state.player.current = createWeaponInstance("fists"); setWeaponModel("fists"); }
  } else if (fromKey === "grenade") {
    inv.grenadeSlot = null;
  }
}

// Wire up close button and slot drag-over for equip slots
document.getElementById("inv-close").addEventListener("click", closeInventory);
// Re-apply dragover/drop on static equip slots (they persist across refreshes)
document.querySelectorAll(".inv-equip-slot").forEach(slotEl => {
  const key = slotEl.dataset.invSlot;
  if (key === "armor") return;
  slotEl.addEventListener("dragover", (e) => { e.preventDefault(); slotEl.classList.add("drag-over"); });
  slotEl.addEventListener("dragleave", () => slotEl.classList.remove("drag-over"));
  slotEl.addEventListener("drop", (e) => {
    e.preventDefault(); slotEl.classList.remove("drag-over");
    if (invDragFrom && invDragFrom !== key) { performInvDrop(invDragFrom, key); invDragFrom = null; refreshInventoryUI(); }
  });
});

// ── Boot ──────────────────────────────────────────────────────────────────────
// Async loading sequence with a real loading screen: world generation, shader
// compilation (renderer.compile + warm-up frames) all happen behind the overlay,
// so the first real gameplay frames don't hitch.
const loadingScreen = document.querySelector("#loading-screen");
const loadStatus = document.querySelector("#load-status");
const loadFill = document.querySelector("#load-fill");

function loadStep(pct, text) {
  loadFill.style.width = `${pct}%`;
  loadStatus.textContent = text;
}
// rAF with a timeout fallback — rAF doesn't fire in hidden/minimized windows,
// which would otherwise freeze the loading sequence forever
const nextFrame = () => new Promise(r => {
  const t = setTimeout(r, 120);
  requestAnimationFrame(() => { clearTimeout(t); r(); });
});
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function boot() {
  loadStep(8, "Texturen werden generiert…");
  await nextFrame(); await nextFrame(); // let the overlay paint first
  await sleep(220);

  loadStep(22, "Welt wird generiert…");
  await nextFrame();
  resetWorld();
  // Apply restored graphics settings (texture quality & grass are already picked up
  // during module init / world build; these cover shadows, AA, reflections, PBR)
  applyAA(); applyShadows(); applyReflections(); applyPBR();
  setWeaponModel("fists");
  updateCamera(0.016);

  loadStep(48, "Shader werden kompiliert…");
  await nextFrame(); await sleep(280);
  // Spawn one of each runtime effect so every shader program exists up front
  const warmPos = new THREE.Vector3(state.player.position.x, -40, state.player.position.z);
  spawnTracer(warmPos.clone(), new THREE.Vector3(0, 1, 0), 0xffb14a, 6);
  spawnBurst(warmPos.clone(), new THREE.Vector3(0, 1, 0), 0xffb14a);
  spawnHit(warmPos.clone(), 0xffe0a3);
  spawnShellCasing({ position: warmPos.clone(), yaw: 0, current: { id: "ar" } });
  renderer.compile(scene, camera);
  await nextFrame();

  loadStep(72, "Shader werden aufgewärmt…");
  // Render a few real frames: compiles shadow-pass variants, fills TAA history
  for (let i = 0; i < 6; i++) { update(0.016); await nextFrame(); }
  await sleep(260);
  // Clear warm-up effect leftovers (update() skips particle expiry while in menu)
  for (const b of bullets) { scene.remove(b.mesh); b.mesh.material.dispose(); }
  for (const pt of particles) { scene.remove(pt.mesh); pt.mesh.material.dispose(); }
  bullets.length = 0; particles.length = 0;

  loadStep(100, "Fertig!");
  updateHud();
  drawMinimap();
  await nextFrame();
  loadingScreen.classList.remove("active");
  startScreen.classList.add("active");
}

animate();
boot();
