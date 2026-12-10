#!/usr/bin/env node
/**
 * SolScope CLI — Solana Token Due-Diligence Agent.
 *
 * Usage:
 *   node cli.js <ticker-or-mint-address> [--json]
 *
 * Examples:
 *   node cli.js BONK
 *   node cli.js DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263
 *   node cli.js RAY --json
 *
 * Optional: CG_API_KEY env var (CoinGecko Pro/Analyst key) for higher rate
 * limits and holder data. Without it the public API is used — no key needed.
 * Never commit a key: it lives only in your shell / .env (gitignored).
 */
import { runDiligence, fmtUsd, fmtPct } from './src/diligence.js';

const input = process.argv[2];
const asJson = process.argv.includes('--json');

if (!input || input === '--help' || input === '-h') {
  console.log('Usage: node cli.js <ticker-or-mint-address> [--json]');
  console.log('Example: node cli.js BONK');
  process.exit(input ? 0 : 1);
}

const apiKey = process.env.CG_API_KEY || null;
const step = (s) => {
  if (!asJson) process.stderr.write(`› ${s}\n`);
};

try {
  const report = await runDiligence(input, { apiKey, onProgress: step });

  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
    process.exit(0);
  }

  const { token, analysis } = report;
  const k = analysis.keyNumbers;
  const bar = (n) => '█'.repeat(Math.round(n / 5)) + '░'.repeat(20 - Math.round(n / 5));
  const icon = { pass: '✓', warn: '!', fail: '✗', skip: '–' };

  console.log('');
  console.log(`SolScope — due diligence: ${token.name} (${token.symbol})`);
  console.log(`Mint: ${token.address}`);
  if (token.homepage) console.log(`Site: ${token.homepage}`);
  console.log('');
  console.log(`SCORE  ${analysis.score}/100  [${bar(analysis.score)}]  RISK: ${analysis.risk}`);
  console.log('');
  console.log('KEY NUMBERS');
  console.log(`  Price            ${k.price !== null ? fmtUsd(k.price) : 'n/a'}  (CoinGecko)`);
  console.log(`  Market cap       ${fmtUsd(k.marketCap)}  (CoinGecko)`);
  console.log(`  FDV              ${fmtUsd(k.fdv)}  (CoinGecko)`);
  console.log(`  24h volume       ${fmtUsd(k.volume24h)}  (CoinGecko)`);
  console.log(`  24h change       ${fmtPct(k.change24h)}  (CoinGecko)`);
  console.log(`  7d change        ${fmtPct(k.change7d)}  (CoinGecko)`);
  console.log(`  ATH              ${fmtUsd(k.ath)} (${fmtPct(k.athChangePct)} from ATH)  (CoinGecko)`);
  console.log(`  Top-pair liq.    ${fmtUsd(k.liquidityUsd)}  (DexScreener)`);
  console.log(`  Circulating      ${k.circulatingSupply ? Math.floor(k.circulatingSupply).toLocaleString() : 'n/a'} / total ${k.totalSupply ? Math.floor(k.totalSupply).toLocaleString() : 'n/a'}  (CoinGecko / Solana)`);
  console.log(`  Holders          ${k.holders ? k.holders.toLocaleString() : 'n/a (needs Analyst key)'}  (CoinGecko)`);
  console.log('');
  console.log('CHECKS');
  for (const f of analysis.findings) {
    console.log(`  [${icon[f.status]}] ${f.label}: ${f.detail}  (${f.source})`);
  }
  if (analysis.redFlags.length) {
    console.log('');
    console.log('RED FLAGS');
    for (const r of analysis.redFlags) console.log(`  ! ${r}`);
  }
  if (report.pairs.length) {
    console.log('');
    console.log('TOP DEX PAIRS (DexScreener)');
    for (const p of report.pairs) {
      console.log(`  ${p.dex} ${p.baseSymbol}/${p.quoteSymbol} — liq ${fmtUsd(p.liquidityUsd)}, 24h vol ${fmtUsd(p.volume24h)}, 24h ${fmtPct(p.change24h)}, ${p.txns24h} txns`);
    }
  }
  if (report.comparables.length) {
    console.log('');
    console.log(`CATEGORY PEERS — ${token.categories[0] || ''} (CoinGecko)`);
    for (const c of report.comparables) {
      console.log(`  ${c.name} (${c.symbol.toUpperCase()}) — mcap ${fmtUsd(c.marketCap)}, 24h ${fmtPct(c.change24h)}`);
    }
  }
  if (report.onchain) {
    console.log('');
    console.log('ONCHAIN (Solana RPC)');
    console.log(`  Supply: ${report.onchain.supply?.toLocaleString() ?? 'n/a'} (decimals ${report.onchain.decimals ?? 'n/a'})`);
    console.log(`  Mint authority: ${report.onchain.mintAuthority ?? 'renounced'}`);
    console.log(`  Freeze authority: ${report.onchain.freezeAuthority ?? 'renounced'}`);
    console.log(`  Recent signatures: ${report.onchain.recentSignatures.length}`);
  }
  console.log('');
  console.log('MEMO');
  console.log(`  ${analysis.memo}`);
  console.log('');
  console.log(report.attribution);
  console.log('Not financial advice. Verify every number against its source before acting.');
  if (report.errors.coingecko) console.log(`Warning: CoinGecko error — ${report.errors.coingecko}`);
  if (report.errors.dexscreener) console.log(`Warning: DexScreener error — ${report.errors.dexscreener}`);
  if (report.errors.solana) console.log(`Warning: Solana RPC error — ${report.errors.solana}`);
  console.log('');
} catch (err) {
  console.error(`Error: ${err.message}`);
  process.exit(2);
}
