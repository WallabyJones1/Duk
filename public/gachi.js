// GACHI: pack machine, capsule reveal, wallet + closet, free signed equip.
(() => {
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const RV = ["var(--r0)", "var(--r1)", "var(--r2)", "var(--r3)", "var(--r4)"];
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = ms => new Promise(r => setTimeout(r, calm ? 0 : ms));
let cfg = { enabled: false, packs: [] }, IT = null, wallet = null, mine = [], chosen = null, tier = "street", lastPull = [], market = null, focus = null;
window.gachiCloset = new Set();
window.gachiInv = new Map();
if (calm) for (const [sel, still] of [[".waver", "img/wave_still.webp"], [".peeker", "img/peek_still.webp"]]) { const el = $(sel); if (el) el.src = still; }          // piece id -> copies owned
const setCount = (id, n) => { if (n > 0) { window.gachiInv.set(id, n); window.gachiCloset.add(id); } else { window.gachiInv.delete(id); window.gachiCloset.delete(id); } };
const sol = l => (l / 1e9).toFixed(5).replace(/0+$/, "").replace(/\.$/, "");
const priceOf = id => { const it = IT.byId.get(id), v = market.value[it.rarity], f = market.fee;
  return { buy: Math.round(v * (1 + f) * 1e9), sell: Math.round(v * (1 - f) * 1e9) }; };
const post = (u, b) => fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(r => r.json());

// pay a server quote in SOL (transfer to the treasury + the quote's memo); returns the confirmed signature
async function payQuote(q, note) {
  const W3 = window.solanaWeb3, prov = provider();
  const conn = new W3.Connection(cfg.rpc, "confirmed"), from = new W3.PublicKey(wallet);
  const tx = new W3.Transaction().add(
    W3.SystemProgram.transfer({ fromPubkey: from, toPubkey: new W3.PublicKey(q.treasury), lamports: q.lamports }),
    new W3.TransactionInstruction({ keys: [], programId: new W3.PublicKey(MEMO), data: new TextEncoder().encode(q.memo) }));
  tx.feePayer = from; tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  note("Approve the payment in your wallet.");
  const { signature } = await prov.signAndSendTransaction(tx);
  note("Confirming…");
  await conn.confirmTransaction(signature, "confirmed");
  return signature;
}
const provider = () => window.phantom?.solana || window.solflare || window.solana || null;
const status = t => { $("#status").textContent = t; };

// ---------------------------------------------------------------- machine + tiers
function drawDome() {      // preload the reveal capsules for each tier
  for (const p of cfg.packs) for (const h of ["top", "bot"]) { const i = new Image(); i.src = `img/cap_${p.key}_${h}.webp`; }
}
function drawTiers() {
  $("#tiers").innerHTML = cfg.packs.map(p => `<button type="button" class="tier" role="radio" aria-checked="${p.key === tier}" data-tier="${p.key}" style="--c:${p.color}">` +
    `<span class="cap" style="background-image:url('img/cap_${p.key}.webp')"></span>${esc(p.name)}<small>${p.sol} SOL</small></button>`).join("");
  const p = cfg.packs.find(x => x.key === tier);
  $("#tierName").textContent = p.name;
  $("#tierInfo").textContent = `${p.sol} SOL`;
  $("#tierMore").textContent = `${p.items} items, ${p.floor.toLowerCase()} or better guaranteed`;
  $("#pullBtn").textContent = cfg.enabled && wallet ? `Pull for ${p.sol} SOL` : "Try a demo pull";
}
function drawOdds() {
  $("#oddsGrid").innerHTML = cfg.packs.map(p => `<article class="pk"><header><span class="cap" style="background-image:url('img/cap_${p.key}.webp')"></span><h3>${esc(p.name)}</h3></header>` +
    `<p class="meta">${p.sol} SOL, ${p.items} items</p><ul>${IT.rarities.map((r, i) => `<li><span><i style="--g:${RV[i]}"></i>${r}</span><span>${p.odds[i]}%</span></li>`).join("")}</ul>` +
    `<p class="g">First item: ${p.floor.toLowerCase()} or better.</p></article>`).join("");
  if (market) $("#market").innerHTML = IT.rarities.map((r, i) => { const v = market.value[r], f = market.fee;
    return `<div style="--g:${RV[i]}"><b>${r}</b><span><i>Sell back</i>${sol(Math.round(v * (1 - f) * 1e9))} SOL</span><span><i>Buy</i>${sol(Math.round(v * (1 + f) * 1e9))} SOL</span></div>`; }).join("");
}
$("#tiers").addEventListener("click", e => { const b = e.target.closest("[data-tier]"); if (!b) return; tier = b.dataset.tier; drawTiers(); });
$("#tiers").addEventListener("keydown", e => {
  if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
  const i = cfg.packs.findIndex(p => p.key === tier), n = cfg.packs.length;
  tier = cfg.packs[(i + (e.key === "ArrowRight" ? 1 : n - 1)) % n].key; drawTiers(); $(`[data-tier="${tier}"]`).focus();
});

// ---------------------------------------------------------------- pulling
function demoRoll(p) {     // same rules as the server, for the pre-mint demo
  const R = IT.rarities, out = [];
  const pickR = min => { const w = p.odds.map((o, i) => i >= min ? o : 0), t = w.reduce((a, b) => a + b, 0); let x = Math.random() * t;
    for (let i = 0; i < w.length; i++) if ((x -= w[i]) < 0) return R[i]; return R[4]; };
  for (let k = 0; k < p.items; k++) { const r = pickR(k ? 0 : R.indexOf(p.floor)); const pool = IT.items.filter(i => i.rarity === r);
    const it = pool[Math.floor(Math.random() * pool.length)]; out.push({ id: it.id, dupe: window.gachiCloset.has(it.id) }); }
  return out;
}

async function pull() {
  const p = cfg.packs.find(x => x.key === tier);
  $("#pullBtn").disabled = true; $("#pullNote").textContent = "";
  try {
    let got, demo = !(cfg.enabled && wallet);
    if (demo) got = demoRoll(p);
    else {
      $("#pullNote").textContent = "Getting your pack ready…";
      const q = await post("/api/pack/quote", { wallet, pack: tier });
      if (q.error) throw new Error(q.error);
      const signature = await payQuote(q, t => { $("#pullNote").textContent = t; });
      $("#pullNote").textContent = "Turning the crank…";
      const r = await post("/api/pack/open", { wallet, signature, nonce: q.nonce });
      if (r.error) throw new Error(r.error);
      got = r.items;
    }
    for (const g of got) setCount(g.id, g.count || (window.gachiInv.get(g.id) || 0) + 1);
    drawPiece();
    lastPull = got.map(g => g.id);
    await reveal(p, got, demo);
    window.dukStudio && window.dukStudio.refresh();
    $("#pullNote").textContent = demo ? "Demo pull: just for fun until packs open. Your items are unlocked in the closet for this visit." : "Added to your closet.";
  } catch (e) { $("#pullNote").textContent = "That pull didn't go through: " + (e.message || e); }
  $("#pullBtn").disabled = false;
}

async function reveal(p, got, demo) {
  const m = $("#machine"), rv = $("#rv"), dlg = $("#reveal");
  $("#dropTop").src = $("#capTop").src = `img/cap_${p.key}_top.webp`; $("#dropBot").src = $("#capBot").src = `img/cap_${p.key}_bot.webp`;
  const best = Math.max(...got.map(g => IT.rarities.indexOf(IT.byId.get(g.id).rarity)));
  // 1. crank turns and the machine rocks, 2. a capsule drops into the tray
  m.classList.remove("shake", "spin", "drop-go"); void m.offsetWidth;
  m.classList.add("shake", "spin"); await wait(800);
  m.classList.remove("shake", "spin"); m.classList.add("drop-go"); await wait(850);
  // 3. the capsule jumps to the middle of the screen, rattles, then cracks open with a flash in the best pull's colour
  rv.className = "rv"; rv.style.setProperty("--g", RV[best]);
  $("#revealTitle").textContent = `${p.name} pack${demo ? " (demo)" : ""}`;
  $("#cards").innerHTML = got.map((g, i) => {
    const it = IT.byId.get(g.id), r = IT.rarities.indexOf(it.rarity);
    const src = it.thumb && it.thumb.startsWith("w/p/") ? it.thumb.replace("w/p/", "w/f/") : it.thumb;   // full-size art on the cards
    const pic = src ? `style="background-image:url('${src}')"` : "";
    return `<div class="card r${r}" style="--g:${RV[r]};transition-delay:${calm ? 0 : 120 + i * 140}ms"><div class="pic" ${pic}>${src ? "" : esc(it.label)}</div>` +
      `<div class="nm">${esc(it.label)}</div><span class="chip">${it.rarity}${g.dupe ? ", dupe" : ""}</span>` +
      (market && market.sell && !demo ? `<button type="button" class="mini" data-sell="${esc(g.id)}">Sell ${sol(priceOf(g.id).sell)} SOL</button>` : "") + `</div>`;
  }).join("");
  for (const g of got) { const it = IT.byId.get(g.id); if (it.thumb && it.thumb.startsWith("w/p/")) { const i = new Image(); i.src = it.thumb.replace("w/p/", "w/f/"); } }
  try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); }
  void rv.offsetWidth; rv.classList.add("in"); await wait(450);
  m.classList.remove("drop-go");
  rv.classList.replace("in", "shake"); await wait(900);
  rv.classList.remove("shake"); rv.classList.add("open"); await wait(320);
  $("#revealTitle").textContent = best === 4 ? "LEGENDARY!" : best === 3 ? "Epic pull!" : best === 2 ? "Rare pull!" : "Nice pull!";
  rv.classList.add("done");
}
// ---------------------------------------------------------------- instant market: buy any piece, sell back instantly
function drawPiece() {
  const box = $("#piece"); if (!box) return;
  if (!focus || !market || !IT.byId.has(focus)) { box.hidden = true; return; }
  const it = IT.byId.get(focus), r = IT.rarities.indexOf(it.rarity), n = window.gachiInv.get(focus) || 0, pr = priceOf(focus);
  box.hidden = false; box.style.setProperty("--g", RV[r]);
  $("#pcName").textContent = it.label;
  $("#pcRar").textContent = it.rarity;
  $("#pcOwn").textContent = n ? `You own ${n}` : "Not in your closet";
  const live = !!wallet;
  $("#pcBuy").textContent = `Buy ${sol(pr.buy)} SOL`; $("#pcBuy").disabled = !(market.buy && live);
  $("#pcSell").textContent = `Sell ${sol(pr.sell)} SOL`; $("#pcSell").disabled = !(market.sell && live && n > 0);
  $("#pcHint").textContent = !market.buy ? "Buying and instant selling open with packs." : !live ? "Connect your wallet to buy or sell." : "";
}
async function buyPiece(id) {
  const btn = $("#pcBuy"); btn.disabled = true;
  try {
    const q = await post("/api/shop/quote", { wallet, item: id }); if (q.error) throw new Error(q.error);
    const signature = await payQuote(q, status);
    const r = await post("/api/shop/buy", { wallet, signature, nonce: q.nonce }); if (r.error) throw new Error(r.error);
    setCount(id, r.count); status(`Bought ${IT.byId.get(id).label}. It's in your closet.`);
    window.dukStudio.refresh();
  } catch (e) { status("That purchase didn't go through: " + (e.message || e)); }
  drawPiece();
}
async function sellPiece(id) {
  const n = await fetch(`/api/sell/nonce?wallet=${encodeURIComponent(wallet)}&item=${encodeURIComponent(id)}`).then(r => r.json());
  if (n.error) throw new Error(n.error);
  const signed = await provider().signMessage(new TextEncoder().encode(n.message), "utf8");
  const signature = btoa(String.fromCharCode(...(signed.signature || signed)));
  const r = await post("/api/sell", { wallet, nonce: n.nonce, signature }); if (r.error) throw new Error(r.error);
  setCount(id, r.count); window.dukStudio.refresh(); drawPiece();
  return r;
}
$("#pcBuy").addEventListener("click", () => focus && buyPiece(focus));
$("#pcSell").addEventListener("click", async () => {
  if (!focus) return; $("#pcSell").disabled = true;
  try { status("Sign the message in your wallet to sell. It's free and doesn't send a transaction.");
    const r = await sellPiece(focus);
    status(r.pending ? `Sold. Your ${sol(r.lamports)} SOL is on its way (still confirming).` : `Sold for ${sol(r.lamports)} SOL. It's in your wallet.`);
  } catch (e) { status("That sale didn't go through: " + (e.message || e)); drawPiece(); }
});
document.addEventListener("click", e => {
  const o = e.target.closest("#opts [data-k], #tints [data-k]"); if (!o) return;
  const id = `${o.dataset.k}:${o.dataset.v || ""}`;
  focus = IT && IT.byId.has(id) ? id : null; drawPiece();
}, true);          // capture: runs before the closet re-renders its options
$("#cards").addEventListener("click", async e => {
  const b = e.target.closest("[data-sell]"); if (!b) return;
  b.disabled = true; b.textContent = "Signing…";
  try { const r = await sellPiece(b.dataset.sell); b.textContent = r.pending ? "Sold (confirming)" : "Sold"; }
  catch (err) { b.textContent = "Couldn't sell"; b.title = err.message || String(err); setTimeout(() => { b.disabled = false; b.textContent = `Sell ${sol(priceOf(b.dataset.sell).sell)} SOL`; }, 2500); }
});

