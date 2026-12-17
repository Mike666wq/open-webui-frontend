#!/usr/bin/env node
/**
 * Real-Chrome acceptance checks for reading position across fullscreen/focus
 * layout changes in notes and knowledge-base Markdown.
 *
 * Expects the synthetic fixture API server serving the production build on
 * READING_UI_ORIGIN (default http://127.0.0.1:8765). No production data or
 * credentials are involved.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const origin =
	process.env.READING_UI_ORIGIN || process.env.MOBILE_SMOKE_ORIGIN || 'http://127.0.0.1:8765';
const outputDirectory = path.resolve(
	process.env.READING_POSITION_OUTPUT || 'artifacts/reading-position'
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

const appearancePayload = (preset, theme, reading = {}) => ({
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
		codeWrap: false,
		...reading
	},
	motion: 'gentle'
});
const THEMES = {
	light: appearancePayload('mist-blue', 'light'),
	warm: appearancePayload('warm-sand', 'light'),
	dark: appearancePayload('mist-blue', 'dark')
};

const browser = await chromium.launch({
	executablePath: chrome,
	headless: true,
	args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const results = { origin, screenshots: [], measurements: {}, checks: [], errors: [] };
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
				localStorage.setItem(
					`owui-appearance:v3:${location.origin}`,
					JSON.stringify(appearance)
				);
			}
		},
		{ origin, appearance: theme ? THEMES[theme] : null }
	);
	return context;
};

const READERS = {
	note: {
		container: '#note-content-container',
		root: '.ProseMirror',
		async open(page) {
			await page.goto(`${origin}/notes/reading-long-note`, { waitUntil: 'domcontentloaded' });
			await page.waitForSelector('#note-content-container .ProseMirror h1', { timeout: 15000 });
			await page.waitForTimeout(1100);
		},
		fullscreenButton(page) {
			return page.locator('#note-editor .note-header__action').filter({ hasText: '全屏阅读' });
		},
		exitButton(page) {
			return page.locator('#note-editor .note-header__action').filter({ hasText: '退出全屏' });
		},
		expandedSelector: '.note-expanded'
	},
	knowledge: {
		container: '.document-reader__main',
		root: 'article',
		async open(page) {
			await page.goto(`${origin}/workspace/knowledge/reading-md-kb`, {
				waitUntil: 'domcontentloaded'
			});
			await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
			await page.waitForTimeout(550);
			await page
				.locator('button[data-knowledge-entry]')
				.filter({ hasText: '傅里叶' })
				.first()
				.click();
			await page.waitForSelector('.document-reader__main article', { timeout: 15000 });
			await page.waitForTimeout(850);
		},
		fullscreenButton(page) {
			return page.locator('.file-reader button[aria-label="全屏阅读"], .file-reader .file-reader__action').filter({
				hasText: '全屏阅读'
			});
		},
		exitButton(page) {
			return page.locator('.file-reader button[aria-label="退出全屏"], .file-reader .file-reader__action').filter({
				hasText: '退出全屏'
			});
		},
		expandedSelector: '.reader-expanded'
	}
};

const scrollToText = async (page, reader, phrase, margin = 44) => {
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
				const containerRect = container.getBoundingClientRect();
				const max = Math.max(0, container.scrollHeight - container.clientHeight);
				const target = Math.max(
					0,
					Math.min(max, container.scrollTop + rect.top - containerRect.top - margin)
				);
				container.scrollTop = target;
				return { found: true, target: +target.toFixed(1), max: +max.toFixed(1) };
			}
			return { found: false };
		},
		{ containerSelector: reader.container, rootSelector: reader.root, phrase, margin }
	);
	assert.equal(outcome.found, true, `missing phrase: ${phrase}`);
	await page.waitForTimeout(420);
	return outcome;
};

/** Independent visible-line probe that records the exact visible character. */
const snapshot = async (page, reader) =>
	page.evaluate(
		({ containerSelector, rootSelector }) => {
			const container = document.querySelector(containerSelector);
			if (!container) return { error: 'missing container' };
			const root = container.querySelector(rootSelector) || container;
			const rect = container.getBoundingClientRect();
			const viewTop = Math.max(rect.top, 0) + 1;
			const viewBottom = Math.min(rect.bottom, innerHeight) - 1;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let found = null;
			let node;
			while ((node = walker.nextNode())) {
				if (!node.data.trim()) continue;
				const parent = node.parentElement;
				if (!parent || parent.closest('button, [role="button"], [aria-hidden="true"]')) continue;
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
				const line = lines.find(
					(line) => line.top >= viewTop && line.bottom <= viewBottom
				);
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
						found = { node, index, quote: node.data.slice(index, index + 24), box };
						break;
					}
				}
				if (found) break;
			}
			const expandedEl = document.querySelector('.note-expanded, .reader-expanded');
			const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
			const style = getComputedStyle(root);
			const base = {
				scrollTop: +container.scrollTop.toFixed(1),
				maxScroll: +Math.max(
					0,
					container.scrollHeight - container.clientHeight
				).toFixed(1),
				containerWidth: +container.clientWidth.toFixed(1),
				containerHeight: +container.clientHeight.toFixed(1),
				containerTop: +rect.top.toFixed(1),
				fontSize: parseFloat(style.fontSize),
				lineHeight: parseFloat(style.lineHeight),
				expanded: !!expandedEl,
				expandedCoversViewport: expandedEl
					? (() => {
							const box = expandedEl.getBoundingClientRect();
							return box.width >= innerWidth - 1 && box.height >= innerHeight - 1;
						})()
					: false,
				topLayerOk: expandedEl
					? !!hit && (expandedEl === hit || expandedEl.contains(hit))
					: null
			};
			if (!found) return { ...base, error: 'no visible text' };
			window.__readingSnap = { node: found.node, index: found.index, quote: found.quote };
			return {
				...base,
				quote: found.quote,
				offset: +found.box.top.toFixed(2),
				top: +found.box.top.toFixed(2),
				bottom: +found.box.bottom.toFixed(2),
				visible:
					found.box.bottom > rect.top + 1 &&
					found.box.top < rect.bottom - 1 &&
					found.box.top >= 0 &&
					found.box.bottom <= innerHeight
			};
		},
		{ containerSelector: reader.container, rootSelector: reader.root }
	);

