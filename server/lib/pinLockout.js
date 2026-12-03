// server/lib/pinLockout.js
//
// Counting wrong PINs, moved out of server.js so it can be tested on its own
// (step 1 of the 3 Dec 2026 audit fixes). The rules are unchanged except one:
// there are now two separate runs of attempts, 'signin' and 'session'
// (audit S4) — see PIN_LANES below. Everything else, including the comments
// carried over from server.js, describes the same behaviour as before.
//
// createPinLockout({ Pin }) → { beginPinAttempt, pinLockRemainingMs,
//   pinLockoutResponse, registerPinFailure, registerPinSuccess,
//   PIN_MAX_ATTEMPTS, PIN_LOCKOUT_MS, PIN_LANES }

function createPinLockout({ Pin }) {
  const PIN_MAX_ATTEMPTS = 5;
  const PIN_LOCKOUT_MS = 10 * 60 * 1000;

  // Two separate runs of attempts (audit S4). 'signin' is a PIN typed by
  // somebody who is not signed in yet — /api/login, /api/pin/verify without a
  // session, staff sign-in. 'session' is a PIN typed inside a session that
  // already belongs to the account — payments, confirming it's you. A stranger
  // can reach only the first, so five wrong guesses at the sign-in door no
  // longer stop the person who is already signed in from paying.
  const PIN_LANES = {
    signin: { count: 'failedAttempts', until: 'lockedUntil' },
    session: { count: 'sessionFailedAttempts', until: 'sessionLockedUntil' },
  };
  const pinLaneOf = (pinRecord) => PIN_LANES[pinRecord && pinRecord.$locals && pinRecord.$locals.pinLane] || PIN_LANES.session;

  // Milliseconds left on an active lockout of this check's run, or 0.
  const pinLockRemainingMs = (pinRecord) => {
    const locals = (pinRecord && pinRecord.$locals) || {};
    const raw = Object.prototype.hasOwnProperty.call(locals, 'laneLockedUntil') ? locals.laneLockedUntil : pinRecord?.lockedUntil;
    const until = raw ? new Date(raw).getTime() : 0;
    const remaining = until - Date.now();
    return remaining > 0 ? remaining : 0;
  };

  // PIN checks for one account run ONE AT A TIME (audit F-05).
  //
  // The lockout used to be read before the compare and written after it, so
  // 20 parallel wrong guesses all read "0 failures" and all got compared. Now
  // each check waits for the previous check on the same account to finish,
  // then reads the lock fresh from the database. Parallel guesses therefore
  // meet the lock after the fifth wrong one, exactly as sequential ones do,
  // while parallel CORRECT PINs (many payments at once) all still go through,
  // just one bcrypt at a time.
  //
  // The queue is per process; the counting itself is atomic in the database,
  // so with more than one server the lock still holds, only a little later.
  // A check that never reports back (an exception between begin and
  // success/failure) frees its place after PIN_QUEUE_HOLD_MS.
  const PIN_QUEUE_HOLD_MS = 10 * 1000;
  const pinQueues = new Map();

  const releasePinTurn = (pinRecord) => {
    const release = pinRecord && pinRecord.$locals && pinRecord.$locals.releasePinTurn;
    if (release) {
      pinRecord.$locals.releasePinTurn = null;
      release();
    }
  };

  // Callers keep their shape:
  //     await beginPinAttempt(pinRecord);
  //     if (pinLockRemainingMs(pinRecord) > 0) -> 423
  const beginPinAttempt = async (pinRecord, lane = 'session') => {
    const key = String(pinRecord.userId || pinRecord._id);
    const previous = pinQueues.get(key) || Promise.resolve();
    let free;
    const mine = new Promise((resolve) => { free = resolve; });
    const tail = previous.then(() => mine);
    pinQueues.set(key, tail);

    await Promise.race([previous, new Promise((resolve) => setTimeout(resolve, PIN_QUEUE_HOLD_MS).unref())]);

    const timer = setTimeout(() => free(), PIN_QUEUE_HOLD_MS);
    timer.unref();
    pinRecord.$locals = pinRecord.$locals || {};
    pinRecord.$locals.pinLane = PIN_LANES[lane] ? lane : 'session';
    const L = pinLaneOf(pinRecord);
    pinRecord.$locals.releasePinTurn = () => {
      clearTimeout(timer);
      free();
      if (pinQueues.get(key) === tail) pinQueues.delete(key);
    };

    // An elapsed lock ends that attempt run.
    const now = new Date();
    await Pin.updateOne(
      { _id: pinRecord._id, [L.until]: { $ne: null, $lte: now } },
      { $set: { [L.until]: null, [L.count]: 0 } }
    );

    // Read fresh: an earlier check in the queue may have just locked it, or
    // the PIN may have just been changed.
    const fresh = await Pin.findById(pinRecord._id).select('pinHash failedAttempts lockedUntil sessionFailedAttempts sessionLockedUntil').lean();
    pinRecord.$locals.laneLockedUntil = null;
    if (fresh) {
      pinRecord.$locals.pinFresh = fresh;
      if (fresh.pinHash && fresh.pinHash !== pinRecord.pinHash) pinRecord.pinHash = fresh.pinHash;
      const until = fresh[L.until];
      if (until && new Date(until).getTime() > Date.now()) {
        pinRecord.$locals.laneLockedUntil = until;
        // Refused without a compare, so this check is over.
        releasePinTurn(pinRecord);
      }
    }
    return pinRecord;
  };

  // The 423 body every locked-out route answers with. One shape, one wording,
  // and — unlike the four hand-written copies it replaces — it actually tells
  // the person how long to wait instead of "please try again later".
  const pinLockoutResponse = (pinRecord) => {
    const retryAfterSeconds = Math.ceil(pinLockRemainingMs(pinRecord) / 1000);
    const minutes = Math.ceil(retryAfterSeconds / 60);

    const locals = (pinRecord && pinRecord.$locals) || {};
    return {
      status: 423,
      retryAfterSeconds,
      lockedUntil: Object.prototype.hasOwnProperty.call(locals, 'laneLockedUntil') ? locals.laneLockedUntil : pinRecord.lockedUntil,
      message:
        `Too many incorrect PIN attempts. Your PIN is paused for ` +
        `${minutes} more minute${minutes === 1 ? '' : 's'}. Try again after that.`,
    };
  };

  // Records one wrong PIN, atomically, and locks the account if that was the
  // fifth in this run. Returns what the caller should tell the person.
  const registerPinFailure = async (pinRecord) => {
    try {
      const L = pinLaneOf(pinRecord);
      const doc = await Pin.findOneAndUpdate(
        { _id: pinRecord._id },
        { $inc: { [L.count]: 1 } },
        { returnDocument: 'after' }
      ).lean();
      const count = doc ? Number(doc[L.count]) || 0 : PIN_MAX_ATTEMPTS;
      const lockedNow = count >= PIN_MAX_ATTEMPTS;
      if (lockedNow) {
        const lockedUntil = new Date(Date.now() + PIN_LOCKOUT_MS);
        await Pin.updateOne({ _id: pinRecord._id, [L.until]: null }, { $set: { [L.until]: lockedUntil } });
        pinRecord.$locals = pinRecord.$locals || {};
        pinRecord.$locals.laneLockedUntil = lockedUntil;
      }

      const attemptsRemaining = Math.max(0, PIN_MAX_ATTEMPTS - count);

      return {
        lockedNow,
        attemptsRemaining,
        retryAfterSeconds: lockedNow ? Math.ceil(PIN_LOCKOUT_MS / 1000) : 0,
        // The count is stated because a silent "Invalid PIN." five times over is
        // how somebody walks into a lockout without ever being warned.
        message: lockedNow
          ? `Invalid PIN. That was ${PIN_MAX_ATTEMPTS} incorrect attempts, so this account is ` +
            `locked for ${Math.round(PIN_LOCKOUT_MS / 60000)} minutes.`
          : `Invalid PIN. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} left ` +
            `before this account is locked for ${Math.round(PIN_LOCKOUT_MS / 60000)} minutes.`,
      };
    } finally {
      releasePinTurn(pinRecord);
    }
  };

  // Clears the attempt run after a correct PIN, in one database step.
  const registerPinSuccess = async (pinRecord) => {
    try {
      await Pin.updateOne(
        { _id: pinRecord._id },
        // A correct PIN ends both runs: whoever typed it knows the PIN.
        { $set: { failedAttempts: 0, lockedUntil: null, sessionFailedAttempts: 0, sessionLockedUntil: null, lastVerifiedAt: new Date() } }
      );
    } finally {
      releasePinTurn(pinRecord);
    }
  };


  return { beginPinAttempt, pinLockRemainingMs, pinLockoutResponse, registerPinFailure, registerPinSuccess, PIN_MAX_ATTEMPTS, PIN_LOCKOUT_MS, PIN_LANES };
}

module.exports = { createPinLockout };
