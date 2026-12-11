// Service worker: lets the site work without internet (on the ship) once a phone has opened it online.
//
// - Page code and family data (index.html, game.js, data.enc.json, ...): internet first, so every push shows up
//   right away. If there's no answer within a few seconds, the copy saved on the phone is used instead.
// - Photos and icons: the saved copy shows at once and is refreshed in the background. Every file listed in
//   offline.json (node tools/offline-list.mjs) is saved in the background, so all pages have photos offline.
// - Fonts and the map library from their CDNs: same as photos.
// - Map tiles, flight tracking, the game leaderboard, and visit counts always need internet and are never saved.
//
// Bump VERSION only to force every phone to throw away its saved copy and start fresh (rarely needed).
const VERSION = "v1";
const CORE = `core-${VERSION}`;    // page code and data
const MEDIA = `media-${VERSION}`;  // photos, icons, fonts, map library
const CORE_FILES = ["./", "index.html", "game.js", "data.enc.json", "manifest.webmanifest", "offline.json"];
const CDN = /^https:\/\/(cdnjs\.cloudflare\.com|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;
const WAIT_MS = 4000;
// Loaded only when a map opens, so save it ahead of time for the ship. Keep in step with MAPLIBRE in index.html.
const EXTRA = ["https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.min.js", "https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/4.7.1/maplibre-gl.min.css"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CORE).then(c => c.addAll(CORE_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CORE && k !== MEDIA) await caches.delete(k);
    await self.clients.claim();
  })());
  saveAll();
});

// The page asks for a top-up on every load, so photos added since the last visit get saved too.
self.addEventListener("message", e => { if (e.data === "save-all") e.waitUntil(saveAll()); });

let saving = null;
function saveAll() {
  saving ??= (async () => {
    try {
      const res = await fetch("offline.json", { cache: "no-cache" });
      if (!res.ok) return;
      const { files } = await res.json();
      const media = await caches.open(MEDIA);
      const want = new Set([...files.map(f => new URL(f, self.registration.scope).href), ...EXTRA]);
      for (const req of await media.keys()) {   // drop photos that were removed from the site
        const u = new URL(req.url);
        if (u.origin === location.origin && !want.has(u.href)) await media.delete(req);
      }
      for (const url of want) {
        if (await media.match(url)) continue;
        try { const r = await fetch(url); if (r.ok) await media.put(url, r); } catch { return; } // offline: try next time
      }
    } catch {} finally { saving = null; }
  })();
  return saving;
}

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (/\/(img|brand)\//.test(url.pathname)) e.respondWith(savedFirst(req, MEDIA));
    else e.respondWith(internetFirst(req));
  } else if (CDN.test(req.url)) e.respondWith(savedFirst(req, MEDIA));
  // Everything else (map tiles, leaderboard, flight tracking, counts) goes straight to the internet.
});

// Internet first, with a time limit; fall back to the saved copy.
async function internetFirst(req) {
  const cache = await caches.open(CORE);
  const key = req.mode === "navigate" ? "index.html" : req.url.split("?")[0];
  // Ask the server every time (a quick "has it changed?" check) instead of reusing the browser's own 10-minute copy,
  // so a push shows up on the next load. A navigation request can't be copied with options, so fetch its address.
  const fresh = req.mode === "navigate" ? new Request(req.url, { cache: "no-cache" }) : new Request(req, { cache: "no-cache" });
  const net = fetch(fresh).then(async r => {
    if (r.ok) await cache.put(key, r.clone());
    return r;
  });
  const timer = new Promise(res => setTimeout(res, WAIT_MS));
  try {
    const r = await Promise.race([net, timer]);
    if (r && r.ok) return r;
  } catch {}
  const saved = await cache.match(key);
  if (saved) return saved;
  return net; // nothing saved yet: keep waiting for the internet
}

// Saved copy first (refreshed in the background); internet if it was never saved.
async function savedFirst(req, name) {
  const cache = await caches.open(name);
  const saved = await cache.match(req, { ignoreSearch: true });
  const net = fetch(req).then(async r => {
    if (r.ok || r.type === "opaque") await cache.put(req, r.clone());
    return r;
  });
  if (saved) { net.catch(() => {}); return saved; }
  return net;
}
