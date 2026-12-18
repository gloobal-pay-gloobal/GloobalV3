// lib/instance.js — running GLOOBAL as more than one copy at once.
//
// The founder's point (18 Dec 2026): one person pays for a few seconds a day,
// but across time zones someone is always paying somewhere, so GLOOBAL can
// never be down. The first step is two or more copies of this server behind
// Render's load balancer: if one stops, the other answers.
//
// Two things in this server only worked as ONE copy, and this file fixes both:
//   - Live events (Helloo messages, a call's handshake, typing) were sent only
//     to phones connected to the same copy. lib/liveBus.js passes each event
//     to the other copies too.
//   - Background jobs (rent that pays itself, boost sweeps, care checks, staff
//     alerts, ring sweeps) ran on every copy. The money ones were already safe
//     to repeat (each payment has an idempotency key), but alerts would have
//     gone out twice. lib/leader.js lets exactly one copy run them, and
//     another take over within seconds if it stops.
//
// Both are OFF unless MULTI_INSTANCE=on, so a single copy (today, on the free
// plan) behaves exactly as before and writes nothing extra.
const os = require('os');
const crypto = require('crypto');

const enabled = () => String(process.env.MULTI_INSTANCE || '').toLowerCase() === 'on';
const ID = String(process.env.RENDER_INSTANCE_ID || `${os.hostname()}-${process.pid}-${crypto.randomBytes(3).toString('hex')}`);

module.exports = { enabled, ID };
