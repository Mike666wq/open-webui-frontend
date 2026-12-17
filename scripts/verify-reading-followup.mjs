#!/usr/bin/env node
/**
 * Follow-up real-Chrome acceptance for note reading unobstructed text,
 * compact mobile headers, legible tables, solid warm paper, reachable layout
 * control and exact-position anchor retention.
 *
 * Uses the synthetic fixture server only (default http://127.0.0.1:8765).
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const origin =
	process.env.READING_UI_ORIGIN || process.env.MOBILE_SMOKE_ORIGIN || 'http://127.0.0.1:8765';
const outputDirectory = path.resolve(
	process.env.READING_FOLLOWUP_OUTPUT || 'artifacts/reading-followup'
);
const chrome =
	process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let chromium;
for (const id of [
	process.env.PLAYWRIGHT_MODULE,
	'playwright',
].filter(Boolean)) {
	try {
		({ chromium } = createRequire(import.meta.url)(id));
		break;
	} catch {}
}
if (!chromium) throw new Error('Playwright is unavailable; set PLAYWRIGHT_MODULE');

const appearancePayload = (preset, theme) => ({
	version: 7,
	enabled: true,
	directoryEnabled: true,
	preset,
	theme,
	modes: {
		light: {
			background: { kind: 'gradient', gradient: preset, mask: 22, blur: 8 },
			colors: {
				accent: preset === 'warm-sand' ? '#b65f38' : '#2563eb',
				canvas: preset === 'warm-sand' ? '#eee5d9' : '#dce8f3',
				surface: preset === 'warm-sand' ? '#fbf7f1' : '#f6f9fd',
				borderStrength: 24
			}
		},
		dark: {
			background: { kind: 'gradient', gradient: preset, mask: 22, blur: 8 },
			colors: {
				accent: preset === 'warm-sand' ? '#df9a73' : '#7aa2ff',
				canvas: preset === 'warm-sand' ? '#211a16' : '#111a27',
				surface: preset === 'warm-sand' ? '#2c231e' : '#172231',
				borderStrength: 18
			}
		}
	},
	glass: { opacity: 50, blur: 18, radius: 20, overlayScrim: 40 },
	components: {},
	layout: {
		userMessage: { alignment: 'right', maxWidth: 72, shape: 'soft', showAvatar: false },
		assistantMessage: {
			surface: 'glass',
			readingWidth: 880,
			showAvatar: true,
			showModelTitle: true,
			details: 'collapsed'
		},
		composer: { style: 'glass', width: 820, density: 'comfortable' },
		navigation: { density: 'comfortable', current: 'both' }
	},
	reading: {
		fontSize: 18,
		lineHeight: 1.85,
		paragraphSpacing: 1,
		pageWidth: 700,
		fontFamily: 'default',
		codeTone: 'auto',
		codeFontSize: 14,
		codeWrap: false
	},
	motion: 'gentle'
});

const browser = await chromium.launch({
	executablePath: chrome,
	headless: true,
	args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const results = { origin, screenshots: [], measurements: {}, checks: [] };
await mkdir(outputDirectory, { recursive: true });
const shot = async (page, name) => {
	const file = path.join(outputDirectory, `${name}.png`);
	await page.screenshot({ path: file });
	results.screenshots.push(file);
};

const newContext = async ({ width, height, mobile, theme }) => {
	const context = await browser.newContext({
		viewport: { width, height },
		isMobile: mobile,
		hasTouch: mobile
	});
	await context.addInitScript(
		({ origin, appearance }) => {
			if (location.origin !== origin) return;
			localStorage.setItem('token', 'fixture-token');
			if (appearance) {
				localStorage.setItem(`owui-appearance:v3:${location.origin}`, JSON.stringify(appearance));
			}
		},
		{ origin, appearance: theme ? appearancePayload('mist-blue', theme) : null }
	);
	return context;
};

const openNote = async (page, id = 'reading-long-note') => {
	await page.goto(`${origin}/notes/${id}`, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('#note-content-container .ProseMirror h1', { timeout: 15000 });
	await page.waitForTimeout(1100);
};
const openKb = async (page, filter = '傅里叶') => {
	await page.goto(`${origin}/workspace/knowledge/reading-md-kb`, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
	await page.waitForTimeout(550);
	await page.locator('button[data-knowledge-entry]').filter({ hasText: filter }).first().click();
	await page.waitForSelector('.document-reader__main article', { timeout: 15000 });
	await page.waitForTimeout(900);
};

const scrollToText = async (page, containerSelector, rootSelector, phrase, margin = 44) => {
	const outcome = await page.evaluate(
		({ containerSelector, rootSelector, phrase, margin }) => {
			const container = document.querySelector(containerSelector);
			const root = container?.querySelector(rootSelector) || container;
			if (!container || !root) return { found: false };
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walker.nextNode())) {
				const index = node.data.indexOf(phrase);
				if (index < 0) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + phrase.length);
				const rect = range.getBoundingClientRect();
				const cRect = container.getBoundingClientRect();
				const max = Math.max(0, container.scrollHeight - container.clientHeight);
				container.scrollTop = Math.max(
					0,
					Math.min(max, container.scrollTop + rect.top - cRect.top - margin)
				);
				return { found: true };
			}
			return { found: false };
		},
		{ containerSelector, rootSelector, phrase, margin }
	);
	assert.equal(outcome.found, true, `missing phrase: ${phrase}`);
	await page.waitForTimeout(420);
};

/** Independent visible prose snapshot that ignores KaTeX, sticky and controls. */
const snapshot = async (page, containerSelector, rootSelector) =>
	page.evaluate(
		({ containerSelector, rootSelector }) => {
			const container = document.querySelector(containerSelector);
			const root = container?.querySelector(rootSelector) || container;
			if (!container || !root) return { error: 'missing' };
			const rect = container.getBoundingClientRect();
			const viewTop = Math.max(rect.top, 0) + 1;
			const viewBottom = Math.min(rect.bottom, innerHeight) - 1;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			let found = null;
			while ((node = walker.nextNode())) {
				if (!node.data.trim()) continue;
				const parent = node.parentElement;
				if (!parent) continue;
				if (
					parent.closest(
						'button, [role="button"], [aria-hidden="true"], .katex, .katex-display, mjx-container, math, annotation, svg'
					)
				) {
					continue;
				}
				let sticky = false;
				for (let el = parent; el; el = el.parentElement) {
					const position = getComputedStyle(el).position;
					if (position === 'sticky' || position === 'fixed') {
						sticky = true;
						break;
					}
					if (el === root) break;
				}
				if (sticky) continue;
				const full = document.createRange();
				full.selectNodeContents(node);
				const lines = [...full.getClientRects()].filter(
					(line) => line.height > 0 && line.width > 0
				);
				const line = lines.find((line) => line.top >= viewTop && line.bottom <= viewBottom);
				if (!line) continue;
				for (let index = 0; index < node.data.length; index++) {
					if (/\s/.test(node.data[index])) continue;
					const range = document.createRange();
					range.setStart(node, index);
					range.setEnd(node, index + 1);
					const box = range.getBoundingClientRect();
					if (
						box.width > 0 &&
						box.height > 0 &&
						box.top >= viewTop &&
						box.bottom <= viewBottom &&
						box.top >= line.top - 1 &&
						box.bottom <= line.bottom + 1
					) {
						found = { node, index, quote: node.data.slice(index, index + 28), box };
						break;
					}
				}
				if (found) break;
			}
			if (!found) return { error: 'no visible prose' };
			window.__followSnap = { node: found.node, index: found.index, quote: found.quote };
			return {
				quote: found.quote,
				offset: +found.box.top.toFixed(2),
				visible: found.box.top >= 0 && found.box.bottom <= innerHeight,
				scrollTop: +container.scrollTop.toFixed(1)
			};
		},
		{ containerSelector, rootSelector }
	);

