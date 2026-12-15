// Rigged 3D download: assembles a GLB of a Gachi's look from the packed source characters in models/.
// All 50 characters share one skeleton (same joints, same rest pose), so parts move between them freely:
// the base character's body + skin, then eyes / outfit / hair / mask / headgear from whichever character they came from.
// The face is set to the Gachi's expression, its motion is baked as a looping morph-target animation, and a balaclava dye
// is applied to a private copy of the headgear texture.
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const { NodeIO, MathUtils } = require("@gltf-transform/core");
const { ALL_EXTENSIONS } = require("@gltf-transform/extensions");
const F = require("@gltf-transform/functions");
const { MeshoptDecoder } = require("meshoptimizer");

const MD = path.join(__dirname, "models");
const FPS = 12;
let io = null, IBM = null, EXPRS = null, POSES = null;

async function init() {
  if (io) return;
  await MeshoptDecoder.ready;
  io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.decoder": MeshoptDecoder });
  IBM = JSON.parse(fs.readFileSync(path.join(MD, "ibm.json")));
  EXPRS = JSON.parse(fs.readFileSync(path.join(MD, "exprs.json")));
  const pp = path.join(MD, "poses.json"); POSES = fs.existsSync(pp) ? JSON.parse(fs.readFileSync(pp)) : null;
}

// rotation about a world axis through a point (column-major 4x4)
function rotAbout(axis, deg, p) {
  const [x, y, z] = axis, r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), t = 1 - c;
  const R = [t * x * x + c, t * x * y + s * z, t * x * z - s * y, 0, t * x * y - s * z, t * y * y + c, t * y * z + s * x, 0,
             t * x * z + s * y, t * y * z - s * x, t * z * z + c, 0, 0, 0, 0, 1];
  const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p[0], p[1], p[2], 1], Ti = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -p[0], -p[1], -p[2], 1];
  return mul(T, mul(R, Ti));
}

/** joint rotations for a pose at a wave angle: world deltas from poses.json applied to the rest skeleton, back to local */
function poseRotations(joints, pose, angle) {
  const D = (POSES && POSES.poses[pose]) || {}, W = new Map();
  const isFore = j => { for (let n = j; n; n = n.getParentNode && n.getParentNode()) if (n.getName() === "RightForeArm") return true; return false; };
  const wave = angle ? rotAbout(POSES.view_axis, -angle, POSES.elbow[pose]) : null;
  const restW = new Map(joints.map(j => [j, j.getWorldMatrix()]));
  const worldOf = j => {
    if (W.has(j)) return W.get(j);
    let d = D[j.getName()] || null;
    if (wave && isFore(j)) d = mul(wave, d || [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const w = d ? mul(d, restW.get(j)) : restW.get(j); W.set(j, w); return w;
  };
  const out = new Map();
  for (const j of joints) {
    const par = j.getParentNode(), pw = par ? (restW.has(par) ? worldOf(par) : par.getWorldMatrix()) : null;
    const local = pw ? mul(inv(pw), worldOf(j)) : worldOf(j);
    const t = [0, 0, 0], r = [0, 0, 0, 1], s = [1, 1, 1]; MathUtils.decompose(local, t, r, s); out.set(j, r);
  }
  return out;
}
const available = () => fs.existsSync(path.join(MD, "ibm.json"));

// ---- 4x4 column-major helpers
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function inv(m) {
  const a = m, o = new Array(16);
  const b00 = a[0] * a[5] - a[1] * a[4], b01 = a[0] * a[6] - a[2] * a[4], b02 = a[0] * a[7] - a[3] * a[4], b03 = a[1] * a[6] - a[2] * a[5];
  const b04 = a[1] * a[7] - a[3] * a[5], b05 = a[2] * a[7] - a[3] * a[6], b06 = a[8] * a[13] - a[9] * a[12], b07 = a[8] * a[14] - a[10] * a[12];
  const b08 = a[8] * a[15] - a[11] * a[12], b09 = a[9] * a[14] - a[10] * a[13], b10 = a[9] * a[15] - a[11] * a[13], b11 = a[10] * a[15] - a[11] * a[14];
  const d = 1 / (b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06);
  o[0] = (a[5] * b11 - a[6] * b10 + a[7] * b09) * d; o[1] = (a[2] * b10 - a[1] * b11 - a[3] * b09) * d;
  o[2] = (a[13] * b05 - a[14] * b04 + a[15] * b03) * d; o[3] = (a[10] * b04 - a[9] * b05 - a[11] * b03) * d;
  o[4] = (a[6] * b08 - a[4] * b11 - a[7] * b07) * d; o[5] = (a[0] * b11 - a[2] * b08 + a[3] * b07) * d;
  o[6] = (a[14] * b02 - a[12] * b05 - a[15] * b01) * d; o[7] = (a[8] * b05 - a[10] * b02 + a[11] * b01) * d;
  o[8] = (a[4] * b10 - a[5] * b08 + a[7] * b06) * d; o[9] = (a[1] * b08 - a[0] * b10 - a[3] * b06) * d;
  o[10] = (a[12] * b04 - a[13] * b02 + a[15] * b00) * d; o[11] = (a[9] * b02 - a[8] * b04 - a[11] * b00) * d;
  o[12] = (a[5] * b07 - a[4] * b09 - a[6] * b06) * d; o[13] = (a[0] * b09 - a[1] * b07 + a[2] * b06) * d;
  o[14] = (a[13] * b01 - a[12] * b03 - a[14] * b00) * d; o[15] = (a[8] * b03 - a[9] * b01 + a[10] * b00) * d;
  return o;
}

// read a packed character back into the shared rest-pose space with float attributes.
// Packing quantised positions and folded the dequantisation into the skin; undo that so every
// character's parts fit the same skin.
async function readChar(id) {
  if (!/^[A-Za-z0-9-]+$/.test(id)) throw new Error("bad character");
  const doc = await io.read(path.join(MD, id + ".glb"));
  await doc.transform(F.dequantize());
  const root = doc.getRoot(), skin = root.listSkins()[0];
  const q = Array.from(skin.getInverseBindMatrices().getArray().slice(0, 16));
  const D = mul(inv(IBM.slice(0, 16)), q);
  const done = new Set();
  const apply = (acc, affine) => {
    if (!acc || done.has(acc)) return; done.add(acc);
    const a = acc.getArray(), out = new Float32Array(a.length);
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i], y = a[i + 1], z = a[i + 2];
      out[i] = D[0] * x + D[4] * y + D[8] * z + (affine ? D[12] : 0);
      out[i + 1] = D[1] * x + D[5] * y + D[9] * z + (affine ? D[13] : 0);
      out[i + 2] = D[2] * x + D[6] * y + D[10] * z + (affine ? D[14] : 0);
    }
    acc.setArray(out);
  };
  for (const p of root.listMeshes().flatMap(m => m.listPrimitives())) {
    apply(p.getAttribute("POSITION"), true);
    for (const t of p.listTargets()) apply(t.getAttribute("POSITION"), false);
  }
  skin.getInverseBindMatrices().setArray(new Float32Array(IBM));
  return doc;
}

