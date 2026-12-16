#!/usr/bin/env node
/**
 * Reproducible benchmark: Rust N-API v3 (`rust/bounty-fast`) vs Pure-JS fallback
 * (and legacy O(N^2) / O(K*N) baseline where applicable).
 *
 * Usage:
 *   npm run build:rust
 *   node benchmarks/bench_rust_accel.mjs
 */

import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import {
  isNativeActive,
  escapeHtml,
  escapeHtmlJs,
  escapeHtmlBatch,
  escapeXml,
  escapeXmlJs,
  escapeXmlBatch,
  htmlToPlainText,
  htmlToPlainTextJs,
  dedupeAndRankBounties,
  dedupeAndRankBountiesJs,
  filterSpamBatch,
  filterSpamBatchJs,
  scoreBountyJs,
} from "../lib/accel.mjs";

if (!isNativeActive()) {
  console.error("Native Rust addon not loaded. Build it first with `npm run build:rust` (and unset BOUNTY_RADAR_FORCE_JS).");
  process.exit(1);
}

function bench(name, fn, iters = 30, warmup = 5) {
  for (let i = 0; i < warmup; i++) fn();
  const times = [];
  for (let i = 0; i < iters; i++) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  const median = times[Math.floor(times.length / 2)];
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  return { name, median, mean };
}

// Legacy O(N^2) dedupe (pre-audit radar.mjs pattern)
function legacyDedupeAndRank(bounties) {
  const unique = [];
  const seen = new Set();
  for (const c of bounties) {
    const key = c.issue != null ? `${c.org}/${c.repo}#${c.issue}` : `${c.source}:${c.org}:${c.title}`;
    if (seen.has(key)) {
      const existing = unique.find(
        (v) => (v.issue != null ? `${v.org}/${v.repo}#${v.issue}` : `${v.source}:${v.org}:${v.title}`) === key,
      );
      if (existing && c.amountUsd && (!existing.amountUsd || c.amountUsd > existing.amountUsd)) {
        existing.amountUsd = c.amountUsd;
      }
      continue;
    }
    seen.add(key);
    unique.push({ ...c });
  }
  return unique
    .map((b) => ({ ...b, score: scoreBountyJs(b) }))
    .sort((a, b) => b.score - a.score || (b.amountUsd ?? 0) - (a.amountUsd ?? 0));
}

// Legacy O(K*N) htmlToPlainText (pre-audit radar.mjs pattern)
function legacyHtmlToPlainText(html) {
  const src = String(html);
  const out = [];
  let i = 0;
  while (i < src.length) {
    if (src[i] === "<") {
      const lowerHead = src.slice(i + 1, i + 8).toLowerCase();
      const closeTag = src.indexOf(">", i + 1);
      if (closeTag === -1) { out.push(src.slice(i)); break; }
      if (lowerHead.startsWith("script") && (src[i + 7] === ">" || /\s/.test(src[i + 7] || ""))) {
        const end = src.toLowerCase().indexOf("</script", closeTag + 1);
        const endGt = end === -1 ? -1 : src.indexOf(">", end + 8);
        i = endGt === -1 ? src.length : endGt + 1;
        out.push("\n");
        continue;
      }
      if (lowerHead.startsWith("style") && (src[i + 6] === ">" || /\s/.test(src[i + 6] || ""))) {
        const end = src.toLowerCase().indexOf("</style", closeTag + 1);
        const endGt = end === -1 ? -1 : src.indexOf(">", end + 7);
        i = endGt === -1 ? src.length : endGt + 1;
        out.push("\n");
        continue;
      }
      i = closeTag + 1;
      out.push("\n");
      continue;
    }
    out.push(src[i]);
    i++;
  }
  return out.join("")
    .replace(/&(?:lbrace|rbrace|amp|#39|apos|quot);/g, (m) => ({
      "&lbrace;": "{", "&rbrace;": "}", "&amp;": "&", "&#39;": "'", "&apos;": "'", "&quot;": '"',
    }[m] ?? m))
    .replace(/\n{2,}/g, "\n");
}

// --- Synthetic deterministic datasets ----------------------------------------

const SOURCES = ["algora", "opire", "github-label", "algora-mention", "algora-jobs", "algora-challenge"];
const N_BOUNTIES = 10_000;
const bounties = Array.from({ length: N_BOUNTIES }, (_, i) => {
  // ~35% duplicates by reusing issue IDs
  const id = i % 6500;
  const src = SOURCES[id % SOURCES.length];
  const isNoIssue = src === "algora-jobs" || src === "algora-challenge";
  return {
    source: src,
    org: `org${id % 80}`,
    repo: isNoIssue ? null : `repo${id % 200}`,
    issue: isNoIssue ? null : id + 1,
    title: i % 11 === 0 ? `[Bounty: $${(i % 20) * 50}] Task <${id}> & "fix"` : `Implement feature #${id} ($${(i % 30) * 50})`,
    amountUsd: i % 7 === 0 ? null : ((i * 37) % 3000) + 25,
    ageDays: isNoIssue ? null : i % 90,
    claimCount: isNoIssue ? null : i % 5,
    openCompetingPrs: isNoIssue ? null : i % 3,
    repoPushedDaysAgo: isNoIssue ? null : i % 40,
  };
});