const verifySnapshot = async (page, containerSelector, rootSelector, before) =>
	page.evaluate(
		({ containerSelector, rootSelector, beforeQuote, beforeOffset }) => {
			const container = document.querySelector(containerSelector);
			const root = container?.querySelector(rootSelector) || container;
			const snap = window.__followSnap;
			let box = null;
			let quote = '';
			if (snap?.node?.isConnected && container.contains(snap.node)) {
				const range = document.createRange();
				range.setStart(snap.node, snap.index);
				range.setEnd(snap.node, Math.min(snap.node.length, snap.index + 1));
				box = range.getBoundingClientRect();
				quote = snap.node.data.slice(snap.index, snap.index + 28);
			}
			if (!box) {
				const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
				let node;
				while ((node = walker.nextNode())) {
					const index = node.data.indexOf(beforeQuote);
					if (index < 0) continue;
					const range = document.createRange();
					range.setStart(node, index);
					range.setEnd(node, index + 1);
					box = range.getBoundingClientRect();
					quote = node.data.slice(index, index + 28);
					break;
				}
			}
			if (!box) return { error: 'snapshot quote missing' };
			return {
				quote,
				same: quote === beforeQuote,
				offset: +box.top.toFixed(2),
				delta: +(box.top - beforeOffset).toFixed(2),
				visible: box.top >= 0 && box.bottom <= innerHeight,
				scrollTop: +container.scrollTop.toFixed(1)
			};
		},
		{ containerSelector, rootSelector, beforeQuote: before.quote, beforeOffset: before.offset }
	);

const measureLastLine = async (page, containerSelector, rootSelector) =>
	page.evaluate(
		({ containerSelector, rootSelector }) => {
			const container = document.querySelector(containerSelector);
			const root = container?.querySelector(rootSelector) || container;
			const cRect = container.getBoundingClientRect();
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let nodes = [];
			let node;
			while ((node = walker.nextNode())) if (node.data.trim()) nodes.push(node);
			const last = nodes[nodes.length - 1];
			const range = document.createRange();
			range.selectNodeContents(last);
			const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
			const rect = rects[rects.length - 1];
			const points = [];
			for (const fx of [0.04, 0.25, 0.5, 0.75, 0.96]) {
				const x = rect.left + rect.width * fx;
				const y = rect.top + rect.height / 2;
				const stack = document.elementsFromPoint(x, y).slice(0, 8);
				points.push({
					x: +x.toFixed(1),
					y: +y.toFixed(1),
					inProse: !!stack[0]?.closest('.ProseMirror, .document-markdown'),
					topTag: stack[0]?.tagName,
					topClass: (stack[0]?.className?.baseVal ?? stack[0]?.className ?? '').toString().slice(0, 70),
					blockedByComposer: stack.some((el) => !!el.closest('.note-assistant-dock')),
					blockedByDock: stack.some((el) => !!el.closest('[data-testid="page-chrome-controls"]')),
					blockedByFixed: stack.some((el) => {
						const style = getComputedStyle(el);
						return style.position === 'fixed' && !el.closest('[data-testid="page-chrome-controls"]');
					})
				});
			}
			const midX = rect.left + rect.width / 2;
			const midY = rect.top + rect.height / 2;
			const caret = document.caretRangeFromPoint(midX, midY);
			const caretText =
				caret?.startContainer?.nodeType === 3
					? {
							text: caret.startContainer.data.slice(caret.startOffset, caret.startOffset + 12),
							inProse: !!caret.startContainer.parentElement?.closest('.ProseMirror, .document-markdown')
						}
					: { text: '', inProse: false };
			const selection = window.getSelection();
			selection.removeAllRanges();
			selection.addRange(range);
			const selected = selection.toString();
			selection.removeAllRanges();
			const dock = document.querySelector('.note-assistant-dock');
			const dockStyle = dock ? getComputedStyle(dock) : null;
			const fadeVisible = [...document.querySelectorAll('.note-assistant-dock .bg-linear-to-t')].some(
				(el) => {
					const r = el.getBoundingClientRect();
					return r.width > 0 && r.height > 0 && getComputedStyle(el).display !== 'none';
				}
			);
			const composerVisibleText =
				(document.querySelector('#note-editor')?.innerText || '').includes('发送消息') ||
				!![...document.querySelectorAll('.note-assistant-dock')].some(
					(el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0
				);
			const chromeDock = document.querySelector('[data-testid="page-chrome-controls"]');
			return {
				container: {
					top: +cRect.top.toFixed(1),
					height: +cRect.height.toFixed(1),
					scrollTop: +container.scrollTop.toFixed(1),
					max: +(container.scrollHeight - container.clientHeight).toFixed(1)
				},
				lastLine: {
					text: last.data.slice(-40),
					top: +rect.top.toFixed(1),
					bottom: +rect.bottom.toFixed(1),
					left: +rect.left.toFixed(1),
					right: +rect.right.toFixed(1),
					visible: rect.top >= 0 && rect.bottom <= innerHeight && rect.bottom <= cRect.bottom + 1,
					points
				},
				selected: selected.includes(last.data.trim().slice(-8)),
				caretText,
				assistantDockDisplay: dockStyle?.display ?? 'missing',
				fadeVisible,
				composerVisibleText,
				chromeDockDisplay: chromeDock ? getComputedStyle(chromeDock).display : 'missing'
			};
		},
		{ containerSelector, rootSelector }
	);

const mouseSelectLastLine = async (page, containerSelector, rootSelector) => {
	const box = await page.evaluate(
		({ containerSelector, rootSelector }) => {
			const container = document.querySelector(containerSelector);
			const root = container.querySelector(rootSelector) || container;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let nodes = [];
			let node;
			while ((node = walker.nextNode())) if (node.data.trim()) nodes.push(node);
			const last = nodes[nodes.length - 1];
			const range = document.createRange();
			range.selectNodeContents(last);
			const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
			const rect = rects[rects.length - 1];
			return {
				left: rect.left,
				right: rect.right,
				midY: rect.top + rect.height / 2,
				expected: last.data.trim().slice(-6)
			};
		},
		{ containerSelector, rootSelector }
	);
	await page.evaluate(() => window.getSelection()?.removeAllRanges());
	await page.mouse.move(box.left + 1, box.midY);
	await page.mouse.down();
	await page.mouse.move(box.right - 1, box.midY, { steps: 8 });
	await page.mouse.up();
	await page.waitForTimeout(80);
	const selected = await page.evaluate(() => window.getSelection()?.toString() ?? '');
	return { selected, expectedTail: box.expected };
};

const measurePhrase = async (page, containerSelector, rootSelector, phrase) =>
	page.evaluate(
		({ containerSelector, rootSelector, phrase }) => {
			const container = document.querySelector(containerSelector);
			const root = container?.querySelector(rootSelector) || container;
			if (!container || !root) return { found: false };
			const fullText = root.textContent ?? '';
			let count = 0;
			let from = 0;
			while ((from = fullText.indexOf(phrase, from)) !== -1) {
				count++;
				from += phrase.length;
			}
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walker.nextNode())) {
				const index = node.data.indexOf(phrase);
				if (index < 0) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + phrase.length);
				const box = range.getBoundingClientRect();
				const cRect = container.getBoundingClientRect();
				const before = node.data.slice(Math.max(0, index - 18), index);
				const after = node.data.slice(index + phrase.length, index + phrase.length + 18);
				return {
					found: true,
					count,
					top: +box.top.toFixed(2),
					bottom: +box.bottom.toFixed(2),
					left: +box.left.toFixed(2),
					right: +box.right.toFixed(2),
					visible: box.top >= cRect.top - 1 && box.bottom <= cRect.bottom + 1 && box.top >= 0 && box.bottom <= innerHeight,
					before,
					after,
					scrollTop: +container.scrollTop.toFixed(1),
					inMath: !!node.parentElement?.closest('.katex, mjx-container, math'),
					rootTextLength: fullText.length
				};
			}
			return { found: false };
		},
		{ containerSelector, rootSelector, phrase }
	);


