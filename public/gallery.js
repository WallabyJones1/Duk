// Gallery + trait bars for the 500 minted Kids (data.json + 10x10 sprite sheets).
(() => {
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sp = t => `background-image:url('sprites/s${Math.floor(t.id / 100)}.jpg');background-position:${(t.id % 10) * 100 / 9}% ${Math.floor((t.id % 100) / 10) * 100 / 9}%`;
const F = { fChar: "char", fHead: "head", fBg: "bg", fFx: "fx" };
let data = [], n = 120;

const list = () => data.filter(t => Object.entries(F).every(([id, k]) => !$("#" + id).value || t[k] === $("#" + id).value));
function draw() {
  const L = list();
  $("#count").textContent = L.length === data.length ? `Showing all ${data.length} Gachis.` : `${L.length} of ${data.length} Gachis match.`;
  $("#grid").innerHTML = L.slice(0, n).map(t => `<button type="button" data-id="${t.id}" aria-label="Open ${esc(t.name)} in the Studio"><span class="pic" style="${sp(t)}"></span>` +
    `<span class="cap"><b>${esc(t.name)}</b>${esc(t.char)}, ${esc(t.bg)}</span></button>`).join("") +
    (L.length > n ? `<button type="button" class="more" id="more">Show more Gachis</button>` : "");
}
function bars(el, counts) {
  const max = Math.max(...Object.values(counts));
  el.innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, v]) =>
    `<div class="row"><span>${esc(k)}</span><div class="track"><div class="fill" style="width:${v / max * 100}%"></div></div><b>${v}</b></div>`).join("");
}
$("#grid").addEventListener("click", e => {
  if (e.target.id === "more") { n += 120; draw(); return; }
  const b = e.target.closest("button[data-id]"); if (!b) return;
  const t = data[+b.dataset.id];
  // open the Kid in the Studio
  if (window.dukStudio && t.cfg) { window.dukStudio.load(t.cfg); document.querySelector("#studio").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
});
fetch("data.json").then(r => r.json()).then(d => {
  data = d;
  for (const [id, k] of Object.entries(F)) {
    const vals = [...new Set(data.map(t => t[k]))].sort();
    $("#" + id).innerHTML = '<option value="">All</option>' + vals.map(v => `<option>${esc(v)}</option>`).join("");
    $("#" + id).addEventListener("change", () => { n = 120; draw(); });
  }
  $("#fReset").addEventListener("click", () => { for (const id in F) $("#" + id).value = ""; n = 120; draw(); });
  const c = k => data.reduce((m, t) => (m[t[k]] = (m[t[k]] || 0) + 1, m), {});
  bars($("#tBg"), c("bg")); bars($("#tHead"), c("head")); bars($("#tFx"), c("fx"));
  draw();
}).catch(() => { $("#count").textContent = "The collection couldn't load. Refresh to try again."; });
})();
