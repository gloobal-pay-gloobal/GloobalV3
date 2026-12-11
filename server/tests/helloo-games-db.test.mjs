// Games inside a Helloo chat (lib/hellooGames.js), against a real server
// and database: tic-tac-toe invites, moves checked by the server, a win, a
// stale tap, outsiders and blocks, groups, forwarding, Phal Kaat scores,
// Connect Four, Ludo in a group, Word of the day, and
// that no game ever touches a balance. (11 Dec 2026)
//
//   cd server && node tests/helloo-games-db.test.mjs   (needs MONGO_URI)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));

require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });

if (!process.env.MONGO_URI) {
  console.error("MONGO_URI is not set — this test needs server/.env.");
  process.exit(1);
}

const TEST_DB = "gloobal_helloo_games_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
process.env.MONGO_URI = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;
process.env.PORT = process.env.TEST_PORT || "5234";
process.env.PROTOTYPE_TRANSACTION_MAX_AMOUNT = "50000000";
process.env.AUTH_TOKEN_SECRET = "test-secret-not-the-production-one";
process.env.PROTOTYPE_OTP = "123456";

const webpush = require("web-push");
const vapid = webpush.generateVAPIDKeys();
process.env.VAPID_PUBLIC_KEY = vapid.publicKey;
process.env.VAPID_PRIVATE_KEY = vapid.privateKey;
process.env.VAPID_SUBJECT = "mailto:test@example.com";

let pushes = [];
webpush.sendNotification = async (subscription, payload) => {
  pushes.push({ endpoint: subscription?.endpoint, payload: JSON.parse(payload) });
  return { statusCode: 201 };
};

const mongoose = require("mongoose");
const { WebSocket } = require("ws");

require(join(BACKEND, "server.js"));

const User = require(join(BACKEND, "models/User"));
const Country = require(join(BACKEND, "models/Country"));
const PushSubscription = require(join(BACKEND, "models/PushSubscription"));
const HellooConversation = require(join(BACKEND, "models/HellooConversation"));
const HellooMessage = require(join(BACKEND, "models/HellooMessage"));
const HellooVoice = require(join(BACKEND, "models/HellooVoice"));
const HellooBlock = require(join(BACKEND, "models/HellooBlock"));
const HellooPresence = require(join(BACKEND, "models/HellooPresence"));
const HellooReach = require(join(BACKEND, "models/HellooReach"));
const HellooAsk = require(join(BACKEND, "models/HellooAsk"));
const HellooCall = require(join(BACKEND, "models/HellooCall"));

const BASE = `http://127.0.0.1:${process.env.PORT}`;
const SYMBOLS = ["−", "+", "×", "=", "○", "□", "●", "■"];
const symbolId = (seed) =>
  Number(seed).toString(8).padStart(12, "0").slice(-12).split("").map((d) => SYMBOLS[Number(d)]).join("");
const PIN = "135791";

const ACCOUNTS = [
  { key: "A", id: symbolId(51), mobile: "+919000000951", name: "Asha Player", opening: 1000 },
  { key: "B", id: symbolId(52), mobile: "+919000000952", name: "Bala Outsider", opening: 1000 },
  { key: "C", id: symbolId(53), mobile: "+919000000953", name: "Chandra Player", opening: 1000 },
];
const byKey = Object.fromEntries(ACCOUNTS.map((a) => [a.key, a]));
const tokens = {};
const userIds = {};
const KEYS = { p256dh: "BN4GvZtEZiZuqFxSKVZfSfluwKBD7UxHNBmWkfiZfCtgDE8Bwh-_D8-2R7oQPMtPyZ2q", auth: "tBHItJI5svbpez7KI4CCXg" };

const call = async (method, path, { body, token } = {}) => {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await response.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* not json */ }
  return { status: response.status, body: parsed };
};

