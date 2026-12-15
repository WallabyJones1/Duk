// GACHI closet: live, animated Gachi customiser. Assembles a Gachi from wardrobe layers on a canvas.
(() => {
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Draw at 1024 (full-size layers) when the preview shows at more than ~600 device pixels (retina, big screens),
// so the closet stays crisp; small screens keep the lighter 512 layers.
const HI = (() => { const c = document.querySelector(".case"); const w = c ? c.getBoundingClientRect().width || 480 : 480; return w * (window.devicePixelRatio || 1) > 600; })();
const RES = HI ? "f" : "p", K = HI ? 2 : 1;
const W = 512 * K;
const TINTS = {"Original": null, "Hot Pink": "#ff2f92", "Ice Cyan": "#2fd8ff", "Stealth Black": "#34343f", "Toxic Lime": "#9dff2f",
               "Ultra Violet": "#8a3cff", "Racing Red": "#ff3030", "Safety Orange": "#ff8a1a"};
const MOTIONS = [
  {key: "still", label: "Still"}, {key: "blink", label: "Blink"}, {key: "Wink", label: "Wink"}, {key: "Grin", label: "Smile"},
  {key: "Happy", label: "Laugh"}, {key: "Smug", label: "Smug"}, {key: "Side-Eye", label: "Side-eye"}, {key: "Shocked", label: "Shocked"},
  {key: "Angry", label: "Angry"}, {key: "Sad", label: "Sad"}, {key: "Sleepy", label: "Sleepy"}, {key: "Shifty", label: "Shifty"}];
const WAVE = { period: 12, amp: 13 };          // the Wave pose: forearm swings ±13° about the elbow, once a second
const EXPR_LABEL = {"Neutral": "Neutral", "Happy": "Laugh", "Grin": "Smile", "Wink": "Wink", "Angry": "Angry", "Sad": "Sad",
                    "Shocked": "Shocked", "Sleepy": "Sleepy", "Side-Eye": "Side-eye", "Smug": "Smug"};

let M = null, SC = null, IT = null;           // manifest, scene (backgrounds + fx), gacha items
const RCOL = ["var(--r0)", "var(--r1)", "var(--r2)", "var(--r3)", "var(--r4)"];
let baseline = null;                          // the held Gachi's original look (its pieces are always owned)
function piecesOf(cf) {
  const ids = [`outfit:${cf.outfit}`, `eyes:${cf.eyes}`, `bg:${cf.bg}`];
  if (cf.hair && !cf.headgear) ids.push(`hair:${cf.hair}`);
  if (cf.mask) ids.push(`mask:${cf.mask}`);
  if (cf.headgear) ids.push(`headgear:${cf.headgear}`);
  if (cf.tint && cf.tint !== "Original") ids.push(`tint:${cf.tint}`);
  if (cf.expr !== "Neutral") ids.push(`expr:${cf.expr}`);
  if (!["still", "blink"].includes(cf.motion)) ids.push(`motion:${cf.motion}`);
  if (cf.pose && cf.pose !== "Idle") ids.push(`pose:${cf.pose}`);
  if (cf.fx !== "None") ids.push(`fx:${cf.fx}`);
  return ids;
}
// in preview mode (no Gachi loaded) the current Gachi's own pieces count as owned
const owns = id => (window.gachiCloset && window.gachiCloset.has(id)) ||
  piecesOf(baseline || { ...defaultsFor(S.base), expr: "Neutral", motion: "still", pose: "Idle", bg: "", fx: "None" }).includes(id);
const rarityOf = id => { const it = IT && IT.byId.get(id); return it ? IT.rarities.indexOf(it.rarity) : -1; };
const imgs = new Map();
const img = src => {
  if (!imgs.has(src)) imgs.set(src, new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; }));
  return imgs.get(src);
};
const L = (c, n) => `w/${RES}/${c}/${n}.webp`;        // drawing
const Lp = (c, n) => `w/p/${c}/${n}.webp`;            // option thumbnails
const off = (c, n) => M.chars[c] && M.chars[c][HI ? "full" : "layers"][n];

// ---------------------------------------------------------------- state
const S = { base: null, expr: "Neutral", eyes: null, outfit: null, hair: null, mask: null, headgear: null, tint: "Original",
            bg: null, fx: "None", motion: "blink", pose: "Idle" };