// 1. Note last line unobstructed, selectable; fullscreen and assistant toggles.
for (const width of [375, 390, 1366]) {
	const mobile = width !== 1366;
	const context = await newContext({ width, height: width === 1366 ? 900 : 844, mobile });
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await openNote(page);
	const initial = await page.evaluate(() => ({
		assistantDockDisplay: getComputedStyle(document.querySelector('.note-assistant-dock')).display,
		fadeCount: document.querySelectorAll('.note-assistant-dock .bg-linear-to-t').length,
		hasComposerText: (document.querySelector('#note-editor')?.innerText || '').includes('发送消息')
	}));
	assert.equal(initial.assistantDockDisplay, 'none', `${width}: assistant dock visible by default`);
	assert.equal(initial.fadeCount, 0, `${width}: assistant gradient mounted while closed`);
	assert.equal(initial.hasComposerText, false, `${width}: composer text visible while closed`);
	await page.evaluate(() => {
		const c = document.querySelector('#note-content-container');
		c.scrollTop = c.scrollHeight;
	});
	await page.waitForTimeout(550);
	const last = await measureLastLine(page, '#note-content-container', '.ProseMirror');
	results.measurements[`noteBottom-${width}`] = { initial, ...last };
	assert.equal(last.lastLine.visible, true, `${width}: last line not visible at bottom`);
	assert.ok(last.lastLine.bottom <= (width === 1366 ? 900 : 844), `${width}: last line below viewport`);
	for (const point of last.lastLine.points) {
		assert.equal(point.inProse, true, `${width}: last line point covered: ${JSON.stringify(point)}`);
		assert.equal(point.blockedByComposer, false);
		assert.equal(point.blockedByDock, false);
		assert.equal(point.blockedByFixed, false);
	}
	assert.equal(last.selected, true, `${width}: programmatic selection of last line failed`);
	assert.equal(last.caretText.inProse, true, `${width}: caretRangeFromPoint missed prose`);
	assert.equal(last.assistantDockDisplay, 'none');
	assert.equal(last.fadeVisible, false);
	assert.equal(last.composerVisibleText, false);
	const drag = await mouseSelectLastLine(page, '#note-content-container', '.ProseMirror');
	results.measurements[`noteBottomDrag-${width}`] = drag;
	assert.ok(drag.selected.length >= 2, `${width}: mouse drag selected nothing`);
	assert.ok(
		drag.selected.trim().length > 0 && last.lastLine.text.includes(drag.selected.trim()),
		`${width}: drag selection ${JSON.stringify(drag)}`
	);
	await shot(page, `note-bottom-unobstructed-${width}`);
	if (width === 390) {
		const beforeFs = await snapshot(page, '#note-content-container', '.ProseMirror');
		await page.locator('#note-editor .note-header__action').filter({ hasText: '全屏阅读' }).click();
		await page.waitForTimeout(450);
		const fullLast = await measureLastLine(page, '#note-content-container', '.ProseMirror');
		results.measurements['noteBottomFullscreen-390'] = fullLast;
		assert.equal(fullLast.assistantDockDisplay, 'none');
		assert.equal(fullLast.chromeDockDisplay, 'none', 'layout dock must hide in fullscreen');
		assert.equal(fullLast.lastLine.visible, true);
		for (const point of fullLast.lastLine.points) assert.equal(point.inProse, true);
		assert.equal(fullLast.selected, true);
		await shot(page, 'note-fullscreen-bottom-unobstructed-390');
		await page.locator('#note-editor .note-header__action').filter({ hasText: '退出全屏' }).click();
		await page.waitForTimeout(450);
		const afterFs = await verifySnapshot(page, '#note-content-container', '.ProseMirror', beforeFs);
		assert.equal(afterFs.visible, true);
		assert.ok(Math.abs(afterFs.delta) <= 3, `390: fullscreen exit last line moved ${afterFs.delta}`);
		assert.equal(afterFs.chromeDockDisplay, undefined);
		const afterLast = await measureLastLine(page, '#note-content-container', '.ProseMirror');
		assert.equal(afterLast.lastLine.visible, true);
		for (const point of afterLast.lastLine.points) assert.equal(point.inProse, true);
	}

	if (width === 390) {
		// Assistant can still be invoked from the compact bar, then collapses cleanly.
		const beforeAssistant = await snapshot(page, '#note-content-container', '.ProseMirror');
		const beforeAssistantLine = await measureLastLine(page, '#note-content-container', '.ProseMirror');
		await page.locator('.note-header__assistant-compact').click();
		await page.waitForTimeout(500);
		const openState = await page.evaluate(() => {
			const dock = document.querySelector('.note-assistant-dock');
			const input = dock.querySelector('textarea, [contenteditable="true"], input');
			return {
				display: getComputedStyle(dock).display,
				height: +dock.getBoundingClientRect().height.toFixed(1),
				hasComposer: (dock.innerText || '').includes('发送消息') || !!input,
				hasFade: [...dock.querySelectorAll('.bg-linear-to-t')].some(
					(el) => el.getBoundingClientRect().height > 0
				),
				collapseButtons: [...dock.querySelectorAll('button[aria-label]')].filter(
					(b) => b.getBoundingClientRect().width > 0
				).length
			};
		});
		results.measurements['noteAssistantOpen-390'] = openState;
		assert.notEqual(openState.display, 'none', 'assistant did not open');
		assert.ok(openState.height > 300, 'assistant panel too small');
		assert.equal(openState.hasComposer, true, 'assistant composer missing');
		assert.equal(openState.hasFade, true, 'assistant fade missing while open');
		await shot(page, 'note-assistant-open-390');
		await page.locator('.note-assistant-dock button[aria-label="折叠"]').first().click();
		await page.waitForTimeout(550);
		const closedState = await measureLastLine(page, '#note-content-container', '.ProseMirror');
		assert.equal(closedState.assistantDockDisplay, 'none', 'assistant did not collapse');
		assert.equal(closedState.fadeVisible, false, 'fade remained after collapse');
		assert.equal(closedState.composerVisibleText, false);
		for (const point of closedState.lastLine.points) assert.equal(point.inProse, true);
		const afterAssistant = await verifySnapshot(page, '#note-content-container', '.ProseMirror', beforeAssistant);
		assert.equal(afterAssistant.visible, true);
		assert.ok(
			Math.abs(afterAssistant.delta) <= 3,
			`assistant toggle moved reading line ${afterAssistant.delta}px`
		);
		assert.ok(
			Math.abs(closedState.lastLine.top - beforeAssistantLine.lastLine.top) <= 3,
			'assistant toggle moved last line'
		);
		await shot(page, 'note-assistant-collapsed-390');

		// Meta-row assistant entry also works at the top of the note.
		await page.evaluate(() => {
			const c = document.querySelector('#note-content-container');
			c.scrollTop = 0;
			c.dispatchEvent(new Event('scroll'));
		});
		await page.waitForTimeout(450);
		await page
			.locator('.note-meta-row button[aria-label="AI 助手：总结或改写本笔记"]')
			.click();
		await page.waitForTimeout(450);
		assert.notEqual(
			await page.evaluate(() => getComputedStyle(document.querySelector('.note-assistant-dock')).display),
			'none',
			'meta assistant button did not open dock'
		);
		await page.locator('.note-assistant-dock button[aria-label="折叠"]').first().click();
		await page.waitForTimeout(450);
		assert.equal(
			await page.evaluate(() => getComputedStyle(document.querySelector('.note-assistant-dock')).display),
			'none'
		);
		// Editing still works with the assistant hidden.
		await page.locator('#note-editor button').filter({ hasText: '编辑' }).click();
		await page.waitForTimeout(450);
		const editState = await page.evaluate(() => ({
			editable: document.querySelector('#note-content-container .ProseMirror')?.getAttribute('contenteditable'),
			assistant: getComputedStyle(document.querySelector('.note-assistant-dock')).display,
			finishVisible: [...document.querySelectorAll('#note-editor button')].some(
				(b) => b.textContent.trim() === '完成编辑' && b.getBoundingClientRect().width > 0
			)
		}));
		results.measurements['noteEditState-390'] = editState;
		assert.equal(editState.editable, 'true');
		assert.equal(editState.assistant, 'none');
		assert.equal(editState.finishVisible, true);
		await page.locator('#note-editor button').filter({ hasText: '完成编辑' }).click();
		await page.waitForTimeout(450);
	}
	assert.deepEqual(errors, [], `note-bottom-${width}: page errors`);
	await context.close();
	results.checks.push(`note last line unobstructed/selectable at ${width}`);
}

