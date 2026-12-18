// lib/leader.js — exactly one copy of the server runs the background jobs.
//
// A lease in the database (models/Lease.js): the holder renews it every
// RENEW_MS; it lasts TTL_MS. If the holder stops (a crash, a deploy), the
// lease runs out and the next copy to try takes it — within TTL_MS.
// With MULTI_INSTANCE off (one copy), this copy is always the leader and the
// database is never touched.
const instance = require('./instance');

const TTL_MS = 30 * 1000;
const RENEW_MS = 10 * 1000;

let leading = false;
let started = false;
let timer = null;

async function tryLead(Lease, name = 'jobs', now = () => Date.now(), id = instance.ID) {
  const t = now();
  try {
    // Take it if it's ours or has run out; otherwise leave it.
    const r = await Lease.findOneAndUpdate(
      { name, $or: [{ holder: id }, { until: { $lt: new Date(t) } }] },
      { $set: { holder: id, until: new Date(t + TTL_MS) } },
      { upsert: true, returnDocument: 'after' }
    );
    leading = Boolean(r && r.holder === id);
  } catch (e) {
    // A duplicate key here means another copy holds a live lease.
    leading = false;
  }
  return leading;
}

function start(Lease) {
  if (started || !instance.enabled()) return;
  started = true;
  const tick = () => { tryLead(Lease).catch(() => { leading = false; }); };
  tick();
  timer = setInterval(tick, RENEW_MS);
  if (timer.unref) timer.unref();
}

// Should this copy run a background job right now?
const isLeader = () => (instance.enabled() ? leading : true);

async function stop(Lease, name = 'jobs') {
  if (timer) clearInterval(timer);
  // Hand it over at once on a clean stop, so the next copy needn't wait.
  if (leading && Lease) await Lease.updateOne({ name, holder: instance.ID }, { $set: { until: new Date(0) } }).catch(() => {});
  leading = false;
}

module.exports = { start, stop, isLeader, tryLead, TTL_MS, RENEW_MS };
