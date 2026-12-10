// App shell: screens, dialogs, double-tap detection, wake lock, background handling.
import { AudioPlayer } from './audio.js';
import { Practice, formatTime } from './practice.js';
import * as store from './storage.js';

const $ = (id) => document.getElementById(id);

const screens = {
  safety: $('screen-safety'),
  home: $('screen-home'),
  breathing: $('screen-breathing'),
  hold: $('screen-hold'),
  recovery: $('screen-recovery'),
  summary: $('screen-summary'),
};
const PRACTICE_SCREENS = ['breathing', 'hold', 'recovery'];

const startWrap = $('start-wrap');
const startBtn = $('start-btn');
const loadError = $('load-error');
const roundLabel = $('round-label');
const holdTimer = $('hold-timer');
const recoveryRing = $('recovery-ring');
const exitDialog = $('exit-dialog');
const pauseDialog = $('pause-dialog');
const deleteDialog = $('delete-dialog');
let runCounted = false; // true once the current run was added to the practice count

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

// ---------- Hold → recovery: keep the "tap received" look + ripple on screen briefly ----------
// Visual only: the timer already stopped and the audio moves on at once.
const RIPPLE_MS = 900;
let tapAt = 0;          // performance.now() of the accepted double tap, 0 = none
let revealTimer = null; // pending switch to the recovery screen

function cancelReveal() {
  clearTimeout(revealTimer);
  revealTimer = null;
  tapAt = 0;
}

// Pause / exit dialog during the ripple: drop the delay and show the real screen now.
function flushReveal() {
  if (revealTimer) {
    cancelReveal();
    showScreen('recovery');
  }
}

// ---------- Engine wiring ----------
const audio = new AudioPlayer($('player'));

const practice = new Practice(audio, {
  phase(name) {
    if (name === 'hold') {
      cancelReveal();
      holdTap.reset();
      holdTimer.textContent = '0:00';
      screens.hold.classList.remove('is-tapped');
      showScreen('hold');
    } else if (name === 'recovery') {
      recoveryRing.setAttribute('stroke-dashoffset', '1');
      const wait = tapAt ? RIPPLE_MS - (performance.now() - tapAt) : 0;
      cancelReveal();
      if (wait > 0 && !practice.paused) {
        revealTimer = setTimeout(() => { revealTimer = null; showScreen('recovery'); }, wait);
      } else {
        showScreen('recovery');
      }
    } else {
      cancelReveal();
      showScreen(name);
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
    cancelReveal();
    closeDialogs();
    // The one moment a practice counts: summary reached after round 3's 15 s hold.
    // `runCounted` is reset only by a new "Start", so one run can never count twice.
    if (!runCounted) {
      runCounted = true;
      store.incrementCount();
      renderCount();
    }
    times.forEach((ms, i) => {
      $('summary-' + (i + 1)).querySelector('.summary-time').textContent = formatTime(ms);
    });
    // Compare whole seconds, as displayed; on a tie the earliest round wins.
    const secs = times.map((ms) => Math.floor(ms / 1000));
    const longest = secs.indexOf(Math.max(...secs));
    [1, 2, 3].forEach((n) => $('summary-' + n).classList.toggle('is-longest', n === longest + 1));
    showScreen('summary');
  },
  ended() {
    allowSleep();
  },
});

const holdTap = createDoubleTap($('hold-area'), () => {
  if (!practice.doubleTap()) return;
  tapAt = performance.now();
  screens.hold.classList.add('is-tapped');
});

// ---------- Home / loading ----------
function setLoadState(state, label) {
  startWrap.dataset.state = state;   // drives the rings / spinner in CSS
  startBtn.dataset.state = state;
  startBtn.textContent = label;
  const loading = state === 'loading';
  startBtn.disabled = loading;
  startBtn.setAttribute('aria-busy', String(loading));
  loadError.hidden = state !== 'error';
}

async function loadAudio() {
  setLoadState('loading', 'טוען...');
  try {
    await audio.preload();
    setLoadState('ready', 'התחל');
  } catch (e) {
    setLoadState('error', 'נסה שוב');
  }
}

startBtn.addEventListener('click', () => {
  if (startBtn.dataset.state !== 'ready') { loadAudio(); return; }
  // Everything below runs synchronously inside the tap (iOS audio rule).
  audio.unlock();
  runCounted = false;
  practice.start();
  keepAwake();
});

$('home-btn').addEventListener('click', () => {
  cancelReveal();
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
  flushReveal();
  if (!exitDialog.open && !pauseDialog.open) pauseDialog.showModal();
}

function continuePractice() {
  closeDialogs();
  practice.resume();
  keepAwake();
}

function exitPractice() {
  cancelReveal();
  closeDialogs();
  practice.abort();
  allowSleep();
  showScreen('home');
}

$('exit-btn').addEventListener('click', () => {
  if (!practice.active) return;
  practice.pause();
  flushReveal();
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

// ---------- Safety screen, practice count, delete data ----------

function renderCount() {
  const n = store.getCount();
  $('practice-count').hidden = n === 0;
  $('practice-count-num').hidden = n === 1;
  $('practice-count-num').textContent = String(n);
  $('practice-count-text').textContent = n === 1 ? 'תרגול אחד הושלם' : ' תרגולים הושלמו';
}

$('safety-ok').addEventListener('click', () => {
  store.markSafetySeen();
  showScreen('home');
});

$('delete-btn').addEventListener('click', () => {
  if (!deleteDialog.open) deleteDialog.showModal();
});
$('delete-cancel').addEventListener('click', () => deleteDialog.close());
$('delete-confirm').addEventListener('click', () => {
  deleteDialog.close();
  store.clearAll();
  renderCount();
  showScreen('safety');
});
// Esc on the delete dialog = cancel (the browser's default close, no change).

// ---------- Service worker (offline + updates) ----------
// A new version (see VERSION in sw.js) downloads in the background and waits.
// It is switched on only here, right after the app opens, and only while the home or
// safety screen is showing: then the page reloads once. Never during a practice.
// (A practice does not need the cache anyway: all audio is already in memory as blobs.)
let updating = false;

function canUpdateNow() {
  return !practice.active && (!screens.home.hidden || !screens.safety.hidden);
}

async function setUpServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (updating && canUpdateNow()) location.reload();
    });
    // Only a version that was already waiting when the app opened is switched on now.
    if (reg.waiting && navigator.serviceWorker.controller && canUpdateNow()) {
      updating = true;
      reg.waiting.postMessage('skip-waiting');
    }
  } catch (e) {
    // No service worker (e.g. plain http on a phone): the app works online as before.
  }
}

renderCount();
showScreen(store.isSafetySeen() ? 'home' : 'safety');
loadAudio(); // preloads in the background, also while the safety screen is shown
setUpServiceWorker();
