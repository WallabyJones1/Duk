// GACHI: pack shelf, tear-and-flip card opening, Gachi Drops + jackpot, wallet + closet, free signed equip.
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
const lockN = new Map();                         // closet-only copies (free packs) per piece
if (calm) for (const [sel, still] of [[".waver", "img/wave_still.webp"], [".peeker", "img/peek_still.webp"]]) { const el = $(sel); if (el) el.src = still; }          // piece id -> copies owned
const setCount = (id, n) => { if (n > 0) { window.gachiInv.set(id, n); window.gachiCloset.add(id); } else { window.gachiInv.delete(id); window.gachiCloset.delete(id); } };
const sol = l => (l / 1e9).toFixed(5).replace(/0+$/, "").replace(/\.$/, "");
const sellRate = () => market.sellRate || 1 - market.fee;
const priceOf = id => { const it = IT.byId.get(id), v = market.value[it.rarity], f = market.fee;
  return { buy: Math.round(v * (1 + f) * 1e9), sell: Math.round(v * sellRate() * 1e9) }; };
const post = (u, b) => fetch(u, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }).then(r => r.json());

// pay a server quote in SOL (transfer to the treasury + the quote's memo); returns the confirmed signature
async function payQuote(q, note) {
  const W3 = window.solanaWeb3, prov = provider();
  const conn = new W3.Connection(cfg.rpc, "confirmed"), from = new W3.PublicKey(wallet);
  // the jackpot's share goes straight to the jackpot wallet in the same transaction
  const pot = q.jackpot && q.jackpot.lamports ? q.jackpot.lamports : 0;
  const tx = new W3.Transaction().add(W3.SystemProgram.transfer({ fromPubkey: from, toPubkey: new W3.PublicKey(q.treasury), lamports: q.lamports - pot }));
  if (pot) tx.add(W3.SystemProgram.transfer({ fromPubkey: from, toPubkey: new W3.PublicKey(q.jackpot.to), lamports: pot }));
  tx.add(new W3.TransactionInstruction({ keys: [], programId: new W3.PublicKey(MEMO), data: new TextEncoder().encode(q.memo) }));
  tx.feePayer = from; tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
  note("Approve the payment in your wallet.");
  const { signature } = await prov.signAndSendTransaction(tx);
  note("Confirming…");
  await conn.confirmTransaction(signature, "confirmed");
  return signature;
}
const provider = () => window.phantom?.solana || window.solflare || window.solana || null;
const status = t => { $("#status").textContent = t; };

// ---------------------------------------------------------------- packs
const GROUPS = () => [["Win a Gachi", gachiPacks()], ["Item packs", cfg.packs]];
const gachiPacks = () => (cfg.gachi && cfg.gachi.packs) || IT.gachiPacks || [];
const packOf = k => gachiPacks().find(p => p.key === k) || cfg.packs.find(p => p.key === k);
const isDrop = p => p && p.kind === "gachi";
const liveFor = p => cfg.enabled && wallet && (!isDrop(p) || (cfg.gachi && cfg.gachi.on));
const KIND = { outfit: "Outfit", eyes: "Eyes", hair: "Hair", mask: "Mask", headgear: "Headgear", tint: "Dye", expr: "Face", motion: "Motion", pose: "Pose", bg: "Background", fx: "Effect" };
let JPOT = { on: false, lamports: 0, perSol: 0.01 };

