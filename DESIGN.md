---
name: Evidence Orchestrator
description: High-contrast Swiss dispatch timetable visual system for local-first investigative evidence ingestion, provenance inspection, and bi-temporal GraphRAG analysis.
colors:
  signal-red: "#c92a2a"
  signal-red-hover: "#a61e1e"
  signal-red-tint: "#fdf2f2"
  signal-red-border: "#f0b8b8"
  platform-blue: "#175896"
  platform-blue-hover: "#104273"
  platform-blue-tint: "#eff6fc"
  platform-blue-border: "#b6d2eb"
  track-green: "#16653e"
  track-green-tint: "#edf8f2"
  track-green-border: "#a7d9be"
  caution-amber: "#9a5b13"
  caution-amber-tint: "#fef7ec"
  caution-amber-border: "#ebc88d"
  enamel-canvas: "#f6f7f8"
  enamel-surface: "#ffffff"
  enamel-subtle: "#eceff2"
  enamel-hover: "#e4e8ec"
  code-surface: "#f0f2f5"
  ink-primary: "#161a1f"
  ink-secondary: "#47525e"
  ink-muted: "#5a6572"
  ink-inverse: "#ffffff"
  border-default: "#c8d0d8"
  border-subtle: "#dfe4ea"
  rail-graphite: "#1c2127"
  rail-surface: "#252c34"
  rail-hover: "#2d353f"
  rail-border: "#2f3740"
  rail-ink: "#f1f4f7"
  rail-muted: "#9ba7b4"
typography:
  display:
    fontFamily: "Barlow, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.85rem"
    fontWeight: 700
    lineHeight: 1.15
    letterSpacing: "-0.02em"
  headline:
    fontFamily: "Barlow, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.45rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.015em"
  title:
    fontFamily: "Barlow, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.05rem"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Barlow, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "Barlow, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "0.74rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.07em"
  mono-metric:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "1.75rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0em"
    fontFeature: "tnum"
  mono-data:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.74rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "0.04em"
    fontFeature: "tnum"
rounded:
  none: "0px"
  xs: "2px"
  sm: "3px"
  md: "4px"
  full: "50%"
spacing:
  2xs: "4px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "28px"
  4xl: "36px"
  rail: "248px"
  mobile-bar: "56px"
components:
  button-primary:
    backgroundColor: "{colors.signal-red}"
    textColor: "{colors.ink-inverse}"
    typography: "{typography.body}"
    rounded: "{rounded.xs}"
    padding: "8px 15px"
  button-primary-hover:
    backgroundColor: "{colors.signal-red-hover}"
    textColor: "{colors.ink-inverse}"
  button-secondary:
    backgroundColor: "{colors.enamel-surface}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.xs}"
    padding: "8px 15px"
  button-secondary-hover:
    backgroundColor: "{colors.enamel-hover}"
    textColor: "{colors.ink-primary}"
  button-accent:
    backgroundColor: "{colors.platform-blue}"
    textColor: "{colors.ink-inverse}"
    typography: "{typography.body}"
    rounded: "{rounded.xs}"
    padding: "8px 15px"
  button-danger:
    backgroundColor: "{colors.signal-red-tint}"
    textColor: "{colors.signal-red}"
    typography: "{typography.body}"
    rounded: "{rounded.xs}"
    padding: "8px 15px"
  input-text:
    backgroundColor: "{colors.enamel-surface}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.body}"
    rounded: "{rounded.xs}"
    padding: "8px 12px"
  nav-rail-item:
    backgroundColor: "{colors.rail-graphite}"
    textColor: "{colors.rail-muted}"
    typography: "{typography.body}"
    rounded: "{rounded.none}"
    padding: "11px 20px"
  nav-rail-item-active:
    backgroundColor: "{colors.rail-surface}"
    textColor: "{colors.rail-ink}"
    rounded: "{rounded.none}"
    padding: "11px 20px"
  status-badge:
    backgroundColor: "{colors.track-green-tint}"
    textColor: "{colors.track-green}"
    typography: "{typography.mono-data}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
  status-badge-processing:
    backgroundColor: "{colors.platform-blue-tint}"
    textColor: "{colors.platform-blue}"
    typography: "{typography.mono-data}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
  status-badge-pending:
    backgroundColor: "{colors.caution-amber-tint}"
    textColor: "{colors.caution-amber}"
    typography: "{typography.mono-data}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
  status-badge-failed:
    backgroundColor: "{colors.signal-red-tint}"
    textColor: "{colors.signal-red}"
    typography: "{typography.mono-data}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
  metric-strip-cell:
    backgroundColor: "{colors.enamel-surface}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.mono-metric}"
    rounded: "{rounded.none}"
    padding: "15px 18px"
  hairline-panel:
    backgroundColor: "{colors.enamel-surface}"
    textColor: "{colors.ink-primary}"
    rounded: "{rounded.xs}"
    padding: "16px"
  hairline-panel-header:
    backgroundColor: "{colors.enamel-subtle}"
    textColor: "{colors.ink-primary}"
    typography: "{typography.label}"
    rounded: "{rounded.none}"
    padding: "11px 16px"
