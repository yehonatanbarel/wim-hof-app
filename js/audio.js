// Audio: preloading, playback through ONE <audio> element, and a short fade-out.
//
// Why one element: on iOS, an element that was started by a user gesture
// (the "Start" tap) may keep playing new sources later without another gesture.
//
// Silent switch on iPhone: <audio> elements are not muted by it. We also set
// navigator.audioSession.type = 'playback' where supported (Safari 17+).
//
// Fade: element.volume works on Android/desktop. On iOS volume is read-only,
// so there (and only when audioSession exists) we route the element through
// a Web Audio GainNode. Otherwise the music stops without a fade.

export const TRACKS = {
  round1: 'audio/first_round.mp3',
  round2: 'audio/second_round.mp3',
  round3: 'audio/third_round.mp3',
  retention: 'audio/retention_music.mp3',
  recovery: 'audio/fifteen_seconds_breath_hold.mp3',
  end: 'audio/end_of_practice.mp3',
};

const FADE_MS = 400;

export class AudioPlayer {
  constructor(el) {
    this.el = el;
    this.urls = null;       // track key -> blob: URL
    this.current = null;    // key of the track that should be playing (null = none)
    this.wantPlaying = false; // true once play() succeeded and we did not stop it
    this.held = false;      // paused by the app (pause dialog / exit dialog)
    this.pending = null;    // resolver of the promise returned by play()
    this.ctx = null;
    this.gain = null;
    this.useVolume = false;
    this.onInterrupt = null; // called when playback could not start

    el.addEventListener('ended', () => {
      this.wantPlaying = false;
      this.current = null;
      this._resolvePending();
    });
  }

  // Download every file fully and keep it in memory as a Blob.
  async preload() {
    const entries = await Promise.all(
      Object.entries(TRACKS).map(async ([key, url]) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error('Failed to load ' + url);
        const blob = await res.blob();
        return [key, URL.createObjectURL(blob)];
      })
    );
    this.urls = Object.fromEntries(entries);
  }

  // Must be called synchronously inside the "Start" tap handler.
  unlock() {
    if ('audioSession' in navigator) {
      try { navigator.audioSession.type = 'playback'; } catch (e) { /* not supported */ }
    }
    const el = this.el;
    el.volume = 0.5;
    this.useVolume = Math.abs(el.volume - 0.5) < 0.01;
    el.volume = 1;

    if (!this.useVolume && !this.ctx && 'audioSession' in navigator) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) {
        try {
          this.ctx = new AC();
          const source = this.ctx.createMediaElementSource(el);
          this.gain = this.ctx.createGain();
          source.connect(this.gain).connect(this.ctx.destination);
        } catch (e) {
          this.ctx = null;
          this.gain = null;
        }
      }
    }
    this._resumeContext();
  }

  // Play a track from the start. The promise resolves when it ends or is stopped.
  play(key) {
    this._resolvePending();
    const el = this.el;
    this.wantPlaying = false;
    this.current = key;
    this._setLevel(1);
    el.src = this.urls[key];
    const done = new Promise((resolve) => { this.pending = resolve; });
    this._startElement(key);
    return done;
  }

  // App-initiated pause (dialogs, background).
  pause() {
    this.held = true;
    this.wantPlaying = false;
    this.el.pause();
  }

  // Must be called inside a user tap (iOS).
  resume() {
    this.held = false;
    this._resumeContext();
    if (this.current && !this.el.ended) this._startElement(this.current);
  }

  // Fade the current track out, then stop it.
  fadeOut() {
    const el = this.el;
    this.wantPlaying = false;
    this.current = null;
    this._resolvePending();
    return new Promise((resolve) => {
      const finish = () => { el.pause(); this._setLevel(1); resolve(); };
      if (el.paused) { finish(); return; }
      if (this.gain) {
        const g = this.gain.gain;
        const t = this.ctx.currentTime;
        g.cancelScheduledValues(t);
        g.setValueAtTime(g.value, t);
        g.linearRampToValueAtTime(0, t + FADE_MS / 1000);
        setTimeout(finish, FADE_MS);
      } else if (this.useVolume) {
        const start = performance.now();
        const id = setInterval(() => {
          const k = Math.min(1, (performance.now() - start) / FADE_MS);
          el.volume = 1 - k;
          if (k >= 1) { clearInterval(id); finish(); }
        }, 30);
      } else {
        finish();
      }
    });
  }

  // Stop everything immediately (exit / back home).
  stop() {
    this.held = false;
    this.wantPlaying = false;
    this.current = null;
    this.el.pause();
    this._resolvePending();
    this._setLevel(1);
  }

  // 0..1 position inside the current file.
  progress() {
    const d = this.el.duration;
    return d && isFinite(d) ? Math.min(1, this.el.currentTime / d) : 0;
  }

  // True if audio should be playing but the system stopped it (e.g. a phone call).
  isInterrupted() {
    if (!this.wantPlaying) return false;
    if (this.el.paused && !this.el.ended) return true;
    return !!this.ctx && this.ctx.state !== 'running';
  }

  _startElement(key) {
    this.el.play().then(() => {
      if (this.current !== key) return;
      if (this.held) { this.el.pause(); return; }
      this.wantPlaying = true;
    }).catch((err) => {
      if (err && err.name === 'AbortError') return; // source changed meanwhile
      if (this.current === key && !this.held && this.onInterrupt) this.onInterrupt();
    });
  }

  _resumeContext() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  _setLevel(v) {
    if (this.gain) {
      const t = this.ctx.currentTime;
      this.gain.gain.cancelScheduledValues(t);
      this.gain.gain.setValueAtTime(v, t);
    }
    if (this.useVolume) this.el.volume = v;
  }

  _resolvePending() {
    const p = this.pending;
    this.pending = null;
    if (p) p();
  }
}