let original = null;                          // the Kid as minted (for the price summary)
const listeners = [];
const set = (k, v) => { S[k] = v; for (const f of listeners) f(); };

function defaultsFor(c) {
  const e = M.chars[c], has = n => !!e.layers[n];
  return { base: c, eyes: c, outfit: c, hair: has("hair") ? c : null, mask: has("mask") ? c : null, headgear: has("headgear") ? c : null, tint: "Original" };
}

// ---------------------------------------------------------------- poses
// A pose swaps the outfit for its posed version, erases the Idle forearm from the skin, and draws the posed
// forearms (bare skin, sleeve, skin over sleeve) on top of the whole head. Only when both the outfit and the Kid have it.
function poseOf(cf) {
  if (!cf.pose || cf.pose === "Idle" || !M.poses) return null;
  const p = M.poses.find(x => x.key === cf.pose);
  if (!p || !M.chars[cf.outfit].layers[`pose_${p.key}_outfit`] || !M.chars[cf.base].layers[`pose_${p.key}_fs`]) return null;
  return p;
}
async function eraseImg(side) {
  const o = M.poseErase && M.poseErase[side] && M.poseErase[side][HI ? "full" : "layers"]; if (!o) return null;
  const i = await img(`w/${RES}/_pose/erase_${side}.webp`); return i && { i, x: o[0], y: o[1], erase: true };
}
// the face layers keep only the head: arms and hands come from the bare body under the outfit
async function headClip() { const i = M.headMask && await img(`w/${RES}/_pose/headmask.webp`); return i && { i, x: 0, y: 0, clip: true }; }

// ---------------------------------------------------------------- drawing
const cv = document.createElement("canvas"); cv.width = cv.height = W;     // composed character (all but the posed forearms)
const cvF = document.createElement("canvas"); cvF.width = cvF.height = W;  // the posed forearms (unrotated)
const silF = document.createElement("canvas"); silF.width = silF.height = W;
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
  return [await layerImg(c, `${kind}_Neutral`), p && { i: p, x: M.patch[2] * K, y: M.patch[0] * K, patch: true }];
}

