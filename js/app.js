// App shell: screens, dialogs, double-tap detection, wake lock, background handling.
import { AudioPlayer } from './audio.js';
import { Practice, formatTime } from './practice.js';

const $ = (id) => document.getElementById(id);

const screens = {
  home: $('screen-home'),
  breathing: $('screen-breathing'),
  hold: $('screen-hold'),
  recovery: $('screen-recovery'),
  summary: $('screen-summary'),
};
const PRACTICE_SCREENS = ['breathing', 'hold', 'recovery'];

const startBtn = $('start-btn');
const loadError = $('load-error');
const roundLabel = $('round-label');
const holdTimer = $('hold-timer');
const recoveryRing = $('recovery-ring');
const exitDialog = $('exit-dialog');
const pauseDialog = $('pause-dialog');

function showScreen(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
  $('practice-bar').hidden = !PRACTICE_SCREENS.includes(name);
}

// ---------- Wake lock (no permission needed; silently skipped if unsupported) ----------
let wakeLock = null;
let wakeLockPending = false;

async function keepAwake() {
  if (!('wakeLock' in navigator) || wakeLock || wakeLockPending) return;
  wakeLockPending = true;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch (e) {
    wakeLock = null;
  } finally {
    wakeLockPending = false;
  }
}

function allowSleep() {
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
}

// ---------- Double tap (pointer events; no dblclick, no zoom) ----------
const DOUBLE_TAP_MS = 400;
const DOUBLE_TAP_DIST = 60;

function createDoubleTap(el, onDouble) {
  let last = null;
  const tap = (x, y) => {
    const now = performance.now();
    if (last && now - last.t <= DOUBLE_TAP_MS && Math.hypot(x - last.x, y - last.y) <= DOUBLE_TAP_DIST) {
      last = null;
      onDouble();
    } else {
      last = { t: now, x, y };
    }
  };
  el.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return; // ignore extra fingers
    tap(e.clientX, e.clientY);
  });
  // Keyboard (Enter/Space twice) for accessibility: click with detail 0 = not a pointer.
  el.addEventListener('click', (e) => {
    if (e.detail === 0) tap(0, 0);
  });
  return { reset: () => { last = null; } };
}

// ---------- Engine wiring ----------
const audio = new AudioPlayer($('player'));

const practice = new Practice(audio, {
  phase(name) {
    showScreen(name);
    if (name === 'hold') {
      holdTap.reset();
      holdTimer.textContent = '0:00';
    } else if (name === 'recovery') {
      recoveryRing.setAttribute('stroke-dashoffset', '1');
    }
  },
  round(n) {
    roundLabel.textContent = 'סבב ' + n + ' מתוך 3';
  },
  holdTime(text) {
    if (holdTimer.textContent !== text) holdTimer.textContent = text;
  },
  recoveryProgress(p) {
    recoveryRing.setAttribute('stroke-dashoffset', String(1 - p));
  },
  interrupted() {
    pauseWithDialog();
  },
  finished(times) {
    closeDialogs();
    times.forEach((ms, i) => {
      $('summary-' + (i + 1)).querySelector('.summary-time').textContent = formatTime(ms);
    });
    const longest = times.indexOf(Math.max(...times));
    [1, 2, 3].forEach((n) => $('summary-' + n).classList.toggle('is-longest', n === longest + 1));
    showScreen('summary');
  },
  ended() {
    allowSleep();
  },
});

const holdTap = createDoubleTap($('hold-area'), () => practice.doubleTap());

// ---------- Home / loading ----------
async function loadAudio() {
  startBtn.disabled = true;
  startBtn.textContent = 'טוען...';
  loadError.hidden = true;
  try {
    await audio.preload();
    startBtn.dataset.state = 'ready';
    startBtn.textContent = 'התחל';
  } catch (e) {
    startBtn.dataset.state = 'error';
    startBtn.textContent = 'נסה שוב';
    loadError.hidden = false;
  }
  startBtn.disabled = false;
}

startBtn.addEventListener('click', () => {
  if (startBtn.dataset.state !== 'ready') { loadAudio(); return; }
  // Everything below runs synchronously inside the tap (iOS audio rule).
  audio.unlock();
  practice.start();
  keepAwake();
});

$('home-btn').addEventListener('click', () => {
  practice.abort();
  allowSleep();
  showScreen('home');
});

// ---------- Exit / pause dialogs ----------
function closeDialogs() {
  if (exitDialog.open) exitDialog.close();
  if (pauseDialog.open) pauseDialog.close();
}

function pauseWithDialog() {
  if (!practice.active) return;
  practice.pause();
  if (!exitDialog.open && !pauseDialog.open) pauseDialog.showModal();
}

function continuePractice() {
  closeDialogs();
  practice.resume();
  keepAwake();
}

function exitPractice() {
  closeDialogs();
  practice.abort();
  allowSleep();
  showScreen('home');
}

$('exit-btn').addEventListener('click', () => {
  if (!practice.active) return;
  practice.pause();
  exitDialog.showModal();
});
$('exit-continue').addEventListener('click', continuePractice);
$('exit-confirm').addEventListener('click', exitPractice);
$('pause-continue').addEventListener('click', continuePractice);
$('pause-exit').addEventListener('click', exitPractice);

// Esc: on the exit dialog it means "continue"; the pause dialog needs an explicit choice.
exitDialog.addEventListener('cancel', (e) => { e.preventDefault(); continuePractice(); });
pauseDialog.addEventListener('cancel', (e) => { e.preventDefault(); });

// App goes to the background (call, lock button, app switch): pause everything.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden' && practice.active && !practice.paused) {
    pauseWithDialog();
  }
});

showScreen('home');
loadAudio();