// ---- the hero: a sliding shelf of packs (Gachi Drops first, then item packs)
const allPacks = () => [...gachiPacks(), ...cfg.packs];
let railI = -1;
function drawTiers() {
  const all = allPacks();
  if (railI < 0) railI = Math.max(0, all.findIndex(p => p.key === "drop"));
  $("#track").innerHTML = all.map((p, i) => `<button type="button" class="slot" data-i="${i}" aria-label="${esc(p.name)}${/pack|drop/i.test(p.name) ? "" : " pack"}, ${p.sol} SOL">` +
    `<img src="img/pack_${p.key}.webp" alt="" width="600" height="920" ${Math.abs(i - railI) > 2 ? 'loading="lazy"' : ""} decoding="async"><i class="shine" aria-hidden="true"></i></button>`).join("");
  place(); drawJackpot();
}
function place(drag = 0) {
  const all = allPacks(), p = all[railI];
  [...$("#track").children].forEach((el, i) => {
    const d = i - railI + drag, a = Math.abs(d);
    el.style.setProperty("--x", (d * 58).toFixed(1)); el.style.setProperty("--s", Math.max(.5, 1 - a * .2).toFixed(3));
    el.style.setProperty("--ry", `${Math.max(-40, Math.min(40, -d * 22))}deg`); el.style.setProperty("--z", `${-a * 60}px`);
    el.style.setProperty("--o", a > 2.6 ? 0 : (1 - a * .22).toFixed(2)); el.style.setProperty("--zi", 20 - Math.round(a * 2));
    el.classList.toggle("on", i === railI && !drag); el.tabIndex = i === railI ? 0 : -1; el.setAttribute("aria-hidden", a > 2.6);
  });
  if (drag) return;
  const live = liveFor(p), drop = isDrop(p), g = cfg.gachi;
  const facts = drop ? `<li>${p.nft}% Gachi NFT</li><li>${p.refund}% SOL back</li><li>${p.cards} cards</li>` +
      (g && g.left != null ? `<li>${g.left} of ${g.supply} Gachis left</li>` : "")
    : `<li>${p.cards} cards</li><li>Last card ${p.floor.toLowerCase()} or better</li>`;
  $("#railInfo").innerHTML = `<h2>${esc(p.name)}${/pack|drop/i.test(p.name) ? "" : " pack"}</h2><p class="price">${p.sol} SOL</p><ul>${facts}</ul>` +
    `<button type="button" class="btn hot" data-open="${p.key}">${live ? `Open for ${p.sol} SOL` : "Open a demo pack"}</button>` +
    `<div class="dots">${all.map((q, i) => `<button type="button" data-go="${i}" aria-label="${esc(q.name)}" ${i === railI ? 'aria-current="true"' : ""}></button>`).join("")}</div>`;
  $("#tabDrops").setAttribute("aria-selected", drop); $("#tabItems").setAttribute("aria-selected", !drop);
  const free = g && g.free;
  $("#codeRow").hidden = !(free && g.on && p.key === free.pack);
  if (free) $("#codeBtn").textContent = `Open free (${free.fee} SOL fee)`;
}
const go = i => { const n = allPacks().length; railI = (i + n) % n; place(); };
$("#railPrev").addEventListener("click", () => go(railI - 1));
$("#railNext").addEventListener("click", () => go(railI + 1));
$("#rail").addEventListener("click", e => {
  const d = e.target.closest("[data-go]"); if (d) return go(+d.dataset.go);
  const j = e.target.closest("[data-jump]"); if (j) return go(allPacks().findIndex(p => p.key === j.dataset.jump));
  const sl = e.target.closest(".slot"); if (sl && !moved) { +sl.dataset.i === railI ? pull(allPacks()[railI].key) : go(+sl.dataset.i); }
});
$("#rail").addEventListener("keydown", e => { if (e.key === "ArrowLeft") { e.preventDefault(); go(railI - 1); } if (e.key === "ArrowRight") { e.preventDefault(); go(railI + 1); } });
// swipe / drag the shelf
let dragX = null, moved = false;
$("#track").addEventListener("pointerdown", e => { dragX = e.clientX; moved = false; });
window.addEventListener("pointermove", e => {
  if (dragX == null) return;
  const dx = e.clientX - dragX, w = $("#track").getBoundingClientRect().width * .3;
  if (Math.abs(dx) > 6) { moved = true; $("#track").classList.add("drag"); place(-dx / w); }
  const on = $("#track .slot.on"); if (on) { const r = on.getBoundingClientRect(); on.style.setProperty("--sx", `${(e.clientX - r.left) / r.width * 100}%`); }
});
window.addEventListener("pointerup", e => {
  if (dragX == null) return;
  const dx = e.clientX - dragX, w = $("#track").getBoundingClientRect().width * .3; dragX = null;
  $("#track").classList.remove("drag");
  if (moved) go(railI - Math.round(dx / w)); setTimeout(() => { moved = false; }, 0);
});
$("#track").addEventListener("pointermove", e => { const on = e.target.closest(".slot.on"); if (!on || dragX != null) return;
  const r = on.getBoundingClientRect(); on.style.setProperty("--sx", `${(e.clientX - r.left) / r.width * 100}%`); });
