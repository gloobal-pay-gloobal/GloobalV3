// lib/liveBus.js — live events reach a person whichever copy they're on.
//
// Each copy of the server keeps its own phones' live sockets. An event for
// a person (a Helloo message, a call's handshake, typing) is delivered to
// the sockets on this copy at once, and also written to LiveEvent; the
// other copies watch that collection and deliver it to the sockets they
// hold. Events are gone after a minute — they are a nudge to the phone,
// never the record (messages live in their own collections, and a phone
// that reconnects reloads what it missed).
//
// Watching: a MongoDB change stream (Atlas supports it), falling back to
// asking every POLL_MS if the database can't stream.
// With MULTI_INSTANCE off (one copy), nothing is written or watched.
const instance = require('./instance');

const POLL_MS = 700;

function createLiveBus({ LiveEvent, deliver, enabled = instance.enabled(), id = instance.ID }) {
  let stream = null;
  let poll = null;
  let last = new Date();

  function publish(to, event) {
    if (!enabled) return;
    LiveEvent.create({ to: String(to), event, from: id, at: new Date() }).catch(() => { /* a nudge, not the record */ });
  }
  const take = (doc) => {
    if (!doc || doc.from === id) return;
    if (doc.at && doc.at > last) last = doc.at;
    try { deliver(doc.to, doc.event); } catch (e) { /* that socket is gone */ }
  };
  function startPolling() {
    if (poll) return;
    poll = setInterval(async () => {
      try {
        const rows = await LiveEvent.find({ at: { $gt: last }, from: { $ne: id } }).sort({ at: 1 }).limit(500).lean();
        for (const r of rows) take(r);
      } catch (e) { /* next time */ }
    }, POLL_MS);
    if (poll.unref) poll.unref();
  }
  function start() {
    if (!enabled || stream || poll) return;
    try {
      stream = LiveEvent.watch([{ $match: { operationType: 'insert' } }]);
      stream.on('change', (c) => take(c.fullDocument));
      stream.on('error', () => { try { stream.close(); } catch (e) { /* closed */ } stream = null; startPolling(); });
    } catch (e) {
      stream = null;
      startPolling();
    }
  }
  function stop() {
    if (stream) { try { stream.close(); } catch (e) { /* closed */ } stream = null; }
    if (poll) { clearInterval(poll); poll = null; }
  }
  return { publish, start, stop, enabled };
}

module.exports = { createLiveBus, POLL_MS };
