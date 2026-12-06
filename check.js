#!/usr/bin/env node
/* Site invariants for Yi's Garden. Runs before every build (build.js
 * requires it), so a deploy fails instead of shipping a broken page.
 * Zero dependencies. Run alone with `node check.js` / `npm test`.
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const PUB = path.join(__dirname, "public");
const SITE = "https://yisgarden.com";
const GENERATED = new Set(["feed.xml", "sitemap.xml"]); // written by build.js
const MAX_FULL = 1600, MAX_THUMB = 800;

const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);
const read = (rel) => fs.readFileSync(path.join(PUB, rel), "utf8");
const attr = (tag, name) => (tag.match(new RegExp(`\\s${name}="([^"]*)"`)) || [])[1];
const metaProp = (html, p) => (html.match(new RegExp(`<meta (?:property|name)="${p}" content="([^"]*)"`)) || [])[1];
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/* ---- image dimensions (JPEG SOF / PNG IHDR), no deps ---- */
function imageSize(abs) {
  const b = fs.readFileSync(abs);
  if (b.readUInt32BE(0) === 0x89504e47) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i < b.length; ) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
      return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(path.relative(PUB, p).split(path.sep).join("/"));
  }
  return out;
}
const files = walk(PUB);
const fileSet = new Set(files);
const htmlFiles = files.filter((f) => f.endsWith(".html"));

/* Resolve a site-local URL from an HTML file to a file under public/. */
function resolveLocal(fromRel, url) {
  if (/^(https?:|mailto:|data:|#)/.test(url)) return undefined; // not local
  let p = url.split(/[?#]/)[0];
  p = p.startsWith("/") ? p.slice(1) : path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), p));
  if (p === "" || p.endsWith("/")) p += "index.html";
  if (fileSet.has(p) || GENERATED.has(p)) return p;
  if (fileSet.has(p + ".html")) return p + ".html";
  return null;
}

/* ---- 1. every local reference resolves; <img> width/height match the file ---- */
const referenced = new Set();
for (const rel of htmlFiles) {
  const html = read(rel);
  for (const [, name, val] of html.matchAll(/\s(href|src)="([^"]+)"/g)) {
    const r = resolveLocal(rel, val);
    if (r === null) fail(rel, `broken ${name}="${val}"`); else if (r) referenced.add(r);
  }
  for (const [, set] of html.matchAll(/\ssrcset="([^"]+)"/g))
    for (const part of set.split(",")) {
      const val = part.trim().split(/\s+/)[0];
      const r = resolveLocal(rel, val);
      if (r === null) fail(rel, `broken srcset entry "${val}"`); else if (r) referenced.add(r);
    }
  for (const [tag] of html.matchAll(/<img\b[^>]*>/g)) {
    const src = attr(tag, "src"), r = src && resolveLocal(rel, src);
    if (!attr(tag, "alt") && attr(tag, "alt") !== "") fail(rel, `<img src="${src}"> has no alt`);
    if (!r) continue;
    const size = imageSize(path.join(PUB, r));
    const w = +attr(tag, "width"), h = +attr(tag, "height");
    if (!w || !h) fail(rel, `<img src="${src}"> needs width/height (layout shift)`);
    else if (size && (size.w !== w || size.h !== h))
      fail(rel, `<img src="${src}"> says ${w}x${h} but file is ${size.w}x${size.h}`);
  }
}

/* ---- 2. images: size caps, thumbs pair with a full image, nothing orphaned ---- */
for (const rel of files.filter((f) => /^images\/.*\.(jpe?g|png)$/i.test(f))) {
  const size = imageSize(path.join(PUB, rel));
  if (!size) { fail(rel, "unreadable image"); continue; }
  const thumb = path.posix.basename(rel).startsWith("thumb-");
  const cap = thumb ? MAX_THUMB : MAX_FULL;
  if (Math.max(size.w, size.h) > cap) fail(rel, `${size.w}x${size.h} exceeds ${cap}px max side`);
  if (thumb && !fileSet.has(rel.replace("thumb-", ""))) fail(rel, "thumb has no full-size original");
}