function drawJackpot() {
  const all = allPacks().slice().sort((a, b) => b.sol - a.sol), per = JPOT.perSol || .01;
  $("#jpOdds").innerHTML = all.map(p => `<li>${esc(p.name)} <b>1 in ${Math.round(1 / (p.sol * per)).toLocaleString()}</b></li>`).join("");
  const lam = JPOT.on ? JPOT.lamports : 5e8, txt = (lam / 1e9).toFixed(lam >= 1e10 ? 1 : 2);
  $("#jpAmt").textContent = txt; $("#jpPillAmt").textContent = `${txt} SOL`;
  $("#jpSub").textContent = (JPOT.on ? "" : "Starts at 0.5 SOL on launch. ") + "5% of every payment goes into the pot, and any pack you open can hit it. The winner takes 90%." +
    (JPOT.on && JPOT.last ? ` Last hit: ${sol(JPOT.last.lamports)} SOL.` : "");
}
function drawOdds() {
  const row = (o, i) => `<li><span><i style="--g:${RV[i]}"></i>${IT.rarities[i]}</span><span>${o}%</span></li>`;
  const hitRows = p => p.hit.map((o, i) => o ? row(o, i) : "").join("");
  const jp = p => JPOT.on ? `<p class="g">Jackpot chance: 1 in ${Math.round(1 / (p.sol * JPOT.perSol)).toLocaleString()}.</p>` : "";
  $("#oddsGrid").innerHTML = [...gachiPacks(), ...cfg.packs].map(p => `<article class="pk"><header><img class="pkimg" src="img/pack_${p.key}.webp" alt="" loading="lazy"><h3>${esc(p.name)}</h3></header>` +
    `<p class="meta">${p.sol} SOL, ${p.cards} cards</p>` +
    (isDrop(p) ? `<p class="meta">Last card: Gachi NFT ${p.nft}%, SOL back ${p.refund}%, otherwise:</p><ul>${hitRows(p)}</ul>`
               : `<p class="meta">Last card:</p><ul>${hitRows(p)}</ul>`) +
    `<p class="meta" style="margin-top:10px">Other cards:</p><ul>${p.filler.map((o, i) => o ? row(o, i) : "").join("")}</ul>${jp(p)}</article>`).join("") +
    (cfg.gachi && cfg.gachi.free ? `<article class="pk"><header><img class="pkimg" src="img/pack_${cfg.gachi.free.pack}.webp" alt="" loading="lazy"><h3>Free community pack</h3></header>` +
      `<p class="meta">${cfg.gachi.free.fee} SOL fee with a code</p><p class="meta">Last card: Gachi NFT ${cfg.gachi.free.nft}%, fee back ${cfg.gachi.free.refund}%, otherwise as a Spark Drop.</p>` +
      `<p class="g">Pieces from free packs can be worn but not sold back.</p></article>` : "");
  if (market) $("#market").innerHTML = IT.rarities.map((r, i) => { const v = market.value[r], f = market.fee;
    return `<div style="--g:${RV[i]}"><b>${r}</b><span><i>Sell back</i>${sol(Math.round(v * sellRate() * 1e9))} SOL</span><span><i>Buy</i>${sol(Math.round(v * (1 + f) * 1e9))} SOL</span></div>`; }).join("");
}
document.addEventListener("click", e => { const b = e.target.closest("[data-open]"); if (b) pull(b.dataset.open); });
$("#codeRow").addEventListener("submit", e => { e.preventDefault(); const f = cfg.gachi && cfg.gachi.free; if (f) pull(f.pack, $("#code").value.trim()); });
async function jackpotTick() {
  try { const j = await fetch("/api/jackpot").then(r => r.json()); JPOT = { ...JPOT, ...j }; } catch {}
  drawJackpot();
}

// ---------------------------------------------------------------- pulling
const pickR = odds => { const t = odds.reduce((a, b) => a + b, 0); let x = Math.random() * t;
  for (let i = 0; i < odds.length; i++) if ((x -= odds[i]) < 0) return IT.rarities[i]; return IT.rarities[4]; };
