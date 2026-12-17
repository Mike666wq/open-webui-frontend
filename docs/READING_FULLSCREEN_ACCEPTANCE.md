# Reading position across fullscreen and focus reflow (2026-12-17)

Branch: `codex/reading-fullscreen-position` in the isolated checkout
`open-webui-frontend-reading`. The original
external worktree was unavailable, so the branch starts from the GitHub mainline commit
`56ea1f53abbb040630f40638d9e21670760a432c` and restores the previous reading work first
(`c265225`, equivalent to the unpublished `555e250` described in the previous task record).

## Scope recovered from the previous reading task

- Restored from the previous task's source edits (manually reviewed; no logged commands executed
  verbatim): 41 modified source/fixture files + new `src/lib/reading/position.ts`,
  `src/lib/styles/mist-reading.css`, `src/lib/utils/slim.ts`, `src/lib/utils/media-access.ts`,
  tests, synthetic fixtures/acceptance script and docs. The restored source diff matches the
  previous reported 2,019 insertions / 598 deletions before this fix.
- Preserved: shared 18px / 1.85 line-height reading type, 700px desktop column, 20px mobile
  gutters, adjustable appearance (width/font/size/line-height/paragraph/code), independently
  wrapped long titles, note/KB outlines and remembered positions, reading/edit mode with
  protected note saves, slim guards, HTTPS-aware voice guidance, mobile KB single-page reading
  and compact recording detail with preserved list scroll.

## Fix

- Added `src/lib/reading/anchor.ts`: visible-text anchors (sentence/character at the top of the
  visible reading viewport + window-relative offset) with a short settle keeper that re-aligns on
  layout reflow, `document.fonts.ready`, delayed images and orientation changes.
- Notes (`NoteEditor.svelte`) and knowledge Markdown (`MarkdownDocument.svelte`) keep the same
  mounted ProseMirror/Markdown DOM across fullscreen toggles, restore the captured anchor before
  and after the focus-layer move, and store anchors with the existing per-user/per-document
  scroll position.
- External/user scrolling (wheel, touch, pointer, scroll keys, typing, script/outline jumps)
  cancels a pending restore; layout-induced scroll events do not. File/page key changes cancel
  stale anchors and keep independent positions.
- `focusLayer.ts` now notifies reading layer transitions, raises the expanded layer equal to modal
  stacking but later in DOM (z-index 999, above the mobile page-tab Drawer), marks sibling layers
  inert and restores their previous inert state/body overflow. Escape is consumed in the capture
  phase so exiting fullscreen does not also dismiss the mobile page-tab panel.
- `PageChromeControls.svelte` brackets toolbar/navigation hide/restore with reading layer events.
  PPTX/PDF slide/page state is untouched by fullscreen enter/exit.
- Polish after screenshot inspection: transparent note title textarea (app input rule no longer
  paints a band/underline), transparent/no-spellcheck title, unified warm-paper note surface,
  readable dark/warm/light toolbar with tinted surface and focus states, code/table/blockquote/
  inline-code/link/selection/outline/popover styling, scroll containment and 36px mobile touch
  targets.

## Before / after measurements (system Chrome, synthetic Chinese fixture + production build)

Before = recovered baseline `c265225` (pre-fix) at
`artifacts/reading-position/before-fix/results.json`; after =
`artifacts/reading-position/results.json`.