// 2. Compact mobile reading header: reduced footprint, position compensation, back button.
for (const width of [320, 375, 390]) {
	const context = await newContext({ width, height: 844, mobile: true });
	const page = await context.newPage();
	await openNote(page);
	const fullHeader = await page.evaluate(() => {
		const header = document.querySelector('.note-header');
		const rect = header.getBoundingClientRect();
		const buttons = [...document.querySelectorAll('.note-header button, .note-meta-row button')]
			.filter((b) => b.getBoundingClientRect().width > 0)
			.map((b) => ({
				label: b.getAttribute('aria-label') || b.textContent.trim().slice(0, 16),
				h: +b.getBoundingClientRect().height.toFixed(1),
				w: +b.getBoundingClientRect().width.toFixed(1)
			}));
		return {
			height: +rect.height.toFixed(1),
			titleHeight: +document.querySelector('.note-title-row').getBoundingClientRect().height.toFixed(1),
			metaHeight: +document.querySelector('.note-meta-row').getBoundingClientRect().height.toFixed(1),
			buttons
		};
	});
	const target = '利用频域卷积定理可以分析调制';
	const layout = await page.evaluate(
		({ phrase }) => {
			const container = document.querySelector('#note-content-container');
			const root = container.querySelector('.ProseMirror');
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walker.nextNode())) {
				const index = node.data.indexOf(phrase);
				if (index < 0) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + phrase.length);
				const rect = range.getBoundingClientRect();
				const cRect = container.getBoundingClientRect();
				const contentY = rect.top - cRect.top + container.scrollTop;
				return { contentY, containerTop: cRect.top, containerHeight: cRect.height };
			}
			return null;
		},
		{ phrase: target }
	);
	assert.ok(layout, 'compact header target phrase missing');
	const desiredWindowY = 480;
	const desiredScrollTop = layout.contentY + layout.containerTop - desiredWindowY;
	await page.evaluate((value) => {
		const c = document.querySelector('#note-content-container');
		c.scrollTop = value;
		c.dispatchEvent(new Event('scroll'));
	}, desiredScrollTop);
	await page.waitForTimeout(700);
	const compact = await page.evaluate(
		({ phrase }) => {
			const header = document.querySelector('.note-header');
			const container = document.querySelector('#note-content-container');
			const root = container.querySelector('.ProseMirror');
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			let phraseTop = null;
			while ((node = walker.nextNode())) {
				const index = node.data.indexOf(phrase);
				if (index < 0) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				phraseTop = range.getBoundingClientRect().top;
				break;
			}
			const bar = header.querySelector('.note-header__bar');
			const back = header.querySelector('button[aria-label="返回"]');
			const backRect = back.getBoundingClientRect();
			const hit = document.elementFromPoint(backRect.left + backRect.width / 2, backRect.top + backRect.height / 2);
			const buttons = [...document.querySelectorAll('.note-header button')]
				.filter((b) => b.getBoundingClientRect().width > 0)
				.map((b) => ({
					label: b.getAttribute('aria-label') || b.textContent.trim().slice(0, 16),
					h: +b.getBoundingClientRect().height.toFixed(1),
					w: +b.getBoundingClientRect().width.toFixed(1)
				}));
			return {
				headerHeight: +header.getBoundingClientRect().height.toFixed(1),
				compactClass: header.classList.contains('note-header--compact'),
				titleDisplay: getComputedStyle(header.querySelector('.note-title-row')).display,
				metaDisplay: getComputedStyle(header.querySelector('.note-meta-row')).display,
				scrollTop: +container.scrollTop.toFixed(1),
				phraseTop: +phraseTop.toFixed(2),
				backVisible: backRect.width > 0 && backRect.height > 0,
				backHittable: !!hit && (hit === back || back.contains(hit)),
				barOverflow: bar.scrollWidth - bar.clientWidth,
				buttons
			};
		},
		{ phrase: target }
	);
	results.measurements[`compactHeader-${width}`] = { fullHeader, layout, desiredWindowY, compact };
	assert.equal(compact.compactClass, true, `${width}: header did not compact`);
	assert.equal(compact.titleDisplay, 'none');
	assert.equal(compact.metaDisplay, 'none');
	assert.ok(compact.headerHeight <= 60, `${width}: compact header still ${compact.headerHeight}px`);
	assert.ok(compact.backVisible && compact.backHittable, `${width}: back button not reachable`);
	assert.ok(compact.barOverflow <= 1, `${width}: compact header bar overflows ${compact.barOverflow}px`);
	assert.ok(
		Math.abs(compact.phraseTop - desiredWindowY) <= 3,
		`${width}: compact header shifted reading line by ${compact.phraseTop - desiredWindowY}px`
	);
	for (const button of compact.buttons) {
		assert.ok(button.h >= 35.5, `${width}: compact button ${button.label} only ${button.h}px`);
	}
	for (const button of fullHeader.buttons) {
		assert.ok(button.h >= 35.5, `${width}: header button ${button.label} only ${button.h}px`);
	}
	await shot(page, `note-compact-header-${width}`);

	// Return to top expands the header again.
	await page.evaluate(() => {
		const c = document.querySelector('#note-content-container');
		c.scrollTop = 0;
		c.dispatchEvent(new Event('scroll'));
	});
	await page.waitForTimeout(500);
	const expanded = await page.evaluate(() => ({
		compact: document.querySelector('.note-header').classList.contains('note-header--compact'),
		height: +document.querySelector('.note-header').getBoundingClientRect().height.toFixed(1),
		metaDisplay: getComputedStyle(document.querySelector('.note-meta-row')).display
	}));
	assert.equal(expanded.compact, false);
	assert.equal(expanded.metaDisplay, 'flex');
	assert.ok(expanded.height > compact.headerHeight + 100);
	results.measurements[`compactHeaderExpand-${width}`] = expanded;

	// Back button returns to list; reopening restores the reading sentence.
	await page.evaluate((value) => {
		const c = document.querySelector('#note-content-container');
		c.scrollTop = value;
		c.dispatchEvent(new Event('scroll'));
	}, desiredScrollTop);
	await page.waitForTimeout(700);
	const beforeBack = await measurePhrase(page, '#note-content-container', '.ProseMirror', target);
	await page.locator('#note-editor button[aria-label="返回"]').click();
	await page.waitForTimeout(750);
	assert.ok(!page.url().includes('/notes/reading-long-note'), 'back did not leave note route');
	await page.goto(`${origin}/notes/reading-long-note`, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('#note-content-container .ProseMirror h1', { timeout: 15000 });
	await page.waitForTimeout(1300);
	const afterBack = await measurePhrase(page, '#note-content-container', '.ProseMirror', target);
	results.measurements[`compactHeaderBack-${width}`] = { beforeBack, afterBack };
	assert.equal(afterBack.found, true, `${width}: reading sentence missing after return`);
	assert.equal(afterBack.visible, true, `${width}: reading sentence not visible after return`);
	assert.ok(
		Math.abs(afterBack.top - beforeBack.top) <= 4,
		`${width}: return moved reading sentence ${afterBack.top - beforeBack.top}px`
	);
	await context.close();
	results.checks.push(`mobile compact header, back and position at ${width}`);
}

