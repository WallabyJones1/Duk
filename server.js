// Dial-Up Kids: static site + DUK Studio save API. One small process.
const path = require("path");
const express = require("express");

const PORT = process.env.PORT || 3000;
const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "32kb" }));
app.use(express.static(path.join(__dirname, "public"), { maxAge: "1h" }));
app.get("/health", (_, res) => res.json({ ok: true }));
require("./wardrobe")(app);
app.listen(PORT, () => console.log(`Dial-Up Kids on :${PORT}`));
