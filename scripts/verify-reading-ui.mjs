#!/usr/bin/env node
/**
 * Real-Chrome acceptance checks for the notes/knowledge reading experience.
 *
 * Expects the fixture API server (scripts/fixtures/mobile-layout-api-server.mjs)
 * to be serving the production build on ORIGIN (default http://127.0.0.1:8765).
 * Uses the synthetic fixtures only; no production data or credentials.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

const origin = process.env.READING_UI_ORIGIN || process.env.MOBILE_SMOKE_ORIGIN || 'http://127.0.0.1:8765';
const outputDirectory = path.resolve(process.env.READING_UI_OUTPUT || 'artifacts/reading-ui');
const chrome =
	process.env.CHROME_BIN ||
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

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

const apiFlags = async (name, enabled) => {
	const response = await fetch(`${origin}/__fixture_${name}?enabled=${enabled ? 1 : 0}`, {
		method: 'POST'
	});
	assert.ok(response.ok, `fixture ${name} toggle failed`);
};

const browser = await chromium.launch({
	executablePath: chrome,
	headless: true,
	args: ['--no-sandbox', '--disable-dev-shm-usage']
});
const results = { origin, screenshots: [], measurements: {}, checks: [] };
const shot = async (page, name) => {
	await mkdir(outputDirectory, { recursive: true });
	await page.screenshot({ path: path.join(outputDirectory, `${name}.png`) });
	results.screenshots.push(path.join(outputDirectory, `${name}.png`));
};
const newContext = async (options = {}) => {
	const context = await browser.newContext({
		viewport: options.viewport || { width: 390, height: 844 },
		isMobile: options.isMobile ?? true,
		hasTouch: options.mobileTouch ?? true
	});
	await context.addInitScript(
		(origin) => {
			if (location.origin === origin) localStorage.setItem('token', 'fixture-token');
		},
		origin
	);
	return context;
};
const openSettings = async (page) => {
	await page.waitForSelector('.owui-mist-app');
	await page.waitForTimeout(1200);
	for (let attempt = 0; attempt < 4; attempt++) {
		const menu = page
			.locator('button[aria-label="用户菜单"], button[aria-label="User menu"]')
			.first();
		if (!(await menu.isVisible().catch(() => false))) {
			await page.waitForTimeout(600);
			continue;
		}
		await menu.click();
		const item = page.locator('[role="menuitem"]').filter({ hasText: '设置' }).first();
		try {
			await item.waitFor({ state: 'visible', timeout: 1500 });
			await item.click();
			await page.waitForTimeout(500);
			return;
		} catch {
			await page.waitForTimeout(400);
		}
	}
	throw new Error('settings menu is not reachable');
};

const appearancePayload = (theme, reading = {}) => ({
	version: 7,
	enabled: true,
	directoryEnabled: true,
	preset: 'mist-blue',
	theme,
	modes: {
		light: {
			background: { kind: 'gradient', gradient: 'mist-blue', mask: 22, blur: 8 },
			colors: { accent: '#2563eb', canvas: '#dce8f3', surface: '#f6f9fd', borderStrength: 24 }
		},
		dark: {
			background: { kind: 'gradient', gradient: 'mist-blue', mask: 22, blur: 8 },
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
		codeWrap: false,
		...reading
	},
	motion: 'gentle'
});

try {
	await apiFlags('bulk_recordings', false);
	await apiFlags('slim', false);

	// 1. Direct refresh titles and notes list loading completion.
	{
		const context = await newContext();
		const page = await context.newPage();
		for (const [route, label, loadingForbidden] of [
			['/notes', '笔记', true],
			['/notes/recordings', '录音转文档', true]
		]) {
			await page.goto(`${origin}${route}`, { waitUntil: 'domcontentloaded' });
			await page.waitForTimeout(1800);
			const state = await page.evaluate(() => ({
				tabs: [...document.querySelectorAll('[data-panel-tab-bar], [role=tab]')].map((el) =>
					el.textContent.trim()
				),
				visibleLoading: [...document.querySelectorAll('*')].some((el) => {
					if (el.children.length || !/加载中|Loading\.\.\./.test(el.textContent.trim())) return false;
					const rect = el.getBoundingClientRect();
					return rect.width > 1 && rect.height > 1;
				})
			}));
			assert.ok(state.tabs.some((text) => text.includes(label)), `${route} tab title: ${JSON.stringify(state.tabs)}`);
			if (loadingForbidden) {
				assert.equal(state.visibleLoading, false, `${route} must not remain loading`);
			}
		}
		results.checks.push('direct refresh tab titles and notes list loading');
		await context.close();
	}

	// 2. Note reading layout across widths and themes.
	{
		const context = await newContext();
		const page = await context.newPage();
		for (const width of [390, 375, 360, 320, 1366]) {
			await page.setViewportSize({ width, height: width === 1366 ? 900 : 844 });
			await page.goto(`${origin}/notes/reading-long-note`, { waitUntil: 'domcontentloaded' });
			await page.waitForSelector('#note-content-container .ProseMirror h1', { timeout: 15000 });
			await page.waitForTimeout(500);
			const metrics = await page.evaluate(() => {
				const title = document.querySelector('#note-editor textarea[aria-label="标题"]');
				const titleRect = title.getBoundingClientRect();
				const prose = document.querySelector('#note-content-container .ProseMirror');
				const proseRect = prose.getBoundingClientRect();
				const paragraph = prose.querySelector('p');
				const style = getComputedStyle(paragraph);
				const edit = [...document.querySelectorAll('#note-editor button')].find(
					(button) => button.textContent.trim() === '编辑'
				);
				return {
					titleWidth: +titleRect.width.toFixed(1),
					titleHeight: +titleRect.height.toFixed(1),
					proseWidth: +proseRect.width.toFixed(1),
					fontSize: style.fontSize,
					lineHeight: style.lineHeight,
					overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
					editHeight: edit ? +edit.getBoundingClientRect().height.toFixed(1) : null,
					editable: prose.getAttribute('contenteditable')
				};
			});
			results.measurements[`note-${width}`] = metrics;
			assert.equal(metrics.fontSize, '18px', `${width}: body size`);
			assert.ok(
				Math.abs(parseFloat(metrics.lineHeight) / 18 - 1.85) < 0.02,
				`${width}: line height ${metrics.lineHeight}`
			);
			assert.equal(metrics.overflow, 0, `${width}: horizontal overflow`);
			assert.equal(metrics.editable, 'false', `${width}: notes open in reading mode`);
			if (width < 768) {
				assert.ok(metrics.titleWidth >= width - 60, `${width}: title width ${metrics.titleWidth}`);
				assert.ok(metrics.titleHeight > 60, `${width}: long title wraps (${metrics.titleHeight})`);
			} else {
				assert.ok(metrics.titleWidth > 900, `${width}: title width ${metrics.titleWidth}`);
				assert.ok(metrics.titleHeight >= 44, `${width}: title height ${metrics.titleHeight}`);
			}
			if (width === 1366) {
				assert.ok(
					metrics.proseWidth >= 690 && metrics.proseWidth <= 710,
					`desktop note width ${metrics.proseWidth}`
				);
			} else {
				assert.ok(metrics.editHeight >= 36, `${width}: edit touch target ${metrics.editHeight}`);
			}
			if (width === 390) await shot(page, 'note-reading-light-390');
			if (width === 1366) await shot(page, 'note-reading-light-1366');
		}
		const themes = await context.newPage();
		await themes.setViewportSize({ width: 390, height: 844 });
		await themes.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
		await themes.waitForTimeout(800);
		await themes.evaluate((payload) => {
			const key = `owui-appearance:v3:${location.origin}`;
			localStorage.setItem(key, JSON.stringify(payload));
			window.dispatchEvent(new StorageEvent('storage', { key, newValue: JSON.stringify(payload) }));
		}, appearancePayload('dark'));
		await themes.goto(`${origin}/notes/reading-long-note`, { waitUntil: 'domcontentloaded' });
		await themes.waitForSelector('#note-content-container .ProseMirror h1');
		await themes.waitForTimeout(400);
		const dark = await themes.evaluate(() => ({
			isDark: document.documentElement.classList.contains('dark'),
			gradient: getComputedStyle(document.querySelector('#note-content-container')).backgroundImage,
			color: getComputedStyle(document.querySelector('#note-content-container .ProseMirror p')).color
		}));
		results.measurements.noteDark = dark;
		assert.equal(dark.isDark, true);
		await shot(themes, 'note-reading-dark-390');
		// Reading position per user/document.
		await themes.evaluate(() => localStorage.removeItem(`owui-appearance:v3:${location.origin}`));
		await themes.goto(`${origin}/notes/reading-long-note`, { waitUntil: 'domcontentloaded' });
		await themes.waitForSelector('#note-content-container .ProseMirror h1');
		await themes.evaluate(() => {
			const container = document.querySelector('#note-content-container');
			container.scrollTop = 600;
			container.dispatchEvent(new Event('scroll'));
		});
		await themes.waitForTimeout(550);
		const noteLineBefore = await themes.evaluate(() => {
			const container = document.querySelector('#note-content-container');
			const root = container.querySelector('.ProseMirror');
			const rect = container.getBoundingClientRect();
			const viewTop = Math.max(rect.top, 0) + 1;
			const viewBottom = Math.min(rect.bottom, innerHeight) - 1;
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walker.nextNode())) {
				if (!node.data.trim() || node.parentElement?.closest('.katex, button')) continue;
				const full = document.createRange();
				full.selectNodeContents(node);
				const line = [...full.getClientRects()].find(
					(r) => r.height > 0 && r.width > 0 && r.top >= viewTop && r.bottom <= viewBottom
				);
				if (!line) continue;
				for (let i = 0; i < node.data.length; i++) {
					if (/\s/.test(node.data[i])) continue;
					const range = document.createRange();
					range.setStart(node, i);
					range.setEnd(node, i + 1);
					const box = range.getBoundingClientRect();
					if (box.width > 0 && box.top >= viewTop && box.bottom <= viewBottom) {
						return {
							quote: node.data.slice(i, i + 28),
							top: +box.top.toFixed(2),
							scrollTop: +container.scrollTop.toFixed(1)
						};
					}
				}
			}
			return null;
		});
		await themes.reload({ waitUntil: 'domcontentloaded' });
		await themes.waitForSelector('#note-content-container .ProseMirror h1');
		await themes.waitForTimeout(1100);
		const restoredState = await themes.evaluate((before) => {
			const container = document.querySelector('#note-content-container');
			const root = container.querySelector('.ProseMirror');
			const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
			let node;
			while ((node = walker.nextNode())) {
				const index = node.data.indexOf(before.quote);
				if (index < 0) continue;
				const range = document.createRange();
				range.setStart(node, index);
				range.setEnd(node, index + 1);
				const box = range.getBoundingClientRect();
				return {
					found: true,
					top: +box.top.toFixed(2),
					visible: box.top >= 0 && box.bottom <= innerHeight,
					scrollTop: +container.scrollTop.toFixed(1)
				};
			}
			return { found: false, scrollTop: +container.scrollTop.toFixed(1) };
		}, noteLineBefore);
		results.measurements.notePositionRestored = restoredState;
		results.measurements.notePositionBeforeReload = noteLineBefore;
		assert.equal(restoredState.found, true, 'note reading sentence missing after reload');
		assert.equal(restoredState.visible, true, 'note reading sentence not visible after reload');
		assert.ok(
			Math.abs(restoredState.top - noteLineBefore.top) <= 3,
			`note reading sentence moved ${restoredState.top - noteLineBefore.top}px after reload`
		);
		// Outline opens and jumps to a heading.
		await themes.locator('#note-editor button[aria-label="笔记目录"]').click();
		await themes.waitForTimeout(150);
		const outlineItems = await themes.locator('.outline-popover > button').count();
		assert.ok(outlineItems >= 2, `note outline headings ${outlineItems}`);
		await themes.locator('.outline-popover > button').nth(2).click();
		await themes.waitForTimeout(350);
		assert.equal(
			await themes.evaluate(() => {
				const heading = [...document.querySelectorAll('#note-editor h2')][1];
				const rect = heading.getBoundingClientRect();
				return rect.top >= 0 && rect.bottom <= innerHeight;
			}),
			true,
			'note outline brings heading into view'
		);
		results.checks.push('note typography/widths/dark/position/outline');
		await context.close();
	}

	// 3. Note read/edit mode, save payload and new-note direct edit.
	{
		const context = await newContext();
		const page = await context.newPage();
		await page.goto(`${origin}/notes/reading-write-note`, { waitUntil: 'domcontentloaded' });
		await page.waitForSelector('#note-content-container .ProseMirror', { timeout: 15000 });
		await page.waitForTimeout(300);
		const toolbarEditable = () =>
			page.evaluate(() =>
				document.querySelector('#note-content-container .ProseMirror').getAttribute('contenteditable')
			);
		assert.equal(await toolbarEditable(), 'false');
		await page.locator('#note-editor button').filter({ hasText: /^编辑$/ }).click();
		await page.waitForTimeout(200);
		assert.equal(await toolbarEditable(), 'true');
		await page.locator('#note-editor textarea[aria-label="标题"]').fill('阅读编辑保存验收标题');
		await page.locator('#note-content-container .ProseMirror').click();
		await page.keyboard.press('Control+End');
		await page.keyboard.type(' 新增保存内容');
		await page.waitForTimeout(150);
		await page.locator('#note-editor button[aria-label="保存"]').click();
		await page.waitForTimeout(800);
		const provenance = await (await fetch(`${origin}/__fixture_provenance`)).json();
		const saved = [...provenance.events].reverse().find((event) => event.kind === 'reading-note-saved');
		assert.equal(saved?.page_id, 'page-main');
		assert.ok(Number.isInteger(saved.page_revision));
		assert.equal(saved.data.pages, undefined);
		assert.ok(saved.data.content.md.includes('新增保存内容'));
		const fetched = await (await fetch(`${origin}/api/v1/notes/reading-write-note`)).json();
		assert.equal(fetched.title, '阅读编辑保存验收标题');
		assert.equal(fetched.data.pages[0].revision, saved.page_revision + 1);
		assert.ok(fetched.data.pages[0].content.md.includes('新增保存内容'));
		await page.locator('#note-editor button').filter({ hasText: /^完成编辑$/ }).click();
		await page.waitForTimeout(250);
		assert.equal(await toolbarEditable(), 'false');
		await shot(page, 'note-edit-reading-toggle-390');
		// Newly created note opens directly in edit mode.
		await page.goto(`${origin}/notes`, { waitUntil: 'domcontentloaded' });
		await page.waitForSelector('#notes-container', { timeout: 15000 });
		await page.waitForTimeout(400);
		await page.locator('button').filter({ hasText: /^创建$/ }).first().click();
		await page.waitForFunction(() => location.pathname === '/notes/created-note');
		await page.waitForSelector('#note-content-container .ProseMirror', { timeout: 15000 });
		await page.waitForTimeout(300);
		assert.ok(page.url().includes('edit=1'), `new note URL ${page.url()}`);
		assert.equal(await toolbarEditable(), 'true', 'new note opens editable');
		results.checks.push('note edit/save/undo-safe switch and new note edit mode');
		await context.close();
	}

	// 4. Recordings 50 tasks compact detail and return scroll.
	{
		await apiFlags('bulk_recordings', true);
		const context = await newContext();
		const page = await context.newPage();
		for (const width of [390, 768, 1366]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`${origin}/notes/recordings`, { waitUntil: 'domcontentloaded' });
			await page.waitForSelector('.recordings-page .task', { timeout: 15000 });
			await page.waitForTimeout(300);
			assert.equal(await page.locator('.recordings-page .task').count(), 50);
			if (width < 1024) {
				await page.evaluate(() => {
					document.querySelector('.recordings-page').scrollTop = 600;
				});
				const before = await page.evaluate(() => document.querySelector('.recordings-page').scrollTop);
				await page.locator('.recordings-page .task').nth(3).click();
				await page.waitForTimeout(700);
				const detail = await page.evaluate(() => {
					const panel = document.querySelector('.document-panel');
					const rect = panel?.getBoundingClientRect();
					return {
						visible: !!panel && rect.width > 0 && rect.height > 0,
						top: rect ? +rect.top.toFixed(1) : null,
						back: !!document.querySelector('.back-to-tasks'),
						textarea: document.querySelector('.recordings-page textarea')?.value?.slice(0, 10)
					};
				});
				results.measurements[`recordings-${width}`] = { ...detail, before };
				assert.equal(detail.visible, true);
				assert.ok(detail.top < 150, `${width}: detail top ${detail.top}`);
				assert.equal(detail.back, true);
				assert.ok(detail.textarea?.includes('老师'), 'detail loaded');
				await shot(page, `recordings-detail-${width}`);
				await page.locator('.back-to-tasks').click();
				await page.waitForTimeout(300);
				const after = await page.evaluate(() => ({
					scrollTop: document.querySelector('.recordings-page').scrollTop,
					detailHidden: !document.querySelector('.document-panel')
				}));
				assert.ok(after.scrollTop >= 500, `${width}: returns to list scroll (${after.scrollTop})`);
				assert.equal(after.detailHidden, true);
			}
		}
		results.checks.push('recordings compact detail and return scroll');
		await context.close();
		await apiFlags('bulk_recordings', false);
	}

	// 5. Knowledge Markdown desktop/mobile reading, outline, search, PPT/PDF.
	{
		const context = await newContext({ viewport: { width: 1366, height: 900 }, isMobile: false, mobileTouch: false });
		const page = await context.newPage();
		await page.goto(`${origin}/workspace/knowledge/reading-md-kb`, { waitUntil: 'domcontentloaded' });
		await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
		await page.locator('button[data-knowledge-entry]').filter({ hasText: '傅里叶' }).click();
		await page.waitForSelector('.document-markdown h1', { timeout: 15000 });
		await page.waitForTimeout(450);
		const desktop = await page.evaluate(() => {
			const article = document.querySelector('.document-markdown');
			const paragraph = article.querySelector('p');
			const style = getComputedStyle(paragraph);
			const articleStyle = getComputedStyle(article);
			const rect = article.getBoundingClientRect();
			const table = article.querySelector('table');
			const tableWrap = table?.parentElement;
			const pre = article.querySelector('pre');
			const outline = document.querySelector('.document-outline');
			return {
				fontSize: style.fontSize,
				lineHeight: style.lineHeight,
				articleWidth: +rect.width.toFixed(1),
				contentWidth: +(
					article.clientWidth -
					parseFloat(articleStyle.paddingLeft) -
					parseFloat(articleStyle.paddingRight)
				).toFixed(1),
				overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
				katex: article.querySelectorAll('.katex').length,
				rawMath: article.textContent.includes('$$'),
				tableScroll: tableWrap ? tableWrap.scrollWidth >= tableWrap.clientWidth && getComputedStyle(tableWrap).overflowX === 'auto' : false,
				preScroll: pre ? pre.scrollWidth > pre.clientWidth && getComputedStyle(pre).overflowX === 'auto' : false,
				outlineVisible: outline ? getComputedStyle(outline).display !== 'none' : false,
				outlineItems: document.querySelectorAll('.document-outline__item').length
			};
		});
		results.measurements.knowledgeDesktop = desktop;
		assert.equal(desktop.fontSize, '18px');
		assert.ok(Math.abs(parseFloat(desktop.lineHeight) / 18 - 1.85) < 0.02);
		assert.ok(desktop.contentWidth >= 690 && desktop.contentWidth <= 720, `KB width ${desktop.contentWidth}`);
		assert.equal(desktop.overflow, 0);
		assert.ok(desktop.katex > 0 && desktop.rawMath === false, 'KaTeX rendered');
		assert.equal(desktop.tableScroll, true, 'table scrolls inside wrapper');
		assert.equal(desktop.preScroll, true, 'code scrolls inside block');
		assert.equal(desktop.outlineVisible, true);
		assert.equal(desktop.outlineItems, 8);
		await shot(page, 'knowledge-markdown-desktop-1366');
		// Outline jump, collapse and active section follow.
		await page.locator('.document-outline__item').filter({ hasText: '3.5' }).click();
		await page.waitForTimeout(400);
		await page.evaluate(() => {
			const main = document.querySelector('.document-reader__main');
			main.scrollTop = 1400;
			main.dispatchEvent(new Event('scroll'));
		});
		await page.waitForTimeout(300);
		const active = await page.locator('.document-outline__item.active').first().innerText();
		assert.ok(active.length > 0, 'outline follows active heading');
		await page.locator('.document-outline__collapse').click();
		assert.equal(await page.locator('.document-outline__expand').count(), 1);
		// Image zoom modal.
		const image = page.locator('.document-markdown img').first();
		await image.scrollIntoViewIfNeeded();
		await image.click();
		await page.waitForTimeout(300);
		assert.ok((await page.locator('[role="dialog"]').count()) > 0, 'image preview opens');
		await page.keyboard.press('Escape');
		// Position restored per user/document after switching files.
		await page.evaluate(() => {
			const main = document.querySelector('.document-reader__main');
			main.scrollTop = 420;
			main.dispatchEvent(new Event('scroll'));
		});
		await page.waitForTimeout(400);
		await page.locator('button[data-knowledge-entry]').filter({ hasText: '拉普拉斯' }).click();
		await page.waitForSelector('.file-reader canvas', { timeout: 15000 });
		await page.waitForTimeout(300);
		await page.locator('button[data-knowledge-entry]').filter({ hasText: '傅里叶' }).click();
		await page.waitForSelector('.document-markdown h1', { timeout: 15000 });
		await page.waitForTimeout(600);
		const restoredKb = await page.evaluate(() =>
			Number(document.querySelector('.document-reader__main').scrollTop.toFixed(1))
		);
		results.measurements.knowledgePositionRestored = restoredKb;
		assert.ok(Math.abs(restoredKb - 420) < 2, `KB position restored ${restoredKb}`);
		// PPTX paging/fullscreen and localized labels.
		await page.locator('button[data-knowledge-entry]').filter({ hasText: '幻灯片' }).click();
		await page.waitForSelector('.file-reader [role="application"] img', { timeout: 15000 });
		await page.waitForTimeout(700);
		assert.equal(await page.locator('.file-reader [aria-label="上一张幻灯片"]').count(), 1);
		assert.equal(await page.locator('.file-reader [aria-label="下一张幻灯片"]').count(), 1);
		const counter = async () =>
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
		await page.waitForTimeout(250);
		assert.equal(
			await page.evaluate(() => document.querySelector('.reader-expanded')?.getBoundingClientRect().width),
			1366
		);
		await page.keyboard.press('Escape');
		await page.waitForTimeout(200);
		assert.equal(await page.locator('.reader-expanded').count(), 0);
		await shot(page, 'knowledge-pptx-fullscreen-exit');
		results.checks.push('knowledge desktop typography/outline/position/PPTX/PDF');
		await context.close();
	}
	{
		const context = await newContext();
		const page = await context.newPage();
		for (const width of [390, 320]) {
			await page.setViewportSize({ width, height: 844 });
			await page.goto(`${origin}/workspace/knowledge/reading-md-kb`, { waitUntil: 'domcontentloaded' });
			await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
			await page.waitForTimeout(250);
			const rowHeight = await page
				.locator('button[data-knowledge-entry]')
				.first()
				.evaluate((el) => +el.getBoundingClientRect().height.toFixed(1));
			assert.ok(rowHeight >= 38, `${width}: knowledge row touch height ${rowHeight}`);
			await page.locator('input[aria-label="搜索知识库"]').fill('傅里叶');
			await page.waitForTimeout(600);
			assert.equal(await page.locator('button[data-knowledge-entry]').count(), 1);
			await page.locator('button[data-knowledge-entry]').first().click();
			await page.waitForSelector('.document-markdown h1', { timeout: 15000 });
			await page.waitForTimeout(400);
			const mobile = await page.evaluate(() => {
				const article = document.querySelector('.document-markdown');
				const rect = article.getBoundingClientRect();
				const tableWrap = article.querySelector('table')?.parentElement;
				const pre = article.querySelector('pre');
				const trigger = document.querySelector('.document-outline-trigger');
				const kbHeader = document.querySelector('#collection-container > div.flex.min-h-7');
				return {
					left: +rect.left.toFixed(1),
					width: +rect.width.toFixed(1),
					overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
					tableScroll: tableWrap
						? tableWrap.scrollWidth > tableWrap.clientWidth
						: false,
					preScroll: pre ? pre.scrollWidth > pre.clientWidth : false,
					triggerVisible: trigger ? getComputedStyle(trigger.parentElement).display !== 'none' : false,
					triggerHeight: trigger ? +trigger.getBoundingClientRect().height.toFixed(1) : null,
					kbHeaderHidden: kbHeader ? getComputedStyle(kbHeader).display === 'none' : false,
					asideDisplay: getComputedStyle(document.querySelector('.document-outline')).display
				};
			});
			results.measurements[`knowledge-${width}`] = mobile;
			assert.equal(mobile.overflow, 0);
			assert.ok(mobile.left >= 0 && mobile.width <= width, `${width}: article fits viewport`);
			assert.equal(mobile.tableScroll, true, `${width}: table scrolls inside wrapper`);
			assert.equal(mobile.preScroll, true, `${width}: code scrolls inside block`);
			assert.equal(mobile.triggerVisible, true);
			assert.ok(mobile.triggerHeight >= 36, `${width}: outline trigger ${mobile.triggerHeight}`);
			assert.equal(mobile.asideDisplay, 'none');
			if (width === 390) {
				assert.equal(mobile.kbHeaderHidden, true);
				await shot(page, 'knowledge-markdown-mobile-390');
				await page.locator('.document-outline-trigger').click();
				await page.waitForTimeout(150);
				assert.equal(await page.locator('.document-outline-popover .document-outline__item').count(), 8);
				await page.locator('.document-outline-popover .document-outline__item').filter({ hasText: '3.5' }).click();
				await page.waitForTimeout(350);
				assert.equal(await page.locator('.document-outline-popover').count(), 0);
				assert.equal(
					await page.evaluate(() => {
						const heading = [...document.querySelectorAll('.document-markdown h2')].find((el) =>
							el.textContent.includes('3.5')
						);
						const rect = heading.getBoundingClientRect();
						return rect.top >= 0 && rect.bottom <= innerHeight;
					}),
					true,
					'mobile outline jumps to heading'
				);
				await page.locator('.file-reader__back').click();
				await page.waitForTimeout(300);
				const back = await page.evaluate(() => ({
					list: !!document.querySelector('button[data-knowledge-entry]'),
					search: document.querySelector('input[aria-label="搜索知识库"]')?.value,
					header: (() => {
						const header = document.querySelector('#collection-container > div.flex.min-h-7');
						return header ? getComputedStyle(header).display !== 'none' : false;
					})()
				}));
				assert.equal(back.list, true);
				assert.equal(back.search, '傅里叶');
				assert.equal(back.header, true);
				await shot(page, 'knowledge-list-after-back-390');
			} else {
				await shot(page, 'knowledge-markdown-mobile-320');
			}
		}
		// PDF fullscreen and indexed mode remain available on mobile.
		await page.setViewportSize({ width: 390, height: 844 });
		await page.goto(`${origin}/workspace/knowledge/reading-md-kb`, { waitUntil: 'domcontentloaded' });
		await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
		await page.locator('button[data-knowledge-entry]').filter({ hasText: '拉普拉斯' }).click();
		await page.waitForSelector('.file-reader canvas', { timeout: 15000 });
		await page.waitForTimeout(400);
		assert.ok(
			await page.locator('.file-reader button').filter({ hasText: '已索引文本' }).count()
		);
		await page.locator('.file-reader button[aria-label="全屏阅读"]').click();
		await page.waitForTimeout(250);
		assert.equal(await page.locator('.reader-expanded').count(), 1);
		await page.keyboard.press('Escape');
		await page.waitForTimeout(200);
		assert.equal(await page.locator('.reader-expanded').count(), 0);
		results.checks.push('knowledge mobile single-page/search/back/outline/PDF');
		await context.close();
	}

	// 6. Slim backend skips optional collections and hides archive UI; full keeps them.
	{
		const contextFor = async (slim) => {
			await apiFlags('slim', slim);
			const context = await newContext({ viewport: { width: 1366, height: 900 }, isMobile: false, mobileTouch: false });
			const page = await context.newPage();
			const requests = [];
			page.on('request', (request) => {
				const pathname = new URL(request.url()).pathname;
				if (/^\/api\/v1\/(tools|functions|skills)\//.test(pathname)) requests.push(pathname);
			});
			await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
			await openSettings(page);
			await page.waitForSelector('.settings-content-scroll', { timeout: 5000 });
			const archiveTab = await page.locator('button[aria-controls="tab-archived-chats"]').count();
			await context.close();
			return { requests, archiveTab };
		};
		const slim = await contextFor(true);
		results.measurements.slim = slim;
		assert.deepEqual(slim.requests, [], 'slim skips tools/functions/skills requests');
		assert.equal(slim.archiveTab, 0, 'slim hides archive settings tab');
		const full = await contextFor(false);
		results.measurements.full = full;
		for (const pathname of ['/api/v1/tools/', '/api/v1/functions/', '/api/v1/skills/']) {
			assert.ok(full.requests.includes(pathname), `full keeps ${pathname} request`);
		}
		assert.equal(full.archiveTab, 1, 'full keeps archive settings tab');
		results.checks.push('slim capability guards preserve full behaviour');
	}

	// 7. LAN HTTP microphone fallback and denied permission distinction.
	{
		const context = await newContext();
		const page = await context.newPage();
		await page.goto(`${origin}/notes/reading-write-note`, { waitUntil: 'domcontentloaded' });
		await page.waitForSelector('#note-content-container .ProseMirror', { timeout: 15000 });
		await page.waitForTimeout(250);
		const openRecord = async () => {
			await page.locator('#note-editor button[aria-label="录音"]').click();
			await page.waitForTimeout(200);
			await page.evaluate(() => {
				const buttons = [...document.querySelectorAll('button')].filter(
					(button) => button.textContent.trim() === '录音'
				);
				buttons.at(-1)?.click();
			});
			await page.waitForTimeout(350);
		};
		await page.evaluate(() => {
			Object.defineProperty(window, 'isSecureContext', { value: false, configurable: true });
			try {
				Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
			} catch {}
		});
		await openRecord();
		const httpsToasts = await page.evaluate(() =>
			[...document.querySelectorAll('[data-sonner-toast]')].map((el) => el.textContent?.trim() || '')
		);
		assert.ok(
			httpsToasts.some((text) => text.includes('HTTPS') && text.includes('上传音频')),
			`HTTPS toast: ${JSON.stringify(httpsToasts)}`
		);
		await shot(page, 'note-voice-https-390');
		await page.evaluate(() => {
			Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
			Object.defineProperty(navigator, 'mediaDevices', {
				value: {
					getUserMedia: () =>
						Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
				},
				configurable: true
			});
		});
		await page.waitForTimeout(4500);
		await openRecord();
		const deniedToasts = await page.evaluate(() =>
			[...document.querySelectorAll('[data-sonner-toast]')].map((el) => el.textContent?.trim() || '')
		);
		assert.ok(
			deniedToasts.some((text) => text.includes('权限被拒绝')),
			`permission toast: ${JSON.stringify(deniedToasts)}`
		);
		results.checks.push('LAN HTTP microphone guidance and denied permission');
		await context.close();
	}

	// 8. Appearance reading controls change typography and persist.
	{
		const context = await newContext({ viewport: { width: 1366, height: 900 }, isMobile: false, mobileTouch: false });
		const page = await context.newPage();
		await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
		await openSettings(page);
		await page.waitForSelector('.settings-content-scroll', { timeout: 5000 });
		await page.locator('button[aria-controls="tab-appearance"]').click();
		await page.waitForSelector('#open-mist-appearance-editor', { timeout: 10000 });
		await page.locator('#open-mist-appearance-editor').click();
		await page.waitForTimeout(800);
		// Open group 07 Reading & code.
		await page
			.locator('.mist-editor-group summary')
			.filter({ hasText: '阅读与代码' })
			.click();
		await page.waitForTimeout(150);
		const setRange = async (label, value) => {
			await page.evaluate(
				({ label, value }) => {
					const labelEl = [...document.querySelectorAll('.mist-editor-range')].find((el) =>
						el.querySelector('span')?.textContent.startsWith(label)
					);
					const input = labelEl?.querySelector('input[type=range]');
					if (!input) throw new Error(`range not found: ${label}`);
					input.value = String(value);
					input.dispatchEvent(new Event('input', { bubbles: true }));
				},
				{ label, value }
			);
		};
		await setRange('正文字号', 20);
		await setRange('阅读页宽', 820);
		await page.locator('.mist-select__trigger[aria-label="正文字体"]').click();
		await page.getByRole('option', { name: '衬线', exact: true }).click();
		await page.waitForTimeout(100);
		await page.locator('.mist-button--primary').filter({ hasText: '应用' }).click();
		await page.waitForTimeout(900);
		const stored = await page.evaluate(() => {
			const raw = localStorage.getItem(`owui-appearance:v3:${location.origin}`);
			return raw ? JSON.parse(raw) : null;
		});
		results.measurements.appearanceStored = stored?.reading;
		assert.equal(stored?.reading?.fontSize, 20);
		assert.equal(stored?.reading?.pageWidth, 820);
		assert.equal(stored?.reading?.fontFamily, 'serif');
		await page.goto(`${origin}/workspace/knowledge/reading-md-kb`, { waitUntil: 'domcontentloaded' });
		await page.waitForSelector('button[data-knowledge-entry]', { timeout: 15000 });
		await page.locator('button[data-knowledge-entry]').filter({ hasText: '傅里叶' }).click();
		await page.waitForSelector('.document-markdown h1', { timeout: 15000 });
		await page.waitForTimeout(350);
		const styled = await page.evaluate(() => {
			const paragraph = document.querySelector('.document-markdown p');
			const style = getComputedStyle(paragraph);
			return { fontSize: style.fontSize, fontFamily: style.fontFamily, pageWidth: getComputedStyle(document.documentElement).getPropertyValue('--owui-reading-page-width').trim() };
		});
		results.measurements.appearanceApplied = styled;
		assert.equal(styled.fontSize, '20px');
		assert.ok(styled.fontFamily.includes('Songti SC'));
		assert.equal(styled.pageWidth, '820px');
		await shot(page, 'knowledge-appearance-20px-serif');
		results.checks.push('appearance reading controls persist and apply');
		await context.close();
	}

	await writeFile(
		path.join(outputDirectory, 'results.json'),
		`${JSON.stringify(results, null, 2)}\n`
	);
	console.log(JSON.stringify({ status: 'pass', checks: results.checks.length, screenshots: results.screenshots.length, output: outputDirectory }, null, 2));
} finally {
	await browser.close();
	await apiFlags('bulk_recordings', false).catch(() => {});
	await apiFlags('slim', false).catch(() => {});
}