const closeReveal = () => { try { $("#reveal").close(); } catch { $("#reveal").removeAttribute("open"); } };
$("#closeReveal").addEventListener("click", closeReveal);
$("#tryOn").addEventListener("click", () => { closeReveal(); window.dukStudio.tryOn(lastPull); document.querySelector("#closet").scrollIntoView({ behavior: calm ? "auto" : "smooth" }); });
$("#pullBtn").addEventListener("click", pull);
$("#crank").addEventListener("click", pull);

// ---------------------------------------------------------------- wallet, Gachis, closet
async function connect() {
  const p = provider();
  if (!p) { status("No Solana wallet found. Install Phantom or Solflare, then refresh."); document.querySelector("#closet").scrollIntoView(); return; }
  try {
    const r = await p.connect(); wallet = (r.publicKey || p.publicKey).toString();
    $("#connect").textContent = wallet.slice(0, 4) + "…" + wallet.slice(-4);
    const [own, cl] = await Promise.all([fetch(`/api/owned?wallet=${encodeURIComponent(wallet)}`).then(r => r.json()), fetch(`/api/closet?wallet=${encodeURIComponent(wallet)}`).then(r => r.json())]);
    mine = own.assets || [];
    window.gachiInv.clear(); window.gachiCloset.clear();
    for (const [id, n] of Object.entries(cl.inv || {})) setCount(id, n);
    drawPiece();
    $("#mine").innerHTML = mine.map((a, i) => `<button type="button" data-mine="${i}" aria-pressed="false">${esc(a.name)}</button>`).join("");
    status(mine.length ? "Pick which Gachi to dress." : "This wallet doesn't hold a Gachi yet. You can still pull packs.");
    drawTiers(); window.dukStudio.refresh(); refresh();
  } catch { status("Wallet connection was cancelled."); }
}
$("#mine").addEventListener("click", e => {
  const b = e.target.closest("[data-mine]"); if (!b) return;
  chosen = mine[+b.dataset.mine];
  for (const x of $("#mine").children) x.setAttribute("aria-pressed", x === b);
  if (chosen.original) window.dukStudio.load(chosen.cfg || chosen.original, chosen.original);
  status(`Dressing ${chosen.name}.`); refresh();
});