// 3. Tables, code, paper, touch targets, layout dock reachability.
for (const [kind, reader] of [
	['note', { container: '#note-content-container', root: '.ProseMirror' }],
	['kb', { container: '.document-reader__main', root: 'article' }]
]) {
	for (const width of [320, 390, 1366]) {
		const mobile = width !== 1366;
		const context = await newContext({ width, height: width === 1366 ? 900 : 844, mobile });
		const page = await context.newPage();
		if (kind === 'note') await openNote(page);
		else await openKb(page);
		await scrollToText(page, reader.container, reader.root, '典型周期矩形脉冲', 24);
		await page.waitForTimeout(350);
		const table = await page.evaluate(
			({ containerSelector, kind }) => {
				const container = document.querySelector(containerSelector);
				const table = container.querySelector('table');
				const wrap = table?.closest('.tableWrapper, .markdown-table-wrap');
				const th = table?.querySelector('th');
				const td = table?.querySelector('td');
				const style = (el) => {
					if (!el) return null;
					const s = getComputedStyle(el);
					return {
						fontSize: s.fontSize,
						lineHeight: s.lineHeight,
						background: s.backgroundColor,
						backgroundImage: s.backgroundImage,
						color: s.color,
						overflowX: s.overflowX
					};
				};
				return {
					hasWrap: !!wrap,
					wrap: wrap
						? {
								scrollWidth: wrap.scrollWidth,
								clientWidth: wrap.clientWidth,
								overflowX: getComputedStyle(wrap).overflowX,
								background: getComputedStyle(wrap).backgroundColor
						  }
						: null,
					table: style(table),
					th: style(th),
					td: style(td),
					pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
					containerOverflow: container.scrollWidth - container.clientWidth,
					codePre: style(container.querySelector('.document-code-block pre') || container.querySelector('pre')),
					codeBlock: style(container.querySelector('.document-code-block')),
					codeGeometry: (() => {
						const block =
							container.querySelector('.note-code-block') ||
							container.querySelector('.document-code-block');
						const pre = block?.querySelector('pre');
						const header = block?.querySelector('.note-code-header, :scope > .sticky');
						const copy = [...(block?.querySelectorAll('button') || [])].find((b) =>
							['复制', 'Copy'].includes(b.textContent.trim())
						);
						if (!block || !pre) return null;
						const rect = (el) => (el ? el.getBoundingClientRect().toJSON() : null);
						const preRect = pre.getBoundingClientRect();
						const copyRect = copy?.getBoundingClientRect();
						const lineRects = () => {
							const range = document.createRange();
							range.selectNodeContents(pre);
							return [...range.getClientRects()].filter((r) => r.width > 0);
						};
						pre.scrollLeft = 0;
						const firstLines = lineRects();
						const first = firstLines.length
							? Math.min(...firstLines.map((r) => r.left))
							: null;
						pre.scrollLeft = pre.scrollWidth;
						const lastLines = lineRects();
						const last = lastLines.length
							? Math.max(...lastLines.map((r) => r.right))
							: null;
						const lastReadable = last !== null && last <= preRect.right + 1 && last >= preRect.left;
						pre.scrollLeft = 0;
						return {
							block: rect(block),
							header: rect(header),
							pre: rect(pre),
							copy: copyRect ? copyRect.toJSON() : null,
							headerAbovePre: header
								? header.getBoundingClientRect().bottom <= preRect.top + 0.5
								: null,
							copyClearsPre:
								copyRect === undefined || copyRect === null
									? null
									: copyRect.bottom <= preRect.top + 0.5 ||
										copyRect.top >= preRect.bottom - 0.5 ||
										copyRect.right <= preRect.left ||
										copyRect.left >= preRect.right,
							scrollWidth: pre.scrollWidth,
							clientWidth: pre.clientWidth,
							firstReadable: first !== null && first >= preRect.left - 1 && first < preRect.right,
							lastReadable,
							overflowsLocally: pre.scrollWidth > pre.clientWidth
						};
					})()
				};
			},
			{ containerSelector: reader.container, kind }
		);
		results.measurements[`table-${kind}-${width}`] = table;
		assert.ok(parseFloat(table.th.fontSize) >= 15.5, `${kind}-${width}: th font ${table.th.fontSize}`);
		assert.ok(parseFloat(table.td.fontSize) >= 15.5, `${kind}-${width}: td font ${table.td.fontSize}`);
		assert.ok(parseFloat(table.th.lineHeight) >= 24, `${kind}-${width}: th line-height ${table.th.lineHeight}`);
		assert.ok(parseFloat(table.td.lineHeight) >= 24, `${kind}-${width}: td line-height ${table.td.lineHeight}`);
		assert.equal(table.hasWrap, true, `${kind}-${width}: table wrapper missing`);
		assert.equal(table.wrap.overflowX, 'auto');
		if (width <= 390) {
			assert.ok(table.wrap.scrollWidth > table.wrap.clientWidth, `${kind}-${width}: wide table should scroll locally`);
		}
		assert.equal(table.pageOverflow, 0, `${kind}-${width}: page overflow`);
		assert.equal(table.containerOverflow, 0, `${kind}-${width}: container overflow`);
		assert.equal(table.th.background, 'rgb(241, 233, 219)', `${kind}-${width}: th background ${table.th.background}`);
		const pre = table.codePre;
		assert.ok(pre && /^rgb\(/.test(pre.background), `${kind}-${width}: code pre background transparent (${pre?.background})`);
		if (kind === 'kb') {
			assert.equal(table.codeBlock.background, 'rgb(243, 237, 227)');
			assert.equal(table.codePre.background, 'rgb(243, 237, 227)');
		}
		const code = table.codeGeometry;
		assert.ok(code, `${kind}-${width}: code block geometry missing`);
		assert.equal(code.headerAbovePre, true, `${kind}-${width}: code header overlaps the first code line`);
		assert.equal(code.copyClearsPre, true, `${kind}-${width}: copy button covers code text`);
		assert.equal(code.firstReadable, true, `${kind}-${width}: first code column not readable`);
		assert.equal(code.lastReadable, true, `${kind}-${width}: last code column not readable after scrolling`);
		if (width <= 390) {
			assert.equal(code.overflowsLocally, true, `${kind}-${width}: long code should scroll inside its block`);
		}
		await shot(page, `${kind}-table-code-${width}`);
		await context.close();
	}
	results.checks.push(`${kind} tables readable/local scroll and opaque code backgrounds`);
}

// Warm paper solid background unified across note and KB (light + dark, normal + fullscreen).
for (const theme of ['light', 'dark']) {
	const expected = theme === 'dark' ? 'rgb(24, 25, 29)' : 'rgb(248, 241, 230)';
	for (const kind of ['note', 'kb']) {
		const context = await newContext({ width: 1366, height: 900, mobile: false, theme });
		const page = await context.newPage();
		if (kind === 'note') await openNote(page);
		else await openKb(page);
		const surfaces = await page.evaluate((kind) => {
			const read = (selector) => {
				const el = document.querySelector(selector);
				if (!el) return null;
				const s = getComputedStyle(el);
				return { bg: s.backgroundColor, img: s.backgroundImage };
			};
			return kind === 'note'
				? { root: read('.note-root'), reading: read('.note-reading'), toolbar: read('.note-header') }
				: {
						root: read('.file-reader'),
						reading: read('.document-reader__main'),
						toolbar: read('.file-reader__toolbar')
					};
		}, kind);
		assert.equal(surfaces.root.bg, expected, `${kind}-${theme}: root paper ${surfaces.root.bg}`);
		assert.equal(surfaces.root.img, 'none');
		assert.equal(surfaces.reading.bg, expected, `${kind}-${theme}: reading paper ${surfaces.reading.bg}`);
		if (kind === 'kb') {
			assert.equal(surfaces.toolbar.bg, theme === 'dark' ? 'rgb(32, 34, 39)' : 'rgb(241, 233, 219)');
		}
		results.measurements[`paper-${kind}-${theme}`] = surfaces;
		// Fullscreen keeps the same solid paper.
		if (kind === 'note') {
			await page.locator('#note-editor .note-header__action').filter({ hasText: '全屏阅读' }).click();
		} else {
			await page.locator('.file-reader button[aria-label="全屏阅读"]').click();
		}
		await page.waitForTimeout(350);
		const expanded = await page.evaluate((kind) => {
			const el = document.querySelector(kind === 'note' ? '.note-expanded' : '.reader-expanded');
			const s = getComputedStyle(el);
			return { bg: s.backgroundColor, img: s.backgroundImage };
		}, kind);
		assert.equal(expanded.bg, expected, `${kind}-${theme}: fullscreen paper ${expanded.bg}`);
		assert.equal(expanded.img, 'none');
		results.measurements[`paper-${kind}-${theme}-fullscreen`] = expanded;
		await shot(page, `${kind}-paper-${theme}-1366`);
		await context.close();
	}
	results.checks.push(`${theme} solid warm paper unified across note/KB/fullscreen`);
}

// Mobile touch targets and reading page-layout entry inside existing top menus.
const openTopLayoutMenu = async (page, kind) => {
	if (kind === 'note') {
		await page.locator('#note-editor button[aria-label="笔记菜单"]').click();
	} else {
		await page.locator('.file-reader button[aria-label="文件操作"]').click();
	}
	await page.waitForTimeout(250);
	await page.locator('[role="menu"] button').filter({ hasText: '页面布局' }).first().click();
	await page.waitForTimeout(250);
};
for (const kind of ['note', 'kb']) {
	for (const width of [320, 390]) {
		const context = await newContext({ width, height: 844, mobile: true });
		const page = await context.newPage();
		if (kind === 'note') await openNote(page);
		else await openKb(page);
		const sizes = await page.evaluate((kind) => {
			const visible = (el) => {
				const r = el.getBoundingClientRect();
				const s = getComputedStyle(el);
				return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden';
			};
			const pick = (root, selector) =>
				[...root.querySelectorAll(selector)].filter(visible).map((el) => ({
					label: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 18),
					h: +el.getBoundingClientRect().height.toFixed(1),
					w: +el.getBoundingClientRect().width.toFixed(1)
				}));
			const header = document.querySelector('.note-header');
			const toolbar = document.querySelector('.file-reader__toolbar');
			const outline = document.querySelector('.outline-control, .document-outline-trigger');
			const dock = document.querySelector('[data-testid="page-chrome-controls"]');
			return {
				headerButtons: header ? pick(header, 'button') : [],
				metaButtons: header ? pick(header.querySelector('.note-meta-row') || header, 'button') : [],
				toolbarButtons: toolbar ? pick(toolbar, 'button') : [],
				outlineButtons: outline ? pick(outline.closest('.document-reader, .note-header, .note-editor') || document, '.document-outline-trigger, .outline-control > button') : [],
				dockButtons: dock ? pick(dock, 'button') : [],
				dockParent: dock?.parentElement?.tagName,
				dockDisplay: dock ? getComputedStyle(dock).display : 'missing',
				dockRect: dock ? dock.getBoundingClientRect().toJSON() : null
			};
		}, kind);
		results.measurements[`touch-${kind}-${width}`] = sizes;
		for (const [group, list] of Object.entries({
			header: sizes.headerButtons,
			meta: sizes.metaButtons,
			toolbar: sizes.toolbarButtons,
			outline: sizes.outlineButtons
		})) {
			for (const button of list) {
				assert.ok(button.h >= 35.5, `${kind}-${width}: ${group} ${button.label} height ${button.h}`);
			}
		}
		assert.equal(sizes.dockParent, 'BODY', `${kind}-${width}: dock should live on body`);
		assert.equal(sizes.dockDisplay, 'none', `${kind}-${width}: floating layout dock must not cover reading text`);
		assert.equal(sizes.dockRect.width, 0, `${kind}-${width}: hidden floating dock has width`);
		await openTopLayoutMenu(page, kind);
		const menuButtons = await page.evaluate(() =>
			[...document.querySelectorAll('[role="menu"] button')]
				.filter((b) => ['收起顶部栏', '展开顶部栏', '收起侧边导航', '展开侧边导航', '恢复页面布局'].includes(b.textContent.trim()))
				.map((b) => ({
					text: b.textContent.trim(),
					h: +b.getBoundingClientRect().height.toFixed(1),
					inViewport: (() => {
						const r = b.getBoundingClientRect();
						return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
					})()
				}))
		);
		results.measurements[`layoutMenu-${kind}-${width}`] = menuButtons;
		assert.equal(menuButtons.length, 3, `${kind}-${width}: layout submenu items missing`);
		for (const button of menuButtons) {
			assert.ok(button.h >= 35.5, `${kind}-${width}: layout menu button ${button.text} ${button.h}px`);
			assert.equal(button.inViewport, true, `${kind}-${width}: menu button outside viewport`);
		}
		await shot(page, `${kind}-layout-menu-${width}`);
		const beforeHide = await snapshot(page, kind === 'note' ? '#note-content-container' : '.document-reader__main', kind === 'note' ? '.ProseMirror' : 'article');
		await page.locator('[role="menu"] button').filter({ hasText: '收起侧边导航' }).first().click();
		await page.waitForTimeout(500);
		assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-sidebar-hidden')), true);
		const afterHide = await verifySnapshot(
			page,
			kind === 'note' ? '#note-content-container' : '.document-reader__main',
			kind === 'note' ? '.ProseMirror' : 'article',
			beforeHide
		);
		assert.equal(afterHide.visible, true, `${kind}-${width}: layout hide lost reading line`);
		assert.ok(Math.abs(afterHide.delta) <= 70, `${kind}-${width}: layout reflow moved line ${afterHide.delta}`);
		const restore = page.locator('[role="menu"] button').filter({ hasText: '恢复页面布局' });
		if (!(await restore.first().isVisible().catch(() => false))) await openTopLayoutMenu(page, kind);
		await page.locator('[role="menu"] button').filter({ hasText: '恢复页面布局' }).first().click();
		await page.waitForTimeout(450);
		assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-sidebar-hidden')), false);
		await context.close();
	}
	results.checks.push(`${kind} touch targets and reachable top-menu layout controls`);
}

