// server/scripts/run-all-tests.mjs — every server test, database ones included.
//
//   MONGO_URI=mongodb://127.0.0.1:27017/gloobal_tests?replicaSet=rs0 \
//     node scripts/run-all-tests.mjs
//
// This is what GitHub runs on every push (.github/workflows/server-tests.yml),
// against a throwaway MongoDB inside GitHub's own machine. It works the same
// on any computer that has MongoDB running locally as a replica set.
//
// ── NEVER THE LIVE DATABASE ─────────────────────────────────────────────
// The tests create and drop whole databases. So this refuses any MONGO_URI
// that is not on this machine (127.0.0.1 / localhost), and never reads
// server/.env for it. A separate cluster that exists only for tests can be
// used by also setting GLOOBAL_TEST_DB_IS_NOT_LIVE=yes — never the live one.
import { spawn } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SERVER = join(dirname(fileURLToPath(import.meta.url)), "..");
const uri = String(process.env.MONGO_URI || "").trim();

const hostsOf = (u) => {
  const m = u.match(/^mongodb(?:\+srv)?:\/\/(?:[^@/]*@)?([^/?]+)/);
  return m ? m[1].split(",").map((h) => h.replace(/:\d+$/, "").toLowerCase()) : [];
};
if (!uri) {
  console.error("Set MONGO_URI to a local test MongoDB (a replica set), e.g.\n  mongodb://127.0.0.1:27017/gloobal_tests?replicaSet=rs0");
  process.exit(2);
}
const local = hostsOf(uri).every((h) => h === "127.0.0.1" || h === "localhost" || h === "::1" || h === "[::1]");
if (!local && process.env.GLOOBAL_TEST_DB_IS_NOT_LIVE !== "yes") {
  console.error("Refusing: MONGO_URI is not on this machine. The tests drop databases; they never run against the live one.");
  process.exit(2);
}

const files = readdirSync(join(SERVER, "tests")).filter((f) => f.endsWith(".test.mjs")).sort();
const needsDb = (f) => /MONGO_URI/.test(readFileSync(join(SERVER, "tests", f), "utf8"));
const only = process.argv.slice(2);
const chosen = only.length ? files.filter((f) => only.some((o) => f.includes(o))) : files;
console.log(`${chosen.length} test files (${chosen.filter(needsDb).length} use the database), one at a time.`);

const results = [];
for (const f of chosen) {
  const started = Date.now();
  // Each file on its own: they start their own server on a port and drop
  // their own database, so two at once would collide.
  const code = await new Promise((resolve) => {
    const child = spawn(process.execPath, ["--test", "--test-reporter=dot", join("tests", f)], {
      cwd: SERVER,
      env: { ...process.env, MONGO_URI: uri },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    child.stdout.on("data", (b) => { out += b; });
    child.stderr.on("data", (b) => { out += b; });
    const limit = setTimeout(() => { out += "\n(stopped after 10 minutes)"; child.kill("SIGKILL"); }, 10 * 60 * 1000);
    child.on("close", (c) => {
      clearTimeout(limit);
      if (c !== 0) console.log(out.split("\n").slice(-60).join("\n"));
      resolve(c === null ? 1 : c);
    });
  });
  const secs = Math.round((Date.now() - started) / 1000);
  results.push({ f, ok: code === 0, secs });
  console.log(`${code === 0 ? "PASS" : "FAIL"}  ${f}  (${secs}s)`);
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} files passed.`);
if (failed.length) {
  console.log("Failed:\n" + failed.map((r) => `  ${r.f}`).join("\n"));
  process.exit(1);
}
