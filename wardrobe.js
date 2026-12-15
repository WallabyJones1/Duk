// GACHI API: packs (quote -> pay SOL + memo -> verify -> roll), wallet-bound closets, free signed equip -> 1024 art + MP4 loop -> Core asset update.
// Instant market: any piece can be bought from the house (value + fee) or sold back instantly (value - fee), paid from a capped hot wallet.
// Env: SOLANA_RPC, TREASURY, COLLECTION, UPDATE_SECRET (update authority or Update Delegate key), PUBLIC_URL, DATA_DIR,
//      PAYOUT_SECRET (hot wallet that pays sells; keep it topped up with a small float only), SELL_WALLET_DAILY_SOL, SELL_DAILY_SOL, PAYOUT_RESERVE_SOL
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const express = require("express");
const sharp = require("sharp");
const W3 = require("@solana/web3.js");

const ENV = process.env;
const RPC = ENV.SOLANA_RPC || "https://api.devnet.solana.com";
const DATA = ENV.DATA_DIR || path.join(__dirname, "data");
const PUB = (ENV.PUBLIC_URL || "").replace(/\/$/, "");
const WDIR = path.join(__dirname, "public", "w");
const FFMPEG = (() => { try { return require("ffmpeg-static") || "ffmpeg"; } catch { return "ffmpeg"; } })();
fs.mkdirSync(path.join(DATA, "u"), { recursive: true });

const TINTS = { "Original": null, "Hot Pink": "#ff2f92", "Ice Cyan": "#2fd8ff", "Stealth Black": "#34343f", "Toxic Lime": "#9dff2f",
                "Ultra Violet": "#8a3cff", "Racing Red": "#ff3030", "Safety Orange": "#ff8a1a" };
const MOTIONS = { still: "Still", blink: "Blink", Wink: "Wink", Grin: "Smile", Happy: "Laugh", Smug: "Smug", "Side-Eye": "Side-eye",
                  Shocked: "Shocked", Angry: "Angry", Sad: "Sad", Sleepy: "Sleepy" };
const EXPR_LABEL = { Neutral: "Neutral", Happy: "Laugh", Grin: "Smile", Wink: "Wink", Angry: "Angry", Sad: "Sad", Shocked: "Shocked",
                     Sleepy: "Sleepy", "Side-Eye": "Side-eye", Smug: "Smug" };
const PATCH = { x: 290, y: 170 };   // full-size face patch origin (matches pack_wardrobe.py)
const S = 1024;

let M = null, SC = null;
const load = () => { M = JSON.parse(fs.readFileSync(path.join(WDIR, "manifest.json"))); SC = JSON.parse(fs.readFileSync(path.join(WDIR, "scene.json"))); };
const charName = c => M.chars[c].label || `${M.chars[c].name} #${M.chars[c].num}`;

// ---------------------------------------------------------------- items + closets
let ITEMS = null;
const loadItems = () => { ITEMS = JSON.parse(fs.readFileSync(path.join(WDIR, "items.json"))); ITEMS.byId = new Map(ITEMS.items.map(i => [i.id, i])); };
const closetFile = w => path.join(DATA, "closets", w.replace(/[^A-Za-z0-9]/g, "") + ".json");
// a closet holds a count per piece (inv); items = the pieces with at least one copy
function closet(w) {
  let c; try { c = JSON.parse(fs.readFileSync(closetFile(w))); } catch { c = { items: [], pulls: [] }; }
  if (!c.inv) { c.inv = {}; for (const id of c.items || []) c.inv[id] = 1; }
  c.trades = c.trades || []; c.pulls = c.pulls || []; return c;
}
function saveCloset(w, c) {
  for (const k of Object.keys(c.inv)) if (!(c.inv[k] > 0)) delete c.inv[k];
  c.items = Object.keys(c.inv);
  fs.mkdirSync(path.join(DATA, "closets"), { recursive: true });
  const f = closetFile(w); fs.writeFileSync(f + ".tmp", JSON.stringify(c)); fs.renameSync(f + ".tmp", f);
}

// ---------------------------------------------------------------- market prices (lamports)
const lam = sol => Math.round(sol * W3.LAMPORTS_PER_SOL);
function prices(id) {
  const it = ITEMS && ITEMS.byId.get(id); if (!it || !ITEMS.market) return null;
  const v = ITEMS.market.value[it.rarity], f = ITEMS.market.fee;
  return { value: lam(v), buy: lam(v * (1 + f)), sell: lam(v * (1 - f)) };
}

// item ids a config uses (free things excluded)
function piecesOf(cf) {
  const ids = [`outfit:${cf.outfit}`, `eyes:${cf.eyes}`, `bg:${cf.bg}`];
  if (cf.hair && !cf.headgear) ids.push(`hair:${cf.hair}`);
  if (cf.mask) ids.push(`mask:${cf.mask}`);
  if (cf.headgear) ids.push(`headgear:${cf.headgear}`);
  if (cf.tint && cf.tint !== "Original") ids.push(`tint:${cf.tint}`);
  if (cf.expr !== "Neutral") ids.push(`expr:${cf.expr}`);
  if (!["still", "blink"].includes(cf.motion)) ids.push(`motion:${cf.motion}`);
  if (cf.fx !== "None") ids.push(`fx:${cf.fx}`);
  return ids;
}

