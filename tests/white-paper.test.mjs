// The founder (23 Dec 2026): white everywhere. 109 made every light theme
// white; the splash (the installed app's background_color) and the page
// behind the app were still #F6F5FC, so the app opened on a lavender tint.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const read = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
test("the splash and the page behind the app are white", () => {
  assert.match(read("gloobal-essentials-preview/vite.config.js"), /background_color: "#FFFFFF"/);
  assert.match(read("gloobal-essentials-preview/index.html"), /html, body \{ margin: 0; height: 100%; background: #FFFFFF;/);
});
