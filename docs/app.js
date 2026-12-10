import { runDiligence, fmtUsd, fmtPct } from './diligence.js';

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const STEPS = [
  'Resolving token…',
  'Fetching CoinGecko market data…',
  'Fetching 7-day price history…',
  'Fetching category comparables…',
  'Fetching DEX pairs…',
  'Reading Solana onchain data…',
  'Fetching holder data (optional)…',
  'Scoring…',
];

let stepEls = [];

function showSteps() {
  const ol = $('steps');
  ol.hidden = false;
  ol.innerHTML = STEPS.map((s) => `<li>${esc(s)}</li>`).join('');
  stepEls = [...ol.children];
}

function markStep(text) {
  const i = STEPS.indexOf(text);
  stepEls.forEach((li, j) => {
    li.classList.toggle('done', j < i);
    li.classList.toggle('now', j === i);
  });
  if (i === -1) stepEls.forEach((li) => li.classList.add('done'));
}

function drawSpark(points) {
  const c = $('spark');
  const ctx = c.getContext('2d');
  const W = c.width;
  const H = c.height;
  ctx.clearRect(0, 0, W, H);
  if (!points || points.length < 2) {
    ctx.fillStyle = '#8b9aa8';
    ctx.font = '14px sans-serif';
    ctx.fillText('No price history available.', 16, H / 2);
    return;
  }
  const vals = points.map((p) => p.p);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;
  const x = (i) => (i / (points.length - 1)) * (W - 24) + 12;
  const y = (v) => H - 16 - ((v - min) / span) * (H - 32);
  // grid
  ctx.strokeStyle = '#223140';
  ctx.beginPath();
  ctx.moveTo(0, y(min));
  ctx.lineTo(W, y(min));
  ctx.moveTo(0, y(max));
  ctx.lineTo(W, y(max));
  ctx.stroke();
  // area
  ctx.beginPath();
  ctx.moveTo(x(0), y(vals[0]));
  vals.forEach((v, i) => ctx.lineTo(x(i), y(v)));
  ctx.lineTo(x(vals.length - 1), H - 8);
  ctx.lineTo(x(0), H - 8);
  ctx.closePath();
  ctx.fillStyle = 'rgba(45, 212, 167, 0.12)';
  ctx.fill();
  // line
  ctx.beginPath();
  ctx.moveTo(x(0), y(vals[0]));
  vals.forEach((v, i) => ctx.lineTo(x(i), y(v)));
  ctx.strokeStyle = '#2dd4a7';
  ctx.lineWidth = 2;
  ctx.stroke();
  const up = vals[vals.length - 1] >= vals[0];
  ctx.fillStyle = up ? '#2dd4a7' : '#ff6b6b';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText(`${up ? '▲' : '▼'} ${fmtPct(((vals[vals.length - 1] - vals[0]) / vals[0]) * 100)} over 7 days`, 12, 20);
}

function cell(label, value, source) {
  return `<div class="cell"><div class="k">${esc(label)}</div><div class="v">${esc(value)}</div><div class="s">${esc(source)}</div></div>`;
}

// Authority semantics: null = renounced onchain (safe), undefined = the
// account could not be read at all (unknown — never show as renounced).
function authCell(v) {
  return v === null ? 'renounced ✓' : v === undefined ? 'could not be read' : v;
}