// roll a pack: rarity by the tier's odds, first slot floored to the tier's guarantee, unowned items preferred
function rollPack(pack, owned) {
  const R = ITEMS.rarities, out = [];
  const pickR = (minIdx) => {
    const w = pack.odds.map((o, i) => i >= minIdx ? o : 0), tot = w.reduce((a, b) => a + b, 0);
    let x = crypto.randomInt(0, 1e9) / 1e9 * tot;
    for (let i = 0; i < w.length; i++) { if ((x -= w[i]) < 0) return R[i]; }
    return R[R.length - 1];
  };
  for (let k = 0; k < pack.items; k++) {
    const r = pickR(k === 0 ? R.indexOf(pack.floor) : 0);
    const pool = ITEMS.items.filter(i => i.rarity === r);
    let it = pool[crypto.randomInt(0, pool.length)];
    if (owned.has(it.id)) it = pool[crypto.randomInt(0, pool.length)];       // one reroll on duplicates
    out.push({ id: it.id, dupe: owned.has(it.id) }); owned.add(it.id);
  }
  return out;
}

// ---------------------------------------------------------------- config validation
function validate(cf) {
  if (!cf || typeof cf !== "object") throw new Error("missing config");
  const C = M.chars, has = (c, n) => c && C[c] && C[c].full[n];
  const out = {};
  for (const k of ["base", "eyes", "outfit"]) { if (!C[cf[k]]) throw new Error(`bad ${k}`); out[k] = cf[k]; }
  if (C[out.base].cls === "outfit" || C[out.eyes].cls === "outfit") throw new Error("bad base");   // wearable-only entries (the Puffer)
  if (C[out.eyes].cls === "helmet" && out.eyes !== out.base) throw new Error("bad eyes");
  for (const k of ["hair", "mask", "headgear"]) { if (cf[k] && !has(cf[k], k)) throw new Error(`bad ${k}`); out[k] = cf[k] || null; }
  out.tint = out.headgear && C[out.headgear].cls === "bala" && cf.tint in TINTS ? cf.tint : "Original";
  if (!M.exprs.includes(cf.expr)) throw new Error("bad face"); out.expr = cf.expr;
  if (!(cf.motion in MOTIONS)) throw new Error("bad motion"); out.motion = cf.motion;
  if (!SC.backgrounds.some(b => b.key === cf.bg)) throw new Error("bad background"); out.bg = cf.bg;
  if (!SC.fx.some(f => f.name === cf.fx)) throw new Error("bad fx"); out.fx = cf.fx;
  return out;
}

// ---------------------------------------------------------------- compositing (1024)
const F = (c, n) => path.join(WDIR, "f", c, n + ".webp");
const blank = () => sharp({ create: { width: S, height: S, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } });

async function tintBuf(file, hex) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, srgb = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
  const T = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255)), lo = T.map(v => v * .1), hi = T.map(v => Math.min(1, v * 1.1 + .1));
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const bw = lin(data[i] / 255) * .2126 + lin(data[i + 1] / 255) * .7152 + lin(data[i + 2] / 255) * .0722;
    for (let k = 0; k < 3; k++) {
      const v = bw < .45 ? lo[k] + (T[k] - lo[k]) * Math.min(1, bw / .45) : T[k] + (hi[k] - T[k]) * Math.min(1, (bw - .45) / .55);
      data[i + k] = Math.round(Math.max(0, Math.min(1, srgb(v))) * 255);
    }
  }
  return { input: data, raw: info };
}

async function layer(c, n) {
  const o = M.chars[c].full[n]; if (!o) return null;
  return { input: F(c, n), left: o[0], top: o[1] };
}

// a face sub-layer at (expr, weight%): neutral + patch replaced, or the full expression layer
async function faceLayer(kind, c, e, w) {
  const full = async n => { const l = await layer(c, n); return l ? blank().composite([l]).png().toBuffer() : null; };
  if (e === "Neutral" || w === 0) return full(`${kind}_Neutral`);
  if (w === 100 && e !== "Blink") return full(`${kind}_${e}`);
  const pn = `${kind}_${e}@${w}`;
  if (!M.chars[c].anim[pn]) return full(w >= 50 && e !== "Blink" ? `${kind}_${e}` : `${kind}_Neutral`);
  const base = await layer(c, `${kind}_Neutral`);
  return blank().composite([base, { input: F(c, `${kind}_${e}_${w}`), left: PATCH.x, top: PATCH.y, blend: "source" }]).png().toBuffer();
}

