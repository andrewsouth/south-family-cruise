/**
 * Leaderboard for The Great South Roundup (the sun Easter egg on the cruise site).
 *
 * Lives in the Google Sheet "South Family Cruise: Game Scores" (Extensions > Apps Script).
 * Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
 * The web app URL goes in private/data.js as game.leaderboardUrl (encrypted, so the public repo never shows it).
 *
 *   GET  -> { top: [{ player, score, secs, at }], games }   best score per player, highest first
 *   POST -> saves one game (JSON body from game.js), then returns the same as GET
 */
const SHEET = "Scores";
const HEADERS = ["When", "Player", "Shirt #", "Score", "Seconds", "Cousins home", "Wrong houses", "Quiz", "Version"];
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
      Number(b.secs) || 0, Number(b.right) || 0, Number(b.wrong) || 0, String(b.quiz || "").slice(0, 10), Number(b.v) || 1]);
  } finally { lock.releaseLock(); }
  return json(Object.assign({ ok: true }, top_()));
}

function top_() {
  const rows = sheet_().getDataRange().getValues().slice(1).filter(r => r[1] !== "");
  const best = {};
  rows.forEach(r => {
    const p = r[1], score = Number(r[3]);
    if (!best[p] || score > best[p].score) best[p] = { player: p, score: score, secs: Number(r[4]), at: r[0] };
  });
  const top = Object.keys(best).map(k => best[k]).sort((a, b) => b.score - a.score).slice(0, 25);
  return { top: top, games: rows.length };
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
