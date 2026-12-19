#!/usr/bin/env node
/**
 * 栖页 · 资料与笔记联动 端到端回归（本地合成 fixture + 浏览器路由 mock）
 *
 * 运行方式（独立 Vite 端口，不访问线上/真实数据）：
 *   npx vite dev --port 5199 --host 127.0.0.1 --strictPort
 *   PLAYWRIGHT_MODULE=/path/to/playwright MATERIAL_NOTES_ORIGIN=http://127.0.0.1:5199 node scripts/verify-material-notes.mjs
 *
 * 覆盖：
 * 1. 桌面可写资料：文件工具栏保留“就此提问”等操作 → 新建来源笔记（空正文、中性标题、无文件名）
 *    → 服务端关联 → 笔记页“返回原资料” → 回到精确 file id 并重查权限/沿用阅读进度；
 *    再次打开同一资料可重新进入同一笔记；重复点击只创建一次；无自动写。
 * 2. 关联已有笔记：只列出可写笔记；全库关联与当前文件关联区分；不可打开项不伪造关联。
 * 3. 部分失败：创建成功但关联失败时如实提示并可重试，不写入文件→笔记本地关联。
 * 4. 旧草稿保护：资料页编辑原文产生未保存草稿，打开/创建笔记前确认；取消保留草稿、不创建。
 * 5. 跨账号隔离：另一账号打开带来源 id / 伪造文件名的笔记 URL，不泄漏来源文件名；
 *    点击返回后服务端权限检查拒绝，不加载该文件；撤销关联后不再显示文件关联。
 * 6. 移动 375 与桌面布局：工具栏不拥挤/不横向溢出，弹层与笔记页适配，原有操作可用。
 *
 * 全部 /api 请求由本脚本的本地合成 fixture 应答，其他来源请求一律 abort。
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ORIGIN = (process.env.MATERIAL_NOTES_ORIGIN || 'http://127.0.0.1:5199').replace(/\/$/, '');
const TARGET = new URL(ORIGIN);
const OUTPUT_DIR = path.resolve(
	process.env.MATERIAL_NOTES_OUTPUT || path.join(__dirname, '..', 'artifacts', 'material-notes')
);
const CHROME = [
	process.env.CHROME_BIN,
	'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
	'/Applications/Chromium.app/Contents/MacOS/Chromium',
	'/usr/bin/google-chrome',
	'/usr/bin/chromium',
	'/usr/bin/chromium-browser'
].find((candidate) => candidate && existsSync(candidate));

let chromium;
for (const id of [process.env.PLAYWRIGHT_MODULE, 'playwright'].filter(Boolean)) {
	try {
		({ chromium } = createRequire(import.meta.url)(id));
		break;
	} catch {}
}
if (!chromium) {
	throw new Error(
		'Playwright is unavailable; set PLAYWRIGHT_MODULE=/path/to/playwright (or install playwright).'
	);
}

const KB_ID = 'kb-test';
const FILE_ID = 'file-test';
const FILE_NAME = '合成资料.md';
const SOURCE_TITLE_FRAGMENT = '合成资料';
const now = Math.floor(Date.now() / 1000);

const USER_A = {
	id: 'user-a',
	name: '合成用户甲',
	email: 'a@fixture.invalid',
	role: 'admin',
	token: 'fixture-token-a',
	profile_image_url: '/static/favicon.png',
	permissions: {
		features: { notes: true },
		workspace: { knowledge: true },
		chat: { file_upload: true }
	}
};
const USER_B = {
	id: 'user-b',
	name: '合成用户乙',
	email: 'b@fixture.invalid',
	role: 'user',
	token: 'fixture-token-b',
	profile_image_url: '/static/favicon.png',
	permissions: {
		features: { notes: true },
		workspace: { knowledge: true }
	}
};

const CONFIG = {
	status: true,
	name: 'Fixture',
	version: '0.13.5',
	default_locale: 'zh-CN',
	features: {
		enable_signup: false,
		enable_login_form: true,
		enable_websocket: false,
		enable_notes: true,
		enable_recording_documents: false
	},
	oauth: { providers: {} },
	ui: { default_interface_settings: {} },
	permissions: {},
	audio: {},
	file: { max_size: 20 * 1024 * 1024, max_count: 4 },
	metadata: {}
};

const PIXEL_GIF = Buffer.from(
	'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
	'base64'
);

function normalizeNoteRecord(record, userId) {
	const write =
		record.ownerId === userId ? true : record.writeAccess?.[userId] === true ? true : false;
	const readable = record.ownerId === userId || record.readableBy?.includes(userId) || write;
	return { ...record, computedWrite: write, computedReadable: readable };
}

function toNoteShape(record, userId) {
	const write = record.ownerId === userId ? true : record.writeAccess?.[userId] === true;
	const title = record.title;
	const content = record.content ?? { html: '', md: '', json: null };
	return {
		id: record.id,
		user_id: record.ownerId,
		title,
		write_access: write,
		data: {
			pages: [
				{
					id: 'main',
					title,
					inherit_note_title: true,
					content: { html: content.html ?? '', md: content.md ?? '', json: null },
					versions: [],
					revision: 1,
					generation: 1
				}
			],
			pages_revision: 1
		},
		meta: {},
		access_grants: [],
		created_at: record.createdAt ?? now * 1e9,
		updated_at: record.updatedAt ?? now * 1e9
	};
}

function createFixture() {
	const notes = new Map([
		[
			'note-linked-other',
			{
				id: 'note-linked-other',
				title: '全库关联笔记',
				ownerId: USER_A.id,
				content: { html: '<p>全库已有笔记正文。</p>', md: '全库已有笔记正文。' }
			}
		],
		[
			'note-restricted',
			{
				id: 'note-restricted',
				title: '无权限关联笔记',
				ownerId: USER_A.id,
				linkBlocked: true,
				content: { html: '<p>无权限笔记。</p>', md: '无权限笔记。' }
			}
		],
		[
			'note-existing',
			{
				id: 'note-existing',
				title: '已有可写笔记',
				ownerId: USER_A.id,
				content: { html: '<p>已有笔记正文。</p>', md: '已有笔记正文。' }
			}
		],
		[
			'note-readonly',
			{
				id: 'note-readonly',
				title: '只读共享笔记',
				ownerId: 'user-other',
				readableBy: [USER_A.id],
				writeAccess: {},
				content: { html: '<p>只读共享正文。</p>', md: '只读共享正文。' }
			}
		],
		[
			'note-shared',
			{
				id: 'note-shared',
				title: '对方可读共享笔记',
				ownerId: USER_A.id,
				readableBy: [USER_B.id],
				content: { html: '<p>共享给乙的正文。</p>', md: '共享给乙的正文。' }
			}
		]
	]);

	const fixture = {
		users: new Map([
			[USER_A.token, USER_A],
			[USER_B.token, USER_B]
		]),
		bearerTokens: new Map([
			['Bearer fixture-token-a', USER_A],
			['Bearer fixture-token-b', USER_B]
		]),
		notes,
		linked: new Set(['note-linked-other', 'note-restricted']),
		kbAccess: new Set([USER_A.id]),
		linkFailures: 0,
		createDelayMs: 0,
		createSeq: 0,
		counts: {
			kbGet: 0,
			fileListGet: 0,
			docGet: 0,
			progressGet: 0,
			progressPut: 0,
			fileMetaGet: 0,
			linkedNotesGet: 0,
			linkCheckGet: 0,
			noteGet: 0,
			noteSearch: 0,
			create: 0,
			link: 0,
			docSave: 0,
			unauthorized: 0
		},
		log: [],
		requests: [],
		unmocked: [],
		blockedExternal: [],
		createPayloads: [],
		linkPayloads: [],
		mutations: [],
		userFor(request) {
			const header = request.headers()['authorization'] || '';
			return this.bearerTokens.get(header) || null;
		},
		noteForToken(token) {
			const user = [...this.users.values()].find((u) => u.token === token);
			return user || null;
		},
		canAccessKb(user) {
			return !!user && this.kbAccess.has(user.id);
		},
		kbSummary() {
			return [
				{
					id: KB_ID,
					name: '合成资料库',
					description: '本地合成 fixture',
					user_id: USER_A.id,
					file_count: 1,
					write_access: true
				}
			];
		},
		fileObject() {
			return {
				id: FILE_ID,
				filename: FILE_NAME,
				meta: {
					name: FILE_NAME,
					content_type: 'text/markdown',
					size: Buffer.byteLength(DOC_CONTENT)
				},
				has_original: true,
				data: { status: 'completed' },
				directory_id: null,
				updated_at: now
			};
		},
		kbObject() {
			return {
				id: KB_ID,
				name: '合成资料库',
				description: '本地合成 fixture',
				user_id: USER_A.id,
				data: { file_ids: [FILE_ID] },
				access_grants: [],
				write_access: true
			};
		},
		documentObject() {
			return {
				file_id: FILE_ID,
				filename: FILE_NAME,
				content: DOC_CONTENT,
				version: 'v1',
				attachments: [],
				index_state: 'indexed'
			};
		},
		linkedNotesFor(user) {
			const items = [];
			for (const noteId of this.linked) {
				const note = this.notes.get(noteId);
				if (!note) continue;
				const readable = normalizeNoteRecord(note, user.id).computedReadable;
				if (!readable) continue;
				items.push({
					note_id: note.id,
					title: note.title,
					href: `/notes/${note.id}`,
					can_open: !note.linkBlocked,
					updated_at: (note.updatedAt ?? now * 1e9) / 1e6,
					linked_at: now
				});
			}
			return { items, total: items.length, has_more: false };
		},
		noteLinksFor(note) {
			const linked = this.linked.has(note.id);
			if (note.linkBlocked) {
				return {
					links: [
						{
							knowledge_id: KB_ID,
							state: 'permission-mismatch',
							exists: true,
							can_open: false
						}
					]
				};
			}
			return {
				links: [
					{
						knowledge_id: KB_ID,
						state: linked ? 'linked' : 'unlinked',
						exists: true,
						can_open: true
					}
				]
			};
		}
	};
	return fixture;
}

const DOC_CONTENT = '# 合成资料\n\n这是本地合成正文，仅用于界面回归验证。\n\n## 第二节\n\n继续阅读内容。';

function json(route, status, body) {
	return route.fulfill({
		status,
		contentType: 'application/json; charset=utf-8',
		body: JSON.stringify(body),
		headers: { 'Cache-Control': 'no-store' }
	});
}

async function installRoutes(context, fixture) {
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== ORIGIN) {
			fixture.blockedExternal.push(`${request.method()} ${request.url()}`);
			await route.abort();
			return;
		}
		if (!url.pathname.startsWith('/api/')) {
			await route.continue();
			return;
		}

		const method = request.method();
		const pathname = url.pathname;
		const user = fixture.userFor(request);
		fixture.requests.push(`${method} ${pathname}${url.search}`);
		fixture.log.push({ method, path: pathname + url.search, user: user?.id ?? '' });

		const body = method === 'GET' || method === 'HEAD' ? null : request.postDataJSON?.() ?? null;
		if (method !== 'GET' && method !== 'HEAD') {
			fixture.mutations.push({ method, path: pathname, user: user?.id ?? '', body });
		}

		// ---- App bootstrap (no material/notes writes) ----
		if (pathname === '/api/config') return json(route, 200, CONFIG);
		if (pathname === '/api/v1/auths/') {
			if (!user) return json(route, 401, { detail: 'Unauthorized' });
			return json(route, 200, user);
		}
		if (pathname === '/api/v1/users/user/settings') {
			return json(route, 200, { ui: { theme: 'light', version: '0.13.5' }, keybindings: {} });
		}
		if (pathname === '/api/v1/auths/update/timezone') return json(route, 200, {});
		if (pathname === '/api/v1/configs/banners') return json(route, 200, []);
		if (pathname === '/api/v1/tools/' || pathname === '/api/v1/functions/' || pathname === '/api/v1/skills/') {
			return json(route, 200, []);
		}
		if (pathname === '/api/models') return json(route, 200, { data: [] });
		if (/^\/api\/v1\/users\/[^/]+\/profile\/image$/.test(pathname)) {
			return route.fulfill({ status: 200, contentType: 'image/gif', body: PIXEL_GIF });
		}
		if (pathname === '/api/version/updates') {
			return json(route, 200, { current: '0.13.5', latest: '0.13.5' });
		}
		if (pathname === '/api/v1/notes/pinned') return json(route, 200, []);
		if (pathname === '/api/v1/chats/all/tags') return json(route, 200, []);
		if (pathname === '/api/v1/knowledge/search') {
			return json(route, 200, {
				items: fixture.canAccessKb(user) ? fixture.kbSummary() : [],
				total: fixture.canAccessKb(user) ? 1 : 0
			});
		}
		if (pathname === '/api/v1/knowledge/') {
			return json(route, 200, fixture.canAccessKb(user) ? fixture.kbSummary() : []);
		}

		// ---- File meta probe (permission-checked) ----
		if (method === 'GET' && pathname === `/api/v1/files/${FILE_ID}`) {
			fixture.counts.fileMetaGet += 1;
			if (!fixture.canAccessKb(user)) {
				fixture.counts.unauthorized += 1;
				return json(route, 403, { detail: 'No access to this file' });
			}
			return json(route, 200, fixture.fileObject());
		}

		// ---- Knowledge base / file reading ----
		if (method === 'GET' && pathname === `/api/v1/knowledge/${KB_ID}`) {
			fixture.counts.kbGet += 1;
			if (!fixture.canAccessKb(user)) {
				fixture.counts.unauthorized += 1;
				return json(route, 404, { detail: 'Knowledge not found' });
			}
			return json(route, 200, fixture.kbObject());
		}
		if (method === 'GET' && pathname === `/api/v1/knowledge/${KB_ID}/files/pending`) {
			if (!fixture.canAccessKb(user)) {
				fixture.counts.unauthorized += 1;
				return json(route, 403, { detail: 'Forbidden' });
			}
			return json(route, 200, []);
		}
		if (method === 'GET' && pathname === `/api/v1/knowledge/${KB_ID}/files`) {
			fixture.counts.fileListGet += 1;
			if (!fixture.canAccessKb(user)) {
				fixture.counts.unauthorized += 1;
				return json(route, 403, { detail: 'Forbidden' });
			}
			return json(route, 200, {
				items: [fixture.fileObject()],
				directories: [],
				breadcrumbs: [],
				total: 1
			});
		}
		if (method === 'GET' && pathname === `/api/v1/knowledge/${KB_ID}/documents/${FILE_ID}`) {
			fixture.counts.docGet += 1;
			if (!fixture.canAccessKb(user)) {
				fixture.counts.unauthorized += 1;
				return json(route, 403, { detail: 'Document access revoked' });
			}
			return json(route, 200, fixture.documentObject());
		}
		if (method === 'PUT' && pathname === `/api/v1/knowledge/${KB_ID}/documents/${FILE_ID}`) {
			fixture.counts.docSave += 1;
			if (!fixture.canAccessKb(user)) {
				fixture.counts.unauthorized += 1;
				return json(route, 403, { detail: 'Forbidden' });
			}
			const saved = fixture.documentObject();
			saved.content = typeof body?.content === 'string' ? body.content : saved.content;
			saved.version = 'v2';
			return json(route, 200, saved);
		}
		if (pathname === `/api/v1/reading-progress/file/${FILE_ID}`) {
			if (!fixture.canAccessKb(user)) {
				fixture.counts.unauthorized += 1;
				return json(route, 403, { detail: 'Forbidden' });
			}
			if (method === 'GET') {
				fixture.counts.progressGet += 1;
				return json(route, 200, { progress: 0.42, updated_at: 111 });
			}
			if (method === 'PUT') {
				fixture.counts.progressPut += 1;
				return json(route, 200, { progress: body?.progress ?? 0.42, updated_at: 222 });
			}
		}

		// ---- Notes ↔ knowledge APIs ----
		if (method === 'GET' && pathname === `/api/v1/notes/knowledge/${KB_ID}/linked-notes`) {
			fixture.counts.linkedNotesGet += 1;
			if (!user || !fixture.canAccessKb(user)) {
				fixture.counts.unauthorized += 1;
				return json(route, 403, { detail: 'Knowledge not accessible' });
			}
			return json(route, 200, fixture.linkedNotesFor(user));
		}
		if (method === 'GET' && pathname === '/api/v1/notes/search') {
			fixture.counts.noteSearch += 1;
			if (!user) return json(route, 401, { detail: 'Unauthorized' });
			const query = (url.searchParams.get('query') || '').trim().toLowerCase();
			const items = [...fixture.notes.values()]
				.filter((note) => normalizeNoteRecord(note, user.id).computedReadable)
				.filter((note) => !query || note.title.toLowerCase().includes(query))
				.map((note) => ({
					id: note.id,
					title: note.title,
					write_access: normalizeNoteRecord(note, user.id).computedWrite,
					updated_at: note.updatedAt ?? now * 1e9
				}));
			return json(route, 200, { items, total: items.length });
		}

		// ---- Notes CRUD (only explicit create; no update expected) ----
		if (method === 'POST' && pathname === '/api/v1/notes/create') {
			fixture.counts.create += 1;
			fixture.createPayloads.push(body);
			if (fixture.createDelayMs > 0) {
				await new Promise((resolve) => setTimeout(resolve, fixture.createDelayMs));
			}
			if (!user) return json(route, 401, { detail: 'Unauthorized' });
			fixture.createSeq += 1;
			const id = `note-created-${fixture.createSeq}`;
			const record = {
				id,
				title: typeof body?.title === 'string' && body.title.trim() ? body.title : 'New Note',
				ownerId: user.id,
				content: { html: '', md: '' },
				createdAt: now * 1e9,
				updatedAt: now * 1e9
			};
			fixture.notes.set(id, record);
			return json(route, 200, toNoteShape(record, user.id));
		}

		const linkMatch = pathname.match(/^\/api\/v1\/notes\/([^/]+)\/knowledge\/([^/]+)\/link$/);
		if (method === 'POST' && linkMatch) {
			const noteId = decodeURIComponent(linkMatch[1]);
			const knowledgeId = decodeURIComponent(linkMatch[2]);
			fixture.counts.link += 1;
			fixture.linkPayloads.push({ noteId, knowledgeId, user: user?.id ?? '', body });
			if (!user || !fixture.canAccessKb(user) || knowledgeId !== KB_ID) {
				fixture.counts.unauthorized += 1;
				return json(route, 403, { detail: '不能关联该知识库' });
			}
			const note = fixture.notes.get(noteId);
			if (!note || !normalizeNoteRecord(note, user.id).computedWrite) {
				return json(route, 403, { detail: '没有写入该笔记的权限' });
			}
			if (fixture.linkFailures > 0) {
				fixture.linkFailures -= 1;
				return json(route, 503, { detail: '关联服务暂时不可用，请稍后重试' });
			}
			fixture.linked.add(noteId);
			return json(route, 200, {
				ok: true,
				note_id: noteId,
				knowledge_id: knowledgeId,
				state: 'linked'
			});
		}

		const linksMatch = pathname.match(/^\/api\/v1\/notes\/([^/]+)\/knowledge\/links$/);
		if (method === 'GET' && linksMatch) {
			const noteId = decodeURIComponent(linksMatch[1]);
			fixture.counts.linkCheckGet += 1;
			if (!user) return json(route, 401, { detail: 'Unauthorized' });
			const note = fixture.notes.get(noteId);
			if (!note || !normalizeNoteRecord(note, user.id).computedReadable) {
				fixture.counts.unauthorized += 1;
				return json(route, 403, { detail: 'Note not accessible' });
			}
			return json(route, 200, fixture.noteLinksFor(note));
		}

		const chatsMatch = pathname.match(/^\/api\/v1\/notes\/([^/]+)\/chats$/);
		if (method === 'GET' && chatsMatch) return json(route, 200, []);

		const noteMatch = pathname.match(/^\/api\/v1\/notes\/([^/]+)$/);
		if (noteMatch) {
			const noteId = decodeURIComponent(noteMatch[1]);
			if (method === 'GET') {
				fixture.counts.noteGet += 1;
				if (!user) return json(route, 401, { detail: 'Unauthorized' });
				const note = fixture.notes.get(noteId);
				if (!note || !normalizeNoteRecord(note, user.id).computedReadable) {
					fixture.counts.unauthorized += 1;
					return json(route, 403, { detail: 'Note not found or access denied' });
				}
				return json(route, 200, toNoteShape(note, user.id));
			}
			if (method === 'POST' && pathname.endsWith('/update')) {
				// Note editor saves are not part of this flow; record for no-auto-write checks.
				return json(route, 200, {});
			}
		}
		if (method === 'POST' && /^\/api\/v1\/notes\/[^/]+\/(update|access\/update|folder|pin|tags|pages\/update|knowledge\/[^/]+\/sync)$/.test(pathname)) {
			return json(route, 200, { ok: true });
		}

		fixture.unmocked.push(`${method} ${pathname}${url.search}`);
		return json(route, 404, { detail: `not mocked: ${method} ${pathname}` });
	});
}

async function newFixtureContext(browser, fixture, options = {}) {
	const context = await browser.newContext({
		viewport: options.viewport || { width: 1280, height: 900 },
		isMobile: options.isMobile ?? false,
		hasTouch: options.hasTouch ?? false,
		locale: 'zh-CN'
	});
	await context.addInitScript(
		({ token, seed }) => {
			localStorage.setItem('token', token);
			localStorage.setItem('locale', 'zh-CN');
			if (seed) {
				for (const [key, value] of Object.entries(seed)) {
					localStorage.setItem(key, value);
				}
			}
		},
		{ token: options.token || USER_A.token, seed: options.seed || null }
	);
	await installRoutes(context, fixture);
	const page = await context.newPage();
	page.on('pageerror', (error) => {
		console.log(`[pageerror:${options.label || 'ctx'}]`, String(error).slice(0, 300));
	});
	return { context, page };
}

async function waitForFileViewer(page) {
	await page.locator('[data-testid="material-notes-trigger"]').waitFor({ state: 'visible', timeout: 30000 });
	await page.locator('.file-reader__toolbar').waitFor({ state: 'visible', timeout: 30000 });
	// Wait for markdown document library to load so editing/existing operations are available.
	await page.waitForFunction(
		() => /编辑原文|Edit source/.test(document.body.innerText),
		null,
		{ timeout: 30000 }
	);
}

async function waitForNotePage(page, noteId) {
	await page.waitForURL((url) => url.pathname === `/notes/${noteId}`, { timeout: 30000 });
	await page.locator('[data-testid="material-return-link"]').waitFor({ state: 'visible', timeout: 30000 });
}

async function waitForKnowledgeRoute(page) {
	await page.waitForURL((url) => url.pathname === `/workspace/knowledge/${KB_ID}`, { timeout: 30000 });
	await waitForFileViewer(page);
}

async function openPanel(page) {
	await page.locator('[data-testid="material-notes-trigger"]').click();
	await page.locator('[data-testid="material-notes-dialog"]').waitFor({ state: 'visible', timeout: 10000 });
	// Wait for the whole-KB list request to finish rendering.
	await page.waitForTimeout(400);
}

// Clicks a locator that must trigger a native confirm dialog, answers it, and returns
// the dialog message. Bounded wait so a missing dialog fails instead of hanging.
async function clickWithDialog(page, locator, { accept = false, timeout = 8000 } = {}) {
	let seen = false;
	let message = '';
	const handler = async (dialog) => {
		seen = true;
		message = dialog.message();
		if (accept) await dialog.accept().catch(() => {});
		else await dialog.dismiss().catch(() => {});
	};
	page.on('dialog', handler);
	let clickError = null;
	const pending = locator.click({ timeout }).catch((error) => {
		clickError = error;
	});
	const deadline = Date.now() + timeout;
	while (!seen && !clickError && Date.now() < deadline) {
		await page.waitForTimeout(50);
	}
	await pending;
	await page.waitForTimeout(150); // let the async dialog answer settle
	page.off('dialog', handler);
	if (clickError) throw clickError;
	return { seen, message };
}

async function closePanel(page) {
	if (await page.locator('[data-testid="material-notes-close"]').isVisible().catch(() => false)) {
		await page.locator('[data-testid="material-notes-close"]').click();
		await page.locator('[data-testid="material-notes-dialog"]').waitFor({ state: 'detached', timeout: 5000 });
	}
}

async function screenshot(page, name) {
	await mkdir(OUTPUT_DIR, { recursive: true });
	const filePath = path.join(OUTPUT_DIR, `${name}.png`);
	await page.screenshot({ path: filePath, fullPage: false });
	results.screenshots.push(filePath);
	return filePath;
}

const results = { origin: ORIGIN, checks: [], screenshots: [], measurements: {} };

function pass(label) {
	results.checks.push(label);
	console.log(`✓ ${label}`);
}

function relevantMutations(fixture) {
	return fixture.mutations.filter((entry) => {
		if (entry.path === '/api/v1/auths/update/timezone') return false;
		return true;
	});
}

// ---------------------------------------------------------------------------
// Scenario 1: desktop writable — create → return → reopen verified note; existing ops
// ---------------------------------------------------------------------------
async function scenarioDesktopCreateAndReturn(browser) {
	const fixture = createFixture();
	fixture.createDelayMs = 250; // allow double-click race test
	const { context, page } = await newFixtureContext(browser, fixture, { label: 'desktop' });
	try {
		await page.goto(`${ORIGIN}/workspace/knowledge/${KB_ID}?file=${FILE_ID}`, {
			waitUntil: 'domcontentloaded',
			timeout: 60000
		});
		await waitForKnowledgeRoute(page);

		// No automatic writes on reading the material.
		assert.equal(fixture.counts.create, 0, 'no auto note creation');
		assert.equal(fixture.counts.link, 0, 'no auto note linking');
		assert.equal(fixture.counts.docSave, 0, 'no auto document save');
		assert.equal(relevantMutations(fixture).length, 0, 'no mutating API before explicit action');

		// Toolbar layout & existing operations.
		const trigger = page.locator('[data-testid="material-notes-trigger"]');
		const layout = await page.evaluate(() => {
			const triggerEl = document.querySelector('[data-testid="material-notes-trigger"]');
			const toolbar = document.querySelector('.file-reader__toolbar');
			const actions = [...document.querySelectorAll('.file-reader__actions button')];
			const rect = triggerEl.getBoundingClientRect();
			const overlaps = actions
				.filter((el) => el !== triggerEl)
				.map((el) => ({ label: el.getAttribute('aria-label') || el.textContent.trim(), rect: el.getBoundingClientRect() }))
				.filter(({ rect: other }) =>
					!(rect.right <= other.left + 0.5 || rect.left >= other.right - 0.5 || rect.bottom <= other.top + 0.5 || rect.top >= other.bottom - 0.5)
				)
				.map(({ label }) => label);
			return {
				viewport: { width: window.innerWidth, height: window.innerHeight },
				scrollWidth: document.documentElement.scrollWidth,
				triggerRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height, right: rect.right, bottom: rect.bottom },
				overlaps,
				labelDisplay: getComputedStyle(triggerEl.querySelector('.qy-mn-trigger-label')).display,
				toolbarRect: toolbar ? toolbar.getBoundingClientRect().toJSON() : null,
				bodyText: document.body.innerText
			};
		});
		results.measurements.desktopToolbar = layout;
		assert.ok(layout.scrollWidth <= layout.viewport.width + 1, 'desktop has no horizontal overflow');
		assert.ok(layout.triggerRect.width > 0 && layout.triggerRect.height >= 28, 'desktop trigger visible');
		assert.ok(layout.triggerRect.right <= layout.viewport.width, 'desktop trigger within viewport');
		assert.deepEqual(layout.overlaps, [], 'desktop trigger does not overlap toolbar actions');
		assert.ok(layout.labelDisplay !== 'none', 'desktop trigger label visible');
		assert.ok(/全屏阅读|Full screen/.test(layout.bodyText), 'full screen action preserved');
		assert.ok(/编辑原文|Edit source/.test(layout.bodyText), 'edit source action preserved');
		await screenshot(page, 'desktop-file-toolbar');

		// Existing dropdown operations incl. 就此提问 must be preserved.
		await page.locator('[data-viewer-actions-trigger]').click();
		const askButton = page.locator('[data-testid="file-ask-material"]');
		await askButton.waitFor({ state: 'visible', timeout: 5000 });
		assert.ok(await askButton.isVisible(), '就此提问 menu item preserved');
		const menuText = await page.locator('[role="menu"], .reader-menu').first().innerText().catch(() => '');
		assert.ok(/下载|Download/.test(menuText), 'download action preserved in menu');
		await page.keyboard.press('Escape');
		await page.waitForTimeout(200);
		pass('desktop 工具栏保留全屏/编辑原文/就此提问/下载等操作，且无横向溢出或按钮重叠');

		// Open material notes panel.
		await openPanel(page);
		const dialog = page.locator('[data-testid="material-notes-dialog"]');
		assert.ok(await dialog.isVisible(), 'material notes dialog visible');
		// Wait for linked notes + probe.
		await page.locator('[data-testid="material-linked-note-note-linked-other"]').waitFor({ state: 'visible', timeout: 10000 });
		assert.equal(await page.locator('[data-testid="material-file-note"]').count(), 0, 'no file note before linking');
		const linkedSectionText = await dialog.innerText();
		assert.ok(linkedSectionText.includes('全知识库关联笔记'), 'whole-KB section labeled');
		assert.ok(linkedSectionText.includes('不可打开'), 'restricted linked note not offered as openable');
		assert.equal(await page.locator('[data-testid="material-linked-note-note-restricted"]').count(), 0, 'restricted link has no anchor');
		// File meta probe should happen because deep-link selected file had no meta.
		assert.ok(fixture.counts.fileMetaGet >= 1, 'file meta probed when panel opens from cold deep link');
		assert.equal(fixture.counts.create, 0, 'opening panel never auto-creates a note');
		assert.equal(fixture.counts.link, 0, 'opening panel never auto-links a note');

		// Default title must be neutral (never filename).
		const titleInput = page.locator('[data-testid="material-note-title-input"]');
		const defaultTitle = await titleInput.inputValue();
		assert.ok(defaultTitle && defaultTitle.trim(), 'default title present');
		assert.ok(!defaultTitle.includes(SOURCE_TITLE_FRAGMENT), 'default title does not include filename');
		await titleInput.fill('来源笔记甲');
		await screenshot(page, 'desktop-create-dialog');

		// Double click create: must produce exactly one creation.
		await page.evaluate(() => {
			const el = document.querySelector('[data-testid="material-create-note"]');
			el.click();
			el.click();
		});
		await waitForNotePage(page, 'note-created-1');
		assert.equal(fixture.counts.create, 1, 'duplicate click creates a single note');
		assert.equal(fixture.counts.link, 1, 'single link request after creation');
		const createPayload = fixture.createPayloads[0];
		assert.equal(createPayload.title, '来源笔记甲', 'create payload uses user-entered title');
		assert.equal(createPayload.data.content.md, '', 'create payload sends blank md body');
		assert.equal(createPayload.data.content.html, '', 'create payload sends blank html body');
		assert.equal(createPayload.data.content.json, null, 'create payload sends null json body');
		assert.equal(createPayload.meta, null, 'create payload sends no shared metadata');
		assert.ok(!JSON.stringify(createPayload).includes(SOURCE_TITLE_FRAGMENT), 'create payload never contains filename');
		assert.deepEqual(
			{ noteId: fixture.linkPayloads[0].noteId, knowledgeId: fixture.linkPayloads[0].knowledgeId },
			{ noteId: 'note-created-1', knowledgeId: KB_ID },
			'link request targets created note + current KB'
		);
		assert.equal(fixture.linkPayloads[0].body, null, 'link request sends no note body/title/meta');

		// Note page: URL only ids, return link points to exact file, filename only from own local map.
		const noteUrl = new URL(page.url());
		assert.equal(noteUrl.searchParams.get('qy_from'), 'material');
		assert.equal(noteUrl.searchParams.get('qy_knowledge'), KB_ID);
		assert.equal(noteUrl.searchParams.get('qy_file'), FILE_ID);
		assert.ok(!page.url().includes(encodeURIComponent(SOURCE_TITLE_FRAGMENT)), 'note URL has no filename');
		const returnLink = page.locator('[data-testid="material-return-link"]');
		assert.equal(await returnLink.getAttribute('href'), `/workspace/knowledge/${KB_ID}?file=${FILE_ID}`, 'return link targets exact file id');
		assert.ok((await returnLink.innerText()).includes(SOURCE_TITLE_FRAGMENT), 'return label uses own-account local name');
		await screenshot(page, 'desktop-note-with-return');

		// Return to exact material; permission check + reading progress re-requested.
		const beforeReturn = {
			kbGet: fixture.counts.kbGet,
			docGet: fixture.counts.docGet,
			progressGet: fixture.counts.progressGet
		};
		await returnLink.click();
		await waitForKnowledgeRoute(page);
		assert.equal(new URL(page.url()).searchParams.get('file'), FILE_ID, 'returned URL has actual file id');
		assert.ok(fixture.counts.kbGet > beforeReturn.kbGet, 'return re-checks knowledge access');
		assert.ok(fixture.counts.docGet > beforeReturn.docGet, 'return re-checks document access');
		assert.ok(fixture.counts.progressGet > beforeReturn.progressGet, 'return reuses reading progress lookup');
		assert.equal(fixture.counts.docSave, 0, 'returning/reading never saves document');
		await page.waitForTimeout(500);
		assert.ok((await page.locator('body').innerText()).includes('继续阅读内容'), 'returned file content rendered');

		// Next open of same file panel: verified file note card opens the same note.
		await openPanel(page);
		const fileNoteCard = page.locator('[data-testid="material-file-note"]');
		await fileNoteCard.waitFor({ state: 'visible', timeout: 10000 });
		assert.ok(fixture.counts.linkCheckGet >= 1, 'file note association verified through server links API');
		const openFileNote = page.locator('[data-testid="material-open-file-note"]');
		const fileNoteHref = await openFileNote.getAttribute('href');
		assert.ok(fileNoteHref.startsWith('/notes/note-created-1?'), 'file note opens same created note');
		assert.ok(!decodeURIComponent(fileNoteHref).includes(SOURCE_TITLE_FRAGMENT), 'file note href has no filename');
		await openFileNote.click();
		await waitForNotePage(page, 'note-created-1');
		pass('桌面可写流程：新建来源笔记（空正文/中性标题/无文件名）→ 关联 → 返回精确 file id 并重查权限、沿用阅读进度；重复点击只创建一次');

		// Return again and link an existing writable note from picker.
		await page.locator('[data-testid="material-return-link"]').click();
		await waitForKnowledgeRoute(page);
		await openPanel(page);
		await page.locator('[data-testid="material-notes-tab-existing"]').click();
		await page.locator('[data-testid="material-note-option-note-existing"]').waitFor({ state: 'visible', timeout: 10000 });
		assert.equal(await page.locator('[data-testid="material-note-option-note-readonly"]').count(), 0, 'read-only note not offered for linking');
		const pickerText = await page.locator('[data-testid="material-notes-dialog"]').innerText();
		assert.ok(pickerText.includes('已关联知识库'), 'picker badges already-linked notes');
		await page.locator('[data-testid="material-note-option-note-existing"]').check();
		await page.locator('[data-testid="material-link-note"]').click();
		await waitForNotePage(page, 'note-existing');
		const linkCall = fixture.linkPayloads.at(-1);
		assert.deepEqual(
			{ noteId: linkCall.noteId, knowledgeId: linkCall.knowledgeId, body: linkCall.body },
			{ noteId: 'note-existing', knowledgeId: KB_ID, body: null },
			'link existing sends only link request'
		);
		assert.ok(!decodeURIComponent(page.url()).includes(SOURCE_TITLE_FRAGMENT), 'existing note URL has no filename');
		await page.locator('[data-testid="material-return-link"]').click();
		await waitForKnowledgeRoute(page);
		pass('关联已有笔记：仅列出可写笔记、发送真实关联请求、无正文/元数据写入，并可返回精确文件');

		// Existing "ask material" action still initiates its handoff.
		await page.locator('[data-viewer-actions-trigger]').click();
		await page.locator('[data-testid="file-ask-material"]').click();
		await page.waitForFunction(
			() => {
				const url = new URL(location.href);
				return location.hash.includes('qy-ask-file=') || url.searchParams.get('chat') === '1';
			},
			null,
			{ timeout: 10000 }
		).catch(() => {});
		await page.waitForTimeout(400);
		const afterAsk = page.url();
		assert.ok(
			afterAsk.includes('#qy-ask-file=') || afterAsk.includes('chat=1'),
			`就此提问 still navigates with material handoff (${afterAsk})`
		);
		pass('就此提问入口仍可用并触发原资料提问跳转');
	} finally {
		await context.close();
	}
}

// ---------------------------------------------------------------------------
// Scenario 2: partial failure (create ok, link fails) + retry; no fake file association
// ---------------------------------------------------------------------------
async function scenarioPartialFailure(browser) {
	const fixture = createFixture();
	fixture.linkFailures = 1;
	const { context, page } = await newFixtureContext(browser, fixture, { label: 'partial' });
	try {
		await page.goto(`${ORIGIN}/workspace/knowledge/${KB_ID}?file=${FILE_ID}`, {
			waitUntil: 'domcontentloaded',
			timeout: 60000
		});
		await waitForKnowledgeRoute(page);
		await openPanel(page);
		await page.locator('[data-testid="material-note-title-input"]').fill('部分失败笔记');
		await page.locator('[data-testid="material-create-note"]').click();
		const warning = page.locator('.qy-mn-warning[role="alert"]');
		await warning.waitFor({ state: 'visible', timeout: 10000 });
		const warningText = await warning.innerText();
		assert.ok(warningText.includes('部分失败笔记') && /未能关联|could not be linked/.test(warningText), 'warning explains partial failure');
		assert.equal(new URL(page.url()).pathname, `/workspace/knowledge/${KB_ID}`, 'stays on material page on link failure');
		assert.equal(fixture.counts.create, 1, 'created once');
		assert.equal(fixture.counts.link, 1, 'link attempted once');
		const fileNoteMap = await page.evaluate((uid) => localStorage.getItem(`owui:material-file-note:v1:${encodeURIComponent(uid)}`), USER_A.id);
		assert.ok(!fileNoteMap || !fileNoteMap.includes('note-created-1'), 'failed link does not store file→note association');
		const createButton = page.locator('[data-testid="material-create-note"]');
		assert.ok(await createButton.isDisabled(), 'create disabled while unlinked note pending');
		// Retry link succeeds without creating a second note.
		await page.locator('[data-testid="material-retry-created-note"]').click();
		await waitForNotePage(page, 'note-created-1');
		assert.equal(fixture.counts.create, 1, 'retry does not create another note');
		assert.equal(fixture.counts.link, 2, 'retry performs second link call');
		const stored = await page.evaluate((uid) => localStorage.getItem(`owui:material-file-note:v1:${encodeURIComponent(uid)}`), USER_A.id);
		assert.ok(stored && stored.includes('note-created-1'), 'successful retry stores file association');
		pass('部分失败：创建成功但关联失败时如实提示、不伪造文件关联、禁用重复创建，重试成功后关联同一笔记');
	} finally {
		await context.close();
	}
}

// ---------------------------------------------------------------------------
// Scenario 3: old draft protection
// ---------------------------------------------------------------------------
async function scenarioDraftProtection(browser) {
	const fixture = createFixture();
	const { context, page } = await newFixtureContext(browser, fixture, { label: 'draft' });
	try {
		await page.goto(`${ORIGIN}/workspace/knowledge/${KB_ID}?file=${FILE_ID}`, {
			waitUntil: 'domcontentloaded',
			timeout: 60000
		});
		await waitForKnowledgeRoute(page);
		await page.getByRole('button', { name: /编辑原文|Edit source/ }).click();
		const textarea = page.locator('.knowledge-doc-editor__textarea');
		await textarea.waitFor({ state: 'visible', timeout: 10000 });
		const original = await textarea.inputValue();
		const draftValue = `${original}\n\n本页未保存草稿-${'DRAFT'.repeat(4)}`;
		await textarea.fill(draftValue);
		assert.equal(fixture.counts.docSave, 0, 'typing draft does not auto-save');
		assert.equal(relevantMutations(fixture).length, 0, 'draft typing performs no API writes');

		await openPanel(page);
		await page.locator('[data-testid="material-note-title-input"]').fill('草稿保护笔记');

		// Dismiss the discard confirm → stays on page, draft preserved, no note created.
		const dismissed = await clickWithDialog(page, page.locator('[data-testid="material-create-note"]'));
		await page.waitForTimeout(300);
		assert.ok(/草稿|unsaved/i.test(dismissed.message), `discard confirm shown (${dismissed.message})`);
		assert.equal(new URL(page.url()).pathname, `/workspace/knowledge/${KB_ID}`, 'cancel keeps material page');
		assert.equal(fixture.counts.create, 0, 'cancel creates no note');
		await page.locator('[data-testid="material-notes-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
		assert.equal(await textarea.inputValue(), draftValue, 'draft preserved after cancel');
		assert.equal(fixture.counts.docSave, 0, 'no save happened');

		// Opening a linked note anchor while dirty also asks for confirmation and preserves the draft on cancel.
		const anchor = page.locator('[data-testid="material-linked-note-note-linked-other"]');
		const anchorDismissed = await clickWithDialog(page, anchor);
		await page.waitForTimeout(200);
		assert.ok(anchorDismissed.seen, 'opening note link asks for confirmation');
		assert.ok(/草稿|unsaved/i.test(anchorDismissed.message), 'opening note link also confirms draft discard');
		assert.equal(new URL(page.url()).pathname, `/workspace/knowledge/${KB_ID}`, 'cancelled note link keeps material page');
		assert.equal(await textarea.inputValue(), draftValue, 'draft preserved after cancelling note link');
		assert.equal(fixture.counts.create, 0, 'opening link creates no note');

		// Accept the confirm → navigates to note; create payload remains blank and excludes draft text.
		const accepted = await clickWithDialog(page, page.locator('[data-testid="material-create-note"]'), {
			accept: true
		});
		await waitForNotePage(page, 'note-created-1');
		assert.ok(/草稿|unsaved/i.test(accepted.message), 'second attempt also confirms discard');
		assert.equal(fixture.counts.create, 1, 'confirmed create runs once');
		const payload = fixture.createPayloads[0];
		assert.ok(!JSON.stringify(payload).includes('本页未保存草稿'), 'draft text never sent in create payload');
		assert.ok(!JSON.stringify(payload).includes('DRAFT'), 'draft text never sent in create payload (marker)');
		assert.equal(fixture.counts.docSave, 0, 'opening note never auto-saves or discards via API');
		const sentDraft = fixture.mutations.some((entry) => JSON.stringify(entry.body ?? '').includes('本页未保存草稿'));
		assert.equal(sentDraft, false, 'no mutation ever uploaded the draft');
		pass('旧草稿保护：未保存草稿时新建/打开笔记需确认；取消保留草稿、不创建；确认后只创建空笔记，草稿不上传');
	} finally {
		await context.close();
	}
}

// ---------------------------------------------------------------------------
// Scenario 4: cross-account isolation & return permission re-check & revoked link
// ---------------------------------------------------------------------------
async function scenarioCrossAccountAndRevoked(browser) {
	const fixture = createFixture();
	// Pre-seed a return map belonging to user-a in the same browser storage.
	const seededSeed = {
		[`owui:material-note-return:v1:${encodeURIComponent(USER_A.id)}`]: JSON.stringify({
			'note-shared': {
				knowledgeId: KB_ID,
				fileId: FILE_ID,
				fileName: FILE_NAME,
				updatedAt: now * 1000
			}
		}),
		[`owui:material-file-note:v1:${encodeURIComponent(USER_A.id)}`]: JSON.stringify({
			[`${encodeURIComponent(KB_ID)}:${encodeURIComponent(FILE_ID)}`]: {
				knowledgeId: KB_ID,
				fileId: FILE_ID,
				noteId: 'note-created-1',
				updatedAt: now * 1000
			}
		})
	};
	const { context, page } = await newFixtureContext(browser, fixture, {
		label: 'user-b',
		token: USER_B.token,
		seed: seededSeed
	});
	try {
		// Hand-crafted URL: carries source ids + a legacy filename param that must be ignored.
		const crafted = `${ORIGIN}/notes/note-shared?qy_from=material&qy_knowledge=${KB_ID}&qy_file=${FILE_ID}&qy_file_name=${encodeURIComponent(FILE_NAME)}`;
		await page.goto(crafted, { waitUntil: 'domcontentloaded', timeout: 60000 });
		await page.locator('[data-testid="material-return-link"]').waitFor({ state: 'visible', timeout: 30000 });
		const returnLink = page.locator('[data-testid="material-return-link"]');
		const href = await returnLink.getAttribute('href');
		assert.equal(href, `/workspace/knowledge/${KB_ID}?file=${FILE_ID}`, 'return href carries only ids');
		const linkText = await returnLink.innerText();
		const linkTitle = (await returnLink.getAttribute('title')) || '';
		assert.ok(!linkText.includes(SOURCE_TITLE_FRAGMENT), 'other account does not see source filename in return link');
		assert.ok(!linkTitle.includes(SOURCE_TITLE_FRAGMENT), 'other account does not see source filename in title');
		assert.ok(!href.includes(encodeURIComponent(FILE_NAME)), 'return href has no filename param');
		// Local map for user-a is present but must not be read by user-b.
		const userBMap = await page.evaluate((uid) => localStorage.getItem(`owui:material-note-return:v1:${encodeURIComponent(uid)}`), USER_B.id);
		assert.equal(userBMap, null, 'user-b has no local return map');

		const beforeUnauthorized = fixture.counts.unauthorized;
		await returnLink.click();
		await page.waitForURL((url) => url.pathname === `/workspace/knowledge` || url.pathname.startsWith(`/workspace/knowledge/`), { timeout: 30000 });
		await page.waitForTimeout(1500);
		assert.ok(fixture.counts.unauthorized > beforeUnauthorized, 'return triggers server permission check denial');
		assert.equal(fixture.counts.docGet, 0, 'other account never loads document content');
		assert.equal(fixture.counts.fileMetaGet, 0, 'other account never loads file metadata');
		assert.equal(fixture.counts.fileListGet, 0, 'other account never loads file list');
		assert.ok(!page.url().includes(`${KB_ID}?file=${FILE_ID}`), 'denied file route is not retained');
		const bodyText = await page.locator('body').innerText();
		assert.ok(!bodyText.includes(SOURCE_TITLE_FRAGMENT), 'denied page shows no source filename or file content');
		assert.ok(!bodyText.includes('这是本地合成正文'), 'denied page shows no document content');
		pass('跨账号隔离：另一账号使用伪造文件名参数不泄漏来源名/本地映射；点击返回重新受权限检查并拒绝加载文件');

		// Same browser: user-a local file note candidate exists, but user-b opening material panel must not see it.
		// First verify user-a revoked link scenario in a fresh context.
	} finally {
		await context.close();
	}

	// Revoked file-note association shown only after server link verification.
	const fixture2 = createFixture();
	const revokedNote = fixture2.notes.get('note-existing');
	revokedNote.linkBlocked = true;
	fixture2.linked.add('note-existing');
	const seededB = {
		[`owui:material-file-note:v1:${encodeURIComponent(USER_A.id)}`]: JSON.stringify({
			[`${encodeURIComponent(KB_ID)}:${encodeURIComponent(FILE_ID)}`]: {
				knowledgeId: KB_ID,
				fileId: FILE_ID,
				noteId: 'note-existing',
				updatedAt: now * 1000
			}
		})
	};
	const second = await newFixtureContext(browser, fixture2, { label: 'revoked', seed: seededB });
	try {
		await second.page.goto(`${ORIGIN}/workspace/knowledge/${KB_ID}?file=${FILE_ID}`, {
			waitUntil: 'domcontentloaded',
			timeout: 60000
		});
		await waitForKnowledgeRoute(second.page);
		await openPanel(second.page);
		await second.page.waitForTimeout(800);
		assert.ok(fixture2.counts.linkCheckGet >= 1, 'local file-note candidate verified with server');
		assert.equal(await second.page.locator('[data-testid="material-file-note"]').count(), 0, 'revoked/mismatched link not presented as file association');
		const text = await second.page.locator('[data-testid="material-notes-dialog"]').innerText();
		assert.ok(text.includes('不可打开') || !text.includes('打开笔记'), 'no openable association shown for revoked link');
		pass('关联撤销校验：本地候选仍会经服务端 links 接口核对，权限不匹配时不显示为当前文件关联');
	} finally {
		await second.context.close();
	}
}

// ---------------------------------------------------------------------------
// Scenario 5: mobile 375 layout + flow
// ---------------------------------------------------------------------------
async function scenarioMobile(browser) {
	const fixture = createFixture();
	const { context, page } = await newFixtureContext(browser, fixture, {
		label: 'mobile',
		viewport: { width: 375, height: 812 },
		isMobile: true,
		hasTouch: true
	});
	try {
		await page.goto(`${ORIGIN}/workspace/knowledge/${KB_ID}?file=${FILE_ID}`, {
			waitUntil: 'domcontentloaded',
			timeout: 60000
		});
		await waitForKnowledgeRoute(page);
		const toolbar = await page.evaluate(() => {
			const trigger = document.querySelector('[data-testid="material-notes-trigger"]');
			const rect = trigger.getBoundingClientRect();
			const toolbarEl = document.querySelector('.file-reader__toolbar');
			const actionButtons = [...document.querySelectorAll('.file-reader__actions button')]
				.filter((el) => el !== trigger)
				.map((el) => ({
					label: el.getAttribute('aria-label') || el.textContent.trim(),
					rect: el.getBoundingClientRect().toJSON()
				}));
			const overlaps = actionButtons
				.filter(({ rect: other }) =>
					!(rect.right <= other.left + 0.5 || rect.left >= other.right - 0.5 || rect.bottom <= other.top + 0.5 || rect.top >= other.bottom - 0.5)
				)
				.map(({ label }) => label);
			return {
				innerWidth: window.innerWidth,
				scrollWidth: document.documentElement.scrollWidth,
				triggerRect: rect.toJSON(),
				labelDisplay: getComputedStyle(trigger.querySelector('.qy-mn-trigger-label')).display,
				overlaps,
				toolbarRect: toolbarEl ? toolbarEl.getBoundingClientRect().toJSON() : null,
				actionsHeight: actionButtons.length
					? Math.max(...actionButtons.map((b) => b.rect.bottom)) - Math.min(...actionButtons.map((b) => b.rect.top))
					: 0,
				actionsScrollWidth: document.querySelector('.file-reader__actions')?.scrollWidth,
				actionsClientWidth: document.querySelector('.file-reader__actions')?.clientWidth
			};
		});
		results.measurements.mobileToolbar = toolbar;
		assert.ok(toolbar.scrollWidth <= toolbar.innerWidth + 1, 'mobile has no page horizontal overflow');
		assert.notEqual(toolbar.labelDisplay, 'none', 'mobile trigger keeps its readable label');
		assert.ok(toolbar.triggerRect.width >= 36 && toolbar.triggerRect.height >= 36, 'mobile trigger is touch-sized');
		assert.ok(toolbar.triggerRect.left >= 0 && toolbar.triggerRect.right <= toolbar.innerWidth + 0.5, 'mobile trigger inside viewport');
		assert.deepEqual(toolbar.overlaps, [], 'mobile trigger does not overlap toolbar actions');
		assert.ok(
			(toolbar.actionsScrollWidth ?? 0) <= (toolbar.actionsClientWidth ?? 0) + 1,
			'mobile actions row fits without clipping'
		);
		assert.ok(toolbar.toolbarRect.height < 130, `mobile toolbar stays compact (${toolbar.toolbarRect.height}px)`);
		await screenshot(page, 'mobile-file-toolbar');

		// Existing mobile action surface preserved: back, fullscreen, mobile attachments/history and ask-material.
		await page.locator('[data-viewer-actions-trigger]').click();
		await page.locator('[data-testid="file-ask-material"]').waitFor({ state: 'visible', timeout: 5000 });
		assert.ok(await page.locator('[data-mobile-doc-panels]').isVisible(), 'mobile attachments/history entry preserved');
		const menuText = await page.locator('.reader-menu').first().innerText();
		assert.ok(/就此提问|Ask about this material/.test(menuText), '移动端仍保留就此提问');
		await page.keyboard.press('Escape');
		await page.waitForTimeout(200);

		await openPanel(page);
		await page.locator('[data-testid="material-linked-note-note-linked-other"]').waitFor({ state: 'visible', timeout: 10000 });
		const sheet = await page.evaluate(() => {
			const panel = document.querySelector('[data-testid="material-notes-dialog"]');
			const rect = panel.getBoundingClientRect();
			return {
				rect: rect.toJSON(),
				viewport: { width: window.innerWidth, height: window.innerHeight },
				panelScrollWidth: panel.scrollWidth,
				panelClientWidth: panel.clientWidth,
				bodyScrollWidth: document.body.scrollWidth,
				innerWidth: window.innerWidth
			};
		});
		results.measurements.mobileSheet = sheet;
		assert.ok(sheet.rect.width <= sheet.viewport.width + 0.5, 'mobile sheet fits viewport width');
		assert.ok(sheet.rect.left >= -0.5 && sheet.rect.right <= sheet.viewport.width + 0.5, 'mobile sheet inside viewport');
		assert.ok(Math.abs(sheet.rect.bottom - sheet.viewport.height) <= 2, 'mobile sheet anchored to bottom');
		assert.ok(sheet.panelScrollWidth <= sheet.panelClientWidth + 1, 'mobile sheet has no horizontal overflow');
		assert.ok(sheet.bodyScrollWidth <= sheet.innerWidth + 1, 'no body horizontal overflow with sheet open');
		await screenshot(page, 'mobile-dialog-sheet');

		await page.locator('[data-testid="material-note-title-input"]').fill('移动笔记');
		await page.locator('[data-testid="material-create-note"]').click();
		await waitForNotePage(page, 'note-created-1');
		const mobileNoteMetrics = await page.evaluate(() => {
			const link = document.querySelector('[data-testid="material-return-link"]');
			const rect = link.getBoundingClientRect();
			return {
				rect: rect.toJSON(),
				innerWidth: window.innerWidth,
				scrollWidth: document.documentElement.scrollWidth,
				text: link.innerText
			};
		});
		results.measurements.mobileNote = mobileNoteMetrics;
		assert.ok(mobileNoteMetrics.rect.left >= 0 && mobileNoteMetrics.rect.right <= mobileNoteMetrics.innerWidth + 0.5, 'mobile return link inside viewport');
		assert.ok(mobileNoteMetrics.scrollWidth <= mobileNoteMetrics.innerWidth + 1, 'mobile note page no horizontal overflow');
		await screenshot(page, 'mobile-note-return');

		await page.locator('[data-testid="material-return-link"]').click();
		await waitForKnowledgeRoute(page);
		assert.equal(new URL(page.url()).searchParams.get('file'), FILE_ID, 'mobile return opens exact file id');
		await openPanel(page);
		await page.locator('[data-testid="material-file-note"]').waitFor({ state: 'visible', timeout: 10000 });
		assert.ok(await page.locator('[data-testid="material-open-file-note"]').isVisible(), 'mobile shows verified file note link');
		await screenshot(page, 'mobile-file-note-reopen');
		pass('移动 375：工具栏紧凑无溢出、保留原有菜单操作、底部弹层与笔记页适配，文件→新建/打开→返回精确 file id 正常');
	} finally {
		await context.close();
	}
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------
const browser = await chromium.launch({
	executablePath: CHROME,
	headless: true,
	args: ['--no-sandbox', '--disable-dev-shm-usage']
});

try {
	const scenarios = [
		['desktop-create-return', scenarioDesktopCreateAndReturn],
		['partial-failure', scenarioPartialFailure],
		['draft-protection', scenarioDraftProtection],
		['cross-account-revoked', scenarioCrossAccountAndRevoked],
		['mobile-375', scenarioMobile]
	];
	for (const [name, run] of scenarios) {
		if (process.env.MATERIAL_NOTES_ONLY && !name.includes(process.env.MATERIAL_NOTES_ONLY)) continue;
		console.log(`\n— ${name} —`);
		await run(browser);
	}
	await mkdir(OUTPUT_DIR, { recursive: true });
	await writeFile(path.join(OUTPUT_DIR, 'results.json'), JSON.stringify(results, null, 2));
	console.log(`\n全部回归通过：${results.checks.length} 项检查，截图在 ${OUTPUT_DIR}`);
} finally {
	await browser.close();
}