async function charParts(cf) {
  const under = [await layer(cf.outfit, "outfit")];
  const over = [];
  if (cf.hair && !cf.headgear) over.push(await layer(cf.hair, "hair"));
  if (cf.mask) over.push(await layer(cf.mask, "mask"));
  if (cf.headgear) {
    const l = await layer(cf.headgear, "headgear");
    if (cf.tint !== "Original") { const t = await tintBuf(l.input, TINTS[cf.tint]); over.push({ input: t.input, raw: t.raw, left: l.left, top: l.top }); }
    else over.push(l);
  }
  return { under: under.filter(Boolean), over: over.filter(Boolean) };
}

async function charBuf(cf, parts, fr) {
  const skin = await faceLayer("skin", cf.base, fr.e, fr.w), eyes = await faceLayer("eyes", cf.eyes, fr.e, fr.w);
  return blank().composite([...parts.under, { input: skin }, { input: eyes }, ...parts.over]).png().toBuffer();
}

// white sticker outline + soft shadow from the character's silhouette
async function outlineBufs(charPng) {
  const alpha = await sharp(charPng).extractChannel(3).raw().toBuffer();
  const dil = await sharp(alpha, { raw: { width: S, height: S, channels: 1 } }).blur(1.1).threshold(60).extractChannel(0).blur(.6).extractChannel(0).raw().toBuffer();
  const white = await sharp({ create: { width: S, height: S, channels: 3, background: "#ffffff" } }).joinChannel(dil, { raw: { width: S, height: S, channels: 1 } }).png().toBuffer();
  const sh = await sharp(dil, { raw: { width: S, height: S, channels: 1 } }).blur(14).linear(.35, 0).extractChannel(0).raw().toBuffer();
  const shadow = await sharp({ create: { width: S, height: S, channels: 3, background: "#3c1446" } }).joinChannel(sh, { raw: { width: S, height: S, channels: 1 } }).png().toBuffer();
  return { white, shadow };
}

function glitchRaw(buf, seed) {
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const src = Buffer.from(buf);
  for (let k = 0; k < 9; k++) {
    const y = Math.floor(rnd() * 960), h = 8 + Math.floor(rnd() * 38), dx = Math.floor((rnd() - .5) * 120);
    for (let yy = y; yy < Math.min(S, y + h); yy++) for (let x = 0; x < S; x++) {
      const i = (yy * S + x) * 4, j = (yy * S + ((x - dx + S) % S)) * 4;
      buf[i] = src[j]; buf[i + 1] = src[j + 1]; buf[i + 2] = src[j + 2];
    }
  }
  const c2 = Buffer.from(buf);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    buf[i] = c2[(y * S + Math.max(0, x - 7)) * 4]; buf[i + 2] = c2[(y * S + Math.min(S - 1, x + 7)) * 4 + 2];
  }
  return buf;
}

async function scene(cf) {
  const fx = SC.fx.find(f => f.name === cf.fx) || {};
  const bg = path.join(WDIR, "f", "_bg", cf.bg + ".webp");
  return { bg, behind: fx.behind ? path.join(WDIR, "f", "_fx", fx.key + "_behind.webp") : null,
           front: fx.front ? path.join(WDIR, "f", "_fx", fx.key + "_front.webp") : null, post: !!fx.post };
}

async function frame(cf, parts, sc, outl, fr, idx) {
  const ch = await charBuf(cf, parts, fr);
  const stack = [];
  if (sc.behind) stack.push({ input: sc.behind });
  stack.push({ input: outl.shadow, left: 10, top: 14 }, { input: outl.white }, { input: ch });
  if (sc.front) stack.push({ input: sc.front });
  let img = sharp(sc.bg).resize(S, S).ensureAlpha().composite(stack);
  if (!sc.post) return img.removeAlpha().png().toBuffer();
  const raw = await img.raw().toBuffer();
  return sharp(glitchRaw(raw, 1234 + idx), { raw: { width: S, height: S, channels: 4 } }).removeAlpha().png().toBuffer();
}

function timeline(cf) {
  const rest = cf.expr, seq = [], hold = (e, w, n) => { for (let i = 0; i < n; i++) seq.push({ e, w }); };
  const ramp = (e, ws) => ws.forEach(w => seq.push({ e, w })), restW = rest === "Neutral" ? 0 : 100;
  if (cf.motion === "still" || (cf.headgear && M.chars[cf.headgear].cls === "helmet")) { hold(rest, restW, 1); return seq; }
  if (cf.motion === "blink") {
    if (rest !== "Neutral") { hold(rest, 100, 1); return seq; }
    hold("Neutral", 0, 30); ramp("Blink", [50, 100, 50]); hold("Neutral", 0, 18); ramp("Blink", [50, 100, 50]); return seq;
  }
  const X = cf.motion;
  hold(rest, restW, 14); if (rest !== "Neutral") ramp(rest, [75, 50, 25]);
  if (X !== rest) { ramp(X, [25, 50, 75]); hold(X, 100, 18); ramp(X, [75, 50, 25]); } else hold(X, 100, 18);
  if (rest !== "Neutral") ramp(rest, [25, 50, 75]);
  return seq;
}

