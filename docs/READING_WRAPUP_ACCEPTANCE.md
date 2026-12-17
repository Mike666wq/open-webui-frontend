# Reading wrap-up: top-menu layout, code copy row and formula check (2026-12-17)

Small wrap-up on branch `codex/reading-fullscreen-position` at `d5223f1` in the isolated checkout
`open-webui-frontend-reading`. No push, deploy,
production data, accounts or external worktree paths were touched. The previous acceptance
record (`READING_FOLLOWUP_ACCEPTANCE.md`) and its screenshots remain in place.

## Confirmed before (d5223f1)

- **Floating layout button covered body text**: at 320 the bottom-left `☷ 布局` dock sat over the
  start of a middle body line in `note-compact-header-320.png`.
- **Code copy covered the first code line**: the note `CopyableCodeBlock` placed `复制` absolutely
  at `end-2 top-2` (`44×24px` at `x318 y1617` at 390) over `pre` (`350px` wide, `scrollWidth 1174`),
  hiding the start of `float` in the docstring line. Knowledge code already had a separate sticky
  header (`37px`) above the `pre`; its copy button did not overlap code.
- **Formulas**: the fixture note/KB content contains real Markdown math (`$x(t-t_0)$`,
  `$$X(j\\omega) = ...$$`) — not escaped fixture strings. Knowledge renders it with KaTeX
  (`6` `.katex` nodes, `0` raw `$$`). Notes have no Tiptap math node; worse, NoteEditor used the
  chat-global `marked` instance whose KaTeX tokenizer renderer returns bare token text, so the
  note displayed raw LaTeX **without** its `$` delimiters (data loss on round trip).

## Changes

- **Shared page-layout store** (`src/lib/utils/page-chrome.ts`): moved `initPageChrome`,
  `togglePageTopbar`, `togglePageNavigation`, `restorePageChrome`, `detachPageChrome` and the
  reading-layer prepare/complete wrapper out of `PageChromeControls.svelte` so the top menus and
  the (still mounted, hidden) dock share one state and persistence key (`owui:page-chrome`).
- **Layout entry in existing top menus**: `NoteMenu.svelte` (used by `NoteEditor`) and
  `FileViewer.svelte` file-actions dropdown now include a **Page layout** submenu with
  Hide/Show page toolbar, Hide/Show navigation and Restore page layout. Rows are `min-h-9`
  (`36px`) and `role="menuitem"` via `DropdownSub`; `DropdownSub` gained an opt-in
  `closeOnSelect` and the menus close after an action. The floating dock is hidden on reading
  pages (`html:has(.note-root, .file-reader) .chrome-dock { display:none }`), so it cannot cover
  text; it remains available on other app pages.
- **Note code block header** (`RichTextInput.svelte`, `mist-reading.css`): `CopyableCodeBlock`
  now renders a `.note-code-header` row (paper header tone, `29.6px`) with the copy button above
  the `pre`; `pre` keeps its own horizontal scroll (`scrollWidth 1174`) and no longer has the
  absolute copy overlay. Knowledge code keeps its existing header/copy row.
- **Note Markdown math source** (`NoteEditor.svelte`): fall back to the note-specific
  `markdownToHtml` (`tiptap-markdown.ts`) instead of chat-global `marked.parse`, preserving
  `$...$` / `$$...$$` source. Notes still do not render math (no Tiptap math node); see
  Limitations.
- **Tests/scripts**: `reading-ui.test.ts` updated for the shared store and new assertions (top
  menu layout entries, note code header). `verify-reading-followup.mjs` and
  `verify-reading-fullscreen.mjs` now exercise the top-menu layout actions instead of the hidden
  floating dock and assert code copy/scroll geometry. New `scripts/verify-reading-wrapup.mjs`
  covers the full matrix below.

## After measurements (system Chrome, synthetic fixture + production build)

Evidence: `artifacts/reading-wrapup/results.json`, 60 screenshots in `artifacts/reading-wrapup/`,
plus regression runs in `artifacts/reading-wrapup/regression-{followup,fullscreen,ui}/`.
Prior-round evidence in `artifacts/reading-followup/` and `artifacts/reading-position/` is
untouched.