// 4. Exact-position anchor retention and formula/duplicate safeguards.
const storedAnchors = async (page) =>
	page.evaluate(() =>
		Object.fromEntries(
			Object.entries(localStorage)
				.filter(([key]) => key.startsWith('owui:reading-position:'))
				.map(([key, value]) => {
					const parsed = JSON.parse(value);
					return [key, parsed.anchor ?? null];
				})
		)
	);
const anchorIsSafe = (anchor, label) => {
	assert.ok(anchor && typeof anchor.quote === 'string', `${label}: missing stored anchor`);
	assert.ok(anchor.quote.trim().length >= 4, `${label}: anchor quote too short (${anchor.quote})`);
	assert.ok(!/^[\s()0-9a-zA-Z+\-=∫∞.,]+$/.test(anchor.quote.trim()), `${label}: anchor looks like a math symbol (${anchor.quote})`);
	assert.ok(Number.isFinite(anchor.charOffset), `${label}: charOffset missing`);
};

// 1366 KB at scrollTop 767 (formula-heavy article).
{
	const context = await newContext({ width: 1366, height: 900, mobile: false });
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await openKb(page);
	await page.evaluate(() => {
		const c = document.querySelector('.document-reader__main');
		c.scrollTop = 767;
		c.dispatchEvent(new Event('scroll'));
	});
	await page.waitForTimeout(550);
	const phrase = '单位冲激的傅里叶变换为常数';
	const initial = await measurePhrase(page, '.document-reader__main', 'article', phrase);
	assert.equal(initial.found, true);
	assert.equal(initial.count, 1, 'target sentence should be unique');
	assert.equal(initial.inMath, false);
	assert.equal(initial.visible, true);
	const anchors = await storedAnchors(page);
	const anchor = Object.values(anchors)[0];
	anchorIsSafe(anchor, 'kb1366');
	const initialAnchor = { ...initial, anchor, scrollTop: initial.scrollTop };
	results.measurements['kb1366-exact'] = { initial: initialAnchor };

	await page.reload({ waitUntil: 'domcontentloaded' });
	await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
	await page.waitForTimeout(550);
	await page.locator('button[data-knowledge-entry]').filter({ hasText: '傅里叶' }).first().click();
	await page.waitForSelector('.document-reader__main article', { timeout: 15000 });
	await page.waitForTimeout(1300);
	const reloaded = await measurePhrase(page, '.document-reader__main', 'article', phrase);
	assert.equal(reloaded.found, true);
	assert.equal(reloaded.visible, true);
	assert.equal(reloaded.before, initial.before);
	assert.equal(reloaded.after, initial.after);
	assert.ok(Math.abs(reloaded.top - initial.top) <= 2, `kb1366 reload moved phrase ${reloaded.top - initial.top}px`);
	results.measurements['kb1366-exact'].reloaded = reloaded;

	await page.locator('.file-reader button[aria-label="全屏阅读"]').click();
	await page.waitForTimeout(450);
	const fullscreen = await measurePhrase(page, '.document-reader__main', 'article', phrase);
	assert.equal(fullscreen.visible, true);
	assert.equal(fullscreen.before, initial.before);
	assert.equal(fullscreen.after, initial.after);
	assert.ok(Math.abs(fullscreen.top - initial.top) <= 2, `kb1366 fullscreen moved phrase ${fullscreen.top - initial.top}px`);
	await page.locator('.file-reader button[aria-label="退出全屏"]').click();
	await page.waitForTimeout(500);
	const exitedButton = await measurePhrase(page, '.document-reader__main', 'article', phrase);
	assert.equal(exitedButton.visible, true);
	assert.ok(Math.abs(exitedButton.top - initial.top) <= 2, `kb1366 button exit moved phrase ${exitedButton.top - initial.top}px`);
	await page.locator('.file-reader button[aria-label="全屏阅读"]').click();
	await page.waitForTimeout(450);
	await page.keyboard.press('Escape');
	await page.waitForTimeout(500);
	const exitedEsc = await measurePhrase(page, '.document-reader__main', 'article', phrase);
	assert.equal(exitedEsc.visible, true);
	assert.ok(Math.abs(exitedEsc.top - initial.top) <= 2, `kb1366 Esc exit moved phrase ${exitedEsc.top - initial.top}px`);
	results.measurements['kb1366-exact'].fullscreen = fullscreen;
	results.measurements['kb1366-exact'].exitedButton = exitedButton;
	results.measurements['kb1366-exact'].exitedEsc = exitedEsc;
	await shot(page, 'kb1366-exact-anchor');
	assert.deepEqual(errors, []);
	await context.close();
	results.checks.push('KB 1366 formula article exact anchor (reload/fullscreen/button/Esc)');
}

