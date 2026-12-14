# GACHI

500 hand-made 3D anime PFPs on Solana (Metaplex Core), with a gacha closet: holders open capsule packs to collect
outfits, eyes, hair, headgear, balaclava dyes, masks, faces, animations, backgrounds and effects, then dress their
Gachi for free. Saving updates the NFT's image, MP4 loop and traits on-chain.

## How it works
- `public/` — the site. `gachi.js` runs the pack machine, reveal, wallet and closet; `studio.js` assembles a Gachi live on a
  canvas from pre-rendered Blender layers in `public/w/` (skin, eyes, outfit, hair, mask, headgear + face frames for animations).
  `w/items.json` is the item catalog (169 items, five rarities) and the pack tiers with their odds.
- `wardrobe.js` — the API:
  - `POST /api/pack/quote` → the wallet pays the tier price to `TREASURY` with memo `GACHI:<nonce>` → `POST /api/pack/open`
    verifies the payment on-chain, rolls items with `crypto.randomInt` against the published odds (first slot floored to the
    tier's guarantee) and adds them to the wallet's closet (`DATA_DIR/closets/`).
  - `GET /api/equip/nonce` → the holder signs a message (free, no transaction) → `POST /api/equip` checks the signature, that
    the wallet holds the Gachi, and that every piece is in its closet or was part of the Gachi's original look; then renders a
    1024 px PNG + MP4 loop, writes metadata (`properties.gachi = { original, current }`) and updates the Core asset's URI.
- Payment currency is decided server-side, so a token can be added later without changing the site.

## Environment variables
| Var | Meaning |
| --- | --- |
| `SOLANA_RPC` | RPC URL (default devnet). Use a paid RPC on mainnet. |
| `COLLECTION` | Core collection address. Packs and equip stay in demo mode until this and `TREASURY` are set. |
| `TREASURY` | Wallet that receives pack payments. |
| `UPDATE_SECRET` | Secret key (base58 or JSON array) allowed to update assets. Use an **Update Delegate** key, never your main wallet. |
| `PUBLIC_URL` | Public base URL of this server (used in metadata links). |
| `DATA_DIR` | Where closets and rendered art are stored (Railway volume at `/data`). |

## Devnet test
`node tools/devnet_setup.js <your-wallet> <public-url>` creates a test collection, mints 10 Gachis to your wallet and prints
the variables to set. Test packs and equip on devnet before mainnet.

## Before mainnet
- Paid packs with random items are loot boxes. Items are wallet-bound and odds are published, but get legal advice for the
  countries you sell into (including Australia) before turning paid packs on.
- After the LaunchMyNFT mint, confirm who holds the collection's update authority and add an Update Delegate for the server key.
- Rendered files are served from this server; move them to Arweave/Irys for permanence.
- Have the payment and equip flows reviewed before real funds touch them.

Base characters: CC0 pack by Broadside 2037.
