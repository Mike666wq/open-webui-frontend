import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import {
	KnowledgeImportError,
	type KnowledgeImportFile,
	type KnowledgeImportResult
} from '$lib/apis/knowledge';
import { buildPortableKnowledgeZip } from './portable-export';
import {
	DEFAULT_PORTABLE_RESTORE_LIMITS,
	createPortableRestoreDeps,
	inspectPortableArchive,
	isPortableReservedMetadataPath,
	planPortableRestore,
	PortableRestoreBlockedError,
	restorePortableArchive,
	rewriteRestoredMarkdown,
	samePortablePath,
	validatePortableArchivePath,
	type PortableArchiveInspection,
	type PortableRestoreDeps,
	type PortableRestoreLimits,
	type PortableRestoreReport
} from './portable-restore';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const bytesOf = (text: string): Uint8Array => encoder.encode(text);
const bytesToArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
	bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;

const blobBytes = async (blob: Blob): Promise<Uint8Array> =>
	new Uint8Array(await blob.arrayBuffer());

const archiveBytes = async (blob: Blob): Promise<Uint8Array> =>
	new Uint8Array(await blob.arrayBuffer());

type StoredFile = {
	id: string;
	name: string;
	targetPath: string;
	kind: 'document' | 'image' | 'file';
	contentType: string;
	directoryId: string | null;
	bytes: Uint8Array;
	text: string;
	indexText?: string;
};

type ImportDetail = {
	input: KnowledgeImportFile;
	text: string;
	bytes: Uint8Array;
};

type MockState = {
	createdKnowledgeBases: Array<{ name: string; description: string }>;
	directoryBatches: string[][];
	importAttempts: Array<{ kind: string; sourcePath: string; operationId: string }>;
	importDetails: ImportDetail[];
	confirmCalls: string[];
	uploadCalls: Array<{ name: string; directoryId: string | null; type: string; bytes: Uint8Array }>;
	files: Map<string, StoredFile>;
	byTargetPath: Map<string, StoredFile>;
	requests: Map<string, KnowledgeImportFile>;
	idCounter: number;
};

type MockHooks = {
	importImpl?: (
		input: KnowledgeImportFile,
		state: MockState
	) => Promise<KnowledgeImportResult | void> | KnowledgeImportResult | void;
	confirmImpl?: (
		operationId: string,
		state: MockState
	) => Promise<KnowledgeImportResult | void> | KnowledgeImportResult | void;
	uploadImpl?: (
		file: File,
		directoryId: string | null,
		state: MockState
	) => Promise<{ id: string } | void> | { id: string } | void;
};

const makeMockDeps = (hooks: MockHooks = {}) => {
	const state: MockState = {
		createdKnowledgeBases: [],
		directoryBatches: [],
		importAttempts: [],
		importDetails: [],
		confirmCalls: [],
		uploadCalls: [],
		files: new Map(),
		byTargetPath: new Map(),
		requests: new Map(),
		idCounter: 0
	};

	const nextId = (prefix: string): string => `${prefix}-${++state.idCounter}`;

	const completeImport = async (input: KnowledgeImportFile): Promise<KnowledgeImportResult> => {
		const id = nextId(input.kind === 'markdown' ? 'doc' : 'img');
		const bytes = new Uint8Array(await input.file.arrayBuffer());
		const text = input.kind === 'markdown' ? decoder.decode(bytes) : '';
		const stored: StoredFile = {
			id,
			name: input.file.name,
			targetPath: input.sourcePath,
			kind: input.kind === 'markdown' ? 'document' : 'image',
			contentType: input.kind === 'markdown' ? 'text/markdown' : input.file.type || 'image/png',
			directoryId: input.directoryId,
			bytes,
			text,
			...(input.indexText !== undefined ? { indexText: input.indexText } : {})
		};
		state.files.set(id, stored);
		state.byTargetPath.set(stored.targetPath, stored);
		state.importDetails.push({ input, text, bytes });
		return {
			file_id: id,
			directory_id: input.directoryId,
			source_path: input.sourcePath,
			operation_id: input.operationId,
			status: 'completed',
			indexed: input.kind === 'markdown'
		};
	};

	const deps: PortableRestoreDeps = {
		async createKnowledgeBase(name, description) {
			state.createdKnowledgeBases.push({ name, description });
			return { id: nextId('kb'), name };
		},
		async createDirectories(_knowledgeId, directories) {
			state.directoryBatches.push([...directories]);
			return Object.fromEntries(directories.map((path) => [path, `dir:${path}`]));
		},
		async importFile(_knowledgeId, input) {
			state.requests.set(input.operationId, input);
			state.importAttempts.push({
				kind: input.kind,
				sourcePath: input.sourcePath,
				operationId: input.operationId
			});
			if (hooks.importImpl) {
				const outcome = await hooks.importImpl(input, state);
				if (outcome) return outcome;
			}
			return completeImport(input);
		},
		async confirmOperation(_knowledgeId, operationId) {
			state.confirmCalls.push(operationId);
			if (hooks.confirmImpl) {
				const outcome = await hooks.confirmImpl(operationId, state);
				if (outcome) return outcome;
			}
			const request = state.requests.get(operationId);
			if (!request) throw new Error(`Unexpected confirmation for ${operationId}`);
			return completeImport(request);
		},
		async uploadOriginalFile(_knowledgeId, file, directoryId) {
			const bytes = await blobBytes(file);
			state.uploadCalls.push({ name: file.name, directoryId, type: file.type, bytes });
			if (hooks.uploadImpl) {
				const outcome = await hooks.uploadImpl(file, directoryId, state);
				if (outcome) {
					const id = outcome.id;
					const stored: StoredFile = {
						id,
						name: file.name,
						targetPath: file.name,
						kind: 'file',
						contentType: file.type || 'application/octet-stream',
						directoryId,
						bytes,
						text: ''
					};
					state.files.set(id, stored);
					state.byTargetPath.set(stored.targetPath, stored);
					return outcome;
				}
			}
			const id = nextId('file');
			const stored: StoredFile = {
				id,
				name: file.name,
				targetPath: file.name,
				kind: 'file',
				contentType: file.type || 'application/octet-stream',
				directoryId,
				bytes,
				text: ''
			};
			state.files.set(id, stored);
			state.byTargetPath.set(stored.targetPath, stored);
			return { id };
		},
		async computeFileHash(file) {
			return `hash:${file.name}:${file.size}`;
		}
	};

	return { deps, state };
};

// ── Fixture archives built through the real exporter ────────────────────────

const createCleanArchive = async () => {
	const picBytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1]);
	const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]);
	return buildPortableKnowledgeZip(
		{ knowledgeId: 'src-clean', knowledgeName: 'Clean Library' },
		{
			listDirectory: async (directoryId, page) => {
				if (page > 1 || directoryId !== null) {
					return { items: [], directories: [], total: 0 };
				}
				return {
					items: [
						{ id: 'doc1', filename: 'readme.md', directory_id: null },
						{
							id: 'img1',
							filename: 'pic.png',
							directory_id: null,
							meta: { content_type: 'image/png' }
						},
						{
							id: 'pdf1',
							filename: 'manual.pdf',
							directory_id: null,
							meta: { content_type: 'application/pdf' }
						}
					],
					directories: [],
					total: 3
				};
			},
			fetchDocument: async (fileId) => {
				if (fileId !== 'doc1') throw new Error(`unexpected document ${fileId}`);
				return {
					file_id: 'doc1',
					filename: 'readme.md',
					content: '# Clean\n\n![pic](./pic.png)\n',
					version: 'v1',
					attachments: [{ ref: './pic.png', file_id: 'img1', alt: 'pic', status: 'ready' }],
					index_state: 'completed'
				};
			},
			fetchBlob: async (fileId) => {
				if (fileId === 'img1') return new Blob([picBytes], { type: 'image/png' });
				if (fileId === 'pdf1') return new Blob([pdfBytes], { type: 'application/pdf' });
				throw new Error(`unexpected blob ${fileId}`);
			},
			now: () => new Date('2026-03-01T00:00:00Z')
		}
	);
};

