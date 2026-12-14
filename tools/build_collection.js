// Render the minted collection with the same renderer the GACHI closet uses, and write Metaplex metadata.
// usage: node tools/build_collection.js <plan.json> <outDir> [limit]
const fs = require("fs");
const path = require("path");
const W = require("../wardrobe.js");

const [planFile, out, lim] = process.argv.slice(2);
const NAME = "Gachi", SYMBOL = "GACHI";
const DESC = "Gachi: 500 3D anime characters. Open GACHI packs to collect new pieces and restyle yours for free.";
const plan = JSON.parse(fs.readFileSync(planFile));
const tiers = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(__dirname, "../public/w/scene.json"))).backgrounds.map(b => [b.name, b.rarity]));
fs.mkdirSync(out, { recursive: true });

(async () => {
  const n = Math.min(plan.length, Number(lim || plan.length));
  const tmp = fs.mkdtempSync("/tmp/duk-col-");
  for (let i = 0; i < n; i++) {
    const { idx, cfg, item } = plan[i];
    await W.renderAll(cfg, tmp);
    fs.renameSync(path.join(tmp, "image.png"), path.join(out, `${idx}.png`));
    const attrs = [["Character", item.char], ["Look", item.look], ["Outfit", item.outfit], ["Expression", item.expr], ["Headgear", item.head]];
    if (item.col) attrs.push(["Balaclava Colour", item.col]);
    attrs.push(["Background", item.bg], ["Background Tier", tiers[item.bg]], ["FX", item.fx]);
    const meta = { name: `${NAME} #${idx + 1}`, symbol: SYMBOL, description: DESC, seller_fee_basis_points: 500, image: `${idx}.png`,
      attributes: attrs.map(([trait_type, value]) => ({ trait_type, value })),
      properties: { files: [{ uri: `${idx}.png`, type: "image/png" }], category: "image", gachi: { original: cfg, current: cfg } } };
    fs.writeFileSync(path.join(out, `${idx}.json`), JSON.stringify(meta, null, 2));
    if (i % 25 === 0) console.log("built", i);
  }
  fs.copyFileSync(path.join(out, "0.png"), path.join(out, "collection.png"));
  fs.writeFileSync(path.join(out, "collection.json"), JSON.stringify({ name: "GACHI", symbol: SYMBOL, description: DESC, image: "collection.png",
    properties: { files: [{ uri: "collection.png", type: "image/png" }], category: "image" } }, null, 2));
  console.log("done", n);
})().catch(e => { console.error(e); process.exit(1); });