// expression -> morph weights (target_i = i-th morph target)
function weightsFor(e, w, n) {
  const out = new Array(n).fill(0), k = w / 100;
  if (e === "Neutral" || !k) return out;
  if (e === "Blink") { out[9] = k; return out; }
  for (const [pat, v] of Object.entries(EXPRS[e] || {})) {
    const re = new RegExp(pat);
    for (let i = 0; i < n; i++) if (re.test(`target_${i}`)) out[i] = Math.min(1, out[i] + v * k);
  }
  return out;
}

async function tintImage(buf, hex) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, srgb = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
  const T = [1, 3, 5].map(i => lin(parseInt(hex.slice(i, i + 2), 16) / 255)), lo = T.map(v => v * .1), hi = T.map(v => Math.min(1, v * 1.1 + .1));
  for (let i = 0; i < data.length; i += 4) {
    const bw = lin(data[i] / 255) * .2126 + lin(data[i + 1] / 255) * .7152 + lin(data[i + 2] / 255) * .0722;
    for (let k = 0; k < 3; k++) {
      const v = bw < .45 ? lo[k] + (T[k] - lo[k]) * Math.min(1, bw / .45) : T[k] + (hi[k] - T[k]) * Math.min(1, (bw - .45) / .55);
      data[i + k] = Math.round(Math.max(0, Math.min(1, srgb(v))) * 255);
    }
  }
  return sharp(data, { raw: info }).png().toBuffer();
}

/**
 * @param cfg   validated Gachi config (base, eyes, outfit, hair, mask, headgear, tint, expr, motion)
 * @param opts  { name, tintHex, frames: [{e, w}] (the motion timeline, 12 fps) }
 * @returns Buffer (binary glTF)
 */