const createRichArchive = async () => {
	const imgTreeBytes = new Uint8Array([137, 80, 78, 71, 1]);
	const orphanBytes = new Uint8Array([137, 80, 78, 71, 2]);
	const pdfBytes = new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55, 9]);
	const fetchBlob = vi.fn(async (fileId: string) => {
		if (fileId === 'img-tree') return new Blob([imgTreeBytes], { type: 'image/png' });
		if (fileId === 'img-orphan') return new Blob([orphanBytes], { type: 'image/png' });
		if (fileId === 'pdf1') return new Blob([pdfBytes], { type: 'application/pdf' });
		throw new Error(`unexpected blob ${fileId}`);
	});
	const result = await buildPortableKnowledgeZip(
		{ knowledgeId: 'src-rich', knowledgeName: 'Rich Library' },
		{
			listDirectory: async (directoryId, page) => {
				if (page > 1) return { items: [], directories: [], total: 0 };
				if (directoryId === null) {
					return {
						items: [],
						directories: [{ id: 'guide', name: 'Guide', parent_id: null }],
						total: 0
					};
				}
				if (directoryId === 'guide') {
					return {
						items: [
							{ id: 'doc1', filename: 'readme.md', directory_id: 'guide' },
							{
								id: 'img-tree',
								filename: 'img-tree.png',
								directory_id: 'guide',
								meta: { content_type: 'image/png' }
							},
							{
								id: 'pdf1',
								filename: 'manual.pdf',
								directory_id: 'guide',
								meta: { content_type: 'application/pdf' }
							}
						],
						directories: [{ id: 'sub', name: 'Sub', parent_id: 'guide' }],
						total: 3
					};
				}
				if (directoryId === 'sub') {
					return {
						items: [{ id: 'doc2', filename: 'deep.md', directory_id: 'sub' }],
						directories: [],
						total: 1
					};
				}
				return { items: [], directories: [], total: 0 };
			},
			fetchDocument: async (fileId) => {
				if (fileId === 'doc1') {
					return {
						file_id: 'doc1',
						filename: 'readme.md',
						content: [
							'# Guide',
							'',
							'![tree](./img-tree.png)',
							'![orphan](./orphan.png)',
							'![external](https://example.com/x.png)',
							'![missing](./gone.png)',
							'`![code](./img-tree.png)`'
						].join('\n'),
						version: 'v3',
						attachments: [
							{ ref: './img-tree.png', file_id: 'img-tree', alt: 'tree', status: 'ready' },
							{ ref: './orphan.png', file_id: 'img-orphan', alt: 'orphan', status: 'ready' },
							{
								ref: 'https://example.com/x.png',
								file_id: null,
								alt: 'external',
								status: 'external'
							},
							{ ref: './gone.png', file_id: null, alt: 'missing', status: 'missing' }
						],
						index_state: 'completed'
					};
				}
				if (fileId === 'doc2') {
					return {
						file_id: 'doc2',
						filename: 'deep.md',
						content: '# Deep\n\n![tree](../../img-tree.png)\n![orphan](../../orphan.png)\n',
						version: 'v1',
						attachments: [
							{ ref: '../../img-tree.png', file_id: 'img-tree', alt: 'tree', status: 'ready' },
							{ ref: '../../orphan.png', file_id: 'img-orphan', alt: 'orphan', status: 'ready' }
						],
						index_state: 'pending'
					};
				}
				throw new Error(`unexpected document ${fileId}`);
			},
			fetchBlob,
			now: () => new Date('2026-03-02T00:00:00Z')
		}
	);
	return { ...result, fetchBlob, imgTreeBytes, orphanBytes, pdfBytes };
};

const inspectResult = async (result: { blob: Blob }): Promise<PortableArchiveInspection> =>
	inspectPortableArchive(await archiveBytes(result.blob));