function drawLayers(g, ls) {
  for (const l of ls) {
    if (!l) continue;
    if (l.erase) { g.save(); g.globalCompositeOperation = "destination-out"; g.drawImage(l.i, l.x, l.y); g.restore(); continue; }
    if (l.clip) { g.save(); g.globalCompositeOperation = "destination-in"; g.drawImage(l.i, l.x, l.y, W, W); g.restore(); continue; }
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
  const parts = [], pose = poseOf(S), bare = !!(M.headMask && off(S.base, "skin_body"));
  // order: bare body (whole skin, posed arms) < outfit < face < eyes, hair, mask, headgear < posed forearms
  if (bare) {
    const body = [await layerImg(S.base, "skin_body")];
    if (pose) { for (const sd of pose.sides) body.push(await eraseImg("arm" + sd)); body.push(await layerImg(S.base, `pose_${pose.key}_ua`)); }
    parts.push(body);
  }
  parts.push([await layerImg(S.outfit, pose ? `pose_${pose.key}_outfit` : "outfit")]);
  const skin = await face("skin", S.base, fr.e, fr.w);
  if (bare) skin.push(await headClip());
  else if (pose) for (const sd of pose.sides) skin.push(await eraseImg(sd));
  parts.push(skin);
  parts.push(await face("eyes", S.eyes, fr.e, fr.w));
  if (S.hair && !S.headgear) parts.push([await layerImg(S.hair, "hair")]);
  if (S.mask) parts.push([await layerImg(S.mask, "mask")]);
  if (S.headgear) parts.push([S.tint !== "Original" && M.chars[S.headgear].cls === "bala" ? await tinted(S.headgear, TINTS[S.tint]) : await layerImg(S.headgear, "headgear")]);
  for (const ls of parts) { s.clearRect(0, 0, W, W); drawLayers(s, ls); g.drawImage(sub, 0, 0); }
  const f = cvF.getContext("2d"); f.clearRect(0, 0, W, W);
  if (pose) drawLayers(f, [await layerImg(S.base, `pose_${pose.key}_fsu`), await layerImg(S.outfit, `pose_${pose.key}_fo`),
                          await layerImg(S.base, `pose_${pose.key}_fs`)]);
  return pose;
}
// draw a canvas rotated by deg about the pose pivot (1024 space)
function drawRot(g, c, pose, deg) {
  if (!deg) { g.drawImage(c, 0, 0); return; }
  const px = pose.pivot[0] * K / 2, py = pose.pivot[1] * K / 2;
  g.save(); g.translate(px, py); g.rotate(deg * Math.PI / 180); g.translate(-px, -py); g.drawImage(c, 0, 0); g.restore();
}

let silKey = "";
function outline() {
  const k = [S.base, S.outfit, S.hair, S.mask, S.headgear, S.pose].join("|");
  if (k === silKey) return; silKey = k;
  ring(cv, sil); ring(cvF, silF);
}
function ring(src, dst) {
  const t = tmp.getContext("2d"); t.clearRect(0, 0, W, W); t.drawImage(src, 0, 0);
  t.globalCompositeOperation = "source-in"; t.fillStyle = "#fff"; t.fillRect(0, 0, W, W); t.globalCompositeOperation = "source-over";
  const o = dst.getContext("2d"); o.clearRect(0, 0, W, W);
  // soft drop shadow
  o.save(); o.filter = `blur(${7 * K}px)`; o.globalAlpha = .35;
  for (let a = 0; a < 16; a++) o.drawImage(tmp, (7 + Math.cos(a / 16 * 6.283) * 5) * K, (5 + Math.sin(a / 16 * 6.283) * 5) * K);
  o.restore();
  o.save(); o.globalCompositeOperation = "source-in"; o.fillStyle = "#3c1446"; o.fillRect(0, 0, W, W); o.restore();
  for (let a = 0; a < 12; a++) o.drawImage(tmp, Math.cos(a / 12 * 6.283) * 1.1 * K, Math.sin(a / 12 * 6.283) * 1.1 * K);
}

function glitch(g, seed) {
  let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const d = g.getImageData(0, 0, W, W); const src = new Uint8ClampedArray(d.data);
  for (let k = 0; k < 9; k++) {
    const y = Math.floor(rnd() * 480 * K), h = (4 + Math.floor(rnd() * 20)) * K, dx = Math.floor((rnd() - .5) * 60 * K);
    for (let yy = y; yy < Math.min(W, y + h); yy++) for (let x = 0; x < W; x++) {
      const sx = (x - dx + W) % W, i = (yy * W + x) * 4, j = (yy * W + sx) * 4;
      d.data[i] = src[j]; d.data[i + 1] = src[j + 1]; d.data[i + 2] = src[j + 2];
    }
  }
  const c2 = new Uint8ClampedArray(d.data);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    d.data[i] = c2[(y * W + Math.max(0, x - 4 * K)) * 4]; d.data[i + 2] = c2[(y * W + Math.min(W - 1, x + 4 * K)) * 4 + 2];
  }
  g.putImageData(d, 0, 0);
}

async function render(target, fr) {
  const pose = await composeChar(fr); outline();
  const bgc = document.getElementById("bgc");
  const fx = SC.fx.find(f => f.name === S.fx) || {};
  if (bgc) {
    const b = bgc.getContext("2d");
    const bg = await img(`w/${RES}/_bg/${S.bg}.webp`); if (bg) b.drawImage(bg, 0, 0, W, W); else { b.fillStyle = "#2d5bff"; b.fillRect(0, 0, W, W); }
    if (fx.behind) { const i = await img(`w/${RES}/_fx/${fx.key}_behind.webp`); if (i) b.drawImage(i, 0, 0, W, W); }
  }
  const g = target.getContext("2d"); g.clearRect(0, 0, W, W);
  g.drawImage(sil, 0, 0);
  if (pose) drawRot(g, silF, pose, fr.a || 0);
  g.drawImage(cv, 0, 0);
  if (pose) drawRot(g, cvF, pose, fr.a || 0);
  if (fx.front) { const i = await img(`w/${RES}/_fx/${fx.key}_front.webp`); if (i) g.drawImage(i, 0, 0, W, W); }
  if (fx.post) glitch(g, 1234 + (fr.t | 0));
}

