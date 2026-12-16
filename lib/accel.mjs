/**
 * Native acceleration bridge for Bounty Radar.
 *
 * Loads the optional Rust N-API v3 module (`rust/bounty-fast/bounty_fast.node`)
 * when present, unless `BOUNTY_RADAR_FORCE_JS=1` is set. Every exported
 * function has a 100% parity zero-dependency pure-Node implementation so CI,
 * fresh clones, and unsupported platforms work identically with no install step.
 */

import { createRequire } from "node:module";
import { existsSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

let nativeAddon = null;
let loaded = false;

function loadNative() {
  if (process.env.BOUNTY_RADAR_FORCE_JS === "1") return null;
  if (loaded) return nativeAddon;
  loaded = true;
  const candidates = [
    join(here, "..", "rust", "bounty-fast", "bounty_fast.node"),
    join(here, "..", "rust", "bounty-fast", `bounty_fast.${process.platform}-${process.arch}.node`),
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    try {
      nativeAddon = require(p);
      return nativeAddon;
    } catch {
      // Incompatible ABI or architecture — fall back to pure JS cleanly.
    }
  }
  return null;
}

/** True when the compiled Rust N-API addon is active (and not forced to JS). */
export function isNativeActive() {
  return loadNative() !== null;
}

// ---------------------------------------------------------------------------
// Security & I/O helpers (URL validation + atomic file writes)
// ---------------------------------------------------------------------------

/** Return a normalized http(s) URL string, or null for unsafe/malformed schemes. */
export function safeHttpUrl(raw) {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return trimmed;
  } catch {
    return null;
  }
}