// Rebuild a knowledge archive from in-memory restored files to verify the
// roundtrip export -> restore -> image read -> re-export without a backend.
const reexportRestored = async (state: MockState) => {
	const stored = [...state.byTargetPath.values()];
	const allDirectories = new Set<string>();
	for (const file of stored) {
		const parts = file.targetPath.split('/');
		parts.pop();
		for (let index = 1; index <= parts.length; index++) {
			allDirectories.add(parts.slice(0, index).join('/'));
		}
	}
	const dirParts = (path: string) => {
		const slash = path.lastIndexOf('/');
		return slash === -1 ? '' : path.slice(0, slash);
	};
	const baseName = (path: string) => path.split('/').pop() || path;

	const listDirectory = async (directoryId: string | null, page: number) => {
		if (page > 1) return { items: [], directories: [], total: 0 };
		const dirPath = directoryId ? directoryId.replace(/^dir:/, '') : '';
		const items = stored
			.filter((file) => dirParts(file.targetPath) === dirPath)
			.map((file) => ({
				id: file.id,
				filename: baseName(file.targetPath),
				directory_id: directoryId,
				meta: { content_type: file.contentType, size: file.bytes.byteLength }
			}));
		const directories = [...allDirectories]
			.filter((path) => dirParts(path) === dirPath && path !== '')
			.map((path) => ({
				id: `dir:${path}`,
				name: baseName(path),
				parent_id: directoryId
			}));
		return { items, directories, total: items.length };
	};
	const byId = new Map(stored.map((file) => [file.id, file]));
	const fetchDocument = async (fileId: string) => {
		const file = byId.get(fileId);
		if (!file) throw new Error(`missing restored document ${fileId}`);
		const ids = new Set<string>();
		for (const match of file.text.matchAll(/\/api\/v1\/files\/([^/?#]+)\/content/g)) {
			ids.add(match[1]);
		}
		return {
			file_id: file.id,
			filename: file.name,
			content: file.text,
			version: 'restored',
			attachments: [...ids].map((id) => ({
				ref: `/api/v1/files/${id}/content`,
				file_id: id,
				status: 'ready'
			})),
			index_state: 'completed'
		};
	};
	const fetchBlob = async (fileId: string) => {
		const file = byId.get(fileId);
		if (!file) throw new Error(`missing restored file ${fileId}`);
		return new Blob([bytesToArrayBuffer(file.bytes)], { type: file.contentType });
	};
	return buildPortableKnowledgeZip(
		{ knowledgeId: 'restored', knowledgeName: 'Restored Library' },
		{ listDirectory, fetchDocument, fetchBlob }
	);
};

// ── Raw ZIP builder for hostile archive tests ───────────────────────────────

type RawZipEntry = {
	name: string | Uint8Array;
	data?: Uint8Array;
	flags?: number;
	method?: number;
	declaredCompressedSize?: number;
	declaredUncompressedSize?: number;
};

const crcTable = (() => {
	const table = new Uint32Array(256);
	for (let i = 0; i < 256; i++) {
		let c = i;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		table[i] = c >>> 0;
	}
	return table;
})();

const crc32 = (bytes: Uint8Array): number => {
	let crc = 0xffffffff;
	for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
	return (crc ^ 0xffffffff) >>> 0;
};

const makeRawZip = (entries: RawZipEntry[]): Uint8Array => {
	const chunks: Uint8Array[] = [];
	const central: Uint8Array[] = [];
	let offset = 0;
	const writeU16 = (view: DataView, pos: number, value: number) => view.setUint16(pos, value, true);
	const writeU32 = (view: DataView, pos: number, value: number) => view.setUint32(pos, value, true);

	for (const entry of entries) {
		const nameBytes = typeof entry.name === 'string' ? bytesOf(entry.name) : entry.name;
		const data = entry.data ?? new Uint8Array();
		const compressedSize = entry.declaredCompressedSize ?? data.byteLength;
		const uncompressedSize = entry.declaredUncompressedSize ?? data.byteLength;
		const flags = entry.flags ?? 0;
		const method = entry.method ?? 0;
		const checksum = crc32(data);

		const local = new Uint8Array(30 + nameBytes.byteLength + data.byteLength);
		const localView = new DataView(local.buffer);
		writeU32(localView, 0, 0x04034b50);
		writeU16(localView, 4, 20);
		writeU16(localView, 6, flags);
		writeU16(localView, 8, method);
		writeU16(localView, 10, 0);
		writeU16(localView, 12, 0);
		writeU32(localView, 14, checksum);
		writeU32(localView, 18, compressedSize);
		writeU32(localView, 22, uncompressedSize);
		writeU16(localView, 26, nameBytes.byteLength);
		writeU16(localView, 28, 0);
		local.set(nameBytes, 30);
		local.set(data, 30 + nameBytes.byteLength);
		chunks.push(local);

		const header = new Uint8Array(46 + nameBytes.byteLength);
		const headerView = new DataView(header.buffer);
		writeU32(headerView, 0, 0x02014b50);
		writeU16(headerView, 4, 20);
		writeU16(headerView, 6, 20);
		writeU16(headerView, 8, flags);
		writeU16(headerView, 10, method);
		writeU16(headerView, 12, 0);
		writeU16(headerView, 14, 0);
		writeU32(headerView, 16, checksum);
		writeU32(headerView, 20, compressedSize);
		writeU32(headerView, 24, uncompressedSize);
		writeU16(headerView, 28, nameBytes.byteLength);
		writeU16(headerView, 30, 0);
		writeU16(headerView, 32, 0);
		writeU16(headerView, 34, 0);
		writeU16(headerView, 36, 0);
		writeU32(headerView, 38, 0);
		writeU32(headerView, 42, offset);
		header.set(nameBytes, 46);
		central.push(header);
		offset += local.byteLength;
	}

	const centralOffset = offset;
	const centralSize = central.reduce((sum, part) => sum + part.byteLength, 0);
	const eocd = new Uint8Array(22);
	const eocdView = new DataView(eocd.buffer);
	writeU32(eocdView, 0, 0x06054b50);
	writeU16(eocdView, 4, 0);
	writeU16(eocdView, 6, 0);
	writeU16(eocdView, 8, entries.length);
	writeU16(eocdView, 10, entries.length);
	writeU32(eocdView, 12, centralSize);
	writeU32(eocdView, 16, centralOffset);
	writeU16(eocdView, 20, 0);

	const total = offset + centralSize + eocd.byteLength;
	const output = new Uint8Array(total);
	let cursor = 0;
	for (const part of [...chunks, ...central, eocd]) {
		output.set(part, cursor);
		cursor += part.byteLength;
	}
	return output;
};

const baseManifest = (overrides: Record<string, unknown> = {}) => ({
	format: 'open-webui-document-library',
	version: 1,
	exported_at: '2026-03-03T00:00:00Z',
	knowledge_base: { id: 'kb-src', name: 'Source' },
	totals: { documents: 0, files: 0, attachments: 0, issues: 0, bytes: 0 },
	documents: [],
	files: [],
	attachments: [],
	issues: [],
	...overrides
});

const makeManifestZip = async (
	files: Record<string, string | Uint8Array>,
	manifest: Record<string, unknown> | string
): Promise<Uint8Array> => {
	const zip = new JSZip();
	for (const [path, content] of Object.entries(files)) {
		zip.file(path, typeof content === 'string' ? content : bytesToArrayBuffer(content));
	}
	zip.file(
		'manifest.json',
		typeof manifest === 'string' ? manifest : JSON.stringify(manifest, null, 2)
	);
	return archiveBytes(await zip.generateAsync({ type: 'blob' }));
};

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('portable archive path validation', () => {
	it('accepts the paths emitted by the exporter and rejects traversal/literal hazards', () => {
		expect(validatePortableArchivePath('documents/Guide/readme.md')).toMatchObject({
			ok: true,
			directory: false
		});
		expect(validatePortableArchivePath('attachments/orphan.png').ok).toBe(true);
		expect(validatePortableArchivePath('documents/Guide/')).toMatchObject({
			ok: true,
			directory: true
		});

		const cases: Array<[string, string]> = [
			['../evil.md', 'dot_segment'],
			['documents/../evil.md', 'dot_segment'],
			['/etc/passwd', 'absolute_path'],
			['C:/Windows/evil.md', 'drive_path'],
			['documents\\evil.md', 'backslash_path'],
			['documents/%2e%2e/evil.md', 'encoded_traversal'],
			['documents/a\u0000.md', 'control_character'],
			['documents/ leading.md', 'unsafe_segment'],
			['documents//double.md', 'empty_segment']
		];
		for (const [path, reason] of cases) {
			expect(validatePortableArchivePath(path), path).toMatchObject({ ok: false, reason });
		}
		expect(isPortableReservedMetadataPath('manifest.json')).toBe(true);
		expect(isPortableReservedMetadataPath('INDEX.HTML')).toBe(true);
		expect(isPortableReservedMetadataPath('documents/manifest.json')).toBe(false);
		expect(samePortablePath('Guide/A.md', 'guide/a.md')).toBe(true);
	});
});

describe('export -> inspect -> restore roundtrip', () => {
	it('restores the clean library and re-exports it without losing images or originals', async () => {
		const archive = await createCleanArchive();
		const inspection = await inspectResult(archive);

		expect(inspection.issues.filter((issue) => issue.level === 'blocker')).toEqual([]);
		expect(inspection.summary).toMatchObject({
			documents: 1,
			images: 1,
			otherFiles: 1,
			directories: 0,
			blockers: 0,
			missing: 0,
			limited: 0
		});
		expect(inspection.issues.map((issue) => issue.code).sort()).toContain(
			'manifest_metadata_skipped'
		);
		expect(inspection.issues.map((issue) => issue.code).sort()).toContain('offline_reader_skipped');

		const plan = planPortableRestore(inspection);
		expect(plan.blockers).toEqual([]);
		expect(plan.operations.map((operation) => operation.kind)).toEqual([
			'image',
			'file',
			'document'
		]);
		expect(plan.operations.map((operation) => operation.targetPath)).toEqual(
			expect.arrayContaining(['pic.png', 'manual.pdf', 'readme.md'])
		);

		const { deps, state } = makeMockDeps();
		const report = await restorePortableArchive({
			plan,
			target: { mode: 'new', name: 'Restored Clean', description: 'restored' },
			deps
		});

		expect(report.status).toBe('completed');
		expect(report.createdKnowledgeBase).toBe(true);
		expect(report.knowledgeName).toBe('Restored Clean');
		expect(report.succeeded).toHaveLength(3);
		expect(state.createdKnowledgeBases).toEqual([
			{ name: 'Restored Clean', description: 'restored' }
		]);
		expect(state.importAttempts.map((attempt) => attempt.kind)).toEqual(['image', 'markdown']);
		expect(state.uploadCalls).toHaveLength(1);
		expect(state.uploadCalls[0]).toMatchObject({ name: 'manual.pdf', directoryId: null });
		expect(state.uploadCalls[0].bytes).toEqual(new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55]));

		const pic = state.byTargetPath.get('pic.png')!;
		const doc = state.byTargetPath.get('readme.md')!;
		expect(doc.text).toBe(`# Clean\n\n![pic](/api/v1/files/${pic.id}/content)\n`);
		expect(doc.bytes).toEqual(bytesOf(doc.text));
		expect(doc.indexText).not.toContain('/api/v1/files/');
		expect(pic.bytes).toEqual(new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1]));

		const reexported = await reexportRestored(state);
		const reexportedInspection = await inspectResult(reexported);
		expect(reexportedInspection.issues.filter((issue) => issue.level === 'blocker')).toEqual([]);
		expect(reexportedInspection.summary).toMatchObject({
			documents: 1,
			images: 1,
			otherFiles: 1
		});
		const zip = await JSZip.loadAsync(await reexported.blob.arrayBuffer());
		const markdown = await zip.file('documents/readme.md')!.async('string');
		expect(markdown).toContain('![pic](./pic.png)');
		expect(await zip.file('documents/pic.png')!.async('uint8array')).toEqual(pic.bytes);
		expect(await zip.file('documents/manual.pdf')!.async('uint8array')).toEqual(
			new Uint8Array([37, 80, 68, 70, 45, 49, 46, 55])
		);
	});

	it('restores nested structure, rewrites package images, preserves external refs and never fetches URLs', async () => {
		const archive = await createRichArchive();
		const fetchSpy = vi.fn(() => {
			throw new Error('restore must never fetch external URLs');
		});
		vi.stubGlobal('fetch', fetchSpy);

		const inspection = await inspectResult(archive);
		expect(inspection.issues.filter((issue) => issue.level === 'blocker')).toEqual([]);
		expect(inspection.sourceKnowledgeName).toBe('Rich Library');
		expect(inspection.summary).toMatchObject({
			documents: 2,
			images: 2,
			otherFiles: 1,
			attachments: 1
		});
		expect(new Set(inspection.directories)).toEqual(new Set(['Guide', 'Guide/Sub', 'attachments']));
		// The manifest and offline reader are skipped metadata, never content.
		expect(inspection.entries.some((entry) => entry.archivePath === 'manifest.json')).toBe(false);
		expect(inspection.entries.some((entry) => entry.archivePath === 'index.html')).toBe(false);
		expect(
			inspection.issues.some((issue) => issue.level === 'skipped' && issue.path === 'index.html')
		).toBe(true);
		expect(
			inspection.issues.some((issue) => issue.level === 'skipped' && issue.path === 'manifest.json')
		).toBe(true);
		expect(
			inspection.issues.some((issue) => issue.level === 'missing' && issue.ref === './gone.png')
		).toBe(true);
		expect(
			inspection.issues.some(
				(issue) => issue.level === 'limited' && issue.ref === 'https://example.com/x.png'
			)
		).toBe(true);

		const plan = planPortableRestore(inspection);
		expect(plan.blockers).toEqual([]);
		// Images must complete before Markdown documents, and originals between them.
		const kinds = plan.operations.map((operation) => operation.kind);
		expect(kinds).toEqual(['image', 'image', 'file', 'document', 'document']);
		const directoryOrder = plan.directories;
		expect(directoryOrder.indexOf('Guide/Sub')).toBeGreaterThan(directoryOrder.indexOf('Guide'));
		expect(directoryOrder).toContain('attachments');

		const { deps, state } = makeMockDeps();
		const progress: string[] = [];
		const report = await restorePortableArchive({
			plan,
			target: { mode: 'new', name: 'Imported Rich' },
			deps,
			onProgress: (item) => progress.push(item.phase)
		});

		expect(report.status).toBe('completed_with_errors');
		expect(report.failed).toEqual([]);
		expect(report.createdKnowledgeBase).toBe(true);
		expect(report.succeeded).toHaveLength(5);
		expect(fetchSpy).not.toHaveBeenCalled();
		expect(state.createdKnowledgeBases).toHaveLength(1);
		expect(state.importAttempts.map((attempt) => attempt.kind)).toEqual([
			'image',
			'image',
			'markdown',
			'markdown'
		]);
		expect(state.uploadCalls).toHaveLength(1);
		expect(state.uploadCalls[0]).toMatchObject({
			name: 'manual.pdf',
			directoryId: 'dir:Guide',
			type: 'application/pdf'
		});
		expect(state.uploadCalls[0].bytes).toEqual(archive.pdfBytes);

		const treeImage = state.byTargetPath.get('Guide/img-tree.png')!;
		const orphanImage = state.byTargetPath.get('attachments/orphan.png')!;
		const readme = state.byTargetPath.get('Guide/readme.md')!;
		const deep = state.byTargetPath.get('Guide/Sub/deep.md')!;
		expect(treeImage.bytes).toEqual(archive.imgTreeBytes);
		expect(orphanImage.bytes).toEqual(archive.orphanBytes);
		expect(treeImage.directoryId).toBe('dir:Guide');
		expect(orphanImage.directoryId).toBe('dir:attachments');
		expect(readme.directoryId).toBe('dir:Guide');
		expect(deep.directoryId).toBe('dir:Guide/Sub');

		expect(readme.text).toContain(`![tree](/api/v1/files/${treeImage.id}/content)`);
		expect(readme.text).toContain(`![orphan](/api/v1/files/${orphanImage.id}/content)`);
		expect(readme.text).toContain('![external](https://example.com/x.png)');
		expect(readme.text).toContain('![missing](./gone.png)');
		expect(readme.text).toContain('`![code](./img-tree.png)`');
		expect(deep.text).toContain(`![tree](/api/v1/files/${treeImage.id}/content)`);
		expect(deep.text).toContain(`![orphan](/api/v1/files/${orphanImage.id}/content)`);
		expect(readme.indexText).not.toContain('/api/v1/files/');
		expect(deep.indexText).not.toContain('/api/v1/files/');

		expect(progress).toContain('directories');
		expect(progress).toContain('images');
		expect(progress).toContain('documents');
		expect(progress[progress.length - 1]).toBe('completed');

		// Re-export the restored in-memory library and verify the package is valid again.
		const reexported = await reexportRestored(state);
		const reexportedInspection = await inspectResult(reexported);
		expect(reexportedInspection.issues.filter((issue) => issue.level === 'blocker')).toEqual([]);
		expect(reexportedInspection.summary).toMatchObject({
			documents: 2,
			images: 2,
			otherFiles: 1
		});
		const zip = await JSZip.loadAsync(await reexported.blob.arrayBuffer());
		const reexportedReadme = await zip.file('documents/Guide/readme.md')!.async('string');
		expect(reexportedReadme).toContain('![tree](./img-tree.png)');
		expect(reexportedReadme).toContain('![orphan](../attachments/orphan.png)');
		expect(reexportedReadme).toContain('![external](https://example.com/x.png)');
		const reexportedDeep = await zip.file('documents/Guide/Sub/deep.md')!.async('string');
		expect(reexportedDeep).toContain('![tree](../img-tree.png)');
		expect(reexportedDeep).toContain('![orphan](../../attachments/orphan.png)');
	});
});

