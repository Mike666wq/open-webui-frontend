import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
	AUTH_HREF,
	KNOWLEDGE_HREF,
	NEW_CHAT_HREF,
	NEW_NOTE_HREF,
	NOTES_HREF,
	READING_CONTINUITY_PREFIX,
	READING_POSITION_PREFIX,
	RECORDINGS_HREF,
	buildFileResume,
	buildHomeLoadKey,
	buildNoteResume,
	canUseKnowledge,
	canUseNotes,
	canUseRecordings,
	collectReadingCandidates,
	displayNameOf,
	formatDateLabel,
	formatDuration,
	formatRelativeTime,
	greetingForHour,
	knowledgeFileHref,
	knowledgeHref,
	knowledgeIdFromFileRecord,
	knowledgeNameFromList,
	matchKnowledgeFile,
	normalizeKnowledge,
	normalizeNotes,
	normalizeRecordings,
	normalizeTimestampMs,
	noteEditHref,
	noteHref,
	parseReadingKey,
	progressPercent,
	quickNoteTitle,
	readReadingFileOwners,
	recordingHref,
	recordingStateLabel,
	rememberReadingFileOwner,
	readingFileOwnerStorageKey,
	type HomeStorage
} from './homeData';

const here = dirname(fileURLToPath(import.meta.url));
const homeSource = readFileSync(join(here, 'Home.svelte'), 'utf8');
const dataSource = readFileSync(join(here, 'homeData.ts'), 'utf8');
const fileViewerSource = readFileSync(
	join(here, '../workspace/Knowledge/KnowledgeBase/FileViewer.svelte'),
	'utf8'
);

const memoryStorage = (entries: Record<string, string>): HomeStorage => {
	const map = new Map(Object.entries(entries));
	return {
		get length() {
			return map.size;
		},
		key: (index: number) => Array.from(map.keys())[index] ?? null,
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => {
			map.set(key, value);
		}
	};
};

const USER = { id: 'user-1', name: 'Lin', role: 'user', permissions: { features: { notes: true }, workspace: { knowledge: true } } };
const FEATURES = { features: { enable_notes: true, enable_recording_documents: true } };
const NOW = Date.UTC(2026, 0, 10, 12, 0, 0);

describe('home permissions mirror the sidebar gates', () => {
	it('requires the notes feature flag and an active role', () => {
		expect(canUseNotes(FEATURES, USER)).toBe(true);
		expect(canUseNotes({ features: { enable_notes: false } }, USER)).toBe(false);
		expect(canUseNotes(undefined, USER)).toBe(false);
		expect(canUseNotes(FEATURES, { ...USER, role: 'pending' })).toBe(false);
		expect(canUseNotes(FEATURES, null)).toBe(false);
		expect(canUseNotes(FEATURES, undefined)).toBe(false);
	});

	it('honours per-user notes and workspace permissions, with admin bypass', () => {
		expect(canUseNotes(FEATURES, { ...USER, permissions: { features: { notes: false } } })).toBe(false);
		expect(canUseNotes(FEATURES, { id: 'a', role: 'admin', permissions: {} })).toBe(true);
		expect(canUseKnowledge(USER)).toBe(true);
		expect(canUseKnowledge({ ...USER, permissions: { workspace: { knowledge: false } } })).toBe(false);
		expect(canUseKnowledge({ ...USER, permissions: {} })).toBe(false);
		expect(canUseKnowledge({ id: 'a', role: 'admin', permissions: {} })).toBe(true);
		expect(canUseKnowledge({ ...USER, role: 'pending' })).toBe(false);
	});

	it('only enables recordings when both feature flags and notes access are present', () => {
		expect(canUseRecordings(FEATURES, USER)).toBe(true);
		expect(canUseRecordings({ features: { enable_notes: true, enable_recording_documents: false } }, USER)).toBe(false);
		expect(canUseRecordings({ features: { enable_recording_documents: true } }, USER)).toBe(false);
		expect(
			canUseRecordings(FEATURES, { ...USER, permissions: { features: { notes: false }, workspace: { knowledge: true } } })
		).toBe(false);
	});

	it('changes the load key on account or permission changes', () => {
		const base = buildHomeLoadKey(USER, FEATURES);
		expect(buildHomeLoadKey({ ...USER, id: 'user-2' }, FEATURES)).not.toBe(base);
		expect(buildHomeLoadKey({ ...USER, permissions: { workspace: { knowledge: false } } }, FEATURES)).not.toBe(base);
		expect(buildHomeLoadKey(USER, { features: { enable_notes: false } })).not.toBe(base);
		expect(buildHomeLoadKey(null, FEATURES)).toContain('inactive');
		expect(buildHomeLoadKey({ id: 'a', role: 'pending' }, FEATURES)).toContain('inactive');
	});

	it('reads a real display name without inventing one', () => {
		expect(displayNameOf(USER)).toBe('Lin');
		expect(displayNameOf({ id: 'u', email: 'a@b.c', role: 'user' })).toBe('a@b.c');
		expect(displayNameOf({ id: 'u', role: 'user' })).toBe('');
		expect(displayNameOf(null)).toBe('');
	});
});

