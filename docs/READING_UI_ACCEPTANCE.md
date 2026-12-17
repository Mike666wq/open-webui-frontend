# Reading UI acceptance (2026-12-17)

Branch: `codex/notes-kb-reading-ui`, based on `origin/main` `56ea1f53abbb040630f40638d9e21670760a432c` (contains production frontend `d91a5d9e459b`; the local `main` ref was stale at `bab6b7b`). Worktree: `open-webui-frontend-reading`. No changes were made to the frozen legacy root repo or any production state/account.

## Before / after measurements

Measured in system Chrome (headless) against the fixture API and production Svelte build. All acceptance data is synthetic.

| Check | Before (this worktree baseline) | After |
| --- | --- | --- |
| Note title input width at 390/375/360/320 | 20.9 / 5.9 / 0 / 0 px | 378 / 363 / 348 / 308 px, wrapping title height 104 / 100 / 96 / 94 px |
| Note body typography | 13px / 18.57px line height (~1.43), no page column | 18px / 33.3px line height (1.85); 700px content column at 1366; 20px mobile side padding |
| Note page horizontal overflow (320) | 0 in this fixture (earlier online report: 363px); title still collapsed | 0 at 320/360/375/390/768/1366 |
| Recording detail position with 50 tasks | y 6504.8px at 390; y 6851.9px at 768 (below task history) | Detail shown first at y 60px (390) / 68px (768); **Back to tasks** returns to preserved list scroll (600px) |
| Direct refresh `/notes` and `/notes/recordings` top tab | `加载中……` | `笔记` and `录音转文档`; notes loader also stops once `total` is reached |
| Knowledge Markdown | 13px document style (no shared reading column/outline) | 18px / 33.3px, 700px content column on desktop, 20px mobile padding; 8-heading collapsible outline, active-section follow, remembered scroll (`420px` restored) |
| Knowledge table/code overflow | page risk at narrow widths | Page overflow 0; wide table scrolls inside wrapper (380px inside 278/318/348px), code scrolls inside block (pre 1171px inside 274–696px) |
| Math / image / PPT | — | 6 KaTeX nodes, no raw `$$`; image opens zoom preview; PPTX 2 slides (`1 / 2` → `2 / 2`), translated labels, fullscreen 1366px and Escape exit |
| Slim vs full capability requests | Full always requested tools/functions/skills | `features.slim:true`: 0 requests and no archive tab; full: all 3 requests and archive tab present |
| LAN HTTP voice button | Generic permission denied / TypeError path | Toast: `语音录制需要 HTTPS 连接，请改用上传音频。`; denied permission toast separately distinguishes `权限被拒绝` |
| Appearance reading controls | Body size / line height / paragraph gap / code only | Added page width (560–960px) and font choice; UI test persisted `20px / 820px / serif`, applied to note/KB (`20px`, Songti SC stack) |

## Verification run

All commands run from the isolated worktree; fixture server must be started from the fresh build directory (`FIXTURE_PORT=8765 node scripts/fixtures/mobile-layout-api-server.mjs build`).

- `npm run frontend:test` — **PASS** (3 packaging tests)
- `npx vitest run src --exclude 'apps/**'` — **PASS** (74 files, 613 tests)
- `NODE_OPTIONS=--max-old-space-size=8192 npm run build` — **PASS** (production SvelteKit build; `static/pyodide/pyodide-lock.json` restored afterwards as required)
- `npm run frontend:bundle` — **PASS** (manifest generated, copied to `build/frontend-manifest.json` for fixture)
- `CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node scripts/verify-reading-ui.mjs` — **PASS** (9 check groups, 13 screenshots; `artifacts/reading-ui/results.json`)
- `CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" MOBILE_SMOKE_ORIGIN=http://127.0.0.1:8765 MOBILE_SMOKE_OUTPUT=/tmp/mobile-smoke-final node scripts/mobile-browser-smoke.mjs` — **PASS** (existing 375/393/430 chat + 390/489/1280 provider + knowledge import + PDF/notes/recordings flows, fresh fixture)
- `npx svelte-check --tsconfig ./tsconfig.json --output machine` — **0 diagnostics in files changed by this work**; total legacy diagnostics remain in the repository. The baseline helper reports path-dependent module-declaration diagnostics as "new" because this worktree lives at a different absolute path than the 2026-12-05 baseline; that is an environment artifact, not new source errors.

## Screenshots (local evidence, gitignored)

`artifacts/reading-ui/`:

- `note-reading-light-390.png`, `note-reading-light-1366.png`, `note-reading-dark-390.png`
- `note-edit-reading-toggle-390.png`, `note-voice-https-390.png`
- `recordings-detail-390.png`, `recordings-detail-768.png`
- `knowledge-markdown-desktop-1366.png`, `knowledge-markdown-mobile-390.png`, `knowledge-markdown-mobile-320.png`, `knowledge-list-after-back-390.png`, `knowledge-pptx-fullscreen-exit.png`, `knowledge-appearance-20px-serif.png`

Screenshots were inspected directly; measurements are in `artifacts/reading-ui/results.json`.

## Remaining limitations / unverified

- All acceptance evidence is local synthetic-fixture Chrome verification; no production or real user data was read or written.
- Note content persistence is implemented via `POST /api/v1/notes/{id}/update` with a `data.pages` snapshot and verified against the fixture contract only. It has not been exercised against the running real backend/minimal image in this round; the page snapshot contract should be confirmed there before treating real note saving as device/production-verified.
- Android/Tauri shell, real touch devices, real screen readers and real PDF/PPT files beyond the minimal synthetic fixtures were not device-tested. Real PPT/PDF rendering remains covered by the existing upstream viewer code and existing mobile smoke.
- LAN HTTP microphone behavior was verified by overriding `isSecureContext`/`navigator.mediaDevices` in Chrome; a real non-localhost HTTP device was not used.
- The minimal-mode check verifies absence of tools/functions/skills requests when `features.slim === true`; a real slim backend deployment was not re-deployed in this round.