describe('existing target conflicts and no silent overwrite', () => {
	it('skips existing paths, reports them and does not reuse unverified files instead of overwriting', async () => {
		const inspection = await inspectResult(await createCleanArchive());
		const existingFiles = new Map([
			['readme.md', { id: 'old-doc', has_original: true }],
			['pic.png', { id: 'old-pic', has_original: true }],
			['manual.pdf', { id: 'old-pdf', has_original: true }]
		]);
		const plan = planPortableRestore(inspection, {
			existingPaths: existingFiles.keys(),
			existingFiles,
			strategy: 'skip'
		});

		expect(plan.operations).toEqual([]);
		expect(plan.skippedOperations).toHaveLength(3);
		expect(plan.reuseUrls).toEqual({});
		expect(plan.issues.filter((issue) => issue.code === 'existing_conflict_skipped')).toHaveLength(
			3
		);

		const { deps, state } = makeMockDeps();
		const report = await restorePortableArchive({
			plan,
			target: { mode: 'existing', knowledgeId: 'kb-existing', name: 'Existing' },
			deps
		});
		expect(report.status).toBe('completed');
		expect(report.knowledgeId).toBe('kb-existing');
		expect(report.createdKnowledgeBase).toBe(false);
		expect(state.createdKnowledgeBases).toEqual([]);
		expect(state.importAttempts).toEqual([]);
		expect(state.uploadCalls).toEqual([]);
	});

	it('copies conflicts with a unique "(copy)" name when requested and leaves originals untouched', async () => {
		const inspection = await inspectResult(await createCleanArchive());
		const plan = planPortableRestore(inspection, {
			existingPaths: ['readme.md', 'readme (copy).md', 'pic.png'],
			strategy: 'copy'
		});

		const docOp = plan.operations.find((operation) => operation.kind === 'document')!;
		const imageOp = plan.operations.find((operation) => operation.kind === 'image')!;
		expect(docOp.targetPath).toBe('readme (copy 2).md');
		expect(docOp.renamedFrom).toBe('readme.md');
		expect(imageOp.targetPath).toBe('pic (copy).png');
		expect(plan.operations.find((operation) => operation.kind === 'file')?.targetPath).toBe(
			'manual.pdf'
		);
		expect(plan.issues.filter((issue) => issue.code === 'existing_conflict_copied')).toHaveLength(
			2
		);

		const { deps, state } = makeMockDeps();
		const report = await restorePortableArchive({
			plan,
			target: { mode: 'existing', knowledgeId: 'kb-existing', name: 'Existing' },
			deps
		});
		expect(report.status).toBe('completed');
		expect(state.byTargetPath.has('readme (copy 2).md')).toBe(true);
		expect(state.byTargetPath.has('pic (copy).png')).toBe(true);
		expect(state.byTargetPath.has('readme.md')).toBe(false);
		expect(state.byTargetPath.has('pic.png')).toBe(false);
		const copiedPic = state.byTargetPath.get('pic (copy).png')!;
		const copiedDoc = state.byTargetPath.get('readme (copy 2).md')!;
		expect(copiedDoc.text).toContain(`![pic](/api/v1/files/${copiedPic.id}/content)`);
	});

	it('does not bind a newly restored document to a skipped same-name image with different content', async () => {
		const inspection = await inspectResult(await createCleanArchive());
		const plan = planPortableRestore(inspection, {
			existingPaths: ['pic.png'],
			existingFiles: new Map([['pic.png', { id: 'old-pic', has_original: true }]]),
			strategy: 'skip'
		});
		expect(plan.reuseUrls).toEqual({});
		expect(plan.operations.map((operation) => operation.kind)).toEqual(['file', 'document']);

		const { deps, state } = makeMockDeps();
		const report = await restorePortableArchive({
			plan,
			target: { mode: 'existing', knowledgeId: 'kb-existing', name: 'Existing' },
			deps
		});
		expect(report.status).toBe('completed_with_errors');
		expect(state.byTargetPath.has('pic.png')).toBe(false);
		expect(state.byTargetPath.has('readme.md')).toBe(false);
		expect(state.byTargetPath.has('manual.pdf')).toBe(true);
		expect(state.importAttempts).toEqual([]);
		expect(
			report.skipped.some(
				(operation) =>
					operation.targetPath === 'readme.md' &&
					operation.reason === 'conflicting_image_dependency'
			)
		).toBe(true);
		expect(
			report.issues.some(
				(issue) =>
					issue.level === 'skipped' &&
					issue.code === 'conflicting_image_dependency' &&
					issue.ref === './pic.png'
			)
		).toBe(true);
	});

	it('reuses a skipped existing image URL only when it is the same original file id', async () => {
		const inspection = await inspectResult(await createCleanArchive());
		const manifestImage = inspection.manifest!.files.find((entry) => entry.filename === 'pic.png')!;
		const plan = planPortableRestore(inspection, {
			existingPaths: ['pic.png'],
			existingFiles: new Map([['pic.png', { id: manifestImage.file_id, has_original: true }]]),
			strategy: 'skip'
		});
		expect(plan.reuseUrls).toEqual({
			'documents/pic.png': `/api/v1/files/${manifestImage.file_id}/content`
		});
	});
});

