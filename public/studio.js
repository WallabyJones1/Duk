// DUK Studio: live, animated Dial-Up Kid customiser. Assembles a Kid from wardrobe layers on a canvas.
(() => {
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const W = 512;
const TINTS = {"Original": null, "Hot Pink": "#ff2f92", "Ice Cyan": "#2fd8ff", "Stealth Black": "#34343f", "Toxic Lime": "#9dff2f",
               "Ultra Violet": "#8a3cff", "Racing Red": "#ff3030", "Safety Orange": "#ff8a1a"};
const MOTIONS = [
  {key: "still", label: "Still"}, {key: "blink", label: "Blink"}, {key: "Wink", label: "Wink"}, {key: "Grin", label: "Smile"},
  {key: "Happy", label: "Laugh"}, {key: "Smug", label: "Smug"}, {key: "Side-Eye", label: "Side-eye"}, {key: "Shocked", label: "Shocked"},
  {key: "Angry", label: "Angry"}, {key: "Sad", label: "Sad"}, {key: "Sleepy", label: "Sleepy"}];
const EXPR_LABEL = {"Neutral": "Neutral", "Happy": "Laugh", "Grin": "Smile", "Wink": "Wink", "Angry": "Angry", "Sad": "Sad",
                    "Shocked": "Shocked", "Sleepy": "Sleepy", "Side-Eye": "Side-eye", "Smug": "Smug"};

let M = null, SC = null;                      // manifest, scene (backgrounds + fx)
const imgs = new Map();
const img = src => {
  if (!imgs.has(src)) imgs.set(src, new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }));
  return imgs.get(src);
};
const L = (c, n) => `w/p/${c}/${n}.webp`;
const off = (c, n) => M.chars[c] && M.chars[c].layers[n];

// ---------------------------------------------------------------- state
const S = { base: null, expr: "Neutral", eyes: null, outfit: null, hair: null, mask: null, headgear: null, tint: "Original",
            bg: null, fx: "None", motion: "blink" };
let original = null;                          // the Kid as minted (for the price summary)
const listeners = [];
const set = (k, v) => { S[k] = v; for (const f of listeners) f(); };

function defaultsFor(c) {
  const e = M.chars[c], has = n => !!e.layers[n];
  return { base: c, eyes: c, outfit: c, hair: has("hair") ? c : null, mask: has("mask") ? c : null, headgear: has("headgear") ? c : null, tint: "Original" };
}

// ---------------------------------------------------------------- drawing
const cv = document.createElement("canvas"); cv.width = cv.height = W;     // composed character
const sil = document.createElement("canvas"); sil.width = sil.height = W;  // outline + shadow (cached per parts)
const tmp = document.createElement("canvas"); tmp.width = tmp.height = W;
const tintCache = new Map();

async function layerImg(c, n) { const o = off(c, n); if (!o) return null; const i = await img(L(c, n)); return i && { i, x: o[0], y: o[1] }; }

async function tinted(c, hex) {
  const k = c + hex; if (tintCache.has(k)) return tintCache.get(k);
  const l = await layerImg(c, "headgear"); if (!l) return null;
  const t = document.createElement("canvas"); t.width = l.i.width; t.height = l.i.height;
  const g = t.getContext("2d"); g.drawImage(l.i, 0, 0);
  const d = g.getImageData(0, 0, t.width, t.height), p = d.data;
  const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, srgb = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
  const T = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255));
  const lo = T.map(v => v * .10), hi = T.map(v => Math.min(1, v * 1.1 + .10));
  for (let i = 0; i < p.length; i += 4) {
    if (!p[i + 3]) continue;
    const bw = lin(p[i] / 255) * .2126 + lin(p[i + 1] / 255) * .7152 + lin(p[i + 2] / 255) * .0722;
    for (let k = 0; k < 3; k++) {
      const v = bw < .45 ? lo[k] + (T[k] - lo[k]) * Math.min(1, bw / .45) : T[k] + (hi[k] - T[k]) * Math.min(1, (bw - .45) / .55);
      p[i + k] = Math.round(Math.max(0, Math.min(1, srgb(v))) * 255);
    }
  }
  g.putImageData(d, 0, 0);
  const r = { i: t, x: l.x, y: l.y }; tintCache.set(k, r); return r;
}

