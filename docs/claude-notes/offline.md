# Offline (installable web app)

Built 2026-12-03 so the site works on the ship without internet. Pieces:

- `manifest.webmanifest`: name "RKS 50 Cruise", life ring icons (`brand/icon-192.png`, `icon-512.png`,
  `icon-maskable-512.png`), opens full screen from the home screen.
- `sw.js` (service worker), registered at the bottom of `<head>` in `index.html`.
  - Page code and data (`index.html`, `game.js`, `data.enc.json`, ...): internet first, falling back to the
    saved copy after 4 seconds with no answer. So every push shows up for anyone online, with no version to bump.
  - Photos and icons (`img/`, `brand/`) and the font and MapLibre CDNs: saved copy first, refreshed in the background.
  - Every file in `offline.json` is saved in the background on each visit, so all photos work offline, not
    just ones already seen. Files no longer listed are dropped.
  - Never saved: flight tracking, the game leaderboard, GoatCounter.
  - MapLibre (loaded only when a map opens) is saved ahead of time: `EXTRA` in sw.js, same version as `MAPLIBRE` in index.html.
- `offline.json` is written by `node tools/offline-list.mjs`. `crypt.mjs encrypt` and `crypt.mjs photos` run it
  automatically. **Run it by hand after adding or removing a plain photo in `img/ports/` or `img/ship/`.**
- Bump `VERSION` in `sw.js` only to make every phone discard its saved copy (rarely needed).

Tested 2026-12-03 in the preview with the server stopped: lock screen, every page, encrypted photos, ship
pop-ups, and the game all loaded from the saved copy.

## Maps (2026-12-04)
The Nassau and CocoCay maps use MapLibre with OpenFreeMap data saved in `img/maps/` (style, vector tiles for zoom 0 to 14,
fonts, icons; about 6 MB), written by `node tools/map-data.mjs`. OpenFreeMap (openfreemap.org) is free with no limits or
keys. OpenStreetMap's own tile servers refused a one-time download (returned "Access blocked" images), so don't use them
for this. Zoom: Nassau up to 17, CocoCay up to 18 (the zoom 14 data is enlarged); you can't pan or zoom out past each
area's box (`MAP_AREAS` in index.html, `AREAS` in map-data.mjs; keep them the same). To add a map for a new area,
add its box to both and rerun map-data.mjs.
Map files load through a `saved://` address (`savedFile` in index.html): MapLibre fetches them from the page, and if
that fails it reads the saved copy directly. Added 2026-12-04 after Andrew's iPhone showed no map offline. Tested later in
the iOS 26.5 simulator: the original way also worked offline, so the likely cause was that his phone hadn't saved the map
library and data yet (the new sw.js took over mid-visit and its save step didn't finish). The page now asks the new version
to save everything as soon as it takes over (`controllerchange` in index.html).

## For the family (timing)
Each phone has to open the site online once to save it. iPhones keep a separate copy for the home screen icon,
so: Safari > Share > Add to Home Screen, then open it **from the icon**, enter the password, and look around.
Text a reminder about a week before the cruise, and again for the night before boarding (hotel wifi) so phones
have the latest version.

## Open follow-ups
- Game leaderboard offline: scores save on the phone (`game.js` `lb.submit`), but the send to the family board
  fails and isn't retried later. Could queue and send when back online.
