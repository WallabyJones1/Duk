// Wallet connect + paid save. Payment is a SOL transfer to the treasury with a memo the server checks.
// The server decides the fee and currency (/api/config), so a DUK token can be added later without changing this flow.
(() => {
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MEMO = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
let cfg = null, wallet = null, mine = [], chosen = null;
const status = t => { $("#status").textContent = t; };
const provider = () => window.phantom?.solana || window.solflare || window.solana || null;

function refresh(changes) {
  const ch = changes || (window.dukStudio ? window.dukStudio.changes() : []);
  if (cfg) $("#price").textContent = ch.length ? `Save for ${cfg.fee} ${cfg.currency}` : "Free to preview";
  $("#saveBtn").disabled = !(wallet && chosen && ch.length && cfg && cfg.enabled);
  if (cfg && !cfg.enabled) $("#saveHint").textContent = "Saving opens after mint. Until then, preview as much as you like.";
}
if (window.dukStudio) window.dukStudio.onChange = refresh;

async function connect() {
  const p = provider();
  if (!p) { status("No Solana wallet found. Install Phantom or Solflare, then refresh."); return; }
  try {
    const r = await p.connect(); wallet = (r.publicKey || p.publicKey).toString();
    $("#connect").textContent = wallet.slice(0, 4) + "…" + wallet.slice(-4);
    status("Looking for your Dial-Up Kids…");
    const res = await fetch(`/api/owned?wallet=${encodeURIComponent(wallet)}`).then(r => r.json());
    mine = res.assets || [];
    $("#mine").innerHTML = mine.length ? mine.map((a, i) => `<button class="btn" type="button" data-mine="${i}">${esc(a.name)}</button>`).join("") : "";
    status(mine.length ? "Pick the Kid you want to restyle." : "This wallet doesn't hold a Dial-Up Kid yet.");
  } catch (e) { status("Wallet connection was cancelled."); }
  refresh();
}

$("#mine").addEventListener("click", e => {
  const b = e.target.closest("[data-mine]"); if (!b) return;
  chosen = mine[+b.dataset.mine];
  for (const x of $("#mine").children) x.setAttribute("aria-pressed", x === b);
  if (chosen.cfg && window.dukStudio) window.dukStudio.load(chosen.cfg);
  status(`Restyling ${chosen.name}. Make your changes, then save.`); refresh();
});

async function save() {
  if (!wallet || !chosen) return;
  const p = provider(), W3 = window.solanaWeb3;
  const config = window.dukStudio.config();
  $("#saveBtn").disabled = true;
  try {
    status("Getting a quote…");
    const q = await fetch("/api/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asset: chosen.id, wallet, config }) }).then(r => r.json());
    if (q.error) throw new Error(q.error);
    const conn = new W3.Connection(cfg.rpc, "confirmed");
    const from = new W3.PublicKey(wallet);
    const tx = new W3.Transaction().add(
      W3.SystemProgram.transfer({ fromPubkey: from, toPubkey: new W3.PublicKey(q.treasury), lamports: q.lamports }),
      new W3.TransactionInstruction({ keys: [], programId: new W3.PublicKey(MEMO), data: new TextEncoder().encode(q.memo) }));
    tx.feePayer = from; tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
    status("Approve the payment in your wallet…");
    const { signature } = await p.signAndSendTransaction(tx);
    status("Payment sent. Confirming and building your new Kid…");
    await conn.confirmTransaction(signature, "confirmed");
    const r = await fetch("/api/save", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ asset: chosen.id, wallet, signature, nonce: q.nonce }) }).then(r => r.json());
    if (r.error) throw new Error(r.error);
    status(r.updated ? "Saved! Your NFT now shows the new look. Marketplaces may take a few minutes to refresh." : "Saved your new look. (Test mode: the NFT itself wasn't updated.)");
    window.dukStudio.load(config);
  } catch (e) { status("That didn't go through: " + (e.message || e)); }
  refresh();
}

$("#connect").addEventListener("click", connect);
$("#saveBtn").addEventListener("click", save);
fetch("/api/config").then(r => r.json()).then(c => { cfg = c; refresh(); }).catch(() => { cfg = { enabled: false, fee: 0, currency: "SOL" }; refresh(); });
})();
