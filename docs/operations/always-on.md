# Always on: running more than one copy of the server

GLOOBAL moves money for people in every time zone, so there is no quiet
hour. Step 1 is never depending on one machine.

## What the code does (update 104)

- **Live events between copies** (`server/lib/liveBus.js`): a Helloo message,
  a call's handshake or "typing" reaches a phone whichever copy it is
  connected to. Events pass through the `liveevents` collection (gone after
  a minute) and a MongoDB change stream; if the database can't stream, the
  copies ask every 0.7 s instead.
- **One copy runs the background jobs** (`server/lib/leader.js`): rent that
  pays itself, boost sweeps, care checks, staff alerts and ring sweeps. A
  lease in `leases`, renewed every 10 s, lasting 30 s. If that copy stops,
  another takes over within 30 s. (The money jobs were already safe to
  repeat — every payment has an idempotency key — this stops alerts going
  out twice.)
- **Stopping cleanly** on SIGTERM (every deploy and restart): no new
  requests, the ones in flight finish, Helloo phones are told to reconnect
  (code 1012) and do so at once to another copy, the jobs lease is handed
  over, the database closed.

All of it is **off unless `MULTI_INSTANCE=on`**, so one copy behaves exactly
as before and writes nothing extra.

## Turning it on (Render, Gloobal Pay)

1. **Instance type: Starter or above.** The Free type sleeps after 15
   minutes without traffic, takes about a minute to wake, and can't run two
   copies. Starter is $7 a month per copy (Render's pricing, Dec 2026).
2. **Health check path: `/api/health`** (Settings → Health & Alerts). It
   answers 503 until the database is connected, so Render sends no traffic
   to a copy that isn't ready, and a deploy switches over only when the new
   copy is healthy.
3. **Environment: `MULTI_INSTANCE=on`.**
4. **Scaling: 2 instances** (Settings → Scaling, manual).

## Still one of each

- **One region** (Singapore). A second region, and a second provider, are
  the next steps.
- **One database cluster** (MongoDB Atlas). It keeps several copies of the
  data and fails over by itself; a second region is the next step there too.
- **Rate limits** are counted per copy, so with two copies the limits are
  twice as loose. PIN lockouts are in the database and are not affected.
- **A paid call's per-minute timer** lives on the copy that started it; if
  that copy stops mid-call, the call is settled when it ends.
- **"Is this person online?"** is per copy: with two copies, a person online
  on the other copy may also get a phone notification for a message they
  already saw.

Tests: `tests/two-copies.test.mjs` (here) and
`server/tests/two-copies-db.test.mjs` (two real server processes on one
database, on GitHub).