describe('hostile archive rejection', () => {
	it('blocks traversal, absolute, backslash, drive, encoded and control paths before decompression', async () => {
		const hostileNames = [
			'../evil.md',
			'/etc/passwd',
			'documents\\evil.md',
			'C:/Windows/evil.md',
			'documents/%2e%2e/evil.md',
			'documents/bad\u0001name.md'
		];
		for (const name of hostileNames) {
			const zip = makeRawZip([{ name, data: bytesOf('x') }]);
			const inspection = await inspectPortableArchive(zip);
			expect(
				inspection.issues.some(
					(issue) => issue.level === 'blocker' && issue.code === 'unsafe_path'
				),
				name
			).toBe(true);
			expect(inspection.entries).toEqual([]);
		}
	});

	it('blocks duplicate, case-colliding and path-conflicting entries', async () => {
		const duplicate = await inspectPortableArchive(
			makeRawZip([
				{ name: 'manifest.json', data: bytesOf('{}') },
				{ name: 'manifest.json', data: bytesOf('{}') }
			])
		);
		expect(duplicate.issues.some((issue) => issue.code === 'duplicate_path')).toBe(true);

		const caseCollision = await inspectPortableArchive(
			makeRawZip([
				{ name: 'documents/A.md', data: bytesOf('a') },
				{ name: 'documents/a.md', data: bytesOf('b') }
			])
		);
		expect(caseCollision.issues.some((issue) => issue.code === 'duplicate_path')).toBe(true);

		const prefixConflict = await inspectPortableArchive(
			makeRawZip([
				{ name: 'documents/Guide', data: bytesOf('file') },
				{ name: 'documents/Guide/a.md', data: bytesOf('nested') }
			])
		);
		expect(prefixConflict.issues.some((issue) => issue.code === 'path_conflict')).toBe(true);
	});

	it('blocks encryption, unsupported compression, zip64 and multi-disk archives', async () => {
		const encrypted = await inspectPortableArchive(
			makeRawZip([{ name: 'documents/a.md', data: bytesOf('x'), flags: 1 }])
		);
		expect(encrypted.issues.some((issue) => issue.code === 'encrypted_entry')).toBe(true);

		const unsupported = await inspectPortableArchive(
			makeRawZip([{ name: 'documents/a.md', data: bytesOf('x'), method: 99 }])
		);
		expect(unsupported.issues.some((issue) => issue.code === 'unsupported_compression')).toBe(true);

		const base = makeRawZip([{ name: 'documents/a.md', data: bytesOf('x') }]);
		const zip64 = base.slice();
		const eocdOffset = zip64.byteLength - 22;
		const zip64View = new DataView(zip64.buffer);
		zip64View.setUint16(eocdOffset + 8, 0xffff, true);
		zip64View.setUint16(eocdOffset + 10, 0xffff, true);
		const zip64Result = await inspectPortableArchive(zip64);
		expect(zip64Result.issues.some((issue) => issue.code === 'zip64_unsupported')).toBe(true);

		const multiDisk = base.slice();
		const multiView = new DataView(multiDisk.buffer);
		multiView.setUint16(eocdOffset + 4, 1, true);
		const multiResult = await inspectPortableArchive(multiDisk);
		expect(multiResult.issues.some((issue) => issue.code === 'multi_disk_zip')).toBe(true);
	});

	it('enforces archive size, entry count, per-file, total-size and compression-ratio limits', async () => {
		const tinyArchive = await inspectPortableArchive(new Uint8Array(64), {
			limits: { maxArchiveBytes: 32 }
		});
		expect(tinyArchive.issues[0]).toMatchObject({ level: 'blocker', code: 'archive_too_large' });

		const tooManyEntries = await inspectPortableArchive(
			makeRawZip([
				{ name: 'manifest.json', data: bytesOf('{}') },
				{ name: 'index.html', data: bytesOf('<html></html>') }
			]),
			{ limits: { maxEntries: 1 } }
		);
		expect(tooManyEntries.issues.some((issue) => issue.code === 'entry_limit_exceeded')).toBe(true);

		const ratioBomb = await inspectPortableArchive(
			makeRawZip([
				{
					name: 'documents/bomb.md',
					data: bytesOf('0123456789'),
					declaredCompressedSize: 10,
					declaredUncompressedSize: 100_000
				}
			])
		);
		expect(ratioBomb.issues.some((issue) => issue.code === 'compression_ratio_exceeded')).toBe(
			true
		);

		const zeroCompressed = await inspectPortableArchive(
			makeRawZip([
				{
					name: 'documents/bomb.md',
					data: new Uint8Array(),
					declaredCompressedSize: 0,
					declaredUncompressedSize: 500
				}
			])
		);
		expect(zeroCompressed.issues.some((issue) => issue.code === 'compression_ratio_exceeded')).toBe(
			true
		);

		const fileLimit: Partial<PortableRestoreLimits> = { maxFileBytes: 100 };
		const tooBigFile = await inspectPortableArchive(
			makeRawZip([
				{
					name: 'documents/big.md',
					data: bytesOf('x'.repeat(10)),
					declaredCompressedSize: 10,
					declaredUncompressedSize: 200
				}
			]),
			{ limits: fileLimit }
		);
		expect(tooBigFile.issues.some((issue) => issue.code === 'file_size_limit_exceeded')).toBe(true);

		const totalLimit: Partial<PortableRestoreLimits> = { maxTotalUncompressedBytes: 100 };
		const tooMuchTotal = await inspectPortableArchive(
			makeRawZip([
				{
					name: 'documents/a.md',
					data: bytesOf('a'.repeat(60)),
					declaredCompressedSize: 60,
					declaredUncompressedSize: 60
				},
				{
					name: 'documents/b.md',
					data: bytesOf('b'.repeat(60)),
					declaredCompressedSize: 60,
					declaredUncompressedSize: 60
				}
			]),
			{ limits: totalLimit }
		);
		expect(tooMuchTotal.issues.some((issue) => issue.code === 'total_size_limit_exceeded')).toBe(
			true
		);
	});

	it('rejects missing/invalid manifests, reserved metadata content and out-of-scope manifest paths', async () => {
		const noManifestZip = new JSZip();
		noManifestZip.file('index.html', '<html></html>');
		const noManifest = await inspectPortableArchive(
			await archiveBytes(await noManifestZip.generateAsync({ type: 'blob' }))
		);
		expect(noManifest.issues.some((issue) => issue.code === 'missing_manifest')).toBe(true);

		const invalidJson = await inspectPortableArchive(
			await makeManifestZip({ 'documents/a.md': '# A' }, '{not-json')
		);
		expect(invalidJson.issues.some((issue) => issue.code === 'invalid_manifest')).toBe(true);

		const wrongFormat = await inspectPortableArchive(
			await makeManifestZip({}, baseManifest({ format: 'other-format' }))
		);
		expect(wrongFormat.issues.some((issue) => issue.code === 'invalid_manifest')).toBe(true);

		const wrongVersion = await inspectPortableArchive(
			await makeManifestZip({}, baseManifest({ version: 2 }))
		);
		expect(wrongVersion.issues.some((issue) => issue.code === 'unsupported_manifest_version')).toBe(
			true
		);

		const reservedAsContent = await inspectPortableArchive(
			await makeManifestZip(
				{ 'index.html': '<html></html>' },
				baseManifest({
					documents: [{ file_id: 'd1', filename: 'index.html', path: 'index.html' }]
				})
			)
		);
		expect(
			reservedAsContent.issues.some((issue) => issue.code === 'reserved_metadata_as_content')
		).toBe(true);

		const outsideScope = await inspectPortableArchive(
			await makeManifestZip(
				{ 'attachments/x.md': '# X' },
				baseManifest({
					documents: [{ file_id: 'd1', filename: 'x.md', path: 'attachments/x.md' }]
				})
			)
		);
		expect(outsideScope.issues.some((issue) => issue.code === 'manifest_path_outside_scope')).toBe(
			true
		);

		const duplicateManifestPath = await inspectPortableArchive(
			await makeManifestZip(
				{ 'documents/a.md': '# A' },
				baseManifest({
					documents: [
						{ file_id: 'd1', filename: 'a.md', path: 'documents/a.md' },
						{ file_id: 'd2', filename: 'a.md', path: 'documents/a.md' }
					]
				})
			)
		);
		expect(
			duplicateManifestPath.issues.some((issue) => issue.code === 'duplicate_manifest_path')
		).toBe(true);

		const unsafeManifestPath = await inspectPortableArchive(
			await makeManifestZip(
				{ 'documents/a.md': '# A' },
				baseManifest({
					documents: [{ file_id: 'd1', filename: 'a.md', path: 'documents/../evil.md' }]
				})
			)
		);
		expect(unsafeManifestPath.issues.some((issue) => issue.code === 'unsafe_path')).toBe(true);

		const unsafeAttachmentPath = await inspectPortableArchive(
			await makeManifestZip(
				{ 'documents/a.md': '# A' },
				baseManifest({
					documents: [
						{
							file_id: 'd1',
							filename: 'a.md',
							path: 'documents/a.md',
							attachments: [{ ref: '../evil.png', path: '../evil.png', status: 'ready' }]
						}
					]
				})
			)
		);
		expect(unsafeAttachmentPath.issues.some((issue) => issue.code === 'unsafe_path')).toBe(true);
	});

	it('reports missing zip members and skips unreferenced entries without blocking valid content', async () => {
		const archive = await makeManifestZip(
			{
				'documents/ok.md': '# OK',
				'documents/extra.md': '# Not in manifest',
				'index.html': '<html></html>'
			},
			baseManifest({
				documents: [
					{ file_id: 'd1', filename: 'ok.md', path: 'documents/ok.md' },
					{ file_id: 'd2', filename: 'missing.md', path: 'documents/missing.md' }
				]
			})
		);
		const inspection = await inspectPortableArchive(archive);
		expect(inspection.issues.some((issue) => issue.level === 'blocker')).toBe(false);
		expect(
			inspection.issues.some(
				(issue) => issue.level === 'missing' && issue.code === 'missing_manifest_entry'
			)
		).toBe(true);
		expect(
			inspection.issues.some(
				(issue) =>
					issue.level === 'skipped' &&
					issue.code === 'unreferenced_zip_entry' &&
					issue.path === 'documents/extra.md'
			)
		).toBe(true);
		expect(inspection.entries.map((entry) => entry.archivePath)).toEqual([
			'documents/ok.md',
			'documents/missing.md'
		]);
		expect(
			inspection.entries.find((entry) => entry.archivePath === 'documents/missing.md')?.available
		).toBe(false);

		const plan = planPortableRestore(inspection);
		expect(plan.operations.map((operation) => operation.archivePath)).toEqual(['documents/ok.md']);
		expect(plan.blockers).toEqual([]);
		const { deps, state } = makeMockDeps();
		const report = await restorePortableArchive({
			plan,
			target: { mode: 'new', name: 'Partial' },
			deps
		});
		expect(report.status).toBe('completed_with_errors');
		expect(report.failed).toEqual([]);
		expect(state.importAttempts.map((attempt) => attempt.sourcePath)).toEqual(['ok.md']);
		expect(state.byTargetPath.has('extra.md')).toBe(false);
	});

	it('refuses to restore a plan that has blockers', async () => {
		const inspection = await inspectPortableArchive(
			makeRawZip([{ name: '../evil.md', data: bytesOf('x') }])
		);
		const plan = planPortableRestore(inspection);
		expect(plan.blockers.length).toBeGreaterThan(0);
		const { deps, state } = makeMockDeps();
		await expect(
			restorePortableArchive({ plan, target: { mode: 'new', name: 'Nope' }, deps })
		).rejects.toBeInstanceOf(PortableRestoreBlockedError);
		expect(state.createdKnowledgeBases).toEqual([]);
		expect(state.importAttempts).toEqual([]);
		expect(state.uploadCalls).toEqual([]);
	});
});

