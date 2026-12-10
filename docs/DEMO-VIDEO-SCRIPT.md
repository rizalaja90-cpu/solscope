# SolScope demo video — narration script (< 3 minutes)

Target: 2:30–2:50. Record the **live demo** in a real browser at
https://rizalaja90-cpu.github.io/solscope/ (the demo runs the same checks
in the browser — no key needed). Keep the tab at 1280×800. Speak plainly;
the numbers on screen are live, so read exactly what you see.

## 0:00–0:20 — The problem
*[Screen: landing page]*
"Every Solana token looks the same in a chat — a ticker, a chart, and
someone shouting DYOR. Doing the research means five tabs: price
somewhere, liquidity somewhere else, and the mint authority buried in a
block explorer. SolScope does all of it in one run."

## 0:20–1:10 — The live run
*[Screen: type BONK, press Run due diligence; let the steps tick through]*
"Give it a ticker or a contract address. I'm checking BONK. SolScope
pulls live CoinGecko market data — price, market cap, volume, seven days
of price history — then the top DEX pairs from DexScreener, then the
onchain facts straight from Solana RPC: supply, and whether the mint and
freeze authorities are renounced."

## 1:10–2:00 — The report
*[Screen: scroll the finished report — score, memo, key numbers, sparkline, checks]*
"BONK scores 89 out of 100 — low risk. Every number cites its source:
the 164 million market cap is CoinGecko, the 189 thousand top-pair
liquidity is DexScreener, the renounced mint authority is Solana RPC.
Nine checks, each with its source next to it. Nothing here is invented —
and if a check can't fetch its data, it's skipped, not faked."

## 2:00–2:30 — A second token + close
*[Screen: run RAY, show its 82 and the red ✗ on circulating supply]*
"Same run on RAY: 82 out of 100 — still low risk, but the memo calls out
the weak point: only 49 percent of supply is circulating. That's the
whole product — a grounded memo before you buy the ticker. SolScope,
built for the Long Tail hackathon, AI Agents track. Repo and live demo in
the description."

## Recording checklist
- [ ] Record in a real browser at the live demo URL (not the sample links).
- [ ] Run BONK first, then RAY; let each run finish on screen.
- [ ] Keep it under 3:00; export at 1080p; upload to YouTube or Loom as
      unlisted/public — viewable by anyone with the link.
- [ ] Do NOT show any API key on screen. The demo never asks for one.
- [ ] If the public CoinGecko rate limit hits mid-recording, wait ~60s
      and re-run — or record the CLI (`node cli.js BONK`) as a fallback
      shot and cut it in.
