/**
 * SolScope — Solana Token Due-Diligence Agent (core module).
 *
 * Zero dependencies. Works in Node 18+ and in the browser (global fetch).
 *
 * Data sources (all live, nothing invented):
 *  - CoinGecko public API (api.coingecko.com/api/v3) — market data, price history,
 *    search, category comparables. CORE source. No key needed. Optional
 *    CG_API_KEY (CLI) or a user-pasted key (web demo, session-only) switches
 *    to the Pro API (pro-api.coingecko.com) for higher limits and onchain
 *    token info. NEVER embed a key in client code or commit one.
 *  - DexScreener public API — top DEX pairs: liquidity, 24h volume, price
 *    change, transactions, pair age; also a fallback to resolve a ticker to
 *    a mint address when CoinGecko is rate-limited. No key needed.
 *  - Solana RPC — token supply, mint authority, freeze authority, recent
 *    signatures. Primary api.mainnet-beta.solana.com with
 *    solana-rpc.publicnode.com as fallback; each method is fetched
 *    independently so one flaky call never takes the whole onchain section
 *    down. No key needed.
 *
 * Session-only in-memory caches (never persisted) keep repeat runs from
 * re-burning CoinGecko calls — the usual cause of the keyless 429.
 *
 * Every number in the report carries its source. Checks with missing data
 * are skipped (not failed) and the score is normalised over the checks
 * that actually ran.
 */

const CG_PUBLIC = 'https://api.coingecko.com/api/v3';
const CG_PRO = 'https://pro-api.coingecko.com/api/v3';
const DEX = 'https://api.dexscreener.com/latest/dex';
// Primary first; publicnode backs up getAccountInfo / getSignaturesForAddress
// (it 403s getTokenSupply on the free tier — supply falls back to the parsed
// mint account, see fetchSolanaMint). Verified live 2026-12-11: Ankr public,
// OnFinality public, GenesysGo and Alchemy demo all 403/429/dead, so they
// are NOT in this list.
const SOL_RPC_ENDPOINTS = ['https://api.mainnet-beta.solana.com', 'https://solana-rpc.publicnode.com'];

export const SOURCES = {
  coingecko: 'CoinGecko API',
  dexscreener: 'DexScreener API',
  solana: 'Solana RPC (mainnet-beta + fallback)',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Session-only in-memory caches (never persisted, never written to disk).
// Repeat runs in one tab/process reuse fresh data instead of re-burning
// CoinGecko calls — two back-to-back keyless runs are what trips the 429.
const CG_CACHE_TTL_MS = 90_000;
const cgCache = new Map(); // 'pub|pro:<url>' -> { at, data }
const RESOLVE_CACHE_TTL_MS = 10 * 60_000;
const resolveCache = new Map(); // query (lowercase) -> { at, identity }

export function isMintAddress(s) {
  return typeof s === 'string' && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s.trim());
}

function cgBase(apiKey) {
  return apiKey ? CG_PRO : CG_PUBLIC;
}

function cgHeaders(apiKey) {
  const h = { accept: 'application/json' };
  if (apiKey) h['x-cg-pro-api-key'] = apiKey;
  return h;
}

async function cgGet(path, { apiKey = null, params = {}, noKeyDelay = 0 } = {}) {
  const url = new URL(cgBase(apiKey) + path);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) url.searchParams.set(k, v);
  }
  if (noKeyDelay) await sleep(noKeyDelay);
  const cacheKey = `${apiKey ? 'pro' : 'pub'}:${url.toString()}`;
  const hit = cgCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CG_CACHE_TTL_MS) return hit.data;
  const res = await fetch(url.toString(), { headers: cgHeaders(apiKey) });
  if (res.status === 429) {
    const err = new Error(
      'CoinGecko rate limit (429). Public API allows only a few calls per minute — wait ~60s and retry, or set CG_API_KEY for higher limits.',
    );
    err.code = 'CG_RATE_LIMIT';
    err.status = 429;
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`CoinGecko ${path} failed: HTTP ${res.status}`);
    err.code = 'CG_HTTP';
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  cgCache.set(cacheKey, { at: Date.now(), data });
  return data;
}

