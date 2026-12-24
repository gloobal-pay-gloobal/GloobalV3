// src/utils/date.js
function parseDemoDate(dateStr) {
  const now = /* @__PURE__ */ new Date();
  const parsed = /* @__PURE__ */ new Date(`${dateStr}, ${now.getFullYear()}`);
  if (parsed > now) parsed.setFullYear(parsed.getFullYear() - 1);
  return parsed;
}
// The person's OWN date (their phone's), YYYY-MM-DD. It was the UTC date,
// so in India the day turned at 5:30 am, and the three-questions-a-day rule
// for receipts counted from then (25 Dec 2026). Used only by the Hooman Score.
function ghTodayKey() {
  const d = /* @__PURE__ */ new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
function ghDailySeed(str) {
  let h = 0;
  for (let i = 0; i < str.length; i++) h = h * 31 + str.charCodeAt(i) >>> 0;
  return h;
}

