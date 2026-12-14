// DUK Studio save API: quote -> pay (SOL transfer + memo) -> verify -> compose 1024 art + MP4 loop -> update the Core asset.
// Env: SOLANA_RPC, TREASURY, FEE_SOL, COLLECTION, UPDATE_SECRET (update authority or Update Delegate key), PUBLIC_URL, DATA_DIR
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const express = require("express");
const sharp = require("sharp");
const W3 = require("@solana/web3.js");

const ENV = process.env;
const RPC = ENV.SOLANA_RPC || "https://api.devnet.solana.com";
const FEE = Number(ENV.FEE_SOL || "0.02");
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
const charName = c => `${M.chars[c].name} #${M.chars[c].num}`;

// ---------------------------------------------------------------- config validation
function validate(cf) {
  if (!cf || typeof cf !== "object") throw new Error("missing config");
  const C = M.chars, has = (c, n) => c && C[c] && C[c].full[n];
  const out = {};
  for (const k of ["base", "eyes", "outfit"]) { if (!C[cf[k]]) throw new Error(`bad ${k}`); out[k] = cf[k]; }
  if (C[out.eyes].cls === "helmet") throw new Error("bad eyes");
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
    ["Background", tier.name], ["Background Tier", tier.rarity], ["FX", cf.fx], ["Customised", "Yes"]];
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
    const bytes = s.startsWith("[") ? Uint8Array.from(JSON.parse(s)) : require("bs58").default.decode(s);
    umi.use(U.keypairIdentity(umi.eddsa.createKeypairFromSecretKey(bytes)));
  }
  mpl.U = U;
  return { umi, mpl };
}

async function fetchKid(id) {
  const { umi, mpl } = await chain();
  const a = await mpl.fetchAsset(umi, mpl.U.publicKey(id));
  const coll = a.updateAuthority && a.updateAuthority.type === "Collection" ? a.updateAuthority.address.toString() : null;
  if (ENV.COLLECTION && coll !== ENV.COLLECTION) throw new Error("not a Dial-Up Kid");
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

module.exports = (app) => {
  load();
  app.use("/u", express.static(path.join(DATA, "u"), { maxAge: "1d" }));

  app.get("/api/config", (_, res) => res.json({ enabled: !!(ENV.TREASURY && ENV.COLLECTION), fee: FEE, currency: "SOL", rpc: RPC }));

  app.get("/api/owned", async (req, res) => {
    try {
      if (!ENV.COLLECTION) return res.json({ assets: [] });
      const { umi, mpl } = await chain();
      const all = await mpl.fetchAssetsByOwner(umi, mpl.U.publicKey(String(req.query.wallet)));
      const mine = all.filter(a => a.updateAuthority?.type === "Collection" && a.updateAuthority.address.toString() === ENV.COLLECTION).slice(0, 50);
      const assets = await Promise.all(mine.map(async a => { const j = await jsonOf(a.uri); return { id: a.publicKey.toString(), name: a.name, cfg: j?.properties?.duk || null }; }));
      res.json({ assets });
    } catch (e) { res.status(400).json({ error: "Couldn't read that wallet." }); }
  });

  app.post("/api/quote", async (req, res) => {
    try {
      if (!ENV.TREASURY) throw new Error("Saving isn't open yet.");
      const cfg = validate(req.body.config);
      const a = await fetchKid(String(req.body.asset));
      if (a.owner.toString() !== String(req.body.wallet)) throw new Error("That wallet doesn't hold this Kid.");
      const nonce = crypto.randomBytes(9).toString("base64url");
      const lamports = Math.round(FEE * W3.LAMPORTS_PER_SOL);
      quotes.set(nonce, { asset: String(req.body.asset), wallet: String(req.body.wallet), cfg, lamports, exp: Date.now() + 15 * 60e3 });
      res.json({ nonce, lamports, treasury: ENV.TREASURY, memo: `DUK:${nonce}` });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });

  app.post("/api/save", async (req, res) => {
    const { asset, wallet, signature, nonce } = req.body || {};
    const q = quotes.get(nonce);
    try {
      if (!q || q.exp < Date.now() || q.asset !== asset || q.wallet !== wallet) throw new Error("Quote expired. Please try again.");
      if (used.has(signature) || busy.has(signature)) throw new Error("That payment was already used.");
      busy.add(signature);
      // 1) verify the payment on-chain
      const tx = await conn.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      if (!tx || tx.meta?.err) throw new Error("Payment not found or failed.");
      const ix = tx.transaction.message.instructions;
      const paid = ix.some(i => i.program === "system" && i.parsed?.type === "transfer" && i.parsed.info.source === wallet &&
                               i.parsed.info.destination === ENV.TREASURY && Number(i.parsed.info.lamports) >= q.lamports);
      const memo = ix.some(i => i.program === "spl-memo" && String(i.parsed) === `DUK:${nonce}`);
      if (!paid || !memo) throw new Error("Payment doesn't match the quote.");
      used.add(signature); fs.writeFileSync(usedFile, JSON.stringify([...used]));
      quotes.delete(nonce);
      // 2) still the owner?
      const a = await fetchKid(asset);
      if (a.owner.toString() !== wallet) throw new Error("That wallet no longer holds this Kid.");
      // 3) render + metadata
      const ver = Date.now().toString(36);
      const dir = path.join(DATA, "u", asset, ver); fs.mkdirSync(dir, { recursive: true });
      const { video } = await renderAll(q.cfg, dir);
      const base = `${PUB}/u/${asset}/${ver}`;
      const meta = { name: a.name, symbol: "DUK", description: "A Dial-Up Kid, customised in the DUK Studio.", seller_fee_basis_points: 500,
        image: `${base}/image.png`, ...(video ? { animation_url: `${base}/loop.mp4` } : {}), attributes: attributes(q.cfg),
        properties: { files: [{ uri: `${base}/image.png`, type: "image/png" }, ...(video ? [{ uri: `${base}/loop.mp4`, type: "video/mp4" }] : [])],
                      category: video ? "video" : "image", duk: q.cfg } };
      fs.writeFileSync(path.join(dir, "metadata.json"), JSON.stringify(meta, null, 2));
      // 4) point the NFT at the new metadata (needs the update authority or an Update Delegate key)
      let updated = false;
      if (ENV.UPDATE_SECRET && PUB) {
        const { umi, mpl } = await chain();
        const coll = await mpl.fetchCollection(umi, mpl.U.publicKey(ENV.COLLECTION));
        await mpl.update(umi, { asset: a, collection: coll, uri: `${base}/metadata.json` }).sendAndConfirm(umi);
        updated = true;
      }
      res.json({ ok: true, updated, image: `${base}/image.png`, uri: `${base}/metadata.json` });
    } catch (e) { res.status(400).json({ error: e.message }); }
    finally { busy.delete(signature); }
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
