// The practice engine: a fixed sequence of audio files + one hold timer.
// It does not count breaths and does not sync anything to a rhythm.

const ROUNDS = 3;
const ROUND_TRACKS = ['round1', 'round2', 'round3'];
const TICK_MS = 100;

export function formatTime(ms) {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

export class Practice {
  // ui: { phase(name), round(n), holdTime(text), recoveryProgress(p),
  //       interrupted(), finished(timesMs[]), ended() }
  constructor(audio, ui) {
    this.audio = audio;
    this.ui = ui;
    this.gen = 0;          // bumped on start/abort; stale async steps check it and stop
    this.active = false;
    this.paused = false;
    this.phase = null;
    this.times = [];
    this.tapResolve = null;
    this.resumeWaiters = [];
    this.ticker = null;
    // Hold timer, based on real time (performance.now), excluding paused time.
    this.holdAccMs = 0;
    this.holdSegStart = 0;
    this.holdRunning = false;

    audio.onInterrupt = () => {
      if (this.active && !this.paused) this.ui.interrupted();
    };
  }

  // Call synchronously inside the "Start" tap: the first play() must happen in the gesture.
  start() {
    this.gen++;
    this.active = true;
    this.paused = false;
    this.times = [];
    this.ticker = setInterval(() => this._tick(), TICK_MS);
    this._run(this.gen);
  }

  pause() {
    if (!this.active || this.paused) return;
    this.paused = true;
    if (this.holdRunning) this.holdAccMs += performance.now() - this.holdSegStart;
    this.audio.pause();
  }

  // Call inside a user tap (iOS needs a gesture to restart audio).
  resume() {
    if (!this.active || !this.paused) return;
    this.paused = false;
    if (this.holdRunning) this.holdSegStart = performance.now();
    this.audio.resume();
    this._releaseWaiters();
  }

  abort() {
    this.gen++;
    this._cleanup();
    this.audio.stop();
  }

  // Called by the double-tap detector. Returns true if the tap ended the hold.
  doubleTap() {
    if (this.phase !== 'hold' || this.paused || !this.tapResolve) return false;
    this.times.push(this._holdElapsed()); // stop the clock at the tap itself
    this.holdRunning = false;
    const resolve = this.tapResolve;
    this.tapResolve = null;
    resolve();
    return true;
  }

  async _run(gen) {
    for (let round = 1; round <= ROUNDS; round++) {
      this.ui.round(round);

      // 1. Breathing file, to the end.
      this._setPhase('breathing');
      if (!(await this._track(ROUND_TRACKS[round - 1], gen))) return;

      // 2. Hold: music + timer counting up, until a double tap.
      if (!(await this._whenNotPaused(gen))) return;
      this._setPhase('hold');
      this.holdAccMs = 0;
      this.holdSegStart = performance.now();
      this.holdRunning = true;
      this.audio.play('retention'); // no loop: if it ends, the timer keeps going in silence
      await new Promise((resolve) => { this.tapResolve = resolve; });
      if (gen !== this.gen) return;

      // 3. Short fade, then the deep-breath + 15 s hold file, to the end.
      await this.audio.fadeOut();
      if (gen !== this.gen) return;
      this._setPhase('recovery');
      if (!(await this._track('recovery', gen))) return;
    }

    const times = this.times.slice();
    this._cleanup();
    this.ui.finished(times);
    await this.audio.play('end');
    if (gen !== this.gen) return;
    this.ui.ended();
  }

  // Play a file to its end. Returns false if the practice was aborted meanwhile.
  async _track(key, gen) {
    if (this.paused && !(await this._whenNotPaused(gen))) return false;
    await this.audio.play(key);
    return gen === this.gen;
  }

  // Resolves immediately when not paused (keeps the first play() inside the tap).
  _whenNotPaused(gen) {
    if (!this.paused) return Promise.resolve(gen === this.gen);
    return new Promise((resolve) => {
      this.resumeWaiters.push(() => resolve(gen === this.gen));
    });
  }

  _releaseWaiters() {
    const waiters = this.resumeWaiters;
    this.resumeWaiters = [];
    waiters.forEach((w) => w());
  }

  _setPhase(name) {
    this.phase = name;
    this.ui.phase(name);
  }

  _holdElapsed() {
    let ms = this.holdAccMs;
    if (this.holdRunning && !this.paused) ms += performance.now() - this.holdSegStart;
    return ms;
  }

  _tick() {
    if (!this.active) return;
    if (!this.paused && this.audio.isInterrupted()) {
      this.ui.interrupted();
      return;
    }
    if (this.phase === 'hold' && this.holdRunning) {
      this.ui.holdTime(formatTime(this._holdElapsed()));
    } else if (this.phase === 'recovery') {
      this.ui.recoveryProgress(this.audio.progress());
    }
  }

  _cleanup() {
    this.active = false;
    this.paused = false;
    this.phase = null;
    this.holdRunning = false;
    this.tapResolve = null;
    clearInterval(this.ticker);
    this.ticker = null;
    this._releaseWaiters();
  }
}
