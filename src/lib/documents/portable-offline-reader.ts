export const PORTABLE_OFFLINE_INDEX_PATH = 'index.html';

export type PortableOfflineEntryKind = 'document' | 'file' | 'attachment';

export type PortableOfflineEntry = {
	kind: PortableOfflineEntryKind;
	file_id: string;
	title: string;
	/** Archive-relative path that can be opened from index.html. */
	path: string;
	/** Knowledge-base hierarchy shown in the directory tree. */
	display_path: string;
	source?: string;
	version?: string | number | null;
	index_state?: string | null;
	size?: number;
	content_type?: string | null;
};

export type PortableOfflineReaderData = {
	knowledgeName: string;
	exportedAt: string;
	entries: PortableOfflineEntry[];
};

const escapeJsonForHtmlScript = (value: unknown): string =>
	JSON.stringify(value)
		.replace(/</g, '\\u003c')
		.replace(/>/g, '\\u003e')
		.replace(/&/g, '\\u0026')
		.replace(/\u2028/g, '\\u2028')
		.replace(/\u2029/g, '\\u2029');

const READER_CSS = String.raw`
:root {
	color-scheme: light dark;
	--bg: #f7f3ec;
	--panel: #fffdf8;
	--panel-soft: #f1ebe0;
	--ink: #1f1a14;
	--muted: #62594d;
	--border: #d9cfbf;
	--accent: #7c3a12;
	--accent-soft: #f4e3d2;
	--code-bg: #f0e9dc;
	--shadow: 0 8px 30px rgb(40 28 12 / 0.12);
}
@media (prefers-color-scheme: dark) {
	:root {
		--bg: #141210;
		--panel: #1d1915;
		--panel-soft: #26211b;
		--ink: #f4eee4;
		--muted: #b9ad9c;
		--border: #3a3228;
		--accent: #f2b88a;
		--accent-soft: #33251a;
		--code-bg: #27221c;
		--shadow: 0 8px 30px rgb(0 0 0 / 0.35);
	}
}
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body {
	background: var(--bg);
	color: var(--ink);
	font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
	line-height: 1.6;
	-webkit-text-size-adjust: 100%;
}
[hidden] { display: none !important; }
.topbar {
	position: sticky;
	top: 0;
	z-index: 30;
	display: flex;
	align-items: center;
	gap: 10px;
	min-height: 56px;
	padding: 8px 14px;
	background: var(--panel);
	border-bottom: 1px solid var(--border);
}
.menu-toggle, .close-sidebar {
	min-height: 38px;
	min-width: 38px;
	border: 1px solid var(--border);
	border-radius: 8px;
	background: var(--panel-soft);
	color: var(--ink);
	font: inherit;
	font-size: 14px;
	cursor: pointer;
}
.menu-toggle { display: none; }
.kb-title {
	flex: 0 1 auto;
	min-width: 0;
	margin: 0;
	font-size: 17px;
	font-weight: 700;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.search-box {
	display: flex;
	align-items: center;
	flex: 1 1 220px;
	min-width: 0;
	margin-left: auto;
}
.search-box input {
	width: 100%;
	min-height: 38px;
	padding: 6px 12px;
	border: 1px solid var(--border);
	border-radius: 9px;
	background: var(--bg);
	color: var(--ink);
	font: inherit;
	font-size: 14px;
}
.search-box input:focus-visible, .menu-toggle:focus-visible, .close-sidebar:focus-visible,
.folder-toggle:focus-visible, .entry:focus-visible, .open-original:focus-visible {
	outline: 2px solid var(--accent);
	outline-offset: 2px;
}
.layout {
	display: flex;
	min-height: calc(100% - 56px);
}
.sidebar {
	flex: 0 0 310px;
	width: 310px;
	max-height: calc(100vh - 56px);
	position: sticky;
	top: 56px;
	overflow-y: auto;
	padding: 12px 10px 24px;
	background: var(--panel);
	border-right: 1px solid var(--border);
}
.sidebar-head {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 8px;
	padding: 2px 6px 10px;
	font-size: 13px;
	font-weight: 700;
	color: var(--muted);
}
.close-sidebar { display: none; }
.tree-list, .search-list {
	list-style: none;
	margin: 0;
	padding: 0;
}
.tree-list .tree-list { padding-left: 14px; }
.tree-folder.collapsed > .folder-children { display: none; }
.folder-toggle {
	display: flex;
	align-items: center;
	gap: 5px;
	width: 100%;
	min-height: 32px;
	padding: 4px 6px;
	border: 0;
	border-radius: 7px;
	background: transparent;
	color: var(--ink);
	font: inherit;
	font-size: 14px;
	font-weight: 600;
	text-align: left;
	cursor: pointer;
}
.folder-toggle:hover, .entry:hover, .entry:focus-visible { background: var(--accent-soft); }
.folder-arrow { width: 1em; color: var(--muted); flex: 0 0 auto; }
.folder-name, .entry-name { min-width: 0; overflow-wrap: anywhere; }
.entry {
	display: flex;
	align-items: flex-start;
	gap: 7px;
	width: 100%;
	min-height: 34px;
	padding: 6px 8px;
	border: 0;
	border-radius: 7px;
	background: transparent;
	color: var(--ink);
	font: inherit;
	font-size: 14px;
	text-align: left;
	text-decoration: none;
	cursor: pointer;
}
.entry-badge {
	flex: 0 0 auto;
	margin-top: 1px;
	padding: 0 5px;
	border-radius: 5px;
	background: var(--panel-soft);
	color: var(--muted);
	font-size: 11px;
	font-weight: 700;
	line-height: 1.6;
}
.entry-doc .entry-badge { background: var(--accent-soft); color: var(--accent); }
.search-summary, .empty-note {
	margin: 4px 6px 10px;
	font-size: 13px;
	color: var(--muted);
}
.search-item { margin-bottom: 8px; }
.search-path {
	display: block;
	margin: 0 8px 4px 24px;
	color: var(--muted);
	font-size: 12px;
	overflow-wrap: anywhere;
}
.main {
	flex: 1 1 auto;
	min-width: 0;
	padding: 24px clamp(16px, 4vw, 48px) 64px;
}
.empty-state {
	max-width: 620px;
	margin: 12vh auto 0;
	padding: 24px;
	border: 1px solid var(--border);
	border-radius: 14px;
	background: var(--panel);
	box-shadow: var(--shadow);
}
.empty-state h2 { margin: 0 0 8px; font-size: 20px; }
.empty-state p { margin: 6px 0; color: var(--muted); }
.doc-reader { max-width: 860px; margin: 0 auto; }
.doc-bar {
	display: flex;
	flex-wrap: wrap;
	align-items: flex-start;
	justify-content: space-between;
	gap: 12px;
	margin-bottom: 18px;
	padding-bottom: 14px;
	border-bottom: 1px solid var(--border);
}
.doc-title { margin: 0; font-size: 22px; line-height: 1.35; overflow-wrap: anywhere; }
.doc-path { margin: 4px 0 0; color: var(--muted); font-size: 13px; overflow-wrap: anywhere; }
.open-original {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	min-height: 38px;
	padding: 6px 12px;
	border: 1px solid var(--border);
	border-radius: 8px;
	background: var(--panel);
	color: var(--accent);
	font-size: 14px;
	font-weight: 600;
	text-decoration: none;
	white-space: nowrap;
}
.open-original:hover { background: var(--accent-soft); }
.markdown { overflow-wrap: anywhere; }
.markdown h1, .markdown h2, .markdown h3, .markdown h4, .markdown h5, .markdown h6 {
	margin: 1.35em 0 0.55em;
	line-height: 1.35;
}
.markdown h1 { font-size: 1.75em; }
.markdown h2 { font-size: 1.45em; }
.markdown h3 { font-size: 1.22em; }
.markdown p { margin: 0.75em 0; }
.markdown ul, .markdown ol { margin: 0.7em 0; padding-left: 1.6em; }
.markdown li { margin: 0.25em 0; }
.markdown blockquote {
	margin: 0.8em 0;
	padding: 0.2em 0.9em;
	border-left: 3px solid var(--border);
	color: var(--muted);
}
.markdown hr { border: 0; border-top: 1px solid var(--border); margin: 1.4em 0; }
.markdown code {
	padding: 0.12em 0.35em;
	border-radius: 5px;
	background: var(--code-bg);
	font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
	font-size: 0.92em;
}
.markdown pre {
	overflow-x: auto;
	padding: 12px 14px;
	border: 1px solid var(--border);
	border-radius: 9px;
	background: var(--code-bg);
	line-height: 1.5;
}
.markdown pre code { padding: 0; background: transparent; font-size: 13px; }
.markdown img.markdown-image {
	display: block;
	max-width: 100%;
	height: auto;
	margin: 12px 0;
	border-radius: 8px;
	border: 1px solid var(--border);
	background: var(--panel);
}
.image-placeholder, .external-link, .unresolved-link, .anchor-link {
	display: inline-block;
	padding: 3px 7px;
	border: 1px dashed var(--border);
	border-radius: 6px;
	background: var(--panel-soft);
	color: var(--muted);
	font-size: 0.92em;
}
.local-link { color: var(--accent); text-decoration: underline; text-underline-offset: 2px; }
.scrim {
	position: fixed;
	inset: 0;
	z-index: 25;
	background: rgb(0 0 0 / 0.35);
}
@media (max-width: 800px) {
	.topbar { flex-wrap: wrap; }
	.menu-toggle { display: inline-flex; align-items: center; justify-content: center; }
	.kb-title { flex: 1 1 auto; font-size: 16px; }
	.search-box { flex: 1 1 100%; margin-left: 0; order: 3; }
	.layout { display: block; }
	.sidebar {
		position: fixed;
		top: 0;
		left: 0;
		bottom: 0;
		z-index: 26;
		width: min(86vw, 330px);
		max-height: none;
		padding-top: 10px;
		transform: translateX(-105%);
		transition: transform 160ms ease;
		box-shadow: var(--shadow);
	}
	.sidebar.open { transform: translateX(0); }
	.close-sidebar { display: inline-flex; align-items: center; justify-content: center; }
	.main { padding: 16px 14px 48px; }
	.doc-title { font-size: 19px; }
	.open-original { min-height: 40px; }
	.folder-toggle, .entry { min-height: 40px; }
}
`;