// face at (expr, weight%): full layers at 0/100, else neutral layer with the in-between patch pasted over the face area
async function face(kind, c, expr, w) {
  if (expr === "Neutral" || w === 0) return [await layerImg(c, `${kind}_Neutral`)];
  if (w === 100 && expr !== "Blink") return [await layerImg(c, `${kind}_${expr}`)];
  const name = `${kind}_${expr}@${w}`;
  if (!M.chars[c].anim[name]) return [await layerImg(c, w >= 50 && expr !== "Blink" ? `${kind}_${expr}` : `${kind}_Neutral`)];
  const p = await img(L(c, `${kind}_${expr}_${w}`));
  return [await layerImg(c, `${kind}_Neutral`), p && { i: p, x: M.patch[2], y: M.patch[0], patch: true }];
}

function drawLayers(g, ls) {
  for (const l of ls) {
    if (!l) continue;
    if (l.patch) {
      // replace the patch area of what's under it on this sub-layer
      g.save(); g.beginPath(); g.rect(l.x, l.y, l.i.width, l.i.height); g.clip(); g.clearRect(l.x, l.y, l.i.width, l.i.height);
      g.drawImage(l.i, l.x, l.y); g.restore();
    } else g.drawImage(l.i, l.x, l.y);
  }
}

const sub = document.createElement("canvas"); sub.width = sub.height = W;
async function composeChar(fr) {
  const g = cv.getContext("2d"); g.clearRect(0, 0, W, W);
  const s = sub.getContext("2d");
  const parts = [];
  parts.push([await layerImg(S.outfit, "outfit")]);
  parts.push(await face("skin", S.base, fr.e, fr.w));
  parts.push(await face("eyes", S.eyes, fr.e, fr.w));
  if (S.hair && !S.headgear) parts.push([await layerImg(S.hair, "hair")]);
  if (S.mask) parts.push([await layerImg(S.mask, "mask")]);
  if (S.headgear) parts.push([S.tint !== "Original" && M.chars[S.headgear].cls === "bala" ? await tinted(S.headgear, TINTS[S.tint]) : await layerImg(S.headgear, "headgear")]);
  for (const ls of parts) { s.clearRect(0, 0, W, W); drawLayers(s, ls); g.drawImage(sub, 0, 0); }
}

let silKey = "";
function outline() {
  const k = [S.base, S.outfit, S.hair, S.mask, S.headgear].join("|");
  if (k === silKey) return; silKey = k;
  const t = tmp.getContext("2d"); t.clearRect(0, 0, W, W); t.drawImage(cv, 0, 0);
  t.globalCompositeOperation = "source-in"; t.fillStyle = "#fff"; t.fillRect(0, 0, W, W); t.globalCompositeOperation = "source-over";
  const o = sil.getContext("2d"); o.clearRect(0, 0, W, W);
  // soft drop shadow
  o.save(); o.filter = "blur(7px)"; o.globalAlpha = .35;
  for (let a = 0; a < 16; a++) o.drawImage(tmp, 7 + Math.cos(a / 16 * 6.283) * 5, 5 + Math.sin(a / 16 * 6.283) * 5);
  o.restore();
  o.save(); o.globalCompositeOperation = "source-in"; o.fillStyle = "#3c1446"; o.fillRect(0, 0, W, W); o.restore();
  for (let a = 0; a < 12; a++) o.drawImage(tmp, Math.cos(a / 12 * 6.283) * 1.1, Math.sin(a / 12 * 6.283) * 1.1);
}

function glitch(g, seed) {
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const d = g.getImageData(0, 0, W, W); const src = new Uint8ClampedArray(d.data);
  for (let k = 0; k < 9; k++) {
    const y = Math.floor(rnd() * 480), h = 4 + Math.floor(rnd() * 20), dx = Math.floor((rnd() - .5) * 60);
    for (let yy = y; yy < Math.min(W, y + h); yy++) for (let x = 0; x < W; x++) {
      const sx = (x - dx + W) % W, i = (yy * W + x) * 4, j = (yy * W + sx) * 4;
      d.data[i] = src[j]; d.data[i + 1] = src[j + 1]; d.data[i + 2] = src[j + 2];
    }
  }
  const c2 = new Uint8ClampedArray(d.data);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    d.data[i] = c2[(y * W + Math.max(0, x - 4)) * 4]; d.data[i + 2] = c2[(y * W + Math.min(W - 1, x + 4)) * 4 + 2];
  }
  g.putImageData(d, 0, 0);
}

async function render(target, fr) {
  await composeChar(fr); outline();
  const g = target.getContext("2d");
  const bg = await img(`w/p/_bg/${S.bg}.webp`); if (bg) g.drawImage(bg, 0, 0, W, W); else { g.fillStyle = "#2fa4a8"; g.fillRect(0, 0, W, W); }
  const fx = SC.fx.find(f => f.name === S.fx) || {};
  if (fx.behind) { const i = await img(`w/p/_fx/${fx.key}_behind.webp`); if (i) g.drawImage(i, 0, 0, W, W); }
  g.drawImage(sil, 0, 0); g.drawImage(cv, 0, 0);
  if (fx.front) { const i = await img(`w/p/_fx/${fx.key}_front.webp`); if (i) g.drawImage(i, 0, 0, W, W); }
  if (fx.post) glitch(g, 1234 + (fr.t | 0));
}

