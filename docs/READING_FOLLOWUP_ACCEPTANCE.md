# Reading follow-up: unobstructed text, compact header, tables and paper (2026-12-17)

Follow-up on branch `codex/reading-fullscreen-position` at `12499ca` in the isolated checkout
`open-webui-frontend-reading`. No production data,
accounts, external pushes or external files were touched.

## Re-check at 12499ca (before this follow-up)

- **Still present**: default note reading showed the docked `发送消息` assistant composer and its
  bottom fade; at 375/390/1366 scrolled to the bottom, the last text line (`y 784–806` at 375/390,
  `841–862` at 1366) hit-tested into composer controls. Mobile note headers stayed `227–231px`
  tall while scrolling. `th`/`td` computed to `12px / 16px`. Note tables were `481px` wide inside
  `280/350px` columns (container horizontal overflow `181/111px`). Light/dark reading surfaces
  were translucent/different (`note-root` transparent gradient, KB `file-reader` 0.82 alpha).
  The mobile layout trigger sat at `y≈276` behind the page-tab drawer, hit-tested to prose, and
  click timed out; the note `访问` meta button was only `24px` tall.
- **Already fixed / not reproducible at 12499ca**: KB code blocks were already opaque in the
  block wrapper, though the inner `pre` still reported `rgba(0,0,0,0)` (now also opaque). At
  1366 KB `scrollTop 767` the target sentence `单位冲激的傅里叶变换为常数` was at `455.5px` and
  stayed exact across reload/fullscreen/button/Esc; at 390 note `scrollTop 1214` the sentence
  `利用频域卷积定理可以分析调制` was at `536.4px` and stayed exact. The intermediate-build
  `+80px/+121px` drift was not reproducible at `12499ca`. Anchors were nevertheless hardened:
  KaTeX/MathML and short code tokens are skipped, quotes keep longer context, and a character
  offset inside the content root disambiguates repeated text.

## Changes

- Note assistant dock stays mounted but `display:none` (composer + fade absent) until explicitly
  opened from `AI 助手` or the compact header assistant button; collapse hides it again and
  restores the reading sentence. Editing and embedded chat state stay intact.
- Mobile reading header compacts after scrolling past its collapsible title/meta rows (`40.8px`
  single bar) with scroll compensation preserving the visible line's window position; Back,
  Edit/Finish editing, Contents, Full screen, assistant, menu remain 36px touch targets. Editing
  keeps the compact/full header state (no reflow); an Expand button exposes title/meta/save/undo.
  Returning to the top expands the full header; Back persists the viewport before leaving and
  reopening restores the same sentence/pixel position.
- Tables: `.92×` body size (`16.56px / 27.32px` at 18px body), solid paper headers/cells; Tiptap
  `renderWrapper: true` gives note tables the same local horizontal scroll wrapper as KB tables
  (no page/container overflow). KB code `pre`, code wrapper and block all have opaque paper-tone
  background (`rgb(243, 237, 227)` light, `#111317` dark) with a solid header strip.
- Solid unified paper surface: light `rgb(248, 241, 230)`, dark `rgb(24, 25, 29)` on note root /
  reading container / KB file reader / KB main / both full-screen layers; KB toolbar
  `rgb(241, 233, 219)` light / `rgb(32, 34, 39)` dark; no gradient images.
- Layout control portaled to `body`, `z-index:1000`, 40px trigger and 40px menu buttons, icon-only
  under 640px; hidden while a reader is full screen or the note assistant is open; menu opens
  fully in viewport at 320/390/1366 and hiding/restoring navigation preserves the reading line.
- Note reading mode no longer triggers a save (or blocks Back navigation) when the read-only
  editor normalizes Markdown on mount; read-only normalization resyncs the dirty snapshot.

## Before / after measurements (system Chrome, synthetic fixture + production build)

Before = `12499ca` probes stored in `artifacts/reading-followup/before/` and old screenshots in
`artifacts/reading-position/`; after = `artifacts/reading-followup/results.json` + 25 screenshots.