---

# Design System: Evidence Orchestrator

## Overview

**Creative North Star: "Signal Timetable"**

Evidence Orchestrator is designed as an archival-grade Swiss railway dispatch board for investigative journalists, OSINT analysts, and academic evaluators. Rather than imitating dark cyber-neon security consoles or soft, rounded consumer SaaS cards, the interface prioritizes bright-room legibility, crisp 1px hairline structure, and unambiguous operational state under both daytime newsroom monitors and lecture-hall projectors.

A permanent Railway Graphite navigation rail anchors the left edge with a disciplined Signal Red border, separating fixed operational navigation from a cool Daylight Enamel workspace. Inside the workspace, flush-ruled metric strips, tabular evidence dockets, split-pane document inspection, and flat geometric GraphRAG node coding keep cryptographic provenance—SHA-256 digests, timestamps, pipeline states, and probabilistic trust scores—immediately scannable without decorative clutter. An optional Station-Board Charcoal dark mode preserves identical contrast and structural geometry for dim analysis desks.

**Key Characteristics:**
- Daylight-first enamel canvas (`#f6f7f8`) paired with a permanent Railway Graphite navigation rail (`#1c2127`) and full Station-Board dark theme parity (`#121519`)
- Strict `1px` hairline ledger dividers and flush metric strips with zero decorative card shadows
- Disciplined four-signal semantic palette: Signal Red (intake, active rail, failure), Platform Blue (links, entities, processing, focus), Clear-Track Green (corroboration, completion), and Caution Amber (queued states, claims)
- `Barlow` geometric sans paired with `JetBrains Mono` tabular numerals strictly reserved for provenance hashes, counters, timestamps, uptimes, and trust scores
- Architectural `2px` corner chamfer ceiling and crisp custom `24x24` square-cap inline SVG icons

## Colors

The palette balances cool neutral enamel paper against deep railway graphite so that four tightly scoped operational signal hues carry immediate meaning at a glance.

### Primary
- **Signal Red** (`#c92a2a`, hover `#a61e1e`): Reserved for the `3px` navigation rail right edge, the brand signal bar, the active rail indicator, primary intake triggers, active focus nodes in the GraphRAG canvas, and destructive or failed states.
- **Signal Red Tint & Border** (`#fdf2f2` / `#f0b8b8`): Soft wash and `1px` hairline border used on failed status badges, danger buttons at rest, error banners, active drag-over intake bays, and the Admin Danger Zone header.

### Secondary
- **Platform Blue** (`#175896`, hover `#104273`): Governs hyperlinks, keyboard focus rings, entity graph nodes, processing progress bars, active search/filter selections, and secondary accent actions such as graph query execution.
- **Platform Blue Tint & Border** (`#eff6fc` / `#b6d2eb`): Light tint and `1px` stroke for processing badges, active suggestion chips, active Ollama model tags, input focus halos, and informational notices.

### Tertiary
- **Clear-Track Green** (`#16653e`, tint `#edf8f2`, border `#a7d9be`): Signals completed ingestion runs, healthy backing services, document graph nodes, corroboration edges, and high-trust evidence pills.
- **Caution Amber** (`#9a5b13`, tint `#fef7ec`, border `#ebc88d`): Signals queued/pending pipeline items, claim graph nodes, mid-range trust scores, and degraded service beacons.

