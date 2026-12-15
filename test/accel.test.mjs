import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  isNativeActive,
  safeHttpUrl,
  escapeHtml,
  escapeHtmlJs,
  escapeHtmlBatch,
  escapeXml,
  escapeXmlJs,
  escapeXmlBatch,
  htmlToPlainText,
  htmlToPlainTextJs,
  isSpam,
  isSpamJs,
  isBaitTitle,
  isBaitTitleJs,
  titleAmountUsd,
  titleAmountUsdJs,
  scoreBounty,
  scoreBountyJs,
  dedupeCandidates,
  dedupeCandidatesJs,
  rankBounties,
  rankBountiesJs,
  dedupeAndRankBounties,
  dedupeAndRankBountiesJs,
  filterSpamBatch,
  filterSpamBatchJs,
} from "../lib/accel.mjs";
import { telegramMessage } from "../notify.mjs";

const BUILD_SITE = fileURLToPath(new URL("../build-site.mjs", import.meta.url));

describe("lib/accel native/JS parity", () => {
  test("BOUNTY_RADAR_FORCE_JS=1 disables native path cleanly", () => {
    if (process.env.BOUNTY_RADAR_FORCE_JS === "1") {
      assert.equal(isNativeActive(), false);
    } else {
      assert.equal(typeof isNativeActive(), "boolean");
    }
  });

  test("escapeHtml & escapeXml match JS reference bit-for-bit (including lone surrogates)", () => {
    const samples = [
      "plain ascii text",
      `Fix <script>alert(1)</script> & "double" 'single'`,
      "control \u0000\u0001\u000B\u001F\t\n\r chars, lone \uD800 \uDC00, bad \uFFFE\uFFFF, emoji 🎯 kept",
      "https://github.com/acme/widgets/issues/1?a=1&b=2",
      "",
    ];
    for (const s of samples) {
      assert.equal(escapeHtml(s), escapeHtmlJs(s));
      assert.equal(escapeXml(s), escapeXmlJs(s));
    }
    assert.deepEqual(escapeHtmlBatch(samples), samples.map(escapeHtmlJs));
    assert.deepEqual(escapeXmlBatch(samples), samples.map(escapeXmlJs));
  });

  test("htmlToPlainText matches JS reference on nested scripts, styles and entities", () => {
    const html = [
      "<SCRIPT type='text/javascript'>var x = '<p>$9999</p>';</SCRIPT foo>",
      "<STYLE>body { color: red; }</STYLE >",
      "<div>$500</div>\n\n<p>widgets#42 &amp;quot;Fix&quot; &#39;ok&#39; &lbrace;x&rbrace;</p>",
    ].join("\n");
    for (const collapseBlankLines of [false, true]) {
      for (const decodeEntities of [false, true]) {
        assert.equal(
          htmlToPlainText(html, { collapseBlankLines, decodeEntities }),
          htmlToPlainTextJs(html, { collapseBlankLines, decodeEntities }),
        );
      }
    }
  });

  test("spam, bait, titleAmountUsd and bulk filtering match JS reference", () => {
    const candidates = [
      { org: "bounty-plaza", repo: "x", title: "Fix" },
      { org: "Bounty_Plaza", repo: "y", title: "Fix" },
      { org: "someone", repo: "oss-hunter", title: "Add feature" },
      { org: "x", repo: "bug-bounty-platforms", title: "Directory update" },
      { org: "x", repo: "bug-bounty", title: "Fake" },
      { org: "x", repo: "misakanet", title: "Task" },
      { org: "acme", repo: "core", title: "  [Bounty: $1,250] Fake" },
      { org: "acme", repo: "core", title: "Fix parser ($250)" },
      { org: "acme", repo: "core", title: "Refactor docs" },
    ];
    for (const c of candidates) {
      assert.equal(isSpam(c.org, c.repo, c.title), isSpamJs(c.org, c.repo, c.title));
      assert.equal(isBaitTitle(c.title), isBaitTitleJs(c.title));
      assert.equal(titleAmountUsd(c.title), titleAmountUsdJs(c.title));
    }
    assert.deepEqual(filterSpamBatch(candidates, { checkBait: false }), filterSpamBatchJs(candidates, { checkBait: false }));
    assert.deepEqual(filterSpamBatch(candidates, { checkBait: true }), filterSpamBatchJs(candidates, { checkBait: true }));
  });

  test("dedupeCandidates, rankBounties and dedupeAndRankBounties match JS reference", () => {
    const items = [
      { source: "algora", org: "acme", repo: "a", issue: 1, title: "T1", amountUsd: 100, ageDays: 5, claimCount: 0, openCompetingPrs: 0, repoPushedDaysAgo: 2 },
      { source: "github-label", org: "acme", repo: "a", issue: 1, title: "T1 dup", amountUsd: 500, ageDays: 2, claimCount: 1, openCompetingPrs: 1, repoPushedDaysAgo: 10 },
      { source: "algora-jobs", org: "acme", repo: null, issue: null, title: "Rust Eng", amountUsd: null, ageDays: null },
      { source: "algora-jobs", org: "acme", repo: null, issue: null, title: "Rust Eng", amountUsd: null, ageDays: null },
      { source: "algora-challenge", org: "algora", repo: null, issue: null, title: "Big", amountUsd: 10000, ageDays: null },
      { source: "opire", org: "foo", repo: "bar", issue: 9, title: "Fix", amountUsd: 1200, ageDays: 1, claimCount: 0, openCompetingPrs: 0, repoPushedDaysAgo: 1 },
    ];
    for (const it of items) {
      assert.equal(scoreBounty(it), scoreBountyJs(it));
    }
    assert.deepEqual(dedupeCandidates(items), dedupeCandidatesJs(items));
    assert.deepEqual(rankBounties(items), rankBountiesJs(items));
    assert.deepEqual(dedupeAndRankBounties(items), dedupeAndRankBountiesJs(items));
  });
});