describe('markdown image rewriting during restore', () => {
	it('rewrites only package-internal ready images and leaves external, data, unsafe and missing refs verbatim', () => {
		const urlMap = new Map([['attachments/good.png', '/api/v1/files/new-image/content']]);
		const known = new Set(['attachments/good.png', 'attachments/none.png', 'manifest.json']);
		const source = [
			'![good](../../attachments/good.png)',
			'![ext](https://example.org/a.png)',
			'![data](data:image/png;base64,AAAA)',
			'![blob](blob:https://example.org/1)',
			'![absolute](/etc/passwd)',
			'![escape](../../../../secret.png)',
			'![missing](../../attachments/none.png)',
			'![reserved](../../manifest.json)',
			'<img src="../../attachments/good.png" alt="html">'
		].join('\n');

		const rewritten = rewriteRestoredMarkdown(source, 'documents/sub/doc.md', urlMap, known);
		expect(rewritten.content).toContain('![good](/api/v1/files/new-image/content)');
		expect(rewritten.content).toContain('<img src="/api/v1/files/new-image/content" alt="html">');
		expect(rewritten.content).toContain('![ext](https://example.org/a.png)');
		expect(rewritten.content).toContain('![data](data:image/png;base64,AAAA)');
		expect(rewritten.content).toContain('![blob](blob:https://example.org/1)');
		expect(rewritten.content).toContain('![absolute](/etc/passwd)');
		expect(rewritten.content).toContain('![escape](../../../../secret.png)');
		expect(rewritten.content).toContain('![missing](../../attachments/none.png)');
		expect(rewritten.content).toContain('![reserved](../../manifest.json)');
		expect(rewritten.external).toEqual(
			expect.arrayContaining([
				'https://example.org/a.png',
				'data:image/png;base64,AAAA',
				'blob:https://example.org/1'
			])
		);
		expect(rewritten.unresolved).toEqual(
			expect.arrayContaining([
				expect.objectContaining({ ref: '/etc/passwd', path: null, code: 'unsafe_image_reference' }),
				expect.objectContaining({
					ref: '../../../../secret.png',
					path: null,
					code: 'unsafe_image_reference'
				}),
				expect.objectContaining({
					ref: '../../attachments/none.png',
					path: 'attachments/none.png',
					code: 'image_not_restored'
				}),
				expect.objectContaining({
					ref: '../../manifest.json',
					path: 'manifest.json',
					code: 'reserved_metadata_reference'
				})
			])
		);
		expect(
			rewritten.unresolved.find((item) => item.ref === '../../files/gone.png')
		).toBeUndefined();
	});
});