// ---------------------------------------------------------------- motion timeline (12 fps)
function timeline() {
  const seq = faceTimeline(), pose = poseOf(S);
  if (!pose || pose.anim !== "wave") return seq;
  // the wave loops once a second: stretch the face loop to whole seconds (at least two), then add the swing
  const n = Math.max(2 * WAVE.period, Math.ceil(seq.length / WAVE.period) * WAVE.period), out = [];
  for (let i = 0; i < n; i++) out.push({ ...seq[Math.min(i, seq.length - 1)], a: WAVE.amp * Math.sin(2 * Math.PI * i / WAVE.period) });
  return out;
}
function faceTimeline() {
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
  if (X === "Shifty") {
    // eyes dart one way, back, then the other way
    hold(rest, restW, 10); if (rest !== "Neutral") ramp(rest, [75, 50, 25]);
    for (const e of ["Side-Eye", "Side-Eye-R"]) { ramp(e, [50, 100]); hold(e, 100, 9); ramp(e, [50]); hold("Neutral", 0, 2); }
    if (rest !== "Neutral") ramp(rest, [25, 50, 75]);
    return seq;
  }
  hold(rest, restW, 14);
  if (rest !== "Neutral") ramp(rest, [75, 50, 25]);
  if (X !== rest) { ramp(X, [25, 50, 75]); hold(X, 100, 18); ramp(X, [75, 50, 25]); }
  else hold(X, 100, 18);
  if (rest !== "Neutral") ramp(rest, [25, 50, 75]);
  return seq;
}

// ---------------------------------------------------------------- UI
const stage = $("#stage");
for (const c of [stage, $("#bgc")]) if (c) c.width = c.height = W;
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

const PIECES = [
  { k: "base", label: "Gachi" }, { k: "outfit", label: "Outfit" }, { k: "eyes", label: "Eyes" }, { k: "hair", label: "Hair" },
  { k: "headgear", label: "Headgear" }, { k: "mask", label: "Mask" }, { k: "expr", label: "Face" }, { k: "pose", label: "Pose" }, { k: "motion", label: "Motion" },
  { k: "bg", label: "Background" }, { k: "fx", label: "Effect" }];
let tab = "outfit";

function chip(key, val, label, thumb, on, extra = "") {
  const id = `${key}:${val}`, r = rarityOf(id), free = !val || r < 0 || key === "base";
  const lock = !free && !owns(id);
  const st = r >= 0 ? ` style="--rc:${RCOL[r]}"` : "";
  const tip = r >= 0 ? ` title="${esc(label)}, ${IT.items.find(i => i.id === id).rarity}${lock ? ", not in your closet yet" : ""}"` : "";
  return `<button type="button" class="opt${thumb == null ? " word" : ""}${on ? " on" : ""}${lock ? " lock" : ""}" data-k="${key}" data-v="${esc(val)}" aria-pressed="${on}"${st}${tip}>` +
    (thumb === "" ? `<span class="th blank"></span>` : thumb ? `<span class="th" style="background-image:url('${thumb}')${extra}"></span>` : "") + `<span class="lb">${esc(label)}</span>` +
    ((window.gachiInv && window.gachiInv.get(id)) > 1 ? `<span class="ct" aria-label="${window.gachiInv.get(id)} copies">×${window.gachiInv.get(id)}</span>` : "") + `</button>`;
}

function options() {
  const C = Object.values(M.chars), people = C.filter(c => c.cls !== "outfit");   // "outfit" entries are wearables only (the GACHI Puffer)
  const nm = c => c.label || `${c.name} #${c.num}`;
  const tn = (c, k) => (c.names && c.names[k]) || nm(c);          // a trait's own name
  const none = (k) => chip(k, "", "None", "", !S[k]);
  switch (tab) {
    case "base": return people.map(c => chip("base", c.id, nm(c), Lp(c.id, "thumb"), S.base === c.id)).join("");
    case "outfit": return C.map(c => chip("outfit", c.id, tn(c, "outfit"), Lp(c.id, "outfit"), S.outfit === c.id)).join("");
    case "eyes": return people.filter(c => c.cls !== "helmet").map(c => chip("eyes", c.id, tn(c, "eyes"), Lp(c.id, "eyes_Neutral"), S.eyes === c.id, ";background-size:250%")).join("");
    case "hair": return none("hair") + C.filter(c => c.layers.hair).map(c => chip("hair", c.id, tn(c, "hair"), Lp(c.id, "hair"), S.hair === c.id)).join("");
    case "mask": return none("mask") + C.filter(c => c.layers.mask).map(c => chip("mask", c.id, tn(c, "mask"), Lp(c.id, "mask"), S.mask === c.id)).join("");
    case "headgear": return none("headgear") + C.filter(c => c.layers.headgear).map(c => chip("headgear", c.id, tn(c, "headgear"), Lp(c.id, "headgear"), S.headgear === c.id)).join("");
    case "expr": return M.exprs.map(e => chip("expr", e, EXPR_LABEL[e], null, S.expr === e)).join("");
    case "motion": return MOTIONS.map(m => chip("motion", m.key, m.label, null, S.motion === m.key)).join("");
    case "pose": return (M.poses || []).map(p => chip("pose", p.key, p.label, `w/p/_pose/${p.key}.webp`, (S.pose || "Idle") === p.key, ";background-size:cover")).join("");
    case "bg": return SC.backgrounds.map(b => chip("bg", b.key, b.name, `w/p/_bg/${b.key}.webp`, S.bg === b.key, ";background-size:cover")).join("");
    case "fx": return SC.fx.map(f => chip("fx", f.name, f.name, null, S.fx === f.name)).join("");
  }
}

