/**
 * Leaderboard for The Great South Roundup (the sun Easter egg on the cruise site).
 *
 * Lives in the Google Sheet "South Family Cruise: Game Scores" (Extensions > Apps Script).
 * Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
 * The web app URL goes in private/data.js as game.leaderboardUrl (encrypted, so the public repo never shows it).
 *
 *   GET  -> { levels: { 1: { top: [{ player, score, secs, at }], games }, 2: ... } }   best per player, highest first
 *   POST -> saves one game (JSON body from game.js), then returns the same as GET
 */
const SHEET = "Scores";
const HEADERS = ["When", "Player", "Shirt #", "Score", "Seconds", "Cousins home", "Wrong houses", "Quiz", "Version", "Level"];
const MAX_SCORE = 5000; // the best possible game is about 2,400; anything far above that is a typo or a prank

function doGet() {
  return json(top_());
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return json({ ok: false, error: "bad json" }); }
  const score = Number(b.score);
  if (!b.player || !isFinite(score) || score < -2000 || score > MAX_SCORE) return json({ ok: false, error: "bad score" });
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    sheet_().appendRow([new Date(), String(b.player).slice(0, 40), Number(b.n) || "", Math.round(score),
      Number(b.secs) || 0, Number(b.right) || 0, Number(b.wrong) || 0, String(b.quiz || "").slice(0, 10), Number(b.v) || 1, Number(b.level) || 1]);
  } finally { lock.releaseLock(); }
  return json(Object.assign({ ok: true }, top_()));
}

// Each level has its own board. Rows saved before levels existed count as Level 1.
function top_() {
  const rows = sheet_().getDataRange().getValues().slice(1).filter(r => r[1] !== "");
  const levels = {};
  rows.forEach(r => {
    const lvl = Number(r[9]) || 1, p = r[1], score = Number(r[3]);
    const L = levels[lvl] || (levels[lvl] = { best: {}, games: 0 });
    L.games++;
    if (!L.best[p] || score > L.best[p].score) L.best[p] = { player: p, score: score, secs: Number(r[4]), at: r[0] };
  });
  const out = {};
  Object.keys(levels).forEach(k => {
    out[k] = { top: Object.keys(levels[k].best).map(p => levels[k].best[p]).sort((a, b) => b.score - a.score).slice(0, 25), games: levels[k].games };
  });
  const first = out[1] || { top: [], games: 0 };
  return { levels: out, top: first.top, games: first.games }; // top and games: Level 1, for pages still open from before
}

function sheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) { sh = ss.insertSheet(SHEET); }
  if (sh.getLastRow() === 0) { sh.appendRow(HEADERS); sh.setFrozenRows(1); }
  return sh;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