async function renderAll(cf, outDir) {
  const parts = await charParts(cf), sc = await scene(cf);
  const still = { e: cf.expr, w: cf.expr === "Neutral" ? 0 : 100 };
  const outl = await outlineBufs(await charBuf(cf, parts, still));
  const png = await frame(cf, parts, sc, outl, still, 0);
  fs.writeFileSync(path.join(outDir, "image.png"), png);
  const seq = timeline(cf);
  if (seq.length < 2) return { video: false };
  const tmp = fs.mkdtempSync(path.join(DATA, "tmp-"));
  const cache = new Map();
  for (let i = 0; i < seq.length; i++) {
    const k = seq[i].e + seq[i].w + (sc.post ? i : "");
    if (!cache.has(k)) cache.set(k, await frame(cf, parts, sc, outl, seq[i], i));
    fs.writeFileSync(path.join(tmp, `f${String(i).padStart(4, "0")}.png`), cache.get(k));
  }
  await new Promise((res, rej) => {
    const p = spawn(FFMPEG, ["-y", "-framerate", "12", "-i", path.join(tmp, "f%04d.png"), "-vf", "scale=720:720", "-c:v", "libx264",
      "-preset", "veryfast", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", path.join(outDir, "loop.mp4")], { stdio: "ignore" });
    p.on("exit", c => c === 0 ? res() : rej(new Error("video encode failed"))); p.on("error", rej);
  });
  fs.rmSync(tmp, { recursive: true, force: true });
  return { video: true };
}

function attributes(cf) {
  const tier = SC.backgrounds.find(b => b.key === cf.bg);
  const a = [
    ["Character", charName(cf.base)], ["Outfit", charName(cf.outfit)], ["Eyes", charName(cf.eyes)],
    ["Hair", cf.headgear ? "Covered" : cf.hair ? charName(cf.hair) : "None"],
    ["Headgear", cf.headgear ? `${charName(cf.headgear)}${M.chars[cf.headgear].cls === "bala" ? " balaclava" : " helmet"}` : "None"],
    ["Mask", cf.mask ? charName(cf.mask) : "None"], ["Expression", EXPR_LABEL[cf.expr]], ["Animation", MOTIONS[cf.motion]],
    ["Background", tier.name], ["Background Tier", tier.rarity], ["FX", cf.fx], ["Styled", "Yes"]];
  if (cf.headgear && M.chars[cf.headgear].cls === "bala") a.splice(5, 0, ["Balaclava Colour", cf.tint]);
  return a.map(([trait_type, value]) => ({ trait_type, value }));
}

// ---------------------------------------------------------------- chain helpers
const conn = new W3.Connection(RPC, "confirmed");
let umi = null, mpl = null;
async function chain() {
  if (umi) return { umi, mpl };
  const { createUmi } = require("@metaplex-foundation/umi-bundle-defaults");
  const U = require("@metaplex-foundation/umi");
  mpl = require("@metaplex-foundation/mpl-core");
  umi = createUmi(RPC).use(mpl.mplCore());
  if (ENV.UPDATE_SECRET) {
    const s = ENV.UPDATE_SECRET.trim();
    umi.use(U.keypairIdentity(umi.eddsa.createKeypairFromSecretKey(decodeKey(s))));
  }
  mpl.U = U;
  return { umi, mpl };
}

async function fetchKid(id) {
  const { umi, mpl } = await chain();
  const a = await mpl.fetchAsset(umi, mpl.U.publicKey(id));
  const coll = a.updateAuthority && a.updateAuthority.type === "Collection" ? a.updateAuthority.address.toString() : null;
  if (ENV.COLLECTION && coll !== ENV.COLLECTION) throw new Error("That NFT isn't a Gachi.");
  return a;
}

async function jsonOf(uri) {
  try { const r = await fetch(uri, { signal: AbortSignal.timeout(6000) }); return await r.json(); } catch { return null; }
}

// ---------------------------------------------------------------- state (quotes in memory, used signatures on disk)
const quotes = new Map();
const usedFile = path.join(DATA, "used-signatures.json");
const used = new Set(fs.existsSync(usedFile) ? JSON.parse(fs.readFileSync(usedFile)) : []);
const busy = new Set();

const nacl = require("tweetnacl");
const bs58 = () => require("bs58").default;
const equipNonces = new Map();
const sellNonces = new Map();
const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const decodeKey = s => { s = s.trim(); return s.startsWith("[") ? Uint8Array.from(JSON.parse(s)) : bs58().decode(s); };
const payer = ENV.PAYOUT_SECRET ? W3.Keypair.fromSecretKey(decodeKey(ENV.PAYOUT_SECRET)) : null;
const CAP_WALLET = lam(Number(ENV.SELL_WALLET_DAILY_SOL || "0.5")), CAP_ALL = lam(Number(ENV.SELL_DAILY_SOL || "5"));
const RESERVE = lam(Number(ENV.PAYOUT_RESERVE_SOL || "0.05"));

// one closet change at a time per wallet (stops double-sells from parallel requests)
const locks = new Map();
function withLock(key, fn) {
  const run = (locks.get(key) || Promise.resolve()).then(fn, fn), tail = run.catch(() => {});
  locks.set(key, tail); tail.then(() => { if (locks.get(key) === tail) locks.delete(key); });
  return run;
}

// append-only ledger of every pack, buy and sell; today's sell totals are rebuilt from it on boot
const ledgerFile = path.join(DATA, "ledger.jsonl");
const today = () => new Date().toISOString().slice(0, 10);
const sold = { day: today(), all: 0, by: new Map() };
try {
  for (const line of fs.readFileSync(ledgerFile, "utf8").split("\n")) {
    if (!line) continue; const e = JSON.parse(line);
    if (e.kind === "sell" && new Date(e.at).toISOString().slice(0, 10) === sold.day) { sold.all += e.lamports; sold.by.set(e.wallet, (sold.by.get(e.wallet) || 0) + e.lamports); }
  }
} catch {}
function ledger(e) { fs.appendFileSync(ledgerFile, JSON.stringify({ at: Date.now(), ...e }) + "\n"); }
function soldToday(wallet) { if (sold.day !== today()) { sold.day = today(); sold.all = 0; sold.by.clear(); } return sold.by.get(wallet) || 0; }

// check a SOL payment (system transfer to the treasury + our memo) against a quote
async function verifyPayment(q, nonce, wallet, signature) {
  const tx = await conn.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
  if (!tx || tx.meta?.err) throw new Error("Payment not found or failed.");
  const ix = tx.transaction.message.instructions;
  const paid = ix.some(i => i.program === "system" && i.parsed?.type === "transfer" && i.parsed.info.source === wallet &&
                           i.parsed.info.destination === ENV.TREASURY && Number(i.parsed.info.lamports) >= q.lamports);
  const memo = ix.some(i => i.program === "spl-memo" && String(i.parsed) === `GACHI:${nonce}`);
  if (!paid || !memo) throw new Error("Payment doesn't match the quote.");
}
function claim(signature) { used.add(signature); fs.writeFileSync(usedFile, JSON.stringify([...used])); }

// pay a seller from the hot wallet. Resolves with the signature once confirmed; if confirmation is unclear,
// waits until the blockhash expires before calling it failed, so an item is never refunded for a payout that landed.
async function payOut(to, lamports, memo) {
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  const tx = new W3.Transaction({ feePayer: payer.publicKey, blockhash, lastValidBlockHeight }).add(
    W3.SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: new W3.PublicKey(to), lamports }),
    new W3.TransactionInstruction({ keys: [], programId: new W3.PublicKey(MEMO_PROGRAM), data: Buffer.from(memo) }));
  tx.sign(payer);
  const sig = bs58().encode(tx.signature);
  await conn.sendRawTransaction(tx.serialize());          // throws before broadcast if the transfer would fail
  try {
    const r = await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
    if (r.value.err) throw Object.assign(new Error("Payout failed."), { final: true });
    return sig;
  } catch (e) {
    if (e.final) throw e;
    for (let i = 0; i < 60; i++) {
      const st = (await conn.getSignatureStatus(sig, { searchTransactionHistory: true })).value;
      if (st && st.err) throw new Error("Payout failed.");
      if (st && ["confirmed", "finalized"].includes(st.confirmationStatus)) return sig;
      if ((await conn.getBlockHeight("confirmed")) > lastValidBlockHeight) throw new Error("Payout didn't go through.");
      await new Promise(r => setTimeout(r, 2000));
    }
    throw Object.assign(new Error("Payout is still confirming."), { pending: sig });
  }
}

