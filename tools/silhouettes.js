// Blacked-out silhouettes of every Gachi for the unrevealed gallery: node tools/silhouettes.js <plan.json> <outDir>
const fs = require("fs"), path = require("path"), sharp = require("sharp");
const W = require("../wardrobe.js");
const [planFile, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const S = 384;
const bg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><defs><radialGradient id="g" cx="50%" cy="42%" r="70%">
  <stop offset="0" stop-color="#3a1a5e"/><stop offset="1" stop-color="#12071f"/></radialGradient></defs><rect width="100%" height="100%" fill="url(#g)"/></svg>`);
(async () => {
  const plan = JSON.parse(fs.readFileSync(planFile));
  const base = await sharp(bg).png().toBuffer();
  for (const t of plan) {
    const ch = await sharp(await W._test.charPng(t.cfg)).resize(S, S).ensureAlpha().toBuffer();
    const a = await sharp(ch).extractChannel(3).toBuffer();
    const solid = (hex, alpha) => sharp({ create: { width: S, height: S, channels: 3, background: hex } }).joinChannel(alpha).png().toBuffer();
    const rim = await sharp(a).blur(5).linear(.9, 0).toBuffer();
    const img = await sharp(base).composite([{ input: await solid("#ffc400", rim) }, { input: await solid("#0b0514", a) }]).webp({ quality: 80 }).toBuffer();
    fs.writeFileSync(path.join(out, `${t.idx}.webp`), img);
    if (t.idx % 100 === 0) console.log("silhouette", t.idx);
  }
  console.log("done", plan.length);
})();
