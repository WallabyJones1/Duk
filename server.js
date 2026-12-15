// GACHI: static site + packs/closet/equip API. One small process.
const path = require("path");
const express = require("express");

const PORT = process.env.PORT || 3000;
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
// pages, scripts and data revalidate on every load (so a deploy never mixes old and new code); art caches for an hour
app.use(express.static(path.join(__dirname, "public"), { maxAge: "1h", setHeaders: (res, f) => {
  if (/\.(html|js|json)$/.test(f)) res.setHeader("Cache-Control", "no-cache");
} }));
app.get("/health", (_, res) => res.json({ ok: true }));
require("./wardrobe")(app);
app.listen(PORT, () => console.log(`GACHI on :${PORT}`));
