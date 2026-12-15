// The collection, kept secret: every Gachi shows as a blacked-out silhouette until someone pulls it from a Gachi Drop.
(() => {
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let data = [], minted = new Set(), all = false, n = 120, show = "all";

function draw() {
  const L = data.filter(t => show === "all" || (show === "minted") === (all || minted.has(t.id)));
  const m = all ? data.length : minted.size;
  $("#count").textContent = `${m} of ${data.length} Gachis revealed.` + (show !== "all" ? ` Showing ${L.length}.` : "");
  $("#grid").innerHTML = L.slice(0, n).map(t => { const r = all || minted.has(t.id);
    return `<figure class="gcard${r ? "" : " hidden"}"><img class="pic" src="${r ? `api/reveal/${t.id}.webp` : `s/${t.id}.webp`}" width="384" height="384" loading="lazy" decoding="async" alt="${r ? esc(t.name) : `${esc(t.name)}, not revealed yet`}">` +
      `<figcaption><b>${esc(t.name)}</b>${r ? "Minted" : "Unrevealed"}</figcaption></figure>`; }).join("") +
    (L.length > n ? `<button type="button" class="btn more" id="more">Show more</button>` : "");
}
$("#grid").addEventListener("click", e => { if (e.target.id === "more") { n += 120; draw(); } });
$("#gShow").addEventListener("change", e => { show = e.target.value; n = 120; draw(); });
Promise.all([fetch("data.json").then(r => r.json()), fetch("/api/minted").then(r => r.json()).catch(() => ({ minted: [] }))]).then(([d, m]) => {
  data = d; minted = new Set(m.minted || []); all = !!m.all; draw();
}).catch(() => { $("#count").textContent = "The collection couldn't load. Refresh to try again."; });
})();