| Check | Before (d5223f1) | After |
| --- | --- | --- |
| Floating layout dock on reading pages | visible at 320/390, covering body text (`☷ 布局` over line start) | `display:none`, `0×0` rect on every note/KB reading page; top menu entry instead |
| Layout entry | floating dock only | note **笔记菜单 → 页面布局**, KB **文件操作 → 页面布局**; 3 items (`收起顶部栏`, `收起侧边导航`, `恢复页面布局`), each `36px`, `role=menuitem`, inside viewport at 320 and 1366; action closes menu; hide/restore navigation keeps reading line |
| Note code copy | `复制` `44×24` at `x318 y1617` over first `pre` line | `.note-code-header` `29.6px` above `pre` (`bottom 501.3 = pre top 501.3` at 320); copy `44×20` inside header; `copyOverText=false`, `copyOverPre=false` at 320/375/390/1366 |
| Note code scroll | `pre` `scrollWidth 1174` / `clientWidth 278–348` | first and last columns hit-test inside `pre/code`; at max scroll `lastScroll 896/841/826/476`, last column right within `pre` right (`±1px`); still local overflow at 1366 (`1174/698`) |
| KB code copy | header row above `pre`, no overlap | header `37px` above `pre` (10px gap), copy `34×28` inside header; `copyOverText=false`, `copyOverPre=false`; scroll `1171` / `274–696`, `lastScroll 897/842/827/475`, first/last columns in code |
| Occlusion, 80 runs (note+KB × 320/375/390/1366 × light/dark × normal/fullscreen × mid/late/end) | floating dock over text | `0` failed samples out of 80 runs (min 25 Range + `elementsFromPoint` + `caretRangeFromPoint` samples per run); all top hits in prose, no dock/assistant/code-header/control overlays |
| Fullscreen Escape return | — | 16 contexts, max phrase offset delta `0px` after Escape; same visible sentence at the same viewport offset |
| KB formulas | 6 KaTeX nodes, 0 raw `$$` | unchanged: 6 KaTeX, 0 raw `$$` |
| Note formulas | raw LaTeX with `$` delimiters stripped | raw Markdown math source preserved (`$x(t-t_0)$`, `$$X(j\\omega)...$$` present; 0 `.katex`) — limitation below |

## Verification run

- `npx vitest run src --exclude 'apps/**'` — **PASS** (75 files, 628 tests)
- `npm run frontend:test` — **PASS** (3 packaging tests)
- `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/vite/bin/vite.js build` — **PASS**
- `node scripts/verify-reading-wrapup.mjs` — **PASS** (13 checks, 60 screenshots)
- `READING_FOLLOWUP_OUTPUT=artifacts/reading-wrapup/regression-followup node scripts/verify-reading-followup.mjs`
  — **PASS** (16 checks, 25 screenshots)
- `READING_POSITION_OUTPUT=artifacts/reading-wrapup/regression-fullscreen node scripts/verify-reading-fullscreen.mjs`
  — **PASS** (19 checks, 19 screenshots)
- `READING_UI_OUTPUT=artifacts/reading-wrapup/regression-ui node scripts/verify-reading-ui.mjs`
  — **PASS** (9 checks, 13 screenshots)
- `npx svelte-check --tsconfig ./tsconfig.json --output machine` — no new errors on changed lines;
  repository legacy diagnostics remain elsewhere.

## Limitations

- Headless system Chrome against the synthetic fixture only; no real backend, production notes,
  Android/Tauri or real touch hardware.
- **Note math is not rendered**: the Tiptap note editor has no math node/serializer, so Markdown
  math in notes displays as literal source (now with its `$...$` / `$$...$$` delimiters preserved
  instead of silently stripped). Knowledge Markdown renders the same source with KaTeX. Adding a
  Tiptap math node + Markdown round-trip is a separate feature, not part of this wrap-up.
- On 320px screens the portaled submenu overlaps part of its parent menu (existing `DropdownSub`
  narrow-screen fallback); it stays fully inside the viewport and operable.