### Neutral
- **Daylight Enamel Canvas** (`#f6f7f8`): Primary application workspace background, drop-zone resting bay, and inset inspection cards.
- **Enamel Surface** (`#ffffff`): Crisp white foreground for ledger panels, flush metric strips, data tables, form inputs, and confirmation dialogs.
- **Enamel Subtle & Hover** (`#eceff2` / `#e4e8ec`): Cool slate-tinted headers for panels, sticky table heads, dialog chrome, and interactive row/button hover feedback.
- **Code Surface** (`#f0f2f5`): Inset fill for inline SHA-256 hash chips, tab count badges, and code snippets.
- **Graph Canvas** (`#fafbfc`): Ultra-clean neutral stage behind the interactive force-directed GraphRAG canvas, paired with a subtle grid mark.
- **Ink Hierarchy** (`#161a1f` primary, `#47525e` secondary, `#5a6572` muted, `#ffffff` inverse): High-contrast charcoal inks for primary text and `2px` page header rules, with muted slate also doubling as the chunk graph node stroke.
- **Ledger Rules** (`#c8d0d8` default, `#dfe4ea` subtle): Structural `1px` borders for outer panel frames and internal table/row hairline dividers.
- **Railway Graphite Rail** (`#1c2127` ground, `#252c34` surface, `#2d353f` hover, `#2f3740` border, `#f1f4f7` ink, `#9ba7b4` muted): Permanent high-contrast chrome for the left navigation rail, mobile header, toast notifications, and active segmented filter states.
- **Station-Board Dark Mode** (`[data-theme='dark']`): Swaps the workspace to deep charcoal grounds (`#121519` canvas, `#181c22` surface, `#1f242c` subtle, `#0d1014` rail) with lightened WCAG AA signal inks (`#e04f4f` red, `#60a5fa` blue, `#34d399` green, `#f5b942` amber) and bright primary ink (`#eef1f4`).

### Named Rules
**The Signal Budget Rule.** Signal Red (`#c92a2a`) is reserved exclusively for the `3px` navigation rail border, the active rail indicator, primary intake triggers, active focus nodes, and destructive/failed states. Never dilute it across passive chrome or decorative headers.

**The Projector Parity Rule.** Every semantic ink token maintains WCAG AA contrast against both Daylight Enamel (`#f6f7f8` / `#ffffff`) and Station-Board Charcoal (`#121519` / `#181c22`) so newsroom monitors and bright lecture-hall projections read with equal authority.

## Typography

**Display & Body Font:** Barlow (fallback: `-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`)
**Data & Provenance Font:** JetBrains Mono (fallback: `ui-monospace, SFMono-Regular, Menlo, monospace`)

**Character:** Compact, industrial grotesque proportions from `Barlow` give headers and dense tables the precision of Swiss transit signage, while `JetBrains Mono` isolates cryptographic hashes, numeric counters, and telemetry into unmistakable machine-verifiable columns. The root document size is `15px` so high-density dockets pack cleanly without sacrificing legibility.

### Hierarchy
- **Display** (700, `1.85rem` desktop / `1.45rem` below `960px`, line-height `1.15`, tracking `-0.02em`): Primary view titles anchored above the `2px` page header rule, set with `text-wrap: balance`.
- **Headline** (700, `1.45rem`, line-height `1.2`, tracking `-0.015em`): Evidence detail document titles and compact viewport view headings.
- **Title** (700, `1.05rem`, line-height `1.25`, tracking `-0.01em`): Section headings, GraphRAG inspector titles (`1.1rem`), and confirmation dialog headings (`1rem`).
- **Body** (400 regular / 600 interactive labels, `1rem` base / `0.88rem`–`0.93rem` dense rows and descriptions, line-height `1.5`): Descriptions capped at `68ch` (`72ch` for document/transcript previews) for comfortable reading cadence.
- **Label** (700, `0.72rem`–`0.8rem`, line-height `1.2`, tracking `0.06em`–`0.07em`, uppercase): Panel header titles, flush metric labels, form field labels, and sticky table column headers.
- **Mono Metric** (600, `1.75rem` desktop / `1.35rem` below `560px`, line-height `1`, `tabular-nums`): Right-aligned counters inside the flush metric strip and `1.45rem` secondary ledger totals.
- **Mono Data** (600, `0.72rem`–`0.78rem`, line-height `1.35`, tracking `0.04em`, `tabular-nums`): Status badges, format tags, copyable SHA-256 prefixes, numeric table columns, timestamps, uptimes, trust pills, and worker log lines.

### Named Rules
**The Tabular Provenance Rule.** `JetBrains Mono` with tabular numerals (`font-variant-numeric: tabular-nums`) is mandatory for SHA-256 hashes, timestamps, file sizes, uptimes, trust scores, and metric counters—and never used for long-form prose or UI headings.

**The Quiet Ledger Header Rule.** Structural labels—panel headers, metric titles, field labels, and sticky table headers—stay small (`0.72rem`–`0.8rem`), bold (`700`), uppercase, and tracked (`0.06em`–`0.07em`) so scannable data rows own visual dominance.