function render(report, isSample) {
  const { token, analysis, chart, pairs, comparables, onchain } = report;
  const k = analysis.keyNumbers;
  $('report').hidden = false;
  const note = $('sample-note');
  if (isSample) {
    note.hidden = false;
    note.textContent = `Sample report — live data captured ${new Date(report.fetchedAt).toLocaleString()}. The live demo runs these same checks in your browser; this snapshot exists so the report can be previewed without waiting on API rate limits.`;
  } else {
    note.hidden = true;
  }
  $('score').textContent = analysis.score;
  $('token-name').textContent = token.name || 'Unknown token';
  $('token-symbol').textContent = token.symbol ? `(${token.symbol})` : '';
  $('token-mint').textContent = token.address;
  const riskEl = $('risk');
  riskEl.textContent = `${analysis.risk} RISK`;
  riskEl.className = `risk ${analysis.risk.toLowerCase()}`;
  $('bar-fill').style.width = `${analysis.score}%`;
  $('memo').textContent = analysis.memo;

  $('numbers').innerHTML = [
    cell('Price', k.price !== null ? fmtUsd(k.price) : 'n/a', 'CoinGecko API'),
    cell('Market cap', fmtUsd(k.marketCap), 'CoinGecko API'),
    cell('FDV', fmtUsd(k.fdv), 'CoinGecko API'),
    cell('24h volume', fmtUsd(k.volume24h), 'CoinGecko API'),
    cell('24h change', fmtPct(k.change24h), 'CoinGecko API'),
    cell('7d change', fmtPct(k.change7d), 'CoinGecko API'),
    cell('ATH', fmtUsd(k.ath), 'CoinGecko API'),
    cell('Top-pair liquidity', fmtUsd(k.liquidityUsd), 'DexScreener API'),
    cell(
      'Circulating / total',
      `${k.circulatingSupply ? Math.floor(k.circulatingSupply).toLocaleString() : 'n/a'} / ${k.totalSupply ? Math.floor(k.totalSupply).toLocaleString() : 'n/a'}`,
      'CoinGecko API / Solana RPC',
    ),
    cell('Holders', k.holders ? k.holders.toLocaleString() : 'n/a (Analyst key)', 'CoinGecko API'),
  ].join('');

  drawSpark(chart.points);

  const icon = { pass: '✓', warn: '!', fail: '✗', skip: '–' };
  $('checks').innerHTML = analysis.findings
    .map(
      (f) =>
        `<li><span class="st ${f.status}">${icon[f.status]}</span><strong>${esc(f.label)}</strong> — ${esc(f.detail)}<span class="src">${esc(f.source)}</span></li>`,
    )
    .join('');

  const flags = $('flags');
  if (analysis.redFlags.length) {
    flags.hidden = false;
    $('flag-list').innerHTML = analysis.redFlags.map((r) => `<li>${esc(r)}</li>`).join('');
  } else {
    flags.hidden = true;
  }

  $('pairs').innerHTML = pairs.length
    ? pairs
        .map(
          (p) =>
            `<tr><td>${esc(p.dex)}</td><td>${esc(p.baseSymbol)}/${esc(p.quoteSymbol)}</td><td>${p.priceUsd ? fmtUsd(p.priceUsd) : 'n/a'}</td><td>${fmtUsd(p.liquidityUsd)}</td><td>${fmtUsd(p.volume24h)}</td><td>${fmtPct(p.change24h)}</td><td>${p.txns24h.toLocaleString()}</td></tr>`,
        )
        .join('')
    : '<tr><td colspan="7">No Solana DEX pairs found.</td></tr>';

  $('peers-title').firstChild.textContent = token.categories?.[0]
    ? `Category peers — ${token.categories[0]} `
    : 'Category peers ';
  if (comparables.length) {
    $('peers-title').hidden = false;
    $('peers-table').hidden = false;
    $('peers').innerHTML = comparables
      .map(
        (c) =>
          `<tr><td>${esc(c.name)} (${esc(c.symbol.toUpperCase())})</td><td>${fmtUsd(c.price)}</td><td>${fmtUsd(c.marketCap)}</td><td>${fmtPct(c.change24h)}</td></tr>`,
      )
      .join('');
  } else {
    $('peers-title').hidden = true;
    $('peers-table').hidden = true;
  }

  $('onchain').innerHTML = onchain
    ? [
        cell('Total supply', onchain.supply != null ? Math.floor(onchain.supply).toLocaleString() : 'could not be read', 'Solana RPC'),
        cell('Decimals', onchain.decimals ?? 'n/a', 'Solana RPC'),
        cell('Mint authority', authCell(onchain.mintAuthority), 'Solana RPC'),
        cell('Freeze authority', authCell(onchain.freezeAuthority), 'Solana RPC'),
        cell(
          'Recent signatures',
          (onchain.partialErrors || {}).signatures ? 'could not be read' : String(onchain.recentSignatures.length),
          'Solana RPC',
        ),
        ...((onchain.partialErrors && Object.keys(onchain.partialErrors).length
          ? [cell('Onchain read', `partial — ${Object.keys(onchain.partialErrors).join(', ')} could not be read; other fields populated`, 'Solana RPC')]
          : [])),
      ].join('')
    : cell('Onchain data', 'unavailable', 'Solana RPC');

  $('attribution').textContent = report.attribution;
  $('fetched-at').textContent = new Date(report.fetchedAt).toLocaleString();
  document.getElementById('report').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function run(q) {
  const btn = $('run');
  const errEl = $('error');
  errEl.hidden = true;
  $('report').hidden = true;
  btn.disabled = true;
  showSteps();
  // Optional user-pasted key, session-only: read from the input at run time,
  // never stored (no localStorage), never committed, sent only to CoinGecko.
  const key = ($('cg-key').value || '').trim() || null;
  $('key-mode').textContent = key
    ? 'Mode: CoinGecko Pro API (key provided, session-only — never stored).'
    : 'Mode: keyless public API.';
  try {
    const report = await runDiligence(q, {
      apiKey: key,
      onProgress: (s) => markStep(s),
    });
    markStep('');
    render(report);
  } catch (e) {
    markStep('');
    errEl.textContent = `Could not complete the report: ${e.message}`;
    errEl.hidden = false;
  } finally {
    btn.disabled = false;
  }
}

// The key lives only in the input element; clearing it drops it entirely.
$('clear-key').addEventListener('click', () => {
  $('cg-key').value = '';
  $('key-mode').textContent = 'Mode: keyless public API.';
  $('cg-key').focus();
});

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = $('q').value.trim();
  if (q) run(q);
});

document.querySelectorAll('.examples button').forEach((b) => {
  b.addEventListener('click', () => {
    $('q').value = b.dataset.token;
    run(b.dataset.token);
  });
});

// Deep link: ?token=BONK auto-runs a sample report (handy for judges and screenshots).
// ?sample=bonk (or ray) renders a real report captured from the live APIs
// through the same render path — labelled as a sample snapshot.
const params = new URLSearchParams(location.search);
const preset = params.get('token');
const sample = params.get('sample');
if (sample === 'bonk' || sample === 'ray') {
  $('q').value = sample.toUpperCase();
  fetch(`./sample-${sample}.json`)
    .then((r) => r.json())
    .then((report) => render(report, true))
    .catch((e) => {
      const errEl = $('error');
      errEl.textContent = `Could not load the sample report: ${e.message}`;
      errEl.hidden = false;
    });
} else if (preset) {
  $('q').value = preset;
  run(preset);
}
