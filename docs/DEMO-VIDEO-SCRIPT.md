# SolScope demo video — finished

**Video:** `docs/demo-video.mp4` — **1:41 (101 s), 1920×1080, 30 fps, H.264 + AAC**
**Public link:** https://raw.githubusercontent.com/rizalaja90-cpu/solscope/main/docs/demo-video.mp4
(viewable by anyone with the link — plays directly in a browser)

Captured fresh from the live demo on 2026-12-10 19:31–19:32 UTC (BONK and RAY
live runs, keyless public API). Every frame is a real screenshot of the demo
running; every number in the narration matches the captured reports below.
No API key appears anywhere in the video.

## Final narration (as spoken, 9 segments)

1. **Landing (0:00–0:19)** — "Every Solana token looks the same in a chat —
   a ticker, a chart, and someone shouting D-Y-O-R. Doing the research means
   five tabs: price somewhere, liquidity somewhere else, and the mint
   authority buried in a block explorer. SolScope does all of it in one run."
2. **Typing BONK (0:19–0:24)** — "Give it a ticker or a contract address.
   I'm checking BONK."
3. **Steps ticking (0:24–0:43)** — "SolScope pulls live CoinGecko market
   data — price, market cap, volume, seven days of price history — then the
   top DEX pairs from DexScreener, then the onchain facts straight from
   Solana RPC: supply, and whether the mint and freeze authorities are
   renounced."
4. **BONK score (0:43–0:48)** — "BONK scores 82 out of 100 — low risk."
5. **BONK key numbers (0:48–1:00)** — "Every number cites its source: the
   165 million dollar market cap is CoinGecko, the 189 thousand dollar
   top-pair liquidity is DexScreener."
6. **BONK onchain (1:00–1:08)** — "And the renounced mint and freeze
   authorities come straight from Solana RPC — with five recent signatures
   onchain."
7. **BONK checks (1:08–1:18)** — "Nine checks, each with its source next to
   it. Nothing here is invented — and if a check can't fetch its data, it's
   skipped, not faked."
8. **RAY memo (1:18–1:28)** — "Same run on RAY: 82 out of 100 — still low
   risk, but the memo calls out the weak point: only 49 percent of supply
   is circulating."
9. **Close (1:28–1:41)** — "That's the whole product — a grounded memo
   before you buy the ticker. SolScope, built for the Long Tail hackathon,
   AI Agents track. Repo and live demo in the description."

## Captured report values (2026-12-10 19:31–19:32 UTC)

- **BONK — 82/100 LOW risk.** Price $0.00000187, market cap $164.98M, 24h
  volume $16.05M, top-pair liquidity $189.1K (Meteora), mint + freeze
  authority renounced, 5 recent signatures, 100% of supply circulating,
  top pair 511 days old. 9 checks, no red flags.
- **RAY — 82/100 LOW risk.** Price $1.17, market cap $316.70M, 24h volume
  $12.69M, top-pair liquidity $5.30M (Raydium), mint + freeze authority
  renounced, 5 recent signatures, 49% of supply circulating (the ✗ check),
  top pair 1,474 days old. 9 checks, no red flags.

Fresh screenshots (re-captured with the video, replacing the stale ones that
showed the old scores): `docs/screenshots/01-landing.png`,
`02-report-bonk.png`, `03-report-ray.png`.

## How the video was made

- Live demo driven in headless Chromium: typed BONK, let the steps tick,
  captured each report section; then RAY the same way.
- Voiceover: spoken-audio narration (English, default voice), one clip per
  segment, timed to its shot.
- Assembly: ffmpeg, 1920×1080, gentle Ken Burns zoom on each still, fade
  in/out. Verified: decodes end to end, duration 101 s (< 3:00).

## Recording checklist (for a re-record)

- [ ] Record in a real browser at the live demo URL (not the sample links).
- [ ] Run BONK first, then RAY; let each run finish on screen.
- [ ] Keep it under 3:00; export at 1080p; upload to YouTube or Loom as
      unlisted/public — viewable by anyone with the link.
- [ ] Do NOT show any API key on screen. The demo never asks for one.
- [ ] If the public CoinGecko rate limit hits mid-recording, wait ~60s
      and re-run — or record the CLI (`node cli.js BONK`) as a fallback
      shot and cut it in.
