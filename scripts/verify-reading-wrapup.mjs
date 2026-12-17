#!/usr/bin/env node
/**
 * Wrap-up real-Chrome acceptance for reading pages:
 * - floating layout control hidden; page layout lives in the existing top menus
 * - code copy button sits in its own header row; first/last code columns readable
 * - multiple body positions unobstructed (Range + elementsFromPoint)
 * - note/KB at 320/375/390/1366, light/dark, normal/fullscreen
 * - formula rendering distinction (KB KaTeX vs note preserved markdown source)
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const origin =
	process.env.READING_UI_ORIGIN || process.env.MOBILE_SMOKE_ORIGIN || 'http://127.0.0.1:8765';
const outputDirectory = path.resolve(
	process.env.READING_WRAPUP_OUTPUT || 'artifacts/reading-wrapup'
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
			colors: { accent: '#2563eb', canvas: '#dce8f3', surface: '#f6f9fd', borderStrength: 24 }
		},
		dark: {
			background: { kind: 'gradient', gradient: preset, mask: 22, blur: 8 },
			colors: { accent: '#7aa2ff', canvas: '#111a27', surface: '#172231', borderStrength: 18 }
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

const READERS = {
	note: {
		container: '#note-content-container',
		root: '.ProseMirror',
		expanded: '.note-expanded',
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
		}
	},
	kb: {
		container: '.document-reader__main',
		root: 'article',
		expanded: '.reader-expanded',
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
			await page.waitForTimeout(900);
		},
		fullscreenButton(page) {
			return page
				.locator('.file-reader button[aria-label="全屏阅读"], .file-reader .file-reader__action')
				.filter({ hasText: '全屏阅读' });
		},
		exitButton(page) {
			return page
				.locator('.file-reader button[aria-label="退出全屏"], .file-reader .file-reader__action')
				.filter({ hasText: '退出全屏' });
		}
	}
};

const setScrollFraction = async (page, reader, fraction) => {
	const scroll = await page.evaluate(
		({ containerSelector, fraction }) => {
			const container = document.querySelector(containerSelector);
			if (!container) return null;
			const max = Math.max(0, container.scrollHeight - container.clientHeight);
			container.scrollTop = fraction === 'end' ? max : Math.round(max * fraction);
			return { top: container.scrollTop, max };
		},
		{ containerSelector: reader.container, fraction }
	);
	assert.ok(scroll, `missing scroll container ${reader.container}`);
	await page.waitForTimeout(520);
	const settled = await page.evaluate(
		({ containerSelector }) => document.querySelector(containerSelector)?.scrollTop ?? -1,
		{ containerSelector: reader.container }
	);
	if (fraction !== 'end' && fraction > 0) {
		assert.ok(settled > 40, `scroll fraction ${fraction} did not take effect (${settled})`);
	}
	return settled;
};

/** Real Range + elementsFromPoint occlusion probe on several visible prose lines. */
const checkOcclusion = async (page, reader) =>
	page.evaluate(
		({ containerSelector, rootSelector }) => {
			const container = document.querySelector(containerSelector);
			const root = container?.querySelector(rootSelector) || container;
			if (!container || !root) return { error: 'missing reader' };
			const cRect = container.getBoundingClientRect();
			const viewTop = Math.max(cRect.top, 0) + 1;
			const viewBottom = Math.min(cRect.bottom, innerHeight) - 1;
			const fragments = [];
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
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
				for (const rect of full.getClientRects()) {
					if (rect.width < 24 || rect.height < 10) continue;
					if (rect.top < viewTop || rect.bottom > viewBottom) continue;
					if (rect.left < cRect.left - 1 || rect.right > cRect.right + 1) continue;
					fragments.push({ node, rect: rect.toJSON(), y: rect.top + rect.height / 2 });
				}
			}
			fragments.sort((a, b) => a.y - b.y);
			if (!fragments.length) return { error: 'no visible prose fragments' };
			const picks = [
				fragments[0],
				fragments[Math.floor(fragments.length * 0.25)],
				fragments[Math.floor(fragments.length * 0.5)],
				fragments[Math.floor(fragments.length * 0.75)],
				fragments[fragments.length - 1]
			];
			const samples = [];
			const failures = [];
			for (const pick of picks) {
				for (const fx of [0.08, 0.3, 0.5, 0.7, 0.92]) {
					const x = pick.rect.left + pick.rect.width * fx;
					const y = pick.y;
					if (x < cRect.left || x > cRect.right || y < viewTop || y > viewBottom) continue;
					const stack = document.elementsFromPoint(x, y).slice(0, 10);
					const top = stack[0];
					const inProse = !!top && (top === root || root.contains(top));
					const chromeDock = stack.some((el) => {
						if (!el.closest('[data-testid="page-chrome-controls"]')) return false;
						return getComputedStyle(el.closest('[data-testid="page-chrome-controls"]')).display !== 'none';
					});
					const assistant = stack.some((el) => {
						const dock = el.closest('.note-assistant-dock');
						return !!dock && getComputedStyle(dock).display !== 'none';
					});
					const codeHeader = stack.some((el) =>
						!!el.closest('.note-code-header, .document-code-block > .sticky')
					);
					const control = stack.some(
						(el) =>
							!!el.closest('button, [role="button"], input, textarea') &&
							!el.closest('p, li, td, th, h1, h2, h3, h4, h5, h6')
					);
					const caret = document.caretRangeFromPoint(x, y);
					const caretInProse =
						caret?.startContainer?.nodeType === 3 &&
						!!caret.startContainer.parentElement?.closest(rootSelector);
					const sample = {
						x: +x.toFixed(1),
						y: +y.toFixed(1),
						inProse,
						caretInProse,
						chromeDock,
						assistant,
						codeHeader,
						control,
						topTag: top?.tagName,
						topClass: (top?.className?.baseVal ?? top?.className ?? '').toString().slice(0, 60)
					};
					samples.push(sample);
					if (!inProse || !caretInProse || chromeDock || assistant || codeHeader || control) {
						failures.push(sample);
					}
				}
			}
			const dock = document.querySelector('[data-testid="page-chrome-controls"]');
			return {
				fragments: fragments.length,
				picks: picks.length,
				samples: samples.length,
				failures,
				chromeDockDisplay: dock ? getComputedStyle(dock).display : 'missing',
				chromeDockRect: dock ? dock.getBoundingClientRect().toJSON() : null,
				scrollTop: +container.scrollTop.toFixed(1)
			};
		},
		{ containerSelector: reader.container, rootSelector: reader.root }
	);