function credit(k) {
  const nm = c => c ? (M.chars[c].label || `${M.chars[c].name} #${M.chars[c].num}`) : "None";
  const tn = (c, t) => c ? ((M.chars[c].names && M.chars[c].names[t]) || nm(c)) : "None";
  switch (k) {
    case "base": return nm(S.base);
    case "outfit": return tn(S.outfit, "outfit");
    case "eyes": return tn(S.eyes, "eyes");
    case "hair": return S.headgear && S.hair ? "Under the headgear" : tn(S.hair, "hair");
    case "headgear": return S.headgear ? tn(S.headgear, "headgear") + (M.chars[S.headgear].cls === "bala" ? `, ${S.tint === "Original" ? "original colour" : S.tint.toLowerCase()}` : "") : "None";
    case "mask": return tn(S.mask, "mask");
    case "expr": return EXPR_LABEL[S.expr];
    case "motion": return (MOTIONS.find(m => m.key === S.motion) || {}).label;
    case "pose": return ((M.poses || []).find(p => p.key === (S.pose || "Idle")) || {}).label || "Idle";
    case "bg": return (SC.backgrounds.find(b => b.key === S.bg) || {}).name;
    case "fx": return S.fx;
  }
}

function locked() { return piecesOf(S).filter(id => rarityOf(id) >= 0 && !owns(id)); }

function changes() {
  if (!original) return [];
  const names = { base: "Kid", outfit: "Outfit", eyes: "Eyes", hair: "Hair", mask: "Mask", headgear: "Headgear", tint: "Colour", expr: "Face", pose: "Pose", motion: "Motion", bg: "Background", fx: "Effect" };
  return Object.keys(names).filter(k => (original[k] || null) !== (S[k] || null)).map(k => names[k]);
}

function ui() {
  $("#tabs").innerHTML = PIECES.filter(p => p.k !== "base" || !baseline).map(p => `<button type="button" class="${tab === p.k ? "open" : ""}" data-tab="${p.k}" aria-pressed="${tab === p.k}" title="${esc(credit(p.k))}">${p.label}</button>`).join("");
  const label = PIECES.find(p => p.k === tab).label;
  const T = { base: "Pick a Gachi", outfit: "Pick an outfit", eyes: "Pick eyes", hair: "Pick a hairstyle", headgear: "Pick headgear", mask: "Pick a mask",
              expr: "Pick a face", pose: "Pick a pose", motion: "Pick a motion", bg: "Pick a background", fx: "Pick an effect" };
  $("#railTitle").textContent = T[tab] || label;
  $("#opts").innerHTML = options();
  const tints = $("#tints");
  if (tab === "headgear" && S.headgear && M.chars[S.headgear].cls === "bala") {
    tints.hidden = false;
    tints.innerHTML = Object.entries(TINTS).map(([n, hx]) => { const lk = n !== "Original" && !owns(`tint:${n}`);
      return `<button type="button" class="sw${S.tint === n ? " on" : ""}${lk ? " lock" : ""}" data-k="tint" data-v="${esc(n)}" aria-pressed="${S.tint === n}" style="--c:${hx || "linear-gradient(135deg,#bbb,#555)"}"><span>${esc(n)}${lk ? " (locked)" : ""}</span></button>`; }).join("");
  } else tints.hidden = true;
  const notes = [];
  if (S.headgear && M.chars[S.headgear].cls === "helmet") notes.push("A full helmet hides the face, so Face and Motion won't show.");
  if (S.pose && S.pose !== "Idle" && !poseOf(S)) notes.push("This outfit can't do that pose yet, so it shows as Idle.");
  $("#note").textContent = notes.join(" ");
  const ch = changes(), lk = locked();
  $("#changes").textContent = lk.length ? `Wearing ${lk.length} locked piece${lk.length > 1 ? "s" : ""}. Pull packs to unlock them.` : ch.length ? "Looking good. Everything here is in your closet." : "Pick a piece, then tap anything to try it on.";
  window.dukStudio && window.dukStudio.onChange && window.dukStudio.onChange(ch, lk);
}