function refresh(ch, lk) {
  lk = lk || (window.dukStudio && window.dukStudio.locked ? window.dukStudio.locked() : []);
  ch = ch || (window.dukStudio ? window.dukStudio.changes() : []);
  const ready = !!(cfg.enabled && wallet && chosen);
  $("#price").textContent = ready ? (lk.length ? `${lk.length} locked piece${lk.length > 1 ? "s" : ""}` : "Free to save") : "Preview mode";
  $("#saveHint").textContent = !wallet ? "Connect your wallet to load your Gachis and your closet." :
    !cfg.enabled ? "Saving opens after mint. Pull demo packs and play until then." :
    !chosen ? "Pick a Gachi above to dress it." : lk.length ? "Pull packs to unlock the locked pieces, or swap them out." : "Saving updates your Gachi's art, animation and traits.";
  $("#saveBtn").disabled = !(ready && !lk.length && ch.length);
  $("#dlBtn").disabled = !ready;
  $("#dlHint").textContent = ready ? (ch.length ? "Downloads your Gachi as last saved. Save first to include these changes." : "A GLB with the full skeleton, your saved look, face and motion.")
    : "Holders can download their Gachi as a rigged 3D model (GLB) in its saved look, face and motion included.";
}
async function download3d() {
  const b = $("#dlBtn"); b.disabled = true;
  try {
    status("Sign the message in your wallet. It's free and doesn't send a transaction.");
    const n = await fetch(`/api/model/nonce?asset=${encodeURIComponent(chosen.id)}`).then(r => r.json());
    const signed = await provider().signMessage(new TextEncoder().encode(n.message), "utf8");
    const signature = btoa(String.fromCharCode(...(signed.signature || signed)));
    status("Building your 3D model…");
    const r = await post("/api/model", { asset: chosen.id, wallet, nonce: n.nonce, signature });
    if (r.error) throw new Error(r.error);
    const a = document.createElement("a"); a.href = r.url; a.download = r.filename || "gachi.glb"; document.body.append(a); a.click(); a.remove();
    status("Your 3D model is downloading.");
  } catch (e) { status("That download didn't work: " + (e.message || e)); }
  refresh();
}
window.dukStudio.onChange = refresh;

