(() => {
  'use strict';

  /* ========================================================================
     0. Configurable Constants
     ======================================================================== */
  const PREVIEW_DURATION = 4;        // Thời gian xem trước thẻ đầu ván (giây)
  const PREVIEW_STAGGER_MS = 25;     // Độ trễ gợn sóng giữa từng thẻ khi úp xuống (ms)
  const FLIP_TRANSITION_MS = 600;    // Khớp chuẩn transition: transform 0.6s trong CSS
  const MISMATCH_LOCK_MS = 800;      // Thời gian chờ + khóa bảng khi mở sai cặp (ms)

  /* ========================================================================
     1. Fixed 10 Brand Pairs (20 Cards)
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

  const STORAGE_KEYS = {
    BEST_TIME: 'memory_flip_best_time_v1',
    MUTED: 'memory_flip_sound_muted_v1'
  };

  /* ========================================================================
     2. Web Audio API Synthesizer (Loud, Clear, Zero-Clipping via Compressor)
     ======================================================================== */
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.compressor = null;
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

        // Master loudness chain: voices -> masterGain (0.95) -> DynamicsCompressorNode -> destination
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-10, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(12, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(6, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.12, this.ctx.currentTime);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(0.95, this.ctx.currentTime);

        this.masterGain.connect(this.compressor);
        this.compressor.connect(this.ctx.destination);
      }

      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }

      if (this.masterGain) {
        this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.95, this.ctx.currentTime);
      }

      return this.ctx;
    }

    toggleMute() {
      this.muted = !this.muted;
      this.saveMutedPreference();

      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setValueAtTime(this.muted ? 0 : 0.95, this.ctx.currentTime);
      }

      if (!this.muted) {
        this.playClick();
      }
      return this.muted;
    }

    playTone({ freq, endFreq, duration, type = 'sine', gain = 0.6, delay = 0 }) {
      const ctx = this.ensureContext();
      if (!ctx || !this.masterGain) return;

      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const amp = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freq, start);
      if (endFreq && endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(endFreq, start + duration);
      }

      amp.gain.setValueAtTime(0.0001, start);
      amp.gain.linearRampToValueAtTime(gain, start + 0.01);
      amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(amp);
      amp.connect(this.masterGain);

      osc.start(start);
      osc.stop(start + duration + 0.025);
    }

    playClick() {
      this.playTone({ freq: 640, endFreq: 820, duration: 0.065, type: 'triangle', gain: 0.48 });
    }

    playFlip() {
      // Crisp, punchy card flip (~0.6 gain)
      this.playTone({ freq: 360, endFreq: 740, duration: 0.09, type: 'triangle', gain: 0.60 });
      this.playTone({ freq: 1040, endFreq: 560, duration: 0.05, type: 'sine', gain: 0.30, delay: 0.014 });
    }

    playWaveFlip() {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      [0, 0.075, 0.15, 0.225].forEach((d, idx) => {
        this.playTone({
          freq: 480 - idx * 45,
          endFreq: 280 - idx * 25,
          duration: 0.08,
          type: 'triangle',
          gain: 0.42,
          delay: d
        });
      });
    }

    playMatch() {
      // Bright, resonant rising major triad (~0.8 gain)
      this.playTone({ freq: 523.25, duration: 0.15, type: 'triangle', gain: 0.78, delay: 0 });
      this.playTone({ freq: 659.25, duration: 0.17, type: 'triangle', gain: 0.80, delay: 0.075 });
      this.playTone({ freq: 783.99, duration: 0.26, type: 'sine', gain: 0.82, delay: 0.15 });
      this.playTone({ freq: 1046.5, duration: 0.28, type: 'sine', gain: 0.48, delay: 0.21 });
    }

    playMismatch() {
      // Clear, deep double-bop (~0.7 gain)
      this.playTone({ freq: 265, endFreq: 205, duration: 0.14, type: 'sawtooth', gain: 0.50, delay: 0 });
      this.playTone({ freq: 200, endFreq: 148, duration: 0.20, type: 'triangle', gain: 0.72, delay: 0.11 });
    }

    playVictory() {
      // Bold, joyful fanfare arpeggio + rich final chord (~0.85 gain)
      const notes = [
        { freq: 523.25, delay: 0.00, dur: 0.20, gain: 0.80, type: 'triangle' }, // C5
        { freq: 659.25, delay: 0.10, dur: 0.20, gain: 0.82, type: 'triangle' }, // E5
        { freq: 783.99, delay: 0.20, dur: 0.22, gain: 0.85, type: 'triangle' }, // G5
        { freq: 1046.5, delay: 0.32, dur: 0.58, gain: 0.88, type: 'triangle' }, // C6
        { freq: 783.99, delay: 0.32, dur: 0.54, gain: 0.56, type: 'sine' },     // G5 harmony
        { freq: 659.25, delay: 0.32, dur: 0.54, gain: 0.52, type: 'sine' },     // E5 harmony
        { freq: 523.25, delay: 0.32, dur: 0.54, gain: 0.46, type: 'sine' }      // C5 bass
      ];
      notes.forEach((n) => {
        this.playTone({ freq: n.freq, duration: n.dur, type: n.type, gain: n.gain, delay: n.delay });
      });
    }
  }

  /* ========================================================================
     3. Confetti Particle System (Guaranteed Clean Stop & Clear)
     ======================================================================== */
  class ConfettiController {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.particles = [];
      this.rafId = null;
      this.timers = new Set();
      this.isRunning = false;
      this.runId = 0;
      this.colors = ['#2FA1AC', '#F37021', '#FBBF24', '#2ECC71', '#38BDF8', '#EC4899'];
    }

    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.canvas.width = Math.floor(window.innerWidth * dpr);
      this.canvas.height = Math.floor(window.innerHeight * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    launch() {
      this.stopAndClear();
      this.runId += 1;
      const activeRunId = this.runId;
      this.isRunning = true;

      this.canvas.style.display = 'block';
      this.resize();

      const w = window.innerWidth;
      const h = window.innerHeight;
      const count = w < 640 ? 95 : 145;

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
        if (!this.isRunning || activeRunId !== this.runId) {
          return;
        }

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

        if (alive > 0 && elapsed < 5200 && this.isRunning && activeRunId === this.runId) {
          this.rafId = requestAnimationFrame(tick);
        } else {
          this.stopAndClear();
        }
      };

      this.rafId = requestAnimationFrame(tick);
    }

    stopAndClear() {
      this.isRunning = false;
      this.runId += 1;

      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }

      this.timers.forEach((id) => clearTimeout(id));
      this.timers.clear();

      this.particles = [];

      // Reset transform, clear full raw pixel buffer, release backing bitmap & hide canvas
      if (this.ctx) {
        this.ctx.setTransform(1, 0, 0, 1, 0, 0);
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      }
      this.canvas.width = 0;
      this.canvas.height = 0;
      this.canvas.style.display = 'none';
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

  function readBestTime() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.BEST_TIME);
      if (raw === null) return null;
      const num = Number(raw);
      return Number.isFinite(num) && num >= 0 ? num : null;
    } catch {
      return null;
    }
  }

  function saveBestTime(seconds) {
    try {
      localStorage.setItem(STORAGE_KEYS.BEST_TIME, String(seconds));
    } catch {
      // Ignore storage restrictions
    }
  }

  /* ========================================================================
     5. Geometric Card Back SVG (#005F69) & Match Checkmark SVG
     ======================================================================== */
  const CARD_BACK_MOTIF_SVG = `
    <svg class="card-back-motif" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect x="8" y="8" width="104" height="104" rx="11" stroke="#6BD4DE" stroke-opacity="0.28" stroke-width="1.4"/>
      <path d="M8 38L38 8M82 8L112 38M112 82L82 112M38 112L8 82" stroke="#6BD4DE" stroke-opacity="0.16" stroke-width="1.3"/>
      <path d="M8 52L52 8M68 8L112 52M112 68L68 112M52 112L8 68" stroke="#6BD4DE" stroke-opacity="0.12" stroke-width="1.2"/>
      <path d="M60 18L102 60L60 102L18 60L60 18Z" fill="#0B717C" fill-opacity="0.34" stroke="#7AE0E9" stroke-opacity="0.34" stroke-width="1.5"/>
      <path d="M60 31L89 60L60 89L31 60L60 31Z" fill="#004F58" fill-opacity="0.45" stroke="#7AE0E9" stroke-opacity="0.42" stroke-width="1.5"/>
      <path d="M60 44L76 60L60 76L44 60L60 44Z" fill="#147F8A" fill-opacity="0.58" stroke="#8CE9F1" stroke-opacity="0.50" stroke-width="1.4"/>
      <path d="M60 54L66 60L60 66L54 60L60 54Z" fill="#9CEEF5" fill-opacity="0.50"/>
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
    timer: document.getElementById('hud-timer'),
    moves: document.getElementById('hud-moves'),
    bestTime: document.getElementById('best-time'),
    previewBanner: document.getElementById('preview-banner'),
    previewSeconds: document.getElementById('preview-seconds'),
    btnSound: document.getElementById('btn-sound'),
    btnRestart: document.getElementById('btn-restart'),
    modal: document.getElementById('victory-modal'),
    modalSubtitle: document.getElementById('victory-subtitle'),
    modalStars: document.getElementById('victory-stars'),
    modalRecordBanner: document.getElementById('victory-record-banner'),
    modalTime: document.getElementById('modal-time'),
    modalMoves: document.getElementById('modal-moves'),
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
    elapsedSeconds: 0,
    timerIntervalId: null,
    previewIntervalId: null,
    pendingTimers: new Set(),
    pendingRafs: new Set(),
    bestTime: readBestTime()
  };

  /** Completely halt confetti animation, clear canvas pixels, hide overlay & remove stray DOM nodes */
  function stopAndClearConfetti() {
    confetti.stopAndClear();
    document.querySelectorAll('.confetti').forEach((el) => el.remove());
  }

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

  function scheduleRaf(fn) {
    const session = state.gameSessionId;
    const id = requestAnimationFrame(() => {
      state.pendingRafs.delete(id);
      if (session !== state.gameSessionId) return;
      fn();
    });
    state.pendingRafs.add(id);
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
    state.pendingRafs.forEach((id) => cancelAnimationFrame(id));
    state.pendingRafs.clear();
  }

  function setBoardLocked(locked) {
    state.isBoardLocked = locked;
    dom.board.classList.toggle('is-locked', locked);
  }

  function startTimer() {
    if (state.timerIntervalId !== null) return;
    const session = state.gameSessionId;
    state.timerIntervalId = window.setInterval(() => {
      if (session !== state.gameSessionId) {
        stopTimer();
        return;
      }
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

  function renderSoundButton() {
    dom.btnSound.classList.toggle('is-muted', sound.muted);
    dom.btnSound.setAttribute('aria-pressed', String(sound.muted));
    dom.btnSound.setAttribute('aria-label', sound.muted ? 'Bật âm thanh' : 'Tắt âm thanh');
    dom.btnSound.title = sound.muted ? 'Âm thanh đang tắt (Bấm để bật)' : 'Bật / Tắt âm thanh';
  }

  function renderBestRecord() {
    dom.bestTime.textContent = state.bestTime !== null ? formatTime(state.bestTime) : '--:--';
  }

  function renderHUD() {
    dom.moves.textContent = String(state.moves);
    dom.timer.textContent = formatTime(state.elapsedSeconds);
  }

  /* Strict 3-layer card HTML: .card[data-logo] > .card-inner > (.card-back + .card-front) */
  function createCardElement(brand, index) {
    const card = document.createElement('div');
    card.className = 'card';
    card.dataset.logo = brand.id;
    card.dataset.name = brand.name;
    card.dataset.index = String(index);
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `Thẻ số ${index + 1}, đang úp`);
    card.setAttribute('aria-pressed', 'false');

    const inner = document.createElement('div');
    inner.className = 'card-inner';

    const back = document.createElement('div');
    back.className = 'card-back';
    back.innerHTML = CARD_BACK_MOTIF_SVG;

    const front = document.createElement('div');
    front.className = 'card-front';

    const img = document.createElement('img');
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

    const check = document.createElement('span');
    check.className = 'match-check';
    check.setAttribute('aria-hidden', 'true');
    check.innerHTML = MATCH_CHECK_SVG;

    front.appendChild(img);
    front.appendChild(fallback);
    front.appendChild(check);
    inner.appendChild(back);
    inner.appendChild(front);
    card.appendChild(inner);

    card.addEventListener('click', () => handleCardClick(card));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleCardClick(card);
      }
    });

    return card;
  }

  function buildDeck() {
    const paired = [];
    for (const brand of BRANDS) {
      paired.push(brand, brand);
    }
    return fisherYatesShuffle(paired);
  }

  function handleCardClick(card) {
    // Strictly block clicks during 4s preview, wave flip-down, or 800ms mismatch lock
    if (state.isPreviewing || state.isBoardLocked) return;
    if (card === state.firstCard) return;
    if (card.classList.contains('flipped') || card.classList.contains('matched')) return;

    // Start stopwatch strictly when the player flips their very first card
    if (!state.hasStarted) {
      state.hasStarted = true;
      startTimer();
    }

    // Flip card open with smooth 0.6s 3D CSS transition
    card.classList.add('flipped');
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
    setBoardLocked(true);
    renderHUD();

    const isMatch = state.firstCard.dataset.logo === state.secondCard.dataset.logo;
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
    state.firstCard = null;
    state.secondCard = null;

    // Wait briefly so the 2nd card finishes its 0.6s 3D flip smoothly before matchPop bounce
    scheduleTimeout(() => {
      cardA.classList.add('matched');
      cardB.classList.add('matched');
      cardA.setAttribute('aria-label', `Thẻ ${cardA.dataset.name}, đã ghép đúng`);
      cardB.setAttribute('aria-label', `Thẻ ${cardB.dataset.name}, đã ghép đúng`);
      sound.playMatch();
      setBoardLocked(false);

      if (state.matchedPairs === TOTAL_PAIRS) {
        handleVictory();
      }
    }, 520);
  }

  function handleMismatch() {
    const cardA = state.firstCard;
    const cardB = state.secondCard;

    // Wait 400ms so the 2nd card completes its 3D turn before 400ms shake animation
    scheduleTimeout(() => {
      cardA.classList.add('shake');
      cardB.classList.add('shake');
      sound.playMismatch();
    }, 400);

    // At 800ms: remove .shake and .flipped to smoothly 3D-rotate both cards face-down, then unlock
    scheduleTimeout(() => {
      cardA.classList.remove('shake', 'flipped');
      cardB.classList.remove('shake', 'flipped');
      cardA.setAttribute('aria-pressed', 'false');
      cardB.setAttribute('aria-pressed', 'false');
      cardA.setAttribute('aria-label', `Thẻ số ${Number(cardA.dataset.index) + 1}, đang úp`);
      cardB.setAttribute('aria-label', `Thẻ số ${Number(cardB.dataset.index) + 1}, đang úp`);

      state.firstCard = null;
      state.secondCard = null;
      setBoardLocked(false);
    }, MISMATCH_LOCK_MS);
  }

  function handleVictory() {
    stopTimer();
    setBoardLocked(true);

    const isNewBest = state.bestTime === null || state.elapsedSeconds < state.bestTime;
    if (isNewBest) {
      state.bestTime = state.elapsedSeconds;
      saveBestTime(state.bestTime);
      renderBestRecord();
    }

    const stars = computeStars(state.moves);
    const starEls = dom.modalStars.querySelectorAll('.star');
    starEls.forEach((el, idx) => {
      el.classList.toggle('is-earned', idx < stars);
    });
    dom.modalStars.setAttribute('aria-label', `Đạt ${stars} trên 3 sao`);

    const subtitles = {
      3: 'Trí nhớ siêu đỉnh! Hoàn thành với số lượt cực kỳ ấn tượng.',
      2: 'Rất tuyệt vời! Thử thêm ván nữa để đạt trọn 3 sao nhé.',
      1: 'Chúc mừng bạn đã ghép đủ 10 cặp logo thương hiệu!'
    };
    dom.modalSubtitle.textContent = subtitles[stars];
    dom.modalTime.textContent = formatTime(state.elapsedSeconds);
    dom.modalMoves.textContent = String(state.moves);
    dom.modalRecordBanner.hidden = !isNewBest;

    scheduleTimeout(() => {
      openVictoryModal();
      sound.playVictory();
      confetti.launch();
    }, 380);
  }

  function openVictoryModal() {
    dom.modal.classList.add('is-open');
    dom.modal.setAttribute('aria-hidden', 'false');
    dom.btnPlayAgain.focus();
  }

  function closeVictoryModal() {
    dom.modal.classList.remove('is-open');
    dom.modal.setAttribute('aria-hidden', 'true');
    stopAndClearConfetti();
  }

  function showPreviewBanner(seconds) {
    dom.previewSeconds.textContent = `${seconds}s`;
    dom.previewBanner.classList.add('is-visible');
  }

  function hidePreviewBanner() {
    dom.previewBanner.classList.remove('is-visible');
  }

  function startPreviewPhase(cards) {
    const durationSec = Math.max(0, Math.round(PREVIEW_DURATION));
    if (durationSec <= 0) {
      state.isPreviewing = false;
      setBoardLocked(false);
      hidePreviewBanner();
      return;
    }

    const session = state.gameSessionId;
    state.isPreviewing = true;
    setBoardLocked(true);

    // Flip all 20 cards face-up smoothly via 3D transition after initial paint
    scheduleRaf(() => {
      scheduleRaf(() => {
        cards.forEach((card) => {
          card.classList.add('flipped');
          card.setAttribute('aria-pressed', 'true');
          card.setAttribute('aria-label', `Thẻ ${card.dataset.name}, đang xem trước`);
        });
      });
    });

    let remaining = durationSec;
    showPreviewBanner(remaining);

    // Countdown 4s -> 3s -> 2s -> 1s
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

    // After 4s, cascade-remove .flipped with 25ms stagger so all 20 cards 3D-flip face-down in a wave
    scheduleTimeout(() => {
      if (state.previewIntervalId !== null) {
        clearInterval(state.previewIntervalId);
        state.previewIntervalId = null;
      }
      sound.playWaveFlip();

      cards.forEach((card, index) => {
        scheduleTimeout(() => {
          card.classList.remove('flipped');
          card.setAttribute('aria-pressed', 'false');
          card.setAttribute('aria-label', `Thẻ số ${index + 1}, đang úp`);
        }, index * PREVIEW_STAGGER_MS);
      });

      // After the last card completes its 0.6s 3D flip-down: hide banner & unlock board
      // Stopwatch stays at 00:00 until the player clicks their very first card
      const totalWaveMs = (cards.length - 1) * PREVIEW_STAGGER_MS + FLIP_TRANSITION_MS;
      scheduleTimeout(() => {
        hidePreviewBanner();
        state.isPreviewing = false;
        setBoardLocked(false);
      }, totalWaveMs);
    }, durationSec * 1000);
  }

  function initGame() {
    state.gameSessionId += 1;
    stopAndClearConfetti();
    clearAllTimers();
    closeVictoryModal();

    state.firstCard = null;
    state.secondCard = null;
    state.isPreviewing = false;
    state.hasStarted = false;
    state.matchedPairs = 0;
    state.moves = 0;
    state.elapsedSeconds = 0;

    renderHUD();
    renderBestRecord();
    renderSoundButton();

    const deck = buildDeck();
    const fragment = document.createDocumentFragment();
    const cards = deck.map((brand, index) => {
      const card = createCardElement(brand, index);
      fragment.appendChild(card);
      return card;
    });

    dom.board.innerHTML = '';
    dom.board.appendChild(fragment);

    startPreviewPhase(cards);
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
    if (confetti.isRunning) {
      confetti.resize();
    }
  });

  // Preload all 10 logos into memory so first 3D flip is razor-sharp with zero flash
  BRANDS.forEach((brand) => {
    const preload = new Image();
    preload.src = brand.logo;
  });

  initGame();
})();