async function buildModel(cfg, opts = {}) {
  await init();
  const need = new Map();
  const want = (c, part) => { if (!c) return; if (!need.has(c)) need.set(c, new Set()); need.get(c).add(part); };
  // wearable-only styles (the GACHI Puffer) ship their own GLB once exported; until then the Kid keeps its own outfit in 3D
  const outfitSrc = fs.existsSync(path.join(MD, cfg.outfit + ".glb")) ? cfg.outfit : cfg.base;
  want(cfg.base, "skin"); want(cfg.eyes, "eyes"); want(outfitSrc, "outfit");
  if (cfg.hair && !cfg.headgear) want(cfg.hair, "hair");
  if (cfg.mask) want(cfg.mask, "mask");
  if (cfg.headgear) want(cfg.headgear, "headgear");

  const out = await readChar(cfg.base), root = out.getRoot();
  const node = root.listNodes().find(n => n.getMesh() && n.getSkin()), mesh = node.getMesh();
  for (const n of root.listNodes()) if (n.getMesh() && n !== node) n.dispose();      // stray helper meshes in the source pack
  for (const p of mesh.listPrimitives().slice()) if (!need.get(cfg.base).has(p.getExtras().part)) mesh.removePrimitive(p);
  for (const [c, parts] of need) {
    if (c === cfg.base) continue;
    const src = await readChar(c);
    const sp = src.getRoot().listMeshes()[0].listPrimitives().filter(p => parts.has(p.getExtras().part));
    const map = F.copyToDocument(out, src, sp);
    for (const p of sp) mesh.addPrimitive(map.get(p));
  }

  // balaclava dye on a private copy of the headgear's texture
  if (opts.tintHex) {
    for (const p of mesh.listPrimitives().filter(p => p.getExtras().part === "headgear")) {
      const m = p.getMaterial(); if (!m || !m.getBaseColorTexture()) continue;
      const t = m.getBaseColorTexture(), t2 = t.clone().setName(t.getName() + "_dye");
      t2.setImage(await tintImage(t.getImage(), opts.tintHex)).setMimeType("image/png").setURI("");
      const m2 = m.clone().setName(m.getName() + "_dye").setBaseColorTexture(t2);
      p.setMaterial(m2);
    }
  }

  // face: expression as the default weights, motion as a looping animation
  const n = Math.max(...mesh.listPrimitives().map(p => p.listTargets().length));
  for (const p of mesh.listPrimitives()) if (p.listTargets().length !== n) throw new Error("morph targets don't line up");
  const rest = weightsFor(cfg.expr, cfg.expr === "Neutral" ? 0 : 100, n);
  mesh.setWeights(rest);
  // the pose: joint rotations, baked into the same clip as the face (the wave swings the forearm about the elbow)
  const pose = opts.pose || "Idle", skinJ = node.getSkin().listJoints();
  if (POSES && POSES.poses[pose]) {
    const fr = opts.frames && opts.frames.length > 1 ? opts.frames : [{}];
    const anim = fr.some(f => f.a);
    const steps = anim ? fr.length + 1 : 1;
    const rots = []; for (let i = 0; i < steps; i++) rots.push(poseRotations(skinJ, pose, anim ? fr[i % fr.length].a || 0 : 0));
    const buf = root.listBuffers()[0];
    const times = new Float32Array(steps); for (let i = 0; i < steps; i++) times[i] = i / FPS;
    const input = out.createAccessor().setType("SCALAR").setArray(times).setBuffer(buf);
    const clip = out.createAnimation(opts.motionName || "Motion");
    const D = POSES.poses[pose];
    for (const j of skinJ) {
      if (!anim && !D[j.getName()]) continue;
      const moved = Object.keys(D).includes(j.getName()) || anim;
      if (!moved) continue;
      const v = new Float32Array(steps * 4); rots.forEach((m, i) => v.set(m.get(j), i * 4));
      const output = out.createAccessor().setType("VEC4").setArray(v).setBuffer(buf);
      const sm = out.createAnimationSampler().setInput(input).setOutput(output).setInterpolation(steps > 1 ? "LINEAR" : "STEP");
      clip.addSampler(sm).addChannel(out.createAnimationChannel().setTargetNode(j).setTargetPath("rotation").setSampler(sm));
    }
    opts._clip = clip;
  }
  const frames = opts.frames && opts.frames.length > 1 ? opts.frames : null;
  if (frames) {
    const buf = root.listBuffers()[0];
    const times = new Float32Array(frames.length + 1), vals = new Float32Array((frames.length + 1) * n);
    frames.forEach((f, i) => { times[i] = i / FPS; vals.set(weightsFor(f.e, f.w, n), i * n); });
    times[frames.length] = frames.length / FPS; vals.set(weightsFor(frames[0].e, frames[0].w, n), frames.length * n);   // close the loop
    const input = out.createAccessor().setType("SCALAR").setArray(times).setBuffer(buf);
    const output = out.createAccessor().setType("SCALAR").setArray(vals).setBuffer(buf);
    const sampler = out.createAnimationSampler().setInput(input).setOutput(output).setInterpolation("LINEAR");
    const ch = out.createAnimationChannel().setTargetNode(node).setTargetPath("weights").setSampler(sampler);
    (opts._clip || out.createAnimation(opts.motionName || "Motion")).addSampler(sampler).addChannel(ch);
  }

  // plain PNG textures and no compression extensions, so any viewer or DCC tool opens it
  for (const t of root.listTextures()) {
    if (t.getMimeType() === "image/webp") t.setImage(await sharp(t.getImage()).png().toBuffer()).setMimeType("image/png");
    t.setURI("");
  }
  for (const e of root.listExtensionsUsed()) if (["EXT_meshopt_compression", "KHR_mesh_quantization", "EXT_texture_webp"].includes(e.extensionName)) e.dispose();
  mesh.setName("Gachi");
  if (opts.name) { root.listScenes()[0].setName(opts.name); node.setName(opts.name); }
  root.getAsset().generator = "GACHI rigged download";
  await out.transform(F.prune({ keepExtras: true }), F.unpartition());
  return Buffer.from(await io.writeBinary(out));
}

module.exports = { buildModel, available };