const N_SPAM = 20_000;
const spamPool = Array.from({ length: N_SPAM }, (_, i) => ({
  org: i % 17 === 0 ? "bounty-plaza" : i % 23 === 0 ? "oss-hunter" : `org-${i % 100}`,
  repo: i % 29 === 0 ? "bug-bounty-platforms" : i % 31 === 0 ? "bug_bounty_farm" : `repo-${i % 200}`,
  title: i % 13 === 0 ? `  [Bounty: $500] Auto issue ${i}` : `Improve performance in module ${i} & parser <v2>`,
}));

const N_ESC = 10_000;
const escapePool = Array.from({ length: N_ESC }, (_, i) =>
  `[$${(i % 50) * 100}] Fix <script>alert(${i})</script> & "quote" 'single' \u0001\uD800 🎯 repo-${i % 500}`,
);

const bigHtml = Array.from({ length: 60 }, (_, i) =>
  `<div class="card"><script>window.__DATA_${i} = "${"x".repeat(1500)}";</script>` +
  `<style>.c${i}{color:#fff;margin:${i}px;}</style>` +
  `<p>$${(i + 1) * 100}</p><p>repo${i}#${i + 10}</p>` +
  `<p>Fix &amp;quot;issue&quot; &lbrace;${i}&rbrace; &apos;ok&apos;</p><p>${(i % 20) + 1} days ago</p></div>`,
).join("\n");

// --- Parity assertions before benchmarking -----------------------------------
assert.deepEqual(dedupeAndRankBounties(bounties), dedupeAndRankBountiesJs(bounties));
assert.deepEqual(filterSpamBatch(spamPool, { checkBait: true }), filterSpamBatchJs(spamPool, { checkBait: true }));
assert.deepEqual(escapeHtmlBatch(escapePool), escapePool.map(escapeHtmlJs));
assert.deepEqual(escapeXmlBatch(escapePool), escapePool.map(escapeXmlJs));
assert.equal(
  htmlToPlainText(bigHtml, { collapseBlankLines: true, decodeEntities: true }),
  htmlToPlainTextJs(bigHtml, { collapseBlankLines: true, decodeEntities: true }),
);
// Spot-check single-item escape parity
assert.equal(escapeHtml(escapePool[0]), escapeHtmlJs(escapePool[0]));
assert.equal(escapeXml(escapePool[0]), escapeXmlJs(escapePool[0]));

// --- Benchmarks --------------------------------------------------------------
const rows = [];

function compare(label, jsFn, rustFn, iters = 25, warmup = 5) {
  const bJs = bench(`${label} (JS)`, jsFn, iters, warmup);
  const bRs = bench(`${label} (Rust)`, rustFn, iters, warmup);
  const speedup = bJs.median / bRs.median;
  rows.push({ label, jsMs: bJs.median, rustMs: bRs.median, speedup });
}

compare("Bulk dedupe+score+rank (10k, legacy O(N^2) vs Rust)", () => legacyDedupeAndRank(bounties), () => dedupeAndRankBounties(bounties), 10, 2);
compare("Bulk dedupe+score+rank (10k, O(N) JS vs Rust)", () => dedupeAndRankBountiesJs(bounties), () => dedupeAndRankBounties(bounties), 25, 5);
compare("Bulk spam+bait filter (20k items)", () => filterSpamBatchJs(spamPool, { checkBait: true }), () => filterSpamBatch(spamPool, { checkBait: true }), 25, 5);
compare("HTML entity escape batch (10k strings)", () => escapePool.map(escapeHtmlJs), () => escapeHtmlBatch(escapePool), 25, 5);
compare("XML 1.0 RSS escape batch (10k UTF-16 w/ controls+surrogates)", () => escapePool.map(escapeXmlJs), () => escapeXmlBatch(escapePool), 25, 5);
compare(`HTML->plain text (${Math.round(bigHtml.length / 1024)}KB, legacy O(K*N) vs Rust)`, () => legacyHtmlToPlainText(bigHtml), () => htmlToPlainText(bigHtml, { collapseBlankLines: true, decodeEntities: true }), 20, 3);
compare(`HTML->plain text (${Math.round(bigHtml.length / 1024)}KB, O(N) JS vs Rust)`, () => htmlToPlainTextJs(bigHtml, { collapseBlankLines: true, decodeEntities: true }), () => htmlToPlainText(bigHtml, { collapseBlankLines: true, decodeEntities: true }), 30, 5);

console.log(`Bounty Radar Rust N-API v3 Benchmark (Node ${process.version}, native=${isNativeActive()})\n`);
console.log("| Workload | JS (median ms) | Rust N-API (median ms) | Speedup |");
console.log("| --- | ---: | ---: | ---: |");
for (const r of rows) {
  console.log(`| ${r.label} | ${r.jsMs.toFixed(2)} | ${r.rustMs.toFixed(2)} | **${r.speedup.toFixed(2)}x** |`);
}
