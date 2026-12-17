# Reading and page layout

Notes, the notes list and knowledge-base Markdown share one quiet reading surface. Body text defaults to **18px / 1.85 line height**, with a 700px content column on desktop and 20px side padding on phones. The reading column stays centred inside the available pane. Light mode uses a soft warm-paper tint; dark mode uses a low-glare charcoal tint. Text keeps the theme's contrast-checked ink colour over the wallpaper; no opaque page background is forced.

The existing appearance editor (`Appearance & reading`) controls body size (14–24px), line height (1.45–2.2), paragraph gap, reading page width (560–960px), reading font (default system / serif / sans / mono), code size and code wrapping. Settings persist through the existing appearance storage key; existing stored preferences and version-6 theme files are preserved, with new fields defaulting when absent.

## Notes

- A note opens in reading mode when it is read-only, or when an existing writable note is opened normally. **Edit** switches the same ProseMirror instance to editing without remounting it, so undo history and unsaved content survive the switch. New notes (`?edit=1`) open directly in edit mode.
- Long Chinese titles sit in their own full-width wrapping title row; the action bar is separated into compact primary actions and a wrapping meta row. The bottom-floating Save to knowledge / AI assistant buttons were moved into the meta row so they cannot cover text.
- Editing keeps undo/redo, save status, explicit Save, recording and AI assistant entries. Page changes are persisted through `POST /api/v1/notes/{id}/update` with a `data.pages` snapshot; dirty detection compares Markdown content so opening a note never schedules a spurious save. Leaving edit mode flushes pending saves; a failed save keeps edit mode and surfaces the error. Page content snapshots and reading position (`owui:reading-position:note:<user>:<note>:<page>`) are stored per user and page.
- The notes list remembers query, view, permission filter, display mode, sort key/direction and scroll offset per user in the tab session.

## Knowledge base Markdown

- Knowledge Markdown uses the same `.reading-prose` scale and 700px column. The file directory remains on the left; the reading pane has a collapsible outline on the right (desktop) or an in-flow **目录** button with a popover (narrow screens). Outline items jump to headings and the active item follows the scrolled section. Scroll position is remembered per user and file (`owui:reading-position:knowledge:<user>:<file>`).
- Wide tables scroll horizontally inside their block wrapper; code blocks scroll inside their own box with the configured wrap option; syntax highlighting, code copy, KaTeX math, safe DOMPurify rendering and click-to-zoom images are unchanged.
- On phones, the knowledge list becomes a single-page reader when a file is selected: the knowledge header and list are replaced by the file viewer, with a **Back to files** action returning to the list with its search/filter intact. PDF/PPTX paging, zoom, fullscreen, indexed text and editing remain available. Long Chinese filenames wrap to two lines in the toolbar while the full name remains in the title tooltip and page title.
- Slide controls use translated labels (`上一张幻灯片` / `下一张幻灯片`) and the knowledge search placeholder uses the existing `Search Collection` key.

## Minimal backend and microphone guards

- When `/api/config` explicitly reports `features.slim: true`, the UI skips the absent tools/functions/skills collection requests, hides archive collection entries and the archived-chats settings tab. Full deployments still request all three collections and keep the archive entry.
- On plain HTTP LAN origins without `navigator.mediaDevices`, voice buttons explain that HTTPS is required and suggest uploading audio. Real `NotAllowedError` and missing-device errors keep distinct messages instead of being reported as generic permission denial.

Tests use synthetic fixture notes, a synthetic Markdown/PDF/PPTX knowledge base, a bulk 50-task recording fixture and synthetic credentials; they never modify production documents or invoke paid models. Acceptance evidence is in [READING_UI_ACCEPTANCE.md](READING_UI_ACCEPTANCE.md).

## Fullscreen, focus mode and reflow

- Entering or leaving reading fullscreen moves the reader root to `<body>` through the existing focus layer, without remounting the note editor or Markdown viewer. The visible text position is captured before the move and restored afterwards as a **visible-text anchor**: the sentence/character at the top of the reading viewport plus its window-relative `y` offset. This survives reparenting, scroll-container height changes, mobile page-tab chrome, sidebar/topbar layout controls, orientation changes and font-size changes; it does not rely on `scrollTop` alone.
- A pending restore keeps re-aligning during its short settle window (including `document.fonts.ready` and delayed image layout) and is cancelled by any explicit user intent (wheel, touch, pointer, scroll keys, typing) so active reading is never pulled back. Reading keys are scoped to the active document/page, so switching knowledge files or note pages cancels stale restores and keeps independent anchors per file/page.
- Fullscreen overlays sit above app modal/page-tab layers, mark siblings inert, restore prior inert/overflow state on exit, and consume Escape in the capture phase so closing fullscreen does not also dismiss the underlying mobile page panel. The same rules apply to the knowledge file toolbar, including PPTX/PDF viewers, whose current slide/page is preserved across fullscreen and Escape.
- Note **Edit / Finish editing** switches the same ProseMirror instance in place; the reading anchor is captured/restored around the switch, and unsaved drafts survive switching modes or entering fullscreen while editing.
- Reading polish keeps the shared 18px/1.85 typography, 700px desktop column, 20px mobile gutters and adjustable appearance settings. Selection, links, tables (block-local scroll, rounded wrapper, row hover), code blocks, outlines/popovers, notebook title transparency and toolbars use the contrast-checked Mist tokens in light, warm-paper (`warm-sand`) and dark themes; mobile touch targets remain at least ~36px.

## Follow-up reading polish

- The note assistant composer and its bottom fade stay mounted but hidden in reading mode; the **AI assistant** meta action (and a compact assistant button in the compact mobile header) explicitly opens it. Collapsing the assistant hides the composer again and restores the same reading sentence; editing and the embedded chat state are unchanged.
- On phones the reading header compacts after scrolling past its collapsible metadata/title rows, keeping Back, Edit, Contents, Full screen, assistant and menu in a single 40px row. Scroll compensation keeps the visible line at the same window position; returning to the top expands the full header again, and Back saves the reading position before leaving.
- Notes and knowledge Markdown use one solid warm-paper surface (`#f8f1e6` light / `#18191d` dark, no translucent gradient), including full-screen layers and the knowledge toolbar tint. Tables render at ~0.92× body size (16.56px at 18px body) with 1.65 line-height, solid paper headers and a local horizontal scroll wrapper for both Tiptap notes (`renderWrapper`) and knowledge Markdown. Code blocks have an opaque paper-tone background (`#f3ede3` light / `#111317` dark) with a solid header strip.
- The page-layout control is portaled to `body` with a 40px touch target above mobile page-tab drawers, hidden while a reader is full screen, and remains reachable with the menu fully inside the viewport.
- Anchors skip KaTeX/MathML and controls, keep longer context, and store a character offset inside the content root so repeated text resolves to the original occurrence.
