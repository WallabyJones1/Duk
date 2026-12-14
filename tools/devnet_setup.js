// Devnet test kit: creates a Core collection (server key = update authority), mints test Kids to a wallet,
// and prints the env vars for the server. Run where devnet is reachable (your machine, or the Railway service shell):
//   node tools/devnet_setup.js <your-wallet-address> <public-url> [count]
// The server key is saved to data/devnet-authority.json; fund it from https://faucet.solana.com if the airdrop fails.
const fs = require("fs");
const path = require("path");
const { createUmi } = require("@metaplex-foundation/umi-bundle-defaults");
const U = require("@metaplex-foundation/umi");
const mpl = require("@metaplex-foundation/mpl-core");

const [owner, pub, countArg] = process.argv.slice(2);
if (!owner || !pub) { console.log("usage: node tools/devnet_setup.js <wallet> <public-url> [count]"); process.exit(1); }
const RPC = process.env.SOLANA_RPC || "https://api.devnet.solana.com";
const base = pub.replace(/\/$/, "");
const count = Math.min(Number(countArg || 10), 10);

(async () => {
  const umi = createUmi(RPC).use(mpl.mplCore());
  const kf = path.join(__dirname, "../data/devnet-authority.json");
  fs.mkdirSync(path.dirname(kf), { recursive: true });
  let kp;
  if (fs.existsSync(kf)) kp = umi.eddsa.createKeypairFromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(kf))));
  else { kp = umi.eddsa.generateKeypair(); fs.writeFileSync(kf, JSON.stringify([...kp.secretKey])); }
  umi.use(U.keypairIdentity(kp));
  console.log("server authority:", kp.publicKey.toString());
  const bal = await umi.rpc.getBalance(kp.publicKey);
  if (bal.basisPoints < 200_000_000n) {
    try { await umi.rpc.airdrop(kp.publicKey, U.sol(1)); console.log("airdropped 1 devnet SOL"); }
    catch { console.log("Airdrop failed. Send ~1 devnet SOL to", kp.publicKey.toString(), "from https://faucet.solana.com and run again."); process.exit(1); }
  }
  const collection = U.generateSigner(umi);
  await mpl.createCollection(umi, { collection, name: "Dial-Up Kids (devnet)", uri: `${base}/c/collection.json`,
    plugins: [{ type: "Royalties", basisPoints: 500, creators: [{ address: kp.publicKey, percentage: 100 }], ruleSet: mpl.ruleSet("None") }] }).sendAndConfirm(umi);
  console.log("collection:", collection.publicKey.toString());
  const coll = await mpl.fetchCollection(umi, collection.publicKey);
  for (let i = 0; i < count; i++) {
    const asset = U.generateSigner(umi);
    await mpl.create(umi, { asset, collection: coll, name: `Dial-Up Kids #${i + 1}`, uri: `${base}/c/${i}.json`, owner: U.publicKey(owner) }).sendAndConfirm(umi);
    console.log("minted", i + 1, asset.publicKey.toString());
  }
  console.log("\nSet these on the server (Railway variables):");
  console.log(`SOLANA_RPC=${RPC}\nCOLLECTION=${collection.publicKey}\nTREASURY=${kp.publicKey}\nUPDATE_SECRET=<contents of data/devnet-authority.json>\nPUBLIC_URL=${base}\nFEE_SOL=0.02`);
})().catch(e => { console.error(e); process.exit(1); });
