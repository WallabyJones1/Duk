// Pack the 50 source characters for the rigged download: split every primitive into labelled parts
// (skin / eyes / outfit / hair / mask / headgear, from the Blender classification), drop morph normals,
// WebP textures, meshopt compression. Output: models/<char>.glb + models/ibm.json (the shared rest pose).
// usage: node tools/pack_models.js <glb dir> <cats dir> [outDir]
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const { NodeIO } = require("@gltf-transform/core");
const { ALL_EXTENSIONS } = require("@gltf-transform/extensions");
const F = require("@gltf-transform/functions");
const { MeshoptEncoder, MeshoptDecoder } = require("meshoptimizer");

const [glbDir, catDir, outDir = path.join(__dirname, "..", "models")] = process.argv.slice(2);
const PART = { s: "skin", e: "eyes", o: "outfit", h: "hair", m: "mask", g: "headgear" };

(async () => {
  await MeshoptEncoder.ready; await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
  fs.mkdirSync(outDir, { recursive: true });
  let ibmSaved = false;
  for (const f of fs.readdirSync(glbDir).filter(f => f.endsWith(".glb")).sort()) {
    const id = f.replace(/\.glb$/, "");
    const cats = JSON.parse(fs.readFileSync(path.join(catDir, id + ".json"))).prims;
    const doc = await io.read(path.join(glbDir, f));
    const root = doc.getRoot();
    if (!ibmSaved) { fs.writeFileSync(path.join(outDir, "ibm.json"), JSON.stringify(Array.from(root.listSkins()[0].getInverseBindMatrices().getArray()))); ibmSaved = true; }
    const node = root.listNodes().find(n => n.getMesh() && n.getSkin());
    const mesh = node.getMesh();
    const prims = mesh.listPrimitives();
    prims.forEach((prim, pi) => {
      const cat = cats[pi], idx = prim.getIndices().getArray();
      const by = {};
      for (let t = 0; t < idx.length; t += 3) {
        const c = [cat[idx[t]], cat[idx[t + 1]], cat[idx[t + 2]]];
        const k = c[0] === c[1] || c[0] === c[2] ? c[0] : c[1];         // majority vote per triangle
        (by[k] = by[k] || []).push(idx[t], idx[t + 1], idx[t + 2]);
      }
      for (const [k, list] of Object.entries(by)) {
        const p = prim.clone();
        const ts = p.listTargets();                     // clones share target objects; give each part its own before compacting
        for (const t of ts) p.removeTarget(t);
        for (const t of ts) p.addTarget(t.clone());
        p.setIndices(doc.createAccessor().setType("SCALAR").setArray(new Uint32Array(list)).setBuffer(prim.getIndices().getBuffer()));
        p.setExtras({ part: PART[k] || "skin" });
        mesh.addPrimitive(p);
        F.compactPrimitive(p);
      }
      mesh.removePrimitive(prim);
    });
    for (const p of mesh.listPrimitives()) for (const t of p.listTargets()) t.setAttribute("NORMAL", null);
    // keep morph target names for viewers
    mesh.setExtras({ targetNames: (prims[0].getExtras() || {}).targetNames || [] });
    await doc.transform(F.prune(), F.textureCompress({ encoder: sharp, targetFormat: "webp", quality: 92 }),
      F.meshopt({ encoder: MeshoptEncoder, level: "medium" }));
    const out = path.join(outDir, id + ".glb");
    await io.write(out, doc);
    const parts = mesh.listPrimitives().map(p => p.getExtras().part);
    console.log(id, (fs.statSync(out).size / 1e6).toFixed(2), "MB", [...new Set(parts)].join(","));
  }
})().catch(e => { console.error(e); process.exit(1); });
