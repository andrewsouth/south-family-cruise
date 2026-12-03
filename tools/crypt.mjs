// Encrypts private/data.js into data.enc.json (safe to commit), or restores it.
//   CRUISE_PASSWORD=... node tools/crypt.mjs encrypt
//   CRUISE_PASSWORD=... node tools/crypt.mjs decrypt
//   node tools/crypt.mjs photos      (encrypts new photos only; needs private/photo-key.txt, no password)
// Uses PBKDF2-SHA256 + AES-256-GCM, matching the WebCrypto code in index.html.
//
// Private photos: put plain .jpg files in private/photos/. On encrypt, each one is encrypted
// with a random photo key (kept in private/photo-key.txt and inside data.enc.json) into
// img/enc/<name>.bin, so photos only show after the family password. Decrypt restores them.

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { webcrypto as crypto } from "node:crypto";
import vm from "node:vm";
import { writeOfflineList } from "./offline-list.mjs";

const ITER = 600000;
const SRC = new URL("../private/data.js", import.meta.url);
const OUT = new URL("../data.enc.json", import.meta.url);
const PHOTO_SRC = new URL("../private/photos/", import.meta.url);
const PHOTO_OUT = new URL("../img/enc/", import.meta.url);
const PHOTO_KEY = new URL("../private/photo-key.txt", import.meta.url);

const mode = process.argv[2];
// Passwords are case-insensitive: always normalized to trimmed lowercase.
const password = process.env.CRUISE_PASSWORD?.trim().toLowerCase();
if (mode !== "photos" && (!password || !["encrypt", "decrypt"].includes(mode))) {
  console.error("Usage: CRUISE_PASSWORD=... node tools/crypt.mjs encrypt|decrypt");
  process.exit(1);
}

const b64 = buf => Buffer.from(buf).toString("base64");
const unb64 = s => new Uint8Array(Buffer.from(s, "base64"));

async function key(salt) {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: ITER, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

const photoKey = raw => crypto.subtle.importKey("raw", unb64(raw), "AES-GCM", false, ["encrypt", "decrypt"]);

// Encrypt new or changed photos only, so unchanged ones don't show up as git changes.
async function encryptPhotos(pk) {
  let nPhotos = 0;
  if (existsSync(PHOTO_SRC)) {
    mkdirSync(PHOTO_OUT, { recursive: true });
    const k = await photoKey(pk);
    for (const f of readdirSync(PHOTO_SRC).filter(f => /\.(jpe?g|png|webp)$/i.test(f))) {
      const inF = new URL(f, PHOTO_SRC), outF = new URL(f + ".bin", PHOTO_OUT);
      if (existsSync(outF) && statSync(outF).mtimeMs >= statSync(inF).mtimeMs) continue;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, readFileSync(inF));
      writeFileSync(outF, Buffer.concat([Buffer.from(iv), Buffer.from(ct)]));
      nPhotos++;
    }
  }
  return nPhotos;
}

if (mode === "photos") {
  if (!existsSync(PHOTO_KEY)) { console.error("No private/photo-key.txt yet. Run encrypt (or decrypt) with the password first."); process.exit(1); }
  console.log(`Encrypted ${await encryptPhotos(readFileSync(PHOTO_KEY, "utf8").trim())} new photos into img/enc/`);
  writeOfflineList();
  process.exit(0);
}

if (mode === "encrypt") {
  const src = readFileSync(SRC, "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(src, sandbox);
  if (!existsSync(PHOTO_KEY) && existsSync(PHOTO_OUT) && readdirSync(PHOTO_OUT).some(f => f.endsWith(".bin"))) {
    console.error("private/photo-key.txt is missing but encrypted photos exist. Run decrypt first to restore it.");
    process.exit(1);
  }
  if (!existsSync(PHOTO_KEY)) writeFileSync(PHOTO_KEY, b64(crypto.getRandomValues(new Uint8Array(32))) + "\n");
  const pk = readFileSync(PHOTO_KEY, "utf8").trim();
  const nPhotos = await encryptPhotos(pk);
  const plain = JSON.stringify({ source: src, data: sandbox.window.CRUISE, photoKey: pk });
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await key(salt), new TextEncoder().encode(plain));
  writeFileSync(OUT, JSON.stringify({ v: 1, iter: ITER, salt: b64(salt), iv: b64(iv), ct: b64(ct) }) + "\n");
  console.log(`Encrypted ${plain.length} characters into data.enc.json` + (nPhotos ? `, plus ${nPhotos} photos into img/enc/` : ""));
  writeOfflineList();
} else {
  const e = JSON.parse(readFileSync(OUT, "utf8"));
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(e.iv) }, await key(unb64(e.salt)), unb64(e.ct));
  const obj = JSON.parse(new TextDecoder().decode(pt));
  writeFileSync(SRC, obj.source);
  let nPhotos = 0;
  if (obj.photoKey && existsSync(PHOTO_OUT)) {
    writeFileSync(PHOTO_KEY, obj.photoKey + "\n");
    mkdirSync(PHOTO_SRC, { recursive: true });
    const k = await photoKey(obj.photoKey);
    for (const f of readdirSync(PHOTO_OUT).filter(f => f.endsWith(".bin"))) {
      const buf = readFileSync(new URL(f, PHOTO_OUT));
      const pt2 = await crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12) }, k, buf.subarray(12));
      writeFileSync(new URL(f.slice(0, -4), PHOTO_SRC), Buffer.from(pt2));
      nPhotos++;
    }
  }
  console.log("Restored private/data.js" + (nPhotos ? ` and ${nPhotos} photos in private/photos/` : ""));
}