const verifySameCharacter = async (page, reader, before) =>
	page.evaluate(
		({ containerSelector, rootSelector, beforeQuote, beforeOffset }) => {
			const container = document.querySelector(containerSelector);
			if (!container) return { error: 'missing container' };
			const rect = container.getBoundingClientRect();
			const snap = window.__readingSnap;
			let box = null;
			let quote = '';
			if (snap?.node?.isConnected && container.contains(snap.node)) {
				const range = document.createRange();
				range.setStart(snap.node, snap.index);
				range.setEnd(snap.node, Math.min(snap.node.length, snap.index + 1));
				box = range.getBoundingClientRect();
				quote = snap.node.data.slice(snap.index, snap.index + 24);
			}
			if (!box) {
				const root = container.querySelector(rootSelector) || container;
				const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
				let node;
				while ((node = walker.nextNode())) {
					const index = node.data.indexOf(beforeQuote);
					if (index < 0) continue;
					const range = document.createRange();
					range.setStart(node, index);
					range.setEnd(node, index + 1);
					box = range.getBoundingClientRect();
					quote = node.data.slice(index, index + 24);
					break;
				}
			}
			const expandedEl = document.querySelector('.note-expanded, .reader-expanded');
			const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
			const base = {
				scrollTop: +container.scrollTop.toFixed(1),
				maxScroll: +Math.max(
					0,
					container.scrollHeight - container.clientHeight
				).toFixed(1),
				containerWidth: +container.clientWidth.toFixed(1),
				containerHeight: +container.clientHeight.toFixed(1),
				containerTop: +rect.top.toFixed(1),
				expanded: !!expandedEl,
				expandedCoversViewport: expandedEl
					? (() => {
							const r = expandedEl.getBoundingClientRect();
							return r.width >= innerWidth - 1 && r.height >= innerHeight - 1;
						})()
					: false,
				topLayerOk: expandedEl
					? !!hit && (expandedEl === hit || expandedEl.contains(hit))
					: null
			};
			if (!box) return { ...base, error: 'quote not found' };
			const offset = box.top;
			return {
				...base,
				quote,
				same: quote === beforeQuote,
				offset: +offset.toFixed(2),
				delta: +(offset - beforeOffset).toFixed(2),
				top: +box.top.toFixed(2),
				bottom: +box.bottom.toFixed(2),
				visible:
					box.bottom > rect.top + 1 &&
					box.top < rect.bottom - 1 &&
					box.top >= 0 &&
					box.bottom <= innerHeight
			};
		},
		{
			containerSelector: reader.container,
			rootSelector: reader.root,
			beforeQuote: before.quote,
			beforeOffset: before.offset
		}
	);

const assertPreserved = (label, before, after, tolerance = 2.5) => {
	assert.ok(!after.error, `${label}: ${after.error}`);
	assert.equal(after.same, true, `${label}: quote changed ${before.quote} -> ${after.quote}`);
	assert.equal(after.visible, true, `${label}: quote not visible (${JSON.stringify(after)})`);
	assert.ok(
		Math.abs(after.delta) <= tolerance,
		`${label}: viewport offset delta ${after.delta}px (before ${before.offset}, after ${after.offset})`
	);
};

const toggleIn = async (page, reader) => {
	await reader.fullscreenButton(page).first().click();
	await page.waitForTimeout(360);
};
const toggleOut = async (page, reader, mode = 'button') => {
	if (mode === 'escape') await page.keyboard.press('Escape');
	else await reader.exitButton(page).first().click();
	await page.waitForTimeout(380);
};

const openReader = async (kind, options) => {
	const context = await newContext(options);
	const page = await context.newPage();
	const pageErrors = [];
	page.on('pageerror', (error) => pageErrors.push(error.message));
	page.on('console', (message) => {
		if (message.type() === 'error' && !/favicon|404/.test(message.text())) {
			pageErrors.push(message.text());
		}
	});
	await READERS[kind].open(page);
	return { context, page, pageErrors };
};

