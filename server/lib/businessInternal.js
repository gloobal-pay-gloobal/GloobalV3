// Between Helloo's chat routes (lib/helloo.js) and Business chat
// (lib/hellooBusiness.js), inside one server process.
//
//   token   A random value made when the server starts. A message sent
//           with it in the X-Helloo-Business header may carry who wrote it
//           for the shop ("system", or a team member). Nothing outside
//           this process can know it, so no app can label its own messages.
//   events  'message' after a message is saved: { conversation, message,
//           senderId }.
const crypto = require('crypto');
const { EventEmitter } = require('events');

const token = crypto.randomBytes(32).toString('hex');
const events = new EventEmitter();
events.setMaxListeners(5);
const HEADER = 'x-helloo-business';
const isInternal = (req) => {
  const given = Buffer.from(String((req && req.get && req.get(HEADER)) || ''));
  const want = Buffer.from(token);
  return given.length === want.length && crypto.timingSafeEqual(given, want);
};

module.exports = { token, events, HEADER, isInternal };
