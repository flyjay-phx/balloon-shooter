(function() {
  'use strict';

  // ---------------- Config ----------------
  const GAME_DURATION = 30; // seconds
  const MAX_BULLETS = 10;
  const RELOAD_TIME = 1000; // ms
  const BALLOON_TYPES = {
    red:   { color: '#e74c3c', highlight: '#f5938a', score: 10,  baseSpeed: 70,  radius: 34, weight: 55 },
    blue:  { color: '#3498db', highlight: '#8ec7ec', score: 20,  baseSpeed: 95,  radius: 32, weight: 28 },
    gold:  { color: '#f1c40f', highlight: '#f8dd7a', score: 50,  baseSpeed: 140, radius: 22, weight: 8  },
    bomb:  { color: '#2c2c2c', highlight: '#5a5a5a', score: -30, baseSpeed: 85,  radius: 32, weight: 9  }
  };

  // ---------------- State ----------------
  let canvas, ctx, app;
  let balloons = [];
  let particles = [];
  let score = 0;
  let timeLeft = GAME_DURATION;
  let bullets = MAX_BULLETS;
  let isReloading = false;
  let reloadStartTime = 0;
  let gameRunning = false;
  let shotsTotal = 0;
  let shotsHit = 0;
  let balloonsPopped = 0;
  let lastSpawnTime = 0;
  let spawnInterval = 1100;
  let gameStartTime = 0;
  let timerInterval = null;
  let animFrameId = null;
  let balloonIdCounter = 0;
  let bestScore = 0;

  try {
    const saved = localStorage.getItem('balloon-shooter-best');
    if (saved) bestScore = parseInt(saved, 10) || 0;
  } catch (e) { /* ignore */ }

  // ---------------- DOM refs ----------------
  function initDOM() {
    app = document.getElementById('app');
    canvas = document.getElementById('game-canvas');
    ctx = canvas.getContext('2d');
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
  }

  function resizeCanvas() {
    const rect = app.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
  }

  // ---------------- Balloon factory ----------------
  function weightedPick() {
    const entries = Object.entries(BALLOON_TYPES);
    const totalWeight = entries.reduce((s, [,v]) => s + v.weight, 0);
    let r = Math.random() * totalWeight;
    for (const [key, val] of entries) {
      if (r < val.weight) return key;
      r -= val.weight;
    }
    return entries[0][0];
  }

  function spawnBalloon() {
    const w = canvas.width;
    const h = canvas.height;
    const type = weightedPick();
    const def = BALLOON_TYPES[type];

    // speed increases as time passes (difficulty ramp)
    const elapsed = (Date.now() - gameStartTime) / 1000;
    const progress = Math.min(elapsed / GAME_DURATION, 1);
    const speedMult = 1 + progress * 0.9;

    const radius = def.radius * (0.9 + Math.random() * 0.25);
    const x = radius + Math.random() * (w - radius * 2);

    balloons.push({
      id: balloonIdCounter++,
      type: type,
      x: x,
      y: h + radius + 10,
      radius: radius,
      speed: def.baseSpeed * speedMult * (0.85 + Math.random() * 0.3),
      wobbleOffset: Math.random() * Math.PI * 2,
      wobbleSpeed: 1.2 + Math.random() * 1.2,
      wobbleAmp: 12 + Math.random() * 18,
      baseX: x,
      popped: false,
      color: def.color,
      highlight: def.highlight,
      scoreValue: def.score,
      spawnTime: Date.now()
    });
  }

  function currentSpawnInterval() {
    const elapsed = (Date.now() - gameStartTime) / 1000;
    const progress = Math.min(elapsed / GAME_DURATION, 1);
    // from ~1100ms down to ~380ms
    return 1100 - progress * 720;
  }

  // ---------------- Drawing ----------------
  function drawBalloon(b) {
    const t = (Date.now() - b.spawnTime) / 1000;
    const wobbleX = Math.sin(t * b.wobbleSpeed + b.wobbleOffset) * b.wobbleAmp;
    const drawX = b.baseX + wobbleX;
    const drawY = b.y;

    ctx.save();
    ctx.translate(drawX, drawY);

    // string
    ctx.strokeStyle = 'rgba(80,60,40,0.4)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, b.radius * 1.15);
    ctx.lineTo(0, b.radius * 1.15 + 18);
    ctx.stroke();

    // balloon body (slightly teardrop via two arcs)
    const grad = ctx.createRadialGradient(-b.radius * 0.3, -b.radius * 0.4, b.radius * 0.1, 0, 0, b.radius * 1.2);
    grad.addColorStop(0, b.highlight);
    grad.addColorStop(1, b.color);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(0, 0, b.radius * 0.95, b.radius * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();

    // knot
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.moveTo(-5, b.radius * 1.1);
    ctx.lineTo(5, b.radius * 1.1);
    ctx.lineTo(0, b.radius * 1.15 + 6);
    ctx.closePath();
    ctx.fill();

    // bomb detail
    if (b.type === 'bomb') {
      ctx.fillStyle = '#ffd54a';
      ctx.font = 'bold ' + Math.round(b.radius * 0.9) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('💣', 0, 2);
    }
    if (b.type === 'gold') {
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * 0.6, -0.3, 1.2);
      ctx.stroke();
    }

    ctx.restore();
  }

  function drawPopParticles() {
    const now = Date.now();
    particles = particles.filter(p => now - p.born < p.life);
    for (const p of particles) {
      const age = (now - p.born) / p.life;
      const ease = 1 - age;
      ctx.save();
      ctx.globalAlpha = ease;
      ctx.fillStyle = p.color;
      const x = p.x + p.vx * age * p.life / 16;
      const y = p.y + p.vy * age * p.life / 16 + 0.5 * p.gravity * Math.pow(age * p.life / 16, 2);
      ctx.beginPath();
      ctx.arc(x, y, p.r * ease, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function spawnPopEffect(x, y, color) {
    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI * 2 * i) / 10 + Math.random() * 0.5;
      const speed = 2 + Math.random() * 3;
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        gravity: 0.15,
        r: 3 + Math.random() * 3,
        color: color,
        born: Date.now(),
        life: 450 + Math.random() * 200
      });
    }
  }

  function render() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const b of balloons) {
      if (!b.popped) drawBalloon(b);
    }
    drawPopParticles();
  }

  // ---------------- Game loop ----------------
  function gameLoop() {
    if (!gameRunning) return;

    const now = Date.now();

    // spawn
    if (now - lastSpawnTime > currentSpawnInterval()) {
      spawnBalloon();
      lastSpawnTime = now;
    }

    // update positions
    const dt = 1 / 60;
    for (const b of balloons) {
      if (b.popped) continue;
      b.y -= b.speed * dt;
    }

    // remove balloons that floated off top (no penalty)
    balloons = balloons.filter(b => {
      if (b.popped) return false;
      if (b.y + b.radius < -20) return false;
      return true;
    });

    render();
    animFrameId = requestAnimationFrame(gameLoop);
  }

  // ---------------- Reload handling ----------------
  function updateReloadButton() {
    const btn = document.getElementById('reload-btn');
    if (bullets === 0 && !isReloading) {
      btn.hidden = false;
      btn.disabled = false;
      btn.textContent = '🔄 장전 (Space)';
    } else if (isReloading) {
      btn.hidden = false;
      btn.disabled = true;
      btn.textContent = '⏳ 장전 중...';
    } else {
      btn.hidden = true;
    }
  }

  function startReload() {
    if (isReloading || bullets > 0 || !gameRunning) return;
    isReloading = true;
    reloadStartTime = Date.now();
    updateReloadButton();
    setTimeout(() => {
      if (!gameRunning) return;
      bullets = MAX_BULLETS;
      isReloading = false;
      updateBulletsHUD();
      updateReloadButton();
    }, RELOAD_TIME);
  }

  // ---------------- HUD updates ----------------
  function updateScoreHUD() {
    document.getElementById('score-val').textContent = score;
  }

  function updateTimeHUD() {
    const timeEl = document.getElementById('hud-time');
    const timeVal = document.getElementById('time-val');
    timeVal.textContent = Math.ceil(timeLeft);
    if (timeLeft <= 10) {
      timeEl.classList.add('low');
    } else {
      timeEl.classList.remove('low');
    }
  }

  function updateBulletsHUD() {
    const container = document.getElementById('bullets-val');
    container.innerHTML = '';
    for (let i = 0; i < MAX_BULLETS; i++) {
      const dot = document.createElement('div');
      dot.className = 'bullet-dot' + (i < bullets ? '' : ' spent');
      container.appendChild(dot);
    }
  }

  // ---------------- Float text / click feedback ----------------
  function showFloatText(x, y, text, cls) {
    const el = document.createElement('div');
    el.className = 'float-text ' + cls;
    el.textContent = text;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    app.appendChild(el);
    setTimeout(() => el.remove(), 700);
  }

  function showClickFlash(x, y) {
    const el = document.createElement('div');
    el.className = 'click-flash';
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    app.appendChild(el);
    setTimeout(() => el.remove(), 300);
  }

  function showDudText(x, y, text) {
    const el = document.createElement('div');
    el.className = 'click-dud';
    el.textContent = text;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    app.appendChild(el);
    setTimeout(() => el.remove(), 500);
  }

  // ---------------- Hit testing ----------------
  function findBalloonAt(x, y) {
    // iterate from topmost (last drawn = last in array) to find frontmost hit
    for (let i = balloons.length - 1; i >= 0; i--) {
      const b = balloons[i];
      if (b.popped) continue;
      const t = (Date.now() - b.spawnTime) / 1000;
      const wobbleX = Math.sin(t * b.wobbleSpeed + b.wobbleOffset) * b.wobbleAmp;
      const drawX = b.baseX + wobbleX;
      const dx = x - drawX;
      const dy = y - b.y;
      const rx = b.radius * 0.95;
      const ry = b.radius * 1.15;
      if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1) {
        return b;
      }
    }
    return null;
  }

  function handleShoot(clientX, clientY) {
    if (!gameRunning) return;

    const rect = app.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;

    if (isReloading) {
      // no shot fires during reload
      return;
    }

    if (bullets === 0) {
      showDudText(x, y, '철컥');
      return;
    }

    // consume a bullet
    bullets--;
    shotsTotal++;
    updateBulletsHUD();
    showClickFlash(x, y);

    const hit = findBalloonAt(x, y);
    if (hit) {
      hit.popped = true;
      shotsHit++;
      balloonsPopped++;
      score += hit.scoreValue;
      if (score < 0) score = 0;
      updateScoreHUD();
      spawnPopEffect(x, y, hit.color);
      const cls = hit.scoreValue >= 0 ? 'score' : 'penalty';
      const sign = hit.scoreValue >= 0 ? '+' : '';
      showFloatText(x, y, sign + hit.scoreValue, cls);
    }

    if (bullets === 0) {
      updateReloadButton();
    }
  }

  // ---------------- Crosshair follow ----------------
  function initCrosshair() {
    const crosshair = document.getElementById('crosshair');
    crosshair.style.display = 'block';
    app.addEventListener('mousemove', (e) => {
      const rect = app.getBoundingClientRect();
      crosshair.style.left = (e.clientX - rect.left) + 'px';
      crosshair.style.top = (e.clientY - rect.top) + 'px';
    });
    app.addEventListener('mouseleave', () => {
      crosshair.style.display = 'none';
    });
    app.addEventListener('mouseenter', () => {
      crosshair.style.display = 'block';
    });
  }

  // ---------------- Game lifecycle ----------------
  function resetState() {
    balloons = [];
    particles = [];
    score = 0;
    timeLeft = GAME_DURATION;
    bullets = MAX_BULLETS;
    isReloading = false;
    shotsTotal = 0;
    shotsHit = 0;
    balloonsPopped = 0;
    lastSpawnTime = 0;
    spawnInterval = 1100;
    balloonIdCounter = 0;

    updateScoreHUD();
    updateTimeHUD();
    updateBulletsHUD();
    updateReloadButton();
  }

  function startGame() {
    resetState();
    document.getElementById('start-screen').hidden = true;
    document.getElementById('end-screen').hidden = true;
    gameRunning = true;
    gameStartTime = Date.now();
    lastSpawnTime = Date.now() - 1000; // spawn first balloon quickly

    if (timerInterval) clearInterval(timerInterval);
    const tickStart = Date.now();
    timerInterval = setInterval(() => {
      const elapsed = (Date.now() - tickStart) / 1000;
      timeLeft = Math.max(0, GAME_DURATION - elapsed);
      updateTimeHUD();
      if (timeLeft <= 0) {
        endGame();
      }
    }, 100);

    if (animFrameId) cancelAnimationFrame(animFrameId);
    gameLoop();
  }

  function getPrize(finalScore) {
    if (finalScore >= 500) return { icon: '🐻', name: '대형 곰인형', key: 'bear' };
    if (finalScore >= 300) return { icon: '🧸', name: '인형', key: 'doll' };
    if (finalScore >= 100) return { icon: '🔑', name: '열쇠고리', key: 'keychain' };
    return { icon: '🍬', name: '사탕', key: 'candy' };
  }

  function endGame() {
    gameRunning = false;
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (animFrameId) { cancelAnimationFrame(animFrameId); animFrameId = null; }

    if (score > bestScore) {
      bestScore = score;
      try { localStorage.setItem('balloon-shooter-best', String(bestScore)); } catch (e) { /* ignore */ }
    }

    const accuracy = shotsTotal > 0 ? Math.round((shotsHit / shotsTotal) * 100) : 0;
    const prize = getPrize(score);

    document.getElementById('final-score').textContent = score;
    document.getElementById('final-popped').textContent = balloonsPopped;
    document.getElementById('final-shots').textContent = shotsTotal;
    document.getElementById('final-accuracy').textContent = accuracy + '%';
    document.getElementById('prize-icon').textContent = prize.icon;
    document.getElementById('prize-name').textContent = prize.name;
    document.getElementById('best-score-val').textContent = bestScore;

    document.getElementById('end-screen').hidden = false;
  }

  // ---------------- Input wiring ----------------
  function initInput() {
    app.addEventListener('click', (e) => {
      if (!gameRunning) return;
      handleShoot(e.clientX, e.clientY);
    });

    document.getElementById('reload-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      startReload();
    });

    document.addEventListener('keydown', (e) => {
      if (e.code === 'Space') {
        e.preventDefault();
        if (gameRunning) startReload();
      }
    });

    document.getElementById('start-btn').addEventListener('click', startGame);
    document.getElementById('retry-btn').addEventListener('click', startGame);
  }

  // ---------------- Init ----------------
  function init() {
    initDOM();
    initCrosshair();
    initInput();
    resetState();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