// Additional KB positions around formulas/code.
for (const position of [560, 900, 1180]) {
	const context = await newContext({ width: 1366, height: 900, mobile: false });
	const page = await context.newPage();
	await openKb(page);
	await page.evaluate((value) => {
		const c = document.querySelector('.document-reader__main');
		c.scrollTop = value;
		c.dispatchEvent(new Event('scroll'));
	}, position);
	await page.waitForTimeout(500);
	const candidates = [
		'连续时间傅里叶变换将非周期信号映射为连续频谱',
		'逆变换为：',
		'单位冲激的傅里叶变换为常数',
		'矩形脉冲的频谱包络为抽样函数',
		'利用频域卷积定理可以分析调制与滤波',
		'课堂提示：先判断信号是周期还是非周期',
		'行内公式',
		'牢记时移、频移、尺度变换'
	];
	let picked = null;
	for (const phrase of candidates) {
		const info = await measurePhrase(page, '.document-reader__main', 'article', phrase);
		if (info.found && info.visible && info.count === 1 && !info.inMath) {
			picked = { phrase, ...info };
			break;
		}
	}
	assert.ok(picked, `position ${position}: no visible unique phrase`);
	const stored = await storedAnchors(page);
	const anchor = Object.values(stored)[0];
	anchorIsSafe(anchor, `kb${position}`);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
	await page.waitForTimeout(550);
	await page.locator('button[data-knowledge-entry]').filter({ hasText: '傅里叶' }).first().click();
	await page.waitForSelector('.document-reader__main article', { timeout: 15000 });
	await page.waitForTimeout(1200);
	const afterReload = await measurePhrase(page, '.document-reader__main', 'article', picked.phrase);
	assert.equal(afterReload.visible, true);
	assert.ok(
		Math.abs(afterReload.top - picked.top) <= 2,
		`position ${position}: reload moved ${picked.phrase} by ${afterReload.top - picked.top}px`
	);
	await page.locator('.file-reader button[aria-label="全屏阅读"]').click();
	await page.waitForTimeout(450);
	await page.locator('.file-reader button[aria-label="退出全屏"]').click();
	await page.waitForTimeout(500);
	const afterFullscreen = await measurePhrase(page, '.document-reader__main', 'article', picked.phrase);
	assert.equal(afterFullscreen.visible, true);
	assert.ok(
		Math.abs(afterFullscreen.top - picked.top) <= 2,
		`position ${position}: fullscreen moved by ${afterFullscreen.top - picked.top}px`
	);
	results.measurements[`kb-pos-${position}`] = { picked, anchor, afterReload, afterFullscreen };
	await context.close();
}
results.checks.push('KB extra scroll positions around formulas/code keep exact sentence');