| Check | Before (12499ca) | After |
| --- | --- | --- |
| Note last line 375/390/1366 at scroll bottom | line `784–806` / `841–862px`, all sampled points hit composer; composer height `170.4/156.4px`, fade present | line `704–725` / `761–782px` (clear of the 40px layout trigger at `740/796px`); assistant dock `display:none`, fade absent; all 5 sampled points hit `.ProseMirror`, `caretRangeFromPoint` returns prose, programmatic + mouse-drag selection selects last line |
| Fullscreen at bottom (390) | composer overlay persisted | assistant dock hidden, layout dock hidden, last line/selection unchanged |
| Assistant expand/collapse (390) | always visible | opens `506.4px` panel with composer + fade from compact/meta button; collapse hides both and preserves the reading line (offset drift ≤3px) |
| Mobile header | full `227–231px` always (`title 105–109`, `meta 79`) | full `209/216/219px` at 320/375/390; after scroll `40.8px` compact bar, title/meta hidden, bar overflow 0; reading line kept at `480px` within `0.45px`; Back returns list and reopens at same `479.84/479.55px` |
| Tables th/td | `12px / 16px` | `16.56px / 27.32px`, solid `rgb(241,233,219)` headers, wrapper `rgb(252,247,239)` |
| Wide table | note `481px` in `280/350px`, container overflow `181/111px`; KB wrapper scroll existed | note wrapper `649px` scrolls inside `278/348px`, KB `478px` inside `276/346px`; page/container overflow `0`; no wrapper overflow at 1366 |
| KB code background | block opaque, inner `pre` transparent `rgba(0,0,0,0)` | block + wrapper + `pre` all `rgb(243,237,227)` opaque; dark `#111317` |
| Paper surface (1366) | note root transparent gradient; KB `rgba(242,245,249,0.82)` + gradient | note/KB/fullscreen all `rgb(248,241,230)` light, `rgb(24,25,29)` dark, `background-image:none` |
| Layout menu / touch | mobile trigger `34.4px` at `y≈276`, covered by drawer, click timeout; note `访问` `24px` | dock on `body`, trigger `40px`, menu buttons `40px`, all in viewport; note header/meta buttons `36px`, KB toolbar/outline `36px`, assistant dock controls `36px`; hide/restore navigation keeps reading line |
| 1366 KB `scrollTop 767` sentence | top `455.5px` at 12499ca layout | after readable table layout: top `507.36px`; initial/reload/fullscreen/button exit/Esc all `507.36px`, context `'' … ' 1，直流信号的频谱是冲激函数。'`, unique; anchor quote `逆变换为：` (`charOffset 458`) |
| 390 note `scrollTop 1214` sentence | top `536.4px` at 12499ca layout | after table/compact layout: top `609.55px` (compact compensation), initial/reload/fullscreen/button exit/Esc all `609.55px`; context `'' … '与滤波：在频域中观察系统函数与输入频'`, unique; anchor `逆变换为：` (`charOffset 372`) |
| Extra KB positions (560/900/1180) | — | unique sentences at `388.56/374.36/401.70px`; reload and fullscreen exit deltas `0px`; anchors `LTI 系统`, `3.2.1 常用变换对`, code string (no KaTeX symbols) |
| Repeated text | — | stored `charOffset` resolves to same occurrence; reload top `123.09 → 123.09px`, text slice unchanged |

The table typography change makes the table above the 3.2 section taller (~52px), which explains
why the fixed `scrollTop` probes land lower than the 12499ca layout (`455.5→507.36`,
`536.4→609.55`); within the new layout, every action keeps the exact same sentence and pixel
position.

## Verification run

- `npx vitest run src --exclude 'apps/**'` — **PASS** (75 files, 626 tests, incl. 4 new follow-up
  source assertions + anchor tests)
- `npm run frontend:test` — **PASS** (3 packaging tests)
- `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/vite/bin/vite.js build` — **PASS**
  (`static/pyodide/pyodide-lock.json` untouched; direct Vite build used because the fresh
  checkout has no gitignored pyodide wheel cache for `pyodide:fetch`)
- `node scripts/verify-reading-followup.mjs` — **PASS** (16 check groups, 25 screenshots)
- `READING_POSITION_OUTPUT=/tmp/reading-position-regression node scripts/verify-reading-fullscreen.mjs`
  — **PASS** (previous fullscreen/reflow suite; updated solid-paper polish assertion and
  mobile-header-aware edit/back checks)
- `READING_UI_OUTPUT=/tmp/reading-ui-regression node scripts/verify-reading-ui.mjs` — **PASS**
  (previous reading UI suite; position check now compares the visible sentence/pixel rather than
  raw scrollTop, which intentionally changes when the compact header collapses)
- `npx svelte-check --tsconfig ./tsconfig.json --output machine` — **0 errors in modified files**;
  repository legacy diagnostics remain elsewhere.

Evidence paths (gitignored local artifacts):

- `artifacts/reading-followup/results.json` + 25 after screenshots
- `artifacts/reading-followup/before/` — baseline probe logs and old screenshots
- `artifacts/reading-position/` — previous round results/screenshots preserved untouched

## Limitations

- All browser checks are headless system Chrome against the synthetic fixture; no real backend,
  production documents, accounts, paid models, Android/Tauri, real touch hardware or screen
  readers were exercised.
- PPT/PDF, delayed image and assistant fixtures are synthetic; the embedded assistant's internal
  app controls outside the tested dock/header keep their existing app-wide sizing.
- The `npm run build` wrapper was not used because the checkout lacks the gitignored pyodide wheel
  cache; the direct Vite build + `frontend:bundle` manifest were verified by the fixture server.
- Fixed `scrollTop` probes shift when table typography or compact header changes layout; the
  invariant verified here is the same visible sentence/context and pixel offset across reload,
  fullscreen enter/exit, button/Esc and layout changes.