// ---------------------------------------------------------------- motion timeline (12 fps)
function timeline() {
  const rest = S.expr, seq = [];
  const hold = (e, w, n) => { for (let i = 0; i < n; i++) seq.push({ e, w }); };
  const ramp = (e, ws) => ws.forEach(w => seq.push({ e, w }));
  const restW = rest === "Neutral" ? 0 : 100;
  const helmet = S.headgear && M.chars[S.headgear].cls === "helmet";
  if (S.motion === "still" || helmet) { hold(rest, restW, 1); return seq; }
  if (S.motion === "blink") {
    if (rest !== "Neutral") { hold(rest, 100, 1); return seq; }
    hold("Neutral", 0, 30); ramp("Blink", [50, 100, 50]); hold("Neutral", 0, 18); ramp("Blink", [50, 100, 50]); return seq;
  }
  const X = S.motion;
  hold(rest, restW, 14);
  if (rest !== "Neutral") ramp(rest, [75, 50, 25]);
  if (X !== rest) { ramp(X, [25, 50, 75]); hold(X, 100, 18); ramp(X, [75, 50, 25]); }
  else hold(X, 100, 18);
  if (rest !== "Neutral") ramp(rest, [25, 50, 75]);
  return seq;
}

// ---------------------------------------------------------------- UI
const stage = $("#stage");
let seq = [{ e: "Neutral", w: 0 }], fi = 0, busy = false, dirty = true;
listeners.push(() => { seq = timeline(); fi = 0; dirty = true; ui(); });
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
setInterval(async () => {
  if (busy || !M) return;
  if (!dirty && seq.length < 2) return;
  if (still && !dirty) return;
  busy = true; dirty = false;
  const fr = seq[fi % seq.length]; fi++;
  try { await render(stage, { ...fr, t: fi }); } catch (e) { console.error(e); }
  busy = false;
}, 1000 / 12);

const TABS = [
  { k: "base", label: "Kid" }, { k: "outfit", label: "Outfit" }, { k: "eyes", label: "Eyes" }, { k: "hair", label: "Hair" },
  { k: "headgear", label: "Headgear" }, { k: "mask", label: "Mask" }, { k: "expr", label: "Face" }, { k: "motion", label: "Motion" },
  { k: "bg", label: "Background" }, { k: "fx", label: "FX" }];
let tab = "base";

function chip(key, val, label, thumb, on, extra = "") {
  return `<button type="button" class="opt${on ? " on" : ""}" data-k="${key}" data-v="${esc(val)}" aria-pressed="${on}" title="${esc(label)}">` +
    (thumb ? `<span class="th" style="background-image:url('${thumb}')${extra}"></span>` : "") + `<span class="lb">${esc(label)}</span></button>`;
}