describe("URL & XSS hardening", () => {
  test("safeHttpUrl rejects javascript:, data:, vbscript: and relative URLs", () => {
    assert.equal(safeHttpUrl("https://github.com/acme/repo/issues/1"), "https://github.com/acme/repo/issues/1");
    assert.equal(safeHttpUrl("http://localhost:8080/feed.json"), "http://localhost:8080/feed.json");
    assert.equal(safeHttpUrl("javascript:alert(1)"), null);
    assert.equal(safeHttpUrl("  JAVASCRIPT:alert(1) "), null);
    assert.equal(safeHttpUrl("data:text/html,<script>alert(1)</script>"), null);
    assert.equal(safeHttpUrl("vbscript:msgbox(1)"), null);
    assert.equal(safeHttpUrl("//evil.example/x"), null);
    assert.equal(safeHttpUrl(""), null);
  });

  test("build-site.mjs and notify.mjs neutralize javascript: URLs", () => {
    const evil = {
      source: "algora", org: "acme", repo: "x", issue: 7, title: "Click me",
      url: "javascript:alert(1)", amountUsd: 500, ageDays: 1, escrow: "algora-escrow", score: 10,
    };
    const tg = telegramMessage([evil], 6);
    assert.doesNotMatch(tg.text, /javascript:/i);

    const dir = mkdtempSync(join(tmpdir(), "bounty-radar-xss-"));
    try {
      const feedPath = join(dir, "feed.json");
      writeFileSync(feedPath, JSON.stringify({ generatedAt: "2026-11-10T00:00:00Z", bounties: [evil] }));
      const r = spawnSync(process.execPath, [BUILD_SITE, feedPath, join(dir, "site")], {
        encoding: "utf8", timeout: 30_000, env: { ...process.env, HN_ITEM_ID: "" },
      });
      assert.equal(r.status, 0, r.stderr);
      const html = readFileSync(join(dir, "site", "index.html"), "utf8");
      const rss = readFileSync(join(dir, "site", "feed.xml"), "utf8");
      assert.doesNotMatch(html, /href="javascript:/i);
      assert.match(html, /href="#" rel="noopener noreferrer"/);
      assert.doesNotMatch(rss, /<link>javascript:/i);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