const capturePhrase = async (page, reader) =>
	page.evaluate(
		({ containerSelector, rootSelector }) => {
			const container = document.querySelector(containerSelector);
			const root = container?.querySelector(rootSelector) || container;
			const cRect = container.getBoundingClientRect();
			const viewTop = Math.max(cRect.top, 0) + 1;
			const viewBottom = Math.min(cRect.bottom, innerHeight) - 1;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walker.nextNode())) {
				if (!node.data.trim()) continue;
				const parent = node.parentElement;
				if (!parent) continue;
				if (parent.closest('button, [aria-hidden="true"], .katex, .katex-display, math')) continue;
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
				for (const line of full.getClientRects()) {
					if (line.width < 30 || line.top < viewTop || line.bottom > viewBottom) continue;
					for (let i = 0; i < node.data.length; i++) {
						if (/\s/.test(node.data[i])) continue;
						const range = document.createRange();
						range.setStart(node, i);
						range.setEnd(node, i + 1);
						const box = range.getBoundingClientRect();
						if (box.width > 0 && box.top >= viewTop && box.bottom <= viewBottom) {
							window.__wrapSnap = { node, index: i, quote: node.data.slice(i, i + 28) };
							return { quote: window.__wrapSnap.quote, offset: +box.top.toFixed(2) };
						}
					}
				}
			}
			return null;
		},
		{ containerSelector: reader.container, rootSelector: reader.root }
	);