| Check | Before | After |
| --- | --- | --- |
| Note 320/375/390/768/1366 enter fullscreen (middle sentence) | scrollTop `1463/1430/1430/1176/1176 → 0`; same sentence visible `false`; offset drift `+1427/+1394/+1394/+1140/+1140px` | `same=true`, visible `true`, drift `0px` at all widths; scrollTop `1433/1399/1399/1146/1146` |
| Knowledge 320/375/390/768/1366 enter fullscreen (middle sentence) | scrollTop `1505/1505/1505/1494/1318 → 0`; visible `false`; drift `+1440/+1440/+1440/+1171.53/+1172px` | `same=true`, visible `true`; drift `0` (`-0.47px` at 768 due reflow); scrollTop `1416/1416/1416/1148/1148` |
| Note/KB exit fullscreen (button/Escape) | scrollTop `0`; note mobile page panel hidden (`containerHeight 0`, Escape closed Drawer); mobile enter overlay `topLayerOk=false` (behind tab panel) | same sentence visible, drift `0px`, scrollTop restored to pre values, overlay `topLayerOk=true` and `containerHeight` preserved |
| Near-end repeated enter/exit (3 cycles, button + Escape, 390) | scroll reset to `0` on each toggle | same sentence kept after 3 cycles both readers |
| Font size 18→24→18 (reading and fullscreen, 390) | no anchor reflow support | note top offset `314.8 → 314.4 → 314.8px`; KB `242.3 → 242.0 → 242.3px`; visible throughout |
| Focus mode layout reflow (KB, 768): hide nav/topbar/restore | not handled (`scrollTop` reset/reflow) | container width `443→485→485→443`, height `786→786→815→786`, offset drift `0.4/0.4/0px`; 1366 width `825→867`, height `700→729`, drift `0px` |
| Orientation 390×844↔700×480 (normal + fullscreen) | no anchor reflow support | note drift `0.02px` landscape / `0px` portrait; KB `0.36px` landscape / `0px` portrait; exit returns exact |
| Reload restores stored position | scrollTop restored numerically only; reflow/delayed assets could shift | note offset `315.36 → 315.36px`; KB `242.28 → 242.28px` (same quote visible) |
| Active user scroll during init settle | pending restore would pull back | note `1136 → 1656`, settled `1656`; KB `1146 → 1666`, settled `1666` (not pulled back) |
| Switch KB Markdown file A→B→A | stale anchor could cross files | file B opened at `scrollTop 0` with `线性系统复习提纲`; A restored same quote at `234.88px` |
| Delayed tall image (480ms, height 522px) after reload | layout shift moved reading line | same quote at `247.22 → 247.22px` after image load |
| Note Edit ↔ Finish editing / fullscreen while editing | — | reading offset drift `0px`; unsaved draft survived fullscreen enter/exit and mode switches |
| PPTX slides / PDF | — | `2 / 2` retained across fullscreen button enter, Escape exit, button exit; PDF fullscreen + indexed text action retained |
| Polish measurements (note 1366) | title forced background/border; page surface mixed | title background `rgba(0,0,0,0)`, border `0px`, gradient present, prose `18px / 33.3px`, page overflow `0`; selection style applied; KB toolbar no longer pure black in dark |

## Verification run

- `npx vitest run src --exclude 'apps/**'` — **PASS** (75 files, 622 tests, including new
  `src/lib/reading/anchor.test.ts` + reading UI regression assertions)
- `npm run frontend:test` — **PASS** (3 packaging tests)
- `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/vite/bin/vite.js build` — **PASS**
  (production build; `static/pyodide/pyodide-lock.json` untouched). `npm run build` was not used
  because this fresh checkout has no `static/pyodide/*.whl` cache for `pyodide:fetch`.
- `node scripts/verify-reading-fullscreen.mjs` — **PASS** (19 check groups, 19 screenshots + 4
  before-fix screenshots, results JSON under `artifacts/reading-position/`)
- `READING_UI_OUTPUT=/tmp/reading-ui-regression node scripts/verify-reading-ui.mjs` — **PASS**
  (prior reading UI acceptance, including 320/390/768/1366 layouts, outlines, recordings detail,
  slim guards, appearance and PPT/PDF)
- `npx svelte-check --tsconfig ./tsconfig.json --output machine` — **0 new diagnostics in changed
  files** (repository baseline still reports legacy diagnostics elsewhere; 5,251 total).

Screenshots and machine-readable results (gitignored local evidence):
`artifacts/reading-position/` (`results.json`, 19 after screenshots) and
`artifacts/reading-position/before-fix/` (`results.json`, 4 baseline screenshots). Screenshots
were inspected after each polish pass; the title background, dark toolbar, stale gradient
selectors, sticky code-header anchoring and note warm-paper surface were corrected because of
those reviews.

## Limitations

- All browser evidence uses the synthetic fixture API and secrets-free local Chrome (headless,
  `--no-sandbox`); no production/real user data, accounts or paid models were touched.
- PPTX/PDF and delayed-image checks use small synthetic fixtures, not real large slide decks/PDFs;
  Android/Tauri, real touch hardware, real mobile browsers and screen readers were not tested.
- The fresh checkout lacks the gitignored pyodide wheel cache, so the build used the direct Vite
  step described in AGENTS.md; packaging/manifest (`frontend:bundle`) succeeded and the build
  fidelity (manifest hash/provenance) was verified by the fixture server.
- Anchor capture deliberately skips sticky/fixed controls (for example code-block toolbars) and
  buttons so a toolbar label cannot become the reading anchor; pages made solely of sticky text
  would fall back to scroll-progress restoration.