describe('retry, confirmation and cancellation', () => {
	it('confirms an unconfirmed import through the operation endpoint without re-uploading', async () => {
		let thrown = false;
		const { deps, state } = makeMockDeps({
			importImpl: async () => {
				if (!thrown) {
					thrown = true;
					throw new KnowledgeImportError(
						'The server response was lost; check the operation before retrying.',
						'confirmation',
						'pending',
						undefined,
						true
					);
				}
			}
		});
		const inspection = await inspectResult(await createCleanArchive());
		const plan = planPortableRestore(inspection);
		const report = await restorePortableArchive({
			plan,
			target: { mode: 'new', name: 'Confirmed' },
			deps
		});

		expect(report.status).toBe('completed');
		expect(report.failed).toEqual([]);
		expect(report.succeeded).toHaveLength(3);
		expect(state.importAttempts).toHaveLength(2);
		expect(state.confirmCalls).toHaveLength(1);
		expect(state.files.size).toBe(3);
	});

	it('keeps the pending operation on confirmation failure and resumes without repeating completed files', async () => {
		let confirmFailures = 0;
		let imageImportThrown = false;
		const { deps, state } = makeMockDeps({
			importImpl: async (input) => {
				if (input.kind === 'image' && !imageImportThrown) {
					imageImportThrown = true;
					throw new KnowledgeImportError(
						'The server response was lost; check the operation before retrying.',
						'confirmation',
						'pending',
						undefined,
						true
					);
				}
			},
			confirmImpl: async () => {
				if (confirmFailures === 0) {
					confirmFailures++;
					throw new Error('confirmation endpoint unavailable');
				}
			}
		});
		const inspection = await inspectResult(await createCleanArchive());
		const plan = planPortableRestore(inspection);
		const target = { mode: 'new' as const, name: 'Retryable' };
		const first = await restorePortableArchive({ plan, target, deps });

		expect(first.status).toBe('completed_with_errors');
		expect(first.failed).toHaveLength(1);
		expect(first.failed[0]).toMatchObject({
			kind: 'image',
			stage: 'confirmation',
			retryable: true
		});
		const pendingId = first.failed[0].pendingOperationId;
		expect(typeof pendingId).toBe('string');
		expect(first.failed[0].operationId).toBe(pendingId);
		expect(first.resume?.pendingOperations['documents/pic.png']).toBe(pendingId);
		expect(first.resume?.completed['documents/readme.md']).toBeDefined();
		expect(first.resume?.completed['documents/manual.pdf']).toBeDefined();
		expect(state.createdKnowledgeBases).toHaveLength(1);
		expect(state.importAttempts).toHaveLength(2); // image attempt + readme; pdf upload is separate
		expect(state.confirmCalls).toHaveLength(1);
		expect(state.files.size).toBe(2);

		const second = await restorePortableArchive({
			plan,
			target,
			deps,
			resume: first.resume
		});
		expect(second.status).toBe('completed');
		expect(second.targetMode).toBe('resume');
		expect(second.knowledgeId).toBe(first.knowledgeId);
		expect(second.failed).toEqual([]);
		expect(second.succeeded).toHaveLength(3);
		expect(state.createdKnowledgeBases).toHaveLength(1);
		expect(state.importAttempts).toHaveLength(2);
		expect(state.confirmCalls).toHaveLength(2);
		expect(state.uploadCalls).toHaveLength(1);
		expect(state.files.size).toBe(3);
		expect(second.resume?.pendingOperations).toEqual({});
	});

	it('retries only the failed original upload and preserves completed image/document imports', async () => {
		let uploadFailures = 0;
		const { deps, state } = makeMockDeps({
			uploadImpl: async () => {
				if (uploadFailures === 0) {
					uploadFailures++;
					throw new Error('network down during original upload');
				}
			}
		});
		const inspection = await inspectResult(await createCleanArchive());
		const plan = planPortableRestore(inspection);
		const target = { mode: 'new' as const, name: 'Upload Retry' };

		const first = await restorePortableArchive({ plan, target, deps });
		expect(first.status).toBe('completed_with_errors');
		expect(first.failed).toHaveLength(1);
		expect(first.failed[0]).toMatchObject({
			kind: 'file',
			targetPath: 'manual.pdf',
			stage: 'upload',
			retryable: true
		});
		expect(first.succeeded.map((entry) => entry.kind).sort()).toEqual(['document', 'image']);
		expect(state.uploadCalls).toHaveLength(1);
		expect(state.importAttempts).toHaveLength(2);

		const second = await restorePortableArchive({ plan, target, deps, resume: first.resume });
		expect(second.status).toBe('completed');
		expect(second.succeeded).toHaveLength(3);
		expect(state.uploadCalls).toHaveLength(2);
		expect(state.importAttempts).toHaveLength(2);
		expect(state.createdKnowledgeBases).toHaveLength(1);
		expect(state.files.size).toBe(3);
	});

	it('cancels between operations and resumes only pending work', async () => {
		const { deps, state } = makeMockDeps();
		const inspection = await inspectResult(await createCleanArchive());
		const plan = planPortableRestore(inspection);
		const target = { mode: 'new' as const, name: 'Cancelled' };

		const first = await restorePortableArchive({
			plan,
			target,
			deps,
			shouldCancel: () => state.importDetails.length >= 1
		});
		expect(first.status).toBe('cancelled');
		expect(first.succeeded).toHaveLength(1);
		expect(first.succeeded[0].kind).toBe('image');
		expect(first.pending.sort()).toEqual(['documents/manual.pdf', 'documents/readme.md']);
		expect(first.resume?.completed['documents/pic.png']).toBeDefined();
		expect(state.files.size).toBe(1);

		const second = await restorePortableArchive({ plan, target, deps, resume: first.resume });
		expect(second.status).toBe('completed');
		expect(second.succeeded).toHaveLength(3);
		expect(state.createdKnowledgeBases).toHaveLength(1);
		expect(state.importAttempts).toHaveLength(2);
		expect(state.uploadCalls).toHaveLength(1);
		expect(state.files.size).toBe(3);
	});

	it('reports a fatal target creation error and can retry from scratch', async () => {
		let attempts = 0;
		const { deps, state } = makeMockDeps();
		const originalCreate = deps.createKnowledgeBase;
		deps.createKnowledgeBase = async (name, description) => {
			attempts++;
			if (attempts === 1) throw new Error('knowledge create failed');
			return originalCreate(name, description);
		};
		const inspection = await inspectResult(await createCleanArchive());
		const plan = planPortableRestore(inspection);
		const first: PortableRestoreReport = await restorePortableArchive({
			plan,
			target: { mode: 'new', name: 'Target Retry' },
			deps
		});
		expect(first.status).toBe('failed');
		expect(first.fatalStage).toBe('target');
		expect(first.resume).toBeNull();
		expect(first.knowledgeId).toBeNull();
		expect(state.importAttempts).toEqual([]);
		expect(state.uploadCalls).toEqual([]);

		const second = await restorePortableArchive({
			plan,
			target: { mode: 'new', name: 'Target Retry' },
			deps
		});
		expect(second.status).toBe('completed');
		expect(second.succeeded).toHaveLength(3);
	});

	it('uses safe defaults when no limits are supplied', () => {
		expect(DEFAULT_PORTABLE_RESTORE_LIMITS.maxEntries).toBeGreaterThan(0);
		expect(DEFAULT_PORTABLE_RESTORE_LIMITS.maxCompressionRatio).toBeGreaterThan(1);
		expect(DEFAULT_PORTABLE_RESTORE_LIMITS.maxTotalUncompressedBytes).toBeGreaterThanOrEqual(
			DEFAULT_PORTABLE_RESTORE_LIMITS.maxFileBytes
		);
	});
	it('falls back to the filename when a restored Markdown document has empty index text', async () => {
		const inspection = await inspectPortableArchive(
			await makeManifestZip(
				{ 'documents/empty.md': '' },
				baseManifest({
					documents: [{ file_id: 'd1', filename: 'empty.md', path: 'documents/empty.md' }]
				})
			)
		);
		expect(inspection.issues.some((issue) => issue.level === 'blocker')).toBe(false);
		const plan = planPortableRestore(inspection);
		const { deps, state } = makeMockDeps();
		const report = await restorePortableArchive({
			plan,
			target: { mode: 'new', name: 'Empty Doc' },
			deps
		});
		expect(report.status).toBe('completed');
		expect(state.importDetails).toHaveLength(1);
		expect(state.importDetails[0].input.indexText).toBe('empty.md');
		expect(state.importDetails[0].text).toBe('');
	});
});