let failures = 0;
const check = (label, ok, detail) => {
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`);
  if (!ok) failures += 1;
};
const j = (value) => JSON.stringify(value);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function registerAccount(account) {
  await call("POST", "/api/otp/send", { body: { mobileNumber: account.mobile, purpose: "registration" } });
  await call("POST", "/api/otp/verify", { body: { mobileNumber: account.mobile, otp: "123456", purpose: "registration" } });
  const registered = await call("POST", "/api/register-symbol", {
    body: { fullName: account.name, mobileNumber: account.mobile, symbolId: account.id, countryIso: "IN" },
  });
  tokens[account.key] = registered.body?.token;
  if (!tokens[account.key]) throw new Error(`could not register ${account.key}: ${j(registered.body)}`);
  await call("POST", "/api/pin/set", { body: { symbolId: account.id, pin: PIN }, token: tokens[account.key] });
}

async function setUp() {
  await mongoose.connection.db.dropDatabase();
  await Promise.all([User.init(), PushSubscription.init(), HellooConversation.init(), HellooMessage.init(), HellooVoice.init(), HellooBlock.init(), HellooPresence.init(), HellooReach.init(), HellooAsk.init(), HellooCall.init(), require(join(BACKEND, "models/HellooWordDay")).init(), require(join(BACKEND, "models/HellooDailyPlay")).init()]);
  // A fresh database builds creatorProfile.handle's sparse unique index over
  // the `null` every new account stores, so the second registration would
  // collide with the first. That is a property of a brand-new database, not
  // of Helloo, and is sidestepped here rather than changed in User.
  await mongoose.connection.db.collection("users").dropIndex("creatorProfile.handle_1").catch(() => {});
  for (const account of ACCOUNTS) await registerAccount(account);
  for (const account of ACCOUNTS) {
    const user = await User.findOneAndUpdate(
      { symbolId: account.id },
      { $set: { countryIso: "IN", balance: account.opening, cashbackRate: 0, hoomanShareRate: null } },
      { returnDocument: "after" }
    ).lean();
    userIds[account.key] = String(user._id);
  }
  await Country.create([{ iso: "IN", name: "India", dialCode: "+91", localCurrency: "INR" }]);
}

const pay = (from, to, amount, note = "") =>
  call("POST", "/api/transactions/send", {
    token: tokens[from],
    body: { senderSymbolId: byKey[from].id, receiverSymbolId: byKey[to].id, pin: PIN, amount, note, idempotencyKey: `t-${from}-${to}-${amount}-${Date.now()}` },
  });

function openSocket(key) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${process.env.PORT}/api/helloo/live`);
    const events = [];
    ws.on("message", (raw) => {
      const frame = JSON.parse(String(raw));
      if (frame.type === "ready") resolve({ ws, events });
      else events.push(frame);
    });
    ws.on("open", () => ws.send(JSON.stringify({ type: "auth", token: tokens[key] })));
    ws.on("error", reject);
    setTimeout(() => reject(new Error("socket did not become ready")), 5000);
  });
}