const pickI = r => { const pool = IT.items.filter(i => i.rarity === r); const it = pool[Math.floor(Math.random() * pool.length)]; return { id: it.id, dupe: window.gachiCloset.has(it.id) }; };
function demoRoll(p) {     // same rules as the server, for the pre-launch demo
  const rank = g => IT.rarities.indexOf(IT.byId.get(g.id).rarity);
  const fill = []; for (let k = 0; k < p.cards - 1; k++) fill.push(pickI(pickR(p.filler)));
  fill.sort((a, b) => rank(a) - rank(b));
  let outcome = "item";
  if (isDrop(p)) { const x = Math.random() * 100; outcome = x < p.nft ? "nft" : x < p.nft + p.refund ? "refund" : "item"; }
  const out = { items: outcome === "item" ? [...fill, pickI(pickR(p.hit))] : fill, outcome };
  if (outcome === "nft") { const idx = Math.floor(Math.random() * 500); out.nft = { idx, name: `Gachi #${idx + 1}`, thumb: `s/${idx}.webp` }; }      // demo: the silhouette (art is revealed only on a real mint)
  if (outcome === "refund") out.refund = { lamports: Math.round(p.sol * 1e9) };
  if (Math.random() < p.sol * (JPOT.perSol || .01)) out.jackpot = { lamports: JPOT.lamports || 5e8 };
  return out;
}

let busyPull = false;
async function pull(key, code = "") {
  if (busyPull) return; busyPull = true; tier = key || tier;
  const p = packOf(tier); $("#pullNote").textContent = "";
  try {
    let r, demo = !liveFor(p);
    if (demo) r = demoRoll(p);
    else {
      $("#pullNote").textContent = "Getting your pack ready…";
      const q = await post("/api/pack/quote", { wallet, pack: p.key, code: code || undefined });
      if (q.error) throw new Error(q.error);
      const signature = await payQuote(q, t => { $("#pullNote").textContent = t; });
      $("#pullNote").textContent = "Sealing your pack…";
      r = await post("/api/pack/open", { wallet, signature, nonce: q.nonce });
      if (r.error) throw new Error(r.error);
    }
    for (const g of r.items) { setCount(g.id, g.count || (window.gachiInv.get(g.id) || 0) + 1); if (g.locked) lockN.set(g.id, (lockN.get(g.id) || 0) + 1); }
    drawPiece();
    lastPull = r.items.map(g => g.id);
    $("#pullNote").textContent = demo ? "Demo pack: just for fun until packs open. The pieces are unlocked in the closet for this visit." : "Added to your closet.";
    await openStage(p, r, demo);
    window.dukStudio && window.dukStudio.refresh();
    jackpotTick();
  } catch (e) { $("#pullNote").textContent = "That pack didn't open: " + (e.message || e); document.querySelector("#pullNote").scrollIntoView({ block: "nearest" }); }
  busyPull = false;
}

// ---------------------------------------------------------------- the opening: tear, then flip the cards one by one
const TEAR = 8.4;                     // % from the top: the dashed tear line on the wrapper
const zig = (y, n = 26, a = .9) => Array.from({ length: n + 1 }, (_, i) => `${(i / n * 100).toFixed(2)}% ${(y + (i % 2 ? a : -a)).toFixed(2)}%`);
const TOP_CLIP = `polygon(0 0,100% 0,${zig(TEAR).reverse().join(",")})`, BODY_CLIP = `polygon(${zig(TEAR).join(",")},100% 100%,0 100%)`;
let OP = null;