document.addEventListener("click", e => {
  const t = e.target.closest("[data-tab]"); if (t) { tab = t.dataset.tab; ui(); $("#opts").scrollLeft = 0; return; }
  const o = e.target.closest("[data-k]");
  if (o && (o.closest("#opts") || o.closest("#tints"))) {
    const k = o.dataset.k, v = o.dataset.v || null;
    if (k === "base") { const d = defaultsFor(v); Object.assign(S, { base: v, eyes: d.eyes }); for (const f of listeners) f(); return; }
    if (k === "headgear" && (!v || M.chars[v].cls !== "bala")) S.tint = "Original";
    set(k, v);
  }
});

function randomise() {
  const all = Object.keys(M.chars), C = all.filter(c => M.chars[c].cls !== "outfit"), pick = a => a[Math.floor(Math.random() * a.length)];
  const withL = n => C.filter(c => M.chars[c].layers[n]);
  const base = pick(C);
  Object.assign(S, { base, eyes: pick(C.filter(c => M.chars[c].cls !== "helmet")), outfit: pick(all),
    hair: Math.random() < .8 ? pick(withL("hair")) : null, mask: Math.random() < .2 ? pick(withL("mask")) : null,
    headgear: Math.random() < .25 ? pick(withL("headgear")) : null, tint: "Original",
    expr: pick(M.exprs), motion: pick(MOTIONS).key, pose: Math.random() < .5 ? "Idle" : pick(M.poses || [{ key: "Idle" }]).key, bg: pick(SC.backgrounds).key, fx: Math.random() < .5 ? "None" : pick(SC.fx).name });
  if (S.headgear && M.chars[S.headgear].cls === "bala") S.tint = pick(Object.keys(TINTS));
  for (const f of listeners) f();
}

async function boot() {
  [M, SC, IT] = await Promise.all([fetch("w/manifest.json").then(r => r.json()), fetch("w/scene.json").then(r => r.json()), fetch("w/items.json").then(r => r.json())]);
  IT.byId = new Map(IT.items.map(i => [i.id, i]));
  const first = Object.keys(M.chars).includes("Cranberry-Broadside-2271") ? "Cranberry-Broadside-2271" : Object.keys(M.chars)[0];
  Object.assign(S, defaultsFor(first), { bg: "sticker_bomb", fx: "None", motion: "Wink" });
  original = { ...S };
  $("#rand").addEventListener("click", randomise);
  $("#reset").addEventListener("click", () => { Object.assign(S, original); for (const f of listeners) f(); });
  for (const f of listeners) f();
}

window.dukStudio = {
  state: S, get manifest() { return M; }, get items() { return IT; },
  load(cfg, orig) { Object.assign(S, { pose: "Idle" }, cfg); original = { ...S }; baseline = orig || null; if (baseline && tab === "base") tab = "outfit"; for (const f of listeners) f(); },
  refresh() { for (const f of listeners) f(); }, locked, piecesOf,
  tryOn(ids) {
    for (const id of ids) { const [k, ...r] = id.split(":"); const v = r.join(":");
      if (k === "tint") { S.tint = v; continue; }
      if (k === "headgear" && M.chars[v] && M.chars[v].cls !== "bala") S.tint = "Original";
      if (k in S) S[k] = v; }
    for (const f of listeners) f();
  },
  config() { return JSON.parse(JSON.stringify(S)); },
  changes,
};
boot().catch(e => { $("#note").textContent = "The studio couldn't load. Refresh to try again."; console.error(e); });
})();
