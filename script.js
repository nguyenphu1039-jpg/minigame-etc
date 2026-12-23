(() => {
  'use strict';

  /* ========================================================================
     0. Configurable Constants
     ======================================================================== */
  const PREVIEW_DURATION = 4;        // Thời gian xem trước thẻ đầu ván (giây)
  const PREVIEW_STAGGER_MS = 25;     // Độ trễ gợn sóng giữa từng thẻ khi úp xuống (ms)

  /* ========================================================================
     1. Brand Logo Catalog — Fixed 10 Pairs (20 Cards)
     ======================================================================== */
  const BRANDS = [
    { id: 'ueh',         name: 'UEH University', logo: 'assets/logos/ueh.png' },
    { id: 'tiktok-shop', name: 'TikTok Shop',    logo: 'assets/logos/tiktok-shop.png' },
    { id: 'shopee',      name: 'Shopee',         logo: 'assets/logos/shopee.png' },
    { id: 'lazada',      name: 'Lazada',         logo: 'assets/logos/lazada.png' },
    { id: 'tiki',        name: 'Tiki',           logo: 'assets/logos/tiki.png' },
    { id: 'haravan',     name: 'Haravan',        logo: 'assets/logos/haravan.png' },
    { id: 'vng',         name: 'VNG',            logo: 'assets/logos/vng.png' },
    { id: 'funtap',      name: 'Funtap',         logo: 'assets/logos/funtap.png' },
    { id: 'fpt',         name: 'FPT',            logo: 'assets/logos/fpt.png' },
    { id: 'momo',        name: 'MoMo',           logo: 'assets/logos/momo.png' }
  ];

  const TOTAL_PAIRS = BRANDS.length; // 10 pairs = 20 cards
  const MISMATCH_DELAY_MS = 750;
  const FLIP_DURATION_MS = 580;
  const BASE_MATCH_SCORE = 100;
  const COMBO_BONUS_STEP = 50;

  const STORAGE_KEYS = {
    BEST_TIME: 'memory_flip_best_time_v1',
    BEST_MOVES: 'memory_flip_best_moves_v1',
    MUTED: 'memory_flip_sound_muted_v1'
  };

  /* ========================================================================
     2. Web Audio API Synthesizer
     ======================================================================== */
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = this.loadMutedPreference();
    }

    loadMutedPreference() {
      try {
        return localStorage.getItem(STORAGE_KEYS.MUTED) === 'true';
      } catch {
        return false;
      }
    }

    saveMutedPreference() {
      try {
        localStorage.setItem(STORAGE_KEYS.MUTED, String(this.muted));
      } catch {
        // Ignore storage restrictions
      }
    }

    ensureContext() {
      if (this.muted) return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      this.saveMutedPreference();
      if (!this.muted) {
        this.playClick();
      }
      return this.muted;
    }

    playTone({ freq, endFreq, duration, type = 'sine', gain = 0.12, delay = 0 }) {
      const ctx = this.ensureContext();
      if (!ctx) return;

      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
      }

      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.linearRampToValueAtTime(gain, start + 0.012);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(amp);
      amp.connect(ctx.destination);

      osc.start(start);
      osc.stop(start + duration + 0.02);
    }

    playClick() {
      this.playTone({ freq: 620, endFreq: 760, duration: 0.06, type: 'triangle', gain: 0.08 });
    }

    playFlip() {
      this.playTone({ freq: 340, endFreq: 680, duration: 0.085, type: 'triangle', gain: 0.10 });
      this.playTone({ freq: 920, endFreq: 520, duration: 0.045, type: 'sine', gain: 0.04, delay: 0.015 });
    }

    playWaveFlip() {
      // Soft deck-cascade sweep when preview ends (only if audio context is already unlocked)
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      [0, 0.08, 0.16, 0.24].forEach((d, idx) => {
        this.playTone({
          freq: 460 - idx * 45,
          endFreq: 280 - idx * 25,
          duration: 0.075,
          type: 'triangle',
          gain: 0.055,
          delay: d
        });
      });
    }

    playMatch(combo = 1) {
      const boost = Math.min(combo - 1, 5) * 42;
      this.playTone({ freq: 523.25 + boost, duration: 0.14, type: 'triangle', gain: 0.12, delay: 0 });
      this.playTone({ freq: 659.25 + boost, duration: 0.16, type: 'triangle', gain: 0.12, delay: 0.08 });
      this.playTone({ freq: 783.99 + boost, duration: 0.24, type: 'sine', gain: 0.14, delay: 0.16 });
      if (combo >= 2) {
        this.playTone({ freq: 1046.5 + boost, duration: 0.26, type: 'sine', gain: 0.10, delay: 0.23 });
      }
    }

    playMismatch() {
      this.playTone({ freq: 270, endFreq: 215, duration: 0.12, type: 'sawtooth', gain: 0.065, delay: 0 });
      this.playTone({ freq: 210, endFreq: 165, duration: 0.17, type: 'triangle', gain: 0.095, delay: 0.11 });
    }

    playVictory() {
      const notes = [
        { freq: 523.25, delay: 0.00, dur: 0.18, gain: 0.12 },
        { freq: 659.25, delay: 0.10, dur: 0.18, gain: 0.12 },
        { freq: 783.99, delay: 0.20, dur: 0.18, gain: 0.13 },
        { freq: 1046.5, delay: 0.32, dur: 0.46, gain: 0.15 },
        { freq: 783.99, delay: 0.32, dur: 0.44, gain: 0.08 },
        { freq: 659.25, delay: 0.32, dur: 0.44, gain: 0.07 }
      ];
      notes.forEach((n) => {
        this.playTone({ freq: n.freq, duration: n.dur, type: 'triangle', gain: n.gain, delay: n.delay });
      });
    }
  }

  /* ========================================================================
     3. Confetti Particle System
     ======================================================================== */
  class ConfettiController {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.particles = [];
      this.rafId = null;
      this.colors = ['#2FA1AC', '#F37021', '#FBBF24', '#22C55E', '#38BDF8', '#EC4899'];
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.floor(window.innerWidth * dpr);
      this.canvas.height = Math.floor(window.innerHeight * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    launch() {
      this.stop();
      this.resize();
      const w = window.innerWidth;
      const h = window.innerHeight;
      const count = w < 640 ? 95 : 150;

      this.particles = Array.from({ length: count }, (_, i) => {
        const fromLeft = i % 2 === 0;
        const originX = fromLeft ? w * (0.15 + Math.random() * 0.25) : w * (0.6 + Math.random() * 0.25);
        return {
          x: originX,
          y: -15 - Math.random() * (h * 0.35),
          vx: (Math.random() - 0.5) * 6.5,
          vy: 2.8 + Math.random() * 4.8,
          size: 6 + Math.random() * 7,
          aspect: 0.5 + Math.random() * 0.6,
          color: this.colors[i % this.colors.length],
          rotation: Math.random() * Math.PI * 2,
          vRot: (Math.random() - 0.5) * 0.22,
          wobble: Math.random() * Math.PI * 2,
          wobbleSpeed: 0.06 + Math.random() * 0.08,
          alpha: 1
        };
      });

      const startTime = performance.now();
      const tick = (now) => {
        const elapsed = now - startTime;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        this.ctx.clearRect(0, 0, vw, vh);

        let alive = 0;
        for (const p of this.particles) {
          p.wobble += p.wobbleSpeed;
          p.x += p.vx + Math.sin(p.wobble) * 1.1;
          p.y += p.vy;
          p.vy = Math.min(p.vy + 0.06, 9.5);
          p.vx *= 0.992;
          p.rotation += p.vRot;

          if (elapsed > 2600) {
            p.alpha = Math.max(0, p.alpha - 0.015);
          }

          if (p.y < vh + 30 && p.alpha > 0.01) {
            alive++;
            this.ctx.save();
            this.ctx.globalAlpha = p.alpha;
            this.ctx.translate(p.x, p.y);
            this.ctx.rotate(p.rotation);
            this.ctx.fillStyle = p.color;
            this.ctx.fillRect(-p.size / 2, -(p.size * p.aspect) / 2, p.size, p.size * p.aspect);
            this.ctx.restore();
          }
        }

        if (alive > 0 && elapsed < 5200) {
          this.rafId = requestAnimationFrame(tick);
        } else {
          this.stop();
        }
      };

      this.rafId = requestAnimationFrame(tick);
    }

    stop() {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
      this.particles = [];
      this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  /* ========================================================================
     4. Utility Functions
     ======================================================================== */
  function fisherYatesShuffle(items) {
    const arr = items.slice();
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return arr;
  }

  function formatTime(totalSeconds) {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  function computeStars(moves) {
    if (moves <= 15) return 3;
    if (moves <= 21) return 2;
    return 1;
  }

  function readSavedNumber(key, minValue = 0) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null) return null;
      const num = Number(raw);
      return Number.isFinite(num) && num >= minValue ? num : null;
    } catch {
      return null;
    }
  }

  function writeSavedNumber(key, value) {
    try {
      localStorage.setItem(key, String(value));
    } catch {
      // Ignore storage restrictions
    }
  }

  /* ========================================================================
     5. Minimalist Flat #005F69 Geometric Card-Back SVG + Match Checkmark SVG
     ======================================================================== */
  const CARD_BACK_MOTIF_SVG = `
    <svg class="card-back-motif" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <!-- Crisp inner rounded frame -->
      <rect x="8" y="8" width="104" height="104" rx="11" stroke="#6BD4DE" stroke-opacity="0.28" stroke-width="1.4"/>
      <!-- Subtle corner geometric lattice lines -->
      <path d="M8 38L38 8M82 8L112 38M112 82L82 112M38 112L8 82" stroke="#6BD4DE" stroke-opacity="0.16" stroke-width="1.3"/>
      <path d="M8 52L52 8M68 8L112 52M112 68L68 112M52 112L8 68" stroke="#6BD4DE" stroke-opacity="0.12" stroke-width="1.2"/>
      <!-- Outer diamond -->
      <path d="M60 18L102 60L60 102L18 60L60 18Z" fill="#0B717C" fill-opacity="0.34" stroke="#7AE0E9" stroke-opacity="0.34" stroke-width="1.5"/>
      <!-- Middle diamond -->
      <path d="M60 31L89 60L60 89L31 60L60 31Z" fill="#004F58" fill-opacity="0.45" stroke="#7AE0E9" stroke-opacity="0.42" stroke-width="1.5"/>
      <!-- Inner core diamond -->
      <path d="M60 44L76 60L60 76L44 60L60 44Z" fill="#147F8A" fill-opacity="0.58" stroke="#8CE9F1" stroke-opacity="0.50" stroke-width="1.4"/>
      <!-- Subtle center dot -->
      <path d="M60 54L66 60L60 66L54 60L60 54Z" fill="#9CEEF5" fill-opacity="0.48"/>
    </svg>
  `;

  const MATCH_CHECK_SVG = `
    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polyline points="4.5 10.5 8.5 14.5 15.5 6.5"></polyline>
    </svg>
  `;

  /* ========================================================================
     6. Main Game Controller
     ======================================================================== */
  const dom = {
    board: document.getElementById('game-board'),
    pairs: document.getElementById('hud-pairs'),
    pairsFill: document.getElementById('pairs-progress-fill'),
    moves: document.getElementById('hud-moves'),
    timer: document.getElementById('hud-timer'),
    score: document.getElementById('hud-score'),
    combo: document.getElementById('hud-combo'),
    scoreDelta: document.getElementById('score-delta'),
    previewBanner: document.getElementById('preview-banner'),
    previewSeconds: document.getElementById('preview-seconds'),
    bestTime: document.getElementById('best-time'),
    bestMoves: document.getElementById('best-moves'),
    btnSound: document.getElementById('btn-sound'),
    btnRestart: document.getElementById('btn-restart'),
    modal: document.getElementById('victory-modal'),
    modalTitle: document.getElementById('victory-title'),
    modalSubtitle: document.getElementById('victory-subtitle'),
    modalStars: document.getElementById('victory-stars'),
    modalRecordBanner: document.getElementById('victory-record-banner'),
    modalTime: document.getElementById('modal-time'),
    modalMoves: document.getElementById('modal-moves'),
    modalScore: document.getElementById('modal-score'),
    modalCombo: document.getElementById('modal-combo'),
    btnPlayAgain: document.getElementById('btn-play-again'),
    confettiCanvas: document.getElementById('confetti-canvas')
  };

  const sound = new SoundEngine();
  const confetti = new ConfettiController(dom.confettiCanvas);

  const state = {
    gameSessionId: 0,
    firstCard: null,
    secondCard: null,
    isPreviewing: false,
    isBoardLocked: false,
    hasStarted: false,
    matchedPairs: 0,
    moves: 0,
    score: 0,
    combo: 0,
    maxCombo: 1,
    elapsedSeconds: 0,
    timerIntervalId: null,
    previewIntervalId: null,
    pendingTimers: new Set(),
    bestTime: readSavedNumber(STORAGE_KEYS.BEST_TIME, 0),
    bestMoves: readSavedNumber(STORAGE_KEYS.BEST_MOVES, 1)
  };

  function scheduleTimeout(fn, delay) {
    const session = state.gameSessionId;
    const id = window.setTimeout(() => {
      state.pendingTimers.delete(id);
      if (session !== state.gameSessionId) return;
      fn();
    }, delay);
    state.pendingTimers.add(id);
    return id;
  }

  function clearAllTimers() {
    if (state.timerIntervalId !== null) {
      clearInterval(state.timerIntervalId);
      state.timerIntervalId = null;
    }
    if (state.previewIntervalId !== null) {
      clearInterval(state.previewIntervalId);
      state.previewIntervalId = null;
    }
    state.pendingTimers.forEach((id) => clearTimeout(id));
    state.pendingTimers.clear();
  }

  function startTimer() {
    if (state.timerIntervalId !== null) return;
    state.timerIntervalId = window.setInterval(() => {
      state.elapsedSeconds += 1;
      dom.timer.textContent = formatTime(state.elapsedSeconds);
    }, 1000);
  }

  function stopTimer() {
    if (state.timerIntervalId !== null) {
      clearInterval(state.timerIntervalId);
      state.timerIntervalId = null;
    }
  }

  function triggerFlipPhysics(card) {
    card.classList.remove('is-flipping');
    void card.offsetWidth;
    card.classList.add('is-flipping');
    scheduleTimeout(() => {
      card.classList.remove('is-flipping');
    }, FLIP_DURATION_MS);
  }

  function renderSoundButton() {
    dom.btnSound.classList.toggle('is-muted', sound.muted);
    dom.btnSound.setAttribute('aria-pressed', String(sound.muted));
    dom.btnSound.setAttribute('aria-label', sound.muted ? 'Bật âm thanh' : 'Tắt âm thanh');
    dom.btnSound.title = sound.muted ? 'Âm thanh đang tắt (Bấm để bật)' : 'Bật / Tắt âm thanh';
  }

  function renderBestRecords() {
    dom.bestTime.textContent = state.bestTime !== null ? formatTime(state.bestTime) : '--:--';
    dom.bestMoves.textContent = state.bestMoves !== null ? `${state.bestMoves} lượt` : '--';
  }

  function renderHUD() {
    dom.pairs.textContent = `${state.matchedPairs} / ${TOTAL_PAIRS}`;
    dom.pairsFill.style.width = `${(state.matchedPairs / TOTAL_PAIRS) * 100}%`;
    dom.moves.textContent = String(state.moves);
    dom.timer.textContent = formatTime(state.elapsedSeconds);
    dom.score.textContent = state.score.toLocaleString('vi-VN');

    if (state.combo >= 2) {
      dom.combo.textContent = `Combo ×${state.combo}`;
      dom.combo.classList.add('is-visible');
    } else {
      dom.combo.classList.remove('is-visible');
    }
  }

  function triggerScoreDelta(points) {
    dom.scoreDelta.textContent = `+${points}`;
    dom.scoreDelta.classList.remove('is-popping');
    void dom.scoreDelta.offsetWidth;
    dom.scoreDelta.classList.add('is-popping');
  }

  function createCardElement(brand, index, startFaceUp = false) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = startFaceUp ? 'card is-dealing is-flipped' : 'card is-dealing';
    button.dataset.brand = brand.id;
    button.dataset.name = brand.name;
    button.dataset.index = String(index);
    button.style.animationDelay = `${index * 14}ms`;
    button.setAttribute('role', 'gridcell');
    button.setAttribute(
      'aria-label',
      startFaceUp ? `Thẻ ${brand.name}, đang xem trước` : `Thẻ số ${index + 1}, đang úp`
    );
    button.setAttribute('aria-pressed', String(startFaceUp));
    if (startFaceUp) {
      button.setAttribute('aria-disabled', 'true');
    }

    // Realistic dynamic drop-shadow plane beneath card
    const shadow = document.createElement('span');
    shadow.className = 'card-shadow';
    shadow.setAttribute('aria-hidden', 'true');

    const motion = document.createElement('div');
    motion.className = 'card-motion';

    const inner = document.createElement('div');
    inner.className = 'card-inner';

    // Back face (flat minimalist #005F69 geometric pattern)
    const back = document.createElement('div');
    back.className = 'card-face card-back';
    back.innerHTML = CARD_BACK_MOTIF_SVG;

    // Front face (pure #FFFFFF + 14% padding + contain)
    const front = document.createElement('div');
    front.className = 'card-face card-front';

    const img = document.createElement('img');
    img.className = 'card-logo';
    img.src = brand.logo;
    img.alt = brand.name;
    img.draggable = false;
    img.decoding = 'sync';
    img.loading = 'eager';

    const fallback = document.createElement('span');
    fallback.className = 'card-fallback';
    fallback.textContent = brand.name;

    img.addEventListener('error', () => {
      front.classList.add('has-fallback');
    });

    // Emerald checkmark badge shown cleanly at top-right when matched
    const check = document.createElement('span');
    check.className = 'match-check';
    check.setAttribute('aria-hidden', 'true');
    check.innerHTML = MATCH_CHECK_SVG;

    front.appendChild(img);
    front.appendChild(fallback);
    inner.appendChild(back);
    inner.appendChild(front);
    motion.appendChild(inner);
    motion.appendChild(check);
    button.appendChild(shadow);
    button.appendChild(motion);

    button.addEventListener('click', () => handleCardClick(button));
    return button;
  }

  function buildDeck() {
    const pairedDeck = [];
    for (const brand of BRANDS) {
      pairedDeck.push(brand, brand);
    }
    return fisherYatesShuffle(pairedDeck);
  }

  function handleCardClick(card) {
    // Anti-bug guards: strictly block clicks during preview, flip-down wave, or board lock
    if (state.isPreviewing || state.isBoardLocked) return;
    if (card === state.firstCard) return;
    if (card.classList.contains('is-flipped') || card.classList.contains('is-matched')) return;

    // Start stopwatch strictly on the first card flip
    if (!state.hasStarted) {
      state.hasStarted = true;
      startTimer();
    }

    // Flip open with 3D lift + shadow tilt
    card.classList.add('is-flipped');
    triggerFlipPhysics(card);
    card.setAttribute('aria-pressed', 'true');
    card.setAttribute('aria-label', `Thẻ ${card.dataset.name}, đang mở`);
    sound.playFlip();

    if (!state.firstCard) {
      state.firstCard = card;
      return;
    }

    // Second card opened — count 1 move & lock board while evaluating
    state.secondCard = card;
    state.moves += 1;
    state.isBoardLocked = true;
    renderHUD();

    const isMatch = state.firstCard.dataset.brand === state.secondCard.dataset.brand;
    if (isMatch) {
      handleMatch();
    } else {
      handleMismatch();
    }
  }

  function handleMatch() {
    const cardA = state.firstCard;
    const cardB = state.secondCard;

    state.matchedPairs += 1;
    state.combo += 1;
    if (state.combo > state.maxCombo) {
      state.maxCombo = state.combo;
    }

    const earnedPoints = BASE_MATCH_SCORE + (state.combo - 1) * COMBO_BONUS_STEP;
    state.score += earnedPoints;

    state.firstCard = null;
    state.secondCard = null;

    scheduleTimeout(() => {
      cardA.classList.remove('is-flipping');
      cardB.classList.remove('is-flipping');
      cardA.classList.add('is-matched', 'is-match-pop');
      cardB.classList.add('is-matched', 'is-match-pop');
      cardA.setAttribute('aria-label', `Thẻ ${cardA.dataset.name}, đã ghép đúng`);
      cardB.setAttribute('aria-label', `Thẻ ${cardB.dataset.name}, đã ghép đúng`);
      sound.playMatch(state.combo);
      renderHUD();
      triggerScoreDelta(earnedPoints);

      state.isBoardLocked = false;

      if (state.matchedPairs === TOTAL_PAIRS) {
        handleVictory();
      }
    }, 240);
  }

  function handleMismatch() {
    const cardA = state.firstCard;
    const cardB = state.secondCard;
    state.combo = 0;

    // Trigger quick horizontal shake + red edge glow right after 2nd card lands
    scheduleTimeout(() => {
      cardA.classList.remove('is-flipping');
      cardB.classList.remove('is-flipping');
      cardA.classList.add('is-mismatch');
      cardB.classList.add('is-mismatch');
      sound.playMismatch();
      renderHUD();
    }, 260);

    // Smooth flip back after 750ms while board remains locked throughout
    scheduleTimeout(() => {
      cardA.classList.remove('is-flipped', 'is-mismatch');
      cardB.classList.remove('is-flipped', 'is-mismatch');
      triggerFlipPhysics(cardA);
      triggerFlipPhysics(cardB);
      cardA.setAttribute('aria-pressed', 'false');
      cardB.setAttribute('aria-pressed', 'false');
      cardA.setAttribute('aria-label', `Thẻ số ${Number(cardA.dataset.index) + 1}, đang úp`);
      cardB.setAttribute('aria-label', `Thẻ số ${Number(cardB.dataset.index) + 1}, đang úp`);

      state.firstCard = null;
      state.secondCard = null;
      state.isBoardLocked = false;
    }, MISMATCH_DELAY_MS);
  }

  function handleVictory() {
    stopTimer();
    state.isBoardLocked = true;

    const isNewBestTime = state.bestTime === null || state.elapsedSeconds < state.bestTime;
    const isNewBestMoves = state.bestMoves === null || state.moves < state.bestMoves;

    if (isNewBestTime) {
      state.bestTime = state.elapsedSeconds;
      writeSavedNumber(STORAGE_KEYS.BEST_TIME, state.bestTime);
    }
    if (isNewBestMoves) {
      state.bestMoves = state.moves;
      writeSavedNumber(STORAGE_KEYS.BEST_MOVES, state.bestMoves);
    }
    renderBestRecords();

    const stars = computeStars(state.moves);
    const starEls = dom.modalStars.querySelectorAll('.star');
    starEls.forEach((el, idx) => {
      el.classList.toggle('is-earned', idx < stars);
    });
    dom.modalStars.setAttribute('aria-label', `Đạt ${stars} trên 3 sao`);

    const subtitles = {
      3: 'Trí nhớ siêu đỉnh! Bạn hoàn thành với số lượt cực kỳ ấn tượng.',
      2: 'Rất tuyệt vời! Chỉ cần thêm chút tập trung để đạt 3 sao.',
      1: 'Chúc mừng bạn đã hoàn thành đủ 10 cặp logo thương hiệu!'
    };
    dom.modalSubtitle.textContent = subtitles[stars];

    dom.modalTime.textContent = formatTime(state.elapsedSeconds);
    dom.modalMoves.textContent = String(state.moves);
    dom.modalScore.textContent = state.score.toLocaleString('vi-VN');
    dom.modalCombo.textContent = `×${state.maxCombo}`;

    if (isNewBestTime && isNewBestMoves) {
      dom.modalRecordBanner.textContent = '🎉 Phá cả 2 kỷ lục Thời gian & Lượt lật!';
      dom.modalRecordBanner.hidden = false;
    } else if (isNewBestTime) {
      dom.modalRecordBanner.textContent = '⚡ Kỷ lục Thời gian nhanh nhất mới!';
      dom.modalRecordBanner.hidden = false;
    } else if (isNewBestMoves) {
      dom.modalRecordBanner.textContent = '🎯 Kỷ lục Số lượt lật ít nhất mới!';
      dom.modalRecordBanner.hidden = false;
    } else {
      dom.modalRecordBanner.hidden = true;
    }

    scheduleTimeout(() => {
      openVictoryModal();
      sound.playVictory();
      confetti.launch();
    }, 360);
  }

  function openVictoryModal() {
    dom.modal.classList.add('is-open');
    dom.modal.setAttribute('aria-hidden', 'false');
    dom.btnPlayAgain.focus();
  }

  function closeVictoryModal() {
    dom.modal.classList.remove('is-open');
    dom.modal.setAttribute('aria-hidden', 'true');
  }

  function showPreviewBanner(seconds) {
    dom.previewSeconds.textContent = `${seconds}s`;
    dom.previewBanner.classList.add('is-visible');
  }

  function hidePreviewBanner() {
    dom.previewBanner.classList.remove('is-visible');
  }

  function runPreviewPhase(cards) {
    const durationSec = Math.max(0, Math.round(PREVIEW_DURATION));
    if (durationSec <= 0) {
      state.isPreviewing = false;
      state.isBoardLocked = false;
      dom.board.classList.remove('is-previewing');
      hidePreviewBanner();
      return;
    }

    const session = state.gameSessionId;
    state.isPreviewing = true;
    state.isBoardLocked = true;
    dom.board.classList.add('is-previewing');

    let remaining = durationSec;
    showPreviewBanner(remaining);

    // Count down cleanly: 4s -> 3s -> 2s -> 1s
    state.previewIntervalId = window.setInterval(() => {
      if (session !== state.gameSessionId) {
        clearInterval(state.previewIntervalId);
        state.previewIntervalId = null;
        return;
      }
      remaining -= 1;
      if (remaining >= 1) {
        showPreviewBanner(remaining);
      } else {
        clearInterval(state.previewIntervalId);
        state.previewIntervalId = null;
      }
    }, 1000);

    // At the end of PREVIEW_DURATION seconds, hide banner & wave-flip all 20 cards face-down
    scheduleTimeout(() => {
      if (state.previewIntervalId !== null) {
        clearInterval(state.previewIntervalId);
        state.previewIntervalId = null;
      }
      hidePreviewBanner();
      sound.playWaveFlip();

      cards.forEach((card, index) => {
        scheduleTimeout(() => {
          card.classList.remove('is-dealing', 'is-flipped');
          triggerFlipPhysics(card);
          card.setAttribute('aria-pressed', 'false');
          card.removeAttribute('aria-disabled');
          card.setAttribute('aria-label', `Thẻ số ${index + 1}, đang úp`);
        }, index * PREVIEW_STAGGER_MS);
      });

      // Unlock board strictly AFTER the very last card finishes its 3D flip-down animation
      const totalWaveFlipMs = (cards.length - 1) * PREVIEW_STAGGER_MS + FLIP_DURATION_MS;
      scheduleTimeout(() => {
        state.isPreviewing = false;
        state.isBoardLocked = false;
        dom.board.classList.remove('is-previewing');
      }, totalWaveFlipMs);
    }, durationSec * 1000);
  }

  function initGame() {
    state.gameSessionId += 1;
    clearAllTimers();
    confetti.stop();
    closeVictoryModal();

    state.firstCard = null;
    state.secondCard = null;
    state.isPreviewing = false;
    state.isBoardLocked = false;
    state.hasStarted = false;
    state.matchedPairs = 0;
    state.moves = 0;
    state.score = 0;
    state.combo = 0;
    state.maxCombo = 1;
    state.elapsedSeconds = 0;

    dom.scoreDelta.classList.remove('is-popping');
    dom.scoreDelta.textContent = '';

    renderHUD();
    renderBestRecords();
    renderSoundButton();

    const shouldPreview = PREVIEW_DURATION > 0;
    const deck = buildDeck();
    const fragment = document.createDocumentFragment();
    const cards = deck.map((brand, index) => {
      const el = createCardElement(brand, index, shouldPreview);
      fragment.appendChild(el);
      return el;
    });

    dom.board.innerHTML = '';
    dom.board.appendChild(fragment);

    runPreviewPhase(cards);
  }

  /* ========================================================================
     7. Event Listeners & Bootstrap
     ======================================================================== */
  dom.btnRestart.addEventListener('click', () => {
    sound.playClick();
    initGame();
  });

  dom.btnPlayAgain.addEventListener('click', () => {
    sound.playClick();
    initGame();
  });

  dom.btnSound.addEventListener('click', () => {
    sound.toggleMute();
    renderSoundButton();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dom.modal.classList.contains('is-open')) {
      closeVictoryModal();
    }
  });

  window.addEventListener('resize', () => {
    if (confetti.rafId !== null) {
      confetti.resize();
    }
  });

  // Preload all 10 logos into memory so every first 3D flip renders instantaneously
  BRANDS.forEach((brand) => {
    const preload = new Image();
    preload.src = brand.logo;
  });

  initGame();
})();