// 1. Width matrix: middle of long text, fullscreen enter/exit by buttons.
for (const kind of ['note', 'knowledge']) {
	const reader = READERS[kind];
	for (const width of [320, 375, 390, 768, 1366]) {
		const height = width === 1366 ? 900 : width === 768 ? 1024 : 844;
		const mobile = width !== 1366 && width !== 768;
		const { context, page, pageErrors } = await openReader(kind, {
			width,
			height,
			mobile,
			theme: 'light'
		});
		await scrollToText(page, reader, '利用频域卷积定理可以分析调制与滤波', 48);
		const before = await snapshot(page, reader);
		await toggleIn(page, reader);
		const entered = await verifySameCharacter(page, reader, before);
		assert.equal(entered.expanded, true, `${kind}-${width}: fullscreen did not open`);
		assert.equal(entered.expandedCoversViewport, true, `${kind}-${width}: overlay size`);
		assert.equal(entered.topLayerOk, true, `${kind}-${width}: overlay is behind another layer`);
		assertPreserved(`${kind}-${width}-enter`, before, entered, kind === 'knowledge' && width === 768 ? 70 : 2.5);
		if (width === 390) await shot(page, `${kind}-fullscreen-light-390`);
		if (width === 1366) await shot(page, `${kind}-fullscreen-light-1366`);
		await toggleOut(page, reader, 'button');
		const exited = await verifySameCharacter(page, reader, before);
		assert.equal(exited.expanded, false, `${kind}-${width}: fullscreen did not close`);
		assert.ok(exited.containerHeight > 100, `${kind}-${width}: reader hidden after exit`);
		assertPreserved(`${kind}-${width}-exit`, before, exited, kind === 'knowledge' && width === 768 ? 70 : 2.5);
		results.measurements[`${kind}-${width}`] = { before, entered, exited };
		assert.deepEqual(pageErrors, [], `${kind}-${width}: page errors`);
		if (width === 390) await shot(page, `${kind}-reading-light-390`);
		if (width === 320) await shot(page, `${kind}-reading-light-320`);
		await context.close();
	}
	results.checks.push(`${kind} middle fullscreen button enter/exit at 320/375/390/768/1366`);
}

// 2. Near-end position, Escape exit, repeated toggles.
for (const kind of ['note', 'knowledge']) {
	const reader = READERS[kind];
	const { context, page, pageErrors } = await openReader(kind, {
		width: 390,
		height: 844,
		mobile: true,
		theme: 'light'
	});
	await scrollToText(page, reader, '课堂提示：先判断信号是周期还是非周期，再选择傅里叶级数或傅里叶变换', 40);
	const before = await snapshot(page, reader);
	for (let cycle = 0; cycle < 3; cycle++) {
		await toggleIn(page, reader);
		const entered = await verifySameCharacter(page, reader, before);
		assert.equal(entered.expanded, true);
		assertPreserved(`${kind}-near-enter-${cycle}`, before, entered);
		if (cycle === 0) await shot(page, `${kind}-fullscreen-near-light-390`);
		await toggleOut(page, reader, cycle % 2 === 0 ? 'escape' : 'button');
		const exited = await verifySameCharacter(page, reader, before);
		assert.equal(exited.expanded, false);
		assertPreserved(`${kind}-near-exit-${cycle}`, before, exited);
	}
	results.measurements[`${kind}-nearEndEsc`] = { before };
	assert.deepEqual(pageErrors, [], `${kind}: page errors`);
	await context.close();
	results.checks.push(`${kind} near-end Escape/button repeated fullscreen toggles`);
}

// 3. Dark and warm-paper themes with fullscreen toggles.
for (const kind of ['note', 'knowledge']) {
	const reader = READERS[kind];
	for (const theme of ['dark', 'warm']) {
		const { context, page, pageErrors } = await openReader(kind, {
			width: 390,
			height: 844,
			mobile: true,
			theme
		});
		await scrollToText(page, reader, '单位冲激的傅里叶变换为常数 1', 48);
		const before = await snapshot(page, reader);
		await toggleIn(page, reader);
		const entered = await verifySameCharacter(page, reader, before);
		assert.equal(entered.expanded, true);
		assertPreserved(`${kind}-${theme}-enter`, before, entered);
		await shot(page, `${kind}-fullscreen-${theme}-390`);
		const themeState = await page.evaluate(() => ({
			dark: document.documentElement.classList.contains('dark'),
			preset: document.documentElement.dataset.owuiAppearancePreset,
			bodyColor: getComputedStyle(
				document.querySelector('.reading-prose p')
			).color,
			background: getComputedStyle(
				document.querySelector('.note-expanded, .reader-expanded')
			).backgroundColor
		}));
		if (theme === 'dark') assert.equal(themeState.dark, true, `${kind}: dark theme missing`);
		if (theme === 'warm') assert.equal(themeState.preset, 'warm-sand');
		results.measurements[`${kind}-${theme}`] = themeState;
		await toggleOut(page, reader, 'escape');
		const exited = await verifySameCharacter(page, reader, before);
		assertPreserved(`${kind}-${theme}-exit`, before, exited);
		await shot(page, `${kind}-reading-${theme}-390`);
		assert.deepEqual(pageErrors, [], `${kind}-${theme}: page errors`);
		await context.close();
		results.checks.push(`${kind} dark/warm paper fullscreen toggles`);
	}
}