## Layout

Evidence Orchestrator uses an asymmetric fixed-rail workbench shell. A permanent `248px` Railway Graphite navigation rail pins to the left viewport edge, while the main content workspace fills the remaining width with `28px 36px 48px` desktop padding (`24px 24px 40px` at `<=1120px`; `16px` horizontal padding below the `56px` mobile top bar at `<=960px`).

Every view follows a disciplined vertical cadence:
1. **Ruled Page Topbar:** Flex header pairing the view title and brief subcopy on the left with primary/secondary actions on the right, anchored by a `2px` solid primary-ink bottom rule (`margin-bottom: 24px`).
2. **Flush Metric Strip:** A full-width, hairline-bordered grid (`--metric-cols: 4` on desktop, collapsing to `2x2` at `<=1080px` and stacked cells at `<=560px`) sitting immediately beneath the header.
3. **Structured Split Workspaces:** Views compose into `20px`-gapped grids tailored to the task—a `1.6fr / 1fr` intake-and-aside split on Overview, a `1.15fr / 1fr` full-height split on Evidence Detail (stacking at `<=1060px`), a `1fr / 370px` graph-and-inspector split on Orchestrator (stacking at `<=1120px`), and a `3`-column service health grid on Admin (collapsing to `2` columns at `<=1080px` and `1` column at `<=640px`).

Spacing follows an architectural `4px` base cadence (`4px`, `6px`, `8px`, `12px`, `16px`, `20px`, `24px`, `28px`, `36px`). Tables wrap inside container-query-ready horizontal scroll regions with sticky headers so dense dockets never cause page-level horizontal overflow. Below `960px`, the fixed left rail transforms into a slide-over drawer triggered from a `56px` Railway Graphite mobile top bar.

### Named Rules
**The Rail-and-Ledger Rule.** Every view anchors to the fixed `248px` Railway Graphite left rail (collapsing to a `56px` top bar at `960px`), opens with a `2px` ink-ruled page header, and stacks flush hairline modules without floating card gaps.

## Elevation & Depth

Signal Timetable is flat by architecture. Resting panels, flush metric strips, tables, drop zones, and form controls sit directly on the enamel plane (`box-shadow: none`), deriving separation exclusively from luminance contrast (`#f6f7f8` canvas vs. `#ffffff` surface vs. `#eceff2` subtle header) and `1px` hairline borders (`#c8d0d8` outer frames, `#dfe4ea` internal dividers).

Shadows are strictly reserved for floating layers that detach from the document plane:
- **Modal Overlay** (`box-shadow: 0 12px 32px rgba(22, 26, 31, 0.18)` light / `0 16px 40px rgba(0, 0, 0, 0.55)` dark): Applied to native `<dialog>` confirmation modals above a `rgba(16, 20, 25, 0.62)` backdrop.
- **Floating Toast** (`box-shadow: 0 6px 20px rgba(22, 26, 31, 0.14)` light / `0 8px 24px rgba(0, 0, 0, 0.45)` dark): Applied to bottom-right status toasts rendered on Railway Graphite with a `3px` semantic top bar.
- **Input Focus Halo** (`box-shadow: 0 0 0 2px #eff6fc` light / `rgba(96, 165, 250, 0.14)` dark): Paired with a `1px` Platform Blue border on focused form fields; general keyboard focus uses a crisp `2px solid` Platform Blue outline offset by `2px`.

Motion stays brisk and mechanical—`120ms` (`--dur-fast`) for hover/border/color states and `180ms` (`--dur-normal`) for progress fills and drawer slides using an exponential-out curve (`cubic-bezier(0.16, 1, 0.3, 1)`), with all transitions and skeleton pulses collapsing to `0.01ms` under `prefers-reduced-motion: reduce`.

### Named Rules
**The Zero-Shadow Ledger Rule.** Resting panels, metric strips, tables, and form controls carry `box-shadow: none`; hierarchy comes strictly from surface luminance shifts and `1px` hairline borders. Drop shadows appear solely on floating modal dialogs and toast notifications.

## Shapes