describe('deep links point at existing routes', () => {
	it('keeps the required new chat href', () => {
		expect(NEW_CHAT_HREF).toBe('/?chat=1');
		expect(dataSource).toContain("NEW_CHAT_HREF = '/?chat=1'");
	});

	it('builds encoded routes for notes, knowledge files and recordings', () => {
		expect(noteHref('n 1')).toBe('/notes/n%201');
		expect(noteHref('n1', 'p/2')).toBe('/notes/n1?page=p%2F2');
		expect(noteEditHref('n1')).toBe('/notes/n1?edit=1');
		expect(knowledgeHref('k1')).toBe('/workspace/knowledge/k1');
		expect(knowledgeFileHref('k1', 'f 2')).toBe('/workspace/knowledge/k1?file=f%202');
		expect(recordingHref()).toBe('/notes/recordings');
		expect(recordingHref('r1')).toBe('/notes/recordings?id=r1');
		expect([NOTES_HREF, NEW_NOTE_HREF, KNOWLEDGE_HREF, RECORDINGS_HREF, AUTH_HREF]).toEqual([
			'/notes',
			'/notes/new',
			'/workspace/knowledge',
			'/notes/recordings',
			'/auth'
		]);
	});
});

describe('formatting and normalisation never invent data', () => {
	it('normalises microseconds, milliseconds and seconds to ms', () => {
		expect(normalizeTimestampMs(1_700_000_000_000_000)).toBe(1_700_000_000_000);
		expect(normalizeTimestampMs(1_700_000_000_000)).toBe(1_700_000_000_000);
		expect(normalizeTimestampMs(1_700_000_000)).toBe(1_700_000_000_000);
		expect(normalizeTimestampMs(0)).toBe(0);
		expect(normalizeTimestampMs('nope')).toBe(0);
		expect(normalizeTimestampMs(null)).toBe(0);
	});

	it('normalises nanosecond note timestamps from notes.py time_ns()', () => {
		expect(normalizeTimestampMs(1_700_000_000_000_000_000)).toBe(1_700_000_000_000);
		expect(normalizeTimestampMs(1_700_000_060_000_000_000)).toBe(1_700_000_060_000);
		const notes = normalizeNotes({
			items: [
				{ id: 'old-ns', title: 'Old', updated_at: 1_700_000_000_000_000_000 },
				{ id: 'new-ns', title: 'New', updated_at: 1_700_000_500_000_000_000 }
			]
		});
		expect(notes.map((note) => note.id)).toEqual(['new-ns', 'old-ns']);
		expect(notes[1].updatedAt).toBe(1_700_000_000_000);
		expect(formatRelativeTime(notes[1].updatedAt, 'zh-CN', 1_700_000_000_000 + 3 * 86_400_000)).toBe(
			'3 天前'
		);
	});

	it('formats relative time and date labels bilingually', () => {
		expect(formatRelativeTime(NOW - 30_000, 'zh-CN', NOW)).toBe('刚刚');
		expect(formatRelativeTime(NOW - 30_000, 'en-US', NOW)).toBe('just now');
		expect(formatRelativeTime(NOW - 5 * 60_000, 'zh-CN', NOW)).toBe('5 分钟前');
		expect(formatRelativeTime(NOW - 3 * 3_600_000, 'en-US', NOW)).toBe('3h ago');
		expect(formatRelativeTime(NOW - 26 * 3_600_000, 'zh-CN', NOW)).toBe('昨天');
		expect(formatRelativeTime(NOW - 3 * 86_400_000, 'en-US', NOW)).toBe('3d ago');
		expect(formatRelativeTime(0, 'zh-CN', NOW)).toBe('');
		expect(formatDateLabel(new Date(2026, 11, 19), 'zh-CN')).toBe('12 月 19 日');
		expect(formatDateLabel(new Date(2026, 11, 19), 'en-US')).toBe('Dec 19');
	});

	it('formats durations and states honestly', () => {
		expect(formatDuration(0)).toBe('');
		expect(formatDuration(59)).toBe('0:59');
		expect(formatDuration(125)).toBe('2:05');
		expect(formatDuration(3661)).toBe('1:01:01');
		expect(recordingStateLabel('completed', 'zh-CN')).toBe('已完成');
		expect(recordingStateLabel('transcribing', 'en-US')).toBe('Transcribing');
		expect(recordingStateLabel('mystery', 'en-US')).toBe('mystery');
		expect(recordingStateLabel('', 'zh-CN')).toBe('');
	});

	it('greets by hour and computes numeric progress only when real', () => {
		expect(greetingForHour(8, 'zh-CN')).toBe('早上好');
		expect(greetingForHour(15, 'en-US')).toBe('Good afternoon');
		expect(greetingForHour(21, 'zh-CN')).toBe('晚上好');
		expect(progressPercent(null)).toBeNull();
		expect(progressPercent(undefined)).toBeNull();
		expect(progressPercent(0)).toBe(0);
		expect(progressPercent(0.426)).toBe(43);
		expect(progressPercent(2)).toBe(100);
		expect(progressPercent(-1)).toBe(0);
	});

	it('derives a quick note title from the user draft only', () => {
		expect(quickNoteTitle('## 我的想法\n第二行', 'Quick note')).toBe('我的想法');
		expect(quickNoteTitle('- 记一件事', 'Quick note')).toBe('记一件事');
		expect(quickNoteTitle('   \n  ', '随手记')).toBe('随手记');
		const long = quickNoteTitle('一'.repeat(60), '随手记');
		expect(Array.from(long).length).toBe(49);
		expect(long.endsWith('…')).toBe(true);
	});

	it('normalises note rows, sorting newest first and dropping malformed rows', () => {
		const notes = normalizeNotes({
			total: 4,
			items: [
				{ id: 'a', title: ' Old ', updated_at: 1_700_000_000_000_000, write_access: false },
				{ id: 'b', title: 'New', updated_at: 1_800_000_000_000_000 },
				{ id: 'a', title: 'Duplicate', updated_at: 1_900_000_000_000_000 },
				{ title: 'No id', updated_at: 1_900_000_000_000_000 },
				null
			]
		});
		expect(notes.map((note) => note.id)).toEqual(['b', 'a']);
		expect(notes[1]).toEqual({ id: 'a', title: 'Old', updatedAt: 1_700_000_000_000, writeAccess: false });
		expect(normalizeNotes(null)).toEqual([]);
	});

	it('normalises knowledge bases with real counts and timestamps', () => {
		const bases = normalizeKnowledge({
			items: [
				{ id: 1, name: ' Base A ', description: ' desc ', file_count: 3, updated_at: 1_700_000_100 },
				{ id: '2', name: 'Base B', data: { file_ids: ['f1', 'f2'] }, updated_at: 1_700_000_200 },
				{ id: '3', name: 'No count' },
				{ name: 'No id' }
			]
		});
		expect(bases.map((base) => base.id)).toEqual(['2', '1', '3']);
		expect(bases[0]).toMatchObject({ id: '2', name: 'Base B', fileCount: 2 });
		expect(bases[1]).toMatchObject({ id: '1', name: 'Base A', description: 'desc', fileCount: 3 });
		expect(bases[1].updatedAt).toBe(1_700_000_100_000);
		expect(bases[2].fileCount).toBeNull();
		expect(normalizeKnowledge([])).toEqual([]);
	});

	it('normalises recording jobs without inventing titles or durations', () => {
		const jobs = normalizeRecordings([
			{ id: 'r1', title: '', state: 'completed', duration: 0, created_at: 100 },
			{ id: 'r2', title: 'Lecture', state: 'transcribing', duration: -4, created_at: 300 },
			{ id: 'r3', title: 'Older', state: 'failed', duration: 61 },
			{ id: 'r2', title: 'Duplicate' }
		]);
		expect(jobs.map((job) => job.id)).toEqual(['r2', 'r1', 'r3']);
		expect(jobs[0]).toMatchObject({ id: 'r2', title: 'Lecture', state: 'transcribing', duration: 0 });
		expect(jobs[1]).toMatchObject({ id: 'r1', title: '', duration: 0, createdAt: 100_000 });
		expect(jobs[2].duration).toBe(61);
		expect(normalizeRecordings({ items: [] })).toEqual([]);
	});
});

