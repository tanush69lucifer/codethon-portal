// Codezis Lock companion app API. Mounted at /api/phone. No JWT: the app proves itself
// with the one-time QR token (pair) and then a long random secret (beat).
const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { z } = require('zod');
const config = require('../config');
const Attempt = require('../models/Attempt');
const Contest = require('../models/Contest');
const User = require('../models/User');
const ProctorEvent = require('../models/ProctorEvent');
const { ApiError, asyncHandler, send, validate } = require('../utils/http');
const phoneLock = require('../services/phoneLock');

// Phones have their own limit (keyed by their secret), so a whole school on one Wi-Fi
// IP never trips the shared per-IP ceiling. A healthy phone sends ~12 beats a minute.
router.use(
  '/beat',
  rateLimit({
    windowMs: 60_000,
    limit: 40,
    standardHeaders: false,
    legacyHeaders: false,
    keyGenerator: (req) => `phone:${String(req.headers.authorization || 'none').slice(-40)}`,
    handler: (req, res) => res.status(429).json({ ok: false, error: { code: 'RATE_LIMITED', message: 'Too many heartbeats' } }),
  })
);
// Per IP, but generous: a whole lab pairs at once from one Wi-Fi. QR tokens are
// 24 random bytes, so guessing is pointless anyway; this only stops floods.
router.use(
  '/pair',
  rateLimit({ windowMs: 60_000, limit: 1000, standardHeaders: false, legacyHeaders: false })
);

// 500 phones x 12 beats/min would otherwise re-read the contest 6000 times a minute.
const contestCache = new Map(); // id -> { doc, exp }
async function phoneContest(id) {
  const key = String(id);
  const hit = contestCache.get(key);
  if (hit && hit.exp > Date.now()) return hit.doc;
  const doc = await Contest.findById(id).select('proctoring.phoneLock endAt').lean();
  contestCache.set(key, { doc, exp: Date.now() + 10_000 });
  if (contestCache.size > 500) contestCache.clear();
  return doc;
}

const graceMs = () => (config.limits?.submitGraceSec || 0) * 1000;

router.post(
  '/pair',
  validate(
    z.object({
      token: z.string().min(16).max(100),
      platform: z.enum(['android', 'ios']),
      model: z.string().max(80).optional(),
    })
  ),
  asyncHandler(async (req, res) => {
    const now = new Date();
    const secret = phoneLock.newToken(32);
    // Atomic: the same QR can only pair one phone.
    const attempt = await Attempt.findOneAndUpdate(
      { 'phone.pairHash': phoneLock.hash(req.body.token), 'phone.pairExpiresAt': { $gt: now }, 'phone.pairedAt': null },
      {
        $set: {
          'phone.pairHash': '',
          'phone.secretHash': phoneLock.hash(secret),
          'phone.platform': req.body.platform,
          'phone.model': req.body.model || '',
          'phone.pairedAt': now,
          'phone.lastBeatAt': now,
          'phone.locked': false,
        },
      },
      { new: true }
    ).lean();
    if (!attempt) throw new ApiError(404, 'QR_INVALID', 'This QR code has expired or was already used. Show a new one on the laptop.');
    const [contest, user] = await Promise.all([
      Contest.findById(attempt.contestId).select('title').lean(),
      User.findById(attempt.userId).select('name').lean(),
    ]);
    send(res, {
      secret,
      beatMs: phoneLock.BEAT_MS,
      contest: contest?.title || 'Codezis',
      candidate: user?.name || '',
    });
  })
);

// Heartbeat from the app: { locked } -> { release, status }.
router.post(
  '/beat',
  validate(z.object({ locked: z.boolean() })),
  asyncHandler(async (req, res) => {
    const m = /^Phone (\S{20,})$/.exec(req.headers.authorization || '');
    if (!m) throw new ApiError(401, 'NO_SECRET', 'Missing phone secret');
    const attempt = await Attempt.findOne({ 'phone.secretHash': phoneLock.hash(m[1]) })
      .select('contestId userId status deadlineAt phone')
      .lean();
    if (!attempt) throw new ApiError(401, 'BAD_SECRET', 'This phone is no longer paired');
    const contest = await phoneContest(attempt.contestId);
    const mode = contest?.proctoring?.phoneLock;
    const now = Date.now();

    const release = phoneLock.shouldRelease(attempt, mode, now, graceMs(), contest?.endAt);
    const wasLocked = Boolean(attempt.phone.locked);
    await Attempt.updateOne(
      { _id: attempt._id },
      {
        $set: {
          'phone.lastBeatAt': new Date(now),
          'phone.locked': req.body.locked,
          'phone.silentReportedAt': null, // phone is back: a later silence counts again
          ...(release && !attempt.phone.releasedAt ? { 'phone.releasedAt': new Date(now) } : {}),
        },
      }
    );

    // Unpinned / Guided Access turned off while the test is running = a counted strike.
    if (wasLocked && !req.body.locked && !release && attempt.status === 'IN_PROGRESS') {
      await ProctorEvent.create({
        contestId: attempt.contestId,
        attemptId: attempt._id,
        userId: attempt.userId,
        code: 'PHONE_UNLOCKED',
        severity: 'HIGH',
        counted: true,
        at: new Date(now),
        meta: { platform: attempt.phone.platform },
      });
      await Attempt.updateOne({ _id: attempt._id }, { $inc: { violations: 1, eventCount: 1 } });
    }
    send(res, { release, status: attempt.status, deadlineAt: attempt.deadlineAt || null, beatMs: phoneLock.BEAT_MS });
  })
);

module.exports = router;