function cardHTML(c, i) {
  if (c.type === "nft") return `<div class="tc nft" style="--g:#ffc400;--i:${i}"><div class="tc-in"><div class="tc-back"></div><div class="tc-front">` +
    `<header><span class="nm">${esc(c.name)}</span><span class="gem">★★★★★</span></header><div class="art full"><img src="${esc(c.thumb)}" alt="${esc(c.name)}"></div>` +
    `<footer><span>${c.demo ? "Revealed on a real pull" : "Gachi NFT"}</span><span class="rar">${c.pending ? "Minting…" : c.demo ? "Demo" : "Yours"}</span></footer><i class="holo"></i><i class="sparkle"></i></div></div></div>`;
  if (c.type === "refund") return `<div class="tc refund" style="--g:#2ee59d;--i:${i}"><div class="tc-in"><div class="tc-back"></div><div class="tc-front">` +
    `<header><span class="nm">SOL back</span></header><div class="art bigtext">${sol(c.lamports)}<small>SOL</small></div>` +
    `<footer><span>${c.pending ? "On its way" : c.demo ? "Demo" : "Sent to your wallet"}</span></footer><i class="holo"></i></div></div></div>`;
  if (c.type === "jackpot") return `<div class="tc jp" style="--g:#ff4fb8;--i:${i}"><div class="tc-in"><div class="tc-back"></div><div class="tc-front">` +
    `<header><span class="nm">JACKPOT</span><span class="gem">★★★★★</span></header><div class="art bigtext">${sol(c.lamports)}<small>SOL</small></div>` +
    `<footer><span>${c.pending ? "On its way" : c.demo ? "Demo" : "Sent to your wallet"}</span></footer><i class="holo"></i><i class="sparkle"></i></div></div></div>`;
  const it = IT.byId.get(c.id), r = IT.rarities.indexOf(it.rarity), no = IT.items.indexOf(it) + 1;
  const src = it.thumb && it.thumb.startsWith("w/p/") ? it.thumb.replace("w/p/", "w/f/") : it.thumb;
  const art = src ? `<div class="art"><img src="${esc(src)}" alt=""></div>` : `<div class="art bigtext" style="font-size:calc(var(--cw) * .085)">${esc(it.label)}</div>`;
  return `<div class="tc r${r}" style="--g:${RV[r]};--i:${i}"><div class="tc-in"><div class="tc-back"></div><div class="tc-front">` +
    `<header><span class="nm${it.label.length > 15 ? " long" : ""}">${esc(it.label.replace(/ (eyes|loop|face|pose|dye)$/, ""))}</span><span class="gem">${"★".repeat(r + 1)}</span></header>${art}` +
    `<footer><span>${KIND[it.kind] || it.kind}</span><span class="rar">${it.rarity}</span><span class="no">${String(no).padStart(3, "0")}/${IT.items.length}</span></footer>` +
    `<i class="holo"></i><i class="sparkle"></i></div></div></div>`;
}
const rankOf = c => c.type === "item" ? IT.rarities.indexOf(IT.byId.get(c.id).rarity) : 5;

function openStage(p, r, demo) {
  return new Promise(done => {
    const cards = r.items.map(g => ({ type: "item", ...g }));
    if (r.nft) cards.push({ type: "nft", ...r.nft, demo });
    if (r.refund) cards.push({ type: "refund", ...r.refund, demo });
    if (r.jackpot) cards.push({ type: "jackpot", ...r.jackpot, demo });
    OP = { p, r, demo, cards, i: 0, flipped: false, done, busy: false };
    const op = $("#op"), pk = $("#opPack"), deck = $("#deck");
    op.style.setProperty("--glow", isDrop(p) ? "#ffc400" : p.color);
    $("#revealTitle").textContent = `${p.name}${/pack|drop/i.test(p.name) ? "" : " pack"}${demo ? " (demo)" : ""}`;
    $("#opBody").src = $("#opTopImg").src = `img/pack_${p.key}.webp`;
    pk.querySelector(".top").style.clipPath = TOP_CLIP; pk.querySelector(".body").style.clipPath = BODY_CLIP;
    pk.className = "opPack"; pk.hidden = false; pk.style.setProperty("--p", 0);
    deck.innerHTML = cards.map(cardHTML).join(""); deck.className = "deck"; deck.removeAttribute("tabindex");
    [...deck.children].forEach((el, k) => { el.style.zIndex = cards.length - k; el.classList.add("rise"); });
    for (const c of cards) if (c.type === "item") { const it = IT.byId.get(c.id); if (it.thumb) { const im = new Image(); im.src = it.thumb.replace("w/p/", "w/f/"); } }
    $("#cards").hidden = true; $("#doneBtns").hidden = true; $("#opBtns").hidden = false; $("#tearBtn").hidden = false; $("#skipBtn").hidden = true;
    $("#opCount").textContent = "";
    $("#opHint").textContent = "Swipe across the top to tear it open";
    const dlg = $("#reveal"); try { dlg.showModal(); } catch { dlg.setAttribute("open", ""); }
    pk.focus();
  });
}