const verifyPhrase = async (page, reader, before) =>
	page.evaluate(
		({ containerSelector, rootSelector, quote, offset }) => {
			const container = document.querySelector(containerSelector);
			const root = container?.querySelector(rootSelector) || container;
			const snap = window.__wrapSnap;
			let box = null;
			if (snap?.node?.isConnected) {
				const range = document.createRange();
				range.setStart(snap.node, snap.index);
				range.setEnd(snap.node, snap.index + 1);
				box = range.getBoundingClientRect();
			}
			if (!box) {
				const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
				let node;
				while ((node = walker.nextNode())) {
					const index = node.data.indexOf(quote);
					if (index < 0) continue;
					const range = document.createRange();
					range.setStart(node, index);
					range.setEnd(node, index + 1);
					box = range.getBoundingClientRect();
					break;
				}
			}
			if (!box) return { error: 'quote missing' };
			return {
				quote,
				offset: +box.top.toFixed(2),
				delta: +(box.top - offset).toFixed(2),
				visible: box.top >= 0 && box.bottom <= innerHeight
			};
		},
		{ containerSelector: reader.container, rootSelector: reader.root, quote: before.quote, offset: before.offset }
	);

// 1. Multi-position occlusion matrix: 320/375/390/1366, light/dark, normal/fullscreen.
for (const kind of ['note', 'kb']) {
	const reader = READERS[kind];
	for (const width of [320, 375, 390, 1366]) {
		for (const theme of ['light', 'dark']) {
			const mobile = width !== 1366;
			const context = await newContext({
				width,
				height: width === 1366 ? 900 : 844,
				mobile,
				theme
			});
			const page = await context.newPage();
			const errors = [];
			page.on('pageerror', (e) => errors.push(e.message));
			await reader.open(page);
			const key = `${kind}-${width}-${theme}`;
			results.measurements[key] = {};
			for (const [label, fraction] of [
				['mid', 0.42],
				['late', 0.72],
				['end', 'end']
			]) {
				await setScrollFraction(page, reader, fraction);
				const occlusion = await checkOcclusion(page, reader);
				results.measurements[key][`normal-${label}`] = occlusion;
				assert.ok(!occlusion.error, `${key} ${label}: ${occlusion.error}`);
				assert.equal(
					occlusion.chromeDockDisplay,
					'none',
					`${key} ${label}: floating layout dock visible`
				);
				assert.ok(occlusion.samples >= 10, `${key} ${label}: too few text samples (${occlusion.samples})`);
				assert.deepEqual(
					occlusion.failures,
					[],
					`${key} ${label}: obstructed text ${JSON.stringify(occlusion.failures)}`
				);
				if (label === 'mid' || label === 'end') {
					await shot(page, `${kind}-${width}-${theme}-${label}`);
				}
			}
			// Fullscreen at mid and end, with Escape exit retaining the visible phrase.
			await setScrollFraction(page, reader, 0.42);
			await reader.fullscreenButton(page).click();
			await page.waitForTimeout(800);
			assert.equal(
				await page.evaluate((sel) => !!document.querySelector(sel), reader.expanded),
				true,
				`${key}: did not enter fullscreen`
			);
			for (const [label, fraction] of [
				['mid', 0.42],
				['end', 'end']
			]) {
				await setScrollFraction(page, reader, fraction);
				const occlusion = await checkOcclusion(page, reader);
				results.measurements[key][`fullscreen-${label}`] = occlusion;
				assert.ok(!occlusion.error, `${key} fullscreen-${label}: ${occlusion.error}`);
				assert.equal(occlusion.chromeDockDisplay, 'none', `${key} fullscreen-${label}: dock visible`);
				assert.ok(occlusion.samples >= 10, `${key} fullscreen-${label}: too few samples`);
				assert.deepEqual(
					occlusion.failures,
					[],
					`${key} fullscreen-${label}: obstructed ${JSON.stringify(occlusion.failures)}`
				);
				if (label === 'mid') await shot(page, `${kind}-${width}-${theme}-fullscreen`);
			}
			await setScrollFraction(page, reader, 0.55);
			const beforeFull = await capturePhrase(page, reader);
			assert.ok(beforeFull, `${key}: no visible phrase before exiting fullscreen`);
			await page.keyboard.press('Escape');
			await page.waitForTimeout(600);
			assert.equal(
				await page.evaluate((sel) => !!document.querySelector(sel), reader.expanded),
				false,
				`${key}: Escape did not exit fullscreen`
			);
			// Escape keeps the sentence visible in fullscreen at the same viewport offset.
			const afterEsc = await page.evaluate(
				({ containerSelector, rootSelector, quote, offset }) => {
					const container = document.querySelector(containerSelector);
					const root = container?.querySelector(rootSelector) || container;
					const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
					let node;
					while ((node = walker.nextNode())) {
						const index = node.data.indexOf(quote);
						if (index < 0) continue;
						const range = document.createRange();
						range.setStart(node, index);
						range.setEnd(node, index + 1);
						const box = range.getBoundingClientRect();
						return {
							found: true,
							offset: +box.top.toFixed(2),
							delta: +(box.top - offset).toFixed(2),
							visible: box.top >= 0 && box.bottom <= innerHeight
						};
					}
					return { found: false };
				},
				{
					containerSelector: reader.container,
					rootSelector: reader.root,
					quote: beforeFull.quote,
					offset: beforeFull.offset
				}
			);
			results.measurements[key].escapeReturn = { beforeFull, afterEsc };
			// After fullscreen, the absolute scroll offset can differ because layout chrome returns; check visible phrase.
			assert.equal(afterEsc.found, true, `${key}: phrase missing after fullscreen exit`);
			assert.equal(afterEsc.visible, true, `${key}: phrase invisible after fullscreen exit`);
			assert.ok(
				Math.abs(afterEsc.delta) <= 4,
				`${key}: fullscreen exit moved reading phrase by ${afterEsc.delta}px`
			);
			assert.deepEqual(errors, [], `${key}: page errors`);
			await context.close();
		}
		results.checks.push(`${kind} ${width}: unobstructed text across light/dark normal/fullscreen`);
	}
}