/* ---- 3. posts: metadata the build, RSS and SEO rely on, all in agreement ---- */
const posts = htmlFiles.filter((f) => f.startsWith("posts/")).map((rel) => {
  const html = read(rel), slug = path.posix.basename(rel, ".html"), url = `${SITE}/posts/${slug}`;
  const m = (p) => metaProp(html, p);
  const p = { rel, slug, title: m("og:title"), published: m("article:published_time"), shed: (html.match(/data-shed="([^"]*)"/) || [])[1] };
  for (const k of ["og:title", "description", "og:description", "og:image", "og:image:alt", "article:published_time"])
    if (!m(k)) fail(rel, `missing <meta ${k}>`);
  if (p.published && !/^\d{4}-\d{2}-\d{2}$/.test(p.published)) fail(rel, `article:published_time "${p.published}" is not YYYY-MM-DD`);
  if (m("og:url") !== url) fail(rel, `og:url should be ${url}`);
  if (attr((html.match(/<link rel="canonical"[^>]*>/) || [""])[0], "href") !== url) fail(rel, `canonical should be ${url}`);
  if (m("description") !== m("og:description")) fail(rel, "description and og:description differ");
  const img = m("og:image");
  if (img) {
    const r = img.startsWith(SITE + "/") && resolveLocal(rel, img.slice(SITE.length));
    if (!r) fail(rel, `og:image ${img} is not a file under public/`);
    else {
      referenced.add(r);
      const size = imageSize(path.join(PUB, r));
      if (size && (+m("og:image:width") !== size.w || +m("og:image:height") !== size.h))
        fail(rel, `og:image:width/height should be ${size.w}x${size.h}`);
    }
  }
  const h1 = (html.match(/<h1>([^<]*)<\/h1>/) || [])[1];
  if (h1 && decode(h1) !== decode(p.title || "")) fail(rel, `<h1> "${h1}" differs from og:title`);
  const time = (html.match(/class="post-date"[^>]*><time datetime="([^"]+)"/) || [])[1];
  if (time !== p.published) fail(rel, `post-date <time> ${time} differs from published_time ${p.published}`);
  const ld = (html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || [])[1];
  try {
    const j = JSON.parse(ld);
    if (j.datePublished !== p.published) fail(rel, "ld+json datePublished differs from published_time");
    if (decode(j.headline) !== decode(p.title || "")) fail(rel, "ld+json headline differs from og:title");
    if (j.mainEntityOfPage !== url) fail(rel, `ld+json mainEntityOfPage should be ${url}`);
    if (j.image !== img) fail(rel, "ld+json image differs from og:image");
    if (j.dateModified && j.dateModified < p.published) fail(rel, "ld+json dateModified is before datePublished");
  } catch (e) { fail(rel, `ld+json missing or invalid (${e.message})`); }
  if (!/<\/article>/.test(html)) fail(rel, "no </article> (build inserts prev/next links before it)");
  if (p.shed !== undefined && p.shed !== slug) fail(rel, `data-shed="${p.shed}" should be "${slug}"`);
  return p;
});
const bySlug = new Map(posts.map((p) => [p.slug, p]));

/* ---- 4. affiliate config: every shed key is a post, every item well-formed ---- */
const shedSrc = read("js/affiliate.js");
const sandbox = { document: { addEventListener() {} }, URL };
vm.runInNewContext(`${shedSrc}\n;this.__ = { GARDEN_SHED, AMAZON_TAG };`, sandbox);
const { GARDEN_SHED, AMAZON_TAG } = sandbox.__;
if (AMAZON_TAG && !/^[a-z0-9-]+-2\d$/.test(AMAZON_TAG)) fail("js/affiliate.js", `AMAZON_TAG "${AMAZON_TAG}" doesn't look like an Associates tag (e.g. yisgarden-20)`);
for (const [key, items] of Object.entries(GARDEN_SHED)) {
  const where = `js/affiliate.js GARDEN_SHED["${key}"]`;
  if (!bySlug.has(key)) fail(where, "no post with this slug");
  else if (bySlug.get(key).shed !== key) fail(where, `posts/${key}.html has no <aside class="garden-shed" data-shed="${key}">`);
  if (!Array.isArray(items) || !items.length) { fail(where, "must be a non-empty list"); continue; }
  items.forEach((it, i) => {
    if (typeof it.text !== "string" || !it.text.trim()) fail(where, `item ${i}: text must be a non-empty string`);
    if (typeof it.note !== "string") fail(where, `item ${i}: note must be a string ("" for none)`);
    try { if (new URL(it.url).protocol !== "https:") throw 0; } catch (_) { fail(where, `item ${i}: url must be an https URL`); }
    const extra = Object.keys(it).filter((k) => !["text", "url", "note"].includes(k));
    if (extra.length) fail(where, `item ${i}: unknown field(s) ${extra.join(", ")}`);
  });
}
for (const p of posts) if (p.shed && !GARDEN_SHED[p.shed]) fail(p.rel, `data-shed="${p.shed}" has no GARDEN_SHED entry`);

/* ---- 5. homepage: exactly one card per post, newest first, dates/titles agree ---- */
const index = read("index.html");
const cards = [...index.matchAll(/<article class="card[^"]*">([\s\S]*?)<\/article>/g)].map(([, body]) => ({
  slug: (body.match(/<h2><a href="\/posts\/([^"]+)">/) || [])[1],
  title: (body.match(/<h2><a [^>]*>([^<]*)<\/a><\/h2>/) || [])[1],
  date: (body.match(/<time datetime="([^"]+)"/) || [])[1],
}));
const expected = [...posts].sort((a, b) => (b.published || "").localeCompare(a.published || "")).map((p) => p.slug);
const got = cards.map((c) => c.slug);
if (got.join() !== expected.join()) fail("index.html", `cards should be [${expected.join(", ")}] (newest first), found [${got.join(", ")}]`);
for (const c of cards) {
  const p = bySlug.get(c.slug);
  if (!p) continue;
  if (c.date !== p.published) fail("index.html", `card for ${c.slug} dated ${c.date}, post says ${p.published}`);
  if (decode(c.title || "") !== decode(p.title || "")) fail("index.html", `card title for ${c.slug} differs from its og:title`);
}
if (!/class="card card--featured"[\s\S]*?href="\/posts\/([^"]+)"/.test(index) || RegExp.$1 !== expected[0])
  fail("index.html", `the featured card should be the newest post (${expected[0]})`);

/* ---- 6. no orphaned images shipped; every JPEG has its AVIF twin ---- */
for (const rel of files.filter((f) => f.startsWith("images/"))) {
  const jpg = rel.replace(/\.avif$/, ".jpg");
  if (rel.endsWith(".avif") && !fileSet.has(jpg)) fail(rel, "AVIF has no matching .jpg (delete it)");
  else if (!referenced.has(jpg)) fail(rel, "not referenced by any page (delete it or use it)");
  if (/\.jpe?g$/i.test(rel) && !fileSet.has(rel.replace(/\.jpe?g$/i, ".avif"))) fail(rel, "no .avif twin (run `npm run avif`)");
}

if (errors.length) {
  console.error(`check.js: ${errors.length} problem(s):\n  ` + errors.join("\n  "));
  if (require.main === module) process.exit(1);
  throw new Error("site checks failed");
}
console.log(`check.js: OK (${htmlFiles.length} pages, ${posts.length} posts, ${Object.keys(GARDEN_SHED).length} shed boxes)`);