function options() {
  const C = Object.values(M.chars);
  const nm = c => `${c.name} #${c.num}`;
  const none = (k) => chip(k, "", "None", null, !S[k]);
  switch (tab) {
    case "base": return C.map(c => chip("base", c.id, nm(c), L(c.id, "skin_Neutral"), S.base === c.id)).join("");
    case "outfit": return C.map(c => chip("outfit", c.id, nm(c), L(c.id, "outfit"), S.outfit === c.id)).join("");
    case "eyes": return C.filter(c => c.cls !== "helmet").map(c => chip("eyes", c.id, nm(c), L(c.id, "eyes_Neutral"), S.eyes === c.id, ";background-size:260%")).join("");
    case "hair": return none("hair") + C.filter(c => c.layers.hair).map(c => chip("hair", c.id, nm(c), L(c.id, "hair"), S.hair === c.id)).join("");
    case "mask": return none("mask") + C.filter(c => c.layers.mask).map(c => chip("mask", c.id, nm(c), L(c.id, "mask"), S.mask === c.id)).join("");
    case "headgear": {
      let h = none("headgear") + C.filter(c => c.layers.headgear).map(c => chip("headgear", c.id, nm(c) + (c.cls === "bala" ? " (balaclava)" : ""), L(c.id, "headgear"), S.headgear === c.id)).join("");
      if (S.headgear && M.chars[S.headgear].cls === "bala")
        h = `<div class="tints">${Object.entries(TINTS).map(([n, hx]) => `<button type="button" class="sw${S.tint === n ? " on" : ""}" data-k="tint" data-v="${esc(n)}" aria-pressed="${S.tint === n}" style="--c:${hx || "conic-gradient(#ccc,#666,#ccc)"}"><span>${esc(n)}</span></button>`).join("")}</div>` + h;
      return h;
    }
    case "expr": return M.exprs.map(e => chip("expr", e, EXPR_LABEL[e], null, S.expr === e)).join("");
    case "motion": return MOTIONS.map(m => chip("motion", m.key, m.label, null, S.motion === m.key)).join("");
    case "bg": return SC.backgrounds.map(b => chip("bg", b.key, `${b.name} · ${b.rarity}`, `w/p/_bg/${b.key}.webp`, S.bg === b.key)).join("");
    case "fx": return SC.fx.map(f => chip("fx", f.name, f.name, null, S.fx === f.name)).join("");
  }
}

function changes() {
  if (!original) return [];
  const names = { base: "Kid", outfit: "Outfit", eyes: "Eyes", hair: "Hair", mask: "Mask", headgear: "Headgear", tint: "Colour", expr: "Face", motion: "Motion", bg: "Background", fx: "FX" };
  return Object.keys(names).filter(k => (original[k] || null) !== (S[k] || null)).map(k => names[k]);
}

function ui() {
  $("#tabs").innerHTML = TABS.map(t => `<button type="button" role="tab" aria-selected="${tab === t.k}" data-tab="${t.k}">${t.label}</button>`).join("");
  $("#opts").innerHTML = options();
  const notes = [];
  if (S.headgear && S.hair) notes.push("Headgear covers the hair.");
  if (S.headgear && M.chars[S.headgear].cls === "helmet") notes.push("A full helmet hides the face, so Face and Motion don't show.");
  $("#note").textContent = notes.join(" ");
  const ch = changes();
  $("#changes").textContent = ch.length ? `Changed: ${ch.join(", ")}` : "No changes yet";
  window.dukStudio && window.dukStudio.onChange && window.dukStudio.onChange(ch);
}

document.addEventListener("click", e => {
  const t = e.target.closest("[data-tab]"); if (t) { tab = t.dataset.tab; ui(); return; }
  const o = e.target.closest("[data-k]");
  if (o && o.closest("#studio")) {
    const k = o.dataset.k, v = o.dataset.v || null;
    if (k === "base") { const d = defaultsFor(v); Object.assign(S, { base: v, eyes: d.eyes }); for (const f of listeners) f(); return; }
    if (k === "headgear" && (!v || M.chars[v].cls !== "bala")) S.tint = "Original";
    set(k, v);
  }
});

function randomise() {
  const C = Object.keys(M.chars), pick = a => a[Math.floor(Math.random() * a.length)];
  const withL = n => C.filter(c => M.chars[c].layers[n]);
  const base = pick(C);
  Object.assign(S, { base, eyes: pick(C.filter(c => M.chars[c].cls !== "helmet")), outfit: pick(C),
    hair: Math.random() < .8 ? pick(withL("hair")) : null, mask: Math.random() < .2 ? pick(withL("mask")) : null,
    headgear: Math.random() < .25 ? pick(withL("headgear")) : null, tint: "Original",
    expr: pick(M.exprs), motion: pick(MOTIONS).key, bg: pick(SC.backgrounds).key, fx: Math.random() < .5 ? "None" : pick(SC.fx).name });
  if (S.headgear && M.chars[S.headgear].cls === "bala") S.tint = pick(Object.keys(TINTS));
  for (const f of listeners) f();
}

async function boot() {
  [M, SC] = await Promise.all([fetch("w/manifest.json").then(r => r.json()), fetch("w/scene.json").then(r => r.json())]);
  const first = Object.keys(M.chars).includes("Cranberry-Broadside-2271") ? "Cranberry-Broadside-2271" : Object.keys(M.chars)[0];
  Object.assign(S, defaultsFor(first), { bg: "cyber_grid", fx: "None", motion: "Wink" });
  original = { ...S };
  $("#rand").addEventListener("click", randomise);
  $("#reset").addEventListener("click", () => { Object.assign(S, original); for (const f of listeners) f(); });
  for (const f of listeners) f();
}

window.dukStudio = {
  state: S, get manifest() { return M; },
  load(cfg) { Object.assign(S, cfg); original = { ...S }; for (const f of listeners) f(); },
  config() { return JSON.parse(JSON.stringify(S)); },
  changes,
};
boot().catch(e => { $("#note").textContent = "The studio couldn't load. Refresh to try again."; console.error(e); });
})();
