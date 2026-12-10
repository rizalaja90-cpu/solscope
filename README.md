# SolScope — Solana Token Due-Diligence Agent

> **Before you buy the ticker, read the memo.**

SolScope is an AI agent for Solana tokens: give it a ticker or a contract
address and it pulls **live CoinGecko market data**, DEX data and Solana
onchain facts, then scores the token 0–100 and writes a due-diligence memo
in which **every number cites its source**. No invented figures.

Built fresh 11–15 Dec 2026 for the **Long Tail Hackathon** (Superteam ×
CoinGecko API), **AI Agents track**.
Owner: Rizal FR (rizal.aja90@gmail.com).

- **Live demo:** https://rizalaja90-cpu.github.io/solscope/
- **Track listing:** https://superteam.fun/earn/listing/long-tail-ai-agents-with-coingecko-data/
- **Demo video:** _to be recorded — script in [`docs/DEMO-VIDEO-SCRIPT.md`](docs/DEMO-VIDEO-SCRIPT.md)_

## What it does

A real problem: anyone can paste a Solana mint address into a chat and get
told "DYOR" — but doing the research means opening five tabs. SolScope
does the legwork in one run:

1. **Resolve** a ticker (`BONK`, `RAY`) or a mint address to a token.
2. **CoinGecko** — price, market cap, FDV, 24h volume, 24h/7d/30d changes,
   ATH, circulating vs total supply, 7-day price history, same-category
   comparables.
3. **DexScreener** — top Solana DEX pairs: liquidity, 24h volume, price
   change, transactions, pair age.
4. **Solana RPC** — token supply, decimals, mint authority, freeze
   authority, recent signatures.
5. **Score + memo** — 9 transparent checks (see below), a 0–100 score,
   a risk level (LOW / MEDIUM / HIGH / EXTREME), red flags, and a
   plain-language memo. Checks with missing data are skipped, never
   failed, and the score is normalised over the checks that ran.

Example: `BONK` scores **89/100 — LOW risk**; `RAY` scores **82/100 —
LOW risk** (its 49% circulating supply is the weak point).

## Screenshots

![SolScope landing page](docs/screenshots/01-landing.png)

![BONK due-diligence report — 89/100, LOW risk](docs/screenshots/02-report-bonk.png)

![RAY due-diligence report — 82/100, LOW risk](docs/screenshots/03-report-ray.png)

Sample reports are live data captured from the same APIs (see
`docs/sample-bonk.json` / `docs/sample-ray.json`, or open the demo with
`?sample=bonk`).

## Quick start

### Web demo (no install, no key)

Open https://rizalaja90-cpu.github.io/solscope/ — type a ticker or mint
address and press **Run due diligence**. Everything runs in your browser
against the public APIs. Deep links work too:
`?token=BONK` auto-runs a live report, `?sample=bonk` shows a captured one.

### CLI (Node 18+)

```bash
git clone https://github.com/rizalaja90-cpu/solscope.git
cd solscope
node cli.js BONK
node cli.js DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263 --json
```

No dependencies, no install step. An invalid address fails cleanly
(`Token not found…`) instead of inventing a report.

Optional: a CoinGecko Pro/Analyst key raises rate limits and adds holder
data. Copy `.env.example` to `.env` and set `CG_API_KEY` — it is
gitignored and **never** used in the browser demo (browser apps must never
embed a key; the demo always uses the keyless public API).

## How CoinGecko API is used

CoinGecko data is the core of the product — the score, the memo and the
chart all come from it.

| Endpoint | Used for |
| --- | --- |
| `GET /search?query=` | Resolve a ticker to a coin |
| `GET /coins/{id}` | Confirm the Solana contract address |
| `GET /coins/solana/contract/{address}` | Price, market cap, FDV, volume, changes, ATH, supply |
| `GET /coins/{id}/market_chart?days=7` | 7-day price history + sparkline + trend check |
| `GET /coins/markets?category=` | Same-category comparables |
| `GET /onchain/networks/solana/tokens/{address}/info` | Holder count (Pro/Analyst key only, CLI) |

Without a key the public API (`api.coingecko.com/api/v3`) is used with
polite 1.5s gaps between calls. With `CG_API_KEY` the CLI switches to
`pro-api.coingecko.com` and adds the holder check.

## How Solana is used

Live Solana mainnet RPC (`api.mainnet-beta.solana.com`, no key):

| Method | Used for |
| --- | --- |
| `getTokenSupply` | Total supply + decimals |
| `getAccountInfo` (jsonParsed) | Mint authority + freeze authority (renounced = safe) |
| `getSignaturesForAddress` (limit 5) | Recent onchain activity |

The two authority checks are the strongest safety signals in the score:
a live mint authority means supply can be inflated; a live freeze
authority means holdings can be frozen.

## Scoring

| Check | Weight | Source |
| --- | --- | --- |
| Top-pair liquidity | 20 | DexScreener |
| 24h volume / market cap | 15 | CoinGecko |
| Mint authority renounced | 15 | Solana RPC |
| Freeze authority renounced | 10 | Solana RPC |
| 7-day price trend | 10 | CoinGecko |
| 24h price change | 10 | CoinGecko |
| Circulating share of supply | 10 | CoinGecko / Solana |
| Top-pair age | 5 | DexScreener |
| Holder count (key only) | 5 | CoinGecko |

Hard red flags (listed separately): liquidity under $10K, live mint
authority with thin liquidity, −50% in 24h, near-zero volume for its
size, pair less than a day old.

## Attribution

Market data by [CoinGecko API](https://www.coingecko.com/en/api). DEX
data by DexScreener API. Onchain data by Solana RPC. Data is attributed
wherever it is shown, in the app and in the CLI.

Not financial advice. Verify every number against its source before acting.

## License

MIT.