const READER_APP_SCRIPT = String.raw`
(function () {
	'use strict';
	var dataNode = document.getElementById('offline-data');
	var parsed = {};
	try {
		parsed = JSON.parse((dataNode && dataNode.textContent) || '{}') || {};
	} catch (error) {
		parsed = {};
	}
	var kbName =
		typeof parsed.knowledgeName === 'string' && parsed.knowledgeName
			? parsed.knowledgeName
			: '知识库';
	var rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
	var entries = [];
	var byPath = new Map();

	function el(tag, className, text) {
		var node = document.createElement(tag);
		if (className) node.className = className;
		if (text !== undefined && text !== null) node.textContent = String(text);
		return node;
	}

	function cleanArchivePath(path) {
		if (typeof path !== 'string') return '';
		var normalized = path.replace(/\\/g, '/');
		if (normalized.charAt(0) === '/' || /[\u0000-\u001f]/.test(normalized)) return '';
		var parts = normalized.split('/');
		var out = [];
		for (var i = 0; i < parts.length; i++) {
			var part = parts[i];
			if (!part || part === '.') continue;
			if (part === '..') return '';
			out.push(part);
		}
		return out.join('/');
	}

	function cleanDisplayPath(path) {
		if (typeof path !== 'string') return '';
		var parts = path.replace(/\\/g, '/').split('/');
		var out = [];
		for (var i = 0; i < parts.length; i++) {
			var part = parts[i];
			if (!part || part === '.' || part === '..') continue;
			out.push(part);
		}
		return out.join('/');
	}

	function hrefFor(path) {
		var clean = cleanArchivePath(path);
		if (!clean) return '';
		var segments = clean.split('/');
		var encoded = [];
		for (var i = 0; i < segments.length; i++) encoded.push(encodeURIComponent(segments[i]));
		return './' + encoded.join('/');
	}

	for (var index = 0; index < rawEntries.length; index++) {
		var raw = rawEntries[index];
		if (!raw || typeof raw !== 'object') continue;
		var clean = cleanArchivePath(raw.path);
		if (!clean || byPath.has(clean)) continue;
		var kind = raw.kind === 'document' || raw.kind === 'file' ? raw.kind : 'attachment';
		var fallbackTitle = clean.split('/').pop() || '未命名';
		var entry = {
			kind: kind,
			file_id: typeof raw.file_id === 'string' ? raw.file_id : '',
			title: typeof raw.title === 'string' && raw.title ? raw.title : fallbackTitle,
			path: clean,
			display_path: cleanDisplayPath(raw.display_path) || clean,
			source: typeof raw.source === 'string' ? raw.source : '',
			version: raw.version === undefined ? null : raw.version,
			index_state: typeof raw.index_state === 'string' ? raw.index_state : null,
			size: typeof raw.size === 'number' && isFinite(raw.size) ? raw.size : 0,
			content_type: typeof raw.content_type === 'string' ? raw.content_type : null
		};
		byPath.set(clean, entry);
		entries.push(entry);
	}

	function compareNames(a, b) {
		return String(a).localeCompare(String(b), 'zh-CN', { numeric: true, sensitivity: 'base' });
	}

	function buildTree(list) {
		var root = { folders: new Map(), files: [] };
		for (var i = 0; i < list.length; i++) {
			var entry = list[i];
			var display = cleanDisplayPath(entry.display_path || entry.title);
			var parts = display.split('/');
			var partsFiltered = [];
			for (var j = 0; j < parts.length; j++) if (parts[j]) partsFiltered.push(parts[j]);
			if (!partsFiltered.length) partsFiltered = [entry.title || '未命名'];
			var leafName = partsFiltered.pop();
			var folder = root;
			for (var k = 0; k < partsFiltered.length; k++) {
				var segment = partsFiltered[k];
				if (!folder.folders.has(segment)) {
					folder.folders.set(segment, { folders: new Map(), files: [] });
				}
				folder = folder.folders.get(segment);
			}
			folder.files.push({ name: leafName, entry: entry });
		}
		return root;
	}

	function entryNode(item) {
		var entry = item.entry;
		var row;
		if (entry.kind === 'document') {
			row = el('button', 'entry entry-doc');
			row.type = 'button';
			row.appendChild(el('span', 'entry-badge', 'MD'));
			row.appendChild(el('span', 'entry-name', entry.title || item.name));
			row.setAttribute('data-path', entry.path);
			row.title = entry.display_path || entry.path;
			row.addEventListener('click', function () {
				openDocument(entry);
			});
		} else {
			row = el('a', 'entry entry-file');
			var href = hrefFor(entry.path);
			row.setAttribute('href', href);
			if (entry.kind === 'attachment') {
				row.setAttribute('target', '_blank');
				row.setAttribute('rel', 'noopener noreferrer');
			} else {
				row.setAttribute('target', '_blank');
				row.setAttribute('rel', 'noopener noreferrer');
			}
			row.appendChild(el('span', 'entry-badge', entry.kind === 'attachment' ? '附件' : '文件'));
			row.appendChild(el('span', 'entry-name', entry.title || item.name));
			row.title = entry.display_path || entry.path;
		}
		return row;
	}

	function renderTree(node, container) {
		var list = el('ul', 'tree-list');
		var folderNames = Array.from(node.folders.keys()).sort(compareNames);
		for (var i = 0; i < folderNames.length; i++) {
			var name = folderNames[i];
			var folder = node.folders.get(name);
			var li = el('li', 'tree-folder');
			var toggle = el('button', 'folder-toggle');
			toggle.type = 'button';
			toggle.setAttribute('aria-expanded', 'true');
			var arrow = el('span', 'folder-arrow', '▾');
			toggle.appendChild(arrow);
			toggle.appendChild(el('span', 'folder-name', name));
			var children = el('div', 'folder-children');
			renderTree(folder, children);
			toggle.addEventListener('click', (function (folderLi, arrowNode, btn) {
				return function () {
					var collapsed = folderLi.classList.toggle('collapsed');
					btn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
					arrowNode.textContent = collapsed ? '▸' : '▾';
				};
			})(li, arrow, toggle));
			li.appendChild(toggle);
			li.appendChild(children);
			list.appendChild(li);
		}
		var files = node.files.slice().sort(function (a, b) {
			return compareNames(a.name, b.name) || compareNames(a.entry.path, b.entry.path);
		});
		for (var j = 0; j < files.length; j++) {
			var leaf = el('li', 'tree-leaf');
			leaf.appendChild(entryNode(files[j]));
			list.appendChild(leaf);
		}
		container.appendChild(list);
	}

	function plainLabel(text) {
		var value = String(text || '');
		value = value.replace(/\\([\\()[\]{}#+\-.!*_<>])/g, '$1');
		value = value.split('*').join('').split('_').join('');
		value = value.split(String.fromCharCode(96)).join('');
		return value.replace(/\s+/g, ' ').trim();
	}

	function externalDestination(raw) {
		var value = String(raw || '').trim();
		if (value.charAt(0) === '<' && value.charAt(value.length - 1) === '>') {
			value = value.slice(1, -1).trim();
		}
		var decoded = value;
		try {
			decoded = decodeURIComponent(value);
		} catch (error) {
			decoded = value;
		}
		return (
			/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value) ||
			/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(decoded)
		);
	}

	function decodeDestination(raw) {
		var value = String(raw || '').trim();
		if (value.charAt(0) === '<' && value.charAt(value.length - 1) === '>') {
			value = value.slice(1, -1).trim();
		}
		value = value.replace(/\\([\\()<> ])/g, '$1');
		var cut = value.search(/[?#]/);
		if (cut !== -1) value = value.slice(0, cut);
		try {
			value = decodeURIComponent(value);
		} catch (error) {
			/* keep malformed percent encoding as authored */
		}
		return value.replace(/\\/g, '/');
	}

	function resolveArchivePath(docPath, relativePath) {
		var dest = String(relativePath || '');
		if (!dest || dest.charAt(0) === '/' || /[\u0000-\u001f]/.test(dest)) return '';
		var baseParts = cleanArchivePath(docPath).split('/');
		baseParts.pop();
		var parts = baseParts.concat(dest.split('/'));
		var out = [];
		for (var i = 0; i < parts.length; i++) {
			var part = parts[i];
			if (!part || part === '.') continue;
			if (part === '..') {
				if (!out.length) return '';
				out.pop();
				continue;
			}
			out.push(part);
		}
		var resolved = out.join('/');
		return resolved && byPath.has(resolved) ? resolved : '';
	}

	function isSafeImagePath(path) {
		return /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(String(path || ''));
	}

	function parseInlineTarget(text, bracketIndex) {
		if (text.charAt(bracketIndex) !== '[') return null;
		var depth = 0;
		var close = -1;
		for (var i = bracketIndex; i < text.length; i++) {
			var ch = text.charAt(i);
			if (ch === '\\') {
				i++;
				continue;
			}
			if (ch === '[') depth++;
			else if (ch === ']') {
				depth--;
				if (depth === 0) {
					close = i;
					break;
				}
			}
		}
		if (close === -1) return null;
		var p = close + 1;
		if (text.charAt(p) !== '(') return null;
		p++;
		while (p < text.length && /\s/.test(text.charAt(p))) p++;
		if (p >= text.length) return null;
		var dest = '';
		if (text.charAt(p) === '<') {
			p++;
			var startAngle = p;
			var closedAngle = false;
			while (p < text.length) {
				var ac = text.charAt(p);
				if (ac === '\\') {
					p += 2;
					continue;
				}
				if (ac === '>') {
					dest = text.slice(startAngle, p);
					closedAngle = true;
					p++;
					break;
				}
				if (ac === '\n') return null;
				p++;
			}
			if (!closedAngle) return null;
		} else {
			var startBare = p;
			var parens = 0;
			while (p < text.length) {
				var bc = text.charAt(p);
				if (bc === '\\') {
					p += 2;
					continue;
				}
				if (bc === '(') parens++;
				else if (bc === ')') {
					if (parens === 0) break;
					parens--;
				} else if (/\s/.test(bc) && parens === 0) {
					break;
				}
				p++;
			}
			dest = text.slice(startBare, p);
		}
		while (p < text.length && /\s/.test(text.charAt(p))) p++;
		var title = '';
		if (text.charAt(p) === '"' || text.charAt(p) === "'") {
			var quote = text.charAt(p++);
			var titleStart = p;
			while (p < text.length) {
				var qc = text.charAt(p);
				if (qc === '\\') {
					p += 2;
					continue;
				}
				if (qc === quote || qc === ')') break;
				p++;
			}
			if (text.charAt(p) === quote) {
				title = text.slice(titleStart, p);
				p++;
			}
		}
		while (p < text.length && /\s/.test(text.charAt(p))) p++;
		if (text.charAt(p) !== ')') return null;
		if (!dest) return null;
		return { label: text.slice(bracketIndex + 1, close), dest: dest, title: title, next: p + 1 };
	}

	function appendPlaceholder(parent, text, altText) {
		var node = el('span', 'image-placeholder', text);
		node.setAttribute('role', 'img');
		node.setAttribute('aria-label', altText || '图片');
		parent.appendChild(node);
	}

	function renderImage(parent, alt, rawDest, title, docPath) {
		var altText = plainLabel(alt) || '图片';
		if (externalDestination(rawDest)) {
			appendPlaceholder(parent, '[外部图片已阻止自动加载：' + altText + ']', altText);
			return;
		}
		var dest = decodeDestination(rawDest);
		var resolved = resolveArchivePath(docPath, dest);
		var entry = resolved ? byPath.get(resolved) : null;
		if (!entry || !isSafeImagePath(resolved)) {
			appendPlaceholder(parent, '[图片不可用：' + altText + ']', altText);
			return;
		}
		var href = hrefFor(resolved);
		if (!href) {
			appendPlaceholder(parent, '[图片路径不安全：' + altText + ']', altText);
			return;
		}
		var img = el('img', 'markdown-image');
		img.setAttribute('src', href);
		img.setAttribute('alt', altText);
		img.setAttribute('decoding', 'async');
		img.setAttribute('draggable', 'false');
		if (title) img.setAttribute('title', plainLabel(title).slice(0, 200));
		parent.appendChild(img);
	}

	function renderLink(parent, label, rawDest, title, docPath) {
		var text = plainLabel(label) || '链接';
		var rawTrim = String(rawDest || '').trim();
		if (rawTrim.charAt(0) === '#') {
			parent.appendChild(el('span', 'anchor-link', text));
			return;
		}
		if (externalDestination(rawDest)) {
			var external = el('span', 'external-link', text + '（外部链接，离线不跳转）');
			external.title = rawTrim.slice(0, 300);
			parent.appendChild(external);
			return;
		}
		var dest = decodeDestination(rawDest);
		var resolved = resolveArchivePath(docPath, dest);
		var entry = resolved ? byPath.get(resolved) : null;
		var href = resolved ? hrefFor(resolved) : '';
		if (!entry || !href) {
			parent.appendChild(el('span', 'unresolved-link', text));
			return;
		}
		var anchor = el('a', 'local-link', text);
		anchor.setAttribute('href', href);
		if (entry.kind === 'document') {
			anchor.setAttribute('title', entry.display_path || entry.title);
			anchor.addEventListener('click', function (event) {
				event.preventDefault();
				openDocument(entry);
			});
		} else {
			anchor.setAttribute('target', '_blank');
			anchor.setAttribute('rel', 'noopener noreferrer');
		}
		if (title) anchor.setAttribute('title', plainLabel(title).slice(0, 200));
		parent.appendChild(anchor);
	}

	function appendInline(parent, text, docPath) {
		var source = String(text || '');
		var i = 0;
		var buffer = '';
		function flush() {
			if (!buffer) return;
			parent.appendChild(document.createTextNode(buffer));
			buffer = '';
		}
		var backtick = String.fromCharCode(96);
		while (i < source.length) {
			var ch = source.charAt(i);
			if (ch === '\\' && i + 1 < source.length) {
				buffer += source.charAt(i + 1);
				i += 2;
				continue;
			}
			if (ch === backtick) {
				var run = 0;
				while (source.charAt(i + run) === backtick) run++;
				var marker = '';
				for (var r = 0; r < run; r++) marker += backtick;
				var endCode = source.indexOf(marker, i + run);
				if (endCode !== -1) {
					flush();
					var code = el('code', '', source.slice(i + run, endCode).trim());
					parent.appendChild(code);
					i = endCode + run;
					continue;
				}
				buffer += ch;
				i++;
				continue;
			}
			if (ch === '!' && source.charAt(i + 1) === '[') {
				var imageTarget = parseInlineTarget(source, i + 1);
				if (imageTarget) {
					flush();
					renderImage(parent, imageTarget.label, imageTarget.dest, imageTarget.title, docPath);
					i = imageTarget.next;
					continue;
				}
			}
			if (ch === '[') {
				var linkTarget = parseInlineTarget(source, i);
				if (linkTarget) {
					flush();
					renderLink(parent, linkTarget.label, linkTarget.dest, linkTarget.title, docPath);
					i = linkTarget.next;
					continue;
				}
			}
			if ((ch === '*' || ch === '_') && source.charAt(i + 1) === ch) {
				if (ch !== '_' || i === 0 || !/[A-Za-z0-9]/.test(source.charAt(i - 1))) {
					var strongMarker = ch + ch;
					var endStrong = source.indexOf(strongMarker, i + 2);
					if (endStrong > i + 2) {
						flush();
						var strong = el('strong');
						appendInline(strong, source.slice(i + 2, endStrong), docPath);
						parent.appendChild(strong);
						i = endStrong + 2;
						continue;
					}
				}
			}
			if (ch === '*' || ch === '_') {
				var nextChar = source.charAt(i + 1);
				var prevChar = source.charAt(i - 1);
				if (
					nextChar &&
					nextChar !== ' ' &&
					(ch !== '_' || !prevChar || !/[A-Za-z0-9]/.test(prevChar))
				) {
					var endEm = source.indexOf(ch, i + 1);
					if (endEm > i + 1 && source.charAt(endEm - 1) !== ' ') {
						flush();
						var em = el('em');
						appendInline(em, source.slice(i + 1, endEm), docPath);
						parent.appendChild(em);
						i = endEm + 1;
						continue;
					}
				}
			}
			buffer += ch;
			i++;
		}
		flush();
	}

	function fenceInfo(line) {
		var indent = 0;
		while (indent < line.length && line.charAt(indent) === ' ' && indent < 4) indent++;
		if (indent > 3) return null;
		var backtick = String.fromCharCode(96);
		var ch = line.charAt(indent);
		if (ch !== backtick && ch !== '~') return null;
		var run = 0;
		while (line.charAt(indent + run) === ch) run++;
		if (run < 3) return null;
		var info = line.slice(indent + run).trim();
		if (ch === backtick && info.indexOf(backtick) !== -1) return null;
		return { char: ch, length: run, info: info };
	}

	function isClosingFence(line, fence) {
		var indent = 0;
		while (indent < line.length && line.charAt(indent) === ' ' && indent < 4) indent++;
		if (indent > 3) return false;
		var run = 0;
		while (line.charAt(indent + run) === fence.char) run++;
		if (run < fence.length) return false;
		return line.slice(indent + run).trim() === '';
	}

	function isBlockStart(line) {
		if (/^\s*$/.test(line)) return true;
		if (fenceInfo(line)) return true;
		if (/^\s{0,3}#{1,6}\s+/.test(line)) return true;
		if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) return true;
		if (/^\s{0,3}>\s?/.test(line)) return true;
		if (/^\s{0,3}[-*+]\s+/.test(line)) return true;
		if (/^\s{0,3}\d+[.)]\s+/.test(line)) return true;
		return false;
	}

	function appendLines(parent, lines, docPath) {
		for (var i = 0; i < lines.length; i++) {
			if (i) parent.appendChild(document.createElement('br'));
			appendInline(parent, lines[i], docPath);
		}
	}

	function renderMarkdown(container, source, docPath) {
		container.textContent = '';
		var lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
		var i = 0;
		while (i < lines.length) {
			var line = lines[i];
			if (/^\s*$/.test(line)) {
				i++;
				continue;
			}
			var fence = fenceInfo(line);
			if (fence) {
				i++;
				var codeLines = [];
				while (i < lines.length) {
					if (isClosingFence(lines[i], fence)) {
						i++;
						break;
					}
					codeLines.push(lines[i]);
					i++;
				}
				var pre = el('pre');
				var code = el('code', '', codeLines.join('\n'));
				if (fence.info) code.setAttribute('data-lang', fence.info.slice(0, 32));
				pre.appendChild(code);
				container.appendChild(pre);
				continue;
			}
			var heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
			if (heading) {
				var headingNode = el('h' + heading[1].length);
				appendInline(headingNode, heading[2], docPath);
				container.appendChild(headingNode);
				i++;
				continue;
			}
			if (/^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/.test(line)) {
				container.appendChild(document.createElement('hr'));
				i++;
				continue;
			}
			if (/^\s{0,3}>\s?/.test(line)) {
				var quoteLines = [];
				while (i < lines.length) {
					var quote = /^\s{0,3}>\s?(.*)$/.exec(lines[i]);
					if (!quote) break;
					quoteLines.push(quote[1]);
					i++;
				}
				var blockquote = el('blockquote');
				appendLines(blockquote, quoteLines, docPath);
				container.appendChild(blockquote);
				continue;
			}
			var unordered = /^\s{0,3}[-*+]\s+(.*)$/.exec(line);
			var ordered = /^\s{0,3}\d+[.)]\s+(.*)$/.exec(line);
			if (unordered || ordered) {
				var isUnordered = !!unordered;
				var list = el(isUnordered ? 'ul' : 'ol');
				while (i < lines.length) {
					var item = isUnordered
						? /^\s{0,3}[-*+]\s+(.*)$/.exec(lines[i])
						: /^\s{0,3}\d+[.)]\s+(.*)$/.exec(lines[i]);
					if (!item) break;
					var li = el('li');
					var task = /^\[([ xX])\]\s+(.*)$/.exec(item[1]);
					if (task) {
						var box = document.createElement('input');
						box.type = 'checkbox';
						box.disabled = true;
						box.checked = task[1].toLowerCase() === 'x';
						box.setAttribute('aria-label', box.checked ? '已完成' : '未完成');
						li.appendChild(box);
						li.appendChild(document.createTextNode(' '));
						appendInline(li, task[2], docPath);
					} else {
						appendInline(li, item[1], docPath);
					}
					list.appendChild(li);
					i++;
				}
				container.appendChild(list);
				continue;
			}
			var paraLines = [];
			while (i < lines.length && !isBlockStart(lines[i])) {
				paraLines.push(lines[i]);
				i++;
			}
			if (!paraLines.length) {
				paraLines.push(line);
				i++;
			}
			var paragraph = el('p');
			appendLines(paragraph, paraLines, docPath);
			container.appendChild(paragraph);
		}
	}

	var sidebar = document.getElementById('sidebar');
	var scrim = document.getElementById('scrim');
	var menuToggle = document.getElementById('menu-toggle');
	var closeSidebarButton = document.getElementById('close-sidebar');
	var treeRoot = document.getElementById('tree-root');
	var searchInput = document.getElementById('search');
	var searchResults = document.getElementById('search-results');
	var emptyState = document.getElementById('empty-state');
	var reader = document.getElementById('doc-reader');
	var docTitle = document.getElementById('doc-title');
	var docPath = document.getElementById('doc-path');
	var docContent = document.getElementById('doc-content');
	var openOriginal = document.getElementById('open-original');
	var main = document.getElementById('main');

	function openSidebar() {
		if (!sidebar) return;
		sidebar.classList.add('open');
		if (scrim) scrim.hidden = false;
		if (menuToggle) menuToggle.setAttribute('aria-expanded', 'true');
	}

	function closeSidebar() {
		if (!sidebar) return;
		sidebar.classList.remove('open');
		if (scrim) scrim.hidden = true;
		if (menuToggle) menuToggle.setAttribute('aria-expanded', 'false');
	}

	function openDocument(entry) {
		if (!entry) return;
		if (docTitle) docTitle.textContent = entry.title || '未命名';
		if (docPath) docPath.textContent = entry.display_path || entry.path;
		if (openOriginal) {
			var href = hrefFor(entry.path);
			if (href) {
				openOriginal.setAttribute('href', href);
				openOriginal.hidden = false;
			} else {
				openOriginal.removeAttribute('href');
				openOriginal.hidden = true;
			}
		}
		if (docContent) renderMarkdown(docContent, entry.source || '', entry.path);
		if (emptyState) emptyState.hidden = true;
		if (reader) reader.hidden = false;
		if (main && main.scrollTo) main.scrollTo(0, 0);
		if (typeof window !== 'undefined' && window.scrollTo) window.scrollTo(0, 0);
		document.title = (entry.title || '文档') + ' - ' + kbName;
		closeSidebar();
	}

	function renderSearch(query) {
		if (!searchResults || !treeRoot) return;
		var needle = String(query || '').trim().toLowerCase();
		searchResults.textContent = '';
		if (!needle) {
			searchResults.hidden = true;
			treeRoot.hidden = false;
			return;
		}
		treeRoot.hidden = true;
		searchResults.hidden = false;
		var matches = entries.filter(function (entry) {
			var title = String(entry.title || '').toLowerCase();
			var display = String(entry.display_path || '').toLowerCase();
			return title.indexOf(needle) !== -1 || display.indexOf(needle) !== -1;
		});
		matches.sort(function (a, b) {
			return compareNames(a.display_path || a.title, b.display_path || b.title);
		});
		searchResults.appendChild(el('p', 'search-summary', '找到 ' + matches.length + ' 个文件'));
		if (!matches.length) {
			searchResults.appendChild(el('p', 'empty-note', '没有匹配的文件名。'));
			return;
		}
		var list = el('ul', 'search-list');
		for (var i = 0; i < matches.length; i++) {
			var entry = matches[i];
			var li = el('li', 'search-item');
			li.appendChild(entryNode({ name: entry.title, entry: entry }));
			li.appendChild(el('code', 'search-path', entry.display_path || entry.path));
			list.appendChild(li);
		}
		searchResults.appendChild(list);
	}

	var kbTitle = document.getElementById('kb-title');
	if (kbTitle) kbTitle.textContent = kbName;
	document.title = kbName + ' - 离线阅读';
	if (treeRoot) renderTree(buildTree(entries), treeRoot);
	if (searchInput) {
		searchInput.addEventListener('input', function () {
			renderSearch(searchInput.value);
		});
	}
	if (menuToggle) {
		menuToggle.addEventListener('click', function () {
			if (sidebar && sidebar.classList.contains('open')) closeSidebar();
			else openSidebar();
		});
	}
	if (closeSidebarButton) closeSidebarButton.addEventListener('click', closeSidebar);
	if (scrim) scrim.addEventListener('click', closeSidebar);
	window.addEventListener('keydown', function (event) {
		if (event.key === 'Escape') closeSidebar();
	});
})();
`;