describe('real API dependency wiring', () => {
	it('reuses knowledge, import, operation confirmation and file upload APIs with authorization', async () => {
		let importResult: KnowledgeImportResult | null = null;
		const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
			const url = String(input);
			const headers = init?.headers as Record<string, string> | undefined;
			expect(
				headers?.authorization ?? (init?.headers as Headers)?.get?.('authorization')
			).toContain('Bearer tok');
			const json = (body: unknown) =>
				new Response(JSON.stringify(body), {
					status: 200,
					headers: { 'content-type': 'application/json' }
				});
			if (url.endsWith('/knowledge/create')) {
				const body = JSON.parse(String(init?.body));
				expect(body).toMatchObject({
					name: 'Restored API',
					description: 'desc',
					access_grants: []
				});
				return json({ id: 'kb-new', name: 'Restored API' });
			}
			if (url.endsWith('/knowledge/kb-new/directory/batch')) {
				const body = JSON.parse(String(init?.body));
				expect(body.directories).toEqual(['Guide', 'Guide/Sub']);
				return json({ Guide: 'dir-guide', 'Guide/Sub': 'dir-sub' });
			}
			if (url.endsWith('/knowledge/kb-new/import/file')) {
				const form = init?.body as FormData;
				importResult = {
					file_id: 'doc-1',
					directory_id: String(form.get('directory_id') ?? '') || null,
					source_path: String(form.get('source_path')),
					operation_id: String(form.get('operation_id')),
					status: 'completed',
					indexed: form.get('kind') === 'markdown'
				};
				expect(form.get('kind')).toBe('markdown');
				expect(form.get('index_text')).toBe('searchable text');
				return json(importResult);
			}
			if (url.endsWith('/knowledge/kb-new/import/operations/op-1')) {
				expect(importResult).not.toBeNull();
				return json(importResult);
			}
			if (url.endsWith('/knowledge/kb-new/file/add')) {
				const body = JSON.parse(String(init?.body));
				expect(body).toEqual({
					file_id: 'upload-1',
					directory_id: 'dir-guide',
					process: false
				});
				return json({ id: 'kb-new', files: [{ id: 'upload-1' }] });
			}
			if (url.includes('/files/?') && url.includes('managed_temporary=true')) {
				expect(url).toContain('process=false');
				const form = init?.body as FormData;
				expect(JSON.parse(String(form.get('metadata')))).toMatchObject({
					knowledge_id: 'kb-new',
					directory_id: 'dir-guide'
				});
				return json({ id: 'upload-1' });
			}
			if (url.includes('/files/upload-1/process/status')) {
				throw new Error('Original uploads must not stream processing status');
			}
			throw new Error(`Unexpected request: ${url}`);
		});
		vi.stubGlobal('fetch', fetchMock);

		const deps = createPortableRestoreDeps('tok');
		await expect(deps.createKnowledgeBase('Restored API', 'desc')).resolves.toEqual({
			id: 'kb-new',
			name: 'Restored API'
		});
		await expect(deps.createDirectories('kb-new', ['Guide', 'Guide/Sub'])).resolves.toEqual({
			Guide: 'dir-guide',
			'Guide/Sub': 'dir-sub'
		});
		const input: KnowledgeImportFile = {
			file: new File(['# Hello'], 'a.md', { type: 'text/markdown' }),
			kind: 'markdown',
			directoryId: 'dir-guide',
			sourcePath: 'Guide/a.md',
			sourceHash: 'hash',
			operationId: 'op-1',
			indexText: 'searchable text'
		};
		await expect(deps.importFile('kb-new', input)).resolves.toMatchObject({
			file_id: 'doc-1',
			operation_id: 'op-1',
			status: 'completed'
		});
		await expect(deps.confirmOperation('kb-new', 'op-1')).resolves.toMatchObject({
			file_id: 'doc-1',
			operation_id: 'op-1'
		});
		await expect(
			deps.uploadOriginalFile(
				'kb-new',
				new File(['%PDF'], 'manual.pdf', { type: 'application/pdf' }),
				'dir-guide'
			)
		).resolves.toEqual({ id: 'upload-1' });
		expect(fetchMock).toHaveBeenCalled();
	});
});

describe('knowledge list restore wiring', () => {
	it('mounts the standalone restore component without touching other list behavior', () => {
		const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
		const home = read('../components/workspace/Knowledge.svelte');
		expect(home).toContain(
			"import KnowledgeArchiveRestore from './Knowledge/KnowledgeArchiveRestore.svelte'"
		);
		expect(home).toContain('<KnowledgeArchiveRestore items={items} onRestored={init} />');
		expect(home).toContain('fetchPortableKnowledgeArchive');
		expect(home).toContain('exportHandler');

		const component = read('../components/workspace/Knowledge/KnowledgeArchiveRestore.svelte');
		expect(component).toContain('inspectPortableArchive');
		expect(component).toContain('planPortableRestore');
		expect(component).toContain('restorePortableArchive');
		expect(component).toContain('createPortableRestoreDeps');
		expect(component).toContain('createBilingual');
		expect(component).not.toContain('translation.json');
		expect(component).toContain('knowledge-restore-blockers');
		expect(component).toContain('knowledge-restore-preview');
		expect(component).toContain('knowledge-restore-retry');
	});
});