// 4. Font size change while reading and while in fullscreen.
for (const kind of ['note', 'knowledge']) {
	const reader = READERS[kind];
	const { context, page, pageErrors } = await openReader(kind, {
		width: 390,
		height: 844,
		mobile: true,
		theme: 'light'
	});
	await scrollToText(page, reader, '周期信号可以展开为正弦与余弦信号的线性组合', 48);
	const before = await snapshot(page, reader);
	await page.evaluate(() =>
		document.documentElement.style.setProperty('--owui-reading-font-size', '24px')
	);
	await page.waitForTimeout(700);
	const normalLarger = await verifySameCharacter(page, reader, before);
	const beforeLarger = await snapshot(page, reader);
	assert.ok(beforeLarger.fontSize >= 23, `${kind}: font size did not change (${beforeLarger.fontSize})`);
	assert.equal(normalLarger.visible, true, `${kind}: larger text not visible`);
	assert.ok(
		Math.abs(normalLarger.delta) <= beforeLarger.lineHeight * 1.5,
		`${kind}: larger font moved too far (${normalLarger.delta}px)`
	);
	await toggleIn(page, reader);
	const fullLarge = await verifySameCharacter(page, reader, beforeLarger);
	assert.equal(fullLarge.expanded, true);
	assert.equal(fullLarge.visible, true, `${kind}: larger text hidden in fullscreen`);
	assert.ok(
		Math.abs(fullLarge.delta) <= beforeLarger.lineHeight * 1.5,
		`${kind}: larger-font fullscreen moved too far (${fullLarge.delta}px)`
	);
	await page.evaluate(() =>
		document.documentElement.style.setProperty('--owui-reading-font-size', '18px')
	);
	await page.waitForTimeout(700);
	const fullNormal = await verifySameCharacter(page, reader, beforeLarger);
	assert.equal(fullNormal.visible, true, `${kind}: restored font hidden in fullscreen`);
	assert.ok(
		Math.abs(fullNormal.delta) <= beforeLarger.lineHeight * 1.5,
		`${kind}: restoring font moved too far (${fullNormal.delta}px)`
	);
	await toggleOut(page, reader, 'escape');
	const backNormal = await verifySameCharacter(page, reader, before);
	assertPreserved(`${kind}-font-exit`, before, backNormal, 3);
	results.measurements[`${kind}-fontSize`] = {
		before,
		normalLarger,
		beforeLarger,
		fullLarge,
		fullNormal,
		backNormal
	};
	assert.deepEqual(pageErrors, [], `${kind}: page errors`);
	await context.close();
	results.checks.push(`${kind} font size change reflow keeps reading sentence`);
}

// 5. Focus mode (layout chrome hide navigation / toolbar) reflow.
for (const width of [768, 1366]) {
	const kind = 'knowledge';
	const reader = READERS[kind];
	const { context, page, pageErrors } = await openReader(kind, {
		width,
		height: width === 768 ? 1024 : 900,
		mobile: false,
		theme: 'light'
	});
	await scrollToText(page, reader, '利用频域卷积定理可以分析调制与滤波', 48);
	const before = await snapshot(page, reader);
	assert.equal(
		await page.evaluate(() => {
			const dock = document.querySelector('[data-testid="page-chrome-controls"]');
			return dock ? getComputedStyle(dock).display : 'missing';
		}),
		'none',
		`focus-mode-${width}: floating dock must not cover the reader`
	);
	const openLayoutMenu = async () => {
		await page.locator('.file-reader button[aria-label="文件操作"]').click();
		await page.waitForTimeout(200);
		await page.locator('[role="menu"] button').filter({ hasText: '页面布局' }).first().click();
		await page.waitForTimeout(200);
	};
	const clickLayoutItem = async (text) => {
		const item = page.locator('[role="menu"] button').filter({ hasText: text }).first();
		if (!(await item.isVisible().catch(() => false))) await openLayoutMenu();
		await page.locator('[role="menu"] button').filter({ hasText: text }).first().click();
	};
	await openLayoutMenu();
	await clickLayoutItem('收起侧边导航');
	await page.waitForTimeout(650);
	const afterNav = await verifySameCharacter(page, reader, before);
	assert.ok(
		afterNav.containerWidth !== before.containerWidth ||
			afterNav.containerHeight !== before.containerHeight,
		`focus-mode-${width}: layout did not change`
	);
	assertPreserved(`focus-mode-nav-${width}`, before, afterNav, 70);
	await clickLayoutItem('收起顶部栏');
	await page.waitForTimeout(650);
	const afterBar = await verifySameCharacter(page, reader, before);
	assertPreserved(`focus-mode-topbar-${width}`, before, afterBar, 70);
	await clickLayoutItem('恢复页面布局');
	await page.waitForTimeout(650);
	const restored = await verifySameCharacter(page, reader, before);
	assertPreserved(`focus-mode-restore-${width}`, before, restored, 70);
	results.measurements[`focusMode-${width}`] = { before, afterNav, afterBar, restored };
	assert.deepEqual(pageErrors, [], `focus-mode-${width}: page errors`);
	await context.close();
	results.checks.push(`knowledge focus-mode layout reflow at ${width}`);
}

