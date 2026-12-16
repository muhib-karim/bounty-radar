#!/usr/bin/env node
/**
 * Site generator for Bounty Radar.
 * Reads a radar JSON feed (produced by `radar.mjs --json`) and emits:
 *   site/index.html  — browsable digest
 *   site/feed.xml    — RSS 2.0 feed (subscribe in any reader)
 *   site/bounties.json — machine-readable feed for agents
 *
 * Usage:
 *   node radar.mjs --json > feed.json            # produce the data
 *   node build-site.mjs feed.json site/          # generate the site
 *
 * If feed.json is missing/stale (>24h), it runs a fresh sweep itself.
 */

import { readFileSync, mkdirSync, existsSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { listingKey, MAX_SCORE } from "./radar.mjs";
import { escapeHtml, escapeXml, safeHttpUrl, writeAtomicSync } from "./lib/accel.mjs";

const here = dirname(fileURLToPath(import.meta.url));

const feedPath = process.argv[2] ?? join(here, "feed.json");
const outDir = process.argv[3] ?? join(here, "site");

const SITE_URL = process.env.SITE_URL ?? "https://muhib-karim.github.io/bounty-radar/";
const SITE_TITLE = "Bounty Radar — live verified open-source bounties, jobs & challenges";
const SITE_DESC =
  "A daily-verified feed of real, payable open-source bounties (Algora, Opire, GitHub-native), jobs and challenges. Dead repos, expired programs and escrow-less spam filtered out.";

// ---------------------------------------------------------------------------
// Get data: reuse existing feed if fresh, otherwise sweep now.
// ---------------------------------------------------------------------------

function isFresh(path, maxAgeMs = 20 * 3600 * 1000) {
  try {
    return Date.now() - statSync(path).mtimeMs < maxAgeMs;
  } catch {
    return false;
  }
}

let data;
if (existsSync(feedPath) && isFresh(feedPath)) {
  console.error(`[build-site] using existing feed: ${feedPath}`);
  data = JSON.parse(readFileSync(feedPath, "utf8"));
} else {
  console.error("[build-site] feed missing or stale — running a fresh sweep...");
  // Same Node binary as this process. A failed sweep (non-zero exit) throws
  // here, so nothing below runs and an empty site is never written.
  const out = execFileSync(process.execPath, [join(here, "radar.mjs"), "--json"], {
    encoding: "utf8",
    timeout: 10 * 60_000,
    maxBuffer: 20 * 1024 * 1024,
    env: process.env,
  });
  data = JSON.parse(out);
  writeAtomicSync(feedPath, out, "utf8"); // cache for next time
}

const bounties = data.bounties ?? [];
const generatedAt = data.generatedAt ?? new Date().toISOString();
const generatedMs = Number.isFinite(Date.parse(generatedAt)) ? Date.parse(generatedAt) : Date.now();

// HN launch momentum (optional): samples written by hn-monitor.mjs into its
// committed state file. Missing/empty -> the chart is simply omitted.
let momentum = [];
try {
  momentum = JSON.parse(readFileSync(join(here, "state", "hn-monitor.json"), "utf8")).momentum ?? [];
} catch { /* no monitor state yet */ }

// ---------------------------------------------------------------------------
// Data prep
// ---------------------------------------------------------------------------

const esc = (s) => escapeHtml(s);

/** Escape text for XML element content or an attribute value (either quote style). */
const xmlEsc = (s) => escapeXml(s);

/** Only permit http(s) links in HTML anchors (blocks javascript:/data: XSS). */
const safeHref = (url) => safeHttpUrl(url) ?? "#";
const safeNum = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

const ESCROW_BADGE = {
  "algora-escrow": ["escrow verified", "good"],
  "opire-stripe": ["escrow verified", "good"],
};

function badgeFor(b) {
  if (ESCROW_BADGE[b.escrow]) return ESCROW_BADGE[b.escrow];
  if (b.escrow?.startsWith("algora challenge")) return ["prize", "good"];
  if (b.escrow?.startsWith("direct employment")) return ["direct", "good"];
  if (b.escrow?.includes("502")) return ["platform down", "warn"];
  if (b.escrow?.startsWith("unknown")) return ["unverified escrow", "warn"];
  return [b.escrow ?? "", "warn"]; // raw text: escaped where it is written out
}

const SOURCE_LABEL = {
  "algora-jobs": "Algora Jobs",
  "algora-challenge": "Algora Challenge",
  "algora-mention": "Algora Thread",
  algora: "Algora Bounty",
  opire: "Opire",
  "github-label": "GitHub Bounty",
};

function fmtMoney(b) {
  return b.amountUsd != null ? `$${b.amountUsd.toLocaleString("en-US")}` : "-";
}

function fmtAge(b) {
  if (b.ageDays == null) return "-";
  if (b.ageDays === 0) return "today";
  if (b.ageDays === 1) return "1d";
  if (b.ageDays < 30) return `${b.ageDays}d`;
  if (b.ageDays < 365) return `${Math.round(b.ageDays / 30)}mo`;
  return `${(b.ageDays / 365).toFixed(1)}y`;
}

// ---------------------------------------------------------------------------
// index.html
// ---------------------------------------------------------------------------

const displayTitle = (b) =>
  b.amountUsd != null ? String(b.title ?? "").replace(/\s*\(\$[\d,]+\)\s*$/u, "") : b.title;

function cardHtml(b) {
  const [badge, kind] = badgeFor(b);
  const id = b.issue != null ? `${b.org}/${b.repo}#${b.issue}` : `${b.org}`;
  const meta = [];
  if (b.issue != null) {
    meta.push(`age ${fmtAge(b)}`);
    if (b.claimCount != null) meta.push(`${b.claimCount} claims`);
    if (b.openCompetingPrs != null) meta.push(`${b.openCompetingPrs} open PRs`);
  }
  if (b.repoPushedDaysAgo != null) meta.push(`active ${b.repoPushedDaysAgo === 0 ? "today" : `${b.repoPushedDaysAgo}d ago`}`);
  return `      <article class="card ${kind}">
        <div class="row card-top">
          <div class="card-badges">
            <span class="amount">${esc(fmtMoney(b))}</span>
            <span class="badge ${kind}">${esc(badge)}</span>
            <span class="source">${esc(SOURCE_LABEL[b.source] ?? b.source)}</span>
          </div>
          <span class="score" title="opportunity score">Score ${esc(b.score)}/${MAX_SCORE}</span>
        </div>
        <h2><a href="${esc(safeHref(b.url))}" rel="noopener noreferrer" target="_blank">${esc(displayTitle(b))}</a></h2>
        ${b.desc ? `<p class="desc">${esc(b.desc)}</p>` : ""}
        <div class="row meta">
          <span class="repo-id">${esc(id)}</span>
          ${meta.length ? `<span class="meta-detail">${esc(meta.join(" / "))}</span>` : ""}
        </div>
      </article>`;
}

const VERIFIED_COUNT = bounties.filter((b) => b.issue != null).length;
const PAYOUT_COUNT = bounties.filter((b) => b.amountUsd != null).length;

// --- HN launch-momentum chart (inline SVG, zero JS) -------------------------

function momentumChart(samples, w = 940, h = 120, pad = 8, { barColor = "#94a3b8", lineColor = "#146c43", starColor = "#94540a" } = {}) {
  const t0 = samples[0].t;
  const t1 = samples[samples.length - 1].t;
  const maxPts = Math.max(...samples.map((s) => s.pts), 1);
  const maxC = Math.max(...samples.map((s) => s.comments), 1);
  const hasStars = samples.some((s) => s.stars != null);
  const maxS = Math.max(...samples.map((s) => s.stars ?? 0), 1);
  const x = (t) => pad + ((t - t0) / Math.max(t1 - t0, 60_000)) * (w - 2 * pad);
  const y = (p) => h - pad - (p / maxPts) * (h - 2 * pad);
  const y2 = (v) => h - pad - (v / maxS) * (h - 2 * pad);
  // comment bars (behind), points line (emerald), stars line (amber), end dots
  const bars = samples.length <= 140
    ? samples.map((s) => {
        const bw = Math.max((w - 2 * pad) / samples.length - 1, 1);
        const bh = (s.comments / maxC) * (h * 0.28);
        return `<rect x="${(x(s.t) - bw / 2).toFixed(1)}" y="${(h - pad - bh).toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${barColor}" opacity="0.45"/>`;
      }).join("")
    : "";
  const line = `<polyline points="${samples.map((s) => `${x(s.t).toFixed(1)},${y(s.pts).toFixed(1)}`).join(" ")}" fill="none" stroke="${lineColor}" stroke-width="2" stroke-linejoin="round"/>`;
  const starsLine = hasStars
    ? `<polyline points="${samples.filter((s) => s.stars != null).map((s) => `${x(s.t).toFixed(1)},${y2(s.stars).toFixed(1)}`).join(" ")}" fill="none" stroke="${starColor}" stroke-width="2" stroke-linejoin="round"/>`
    : "";
  const last = samples[samples.length - 1];
  let lastStar = null;
  for (let i = samples.length - 1; i >= 0; i--) {
    if (samples[i].stars != null) { lastStar = samples[i]; break; }
  }
  const dots =
    `<circle cx="${x(last.t).toFixed(1)}" cy="${y(last.pts).toFixed(1)}" r="3" fill="${lineColor}"/>` +
    (lastStar ? `<circle cx="${x(lastStar.t).toFixed(1)}" cy="${y2(lastStar.stars).toFixed(1)}" r="3" fill="${starColor}"/>` : "");
  return bars + line + starsLine + dots;
}

const rawHnId = String(process.env.HN_ITEM_ID ?? "").trim();
const HN_ITEM_ID = /^\d+$/.test(rawHnId) ? rawHnId : "";
const MOMENTUM_LAST = momentum[momentum.length - 1] ?? null;
const MOMENTUM_CHART = momentum.length >= 2 ? momentumChart(momentum) : "";

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(SITE_TITLE)}</title>
<meta name="description" content="${esc(SITE_DESC)}">
<link rel="alternate" type="application/rss+xml" title="Bounty Radar" href="feed.xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Newsreader:opsz,wght@6..72,500;6..72,600&display=swap" rel="stylesheet">
<style>
  :root {
    color-scheme: light;
    --canvas: #faf8f3;
    --surface: #ffffff;
    --inset: #f2efe7;
    --hairline: #e2ddd2;
    --hairline-strong: #c9c2b4;
    --ink: #171717;
    --body: #4b4a45;
    --muted: #6b6860;
    --link: #1e4b8f;
    --emerald: #146c43;
    --emerald-bg: #e8f3ec;
    --emerald-border: #b4d9c3;
    --amber: #94540a;
    --amber-bg: #fdf3e3;
    --amber-border: #e6c89a;
    --font-serif: 'Newsreader', Georgia, serif;
    --font-sans: 'Inter', system-ui, -apple-system, sans-serif;
    --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
    --ease: cubic-bezier(0.22, 1, 0.36, 1);
  }
  *, *::before, *::after { box-sizing: border-box; }
  body {
    margin: 0;
    font: 14px/1.55 var(--font-sans);
    background: var(--canvas);
    color: var(--ink);
    -webkit-font-smoothing: antialiased;
  }
  a { color: var(--link); text-decoration: none; }
  a:hover { text-decoration: underline; }
  a:focus-visible, button:focus-visible, summary:focus-visible {
    outline: 2px solid var(--emerald);
    outline-offset: 2px;
  }
  .wrap { max-width: 1080px; margin: 0 auto; padding: 28px 24px 64px; }

  /* Broadsheet Masthead */
  .masthead {
    border-top: 3px solid var(--ink);
    border-bottom: 1px solid var(--hairline-strong);
    padding: 16px 0 20px;
    margin-bottom: 20px;
  }
  .masthead-top {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 20px;
    align-items: baseline;
    justify-content: space-between;
  }
  h1 {
    font-family: var(--font-serif);
    font-size: clamp(28px, 4vw, 38px);
    font-weight: 500;
    letter-spacing: -0.02em;
    line-height: 1.1;
    margin: 0;
  }
  h1 .radar { color: var(--emerald); }
  .updated {
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--muted);
    font-variant-numeric: tabular-nums;
  }
  .tagline {
    color: var(--body);
    font-size: 15px;
    margin: 8px 0 16px;
    max-width: 68ch;
  }
  .ledger-bar {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    border: 1px solid var(--hairline);
    background: var(--surface);
    border-radius: 6px;
    overflow: hidden;
  }
  .ledger-cell {
    padding: 12px 16px;
    border-right: 1px solid var(--hairline);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .ledger-cell:last-child { border-right: 0; }
  .ledger-label {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
  }
  .ledger-val {
    font-family: var(--font-mono);
    font-size: 16px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
  }
  .feed-links {
    display: flex;
    flex-wrap: wrap;
    gap: 14px;
    font-family: var(--font-mono);
    font-size: 12px;
    margin-top: 2px;
  }

  /* Momentum Chart */
  .momentum {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: 6px;
    padding: 12px 16px;
    margin: 0 0 20px;
  }
  .momentum-head {
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 12px;
    margin-bottom: 8px;
    font-variant-numeric: tabular-nums;
  }
  .momentum-head b { color: var(--ink); font-weight: 500; }
  .swatch {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 2px;
    vertical-align: middle;
    margin-right: 3px;
  }
  .momentum svg { display: block; }

  /* Collapsible Methodology */
  details.how {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: 6px;
    margin: 0 0 20px;
  }
  details.how summary {
    cursor: pointer;
    padding: 12px 16px;
    font-weight: 500;
    color: var(--ink);
    list-style: none;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  details.how summary::-webkit-details-marker { display: none; }
  details.how summary::before {
    content: "";
    width: 6px;
    height: 6px;
    border-right: 1.5px solid var(--muted);
    border-bottom: 1.5px solid var(--muted);
    transform: rotate(-45deg);
    transition: transform 120ms var(--ease);
    flex-shrink: 0;
  }
  details.how[open] summary::before { transform: rotate(45deg); }
  .legend-rows {
    list-style: none;
    margin: 0;
    padding: 0 16px 12px;
    border-top: 1px solid var(--hairline);
  }
  .legend-row {
    display: grid;
    grid-template-columns: minmax(0, 150px) minmax(0, 1fr);
    gap: 6px 16px;
    padding: 10px 0;
    border-bottom: 1px solid var(--hairline);
    font-size: 13px;
    align-items: baseline;
  }
  .legend-row:last-child { border-bottom: 0; padding-bottom: 4px; }
  .legend-key {
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 500;
    color: var(--ink);
    white-space: nowrap;
  }
  .legend-text { color: var(--body); }
  .legend-text code {
    font-family: var(--font-mono);
    background: var(--inset);
    border: 1px solid var(--hairline);
    border-radius: 3px;
    padding: 1px 5px;
    font-size: 11.5px;
    color: var(--ink);
    white-space: nowrap;
  }

  /* Filter Toolbar */
  .filters {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 16px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--hairline);
  }
  .filters button {
    font-family: var(--font-sans);
    background: var(--surface);
    color: var(--body);
    border: 1px solid var(--hairline);
    border-radius: 4px;
    padding: 6px 12px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 500;
    transition: background-color 120ms var(--ease), border-color 120ms var(--ease), color 120ms var(--ease);
  }
  .filters button:hover { border-color: var(--hairline-strong); color: var(--ink); }
  .filters button.active {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--surface);
  }

  /* Ledger Grid */
  .grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--hairline);
    border-radius: 6px;
    padding: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .card.good { border-left: 3px solid var(--emerald); }
  .card.warn { border-left: 3px solid var(--amber); }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .card-top {
    justify-content: space-between;
    align-items: center;
    flex-wrap: nowrap;
    gap: 10px;
  }
  .card-badges {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
    flex: 1;
    min-width: 0;
  }
  .amount {
    font-family: var(--font-mono);
    font-weight: 600;
    font-size: 15px;
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    white-space: nowrap;
  }
  .badge {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 500;
    padding: 2px 8px;
    border-radius: 4px;
    border: 1px solid transparent;
    white-space: nowrap;
  }
  .badge.good { color: var(--emerald); background: var(--emerald-bg); border-color: var(--emerald-border); }
  .badge.warn { color: var(--amber); background: var(--amber-bg); border-color: var(--amber-border); }
  .source {
    font-family: var(--font-mono);
    color: var(--muted);
    font-size: 11px;
    white-space: nowrap;
  }
  .score {
    margin-left: auto;
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
    color: var(--ink);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    flex-shrink: 0;
    text-align: right;
    min-width: 68px;
  }
  h2 { font-size: 15px; font-weight: 600; margin: 0; line-height: 1.35; }
  h2 a { color: var(--ink); }
  h2 a:hover { color: var(--link); }
  .desc { color: var(--body); font-size: 13px; margin: 0; }
  .meta {
    margin-top: auto;
    padding-top: 8px;
    border-top: 1px solid var(--hairline);
    color: var(--muted);
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    justify-content: space-between;
  }
  .empty { color: var(--muted); padding: 40px 0; text-align: center; }
  .noresults { display: none; }

  footer {
    margin-top: 40px;
    border-top: 1px solid var(--hairline-strong);
    padding-top: 16px;
    color: var(--muted);
    font-size: 12.5px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .footer-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
  }
  .footer-links {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
  }
  .support-link {
    display: inline-flex;
    align-items: center;
    padding: 5px 10px;
    border: 1px solid var(--hairline-strong);
    border-radius: 4px;
    background: var(--surface);
    color: var(--ink);
    font-weight: 500;
    font-size: 12px;
  }
  .support-link:hover {
    border-color: var(--emerald);
    text-decoration: none;
  }

  @media (max-width: 780px) {
    .ledger-bar { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .ledger-cell:nth-child(2) { border-right: 0; }
    .ledger-cell:nth-child(1), .ledger-cell:nth-child(2) { border-bottom: 1px solid var(--hairline); }
    .grid { grid-template-columns: 1fr; }
    .legend-row { grid-template-columns: 1fr; gap: 3px; }
  }
  @media (max-width: 600px) {
    .masthead-top { flex-direction: column; align-items: flex-start; gap: 4px; }
  }
  @media (max-width: 480px) {
    .wrap { padding: 20px 16px 48px; }
    .ledger-bar { grid-template-columns: 1fr; }
    .ledger-cell { border-right: 0; border-bottom: 1px solid var(--hairline); }
    .ledger-cell:last-child { border-bottom: 0; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header class="masthead">
    <div class="masthead-top">
      <h1>Bounty <span class="radar">Radar</span></h1>
      <span class="updated">swept ${esc(generatedAt.slice(0, 16).replace("T", " "))} UTC</span>
    </div>
    <p class="tagline">Daily-verified ledger of payable open-source bounties, engineering roles, and challenges across Algora, Opire, and GitHub labels.</p>
    <div class="ledger-bar">
      <div class="ledger-cell">
        <span class="ledger-label">Live listings</span>
        <span class="ledger-val">${bounties.length}</span>
      </div>
      <div class="ledger-cell">
        <span class="ledger-label">Issue-verified</span>
        <span class="ledger-val">${VERIFIED_COUNT}</span>
      </div>
      <div class="ledger-cell">
        <span class="ledger-label">Known payout</span>
        <span class="ledger-val">${PAYOUT_COUNT}</span>
      </div>
      <div class="ledger-cell">
        <span class="ledger-label">Machine feeds</span>
        <div class="feed-links">
          <a href="feed.xml">RSS 2.0</a>
          <a href="bounties.json">JSON</a>
        </div>
      </div>
    </div>
  </header>

${MOMENTUM_CHART ? `  <div class="momentum">
    <div class="momentum-head">Launch momentum · <b>${esc(safeNum(MOMENTUM_LAST.pts))}</b> pts · <b>${esc(safeNum(MOMENTUM_LAST.comments))}</b> comments${momentum.some((s) => s.stars != null) ? ` · <b style="color:#94540a">${MOMENTUM_LAST.stars != null ? esc(safeNum(MOMENTUM_LAST.stars)) : "..."} stars</b>` : ""} · <span class="swatch" style="background:#146c43"></span>points <span class="swatch" style="background:#94540a"></span>stars <span class="swatch" style="background:#94a3b8"></span>comments · <a href="https://news.ycombinator.com/item?id=${HN_ITEM_ID}">HN thread</a> · <a href="momentum.svg">SVG chart</a> · <a href="dashboard.svg">dashboard</a> · <a href="hn-momentum.json">raw JSON</a></div>
    <svg viewBox="0 0 940 120" width="100%" height="120" role="img" aria-label="Hacker News thread points over time" preserveAspectRatio="none">
      ${MOMENTUM_CHART}
    </svg>
  </div>` : ""}

  <details class="how">
    <summary>How to evaluate and claim a listing</summary>
    <ol class="legend-rows">
      <li class="legend-row">
        <span class="legend-key">1. Triage score</span>
        <span class="legend-text">Opportunity score ranks payout, freshness, and low competition. <code>escrow verified</code> means Algora or Opire holds funds; <code>unverified escrow</code> requires confirming terms in the issue.</span>
      </li>
      <li class="legend-row">
        <span class="legend-key">2. Inspect issue</span>
        <span class="legend-text">Check whether a contributor is already deep in a PR, verify maintainer responsiveness, and read the repository <code>CONTRIBUTING.md</code>.</span>
      </li>
      <li class="legend-row">
        <span class="legend-key">3. Claim cleanly</span>
        <span class="legend-text">Comment <code>/claim</code> or <code>/attempt</code> on escrow platforms, or express brief intent before writing implementation code.</span>
      </li>
      <li class="legend-row">
        <span class="legend-key">4. Settle on merge</span>
        <span class="legend-text">Reference the issue in your pull request. Escrow-backed listings pay on merge; confirm non-escrow terms beforehand.</span>
      </li>
      <li class="legend-row">
        <span class="legend-key">5. Agent polling</span>
        <span class="legend-text">Poll <a href="bounties.json">bounties.json</a> directly or attach the <a href="https://github.com/muhib-karim/bounty-radar#use-it-from-any-agent-mcp-server">MCP server</a> (<code>search_bounties</code>, <code>whats_new</code>, <code>get_stats</code>).</span>
      </li>
    </ol>
  </details>

  <div class="filters" id="filters"></div>
  <div class="grid" id="grid">
${bounties.map(cardHtml).join("\n")}
  </div>
  <div class="empty noresults" id="noresults">No listings match this filter.</div>

  <footer>
    <div>Verification: repo pushed within 60d, not archived, not a fork, issue open, known spam filtered. Confirm amounts on the linked issue before starting work.</div>
    <div class="footer-row">
      <span>Powered by <a href="https://github.com/muhib-karim/bounty-radar">bounty-radar</a> (zero-dependency Node.js)${HN_ITEM_ID ? ` · <a href="https://news.ycombinator.com/item?id=${HN_ITEM_ID}" rel="noopener noreferrer">Discuss on Hacker News</a>` : ""}</span>
      <div class="footer-links">
        <a href="https://muhibkarim.me/" target="_blank" rel="noopener noreferrer">muhibkarim.me</a>
        <a href="https://github.com/muhib-karim/bounty-radar" target="_blank" rel="noopener noreferrer">GitHub</a>
        <a href="https://buymeacoffee.com/muhib.karim" class="support-link" target="_blank" rel="noopener noreferrer">Buy Me a Coffee</a>
      </div>
    </div>
  </footer>
</div>
<script>
  const cards = [...document.querySelectorAll('.card')];
  const sources = [...new Set(cards.map(c => c.querySelector('.source').textContent))];
  const filters = document.getElementById('filters');
  const mk = (label) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = () => {
      const active = b.classList.contains('active');
      filters.querySelectorAll('button').forEach(x => x.classList.remove('active'));
      if (!active) { b.classList.add('active'); apply(label); } else apply('All');
    };
    return b;
  };
  const apply = (label) => {
    let shown = 0;
    cards.forEach(c => {
      const show = label === 'All' || c.querySelector('.source').textContent === label;
      c.style.display = show ? '' : 'none';
      if (show) shown++;
    });
    document.getElementById('noresults').style.display = shown ? 'none' : 'block';
  };
  const allBtn = mk('All');
  allBtn.classList.add('active');
  filters.append(allBtn);
  sources.forEach(s => filters.append(mk(s)));
</script>
</body>
</html>
`;

// ---------------------------------------------------------------------------
// RSS
// ---------------------------------------------------------------------------

/**
 * A guid that identifies the listing for as long as it exists, so readers
 * never show it twice. An issue-backed listing is identified by its URL. Jobs
 * and challenges share one page URL per org, so they add the listing key as a
 * fragment. Nothing positional goes in: rank changes every sweep.
 */
function rssGuid(b) {
  const key = encodeURIComponent(listingKey(b));
  if (!b.url) return `bounty-radar:${key}`;
  return b.issue != null ? String(b.url) : `${b.url}#${key}`;
}

/** When the feed first saw the listing; stable across builds when the sweep recorded it. */
function rssDate(b) {
  const seen = Date.parse(b.first_seen ?? "");
  const ms = Number.isFinite(seen) ? seen : generatedMs - (b.ageDays ?? 0) * 86400000;
  return new Date(ms).toUTCString();
}

function rssItem(b) {
  const [badge] = badgeFor(b);
  const id = b.issue != null ? `${b.org}/${b.repo}#${b.issue}` : `${b.org} — ${b.title}`;
  return `    <item>
      <title>${xmlEsc(`[${fmtMoney(b)}] [${badge}] ${id} — ${b.title}`)}</title>
      <link>${xmlEsc(safeHttpUrl(b.url) ?? SITE_URL)}</link>
      <guid isPermaLink="false">${xmlEsc(rssGuid(b))}</guid>
      <pubDate>${xmlEsc(rssDate(b))}</pubDate>
      <description>${xmlEsc(
        `Source: ${SOURCE_LABEL[b.source] ?? b.source}. Score: ${b.score}/${MAX_SCORE}. Escrow: ${b.escrow}.` +
        (b.desc ? ` ${b.desc}` : ""),
      )}</description>
    </item>`;
}

// One item per guid: a reader treats a repeated guid as the same entry anyway.
const rssGuids = new Set();
const rssItems = bounties.filter((b) => {
  const guid = rssGuid(b);
  return rssGuids.has(guid) ? false : (rssGuids.add(guid), true);
});

const rss = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
  <title>${xmlEsc(SITE_TITLE)}</title>
  <link>${xmlEsc(SITE_URL)}</link>
  <description>${xmlEsc(SITE_DESC)}</description>
  <language>en</language>
  <lastBuildDate>${xmlEsc(new Date(generatedMs).toUTCString())}</lastBuildDate>
  <atom:link href="${xmlEsc(SITE_URL)}feed.xml" rel="self" type="application/rss+xml"/>
${rssItems.map(rssItem).join("\n")}
</channel>
</rss>
`;

// ---------------------------------------------------------------------------
// Write files
// ---------------------------------------------------------------------------

mkdirSync(outDir, { recursive: true });
writeAtomicSync(join(outDir, "index.html"), html, "utf8");
writeAtomicSync(join(outDir, "feed.xml"), rss, "utf8");
writeAtomicSync(join(outDir, "bounties.json"), JSON.stringify({ ...data, site: SITE_URL }, null, 2), "utf8");
writeAtomicSync(join(outDir, "hn-momentum.json"), JSON.stringify({ updatedAt: new Date().toISOString(), samples: momentum }, null, 2), "utf8");
if (momentum.length >= 2) {
  const inner = momentumChart(momentum, 940, 120, 8, { barColor: "#1f6feb", lineColor: "#3fb950", starColor: "#d29922" });
  const hnId = HN_ITEM_ID;
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 940 150" width="940" height="150" role="img" aria-label="Bounty Radar HN launch momentum">
  <rect width="940" height="150" fill="#0d1117"/>
  <text x="12" y="22" font-family="system-ui,-apple-system,'Segoe UI',sans-serif" font-size="14" fill="#8b949e">Bounty Radar — launch momentum${hnId ? ` · news.ycombinator.com/item?id=${hnId}` : ""}</text>
  <text x="928" y="22" text-anchor="end" font-family="system-ui,sans-serif" font-size="13" fill="#3fb950">${xmlEsc(safeNum(MOMENTUM_LAST.pts))} pts</text>
  <g transform="translate(0,30)">
    ${inner}
  </g>
</svg>
`;
  writeAtomicSync(join(outDir, "momentum.svg"), svg, "utf8");
}
console.error(`[build-site] wrote ${outDir}/index.html, feed.xml, bounties.json (${bounties.length} listings)`);