async function run() {
  await new Promise((resolve, reject) => {
    if (mongoose.connection.readyState === 1) return resolve();
    mongoose.connection.once("connected", resolve);
    mongoose.connection.once("error", reject);
    setTimeout(() => reject(new Error("timed out connecting to MongoDB")), 40000);
  });
  if (mongoose.connection.name !== TEST_DB) throw new Error(`refusing to run against "${mongoose.connection.name}"`);
  await setUp();
  const balances = async () => Object.fromEntries(await Promise.all(ACCOUNTS.map(async (a) => [a.key, (await User.findById(userIds[a.key]).select("balance").lean()).balance])));
  const before = await balances();

  const open = await call("POST", "/api/helloo/chats", { token: tokens.A, body: { with: byKey.C.id } });
  const chatId = open.body?.chat?.id;
  check("A opens a chat with C", open.status === 200 && chatId, j(open.body));
  const sockC = await openSocket("C");

  console.log("\n1. a tic-tac-toe invite");
  const inv = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "g-1", kind: "game", game: { type: "ttt" } } });
  const g0 = inv.body?.message?.game;
  check("A sends a game", inv.status === 201 && inv.body.message.kind === "game" && g0?.type === "ttt", j(inv.body));
  check("A is X and goes first; the board is empty", g0 && g0.x === userIds.A && g0.o === userIds.C && g0.turn === "x" && g0.board === "........." && g0.version === 0, j(g0));
  await sleep(300);
  check("C's phone gets it at once", sockC.events.some((e) => e.type === "message" && e.message.id === inv.body.message.id));
  const list = await call("GET", "/api/helloo/chats", { token: tokens.C });
  check("the chat list says Tic-tac-toe", (list.body?.chats || []).some((c) => c.last && /Tic-tac-toe/.test(c.last.preview)), j(list.body?.chats?.[0]?.last));
  const again = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "g-1", kind: "game", game: { type: "ttt" } } });
  check("the same tap twice sends one game", again.body?.duplicate === true && again.body.message.id === inv.body.message.id);
  const gid = inv.body.message.id;
  const move = (key, cell, version) => call("POST", `/api/helloo/messages/${gid}/game`, { token: tokens[key], body: { cell, version } });

  console.log("\n2. moves, checked by the server");
  const cFirst = await move("C", 0, 0);
  check("C cannot go first (409 not_your_turn)", cFirst.status === 409 && cFirst.body?.code === "not_your_turn", j(cFirst.body));
  const bMove = await move("B", 0, 0);
  check("B, outside the chat, cannot touch it (404)", bMove.status === 404, `status=${bMove.status}`);
  sockC.events.length = 0;
  const m1 = await move("A", 4, 0);
  check("A takes the middle", m1.status === 200 && m1.body.message.game.board === "....x...." && m1.body.message.game.turn === "o" && m1.body.message.game.version === 1, j(m1.body));
  await sleep(300);
  check("C's phone gets the new board at once", sockC.events.some((e) => e.type === "update" && e.message.id === gid && e.message.game.board === "....x...."), j(sockC.events));
  const stale = await move("C", 0, 0);
  check("a tap on the old board is refused (409 game_moved)", stale.status === 409 && stale.body?.code === "game_moved" && stale.body.game?.version === 1, j(stale.body));
  const taken = await move("C", 4, 1);
  check("a taken square is refused (409 taken)", taken.status === 409 && taken.body?.code === "taken");
  // Two taps at once on the same board: exactly one lands.
  const [t1, t2] = await Promise.all([move("C", 0, 1), move("C", 8, 1)]);
  const landed = [t1, t2].filter((r) => r.status === 200).length;
  check("two taps at once: exactly one move lands", landed === 1, `${t1.status} ${t2.status}`);
  const now = await call("GET", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A });
  const g2 = (now.body?.messages || []).find((m) => m.id === gid)?.game;
  check("the board has one O", g2 && (g2.board.match(/o/g) || []).length === 1 && g2.version === 2, j(g2));

  console.log("\n3. playing to a win");
  // Board: ....x.... + one o at 0 or 8. X wins down the middle column: 1, 4, 7.
  let g = g2;
  const go = async (key, cell) => { const r = await move(key, cell, g.version); g = r.body?.message?.game || g; return r; };
  const oFree = [2, 3, 5, 6].filter((c) => g.board[c] === ".");
  await go("A", 1);
  await go("C", oFree[0]);
  const win = await go("A", 7);
  check("X makes a line and wins", win.status === 200 && g.status === "over" && g.winner === "x" && j(g.line) === j([1, 4, 7]), j(g));
  const after = await go("C", oFree[1]);
  check("no moves after the game is over (409 game_over)", after.status === 409 && after.body?.code === "game_over");

  console.log("\n4. where games may not go");
  const fwd = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "f-1", kind: "text", forwardOf: gid } });
  check("a game cannot be forwarded", fwd.status === 404 && fwd.body?.code === "forward_gone", j(fwd.body));
  const grp = await call("POST", "/api/helloo/groups", { token: tokens.A, body: { kind: "group", name: "Players", people: [userIds.C] } });
  const groupId = grp.body?.chat?.id || grp.body?.group?.id || grp.body?.id;
  if (groupId) {
    const inGroup = await call("POST", `/api/helloo/chats/${groupId}/messages`, { token: tokens.A, body: { clientId: "gg-1", kind: "game", game: { type: "ttt" } } });
    check("tic-tac-toe is refused in a group (400 game_for_two)", inGroup.status === 400 && inGroup.body?.code === "game_for_two", j(inGroup.body));
    const scoreInGroup = await call("POST", `/api/helloo/chats/${groupId}/messages`, { token: tokens.A, body: { clientId: "gs-1", kind: "game", game: { type: "fruit", score: 90 } } });
    check("a Phal Kaat score can go to a group", scoreInGroup.status === 201 && scoreInGroup.body.message.game.score === 90, j(scoreInGroup.body));
  } else check("made a group to test with", false, j(grp.body));
  const bad = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "g-bad", kind: "game", game: { type: "poker" } } });
  check("an unknown game is refused", bad.status === 400 && bad.body?.code === "bad_game");
  const cheat = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "g-cheat", kind: "game", game: { type: "fruit", score: 999999 } } });
  check("an impossible score is refused", cheat.status === 400 && cheat.body?.code === "bad_score");

  console.log("\n5. Phal Kaat");
  const score = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "s-1", kind: "game", game: { type: "fruit", score: 128 } } });
  check("A sends a score of 128", score.status === 201 && score.body.message.game.type === "fruit" && score.body.message.game.score === 128, j(score.body));
  const notTtt = await call("POST", `/api/helloo/messages/${score.body.message.id}/game`, { token: tokens.C, body: { cell: 0, version: 0 } });
  check("a score card takes no moves", notTtt.status === 400 && notTtt.body?.code === "not_ttt", j(notTtt.body));

  console.log("\n5b. Connect Four");
  const c4 = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "c4-1", kind: "game", game: { type: "c4" } } });
  const c4id = c4.body?.message?.id;
  check("A sends Connect Four; the board is empty", c4.status === 201 && c4.body.message.game.type === "c4" && c4.body.message.game.board === ".".repeat(42), j(c4.body));
  let cg = c4.body?.message?.game;
  const drop = async (key, col) => { const r = await call("POST", `/api/helloo/messages/${c4id}/game`, { token: tokens[key], body: { col, version: cg.version } }); cg = r.body?.message?.game || cg; return r; };
  const d1 = await drop("A", 3);
  check("A's disc lands at the bottom", d1.status === 200 && cg.board[38] === "x" && cg.last === 38, j(cg));
  for (const [k, c] of [["C", 0], ["A", 3], ["C", 0], ["A", 3], ["C", 0]]) await drop(k, c);
  const c4win = await drop("A", 3);
  check("four down wins for A", c4win.status === 200 && cg.status === "over" && cg.winner === "x" && cg.line.length === 4, j(cg));
  if (groupId) {
    const c4g = await call("POST", `/api/helloo/chats/${groupId}/messages`, { token: tokens.A, body: { clientId: "c4-g", kind: "game", game: { type: "c4" } } });
    check("Connect Four is refused in a group", c4g.status === 400 && c4g.body?.code === "game_for_two", j(c4g.body));
  }

  console.log("\n5c. Ludo in the group");
  if (groupId) {
    const lu = await call("POST", `/api/helloo/chats/${groupId}/messages`, { token: tokens.A, body: { clientId: "lu-1", kind: "game", game: { type: "ludo" } } });
    const luId = lu.body?.message?.id;
    let lg = lu.body?.message?.game;
    check("A begins Ludo; it waits for players", lu.status === 201 && lg?.type === "ludo" && lg.status === "waiting" && j(lg.seats) === j([userIds.A]), j(lu.body));
    const la = async (key, body) => { const r = await call("POST", `/api/helloo/messages/${luId}/game`, { token: tokens[key], body: { ...body, version: lg.version } }); lg = r.body?.message?.game || lg; return r; };
    const early = await la("A", { action: "start" });
    check("it cannot start alone (409 need_players)", early.status === 409 && early.body?.code === "need_players", j(early.body));
    const outsider = await la("B", { action: "join" });
    check("B, not in the group, cannot join (404)", outsider.status === 404, `status=${outsider.status}`);
    const joined = await la("C", { action: "join" });
    check("C joins as green", joined.status === 200 && lg.seats[1] === userIds.C && lg.colors[1] === "green" && lg.tokens.length === 8, j(lg));
    const started = await la("A", { action: "start" });
    check("A starts it; red goes first", started.status === 200 && lg.status === "playing" && lg.turnSeat === 0, j(lg));
    const cTurn = await la("C", { action: "roll" });
    check("C cannot roll on A's turn", cTurn.status === 409 && cTurn.body?.code === "not_your_turn", j(cTurn.body));
    const roll = await la("A", { action: "roll", dice: 6 });
    const rolled = lg.last && lg.last.dice >= 1 && lg.last.dice <= 6;
    check("the server rolls the dice (a 6 brings a token out, anything else passes)", roll.status === 200 && rolled && (lg.last.dice === 6 ? lg.dice === 6 && lg.turnSeat === 0 : lg.dice === 0 && lg.turnSeat === 1), j(lg));
  }

  console.log("\n5d. Word of the day");
  const { answerFor, dayFor, _answers } = require(join(BACKEND, "lib/hellooWord"));
  const tz = 330;
  const day = dayFor(tz);
  const answer = answerFor(day);
  const w0 = await call("GET", `/api/helloo/word?tz=${tz}`, { token: tokens.A });
  check("today's word starts empty, with no answer sent", w0.status === 200 && w0.body.word.day === day && w0.body.word.guesses.length === 0 && w0.body.word.answer === null, j(w0.body));
  const early2 = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "w-0", kind: "game", game: { type: "word", day } } });
  check("no card before the word is done (word_not_done)", early2.status === 400 && early2.body?.code === "word_not_done", j(early2.body));
  const nonWord = await call("POST", "/api/helloo/word/guess", { token: tokens.A, body: { tz, guess: "qzxvj" } });
  check("a made-up word is refused (422 not_a_word)", nonWord.status === 422 && nonWord.body?.code === "not_a_word", j(nonWord.body));
  const miss = _answers.find((x) => x !== answer);
  const g1w = await call("POST", "/api/helloo/word/guess", { token: tokens.A, body: { tz, guess: miss } });
  check("a wrong guess gets its colours", g1w.status === 200 && g1w.body.word.rows.length === 1 && /^[gyx]{5}$/.test(g1w.body.word.rows[0]) && g1w.body.word.answer === null, j(g1w.body));
  const got = await call("POST", "/api/helloo/word/guess", { token: tokens.A, body: { tz, guess: answer } });
  check("the right word wins in 2", got.status === 200 && got.body.word.won && got.body.word.done && got.body.word.answer === answer, j(got.body));
  const more = await call("POST", "/api/helloo/word/guess", { token: tokens.A, body: { tz, guess: miss } });
  check("no more guesses today (409 word_done)", more.status === 409 && more.body?.code === "word_done", j(more.body));
  const card = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "w-1", kind: "game", game: { type: "word", day, tries: 1, rows: ["ggggg"] } } });
  const wg = card.body?.message?.game;
  check("the card says what the server holds, not what the phone claims", card.status === 201 && wg.tries === 2 && wg.rows.length === 2, j(wg));
  check("the card never carries the letters", !JSON.stringify(card.body).includes(answer));
  const wC = await call("GET", `/api/helloo/word?tz=${tz}`, { token: tokens.C });
  check("C's own word is untouched", wC.body?.word?.guesses?.length === 0, j(wC.body));

  console.log("\n5e. Chess, Battleship, Dots, Snakes, Bingo, Draw & Guess");
  const startGame = async (chat, key, type, clientId) => {
    const r = await call("POST", `/api/helloo/chats/${chat}/messages`, { token: tokens[key], body: { clientId, kind: "game", game: { type } } });
    return { id: r.body?.message?.id, game: r.body?.message?.game, status: r.status, body: r.body };
  };
  const act = async (gm, key, body) => {
    const r = await call("POST", `/api/helloo/messages/${gm.id}/game`, { token: tokens[key], body: { ...body, version: gm.game.version } });
    if (r.body?.message?.game) gm.game = r.body.message.game;
    return r;
  };
  const ch = await startGame(chatId, "A", "chess", "ch-1");
  check("chess starts with White to move and the legal moves", ch.status === 201 && ch.game.turn === "x" && ch.game.legal.e2.length === 2, j(ch.body));
  const illegalMove = await act(ch, "A", { from: "e2", to: "e5" });
  check("an illegal chess move is refused (409 illegal)", illegalMove.status === 409 && illegalMove.body?.code === "illegal", j(illegalMove.body));
  for (const [k, from, to] of [["A", "f2", "f3"], ["C", "e7", "e5"], ["A", "g2", "g4"], ["C", "d8", "h4"]]) await act(ch, k, { from, to });
  check("fool's mate: Black wins by checkmate", ch.game.status === "over" && ch.game.winner === "o" && ch.game.reason === "checkmate", j(ch.game));

  const bs = await startGame(chatId, "A", "battle", "bs-1");
  const placed = await act(bs, "A", { action: "place", shuffle: true });
  check("A places a fleet; the chat never sees it, A gets it back", placed.status === 200 && !JSON.stringify(placed.body.message).includes("fleets") && placed.body.mine?.fleet?.length === 5, j(placed.body));
  const mineC = await call("GET", `/api/helloo/messages/${bs.id}/game/mine`, { token: tokens.C });
  check("C's own part holds no fleet yet, and never A's", mineC.status === 200 && mineC.body.mine.seat === 1 && mineC.body.mine.fleet === null, j(mineC.body));
  const mineB = await call("GET", `/api/helloo/messages/${bs.id}/game/mine`, { token: tokens.B });
  check("someone outside the chat gets nothing (404)", mineB.status === 404, `status=${mineB.status}`);
  await act(bs, "C", { action: "place", shuffle: true });
  check("both fleets placed: the battle starts", bs.game.status === "playing", j(bs.game));
  const shot = await act(bs, "A", { action: "fire", cell: 0 });
  check("a shot lands as a hit or a miss", shot.status === 200 && ["x", "o", "s"].includes(bs.game.shots[0][0]), j(bs.game));

  const dt = await startGame(chatId, "A", "dots", "dt-1");
  await act(dt, "C", { action: "join" }); await act(dt, "A", { action: "start" });
  const ln = await act(dt, "A", { action: "line", line: 0 });
  check("Dots and Boxes: a line is drawn and the turn passes", ln.status === 200 && dt.game.edges[0] === "0" && dt.game.turnSeat === 1, j(dt.game));

  const sn = await startGame(chatId, "A", "snakes", "sn-1");
  await act(sn, "C", { action: "join" }); await act(sn, "A", { action: "start" });
  const rl = await act(sn, "A", { action: "roll" });
  check("Snakes & Ladders: the server rolls and moves the token", rl.status === 200 && sn.game.last.dice >= 1 && sn.game.last.dice <= 6, j(sn.game));

  if (groupId) {
    const bg = await startGame(groupId, "A", "bingo", "bg-1");
    await act(bg, "C", { action: "join" });
    const myCard = Array.from({ length: 25 }, (_, i) => i + 1);
    const cardA = await act(bg, "A", { action: "card", card: myCard });
    check("A's Bingo card comes back only to A", j(cardA.body.mine?.card) === j(myCard) && !JSON.stringify(cardA.body.message).includes('"card"'), j(cardA.body));
    await act(bg, "C", { action: "card", shuffle: true });
    await act(bg, "A", { action: "start" });
    const called = await act(bg, "A", { action: "call", number: 13 });
    check("A calls 13; it is crossed for everyone", called.status === 200 && j(bg.game.called) === "[13]" && bg.game.turnSeat === 1, j(bg.game));

    const dg = await startGame(groupId, "A", "draw", "dg-1");
    await act(dg, "C", { action: "join" });
    const st = await act(dg, "A", { action: "start" });
    const word = st.body.mine?.word;
    check("Draw & Guess: the drawer alone gets the word", typeof word === "string" && word.length > 1 && !JSON.stringify(st.body.message).includes(`"${word}"`), j(st.body));
    const cMine = await call("GET", `/api/helloo/messages/${dg.id}/game/mine`, { token: tokens.C });
    check("the guesser gets no word", cMine.body?.mine?.word === "", j(cMine.body));
    const stale = { id: dg.id, game: { version: 0 } };
    const stroke = await act(stale, "A", { action: "draw", stroke: { c: "#ff0000", w: 6, p: [1, 1, 500, 500] } });
    check("a stroke lands even on an old version", stroke.status === 200 && stale.game.strokes.length === 1, j(stroke.body));
    const got = await act(stale, "C", { action: "guess", text: word });
    check("C guesses it and scores", got.status === 200 && stale.game.scores[1] > 0 && stale.game.guessed.includes(1), j(stale.game));
  }

  console.log("\n5f. Sudoku and Emoji movie");
  const D = require(join(BACKEND, "lib/hellooDaily"));
  const su = await call("GET", `/api/helloo/sudoku?tz=${tz}&level=easy`, { token: tokens.A });
  const puzzle = D.sudokuFor(su.body?.sudoku?.day, "easy");
  check("today's easy Sudoku, without its answer", su.status === 200 && su.body.sudoku.givens === puzzle.givens && su.body.sudoku.solution === null, j(su.body));
  const holes = [...puzzle.givens].map((ch2, i) => (ch2 === "0" ? i : -1)).filter((i) => i >= 0);
  const wrongMove = await call("POST", "/api/helloo/sudoku/move", { token: tokens.A, body: { tz, level: "easy", cell: holes[0], value: (Number(puzzle.solution[holes[0]]) % 9) + 1 } });
  check("a wrong number counts a mistake", wrongMove.status === 200 && wrongMove.body.sudoku.right === false && wrongMove.body.sudoku.mistakes === 1, j(wrongMove.body));
  let last2;
  for (const i of holes) last2 = await call("POST", "/api/helloo/sudoku/move", { token: tokens.A, body: { tz, level: "easy", cell: i, value: Number(puzzle.solution[i]) } });
  check("filling it right solves it", last2.body?.sudoku?.won === true && last2.body.sudoku.done, j(last2.body));
  const suCard = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "su-1", kind: "game", game: { type: "sudoku", day: su.body.sudoku.day, level: "easy", seconds: 1 } } });
  check("the Sudoku card carries the server's result", suCard.status === 201 && suCard.body.message.game.won === true && suCard.body.message.game.tries === 1, j(suCard.body));
  const em = await call("GET", `/api/helloo/emoji?tz=${tz}`, { token: tokens.A });
  const films = D.emojiFor(em.body?.emoji?.day);
  check("Emoji movie: the first film, four choices, no answer", em.status === 200 && em.body.emoji.question.options.length === 4 && em.body.emoji.answers.length === 0, j(em.body));
  let emLast;
  for (let k = 0; k < 5; k++) emLast = await call("POST", "/api/helloo/emoji/answer", { token: tokens.A, body: { tz, index: k, option: films[k].answer } });
  check("five right: 5/5", emLast.body?.emoji?.done && emLast.body.emoji.score === 5, j(emLast.body));
  const emCard = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.A, body: { clientId: "em-1", kind: "game", game: { type: "emoji", day: em.body.emoji.day } } });
  check("the Emoji movie card shows 5/5", emCard.status === 201 && emCard.body.message.game.tries === 5 && emCard.body.message.game.rows[0] === "ggggg", j(emCard.body));

  console.log("\n6. blocks stop a game");
  const g3 = await call("POST", `/api/helloo/chats/${chatId}/messages`, { token: tokens.C, body: { clientId: "g-3", kind: "game", game: { type: "ttt" } } });
  check("C starts a new game (C is X)", g3.status === 201 && g3.body.message.game.x === userIds.C, j(g3.body));
  await call("POST", "/api/helloo/block", { token: tokens.A, body: { accountId: userIds.C, blocked: true } });
  const blockedMove = await call("POST", `/api/helloo/messages/${g3.body.message.id}/game`, { token: tokens.C, body: { cell: 0, version: 0 } });
  check("after A blocks C, the game cannot go on", blockedMove.status === 403, `status=${blockedMove.status} ${j(blockedMove.body)}`);

  console.log("\n7. no money moved");
  check("every balance is what it was", j(await balances()) === j(before), j(await balances()));
  sockC.ws.close();
}

run()
  .catch((error) => { console.error("HARNESS ERROR:", error); failures += 1; })
  .finally(async () => {
    try { await mongoose.connection.db.dropDatabase(); } catch { /* ignore */ }
    console.log(failures ? `\n${failures} FAILED` : "\nall passed");
    process.exit(failures ? 1 : 0);
  });
