---
name: Evidence Orchestrator
description: Calm, low-glare Warm Graphite Studio visual system for local-first investigative journalism, multi-project case dossiers, claim provenance verification, and bi-temporal GraphRAG analysis.
colors:
  platform-blue: "#2b6cb0"
  platform-blue-hover: "#215791"
  platform-blue-tint: "#edf4fc"
  platform-blue-dark: "#6aa6e8"
  track-green: "#217856"
  track-green-tint: "#eaf6f0"
  track-green-dark: "#52c99a"
  caution-amber: "#a66817"
  caution-amber-tint: "#fcf4e6"
  caution-amber-dark: "#e8b458"
  signal-red: "#b93a3a"
  signal-red-hover: "#9c2e2e"
  signal-red-tint: "#fdf1f1"
  signal-red-dark: "#e06c6c"
  alabaster-canvas: "#f3f4f6"
  alabaster-surface: "#ffffff"
  alabaster-subtle: "#ebeef2"
  alabaster-hover: "#e2e6ec"
  graphite-canvas: "#141618"
  graphite-surface: "#1b1e23"
  graphite-subtle: "#22262d"
  graphite-hover: "#292e37"
  rail-graphite: "#181b1f"
  rail-surface: "#22262d"
  rail-hover: "#2a2f38"
  rail-ink: "#eef2f6"
  rail-muted: "#939eab"
  ink-primary-light: "#171b21"
  ink-secondary-light: "#4c5664"
  ink-primary-dark: "#eaeef3"
  ink-secondary-dark: "#a8b2bf"
typography:
  display:
    fontFamily: "Albert Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.78rem"
    fontWeight: 700
    lineHeight: 1.18
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "Albert Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.38rem"
    fontWeight: 700
    lineHeight: 1.22
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Albert Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.02rem"
    fontWeight: 700
    lineHeight: 1.28
    letterSpacing: "-0.015em"
  body:
    fontFamily: "Albert Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "Albert Sans, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "0.74rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.06em"
  mono-metric:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "1.7rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0em"
    fontFeature: "tnum"
  mono-data:
    fontFamily: "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.73rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "0.04em"
    fontFeature: "tnum"
rounded:
  xs: "7px"
  sm: "10px"
  md: "12px"
  lg: "14px"
  pill: "999px"
spacing:
  2xs: "4px"
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  2xl: "24px"
  3xl: "30px"
  rail: "256px"
  mobile-bar: "56px"
---

# Design System: Evidence Orchestrator

## Overview

**Creative North Star: "Warm Graphite Studio"**

Evidence Orchestrator is designed as a calm, eye-friendly investigative newsroom desk built for multi-hour reading and verification across bilingual corpora. Rather than rigid 2px hairline boxes or cyber-dark neon consoles, **Warm Graphite Studio** relies on soft matte-graphite dark surfaces (`#141618` / `#1b1e23` / `#22262d`) paired with soft studio-alabaster daylight parity (`#f3f4f6` / `#ffffff` / `#ebeef2`), generous `10px–12px` rounded panels, whisper-quiet outer edges, and borderless tonal nesting so people, `X → Y → Z` relationships, and verbatim source quotes carry visual focus without border fatigue.

**Key Characteristics:**
- **Equal Dark & Daylight Parity:** Low-glare warm matte graphite (`[data-theme='dark']`) for long evening/desk sessions paired with soft non-glaring alabaster (`:root`) for bright newsrooms and lecture-hall projection.
- **Tonal Layering over Boxiness:** Outer panels use `12px` rounded corners (`--radius-md`), whisper borders (`rgba(255,255,255,0.075)` dark / `rgba(23,27,33,0.1)` light), and gentle elevation (`--shadow-surface`); nested buckets, `X → Y → Z` chains, relation rows, and claim cards separate through surface tone shifts (`--bg-subtle` / `--bg-canvas`) instead of nested `1px` frames.
- **Calm Semantic Palette:** Restrained Cerulean (`#2b6cb0` / `#6aa6e8`) governs primary actions, navigation selection, focus states, and Person indicators; Eucalyptus (`#217856` / `#52c99a`) signals Organizations, corroboration, verified claims, and healthy services; Saffron (`#a66817` / `#e8b458`) signals Locations, queued items, and unverified claims; muted Crimson (`#b93a3a` / `#e06c6c`) is strictly reserved for destructive actions, disputed claims, and failures.
- **Typography:** `Albert Sans` humanist grotesque for calm multi-hour prose and UI controls, paired with `JetBrains Mono` (`tabular-nums`) strictly for SHA-256 digests, timestamps, counts, predicate verbs, and trust scores.

## Layout & Navigation

- **Full-Screen Edge-to-Edge Shell:** Fixed `256px` matte graphite left navigation rail (`#181b1f`) paired with a full-width workspace (`width: calc(100% - 256px)`, `24px 30px 40px` padding, collapsing below `960px` to a `56px` mobile bar + slide-over drawer).
- **Left Rail Anatomy:**
  1. Rounded cerulean `EO` brand emblem (`30×30px`, `8px` radius) + wordmark.
  2. Global **Investigation Switcher** (`All Investigations`, created projects with file counts, `Unassigned Files`, plus `+ New` and `Manage` triggers).
  3. Crisp `24×24` (`1.75px` stroke) inline SVG navigation tabs with generous `8px` vertical separation and a quiet horizontal divider grouping investigative views (**Overview**, **Evidence Vault**, **Case Dossier**, **Orchestrator**) above operational views (**Processing Queue**, **System Admin**). Active tabs use a soft cerulean tonal pill (`rgba(106, 166, 232, 0.16)`) with zero harsh side-stripes.
  4. Footer with Daylight/Dark theme toggle and live backing-service status link.

## Shapes, Elevation & Motion

- **Radii:** `12px` (`--radius-md`) for panels, metric strips, and dialogs; `10px` (`--radius-sm`) for nested tonal blocks, claim cards, segmented tracks, and drop zones; `7px` (`--radius-xs`) for buttons, inputs, entity chips, and tab pills; `999px` (`--radius-pill`) for status badges, trust pills, and progress tracks.
- **Elevation:** Gentle surface lift (`--shadow-surface`) on outer panels; deeper blur-backed shadows (`--shadow-overlay`, `--shadow-toast`) strictly on floating drawers, `<dialog>` modals, and toasts.
- **Motion:** Brisk state transitions (`140ms` fast / `200ms` normal, `cubic-bezier(0.16, 1, 0.3, 1)`), collapsing cleanly under `prefers-reduced-motion: reduce`.

## Do's and Don'ts

### Do:
- Separate nested groups (entity buckets, `X → Y → Z` chains, relation rows, quote passages) using tonal surface shifts (`--bg-subtle` / `--bg-canvas`) and `10px` rounding rather than hard `1px` frames.
- Keep `JetBrains Mono` (`tabular-nums`) strictly on SHA-256 digests, counts, dates, predicate verbs, and trust percentages.
- Reserve muted Crimson (`--signal-red`) strictly for destructive triggers, disputed claims, and failed pipeline states—never passive chrome.
- Verify WCAG AA contrast across both Dark and Daylight modes.

### Don't:
- Reintroduce sharp `2px` corners, heavy `1px` wireframe borders around nested cards, or a harsh red stripe down the sidebar edge.
- Hardcode raw hex colors in page or component stylesheets when a `:root` custom property exists.
- Use emojis as UI icons or native browser `alert()` / `window.confirm()` dialogs.