// drag along the tear line; let go past halfway and it rips
(() => {
  const pk = $("#opPack"); let start = null;
  pk.addEventListener("pointerdown", e => { if (!OP || pk.classList.contains("torn")) return; start = { x: e.clientX, w: pk.getBoundingClientRect().width }; pk.setPointerCapture(e.pointerId); pk.style.animationPlayState = "paused"; });
  pk.addEventListener("pointermove", e => {
    if (!start) return;
    const dx = e.clientX - start.x, p = Math.min(1, Math.abs(dx) / (start.w * .85));
    pk.style.setProperty("--p", p.toFixed(3)); pk.style.setProperty("--dir", dx < 0 ? 1 : -1);
    pk.style.setProperty("--hinge", dx < 0 ? "0%" : "100%"); pk.style.setProperty("--tl", dx < 0 ? `${(1 - p) * 100}%` : "0");
  });
  const up = () => { if (!start) return; start = null; pk.style.animationPlayState = "";
    if (+pk.style.getPropertyValue("--p") > .5) tear(); else pk.style.setProperty("--p", 0); };
  pk.addEventListener("pointerup", up); pk.addEventListener("pointercancel", up);
  pk.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); autoTear(); } });
})();
function autoTear() {
  const pk = $("#opPack"); if (!OP || pk.classList.contains("torn")) return;
  if (calm) return tear();
  pk.style.setProperty("--dir", -1); pk.style.setProperty("--hinge", "100%"); pk.style.setProperty("--tl", "0");
  const t0 = performance.now(), step = t => { const p = Math.min(1, (t - t0) / 520); pk.style.setProperty("--p", p.toFixed(3)); p < 1 ? requestAnimationFrame(step) : tear(); };
  requestAnimationFrame(step);
}
async function tear() {
  const pk = $("#opPack"), deck = $("#deck"); if (pk.classList.contains("torn")) return;
  pk.classList.add("torn"); $("#tearBtn").hidden = true; $("#opHint").textContent = "";
  await wait(380);
  pk.classList.add("shake"); await wait(260);
  [...deck.children].reverse().forEach((el, k) => setTimeout(() => el.classList.replace("rise", "next"), calm ? 0 : k * 60));
  pk.classList.add("out");
  await wait(650);
  pk.hidden = true; deck.classList.add("live"); deck.tabIndex = 0; deck.focus();
  $("#skipBtn").hidden = false; count(); $("#opHint").textContent = "Tap the card to flip it";
}
const count = () => { $("#opCount").textContent = OP && OP.i < OP.cards.length ? `Card ${OP.i + 1} of ${OP.cards.length}` : ""; };

function burst(color, n) {
  if (calm) return;
  const f = $("#flash"); f.style.setProperty("--g", color); f.classList.remove("go"); void f.offsetWidth; f.classList.add("go");
  const cols = [color, "#fff", "#ffc400", "#ff4fb8", "#29b6ff"];
  for (let k = 0; k < n; k++) {
    const d = document.createElement("i"); d.className = "confetti"; const a = Math.random() * 6.283, s = 160 + Math.random() * 380;
    d.style.cssText = `background:${cols[k % cols.length]};--x:${Math.cos(a) * s}px;--y:${Math.sin(a) * s - 120}px;--r:${Math.random() * 720 - 360}deg`;
    $("#op").append(d); setTimeout(() => d.remove(), 1700);
  }
}
async function tap() {
  if (!OP || OP.busy || !$("#deck").classList.contains("live")) return;
  OP.busy = true;
  const el = $("#deck").children[OP.i], c = OP.cards[OP.i], rk = rankOf(c);
  if (!OP.flipped) {
    if (rk >= 2) { el.classList.add("charge"); await wait(rk >= 3 ? 700 : 420); el.classList.remove("charge"); }
    el.classList.add("flip"); OP.flipped = true;
    if (rk >= 3) burst(c.type === "item" ? RV[rk] : c.type === "refund" ? "#2ee59d" : "#ffc400", rk >= 4 ? 70 : 34);
    $("#opHint").textContent = c.type === "nft" ? "A GACHI! It's yours." : c.type === "jackpot" ? "JACKPOT!" : c.type === "refund" ? "Your SOL is coming back." :
      OP.i === OP.cards.length - 1 ? "That's the last card" : "Tap for the next card";
    await wait(calm ? 0 : 520);
  } else {
    el.classList.add("gone"); OP.flipped = false; OP.i++; count();
    await wait(calm ? 0 : 260);
    if (OP.i >= OP.cards.length) summary();
    else $("#opHint").textContent = "Tap the card to flip it";
  }
  OP.busy = false;
}
$("#deck").addEventListener("click", tap);
$("#deck").addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); tap(); } });
$("#deck").addEventListener("pointermove", e => {      // holo cards catch the light as you move
  const el = e.target.closest(".tc.flip"); if (!el) return;
  const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  el.style.setProperty("--ry", `${(x - .5) * 16}deg`); el.style.setProperty("--rx", `${(.5 - y) * 12}deg`);
  el.style.setProperty("--mx", `${x * 100}%`); el.style.setProperty("--my", `${y * 100}%`);
});
$("#tearBtn").addEventListener("click", autoTear);
$("#skipBtn").addEventListener("click", () => { if (OP) summary(); });