/** Atomic write via unique temp file in the target directory + renameSync. */
export function writeAtomicSync(targetPath, content, encoding = "utf8") {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmp = `${targetPath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
  try {
    writeFileSync(tmp, content, encoding);
    renameSync(tmp, targetPath);
  } catch (err) {
    try { unlinkSync(tmp); } catch { /* ignore cleanup error */ }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// Pure-JS reference implementations (100% parity fallback)
// ---------------------------------------------------------------------------

const SPAM_PATTERNS = [
  /bounty[-_]?plaza/i,
  /bug[-_]?bounty(?!-platforms)/i,
  /oss-hunter/i,
  /misakanet/i,
];

const HTML_ENTITIES = {
  "&lbrace;": "{",
  "&rbrace;": "}",
  "&amp;": "&",
  "&#39;": "'",
  "&apos;": "'",
  "&quot;": '"',
};

const XML_ILLEGAL = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu;

export function escapeHtmlJs(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function escapeXmlJs(s) {
  return String(s ?? "")
    .replace(XML_ILLEGAL, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** Linear-time O(N) pure-JS HTML stripper (precomputes lowercase once). */
export function htmlToPlainTextJs(html, { collapseBlankLines = false, decodeEntities = false } = {}) {
  const src = String(html);
  const lower = src.toLowerCase();
  const out = [];
  let i = 0;
  const n = src.length;
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt === -1) {
      out.push(src.slice(i));
      break;
    }
    if (lt > i) out.push(src.slice(i, lt));
    const closeTag = src.indexOf(">", lt + 1);
    if (closeTag === -1) {
      out.push(src.slice(lt));
      break;
    }
    if (lower.startsWith("script", lt + 1) && (src[lt + 7] === ">" || /\s/.test(src[lt + 7] || ""))) {
      const end = lower.indexOf("</script", closeTag + 1);
      const endGt = end === -1 ? -1 : src.indexOf(">", end + 8);
      i = endGt === -1 ? n : endGt + 1;
      out.push("\n");
      continue;
    }
    if (lower.startsWith("style", lt + 1) && (src[lt + 6] === ">" || /\s/.test(src[lt + 6] || ""))) {
      const end = lower.indexOf("</style", closeTag + 1);
      const endGt = end === -1 ? -1 : src.indexOf(">", end + 7);
      i = endGt === -1 ? n : endGt + 1;
      out.push("\n");
      continue;
    }
    i = closeTag + 1;
    out.push("\n");
  }
  let text = out.join("");
  if (decodeEntities) {
    text = text.replace(/&(?:lbrace|rbrace|amp|#39|apos|quot);/g, (m) => HTML_ENTITIES[m] ?? m);
  }
  if (collapseBlankLines) {
    text = text.replace(/\n{2,}/g, "\n");
  }
  return text;
}

export function isSpamJs(owner, repo, title) {
  const hay = `${owner}/${repo} ${title}`;
  return SPAM_PATTERNS.some((re) => re.test(hay));
}

export function isBaitTitleJs(title) {
  return /^\s*\[\s*bounty\s*[:\]]/i.test(String(title ?? ""));
}

export function titleAmountUsdJs(title) {
  const m = String(title).match(/\$(\d[\d,]*)/);
  return m ? Number(m[1].replace(/,/g, "")) : null;
}

export function scoreBountyJs(b) {
  if (b.source === "algora-jobs") return 7;
  if (b.source === "algora-challenge") {
    return (b.amountUsd ?? 0) >= 5000 ? 9 : 8;
  }
  let score = 0;
  const amt = b.amountUsd ?? 0;
  if (amt >= 1000) score += 4;
  else if (amt >= 250) score += 3;
  else if (amt >= 100) score += 2;
  else if (amt >= 30) score += 1;
  if (b.ageDays != null) {
    if (b.ageDays <= 3) score += 3;
    else if (b.ageDays <= 14) score += 2;
    else if (b.ageDays <= 60) score += 1;
  }
  if (b.claimCount === 0) score += 2;
  else if (b.claimCount != null && b.claimCount <= 2) score += 1;
  if (b.openCompetingPrs === 0) score += 2;
  if (b.repoPushedDaysAgo != null && b.repoPushedDaysAgo <= 7) score += 1;
  return score;
}

const candidateKey = (c) => (c.issue != null ? `${c.org}/${c.repo}#${c.issue}` : `${c.source}:${c.org}:${c.title}`);

export function dedupeCandidatesJs(candidates) {
  const out = [];
  const byKey = new Map();
  for (const c of candidates) {
    const key = candidateKey(c);
    const existing = byKey.get(key);
    if (existing !== undefined) {
      if (c.amountUsd && (!existing.amountUsd || c.amountUsd > existing.amountUsd)) {
        existing.amountUsd = c.amountUsd;
      }
      continue;
    }
    const copy = { ...c };
    byKey.set(key, copy);
    out.push(copy);
  }
  return out;
}

export function rankBountiesJs(bounties) {
  return bounties
    .map((b) => ({ ...b, score: scoreBountyJs(b) }))
    .sort((a, b) => b.score - a.score || (b.amountUsd ?? 0) - (a.amountUsd ?? 0));
}

export function dedupeAndRankBountiesJs(bounties) {
  return rankBountiesJs(dedupeCandidatesJs(bounties));
}

export function filterSpamBatchJs(candidates, { checkBait = false } = {}) {
  return candidates.filter((c) => {
    if (isSpamJs(c.org ?? "", c.repo ?? "", c.title ?? "")) return false;
    if (checkBait && isBaitTitleJs(c.title ?? "")) return false;
    return true;
  });
}

// ---------------------------------------------------------------------------
// Accelerated public API (Rust N-API v3 when available, pure JS fallback)
// ---------------------------------------------------------------------------

function sourceCodeOf(source) {
  if (source === "algora-jobs") return 1;
  if (source === "algora-challenge") return 2;
  return 0;
}

const optNum = (v) => (v == null ? Number.NaN : Number(v));

function packColumns(items, needKeys) {
  const n = items.length;
  const keys = needKeys ? new Array(n) : null;
  let hasNul = false;
  const sourceCodes = new Uint8Array(n);
  const amounts = new Float64Array(n);
  const ageDays = new Float64Array(n);
  const claimCounts = new Float64Array(n);
  const openPrs = new Float64Array(n);
  const repoPushedDays = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const b = items[i];
    if (needKeys) {
      const k = candidateKey(b);
      if (k.includes("\0")) hasNul = true;
      keys[i] = k;
    }
    sourceCodes[i] = sourceCodeOf(b.source);
    amounts[i] = optNum(b.amountUsd);
    ageDays[i] = optNum(b.ageDays);
    claimCounts[i] = optNum(b.claimCount);
    openPrs[i] = optNum(b.openCompetingPrs);
    repoPushedDays[i] = optNum(b.repoPushedDaysAgo);
  }
  return { keys, hasNul, sourceCodes, amounts, ageDays, claimCounts, openPrs, repoPushedDays };
}

function callBatchDedupeRank(addon, items, doDedupe, doRank) {
  const col = packColumns(items, doDedupe);
  if (!doDedupe) {
    return addon.dedupeScoreRankPacked(
      "", col.sourceCodes, col.amounts, col.ageDays,
      col.claimCounts, col.openPrs, col.repoPushedDays,
      false, doRank,
    );
  }
  if (!col.hasNul) {
    return addon.dedupeScoreRankPacked(
      col.keys.join("\0"), col.sourceCodes, col.amounts, col.ageDays,
      col.claimCounts, col.openPrs, col.repoPushedDays,
      true, doRank,
    );
  }
  return addon.dedupeScoreRankBatch(
    col.keys, col.sourceCodes, col.amounts, col.ageDays,
    col.claimCounts, col.openPrs, col.repoPushedDays,
    true, doRank,
  );
}

export function escapeHtml(s) {
  const str = String(s ?? "");
  const addon = loadNative();
  if (addon) return addon.escapeHtml(str);
  return escapeHtmlJs(str);
}