Every surface expresses architectural precision through near-square corners and geometric coding:
- **Architectural Chamfer (`2px` radius):** Standard corner radius (`--radius-xs`) for panels, buttons, inputs, status badges, format/hash chips, drop zones, and confirmation dialogs. Upper scale steps (`3px`, `4px`) exist as ceilings and are never exceeded.
- **Razor Square (`0px` radius):** Flush metric strips, navigation rail items, segmented toggles, graph progress bars, scrollbars, and sticky table headers remain completely square to lock cleanly against hairline rules.
- **Strict Circles (`50%`):** Reserved exclusively for `6px` status badge dots, `8px` service health beacons, and circular `Entity` graph glyphs.
- **Geometric Graph Node Coding:** Knowledge graph node types differentiate by shape as well as hue for color-blind clarity—circles for `Entity` (`#175896`, `3.5px` `#c92a2a` stroke when focused), squares for `Document` (`#16653e`), triangles/diamonds for `Claim` (`#9a5b13`), and compact squares for `Chunk` (`#5a6572`).
- **Iconography:** Unified custom inline SVG set on a `24x24` viewBox with `1.75px` strokes, square line caps, and mitered joins—zero emojis and zero third-party icon font dependencies.

### Named Rules
**The Two-Pixel Chamfer Rule.** Architectural components cap at `2px` corner radius (`--radius-xs`), flush containers stay razor-square (`0px`), and circular geometry (`50%`) is restricted to status dots, service beacons, and entity graph nodes—no pill buttons or soft SaaS cards.

## Components

Components feel mechanical, crisp, and immediate—built for rapid triage and unambiguous state confirmation.

### Buttons
- **Shape:** Architectural `2px` chamfer (`--radius-xs`), `8px 15px` default padding (`5px 10px` compact, `34px` square icon buttons), `0.87rem` weight `600` Barlow.
- **Primary:** Solid Signal Red (`#c92a2a`) fill and border with pure white ink (`#ffffff`), darkening to `#a61e1e` on hover—reserved for intake and commit actions.
- **Secondary:** Crisp white surface (`#ffffff`), `1px` default ledger border (`#c8d0d8`), primary charcoal ink (`#161a1f`), shifting to `#e4e8ec` with muted-ink border on hover.
- **Accent, Danger & Ghost:** Platform Blue solid fill (`#175896`) for investigative queries; Signal Red tint (`#fdf2f2`) with `#f0b8b8` border and red text inverting to solid Signal Red on hover for destructive triggers; transparent ghost button with subtle hover fill (`#eceff2`) for quiet utilities.
- **States:** `1px` downward press tactile shift on `:active`, `0.48` opacity disabled state, and `2px` Platform Blue `:focus-visible` outline.

### Chips & Status Badges
- **Status Badge:** Inline monospace uppercase pill-free chip (`2px` radius, `2px 8px` padding, `0.72rem` weight `600`, `0.04em` tracking) combining a `6px` circular dot, tinted background, `1px` matching semantic border, and AA-contrast text across four states: Completed (Clear-Track Green), Processing (Platform Blue), Queued/Pending (Caution Amber), and Failed (Signal Red).
- **Format & Hash Chips:** Square-chamfer (`2px`) monospace chips (`#eceff2` for uppercase format tags; `#f0f2f5` for copyable SHA-256 prefixes that highlight in Platform Blue on hover).

### Cards / Containers
- **Hairline Panel:** Flat white surface (`#ffffff`) framed by a `1px` default border (`#c8d0d8`, `2px` radius) with zero drop shadow. Paired with an optional `#eceff2` header bar (`11px 16px` padding, `1px` bottom divider) displaying an uppercase tracked title on the left and tabular monospace metadata on the right; body uses `16px` internal padding.
- **Confirmation Dialog:** Native `<dialog>` (`min(460px, calc(100vw - 32px))`) with hairline panel anatomy, overlay shadow, and a `4px` Signal Red top stripe for destructive confirmations (cascading delete, full system wipe with typed confirmation phrase).

### Inputs / Fields
- **Style:** Full-width white field (`#ffffff`), `1px` default border (`#c8d0d8`), `2px` radius, `8px 12px` padding (`34px` left padding when paired with a leading inline search icon), and uppercase `0.74rem` bold field labels (`5px` bottom margin).
- **States:** Border darkens to `#5a6572` on hover; focus shifts border to Platform Blue (`#175896`) with a `2px` tinted halo (`#eff6fc`), and text carets render in Signal Red.

