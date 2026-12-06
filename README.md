# Yi's Garden

A static garden blog. Edit files in `public/`. `node build.js` runs
`check.js`, then writes the deployable site to `dist/`. The original iPhone
photos (HEIC/MOV) stay out of git.

`npm test` checks the site's invariants: links, image sizes, post metadata,
homepage cards and affiliate config. The build refuses to run if any check
fails, so a broken page can't deploy. The error message names the fix.

## Deploying (Cloudflare Pages)

Connect the GitHub repo under **Workers & Pages → Create → Pages**. Use
framework preset **None**, build command `node build.js` and output
directory `dist`. Every push redeploys.

## Adding a post

1. Convert the photo, plus its 800px version (every photo gets one, so
   phones don't download the 1600px file):
   `sips -s format jpeg -s formatOptions 82 --resampleHeightWidthMax 1600 IMG_XXXX.HEIC --out public/images/name.jpg`
   `sips -s format jpeg -s formatOptions 75 --resampleHeightWidthMax 800 public/images/name.jpg --out public/images/thumb-name.jpg`
2. Copy a file in `public/posts/` and edit it. Each `<img>` lists both sizes:
   `srcset="../images/thumb-name.jpg 800w, ../images/name.jpg 1600w" sizes="(max-width: 59rem) calc(100vw - 3rem), 56rem"`
   (for a portrait photo the widths are 600w and 1200w). Add its card at the
   top of `public/index.html`.
3. Run `npm install` once, then `npm run avif`. It writes an `.avif` copy of
   each new JPEG (~36% smaller). The build wraps every `<img>` in a
   `<picture>` that offers the AVIF, so write plain `<img>` tags.
4. Run `npm test` until it passes.

## Fonts

Fraunces and Newsreader are self-hosted from `public/fonts/` (Latin subset,
SIL OFL). No requests go to Google. To update one, download the new woff2
with the version in its filename and change the `@font-face` in `style.css`
and the preload links in each page.

## Affiliate products

Edit `GARDEN_SHED` in `public/js/affiliate.js`. Set `AMAZON_TAG` there once
the Associates account is approved. Amazon requires the per-box disclosure
and the `rel="nofollow sponsored"` that the script adds, so keep them.
