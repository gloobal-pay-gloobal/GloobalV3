// GLOOBAL School's Question Centre against a real MongoDB (19 Dec 2026):
// today's set asked for five times at once is still one round; an answer
// sent five times at once counts once; a weekly contest is once per child;
// removing a child removes their rounds. Uses its own database.
//
//   cd server && node tests/question-centre-db.test.mjs   (needs MONGO_URI in server/.env)
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const BACKEND = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(BACKEND, "server.js"));
require("dotenv").config({ path: join(BACKEND, ".env"), quiet: true });
if (!process.env.MONGO_URI) { console.error("MONGO_URI is not set — this test needs server/.env."); process.exit(1); }
const TEST_DB = "gloobal_question_centre_check";
const [beforeQuery, query] = process.env.MONGO_URI.split("?");
const uri = `${beforeQuery.replace(/\/[^/]*$/, "/")}${TEST_DB}${query ? "?" + query : ""}`;

const mongoose = require("mongoose");
const SchoolKid = require(join(BACKEND, "models/SchoolKid"));
const SchoolRound = require(join(BACKEND, "models/SchoolRound"));
const { createQuestionCentre } = require(join(BACKEND, "lib/questionCentre"));

let failures = 0;
const check = (label, ok, detail) => { console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${detail ? " — " + detail : ""}`); if (!ok) failures += 1; };

await mongoose.connect(uri);
if (mongoose.connection.db.databaseName !== TEST_DB) { console.error("Refusing: not the test database."); process.exit(1); }
await mongoose.connection.db.dropDatabase();
await Promise.all([SchoolKid.init(), SchoolRound.init()]);

try {
  const qc = createQuestionCentre({ SchoolKid, SchoolRound, weeklyAlways: true });
  const parent = { _id: new mongoose.Types.ObjectId() };
  const kid = await qc.addKid(parent, { name: "Aarav", classLevel: 6, city: "Jaipur", leaderboard: true, consent: true });

  const many = await Promise.all(Array.from({ length: 5 }, () => qc.daily(parent, kid.id)));
  check("today's set asked for 5 times at once is one round", new Set(many.map((r) => r.id)).size === 1 && (await SchoolRound.countDocuments({ kind: "daily" })) === 1);

  const stored = await SchoolRound.findById(many[0].id).lean();
  const right = stored.items.map((it) => it.perm.indexOf(0));
  const answers = await Promise.all(Array.from({ length: 5 }, () => qc.answer(parent, many[0].id, { kidId: kid.id, answers: right })));
  const firstSteps = answers.filter((a) => a.badges.some((b) => b.key === "first-steps")).length;
  check("an answer sent 5 times at once is graded once", answers.every((a) => a.round.result.correct === 10) && firstSteps === 1, `first-steps given ${firstSteps} time(s)`);

  const weekly = await Promise.all(Array.from({ length: 3 }, () => qc.startWeekly(parent, kid.id)));
  check("the weekly contest is once per child", new Set(weekly.map((r) => r.id)).size === 1 && weekly[0].questions.length === 15);

  const board = await qc.leaders(parent, kid.id, { scope: "india", board: "daily" });
  check("the child is on the board of today's sets", board.me && board.me.correct === 10);

  await qc.removeKid(parent, kid.id);
  check("removing the child removes every round", (await SchoolRound.countDocuments({})) === 0 && (await SchoolKid.countDocuments({})) === 0);
} finally {
  await mongoose.connection.db.dropDatabase();
  await mongoose.disconnect();
}
console.log(failures ? `\n${failures} check(s) failed.` : "\nAll Question Centre checks passed.");
process.exit(failures ? 1 : 0);