### Navigation
- **Desktop Rail:** Fixed `248px` Railway Graphite sidebar (`#1c2127`) edged on the right by a `3px` Signal Red strip. Brand block pairs a `6px` vertical Signal Red bar with uppercase `Barlow` wordmark and monospace `LOCAL PIPELINE` subtitle.
- **Rail Items:** Full-bleed `0px`-radius links (`11px 20px` padding, `12px` icon gap, `0.92rem` weight `600`, `3px` transparent left border) in muted rail ink (`#9ba7b4`); hover lifts onto `#252c34` with `#f1f4f7` ink; active state locks the `3px` left border to Signal Red (`#c92a2a`).
- **Footer & Mobile:** Anchors the light/dark theme switcher and a live backing-service health link (with an `8px` status beacon and monospace `N/M Services Up` readout). Below `960px`, collapses into a `56px` top bar with a `2px` Signal Red bottom edge and slide-out drawer.

### Flush Metric Strip
- **Anatomy:** Signature timetable summary band replacing isolated KPI cards. A single `0px`-radius white container (`1px` `#c8d0d8` perimeter) divided by `1px` vertical hairline rules into equal columns (`15px 18px` cell padding). Each cell pairs an uppercase label and optional micro-note on the left with a right-aligned `1.75rem` tabular `JetBrains Mono` counter on the right, optionally tinted in one of the four semantic signal hues.

### Intake Drop Zone
- **Anatomy:** Full-width horizontal intake bay (`18px 20px` padding, `#f6f7f8` ground, `1.5px` dashed `#c8d0d8` border, `2px` radius) housing a `40px` square icon box, concise format copy, and a direct browse trigger. Hover transitions to Platform Blue tint/border; active file drag locks to a solid Signal Red border, red tint, and inverted Signal Red icon box.

### Segmented Toggle
- **Anatomy:** Razor-square (`0px` radius) horizontal toggle group (`1px` `#c8d0d8` border, `#ffffff` resting cells separated by `1px` vertical dividers, `7px 12px` padding, `0.82rem` weight `600`). Used for Vault layout switching (`Table` / `Cards`) and Admin compute routing (`Local (CPU)` / `Colab (GPU)`). Active option locks onto Railway Graphite (`#1c2127`) with bright rail ink (`#f1f4f7`).

### Pipeline Progress Track
- **Anatomy:** Compact and full-width 4-stage ingestion tracker (`Parse → LLM → Embed → Neo4j`) pairing a Platform Blue stage headline and right-aligned tabular `%` counter over a square `5px` progress track (`#eceff2` ground, `#175896` fill) and an uppercase monospace stage list whose completed milestones flip to Clear-Track Green (`#16653e`) with `10px` inline SVG checkmarks.

## Do's and Don'ts

### Do:
- **Do** enforce **The Zero-Shadow Ledger Rule**—separate sibling panels, tables, and metric cells with `1px` hairline borders (`#c8d0d8` / `#dfe4ea`) and flat surface shifts rather than drop shadows.
- **Do** render every SHA-256 hash, timestamp, file size, uptime, trust score, and metric counter in `JetBrains Mono` with `tabular-nums` (**The Tabular Provenance Rule**).
- **Do** reserve Signal Red (`#c92a2a`) strictly for the navigation rail edge, active rail state, primary intake triggers, active focus graph nodes, and failed/destructive warnings (**The Signal Budget Rule**).
- **Do** pair hue with secondary cues—status dots plus uppercase text in badges, geometric shapes (circle/square/triangle) in GraphRAG nodes, and dashed vs. solid edges for evidence vs. relations.
- **Do** route all destructive operations (cascading file deletion, full system wipe) through accessible in-app `<dialog>` confirmations with a `4px` Signal Red danger stripe and toast feedback.
- **Do** test every color pairing against both Daylight Enamel (`light`) and Station-Board Charcoal (`dark`) themes to uphold WCAG AA legibility under bright projection (**The Projector Parity Rule**).

### Don't:
- **Don't** introduce dark cyber-neon glows, gradient meshes, glassmorphism, or decorative card drop shadows that undermine archival legibility.
- **Don't** exceed the `2px` chamfer radius (`--radius-xs`) with rounded pill buttons (`9999px`) or soft `12px`–`16px` SaaS cards (**The Two-Pixel Chamfer Rule**).
- **Don't** use emojis as UI icons or import mismatched third-party icon packs—extend the custom `24x24` `1.75px` square-cap inline SVG set instead.
- **Don't** use native browser `alert()` or `window.confirm()` dialogs or place full-system destructive controls in everyday file toolbars.
- **Don't** hardcode raw hex color literals inside page-level or component-level stylesheets when a semantic CSS custom property exists on `:root`.
- **Don't** fabricate fake live counts or static "Online" badges when backend endpoints are unreachable—reflect true API/service state honestly.