describe('reading-record discovery', () => {
	it('parses note and knowledge reading keys and rejects others', () => {
		expect(parseReadingKey('note:user-1:note-2:page-3')).toEqual({
			kind: 'note',
			userId: 'user-1',
			resourceId: 'note-2',
			pageId: 'page-3'
		});
		expect(parseReadingKey('knowledge:user-1:file:with:colons')).toEqual({
			kind: 'knowledge',
			userId: 'user-1',
			resourceId: 'file:with:colons'
		});
		expect(parseReadingKey('note:user-1:note-2')).toBeNull();
		expect(parseReadingKey('knowledge:user-1:')).toBeNull();
		expect(parseReadingKey('other:user-1:x')).toBeNull();
		expect(parseReadingKey('')).toBeNull();
	});

	it('collects only the current user real records, newest first', () => {
		const storage = memoryStorage({
			[`${READING_CONTINUITY_PREFIX}note:user-1:note-a:page-1`]: JSON.stringify({
				progress: 0.42,
				updated_at: 1_700_000_000_000
			}),
			[`${READING_POSITION_PREFIX}note:user-1:note-a:page-1`]: JSON.stringify({ scrollTop: 320 }),
			[`${READING_CONTINUITY_PREFIX}knowledge:user-1:file-9`]: JSON.stringify({
				progress: 0.7,
				updated_at: 1_700_000_500_000
			}),
			[`${READING_POSITION_PREFIX}note:user-1:note-b:page-2`]: JSON.stringify({
				scrollTop: 160,
				anchor: { quote: 'q', offset: 1, progress: 0.2, scrollTop: 160 }
			}),
			[`${READING_POSITION_PREFIX}note:user-1:note-zero:main`]: JSON.stringify({ scrollTop: 0 }),
			[`${READING_CONTINUITY_PREFIX}note:user-2:note-other:main`]: JSON.stringify({
				progress: 0.5,
				updated_at: 1_800_000_000_000
			}),
			[`${READING_CONTINUITY_PREFIX}note:user-1:broken:main`]: '{not json',
			'unrelated:key': 'value'
		});

		const candidates = collectReadingCandidates(storage, 'user-1');
		expect(candidates.map((candidate) => candidate.key)).toEqual([
			'knowledge:user-1:file-9',
			'note:user-1:note-a:page-1',
			'note:user-1:note-b:page-2'
		]);
		expect(candidates[0]).toMatchObject({ kind: 'knowledge', resourceId: 'file-9', progress: 0.7, updatedAt: 1_700_000_500_000 });
		expect(candidates[1]).toMatchObject({ kind: 'note', resourceId: 'note-a', pageId: 'page-1', progress: 0.42 });
		expect(candidates[2]).toMatchObject({ kind: 'note', resourceId: 'note-b', pageId: 'page-2', progress: 0.2, updatedAt: 0 });
		expect(collectReadingCandidates(storage, '')).toEqual([]);
		expect(collectReadingCandidates(null, 'user-1')).toEqual([]);
		expect(collectReadingCandidates({ getItem: () => null }, 'user-1')).toEqual([]);
	});

	it('fills a missing continuity progress from a stored anchor position', () => {
		const storage = memoryStorage({
			[`${READING_CONTINUITY_PREFIX}note:user-1:note-a:main`]: JSON.stringify({
				updated_at: 1_700_000_000_000
			}),
			[`${READING_POSITION_PREFIX}note:user-1:note-a:main`]: JSON.stringify({
				scrollTop: 200,
				anchor: { quote: 'q', offset: 1, progress: 0.33, scrollTop: 200 }
			})
		});
		const candidates = collectReadingCandidates(storage, 'user-1');
		expect(candidates).toHaveLength(1);
		expect(candidates[0].progress).toBe(0.33);
		expect(candidates[0].updatedAt).toBe(1_700_000_000_000);
	});

	it('builds a note resume only from a matching real note', () => {
		const resume = buildNoteResume({
			noteId: 'n1',
			pageId: 'p2',
			progress: 0.42,
			updatedAt: 1_700_000_000_000,
			note: { id: 'n1', title: '  我的笔记 ', pages: [{ id: 'p2', title: '第二节' }] },
			untitledLabel: 'Untitled note'
		});
		expect(resume).toMatchObject({
			kind: 'note',
			resourceId: 'n1',
			pageId: 'p2',
			title: '我的笔记',
			contextTitle: '第二节',
			progress: 0.42,
			href: '/notes/n1?page=p2'
		});
		expect(
			buildNoteResume({ noteId: 'n1', progress: null, updatedAt: 0, note: { id: 'n2', title: 'x' }, untitledLabel: 'u' })
		).toBeNull();
		expect(
			buildNoteResume({ noteId: 'n1', progress: 0.1, updatedAt: 0, note: { id: 'n1', title: '  ' }, untitledLabel: '未命名笔记' })
		).toMatchObject({ title: '未命名笔记', href: '/notes/n1', progress: 0.1 });
		expect(buildNoteResume({ noteId: 'n1', progress: 0.1, updatedAt: 0, note: null, untitledLabel: 'u' })).toBeNull();
	});

	it('builds a file resume only with a real file title and knowledge base', () => {
		expect(
			buildFileResume({
				fileId: 'f1',
				knowledgeId: 'k1',
				fileTitle: ' Notes.pdf ',
				knowledgeName: '资料库',
				progress: 0.5,
				updatedAt: 1_700_000_000_000
			})
		).toMatchObject({
			kind: 'file',
			fileId: 'f1',
			knowledgeId: 'k1',
			title: 'Notes.pdf',
			contextTitle: '资料库',
			href: '/workspace/knowledge/k1?file=f1'
		});
		expect(buildFileResume({ fileId: 'f1', knowledgeId: 'k1', fileTitle: ' ', progress: null, updatedAt: 0 })).toBeNull();
		expect(buildFileResume({ fileId: '', knowledgeId: 'k1', fileTitle: 'a', progress: null, updatedAt: 0 })).toBeNull();
	});

	it('resolves knowledge files using only returned metadata', () => {
		expect(
			matchKnowledgeFile(
				[
					{
						id: 'f1',
						filename: 'chapter.pdf',
						collection: { id: 'k1', name: '计算机网络资料' }
					}
				],
				'f1'
			)
		).toEqual({ fileId: 'f1', knowledgeId: 'k1', fileTitle: 'chapter.pdf', knowledgeName: '计算机网络资料' });

		expect(
			matchKnowledgeFile([{ id: 'f2', filename: 'a.md', meta: { name: 'A' }, url: '/workspace/knowledge/k9?file=f2' }], 'f2')
		).toMatchObject({ knowledgeId: 'k9', fileTitle: 'a.md' });
		expect(matchKnowledgeFile([{ id: 'f4', meta: { name: 'Meta name', knowledge_id: 'k4' } }], 'f4')).toMatchObject({
			knowledgeId: 'k4',
			fileTitle: 'Meta name'
		});

		expect(matchKnowledgeFile([{ id: 'f3', filename: 'no-kb.txt' }], 'f3')).toBeNull();
		expect(matchKnowledgeFile([{ id: 'f3', filename: 'fallback.txt' }], 'f3', { fallbackKnowledgeId: 'k3' })).toEqual({
			fileId: 'f3',
			knowledgeId: 'k3',
			fileTitle: 'fallback.txt'
		});
		expect(matchKnowledgeFile([{ id: 'f1', filename: '' }], 'f1')).toBeNull();
		expect(matchKnowledgeFile([], 'f1')).toBeNull();
		expect(knowledgeNameFromList([{ id: 'k1', name: 'Base' }], 'k1')).toBe('Base');
		expect(knowledgeNameFromList([{ id: 'k1', name: 'Base' }], 'k2')).toBe('');
	});
});

