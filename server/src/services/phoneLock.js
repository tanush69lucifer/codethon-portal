// Phone lock: the candidate scans a QR in the lobby with the Codezis Lock app, the app
// pins itself (Android lock task / iOS Guided Access) and sends a heartbeat. The web test
// only starts once the phone reports "locked", and an unlock during the test is a strike.
//
// The contest setting proctoring.phoneLock decides the rule:
//   OFF       no phone step.
//   OPTIONAL  no phone is fine (candidate taps "I don't have a phone"), but a paired phone
//             must stay locked.
//   REQUIRED  the test starts only with a locked phone.

const crypto = require('crypto');

const PAIR_TTL_MS = 10 * 60_000; // QR is valid for 10 minutes
const SILENT_AFTER_MS = 20_000; // no heartbeat for this long = phone off / app killed
const BEAT_MS = 5_000; // what the app is told to use

const newToken = (bytes = 24) => crypto.randomBytes(bytes).toString('base64url');
const hash = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');

/** Current phone state for an attempt. */
function phoneState(attempt, mode, now = Date.now()) {
  if (!mode || mode === 'OFF') return 'OFF';
  const p = attempt.phone || {};
  if (p.skipped) return 'SKIPPED';
  if (!p.pairedAt) return p.pairHash && new Date(p.pairExpiresAt).getTime() > now ? 'WAITING' : 'NONE';
  if (p.releasedAt) return 'RELEASED';
  if (!p.lastBeatAt || now - new Date(p.lastBeatAt).getTime() > SILENT_AFTER_MS) return 'SILENT';
  return p.locked ? 'LOCKED' : 'UNLOCKED';
}

/** May the candidate start / keep working, as far as the phone rule goes? */
function phoneOk(state, mode) {
  if (!mode || mode === 'OFF') return true;
  if (state === 'LOCKED' || state === 'RELEASED') return true;
  if (mode === 'OPTIONAL') return state === 'SKIPPED';
  return false;
}

/**
 * Should the app let go of the phone? A LOCKED attempt (auto-locked for violations)
 * keeps the phone locked: the organiser may unlock the attempt and the candidate
 * carries on. Only submit, time-up, contest end or the organiser's "Free phone" release it.
 */
function shouldRelease(attempt, mode, now = Date.now(), graceMs = 0, contestEndAt = null) {
  if (!mode || mode === 'OFF') return true;
  if (attempt.phone?.releasedAt) return true;
  if (attempt.status === 'SUBMITTED') return true;
  if (attempt.status === 'IN_PROGRESS' && attempt.deadlineAt && now > new Date(attempt.deadlineAt).getTime() + graceMs) return true;
  // Paired but never started (or window over): don't keep a phone locked forever.
  if (contestEndAt && now > new Date(contestEndAt).getTime() + graceMs) return true;
  return false;
}

/**
 * phoneOk for a live attempt. Someone who started before the organiser switched phone
 * lock on has no phone at all; they keep going instead of being frozen mid-test.
 */
function attemptPhoneOk(attempt, state, mode) {
  if (attempt.status !== 'NOT_STARTED' && (state === 'NONE' || state === 'WAITING')) return true;
  return phoneOk(state, mode);
}

module.exports = { PAIR_TTL_MS, SILENT_AFTER_MS, BEAT_MS, newToken, hash, phoneState, phoneOk, attemptPhoneOk, shouldRelease };
