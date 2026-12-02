# The Great South Roundup (sun Easter egg game)

Tap the sun in the header on any page to open it. Code: `game.js` (loaded by `index.html`, opened from `start()`).
It holds no family details: names come from the decrypted data, so it is safe in the public repo.

## Phase 1 (built 2026-12-01): Level 1, round up the cousins
- Pick who's playing from the shirt list (remembered on the device).
- 2 random cousins per family (16 a game) wander a lawn with one house per family.
  Families come from `familyNumbers`: the lowest 1 or 2 shirt numbers in a family are the parents, everyone
  else is a cousin. Shirts 1 and 2 (the grandparents) and families with no cousins listed get no house.
- Walk up to a cousin to scoop them up, walk them into their family's house.
  +100 first try, +50 second, +25 after; -25 per wrong house (once per house per cousin);
  after 2 misses the right house glows.
  A drop-off only counts when you walk *into* a house (moving toward it), so brushing past a corner on the
  way doesn't cost points. The bump area is the visible house, not the sky beside the roof. When you drag,
  the player speeds up (up to about 2x) to keep up with a finger that's far ahead.
- 5 pop quizzes a game (+50): family history about the grandparents (`gameTrivia` in `private/data.js`,
  `[question, right, wrong, wrong]`, each asked once a game), "which is my brother or sister", and, once
  `D.profiles` exists, favorites from the Get to Know Us form. Shirt-number questions were dropped
  (2026-12-01, Andrew: too hard to remember).
- Time bonus: 3 points per second under 3:00. A perfect game is about 2,400.

## Levels and unlocking
Order (Andrew, 2026-12-01): 1 Round up the cousins, 2 Get to Miami, 3 Nassau, 4 The ship, 5 CocoCay, 6 to be decided.
`LEVELS` in game.js holds them; `goal` is the score that unlocks the next one (Level 1: 1,800, Level 2: 800) and
`ready` marks the ones built. A player's best comes from this device and the family board, per level.

## Level 2: Get to Miami (built 2026-12-01)
75-second flight: drag to steer, suitcases +10, storms -50, no storms +200 (1 or 2: +100), 5 boarding questions +100
made from `D.travel` (home airport, same flight as the grandparents, driving, other airports, airline), so they follow
the travel data. A near-perfect autopilot run scored 980.

## Profiles format the game reads
`profiles: { <shirt #>: { nick, doing, food, treat, movie, book, music, sport, hobby, place, excited, funFact } }`
in `private/data.js`. Fill it from the form's response sheet when answers come in; the T-shirt pop-ups
("coming soon" on the Family members page) should use the same object.

## Leaderboard
- Google Sheet "South Family Cruise: Game Scores" (Andrew's Drive), tab `Scores`, one row per game.
- Apps Script code: `tools/leaderboard.gs` (pasted into the sheet's Extensions > Apps Script and deployed as a
  web app: Execute as Me, Anyone can access). GET returns the best score per player; POST saves a game.
- The web app URL goes in `private/data.js` as `game: { leaderboardUrl: "https://script.google.com/macros/s/.../exec" }`,
  then encrypt and push. Without it, scores stay on each device and the board says so.
- Hooked up 2026-12-01: Apps Script project "Game Leaderboard", deployment "Sun game leaderboard". Editing the
  script later: use Deploy > Manage deployments > edit > New version, which keeps the same URL (a *new*
  deployment gets a new URL that would have to go into data.js).

## Testing locally
`Roundup._g` exposes the game state on localhost only, so a script can move the player and finish a game.

- Level 2 and up need the script version with per-level boards (the `Level` column). game.js checks for `levels` in the
  script's reply and keeps those scores on the device until it's there, so they can't land on the Level 1 board.

## Ideas for the next levels
- 20-second mini-challenges: CocoCay, catch only this cousin's favorite treats; the ship, who's most excited about what.
- Photo mode for little kids once headshots are in ("Find this cousin!").
