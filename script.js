(() => {
  'use strict';

  /* ========================================================================
     0. Configurable Constants
     ======================================================================== */
  const PREVIEW_DURATION = 4;        // Thời gian xem trước thẻ đầu ván (giây)
  const TURN_DURATION = 15;          // Giới hạn thời gian mỗi lượt đối kháng (giây)
  const PREVIEW_STAGGER_MS = 25;     // Độ trễ gợn sóng giữa từng thẻ khi úp xuống (ms)
  const FLIP_TRANSITION_MS = 600;    // Khớp chuẩn transition: transform 0.6s trong CSS
  const MISMATCH_LOCK_MS = 800;      // Thời gian chờ + khóa bảng khi mở sai cặp (ms)

  const ROOM_PREFIX = 'ueh-etc-mem-';
  const ROOM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // Bỏ O, 0, I, 1 tránh nhầm
  const ROOM_CODE_LENGTH = 5;

  const PEER_CONFIG = {
    config: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun2.l.google.com:19302' }
      ]
    }
  };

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

  const BRAND_MAP = new Map(BRANDS.map((b) => [b.id, b]));
  const TOTAL_PAIRS = BRANDS.length; // 10 pairs = 20 cards

  const STORAGE_KEYS = {
    BEST_TIME: 'memory_flip_best_time_v1',
    MUTED: 'memory_flip_sound_muted_v1',
    PLAYER_NAME: 'memory_flip_player_name_v1'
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
      this.playTone({ freq: 523.25, duration: 0.15, type: 'triangle', gain: 0.78, delay: 0 });
      this.playTone({ freq: 659.25, duration: 0.17, type: 'triangle', gain: 0.80, delay: 0.075 });
      this.playTone({ freq: 783.99, duration: 0.26, type: 'sine', gain: 0.82, delay: 0.15 });
      this.playTone({ freq: 1046.5, duration: 0.28, type: 'sine', gain: 0.48, delay: 0.21 });
    }

    playMismatch() {
      this.playTone({ freq: 265, endFreq: 205, duration: 0.14, type: 'sawtooth', gain: 0.50, delay: 0 });
      this.playTone({ freq: 200, endFreq: 148, duration: 0.20, type: 'triangle', gain: 0.72, delay: 0.11 });
    }

    playTick(secondsLeft = 5) {
      // Crisp countdown warning tick when <= 5s
      const pitch = secondsLeft <= 2 ? 980 : 820;
      this.playTone({ freq: pitch, endFreq: pitch * 0.75, duration: 0.055, type: 'triangle', gain: 0.36 });
    }

    playTimeout() {
      // Distinct time-up alert
      this.playTone({ freq: 440, endFreq: 310, duration: 0.18, type: 'sawtooth', gain: 0.52, delay: 0 });
      this.playTone({ freq: 300, endFreq: 185, duration: 0.28, type: 'triangle', gain: 0.70, delay: 0.14 });
    }

    playVictory() {
      const notes = [
        { freq: 523.25, delay: 0.00, dur: 0.20, gain: 0.80, type: 'triangle' },
        { freq: 659.25, delay: 0.10, dur: 0.20, gain: 0.82, type: 'triangle' },
        { freq: 783.99, delay: 0.20, dur: 0.22, gain: 0.85, type: 'triangle' },
        { freq: 1046.5, delay: 0.32, dur: 0.58, gain: 0.88, type: 'triangle' },
        { freq: 783.99, delay: 0.32, dur: 0.54, gain: 0.56, type: 'sine' },
        { freq: 659.25, delay: 0.32, dur: 0.54, gain: 0.52, type: 'sine' },
        { freq: 523.25, delay: 0.32, dur: 0.54, gain: 0.46, type: 'sine' }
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
        if (!this.isRunning || activeRunId !== this.runId) return;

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

          if (elapsed > 4200) {
            p.alpha = Math.max(0, p.alpha - 0.012);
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

        if (alive > 0 && elapsed < 7200 && this.isRunning && activeRunId === this.runId) {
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

  function generateRoomCode() {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_CHARS[Math.floor(Math.random() * ROOM_CODE_CHARS.length)];
    }
    return code;
  }

  function sanitizeRoomCode(raw) {
    return String(raw || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, ROOM_CODE_LENGTH);
  }

  function sanitizeName(raw, fallback) {
    const cleaned = String(raw || '').trim().slice(0, 16);
    return cleaned || fallback;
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

  function copyToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      // Ignore fallback errors
    }
    ta.remove();
  }

  function buildInviteLink(code) {
    if (window.location.protocol === 'file:') {
      return code;
    }
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('room', code);
    return url.toString();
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
     6. DOM References & Unified State
     ======================================================================== */
  const dom = {
    board: document.getElementById('game-board'),
    // Solo HUD
    hudSolo: document.getElementById('hud-solo'),
    timer: document.getElementById('hud-timer'),
    moves: document.getElementById('hud-moves'),
    bestTime: document.getElementById('best-time'),
    btnRestart: document.getElementById('btn-restart'),
    btnOpenLobby: document.getElementById('btn-open-lobby'),
    // PvP HUD
    hudPvp: document.getElementById('hud-pvp'),
    pvpCardHost: document.getElementById('pvp-card-host'),
    pvpCardGuest: document.getElementById('pvp-card-guest'),
    pvpNameHost: document.getElementById('pvp-name-host'),
    pvpNameGuest: document.getElementById('pvp-name-guest'),
    pvpScoreHost: document.getElementById('pvp-score-host'),
    pvpScoreGuest: document.getElementById('pvp-score-guest'),
    pvpClockBox: document.getElementById('pvp-clock-box'),
    pvpTurnSeconds: document.getElementById('pvp-turn-seconds'),
    pvpTurnLabel: document.getElementById('pvp-turn-label'),
    btnLeaveRoom: document.getElementById('btn-leave-room'),
    soundButtons: document.querySelectorAll('.js-sound-toggle'),
    // Preview & Toast
    previewBanner: document.getElementById('preview-banner'),
    previewSeconds: document.getElementById('preview-seconds'),
    gameToast: document.getElementById('game-toast'),
    // Lobby Modal
    lobbyModal: document.getElementById('lobby-modal'),
    lobbyViewMenu: document.getElementById('lobby-view-menu'),
    lobbyViewHost: document.getElementById('lobby-view-host'),
    lobbyViewJoin: document.getElementById('lobby-view-join'),
    btnModeSolo: document.getElementById('btn-mode-solo'),
    btnModeHost: document.getElementById('btn-mode-host'),
    btnModeJoin: document.getElementById('btn-mode-join'),
    inputHostName: document.getElementById('input-host-name'),
    hostRoomCode: document.getElementById('host-room-code'),
    btnCopyCode: document.getElementById('btn-copy-code'),
    btnCopyLink: document.getElementById('btn-copy-link'),
    hostStatus: document.getElementById('host-status'),
    hostError: document.getElementById('host-error'),
    btnHostBack: document.getElementById('btn-host-back'),
    btnHostStart: document.getElementById('btn-host-start'),
    inputRoomCode: document.getElementById('input-room-code'),
    inputGuestName: document.getElementById('input-guest-name'),
    joinStatus: document.getElementById('join-status'),
    joinError: document.getElementById('join-error'),
    btnJoinBack: document.getElementById('btn-join-back'),
    btnJoinSubmit: document.getElementById('btn-join-submit'),
    // Victory Modal
    victoryModal: document.getElementById('victory-modal'),
    victoryBadge: document.getElementById('victory-badge'),
    victoryTitle: document.getElementById('victory-title'),
    victorySubtitle: document.getElementById('victory-subtitle'),
    victoryStars: document.getElementById('victory-stars'),
    victoryPvpScore: document.getElementById('victory-pvp-score'),
    vpHostName: document.getElementById('vp-host-name'),
    vpGuestName: document.getElementById('vp-guest-name'),
    vpHostScore: document.getElementById('vp-host-score'),
    vpGuestScore: document.getElementById('vp-guest-score'),
    vpHostSide: document.querySelector('.vp-side--host'),
    vpGuestSide: document.querySelector('.vp-side--guest'),
    victoryRecordBanner: document.getElementById('victory-record-banner'),
    victorySoloStats: document.getElementById('victory-solo-stats'),
    modalTime: document.getElementById('modal-time'),
    modalMoves: document.getElementById('modal-moves'),
    btnPlayAgain: document.getElementById('btn-play-again'),
    btnPlayAgainLabel: document.getElementById('btn-play-again-label'),
    btnVictoryLobby: document.getElementById('btn-victory-lobby'),
    // Disconnect Modal
    disconnectModal: document.getElementById('disconnect-modal'),
    disconnectDesc: document.getElementById('disconnect-desc'),
    btnDisconnectLobby: document.getElementById('btn-disconnect-lobby'),
    confettiCanvas: document.getElementById('confetti-canvas')
  };

  const sound = new SoundEngine();
  const confetti = new ConfettiController(dom.confettiCanvas);

  const state = {
    mode: 'solo', // 'solo' | 'pvp'
    gameSessionId: 0,
    cards: [],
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
    toastTimerId: null,
    pendingTimers: new Set(),
    pendingRafs: new Set(),
    bestTime: readBestTime()
  };

  const pvp = {
    peer: null,
    conn: null,
    role: null, // 'host' | 'guest' | null
    roomCode: '',
    hostName: 'Người chơi 1',
    guestName: 'Người chơi 2',
    inMatch: false,
    scores: { host: 0, guest: 0 },
    activeTurn: 'host',
    turnTimeLeft: TURN_DURATION,
    turnActive: false,
    turnIntervalId: null,
    connectTimerId: null,
    hostRetryCount: 0,
    lastFirstTurn: 'guest' // So game 1 starts with 'host', game 2 alternates cleanly
  };

  /* ========================================================================
     7. Timer, Confetti & Toast Lifecycle Helpers
     ======================================================================== */
  function stopAndClearConfetti() {
    confetti.stopAndClear();
    document.querySelectorAll('.confetti').forEach((el) => el.remove());
  }

  // Alias matching spec naming
  const clearConfetti = stopAndClearConfetti;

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

  function stopSoloTimer() {
    if (state.timerIntervalId !== null) {
      clearInterval(state.timerIntervalId);
      state.timerIntervalId = null;
    }
  }

  function stopPvpTurnTimer() {
    if (pvp.turnIntervalId !== null) {
      clearInterval(pvp.turnIntervalId);
      pvp.turnIntervalId = null;
    }
  }

  function clearConnectTimer() {
    if (pvp.connectTimerId !== null) {
      clearTimeout(pvp.connectTimerId);
      pvp.connectTimerId = null;
    }
  }

  function clearAllTimers() {
    stopSoloTimer();
    stopPvpTurnTimer();
    if (state.previewIntervalId !== null) {
      clearInterval(state.previewIntervalId);
      state.previewIntervalId = null;
    }
    if (state.toastTimerId !== null) {
      clearTimeout(state.toastTimerId);
      state.toastTimerId = null;
    }
    state.pendingTimers.forEach((id) => clearTimeout(id));
    state.pendingTimers.clear();
    state.pendingRafs.forEach((id) => cancelAnimationFrame(id));
    state.pendingRafs.clear();
  }

  function syncBoardUiLock() {
    const lockedForMe =
      state.isPreviewing ||
      state.isBoardLocked ||
      (state.mode === 'pvp' && (!pvp.turnActive || pvp.activeTurn !== pvp.role));
    dom.board.classList.toggle('is-locked', lockedForMe);
  }

  function setBoardLocked(locked) {
    state.isBoardLocked = locked;
    syncBoardUiLock();
  }

  function showPreviewBanner(seconds) {
    hideGameToast();
    dom.previewSeconds.textContent = `${seconds}s`;
    dom.previewBanner.classList.add('is-visible');
  }

  function hidePreviewBanner() {
    dom.previewBanner.classList.remove('is-visible');
  }

  function showGameToast(message, variant = 'info', durationMs = 1900) {
    if (state.toastTimerId !== null) {
      clearTimeout(state.toastTimerId);
      state.toastTimerId = null;
    }
    dom.gameToast.textContent = message;
    dom.gameToast.className = `game-toast game-toast--${variant} is-visible`;
    state.toastTimerId = window.setTimeout(() => {
      dom.gameToast.classList.remove('is-visible');
      state.toastTimerId = null;
    }, durationMs);
  }

  function hideGameToast() {
    if (state.toastTimerId !== null) {
      clearTimeout(state.toastTimerId);
      state.toastTimerId = null;
    }
    dom.gameToast.classList.remove('is-visible');
  }

  /* ========================================================================
     8. Shared HUD, Modals & Card Construction
     ======================================================================== */
  function renderSoundButtons() {
    dom.soundButtons.forEach((btn) => {
      btn.classList.toggle('is-muted', sound.muted);
      btn.setAttribute('aria-pressed', String(sound.muted));
      btn.setAttribute('aria-label', sound.muted ? 'Bật âm thanh' : 'Tắt âm thanh');
      btn.title = sound.muted ? 'Âm thanh đang tắt (Bấm để bật)' : 'Bật / Tắt âm thanh';
    });
  }

  function renderBestRecord() {
    dom.bestTime.textContent = state.bestTime !== null ? formatTime(state.bestTime) : '--:--';
  }

  function renderSoloHUD() {
    dom.moves.textContent = String(state.moves);
    dom.timer.textContent = formatTime(state.elapsedSeconds);
  }

  function renderPvpHUD() {
    dom.pvpNameHost.textContent = pvp.hostName;
    dom.pvpNameGuest.textContent = pvp.guestName;
    dom.pvpScoreHost.textContent = String(pvp.scores.host);
    dom.pvpScoreGuest.textContent = String(pvp.scores.guest);

    const isHostTurn = !state.isPreviewing && pvp.activeTurn === 'host';
    const isGuestTurn = !state.isPreviewing && pvp.activeTurn === 'guest';

    dom.pvpCardHost.classList.toggle('is-active', isHostTurn);
    dom.pvpCardGuest.classList.toggle('is-active', isGuestTurn);

    dom.pvpTurnSeconds.textContent = `${pvp.turnTimeLeft}s`;
    const isUrgent = !state.isPreviewing && pvp.turnActive && pvp.turnTimeLeft <= 5 && pvp.turnTimeLeft > 0;
    dom.pvpClockBox.classList.toggle('is-urgent', isUrgent);

    if (state.isPreviewing) {
      dom.pvpClockBox.classList.remove('is-my-turn');
      dom.pvpTurnLabel.textContent = 'Xem trước';
    } else {
      const isMyTurn = pvp.activeTurn === pvp.role;
      dom.pvpClockBox.classList.toggle('is-my-turn', isMyTurn);
      dom.pvpTurnLabel.textContent = isMyTurn ? 'Lượt của bạn' : 'Lượt đối thủ';
    }
  }

  function switchHudMode(mode) {
    state.mode = mode;
    dom.hudSolo.hidden = mode !== 'solo';
    dom.hudPvp.hidden = mode !== 'pvp';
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

    card.addEventListener('click', () => onCardInteract(card));
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onCardInteract(card);
      }
    });

    return card;
  }

  function buildDeckBrands() {
    const paired = [];
    for (const brand of BRANDS) {
      paired.push(brand, brand);
    }
    return fisherYatesShuffle(paired);
  }

  function mountCards(brands) {
    const fragment = document.createDocumentFragment();
    const cards = brands.map((brand, index) => {
      const card = createCardElement(brand, index);
      fragment.appendChild(card);
      return card;
    });
    dom.board.innerHTML = '';
    dom.board.appendChild(fragment);
    state.cards = cards;
    return cards;
  }

  function flipCardFaceUp(card, ariaLabel) {
    if (!card) return;
    card.classList.remove('is-turning');
    card.classList.add('flipped');
    card.setAttribute('aria-pressed', 'true');
    if (ariaLabel) {
      card.setAttribute('aria-label', ariaLabel);
    }
  }

  function flipCardFaceDown(card) {
    if (!card || card.classList.contains('matched')) return;
    const wasFlipped = card.classList.contains('flipped');
    card.classList.remove('shake', 'flipped');
    card.setAttribute('aria-pressed', 'false');
    card.setAttribute('aria-label', `Thẻ số ${Number(card.dataset.index) + 1}, đang úp`);

    if (wasFlipped) {
      // Keep .card-front visible strictly for the 0.6s 3D close animation, then hide completely
      card.classList.add('is-turning');
      scheduleTimeout(() => {
        if (!card.classList.contains('flipped') && !card.classList.contains('matched')) {
          card.classList.remove('is-turning');
        }
      }, FLIP_TRANSITION_MS + 40);
    } else {
      card.classList.remove('is-turning');
    }
  }

  function reconcileUnmatchedFaceDown() {
    if (state.isPreviewing || state.firstCard !== null) return;
    state.cards.forEach((card) => {
      if (!card.classList.contains('matched') && card.classList.contains('flipped')) {
        flipCardFaceDown(card);
      }
    });
  }

  function runPreviewPhase(cards, onComplete) {
    const durationSec = Math.max(0, Math.round(PREVIEW_DURATION));
    if (durationSec <= 0) {
      state.isPreviewing = false;
      hidePreviewBanner();
      onComplete();
      return;
    }

    const session = state.gameSessionId;
    state.isPreviewing = true;
    setBoardLocked(true);

    if (state.mode === 'pvp') {
      renderPvpHUD();
    }

    scheduleRaf(() => {
      scheduleRaf(() => {
        cards.forEach((card) => {
          flipCardFaceUp(card, `Thẻ ${card.dataset.name}, đang xem trước`);
        });
      });
    });

    let remaining = durationSec;
    showPreviewBanner(remaining);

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

    scheduleTimeout(() => {
      if (state.previewIntervalId !== null) {
        clearInterval(state.previewIntervalId);
        state.previewIntervalId = null;
      }
      sound.playWaveFlip();

      cards.forEach((card, index) => {
        scheduleTimeout(() => {
          flipCardFaceDown(card);
        }, index * PREVIEW_STAGGER_MS);
      });

      const totalWaveMs = (cards.length - 1) * PREVIEW_STAGGER_MS + FLIP_TRANSITION_MS;
      scheduleTimeout(() => {
        hidePreviewBanner();
        state.isPreviewing = false;
        onComplete();
      }, totalWaveMs);
    }, durationSec * 1000);
  }

  /* ========================================================================
     9. SOLO MODE LOGIC (Preserved 100%)
     ======================================================================== */
  function startSoloTimer() {
    if (state.timerIntervalId !== null) return;
    const session = state.gameSessionId;
    state.timerIntervalId = window.setInterval(() => {
      if (session !== state.gameSessionId) {
        stopSoloTimer();
        return;
      }
      state.elapsedSeconds += 1;
      dom.timer.textContent = formatTime(state.elapsedSeconds);
    }, 1000);
  }

  function initSoloGame() {
    state.gameSessionId += 1;
    clearConfetti();
    clearAllTimers();
    hideGameToast();
    closeVictoryModal();
    closeDisconnectModal();
    closeLobbyModal();
    switchHudMode('solo');

    state.firstCard = null;
    state.secondCard = null;
    state.isPreviewing = false;
    state.hasStarted = false;
    state.matchedPairs = 0;
    state.moves = 0;
    state.elapsedSeconds = 0;

    renderSoloHUD();
    renderBestRecord();
    renderSoundButtons();

    const cards = mountCards(buildDeckBrands());
    runPreviewPhase(cards, () => {
      setBoardLocked(false);
      // Stopwatch strictly stays 00:00 until player flips the first card
    });
  }

  function handleSoloCardClick(card) {
    if (state.isPreviewing || state.isBoardLocked) return;
    if (card === state.firstCard) return;
    if (card.classList.contains('flipped') || card.classList.contains('matched')) return;

    if (!state.hasStarted) {
      state.hasStarted = true;
      startSoloTimer();
    }

    flipCardFaceUp(card, `Thẻ ${card.dataset.name}, đang mở`);
    sound.playFlip();

    if (!state.firstCard) {
      state.firstCard = card;
      return;
    }

    state.secondCard = card;
    state.moves += 1;
    setBoardLocked(true);
    renderSoloHUD();

    const isMatch = state.firstCard.dataset.logo === state.secondCard.dataset.logo;
    if (isMatch) {
      const cardA = state.firstCard;
      const cardB = state.secondCard;
      state.matchedPairs += 1;
      state.firstCard = null;
      state.secondCard = null;

      scheduleTimeout(() => {
        cardA.classList.add('matched');
        cardB.classList.add('matched');
        cardA.setAttribute('aria-label', `Thẻ ${cardA.dataset.name}, đã ghép đúng`);
        cardB.setAttribute('aria-label', `Thẻ ${cardB.dataset.name}, đã ghép đúng`);
        sound.playMatch();
        setBoardLocked(false);

        if (state.matchedPairs === TOTAL_PAIRS) {
          handleSoloVictory();
        }
      }, 520);
    } else {
      const cardA = state.firstCard;
      const cardB = state.secondCard;

      scheduleTimeout(() => {
        cardA.classList.add('shake');
        cardB.classList.add('shake');
        sound.playMismatch();
      }, 400);

      scheduleTimeout(() => {
        flipCardFaceDown(cardA);
        flipCardFaceDown(cardB);

        state.firstCard = null;
        state.secondCard = null;
        setBoardLocked(false);
      }, MISMATCH_LOCK_MS);
    }
  }

  function handleSoloVictory() {
    stopSoloTimer();
    setBoardLocked(true);

    const isNewBest = state.bestTime === null || state.elapsedSeconds < state.bestTime;
    if (isNewBest) {
      state.bestTime = state.elapsedSeconds;
      saveBestTime(state.bestTime);
      renderBestRecord();
    }

    const stars = computeStars(state.moves);
    const starEls = dom.victoryStars.querySelectorAll('.star');
    starEls.forEach((el, idx) => el.classList.toggle('is-earned', idx < stars));
    dom.victoryStars.setAttribute('aria-label', `Đạt ${stars} trên 3 sao`);

    const subtitles = {
      3: 'Trí nhớ siêu đỉnh! Hoàn thành với số lượt cực kỳ ấn tượng.',
      2: 'Rất tuyệt vời! Thử thêm ván nữa để đạt trọn 3 sao nhé.',
      1: 'Chúc mừng bạn đã ghép đủ 10 cặp logo thương hiệu!'
    };

    dom.victoryBadge.textContent = 'HOÀN THÀNH';
    dom.victoryTitle.textContent = 'Chiến thắng!';
    dom.victorySubtitle.textContent = subtitles[stars];
    dom.victoryStars.hidden = false;
    dom.victoryPvpScore.hidden = true;
    dom.victorySoloStats.hidden = false;
    dom.victoryRecordBanner.hidden = !isNewBest;
    dom.modalTime.textContent = formatTime(state.elapsedSeconds);
    dom.modalMoves.textContent = String(state.moves);
    dom.btnPlayAgainLabel.textContent = 'Chơi lại';

    scheduleTimeout(() => {
      openVictoryModal();
      sound.playVictory();
      confetti.launch();
    }, 380);
  }

  /* ========================================================================
     10. ONLINE 2-PLAYER PvP (PeerJS WebRTC — Authoritative Host)
     ======================================================================== */
  function sendNet(payload) {
    if (pvp.conn && pvp.conn.open) {
      try {
        pvp.conn.send(payload);
      } catch {
        // Ignore send errors on closing channel
      }
    }
  }

  function teardownPeer(notifyOpponent = false) {
    clearConnectTimer();
    stopPvpTurnTimer();

    if (notifyOpponent && pvp.conn && pvp.conn.open) {
      sendNet({ type: 'LEAVE_ROOM' });
    }

    const oldConn = pvp.conn;
    const oldPeer = pvp.peer;
    pvp.conn = null;
    pvp.peer = null;
    pvp.role = null;
    pvp.roomCode = '';
    pvp.inMatch = false;
    pvp.turnActive = false;

    if (oldConn) {
      try { oldConn.close(); } catch {}
    }
    if (oldPeer) {
      try { oldPeer.destroy(); } catch {}
    }
  }

  function setHostLobbyState(statusText, isReady = false, errorText = '') {
    dom.hostStatus.textContent = statusText;
    dom.hostStatus.classList.toggle('is-ready', isReady);
    dom.hostStatus.hidden = !statusText;
    if (errorText) {
      dom.hostError.textContent = errorText;
      dom.hostError.hidden = false;
    } else {
      dom.hostError.hidden = true;
    }
    dom.btnHostStart.disabled = !isReady;
  }

  function setJoinLobbyState(statusText = '', isReady = false, errorText = '', busy = false) {
    dom.joinStatus.textContent = statusText;
    dom.joinStatus.classList.toggle('is-ready', isReady);
    dom.joinStatus.hidden = !statusText;
    if (errorText) {
      dom.joinError.textContent = errorText;
      dom.joinError.hidden = false;
    } else {
      dom.joinError.hidden = true;
    }
    dom.btnJoinSubmit.disabled = busy || isReady;
    dom.inputRoomCode.disabled = busy || isReady;
  }

  function startHostLobby() {
    clearConfetti();
    clearAllTimers();
    hidePreviewBanner();
    hideGameToast();
    teardownPeer(false);
    showLobbyView('host');

    if (typeof window.Peer !== 'function') {
      dom.hostRoomCode.textContent = '-----';
      setHostLobbyState('', false, 'Không tải được thư viện PeerJS. Vui lòng kiểm tra kết nối Internet và tải lại trang!');
      return;
    }

    pvp.role = 'host';
    pvp.hostName = sanitizeName(dom.inputHostName.value, 'Người chơi 1');
    pvp.hostRetryCount = 0;
    createHostPeer();
  }

  function createHostPeer() {
    clearConnectTimer();
    const code = generateRoomCode();
    pvp.roomCode = code;
    dom.hostRoomCode.textContent = code;
    setHostLobbyState('⏳ Đang khởi tạo phòng...', false, '');

    const peer = new window.Peer(`${ROOM_PREFIX}${code}`, PEER_CONFIG);
    pvp.peer = peer;

    pvp.connectTimerId = window.setTimeout(() => {
      if (pvp.peer === peer && !peer.open) {
        setHostLobbyState('', false, 'Kết nối máy chủ tạo phòng quá lâu. Hãy kiểm tra mạng và thử lại!');
      }
    }, 12000);

    peer.on('open', () => {
      if (pvp.peer !== peer) return;
      clearConnectTimer();
      setHostLobbyState('⏳ Đang chờ đối thủ vào phòng...', false, '');
    });

    peer.on('connection', (incomingConn) => {
      if (pvp.peer !== peer) return;
      handleHostIncomingConnection(incomingConn);
    });

    peer.on('error', (err) => {
      if (pvp.peer !== peer) return;
      clearConnectTimer();
      if (err && err.type === 'unavailable-id' && pvp.hostRetryCount < 3) {
        pvp.hostRetryCount += 1;
        try { peer.destroy(); } catch {}
        createHostPeer();
        return;
      }
      setHostLobbyState('', false, 'Không thể tạo phòng (lỗi kết nối mạng). Vui lòng thử lại!');
    });
  }

  function handleHostIncomingConnection(incomingConn) {
    // Reject 3rd player cleanly if room already has an active Guest
    if (pvp.conn && pvp.conn.open && pvp.conn !== incomingConn) {
      incomingConn.on('open', () => {
        try { incomingConn.send({ type: 'ROOM_FULL' }); } catch {}
        window.setTimeout(() => {
          try { incomingConn.close(); } catch {}
        }, 250);
      });
      return;
    }

    pvp.conn = incomingConn;

    incomingConn.on('data', (data) => {
      if (pvp.conn !== incomingConn) return;
      handleHostReceiveData(data);
    });

    incomingConn.on('close', () => {
      if (pvp.conn !== incomingConn) return;
      handleOpponentDisconnected('Đối thủ đã rời phòng.');
    });

    incomingConn.on('error', () => {
      if (pvp.conn !== incomingConn) return;
      handleOpponentDisconnected('Kết nối với đối thủ bị gián đoạn.');
    });
  }

  function handleHostReceiveData(msg) {
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'HELLO': {
        pvp.guestName = sanitizeName(msg.name, 'Người chơi 2');
        pvp.hostName = sanitizeName(dom.inputHostName.value, 'Người chơi 1');
        sendNet({
          type: 'WELCOME',
          hostName: pvp.hostName,
          roomCode: pvp.roomCode
        });
        setHostLobbyState(`✅ ${pvp.guestName} đã vào phòng! Sẵn sàng bắt đầu.`, true, '');
        sound.playClick();
        break;
      }
      case 'NAME_UPDATE': {
        pvp.guestName = sanitizeName(msg.name, 'Người chơi 2');
        if (!pvp.inMatch) {
          setHostLobbyState(`✅ ${pvp.guestName} đã vào phòng! Sẵn sàng bắt đầu.`, true, '');
        } else {
          renderPvpHUD();
        }
        break;
      }
      case 'CARD_CLICK': {
        if (typeof msg.index === 'number') {
          hostProcessCardClick('guest', msg.index);
        }
        break;
      }
      case 'REMATCH_REQUEST': {
        if (pvp.inMatch && state.matchedPairs === TOTAL_PAIRS) {
          hostStartMatch();
        }
        break;
      }
      case 'LEAVE_ROOM': {
        handleOpponentDisconnected('Đối thủ đã rời phòng.');
        break;
      }
      default:
        break;
    }
  }

  function submitJoinRoom() {
    const code = sanitizeRoomCode(dom.inputRoomCode.value);
    dom.inputRoomCode.value = code;

    if (code.length !== ROOM_CODE_LENGTH) {
      setJoinLobbyState('', false, 'Vui lòng nhập đủ 5 ký tự mã phòng.', false);
      dom.inputRoomCode.focus();
      return;
    }

    if (typeof window.Peer !== 'function') {
      setJoinLobbyState('', false, 'Không tải được thư viện PeerJS. Vui lòng kiểm tra Internet!', false);
      return;
    }

    teardownPeer(false);
    pvp.role = 'guest';
    pvp.roomCode = code;
    pvp.guestName = sanitizeName(dom.inputGuestName.value, 'Người chơi 2');
    setJoinLobbyState(`⏳ Đang kết nối tới phòng ${code}...`, false, '', true);

    const peer = new window.Peer(undefined, PEER_CONFIG);
    pvp.peer = peer;

    pvp.connectTimerId = window.setTimeout(() => {
      if (pvp.peer === peer && !pvp.inMatch && !dom.joinStatus.classList.contains('is-ready')) {
        teardownPeer(false);
        setJoinLobbyState('', false, 'Không tìm thấy phòng hoặc kết nối quá thời gian. Hãy kiểm tra lại mã phòng!', false);
      }
    }, 10000);

    peer.on('open', () => {
      if (pvp.peer !== peer) return;
      const conn = peer.connect(`${ROOM_PREFIX}${code}`, { reliable: true });
      pvp.conn = conn;

      conn.on('open', () => {
        if (pvp.conn !== conn) return;
        sendNet({ type: 'HELLO', name: pvp.guestName });
      });

      conn.on('data', (data) => {
        if (pvp.conn !== conn) return;
        handleGuestReceiveData(data);
      });

      conn.on('close', () => {
        if (pvp.conn !== conn) return;
        if (pvp.inMatch || dom.joinStatus.classList.contains('is-ready')) {
          handleOpponentDisconnected('Chủ phòng đã đóng hoặc rời phòng.');
        } else {
          clearConnectTimer();
          teardownPeer(false);
          setJoinLobbyState('', false, 'Không thể kết nối tới phòng này. Hãy kiểm tra lại mã!', false);
        }
      });

      conn.on('error', () => {
        if (pvp.conn !== conn) return;
        clearConnectTimer();
        if (pvp.inMatch) {
          handleOpponentDisconnected('Mất kết nối tới chủ phòng.');
        } else {
          teardownPeer(false);
          setJoinLobbyState('', false, 'Kết nối thất bại. Vui lòng kiểm tra mã phòng và thử lại!', false);
        }
      });
    });

    peer.on('error', (err) => {
      if (pvp.peer !== peer) return;
      clearConnectTimer();
      let message = 'Kết nối thất bại. Vui lòng thử lại!';
      if (err && err.type === 'peer-unavailable') {
        message = `Không tìm thấy phòng "${code}". Hãy kiểm tra lại mã phòng!`;
      } else if (err && (err.type === 'network' || err.type === 'server-error')) {
        message = 'Lỗi mạng khi kết nối máy chủ PeerJS. Vui lòng thử lại!';
      }
      teardownPeer(false);
      setJoinLobbyState('', false, message, false);
    });
  }

  function handleGuestReceiveData(msg) {
    if (!msg || typeof msg !== 'object') return;

    switch (msg.type) {
      case 'ROOM_FULL': {
        clearConnectTimer();
        teardownPeer(false);
        setJoinLobbyState('', false, 'Phòng đã đủ 2 người chơi!', false);
        break;
      }
      case 'WELCOME': {
        clearConnectTimer();
        pvp.hostName = sanitizeName(msg.hostName, 'Người chơi 1');
        setJoinLobbyState(`✅ Đã vào phòng của ${pvp.hostName}! Đang chờ chủ phòng bấm Bắt đầu...`, true, '', false);
        sound.playClick();
        break;
      }
      case 'NAME_UPDATE': {
        pvp.hostName = sanitizeName(msg.name, 'Người chơi 1');
        if (!pvp.inMatch) {
          setJoinLobbyState(`✅ Đã vào phòng của ${pvp.hostName}! Đang chờ chủ phòng bấm Bắt đầu...`, true, '', false);
        } else {
          renderPvpHUD();
        }
        break;
      }
      case 'START_MATCH': {
        beginPvpMatch(msg);
        break;
      }
      case 'TURN_STATE': {
        applyTurnState(msg.activeTurn, msg.timeLeft);
        break;
      }
      case 'TURN_TICK': {
        applyTurnTick(msg.timeLeft, msg.activeTurn);
        break;
      }
      case 'CARD_FLIP': {
        applyRemoteCardFlip(msg.index);
        break;
      }
      case 'PAIR_MATCH': {
        applyPairMatch(msg);
        break;
      }
      case 'PAIR_MISMATCH_SHAKE': {
        applyPairMismatchShake(msg.indices);
        break;
      }
      case 'PAIR_MISMATCH_RESOLVE': {
        applyPairMismatchResolve(msg.indices);
        break;
      }
      case 'TURN_TIMEOUT': {
        applyTurnTimeout(msg);
        break;
      }
      case 'LEAVE_ROOM': {
        handleOpponentDisconnected('Đối thủ đã rời phòng.');
        break;
      }
      default:
        break;
    }
  }

  function handleOpponentDisconnected(reason) {
    const wasInMatch = pvp.inMatch;
    const wasHostWaiting = pvp.role === 'host' && !wasInMatch;

    if (wasHostWaiting) {
      // Guest left while Host is still waiting in lobby — keep room open for another guest
      const oldConn = pvp.conn;
      pvp.conn = null;
      if (oldConn) {
        try { oldConn.close(); } catch {}
      }
      setHostLobbyState('⏳ Đối thủ vừa thoát. Đang chờ đối thủ mới...', false, '');
      return;
    }

    clearConfetti();
    clearAllTimers();
    hidePreviewBanner();
    hideGameToast();
    closeVictoryModal();
    closeLobbyModal();
    teardownPeer(false);

    dom.disconnectDesc.textContent = reason || 'Đối thủ đã rời phòng.';
    openDisconnectModal();
  }

  /* ------------------------------------------------------------------------
     Authoritative Host Match Execution & Synchronized Board Actions
     ------------------------------------------------------------------------ */
  function hostStartMatch() {
    if (pvp.role !== 'host' || !pvp.conn || !pvp.conn.open) return;

    pvp.hostName = sanitizeName(dom.inputHostName.value, pvp.hostName || 'Người chơi 1');
    const deckIds = buildDeckBrands().map((b) => b.id);
    // Start Game 1 with Host; alternate cleanly on Rematch
    const firstTurn = pvp.lastFirstTurn === 'host' ? 'guest' : 'host';
    pvp.lastFirstTurn = firstTurn;

    const payload = {
      type: 'START_MATCH',
      deckIds,
      firstTurn,
      hostName: pvp.hostName,
      guestName: pvp.guestName
    };

    sendNet(payload);
    beginPvpMatch(payload);
  }

  function beginPvpMatch({ deckIds, firstTurn, hostName, guestName }) {
    state.gameSessionId += 1;
    clearConfetti();
    clearAllTimers();
    hidePreviewBanner();
    hideGameToast();
    closeVictoryModal();
    closeDisconnectModal();
    closeLobbyModal();
    switchHudMode('pvp');

    pvp.inMatch = true;
    pvp.hostName = sanitizeName(hostName, 'Người chơi 1');
    pvp.guestName = sanitizeName(guestName, 'Người chơi 2');
    pvp.scores = { host: 0, guest: 0 };
    pvp.activeTurn = firstTurn;
    pvp.turnTimeLeft = TURN_DURATION;
    pvp.turnActive = false;

    state.firstCard = null;
    state.secondCard = null;
    state.matchedPairs = 0;
    state.isPreviewing = false;

    renderSoundButtons();

    // Render all 20 shuffled cards 100% face-down immediately (NO 4s preview in PvP mode)
    const brands = deckIds.map((id) => BRAND_MAP.get(id) || BRANDS[0]);
    mountCards(brands);

    if (pvp.role === 'host') {
      hostStartTurn(firstTurn);
    } else {
      applyTurnState(firstTurn, TURN_DURATION);
    }
  }

  function hostStartTurn(turnOwner) {
    if (pvp.role !== 'host' || !pvp.inMatch) return;
    stopPvpTurnTimer();

    const session = state.gameSessionId;
    pvp.activeTurn = turnOwner;
    pvp.turnTimeLeft = TURN_DURATION;
    pvp.turnActive = true;

    applyTurnState(turnOwner, TURN_DURATION);
    sendNet({ type: 'TURN_STATE', activeTurn: turnOwner, timeLeft: TURN_DURATION });

    pvp.turnIntervalId = window.setInterval(() => {
      if (session !== state.gameSessionId || !pvp.turnActive || !pvp.inMatch) {
        stopPvpTurnTimer();
        return;
      }

      pvp.turnTimeLeft -= 1;

      if (pvp.turnTimeLeft > 0) {
        applyTurnTick(pvp.turnTimeLeft, pvp.activeTurn);
        sendNet({ type: 'TURN_TICK', timeLeft: pvp.turnTimeLeft, activeTurn: pvp.activeTurn });
      } else {
        // 15s Timeout -> auto-unflip single card if open, notify & switch turn
        stopPvpTurnTimer();
        pvp.turnActive = false;
        setBoardLocked(true);

        const unflipIndex = state.firstCard ? Number(state.firstCard.dataset.index) : null;
        state.firstCard = null;
        state.secondCard = null;

        const timedOutPlayer = pvp.activeTurn;
        const nextTurn = timedOutPlayer === 'host' ? 'guest' : 'host';

        const timeoutMsg = {
          type: 'TURN_TIMEOUT',
          unflipIndex,
          timedOutPlayer,
          nextTurn,
          timeLeft: TURN_DURATION
        };
        sendNet(timeoutMsg);
        applyTurnTimeout(timeoutMsg);

        scheduleTimeout(() => {
          hostStartTurn(nextTurn);
        }, unflipIndex !== null ? 380 : 220);
      }
    }, 1000);
  }

  function applyTurnState(activeTurn, timeLeft) {
    pvp.activeTurn = activeTurn;
    pvp.turnTimeLeft = timeLeft;
    pvp.turnActive = true;
    state.isPreviewing = false;
    hidePreviewBanner();
    reconcileUnmatchedFaceDown();
    setBoardLocked(false);
    renderPvpHUD();
  }

  function applyTurnTick(timeLeft, activeTurn) {
    if (activeTurn) {
      pvp.activeTurn = activeTurn;
    }
    pvp.turnTimeLeft = timeLeft;
    renderPvpHUD();
    if (timeLeft <= 5 && timeLeft >= 1) {
      sound.playTick(timeLeft);
    }
  }

  function applyRemoteCardFlip(index) {
    const card = state.cards[index];
    if (!card || card.classList.contains('flipped') || card.classList.contains('matched')) return;
    flipCardFaceUp(card, `Thẻ ${card.dataset.name}, đang mở`);
    sound.playFlip();
  }

  function hostProcessCardClick(actor, index) {
    if (state.mode !== 'pvp' || !pvp.inMatch) return;
    if (state.isPreviewing || state.isBoardLocked || !pvp.turnActive) return;
    if (pvp.activeTurn !== actor) return;

    const card = state.cards[index];
    if (!card || card === state.firstCard) return;
    if (card.classList.contains('flipped') || card.classList.contains('matched')) return;

    // Flip immediately on both machines
    applyRemoteCardFlip(index);
    sendNet({ type: 'CARD_FLIP', index, actor });

    if (!state.firstCard) {
      state.firstCard = card;
      return;
    }

    // 2nd card opened -> PAUSE 15s turn timer & lock board while evaluating
    stopPvpTurnTimer();
    pvp.turnActive = false;
    setBoardLocked(true);
    state.secondCard = card;

    const cardA = state.firstCard;
    const cardB = state.secondCard;
    const idxA = Number(cardA.dataset.index);
    const idxB = Number(cardB.dataset.index);
    const isMatch = cardA.dataset.logo === cardB.dataset.logo;

    if (isMatch) {
      state.firstCard = null;
      state.secondCard = null;

      scheduleTimeout(() => {
        pvp.scores[actor] += 1;
        state.matchedPairs += 1;

        const isGameOver = state.matchedPairs === TOTAL_PAIRS;
        let winner = null;
        if (isGameOver) {
          if (pvp.scores.host > pvp.scores.guest) winner = 'host';
          else if (pvp.scores.guest > pvp.scores.host) winner = 'guest';
          else winner = 'draw';
        }

        const matchPayload = {
          type: 'PAIR_MATCH',
          indices: [idxA, idxB],
          owner: actor,
          scores: { host: pvp.scores.host, guest: pvp.scores.guest },
          isGameOver,
          winner
        };

        sendNet(matchPayload);
        applyPairMatch(matchPayload);

        if (!isGameOver) {
          // Same player keeps turn & timer resets to 15s
          hostStartTurn(actor);
        }
      }, 520);
    } else {
      // Mismatch -> shake at 400ms, flip down & switch turn at 800ms
      scheduleTimeout(() => {
        sendNet({ type: 'PAIR_MISMATCH_SHAKE', indices: [idxA, idxB] });
        applyPairMismatchShake([idxA, idxB]);
      }, 400);

      scheduleTimeout(() => {
        state.firstCard = null;
        state.secondCard = null;
        const nextTurn = actor === 'host' ? 'guest' : 'host';

        sendNet({
          type: 'PAIR_MISMATCH_RESOLVE',
          indices: [idxA, idxB],
          nextTurn,
          timeLeft: TURN_DURATION
        });
        applyPairMismatchResolve([idxA, idxB]);

        hostStartTurn(nextTurn);
      }, MISMATCH_LOCK_MS);
    }
  }

  function applyPairMatch({ indices, owner, scores, isGameOver, winner }) {
    const ownerClass = owner === 'host' ? 'matched-host' : 'matched-guest';
    indices.forEach((idx) => {
      const card = state.cards[idx];
      if (!card) return;
      card.classList.add('flipped', 'matched', ownerClass);
      card.setAttribute('aria-label', `Thẻ ${card.dataset.name}, đã ghép đúng`);
    });

    pvp.scores = { host: scores.host, guest: scores.guest };
    state.matchedPairs = scores.host + scores.guest;
    sound.playMatch();
    renderPvpHUD();

    if (!isGameOver) {
      const label = owner === pvp.role
        ? '✨ Ghép đúng! +1 lượt'
        : `✨ ${owner === 'host' ? pvp.hostName : pvp.guestName} ghép đúng! Đi tiếp`;
      showGameToast(label, 'match', 1700);
    } else {
      stopPvpTurnTimer();
      pvp.turnActive = false;
      setBoardLocked(true);
      dom.pvpClockBox.classList.remove('is-urgent');

      scheduleTimeout(() => {
        openPvpVictoryModal(winner);
      }, 380);
    }
  }

  function applyPairMismatchShake(indices) {
    setBoardLocked(true);
    pvp.turnActive = false;
    dom.pvpClockBox.classList.remove('is-urgent');
    indices.forEach((idx) => {
      const card = state.cards[idx];
      if (card) card.classList.add('shake');
    });
    sound.playMismatch();
  }

  function applyPairMismatchResolve(indices) {
    indices.forEach((idx) => {
      flipCardFaceDown(state.cards[idx]);
    });
  }

  function applyTurnTimeout({ unflipIndex }) {
    pvp.turnActive = false;
    pvp.turnTimeLeft = 0;
    setBoardLocked(true);
    dom.pvpClockBox.classList.remove('is-urgent');

    if (unflipIndex !== null && unflipIndex !== undefined) {
      flipCardFaceDown(state.cards[unflipIndex]);
    }

    sound.playTimeout();
    renderPvpHUD();
    showGameToast(`⏰ Hết ${TURN_DURATION}s — Bỏ lượt!`, 'timeout', 2100);
  }

  function openPvpVictoryModal(winner) {
    const isDraw = winner === 'draw';
    const didIWin = winner === pvp.role;

    dom.victoryStars.hidden = true;
    dom.victorySoloStats.hidden = true;
    dom.victoryRecordBanner.hidden = true;
    dom.victoryPvpScore.hidden = false;

    dom.vpHostName.textContent = pvp.hostName;
    dom.vpGuestName.textContent = pvp.guestName;
    dom.vpHostScore.textContent = String(pvp.scores.host);
    dom.vpGuestScore.textContent = String(pvp.scores.guest);
    dom.vpHostSide.classList.toggle('is-winner', winner === 'host' || isDraw);
    dom.vpGuestSide.classList.toggle('is-winner', winner === 'guest' || isDraw);

    if (isDraw) {
      dom.victoryBadge.textContent = 'KẾT QUẢ HÒA';
      dom.victoryTitle.textContent = 'Hòa 5 – 5!';
      dom.victorySubtitle.textContent = 'Trận đấu ngang tài ngang sức! Thử thêm ván tái đấu nhé.';
    } else if (didIWin) {
      dom.victoryBadge.textContent = 'CHIẾN THẮNG ĐỐI KHÁNG';
      dom.victoryTitle.textContent = 'Bạn đã chiến thắng!';
      dom.victorySubtitle.textContent = `Xuất sắc vượt qua đối thủ với tỷ số ${pvp.scores.host} – ${pvp.scores.guest}.`;
    } else {
      dom.victoryBadge.textContent = 'KẾT THÚC TRẬN ĐẤU';
      dom.victoryTitle.textContent = 'Thua cuộc!';
      dom.victorySubtitle.textContent = `Đối thủ thắng với tỷ số ${pvp.scores.host} – ${pvp.scores.guest}. Bấm Tái đấu để phục thù!`;
    }

    dom.btnPlayAgainLabel.textContent = 'Chơi lại (Rematch)';
    openVictoryModal();

    if (didIWin || isDraw) {
      sound.playVictory();
      confetti.launch();
    } else {
      sound.playTimeout();
    }
  }

  /* ------------------------------------------------------------------------
     Unified Card Click Dispatcher (Solo vs PvP)
     ------------------------------------------------------------------------ */
  function onCardInteract(card) {
    if (state.mode === 'solo') {
      handleSoloCardClick(card);
      return;
    }

    // Online PvP mode
    if (!pvp.inMatch || state.isPreviewing || state.isBoardLocked || !pvp.turnActive) return;
    if (pvp.activeTurn !== pvp.role) return;
    if (card.classList.contains('flipped') || card.classList.contains('matched')) return;

    const index = Number(card.dataset.index);
    if (pvp.role === 'host') {
      hostProcessCardClick('host', index);
    } else if (pvp.role === 'guest') {
      // Prevent duplicate click on same already-flipped card while waiting for Host echo
      sendNet({ type: 'CARD_CLICK', index });
    }
  }

  /* ========================================================================
     11. Modal & Lobby Navigation Helpers
     ======================================================================== */
  function showLobbyView(viewName) {
    dom.lobbyViewMenu.hidden = viewName !== 'menu';
    dom.lobbyViewHost.hidden = viewName !== 'host';
    dom.lobbyViewJoin.hidden = viewName !== 'join';
  }

  function openLobbyModal(viewName = 'menu') {
    clearConfetti();
    closeVictoryModal();
    closeDisconnectModal();
    showLobbyView(viewName);
    dom.lobbyModal.classList.add('is-open');
    dom.lobbyModal.setAttribute('aria-hidden', 'false');
  }

  function closeLobbyModal() {
    dom.lobbyModal.classList.remove('is-open');
    dom.lobbyModal.setAttribute('aria-hidden', 'true');
  }

  function openVictoryModal() {
    dom.victoryModal.classList.add('is-open');
    dom.victoryModal.setAttribute('aria-hidden', 'false');
    dom.btnPlayAgain.focus();
  }

  function closeVictoryModal() {
    dom.victoryModal.classList.remove('is-open');
    dom.victoryModal.setAttribute('aria-hidden', 'true');
    clearConfetti();
  }

  function openDisconnectModal() {
    dom.disconnectModal.classList.add('is-open');
    dom.disconnectModal.setAttribute('aria-hidden', 'false');
    dom.btnDisconnectLobby.focus();
  }

  function closeDisconnectModal() {
    dom.disconnectModal.classList.remove('is-open');
    dom.disconnectModal.setAttribute('aria-hidden', 'true');
  }

  function returnToLobbyMenu(notifyOpponent = false) {
    state.gameSessionId += 1;
    clearConfetti();
    clearAllTimers();
    hidePreviewBanner();
    hideGameToast();
    teardownPeer(notifyOpponent);
    switchHudMode('solo');
    state.moves = 0;
    state.elapsedSeconds = 0;
    renderSoloHUD();
    // Keep neat face-down backdrop board behind lobby modal
    mountCards(buildDeckBrands());
    setBoardLocked(true);
    openLobbyModal('menu');
  }

  /* ========================================================================
     12. Event Listeners & Bootstrap
     ======================================================================== */
  // Mode Menu Buttons
  dom.btnModeSolo.addEventListener('click', () => {
    sound.playClick();
    teardownPeer(false);
    initSoloGame();
  });

  dom.btnModeHost.addEventListener('click', () => {
    sound.playClick();
    startHostLobby();
  });

  dom.btnModeJoin.addEventListener('click', () => {
    sound.playClick();
    clearConfetti();
    clearAllTimers();
    hidePreviewBanner();
    hideGameToast();
    teardownPeer(false);
    setJoinLobbyState('', false, '', false);
    showLobbyView('join');
    dom.inputRoomCode.focus();
  });

  // Host Lobby Controls
  dom.inputHostName.addEventListener('input', () => {
    pvp.hostName = sanitizeName(dom.inputHostName.value, 'Người chơi 1');
    try { localStorage.setItem(STORAGE_KEYS.PLAYER_NAME, pvp.hostName); } catch {}
    if (pvp.role === 'host' && pvp.conn && pvp.conn.open) {
      sendNet({ type: 'NAME_UPDATE', name: pvp.hostName });
    }
  });

  dom.btnCopyCode.addEventListener('click', () => {
    if (!pvp.roomCode) return;
    sound.playClick();
    copyToClipboard(pvp.roomCode).then(() => {
      dom.btnCopyCode.textContent = '✓ Đã copy mã';
      dom.btnCopyCode.classList.add('is-copied');
      window.setTimeout(() => {
        dom.btnCopyCode.textContent = '📋 Copy mã';
        dom.btnCopyCode.classList.remove('is-copied');
      }, 1500);
    });
  });

  dom.btnCopyLink.addEventListener('click', () => {
    if (!pvp.roomCode) return;
    sound.playClick();
    copyToClipboard(buildInviteLink(pvp.roomCode)).then(() => {
      dom.btnCopyLink.textContent = '✓ Đã copy link';
      dom.btnCopyLink.classList.add('is-copied');
      window.setTimeout(() => {
        dom.btnCopyLink.textContent = '🔗 Copy link mời';
        dom.btnCopyLink.classList.remove('is-copied');
      }, 1500);
    });
  });

  dom.btnHostBack.addEventListener('click', () => {
    sound.playClick();
    teardownPeer(true);
    showLobbyView('menu');
  });

  dom.btnHostStart.addEventListener('click', () => {
    sound.playClick();
    hostStartMatch();
  });

  // Join Lobby Controls
  dom.inputRoomCode.addEventListener('input', () => {
    dom.inputRoomCode.value = sanitizeRoomCode(dom.inputRoomCode.value);
    dom.joinError.hidden = true;
  });

  dom.inputRoomCode.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitJoinRoom();
    }
  });

  dom.inputGuestName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitJoinRoom();
    }
  });

  dom.inputGuestName.addEventListener('input', () => {
    pvp.guestName = sanitizeName(dom.inputGuestName.value, 'Người chơi 2');
    if (pvp.role === 'guest' && pvp.conn && pvp.conn.open) {
      sendNet({ type: 'NAME_UPDATE', name: pvp.guestName });
    }
  });

  dom.btnJoinBack.addEventListener('click', () => {
    sound.playClick();
    teardownPeer(true);
    setJoinLobbyState('', false, '', false);
    showLobbyView('menu');
  });

  dom.btnJoinSubmit.addEventListener('click', () => {
    sound.playClick();
    submitJoinRoom();
  });

  // Solo HUD Controls
  dom.btnRestart.addEventListener('click', () => {
    sound.playClick();
    initSoloGame();
  });

  dom.btnOpenLobby.addEventListener('click', () => {
    sound.playClick();
    returnToLobbyMenu(false);
  });

  // PvP HUD Controls
  dom.btnLeaveRoom.addEventListener('click', () => {
    sound.playClick();
    returnToLobbyMenu(true);
  });

  // Sound Buttons (both Solo & PvP)
  dom.soundButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      sound.toggleMute();
      renderSoundButtons();
    });
  });

  // Victory Modal Controls (Solo Restart or PvP Synchronized Rematch)
  dom.btnPlayAgain.addEventListener('click', () => {
    sound.playClick();
    if (state.mode === 'solo') {
      initSoloGame();
    } else if (state.mode === 'pvp') {
      clearConfetti();
      if (pvp.role === 'host') {
        hostStartMatch();
      } else {
        dom.btnPlayAgainLabel.textContent = 'Đang bắt đầu ván mới...';
        sendNet({ type: 'REMATCH_REQUEST' });
      }
    }
  });

  dom.btnVictoryLobby.addEventListener('click', () => {
    sound.playClick();
    returnToLobbyMenu(state.mode === 'pvp');
  });

  // Disconnect Modal Control
  dom.btnDisconnectLobby.addEventListener('click', () => {
    sound.playClick();
    returnToLobbyMenu(false);
  });

  window.addEventListener('beforeunload', () => {
    if (pvp.conn && pvp.conn.open) {
      sendNet({ type: 'LEAVE_ROOM' });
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

  // Bootstrap initial board & check ?room=XXXXX invite parameter
  renderSoundButtons();
  renderBestRecord();
  renderSoloHUD();
  mountCards(buildDeckBrands());
  setBoardLocked(true);

  const inviteCode = sanitizeRoomCode(new URLSearchParams(window.location.search).get('room'));
  if (inviteCode.length === ROOM_CODE_LENGTH) {
    dom.inputRoomCode.value = inviteCode;
    openLobbyModal('join');
    setJoinLobbyState(`🔗 Đã điền sẵn mã phòng ${inviteCode}. Bấm "Vào phòng" để tham gia!`, false, '', false);
  } else {
    openLobbyModal('menu');
  }
})();
