# Dial-Up Kids — site + DUK Studio

500 hand-made 3D anime PFPs on Solana (Metaplex Core). The site's hero is the **DUK Studio**: holders mix any outfit,
eyes, hair, headgear (with balaclava colours), mask, face, animation, background and FX from across the collection,
preview it live for free, then pay one small fee to save the new look to their NFT.

## How it works
- `public/` — the site (`index.html`, `studio.js`, `wallet.js`, `gallery.js`). The Studio assembles a Kid on a canvas from
  pre-rendered layers in `public/w/` (Blender renders: skin, eyes, outfit, hair, mask, headgear, plus face frames for animations).
- `wardrobe.js` — save API. `POST /api/quote` → the wallet pays `FEE_SOL` to `TREASURY` with memo `DUK:<nonce>` →
  `POST /api/save` verifies the payment on-chain, checks ownership, renders a 1024 px PNG + MP4 loop with the same layers,
  writes metadata (traits + the Studio config under `properties.duk`), and updates the Core asset's URI.
- Payment currency is chosen server-side, so an SPL token (e.g. a future DUK token) can be added in `wardrobe.js` without changing the site.

## Environment variables
| Var | Meaning |
| --- | --- |
| `SOLANA_RPC` | RPC URL (default devnet). Use a paid RPC on mainnet. |
| `COLLECTION` | Core collection address. Saving is off until this and `TREASURY` are set. |
| `TREASURY` | Wallet that receives save fees. |
| `FEE_SOL` | Fee per save (default 0.02). |
| `UPDATE_SECRET` | Secret key (base58 or JSON array) of a key allowed to update the assets. Use an **Update Delegate** key, never your main wallet. Without it, saves render but don't update the NFT. |
| `PUBLIC_URL` | Public base URL of this server (used in metadata links). |
| `DATA_DIR` | Where rendered art/metadata are stored (mount a Railway volume at `/data`). |

## Devnet test
`node tools/devnet_setup.js <your-wallet> <public-url>` creates a test collection, mints 10 Kids to your wallet and prints
the variables to set. Test the full save flow on devnet before mainnet.

## Mainnet notes
- After the LaunchMyNFT mint, add an Update Delegate plugin on the collection with the server's key (signed once by the
  collection's update authority). Confirm on-chain who holds update authority first.
- Rendered files are served from this server. For permanence, move them to Arweave/Irys before marketing upgrades as permanent.
- Have the save flow reviewed before handling real funds.

Base characters: CC0 pack by Broadside 2037.
