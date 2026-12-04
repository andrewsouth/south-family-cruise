// Saves the map data for the Nassau and CocoCay maps inside the site, so they work offline on the ship.
//   node tools/map-data.mjs
// Source: OpenFreeMap (openfreemap.org: free, open data, no limits, no keys), "liberty" style.
// Writes img/maps/: style.json, vector tiles (tiles/{z}/{x}/{y}.pbf, zoom 0 to 14; the map zooms in further
// by enlarging the zoom 14 data), fonts, and icons. offline-list.mjs then includes them, so phones save them.
// MAP_AREAS in index.html must use the same boxes.
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { writeOfflineList } from "./offline-list.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = ROOT + "img/maps/";
const OFM = "https://tiles.openfreemap.org";
// [south, west], [north, east]
const AREAS = {
  nassau: [[25.040, -77.400], [25.115, -77.250]],
  cococay: [[25.795, -77.965], [25.840, -77.910]]
};
const FONT_RANGES = ["0-255", "256-511", "8192-8447"];

const lon2x = (lon, z) => Math.floor((lon + 180) / 360 * 2 ** z);
const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z); };

async function get(url) {
  const r = await fetch(url);
  if (!r.ok && r.status !== 204) throw new Error(`${r.status} ${url}`);
  return Buffer.from(await r.arrayBuffer());
}
function save(path, buf) {
  mkdirSync(OUT + path.slice(0, path.lastIndexOf("/")), { recursive: true });
  writeFileSync(OUT + path, buf);
}

rmSync(OUT, { recursive: true, force: true });
const style = JSON.parse(await get(`${OFM}/styles/liberty`));
const tilejson = JSON.parse(await get(style.sources.openmaptiles.url));

// Tiles
const tiles = new Set();
for (const [[s, w], [n, e]] of Object.values(AREAS))
  for (let z = 0; z <= 14; z++)
    for (let x = lon2x(w, z); x <= lon2x(e, z); x++)
      for (let y = lat2y(n, z); y <= lat2y(s, z); y++) tiles.add(`${z}/${x}/${y}`);
for (const t of tiles) { save(`tiles/${t}.pbf`, await get(tilejson.tiles[0].replace("{z}/{x}/{y}", t))); await new Promise(r => setTimeout(r, 100)); }

// Fonts
const stacks = new Set(style.layers.flatMap(l => l.layout?.["text-font"] ? [l.layout["text-font"].join(",")] : []));
for (const st of stacks) for (const rg of FONT_RANGES)
  save(`fonts/${st}/${rg}.pbf`, await get(style.glyphs.replace("{fontstack}", encodeURIComponent(st)).replace("{range}", rg)));

// Icons (sprites)
for (const suf of [".json", ".png", "@2x.json", "@2x.png"]) save(`sprites/ofm${suf}`, await get(style.sprite + suf));

// Local style: drop the low-zoom shaded-relief layer, point everything at img/maps/ ("{base}" is filled in by the page).
style.layers = style.layers.filter(l => l.source !== "ne2_shaded");
delete style.sources.ne2_shaded;
style.sources.openmaptiles = { type: "vector", tiles: ["{base}tiles/{z}/{x}/{y}.pbf"], minzoom: 0, maxzoom: 14,
  attribution: '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> <a href="https://www.openmaptiles.org/" target="_blank">&copy; OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>' };
style.glyphs = "{base}fonts/{fontstack}/{range}.pbf";
style.sprite = "{base}sprites/ofm";
save("style.json", JSON.stringify(style));

console.log(`Saved ${tiles.size} tiles, ${stacks.size} fonts, and icons into img/maps/`);
writeOfflineList();
