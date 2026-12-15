// Community codes for free Gachi Drops (the opener pays only the free-pack fee).
// Run where the server's data folder lives (locally, or in the Railway service shell):
//   node tools/codes.js add <CODE> <packs> [--per-wallet N] [--days N] [--wallets wallets.txt]
//   node tools/codes.js list
//   node tools/codes.js remove <CODE>
// --wallets limits the code to the addresses in a text file (one per line), e.g. a community's holder snapshot.
const fs = require("fs");
const path = require("path");
const DATA = process.env.DATA_DIR || path.join(__dirname, "..", "data");
const file = path.join(DATA, "codes.json");
const read = () => { try { return JSON.parse(fs.readFileSync(file)); } catch { return {}; } };
const write = all => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(file, JSON.stringify(all, null, 1)); };
const [cmd, ...args] = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : d; };

if (cmd === "add") {
  const code = String(args[0] || "").trim().toUpperCase(), uses = Number(args[1]);
  if (!/^[A-Z0-9-]{3,32}$/.test(code) || !(uses > 0)) { console.log("usage: node tools/codes.js add <CODE> <packs> [--per-wallet N] [--days N] [--wallets file]"); process.exit(1); }
  const all = read(), days = Number(opt("--days", 0)), wf = opt("--wallets", "");
  const wallets = wf ? fs.readFileSync(wf, "utf8").split(/\s+/).filter(Boolean) : undefined;
  all[code] = { uses, perWallet: Number(opt("--per-wallet", 1)), expires: days ? Date.now() + days * 864e5 : null, wallets, used: (all[code] || {}).used || {} };
  write(all);
  console.log(`${code}: ${uses} free packs, ${all[code].perWallet} per wallet${days ? `, ${days} days` : ""}${wallets ? `, ${wallets.length} wallets` : ""}`);
} else if (cmd === "remove") {
  const all = read(); delete all[String(args[0] || "").toUpperCase()]; write(all); console.log("removed");
} else {
  const all = read();
  for (const [k, c] of Object.entries(all)) {
    const used = Object.values(c.used || {}).reduce((a, b) => a + b, 0);
    console.log(`${k}  ${used}/${c.uses} opened  ${c.perWallet}/wallet${c.expires ? `  until ${new Date(c.expires).toISOString().slice(0, 10)}` : ""}${c.wallets ? `  ${c.wallets.length} wallets` : ""}`);
  }
  if (!Object.keys(all).length) console.log("no codes yet");
}