// 2. Code copy placement + horizontal scroll: first/last column fully readable.
for (const kind of ['note', 'kb']) {
	const reader = READERS[kind];
	for (const width of [320, 375, 390, 1366]) {
		const mobile = width !== 1366;
		const context = await newContext({
			width,
			height: width === 1366 ? 900 : 844,
			mobile,
			theme: 'light'
		});
		const page = await context.newPage();
		await reader.open(page);
		await page.evaluate(
			({ containerSelector, rootSelector }) => {
				const container = document.querySelector(containerSelector);
				const root = container?.querySelector(rootSelector) || container;
				const block = root.querySelector('.note-code-block, .document-code-block');
				if (!block) return;
				const cRect = container.getBoundingClientRect();
				const bRect = block.getBoundingClientRect();
				container.scrollTop += bRect.top - cRect.top - Math.max(24, (cRect.height - bRect.height) / 2);
			},
			{ containerSelector: reader.container, rootSelector: reader.root }
		);
		await page.waitForTimeout(600);
		const code = await page.evaluate(
			({ containerSelector, rootSelector }) => {
				const container = document.querySelector(containerSelector);
				const root = container?.querySelector(rootSelector) || container;
				const block = root.querySelector('.note-code-block, .document-code-block');
				if (!block) return { error: 'no code block' };
				const pre = block.querySelector('pre');
				const header = block.querySelector('.note-code-header, :scope > .sticky');
				const copy = [...block.querySelectorAll('button')].find((b) =>
					['复制', 'Copy'].includes(b.textContent.trim())
				);
				const preRect = pre.getBoundingClientRect();
				const copyRect = copy?.getBoundingClientRect();
				const overlap = (a, b) =>
					a && b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
				const lineRects = () => {
					const range = document.createRange();
					range.selectNodeContents(pre);
					return [...range.getClientRects()].filter((r) => r.width > 0);
				};
				const copyOverText = copyRect
					? lineRects().some((rect) => overlap(copyRect, rect))
					: null;
				pre.scrollLeft = 0;
				const firstLines = lineRects();
				const firstLeft = Math.min(...firstLines.map((r) => r.left));
				const firstBox = {
					left: firstLines[0].left,
					right: Math.min(preRect.right, firstLines[0].right),
					top: firstLines[0].top,
					bottom: firstLines[0].bottom
				};
				pre.scrollLeft = pre.scrollWidth;
				const lastLines = lineRects();
				const lastRight = Math.max(...lastLines.map((r) => r.right));
				const longest = lastLines.reduce((a, b) => (b.right > a.right ? b : a));
				const lastBox = {
					left: Math.max(preRect.left, longest.left),
					right: Math.min(preRect.right, longest.right),
					top: longest.top,
					bottom: longest.bottom
				};
				const point = (box, fx) => ({ x: box.left + (box.right - box.left) * fx, y: (box.top + box.bottom) / 2 });
				const sample = (box) => {
					const hits = [];
					for (const fx of [0.1, 0.5, 0.9]) {
						const p = point(box, fx);
						const stack = document.elementsFromPoint(p.x, p.y).slice(0, 6);
						hits.push({
							x: +p.x.toFixed(1),
							y: +p.y.toFixed(1),
							inCode: !!stack[0]?.closest('pre, code'),
							topTag: stack[0]?.tagName,
							topClass: (stack[0]?.className?.baseVal ?? stack[0]?.className ?? '').toString().slice(0, 50)
						});
					}
					return hits;
				};
				// sample first and last visible code positions by scrolling back and forth
				pre.scrollLeft = 0;
				const firstHits = sample(firstBox);
				pre.scrollLeft = pre.scrollWidth;
				const lastHits = sample(lastBox);
				const lastScroll = pre.scrollLeft;
				pre.scrollLeft = 0;
				const dock = document.querySelector('[data-testid="page-chrome-controls"]');
				return {
					blockClass: block.className,
					pre: preRect.toJSON(),
					header: header?.getBoundingClientRect().toJSON(),
					copy: copyRect?.toJSON(),
					headerAbovePre: header
						? header.getBoundingClientRect().bottom <= preRect.top + 0.5
						: null,
					copyOverText,
					copyOverPre: copyRect ? overlap(copyRect, preRect) : null,
					scrollWidth: pre.scrollWidth,
					clientWidth: pre.clientWidth,
					lastScroll,
					firstLeft,
					lastRight,
					firstHits,
					lastHits,
					dockDisplay: dock ? getComputedStyle(dock).display : 'missing'
				};
			},
			{ containerSelector: reader.container, rootSelector: reader.root }
		);
		results.measurements[`code-${kind}-${width}`] = code;
		assert.ok(!code.error, `${kind}-${width}: ${code.error}`);
		assert.equal(code.headerAbovePre, true, `${kind}-${width}: code header overlaps first line`);
		assert.equal(code.copyOverText, false, `${kind}-${width}: copy button intersects code text`);
		assert.equal(code.copyOverPre, false, `${kind}-${width}: copy button overlaps pre area`);
		assert.equal(code.dockDisplay, 'none', `${kind}-${width}: dock shown on reading page`);
		assert.ok(code.firstHits.every((h) => h.inCode), `${kind}-${width}: first code column obstructed`);
		assert.ok(code.lastHits.every((h) => h.inCode), `${kind}-${width}: last code column obstructed`);
		if (width <= 390) {
			assert.ok(
				code.scrollWidth > code.clientWidth,
				`${kind}-${width}: long code should scroll inside block`
			);
			assert.ok(code.lastScroll > 0, `${kind}-${width}: code block did not scroll`);
			assert.ok(
				code.lastRight <= code.pre.right + 1 && code.lastRight >= code.pre.left - 1,
				`${kind}-${width}: last code column not in view (${code.lastRight} vs ${code.pre.right})`
			);
		}
		await page.evaluate(({ containerSelector, rootSelector }) => {
			const container = document.querySelector(containerSelector);
			const root = container?.querySelector(rootSelector) || container;
			const block = root.querySelector('.note-code-block, .document-code-block');
			if (block) block.scrollIntoView({ block: 'center' });
		}, { containerSelector: reader.container, rootSelector: reader.root });
		await page.waitForTimeout(350);
		await shot(page, `code-${kind}-${width}`);
		await context.close();
	}
	results.checks.push(`${kind} code copy has its own row and code scrolls edge-to-edge`);
}

