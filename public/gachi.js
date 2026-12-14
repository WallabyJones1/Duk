// GACHI: pack machine, capsule reveal, wallet + closet, free signed equip.
(() => {
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const RV = ["var(--r0)", "var(--r1)", "var(--r2)", "var(--r3)", "var(--r4)"];
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const wait = ms => new Promise(r => setTimeout(r, calm ? 0 : ms));
let cfg = { enabled: false, packs: [] }, IT = null, wallet = null, mine = [], chosen = null, tier = "street", lastPull = [];
window.gachiCloset = new Set();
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
      const W3 = window.solanaWeb3, prov = provider();
      $("#pullNote").textContent = "Getting your pack ready…";
      const q = await fetch("/api/pack/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, pack: tier }) }).then(r => r.json());
      if (q.error) throw new Error(q.error);
      const conn = new W3.Connection(cfg.rpc, "confirmed"), from = new W3.PublicKey(wallet);
      const tx = new W3.Transaction().add(
        W3.SystemProgram.transfer({ fromPubkey: from, toPubkey: new W3.PublicKey(q.treasury), lamports: q.lamports }),
        new W3.TransactionInstruction({ keys: [], programId: new W3.PublicKey(MEMO), data: new TextEncoder().encode(q.memo) }));
      tx.feePayer = from; tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
      $("#pullNote").textContent = "Approve the payment in your wallet.";
      const { signature } = await prov.signAndSendTransaction(tx);
      $("#pullNote").textContent = "Turning the crank…";
      await conn.confirmTransaction(signature, "confirmed");
      const r = await fetch("/api/pack/open", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet, signature, nonce: q.nonce }) }).then(r => r.json());
      if (r.error) throw new Error(r.error);
      got = r.items;
    }
    for (const g of got) window.gachiCloset.add(g.id);
    lastPull = got.map(g => g.id);
    await reveal(p, got, demo);
    window.dukStudio && window.dukStudio.refresh();
    $("#pullNote").textContent = demo ? "Demo pull: just for fun until packs open. Your items are unlocked in the closet for this visit." : "Added to your closet.";
  } catch (e) { $("#pullNote").textContent = "That pull didn't go through: " + (e.message || e); }
  $("#pullBtn").disabled = false;
}

async function reveal(p, got, demo) {
  const m = $("#machine");
  $("#dropTop").src = $("#capTop").src = `img/cap_${p.key}_top.webp`; $("#dropBot").src = $("#capBot").src = `img/cap_${p.key}_bot.webp`;
  m.classList.remove("drop-go"); void m.offsetWidth;
  m.classList.add("shake", "spin"); await wait(850); m.classList.add("drop-go"); await wait(650);
  m.classList.remove("shake", "spin", "drop-go");
  const rv = $("#rv"), dlg = $("#reveal");
  rv.className = "rv";
  $("#revealTitle").textContent = `${p.name} pack${demo ? " (demo)" : ""}`;
  $("#cards").innerHTML = got.map((g, i) => {
    const it = IT.byId.get(g.id), r = IT.rarities.indexOf(it.rarity);
    const pic = it.thumb ? `style="background-image:url('${it.thumb}')"` : "";
    return `<div class="card r${r}" style="--g:${RV[r]};transition-delay:${calm ? 0 : 150 + i * 160}ms"><div class="pic" ${pic}>${it.thumb ? "" : esc(it.label)}</div>` +
      `<div class="nm">${esc(it.label)}</div><span class="chip">${it.rarity}${g.dupe ? ", dupe" : ""}</span></div>`;
  }).join("");
  try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); }
  rv.classList.add("shake"); await wait(850);
  rv.classList.remove("shake"); rv.classList.add("open");
  const best = Math.max(...got.map(g => IT.rarities.indexOf(IT.byId.get(g.id).rarity)));
  await wait(300); $("#revealTitle").textContent = best === 4 ? "LEGENDARY!" : best === 3 ? "Epic pull!" : "Nice pull!";
}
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
    window.gachiCloset = new Set([...window.gachiCloset, ...(cl.items || [])]);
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

// ---------------------------------------------------------------- boot
Promise.all([fetch("/api/config").then(r => r.json()).catch(() => null), fetch("w/items.json").then(r => r.json())]).then(([c, items]) => {
  IT = items; IT.byId = new Map(IT.items.map(i => [i.id, i]));
  cfg = c && c.packs && c.packs.length ? c : { enabled: false, packs: IT.packs };
  $("#nItems").textContent = `${IT.items.length} items to collect`;
  drawDome(); drawTiers(); drawOdds(); refresh();
});
})();
