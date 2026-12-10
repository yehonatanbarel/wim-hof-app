// Local data: exactly two values, under fixed keys. Nothing else is ever stored.
// Every localStorage access is wrapped: if storage is unavailable (private mode,
// blocked, quota), the app keeps working with in-memory values for this session.

const KEY_COUNT = 'neshima.completedCount';
const KEY_SAFETY = 'neshima.safetySeen';

const memory = { count: 0, safetySeen: false };

function read(key) {
  try {
    return window.localStorage.getItem(key);
  } catch (e) {
    return null;
  }
}

function write(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch (e) {
    // Not saved; the in-memory value still applies for this session.
  }
}

function remove(key) {
  try {
    window.localStorage.removeItem(key);
  } catch (e) {
    // Nothing to do.
  }
}

// Only a plain non-negative integer is accepted; anything else counts as 0.
function parseCount(raw) {
  if (typeof raw !== 'string' || !/^\d{1,15}$/.test(raw)) return 0;
  const n = Number(raw);
  return Number.isSafeInteger(n) ? n : 0;
}

export function getCount() {
  return Math.max(memory.count, parseCount(read(KEY_COUNT)));
}

export function incrementCount() {
  const next = getCount() + 1;
  memory.count = next;
  write(KEY_COUNT, String(next));
  return next;
}

export function isSafetySeen() {
  return memory.safetySeen || read(KEY_SAFETY) === '1';
}

export function markSafetySeen() {
  memory.safetySeen = true;
  write(KEY_SAFETY, '1');
}

export function clearAll() {
  memory.count = 0;
  memory.safetySeen = false;
  remove(KEY_COUNT);
  remove(KEY_SAFETY);
}