export const buildPortableOfflineReaderHtml = (data: PortableOfflineReaderData): string => {
	const payload = {
		knowledgeName: String(data.knowledgeName || '知识库'),
		exportedAt: String(data.exportedAt || ''),
		entries: Array.isArray(data.entries) ? data.entries : []
	};
	const json = escapeJsonForHtmlScript(payload);
	return [
		'<!doctype html>',
		'<html lang="zh-CN">',
		'<head>',
		'<meta charset="utf-8">',
		'<meta name="viewport" content="width=device-width, initial-scale=1">',
		'<meta name="referrer" content="no-referrer">',
		`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; font-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'; base-uri 'none'; form-action 'none'">`,
		'<title>离线文档阅读器</title>',
		`<style>${READER_CSS}</style>`,
		'</head>',
		'<body>',
		'<header class="topbar">',
		'<button id="menu-toggle" class="menu-toggle" type="button" aria-label="打开目录" aria-controls="sidebar" aria-expanded="false">☰ 目录</button>',
		'<h1 id="kb-title" class="kb-title">知识库</h1>',
		'<label class="search-box">',
		'<input id="search" type="search" autocomplete="off" placeholder="搜索文件名…" aria-label="搜索文件名">',
		'</label>',
		'</header>',
		'<div class="layout">',
		'<aside id="sidebar" class="sidebar" aria-label="目录">',
		'<div class="sidebar-head"><span>目录</span><button id="close-sidebar" class="close-sidebar" type="button" aria-label="关闭目录">×</button></div>',
		'<div id="tree-root"></div>',
		'<div id="search-results" hidden></div>',
		'</aside>',
		'<div id="scrim" class="scrim" hidden></div>',
		'<main id="main" class="main">',
		'<section id="empty-state" class="empty-state">',
		'<h2>离线知识库阅读器</h2>',
		'<p>无需联网。请从目录选择 Markdown 文档阅读，或通过上方搜索框按文件名查找，点击即可打开原件。</p>',
		'<p>图片来自压缩包内的相对路径；外部链接和原始 HTML 不会被自动加载或执行。</p>',
		'</section>',
		'<article id="doc-reader" class="doc-reader" hidden>',
		'<div class="doc-bar">',
		'<div><h2 id="doc-title" class="doc-title"></h2><p id="doc-path" class="doc-path"></p></div>',
		'<a id="open-original" class="open-original" target="_blank" rel="noopener noreferrer" hidden>打开原件</a>',
		'</div>',
		'<div id="doc-content" class="markdown"></div>',
		'</article>',
		'</main>',
		'</div>',
		`<script type="application/json" id="offline-data">${json}</script>`,
		`<script id="offline-reader-app">${READER_APP_SCRIPT}</script>`,
		'</body>',
		'</html>',
		''
	].join('\n');
};