function summary() {
  const best = Math.max(...OP.cards.map(rankOf)), live = !OP.demo && market && market.sell;
  $("#deck").classList.remove("live"); $("#deck").innerHTML = ""; $("#opCount").textContent = "";
  $("#opBtns").hidden = true; $("#doneBtns").hidden = false;
  $("#cards").innerHTML = OP.cards.map((c, i) => `<div class="cell">${cardHTML(c, i).replace('class="tc ', 'class="tc flip ')}` +
    (c.type === "item" && live ? (c.locked ? `<span class="lockd">Free pack: wear only</span>` : `<button type="button" class="mini" data-sell="${esc(c.id)}">Sell ${sol(priceOf(c.id).sell)} SOL</button>`) : "") + `</div>`).join("");
  $("#cards").hidden = false;
  $("#opHint").textContent = OP.cards.some(c => c.type === "jackpot") ? "You hit the jackpot!" : OP.cards.some(c => c.type === "nft") ? "You pulled a Gachi!" :
    best === 4 ? "Legendary pull!" : best === 3 ? "Epic pull!" : best === 2 ? "Rare pull!" : "Nice pull!";
  $("#tryOn").focus();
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
  const sellable = n - (lockN.get(focus) || 0);
  $("#pcSell").textContent = `Sell ${sol(pr.sell)} SOL`; $("#pcSell").disabled = !(market.sell && live && sellable > 0);
  $("#pcHint").textContent = !market.buy ? "Buying and instant selling open with packs." : !live ? "Connect your wallet to buy or sell." : n > 0 && sellable < 1 ? "Pieces from free packs can be worn but not sold back." : "";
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

const closeReveal = () => { try { $("#reveal").close(); } catch { $("#reveal").removeAttribute("open"); }
  if (OP) { const d = OP.done; OP = null; d(); } };
$("#closeReveal").addEventListener("click", closeReveal);
$("#opClose").addEventListener("click", closeReveal);
$("#reveal").addEventListener("cancel", e => { e.preventDefault(); closeReveal(); });
$("#again").addEventListener("click", () => { closeReveal(); setTimeout(() => pull(tier), 50); });
$("#tryOn").addEventListener("click", () => { closeReveal(); window.dukStudio.tryOn(lastPull); document.querySelector("#closet").scrollIntoView({ behavior: calm ? "auto" : "smooth" }); });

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
    lockN.clear(); for (const [id, n] of Object.entries(cl.lock || {})) lockN.set(id, n);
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
  $("#dlHint").textContent = ready ? (ch.length ? "Downloads your Gachi as last saved. Save first to include these changes." : "A GLB with the full skeleton and your saved look, face, pose and motion.")
    : "Holders can download their Gachi as a rigged 3D model (GLB) in its saved look, with face, pose and motion included.";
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
  const ni = $("#nItems"); if (ni) ni.textContent = `${IT.items.length} items to collect`;
  tier = "drop"; drawTiers(); drawOdds(); refresh();
  jackpotTick().then(drawOdds); setInterval(jackpotTick, 30e3);
});
})();
