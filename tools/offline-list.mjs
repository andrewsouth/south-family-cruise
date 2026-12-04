// Writes offline.json: every photo and icon the site can show, so the service worker (sw.js) can save them all
// on each phone for use without internet (on the ship). Run after adding or removing files in img/ or brand/:
//   node tools/offline-list.mjs
// crypt.mjs runs it automatically after encrypting.
import { readdirSync, statSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const KEEP = /\.(jpe?g|png|webp|svg|bin|pbf|json)$/i;
const SKIP = /^brand\/(RKS50-logo-ideas|contact-sheet|preview)/;

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (KEEP.test(f)) out.push(relative(ROOT, p).split("\\").join("/"));
  }
  return out;
}

export function writeOfflineList() {
  const files = [...walk(join(ROOT, "img")), ...walk(join(ROOT, "brand"))].filter(f => !SKIP.test(f)).sort();
  writeFileSync(join(ROOT, "offline.json"), JSON.stringify({ files }, null, 1) + "\n");
  return files.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(`offline.json lists ${writeOfflineList()} files`);
