/* The Great South Roundup: the Easter egg game behind the sun.
   Level 1: round up the cousins and walk each one home to the right family's house.
   Level 2: fly to Miami, catching suitcases, dodging storms, and picking up cousins who ask family questions.
   Level 3: a day in Nassau: visit the sights from the Ports page, answer Bahamas questions from locals in town, and make the ship by 5:00.
   Level 4: a sea day: cousins play hide-and-seek around Wonder of the Seas; find them and get to family dinner by 5:00.
   Level 5: snorkel off CocoCay: spot sea life for a field guide, watch your air, open treasure chests, and visit cousins on floats.
   Level 6: the family photo on the last night: line everyone up in T-shirt order before sunset.
   Bonus games (open after Level 6): Walk to school, a side-scroller through the woods spotting animals from a family song;
   Build a dome, the four steps of a monolithic dome (Airform, foam, rebar, shotcrete).
   All names come from the decrypted site data (D.familyNumbers, and D.profiles once the form answers are in),
   so this public file holds no family details. Scores go to a Google Sheet through an Apps Script web app
   (D.game.leaderboardUrl, kept in the encrypted data; the script is tools/leaderboard.gs); without one they stay on this device. */
(() => {
  "use strict";
  const VERSION = 1;
  const PER_FAMILY = 2;          // cousins per family in each game
  const BONUS_QUESTIONS = 5;     // pop quizzes per game
  const PAR_SECONDS = 180;       // time bonus counts down from here
  // goal: the score that unlocks the next level. Only levels marked ready can be played.
  const LEVELS = [
    { icon: "🏠", name: "Round up the cousins", ready: true, goal: 1800, go: "Start the roundup" }, // a perfect game is about 2,400
    { icon: "✈️", name: "Get to Miami", ready: true, goal: 800, go: "Take off for Miami" },
    { icon: "🐬", name: "Nassau", ready: true, goal: 1000, go: "Head into Nassau" }, { icon: "🚢", name: "The ship", ready: true, goal: 1200, go: "Explore the ship" }, { icon: "🏖️", name: "CocoCay", ready: true, goal: 900, go: "Go snorkeling" }, { icon: "📸", name: "Family photo", ready: true, goal: 1500, go: "Line up for the photo" }
  ];
  // Bonus games: always open, with their own leaderboards (numbered from 11 so they never clash with a level).
  const BONUS = [{ id: 11, icon: "🌲", name: "Walk to school", go: "Start walking" }, { id: 12, icon: "🏗️", name: "Build a dome", go: "Start building" }];
  const lvInfo = l => l > 10 ? BONUS.find(b => b.id === l) : LEVELS[l - 1];
  const lvName = l => l > 10 ? `Bonus: ${lvInfo(l).name}` : `Level ${l}`;
  const FLIGHT = { secs: 75, bag: 10, storm: -50, quiz: 100, smooth: 200, stops: 5, planeY: 2 / 3 }; // planeY: a third of the way up, clear of a steering thumb
  const PTS = { first: 100, second: 50, later: 25, wrong: -25, bonus: 50, perSecond: 3 };
  const COLORS = ["#FF6B5B", "#1B998B", "#2D9CDB", "#8E7CC3", "#F4A259", "#E56B9F", "#5DA34B", "#0B3954", "#C9A227", "#6B8E9E"];
  const PLAYER_KEY = "south-cruise-player", LOCAL_SCORES = "south-cruise-game-scores", BONUS_KEY = "south-cruise-bonus";
  const PROFILE_QS = [ // [profile field, question]; used once D.profiles has answers
    ["treat", "What's my favorite treat?"], ["food", "What's my favorite food?"], ["movie", "What's my favorite movie or show?"],
    ["sport", "What's my favorite sport or team?"], ["hobby", "What do I love to do?"], ["place", "What's my favorite place I've been?"],
    ["music", "What music do I love?"], ["excited", "What am I most excited about on the cruise?"], ["funFact", "Which fun fact is about me?"]
  ];

  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} }
  };
  const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const track = (path, title) => { try { window.gc && window.gc({ path, title, event: true }); } catch {} };

  let D, dlg, people, families, cousins, player = null, level = 1, board = null;

  /* ---------- Family data ---------- */
  function buildFamilies() {
    people = D.familyNumbers.map(([n, name, fam, sex]) => ({ n, name, fam, sex }));
    const dup = {};
    people.forEach(p => { dup[p.name] = (dup[p.name] || 0) + 1; });
    people.forEach(p => { p.label = dup[p.name] > 1 ? `${p.name} #${p.n}` : p.name; p.dupName = dup[p.name] > 1; });
    // The family's parents are its lowest shirt numbers (one for a single name, two for "A & B").
    // Everyone else in the family is a cousin. Shirts 1 and 2 are Grandpa and Grandma, not a house.
    const byFam = {};
    people.forEach(p => (byFam[p.fam] ||= []).push(p));
    families = []; cousins = [];
    Object.entries(byFam).forEach(([fam, list]) => {
      list.sort((a, b) => a.n - b.n);
      const nParents = fam.includes("&") ? 2 : 1;
      const kids = list.slice(nParents);
      if (list.some(p => p.n === 1) || !kids.length) return;
      const f = { fam, parents: list.slice(0, nParents), kids };
      kids.forEach(k => { k.family = f; cousins.push(k); });
      families.push(f);
    });
    families.sort((a, b) => a.parents[0].n - b.parents[0].n);
    families.forEach((f, i) => { f.color = COLORS[i % COLORS.length]; });
  }

  /* ---------- Pop quiz questions ---------- */
  function profileOf(p) { return (D.profiles && D.profiles[p.n]) || null; }
  function makeQuestion(c, parents = false) {
    const kinds = [];
    if (parents) kinds.push({ q: "Who are my parents?", right: c.family.fam, wrong: shuffle(families.filter(f => f !== c.family)).slice(0, 2).map(f => f.fam), weight: 3, cat: "parents" });
    const prof = profileOf(c);
    if (prof) PROFILE_QS.forEach(([field, q]) => {
      if (!prof[field]) return;
      const others = shuffle(cousins.filter(o => o !== c && profileOf(o)?.[field] && profileOf(o)[field] !== prof[field])).slice(0, 2);
      if (others.length === 2) kinds.push({ q, right: prof[field], wrong: others.map(o => profileOf(o)[field]), weight: 3, cat: "favorites" });
    });
    const sibs = c.family.kids.filter(k => k !== c);
    if (sibs.length) {
      const outsiders = shuffle(cousins.filter(o => o.family !== c.family)).slice(0, 2);
      kinds.push({ q: "Which of these is my brother or sister?", right: pick(sibs).label, wrong: outsiders.map(o => o.label), weight: 2, cat: "siblings" });
    }
    // Family history: D.gameTrivia = { category: [[question, right answer, wrong, wrong(, wrong)], ...], ... }
    // (a plain list also works, as one category). Each question is asked at most once a game, and a game moves
    // through the categories before it repeats one, so it doesn't ask several of the same kind in a row.
    const T = D.gameTrivia || [];
    const all = Array.isArray(T) ? T.map(t => ({ cat: "", t })) : Object.entries(T).flatMap(([cat, list]) => list.map(t => ({ cat, t })));
    const fresh = all.filter(x => x.t.length >= 3 && !(G && G.usedTrivia.has(x.t[0])));
    if (G) G.usedCats ||= new Set();
    let pool = fresh.filter(x => !(G && G.usedCats.has(x.cat)));
    if (!pool.length && fresh.length) { G && G.usedCats.clear(); pool = fresh; }
    if (pool.length) {
      const cats = [...new Set(pool.map(x => x.cat))], cat = pick(cats), { t } = pick(pool.filter(x => x.cat === cat)); // each category equally likely
      kinds.push({ q: t[0], right: t[1], wrong: t.slice(2), weight: 4, trivia: t[0], cat });
    }
    if (!kinds.length) return null;
    // Skip kinds already asked this game (brother or sister, parents, favorites, each history category) until they've all had a turn.
    let open = kinds.filter(k => !(G && G.usedCats.has(k.cat)));
    if (!open.length) { G && G.usedCats.clear(); open = kinds; }
    const bag = open.flatMap(k => Array(k.weight).fill(k));
    const k = pick(bag);
    if (G) { if (k.trivia) G.usedTrivia.add(k.trivia); G.usedCats.add(k.cat); }
    return { q: k.q, right: k.right, options: shuffle([k.right, ...k.wrong]) };
  }

  /* ---------- Leaderboard ---------- */
  const lb = {
    get url() { return D.game && D.game.leaderboardUrl; },
    local() { try { return JSON.parse(store.get(LOCAL_SCORES) || "[]"); } catch { return []; } },
    best(rows) {
      const top = {};
      rows.forEach(r => { if (!top[r.player] || r.score > top[r.player].score) top[r.player] = r; });
      return Object.values(top).sort((a, b) => b.score - a.score);
    },
    localBoard() {
      const levels = {};
      [...LEVELS.map((_, i) => i + 1), ...BONUS.map(b => b.id)].forEach(l => { const rows = this.local().filter(r => (r.level || 1) === l); levels[l] = { top: this.best(rows).slice(0, 15), games: rows.length, local: true }; });
      return { levels };
    },
    async top() { return this.url ? (await fetch(this.url)).json() : this.localBoard(); },
    async submit(entry) {
      const rows = this.local(); rows.push(entry); store.set(LOCAL_SCORES, JSON.stringify(rows.slice(-200)));
      if (!this.url) return this.localBoard();
      // A leaderboard script without per-level boards would file Level 2 scores under Level 1, so don't send it any.
      if (entry.level > 1) { const now = await this.top(); if (!now.levels) return now; }
      const r = await fetch(this.url, { method: "POST", body: JSON.stringify(entry) }); // text/plain: no CORS preflight
      return r.json();
    }
  };
  function boardFor(data, lvl) {
    if (!data) return null;
    if (data.levels) return data.levels[lvl] || { top: [], games: 0 };
    return lvl === 1 ? data : lb.localBoard().levels[lvl];
  }
  function boardHTML(data, me) {
    if (!data || !data.top || !data.top.length) return `<p class="rg-muted">No scores yet. Be the first!</p>`;
    const rows = data.top.slice(0, 15).map((r, i) => `<tr class="${r.player === me ? "me" : ""}"><td>${["🥇", "🥈", "🥉"][i] || i + 1}</td><td>${esc(r.player)}</td><td class="num">${Number(r.score).toLocaleString()}</td></tr>`).join("");
    return `<table class="rg-board"><tbody>${rows}</tbody></table>
      <p class="rg-muted">${data.local ? "Scores on this device only (this level isn't on the family leaderboard yet)." : `${data.games || 0} games played by the family so far.`}</p>`;
  }
  // A player's best score on a level: from this device, or from the family board when it's loaded.
  function bestFor(label, lvl) {
    const mine = lb.local().filter(r => r.player === label && (r.level || 1) === lvl).map(r => r.score);
    const onBoard = (boardFor(board, lvl)?.top || []).filter(r => r.player === label).map(r => Number(r.score));
    return Math.max(0, ...mine, ...onBoard);
  }
  const goalMet = (label, lvl) => !!lvInfo(lvl).goal && bestFor(label, lvl) >= LEVELS[lvl - 1].goal;
  // Bonus games open once you've beaten all six levels (the Level 6 goal makes you a Roundup champion).
  // Secret way in: tap the "Bonus games" heading 5 times to open them on this device (5 more closes them).
  const bonusOpen = label => !!label && (store.get(BONUS_KEY) === "1" || goalMet(label, LEVELS.length));
  const canPlay = (label, lvl) => lvl > 10 ? bonusOpen(label) : LEVELS[lvl - 1].ready && (lvl === 1 || (!!label && goalMet(label, lvl - 1)));
  function levelsHTML(label) {
    return `<div class="rg-levels">${LEVELS.map((L, i) => {
      const lvl = i + 1, play = canPlay(label, lvl), prev = LEVELS[i - 1];
      const note = play ? "Play now" : L.ready ? `🔒 Score ${prev.goal.toLocaleString()} in Level ${i} to unlock`
        : prev.goal && label && goalMet(label, i) ? "🔓 Unlocked! Opens soon" : lvl === LEVELS.length ? "🔒 To be announced" : "🔒 Coming soon";
      return `<button type="button" data-lvl="${lvl}" ${play ? "" : "disabled"} aria-pressed="${lvl === level}" class="rg-lv ${lvl === level ? "now" : play ? "open" : "locked"}"><span>Level ${lvl}</span><b>${L.icon} ${L.name}</b><small>${note}</small></button>`;
    }).join("")}</div>
      <p class="rg-kicker rg-bonus-head">Bonus games</p><div class="rg-levels">${BONUS.map(b => { const open = bonusOpen(label);
        return `<button type="button" data-lvl="${b.id}" ${open ? "" : "disabled"} aria-pressed="${b.id === level}" class="rg-lv ${b.id === level ? "now" : open ? "open" : "locked"}"><span>Bonus</span><b>${b.icon} ${b.name}</b><small>${open ? "Play now" : `🔒 Score ${LEVELS[LEVELS.length - 1].goal.toLocaleString()} in Level ${LEVELS.length} to unlock`}</small></button>`; }).join("")}</div>`;
  }
  function howHTML() {
    if (level === 11) return walkHow();
    if (level === 12) return domeHow();
    const next = LEVELS[level], goal = LEVELS[level - 1].goal;
    const tail = next ? `Score <b>${goal.toLocaleString()}</b> to unlock Level ${level + 1}: ${next.name}.` : `Score <b>${goal.toLocaleString()}</b> to be a Great South Roundup champion and open the bonus games! 🏆`;
    const head = `<p class="rg-kicker">Level ${level}: ${LEVELS[level - 1].name}</p>`;
    return level === 1 ? `${head}
        <p><b>The cousins are loose!</b> Walk up to a cousin to scoop them up, then take them home to the right family's house.</p>
        <ul>
          <li>🏠 Right house first try: <b>+${PTS.first}</b> (then +${PTS.second})</li>
          <li>🚪 Wrong house: <b>${PTS.wrong}</b></li>
          <li>❓ Pop quiz right: <b>+${PTS.bonus}</b></li>
          <li>⏱ Finish fast for a time bonus</li>
        </ul>
        <p class="rg-muted">Tap or drag to walk (arrow keys work too). New cousins every game. ${tail}</p>` : level === 6 ? `${head}
        <p><b>The last night!</b> Line everyone up for the big family photo in T-shirt order (the order we joined the family) before the sun goes down. Grandpa and Grandma are already in place.</p>
        <ul>
          <li>📸 Bring the next number up to the photo: <b>+${PHOTO.first}</b> (after a mix-up: +${PHOTO.later})</li>
          <li>🔢 Out of order: <b>${PHOTO.wrong}</b>, and the right person starts to glow</li>
          <li>🔄 Picked up the wrong person? Bump into someone else to swap.</li>
          <li>❓ Family question right: <b>+${PTS.bonus}</b></li>
          <li>🏊 The pool slows you down</li>
          <li>🎉 Everyone in the picture: <b>+${PHOTO.all}</b>, plus <b>+${PHOTO.perSecond}</b> for every second of sunset left</li>
        </ul>
        <p class="rg-muted">Tap or drag to walk (arrow keys work too). A new mix of family every game. ${tail}</p>` : level === 5 ? `${head}
        <p><b>Snorkel time at CocoCay!</b> Swim out from South Beach and fill your field guide with sea life before snorkel time is up.</p>
        <ul>
          <li>📖 A new kind of sea life: <b>+${REEF.spot}</b> (seen it already: +${REEF.again})</li>
          <li>🫧 Watch your air! Swim back to the beach to fill up. Run out: <b>${REEF.noAir}</b></li>
          <li>🪼 Jellyfish sting: <b>${REEF.sting}</b></li>
          <li>💰 Treasure chest: <b>+${REEF.chest}</b>, and its question for <b>+${REEF.quiz}</b></li>
          <li>🛟 Cousins on floats: answer their family question for <b>+${REEF.quiz}</b></li>
          <li>📖 Fill the whole field guide: <b>+${REEF.full}</b></li>
        </ul>
        <p class="rg-muted">Tap or drag to swim (arrow keys work too). The rare ones live far from the beach. ${tail}</p>` : level === 4 ? `${head}
        <p><b>Sea day hide-and-seek!</b> ${SHIP.hiders} cousins are hiding around Wonder of the Seas. Find them all, then meet the family for dinner at 5:00.</p>
        <ul>
          <li>🙈 Find a cousin: <b>+${SHIP.found}</b>, and answer their family question for <b>+${SHIP.quiz}</b></li>
          <li>🔍 Checking a spot takes ${SHIP.lookMin} minutes. Listen for giggles!</li>
          <li>🍦 Ice cream, cookies, and pizza <b>+10 to +15</b>; cupcakes <b>+25</b></li>
          <li>🏆 Find everyone: <b>+${SHIP.all}</b></li>
          <li>🍽️ At the dining room by 5:00: <b>+${SHIP.onTime}</b>. Late: <b>${SHIP.late}</b></li>
        </ul>
        <p class="rg-muted">Tap or drag to walk (arrow keys work too). ${tail}</p>` : level === 3 ? `${head}
        <p><b>A day in Nassau!</b> The ship docks at 8:00 am and leaves at 5:00 pm. See as much as you can, then get back aboard.</p>
        <ul>
          <li>📍 Visit a sight: <b>+${NASSAU.sight}</b>, and answer its question for <b>+${NASSAU.quiz}</b> (each visit takes ${NASSAU.visitMin} minutes)</li>
          <li>🧭 Meet a local (tour guide, drummer, or pirate!): answer their Bahamas question for <b>+${NASSAU.quiz}</b></li>
          <li>🐚 Shells <b>+10</b>, 🥥 coconuts <b>+15</b>, 🪙 pirate coins <b>+25</b> (new ones keep turning up)</li>
          <li>🛵 Watch for traffic: <b>${NASSAU.hit}</b> and ${NASSAU.hitMin} minutes lost</li>
          <li>🚢 Back aboard by 5:00: <b>+${NASSAU.onTime}</b>. Miss the ship: <b>${NASSAU.missed}</b>!</li>
        </ul>
        <p class="rg-muted">Tap or drag to walk (arrow keys work too). ${tail}</p>` : `${head}
        <p><b>Everybody aboard!</b> Fly the family plane to Miami and pick up cousins on the way.</p>
        <ul>
          <li>🧳 Catch a suitcase: <b>+${FLIGHT.bag}</b></li>
          <li>⛈️ Hit a storm: <b>${FLIGHT.storm}</b></li>
          <li>❓ Family question right: <b>+${FLIGHT.quiz}</b></li>
          <li>😎 No storms at all: <b>+${FLIGHT.smooth}</b> (one or two: +${FLIGHT.smooth / 2})</li>
        </ul>
        <p class="rg-muted">Drag left and right to steer (arrow keys work too). ${tail}</p>`;
  }

  function domeHow() {
    return `<p class="rg-kicker">Bonus game: Build a dome</p>
        <p><b>Build a monolithic dome</b> the way the real crews do it, one step at a time, before each step's clock runs out.</p>
        <ul>
          <li>🎈 <b>Inflate the Airform:</b> hold to run the blower and keep the air in the green (wind gusts push it down). Too much pressure: <b>${DOME.over}</b></li>
          <li>🧽 <b>Spray the foam:</b> point and hold to spray. About 3 inches everywhere: <b>+${DOME.good}</b> a piece; too thick: <b>${DOME.thick}</b></li>
          <li>🔩 <b>Hang the rebar:</b> tap when the marker lines up with the glowing spot. Perfect: <b>+${DOME.perfect}</b></li>
          <li>🏗️ <b>Spray the shotcrete:</b> start at the bottom; it sloughs off above a bare spot (<b>${DOME.slough}</b>). Just right: <b>+${DOME.creteGood}</b> a piece</li>
          <li>⏱ Finish a step early: <b>+${DOME.perSec}</b> a second. Finish all four: <b>+${DOME.done}</b></li>
        </ul>
        <p class="rg-muted">On a keyboard, hold space to blow or spray, and use left and right to aim.</p>`;
  }
  function walkHow() {
    const W = D.walkToSchool || {};
    return `<p class="rg-kicker">Bonus game: Walk to school</p>
        ${W.intro ? `<p>${esc(W.intro)}</p>` : ""}
        <ul>
          <li>🦘 Tap anywhere (or press space) to jump logs, rocks, stumps, fences, and puddles. Three bumps and you're tardy!</li>
          <li>👆 Tap an animal to spot it (you jump too, so tap away): <b>+${WALK.spot}</b>, and <b>+${WALK.kind}</b> more for a new kind</li>
          <li>🎵 Spot every animal in the song: <b>+${WALK.song}</b></li>
          <li>🫐 Huckleberries <b>+${WALK.berry}</b></li>
          <li>🏫 Make it to school: <b>+${WALK.school}</b>, plus <b>+${WALK.heart}</b> for each heart left</li>
        </ul>
        <p class="rg-muted">The trail gets faster as you go. On a keyboard, press down (or S) to spot the closest animal.</p>`;
  }

  /* ---------- Dialog shell ---------- */
  function ensureDialog() {
    if (dlg) return;
    dlg = document.createElement("dialog");
    dlg.className = "gamebox";
    dlg.innerHTML = `
      <div class="rg-screen" id="gIntro"></div>
      <div class="rg-screen rg-play hidden" id="gPlay">
        <div class="rg-hud"><span id="gHome">🏠 0/0</span><span id="gScore">⭐ 0</span><span id="gTime">⏱ 0:00</span><button class="rg-x" data-close aria-label="Close the game">✕</button></div>
        <div class="rg-stage"><canvas id="gCanvas"></canvas></div>
        <div class="rg-quiz hidden" id="gQuiz"></div>
      </div>
      <div class="rg-screen hidden" id="gDone"></div>`;
    document.body.appendChild(dlg);
    dlg.addEventListener("click", e => { if (e.target.closest("[data-close]")) close(); });
    dlg.addEventListener("close", stopGame);
  }
  function show(id) { ["gIntro", "gPlay", "gDone"].forEach(s => dlg.querySelector("#" + s).classList.toggle("hidden", s !== id)); }
  function close() { stopGame(); dlg.close(); }

  function intro() {
    show("gIntro");
    const saved = Number(store.get(PLAYER_KEY));
    const groups = {};
    people.forEach(p => (groups[p.fam] ||= []).push(p));
    const opts = Object.entries(groups).map(([fam, list]) => `<optgroup label="${esc(fam)}">${list.map(p => `<option value="${p.n}" ${p.n === saved ? "selected" : ""}>${esc(p.name)} (#${p.n})</option>`).join("")}</optgroup>`).join("");
    const el = dlg.querySelector("#gIntro");
    el.innerHTML = `
      <button class="rg-x" data-close aria-label="Close the game">✕</button>
      <div class="rg-title"><span class="rg-sun">☀️</span><h2>The Great South Roundup</h2><p>You found the secret game!</p></div>
      <div id="gLevels"></div>
      <div class="rg-how" id="gHow"></div>
      <label class="rg-who">Who's playing?
        <select id="gWho"><option value="">Pick your name...</option>${opts}</select></label>
      <button class="rg-go" id="gGo"></button>
      <h3 class="rg-h3" id="gBoardHead"></h3>
      <div id="gBoard"></div>`;
    const who = el.querySelector("#gWho"), go = el.querySelector("#gGo");
    const chosen = () => people.find(p => p.n === Number(who.value)) || null;
    const refresh = () => {
      player = chosen();
      const label = player && player.label;
      if (!canPlay(label, level)) level = 1;
      go.disabled = !player; go.textContent = lvInfo(level).go;
      el.querySelector("#gHow").innerHTML = howHTML();
      el.querySelector("#gLevels").innerHTML = levelsHTML(label);
      el.querySelector("#gLevels").querySelectorAll("[data-lvl]").forEach(b => b.onclick = () => { level = Number(b.dataset.lvl); refresh(); });
      el.querySelector(".rg-bonus-head").onclick = () => {
        const now = Date.now(); taps = now - lastTap < 1500 ? taps + 1 : 1; lastTap = now;
        if (taps < 5) return;
        taps = 0; store.set(BONUS_KEY, store.get(BONUS_KEY) === "1" ? "" : "1"); refresh();
      };
      const box = el.querySelector("#gBoard");
      el.querySelector("#gBoardHead").textContent = `🏆 ${lvName(level)} leaderboard`;
      box.innerHTML = board ? boardHTML(boardFor(board, level), label) : `<p class="rg-muted">${boardErr ? "Couldn't reach the leaderboard right now." : "Loading the leaderboard..."}</p>`;
    };
    let boardErr = false, taps = 0, lastTap = 0;
    who.onchange = () => { store.set(PLAYER_KEY, who.value); refresh(); };
    go.onclick = () => { if (player) startLevel(); };
    refresh();
    lb.top().then(d => { board = d; }).catch(() => { boardErr = true; }).then(() => { if (!G) refresh(); });
  }
  const startLevel = () => level === 11 ? startWalk() : level === 12 ? startDome() : [startGame, startFlight, startNassau, startShip, startReef, startPhoto][level - 1]();

  /* ---------- Game ---------- */
  let G = null, raf = 0;

  function startGame() {
    show("gPlay");
    track("game-start", "Started the roundup game");
    const chosen = families.flatMap(f => shuffle(f.kids).slice(0, PER_FAMILY));
    const quizIdx = new Set(shuffle(chosen.map((_, i) => i)).slice(0, BONUS_QUESTIONS));
    const canvas = dlg.querySelector("#gCanvas");
    G = {
      lvl: 1, canvas, ctx: canvas.getContext("2d"), w: 0, h: 0, s: 1,
      p: { x: 0, y: 0, tx: null, ty: null, dir: 1, step: 0 },
      keys: {}, pointer: false,
      cousins: chosen.map((c, i) => ({ c, x: 0, y: 0, tx: 0, ty: 0, retarget: 0, shy: Math.random() < 0.35, state: "loose", quiz: quizIdx.has(i), misses: 0, tried: new Set(), step: Math.random() * 6, bubble: null })),
      carry: null, houses: [], fx: [], score: 0, right: 0, wrong: 0, quizRight: 0, quizzes: 0,
      t: 0, paused: false, last: performance.now(), done: false, homeCount: 0, total: chosen.length,
      wrongCooldown: 0, intro: 3, usedTrivia: new Set()
    };
    layout(true);
    begin(() => layout(false));
  }

  // Controls and the frame loop, shared by the levels.
  function begin(onResize) {
    const canvas = G.canvas;
    // Re-lay out whenever the game area changes size (rotating an iPad, Safari's toolbars sliding away), not just on window resizes.
    const g = G;
    G.onResize = () => { cancelAnimationFrame(g.resizeRaf); g.resizeRaf = requestAnimationFrame(() => { if (G === g && canvas.clientWidth && (canvas.clientWidth !== G.w || canvas.clientHeight !== G.h)) onResize(); }); };
    window.addEventListener("resize", G.onResize);
    if (window.ResizeObserver) { G.ro = new ResizeObserver(G.onResize); G.ro.observe(canvas.parentNode); }
    G.onKey = e => {
      const k = { ArrowUp: "u", ArrowDown: "d", ArrowLeft: "l", ArrowRight: "r", w: "u", s: "d", a: "l", d: "r", W: "u", S: "d", A: "l", D: "r" }[e.key];
      if (!k) return;
      if (dlg.querySelector("#gQuiz").classList.contains("hidden")) e.preventDefault();
      G.keys[k] = e.type === "keydown";
      if (G.keys[k]) { G.p.tx = G.p.ty = null; }
    };
    window.addEventListener("keydown", G.onKey); window.addEventListener("keyup", G.onKey);
    const aim = e => { const r = canvas.getBoundingClientRect(); G.p.tx = e.clientX - r.left; G.p.ty = e.clientY - r.top; };
    canvas.onpointerdown = e => { G.pointer = true; canvas.setPointerCapture(e.pointerId); aim(e); };
    canvas.onpointermove = e => { if (G.pointer) aim(e); };
    canvas.onpointerup = canvas.onpointercancel = () => { G.pointer = false; };
    hudLast = ""; hud();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(loop);
  }

  function stopGame() {
    cancelAnimationFrame(raf);
    if (!G) return;
    window.removeEventListener("resize", G.onResize);
    if (G.ro) G.ro.disconnect();
    window.removeEventListener("keydown", G.onKey); window.removeEventListener("keyup", G.onKey);
    if (G.onKey2) window.removeEventListener("keydown", G.onKey2);
    if (G.extraKeys) G.extraKeys.forEach(([t, f]) => window.removeEventListener(t, f));
    G.canvas.onpointerup = G.canvas.onpointercancel = G.canvas.onpointermove = null;
    dlg.querySelector("#gQuiz").classList.add("hidden");
    G = null;
  }

  function sizeCanvas() {
    const c = G.canvas, dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = c.clientWidth, h = c.clientHeight;
    const oldW = G.w || w, oldH = G.h || h;
    c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
    G.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    G.w = w; G.h = h; G.s = clamp(Math.min(w, h) / 520, 0.75, 1.3);
    return { w, h, oldW, oldH };
  }
  // Houses sit along the long sides of the field: top and bottom rows when wide, left and right columns when tall.
  function layout(first) {
    const { w, h, oldW, oldH } = sizeCanvas();
    const n = families.length, half = Math.ceil(n / 2), gap = 8 * G.s;
    G.houses = families.map((f, i) => {
      const side = i < half ? 0 : 1, k = side ? i - half : i, cnt = side ? n - half : half;
      let x, y, hw, hh;
      if (w >= h) {
        hw = (w - gap * (cnt + 1)) / cnt; hh = clamp(h * 0.2, 60, 120);
        x = gap + k * (hw + gap); y = side ? h - hh - gap : gap;
      } else {
        hw = clamp(w * 0.27, 84, 150); hh = Math.min((h - gap * (cnt + 1)) / cnt, hw * 1.05);
        const space = (h - hh * cnt) / (cnt + 1); // spread the houses evenly down each side
        y = space + k * (hh + space); x = side ? w - hw - gap : gap;
      }
      const old = G.houses.find(o => o.f === f);
      return { f, x, y, w: hw, h: hh, home: old ? old.home : 0, glow: old ? old.glow : 0, need: G.cousins.filter(c => c.c.family === f).length };
    });
    const fieldBox = field();
    if (first) {
      G.p.x = w / 2; G.p.y = h / 2;
      G.cousins.forEach(c => { // start everyone a few steps away from the player
        let pt; do { pt = randomSpot(fieldBox); } while (Math.hypot(pt.x - w / 2, pt.y - h / 2) < 90 * G.s);
        c.x = pt.x; c.y = pt.y; c.tx = c.x; c.ty = c.y;
      });
    } else {
      const sx = w / oldW, sy = h / oldH;
      [G.p, ...G.cousins].forEach(o => { o.x *= sx; o.y *= sy; if (o.tx != null) { o.tx *= sx; o.ty *= sy; } });
    }
  }
  function field() {
    const pad = 14 * G.s;
    if (G.w >= G.h) { const top = G.houses[0].y + G.houses[0].h, bot = G.houses[G.houses.length - 1].y; return { x0: pad, x1: G.w - pad, y0: top + pad * 2, y1: bot - pad }; }
    const left = G.houses[0].x + G.houses[0].w, right = G.houses[G.houses.length - 1].x;
    return { x0: left + pad, x1: right - pad, y0: pad * 2, y1: G.h - pad };
  }
  const randomSpot = b => ({ x: b.x0 + Math.random() * (b.x1 - b.x0), y: b.y0 + Math.random() * (b.y1 - b.y0) });

  function loop(now) {
    if (!G) return;
    const dt = Math.min(0.05, (now - G.last) / 1000); G.last = now;
    const [step, paint] = G.lvl === 11 ? [updateWalk, drawWalk] : G.lvl === 12 ? [updateDome, drawDome] : [[update, draw], [updateFlight, drawFlight], [updateNassau, drawNassau], [updateShip, drawShip], [updateReef, drawReef], [updatePhoto, drawPhoto]][G.lvl - 1];
    if (!G.paused && !G.done) step(dt);
    paint();
    raf = requestAnimationFrame(loop);
  }

  function update(dt) {
    const p = G.p, s = G.s, speed = 230 * s;
    G.t += dt; G.intro = Math.max(0, G.intro - dt); G.wrongCooldown = Math.max(0, G.wrongCooldown - dt);
    const [vx, vy, m] = walk(dt), R = 12 * s;
    // Houses: bump into them. With a cousin in tow, walking straight into a house is a drop-off;
    // brushing past a corner on the way somewhere else isn't.
    for (const H of G.houses) {
      const B = bumpBox(H);
      if (p.x + R > B.x && p.x - R < B.x + B.w && p.y + R > B.y && p.y - R * 2 < B.y + B.h) {
        const [ix, iy] = pushOut(p, B, R); // the direction into the house
        if (G.carry && m && vx * ix + vy * iy > 0.6) tryDeliver(H);
      }
      H.glow = Math.max(0, H.glow - dt);
    }
    // Cousins wander; shy ones scoot away when you get close.
    const fb = field();
    G.cousins.forEach(c => {
      if (c.state === "loose") {
        const dx = c.x - p.x, dy = c.y - p.y, d = Math.hypot(dx, dy);
        let cs = 45 * s;
        if (c.shy && d < 110 * s && !G.carry) { c.tx = c.x + dx / d * 80 * s; c.ty = c.y + dy / d * 80 * s; cs = speed * 0.55; c.retarget = 0.6; }
        c.retarget -= dt;
        if (c.retarget <= 0) { const pt = randomSpot(fb); c.tx = pt.x; c.ty = pt.y; c.retarget = 2 + Math.random() * 3; }
        const ex = c.tx - c.x, ey = c.ty - c.y, ed = Math.hypot(ex, ey);
        if (ed > 2) { c.x += ex / ed * cs * dt; c.y += ey / ed * cs * dt; c.step += dt * 10; c.dir = Math.sign(ex) || 1; }
        c.x = clamp(c.x, fb.x0, fb.x1); c.y = clamp(c.y, fb.y0, fb.y1);
        if (!G.carry && d < R * 2.2) scoop(c);
      } else if (c.state === "carried") {
        const bx = p.x - p.dir * 22 * s, by = p.y + 4 * s, dx = bx - c.x, dy = by - c.y, d = Math.hypot(dx, dy);
        if (d > 2) { const k = Math.min(1, dt * 10); c.x += dx * k; c.y += dy * k; c.step += dt * 12; c.dir = p.dir; }
      } else if (c.state === "going") {
        const H = c.house, dx = H.x + H.w / 2 - c.x, dy = H.y + H.h / 2 - c.y, d = Math.hypot(dx, dy);
        c.x += dx * Math.min(1, dt * 6); c.y += dy * Math.min(1, dt * 6); c.step += dt * 12;
        if (d < 6) { c.state = "home"; H.home++; G.homeCount++; hud(); if (G.homeCount === G.total) finish(); }
      }
      if (c.bubble) { c.bubble.t -= dt; if (c.bubble.t <= 0) c.bubble = null; }
    });
    G.fx = G.fx.filter(f => (f.t -= dt) > 0);
    G.fx.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += (f.g || 0) * dt; });
    hud();
  }

  // Player movement, shared by the walking levels: keys, or walk toward the tapped spot. Returns the direction and whether moving.
  function walk(dt, mul = 1) {
    const p = G.p, s = G.s, speed = 230 * s * mul, R = 12 * s;
    let vx = (G.keys.r ? 1 : 0) - (G.keys.l ? 1 : 0), vy = (G.keys.d ? 1 : 0) - (G.keys.u ? 1 : 0), boost = 1;
    if (!vx && !vy && p.tx != null) {
      const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy);
      if (d > 4) { vx = dx / d; vy = dy / d; boost = clamp(d / (110 * s), 1, 2.2); } else if (!G.pointer) { p.tx = p.ty = null; }
    }
    const m = Math.hypot(vx, vy);
    if (m) { vx /= m; vy /= m; p.x += vx * speed * boost * dt; p.y += vy * speed * boost * dt; p.step += dt * 12; if (vx) p.dir = Math.sign(vx); }
    p.x = clamp(p.x, R, G.w - R); p.y = clamp(p.y, R * 2, G.h - R);
    return [vx, vy, m];
  }

  // The solid part of a house: its walls plus the middle of the roof, not the empty sky beside the roof's slope.
  function bumpBox(H) {
    const roof = Math.min(H.h * 0.32, 34 * G.s), top = H.y + roof * 0.5;
    return { x: H.x + 4, y: top, w: H.w - 8, h: H.y + H.h - top };
  }

  function pushOut(o, H, R) {
    const l = o.x + R - H.x, r = H.x + H.w - (o.x - R), t = o.y + R - H.y, b = H.y + H.h - (o.y - R * 2);
    const mn = Math.min(l, r, t, b);
    if (mn === l) o.x -= l; else if (mn === r) o.x += r; else if (mn === t) o.y -= t; else o.y += b;
    // Slide along the wall toward the tapped spot; stop only if that spot is inside the house.
    if (o.tx != null && o.tx > H.x && o.tx < H.x + H.w && o.ty > H.y && o.ty < H.y + H.h && !G.pointer) o.tx = o.ty = null;
    return mn === l ? [1, 0] : mn === r ? [-1, 0] : mn === t ? [0, 1] : [0, -1];
  }

  function scoop(c) {
    c.state = "carried"; G.carry = c;
    c.bubble = { text: `I'm ${c.c.label}! Take me home!`, t: 2.6 };
    if (c.quiz) quiz(c);
  }

  function tryDeliver(H) {
    const c = G.carry;
    if (H.f === c.c.family) {
      const pts = c.misses === 0 ? PTS.first : c.misses === 1 ? PTS.second : PTS.later;
      G.score += pts; G.right++;
      c.state = "going"; c.house = H; G.carry = null; c.bubble = null;
      float(H.x + H.w / 2, H.y + H.h / 2, `+${pts}`, "#1B998B");
      confetti(H.x + H.w / 2, H.y + H.h / 2, H.f.color);
    } else if (!c.tried.has(H) && G.wrongCooldown <= 0) {
      c.tried.add(H); // each wrong house costs points once per cousin
      G.score += PTS.wrong; G.wrong++; c.misses++; G.wrongCooldown = 1;
      float(G.p.x, G.p.y - 30 * G.s, `${PTS.wrong}`, "#FF6B5B");
      const hint = c.misses >= 2;
      if (hint) G.houses.forEach(h => { if (h.f === c.c.family) h.glow = 4; });
      c.bubble = { text: hint ? "That's not it! Look for the glowing house." : "Nope, that's not my house!", t: 2.2 };
    }
    hud();
  }

  function quiz(c) {
    const q = makeQuestion(c.c);
    if (q) ask(q, `❓ Pop quiz for +${PTS.bonus}`, PTS.bonus, `<b>${esc(c.c.label)} asks:</b> `);
  }
  // Pause and ask a question; right answers add points.
  function ask(q, kicker, pts, lead = "") {
    const g = G;
    g.paused = true; g.quizzes++;
    const el = dlg.querySelector("#gQuiz");
    el.innerHTML = `<div class="rg-card"><p class="rg-kicker">${kicker}</p><p class="rg-q">${lead}${esc(q.q)}</p>
      <div class="rg-opts">${q.options.map(o => `<button>${esc(o)}</button>`).join("")}</div></div>`;
    el.classList.remove("hidden");
    el.querySelectorAll(".rg-opts button").forEach(b => b.onclick = () => {
      const ok = b.textContent === q.right;
      el.querySelectorAll(".rg-opts button").forEach(x => { x.disabled = true; if (x.textContent === q.right) x.classList.add("right"); });
      if (!ok) b.classList.add("wrong");
      if (ok) { g.score += pts; g.quizRight++; float(g.p.x, g.p.y - 30 * g.s, `+${pts}`, "#1B998B"); }
      hud();
      const resume = () => { if (G !== g) return; el.classList.add("hidden"); g.paused = false; g.last = performance.now(); };
      const card = el.querySelector(".rg-card");
      if (ok) { card.insertAdjacentHTML("beforeend", `<p class="rg-fix ok">🎉 Correct! +${pts}</p>`); setTimeout(resume, 900); return; }
      // A wrong answer: say what the right one is, and wait until they've read it.
      card.insertAdjacentHTML("beforeend", `<p class="rg-fix">Not quite! The answer is <b>${esc(q.right)}</b>.</p><button class="rg-go rg-ok">Got it</button>`);
      card.querySelector(".rg-ok").onclick = resume;
    });
  }

  function float(x, y, text, color) { G.fx.push({ kind: "text", x, y, vx: 0, vy: -40, t: 1.1, text, color }); }
  function confetti(x, y, color) {
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, v = 60 + Math.random() * 140;
      G.fx.push({ kind: "dot", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 80, g: 260, t: 0.9 + Math.random() * 0.4, color: Math.random() < 0.5 ? color : "#FFC857" });
    }
  }

  let hudLast = "";
  function hud() {
    if (!G) return;
    const parts = G.lvl === 12 ? [`🏗️ Step ${G.stage + 1}/4`, `⭐ ${Math.round(G.score).toLocaleString()}`, `⏱ ${mmss(Math.max(0, domeLimits() - G.st))}`]
      : G.lvl === 11 ? [`🐾 ${G.spotted}`, `⭐ ${G.score.toLocaleString()}`, G.hearts > 0 ? "❤️".repeat(G.hearts) : "💔"]
      : G.lvl === 6 ? [`📸 ${G.placed}/${G.total}`, `⭐ ${G.score.toLocaleString()}`, `🌅 ${mmss(Math.max(0, PHOTO.secs - G.t))}`]
      : G.lvl === 2 ? [`🧳 ${G.bags}`, `⭐ ${G.score.toLocaleString()}`, `🛬 ${mmss(Math.max(0, FLIGHT.secs - G.t))}`]
      : G.lvl === 5 ? [`📖 ${G.guide.size}/${CREATURES.length}`, `⭐ ${G.score.toLocaleString()}`, `⏱ ${mmss(Math.max(0, REEF.secs - G.t))}`]
      : G.lvl === 4 ? [`🙈 ${G.found}/${G.hiders.length}`, `⭐ ${G.score.toLocaleString()}`, `${clockMin() >= 16 * 60 ? "🍽️" : "🕗"} ${clockText(clockMin())}`]
      : G.lvl === 3 ? [`📍 ${G.seen}/${SIGHTS.length}`, `⭐ ${G.score.toLocaleString()}`, `${clockMin() >= 16 * 60 ? "📣" : "🕗"} ${clockText(clockMin())}`] : [`🏠 ${G.homeCount}/${G.total}`, `⭐ ${G.score.toLocaleString()}`, `⏱ ${mmss(G.t)}`], key = parts.join("|");
    if (key === hudLast) return;
    hudLast = key;
    ["#gHome", "#gScore", "#gTime"].forEach((id, i) => { dlg.querySelector(id).textContent = parts[i]; });
  }

  /* ---------- Drawing ---------- */
  function draw() {
    const { ctx, w, h, s } = G;
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#A8DD8C"); g.addColorStop(1, "#86C96E");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // A few flowers, placed the same way every frame.
    for (let i = 0; i < 40; i++) {
      const fx = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1 * w, fy = (Math.sin(i * 78.233) * 12543.123 % 1 + 1) % 1 * h;
      ctx.fillStyle = ["#FFF8EE", "#FFC857", "#FF9F8F"][i % 3]; ctx.beginPath(); ctx.arc(fx, fy, 2.2 * s, 0, 7); ctx.fill();
    }
    G.houses.forEach(drawHouse);
    const order = [...G.cousins.filter(c => c.state !== "home")].sort((a, b) => a.y - b.y);
    order.forEach(c => drawPerson(c.x, c.y, "#FFFFFF", c.c.sex === "F", c.c.label, c.step, c.dir || 1, false));
    drawPerson(G.p.x, G.p.y, "#FFC857", player.sex === "F", "You", G.p.step, G.p.dir, true);
    order.forEach(c => { if (c.bubble) bubble(c.x, c.y - 44 * s, c.bubble.text); });
    drawFx();
    drawIntro("Round up the cousins!");
  }

  function drawFx() {
    const { ctx, s } = G;
    G.fx.forEach(f => {
      ctx.globalAlpha = Math.min(1, f.t * 2);
      if (f.kind === "text") { ctx.fillStyle = f.color; ctx.font = `800 ${Math.round(20 * s)}px "DM Sans", sans-serif`; ctx.textAlign = "center"; ctx.fillText(f.text, f.x, f.y); }
      else { ctx.fillStyle = f.color; ctx.fillRect(f.x, f.y, 5 * s, 5 * s); }
      ctx.globalAlpha = 1;
    });
  }
  function drawIntro(text) {
    const { ctx, w, h, s } = G;
    if (G.intro > 0) {
      ctx.save(); ctx.globalAlpha = Math.min(1, G.intro); ctx.textAlign = "center"; ctx.lineWidth = 5; ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.fillStyle = "#0B3954";
      ctx.font = `800 ${Math.round(24 * s)}px "Bricolage Grotesque", Georgia, serif`;
      ctx.strokeText(text, w / 2, h / 2 - 40 * s); ctx.fillText(text, w / 2, h / 2 - 40 * s); ctx.restore();
    }
  }

  function drawHouse(H) {
    const { ctx, s } = G, roof = Math.min(H.h * 0.32, 34 * s);
    ctx.save();
    if (H.glow > 0) { ctx.shadowColor = "#FFE08A"; ctx.shadowBlur = 18 + 10 * Math.sin(G.t * 10); }
    ctx.fillStyle = H.f.color;
    ctx.beginPath(); ctx.moveTo(H.x - 3, H.y + roof); ctx.lineTo(H.x + H.w / 2, H.y); ctx.lineTo(H.x + H.w + 3, H.y + roof); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#FFF8EE"; roundRect(H.x + 4, H.y + roof, H.w - 8, H.h - roof, 6 * s); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = H.f.color; ctx.globalAlpha = 0.18; roundRect(H.x + 4, H.y + roof, H.w - 8, H.h - roof, 6 * s); ctx.fill(); ctx.globalAlpha = 1;
    // Name, split over two lines at the "&".
    const parts = H.f.fam.includes("&") ? H.f.fam.split(/\s*&\s*/).map((t, i) => i === 0 ? t + " &" : t) : [H.f.fam];
    let fs = Math.round(13 * s);
    ctx.font = `700 ${fs}px "DM Sans", sans-serif`;
    while (fs > 9 && Math.max(...parts.map(t => ctx.measureText(t).width)) > H.w - 14) { fs--; ctx.font = `700 ${fs}px "DM Sans", sans-serif`; }
    ctx.fillStyle = "#0B3954"; ctx.textAlign = "center";
    const body = H.h - roof, cy = H.y + roof + body / 2 - (parts.length - 1) * fs * 0.55 - 4 * s;
    parts.forEach((t, i) => ctx.fillText(t, H.x + H.w / 2, cy + i * fs * 1.1 + fs * 0.35));
    // A dot for each cousin this house is waiting on.
    const r = 4 * s, total = H.need, dy = H.y + H.h - 9 * s;
    for (let i = 0; i < total; i++) {
      ctx.beginPath(); ctx.arc(H.x + H.w / 2 + (i - (total - 1) / 2) * r * 3, dy, r, 0, 7);
      ctx.fillStyle = i < H.home ? H.f.color : "rgba(11,57,84,.18)"; ctx.fill();
    }
    ctx.restore();
  }

  function drawPerson(x, y, shirt, girl, name, step, dir, isPlayer) {
    const { ctx, s } = G, bob = Math.sin(step) * 2 * s;
    ctx.save();
    ctx.fillStyle = "rgba(0,0,0,.15)"; ctx.beginPath(); ctx.ellipse(x, y + 12 * s, 11 * s, 4 * s, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = "#1C2B36"; ctx.lineWidth = 3 * s; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(x - 4 * s, y + 4 * s); ctx.lineTo(x - 4 * s + bob, y + 11 * s); ctx.moveTo(x + 4 * s, y + 4 * s); ctx.lineTo(x + 4 * s - bob, y + 11 * s); ctx.stroke();
    ctx.fillStyle = shirt; ctx.strokeStyle = "rgba(11,57,84,.35)"; ctx.lineWidth = 1;
    roundRect(x - 9 * s, y - 10 * s, 18 * s, 16 * s, 5 * s); ctx.fill(); ctx.stroke();
    const hy = y - 18 * s;
    if (girl) { ctx.fillStyle = "#6B4226"; ctx.beginPath(); ctx.arc(x - 8 * s, hy + 3 * s, 3.5 * s, 0, 7); ctx.arc(x + 8 * s, hy + 3 * s, 3.5 * s, 0, 7); ctx.fill(); }
    ctx.fillStyle = "#F2C9A0"; ctx.beginPath(); ctx.arc(x, hy, 8 * s, 0, 7); ctx.fill();
    ctx.fillStyle = "#6B4226"; ctx.beginPath(); ctx.arc(x, hy - 1 * s, 8.2 * s, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();
    if (isPlayer) { ctx.fillStyle = "#0B3954"; ctx.fillRect(x - 9 * s, hy - 9 * s, 18 * s, 4 * s); ctx.fillRect(x - 6 * s, hy - 13 * s, 12 * s, 5 * s); ctx.fillStyle = "#FFC857"; ctx.fillRect(x - 2 * s, hy - 12 * s, 4 * s, 3 * s); }
    ctx.fillStyle = "#1C2B36"; ctx.beginPath(); ctx.arc(x - 3 * s + dir * 1.2 * s, hy + 1 * s, 1.2 * s, 0, 7); ctx.arc(x + 3 * s + dir * 1.2 * s, hy + 1 * s, 1.2 * s, 0, 7); ctx.fill();
    ctx.font = `700 ${Math.round(11 * s)}px "DM Sans", sans-serif`; ctx.textAlign = "center";
    ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.strokeText(name, x, hy - 13 * s - (isPlayer ? 4 * s : 0));
    ctx.fillStyle = isPlayer ? "#B5651D" : "#0B3954"; ctx.fillText(name, x, hy - 13 * s - (isPlayer ? 4 * s : 0));
    ctx.restore();
  }

  function bubble(x, y, text) {
    const { ctx, s, w } = G;
    ctx.save();
    ctx.font = `600 ${Math.round(12 * s)}px "DM Sans", sans-serif`;
    const tw = ctx.measureText(text).width + 16 * s, th = 22 * s;
    const bx = clamp(x - tw / 2, 4, w - tw - 4), by = Math.max(4, y - th);
    ctx.fillStyle = "#fff"; ctx.strokeStyle = "rgba(11,57,84,.25)";
    roundRect(bx, by, tw, th, 10 * s); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#1C2B36"; ctx.textAlign = "center"; ctx.fillText(text, bx + tw / 2, by + th * 0.68);
    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    const c = G.ctx; c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  /* ---------- Level 2: Get to Miami ---------- */
  function startFlight() {
    show("gPlay");
    track("game-start-2", "Started Get to Miami");
    const canvas = dlg.querySelector("#gCanvas"), riders = shuffle(cousins);
    G = {
      lvl: 2, canvas, ctx: canvas.getContext("2d"), w: 0, h: 0, s: 1, p: { x: 0, y: 0, tx: null, ty: null }, keys: {}, pointer: false,
      objs: [], stops: riders.slice(0, FLIGHT.stops).map((c, i) => ({ c, at: FLIGHT.secs * (i + 1) / (FLIGHT.stops + 1), done: false })), usedTrivia: new Set(),
      fx: [], score: 0, bags: 0, storms: 0, shake: 0, spawn: 0, quizRight: 0, quizzes: 0,
      t: 0, paused: false, last: performance.now(), done: false, intro: 3
    };
    sizeCanvas();
    G.p.x = G.w / 2; G.p.y = G.h * FLIGHT.planeY;
    begin(() => { const { w, h, oldW, oldH } = sizeCanvas(); [G.p, ...G.objs].forEach(o => { o.x *= w / oldW; o.y *= h / oldH; }); G.p.y = h * FLIGHT.planeY; G.p.tx = null; });
  }

  function updateFlight(dt) {
    const p = G.p, s = G.s, prog = G.t / FLIGHT.secs, R = 20 * s;
    G.t += dt; G.intro = Math.max(0, G.intro - dt); G.shake = Math.max(0, G.shake - dt);
    const kx = (G.keys.r ? 1 : 0) - (G.keys.l ? 1 : 0);
    if (kx) p.x += kx * 380 * s * dt; else if (p.tx != null) p.x += (p.tx - p.x) * Math.min(1, dt * 12);
    p.x = clamp(p.x, R, G.w - R);
    G.spawn -= dt;
    if (G.spawn <= 0 && G.t < FLIGHT.secs - 2.5) {
      G.spawn = 0.62 - 0.17 * prog;
      const storm = Math.random() < 0.28 + 0.14 * prog, r = (storm ? 26 : 14) * s;
      G.objs.push({ storm, r, x: r + Math.random() * (G.w - 2 * r), y: -r });
    }
    const vy = G.h / (2.7 - 0.7 * prog);
    G.objs = G.objs.filter(o => {
      o.y += vy * dt;
      if (Math.hypot(o.x - p.x, o.y - p.y) < R + o.r * 0.75) {
        if (!o.storm) { G.bags++; G.score += FLIGHT.bag; float(o.x, o.y, `+${FLIGHT.bag}`, "#0B3954"); return false; }
        if (!G.shake) { G.shake = 1.2; G.storms++; G.score += FLIGHT.storm; float(p.x, p.y - 34 * s, `${FLIGHT.storm}`, "#C0392B"); return false; }
      }
      return o.y < G.h + o.r;
    });
    G.fx = G.fx.filter(f => (f.t -= dt) > 0);
    G.fx.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; });
    const stop = G.stops.find(x => !x.done && G.t >= x.at);
    if (stop) {
      stop.done = true;
      const q = makeQuestion(stop.c, true);
      if (q) { G.pointer = false; G.keys = {}; G.p.tx = null; ask(q, `🛫 Picking up ${esc(stop.c.label)}: +${FLIGHT.quiz}`, FLIGHT.quiz, `<b>${esc(stop.c.label)} asks:</b> `); }
    }
    hud();
    if (G.t >= FLIGHT.secs && !G.paused) finishFlight();
  }

  function drawFlight() {
    const { ctx, w, h, s, p } = G, prog = clamp(G.t / FLIGHT.secs, 0, 1);
    // The ground slides by below: farmland, then desert, then the Gulf.
    const lands = [["#A8DD8C", "#93CF78"], ["#E6CF9C", "#D9BC80"], ["#63C5DA", "#4FB3CB"]], [a, b] = lands[Math.min(2, Math.floor(prog * 3))];
    ctx.fillStyle = a; ctx.fillRect(0, 0, w, h);
    const tile = 120 * s, off = (G.t * h / 5) % (tile * 2);
    ctx.fillStyle = b;
    for (let y = -2 * tile + off, r = 0; y < h; y += tile, r++) for (let x = (r % 2) * tile; x < w; x += tile * 2) ctx.fillRect(x, y, tile, tile);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    G.objs.forEach(o => { ctx.font = `${Math.round(o.r * 2)}px sans-serif`; ctx.fillStyle = "#000"; ctx.fillText(o.storm ? "⛈️" : "🧳", o.x, o.y); });
    ctx.textBaseline = "alphabetic";
    // The plane, seen from above, nose up.
    ctx.save();
    ctx.translate(p.x + (G.shake ? Math.sin(G.t * 50) * 4 * s : 0), p.y); ctx.scale(s, s);
    ctx.fillStyle = "rgba(0,0,0,.15)"; ctx.beginPath(); ctx.ellipse(10, 14, 26, 8, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#FF6B5B";
    ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(34, 10); ctx.lineTo(34, 17); ctx.lineTo(0, 9); ctx.lineTo(-34, 17); ctx.lineTo(-34, 10); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, 18); ctx.lineTo(14, 28); ctx.lineTo(14, 32); ctx.lineTo(-14, 32); ctx.lineTo(-14, 28); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.ellipse(0, 0, 8, 32, 0, 0, 7); ctx.fill();
    ctx.fillStyle = "#FFC857"; ctx.fillRect(-8, -2, 16, 4);
    ctx.fillStyle = "#0B3954"; ctx.beginPath(); ctx.ellipse(0, -21, 5, 4, 0, 0, 7); ctx.fill();
    ctx.restore();
    // Trip progress, with a dot for each stop.
    const x0 = 24, x1 = w - 46, y = 20;
    ctx.fillStyle = "rgba(255,255,255,.85)"; roundRect(8, 6, w - 16, 28, 14); ctx.fill();
    ctx.fillStyle = "#EDE3D3"; ctx.fillRect(x0, y - 2, x1 - x0, 4);
    ctx.fillStyle = "#1B998B"; ctx.fillRect(x0, y - 2, (x1 - x0) * prog, 4);
    G.stops.forEach(k => { ctx.beginPath(); ctx.arc(x0 + (x1 - x0) * k.at / FLIGHT.secs, y, 5, 0, 7); ctx.fillStyle = k.done ? "#1B998B" : "#FFC857"; ctx.fill(); });
    ctx.fillStyle = "#0B3954"; ctx.font = `700 11px "DM Sans", sans-serif`; ctx.textAlign = "center"; ctx.fillText("MIA", w - 26, y + 4);
    drawFx();
    drawIntro("Next stop: Miami!");
  }

  function finishFlight() {
    const bonus = G.storms === 0 ? FLIGHT.smooth : G.storms <= 2 ? FLIGHT.smooth / 2 : 0;
    results({ total: Math.max(0, G.score + bonus), secs: Math.round(G.t), right: G.bags, wrong: G.storms }, "🌴", "Welcome to Miami!", [
      ["Suitcases caught", G.bags], ["Storms hit", G.storms], ["Family questions", `${G.quizRight}/${G.quizzes}`], ["Smooth flight bonus", `+${bonus}`]]);
  }

  /* ---------- Level 3: Nassau ---------- */
  // A walking map of downtown Nassau (the sights from the Ports page). x, y are fractions of the map; the ship is at the bottom.
  // Each sight: [icon, name, x, y, [[question, right answer, wrong, wrong], ...]]; one of its questions is asked each game.
  const SIGHTS = [
    ["🏰", "Fort Charlotte", 0.2, 0.13, [
      ["What can you explore at Fort Charlotte?", "Dungeons and tunnels", "A roller coaster", "A volcano"],
      ["Fort Charlotte is named after...", "A British queen", "A pirate ship", "A hurricane"]]],
    ["🪜", "Queen's Staircase", 0.8, 0.13, [
      ["How many steps does the Queen's Staircase have?", "66", "100", "365"],
      ["The Queen's Staircase was carved out of...", "Solid limestone", "Coral reef", "Volcanic rock"],
      ["Which queen is the Queen's Staircase named for?", "Queen Victoria", "Queen Elizabeth", "Queen Isabella"]]],
    ["🏛️", "Government House", 0.5, 0.3, [
      ["Whose statue stands on the steps of Government House?", "Christopher Columbus", "Blackbeard the pirate", "George Washington"],
      ["What color is Government House?", "Pink", "White", "Yellow"]]],
    ["🐟", "Fish Fry", 0.16, 0.41, [
      ["What's a famous snack at the Arawak Cay Fish Fry?", "Conch fritters", "Lobster ice cream", "Coconut pizza"],
      ["A conch (say \"konk\") is a...", "Big sea snail in a shell", "Kind of coconut", "Tropical bird"]]],
    ["⛪", "Cathedral", 0.82, 0.41, [
      ["Christ Church Cathedral was built in...", "1841", "1941", "1641"]]],
    ["🩷", "Parliament Square", 0.56, 0.55, [
      ["What color are the government buildings on Parliament Square?", "Pink", "Blue", "Green"],
      ["Whose statue sits in Parliament Square?", "Queen Victoria", "Christopher Columbus", "King Henry VIII"]]],
    ["👜", "Straw Market", 0.28, 0.64, [
      ["At the Straw Market, it's normal to...", "Bargain for a better price", "Pay only in Bahamian coins", "Bring your own straw"],
      ["Straw Market bags and hats are woven from...", "Palm leaves", "Seaweed", "Plastic straws"]]],
    ["🏖️", "Junkanoo Beach", 0.12, 0.79, [
      ["Junkanoo is a Bahamian...", "Street parade with costumes and drums", "Kind of fish", "Boat race"],
      ["When is the big Junkanoo parade?", "Boxing Day and New Year's Day", "The Fourth of July", "Halloween"]]]
  ];
  // Bahamas history and fun facts, asked by the guides wandering town: [question, right answer, wrong, wrong].
  const BAHAMAS = [
    ["What is the capital of the Bahamas?", "Nassau", "Freeport", "Havana"],
    ["Nassau is on which island?", "New Providence", "Grand Bahama", "Andros"],
    ["About how many islands make up the Bahamas?", "700", "12", "50"],
    ["What year did the Bahamas become independent from Britain?", "1973", "1776", "1902"],
    ["Who first lived in the Bahamas?", "The Lucayan people", "The Vikings", "The Aztecs"],
    ["Where did Columbus first land in the Americas in 1492?", "An island in the Bahamas", "Florida", "Mexico"],
    ["Which famous pirate made Nassau his home base?", "Blackbeard", "Captain Hook", "Long John Silver"],
    ["Who chased the pirates out of Nassau in 1718?", "Governor Woodes Rogers", "Christopher Columbus", "Queen Victoria"],
    ["The name Bahamas comes from Spanish words meaning...", "Shallow sea", "Sunny islands", "Pirate cove"],
    ["What is the national bird of the Bahamas?", "The flamingo", "The bald eagle", "The parrot"],
    ["What money do Bahamians use?", "The Bahamian dollar (worth the same as a US dollar)", "The euro", "The peso"],
    ["Which side of the road do people drive on in the Bahamas?", "The left", "The right", "The middle"],
    ["What language do people speak in the Bahamas?", "English", "Spanish", "French"],
    ["What are the colors of the Bahamas flag?", "Aquamarine, gold, and black", "Red, white, and blue", "Green, white, and orange"],
    ["Which Bahamas island has beaches with pink sand?", "Harbour Island", "New Providence", "Andros"],
    ["Where in the Bahamas can you swim with pigs?", "The Exumas", "Nassau harbor", "CocoCay"],
    ["Paradise Island, where Atlantis is, used to be called...", "Hog Island", "Treasure Island", "Shark Island"],
    ["What is the largest island in the Bahamas?", "Andros", "New Providence", "Bimini"],
    ["The Bahamas islands sit in which ocean?", "The Atlantic", "The Pacific", "The Indian Ocean"],
    ["What is the national flower of the Bahamas?", "The yellow elder", "The rose", "The tulip"]
  ];
  const quizOf = ([q, right, ...wrong]) => ({ q, right, options: shuffle([right, ...wrong]) });
  // secs: real seconds from 8:00 am to 5:00 pm. finds: things to pick up ([icon, points, how common]); new ones wash up every `refill` seconds.
  const NASSAU = { secs: 180, sight: 100, quiz: 50, finds: [["🐚", 10, 6], ["🥥", 15, 3], ["🪙", 25, 1]], startFinds: 18, maxFinds: 24, refill: 3, guides: 3, onTime: 200, missed: -300, hit: -25, visitMin: 30, hitMin: 20, lanes: [0.22, 0.48, 0.71] };
  const clockMin = () => 8 * 60 + G.t * (9 * 60 / G.daySecs) + G.extra; // 8:00 am to 5:00 pm
  const clockText = m => { m = Math.min(17 * 60, Math.floor(m)); const h = Math.floor(m / 60), mm = m % 60; return `${h > 12 ? h - 12 : h}:${String(mm).padStart(2, "0")} ${h >= 12 ? "pm" : "am"}`; };

  // Locals wandering town; bump into one for a Bahamas question.
  function nassauGuides() {
    const who = shuffle([["🧭", "Tour guide", "#1B998B"], ["🥁", "Junkanoo drummer", "#E56B9F"], ["🏴‍☠️", "Pirate", "#1C2B36"], ["🎣", "Fisherman", "#2D9CDB"]]);
    return shuffle(BAHAMAS).slice(0, NASSAU.guides).map((t, i) => ({ icon: who[i][0], fam: who[i][1], color: who[i][2], q: quizOf(t) }));
  }

  function startNassau() {
    show("gPlay");
    track("game-start-3", "Started Nassau");
    const canvas = dlg.querySelector("#gCanvas");
    G = {
      lvl: 3, daySecs: NASSAU.secs, canvas, ctx: canvas.getContext("2d"), w: 0, h: 0, s: 1, p: { x: 0, y: 0, tx: null, ty: null, dir: 1, step: 0 }, keys: {}, pointer: false,
      sights: SIGHTS.map(([icon, name, x, y, qs]) => ({ icon, name, fx: x, fy: y, visited: false, q: quizOf(pick(qs)) })),
      shells: [], cars: [], fams: nassauGuides().map(f => ({ ...f, x: 0, y: 0, tx: 0, ty: 0, retarget: 0, step: 0, dir: 1, met: false })),
      fx: [], score: 0, seen: 0, shellCount: 0, hits: 0, hurt: 0, quizRight: 0, quizzes: 0, extra: 0, horn: false, leftShip: false,
      t: 0, paused: false, last: performance.now(), done: false, intro: 3
    };
    const place = () => {
      sizeCanvas();
      G.sights.forEach(k => { k.x = k.fx * G.w; k.y = k.fy * G.h; });
      G.ship = { x: G.w * 0.6, y: G.h * 0.93 };
    };
    place();
    G.p.x = G.ship.x; G.p.y = G.ship.y - 40 * G.s;
    const town = () => ({ x: (0.08 + Math.random() * 0.84) * G.w, y: (0.08 + Math.random() * 0.74) * G.h });
    G.addFind = () => { const pt = town(), k = pick(NASSAU.finds.flatMap(f => Array(f[2]).fill(f))); G.shells.push({ fx: pt.x / G.w, fy: pt.y / G.h, icon: k[0], pts: k[1] }); };
    for (let i = 0; i < NASSAU.startFinds; i++) G.addFind();
    G.refill = NASSAU.refill;
    G.fams.forEach(f => { const pt = town(); f.x = pt.x; f.y = pt.y; f.tx = f.x; f.ty = f.y; });
    G.town = town;
    begin(() => { const ow = G.w, oh = G.h; place(); [G.p, ...G.fams, ...G.cars].forEach(o => { o.x *= G.w / ow; o.y *= G.h / oh; if (o.tx != null) { o.tx *= G.w / ow; o.ty *= G.h / oh; } }); });
  }

  function updateNassau(dt) {
    const p = G.p, s = G.s, R = 12 * s;
    G.t += dt; G.intro = Math.max(0, G.intro - dt); G.hurt = Math.max(0, G.hurt - dt);
    walk(dt);
    // Keep out of the harbor: the water starts just below the ship's gangway.
    p.y = Math.min(p.y, G.h * 0.9);
    if (Math.hypot(p.x - G.ship.x, p.y - G.ship.y) > 90 * s) G.leftShip = true;
    // Traffic: scooters and jitneys along the streets.
    G.spawn = (G.spawn || 0) - dt;
    if (G.spawn <= 0) {
      G.spawn = 0.9 + Math.random() * 0.8;
      const lane = pick(NASSAU.lanes), dir = Math.random() < 0.5 ? 1 : -1, bus = Math.random() < 0.35;
      G.cars.push({ bus, dir, x: dir > 0 ? -30 * s : G.w + 30 * s, y: lane * G.h, v: (bus ? 110 : 170) * s * (0.85 + Math.random() * 0.3) });
    }
    G.cars = G.cars.filter(c => {
      c.x += c.dir * c.v * dt;
      if (!G.hurt && Math.abs(c.x - p.x) < (c.bus ? 26 : 16) * s + R && Math.abs(c.y - p.y) < 16 * s) {
        G.hurt = 1.5; G.hits++; G.score += NASSAU.hit; G.extra += NASSAU.hitMin;
        p.y += (p.y < c.y ? -1 : 1) * 30 * s; p.tx = p.ty = null; G.pointer = false;
        float(p.x, p.y - 34 * s, `${NASSAU.hit} · -${NASSAU.hitMin} min`, "#C0392B");
      }
      return c.x > -60 * s && c.x < G.w + 60 * s;
    });
    // Shells, coconuts, and pirate coins; more keep turning up.
    G.refill -= dt;
    if (G.refill <= 0) { G.refill = NASSAU.refill; if (G.shells.length < NASSAU.maxFinds) G.addFind(); }
    G.shells = G.shells.filter(k => {
      if (Math.hypot(k.fx * G.w - p.x, k.fy * G.h - p.y) > R + 12 * s) return true;
      G.shellCount++; G.score += k.pts; float(k.fx * G.w, k.fy * G.h, `+${k.pts}`, "#0B3954"); return false;
    });
    // Family members wandering town.
    G.fams.forEach(f => {
      if (f.met) return;
      f.retarget -= dt;
      if (f.retarget <= 0) { const pt = G.town(); f.tx = pt.x; f.ty = pt.y; f.retarget = 2 + Math.random() * 3; }
      const ex = f.tx - f.x, ey = f.ty - f.y, ed = Math.hypot(ex, ey);
      if (ed > 2) { f.x += ex / ed * 40 * s * dt; f.y += ey / ed * 40 * s * dt; f.step += dt * 10; f.dir = Math.sign(ex) || 1; }
      if (Math.hypot(f.x - p.x, f.y - p.y) < R * 2.4) {
        f.met = true; G.pointer = false; p.tx = p.ty = null;
        confetti(f.x, f.y, f.color);
        ask(f.q, `${f.icon} The ${esc(f.fam)} asks: +${NASSAU.quiz}`, NASSAU.quiz);
      }
    });
    // Sights: walking up to one spends some time there and asks a question about it.
    for (const k of G.sights) {
      if (k.visited || Math.hypot(k.x - p.x, k.y - p.y) > 26 * s) continue;
      k.visited = true; G.seen++; G.score += NASSAU.sight; G.extra += NASSAU.visitMin;
      G.pointer = false; p.tx = p.ty = null;
      float(k.x, k.y - 30 * s, `+${NASSAU.sight}`, "#1B998B"); confetti(k.x, k.y, "#FF6B5B");
      ask(k.q, `${k.icon} ${esc(k.name)} (${NASSAU.visitMin} minutes here): +${NASSAU.quiz}`, NASSAU.quiz);
      break;
    }
    G.fx = G.fx.filter(f => (f.t -= dt) > 0);
    G.fx.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += (f.g || 0) * dt; });
    const now = clockMin();
    if (!G.horn && now >= 16 * 60) { G.horn = true; float(G.w / 2, G.h / 2, "📣 All aboard by 5:00!", "#C0392B"); }
    hud();
    if (G.paused) return;
    if (G.leftShip && Math.hypot(p.x - G.ship.x, p.y - G.ship.y) < 46 * s) finishNassau(true);
    else if (now >= 17 * 60) finishNassau(false);
  }

  function drawNassau() {
    const { ctx, w, h, s, p } = G;
    // Town, streets, then the harbor.
    ctx.fillStyle = "#F3E3C3"; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#A8DD8C";
    for (let i = 0; i < 14; i++) { // little parks, placed the same way every frame
      const fx = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1, fy = (Math.sin(i * 78.233) * 12543.123 % 1 + 1) % 1 * 0.8;
      roundRect(fx * w - 20 * s, fy * h - 14 * s, 40 * s, 28 * s, 8 * s); ctx.fill();
    }
    ctx.fillStyle = "#C9C2B4";
    NASSAU.lanes.forEach(y => ctx.fillRect(0, y * h - 13 * s, w, 26 * s));
    [0.36, 0.68].forEach(x => ctx.fillRect(x * w - 9 * s, 0, 18 * s, h * 0.86));
    ctx.strokeStyle = "#FFF8EE"; ctx.lineWidth = 2; ctx.setLineDash([10 * s, 10 * s]);
    NASSAU.lanes.forEach(y => { ctx.beginPath(); ctx.moveTo(0, y * h); ctx.lineTo(w, y * h); ctx.stroke(); });
    ctx.setLineDash([]);
    ctx.fillStyle = "#F7E7B4"; ctx.fillRect(0, h * 0.86, w, h * 0.04);
    ctx.fillStyle = "#4FB3CB"; ctx.fillRect(0, h * 0.9, w, h * 0.1);
    // The ship at the pier.
    const sh = G.ship, late = clockMin() >= 16 * 60;
    ctx.save();
    if (late) { ctx.shadowColor = "#FFE08A"; ctx.shadowBlur = 16 + 8 * Math.sin(G.t * 8); }
    ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.moveTo(sh.x - 70 * s, sh.y - 10 * s); ctx.lineTo(sh.x + 80 * s, sh.y - 10 * s); ctx.lineTo(sh.x + 62 * s, sh.y + 14 * s); ctx.lineTo(sh.x - 60 * s, sh.y + 14 * s); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#0B3954"; ctx.fillRect(sh.x - 60 * s, sh.y + 6 * s, 122 * s, 5 * s);
    ctx.fillStyle = "#fff"; roundRect(sh.x - 46 * s, sh.y - 24 * s, 100 * s, 15 * s, 4 * s); ctx.fill();
    ctx.fillStyle = "#2D9CDB"; for (let i = 0; i < 8; i++) ctx.fillRect(sh.x - 40 * s + i * 12 * s, sh.y - 20 * s, 6 * s, 5 * s);
    ctx.fillStyle = "#FF6B5B"; ctx.fillRect(sh.x + 34 * s, sh.y - 36 * s, 12 * s, 12 * s);
    ctx.restore();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    // Shells, sights, traffic.
    ctx.font = `${Math.round(18 * s)}px sans-serif`;
    G.shells.forEach(k => ctx.fillText(k.icon, k.fx * w, k.fy * h));
    G.sights.forEach(k => {
      ctx.save();
      ctx.fillStyle = k.visited ? "rgba(27,153,139,.9)" : "#fff"; ctx.strokeStyle = "rgba(11,57,84,.3)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(k.x, k.y, 20 * s, 0, 7); ctx.fill(); ctx.stroke();
      ctx.font = `${Math.round(20 * s)}px sans-serif`; ctx.fillStyle = "#000"; ctx.fillText(k.visited ? "✅" : k.icon, k.x, k.y + 1);
      ctx.font = `700 ${Math.round(11 * s)}px "DM Sans", sans-serif`; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.fillStyle = "#0B3954";
      ctx.strokeText(k.name, k.x, k.y + 30 * s); ctx.fillText(k.name, k.x, k.y + 30 * s);
      ctx.restore();
    });
    G.cars.forEach(c => {
      ctx.save(); ctx.translate(c.x, c.y); if (c.dir > 0) ctx.scale(-1, 1); // the emoji faces left
      ctx.font = `${Math.round((c.bus ? 34 : 26) * s)}px sans-serif`; ctx.fillText(c.bus ? "🚌" : "🛵", 0, 0); ctx.restore();
    });
    ctx.textBaseline = "alphabetic";
    G.fams.forEach(f => { if (!f.met) drawPerson(f.x, f.y, f.color, false, f.fam, f.step, f.dir, false); });
    if (!G.hurt || Math.floor(G.t * 10) % 2) drawPerson(p.x, p.y, "#FFC857", player.sex === "F", "You", p.step, p.dir, true);
    drawFx();
    drawIntro("See Nassau, back by 5:00!");
  }

  function finishNassau(aboard) {
    const bonus = aboard ? NASSAU.onTime : NASSAU.missed;
    results({ total: Math.max(0, G.score + bonus), secs: Math.round(G.t), right: G.seen, wrong: G.hits, note: aboard ? "" : `Sorry, ${esc(player.name)}. Next time, watch the clock!` }, aboard ? "🚢" : "😱", aboard ? "All aboard!" : "The ship left without you!", [
      ["Sights seen", `${G.seen}/${SIGHTS.length}`], ["Nassau questions", `${G.quizRight}/${G.quizzes}`], ["Treasures found", G.shellCount],
      ["Traffic bumps", G.hits], [aboard ? `Back aboard at ${clockText(clockMin())}` : "Missed the ship", aboard ? `+${bonus}` : bonus]]);
  }

  /* ---------- Level 4: The ship (sea day hide-and-seek) ---------- */
  // Spots on Wonder of the Seas (from the Onboard page): [icon, name, x, y, what it is]. x, y are fractions of the deck map; the bow is at the top.
  // The layout is for fun, not a real deck plan.
  const SPOTS = [
    ["🌊", "FlowRider", 0.28, 0.15, "A 40-foot surf simulator!"],
    ["🛝", "Ultimate Abyss", 0.72, 0.15, "The tallest slide at sea: it drops 10 decks!"],
    ["🧗", "Rock wall", 0.5, 0.24, "The rock wall is 40 feet tall."],
    ["🌀", "Waterslides", 0.25, 0.32, "Typhoon and Cyclone race side by side."],
    ["⛳", "Mini golf", 0.75, 0.32, "Mini golf with an ocean view."],
    ["🏀", "Sports court", 0.5, 0.41, "Basketball, volleyball, and pickleball."],
    ["🏊", "Pool deck", 0.25, 0.5, "The ship has five pools!"],
    ["💦", "Splashaway Bay", 0.75, 0.5, "A splash park with fountains and slides."],
    ["🪂", "Zip Line", 0.5, 0.58, "The zip line is nine decks above the Boardwalk."],
    ["🧸", "Adventure Ocean", 0.25, 0.66, "The kids' club: games and crafts all day."],
    ["⛸️", "Ice rink", 0.75, 0.66, "Ice skating, and an ice show at night."],
    ["☕", "Café Promenade", 0.5, 0.74, "Open 24 hours, with cinnamon buns!"],
    ["🃏", "Card room", 0.24, 0.81, "Cards and board games, including Scrabble."],
    ["🌭", "Dog House", 0.76, 0.81, "Hot dogs on the Boardwalk."],
    ["🤿", "AquaTheater", 0.28, 0.9, "High divers in the deepest pool at sea."],
    ["🎠", "Carousel", 0.72, 0.9, "A hand-carved carousel on the Boardwalk."]
  ];
  const SHIP = { secs: 180, hiders: 8, found: 100, quiz: 50, all: 200, onTime: 200, late: -200, lookMin: 15,
    finds: [["🍦", 10, 5], ["🍪", 10, 5], ["🍕", 15, 3], ["🧁", 25, 1]], startFinds: 16, maxFinds: 22, refill: 3, giggle: 5 };
  const DINING = { x: 0.5, y: 0.96 };
  const hull = () => ({ m: G.w * 0.05, bow: G.h * 0.1 });

  function startShip() {
    show("gPlay");
    track("game-start-4", "Started the ship");
    const canvas = dlg.querySelector("#gCanvas");
    const kids = shuffle(families.map(f => pick(f.kids))).slice(0, SHIP.hiders), where = shuffle(SPOTS.map((_, i) => i));
    G = {
      lvl: 4, daySecs: SHIP.secs, canvas, ctx: canvas.getContext("2d"), w: 0, h: 0, s: 1, p: { x: 0, y: 0, tx: null, ty: null, dir: 1, step: 0 }, keys: {}, pointer: false,
      spots: SPOTS.map(([icon, name, x, y, fact]) => ({ icon, name, fx: x, fy: y, fact, checked: false, hider: null, giggle: 0, note: 0 })),
      hiders: kids.map((c, i) => ({ c, spot: where[i], found: false })),
      finds: [], fx: [], score: 0, found: 0, foodCount: 0, looks: 0, quizRight: 0, quizzes: 0, extra: 0, horn: false, leftTable: false,
      t: 0, paused: false, last: performance.now(), done: false, intro: 3, usedTrivia: new Set(), giggleT: 2
    };
    G.hiders.forEach(h => { G.spots[h.spot].hider = h; });
    const place = () => { sizeCanvas(); G.spots.forEach(k => { k.x = k.fx * G.w; k.y = k.fy * G.h; }); G.table = { x: DINING.x * G.w, y: DINING.y * G.h }; };
    place();
    G.p.x = G.table.x; G.p.y = G.table.y - 30 * G.s;
    const deck = () => ({ x: (0.1 + Math.random() * 0.8) * G.w, y: (0.12 + Math.random() * 0.8) * G.h });
    G.addFind = () => { const pt = deck(), k = pick(SHIP.finds.flatMap(f => Array(f[2]).fill(f))); G.finds.push({ fx: pt.x / G.w, fy: pt.y / G.h, icon: k[0], pts: k[1] }); };
    for (let i = 0; i < SHIP.startFinds; i++) G.addFind();
    G.refill = SHIP.refill;
    begin(() => { const ow = G.w, oh = G.h; place(); G.p.x *= G.w / ow; G.p.y *= G.h / oh; G.p.tx = G.p.ty = null; });
  }

  function updateShip(dt) {
    const p = G.p, s = G.s, R = 12 * s, { m, bow } = hull();
    G.t += dt; G.intro = Math.max(0, G.intro - dt);
    walk(dt);
    // Stay on deck: inside the hull, which narrows to a point at the bow.
    const edge = p.y < bow ? m + (G.w / 2 - m) * (1 - p.y / bow) ** 2 : m;
    p.x = clamp(p.x, edge + R, G.w - edge - R); p.y = clamp(p.y, G.h * 0.04, G.h * 0.97);
    if (Math.hypot(p.x - G.table.x, p.y - G.table.y) > 80 * s) G.leftTable = true;
    // Snacks.
    G.refill -= dt;
    if (G.refill <= 0) { G.refill = SHIP.refill; if (G.finds.length < SHIP.maxFinds) G.addFind(); }
    G.finds = G.finds.filter(k => {
      if (Math.hypot(k.fx * G.w - p.x, k.fy * G.h - p.y) > R + 12 * s) return true;
      G.foodCount++; G.score += k.pts; float(k.fx * G.w, k.fy * G.h, `+${k.pts}`, "#0B3954"); return false;
    });
    // Every few seconds a hiding cousin giggles.
    G.giggleT -= dt;
    if (G.giggleT <= 0) {
      G.giggleT = SHIP.giggle;
      const left = G.hiders.filter(h => !h.found);
      if (left.length) G.spots[pick(left).spot].giggle = 1.6;
    }
    G.spots.forEach(k => { k.giggle = Math.max(0, k.giggle - dt); k.note = Math.max(0, k.note - dt); });
    // Walk up to a spot to look around it.
    for (const k of G.spots) {
      if (k.checked || Math.hypot(k.x - p.x, k.y - p.y) > 24 * s) continue;
      k.checked = true; G.looks++; G.extra += SHIP.lookMin;
      if (k.hider) {
        const h = k.hider; h.found = true; G.found++; G.score += SHIP.found;
        G.pointer = false; p.tx = p.ty = null;
        float(k.x, k.y - 30 * s, `+${SHIP.found}`, "#1B998B"); confetti(k.x, k.y, h.c.family.color);
        const q = makeQuestion(h.c, true);
        if (q) ask(q, `🙈 You found ${esc(h.c.label)}! (${k.icon} ${esc(k.name)}) +${SHIP.quiz}`, SHIP.quiz, `<b>${esc(h.c.label)} asks:</b> `);
        if (G.found === G.hiders.length) { G.score += SHIP.all; float(G.w / 2, G.h * 0.45, `Found everyone! +${SHIP.all}`, "#1B998B"); }
      } else k.note = 2.6; // nobody here; show what the spot is
      break;
    }
    G.fx = G.fx.filter(f => (f.t -= dt) > 0);
    G.fx.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += (f.g || 0) * dt; });
    const now = clockMin();
    if (!G.horn && now >= 16 * 60) { G.horn = true; float(G.w / 2, G.h / 2, "🍽️ Dinner at 5:00!", "#C0392B"); }
    hud();
    if (G.paused) return;
    if (G.leftTable && Math.hypot(p.x - G.table.x, p.y - G.table.y) < 40 * s) finishShip(true);
    else if (now >= 17 * 60) finishShip(false);
  }

  function drawShip() {
    const { ctx, w, h, s, p } = G, { m, bow } = hull();
    ctx.fillStyle = "#2D7FB8"; ctx.fillRect(0, 0, w, h);
    // Waves slide past.
    ctx.strokeStyle = "rgba(255,255,255,.35)"; ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) { const y = ((i * 97 + G.t * 40) % (h + 40)) - 20, x = i % 2 ? w * 0.02 : w * 0.98; ctx.beginPath(); ctx.moveTo(x - 6, y); ctx.lineTo(x + 6, y + 8); ctx.stroke(); }
    // The deck.
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.moveTo(m - 4, bow); ctx.quadraticCurveTo(m - 4, 0, w / 2, 2); ctx.quadraticCurveTo(w - m + 4, 0, w - m + 4, bow); ctx.lineTo(w - m + 4, h); ctx.lineTo(m - 4, h); ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#E9D3A8";
    ctx.beginPath(); ctx.moveTo(m, bow); ctx.quadraticCurveTo(m, 6, w / 2, 8); ctx.quadraticCurveTo(w - m, 6, w - m, bow); ctx.lineTo(w - m, h); ctx.lineTo(m, h); ctx.closePath(); ctx.fill();
    // Planks.
    ctx.strokeStyle = "rgba(150,110,60,.15)"; ctx.lineWidth = 1;
    for (let x = m + 18 * s; x < w - m; x += 18 * s) { ctx.beginPath(); ctx.moveTo(x, bow * 0.6); ctx.lineTo(x, h); ctx.stroke(); }
    // Pools, Central Park, and the Boardwalk.
    ctx.fillStyle = "#63C5DA";
    [[0.25, 0.5], [0.75, 0.5], [0.28, 0.9]].forEach(([x, y]) => { roundRect(x * w - 34 * s, y * h - 22 * s, 68 * s, 44 * s, 12 * s); ctx.fill(); });
    ctx.fillStyle = "#A8DD8C"; roundRect(0.38 * w, 0.54 * h, 0.24 * w, 0.08 * h, 10 * s); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.fillRect(m, 0.85 * h, w - 2 * m, 0.15 * h);
    // The dining room table, where the day ends.
    const late = clockMin() >= 16 * 60, T = G.table;
    ctx.save();
    if (late) { ctx.shadowColor = "#FFE08A"; ctx.shadowBlur = 16 + 8 * Math.sin(G.t * 8); }
    ctx.fillStyle = "#FFF8EE"; ctx.strokeStyle = "#C9A227"; ctx.lineWidth = 2;
    roundRect(T.x - 60 * s, T.y - 14 * s, 120 * s, 26 * s, 12 * s); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.font = `700 ${Math.round(11 * s)}px "DM Sans", sans-serif`; ctx.fillStyle = "#0B3954"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("🍽️ Family dinner", T.x, T.y);
    // Snacks and spots.
    ctx.font = `${Math.round(18 * s)}px sans-serif`;
    G.finds.forEach(k => ctx.fillText(k.icon, k.fx * w, k.fy * h));
    G.spots.forEach(k => {
      ctx.save();
      const wig = k.giggle ? Math.sin(G.t * 30) * 3 * s : 0;
      ctx.fillStyle = k.checked ? (k.hider ? "rgba(27,153,139,.9)" : "rgba(255,255,255,.55)") : "#fff"; ctx.strokeStyle = "rgba(11,57,84,.3)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(k.x + wig, k.y, 19 * s, 0, 7); ctx.fill(); ctx.stroke();
      ctx.font = `${Math.round(19 * s)}px sans-serif`; ctx.fillStyle = "#000"; ctx.globalAlpha = k.checked && !k.hider ? 0.45 : 1;
      ctx.fillText(k.checked && k.hider ? "✅" : k.icon, k.x + wig, k.y + 1);
      ctx.globalAlpha = 1;
      ctx.font = `700 ${Math.round(11 * s)}px "DM Sans", sans-serif`; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(255,255,255,.95)"; ctx.fillStyle = "#0B3954";
      ctx.strokeText(k.name, k.x, k.y + 29 * s); ctx.fillText(k.name, k.x, k.y + 29 * s);
      ctx.restore();
    });
    ctx.textBaseline = "alphabetic";
    G.hiders.forEach(hd => { if (hd.found) { const k = G.spots[hd.spot]; drawPerson(k.x + 24 * s, k.y + 6 * s, hd.c.family.color, hd.c.sex === "F", hd.c.label, G.t * 4, -1, false); } });
    drawPerson(p.x, p.y, "#FFC857", player.sex === "F", "You", p.step, p.dir, true);
    G.spots.forEach(k => {
      if (k.giggle) bubble(k.x, k.y - 22 * s, "hee hee! 🤭");
      else if (k.note) bubble(k.x, k.y - 22 * s, `Nobody here. ${k.fact}`);
    });
    drawFx();
    drawIntro("Ready or not, here I come!");
  }

  function finishShip(onTime) {
    const bonus = onTime ? SHIP.onTime : SHIP.late;
    results({ total: Math.max(0, G.score + bonus), secs: Math.round(G.t), right: G.found, wrong: G.looks - G.found,
      note: onTime ? "" : `Grandma saved you a roll, ${esc(player.name)}. Next time, watch the clock!` },
      onTime ? "🍽️" : "⏰", onTime ? "Off to family dinner!" : "Late for dinner!", [
      ["Cousins found", `${G.found}/${G.hiders.length}`], ["Family questions", `${G.quizRight}/${G.quizzes}`], ["Snacks", G.foodCount],
      ["Found everyone", G.found === G.hiders.length ? `+${SHIP.all}` : "Not this time"], [onTime ? `Made it to dinner (${clockText(clockMin())})` : "Late for dinner", onTime ? `+${bonus}` : bonus]]);
  }

  /* ---------- Level 5: CocoCay snorkel ---------- */
  // Sea life for the field guide: [icon, name, fact, how common, how far out it lives (0 = by the beach, 1 = far out), moves].
  const CREATURES = [
    ["🐠", "Parrotfish", "Parrotfish crunch coral and poop out white sand!", 5, 0.2, true],
    ["🐟", "Sergeant major", "Sergeant majors have black stripes, like a soldier's badge.", 5, 0.1, true],
    ["🐡", "Pufferfish", "Pufferfish puff up into a spiky ball when they're scared.", 3, 0.4, true],
    ["🦀", "Crab", "Crabs walk sideways!", 4, 0.15, false],
    ["⭐", "Starfish", "A starfish can grow back a lost arm.", 3, 0.35, false],
    ["🐢", "Sea turtle", "Sea turtles have lungs and come up for air, just like you.", 1, 0.75, true],
    ["🐙", "Octopus", "An octopus has three hearts and blue blood!", 1, 0.8, true],
    ["🦈", "Nurse shark", "Nurse sharks are gentle and like to nap on the sand.", 1, 0.9, true]
  ];
  // Treasure chest questions about CocoCay and the ocean: [question, right answer, wrong, wrong].
  const REEF_QS = [
    ["CocoCay is an island in which country?", "The Bahamas", "Mexico", "Jamaica"],
    ["Perfect Day at CocoCay is the private island of which cruise line?", "Royal Caribbean", "Disney", "Carnival"],
    ["What is Oasis Lagoon at CocoCay?", "A huge freshwater pool", "A shark tank", "A pirate cave"],
    ["What's the giant waterslide tower at CocoCay called?", "Daredevil's Peak", "Ultimate Abyss", "Mount Splashmore"],
    ["What can you ride up into the sky at CocoCay to see the whole island?", "A helium balloon", "A gondola", "A hang glider"],
    ["Which CocoCay beach is the family's gathering spot?", "South Beach", "Hideaway Beach", "Pirate Beach"],
    ["How many free beaches does CocoCay have?", "Five", "One", "Twelve"],
    ["What's free to drink at CocoCay?", "Water, lemonade, and juice", "Only soda", "Nothing"],
    ["What should you never touch while snorkeling?", "Coral", "Sand", "Water"],
    ["A group of fish swimming together is called a...", "School", "Herd", "Flock"],
    ["Coral reefs are made by...", "Tiny animals", "Sea plants", "Rocks that grow"],
    ["Why do snorkelers wear fins?", "To swim faster with less work", "To scare sharks", "To stay warm"]
  ];
  const REEF = { secs: 150, spot: 50, again: 5, chest: 100, quiz: 50, full: 200, noAir: -30, sting: -25, air: 12, chests: 3, floats: 2, beach: 0.14, jellies: 4, crowd: 16 };

  function startReef() {
    show("gPlay");
    track("game-start-5", "Started CocoCay");
    const canvas = dlg.querySelector("#gCanvas");
    G = {
      lvl: 5, canvas, ctx: canvas.getContext("2d"), w: 0, h: 0, s: 1, p: { x: 0, y: 0, tx: null, ty: null, dir: 1, step: 0 }, keys: {}, pointer: false,
      critters: [], jellies: [], chests: [], floats: [], guide: new Set(), card: null,
      fx: [], score: 0, sightings: 0, stings: 0, outs: 0, chestCount: 0, quizRight: 0, quizzes: 0, air: REEF.air, hurt: 0,
      t: 0, paused: false, last: performance.now(), done: false, intro: 3, usedTrivia: new Set(), qs: shuffle(REEF_QS)
    };
    sizeCanvas();
    // Positions are kept as fractions of the play area, so rotating or resizing keeps everything in place.
    const sea = (far = Math.random()) => ({ fx: 0.06 + Math.random() * 0.88, fy: REEF.beach + 0.06 + clamp(far + (Math.random() - 0.5) * 0.25, 0, 1) * (0.9 - REEF.beach) });
    G.sea = sea;
    G.addCritter = () => {
      // Every kind is always somewhere in the water (the rare ones far out); after that, common ones are more likely.
      const missing = CREATURES.filter(c => !G.critters.some(x => x.name === c[1]));
      const k = missing.length ? pick(missing) : pick(CREATURES.flatMap(c => Array(c[3]).fill(c))), pt = sea(k[4]);
      G.critters.push({ icon: k[0], name: k[1], fact: k[2], moves: k[5], ...pt, tx: pt.fx, ty: pt.fy, retarget: 0, dir: 1 });
    };
    for (let i = 0; i < REEF.crowd; i++) G.addCritter();
    for (let i = 0; i < REEF.jellies; i++) { const pt = sea(0.3 + Math.random() * 0.6); G.jellies.push({ ...pt, vx: (Math.random() < 0.5 ? -1 : 1) * (0.03 + Math.random() * 0.03), ph: Math.random() * 6 }); }
    for (let i = 0; i < REEF.chests; i++) G.chests.push({ ...sea(0.35 + i * 0.25), open: false });
    G.floats = shuffle(cousins).slice(0, REEF.floats).map((c, i) => ({ c, ...sea(0.2 + i * 0.3), met: false }));
    G.p.x = G.w / 2; G.p.y = G.h * REEF.beach * 0.5;
    begin(() => { const ow = G.w, oh = G.h; sizeCanvas(); G.p.x *= G.w / ow; G.p.y *= G.h / oh; G.p.tx = G.p.ty = null; });
  }

  function updateReef(dt) {
    const p = G.p, s = G.s, R = 14 * s, W = G.w, H = G.h, near = (o, r) => Math.hypot(o.fx * W - p.x, o.fy * H - p.y) < r;
    G.t += dt; G.intro = Math.max(0, G.intro - dt); G.hurt = Math.max(0, G.hurt - dt);
    const wet = p.y > H * REEF.beach;
    walk(dt, wet ? 0.6 : 1);
    if (G.card) { G.card.t -= dt; if (G.card.t <= 0) G.card = null; }
    // Air: runs down underwater, fills back up on the beach.
    if (wet) {
      G.air -= dt;
      if (G.air <= 0) {
        G.outs++; G.score += REEF.noAir; G.air = REEF.air; G.hurt = 1.2;
        p.y = H * REEF.beach * 0.5; p.tx = p.ty = null; G.pointer = false;
        float(p.x, p.y + 30 * s, `Out of air! ${REEF.noAir}`, "#C0392B");
      }
    } else G.air = Math.min(REEF.air, G.air + dt * REEF.air / 2);
    // Sea life drifts around; swim up to one to spot it.
    G.critters = G.critters.filter(c => {
      if (c.moves) {
        c.retarget -= dt;
        if (c.retarget <= 0) { c.tx = clamp(c.fx + (Math.random() - 0.5) * 0.3, 0.05, 0.95); c.ty = clamp(c.fy + (Math.random() - 0.5) * 0.15, REEF.beach + 0.05, 0.95); c.retarget = 2 + Math.random() * 3; }
        const dx = c.tx - c.fx, dy = c.ty - c.fy, d = Math.hypot(dx, dy);
        if (d > 0.002) { c.fx += dx / d * 0.05 * dt; c.fy += dy / d * 0.05 * dt; c.dir = dx > 0 ? 1 : -1; }
      }
      if (!near(c, R + 16 * s)) return true;
      const fresh = !G.guide.has(c.name);
      G.guide.add(c.name); G.sightings++;
      const pts = fresh ? REEF.spot : REEF.again;
      G.score += pts; float(c.fx * W, c.fy * H, `+${pts}`, "#0B3954");
      if (fresh) {
        G.card = { text: `${c.icon} ${c.name}! ${c.fact}`, t: 3.2 };
        if (G.guide.size === CREATURES.length) { G.score += REEF.full; float(W / 2, H * 0.4, `Field guide full! +${REEF.full}`, "#1B998B"); confetti(W / 2, H * 0.4, "#FFC857"); }
      }
      return false;
    });
    while (G.critters.length < REEF.crowd) G.addCritter();
    // Jellyfish drift side to side.
    G.jellies.forEach(j => {
      j.fx += j.vx * dt; if (j.fx < 0.05 || j.fx > 0.95) j.vx *= -1;
      j.ph += dt * 2;
      if (!G.hurt && near(j, R + 12 * s)) { G.hurt = 1.5; G.stings++; G.score += REEF.sting; float(p.x, p.y - 30 * s, `Ouch! ${REEF.sting}`, "#C0392B"); }
    });
    // Treasure chests and cousins on floats ask questions.
    for (const c of G.chests) {
      if (c.open || !near(c, R + 18 * s)) continue;
      c.open = true; G.chestCount++; G.score += REEF.chest; G.pointer = false; p.tx = p.ty = null;
      float(c.fx * W, c.fy * H - 20 * s, `+${REEF.chest}`, "#C9A227"); confetti(c.fx * W, c.fy * H, "#C9A227");
      const q = G.qs.pop();
      if (q) ask(quizOf(q), `💰 Treasure! +${REEF.quiz}`, REEF.quiz);
      break;
    }
    for (const f of G.floats) {
      if (f.met || G.paused || !near(f, R + 18 * s)) continue;
      f.met = true; G.pointer = false; p.tx = p.ty = null; confetti(f.fx * W, f.fy * H, f.c.family.color);
      const q = makeQuestion(f.c, true);
      if (q) ask(q, `🛟 ${esc(f.c.label)} is floating by! +${REEF.quiz}`, REEF.quiz, `<b>${esc(f.c.label)} asks:</b> `);
      break;
    }
    G.fx = G.fx.filter(f => (f.t -= dt) > 0);
    G.fx.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += (f.g || 0) * dt; });
    hud();
    if (G.t >= REEF.secs && !G.paused) finishReef();
  }

  function drawReef() {
    const { ctx, w, h, s, p } = G, shore = h * REEF.beach;
    // Water gets deeper farther from the beach.
    const g = ctx.createLinearGradient(0, shore, 0, h);
    g.addColorStop(0, "#8FE3E0"); g.addColorStop(0.4, "#3FB8CF"); g.addColorStop(1, "#1A6FA3");
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // Coral and rocks on the bottom, placed the same way every frame.
    for (let i = 0; i < 18; i++) {
      const fx = (Math.sin(i * 12.9898) * 43758.5453 % 1 + 1) % 1, fy = (Math.sin(i * 78.233) * 12543.123 % 1 + 1) % 1;
      ctx.fillStyle = ["rgba(255,127,110,.45)", "rgba(255,200,87,.4)", "rgba(142,124,195,.4)"][i % 3];
      ctx.beginPath(); ctx.ellipse(fx * w, shore + 30 * s + fy * (h - shore - 30 * s), 22 * s, 12 * s, i, 0, 7); ctx.fill();
    }
    // Light ripples.
    ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) { const y = shore + ((i * 83 + G.t * 15) % (h - shore)), x = (i * 137) % w; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 15 * s, y - 5 * s, x + 30 * s, y); ctx.stroke(); }
    // South Beach.
    ctx.fillStyle = "#F7E7B4"; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, shore);
    for (let x = w; x >= 0; x -= 20) ctx.lineTo(x, shore + Math.sin(x / 30 + G.t * 2) * 4);
    ctx.closePath(); ctx.fill();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = `${Math.round(22 * s)}px sans-serif`; ctx.fillText("⛱️", w * 0.12, shore * 0.45); ctx.fillText("🌴", w * 0.88, shore * 0.4);
    ctx.font = `700 ${Math.round(12 * s)}px "DM Sans", sans-serif`; ctx.fillStyle = "#B5651D"; ctx.fillText("South Beach: fill up your air here", w / 2, shore * 0.22);
    // Chests, floats, sea life, jellyfish.
    G.chests.forEach(c => {
      const x = c.fx * w, y = c.fy * h;
      ctx.fillStyle = "#8B5A2B"; roundRect(x - 14 * s, y - 8 * s, 28 * s, 18 * s, 3 * s); ctx.fill();
      ctx.fillStyle = c.open ? "#5C3A1A" : "#A0522D"; roundRect(x - 14 * s, y - (c.open ? 18 : 12) * s, 28 * s, 8 * s, 3 * s); ctx.fill();
      ctx.fillStyle = "#FFC857"; ctx.fillRect(x - 2 * s, y - 6 * s, 4 * s, 6 * s);
      if (c.open) { ctx.font = `${Math.round(12 * s)}px sans-serif`; ctx.fillText("✨", x, y - 24 * s); }
    });
    G.floats.forEach(f => {
      if (f.met) return;
      const x = f.fx * w, y = f.fy * h + Math.sin(G.t * 2 + f.fx * 9) * 2 * s;
      ctx.strokeStyle = "#FF6B5B"; ctx.lineWidth = 6 * s; ctx.beginPath(); ctx.ellipse(x, y + 8 * s, 16 * s, 7 * s, 0, 0, 7); ctx.stroke();
      ctx.textBaseline = "alphabetic"; drawPerson(x, y, f.c.family.color, f.c.sex === "F", f.c.label, 0, 1, false); ctx.textBaseline = "middle"; ctx.textAlign = "center";
    });
    ctx.font = `${Math.round(24 * s)}px sans-serif`;
    G.critters.forEach(c => { ctx.save(); ctx.translate(c.fx * w, c.fy * h); if (c.moves && c.dir > 0) ctx.scale(-1, 1); ctx.fillText(c.icon, 0, 0); ctx.restore(); });
    G.jellies.forEach(j => { ctx.font = `${Math.round(26 * s)}px sans-serif`; ctx.fillText("🪼", j.fx * w, j.fy * h + Math.sin(j.ph) * 4 * s); });
    ctx.textBaseline = "alphabetic";
    // The player: a snorkeler in the water, walking on the beach.
    const wet = p.y > shore;
    if (!G.hurt || Math.floor(G.t * 10) % 2) {
      drawPerson(p.x, p.y, "#FFC857", player.sex === "F", "You", p.step, p.dir, true);
      if (wet) { ctx.fillStyle = "#2D9CDB"; roundRect(p.x - 7 * s, p.y - 21 * s, 14 * s, 6 * s, 3 * s); ctx.fill(); }
    }
    // Air meter above the player while swimming.
    if (wet || G.air < REEF.air) {
      const f = clamp(G.air / REEF.air, 0, 1), bw = 46 * s, bx = p.x - bw / 2, by = p.y - 64 * s;
      ctx.fillStyle = "rgba(255,255,255,.85)"; roundRect(bx - 2, by - 2, bw + 4, 10 * s + 4, 6 * s); ctx.fill();
      ctx.fillStyle = f > 0.5 ? "#1B998B" : f > 0.25 ? "#F4A259" : "#C0392B"; roundRect(bx, by, bw * f, 10 * s, 5 * s); ctx.fill();
      ctx.font = `${Math.round(11 * s)}px sans-serif`; ctx.textAlign = "right"; ctx.textBaseline = "middle"; ctx.fillText("🫧", bx - 4, by + 5 * s); ctx.textBaseline = "alphabetic";
    }
    if (G.card) bubble(w / 2, h - 12 * s, G.card.text);
    drawFx();
    drawIntro("Snorkel time!");
  }

  function finishReef() {
    const full = G.guide.size === CREATURES.length;
    results({ total: Math.max(0, G.score), secs: Math.round(G.t), right: G.guide.size, wrong: G.stings }, "🐢", "What a perfect day!", [
      ["Field guide", `${G.guide.size}/${CREATURES.length}${full ? ` (+${REEF.full})` : ""}`], ["Sea life spotted", G.sightings], ["Treasure chests", `${G.chestCount}/${REEF.chests}`],
      ["Questions", `${G.quizRight}/${G.quizzes}`], ["Jellyfish stings", G.stings], ["Ran out of air", G.outs]]);
  }

  /* ---------- Level 6: Family photo ---------- */
  // The last night: everyone lines up in T-shirt order (the order they joined the family) for the big photo before sunset.
  const PHOTO = { secs: 150, people: 12, first: 100, later: 50, wrong: -25, quizzes: 4, all: 200, perSecond: 3, flash: 2.4 };

  function startPhoto() {
    show("gPlay");
    track("game-start-6", "Started Family photo");
    const canvas = dlg.querySelector("#gCanvas"), colorOf = {};
    families.forEach(f => { colorOf[f.fam] = f.color; });
    // Grandpa and Grandma (#1 and #2) are already in place; a mix of everyone else is somewhere on the pool deck.
    const crowd = shuffle(people.filter(p => p.n > 2 && p !== player)).slice(0, PHOTO.people);
    const askers = new Set(shuffle(crowd.filter(c => c.family)).slice(0, PHOTO.quizzes));
    const line = [...people.filter(p => p.n <= 2), ...crowd].sort((a, b) => a.n - b.n);
    G = {
      lvl: 6, canvas, ctx: canvas.getContext("2d"), w: 0, h: 0, s: 1, p: { x: 0, y: 0, tx: null, ty: null, dir: 1, step: 0 }, keys: {}, pointer: false,
      line: line.map(c => ({ c, color: c.n <= 2 ? "#0B3954" : colorOf[c.fam] || "#6B8E9E", x: 0, y: 0, tx: 0, ty: 0, retarget: 0, shy: Math.random() < 0.3,
        state: c.n <= 2 ? "posed" : "loose", quiz: askers.has(c), misses: 0, cool: 0, glow: 0, step: Math.random() * 6, dir: 1, bubble: null })),
      carry: null, placed: 0, total: crowd.length, fx: [], score: 0, right: 0, wrong: 0, quizRight: 0, quizzes: 0, splashes: 0,
      t: 0, paused: false, last: performance.now(), done: false, intro: 3, usedTrivia: new Set(), wrongCooldown: 0, photo: 0
    };
    layoutPhoto(true);
    begin(() => layoutPhoto(false));
  }

  // The photo rows go across the top in front of the sunset; the pool deck fills the middle; the photographer stands at the bottom.
  function layoutPhoto(first) {
    const { w, h, oldW, oldH } = sizeCanvas(), s = G.s, n = G.line.length;
    const per = clamp(Math.floor((w - 24 * s) / (40 * s)), 4, n), rows = Math.ceil(n / per), rowH = 48 * s;
    G.horizon = 40 * s; G.rail = 54 * s; G.stage = G.rail + rows * rowH + 6 * s; // sky, then sea, then the railing; the rows stand in front of it
    G.line.forEach((o, i) => {
      const r = Math.floor(i / per), k = i % per, cnt = Math.min(per, n - r * per), gap = Math.min(46 * s, (w - 24 * s) / cnt);
      o.sx = w / 2 + (k - (cnt - 1) / 2) * gap; o.sy = G.rail + 30 * s + r * rowH;
    });
    G.cam = { x: w / 2, y: h - 30 * s };
    const fb = photoField();
    G.pool = { x: w * 0.28, y: fb.y0 + (fb.y1 - fb.y0) * 0.36, w: w * 0.44, h: (fb.y1 - fb.y0) * 0.26 };
    if (first) {
      G.p.x = w / 2; G.p.y = fb.y1;
      G.line.forEach(o => {
        if (o.state === "posed") { o.x = o.sx; o.y = o.sy; return; }
        let pt; do { pt = randomSpot(fb); } while (Math.hypot(pt.x - G.p.x, pt.y - G.p.y) < 90 * s);
        o.x = o.tx = pt.x; o.y = o.ty = pt.y;
      });
    } else {
      const sx = w / oldW, sy = h / oldH;
      [G.p, ...G.line.filter(o => o.state !== "posed")].forEach(o => { o.x *= sx; o.y *= sy; if (o.tx != null) { o.tx *= sx; o.ty *= sy; } });
      G.line.forEach(o => { if (o.state === "posed") { o.x = o.sx; o.y = o.sy; } });
    }
  }
  const photoField = () => ({ x0: 16 * G.s, x1: G.w - 16 * G.s, y0: G.stage + 40 * G.s, y1: G.h - 80 * G.s });
  const inPool = o => { const P = G.pool; return o.x > P.x && o.x < P.x + P.w && o.y > P.y && o.y < P.y + P.h; };
  // Next in line: the lowest shirt number not yet in the picture.
  const nextUp = () => G.line.find(o => o.state === "loose" || o.state === "carried");

  function updatePhoto(dt) {
    const p = G.p, s = G.s, R = 12 * s, fb = photoField();
    G.fx = G.fx.filter(f => (f.t -= dt) > 0);
    G.fx.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += (f.g || 0) * dt; });
    if (G.photo > 0) { G.photo -= dt; if (G.photo <= 0) finishPhoto(); return; } // the camera flash, then the results
    G.t += dt; G.intro = Math.max(0, G.intro - dt); G.wrongCooldown = Math.max(0, G.wrongCooldown - dt); G.swapCool = Math.max(0, (G.swapCool || 0) - dt);
    const wet = inPool(p);
    walk(dt, wet ? 0.45 : 1);
    if (wet && Math.random() < dt * 8) G.fx.push({ kind: "dot", x: p.x + (Math.random() - 0.5) * 20 * s, y: p.y, vx: (Math.random() - 0.5) * 80, vy: -90, g: 300, t: 0.5, color: "#2D9CDB" });
    if (wet && !G.wasWet) G.splashes++;
    G.wasWet = wet;
    p.y = Math.max(p.y, G.stage + R); // the photo rows are for the people in the picture
    // Walk up to the photo spot with someone in tow to put them in line.
    if (G.carry && p.y < G.stage + R * 3) placePhoto();
    const speed = 230 * s;
    G.line.forEach(o => {
      o.glow = Math.max(0, o.glow - dt); o.cool = Math.max(0, o.cool - dt);
      if (o.bubble) { o.bubble.t -= dt; if (o.bubble.t <= 0) o.bubble = null; }
      if (o.state === "loose") {
        const dx = o.x - p.x, dy = o.y - p.y, d = Math.hypot(dx, dy);
        let cs = 45 * s;
        if (o.shy && d < 110 * s && !G.carry) { o.tx = o.x + dx / d * 80 * s; o.ty = o.y + dy / d * 80 * s; cs = speed * 0.55; o.retarget = 0.6; }
        o.retarget -= dt;
        if (o.retarget <= 0) { const pt = randomSpot(fb); o.tx = pt.x; o.ty = pt.y; o.retarget = 2 + Math.random() * 3; }
        if (inPool(o)) cs *= 0.5;
        const ex = o.tx - o.x, ey = o.ty - o.y, ed = Math.hypot(ex, ey);
        if (ed > 2) { o.x += ex / ed * cs * dt; o.y += ey / ed * cs * dt; o.step += dt * 10; o.dir = Math.sign(ex) || 1; }
        o.x = clamp(o.x, fb.x0, fb.x1); o.y = clamp(o.y, fb.y0, fb.y1);
        // Bump into someone to take them along. Already have someone? Bumping into another person swaps them.
        if (!o.cool && d < R * 2.2 && (!G.carry || G.swapCool <= 0)) {
          if (G.carry) { const was = G.carry; was.state = "loose"; was.cool = 1.2; was.retarget = 0; was.bubble = null; }
          o.state = "carried"; G.carry = o; G.swapCool = 0.8;
          o.bubble = { text: `I'm ${o.c.label}, #${o.c.n}!`, t: 2.4 };
          if (o.quiz) { o.quiz = false; const q = makeQuestion(o.c); if (q) ask(q, `❓ Family question for +${PTS.bonus}`, PTS.bonus, `<b>${esc(o.c.label)} asks:</b> `); }
        }
      } else if (o.state === "carried") {
        const bx = p.x - p.dir * 22 * s, by = p.y + 4 * s, dx = bx - o.x, dy = by - o.y;
        if (Math.hypot(dx, dy) > 2) { const k = Math.min(1, dt * 10); o.x += dx * k; o.y += dy * k; o.step += dt * 12; o.dir = p.dir; }
      } else if (o.state === "going") {
        const dx = o.sx - o.x, dy = o.sy - o.y, d = Math.hypot(dx, dy);
        if (d < 3) { o.state = "posed"; o.x = o.sx; o.y = o.sy; o.dir = 1; }
        else { const v = Math.min(d, 320 * s * dt); o.x += dx / d * v; o.y += dy / d * v; o.step += dt * 12; o.dir = Math.sign(dx) || 1; }
      } else { o.x = o.sx; o.y = o.sy; }
    });
    const ready = G.placed === G.total && G.line.every(o => o.state === "posed");
    if ((ready || G.t >= PHOTO.secs) && !G.paused) { G.photo = PHOTO.flash; G.carry = null; G.line.forEach(o => { o.bubble = null; }); }
    hud();
  }

  function placePhoto() {
    const o = G.carry, next = nextUp(), p = G.p, s = G.s;
    if (o === next) {
      const pts = o.misses ? PHOTO.later : PHOTO.first;
      G.score += pts; G.right++; G.placed++;
      o.state = "going"; o.bubble = null; G.carry = null;
      float(o.sx, o.sy - 30 * s, `+${pts}`, "#1B998B"); confetti(o.sx, o.sy, o.color);
    } else if (G.wrongCooldown <= 0) {
      // Not their turn: they hop back onto the deck, and whoever is next starts to glow.
      G.score += PHOTO.wrong; G.wrong++; next.misses++; next.glow = 6; G.wrongCooldown = 1;
      float(p.x, p.y - 30 * s, `${PHOTO.wrong}`, "#FF6B5B");
      o.state = "loose"; o.cool = 1.5; o.tx = o.x + (Math.random() - 0.5) * 60 * s; o.ty = o.y + 110 * s; o.retarget = 1.5; G.carry = null;
      o.bubble = { text: `Not yet! #${next.c.n} ${next.c.label} comes before me.`, t: 2.8 };
    }
    hud();
  }

  function drawPhoto() {
    const { ctx, w, h, s, p } = G, top = G.stage, k = clamp(G.t / PHOTO.secs, 0, 1);
    // The pool deck.
    ctx.fillStyle = "#E8D2AC"; ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(139,90,43,.18)"; ctx.lineWidth = 1;
    for (let y = top + 14 * s; y < h; y += 14 * s) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    // The sunset behind the photo rows; the sun sinks as time runs out.
    const hz = G.horizon, rail = G.rail, sky = ctx.createLinearGradient(0, 0, 0, hz);
    sky.addColorStop(0, k < 0.6 ? "#FFB36B" : "#C0587A"); sky.addColorStop(1, k < 0.6 ? "#FFD98A" : "#F4A259");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, hz);
    ctx.fillStyle = "#FFE08A"; ctx.beginPath(); ctx.arc(w * 0.82, hz * (0.3 + 0.9 * k), 13 * s, 0, 7); ctx.fill();
    ctx.fillStyle = "#2D5D8C"; ctx.fillRect(0, hz, w, rail - hz);
    if (k > 0.75) { ctx.fillStyle = `rgba(20,30,60,${(k - 0.75) * 1.6})`; ctx.fillRect(0, 0, w, rail); }
    // The railing, and the spot where the photo rows stand.
    ctx.fillStyle = "#F3E3C3"; ctx.fillRect(0, rail, w, top - rail);
    ctx.strokeStyle = "#FFFFFF"; ctx.lineWidth = 3 * s; ctx.beginPath(); ctx.moveTo(0, rail); ctx.lineTo(w, rail); ctx.stroke();
    ctx.strokeStyle = "rgba(139,90,43,.35)"; ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.moveTo(0, top); ctx.lineTo(w, top); ctx.stroke();
    // The pool, deck chairs, and palms.
    const P = G.pool;
    ctx.fillStyle = "#FFF8EE"; roundRect(P.x - 6 * s, P.y - 6 * s, P.w + 12 * s, P.h + 12 * s, 14 * s); ctx.fill();
    ctx.fillStyle = "#4FC3D9"; roundRect(P.x, P.y, P.w, P.h, 10 * s); ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,.45)"; ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) { const y = P.y + P.h * (0.2 + i * 0.2), x = P.x + ((i * 53 + G.t * 20) % (P.w - 30 * s)); ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 12 * s, y - 4 * s, x + 24 * s, y); ctx.stroke(); }
    ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.font = `${Math.round(20 * s)}px sans-serif`;
    [[0.1, 0.45], [0.9, 0.45], [0.12, 0.8], [0.88, 0.8]].forEach(([fx, fy], i) => ctx.fillText(i < 2 ? "🌴" : "🪑", fx * w, top + fy * (h - top)));
    // The photographer.
    ctx.strokeStyle = "#1C2B36"; ctx.lineWidth = 2 * s; ctx.beginPath();
    ctx.moveTo(G.cam.x, G.cam.y - 6 * s); ctx.lineTo(G.cam.x - 10 * s, G.cam.y + 16 * s); ctx.moveTo(G.cam.x, G.cam.y - 6 * s); ctx.lineTo(G.cam.x + 10 * s, G.cam.y + 16 * s); ctx.stroke();
    ctx.font = `${Math.round(24 * s)}px sans-serif`; ctx.fillText("📷", G.cam.x, G.cam.y - 12 * s);
    ctx.textBaseline = "alphabetic";
    // Empty spots in the photo; the next one pulses.
    const next = nextUp();
    G.line.forEach(o => {
      if (o.state === "posed") return;
      const pulse = o === next ? 0.45 + 0.3 * Math.sin(G.t * 6) : 0.3;
      ctx.fillStyle = `rgba(255,255,255,${pulse})`; ctx.beginPath(); ctx.ellipse(o.sx, o.sy + 10 * s, 12 * s, 5 * s, 0, 0, 7); ctx.fill();
    });
    // Everyone, back to front. People in the picture show just their shirt number.
    const shirtNo = o => { ctx.font = `800 ${Math.round(9 * s)}px "DM Sans", sans-serif`; ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.fillText(o.c.n, o.x, o.y + 1 * s); };
    const crowd = [...G.line, { me: true, y: p.y }].sort((a, b) => a.y - b.y);
    crowd.forEach(o => {
      if (o.me) { drawPerson(p.x, p.y, "#FFC857", player.sex === "F", "You", p.step, p.dir, true); return; }
      if (o.glow > 0) { ctx.fillStyle = `rgba(255,224,138,${0.5 + 0.3 * Math.sin(G.t * 10)})`; ctx.beginPath(); ctx.ellipse(o.x, o.y + 6 * s, 20 * s, 24 * s, 0, 0, 7); ctx.fill(); }
      drawPerson(o.x, o.y, o.color, o.c.sex === "F", o.state === "posed" || o.state === "going" ? "" : o.c.label, o.step, o.dir, false);
      shirtNo(o);
    });
    G.line.forEach(o => { if (o.bubble) bubble(o.x, o.y - 44 * s, o.bubble.text); });
    if (G.photo > 0) {
      bubble(G.cam.x, G.cam.y - 30 * s, G.placed === G.total ? "Everybody say cheese! 📸" : "It's getting dark! Say cheese! 📸");
      const flash = clamp((G.photo - (PHOTO.flash - 0.5)) / 0.5, 0, 1);
      if (flash) { ctx.fillStyle = `rgba(255,255,255,${flash})`; ctx.fillRect(0, 0, w, h); }
    }
    drawFx();
    drawIntro("Line up for the family photo!");
  }

  function finishPhoto() {
    const all = G.placed === G.total, left = Math.max(0, Math.round(PHOTO.secs - G.t)), timeBonus = all ? left * PHOTO.perSecond : 0;
    results({ total: Math.max(0, G.score + (all ? PHOTO.all : 0) + timeBonus), secs: Math.round(G.t), right: G.right, wrong: G.wrong,
      note: all ? null : `The sun went down with ${G.total - G.placed} still on the pool deck.${G.total - G.placed <= 3 ? ` So close, ${esc(player.name)}!` : ""}` },
      all ? "📸" : "🌙", all ? "Say cheese!" : "Sunset snapshot", [
      ["In the picture", `${G.placed}/${G.total}`], ["Out of order", G.wrong], ["Family questions", `${G.quizRight}/${G.quizzes}`],
      ["Everyone in the picture", all ? `+${PHOTO.all}` : "Not this time"], ["Before sunset", all ? `${mmss(left)} left (+${timeBonus})` : "Too dark!"]]);
  }

  /* ---------- Bonus: Walk to school ---------- */
  // A side-scroller: you walk to school through the woods with Grandpa (as a boy) and his sisters. You stay put and the
  // trail rolls by. Tap (or press space or up) to jump logs, rocks, and puddles; tap an animal to spot it (or press down).
  // The story, the song, and who walks with you come from the encrypted data (D.walkToSchool); the game works without it.
  const CRITTERS = [ // [icon, name, in the song, where: field | tree | sky, how common, size]
    ["🐿️", "Squirrel", true, "tree", 3, 0.8], ["🐑", "Sheep", true, "field", 3, 1], ["🐄", "Cattle", true, "field", 3, 1.15],
    ["🦌", "Elk", true, "field", 2, 1.45], ["🦌", "Deer", true, "field", 3, 1], ["🐻", "Bear", true, "field", 1, 1.3], ["🫎", "Moose", true, "field", 1, 1.4],
    ["🐇", "Rabbit", false, "field", 3, 0.8], ["🐴", "Horse", false, "field", 2, 1.2], ["🐕", "Dog", false, "field", 2, 0.9],
    ["🦆", "Duck", false, "field", 2, 0.8], ["🐓", "Chicken", false, "field", 2, 0.8], ["🦅", "Eagle", false, "sky", 1, 1]
  ];
  const OBSTACLES = [ // [kind, width, height] in game units
    ["log", 48, 20], ["rock", 30, 24], ["puddle", 64, 5], ["stump", 26, 30], ["fence", 16, 38]
  ];
  const WALK = { secs: 100, hearts: 3, spot: 10, kind: 25, song: 200, school: 200, heart: 50, berry: 5, speed0: 230, speed1: 430, jump: 580, gravity: 2100 };
  const walkData = () => D.walkToSchool || {};

  function startWalk() {
    show("gPlay");
    track("game-start-bonus-1", "Started Walk to school");
    const canvas = dlg.querySelector("#gCanvas");
    G = {
      lvl: 11, canvas, ctx: canvas.getContext("2d"), w: 0, h: 0, s: 1, p: { x: 0, y: 0, tx: null, ty: null, dir: 1, step: 0 }, keys: {}, pointer: false,
      kid: { up: 0, vy: 0 }, trail: [], obstacles: [], animals: [], berries: [], kinds: new Set(), spotted: 0, hits: 0, berryCount: 0,
      hearts: WALK.hearts, hurt: 0, speed: WALK.speed0, dist: 0, nextObs: 2.2, nextAnimal: 0.8, nextBerry: 1.5, school: null, song: null,
      fx: [], score: 0, quizRight: 0, quizzes: 0, t: 0, paused: false, last: performance.now(), done: false, intro: 3, prevKeys: {}
    };
    walkSize();
    begin(() => { const ow = G.w; walkSize(); const k = G.w / ow; [...G.obstacles, ...G.animals, ...G.berries].forEach(o => { o.x *= k; }); if (G.school) G.school.x *= k; });
    // Every tap is a jump (jumping never hurts), and an animal near your finger gets spotted too.
    // The tap area is generous (at least 48 points across), so small animals are easy to hit.
    canvas.onpointerdown = e => {
      if (!G || G.paused || G.done) return;
      const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const reach = a => Math.max(48, 44 * G.s * a.size);
      const a = G.animals.filter(a => !a.spotted && Math.hypot(a.x - x, a.y - y) < reach(a)).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
      if (a) spotAnimal(a);
      walkJump();
    };
    canvas.onpointermove = canvas.onpointerup = canvas.onpointercancel = null;
    G.onKey2 = e => { if (e.key === " " && dlg.querySelector("#gQuiz").classList.contains("hidden")) { e.preventDefault(); if (e.type === "keydown" && !e.repeat) walkJump(); } };
    window.addEventListener("keydown", G.onKey2);
  }
  // Bigger than the other levels on a phone, so the walkers and animals aren't tiny; the trail sits lower on wide screens.
  function walkSize() { sizeCanvas(); G.s = clamp(Math.min(G.w / 340, G.h / 520), 0.9, 1.4); }
  const walkGround = () => G.h * (G.h > G.w ? 0.76 : 0.82);
  const walkHorizon = () => Math.max(G.h * 0.3, walkGround() - 250 * G.s); // where the meadow meets the hills
  const WALK_GAP = 26; // space between the walkers; every other one walks a step nearer, so their names don't overlap
  const kidX = () => Math.max(G.w * 0.3, (walkData().kids || []).length * WALK_GAP * G.s + 40 * G.s);
  function walkJump() { if (G && G.kid.up === 0 && !G.done) G.kid.vy = WALK.jump * G.s; }

  function spotAnimal(a) {
    const s = G.s, fresh = !G.kinds.has(a.name);
    a.spotted = true; G.spotted++; G.kinds.add(a.name);
    const pts = WALK.spot + (fresh ? WALK.kind : 0);
    G.score += pts; float(a.x, a.y - 24 * s, `+${pts} ${a.name}!`, "#0B3954"); confetti(a.x, a.y, "#FFC857");
    if (fresh && a.inSong) {
      // Sing the line of the song with this animal in it.
      const line = (walkData().song || []).find(([, tags]) => (tags || []).includes(a.name));
      G.song = { text: `🎵 ${line ? line[0] : `${a.name}! What a sight!`}`, t: 3.2 };
      const all = CRITTERS.filter(c => c[2]).every(c => G.kinds.has(c[1]));
      if (all) { G.score += WALK.song; float(G.w / 2, G.h * 0.3, `Every animal in the song! +${WALK.song}`, "#1B998B"); confetti(G.w / 2, G.h * 0.3, "#1B998B"); }
    }
    hud();
  }

  function updateWalk(dt) {
    const s = G.s, gy = walkGround(), kx = kidX(), k = G.kid;
    G.t += dt; G.intro = Math.max(0, G.intro - dt); G.hurt = Math.max(0, G.hurt - dt);
    if (G.song) { G.song.t -= dt; if (G.song.t <= 0) G.song = null; }
    // Keys: up (or W) jumps, down (or S) spots the closest animal on screen.
    if (G.keys.u && !G.prevKeys.u) walkJump();
    if (G.keys.d && !G.prevKeys.d) { const a = G.animals.filter(a => !a.spotted && a.x > 0 && a.x < G.w).sort((a, b) => Math.abs(a.x - kx) - Math.abs(b.x - kx))[0]; if (a) spotAnimal(a); }
    G.prevKeys = { ...G.keys };
    // The trail speeds up as you go.
    G.speed = (WALK.speed0 + (WALK.speed1 - WALK.speed0) * Math.min(1, G.t / WALK.secs)) * s;
    const v = G.speed * dt;
    G.dist += v;
    // Jumping.
    if (k.up > 0 || k.vy > 0) { k.up += k.vy * dt; k.vy -= WALK.gravity * s * dt; if (k.up <= 0) { k.up = 0; k.vy = 0; } }
    else G.p.step += dt * 12;
    G.trail.push([G.dist, k.up]); while (G.trail.length && G.trail[0][0] < G.dist - G.w) G.trail.shift();
    // New things on the trail.
    const ending = G.t > WALK.secs - 3;
    if ((G.nextObs -= dt) <= 0 && !ending) {
      const [kind, ow, oh] = pick(OBSTACLES);
      G.obstacles.push({ kind, x: G.w + 20 * s, w: ow * s, h: oh * s, hit: false });
      G.nextObs = 0.9 + Math.random() * 1.4 - Math.min(0.3, G.t / WALK.secs * 0.3);
    }
    if ((G.nextAnimal -= dt) <= 0 && !ending) {
      // Animals in the song that you haven't spotted turn up more often, so a good walker can find them all.
      const missing = CRITTERS.filter(c => c[2] && !G.kinds.has(c[1]) && !G.animals.some(a => a.name === c[1]));
      const c = missing.length && Math.random() < 0.2 ? pick(missing) : pick(CRITTERS.flatMap(c => Array(c[4]).fill(c)));
      const [icon, name, inSong, where, , size] = c;
      const hz = walkHorizon(), y = where === "sky" ? hz * (0.35 + Math.random() * 0.3) : where === "tree" ? gy - 92 * s : hz + 30 * s + Math.random() * (gy - hz - 70 * s);
      G.animals.push({ icon, name, inSong, where, size, x: G.w + 40 * s, y, vx: where === "sky" ? 1.4 : 0.85, spotted: false, bob: Math.random() * 6 });
      G.nextAnimal = 0.9 + Math.random() * 1.3;
    }
    if ((G.nextBerry -= dt) <= 0 && !ending) {
      const high = Math.random() < 0.5, n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) G.berries.push({ x: G.w + 20 * s + i * 22 * s, up: high ? 70 * s + Math.sin(i) * 10 * s : 12 * s, got: false });
      G.nextBerry = 1.2 + Math.random() * 2;
    }
    if (G.t >= WALK.secs && !G.school) G.school = { x: G.w + 60 * s };
    // Move everything along; check bumps and berries.
    const foot = gy - k.up, half = 8 * s;
    G.obstacles.forEach(o => {
      o.x -= v;
      const overlap = kx + half > o.x + 4 * s && kx - half < o.x + o.w - 4 * s;
      if (overlap && !o.hit && k.up < o.h - 2 * s && !G.hurt) {
        o.hit = true; G.hits++; G.hearts--; G.hurt = 1.2; k.vy = Math.max(k.vy, 0);
        float(kx, foot - 60 * s, o.kind === "puddle" ? "Splash! -1 ❤️" : "Ouch! -1 ❤️", "#C0392B");
        if (o.kind === "puddle") for (let i = 0; i < 10; i++) G.fx.push({ kind: "dot", x: kx, y: gy, vx: (Math.random() - 0.5) * 160, vy: -120 - Math.random() * 80, g: 400, t: 0.6, color: "#6FA8DC" });
      }
    });
    G.obstacles = G.obstacles.filter(o => o.x + o.w > -20);
    G.animals.forEach(a => { a.x -= v * a.vx; a.bob += dt * 3; });
    G.animals = G.animals.filter(a => a.x > -50 * s);
    G.berries.forEach(b => {
      b.x -= v;
      if (!b.got && Math.abs(b.x - kx) < 16 * s && Math.abs(k.up + 20 * s - b.up) < 30 * s) { b.got = true; G.berryCount++; G.score += WALK.berry; float(b.x, foot - 50 * s, `+${WALK.berry}`, "#6A4C93"); }
    });
    G.berries = G.berries.filter(b => b.x > -20 && !b.got);
    if (G.school) { G.school.x -= v; if (G.school.x <= kx + 30 * s) return finishWalk(true); }
    G.fx = G.fx.filter(f => (f.t -= dt) > 0);
    G.fx.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += (f.g || 0) * dt; });
    hud();
    if (G.hearts <= 0) finishWalk(false);
  }

  function drawWalk() {
    const { ctx, w, h, s } = G, gy = walkGround(), kx = kidX(), d = G.dist, hz = walkHorizon();
    // Morning sky, far mountains, and pines that roll by slower than the trail.
    const sky = ctx.createLinearGradient(0, 0, 0, gy);
    sky.addColorStop(0, "#9ED8F5"); sky.addColorStop(1, "#E4F4FB");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#FFF3B0"; ctx.beginPath(); ctx.arc(w * 0.85, hz * 0.3, 18 * s, 0, 7); ctx.fill();
    const hills = (speed, base, amp, color, step) => {
      ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, gy);
      for (let x = 0; x <= w + step; x += step) { const u = (x + d * speed) / step; ctx.lineTo(x, base - Math.abs(Math.sin(u * 1.3) + Math.sin(u * 0.7)) * amp); }
      ctx.lineTo(w, gy); ctx.closePath(); ctx.fill();
    };
    hills(0.05, hz - 20 * s, 70 * s, "#A7B8C8", 60 * s);
    hills(0.15, hz + 2 * s, 34 * s, "#7FA37A", 40 * s);
    // Pine trees.
    const tree = (x, base, size, color) => {
      ctx.fillStyle = "#6B4226"; ctx.fillRect(x - 2 * size, base - 8 * size, 4 * size, 8 * size);
      ctx.fillStyle = color;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(x, base - (30 - i * 2) * size - i * 9 * size); ctx.lineTo(x - (14 - i * 3) * size, base - 8 * size - i * 9 * size); ctx.lineTo(x + (14 - i * 3) * size, base - 8 * size - i * 9 * size); ctx.closePath(); ctx.fill(); }
    };
    const gap1 = 70 * s, off1 = (d * 0.4) % gap1;
    for (let x = -off1, i = Math.floor(d * 0.4 / gap1); x < w + gap1; x += gap1, i++) tree(x, hz + 4 * s, s * (0.9 + ((i * 37) % 5) * 0.1), "#3F6E4A");
    // Meadow and the dirt trail.
    ctx.fillStyle = "#9CCB7A"; ctx.fillRect(0, hz, w, gy - hz);
    ctx.fillStyle = "#C8A26B"; ctx.fillRect(0, gy, w, h - gy);
    ctx.fillStyle = "rgba(107,66,38,.25)";
    const gap2 = 46 * s, off2 = d % gap2;
    for (let x = -off2; x < w + gap2; x += gap2) { ctx.beginPath(); ctx.ellipse(x, gy + 18 * s, 6 * s, 2 * s, 0, 0, 7); ctx.fill(); }
    // Animals (with a tree for squirrels), each with a little name tag.
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    G.animals.forEach(a => {
      if (a.where === "tree") tree(a.x, gy - 8 * s, 2.4 * s, "#2F5D3A");
      ctx.globalAlpha = a.spotted ? 0.45 : 1;
      ctx.font = `${Math.round(30 * s * a.size)}px sans-serif`;
      const y = a.y + (a.where === "sky" ? Math.sin(a.bob) * 6 * s : 0);
      ctx.fillText(a.icon, a.x, y);
      ctx.font = `700 ${Math.round(10 * s)}px "DM Sans", sans-serif`; ctx.fillStyle = "#0B3954";
      ctx.fillText(a.spotted ? `✓ ${a.name}` : a.name, a.x, y + 22 * s * a.size);
      ctx.globalAlpha = 1;
    });
    // Huckleberries.
    ctx.font = `${Math.round(16 * s)}px sans-serif`;
    G.berries.forEach(b => ctx.fillText("🫐", b.x, gy - b.up));
    // Obstacles.
    G.obstacles.forEach(o => {
      const x = o.x, y = gy - o.h;
      if (o.kind === "log") { ctx.fillStyle = "#8B5A2B"; roundRect(x, y, o.w, o.h, o.h / 2); ctx.fill(); ctx.fillStyle = "#D9A86C"; ctx.beginPath(); ctx.ellipse(x + o.w - o.h / 3, y + o.h / 2, o.h / 3, o.h / 2.2, 0, 0, 7); ctx.fill(); }
      else if (o.kind === "rock") { ctx.fillStyle = "#8C8C8C"; ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + o.w * 0.2, y + 4 * s); ctx.lineTo(x + o.w * 0.6, y); ctx.lineTo(x + o.w, gy); ctx.closePath(); ctx.fill(); }
      else if (o.kind === "puddle") { ctx.fillStyle = "#6FA8DC"; ctx.beginPath(); ctx.ellipse(x + o.w / 2, gy + 2 * s, o.w / 2, 6 * s, 0, 0, 7); ctx.fill(); }
      else if (o.kind === "stump") { ctx.fillStyle = "#7A4E24"; ctx.fillRect(x, y, o.w, o.h); ctx.fillStyle = "#D9A86C"; ctx.beginPath(); ctx.ellipse(x + o.w / 2, y, o.w / 2, 4 * s, 0, 0, 7); ctx.fill(); }
      else { ctx.fillStyle = "#A0764A"; ctx.fillRect(x, y, 5 * s, o.h); ctx.fillRect(x + o.w - 5 * s, y, 5 * s, o.h); ctx.fillRect(x - 6 * s, y + 6 * s, o.w + 12 * s, 4 * s); ctx.fillRect(x - 6 * s, y + 20 * s, o.w + 12 * s, 4 * s); }
    });
    // The schoolhouse at the end: a simple log cabin, like the lumber-camp schools in Island Park.
    if (G.school) {
      const x = G.school.x, bw = 100 * s, bh = 56 * s, logH = 8 * s, top = gy - bh;
      // Chimney, with a little smoke.
      ctx.fillStyle = "#8C8C8C"; ctx.fillRect(x + bw * 0.72, top - 34 * s, 10 * s, 26 * s);
      ctx.fillStyle = "rgba(220,220,220,.7)";
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(x + bw * 0.72 + 5 * s + Math.sin(G.t * 2 + i) * 4 * s, top - 40 * s - i * 9 * s, (4 + i * 2) * s, 0, 7); ctx.fill(); }
      // Walls of stacked logs, with the log ends showing at the corners.
      for (let i = 0, y = gy - logH; y >= top - 1; i++, y -= logH) {
        ctx.fillStyle = i % 2 ? "#8B5A2B" : "#9C6A35"; roundRect(x, y, bw, logH, logH / 2); ctx.fill();
        ctx.fillStyle = "#D9A86C";
        [x - 2 * s, x + bw + 2 * s].forEach(cx => { ctx.beginPath(); ctx.arc(cx, y + logH / 2, logH / 2, 0, 7); ctx.fill(); });
      }
      // Roof with an overhang.
      ctx.fillStyle = "#5A3B1E"; ctx.beginPath(); ctx.moveTo(x - 12 * s, top + 2 * s); ctx.lineTo(x + bw / 2, top - 32 * s); ctx.lineTo(x + bw + 12 * s, top + 2 * s); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,.18)"; ctx.lineWidth = 1;
      for (let i = 1; i < 4; i++) { const yy = top + 2 * s - i * 8 * s, k = i * 8 * s / 34; ctx.beginPath(); ctx.moveTo(x - 12 * s + k * (bw / 2 + 12 * s), yy); ctx.lineTo(x + bw + 12 * s - k * (bw / 2 + 12 * s), yy); ctx.stroke(); }
      // Plank door, a window, and a SCHOOL sign.
      ctx.fillStyle = "#6B4226"; ctx.fillRect(x + bw * 0.42, gy - 30 * s, 18 * s, 30 * s);
      ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.moveTo(x + bw * 0.42 + 6 * s, gy - 30 * s); ctx.lineTo(x + bw * 0.42 + 6 * s, gy); ctx.moveTo(x + bw * 0.42 + 12 * s, gy - 30 * s); ctx.lineTo(x + bw * 0.42 + 12 * s, gy); ctx.stroke();
      ctx.fillStyle = "#FFE9A8"; ctx.fillRect(x + bw * 0.12, gy - 38 * s, 16 * s, 14 * s);
      ctx.strokeStyle = "#5A3B1E"; ctx.lineWidth = 2 * s; ctx.strokeRect(x + bw * 0.12, gy - 38 * s, 16 * s, 14 * s);
      ctx.beginPath(); ctx.moveTo(x + bw * 0.12 + 8 * s, gy - 38 * s); ctx.lineTo(x + bw * 0.12 + 8 * s, gy - 24 * s); ctx.moveTo(x + bw * 0.12, gy - 31 * s); ctx.lineTo(x + bw * 0.12 + 16 * s, gy - 31 * s); ctx.stroke();
      ctx.fillStyle = "#F3E3C3"; ctx.fillRect(x + bw / 2 - 22 * s, top - 4 * s, 44 * s, 12 * s);
      ctx.fillStyle = "#3A2410"; ctx.font = `800 ${Math.round(9 * s)}px "DM Sans", sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("SCHOOL", x + bw / 2, top + 2 * s);
      ctx.font = `${Math.round(14 * s)}px sans-serif`; ctx.fillText("🔔", x + bw / 2, top - 18 * s);
    }
    // You, and the kids walking with you (they jump where you jumped).
    ctx.textBaseline = "alphabetic";
    const kids = walkData().kids || [], spacing = WALK_GAP * s;
    kids.slice().reverse().forEach(([name, sex], ri) => {
      const i = kids.length - ri, back = spacing * i, at = G.dist - back;
      const rec = G.trail.find(r => r[0] >= at), up = rec ? rec[1] : 0;
      drawPerson(kx - back, gy - 12 * s - up + (i % 2 ? 14 * s : 0), ["#2D9CDB", "#E56B9F", "#8E7CC3", "#F4A259"][(i - 1) % 4], sex === "F", name || "", up ? 0 : G.p.step + i, 1, false);
    });
    if (!G.hurt || Math.floor(G.t * 10) % 2) drawPerson(kx, gy - 12 * s - G.kid.up, "#FFC857", player.sex === "F", "You", G.kid.up ? 0 : G.p.step, 1, true);
    if (G.song) bubble(w / 2, h - 14 * s, G.song.text);
    drawFx();
    drawIntro("Off to school!");
  }

  function finishWalk(made) {
    const song = CRITTERS.filter(c => c[2]), all = song.every(c => G.kinds.has(c[1]));
    const arrive = made ? WALK.school + G.hearts * WALK.heart : 0;
    const lines = walkData().song || [];
    const extra = lines.length ? `<div class="rg-song"><p class="rg-kicker">🎵 ${esc(walkData().songTitle || "The song")}</p>${lines.map(([t, tags]) =>
      `<p>${esc(t)}${(tags || []).length ? ` <span>${tags.map(n => `${G.kinds.has(n) ? "✅" : "⬜"} ${esc(n)}`).join(" ")}</span>` : ""}</p>`).join("")}</div>` : "";
    results({ total: Math.max(0, G.score + arrive), secs: Math.round(G.t), right: G.kinds.size, wrong: G.hits, extra,
      note: made ? null : `You ran out of hearts on the way to school. Watch for logs and puddles!` }, made ? "🏫" : "⏰", made ? "Made it to school!" : "Tardy!", [
      ["Animals spotted", G.spotted], ["Kinds of animals", `${G.kinds.size}/${CRITTERS.length}`], ["Animals in the song", `${song.filter(c => G.kinds.has(c[1])).length}/${song.length}${all ? ` (+${WALK.song})` : ""}`],
      ["Huckleberries", G.berryCount], ["Bumps", G.hits], [made ? `Made it to school (${G.hearts} ❤️ left)` : "Made it to school", made ? `+${arrive}` : "Not this time"]]);
  }

  /* ---------- Bonus: Build a dome ---------- */
  // How a monolithic dome goes up, in four timed stages (a cross-section of the dome):
  // 1 inflate the Airform with the blower and hold the pressure steady; 2 spray foam on the inside;
  // 3 hang the rebar hoops; 4 spray shotcrete over the rebar, from the bottom up.
  const DOME = {
    segs: 12, inflate: 25, foam: 30, rebar: 25, crete: 35, greenNeed: 8, perGreen: 12, over: -20,
    good: 20, thick: -10, perfect: 30, ok: 15, miss: -10, hoops: 6, creteGood: 25, slough: -5, perSec: 3, done: 200, rate: 2.4
  };
  const DOME_STAGES = [
    ["Inflate the Airform", "Hold to run the blower. Keep the pressure in the green!", "The Airform is a big fabric balloon. Blower fans keep it inflated until the concrete is done."],
    ["Spray the foam", "Point and hold to spray foam inside. Get every part to about 3 inches.", "Polyurethane foam is sprayed on the inside of the Airform. It insulates the dome."],
    ["Hang the rebar", "Tap when the marker lines up with the glowing spot.", "Steel rebar is hooked into the foam in hoops and verticals, so the concrete is strong."],
    ["Spray the shotcrete", "Point and hold to cover the rebar. Start at the bottom: it can't stick above a bare spot!", "Shotcrete is concrete sprayed through a hose. It covers the rebar from the inside."]
  ];

  function startDome() {
    show("gPlay");
    track("game-start-bonus-2", "Started Build a dome");
    const canvas = dlg.querySelector("#gCanvas");
    G = {
      lvl: 12, canvas, ctx: canvas.getContext("2d"), w: 0, h: 0, s: 1, p: { x: 0, y: 0, tx: null, ty: null, dir: 1, step: 0 }, keys: {}, pointer: false,
      stage: 0, st: 0, banner: 3.2, hold: false, aim: Math.PI / 2, air: 0.2, green: 0, overs: 0, isOver: false, gust: 3, fan: 0,
      foam: Array(DOME.segs).fill(0), crete: Array(DOME.segs).fill(0), hoops: [], marker: 0, mdir: 1, tries: 0, sloughs: 0, sloughT: 0,
      parts: [0, 0, 0, 0], finished: [false, false, false, false],
      fx: [], score: 0, quizRight: 0, quizzes: 0, t: 0, paused: false, last: performance.now(), done: false, intro: 0, prevKeys: {}
    };
    // Six hoops, spread up the dome; each shows on both sides of the cross-section.
    G.hoops = [0.12, 0.25, 0.38, 0.52, 0.66, 0.82].map(f => ({ th: f * Math.PI / 2, placed: false }));
    walkSize();
    begin(() => walkSize());
    const aimAt = e => { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top, g = domeGeo(); G.aim = clamp(Math.atan2(g.gy - y, x - g.cx), 0, Math.PI); };
    canvas.onpointerdown = e => { if (!G || G.paused || G.done) return; canvas.setPointerCapture(e.pointerId); aimAt(e); G.hold = true; if (G.stage === 2 && !G.banner) placeHoop(); };
    canvas.onpointermove = e => { if (G && G.hold) aimAt(e); };
    canvas.onpointerup = canvas.onpointercancel = () => { if (G) G.hold = false; };
    G.extraKeys = [["keydown", e => { if (e.key === " ") { e.preventDefault(); if (!e.repeat) { G.hold = true; if (G.stage === 2 && !G.banner) placeHoop(); } } }], ["keyup", e => { if (e.key === " ") G.hold = false; }]];
    G.extraKeys.forEach(([t, f]) => window.addEventListener(t, f));
  }
  // The dome's cross-section: half an ellipse sitting on the ring foundation.
  function domeGeo() {
    // Leave room on the right for the blower; on a tall phone, lift the ground so the dome sits mid-screen.
    const { w, h, s } = G, gy = h * (h > w ? 0.68 : 0.84), rx = Math.min(w / 2 - 50 * s, (gy - 70 * s) / 0.85), ry = rx * 0.85;
    return { cx: w / 2, gy, rx, ry, inch: Math.max(3, rx / 32) }; // inch: how many pixels a layer inch is drawn
  }
  const domePt = (th, inset = 0) => { const g = domeGeo(); return { x: g.cx + (g.rx - inset) * Math.cos(th), y: g.gy - (g.ry - inset) * Math.sin(th) }; };
  const segOf = th => clamp(Math.floor(th / Math.PI * DOME.segs), 0, DOME.segs - 1);
  // The neighbor nearer the ground (for the bottom-up shotcrete rule); the two base pieces have none.
  const below = i => i < DOME.segs / 2 ? i - 1 : i + 1 >= DOME.segs ? -1 : i + 1;
  const domeLimits = () => [DOME.inflate, DOME.foam, DOME.rebar, DOME.crete][G.stage];

  function placeHoop() {
    const target = G.hoops.find(h => !h.placed); if (!target) return;
    const off = Math.min(Math.abs(G.marker - target.th), Math.abs(G.marker - (Math.PI - target.th))) * 180 / Math.PI;
    const p = domePt(G.marker, 8 * G.s);
    if (off <= 4) { target.placed = true; G.score += DOME.perfect; G.parts[2] += DOME.perfect; float(p.x, p.y - 20 * G.s, `Perfect! +${DOME.perfect}`, "#1B998B"); confetti(p.x, p.y, "#8B3A3A"); }
    else if (off <= 10) { target.placed = true; G.score += DOME.ok; G.parts[2] += DOME.ok; float(p.x, p.y - 20 * G.s, `Good +${DOME.ok}`, "#0B3954"); }
    else { G.score += DOME.miss; G.parts[2] += DOME.miss; float(p.x, p.y - 20 * G.s, `Missed ${DOME.miss}`, "#C0392B"); }
    if (G.hoops.every(h => h.placed)) nextDomeStage(true);
    hud();
  }

  function nextDomeStage(finished) {
    const left = Math.max(0, Math.round(domeLimits() - G.st));
    G.finished[G.stage] = finished;
    // How the sprayed stages came out.
    if (G.stage === 1 || G.stage === 3) {
      const layer = G.stage === 1 ? G.foam : G.crete, good = G.stage === 1 ? DOME.good : DOME.creteGood;
      let pts = 0; layer.forEach(v => { pts += v >= 2.5 && v <= 4 ? good : v > 4 ? DOME.thick : 0; });
      G.score += pts; G.parts[G.stage] += pts;
    }
    if (finished) { const b = left * DOME.perSec; G.score += b; G.parts[G.stage] += b; if (b) float(G.w / 2, G.h * 0.3, `${left} s to spare! +${b}`, "#1B998B"); }
    G.hold = false;
    if (G.stage === 3) return finishDome();
    G.stage++; G.st = 0; G.banner = 3.2; G.marker = 0; G.mdir = 1;
    hud();
  }

  function updateDome(dt) {
    const s = G.s;
    G.t += dt; G.fan += dt * (G.hold || G.stage > 0 ? 20 : 2);
    G.fx = G.fx.filter(f => (f.t -= dt) > 0);
    G.fx.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; f.vy += (f.g || 0) * dt; });
    // Keyboard aim: left and right swing the nozzle.
    if (G.keys.l) G.aim = Math.min(Math.PI, G.aim + dt * 1.8);
    if (G.keys.r) G.aim = Math.max(0, G.aim - dt * 1.8);
    if (G.banner > 0) { G.banner = Math.max(0, G.banner - dt); hud(); return; }
    G.st += dt;
    const limit = domeLimits();
    if (G.stage === 0) {
      // The blower pushes air in; the Airform leaks a little, and gusts of wind push it in.
      G.air += (G.hold ? 0.32 : -0.07) * dt;
      if ((G.gust -= dt) <= 0) { G.air -= 0.08 + Math.random() * 0.1; G.gust = 2.5 + Math.random() * 3; float(G.w * 0.2, G.h * 0.25, "💨 Gust!", "#4A4A4A"); }
      G.air = clamp(G.air, 0.1, 1.35);
      const inGreen = G.air >= 0.9 && G.air <= 1.1, over = G.air > 1.15;
      if (inGreen) { G.green += dt; G.score += DOME.perGreen * dt; G.parts[0] += DOME.perGreen * dt; }
      if (over && !G.isOver) { G.overs++; G.score += DOME.over; G.parts[0] += DOME.over; float(G.w / 2, G.h * 0.3, `Too much pressure! ${DOME.over}`, "#C0392B"); }
      G.isOver = over;
      if (G.green >= DOME.greenNeed) return nextDomeStage(true);
    } else if (G.stage === 1 || G.stage === 3) {
      if (G.hold) {
        const layer = G.stage === 1 ? G.foam : G.crete, i = segOf(G.aim), b = below(i), g = domeGeo();
        const base = (G.stage === 3 ? G.foam[i] : 0) * g.inch;
        const p = domePt(G.aim, base + layer[i] * g.inch);
        if (G.stage === 3 && b >= 0 && G.crete[b] < 1.5) {
          // Shotcrete won't stick above a bare spot: it sloughs off.
          G.sloughT -= dt;
          if (G.sloughT <= 0) { G.sloughs++; G.score += DOME.slough; G.parts[3] += DOME.slough; float(p.x, p.y + 10 * s, `It sloughed off! ${DOME.slough}`, "#C0392B"); G.sloughT = 0.8; }
          if (Math.random() < dt * 20) G.fx.push({ kind: "dot", x: p.x, y: p.y, vx: (Math.random() - 0.5) * 40, vy: 20, g: 500, t: 0.6, color: "#9E9E9E" });
        } else {
          layer[i] += DOME.rate * dt;
          if (i > 0) layer[i - 1] += DOME.rate * 0.15 * dt;
          if (i < DOME.segs - 1) layer[i + 1] += DOME.rate * 0.15 * dt;
          if (Math.random() < dt * 30) G.fx.push({ kind: "dot", x: g.cx + (p.x - g.cx) * (0.6 + Math.random() * 0.4), y: g.gy + (p.y - g.gy) * (0.6 + Math.random() * 0.4), vx: 0, vy: 0, t: 0.25, color: G.stage === 1 ? "#F2D16B" : "#8C8C8C" });
        }
      }
      const layer = G.stage === 1 ? G.foam : G.crete;
      if (layer.every(v => v >= 2.5)) return nextDomeStage(true);
    } else {
      // The rebar marker sweeps back and forth over the dome, a little faster with each hoop.
      const speed = 1.1 + G.hoops.filter(h => h.placed).length * 0.15;
      G.marker += G.mdir * speed * dt;
      if (G.marker > Math.PI) { G.marker = Math.PI; G.mdir = -1; } if (G.marker < 0) { G.marker = 0; G.mdir = 1; }
    }
    if (G.st >= limit) nextDomeStage(false);
    hud();
  }

  function drawDome() {
    const { ctx, w, h, s } = G, g = domeGeo(), { cx, gy, rx, ry, inch } = g;
    // Sky and ground.
    const sky = ctx.createLinearGradient(0, 0, 0, gy);
    sky.addColorStop(0, "#9ED8F5"); sky.addColorStop(1, "#E4F4FB");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#B9A27C"; ctx.fillRect(0, gy, w, h - gy);
    // A few clouds drifting by.
    ctx.fillStyle = "rgba(255,255,255,.85)";
    for (let i = 0; i < 4; i++) { const x = ((i * 157 + G.t * (8 + i * 3)) % (w + 120 * s)) - 60 * s, y = gy * (0.12 + i * 0.09); ctx.beginPath(); ctx.ellipse(x, y, 30 * s, 10 * s, 0, 0, 7); ctx.ellipse(x + 18 * s, y - 6 * s, 18 * s, 10 * s, 0, 0, 7); ctx.fill(); }
    // The ring foundation, with rebar dowels sticking up.
    ctx.fillStyle = "#A6A6A6"; ctx.fillRect(cx - rx - 10 * s, gy - 4 * s, 22 * s, 16 * s); ctx.fillRect(cx + rx - 12 * s, gy - 4 * s, 22 * s, 16 * s);
    // The Airform: saggy until it's full of air.
    const shape = G.stage === 0 ? clamp(G.air, 0.15, 1.1) : 1;
    ctx.save();
    ctx.beginPath(); ctx.ellipse(cx, gy, rx, ry * shape, 0, Math.PI, 2 * Math.PI); ctx.closePath();
    ctx.fillStyle = "rgba(255,255,255,.55)"; ctx.fill();
    ctx.strokeStyle = G.stage === 0 && G.air > 1.15 ? "#C0392B" : "#D7D7D7"; ctx.lineWidth = 4 * s; ctx.stroke();
    ctx.restore();
    if (G.stage === 0 && shape < 0.85) { ctx.strokeStyle = "rgba(0,0,0,.12)"; ctx.lineWidth = 1; for (let i = 1; i < 6; i++) { const th = i / 6 * Math.PI; ctx.beginPath(); ctx.moveTo(cx + rx * 0.9 * Math.cos(th), gy - ry * shape * 0.9 * Math.sin(th)); ctx.lineTo(cx + rx * 0.7 * Math.cos(th + 0.15), gy - ry * shape * 0.7 * Math.sin(th + 0.15)); ctx.stroke(); } }
    // Layers inside: foam, rebar, shotcrete.
    const band = (th0, th1, in0, in1, color) => {
      ctx.fillStyle = color; ctx.beginPath();
      for (let k = 0; k <= 6; k++) { const th = th0 + (th1 - th0) * k / 6, p = domePt(th, in0); k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }
      for (let k = 6; k >= 0; k--) { const th = th0 + (th1 - th0) * k / 6, p = domePt(th, in1); ctx.lineTo(p.x, p.y); }
      ctx.closePath(); ctx.fill();
    };
    const seg = Math.PI / DOME.segs;
    for (let i = 0; i < DOME.segs; i++) {
      const f = G.foam[i], c = G.crete[i];
      if (f > 0) band(i * seg, (i + 1) * seg, 0, Math.min(f, 6) * inch, f > 4 ? "#F4A259" : f >= 2.5 ? "#F2D16B" : "#F7E6A8");
      if (c > 0) band(i * seg, (i + 1) * seg, Math.min(f, 6) * inch, (Math.min(f, 6) + Math.min(c, 6)) * inch, c > 4 ? "#6E6E6E" : c >= 2.5 ? "#8C8C8C" : "#B5B5B5");
    }
    const hoopInset = th => (Math.min(G.foam[segOf(th)], 6) + 0.8) * inch;
    G.hoops.forEach(hp => {
      [hp.th, Math.PI - hp.th].forEach(th => {
        const p = domePt(th, hoopInset(th));
        if (hp.placed) { ctx.fillStyle = "#8B3A3A"; ctx.beginPath(); ctx.arc(p.x, p.y, 4 * s, 0, 7); ctx.fill(); }
        else if (G.stage === 2 && hp === G.hoops.find(x => !x.placed)) { ctx.fillStyle = `rgba(255,200,87,${0.5 + 0.4 * Math.sin(G.t * 8)})`; ctx.beginPath(); ctx.arc(p.x, p.y, 9 * s, 0, 7); ctx.fill(); }
      });
    });
    if (G.hoops.every(hp => hp.placed)) { // vertical bars once the hoops are up
      ctx.strokeStyle = "rgba(139,58,58,.6)"; ctx.lineWidth = 2 * s; ctx.beginPath();
      for (let k = 0; k <= 30; k++) { const th = k / 30 * Math.PI, p = domePt(th, hoopInset(th)); k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y); }
      ctx.stroke();
    }
    // The blower box by the door.
    const bx = cx + rx + 26 * s, by = gy - 22 * s;
    ctx.fillStyle = "#2D9CDB"; roundRect(bx - 16 * s, by - 16 * s, 32 * s, 32 * s, 6 * s); ctx.fill();
    ctx.save(); ctx.translate(bx, by); ctx.rotate(G.fan); ctx.fillStyle = "#fff";
    for (let i = 0; i < 3; i++) { ctx.rotate(Math.PI * 2 / 3); ctx.beginPath(); ctx.ellipse(0, -6 * s, 3 * s, 7 * s, 0, 0, 7); ctx.fill(); }
    ctx.restore();
    // The crew member inside, and the nozzle aim on the spraying stages.
    drawPerson(cx, gy - 12 * s, "#FFC857", player.sex === "F", "You", 0, Math.cos(G.aim) >= 0 ? 1 : -1, true);
    if ((G.stage === 1 || G.stage === 3) && !G.banner) {
      const layer = G.stage === 1 ? G.foam : G.crete, i = segOf(G.aim), p = domePt(G.aim, (Math.min(G.foam[i], 6) + (G.stage === 3 ? Math.min(G.crete[i], 6) : 0)) * inch + 4 * s);
      ctx.strokeStyle = G.hold ? (G.stage === 1 ? "#E0B83A" : "#6E6E6E") : "rgba(11,57,84,.35)"; ctx.lineWidth = (G.hold ? 4 : 2) * s; ctx.setLineDash(G.hold ? [] : [6 * s, 6 * s]);
      ctx.beginPath(); ctx.moveTo(cx, gy - 28 * s); ctx.lineTo(p.x, p.y); ctx.stroke(); ctx.setLineDash([]);
      // Thickness readout for the piece you're aiming at.
      ctx.font = `700 ${Math.round(12 * s)}px "DM Sans", sans-serif`; ctx.textAlign = "center"; ctx.fillStyle = "#0B3954";
      ctx.fillText(`${layer[i].toFixed(1)} in`, p.x + (cx - p.x) * 0.25, p.y + (gy - p.y) * 0.25);
    }
    if (G.stage === 2 && !G.banner) { const p = domePt(G.marker, -10 * s); ctx.fillStyle = "#0B3954"; ctx.beginPath(); ctx.arc(p.x, p.y, 7 * s, 0, 7); ctx.fill(); ctx.strokeStyle = "#0B3954"; ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.moveTo(p.x, p.y); const q = domePt(G.marker, 30 * s); ctx.lineTo(q.x, q.y); ctx.stroke(); }
    // Pressure gauge for the Airform.
    if (G.stage === 0) {
      const gx = w - 30 * s, gh = Math.min(200 * s, gy * 0.6), gtop = 50 * s, val = v => gtop + gh * (1 - v / 1.35);
      ctx.fillStyle = "#fff"; roundRect(gx - 12 * s, gtop - 6 * s, 24 * s, gh + 12 * s, 8 * s); ctx.fill();
      ctx.fillStyle = "#BDE7D7"; ctx.fillRect(gx - 9 * s, val(1.1), 18 * s, val(0.9) - val(1.1));
      ctx.fillStyle = "#F6C1B8"; ctx.fillRect(gx - 9 * s, val(1.35), 18 * s, val(1.15) - val(1.35));
      ctx.fillStyle = G.air > 1.15 ? "#C0392B" : G.air >= 0.9 && G.air <= 1.1 ? "#1B998B" : "#0B3954";
      ctx.fillRect(gx - 12 * s, val(G.air) - 2 * s, 24 * s, 4 * s);
      ctx.font = `700 ${Math.round(10 * s)}px "DM Sans", sans-serif`; ctx.textAlign = "center"; ctx.fillStyle = "#0B3954"; ctx.fillText("Air", gx, gtop - 10 * s);
      // Progress toward a steady Airform.
      const pw = Math.min(220 * s, w * 0.6), px = w / 2 - pw / 2, py = 24 * s;
      ctx.fillStyle = "rgba(255,255,255,.8)"; roundRect(px, py, pw, 10 * s, 5 * s); ctx.fill();
      ctx.fillStyle = "#1B998B"; roundRect(px, py, pw * Math.min(1, G.green / DOME.greenNeed), 10 * s, 5 * s); ctx.fill();
    }
    // Stage banner between steps.
    if (G.banner > 0) {
      const [title, how, fact] = DOME_STAGES[G.stage];
      ctx.fillStyle = "rgba(255,255,255,.92)"; const bw = Math.min(w - 24 * s, 420 * s), bh = 96 * s; roundRect(w / 2 - bw / 2, h * 0.18, bw, bh, 14 * s); ctx.fill();
      ctx.textAlign = "center"; ctx.fillStyle = "#0B3954"; ctx.font = `800 ${Math.round(18 * s)}px "Bricolage Grotesque", Georgia, serif`;
      ctx.fillText(`Step ${G.stage + 1}: ${title}`, w / 2, h * 0.18 + 28 * s);
      ctx.font = `600 ${Math.round(12 * s)}px "DM Sans", sans-serif`; ctx.fillStyle = "#1C2B36";
      wrapText(how, w / 2, h * 0.18 + 50 * s, bw - 24 * s, 15 * s);
      ctx.fillStyle = "#4A4A4A"; ctx.font = `italic ${Math.round(11 * s)}px "DM Sans", sans-serif`;
      wrapText(fact, w / 2, h * 0.18 + 80 * s, bw - 24 * s, 13 * s);
    }
    drawFx();
  }
  function wrapText(text, x, y, maxW, lh) {
    const words = text.split(" "); let line = "", yy = y;
    words.forEach(wd => { const t = line ? line + " " + wd : wd; if (G.ctx.measureText(t).width > maxW && line) { G.ctx.fillText(line, x, yy); line = wd; yy += lh; } else line = t; });
    if (line) G.ctx.fillText(line, x, yy);
  }

  function finishDome() {
    const all = G.finished.every(Boolean);
    if (all) { G.score += DOME.done; }
    const r = v => Math.round(v), good = l => l.filter(v => v >= 2.5 && v <= 4).length;
    results({ total: Math.max(0, r(G.score)), secs: Math.round(G.t), right: G.hoops.filter(h => h.placed).length, wrong: G.overs + G.sloughs,
      note: all ? null : "The dome is up, but a step ran out of time. Try again for the finishing bonus!" }, "🏗️", all ? "Dome finished!" : "Almost there!", [
      ["Airform", `${r(G.parts[0])} pts${G.overs ? ` (${G.overs} too much pressure)` : ""}`], ["Foam", `${good(G.foam)}/${DOME.segs} just right (${r(G.parts[1])} pts)`],
      ["Rebar hoops", `${G.hoops.filter(h => h.placed).length}/${DOME.hoops} (${r(G.parts[2])} pts)`], ["Shotcrete", `${good(G.crete)}/${DOME.segs} just right (${r(G.parts[3])} pts)`],
      ["Every step finished", all ? `+${DOME.done}` : "Not this time"]]);
  }

  /* ---------- Finish ---------- */
  function finish() {
    const secs = Math.round(G.t), timeBonus = Math.max(0, PAR_SECONDS - secs) * PTS.perSecond;
    results({ total: G.score + timeBonus, secs, right: G.right, wrong: G.wrong }, "🎉", "Everybody's home!", [
      ["Cousins home", G.right], ["Wrong houses", G.wrong], ["Pop quizzes", `${G.quizRight}/${G.quizzes}`], ["Time", `${mmss(secs)} (+${timeBonus} bonus)`]]);
  }

  function results(r, icon, title, rows) {
    const g = G, lvl = g.lvl, L = lvInfo(lvl), next = lvl > 10 ? null : LEVELS[lvl], who = player, bonus = lvl > 10;
    g.done = true;
    const before = goalMet(who.label, lvl), met = !bonus && (before || r.total >= L.goal);
    const entry = { player: who.label, n: who.n, level: lvl, score: r.total, secs: r.secs, right: r.right, wrong: r.wrong, quiz: `${g.quizRight}/${g.quizzes}`, v: VERSION, at: new Date().toISOString() };
    track(lvl === 1 ? "game-finish" : `game-finish-${lvl}`, `Finished ${lvName(lvl)}`);
    const saving = lb.submit(entry).then(d => { board = d.levels || d.top ? d : board; return boardHTML(boardFor(d, lvl), who.label); })
      .catch(() => `<p class="rg-muted">Couldn't reach the leaderboard. Your score is saved on this device.</p>`);
    const nextName = next && `Level ${lvl + 1}: ${next.name}`;
    const unlock = bonus ? r.extra || "" : !next ? (met ? `<div class="rg-unlock yes">🏆 You beat the whole Great South Roundup! You're a champion.<br>🔓 The bonus games are open for you.</div>`
        : `<div class="rg-unlock">🏆 Score ${L.goal.toLocaleString()} to be a Great South Roundup champion. You need <b>${(L.goal - r.total).toLocaleString()}</b> more.</div>`)
      : met
      ? `<div class="rg-unlock yes">🔓 ${before ? `${nextName} is unlocked for you.` : `You unlocked ${nextName}!`}${next.ready ? "" : " It opens soon."}</div>${next.ready ? `<button class="rg-go" id="gNext">Play ${nextName}</button>` : ""}`
      : `<div class="rg-unlock">🔒 Score ${L.goal.toLocaleString()} to unlock ${nextName}. You need <b>${(L.goal - r.total).toLocaleString()}</b> more.</div>`;
    setTimeout(() => {
      if (G !== g) return; // the game was closed in the meantime
      stopGame(); show("gDone");
      const el = dlg.querySelector("#gDone");
      el.innerHTML = `
        <button class="rg-x" data-close aria-label="Close the game">✕</button>
        <div class="rg-title"><span class="rg-sun">${icon}</span><h2>${title}</h2><p>${r.note || `Nice work, ${esc(who.name)}.`}</p></div>
        <div class="rg-final"><b>${r.total.toLocaleString()}</b><span>points</span></div>
        <ul class="rg-break">${rows.map(([k, v]) => `<li><span>${k}</span><b>${v}</b></li>`).join("")}</ul>
        ${unlock}
        <button class="rg-go" id="gAgain">Play again</button>
        <button class="rg-back" id="gMenu">All levels</button>
        <h3 class="rg-h3">🏆 ${lvName(lvl)} leaderboard</h3>
        <div id="gBoard2"><p class="rg-muted">Saving your score...</p></div>`;
      el.querySelector("#gAgain").onclick = startLevel;
      el.querySelector("#gMenu").onclick = intro;
      if (el.querySelector("#gNext")) el.querySelector("#gNext").onclick = () => { level = lvl + 1; startLevel(); };
      saving.then(html => { const b = el.querySelector("#gBoard2"); if (b) b.innerHTML = html; });
    }, 900);
  }

  /* ---------- Open ---------- */
  window.Roundup = {
    // Test hook for local previews only: lets a test script see the game state.
    get _g() { return /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? G : undefined; },
    open(data) {
      D = data;
      if (!people) buildFamilies();
      ensureDialog();
      if (!dlg.open) dlg.showModal();
      if (!player) { const saved = Number(store.get(PLAYER_KEY)); player = people.find(p => p.n === saved) || null; }
      intro();
      track("game-open", "Found the sun game");
    }
  };
})();