export function escapeHtmlBatch(items) {
  const strs = items.map((s) => String(s ?? ""));
  const addon = loadNative();
  if (addon) return addon.escapeHtmlBatch(strs);
  return strs.map(escapeHtmlJs);
}

export function escapeXml(s) {
  const str = String(s ?? "");
  const addon = loadNative();
  if (addon) return addon.escapeXml(str);
  return escapeXmlJs(str);
}

export function escapeXmlBatch(items) {
  const strs = items.map((s) => String(s ?? ""));
  const addon = loadNative();
  if (addon) return addon.escapeXmlBatch(strs);
  return strs.map(escapeXmlJs);
}

export function htmlToPlainText(html, { collapseBlankLines = false, decodeEntities = false } = {}) {
  const src = String(html);
  const addon = loadNative();
  if (addon) return addon.htmlToPlainText(src, Boolean(collapseBlankLines), Boolean(decodeEntities));
  return htmlToPlainTextJs(src, { collapseBlankLines, decodeEntities });
}

export function isSpam(owner, repo, title) {
  const addon = loadNative();
  if (addon) return addon.isSpam(String(owner ?? ""), String(repo ?? ""), String(title ?? ""));
  return isSpamJs(owner, repo, title);
}

export function isBaitTitle(title) {
  const addon = loadNative();
  if (addon) return addon.isBaitTitle(String(title ?? ""));
  return isBaitTitleJs(title);
}

export function titleAmountUsd(title) {
  const addon = loadNative();
  if (addon) {
    const v = addon.titleAmountUsd(String(title ?? ""));
    return v == null ? null : v;
  }
  return titleAmountUsdJs(title);
}

export function scoreBounty(b) {
  const addon = loadNative();
  if (addon) {
    return addon.scoreBounty(
      sourceCodeOf(b.source),
      optNum(b.amountUsd),
      optNum(b.ageDays),
      optNum(b.claimCount),
      optNum(b.openCompetingPrs),
      optNum(b.repoPushedDaysAgo),
    );
  }
  return scoreBountyJs(b);
}

export function dedupeCandidates(candidates) {
  if (candidates.length === 0) return [];
  const addon = loadNative();
  if (addon) {
    const res = callBatchDedupeRank(addon, candidates, true, false);
    const out = new Array(res.indices.length);
    for (let i = 0; i < res.indices.length; i++) {
      const orig = candidates[res.indices[i]];
      const mergedAmt = res.amounts[i];
      const next = { ...orig };
      if (!Number.isNaN(mergedAmt) && mergedAmt !== orig.amountUsd) {
        next.amountUsd = mergedAmt;
      }
      out[i] = next;
    }
    return out;
  }
  return dedupeCandidatesJs(candidates);
}

export function rankBounties(bounties) {
  if (bounties.length === 0) return [];
  const addon = loadNative();
  if (addon) {
    const res = callBatchDedupeRank(addon, bounties, false, true);
    const out = new Array(res.indices.length);
    for (let i = 0; i < res.indices.length; i++) {
      out[i] = { ...bounties[res.indices[i]], score: res.scores[i] };
    }
    return out;
  }
  return rankBountiesJs(bounties);
}

export function dedupeAndRankBounties(bounties) {
  if (bounties.length === 0) return [];
  const addon = loadNative();
  if (addon) {
    const res = callBatchDedupeRank(addon, bounties, true, true);
    const out = new Array(res.indices.length);
    for (let i = 0; i < res.indices.length; i++) {
      const orig = bounties[res.indices[i]];
      const mergedAmt = res.amounts[i];
      const item = { ...orig, score: res.scores[i] };
      if (!Number.isNaN(mergedAmt) && mergedAmt !== orig.amountUsd) {
        item.amountUsd = mergedAmt;
      }
      out[i] = item;
    }
    return out;
  }
  return dedupeAndRankBountiesJs(bounties);
}

export function filterSpamBatch(candidates, { checkBait = false } = {}) {
  if (candidates.length === 0) return [];
  const addon = loadNative();
  if (addon) {
    const n = candidates.length;
    const parts = new Array(n);
    for (let i = 0; i < n; i++) {
      const c = candidates[i];
      parts[i] = `${c.org ?? ""}/${c.repo ?? ""}\0${c.title ?? ""}`;
    }
    let flags = addon.filterSpamPacked(parts.join("\x01"), Boolean(checkBait));
    if (flags.length !== n) {
      const haystacks = new Array(n);
      const titles = checkBait ? new Array(n) : [];
      for (let i = 0; i < n; i++) {
        const c = candidates[i];
        const t = String(c.title ?? "");
        haystacks[i] = `${c.org ?? ""}/${c.repo ?? ""} ${t}`;
        if (checkBait) titles[i] = t;
      }
      flags = addon.filterSpamBatch(haystacks, titles, Boolean(checkBait));
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      if (flags[i] === 0) out.push(candidates[i]);
    }
    return out;
  }
  return filterSpamBatchJs(candidates, { checkBait });
}
