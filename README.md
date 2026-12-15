# GACHI

500 3D anime PFPs on Solana (Metaplex Core), minted through card packs: Gachi Drops can pull a Gachi NFT (minted to the
opener), SOL back or pieces; item packs fill a wallet-bound closet of outfits, eyes, hair, headgear, dyes, masks, faces,
poses, animations, backgrounds and effects. Holders dress their Gachi for free; saving updates the NFT's image, MP4 loop
and traits on-chain. A progressive jackpot, fed by 5% of every payment, can hit on any pull.

## How it works
- `public/` — the site. `gachi.js` runs the pack shelf, the tear-and-flip opening, wallet and closet; `studio.js` assembles a Gachi live on a
  canvas from pre-rendered Blender layers in `public/w/` (skin, eyes, outfit, hair, mask, headgear + face frames for animations).
  `w/items.json` is the item catalog (228 items, five rarities), the item packs and Gachi Drops with their odds, and the market prices.
  Packs are slot-based like card packs: `cards − 1` filler slots roll on `filler`, the last (hit) slot on `hit`.
- `wardrobe.js` — the API:
  - `POST /api/pack/quote` → the wallet pays the tier price to `TREASURY` with memo `GACHI:<nonce>` → `POST /api/pack/open`
    verifies the payment on-chain, rolls the slots with `crypto.randomInt` against the published odds and adds the pieces to
    the wallet's closet (`DATA_DIR/closets/`). On a Gachi Drop the hit slot is a Gachi NFT (`nft` %), a refund of the pack
    (`refund` %, paid from `PAYOUT_SECRET`), or a piece. The NFT is a random unminted index, created in the collection by
    the `UPDATE_SECRET` key with `META_BASE/<idx>.json` as its URI; mints that don't confirm are retried with the same asset
    key (`DATA_DIR/mints.json`), so a token is never minted twice.
  - Community codes (`node tools/codes.js add SUMMIT 100 --per-wallet 1 [--days 14] [--wallets list.txt]`) open free
    Spark Drops for only `gachiFree.fee`, with their own odds; their pieces are closet-only (wearable, never sellable).
  - Jackpot: each quote splits off `JACKPOT_PCT` of the price to the jackpot wallet in the same transaction. Every pack
    open has a `price × JACKPOT_ODDS_PER_SOL` chance to win `JACKPOT_WIN_SHARE` of that wallet's balance (the rest seeds
    the next pot). `GET /api/jackpot` shows the live pot.
  - `GET /api/equip/nonce` → the holder signs a message (free, no transaction) → `POST /api/equip` checks the signature, that
    the wallet holds the Gachi, and that every piece is in its closet or was part of the Gachi's original look; then renders a
    1024 px PNG + MP4 loop, writes metadata (`properties.gachi = { original, current }`) and updates the Core asset's URI.
  - Instant market. Every piece has a set value by rarity (`market.value` in `items.json`). Buying costs value + `market.fee`
    (5%); instant sell pays `market.sellRate` (85%) of value.
    `POST /api/shop/quote` → pay to `TREASURY` → `POST /api/shop/buy` adds a copy to the closet.
    `GET /api/sell/nonce` → the holder signs a message → `POST /api/sell` removes one copy, then pays 85% of value from the
    `PAYOUT_SECRET` hot wallet. The piece is removed before paying and only given back if the payout provably never landed
    (blockhash expired). Selling the last copy of a piece a held Gachi is wearing is refused. Per-wallet and global daily
    caps, a reserve floor on the hot wallet, and an append-only `DATA_DIR/ledger.jsonl` of every pack, buy and sell.
- Payment currency is decided server-side, so a token can be added later without changing the site.

## Environment variables
| Var | Meaning |
| --- | --- |
| `SOLANA_RPC` | RPC URL (default devnet). Use a paid RPC on mainnet. |
| `COLLECTION` | Core collection address. Packs and equip stay in demo mode until this and `TREASURY` are set. |
| `TREASURY` | Wallet that receives pack payments. |
| `UPDATE_SECRET` | Secret key (base58 or JSON array) allowed to update assets. Use an **Update Delegate** key, never your main wallet. |
| `PUBLIC_URL` | Public base URL of this server (used in metadata links). |
| `DATA_DIR` | Where closets, the ledger and rendered art are stored (Railway volume at `/data`). |
| `PAYOUT_SECRET` | Hot wallet that pays instant sells. Keep only a small float in it and top it up from the treasury. Selling stays off until set. |
| `SELL_WALLET_DAILY_SOL` | Most one wallet can sell back per UTC day (default 0.5). |
| `SELL_DAILY_SOL` | Most the house pays out per UTC day across everyone (default 5). |
| `PAYOUT_RESERVE_SOL` | Balance the hot wallet never goes below (default 0.05). |
| `GACHI_DROPS` | `1` turns on Gachi Drops (also needs `UPDATE_SECRET`, `COLLECTION` and `META_BASE`). |
| `META_BASE` | Base URL of the 500 metadata files (`<idx>.json`), ideally on Arweave. |
| `GACHI_SUPPLY` / `GACHI_RESERVED_FIRST` | Total Gachis (500) / how many of the first indices stay with the team (0). |
| `GACHI_SPARK_SOL`, `GACHI_SPARK_NFT_PCT`, `GACHI_SPARK_REFUND_PCT` (and `DROP_`, `MEGA_`) | Override a tier's price and odds. |
| `GACHI_FREE_FEE_SOL`, `GACHI_FREE_NFT_PCT`, `GACHI_FREE_REFUND_PCT` | Free community pack fee and odds (0.01 SOL, 2%, 10%). `GACHI_FREE_SELLABLE=1` lets their pieces be sold. |
| `JACKPOT_SECRET` or `JACKPOT=1` | Key of the jackpot wallet (holds the pot), or let the server make one on its volume (`DATA_DIR/jackpot-key.json`; back it up). Its address is in `GET /api/jackpot`: seed the pot by sending SOL there. Off until set. |
| `JACKPOT_PCT` / `JACKPOT_ODDS_PER_SOL` / `JACKPOT_WIN_SHARE` / `JACKPOT_MIN_SOL` | 5% of payments / 0.01 chance per SOL of pack price / winner takes 90% / pot must be at least 0.1 SOL. |

## Devnet test
`node tools/devnet_setup.js <your-wallet> <public-url>` creates a test collection, mints 10 Gachis to your wallet and prints
the variables to set. Test packs and equip on devnet before mainnet.

## Before mainnet
- Paid packs with random items are loot boxes, and instant sell lets pulled items be cashed out for SOL. Cash-out is the
  feature regulators most often point to when treating loot boxes as gambling, so get legal advice for every country you
  sell into (including Australia) before turning on paid packs or `PAYOUT_SECRET`.
- Gachi Drops are a paid chance to win an NFT or SOL, and the jackpot is a cash prize: in most places (Australia included,
  under the Interactive Gambling Act) that is gambling. Get legal advice before `GACHI_DROPS=1` or `JACKPOT_SECRET`.
- Give the server key Update Delegate rights on the collection (it creates the Gachis it mints) and keep a little SOL in it
  for mint rent (~0.003 SOL per Gachi).
- Rendered files are served from this server; move them to Arweave/Irys for permanence.
- Have the payment and equip flows reviewed before real funds touch them.

Base characters: CC0 pack by Broadside 2037.