async function dexGet(path) {
  const res = await fetch(DEX + path);
  if (!res.ok) throw new Error(`DexScreener ${path} failed: HTTP ${res.status}`);
  return res.json();
}

async function solRpcOne(url, method, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`Solana RPC ${method} failed: HTTP ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(`Solana RPC ${method}: ${json.error.message}`);
  return json.result;
}

/**
 * One RPC method with endpoint fallback + retry. mainnet-beta is the
 * primary; publicnode backs it up. A single flaky call must never take the
 * whole onchain section down — callers fetch each method independently
 * (see fetchSolanaMint).
 */
async function solRpc(method, params) {
  let lastErr = null;
  for (const url of SOL_RPC_ENDPOINTS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await solRpcOne(url, method, params);
      } catch (e) {
        lastErr = e;
        if (attempt === 0) await sleep(500);
      }
    }
  }
  throw lastErr;
}

/** Resolve a ticker or a mint address to a token identity. */
export async function resolveToken(input, { apiKey = null } = {}) {
  const q = String(input).trim();
  const gap = apiKey ? 0 : 1500;
  if (isMintAddress(q)) {
    return { address: q, coingeckoId: null, name: null, symbol: null };
  }
  const cached = resolveCache.get(q.toLowerCase());
  if (cached && Date.now() - cached.at < RESOLVE_CACHE_TTL_MS) return cached.identity;
  // Ticker / name: CoinGecko search, then confirm the Solana contract
  // address from the coin detail (search results carry no platform data).
  let data;
  try {
    data = await cgGet('/search', { apiKey, params: { query: q }, noKeyDelay: gap });
  } catch (e) {
    if (e.code === 'CG_RATE_LIMIT') {
      // Fallback: resolve the ticker from DexScreener's top Solana pair
      // instead of burning more CoinGecko calls while rate-limited.
      // The contract call afterwards still uses CoinGecko, so the report
      // keeps its core source; only the lookup moved.
      const dex = await dexGet(`/search?q=${encodeURIComponent(q)}`);
      const pairs = (dex.pairs || [])
        .filter((p) => p.chainId === 'solana')
        .sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
      const top = pairs[0];
      if (top?.baseToken?.address) {
        const identity = {
          address: top.baseToken.address,
          coingeckoId: null,
          name: top.baseToken.name || null,
          symbol: top.baseToken.symbol || null,
        };
        resolveCache.set(q.toLowerCase(), { at: Date.now(), identity });
        return identity;
      }
    }
    throw e;
  }
  const coins = data.coins || [];
  const sameSymbol = coins.filter((c) => c.symbol && c.symbol.toUpperCase() === q.toUpperCase());
  const candidates = (sameSymbol.length ? sameSymbol : coins).slice(0, 3);
  for (const c of candidates) {
    try {
      const detail = await cgGet(`/coins/${c.id}`, {
        apiKey,
        params: { localization: 'false', tickers: 'false', market_data: 'false', community_data: 'false', developer_data: 'false' },
        noKeyDelay: gap,
      });
      const addr = detail?.platforms?.solana;
      if (addr) {
        const identity = { address: addr, coingeckoId: c.id, name: c.name, symbol: c.symbol };
        resolveCache.set(q.toLowerCase(), { at: Date.now(), identity });
        return identity;
      }
    } catch {
      // Try the next candidate.
    }
  }
  if (!candidates.length) throw new Error(`No token found for "${q}" on CoinGecko.`);
  throw new Error(`"${q}" has no Solana contract address on CoinGecko — try a contract address instead.`);
}

/** Full CoinGecko market data for a Solana contract address. */
export async function fetchCoinGeckoContract(address, { apiKey = null } = {}) {
  const gap = apiKey ? 0 : 1500;
  return cgGet(`/coins/solana/contract/${address}`, {
    apiKey,
    params: { localization: 'false', tickers: 'false', community_data: 'false', developer_data: 'false' },
    noKeyDelay: gap,
  });
}

export async function fetchMarketChart(coingeckoId, { apiKey = null, days = 7 } = {}) {
  const gap = apiKey ? 0 : 1500;
  return cgGet(`/coins/${coingeckoId}/market_chart`, {
    apiKey,
    params: { vs_currency: 'usd', days },
    noKeyDelay: gap,
  });
}

export async function fetchCategoryPeers(categoryId, { apiKey = null } = {}) {
  if (!categoryId) return [];
  const gap = apiKey ? 0 : 1500;
  const rows = await cgGet('/coins/markets', {
    apiKey,
    params: { vs_currency: 'usd', category: categoryId, order: 'market_cap_desc', per_page: 6, sparkline: false },
    noKeyDelay: gap,
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    symbol: r.symbol,
    price: r.current_price,
    marketCap: r.market_cap,
    volume24h: r.total_volume,
    change24h: r.price_change_percentage_24h,
  }));
}

/** DexScreener top pairs for a mint address (sorted by liquidity desc). */
export async function fetchDexPairs(address) {
  const data = await dexGet(`/tokens/${address}`);
  const pairs = (data.pairs || [])
    .filter((p) => p.chainId === 'solana')
    .sort((a, b) => (b.liquidity?.usd || 0) - (a.liquidity?.usd || 0));
  return pairs.slice(0, 3).map((p) => ({
    dex: p.dexId,
    pairAddress: p.pairAddress,
    baseSymbol: p.baseToken?.symbol,
    quoteSymbol: p.quoteToken?.symbol,
    priceUsd: p.priceUsd ? Number(p.priceUsd) : null,
    liquidityUsd: p.liquidity?.usd ?? null,
    volume24h: p.volume?.h24 ?? null,
    change24h: p.priceChange?.h24 ?? null,
    change6h: p.priceChange?.h6 ?? null,
    change5m: p.priceChange?.m5 ?? null,
    txns24h: (p.txns?.h24?.buys || 0) + (p.txns?.h24?.sells || 0),
    buys24h: p.txns?.h24?.buys ?? null,
    sells24h: p.txns?.h24?.sells ?? null,
    pairCreatedAt: p.pairCreatedAt ?? null,
    url: p.url,
    fdv: p.fdv ?? null,
    marketCap: p.marketCap ?? null,
  }));
}

/**
 * Solana onchain mint facts: supply, authorities, recent activity.
 *
 * Each method is fetched INDEPENDENTLY (allSettled): one flaky RPC call
 * used to take the whole onchain section down to "unavailable" — that is
 * what happened in the live browser check (11 Dec 2026 ~01:02 WIB).
 * A failed method is reported in `partialErrors`; the fields it feeds
 * show "could not be read" instead of silently vanishing.
 *
 * Authority semantics (never conflate them):
 *  - null      = the authority is renounced (read onchain, safe)
 *  - undefined = the account could not be read at all (unknown, skipped)
 *  - string    = authority is still live (fails the check)
 */
export async function fetchSolanaMint(address) {
  const [supplyRes, accountRes, sigsRes] = await Promise.allSettled([
    solRpc('getTokenSupply', [address]),
    solRpc('getAccountInfo', [address, { encoding: 'jsonParsed' }]),
    solRpc('getSignaturesForAddress', [address, { limit: 5 }]),
  ]);
  const supply = supplyRes.status === 'fulfilled' ? supplyRes.value : null;
  const account = accountRes.status === 'fulfilled' ? accountRes.value : null;
  const sigs = sigsRes.status === 'fulfilled' ? sigsRes.value : null;
  if (!supply && !account && !sigs) {
    throw new Error('Solana RPC unavailable: all three onchain calls failed on every endpoint.');
  }
  const parsed = account?.value?.data?.parsed?.info || null;
  // Supply fallback: the parsed mint account itself carries raw supply.
  const supplyFromAccount =
    parsed?.supply !== undefined && parsed?.decimals !== undefined
      ? Number(parsed.supply) / 10 ** parsed.decimals
      : null;
  const partialErrors = {};
  if (supplyRes.status === 'rejected') partialErrors.supply = supplyRes.reason?.message || 'failed';
  if (accountRes.status === 'rejected') partialErrors.account = accountRes.reason?.message || 'failed';
  if (sigsRes.status === 'rejected') partialErrors.signatures = sigsRes.reason?.message || 'failed';
  return {
    supply: supply?.value?.uiAmount ?? supplyFromAccount,
    supplyRaw: supply?.value?.amount ?? parsed?.supply ?? null,
    decimals: supply?.value?.decimals ?? parsed?.decimals ?? null,
    mintAuthority: parsed ? parsed.mintAuthority : undefined, // null = renounced
    freezeAuthority: parsed ? parsed.freezeAuthority : undefined, // null = renounced
    recentSignatures: (sigs || []).map((s) => ({ signature: s.signature, slot: s.slot, blockTime: s.blockTime })),
    partialErrors,
  };
}

/** Pro-only enrichment (needs CG_API_KEY): holder count, GT score, authorities. */
export async function fetchProTokenInfo(address, apiKey) {
  if (!apiKey) return null;
  try {
    const data = await cgGet(`/onchain/networks/solana/tokens/${address}/info`, { apiKey });
    const a = data?.data?.attributes || {};
    return {
      holderCount: a.holder_count ?? null,
      gtScore: a.gt_score ?? null,
      mintAuthority: a.mint_authority ?? null,
      freezeAuthority: a.freeze_authority ?? null,
      coingeckoRank: a.coingecko_rank ?? null,
    };
  } catch {
    return null; // Pro info is a bonus; a failure must not sink the report.
  }
}

const fmtUsd = (n) =>
  n === null || n === undefined || Number.isNaN(n)
    ? 'n/a'
    : n >= 1e9
      ? `$${(n / 1e9).toFixed(2)}B`
      : n >= 1e6
        ? `$${(n / 1e6).toFixed(2)}M`
        : n >= 1e3
          ? `$${(n / 1e3).toFixed(1)}K`
          : n >= 0.01
            ? `$${Number(n).toFixed(2)}`
            : n > 0
              ? `$${Number(n).toPrecision(3)}`
              : '$0.00';

const fmtPct = (n) => (n === null || n === undefined || Number.isNaN(n) ? 'n/a' : `${Number(n) > 0 ? '+' : ''}${Number(n).toFixed(1)}%`);

/**
 * Score the gathered data. Checks with missing data are skipped and the
 * score is normalised over the checks that ran, so a no-key run is never
 * punished for data it could not fetch.
 */
export function analyze({ cg, chart, dexPairs, sol, proInfo, comparables }) {
  const md = cg?.market_data || {};
  const findings = [];
  let earned = 0;
  let possible = 0;

  const check = (id, label, max, status, detail, source, value) => {
    if (status === 'skip') {
      findings.push({ id, label, status, detail, source, value });
      return;
    }
    possible += max;
    if (status === 'pass') earned += max;
    else if (status === 'warn') earned += Math.round(max / 2);
    findings.push({ id, label, status, detail, source, value });
  };

  // 1. Liquidity (DexScreener, top Solana pair)
  const top = dexPairs?.[0] || null;
  const liq = top?.liquidityUsd ?? null;
  check(
    'liquidity',
    'Top-pair liquidity',
    20,
    liq === null ? 'skip' : liq >= 1e6 ? 'pass' : liq >= 250000 ? 'pass' : liq >= 50000 ? 'warn' : liq >= 10000 ? 'warn' : 'fail',
    liq === null
      ? 'No Solana DEX pair found.'
      : `Top pair (${top.dex}) holds ${fmtUsd(liq)} liquidity.`,
    SOURCES.dexscreener,
    liq,
  );

  // 2. Volume / market cap (CoinGecko)
  const mcap = md.market_cap?.usd ?? null;
  const vol24 = md.total_volume?.usd ?? null;
  const volRatio = mcap && vol24 ? vol24 / mcap : null;
  check(
    'volume',
    '24h volume vs market cap',
    15,
    volRatio === null ? 'skip' : volRatio >= 0.3 ? 'pass' : volRatio >= 0.1 ? 'pass' : volRatio >= 0.03 ? 'warn' : 'fail',
    volRatio === null
      ? 'Volume or market cap unavailable.'
      : `24h volume ${fmtUsd(vol24)} is ${(volRatio * 100).toFixed(1)}% of a ${fmtUsd(mcap)} market cap.`,
    SOURCES.coingecko,
    volRatio,
  );

  // 3. Mint authority (Solana RPC, pro info as fallback)
  const mintAuth = sol?.mintAuthority !== undefined ? sol.mintAuthority : (proInfo?.mintAuthority ?? undefined);
  check(
    'mint-authority',
    'Mint authority renounced',
    15,
    mintAuth === undefined || mintAuth === null ? (mintAuth === null ? 'pass' : 'skip') : 'fail',
    mintAuth === null
      ? 'Mint authority is renounced — no new tokens can be minted.'
      : mintAuth === undefined
        ? 'Mint authority could not be read onchain.'
        : `Mint authority is still live (${mintAuth}) — supply can be inflated.`,
    mintAuth === undefined ? SOURCES.solana : SOURCES.solana,
    mintAuth,
  );

  // 4. Freeze authority
  const freezeAuth = sol?.freezeAuthority !== undefined ? sol.freezeAuthority : (proInfo?.freezeAuthority ?? undefined);
  check(
    'freeze-authority',
    'Freeze authority renounced',
    10,
    freezeAuth === undefined || freezeAuth === null ? (freezeAuth === null ? 'pass' : 'skip') : 'fail',
    freezeAuth === null
      ? 'Freeze authority is renounced — holdings cannot be frozen.'
      : freezeAuth === undefined
        ? 'Freeze authority could not be read onchain.'
        : `Freeze authority is still live (${freezeAuth}) — holdings can be frozen.`,
    SOURCES.solana,
    freezeAuth,
  );

  // 5. 7-day price trend (CoinGecko chart)
  const prices = chart?.prices || [];
  let trend7d = null;
  if (prices.length >= 2) {
    const first = prices[0][1];
    const last = prices[prices.length - 1][1];
    trend7d = first > 0 ? ((last - first) / first) * 100 : null;
  }
  check(
    'trend-7d',
    '7-day price trend',
    10,
    trend7d === null ? 'skip' : trend7d > -10 ? 'pass' : trend7d > -30 ? 'warn' : 'fail',
    trend7d === null ? 'No 7-day price history.' : `Price moved ${fmtPct(trend7d)} over the last 7 days.`,
    SOURCES.coingecko,
    trend7d,
  );

  // 6. 24h price change
  const ch24 = md.price_change_percentage_24h ?? null;
  check(
    'change-24h',
    '24h price change',
    10,
    ch24 === null ? 'skip' : ch24 > -5 ? 'pass' : ch24 > -20 ? 'warn' : 'fail',
    ch24 === null ? 'No 24h change data.' : `Price moved ${fmtPct(ch24)} in the last 24h.`,
    SOURCES.coingecko,
    ch24,
  );

  // 7. Circulating vs total supply
  const circ = md.circulating_supply ?? null;
  const total = md.total_supply ?? sol?.supply ?? null;
  const circRatio = circ && total ? circ / total : null;
  check(
    'supply',
    'Circulating share of supply',
    10,
    circRatio === null ? 'skip' : circRatio >= 0.8 ? 'pass' : circRatio >= 0.5 ? 'warn' : 'fail',
    circRatio === null
      ? 'Supply breakdown unavailable.'
      : `${(circRatio * 100).toFixed(0)}% of supply is circulating — the rest can still hit the market.`,
    SOURCES.coingecko,
    circRatio,
  );

  // 8. Pair age
  const created = top?.pairCreatedAt ?? null;
  const ageDays = created ? (Date.now() - created) / 86400000 : null;
  check(
    'pair-age',
    'Top-pair age',
    5,
    ageDays === null ? 'skip' : ageDays >= 30 ? 'pass' : ageDays >= 7 ? 'warn' : 'fail',
    ageDays === null
      ? 'Pair creation time unknown.'
      : `Top pair is ${ageDays >= 1 ? `${ageDays.toFixed(0)} days` : `${(ageDays * 24).toFixed(1)} hours`} old.`,
    SOURCES.dexscreener,
    ageDays,
  );

  // 9. Holder count (Pro/Analyst key only)
  const holders = proInfo?.holderCount ?? null;
  check(
    'holders',
    'Holder count',
    5,
    holders === null ? 'skip' : holders >= 10000 ? 'pass' : holders >= 1000 ? 'warn' : 'fail',
    holders === null
      ? 'Holder data needs a CoinGecko Analyst key (optional).'
      : `${holders.toLocaleString()} holders.`,
    SOURCES.coingecko,
    holders,
  );

  const score = possible > 0 ? Math.round((earned / possible) * 100) : 0;
  const risk = score >= 80 ? 'LOW' : score >= 60 ? 'MEDIUM' : score >= 40 ? 'HIGH' : 'EXTREME';

  const redFlags = [];
  if (liq !== null && liq < 10000) redFlags.push('Very thin liquidity (under $10K) — a single sell can crash the price.');
  if (mintAuth && liq !== null && liq < 250000) redFlags.push('Mint authority is live while liquidity is thin — supply can be inflated into a shallow pool.');
  if (ch24 !== null && ch24 < -50) redFlags.push('Down more than 50% in 24h — momentum is sharply negative.');
  if (volRatio !== null && volRatio < 0.01 && (mcap || 0) > 1e6) redFlags.push('Almost no trading volume for its size — the market looks dead.');
  if (ageDays !== null && ageDays < 1) redFlags.push('Top pair is less than a day old — brand-new and unproven.');

  const name = cg?.name || 'Unknown token';
  const symbol = (cg?.symbol || '').toUpperCase();
  const price = md.current_price?.usd ?? top?.priceUsd ?? null;

  const memoLines = [
    `${name} (${symbol}) scores ${score}/100 — ${risk} risk.`,
    price !== null ? `Price ${price < 0.01 ? `$${price}` : fmtUsd(price)} with a ${fmtUsd(mcap)} market cap and ${fmtUsd(vol24)} traded in 24h.` : 'No live price available.',
    redFlags.length ? `Red flags: ${redFlags.join(' ')}` : 'No hard red flags in the checks that ran.',
    `Strongest points: ${findings.filter((f) => f.status === 'pass').map((f) => f.label).join(', ') || 'none'}.`,
    `Weakest points: ${findings.filter((f) => f.status === 'fail').map((f) => f.label).join(', ') || 'none'}.`,
    'This is a data memo, not financial advice. Verify every number against its source before acting.',
  ];

  return {
    score,
    risk,
    earned,
    possible,
    findings,
    redFlags,
    memo: memoLines.join(' '),
    keyNumbers: {
      price,
      marketCap: mcap,
      fdv: md.fully_diluted_valuation?.usd ?? top?.fdv ?? null,
      volume24h: vol24,
      change24h: ch24,
      change7d: md.price_change_percentage_7d ?? trend7d,
      change30d: md.price_change_percentage_30d ?? null,
      ath: md.ath?.usd ?? null,
      athChangePct: md.ath_change_percentage?.usd ?? null,
      liquidityUsd: liq,
      circulatingSupply: circ,
      totalSupply: total,
      holders,
    },
  };
}

/** Full pipeline: resolve → fetch → analyse. onProgress(step) is called along the way. */
export async function runDiligence(input, { apiKey = null, onProgress = () => {} } = {}) {
  const startedAt = new Date().toISOString();
  onProgress('Resolving token…');
  const identity = await resolveToken(input, { apiKey });
  const address = identity.address;
  if (!address) throw new Error(`"${input}" has no Solana contract address on CoinGecko — try a contract address instead.`);

  onProgress('Fetching CoinGecko market data…');
  let cg = null;
  let cgError = null;
  try {
    cg = await fetchCoinGeckoContract(address, { apiKey });
  } catch (e) {
    cgError = e.message;
  }
  const coingeckoId = cg?.id || identity.coingeckoId;

  onProgress('Fetching 7-day price history…');
  let chart = null;
  if (coingeckoId) {
    try {
      chart = await fetchMarketChart(coingeckoId, { apiKey });
    } catch {
      chart = null;
    }
  }

  onProgress('Fetching category comparables…');
  let comparables = [];
  const category = cg?.categories?.[0] || null;
  if (category && coingeckoId) {
    try {
      comparables = (await fetchCategoryPeers(category, { apiKey })).filter((c) => c.id !== coingeckoId).slice(0, 5);
    } catch {
      comparables = [];
    }
  }

  onProgress('Fetching DEX pairs…');
  let dexPairs = [];
  let dexError = null;
  try {
    dexPairs = await fetchDexPairs(address);
  } catch (e) {
    dexError = e.message;
  }

  onProgress('Reading Solana onchain data…');
  let sol = null;
  let solError = null;
  try {
    sol = await fetchSolanaMint(address);
    const failed = Object.keys(sol.partialErrors || {});
    if (failed.length) {
      solError = `Solana RPC partial: ${failed.join(', ')} could not be read; the other onchain fields still populated.`;
    }
  } catch (e) {
    solError = e.message;
  }

  onProgress('Fetching holder data (optional)…');
  const proInfo = await fetchProTokenInfo(address, apiKey);

  onProgress('Scoring…');
  if (!cg && dexPairs.length === 0 && !sol) {
    throw new Error(
      `Token not found: no CoinGecko listing, no DEX pairs and no onchain mint for "${input}". Check the address or ticker and try again.`,
    );
  }
  const analysis = analyze({ cg, chart, dexPairs, sol, proInfo, comparables });

  const spark = (chart?.prices || [])
    .filter((_, i, arr) => i % Math.max(1, Math.floor(arr.length / 28)) === 0)
    .map(([t, p]) => ({ t, p }));

  return {
    product: 'SolScope — Solana Token Due-Diligence Agent',
    input: String(input),
    fetchedAt: startedAt,
    token: {
      address,
      name: cg?.name || identity.name,
      symbol: (cg?.symbol || identity.symbol || '').toUpperCase(),
      coingeckoId,
      image: cg?.image?.small || null,
      homepage: cg?.links?.homepage?.[0] || null,
      categories: cg?.categories || [],
    },
    analysis,
    chart: { days: 7, points: spark },
    pairs: dexPairs,
    comparables,
    onchain: sol,
    proInfo,
    errors: { coingecko: cgError, dexscreener: dexError, solana: solError },
    dataSources: [
      { name: SOURCES.coingecko, what: 'Price, market cap, volume, price history, categories, comparables' },
      { name: SOURCES.dexscreener, what: 'Top DEX pairs, liquidity, 24h volume, pair age' },
      { name: SOURCES.solana, what: 'Token supply, mint authority, freeze authority, recent signatures' },
    ],
    attribution: 'Market data by CoinGecko API. DEX data by DexScreener API. Onchain data by Solana RPC.',
  };
}

export { fmtUsd, fmtPct };