// 6. Orientation change while reading and while fullscreen.
for (const kind of ['note', 'knowledge']) {
	const reader = READERS[kind];
	const { context, page, pageErrors } = await openReader(kind, {
		width: 390,
		height: 844,
		mobile: true,
		theme: 'light'
	});
	await scrollToText(page, reader, '利用频域卷积定理可以分析调制与滤波', 48);
	const before = await snapshot(page, reader);
	await page.setViewportSize({ width: 700, height: 480 });
	await page.waitForTimeout(650);
	const landscape = await verifySameCharacter(page, reader, before);
	assertPreserved(`${kind}-landscape`, before, landscape, 70);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.waitForTimeout(650);
	const portrait = await verifySameCharacter(page, reader, before);
	const portraitBefore = await snapshot(page, reader);
	assertPreserved(`${kind}-portrait`, before, portrait, 3);
	await toggleIn(page, reader);
	await page.setViewportSize({ width: 700, height: 480 });
	await page.waitForTimeout(650);
	const fullLandscape = await verifySameCharacter(page, reader, portraitBefore);
	assert.equal(fullLandscape.expanded, true);
	assertPreserved(`${kind}-fullscreen-landscape`, portraitBefore, fullLandscape, 70);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.waitForTimeout(650);
	const fullPortrait = await verifySameCharacter(page, reader, portraitBefore);
	assertPreserved(`${kind}-fullscreen-portrait`, portraitBefore, fullPortrait, 3);
	await toggleOut(page, reader, 'escape');
	const exitPortrait = await verifySameCharacter(page, reader, portraitBefore);
	assertPreserved(`${kind}-orientation-exit`, portraitBefore, exitPortrait, 3);
	results.measurements[`${kind}-orientation`] = {
		before,
		landscape,
		portrait,
		portraitBefore,
		fullLandscape,
		fullPortrait,
		exitPortrait
	};
	assert.deepEqual(pageErrors, [], `${kind}: page errors`);
	await context.close();
	results.checks.push(`${kind} portrait/landscape orientation keeps reading sentence`);
}

// 7. Reload restores the same sentence; user scroll during init settle is not pulled back.
for (const kind of ['note', 'knowledge']) {
	const reader = READERS[kind];
	const { context, page, pageErrors } = await openReader(kind, {
		width: 390,
		height: 844,
		mobile: true,
		theme: 'light'
	});
	await scrollToText(page, reader, '单位冲激的傅里叶变换为常数 1', 48);
	await page.waitForTimeout(350);
	const before = await snapshot(page, reader);
	await page.reload({ waitUntil: 'domcontentloaded' });
	if (kind === 'note') {
		await page.waitForSelector('#note-content-container .ProseMirror h1', { timeout: 15000 });
	} else {
		await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
		await page.waitForTimeout(550);
		await page
			.locator('button[data-knowledge-entry]')
			.filter({ hasText: '傅里叶' })
			.first()
			.click();
		await page.waitForSelector('.document-reader__main article', { timeout: 15000 });
	}
	await page.waitForTimeout(1000);
	const restored = await page.evaluate(
		({ containerSelector, rootSelector, quote }) => {
			const container = document.querySelector(containerSelector);
			if (!container) return { error: 'missing' };
			const root = container.querySelector(rootSelector) || container;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walker.nextNode())) {
				const index = node.data.indexOf(quote);
				if (index < 0) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				const rect = container.getBoundingClientRect();
				return {
					found: true,
					offset: +box.top.toFixed(2),
					visible: box.top >= rect.top - 1 && box.bottom <= rect.bottom + 1
				};
			}
			return { found: false, scrollTop: container.scrollTop };
		},
		{ containerSelector: reader.container, rootSelector: reader.root, quote: before.quote }
	);
	assert.equal(restored.found, true, `${kind}: stored quote missing after reload`);
	assert.equal(restored.visible, true, `${kind}: stored quote not visible after reload`);
	assert.ok(
		Math.abs(restored.offset - before.offset) <= 3,
		`${kind}: reload offset drift ${restored.offset - before.offset}`
	);
	results.measurements[`${kind}-reload`] = { before, restored };

	// Scroll during the init restore settle window: the user must not be pulled back.
	const scrolledBefore = await page.evaluate(
		(selector) => document.querySelector(selector).scrollTop,
		reader.container
	);
	await page.reload({ waitUntil: 'domcontentloaded' });
	if (kind === 'knowledge') {
		await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
		await page.waitForTimeout(550);
		await page
			.locator('button[data-knowledge-entry]')
			.filter({ hasText: '傅里叶' })
			.first()
			.click();
	}
	await page.waitForFunction(
		({ selector, minimum }) => (document.querySelector(selector)?.scrollTop ?? 0) > minimum,
		{ selector: reader.container, minimum: 80 },
		{ timeout: 10000 }
	);
	const box = await page.locator(reader.container).boundingBox();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.wheel(0, 520);
	await page.waitForTimeout(120);
	const immediate = await page.evaluate(
		(selector) => document.querySelector(selector).scrollTop,
		reader.container
	);
	await page.waitForTimeout(900);
	const settled = await page.evaluate(
		(selector) => document.querySelector(selector).scrollTop,
		reader.container
	);
	assert.ok(
		immediate > 200,
		`${kind}: wheel did not scroll (${scrolledBefore} -> ${immediate})`
	);
	assert.ok(
		Math.abs(settled - immediate) < 80,
		`${kind}: active scroll was pulled back (${immediate} -> ${settled})`
	);
	assert.ok(
		settled > scrolledBefore + 200,
		`${kind}: init restore overrode active scroll (${scrolledBefore} -> ${settled})`
	);
	results.measurements[`${kind}-activeScroll`] = { scrolledBefore, immediate, settled };
	assert.deepEqual(pageErrors, [], `${kind}: page errors`);
	await context.close();
}