// 390 note at scrollTop 1214 (compact header + fullscreen).
{
	const context = await newContext({ width: 390, height: 844, mobile: true });
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (e) => errors.push(e.message));
	await openNote(page);
	await page.evaluate(() => {
		const c = document.querySelector('#note-content-container');
		c.scrollTop = 1214;
		c.dispatchEvent(new Event('scroll'));
	});
	await page.waitForTimeout(750);
	const phrase = '利用频域卷积定理可以分析调制';
	const initial = await measurePhrase(page, '#note-content-container', '.ProseMirror', phrase);
	assert.equal(initial.found, true);
	assert.equal(initial.count, 1, 'note target sentence should be unique');
	assert.equal(initial.visible, true);
	assert.equal(initial.inMath, false);
	const anchor = Object.values(await storedAnchors(page))[0];
	anchorIsSafe(anchor, 'note390');
	const initialData = { ...initial, anchor };
	results.measurements['note390-exact'] = { initial: initialData };

	await page.reload({ waitUntil: 'domcontentloaded' });
	await page.waitForSelector('#note-content-container .ProseMirror h1', { timeout: 15000 });
	await page.waitForTimeout(1300);
	const reloaded = await measurePhrase(page, '#note-content-container', '.ProseMirror', phrase);
	assert.equal(reloaded.found, true);
	assert.equal(reloaded.visible, true);
	assert.equal(reloaded.before, initial.before);
	assert.equal(reloaded.after, initial.after);
	assert.ok(Math.abs(reloaded.top - initial.top) <= 2, `note390 reload moved phrase ${reloaded.top - initial.top}px`);
	await page.locator('#note-editor .note-header__action').filter({ hasText: '全屏阅读' }).click();
	await page.waitForTimeout(450);
	const fullscreen = await measurePhrase(page, '#note-content-container', '.ProseMirror', phrase);
	assert.equal(fullscreen.visible, true);
	assert.ok(Math.abs(fullscreen.top - initial.top) <= 2, `note390 fullscreen moved ${fullscreen.top - initial.top}px`);
	await page.locator('#note-editor .note-header__action').filter({ hasText: '退出全屏' }).click();
	await page.waitForTimeout(500);
	const exitedButton = await measurePhrase(page, '#note-content-container', '.ProseMirror', phrase);
	assert.equal(exitedButton.visible, true);
	assert.ok(Math.abs(exitedButton.top - initial.top) <= 2, `note390 button exit moved ${exitedButton.top - initial.top}px`);
	await page.locator('#note-editor .note-header__action').filter({ hasText: '全屏阅读' }).click();
	await page.waitForTimeout(450);
	await page.keyboard.press('Escape');
	await page.waitForTimeout(500);
	const exitedEsc = await measurePhrase(page, '#note-content-container', '.ProseMirror', phrase);
	assert.equal(exitedEsc.visible, true);
	assert.ok(Math.abs(exitedEsc.top - initial.top) <= 2, `note390 Esc exit moved ${exitedEsc.top - initial.top}px`);
	results.measurements['note390-exact'] = { initial: initialData, reloaded, fullscreen, exitedButton, exitedEsc };
	await shot(page, 'note390-exact-anchor');
	assert.deepEqual(errors, []);
	await context.close();
	results.checks.push('note 390 exact anchor at scrollTop 1214 (reload/fullscreen/button/Esc)');
}

// Repeated text disambiguation on the long note.
{
	const context = await newContext({ width: 390, height: 844, mobile: true });
	const page = await context.newPage();
	await openNote(page);
	await scrollToText(page, '#note-content-container', '.ProseMirror', '在频域中观察系统函数与输入频谱的乘积', 44);
	await page.waitForTimeout(600);
	const stored = Object.values(await storedAnchors(page))[0];
	assert.ok(stored && Number.isFinite(stored.charOffset), 'duplicate test: charOffset missing');
	const before = await page.evaluate((anchor) => {
		const container = document.querySelector('#note-content-container');
		const root = container.querySelector('.ProseMirror');
		const text = root.textContent ?? '';
		const count = text.split(anchor.quote).length - 1;
		const slice = text.slice(anchor.charOffset, anchor.charOffset + anchor.quote.length);
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		let node;
		let offset = 0;
		while ((node = walker.nextNode())) {
			if (anchor.charOffset >= offset && anchor.charOffset < offset + node.data.length) {
				const local = anchor.charOffset - offset;
				const range = document.createRange();
				range.setStart(node, local);
				range.setEnd(node, Math.min(node.data.length, local + 1));
				const box = range.getBoundingClientRect();
				return {
					count,
					slice,
					offsetMatches: slice === anchor.quote,
					top: +box.top.toFixed(2),
					visible: box.top >= 0 && box.bottom <= innerHeight,
					scrollTop: +container.scrollTop.toFixed(1)
				};
			}
			offset += node.data.length;
		}
		return { count, slice, offsetMatches: false, top: null, visible: false };
	}, stored);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await page.waitForSelector('#note-content-container .ProseMirror h1', { timeout: 15000 });
	await page.waitForTimeout(1300);
	const afterReload = await page.evaluate((anchor) => {
		const container = document.querySelector('#note-content-container');
		const root = container.querySelector('.ProseMirror');
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		let node;
		let offset = 0;
		while ((node = walker.nextNode())) {
			if (anchor.charOffset >= offset && anchor.charOffset < offset + node.data.length) {
				const local = anchor.charOffset - offset;
				const slice = node.data.slice(local, local + anchor.quote.length);
				const range = document.createRange();
				range.setStart(node, local);
				range.setEnd(node, Math.min(node.data.length, local + 1));
				const box = range.getBoundingClientRect();
				return {
					slice,
					matches: slice === anchor.quote,
					top: +box.top.toFixed(2),
					visible: box.top >= 0 && box.bottom <= innerHeight,
					scrollTop: +container.scrollTop.toFixed(1)
				};
			}
			offset += node.data.length;
		}
		return { slice: '', matches: false, top: null, visible: false };
	}, stored);
	results.measurements['note-duplicate'] = { stored, before, afterReload };
	assert.equal(before.offsetMatches, true, 'duplicate anchor charOffset mismatch before reload');
	assert.equal(before.visible, true, 'duplicate anchor not visible before reload');
	assert.equal(afterReload.matches, true, 'duplicate anchor text changed after reload');
	assert.equal(afterReload.visible, true, 'duplicate anchor not visible after reload');
	assert.ok(
		Math.abs(afterReload.top - before.top) <= 3,
		`duplicate anchor moved ${afterReload.top - before.top}px`
	);
	await context.close();
	results.checks.push('repeated note text resolves to the original occurrence');
}

await browser.close();
await writeFile(
	path.join(outputDirectory, 'results.json'),
	JSON.stringify(results, null, 2) + '\n'
);
console.log(
	JSON.stringify(
		{
			checks: results.checks.length,
			screenshots: results.screenshots.length,
			outputDirectory
		},
		null,
		2
	)
);