async function save() {
  const p = provider(); $("#saveBtn").disabled = true;
  try {
    status("Sign the message in your wallet. It's free and doesn't send a transaction.");
    const n = await fetch(`/api/equip/nonce?asset=${encodeURIComponent(chosen.id)}`).then(r => r.json());
    const signed = await p.signMessage(new TextEncoder().encode(n.message), "utf8");
    const sig = btoa(String.fromCharCode(...(signed.signature || signed)));
    status("Dressing your Gachi…");
    const config = window.dukStudio.config();
    const r = await fetch("/api/equip", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asset: chosen.id, wallet, nonce: n.nonce, signature: sig, config }) }).then(r => r.json());
    if (r.error) throw new Error(r.error);
    chosen.cfg = config; window.dukStudio.load(config, chosen.original);
    status(r.updated ? "Saved. Marketplaces can take a few minutes to show the new look." : "Saved your look (test mode: the NFT itself wasn't updated).");
  } catch (e) { status("That didn't save: " + (e.message || e)); }
  refresh();
}
$("#connect").addEventListener("click", connect);
$("#saveBtn").addEventListener("click", save);
$("#dlBtn").addEventListener("click", download3d);

// ---------------------------------------------------------------- boot
Promise.all([fetch("/api/config").then(r => r.json()).catch(() => null), fetch("w/items.json").then(r => r.json())]).then(([c, items]) => {
  IT = items; IT.byId = new Map(IT.items.map(i => [i.id, i]));
  cfg = c && c.packs && c.packs.length ? c : { enabled: false, packs: IT.packs };
  market = cfg.market || (IT.market ? { ...IT.market, buy: false, sell: false } : null);
  $("#nItems").textContent = `${IT.items.length} items to collect`;
  drawDome(); drawTiers(); drawOdds(); refresh();
});
})();
