# Signal Design Direction

## Identity & Character
Signal is a research workbench for UX Researchers, Product Operations, and Product Managers. Instead of a sterile corporate SaaS sheet or dark cybernetic dashboard, Signal uses an **Editorial Warm Archival Paper & Cobalt Ink** visual language inspired by physical research index cards, dot-matrix lab instruments, and Swiss editorial print.

Dial: `ENERGY 2 / RHYTHM 2 / MOTION 2`

## Palette (3 Core Neutrals + 1 Deliberate Accent)
- **Canvas Paper (`#F4EFE2`):** Warm archival paper background that reduces eye strain during long qualitative reading sessions.
- **Index Card Surface (`#FBF8F0`):** Elevated card surface for findings, boards, and reports (`16.08:1` contrast with ink text).
- **Deep Ink (`#121224`) & Muted Slate (`#5B5A6E`):** Structural `1.5px` crisp borders, offset hard shadows (`3px_3px_0_#121224`), primary copy (`16.08:1`), and secondary metadata (`5.84:1` on `#F4EFE2`, `6.32:1` on `#FBF8F0`, exceeding WCAG AA `4.5:1`).
- **Electric Cobalt (`#1A1AFF`):** Single primary accent reserved for the login editorial poster, active navigation state, primary action buttons, and visible `:focus-visible` keyboard rings. Semantic status tints (rose/amber/emerald) appear strictly on triage badges (`Pain Point`, `Workaround`, `Positif`) to encode research classification.

## Typography & Written Reasons (R-06, R-31)
- **Display (`Space Grotesk`):** Used for screen titles, project headers, and editorial resume headings to anchor Swiss poster hierarchy.
- **Body (`Inter`):** Used for raw user quotes, discussion threads, and dense form controls where multi-line legibility is paramount.
- **Data & Traceability (`JetBrains Mono` & `Doto`):** Used strictly for traceable evidence IDs (`FND-xxx`), version tags (`v1`), score counters, and KPI numerals (`tabular-nums`) so researchers scan IDs without visual drift.

## Component, Icon & Motion Reasons (R-04, R-12, R-14, R-19, R-22)
- **Cards & Hard Offset Elevation:** Crisp `1.5px solid #121224` cards with flat hard offset shadow (`shadow-[3px_3px_0_#121224]`) separate interactive research artifacts (sticky notes, MoSCoW cards, modals) from flat table rows without soft floating blur.
- **Layout Rhythm (RHYTHM 2):** Each of the 7 research stages uses a layout tailored to its task: KPI breakdown + sync table (`Keyword`), filterable triage list/grid (`Hasil Temuan`), 2x2 spatial canvas (`Empathy Map`), cluster-to-brief split pipeline (`AI Synthesis`), two-pane evidence review & chat (`Human Talk`), 4-column priority board (`MoSCoW`), and single-column print-ready editorial sheet (`Resume`).
- **Illustrations & Motifs:** Custom dot-matrix analyst character (`DotMatrixPenguin` and interactive two-eyed analyst on `LoginScreen`) acts as Signal's recurring brand motif and live status companion (`PenguinAnalystBar`). Brand SVGs (`SourceBadge`) identify real source channels (X, Instagram, TikTok, Threads, Play Store, OpenAlex).
- **Motion (MOTION 2):** Short spring/cubic transitions (`0.16s-0.22s`) mark tab switches and drawer reveals, wrapped in `MotionConfig reducedMotion="user"` and CSS `@media (prefers-reduced-motion: reduce)` so motion stops completely when requested by the operating system or during PDF print.