describe('Home.svelte wiring contract', () => {
	it('has no props and mounts the no-prop Appearance component in the top bar', () => {
		expect(homeSource).not.toMatch(/export\s+let\s/);
		expect(homeSource).toContain("import Appearance from '$lib/components/qiyue/Appearance.svelte';");
		expect(homeSource.match(/<Appearance\s*\/>/g)).toHaveLength(1);
		expect(homeSource).toMatch(/<div class="qy-stage-tools">\s*<Appearance \/>\s*<\/div>/);
	});

	it('links the new chat entry to /?chat=1 and opens the existing search modal', () => {
		expect(homeSource).toContain('href={NEW_CHAT_HREF}');
		expect(homeSource).toContain('showSearch.set(true)');
		expect(homeSource).toMatch(/import \{[^}]*showSearch[^}]*\} from '\$lib\/stores';/);
	});

	it('contains the required scene and paper appearance hooks without overriding #49 variables', () => {
		expect(homeSource).toContain('data-qy-paper="material"');
		expect(homeSource).toContain('data-qy-paper="note"');
		expect(homeSource).toContain(":global(html[data-qy-scene='mist'])");
		expect(homeSource).toContain(":global(html[data-qy-scene='dusk'])");
		expect(homeSource).toContain(":global(html[data-qy-scene='plain'])");
		expect(homeSource).toMatch(/:global\(html\[data-qy-scene='plain'\]\) #qy-home \.qy-scene\s*\{\s*display: none;/);
		for (const token of ['--qy-paper', '--qy-ink', '--qy-muted', '--qy-line', '--qy-accent', '--qy-panel']) {
			expect(homeSource).toContain(`var(${token},`);
			expect(homeSource).not.toMatch(new RegExp(`${token}\\s*:`));
		}
		expect(dataSource).not.toMatch(/--qy-(paper|ink|muted|line|accent|panel)\s*:/);
	});

	it('draws the layered landscape once and keeps it for every scene variant', () => {
		expect(homeSource).toContain('id="qyLandscapeArt"');
		expect(homeSource).toContain('href="#qyLandscapeArt"');
		expect(homeSource.match(/href="#qyLandscapeArt"/g)).toHaveLength(2);
		expect(homeSource).not.toContain('id="landscapeArt"');
		expect(homeSource).toContain('id="qyPineShape"');
		expect(homeSource).not.toMatch(/url\(#(?:skyGrad|sunGlow|ridgeMain|lakeGrad|grain)\)/);
	});

	it('loads only real APIs, gated by permissions, with account-switch isolation and retries', () => {
		for (const api of [
			'searchNotes(',
			'searchKnowledgeBases(',
			'recordingRequest<RecordingJob[]>(',
			'getNoteById(',
			'searchKnowledgeFiles(',
			'searchKnowledgeFilesById(',
			'createNoteHandler('
		]) {
			expect(homeSource).toContain(api);
		}
		expect(homeSource).toContain('canUseNotes(');
		expect(homeSource).toContain('canUseKnowledge(');
		expect(homeSource).toContain('canUseRecordings(');
		expect(homeSource).toContain('buildHomeLoadKey(');
		expect(homeSource).toContain('loadSeq++');
		expect(homeSource).toContain('abortNotes?.abort()');
		expect(homeSource).toContain('abortKnowledge?.abort()');
		expect(homeSource).toContain('collectReadingCandidates(');
		expect(homeSource).toMatch(/on:click=\{retryAll\}/);
		expect(homeSource).toContain('role="alert"');
	});

	it('handles signed-out, pending, locked, empty and failure states without dead links', () => {
		expect(homeSource).toContain('signedOut');
		expect(homeSource).toContain('isActiveRole');
		expect(homeSource).toContain('未对当前账号开放');
		expect(homeSource).toContain('还没有阅读记录');
		expect(homeSource).toContain('还没有笔记');
		expect(homeSource).toContain('还没有知识库');
		expect(homeSource).toContain('还没有课堂录音');
		expect(homeSource).toContain('href={AUTH_HREF}');
		expect(homeSource).not.toContain('href="#"');
		const actions = homeSource.match(/href=\{([A-Z_]+)\}/g) ?? [];
		for (const action of actions) {
			const name = action.slice(6, -1);
			expect(['AUTH_HREF', 'KNOWLEDGE_HREF', 'NEW_CHAT_HREF', 'NEW_NOTE_HREF', 'NOTES_HREF', 'RECORDINGS_HREF']).toContain(name);
		}
	});

	it('wires quick note save to the existing createNoteHandler and note editor route', () => {
		expect(homeSource).toMatch(/createNoteHandler\(title, content\)/);
		expect(homeSource).toMatch(/goto\(noteEditHref\(created\.id\)\)/);
		expect(homeSource).toMatch(/bind:value=\{quickContent\}/);
		expect(homeSource).toMatch(/on:submit\|preventDefault=\{handleQuickSave\}/);
	});

	it('reflows for mobile with a single-hand bottom bar and no fake demo content', () => {
		expect(homeSource).toContain('@container qyhome (max-width: 900px)');
		expect(homeSource).toContain('class="qy-mobile-nav"');
		expect(homeSource).toContain('qy-nav-capture');
		expect(homeSource).toContain('env(safe-area-inset-bottom)');
		expect(homeSource).toContain('focusQuickComposer');
		const markup = homeSource.slice(0, homeSource.indexOf('<style>'));
		for (const fake of [
			'计算机网络',
			'数据链路层',
			'第 08 讲',
			'CRC',
			'46:18',
			'离线示例',
			'无后端',
			'模拟数据',
			'42%'
		]) {
			expect(markup).not.toContain(fake);
		}
	});

	it('keeps styles scoped to the component root', () => {
		const style = homeSource.slice(homeSource.indexOf('<style>'), homeSource.indexOf('</style>'));
		expect(style).not.toMatch(/:root\s*\{/);
		expect(style).not.toMatch(/(^|\n)\s*body\s*\{/);
		expect(style).not.toMatch(/(^|\n)\s*html\s*\{/);
		expect(style).not.toMatch(/(^|\n)\s*\*\s*\{/);
		const globalMatches = style.match(/:global\([^)]*\)/g) ?? [];
		for (const match of globalMatches) {
			expect(match).toContain('html[data-qy-scene=');
		}
	});
});

describe('reading file owner index and precise resume wiring', () => {
	it('stores a per-user file → knowledge base index with bounded entries', () => {
		const storage = memoryStorage({});
		rememberReadingFileOwner(storage, 'user-1', 'file-1', 'kb-1', '第一章.md', NOW);
		rememberReadingFileOwner(storage, 'user-1', 'file-2', 'kb-2', '', NOW + 5);
		rememberReadingFileOwner(storage, 'user-2', 'file-1', 'kb-9', 'Other.md', NOW);

		expect(storage.getItem(readingFileOwnerStorageKey('user-1'))).toContain('kb-1');
		expect(readReadingFileOwners(storage, 'user-1')['file-1']).toMatchObject({
			knowledgeId: 'kb-1',
			fileName: '第一章.md'
		});
		expect(readReadingFileOwners(storage, 'user-1')['file-2']).toMatchObject({ knowledgeId: 'kb-2' });
		expect(readReadingFileOwners(storage, 'user-2')['file-1']).toMatchObject({ knowledgeId: 'kb-9' });
		expect(readReadingFileOwners(storage, 'user-2')['file-2']).toBeUndefined();
		expect(readReadingFileOwners(storage, '')).toEqual({});
		expect(readReadingFileOwners(null, 'user-1')).toEqual({});

		for (let index = 0; index < 120; index++) {
			rememberReadingFileOwner(storage, 'user-1', `f-${index}`, 'kb', '', NOW + index);
		}
		const owners = readReadingFileOwners(storage, 'user-1');
		expect(Object.keys(owners).length).toBeLessThanOrEqual(80);
		expect(owners['f-119']).toBeDefined();
		expect(owners['file-1']).toBeUndefined();
	});

	it('extracts a knowledge id from a file record without inventing one', () => {
		expect(knowledgeIdFromFileRecord({ id: 'f', meta: { data: { knowledge_id: 'kb-1' } } })).toBe('kb-1');
		expect(knowledgeIdFromFileRecord({ id: 'f', meta: { knowledge_id: 'kb-2' } })).toBe('kb-2');
		expect(knowledgeIdFromFileRecord({ id: 'f', meta: {} })).toBe('');
		expect(knowledgeIdFromFileRecord(null)).toBe('');
	});

	it('resolves older files by id/index instead of scanning the first page of four bases', () => {
		expect(homeSource).toContain('getFileById(');
		expect(homeSource).toContain('getKnowledgeById(');
		expect(homeSource).toContain('readReadingFileOwners(');
		expect(homeSource).not.toContain('loadedKnowledge.slice(0, 4)');
		expect(homeSource).not.toContain(
			"searchKnowledgeFiles(token, null, null, 'updated_at', 'desc', 1, false)"
		);
		expect(fileViewerSource).toContain('rememberReadingFileOwner(');
	});

	it('guards quick note save against an in-flight account switch', () => {
		expect(homeSource).toContain('quickSaveTicket');
		expect(homeSource).toContain('isSameAccount');
		expect(homeSource).toContain('requestUserId');
		expect(homeSource).toContain('requestToken');
		expect(homeSource).toContain('currentToken() === requestToken');
		expect(homeSource).toMatch(/if \(!isSameAccount\(\)\) return;/);
	});
});