// 3. Layout entry in top menus + formulas distinction.
for (const kind of ['note', 'kb']) {
	for (const width of [320, 1366]) {
		const mobile = width !== 1366;
		const context = await newContext({
			width,
			height: width === 1366 ? 900 : 844,
			mobile,
			theme: 'light'
		});
		const page = await context.newPage();
		await READERS[kind].open(page);
		if (kind === 'note') {
			await page.locator('#note-editor button[aria-label="笔记菜单"]').click();
		} else {
			await page.locator('.file-reader button[aria-label="文件操作"]').click();
		}
		await page.waitForTimeout(250);
		const layoutEntry = page.locator('[role="menu"] button').filter({ hasText: '页面布局' }).first();
		assert.equal(await layoutEntry.isVisible(), true, `${kind}-${width}: top menu layout entry missing`);
		await layoutEntry.click();
		await page.waitForTimeout(250);
		const items = await page.evaluate(() =>
			[...document.querySelectorAll('[role="menu"] button')]
				.filter((b) => ['收起顶部栏', '收起侧边导航', '恢复页面布局'].includes(b.textContent.trim()))
				.map((b) => {
					const r = b.getBoundingClientRect();
					return {
						text: b.textContent.trim(),
						h: +r.height.toFixed(1),
						inViewport: r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
						role: b.getAttribute('role')
					};
				})
		);
		results.measurements[`menu-${kind}-${width}`] = items;
		assert.equal(items.length, 3, `${kind}-${width}: layout submenu incomplete`);
		for (const item of items) {
			assert.ok(item.h >= 35.5, `${kind}-${width}: layout item ${item.text} only ${item.h}px`);
			assert.equal(item.inViewport, true, `${kind}-${width}: layout item ${item.text} off viewport`);
			assert.equal(item.role, 'menuitem', `${kind}-${width}: ${item.text} missing menuitem role`);
		}
		await shot(page, `${kind}-top-layout-${width}`);
		await context.close();
	}
	results.checks.push(`${kind} layout entry reachable from existing top menu`);
}

