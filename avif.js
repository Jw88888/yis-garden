#!/usr/bin/env node
/* Make an .avif twin for every JPEG in public/images that lacks one.
 * build.js serves the twins via <picture> (browsers without AVIF get the
 * JPEG); check.js fails if any are missing. Run `npm run avif` after adding
 * photos. Quality 50 is ~36% smaller than the JPEGs with no visible loss.
 */
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const DIR = path.join(__dirname, "public", "images");

(async () => {
  let made = 0;
  for (const f of fs.readdirSync(DIR).filter((f) => /\.jpe?g$/i.test(f))) {
    const out = path.join(DIR, f.replace(/\.jpe?g$/i, ".avif"));
    if (fs.existsSync(out)) continue;
    const info = await sharp(path.join(DIR, f)).avif({ quality: 50, effort: 6 }).toFile(out);
    console.log(`made ${path.basename(out)} (${Math.round(info.size / 1024)} KB)`);
    made++;
  }
  console.log(made ? `${made} AVIF file(s) written.` : "All JPEGs already have AVIF twins.");
})();