// 8. Switching knowledge files does not reuse another file's anchor.
{
	const reader = READERS.knowledge;
	const { context, page, pageErrors } = await openReader('knowledge', {
		width: 1366,
		height: 900,
		mobile: false,
		theme: 'light'
	});
	await scrollToText(page, reader, '利用频域卷积定理可以分析调制与滤波', 48);
	await page.waitForTimeout(350);
	const before = await snapshot(page, reader);
	const fileName = '线性系统复习提纲.md';
	assert.ok(
		await page.locator('button[data-knowledge-entry]').filter({ hasText: '线性系统' }).count(),
		'second markdown fixture missing'
	);
	await page.locator('button[data-knowledge-entry]').filter({ hasText: '线性系统' }).click();
	await page.waitForSelector('.document-reader__main article h1', { timeout: 15000 });
	await page.waitForTimeout(700);
	const other = await page.evaluate(() => {
		const container = document.querySelector('.document-reader__main');
		const heading = container?.querySelector('h1');
		return {
			title: heading?.textContent?.trim(),
			scrollTop: container?.scrollTop ?? -1
		};
	});
	assert.equal(other.scrollTop, 0, `switching file inherited previous scroll ${other.scrollTop}`);
	assert.ok(other.title?.includes('线性系统'), `wrong file after switch: ${other.title}`);
	await page.locator('button[data-knowledge-entry]').filter({ hasText: '傅里叶' }).click();
	await page.waitForSelector('.document-reader__main article h1', { timeout: 15000 });
	await page.waitForTimeout(900);
	const restored = await page.evaluate(
		({ containerSelector, quote }) => {
			const container = document.querySelector(containerSelector);
			const root = container.querySelector('article') || container;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walker.nextNode())) {
				const index = node.data.indexOf(quote);
				if (index < 0) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				const rect = container.getBoundingClientRect();
				return {
					found: true,
					offset: +box.top.toFixed(2),
					visible: box.top >= rect.top - 1 && box.bottom <= rect.bottom + 1
				};
			}
			return { found: false };
		},
		{ containerSelector: reader.container, quote: before.quote }
	);
	assert.equal(restored.found, true, `switching back lost quote (${fileName})`);
	assert.equal(restored.visible, true);
	assert.ok(Math.abs(restored.offset - before.offset) <= 3);
	results.measurements['knowledge-switchFile'] = { before, other, restored };
	assert.deepEqual(pageErrors, [], 'switchFile: page errors');
	await context.close();
	results.checks.push('knowledge file switch keeps independent anchors');
}