// 4. Formulas: KB renders KaTeX; notes keep Markdown math source intact (no math node pipeline).
{
	const context = await newContext({ width: 1366, height: 900, mobile: false, theme: 'light' });
	const page = await context.newPage();
	await READERS.kb.open(page);
	const kbMath = await page.evaluate(() => {
		const article = document.querySelector('.document-reader__main article');
		return {
			katex: article.querySelectorAll('.katex').length,
			doubleDollars: (article.innerText.match(/\$\$/g) || []).length,
			sample: article.innerText.includes('3.2 傅里叶变换定义')
		};
	});
	results.measurements['math-kb'] = kbMath;
	assert.ok(kbMath.katex >= 4, 'KB: KaTeX formulas not rendered');
	assert.equal(kbMath.doubleDollars, 0, 'KB: raw $$ math leaked into article text');
	await context.close();

	const noteContext = await newContext({ width: 1366, height: 900, mobile: false, theme: 'light' });
	const notePage = await noteContext.newPage();
	await READERS.note.open(notePage);
	const noteMath = await notePage.evaluate(() => {
		const root = document.querySelector('#note-content-container .ProseMirror');
		const text = root.innerText;
		return {
			katex: root.querySelectorAll('.katex').length,
			inlineDollars: /\$x\(t-t_0\)\$/.test(text),
			blockDollars: /\$\$X\(j\\omega\)/.test(text),
			hasRawLatex: text.includes('\\omega')
		};
	});
	results.measurements['math-note'] = noteMath;
	assert.equal(noteMath.inlineDollars, true, 'note: inline Markdown math source was stripped');
	assert.equal(noteMath.blockDollars, true, 'note: block Markdown math source was stripped');
	await noteContext.close();
	results.checks.push('formula rendering distinction recorded (KB KaTeX, note source preserved)');
}

await browser.close();
await writeFile(
	path.join(outputDirectory, 'results.json'),
	JSON.stringify(results, null, 2)
);
console.log(
	JSON.stringify(
		{ checks: results.checks.length, screenshots: results.screenshots.length, outputDirectory },
		null,
		2
	)
);