// pieces worn by Gachis this wallet holds (beyond their own original look)
async function wornBy(wallet) {
  if (!ENV.COLLECTION) return new Set();
  const { umi, mpl } = await chain();
  const all = await mpl.fetchAssetsByOwner(umi, mpl.U.publicKey(wallet));
  const mine = all.filter(a => a.updateAuthority?.type === "Collection" && a.updateAuthority.address.toString() === ENV.COLLECTION);
  const out = new Set();
  for (const a of mine) {
    const j = await jsonOf(a.uri); const g = j?.properties?.gachi; if (!g?.current) continue;
    const own = new Set(g.original ? piecesOf(g.original) : []);
    for (const id of piecesOf(g.current)) if (!own.has(id)) out.add(id);
  }
  return out;
}

module.exports = (app) => {
  try { loadItems(); } catch (e) { console.warn("items.json missing; packs disabled"); }
  try { load(); } catch (e) { console.warn("wardrobe assets missing; Studio saves disabled until public/w is deployed"); }
  app.use("/u", express.static(path.join(DATA, "u"), { maxAge: "1d" }));

  app.get("/api/config", (_, res) => res.json({ enabled: !!(M && ITEMS && ENV.TREASURY && ENV.COLLECTION), rpc: RPC,
    packs: ITEMS ? ITEMS.packs : [],
    market: ITEMS && ITEMS.market ? { ...ITEMS.market, buy: !!ENV.TREASURY, sell: !!(payer && ENV.TREASURY) } : null }));

  app.get("/api/closet", (req, res) => { const c = closet(String(req.query.wallet || "")); res.json({ items: c.items, inv: c.inv, pulls: c.pulls.slice(-20) }); });

  app.post("/api/pack/quote", (req, res) => {
    try {
      if (!ENV.TREASURY || !ITEMS) throw new Error("Packs aren't open yet.");
      const pack = ITEMS.packs.find(p => p.key === req.body.pack); if (!pack) throw new Error("Unknown pack.");
      const wallet = String(req.body.wallet); new W3.PublicKey(wallet);
      const nonce = crypto.randomBytes(9).toString("base64url");
      const lamports = Math.round(pack.sol * W3.LAMPORTS_PER_SOL);
      quotes.set(nonce, { kind: "pack", pack: pack.key, wallet, lamports, exp: Date.now() + 15 * 60e3 });
      res.json({ nonce, lamports, treasury: ENV.TREASURY, memo: `GACHI:${nonce}` });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post("/api/pack/open", async (req, res) => {
    const { wallet, signature, nonce } = req.body || {};
    const q = quotes.get(nonce);
    try {
      if (!q || q.kind !== "pack" || q.exp < Date.now() || q.wallet !== wallet) throw new Error("Quote expired. Please try again.");
      if (used.has(signature) || busy.has(signature)) throw new Error("That payment was already used.");
      busy.add(signature);
      await verifyPayment(q, nonce, wallet, signature);
      claim(signature); quotes.delete(nonce);
      const pulled = await withLock(wallet, () => {
        const c = closet(wallet);
        const got = rollPack(ITEMS.packs.find(p => p.key === q.pack), new Set(c.items));
        for (const g of got) c.inv[g.id] = (c.inv[g.id] || 0) + 1;
        c.pulls.push({ at: Date.now(), pack: q.pack, sig: signature, items: got.map(p => p.id) }); saveCloset(wallet, c);
        return got.map(g => ({ ...g, count: c.inv[g.id] }));
      });
      ledger({ kind: "pack", wallet, pack: q.pack, lamports: q.lamports, sig: signature, items: pulled.map(p => p.id) });
      res.json({ items: pulled });
    } catch (e) { res.status(400).json({ error: e.message }); }
    finally { busy.delete(signature); }
  });

  // ---------------------------------------------------------------- instant market
  app.post("/api/shop/quote", (req, res) => {
    try {
      if (!ENV.TREASURY || !ITEMS?.market) throw new Error("The shop isn't open yet.");
      const wallet = String(req.body.wallet); new W3.PublicKey(wallet);
      const item = String(req.body.item), pr = prices(item); if (!pr) throw new Error("Unknown piece.");
      const nonce = crypto.randomBytes(9).toString("base64url");
      quotes.set(nonce, { kind: "buy", item, wallet, lamports: pr.buy, exp: Date.now() + 15 * 60e3 });
      res.json({ nonce, lamports: pr.buy, treasury: ENV.TREASURY, memo: `GACHI:${nonce}` });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post("/api/shop/buy", async (req, res) => {
    const { wallet, signature, nonce } = req.body || {};
    const q = quotes.get(nonce);
    try {
      if (!q || q.kind !== "buy" || q.exp < Date.now() || q.wallet !== wallet) throw new Error("Quote expired. Please try again.");
      if (used.has(signature) || busy.has(signature)) throw new Error("That payment was already used.");
      busy.add(signature);
      await verifyPayment(q, nonce, wallet, signature);
      claim(signature); quotes.delete(nonce);
      const count = await withLock(wallet, () => {
        const c = closet(wallet); c.inv[q.item] = (c.inv[q.item] || 0) + 1;
        c.trades.push({ at: Date.now(), kind: "buy", item: q.item, lamports: q.lamports, sig: signature }); saveCloset(wallet, c);
        return c.inv[q.item];
      });
      ledger({ kind: "buy", wallet, item: q.item, lamports: q.lamports, sig: signature });
      res.json({ item: q.item, count });
    } catch (e) { res.status(400).json({ error: e.message }); }
    finally { busy.delete(signature); }
  });

  app.get("/api/sell/nonce", (req, res) => {
    try {
      if (!payer || !ITEMS?.market) throw new Error("Instant sell isn't open yet.");
      const wallet = String(req.query.wallet); new W3.PublicKey(wallet);
      const item = String(req.query.item), pr = prices(item); if (!pr) throw new Error("Unknown piece.");
      if (!(closet(wallet).inv[item] > 0)) throw new Error("That piece isn't in your closet.");
      const nonce = crypto.randomBytes(12).toString("base64url");
      const message = `GACHI: sell 1 ${item} for ${pr.sell} lamports (${nonce})`;
      sellNonces.set(nonce, { wallet, item, lamports: pr.sell, message, exp: Date.now() + 5 * 60e3 });
      res.json({ nonce, message, lamports: pr.sell });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post("/api/sell", async (req, res) => {
    const { wallet, nonce, signature } = req.body || {};
    const n = sellNonces.get(nonce);
    try {
      if (!payer) throw new Error("Instant sell isn't open yet.");
      if (!n || n.exp < Date.now() || n.wallet !== wallet) throw new Error("Request expired. Please try again.");
      sellNonces.delete(nonce);
      if (!nacl.sign.detached.verify(new TextEncoder().encode(n.message), Uint8Array.from(Buffer.from(String(signature), "base64")), bs58().decode(wallet))) throw new Error("Signature check failed.");
      const out = await withLock(wallet, async () => {
        const c = closet(wallet), have = c.inv[n.item] || 0;
        if (have < 1) throw new Error("That piece isn't in your closet.");
        if (have === 1) {
          let worn; try { worn = await wornBy(wallet); } catch { throw new Error("Couldn't check your Gachis. Please try again."); }
          if (worn.has(n.item)) throw new Error("One of your Gachis is wearing your only copy. Restyle it first, then sell.");
        }
        if (soldToday(wallet) + n.lamports > CAP_WALLET) throw new Error("You've hit today's instant-sell limit for this wallet.");
        if (sold.all + n.lamports > CAP_ALL) throw new Error("Instant sell is paused until tomorrow (daily limit reached).");
        let float; try { float = await conn.getBalance(payer.publicKey, "confirmed"); } catch { throw new Error("Instant sell can't reach Solana right now. Try again soon."); }
        if (float < n.lamports + RESERVE) throw new Error("Instant sell is paused while the house tops up. Try again soon.");
        c.inv[n.item] = have - 1; saveCloset(wallet, c);         // take the piece first, so it can't be sold twice
        try {
          const sig = await payOut(wallet, n.lamports, `GACHI-SELL:${nonce}`);
          sold.all += n.lamports; sold.by.set(wallet, soldToday(wallet) + n.lamports);
          const c2 = closet(wallet); c2.trades.push({ at: Date.now(), kind: "sell", item: n.item, lamports: n.lamports, sig }); saveCloset(wallet, c2);
          ledger({ kind: "sell", wallet, item: n.item, lamports: n.lamports, sig });
          return { sig, count: c2.inv[n.item] || 0 };
        } catch (e) {
          if (e.pending) { ledger({ kind: "sell-pending", wallet, item: n.item, lamports: n.lamports, sig: e.pending });
            sold.all += n.lamports; sold.by.set(wallet, soldToday(wallet) + n.lamports);
            return { sig: e.pending, pending: true, count: closet(wallet).inv[n.item] || 0 }; }
          const c3 = closet(wallet); c3.inv[n.item] = (c3.inv[n.item] || 0) + 1; saveCloset(wallet, c3);   // payout never landed: give it back
          throw e;
        }
      });
      res.json({ ok: true, item: n.item, lamports: n.lamports, ...out });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  // ---------------------------------------------------------------- rigged 3D download (holders)
  const MODEL = require("./model");
  const modelNonces = new Map(), building = new Map();
  async function modelFor(asset, name, cfg) {
    const key = crypto.createHash("sha1").update(JSON.stringify(cfg)).digest("hex").slice(0, 12);
    const rel = `${asset}/model-${key}.glb`, file = path.join(DATA, "u", rel);
    if (!fs.existsSync(file)) {
      if (!building.has(file)) building.set(file, (async () => {
        const buf = await MODEL.buildModel(cfg, { name, tintHex: TINTS[cfg.tint] || null, frames: timeline(cfg), motionName: MOTIONS[cfg.motion] });
        fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file + ".tmp", buf); fs.renameSync(file + ".tmp", file);
      })().finally(() => building.delete(file)));
      await building.get(file);
    }
    return `/u/${rel}`;
  }

  app.get("/api/model/nonce", (req, res) => {
    const asset = String(req.query.asset || "");
    const nonce = crypto.randomBytes(12).toString("base64url");
    modelNonces.set(nonce, { asset, exp: Date.now() + 10 * 60e3 });
    res.json({ nonce, message: `GACHI: download the 3D model of ${asset} (${nonce})` });
  });

  app.post("/api/model", async (req, res) => {
    const { asset, wallet, nonce, signature } = req.body || {};
    try {
      if (!MODEL.available() || !ENV.COLLECTION) throw new Error("3D downloads open after mint.");
      const n = modelNonces.get(nonce); if (!n || n.exp < Date.now() || n.asset !== asset) throw new Error("Request expired. Please try again.");
      modelNonces.delete(nonce);
      const msg = new TextEncoder().encode(`GACHI: download the 3D model of ${asset} (${nonce})`);
      if (!nacl.sign.detached.verify(msg, Uint8Array.from(Buffer.from(String(signature), "base64")), bs58().decode(String(wallet)))) throw new Error("Signature check failed.");
      const a = await fetchKid(String(asset));
      if (a.owner.toString() !== wallet) throw new Error("That wallet doesn't hold this Gachi.");
      const g = (await jsonOf(a.uri))?.properties?.gachi;
      if (!g) throw new Error("This Gachi's look couldn't be read.");
      const cfg = validate(g.current || g.original);
      const url = await modelFor(String(asset), a.name, cfg);
      res.json({ url, filename: `${a.name.replace(/[^A-Za-z0-9 #_-]/g, "").replace(/[ #]+/g, "-")}.glb` });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  if (ENV.DEV_RENDER === "1") app.post("/api/dev-model", async (req, res) => {
    try { const cfg = validate(req.body.config); res.json({ url: await modelFor("_dev", "Gachi preview", cfg) }); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.get("/api/equip/nonce", (req, res) => {
    const nonce = crypto.randomBytes(12).toString("base64url");
    equipNonces.set(nonce, Date.now() + 10 * 60e3);
    res.json({ nonce, message: `GACHI: restyle ${String(req.query.asset)} (${nonce})` });
  });

  app.post("/api/equip", async (req, res) => {
    const { asset, wallet, nonce, signature } = req.body || {};
    try {
      if (!ITEMS || !ENV.COLLECTION) throw new Error("Restyling isn't open yet.");
      const exp = equipNonces.get(nonce); if (!exp || exp < Date.now()) throw new Error("Request expired. Please try again.");
      equipNonces.delete(nonce);
      const msg = new TextEncoder().encode(`GACHI: restyle ${asset} (${nonce})`);
      if (!nacl.sign.detached.verify(msg, Uint8Array.from(Buffer.from(String(signature), "base64")), bs58().decode(String(wallet)))) throw new Error("Signature check failed.");
      const a = await fetchKid(String(asset));
      if (a.owner.toString() !== wallet) throw new Error("That wallet doesn't hold this Gachi.");
      const cur = await jsonOf(a.uri);
      const original = cur?.properties?.gachi?.original;
      if (!original) throw new Error("This Gachi's original look couldn't be read.");
      const cfg = validate({ ...req.body.config, base: original.base });
      const mine = new Set([...closet(wallet).items, ...piecesOf(original)]);
      const missing = piecesOf(cfg).filter(id => !mine.has(id));
      if (missing.length) throw new Error(`You don't own: ${missing.map(id => ITEMS.byId.get(id)?.label || id).join(", ")}.`);
      const ver = Date.now().toString(36);
      const dir = path.join(DATA, "u", String(asset), ver); fs.mkdirSync(dir, { recursive: true });
      const { video } = await renderAll(cfg, dir);
      const base = `${PUB}/u/${asset}/${ver}`;
      const meta = { name: a.name, symbol: "GACHI", description: "A Gachi, styled with pieces pulled from GACHI packs.", seller_fee_basis_points: 500,
        image: `${base}/image.png`, ...(video ? { animation_url: `${base}/loop.mp4` } : {}), attributes: attributes(cfg),
        properties: { files: [{ uri: `${base}/image.png`, type: "image/png" }, ...(video ? [{ uri: `${base}/loop.mp4`, type: "video/mp4" }] : [])],
                      category: video ? "video" : "image", gachi: { original, current: cfg } } };
      fs.writeFileSync(path.join(dir, "metadata.json"), JSON.stringify(meta, null, 2));
      let updated = false;
      if (ENV.UPDATE_SECRET && PUB) {
        const { umi, mpl } = await chain();
        const coll = await mpl.fetchCollection(umi, mpl.U.publicKey(ENV.COLLECTION));
        await mpl.update(umi, { asset: a, collection: coll, uri: `${base}/metadata.json` }).sendAndConfirm(umi);
        updated = true;
      }
      res.json({ ok: true, updated, image: `${base}/image.png` });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.get("/api/owned", async (req, res) => {
    try {
      if (!ENV.COLLECTION) return res.json({ assets: [] });
      const { umi, mpl } = await chain();
      const all = await mpl.fetchAssetsByOwner(umi, mpl.U.publicKey(String(req.query.wallet)));
      const mine = all.filter(a => a.updateAuthority?.type === "Collection" && a.updateAuthority.address.toString() === ENV.COLLECTION).slice(0, 50);
      const assets = await Promise.all(mine.map(async a => { const j = await jsonOf(a.uri); return { id: a.publicKey.toString(), name: a.name, original: j?.properties?.gachi?.original || null, cfg: j?.properties?.gachi?.current || null }; }));
      res.json({ assets });
    } catch (e) { res.status(400).json({ error: "Couldn't read that wallet." }); }
  });

  // local test hook (off in production): render a config without payment
  if (ENV.DEV_RENDER === "1") app.post("/api/dev-render", async (req, res) => {
    try { const cfg = validate(req.body.config); const dir = path.join(DATA, "u", "_dev", Date.now().toString(36)); fs.mkdirSync(dir, { recursive: true });
      const r = await renderAll(cfg, dir); res.json({ ok: true, ...r, dir: dir.replace(DATA, "") }); }
    catch (e) { res.status(400).json({ error: e.message }); }
  });
};
module.exports.validate = (c) => { load(); return validate(c); };
module.exports.renderAll = async (c, d) => { load(); return renderAll(validate(c), d); };
module.exports._test = { rollPack, items: () => { loadItems(); return ITEMS; } };