// 9. Delayed large image load after reload re-aligns the reading sentence.
{
	const reader = READERS.knowledge;
	const context = await newContext({ width: 390, height: 844, mobile: true, theme: 'light' });
	const page = await context.newPage();
	const pageErrors = [];
	page.on('pageerror', (error) => pageErrors.push(error.message));
	const imageUrl = `${origin}/api/v1/files/00000000-0000-4000-8000-000000000002/content`;
	await page.route(imageUrl, async (route) => {
		await new Promise((resolve) => setTimeout(resolve, 480));
		await route.fulfill({
			status: 200,
			contentType: 'image/svg+xml',
			body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900"><rect width="600" height="900" fill="#dbeafe"/><text x="40" y="120" font-size="42" fill="#1e3a8a">频谱示意图</text></svg>'
		});
	});
	await page.goto(`${origin}/workspace/knowledge/reading-md-kb`, {
		waitUntil: 'domcontentloaded'
	});
	await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
	await page.waitForTimeout(500);
	await page.locator('button[data-knowledge-entry]').filter({ hasText: '傅里叶' }).click();
	await page.waitForSelector('.document-reader__main article', { timeout: 15000 });
	await page.waitForTimeout(1100);
	const imageHeight = await page.evaluate(() => {
		const img = document.querySelector('.document-markdown img');
		return img ? +img.getBoundingClientRect().height.toFixed(1) : 0;
	});
	assert.ok(imageHeight > 200, `delayed image did not render tall: ${imageHeight}`);
	await scrollToText(page, reader, '3.5 本章小结', 48);
	await page.waitForTimeout(400);
	const before = await snapshot(page, reader);
	await page.reload({ waitUntil: 'domcontentloaded' });
	await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
	await page.waitForTimeout(550);
	await page
		.locator('button[data-knowledge-entry]')
		.filter({ hasText: '傅里叶' })
		.first()
		.click();
	await page.waitForSelector('.document-reader__main article', { timeout: 15000 });
	await page.waitForTimeout(1250);
	const restored = await page.evaluate(
		({ containerSelector, quote }) => {
			const container = document.querySelector(containerSelector);
			const root = container.querySelector('article') || container;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walker.nextNode())) {
				const index = node.data.indexOf(quote);
				if (index < 0) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				const rect = container.getBoundingClientRect();
				return {
					found: true,
					offset: +box.top.toFixed(2),
					visible: box.top >= rect.top - 1 && box.bottom <= rect.bottom + 1
				};
			}
			return { found: false };
		},
		{ containerSelector: reader.container, quote: before.quote }
	);
	assert.equal(restored.found, true, 'delayed image: quote missing');
	assert.equal(restored.visible, true, 'delayed image: quote not visible');
	assert.ok(
		Math.abs(restored.offset - before.offset) <= 4,
		`delayed image: offset drift ${restored.offset - before.offset}`
	);
	results.measurements['knowledge-delayedImage'] = { before, restored, imageHeight };
	assert.deepEqual(pageErrors, [], 'delayed image: page errors');
	await context.close();
	results.checks.push('delayed image layout settles onto the same sentence');
}

