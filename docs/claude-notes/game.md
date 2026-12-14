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
`LEVELS` in game.js holds them; `goal` is the score that unlocks the next one (Level 1: 1,800, Level 2: 800, Level 3: 1,000, Level 4: 1,200, Level 5: 900, Level 6: 1,500 to be a "Roundup champion") and
`ready` marks the ones built. A player's best comes from this device and the family board, per level.

## Level 2: Get to Miami (built 2026-12-01)
75-second flight: drag to steer, suitcases +10, storms -50, no storms +200 (1 or 2: +100), 5 stops +100
where a cousin climbs aboard and asks a family question (grandparents' history from `gameTrivia`, brother or sister,
who are my parents, profile favorites). Andrew (2026-12-02): family questions, not flight schedules, so the old
`D.travel` questions were dropped. A near-perfect autopilot run scored 980.

## Level 3: Nassau (built 2026-12-02)
Slowed down 2026-12-03 (Andrew: too fast, they want to explore and collect): the day is now 3 real minutes, sight
visits 30 minutes, traffic bumps 20 minutes, and shells (+10), coconuts (+15), and pirate coins (+25) keep turning up
(a new one every 3 seconds, up to 24 on the map). The older numbers below are from the first version.
A walking map of downtown: the ship docks at 8:00 am and leaves at 5:00 pm (70 real seconds, plus 50 minutes for each
sight visited and 30 for each traffic bump). Eight sights from the Ports page (`SIGHTS` in game.js: Fort Charlotte,
Queen's Staircase, Government House, Fish Fry, Cathedral, Parliament Square, Straw Market, Junkanoo Beach), each +100
with a question for +50. Each sight has one to three questions (one asked a game). Three locals (tour guide, Junkanoo
drummer, pirate, fisherman) wander town and ask a Bahamas history or fun-fact question from `BAHAMAS` (+50).
Andrew (2026-12-02): Bahamas, history, and walkable sights only; no questions about family plans. Shells +10, scooters and jitneys on three streets -25. Back aboard +200; missing the ship -300. A warning shows
at 4:00. An autopilot that saw all 8 and met one family scored 1,465 and was back at 2:55 with the old 40-minute
visits; at 50 minutes, seeing everything ends around 4:00 for a fast player. Goal for Level 4: 1,000.

## Level 4: The ship (built 2026-12-05)
Sea-day hide-and-seek on Wonder of the Seas: 8 cousins (one per family, random) hide at 8 of 16 spots from the Onboard
page (`SPOTS` in game.js; the layout is for fun, not a real deck plan). Walking up to a spot checks it (15 minutes);
an empty one shows a fact about it, a cousin gives +100 and asks a family question (+50, `makeQuestion` with "Who are
my parents?" added). A random hiding cousin giggles every 5 seconds as a hint. Snacks (ice cream, cookies, pizza,
cupcakes) keep turning up like the Nassau treasures. The day is 3 real minutes; find everyone +200, at the family dinner
table by 5:00 +200, late -200. An autopilot that knew where everyone was found all 8 by 10:41 am and scored 1,360.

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

- Per-level boards (the `Level` column) went live 2026-12-01 as deployment version 2. game.js only sends Level 2 and up
  when the script's reply has `levels`, so those scores can't land on the Level 1 board.

## Ideas for the next levels
- 20-second mini-challenges: CocoCay, catch only this cousin's favorite treats; the ship, who's most excited about what.
- Photo mode for little kids once headshots are in ("Find this cousin!").

## Screen sizes (2026-12-10)
Andrew's iPad beta test cut off houses in Level 1. Chrome at iPad sizes looked fine, so the likely cause was Safari sizing
the canvas as a flex item taller than the frame. Fix: the canvas sits in `.rg-stage` (position absolute, fills the box),
a ResizeObserver re-lays out the level whenever that box changes (rotation, Safari toolbars), and the frame can grow to
1040px tall so a portrait iPad uses its screen. All four levels were checked in Chrome at 768x1024, 1024x768, 820x1180,
1180x820, 1024x1366, 1366x1024, 375x812, and 844x390, plus rotating mid-game. Not yet checked in real Safari: the
iPad simulator needs Xcode's first-launch setup on the BYU Mac.

## Wrong answers (2026-12-10)
Andrew asked that players learn the right answer. A wrong pick now marks it ✗, marks the right one ✓, says
"Not quite! The answer is ...", and waits for a Got it button (the game stays paused). A right pick shows
"Correct! +points" and closes on its own after about a second.

## Level 5: CocoCay snorkel (built 2026-12-10)
Start on South Beach and swim out (swimming is a bit slower than walking). An air meter (12 seconds) runs down in the
water and refills on the beach; running out costs 30 and puts you back on the beach. Eight kinds of sea life
(`CREATURES`, each with a fact card): a new kind +50, a repeat +5, the full field guide +200. One of each kind is always
in the water; the rare ones (sea turtle, octopus, nurse shark) live far out, about one breath away. Jellyfish -25.
Three treasure chests ask CocoCay and ocean questions (`REEF_QS`, +100 and +50), and two cousins on floats ask family
questions (+50). 2:30 of snorkel time. An autopilot that answered blindly (1 of 5 right) scored 990.

## Question categories (2026-12-10)
Andrew: don't ask a bunch of the same kind (like missions) in one game. `gameTrivia` in private/data.js is now
grouped by category (How they met, Growing up, Missions, Family life), and `makeQuestion` treats brother or sister,
parents, and favorites as categories too. A game goes through every category before repeating one. The kids'
missions are in the Missions category.

## Level 6: Family photo (built 2026-12-11)
Andrew picked this over a sea day or sailing home. The last night on the pool deck: line everyone up for the family photo
in T-shirt order (the order they joined the family) before sunset. Grandpa and Grandma (#1 and #2) are already in place;
12 others (a random mix of parents and cousins, never the player) wander the deck with their number on their shirt.
Bring the lowest number still out up to the photo rows: +100 (+50 after a mix-up). The wrong person: -25, they hop back
and the right one glows. Bumping into someone else while leading a person swaps them, so a mistaken pick can be fixed
for free. The pool slows you down. Four cousins ask family questions (+50). Everyone in: +200 plus 3 per second of
2:30 left. If the sun sets first, the photo is taken with whoever made it. As the last level, scoring 1,500 shows a
"champion" message instead of unlocking a next level (`results` and `howHTML` handle `LEVELS[lvl]` being undefined).
A straight-line autopilot with 0 of 4 questions right finished in 43 s for 1,646; real players will be slower.

Testing note: the preview pane was hidden, so animation frames barely ran. The test replaced
`window.requestAnimationFrame` with a queue and stepped frames by hand (keep a queue: the resize debounce also uses it).

## Bonus games (2026-12-14)
Andrew wants some bonus games. They sit under the levels in a "Bonus games" row and open once a player beats Level 6 (1,500, "Roundup champion"; Andrew, 2026-12-14). Each
has its own leaderboard. Bonus games are numbered from 11 (`BONUS`, `lvInfo`, `lvName`) so they never clash with a level
number on the sheet.

### Bonus 1: Walk to school
A side-scroller like Chrome's offline dinosaur game. Grandpa walked to school in Island Park with his sisters, watching
for animals and singing a song about them. You stand still and the trail rolls by; you walk with the kids listed in
`walkToSchool.kids` (they jump where you jumped). Tap anywhere (or space) to jump logs, rocks, stumps, fences, and
puddles; 3 bumps and you're tardy. Tap an animal to spot it (+10, +25 for a new kind); the 7 song animals each sing
their line of the song, and spotting all 7 is +200. Huckleberries +5. Reaching the schoolhouse at 100 s: +200 plus 50
per heart left. The trail speeds up. The story, song, and walkers are in the encrypted data (`walkToSchool`), so the
public code has no family details; without that data the game still works with no story or song.
Test run (taps 60% of animals, jumps every obstacle): 1,320, 7 of 7 song animals, 11 of 13 kinds.
The school is a log cabin with a chimney and a SCHOOL sign: the kids were children of lumberjacks and lumber-industry
families (Andrew, 2026-12-14). The walkers are the South kids (names in the data); every other walker is a step nearer
the camera so their name tags don't overlap, and `kidX` moves the player right to leave room for them.
Taps (2026-12-14, Andrew): every tap jumps, and a tap near an animal also spots it, so spotting never costs a jump.
The tap area is at least 48 points around each animal (44 x size x scale for big ones).

### Bonus 2: Build a dome (2026-12-14)
Andrew picked this over fishing, huckleberry picking, or a memory match. A cross-section of a monolithic dome, built in
four timed steps, each with a banner (what to do, plus a one-line fact):
1. Inflate the Airform (25 s): hold to run the blower; air leaks and wind gusts push it down. Keep it in the green band
   for 8 s total (+12 a second). Over the red line: -20 each time.
2. Spray the foam (30 s): point and hold; 12 pieces around the dome. 2.5 to 4 inches: +20 a piece; over 4: -10.
3. Hang the rebar (25 s): a marker sweeps over the dome, faster with each hoop; tap when it lines up with the glowing
   spot. Within 4 degrees +30, within 10 +15, else -10 and try again. 6 hoops.
4. Spray the shotcrete (35 s): like the foam, but bottom-up: spraying above a piece with under 1.5 inches sloughs off
   (-5). 2.5 to 4 inches: +25 a piece.
Finishing a step early: +3 a second; all four finished: +200. A perfect autopilot scored 1,259 in 47 s.
No family details, so nothing is in the encrypted data. Andrew knows domes far better than this: ask him to check the
steps and facts (`DOME_STAGES`).

## Secret way into the bonus games (2026-12-14)
Tap the "Bonus games" heading on the level screen 5 times quickly (within 1.5 s of each other) to open both bonus
games on that device for any player picked. Tap 5 more times to lock them again. Stored in localStorage
`south-cruise-bonus`. Scores still go to the family leaderboard.
