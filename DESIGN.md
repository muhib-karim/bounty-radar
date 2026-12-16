---
version: alpha
name: Bounty Radar Ledger
description: Financial Times meets Linear live bounty ledger — warm archival broadsheet paper, crisp 1px structural rules, Newsreader masthead with Inter and tabular JetBrains Mono figures, muted emerald and amber escrow status pills, and zero emojis.
---

# Bounty Radar Design System

## Overview

Bounty Radar collects, verifies, and scores live open-source bounties across Algora, Opire, and GitHub labels. The generated board reads like a financial market sheet paired with a keyboard-first issue tracker: broadsheet restraint, tabular USD payouts, clear escrow verification state, and zero decorative icons or badge clutter.

## Colors

- **Newsprint Canvas (`#faf8f3`)**: Warm archival off-white ledger background.
- **Ledger Card (`#ffffff`)**: Crisp white card and table row surface.
- **Paper Inset (`#f2efe7`)**: Subtle tint for summary cells, filter controls, and collapsible methodology drawers.
- **Hairline (`#e2ddd2`)** and **Hairline Strong (`#c9c2b4`)**: 1 px editorial rules.
- **Primary Ink (`#171717`)**: Masthead, listing titles, and primary figures.
- **Secondary Ink (`#4b4a45`)** and **Muted Ink (`#6b6860`)**: Descriptions, repository slugs, and age/competition metadata.
- **Muted Emerald (`#146c43` / `#e8f3ec` fill / `#b4d9c3` border)**: Verified escrow (`escrow verified`), prize, and direct-hire status pills.
- **Muted Amber (`#94540a` / `#fdf3e3` fill / `#e6c89a` border)**: Unverified escrow and upstream 502 warnings.
- **Link Blue (`#1e4b8f`)**: Editorial hyperlinks for RSS, JSON feed, and GitHub issues.

```yaml
colors:
  primary: "#146c43"
  on-primary: "#ffffff"
  canvas: "#faf8f3"
  surface: "#ffffff"
  surface-inset: "#f2efe7"
  hairline: "#e2ddd2"
  hairline-strong: "#c9c2b4"
  ink: "#171717"
  body: "#4b4a45"
  muted: "#6b6860"
  link: "#1e4b8f"
  emerald-ink: "#146c43"
  emerald-soft: "#e8f3ec"
  emerald-border: "#b4d9c3"
  amber-ink: "#94540a"
  amber-soft: "#fdf3e3"
  amber-border: "#e6c89a"
```

## Typography

**Newsreader** carries the masthead and editorial section headers (`500`–`600`); **Inter** carries listing headlines, filters, and walkthrough copy (`400`–`600`); **JetBrains Mono** carries payouts, opportunity scores, claim/PR counts, repository slugs, and timestamps (`tabular-nums`).

```yaml
typography:
  masthead:
    fontFamily: "'Newsreader', Georgia, serif"
    fontSize: 36px
    fontWeight: 500
    lineHeight: 1.1
    letterSpacing: -0.02em
  heading-md:
    fontFamily: "'Inter', system-ui, sans-serif"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.35
  body-sm:
    fontFamily: "'Inter', system-ui, sans-serif"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.5
  mono-tabular:
    fontFamily: "'JetBrains Mono', ui-monospace, monospace"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 1.4
    fontFeature: "tnum"
```

## Layout

- **Container**: 1080 px max width, 24 px desktop padding, 16 px mobile padding, 4 px grid.
- **Masthead & Ledger Summary**: Top broadsheet masthead with sweep UTC timestamp and machine endpoints (`RSS 2.0`, `JSON`), followed by a 3-cell tabular metric strip (`Live listings`, `Issue-verified`, `Known payout`).
- **Filter Strip & Ledger Grid**: Horizontal source filter pills above a 2-column responsive ledger grid (`1fr` on mobile) with consistent metadata alignment.

```yaml
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
  section: 48px
```

## Elevation & Depth

Flat archival layering (`#faf8f3` canvas -> `#ffffff` ledger cards -> `#f2efe7` methodology drawers) defined strictly by `1px` hairlines and a `2px` muted emerald/amber left accent bar on listing cards. Zero shadows, zero blurs.

## Shapes

Restrained `4px` and `6px` radii on ledger containers and status pills (`4px` status pills, `6px` cards and buttons).

```yaml
rounded:
  xs: 4px
  sm: 6px
  full: 9999px
```

## Motion & Micro-interaction

Filter buttons and link hovers transition `background-color` and `border-color` in `120ms cubic-bezier(0.22, 1, 0.36, 1)`. Zero looping animations.

```yaml
motion:
  state-change:
    duration: 120ms
    delay: 0ms
    timingFunction: cubic-bezier(0.22, 1, 0.36, 1)
```

## Voice & Content Strategy

- Factual financial-ledger labeling: `escrow verified`, `unverified escrow`, `platform down`, `Score 9/12`.
- Zero emojis, zero exclamation points, zero inline `shields.io` badge bars.

## Components

```yaml
components:
  status-pill-emerald:
    backgroundColor: "{colors.emerald-soft}"
    textColor: "{colors.emerald-ink}"
    typography: "{typography.mono-tabular}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
  status-pill-amber:
    backgroundColor: "{colors.amber-soft}"
    textColor: "{colors.amber-ink}"
    typography: "{typography.mono-tabular}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
  ledger-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "{spacing.md}"
```

## Do's and Don'ts

- **Do** enforce `tabular-nums` on every payout amount, opportunity score, age, claim count, and timestamp.
- **Do** keep status indicators strictly within muted emerald and muted amber.
- **Don't** include any emoji glyphs in HTML chrome, status labels, or walkthrough icons.
- **Don't** embed third-party badge strips in the footer.