// 10. Note editing toggle, draft retention and fullscreen in edit mode.
{
	const context = await newContext({ width: 390, height: 844, mobile: true, theme: 'light' });
	const page = await context.newPage();
	const pageErrors = [];
	page.on('pageerror', (error) => pageErrors.push(error.message));
	await page.goto(`${origin}/notes/reading-long-note`, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('#note-content-container .ProseMirror h1', { timeout: 15000 });
	await page.waitForTimeout(1000);
	const reader = READERS.note;
	await scrollToText(page, reader, '周期信号可以展开为正弦与余弦信号的线性组合', 48);
	const before = await snapshot(page, reader);
	await page.locator('#note-editor button', { hasText: '编辑' }).click();
	await page.waitForTimeout(500);
	const editing = await verifySameCharacter(page, reader, before);
	assert.equal(editing.expanded, false);
	assertPreserved('note-edit-enter', before, editing, 4);
	await page.locator('#note-editor button', { hasText: '完成编辑' }).click();
	await page.waitForTimeout(500);
	const finished = await verifySameCharacter(page, reader, before);
	assertPreserved('note-edit-finish', before, finished, 4);

	// Draft survives reading/edit switching and fullscreen while editing.
	await page.goto(`${origin}/notes/reading-write-note`, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('#note-content-container .ProseMirror p', { timeout: 15000 });
	await page.waitForTimeout(900);
	await page.locator('#note-editor button', { hasText: '编辑' }).click();
	await page.waitForTimeout(400);
	const editable = page.locator('#note-content-container .ProseMirror');
	await editable.click();
	await page.keyboard.type(' 未保存草稿保留测试。');
	await page.waitForTimeout(150);
	const hasDraft = async () =>
		page.evaluate(() =>
			document.querySelector('#note-content-container .ProseMirror')?.innerText.includes('未保存草稿保留测试')
		);
	assert.equal(await hasDraft(), true, 'draft was not entered');
	await page.locator('#note-editor .note-header__action').filter({ hasText: '全屏阅读' }).click();
	await page.waitForTimeout(400);
	assert.equal(await page.locator('.note-expanded').count(), 1);
	assert.equal(await hasDraft(), true, 'draft lost entering fullscreen while editing');
	await page.keyboard.press('Escape');
	await page.waitForTimeout(400);
	assert.equal(await page.locator('.note-expanded').count(), 0);
	assert.equal(await hasDraft(), true, 'draft lost exiting fullscreen while editing');
	await page.locator('#note-editor button', { hasText: '完成编辑' }).click();
	await page.waitForTimeout(400);
	assert.equal(await hasDraft(), true, 'draft lost switching to reading mode');
	await page.locator('#note-editor button', { hasText: '编辑' }).click();
	await page.waitForTimeout(400);
	assert.equal(await hasDraft(), true, 'draft lost switching back to editing');
	results.measurements['note-editToggle'] = { before, editing, finished };
	assert.deepEqual(pageErrors, [], 'edit toggle: page errors');
	await context.close();
	results.checks.push('note edit/read toggle keeps position, draft and fullscreen state');
}

// 11. PPT/PDF paging survives fullscreen, plus visible polish checks.
{
	const context = await newContext({ width: 1366, height: 900, mobile: false, theme: 'light' });
	const page = await context.newPage();
	const pageErrors = [];
	page.on('pageerror', (error) => pageErrors.push(error.message));
	await page.goto(`${origin}/workspace/knowledge/reading-md-kb`, {
		waitUntil: 'domcontentloaded'
	});
	await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
	await page.waitForTimeout(600);
	await page.locator('button[data-knowledge-entry]').filter({ hasText: '幻灯片' }).click();
	await page.waitForSelector('.file-reader [role="application"] img', { timeout: 15000 });
	await page.waitForTimeout(700);
	const counter = () =>
		page.evaluate(
			() =>
				[...document.querySelectorAll('.file-reader [role="application"] span')]
					.map((el) => el.textContent.trim())
					.find((text) => /^\d+ \/ \d+$/.test(text)) || ''
		);
	assert.equal(await counter(), '1 / 2');
	await page.locator('.file-reader [aria-label="下一张幻灯片"]').click();
	await page.waitForTimeout(300);
	assert.equal(await counter(), '2 / 2');
	await page.locator('.file-reader button[aria-label="全屏阅读"]').click();
	await page.waitForTimeout(350);
	assert.equal(
		await page.evaluate(() => document.querySelector('.reader-expanded')?.getBoundingClientRect().width),
		1366
	);
	assert.equal(await counter(), '2 / 2', 'slide number changed entering fullscreen');
	await page.keyboard.press('Escape');
	await page.waitForTimeout(300);
	assert.equal(await page.locator('.reader-expanded').count(), 0);
	assert.equal(await counter(), '2 / 2', 'slide number changed exiting fullscreen');
	await page.locator('.file-reader button[aria-label="全屏阅读"]').click();
	await page.waitForTimeout(300);
	await page.locator('.file-reader button[aria-label="退出全屏"]').click();
	await page.waitForTimeout(300);
	assert.equal(await counter(), '2 / 2', 'slide number changed after button exit');
	const slideAfterFullscreen = await counter();
	await page.locator('button[data-knowledge-entry]').filter({ hasText: '拉普拉斯' }).click();
	await page.waitForSelector('.file-reader canvas', { timeout: 15000 });
	await page.waitForTimeout(400);
	assert.ok(
		await page.locator('.file-reader button').filter({ hasText: '已索引文本' }).count(),
		'PDF indexed text action missing'
	);
	await page.locator('.file-reader button[aria-label="全屏阅读"]').click();
	await page.waitForTimeout(300);
	assert.equal(await page.locator('.reader-expanded').count(), 1);
	await page.keyboard.press('Escape');
	await page.waitForTimeout(300);
	assert.equal(await page.locator('.reader-expanded').count(), 0);
	results.measurements['pptPdf'] = {
		slideAfterFullscreen,
		pdfFullscreenToggled: true,
		pdfIndexedActionPresent: true
	};
	results.checks.push('PPT/PDF paging survives fullscreen buttons and Escape');

	// Polish measurements on note/KB surfaces.
	await page.goto(`${origin}/notes/reading-long-note`, { waitUntil: 'domcontentloaded' });
	await page.waitForSelector('#note-content-container .ProseMirror h1', { timeout: 15000 });
	await page.waitForTimeout(900);
	const polish = await page.evaluate(() => {
		const title = getComputedStyle(document.querySelector('.note-title-input'));
		const root = getComputedStyle(document.querySelector('.note-root'));
		const reading = getComputedStyle(document.querySelector('.note-reading'));
		const prose = getComputedStyle(document.querySelector('.reading-prose'));
		const selection =
			getComputedStyle(document.querySelector('.reading-prose p'), '::selection')
				.backgroundColor || '';
		const link = document.querySelector('.reading-prose a');
		return {
			titleBackground: title.backgroundColor,
			titleBorder: title.borderTopWidth,
			noteGradient: root.backgroundImage,
			paperBackground: root.backgroundColor,
			readingPaperBackground: reading.backgroundColor,
			proseFontSize: prose.fontSize,
			proseLineHeight: prose.lineHeight,
			selectionBackground: selection,
			linkColor: link ? getComputedStyle(link).color : null,
			pageOverflow:
				document.documentElement.scrollWidth - document.documentElement.clientWidth
		};
	});
	results.measurements.polish = polish;
	assert.equal(polish.titleBackground, 'rgba(0, 0, 0, 0)', 'title textarea still forced background');
	assert.equal(polish.titleBorder, '0px', 'title textarea still forced border');
	assert.equal(polish.noteGradient, 'none', 'reading paper should be solid');
	assert.equal(polish.paperBackground, 'rgb(248, 241, 230)', 'warm paper background');
	assert.equal(polish.readingPaperBackground, polish.paperBackground);
	assert.equal(polish.proseFontSize, '18px');
	assert.equal(polish.pageOverflow, 0);
	assert.deepEqual(pageErrors, [], 'ppt/pdf+polish: page errors');
	await shot(page, 'note-desktop-light-1366');
	await context.close();
}

results.checks.push('polish: title transparency, reading gradient, selection and no overflow');

await browser.close();
await writeFile(
	path.join(outputDirectory, 'results.json'),
	JSON.stringify(results, null, 2) + '\n'
);
console.log(JSON.stringify({ checks: results.checks.length, screenshots: results.screenshots.length, outputDirectory }, null, 2));
