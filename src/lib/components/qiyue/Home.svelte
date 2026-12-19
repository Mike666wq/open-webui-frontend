<script lang="ts">
	import { onMount, onDestroy, getContext, tick } from 'svelte';
	import { get } from 'svelte/store';
	import { getPageContext } from '$lib/utils/page';
	import { createBilingual, type BilingualCopy } from '$lib/utils/bilingual';
	import { describeApiError } from '$lib/utils/api-error';
	import { user, config, showSearch, showSidebar } from '$lib/stores';
	import { searchNotes, getNoteById } from '$lib/apis/notes';
	import { getFileById } from '$lib/apis/files';
	import {
		getKnowledgeById,
		searchKnowledgeBases,
		searchKnowledgeFiles,
		searchKnowledgeFilesById
	} from '$lib/apis/knowledge';
	import { recordingRequest, type RecordingJob } from '$lib/apis/recordings';
	import { createNoteHandler } from '$lib/components/notes/utils';
	import Appearance from '$lib/components/qiyue/Appearance.svelte';
	import {
		AUTH_HREF,
		KNOWLEDGE_HREF,
		NEW_CHAT_HREF,
		NEW_NOTE_HREF,
		NOTES_HREF,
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
		isActiveRole,
		knowledgeFileHref,
		knowledgeHref,
		knowledgeIdFromFileRecord,
		knowledgeNameFromList,
		matchKnowledgeFile,
		normalizeKnowledge,
		normalizeNotes,
		normalizeRecordings,
		noteEditHref,
		noteHref,
		progressPercent,
		quickNoteTitle,
		readReadingFileOwners,
		recordingHref,
		recordingStateLabel,
		type HomeKnowledge,
		type HomeNote,
		type HomeRecording,
		type HomeStorage,
		type ReadingCandidate,
		type ResolvedKnowledgeFile,
		type ResumeRecord
	} from './homeData';

	const i18n = getContext<any>('i18n');
	const { goto } = getPageContext();

	let copy: BilingualCopy = (zh) => zh;
	let lang = 'zh-CN';

	let mounted = false;
	let hour = 9;
	let todayLabel = '';
	let displayName = '';
	let greeting = '';

	let loadedKey = '';
	let loadSeq = 0;
	let abortNotes: AbortController | null = null;
	let abortKnowledge: AbortController | null = null;

	let notes: HomeNote[] = [];
	let notesTotal = 0;
	let notesLoading = false;
	let notesError = '';
	let notesLoaded = false;

	let knowledge: HomeKnowledge[] = [];
	let knowledgeLoading = false;
	let knowledgeError = '';
	let knowledgeLoaded = false;

	let recordings: HomeRecording[] = [];
	let recordingsLoading = false;
	let recordingsError = '';
	let recordingsLoaded = false;

	let resume: ResumeRecord | null = null;
	let resumeLoading = false;

	let quickContent = '';
	let quickSaving = false;
	let quickError = '';
	let quickInput: HTMLTextAreaElement | null = null;
	let quickOwnerId = '';
	let quickSaveTicket = 0;

	$: lang = $i18n?.language ?? 'zh-CN';
	$: copy = createBilingual(lang);
	$: activeUser = isActiveRole($user);
	$: signedOut = !$user;
	$: allowNotes = canUseNotes($config, $user);
	$: allowKnowledge = canUseKnowledge($user);
	$: allowRecordings = canUseRecordings($config, $user);
	$: hasRecordingFeature = $config?.features?.enable_recording_documents ?? false;
	$: showRecordingsSection = activeUser && (hasRecordingFeature || allowRecordings);
	$: displayName = displayNameOf($user);
	$: greeting = greetingForHour(hour, lang);
	$: todayLabel = mounted ? formatDateLabel(new Date(), lang) : '';
	$: accountKey = mounted ? buildHomeLoadKey($user, $config) : '';
	$: if (mounted && accountKey !== loadedKey) {
		loadedKey = accountKey;
		const nextOwnerId = String($user?.id ?? '');
		if (nextOwnerId !== quickOwnerId) {
			quickOwnerId = nextOwnerId;
			// Never carry the previous account's draft or in-flight save state over.
			quickSaveTicket++;
			quickSaving = false;
			quickContent = '';
			quickError = '';
		}
		void loadHome();
	}

	const currentToken = (): string => {
		try {
			return typeof localStorage !== 'undefined' ? String(localStorage.token ?? '') : '';
		} catch {
			return '';
		}
	};

	const currentStorage = (): HomeStorage | null => {
		try {
			return typeof localStorage !== 'undefined' ? (localStorage as unknown as HomeStorage) : null;
		} catch {
			return null;
		}
	};

	function clearHomeData() {
		notes = [];
		notesTotal = 0;
		notesLoading = false;
		notesError = '';
		notesLoaded = false;

		knowledge = [];
		knowledgeLoading = false;
		knowledgeError = '';
		knowledgeLoaded = false;

		recordings = [];
		recordingsLoading = false;
		recordingsError = '';
		recordingsLoaded = false;

		resume = null;
		resumeLoading = false;
		quickError = '';
	}

	async function loadHome() {
		const seq = ++loadSeq;
		abortNotes?.abort();
		abortKnowledge?.abort();
		abortNotes = null;
		abortKnowledge = null;

		clearHomeData();

		const currentUser = get(user);
		if (!isActiveRole(currentUser)) return;
		const token = currentToken();
		if (!token) return;

		const currentConfig = get(config);
		const userId = String(currentUser?.id ?? '');
		const allowN = canUseNotes(currentConfig, currentUser);
		const allowK = canUseKnowledge(currentUser);
		const allowR = canUseRecordings(currentConfig, currentUser);
		if (!allowN && !allowK && !allowR) return;

		const candidates = collectReadingCandidates(currentStorage(), userId).filter(
			(candidate) => (candidate.kind === 'note' ? allowN : allowK)
		);
		resumeLoading = candidates.length > 0;

		const notesCtrl = new AbortController();
		const knowledgeCtrl = new AbortController();
		abortNotes = notesCtrl;
		abortKnowledge = knowledgeCtrl;

		const notesTask = allowN ? fetchNotes(token, seq, notesCtrl.signal) : Promise.resolve();
		const knowledgeTask = allowK
			? fetchKnowledge(token, seq, knowledgeCtrl.signal)
			: Promise.resolve();
		const recordingsTask = allowR ? fetchRecordings(token, seq, userId) : Promise.resolve();
		const resumeTask = Promise.allSettled([notesTask, knowledgeTask]).then(() => {
			if (seq !== loadSeq) return;
			return fetchResume(token, seq, userId, candidates, notes, knowledge, {
				allowNotes: allowN,
				allowKnowledge: allowK
			});
		});

		await Promise.allSettled([notesTask, knowledgeTask, recordingsTask, resumeTask]);
		if (seq !== loadSeq) return;
		notesLoading = false;
		knowledgeLoading = false;
		recordingsLoading = false;
		resumeLoading = false;
	}

	async function fetchNotes(token: string, seq: number, signal: AbortSignal) {
		notesLoading = true;
		notesError = '';
		try {
			const res = await searchNotes(token, null, null, null, 'updated_at', 1, 'desc', [], signal);
			if (seq !== loadSeq) return;
			notes = normalizeNotes(res);
			const total = Number((res as any)?.total);
			notesTotal = Number.isFinite(total) && total >= 0 ? total : notes.length;
			notesLoaded = true;
		} catch (error) {
			if (seq !== loadSeq || signal.aborted) return;
			notesError = describeApiError(
				error,
				copy('加载笔记失败，请稍后重试。', 'Could not load notes. Please try again.')
			);
			notesLoaded = true;
		} finally {
			if (seq === loadSeq) notesLoading = false;
		}
	}

	async function fetchKnowledge(token: string, seq: number, signal: AbortSignal) {
		knowledgeLoading = true;
		knowledgeError = '';
		try {
			const res = await searchKnowledgeBases(token, null, null, 1, null, 'updated_at', 'desc', signal);
			if (seq !== loadSeq) return;
			knowledge = normalizeKnowledge(res);
			knowledgeLoaded = true;
		} catch (error) {
			if (seq !== loadSeq || signal.aborted) return;
			knowledgeError = describeApiError(
				error,
				copy('加载知识库失败，请稍后重试。', 'Could not load knowledge bases. Please try again.')
			);
			knowledgeLoaded = true;
		} finally {
			if (seq === loadSeq) knowledgeLoading = false;
		}
	}

	async function fetchRecordings(token: string, seq: number, userId: string) {
		recordingsLoading = true;
		recordingsError = '';
		try {
			const res = await recordingRequest<RecordingJob[]>(token);
			if (seq !== loadSeq || String(get(user)?.id ?? '') !== userId) return;
			recordings = normalizeRecordings(res);
			recordingsLoaded = true;
		} catch (error) {
			if (seq !== loadSeq || String(get(user)?.id ?? '') !== userId) return;
			recordingsError = describeApiError(
				error,
				copy('加载课堂录音失败，请稍后重试。', 'Could not load recordings. Please try again.')
			);
			recordingsLoaded = true;
		} finally {
			if (seq === loadSeq) recordingsLoading = false;
		}
	}

	async function fillKnowledgeName(
		match: ResolvedKnowledgeFile,
		token: string,
		seq: number,
		loadedKnowledge: HomeKnowledge[]
	): Promise<ResolvedKnowledgeFile> {
		if (match.knowledgeName) return match;
		const fromList = knowledgeNameFromList(loadedKnowledge, match.knowledgeId);
		if (fromList) return { ...match, knowledgeName: fromList };
		try {
			const base = await getKnowledgeById(token, match.knowledgeId);
			if (seq !== loadSeq) return match;
			const name = String((base as any)?.name ?? '').trim();
			if (name) return { ...match, knowledgeName: name };
		} catch {
			// The knowledge base name is a display nicety; the resolved link stays valid.
		}
		return match;
	}

	/**
	 * Resolves a `knowledge:<user>:<fileId>` reading key without scanning the
	 * library: the per-user file→base index leads straight to one knowledge base,
	 * `GET /files/{id}` is an id-precise, access-checked lookup, and filename
	 * search is only a bounded fallback. Revoked/deleted files stay hidden.
	 */
	async function resolveKnowledgeFile(
		token: string,
		seq: number,
		userId: string,
		fileId: string,
		loadedKnowledge: HomeKnowledge[]
	): Promise<ResolvedKnowledgeFile | null> {
		const indexed = readReadingFileOwners(currentStorage(), userId)[fileId];
		const indexedTitle = String(indexed?.fileName ?? '').trim();

		const lookupInBase = async (
			knowledgeId: string,
			fileTitle: string
		): Promise<ResolvedKnowledgeFile | null> => {
			try {
				const res = await searchKnowledgeFilesById(
					token,
					knowledgeId,
					fileTitle || null,
					null,
					'updated_at',
					'desc',
					1,
					undefined,
					false
				);
				if (seq !== loadSeq) return null;
				return matchKnowledgeFile((res as any)?.items ?? res, fileId, {
					fallbackKnowledgeId: knowledgeId,
					knowledgeName: knowledgeNameFromList(loadedKnowledge, knowledgeId)
				});
			} catch {
				// Access revoked or base removed: keep trying the precise fallbacks.
				return null;
			}
		};

		if (indexed?.knowledgeId) {
			const match = await lookupInBase(indexed.knowledgeId, indexedTitle);
			if (seq !== loadSeq) return null;
			if (match) return fillKnowledgeName(match, token, seq, loadedKnowledge);
		}

		let fileRecord: any = null;
		try {
			fileRecord = await getFileById(token, fileId);
		} catch {
			fileRecord = null;
		}
		if (seq !== loadSeq) return null;
		if (!fileRecord || String(fileRecord.id ?? '') !== fileId) {
			// Inaccessible/revoked or deleted: never show a resume entry for it.
			return null;
		}

		const fileTitle = String(
			fileRecord.filename ?? fileRecord.meta?.name ?? indexedTitle ?? ''
		).trim();
		const knowledgeId = knowledgeIdFromFileRecord(fileRecord) || indexed?.knowledgeId || '';
		if (knowledgeId) {
			const match = await lookupInBase(knowledgeId, fileTitle);
			if (seq !== loadSeq) return null;
			if (match) return fillKnowledgeName(match, token, seq, loadedKnowledge);
		}

		if (!fileTitle) return null;
		try {
			const res = await searchKnowledgeFiles(
				token,
				fileTitle,
				null,
				'updated_at',
				'desc',
				1,
				false
			);
			if (seq !== loadSeq) return null;
			const match = matchKnowledgeFile((res as any)?.items ?? res, fileId);
			if (match) return fillKnowledgeName(match, token, seq, loadedKnowledge);
		} catch {
			// Resume is best effort: a failed lookup should never invent a record.
		}
		return null;
	}

	async function fetchResume(
		token: string,
		seq: number,
		userId: string,
		candidates: ReadingCandidate[],
		loadedNotes: HomeNote[],
		loadedKnowledge: HomeKnowledge[],
		options: { allowNotes: boolean; allowKnowledge: boolean }
	) {
		try {
			for (const candidate of candidates.slice(0, 8)) {
				if (seq !== loadSeq || String(get(user)?.id ?? '') !== userId) return;
				if (candidate.kind === 'note' && options.allowNotes) {
					const known = loadedNotes.find((note) => note.id === candidate.resourceId);
					let noteData: any = known ? { id: known.id, title: known.title } : null;
					if (!noteData) {
						try {
							noteData = await getNoteById(token, candidate.resourceId);
						} catch {
							noteData = null;
						}
					}
					if (seq !== loadSeq || String(get(user)?.id ?? '') !== userId) return;
					const built = noteData
						? buildNoteResume({
								noteId: candidate.resourceId,
								pageId: candidate.pageId,
								progress: candidate.progress,
								updatedAt: candidate.updatedAt,
								note: noteData,
								untitledLabel: copy('未命名笔记', 'Untitled note')
							})
						: null;
					if (built) {
						resume = built;
						return;
					}
				} else if (candidate.kind === 'knowledge' && options.allowKnowledge) {
					const match = await resolveKnowledgeFile(
						token,
						seq,
						userId,
						candidate.resourceId,
						loadedKnowledge
					);
					if (seq !== loadSeq || String(get(user)?.id ?? '') !== userId) return;
					if (match) {
						const built = buildFileResume({
							fileId: match.fileId,
							knowledgeId: match.knowledgeId,
							fileTitle: match.fileTitle,
							knowledgeName: match.knowledgeName,
							progress: candidate.progress,
							updatedAt: candidate.updatedAt
						});
						if (built) {
							resume = built;
							return;
						}
					}
				}
			}
		} finally {
			if (seq === loadSeq) resumeLoading = false;
		}
	}

	function retryAll() {
		if (!mounted) return;
		void loadHome();
	}

	function openSearch() {
		showSearch.set(true);
	}

	async function focusQuickComposer() {
		if (!allowNotes) return;
		await tick();
		try {
			const reduced =
				typeof window !== 'undefined' &&
				window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
			quickInput?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
			quickInput?.focus({ preventScroll: true });
		} catch {
			quickInput?.focus();
		}
	}

	async function handleQuickSave() {
		if (quickSaving) return;
		const content = quickContent.trim();
		if (!content) {
			quickError = copy('先写下一句话，再存入笔记。', 'Write something first, then save it.');
			return;
		}
		const requestUser = get(user);
		if (!canUseNotes(get(config), requestUser)) {
			quickError = copy('当前账号没有笔记权限。', 'This account cannot create notes.');
			return;
		}
		const requestUserId = String(requestUser?.id ?? '');
		const requestToken = currentToken();
		if (!requestUserId || !requestToken) {
			quickError = copy('登录状态已失效，请重新登录。', 'Your session has expired. Please sign in again.');
			return;
		}
		quickError = '';
		quickSaving = true;
		const ticket = ++quickSaveTicket;
		const isSameTicket = () => ticket === quickSaveTicket;
		// The request credential and account are captured together; a result that
		// arrives after an account switch must never touch the new account's state.
		const isSameAccount = () =>
			isSameTicket() &&
			String(get(user)?.id ?? '') === requestUserId &&
			currentToken() === requestToken;
		try {
			const title = quickNoteTitle(content, copy('随手记', 'Quick note'));
			if (!isSameAccount()) return;
			// createNoteHandler reads localStorage.token synchronously on invocation;
			// isSameAccount() guarantees it is the token captured for this account.
			const created = await createNoteHandler(title, content);
			if (!isSameAccount()) return;
			if (!created?.id) {
				quickError = copy(
					'保存失败，内容仍保留在这里，请重试。',
					'Could not save. Your text is still here — try again.'
				);
				return;
			}
			quickContent = '';
			await goto(noteEditHref(created.id));
		} catch (error) {
			if (!isSameAccount()) return;
			quickError = describeApiError(
				error,
				copy('保存失败，内容仍保留在这里，请重试。', 'Could not save. Your text is still here — try again.')
			);
		} finally {
			if (isSameTicket()) quickSaving = false;
		}
	}

	onMount(() => {
		mounted = true;
		hour = new Date().getHours();
	});

	onDestroy(() => {
		mounted = false;
		loadSeq++;
		abortNotes?.abort();
		abortKnowledge?.abort();
	});
</script>

<div id="qy-home" class="qy-home" data-qy-home>
	<!-- 深青山川 · 落日 · 山脊小屋 · 湖面（纯 SVG 自绘，全套外观沿用同一构图） -->
	<svg class="qy-sprite" width="0" height="0" aria-hidden="true" focusable="false">
		<defs>
			<linearGradient id="qySkyGrad" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#032024" />
				<stop offset=".24" stop-color="#0a383a" />
				<stop offset=".40" stop-color="#1d5b56" />
				<stop offset=".48" stop-color="#6f7061" />
				<stop offset=".535" stop-color="#d58f66" />
				<stop offset=".575" stop-color="#f1b77f" />
				<stop offset=".60" stop-color="#324c46" />
				<stop offset="1" stop-color="#062a2c" />
			</linearGradient>
			<radialGradient id="qySunGlow" cx=".5" cy=".5" r=".5">
				<stop offset="0" stop-color="#ffe4b4" stop-opacity=".98" />
				<stop offset=".28" stop-color="#ffc082" stop-opacity=".6" />
				<stop offset=".58" stop-color="#e98858" stop-opacity=".22" />
				<stop offset="1" stop-color="#e98858" stop-opacity="0" />
			</radialGradient>
			<linearGradient id="qySunDisc" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#fff1cc" />
				<stop offset=".6" stop-color="#ffd08e" />
				<stop offset="1" stop-color="#f19a60" />
			</linearGradient>
			<linearGradient id="qyCloudWarm" x1="0" y1="0" x2="1" y2="0">
				<stop offset="0" stop-color="#ffdda8" stop-opacity=".25" />
				<stop offset=".35" stop-color="#ffd49c" stop-opacity=".82" />
				<stop offset=".7" stop-color="#ef9f72" stop-opacity=".65" />
				<stop offset="1" stop-color="#dd8764" stop-opacity=".12" />
			</linearGradient>
			<linearGradient id="qyRidgeFar" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#3d7d73" />
				<stop offset=".55" stop-color="#25605b" />
				<stop offset="1" stop-color="#174a49" />
			</linearGradient>
			<linearGradient id="qyRidgeMid1" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#22605a" />
				<stop offset=".6" stop-color="#134744" />
				<stop offset="1" stop-color="#0b3637" />
			</linearGradient>
			<linearGradient id="qyRidgeMain" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#104543" />
				<stop offset=".55" stop-color="#0a3435" />
				<stop offset="1" stop-color="#062629" />
			</linearGradient>
			<linearGradient id="qyLakeGrad" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#124b49" />
				<stop offset=".34" stop-color="#0a3536" />
				<stop offset="1" stop-color="#031b1e" />
			</linearGradient>
			<linearGradient id="qyFgGrad" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#052225" />
				<stop offset="1" stop-color="#021315" />
			</linearGradient>
			<linearGradient id="qyMistFill" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#d4ebde" stop-opacity="0" />
				<stop offset=".5" stop-color="#d4ebde" stop-opacity=".58" />
				<stop offset="1" stop-color="#d4ebde" stop-opacity="0" />
			</linearGradient>
			<linearGradient id="qyWaterMist" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#cfe8dc" stop-opacity="0" />
				<stop offset=".5" stop-color="#cfe8dc" stop-opacity=".46" />
				<stop offset="1" stop-color="#cfe8dc" stop-opacity="0" />
			</linearGradient>
			<radialGradient id="qyWindowGlow" cx=".5" cy=".5" r=".5">
				<stop offset="0" stop-color="#ffd58c" stop-opacity=".95" />
				<stop offset=".45" stop-color="#ffb15c" stop-opacity=".38" />
				<stop offset="1" stop-color="#ffb15c" stop-opacity="0" />
			</radialGradient>
			<radialGradient id="qyVignette" cx=".5" cy=".42" r=".76">
				<stop offset="0" stop-color="#010d0f" stop-opacity="0" />
				<stop offset=".62" stop-color="#010d0f" stop-opacity="0" />
				<stop offset="1" stop-color="#010d0f" stop-opacity=".6" />
			</radialGradient>
			<filter id="qySoftBlur" x="-30%" y="-60%" width="160%" height="220%">
				<feGaussianBlur stdDeviation="6" />
			</filter>
			<filter id="qyGrain" x="0" y="0" width="100%" height="100%">
				<feTurbulence type="fractalNoise" baseFrequency=".82" numOctaves="2" stitchTiles="stitch" />
				<feColorMatrix type="saturate" values="0" />
			</filter>

			<g id="qyPineShape">
				<path d="M0 -76 L-13 -50 L-6 -50 L-20 -24 L-9 -24 L-25 2 L25 2 L9 -24 L20 -24 L6 -50 L13 -50 Z" />
				<rect x="-2.4" y="2" width="4.8" height="10" rx="1" />
			</g>

			<g id="qyLandscapeArt">
				<rect width="1000" height="1000" fill="url(#qySkyGrad)" />
				<circle cx="620" cy="336" r="440" fill="url(#qySunGlow)" />

				<!-- 星屑与微光 -->
				<g fill="#f8ecd4">
					<circle cx="46" cy="66" r="1.3" opacity=".62" />
					<circle cx="108" cy="32" r="1" opacity=".44" />
					<circle cx="164" cy="118" r="1.5" opacity=".52" />
					<circle cx="226" cy="58" r="1" opacity=".42" />
					<circle cx="292" cy="156" r="1.2" opacity=".36" />
					<circle cx="354" cy="86" r="1.4" opacity=".5" />
					<circle cx="426" cy="42" r="1" opacity=".5" />
					<circle cx="498" cy="122" r="1.1" opacity=".32" />
					<circle cx="788" cy="54" r="1.3" opacity=".52" />
					<circle cx="846" cy="108" r="1.5" opacity=".46" />
					<circle cx="912" cy="44" r="1" opacity=".5" />
					<circle cx="958" cy="150" r="1.2" opacity=".38" />
					<circle cx="878" cy="214" r="1" opacity=".32" />
					<circle cx="760" cy="168" r="1" opacity=".3" />
					<circle cx="140" cy="196" r="1" opacity=".36" />
					<circle cx="390" cy="206" r="1.1" opacity=".28" />
				</g>
				<g stroke="#f8ecd4" stroke-width="1" stroke-linecap="round" opacity=".5">
					<path d="M744 122h8M748 118v8" />
					<path d="M198 72h6M201 69v6" />
					<path d="M892 180h6M895 177v6" />
				</g>

				<!-- 落日与光晕 -->
				<g>
					<circle cx="620" cy="332" r="178" fill="none" stroke="#ffe2b5" stroke-opacity=".09" stroke-width="1" />
					<circle cx="620" cy="332" r="136" fill="none" stroke="#ffe2b5" stroke-opacity=".17" stroke-width="1" />
					<circle cx="620" cy="332" r="99" fill="none" stroke="#ffe2b5" stroke-opacity=".3" stroke-width="1.2" stroke-dasharray="2 10" />
					<circle cx="620" cy="332" r="78" fill="url(#qySunDisc)" />
				</g>

				<!-- 晚霞与流云 -->
				<g class="qy-cloud-drift">
					<path d="M-20 212 C 76 194, 172 214, 286 196 C 244 220, 148 226, -20 222 Z" fill="#a9c9bb" opacity=".14" />
					<path d="M690 196 C 780 180, 880 198, 1010 182 L 1010 210 C 890 220, 780 210, 690 196 Z" fill="#9cc0b3" opacity=".12" />
				</g>
				<g class="qy-cloud-drift is-slow">
					<path d="M452 254 C 510 240, 566 252, 630 240 C 686 230, 736 246, 796 236 C 750 260, 682 262, 620 268 C 560 274, 502 268, 452 254 Z" fill="#ffd6a0" opacity=".28" />
					<path d="M300 286 C 376 268, 442 282, 516 270 C 470 294, 380 298, 300 286 Z" fill="#f4b784" opacity=".2" />
				</g>
				<g class="qy-cloud-drift">
					<path d="M252 396 C 344 376, 420 394, 500 382 C 578 370, 648 392, 736 378 C 812 366, 882 384, 968 374 C 902 404, 816 400, 732 410 C 618 422, 524 406, 432 414 C 364 420, 304 412, 252 396 Z" fill="url(#qyCloudWarm)" />
					<path d="M330 392 C 414 380, 478 390, 552 384 C 620 378, 680 388, 748 384" fill="none" stroke="#ffe7bf" stroke-width="2.2" stroke-linecap="round" opacity=".42" />
					<path d="M108 326 C 190 306, 268 322, 352 310 C 402 302, 438 316, 488 312 C 438 332, 362 330, 294 336 C 220 342, 158 338, 108 326 Z" fill="#0c393b" opacity=".64" />
					<path d="M560 438 C 640 426, 720 440, 810 430 C 870 424, 916 432, 966 428 C 900 448, 810 444, 726 450 C 654 456, 600 452, 560 438 Z" fill="#f6bd88" opacity=".38" />
				</g>
				<!-- 飞鸟 -->
				<g fill="none" stroke="#0b3233" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" opacity=".8">
					<path d="M482 238 q 8 -8 15 0 q 7 -8 15 0" />
					<path d="M522 262 q 6 -6 11 0 q 5 -6 11 0" />
					<path d="M448 274 q 5 -5 9 0 q 4 -5 9 0" />
				</g>

				<!-- 远山 -->
				<path d="M-60 566 C 10 534, 62 492, 128 470 C 182 452, 214 474, 262 470 C 318 465, 346 430, 400 432 C 452 434, 482 468, 536 460 C 594 452, 624 412, 692 410 C 752 408, 792 448, 854 448 C 922 448, 984 422, 1060 442 L 1060 730 L -60 730 Z" fill="url(#qyRidgeFar)" />
				<path d="M-60 566 C 10 534, 62 492, 128 470 C 182 452, 214 474, 262 470 C 318 465, 346 430, 400 432 C 452 434, 482 468, 536 460 C 594 452, 624 412, 692 410 C 752 408, 792 448, 854 448 C 922 448, 984 422, 1060 442" fill="none" stroke="#ffd7a0" stroke-opacity=".36" stroke-width="1.8" />
				<path d="M310 492 C 352 480, 380 452, 410 452 C 446 452, 474 478, 512 482 M594 476 C 632 464, 664 436, 696 438 C 730 440, 760 462, 792 470" fill="none" stroke="#c4e6d6" stroke-opacity=".13" stroke-width="1.2" />

				<!-- 第一道山岚 -->
				<path class="qy-mist-band" d="M-40 566 C 110 548, 220 572, 350 560 C 480 548, 610 570, 740 558 C 850 548, 950 562, 1040 554 L 1040 596 C 920 606, 800 590, 680 602 C 540 616, 420 594, 300 604 C 180 614, 70 598, -40 608 Z" fill="url(#qyMistFill)" filter="url(#qySoftBlur)" opacity=".42" />

				<!-- 中远山 -->
				<path d="M-60 630 C 20 604, 72 566, 138 554 C 202 542, 246 566, 306 560 C 364 554, 404 520, 466 524 C 526 528, 560 566, 628 560 C 700 554, 748 526, 816 532 C 880 538, 948 566, 1060 552 L 1060 770 L -60 770 Z" fill="url(#qyRidgeMid1)" />
				<path d="M-60 630 C 20 604, 72 566, 138 554 C 202 542, 246 566, 306 560 C 364 554, 404 520, 466 524 C 526 528, 560 566, 628 560 C 700 554, 748 526, 816 532 C 880 538, 948 566, 1060 552" fill="none" stroke="#ffd39a" stroke-opacity=".25" stroke-width="1.5" />
				<path d="M432 548 C 462 540, 486 536, 508 548 C 528 558, 548 562, 570 566 M690 574 C 726 558, 756 548, 786 552" fill="none" stroke="#b7e0d1" stroke-opacity=".12" stroke-width="1.2" />
				<use href="#qyPineShape" transform="translate(498 533) scale(.32)" fill="#1b5552" />
				<use href="#qyPineShape" transform="translate(518 538) scale(.42)" fill="#164c4a" />
				<use href="#qyPineShape" transform="translate(540 545) scale(.28)" fill="#1b5552" />

				<!-- 第二道山岚 -->
				<path class="qy-mist-band is-slow" d="M-40 598 C 120 584, 240 608, 390 596 C 540 584, 680 608, 830 596 C 920 588, 990 600, 1040 594 L 1040 630 C 930 640, 820 626, 690 636 C 540 648, 400 628, 260 638 C 150 646, 50 632, -40 640 Z" fill="url(#qyMistFill)" filter="url(#qySoftBlur)" opacity=".36" />

				<!-- 近处主山脊与小屋 -->
				<path d="M-60 670 C 30 644, 100 604, 186 594 C 262 586, 314 610, 380 604 C 438 598, 480 578, 548 586 C 628 596, 694 642, 778 648 C 862 654, 940 624, 1060 634 L 1060 790 L -60 790 Z" fill="url(#qyRidgeMain)" />
				<path d="M-60 670 C 30 644, 100 604, 186 594 C 262 586, 314 610, 380 604 C 438 598, 480 578, 548 586 C 628 596, 694 642, 778 648 C 862 654, 940 624, 1060 634" fill="none" stroke="#ffd39a" stroke-opacity=".22" stroke-width="1.5" />
				<path d="M566 608 C 610 620, 650 642, 690 660 M148 654 C 190 636, 230 622, 272 616" fill="none" stroke="#9fcbbd" stroke-opacity=".1" stroke-width="1.2" />

				<!-- 山脊松林 -->
				<g>
					<use href="#qyPineShape" transform="translate(204 606) scale(.46)" fill="#082f31" />
					<use href="#qyPineShape" transform="translate(228 602) scale(.7)" fill="#072c2e" />
					<use href="#qyPineShape" transform="translate(258 600) scale(.5)" fill="#082f31" />
					<use href="#qyPineShape" transform="translate(304 603) scale(.64)" fill="#072c2e" />
					<use href="#qyPineShape" transform="translate(326 608) scale(.42)" fill="#082f31" />
					<use href="#qyPineShape" transform="translate(436 605) scale(.52)" fill="#072c2e" />
					<use href="#qyPineShape" transform="translate(457 611) scale(.72)" fill="#082f31" />
					<use href="#qyPineShape" transform="translate(482 618) scale(.46)" fill="#072c2e" />
					<use href="#qyPineShape" transform="translate(512 623) scale(.58)" fill="#082f31" />
					<use href="#qyPineShape" transform="translate(548 626) scale(.36)" fill="#082f31" />
					<use href="#qyPineShape" transform="translate(150 620) scale(.4)" fill="#082f31" />
				</g>

				<!-- 山脊小屋 -->
				<g>
					<circle cx="381" cy="591" r="38" fill="url(#qyWindowGlow)" />
					<path d="M397 552 C 404 538, 389 528, 397 512 C 405 498, 392 488, 398 472 C 402 462, 395 454, 398 446" fill="none" stroke="#f6dfc2" stroke-width="2.6" stroke-linecap="round" opacity=".3" filter="url(#qySoftBlur)" />
					<rect x="393" y="553" width="7" height="17" rx="1" fill="#0a3536" />
					<rect x="358" y="578" width="46" height="25" rx="1.5" fill="#0a3334" />
					<path d="M350 580 L 381 555 L 412 580 Z" fill="#0c3939" stroke="#e9bf8c" stroke-opacity=".38" stroke-width="1.2" stroke-linejoin="round" />
					<rect x="374" y="586" width="12" height="11" rx="1.5" fill="#ffc873" />
					<rect x="379.5" y="586" width="1.2" height="11" fill="#9a4b26" opacity=".6" />
					<rect x="392" y="588" width="7" height="15" rx="1" fill="#052426" />
					<path d="M414 603h30 M420 594v9 M429 594v9 M438 594v9" fill="none" stroke="#e7bd8a" stroke-width="1.3" stroke-linecap="round" opacity=".5" />
					<path d="M366 604 C 398 620, 436 644, 462 674 C 477 692, 492 706, 520 709" fill="none" stroke="#f0c486" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="1 7" opacity=".4" />
				</g>

				<!-- 湖面 -->
				<rect x="0" y="703" width="1000" height="310" fill="url(#qyLakeGrad)" />
				<path d="M0 705 C 140 701, 260 707, 400 704 C 560 701, 720 707, 1000 703 L 1000 714 L 0 714 Z" fill="#0a3435" opacity=".72" />
				<path d="M40 708 C 220 705, 360 709, 540 706 C 690 704, 820 708, 960 705" fill="none" stroke="#cbe5d7" stroke-opacity=".22" stroke-width="1.2" />
				<path d="M140 714 C 210 714, 250 730, 318 718 C 370 730, 430 724, 500 738 C 560 748, 640 732, 710 742 C 770 750, 840 734, 900 728 L 900 724 L 140 714 Z" fill="#052729" opacity=".32" />

				<!-- 落日倒影 -->
				<g fill="#ffd18c">
					<rect x="577" y="718" width="86" height="4" rx="2" opacity=".58" />
					<rect x="586" y="731" width="68" height="3.5" rx="1.75" opacity=".5" />
					<rect x="570" y="746" width="100" height="3.5" rx="1.75" opacity=".34" />
					<rect x="592" y="764" width="56" height="3.5" rx="1.75" opacity=".5" />
					<rect x="579" y="784" width="82" height="3.5" rx="1.75" opacity=".32" />
					<rect x="598" y="807" width="45" height="3" rx="1.5" opacity=".4" />
					<rect x="586" y="834" width="68" height="3" rx="1.5" opacity=".25" />
					<rect x="602" y="866" width="36" height="3" rx="1.5" opacity=".28" />
					<rect x="594" y="902" width="50" height="3" rx="1.5" opacity=".18" />
					<rect x="606" y="942" width="26" height="2.5" rx="1.25" opacity=".15" />
				</g>
				<g stroke="#ffd699" stroke-linecap="round" opacity=".42">
					<path d="M530 726h24 M686 740h30 M548 772h18 M670 796h26 M560 852h16 M662 880h20" stroke-width="2" />
				</g>

				<!-- 湖面细纹 -->
				<g fill="none" stroke="#9bc8b8" stroke-linecap="round">
					<path d="M48 754 C 136 749, 210 758, 302 753" stroke-width="1.3" opacity=".15" />
					<path d="M356 792 C 428 787, 492 796, 560 791" stroke-width="1.2" opacity=".12" />
					<path d="M706 762 C 786 757, 858 766, 944 761" stroke-width="1.3" opacity=".13" />
					<path d="M74 834 C 142 829, 204 838, 280 833" stroke-width="1.2" opacity=".1" />
					<path d="M690 842 C 764 837, 828 846, 910 841" stroke-width="1.2" opacity=".1" />
					<path d="M402 846 C 452 842, 502 848, 552 844" stroke-width="1.1" opacity=".09" />
				</g>

				<!-- 小栈桥 -->
				<g>
					<path d="M500 712 L 566 707 L 569 713 L 503 719 Z" fill="#1d3f3c" />
					<path d="M508 718v12 M536 715v12 M560 712v12" stroke="#18332f" stroke-width="2.6" stroke-linecap="round" />
					<path d="M562 709v-16" stroke="#0a2a2a" stroke-width="2.2" stroke-linecap="round" />
					<circle cx="562" cy="691" r="3.2" fill="#ffcf87" />
					<circle cx="562" cy="691" r="10" fill="url(#qyWindowGlow)" opacity=".7" />
				</g>

				<!-- 湖面薄雾 -->
				<path class="qy-mist-band is-slow" d="M-20 726 C 120 716, 240 730, 360 722 C 500 712, 620 728, 760 720 C 850 715, 930 724, 1020 718 L 1020 738 C 920 746, 830 736, 740 742 C 600 750, 480 736, 350 744 C 220 752, 110 740, -20 746 Z" fill="url(#qyWaterMist)" filter="url(#qySoftBlur)" opacity=".5" />

				<!-- 小舟与提灯的人 -->
				<g>
					<ellipse cx="258" cy="816" rx="42" ry="10" fill="#031b1e" opacity=".45" filter="url(#qySoftBlur)" />
					<path d="M218 806 C 242 822 274 822 296 806 C 274 812 240 812 218 806 Z" fill="#06282a" />
					<path d="M216 804 C 242 814 274 814 298 804" fill="none" stroke="#ecc087" stroke-width="1.5" stroke-linecap="round" opacity=".55" />
					<path d="M244 804 C 243 792 250 786 257 786 C 264 786 268 793 267 804 Z" fill="#052326" />
					<path d="M238 788 L 257 776 L 276 788 Z" fill="#174b47" stroke="#d3ae79" stroke-opacity=".45" stroke-width="1.1" stroke-linejoin="round" />
					<path d="M270 803 L 274 774" stroke="#062628" stroke-width="1.8" stroke-linecap="round" />
					<circle cx="274" cy="771" r="3.2" fill="#ffd18a" />
					<circle cx="274" cy="771" r="11" fill="url(#qyWindowGlow)" opacity=".8" />
					<g fill="#ffd18c" opacity=".48">
						<rect x="266" y="822" width="18" height="2.6" rx="1.3" />
						<rect x="270" y="830" width="12" height="2.2" rx="1.1" opacity=".7" />
						<rect x="262" y="838" width="24" height="2.4" rx="1.2" opacity=".4" />
					</g>
				</g>

				<!-- 萤火与微光 -->
				<g fill="#ffd28d">
					<circle class="qy-firefly" cx="332" cy="612" r="2.1" opacity=".8" />
					<circle class="qy-firefly is-b" cx="462" cy="582" r="1.8" opacity=".7" />
					<circle class="qy-firefly" cx="286" cy="692" r="1.8" opacity=".65" />
					<circle class="qy-firefly is-b" cx="516" cy="742" r="1.6" opacity=".55" />
					<circle class="qy-firefly" cx="202" cy="764" r="1.6" opacity=".5" />
				</g>

				<!-- 前景崖岸与松影 -->
				<path d="M-40 858 C 48 838, 128 848, 208 880 C 272 906, 324 942, 390 1010 L -40 1010 Z" fill="url(#qyFgGrad)" />
				<path d="M-40 858 C 48 838, 128 848, 208 880 C 252 897, 286 918, 318 945" fill="none" stroke="#8bbbad" stroke-opacity=".22" stroke-width="1.4" />
				<path d="M1040 848 C 958 858, 892 886, 842 940 C 820 964, 800 990, 786 1010 L 1040 1010 Z" fill="url(#qyFgGrad)" />
				<g>
					<use href="#qyPineShape" transform="translate(64 952) scale(1.95)" fill="#031a1d" stroke="#2f6962" stroke-opacity=".22" stroke-width="1" />
					<use href="#qyPineShape" transform="translate(122 942) scale(1.68)" fill="#031a1d" stroke="#2f6962" stroke-opacity=".22" stroke-width="1" />
					<use href="#qyPineShape" transform="translate(180 924) scale(1.36)" fill="#042023" stroke="#2f6962" stroke-opacity=".2" stroke-width="1" />
					<use href="#qyPineShape" transform="translate(228 942) scale(.86)" fill="#042023" stroke="#2f6962" stroke-opacity=".2" stroke-width="1" />
					<use href="#qyPineShape" transform="translate(920 904) scale(1.46)" fill="#031a1d" stroke="#2f6962" stroke-opacity=".22" stroke-width="1" />
					<use href="#qyPineShape" transform="translate(970 930) scale(1.8)" fill="#031a1d" stroke="#2f6962" stroke-opacity=".22" stroke-width="1" />
					<use href="#qyPineShape" transform="translate(858 956) scale(.92)" fill="#042023" stroke="#2f6962" stroke-opacity=".2" stroke-width="1" />
				</g>
				<g fill="none" stroke="#0a3234" stroke-width="2" stroke-linecap="round" opacity=".9">
					<path d="M282 944 C 280 930 284 920 292 910 M288 946 C 292 934 300 926 310 922 M278 950 C 272 940 270 932 272 922" />
				</g>

				<!-- 纸感颗粒与暗角 -->
				<rect width="1000" height="1000" filter="url(#qyGrain)" opacity=".2" style="mix-blend-mode:soft-light" />
				<rect width="1000" height="1000" fill="url(#qyVignette)" />
			</g>

			<!-- 手绘线条图标（1.7 圆头描边，略不对称） -->
			<symbol id="qy-i-mark" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 7.1c3.3-.7 5.9 0 8.4 1.9 2.5-1.9 5.1-2.6 8.4-1.9v9.4c-3.3-.5-6 .2-8.4 2.1-2.4-1.9-5.1-2.6-8.4-2.1V7.1Z" /><path d="M12 9v9.5" /><path d="M12.4 7.4C12.2 5.4 13.4 4 15.3 3.6c.1 1.9-.9 3.2-2.9 3.8Z" /><path d="M8 10.9c1.1-.1 2.1.1 3 .6M15.8 10.8c1.1-.1 2.1 0 3 .5" /></g></symbol>
			<symbol id="qy-i-arrow" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.6 12.2c4.2-.3 8.9-.2 13.8-.2" /><path d="M13.2 6.4c2 1.9 4 3.8 5.9 5.8-2 1.9-4 3.7-6 5.4" /></g></symbol>
			<symbol id="qy-i-search" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 4.6c3.4-.3 6.2 2.4 6.2 5.8 0 3.4-2.7 6.1-6.1 6.1-3.5 0-6.2-2.6-6.2-6 0-3.5 2.6-6.1 6.1-5.9Z" /><path d="M15.2 15.3c1.6 1.5 3.2 3.1 4.7 4.7" /></g></symbol>
			<symbol id="qy-i-play" viewBox="0 0 24 24"><path d="M8.4 5.8c0-1 .9-1.5 1.8-1l9.2 5.7c.8.5.8 1.5 0 2l-9.2 5.8c-.9.5-1.8 0-1.8-1V5.8Z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" /></symbol>
			<symbol id="qy-i-quill" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M19.6 4.4c-5.2.5-9.8 3-11.8 7.7-.9 1.9-.4 3.8 1.4 4.6 2 .9 4.2-.2 5.5-2.2 1.6-2.6 2.2-5.9 4.9-10.1Z" /><path d="M4.6 19.6c3.3-.8 6-2.3 8.3-4.6" /><path d="M8.6 16.9c-.1-1.4-.2-2.7-.1-4" /></g></symbol>
			<symbol id="qy-i-book" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.6c2.8-.7 5.5-.3 8 1.4 2.5-1.7 5.2-2.1 8-1.4v10.9c-2.8-.6-5.5-.2-8 1.5-2.5-1.7-5.2-2.1-8-1.5V6.6Z" /><path d="M12 8v10.6" /></g></symbol>
			<symbol id="qy-i-folder" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 7.3c0-1 .7-1.7 1.7-1.7h3.9l1.8 2h8c1 0 1.7.7 1.7 1.7v7.3c0 1-.7 1.7-1.7 1.7H5.3c-1 0-1.7-.7-1.7-1.7V7.3Z" /><path d="M3.8 10.2h16.7" /></g></symbol>
			<symbol id="qy-i-wave" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 10.2v3.6M8 7.2v9.6M12 4.5v15M16 8v8M20 10.5v3" /></g></symbol>
			<symbol id="qy-i-note" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3.8h8.1L19 8.6v11.6H6V3.8Z" /><path d="M13.8 4v5h5" /><path d="M9 12h6.5M9 15.5h4.5" /></g></symbol>
			<symbol id="qy-i-check" viewBox="0 0 24 24"><path d="M5 12.6c1.7 1.6 3.3 3.3 4.9 5 3.2-4 6.4-7.8 9.7-11.2" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" /></symbol>
			<symbol id="qy-i-chevron" viewBox="0 0 24 24"><path d="M9 5.5c2.2 2.1 4.4 4.3 6.5 6.5-2.1 2.2-4.3 4.4-6.5 6.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></symbol>
			<symbol id="qy-i-qa" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 6.7c0-1.2.9-2 2-2h11c1.1 0 2 .8 2 2v7c0 1.2-.9 2-2 2h-6.2L7 19.2v-3.5h-.5c-1.1 0-2-.8-2-2v-7Z" /><path d="M9.7 9c.2-1 1-1.6 2.2-1.6 1.3 0 2.2.8 2.2 1.9 0 1.4-1.8 1.6-2.1 3" /><circle cx="12.1" cy="14.3" r=".5" fill="currentColor" stroke="none" /></g></symbol>
			<symbol id="qy-i-ridge" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.4 18.6 9 9.1l4.1 5.9 2.2-3 5.3 6.6H3.4Z" /><path d="M14.8 5.2c1.7.2 2.8 1.2 3.2 2.9" /><circle cx="17.7" cy="4.9" r="1.3" /></g></symbol>
			<symbol id="qy-i-panel" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3.6" y="4.5" width="16.8" height="15" rx="2.6" /><path d="M9.4 4.8v14.4" /><path d="M12.6 9.1h4.8M12.6 12h4.8" /></g></symbol>
		</defs>
	</svg>

	<div class="qy-frame">
		<div class="qy-scenic" aria-hidden="true">
			<svg class="qy-scene qy-scene-desktop" viewBox="150 140 680 860" preserveAspectRatio="xMidYMid slice">
				<use href="#qyLandscapeArt" />
			</svg>
			<svg class="qy-scene qy-scene-mobile" viewBox="80 186 840 626" preserveAspectRatio="xMidYMid slice">
				<use href="#qyLandscapeArt" />
			</svg>
		</div>

		<!-- 场景前景：品牌、问候与继续阅读 -->
		<aside class="qy-stage" aria-label={copy('学习空间', 'Study space')}>
			<div class="qy-brand-row">
				<div class="qy-brand-lead">
					<button
						class="qy-sidebar-trigger"
						type="button"
						on:click={() => showSidebar.set(true)}
						aria-label={copy('打开侧栏，访问设置与历史', 'Open sidebar for settings and history')}
						title={copy('打开侧栏', 'Open sidebar')}
					>
						<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-panel" /></svg>
						<span>{copy('侧栏', 'Sidebar')}</span>
					</button>
					<a class="qy-brand" href="/" aria-label={copy('栖页 · 学习空间', 'Qiyue · Study space')}>
						<span class="qy-brand-mark">
							<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-mark" /></svg>
						</span>
						<span>
							<span class="qy-brand-name">{copy('栖页', 'Qiyue')}</span>
							<span class="qy-brand-sub">{copy('学习空间', 'Study space')}</span>
						</span>
					</a>
				</div>
				<div class="qy-stage-tools">
					<Appearance />
				</div>
			</div>

			<div class="qy-stage-main">
				<div class="qy-hero-copy">
					{#if activeUser}
						<p class="qy-hero-kicker">{greeting}{#if displayName}<span> · {displayName}</span>{/if}</p>
					{:else}
						<p class="qy-hero-kicker">{copy('栖页 · 学习空间', 'Qiyue · Study space')}</p>
					{/if}
					<div>
						<div class="qy-hero-title">{copy('学习空间', 'Study space')}</div>
						<p class="qy-hero-sub">
							{copy('笔记、资料与录音，都收在同一个地方。', 'Notes, knowledge and recordings, kept together.')}
						</p>
					</div>

					<div class="qy-resume-glass">
						{#if signedOut}
							<div class="qy-rg-top"><span class="qy-rg-dot">{copy('尚未登录', 'Not signed in')}</span></div>
							<h2 class="qy-rg-title">{copy('登录后继续学习', 'Sign in to continue')}</h2>
							<p class="qy-rg-excerpt">
								{copy('这里只显示属于当前账号的笔记、知识库和课堂录音。', 'This space only shows the notes, knowledge bases and recordings that belong to your account.')}
							</p>
							<a class="qy-continue-glass" href={AUTH_HREF}>
								<span>{copy('前往登录', 'Sign in')}</span>
								<span class="qy-cg-arrow"><svg class="qy-icon" aria-hidden="true"><use href="#qy-i-arrow" /></svg></span>
							</a>
						{:else if !activeUser}
							<div class="qy-rg-top"><span class="qy-rg-dot">{copy('账号待激活', 'Pending account')}</span></div>
							<h2 class="qy-rg-title">{copy('账号尚未激活', 'Account not active yet')}</h2>
							<p class="qy-rg-excerpt">
								{copy('请联系管理员开通权限，或切换其他账号登录。', 'Ask an administrator for access, or sign in with another account.')}
							</p>
							<a class="qy-continue-glass" href={AUTH_HREF}>
								<span>{copy('切换账号', 'Switch account')}</span>
								<span class="qy-cg-arrow"><svg class="qy-icon" aria-hidden="true"><use href="#qy-i-arrow" /></svg></span>
							</a>
						{:else if resumeLoading}
							<div class="qy-rg-top"><span class="qy-rg-dot">{copy('继续阅读', 'Continue reading')}</span></div>
							<div class="qy-glass-loading" role="status" aria-label={copy('正在查找上次的阅读记录', 'Looking for your last reading position')}>
								<span></span><span></span><span></span>
							</div>
						{:else if resume}
							<div class="qy-rg-top">
								<span class="qy-rg-dot">
									{copy('上次读到', 'Last read')}{#if resume.updatedAt > 0} · {formatRelativeTime(resume.updatedAt, lang)}{/if}
								</span>
								{#if progressPercent(resume.progress) !== null}
									<span class="qy-rg-pct">{progressPercent(resume.progress)}%</span>
								{/if}
							</div>
							<h2 class="qy-rg-title">{resume.title}</h2>
							{#if resume.contextTitle}
								<p class="qy-rg-excerpt">{resume.contextTitle}</p>
							{/if}
							{#if progressPercent(resume.progress) !== null}
								<div class="qy-rg-meter"><i style={`width:${Math.max(4, progressPercent(resume.progress) ?? 0)}%`}></i></div>
							{/if}
							<a class="qy-continue-glass" href={resume.href}>
								<span>
									{resume.kind === 'note' ? copy('继续阅读 · 笔记', 'Continue reading · note') : copy('继续阅读 · 资料', 'Continue reading · file')}
								</span>
								<span class="qy-cg-arrow"><svg class="qy-icon" aria-hidden="true"><use href="#qy-i-arrow" /></svg></span>
							</a>
						{:else}
							<div class="qy-rg-top"><span class="qy-rg-dot">{copy('继续阅读', 'Continue reading')}</span></div>
							<h2 class="qy-rg-title">{copy('还没有阅读记录', 'Nothing to resume yet')}</h2>
							<p class="qy-rg-excerpt">
								{copy('打开一篇笔记或资料，栖页会在这里记住你读到哪里。', 'Open a note or a knowledge file and your place will wait for you here.')}
							</p>
							<div class="qy-rg-actions">
								{#if allowNotes}
									<a class="qy-glass-link" href={NOTES_HREF}>{copy('打开笔记', 'Open notes')}</a>
								{/if}
								{#if allowKnowledge}
									<a class="qy-glass-link" href={KNOWLEDGE_HREF}>{copy('浏览资料', 'Browse knowledge')}</a>
								{/if}
								<a class="qy-continue-glass qy-continue-compact" href={NEW_CHAT_HREF}>
									<span>{copy('开始新对话', 'Start a chat')}</span>
									<span class="qy-cg-arrow"><svg class="qy-icon" aria-hidden="true"><use href="#qy-i-arrow" /></svg></span>
								</a>
							</div>
						{/if}
					</div>
				</div>
			</div>

			<div class="qy-stage-foot">
				<span>{copy('阅读、记录与想法，待在同一处', 'Reading, notes and ideas, kept together')}</span>
				{#if activeUser && displayName}<span>{displayName}</span>{/if}
			</div>
		</aside>

		<!-- 高对比浅色阅读面（资料纸面） -->
		<main class="qy-desk" data-qy-paper="material">
			<section class="qy-home-view">
				<div class="qy-desk-top">
					<div class="qy-crumbs">
						<span>{copy('学习空间', 'Study space')}</span><i>/</i><b>{displayName || copy('我的空间', 'My space')}</b>
					</div>
					<div class="qy-top-actions">
						{#if activeUser}
							<button
								class="qy-search-trigger"
								type="button"
								on:click={openSearch}
								aria-label={copy('搜索笔记、知识库与录音', 'Search notes, knowledge bases and recordings')}
							>
								<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-search" /></svg>
								<span>{copy('搜索笔记、知识库与录音', 'Search notes, knowledge and recordings')}</span>
								<kbd>⌘K</kbd>
							</button>
						{/if}
						{#if allowNotes}
							<button class="qy-ghost-btn" type="button" on:click={focusQuickComposer}>
								<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-quill" /></svg>
								<span>{copy('随手记', 'Quick note')}</span>
							</button>
						{/if}
						<a class="qy-primary qy-primary-sm" href={NEW_CHAT_HREF}>
							<span>{copy('新对话', 'New chat')}</span>
							<span class="qy-btn-arrow"><svg class="qy-icon" aria-hidden="true"><use href="#qy-i-arrow" /></svg></span>
						</a>
					</div>
				</div>

				<header class="qy-home-head">
					<div>
						<p class="qy-kicker">
							{#if todayLabel}<span>{todayLabel}</span><i class="qy-sep"></i>{/if}
							<span class="qy-kicker-cn">{copy('案头', 'ON THE DESK')}</span>
						</p>
						<h1 class="qy-home-title">
							{copy('案头', 'Your desk')}
							<svg class="qy-title-stroke" viewBox="0 0 240 12" preserveAspectRatio="none" aria-hidden="true">
								<path d="M3 8.2 C 48 2.4 98 9.6 146 5.4 S 206 4.2 237 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" />
							</svg>
						</h1>
					</div>
					<p class="qy-head-aside">
						{copy('接着读、翻资料、记一笔，都从这里开始。', 'Resume reading, browse materials, or jot something down.')}
					</p>
				</header>

				{#if !activeUser}
					<div class="qy-gate">
						<span class="qy-gate-ico" aria-hidden="true">
							<svg class="qy-icon"><use href="#qy-i-book" /></svg>
						</span>
						<h2>{signedOut ? copy('登录后开启你的学习空间', 'Sign in to open your study space') : copy('账号尚未激活', 'Account not active yet')}</h2>
						<p>
							{signedOut
								? copy('登录你的账号，这里只会显示属于你的笔记、知识库与课堂录音。', 'Sign in to see only the notes, knowledge bases and recordings that belong to you.')
								: copy('请联系管理员开通权限，或切换其他账号登录。', 'Ask an administrator for access, or sign in with another account.')}
						</p>
						<a class="qy-primary" href={AUTH_HREF}>
							<span>{signedOut ? copy('前往登录', 'Sign in') : copy('切换账号', 'Switch account')}</span>
							<span class="qy-btn-arrow"><svg class="qy-icon" aria-hidden="true"><use href="#qy-i-arrow" /></svg></span>
						</a>
					</div>
				{:else}
					<div class="qy-grid">
						<div class="qy-main">
							{#if resume}
								<section class="qy-resume" aria-labelledby="qy-resume-heading">
									<div class="qy-resume-top">
										<span class="qy-eyebrow">{copy('接着读', 'Pick up')}</span>
										{#if resume.updatedAt > 0}
											<span class="qy-resume-time">{copy('上次阅读', 'Last read')} · {formatRelativeTime(resume.updatedAt, lang)}</span>
										{/if}
									</div>
									<div class="qy-resume-layout">
										<div class="qy-resume-copy">
											<h2 class="qy-resume-h2" id="qy-resume-heading">{resume.title}</h2>
											{#if resume.contextTitle}
												<p class="qy-resume-p">{resume.contextTitle}</p>
											{/if}
										</div>
										<figure class="qy-resume-sketch" aria-hidden="true">
											<svg viewBox="0 0 150 78">
												<text x="75" y="11" text-anchor="middle" font-size="7.5" fill="currentColor" opacity=".6" letter-spacing="1.1" font-family="Avenir Next,Helvetica,Arial,sans-serif">QIYE · READING</text>
												<path d="M18 56 C 34 44 48 28 64 34 C 76 38 84 50 98 44 C 112 38 124 26 136 32" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity=".75" />
												<circle cx="112" cy="22" r="6" fill="none" stroke="currentColor" stroke-width="1.3" opacity=".8" />
												<path d="M22 62 C 48 58 74 58 100 62 C 116 64 126 64 134 62" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" opacity=".5" />
												<path d="M58 66 C 68 60 82 60 92 66" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" opacity=".65" />
												<path d="M75 34v22" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" opacity=".4" />
											</svg>
											<figcaption>{resume.kind === 'note' ? copy('笔记', 'Note') : copy('资料', 'File')}</figcaption>
										</figure>
									</div>
									{#if progressPercent(resume.progress) !== null}
										<div
											class="qy-read-meter"
											role="progressbar"
											aria-valuemin="0"
											aria-valuemax="100"
											aria-valuenow={progressPercent(resume.progress) ?? undefined}
											aria-label={copy(`阅读进度 ${progressPercent(resume.progress)}%`, `Reading progress ${progressPercent(resume.progress)}%`)}
										>
											<div class="qy-read-meter-bar"><i style={`width:${Math.max(4, progressPercent(resume.progress) ?? 0)}%`}></i></div>
											<span class="qy-read-meter-txt">{copy('读到', 'Read to')} {progressPercent(resume.progress)}%</span>
										</div>
									{/if}
									<div class="qy-resume-foot">
										<a class="qy-primary" href={resume.href}>
											<span>{copy('继续阅读', 'Continue reading')}</span>
											<span class="qy-btn-arrow"><svg class="qy-icon" aria-hidden="true"><use href="#qy-i-arrow" /></svg></span>
										</a>
										{#if resume.kind === 'note'}
											<a class="qy-link-quiet" href={NOTES_HREF}>{copy('全部笔记', 'All notes')}</a>
										{:else}
											<a class="qy-link-quiet" href={KNOWLEDGE_HREF}>{copy('全部知识库', 'All knowledge bases')}</a>
										{/if}
									</div>
								</section>
							{/if}

							<section class="qy-section" aria-labelledby="qy-knowledge-heading">
								<div class="qy-sec-head">
									<h2 class="qy-sec-title" id="qy-knowledge-heading">{copy('知识库', 'Knowledge bases')}</h2>
									{#if allowKnowledge}
										<div class="qy-sec-side">
											{#if knowledgeLoaded && !knowledgeError && knowledge.length > 0}
												<span class="qy-sec-meta">{copy('最近更新', 'Recently updated')}</span>
											{/if}
											<a class="qy-text-link" href={KNOWLEDGE_HREF}>
												{copy('全部', 'All')}
												<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-chevron" /></svg>
											</a>
										</div>
									{/if}
								</div>

								{#if !allowKnowledge}
									<div class="qy-state qy-state-locked">
										<p>{copy('知识库未对当前账号开放。', 'Knowledge bases are not available for this account.')}</p>
									</div>
								{:else if knowledgeLoading}
									<div class="qy-skeleton-rows" aria-hidden="true"><span></span><span></span></div>
									<span class="qy-sr" role="status">{copy('正在加载知识库', 'Loading knowledge bases')}</span>
								{:else if knowledgeError}
									<div class="qy-state qy-state-error" role="alert">
										<p>{knowledgeError}</p>
										<button class="qy-text-link" type="button" on:click={retryAll}>{copy('重试', 'Retry')}</button>
									</div>
								{:else if knowledge.length === 0}
									<div class="qy-state">
										<p>{copy('还没有知识库。导入资料后，会出现在这里。', 'No knowledge bases yet. Imported materials will show up here.')}</p>
										<a class="qy-text-link" href={KNOWLEDGE_HREF}>{copy('前往知识库', 'Go to knowledge')}</a>
									</div>
								{:else}
									<div class="qy-materials">
										{#each knowledge.slice(0, 4) as item, index (item.id)}
											<a class="qy-material-row" href={knowledgeHref(item.id)}>
												<span class="qy-mat-num">{String(index + 1).padStart(2, '0')}</span>
												<span class="qy-mat-ico" aria-hidden="true">
													<svg class="qy-icon"><use href="#qy-i-folder" /></svg>
												</span>
												<span class="qy-mat-text">
													<span class="qy-mat-title">{item.name || copy('未命名知识库', 'Untitled knowledge base')}</span>
													{#if item.description}
														<span class="qy-mat-desc">{item.description}</span>
													{/if}
													{#if item.fileCount !== null || item.updatedAt > 0}
														<span class="qy-mat-meta">
															{#if item.fileCount !== null}
																{copy(`${item.fileCount} 个文件`, `${item.fileCount} ${item.fileCount === 1 ? 'file' : 'files'}`)}
															{/if}
															{#if item.fileCount !== null && item.updatedAt > 0}<i>·</i>{/if}
															{#if item.updatedAt > 0}{formatRelativeTime(item.updatedAt, lang)}{/if}
														</span>
													{/if}
												</span>
												<span class="qy-mat-arrow" aria-hidden="true">
													<svg class="qy-icon"><use href="#qy-i-chevron" /></svg>
												</span>
											</a>
										{/each}
									</div>
								{/if}
							</section>

							{#if showRecordingsSection}
								<section class="qy-section qy-audio" aria-labelledby="qy-audio-heading">
									<div class="qy-sec-head">
										<h2 class="qy-sec-title" id="qy-audio-heading">{copy('课堂录音', 'Recordings')}</h2>
										{#if allowRecordings}
											<div class="qy-sec-side">
												<a class="qy-play-link" href={RECORDINGS_HREF}>
													<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-wave" /></svg>
													{copy('录音与转写', 'Recordings & transcripts')}
												</a>
											</div>
										{/if}
									</div>

									{#if !allowRecordings}
										<div class="qy-state qy-state-locked">
											<p>{copy('录音功能未对当前账号开放。', 'Recordings are not available for this account.')}</p>
										</div>
									{:else if recordingsLoading}
										<div class="qy-skeleton-rows" aria-hidden="true"><span></span><span></span></div>
										<span class="qy-sr" role="status">{copy('正在加载课堂录音', 'Loading recordings')}</span>
									{:else if recordingsError}
										<div class="qy-state qy-state-error" role="alert">
											<p>{recordingsError}</p>
											<button class="qy-text-link" type="button" on:click={retryAll}>{copy('重试', 'Retry')}</button>
										</div>
									{:else if recordings.length === 0}
										<div class="qy-state">
											<p>{copy('还没有课堂录音。', 'No recordings yet.')}</p>
											<a class="qy-text-link" href={RECORDINGS_HREF}>{copy('上传或录制', 'Upload or record')}</a>
										</div>
									{:else}
										<div class="qy-recordings">
											{#each recordings.slice(0, 4) as job (job.id)}
												<a class="qy-rec-row" href={recordingHref(job.id)}>
													<span class="qy-rec-play" aria-hidden="true">
														<svg class="qy-icon"><use href="#qy-i-play" /></svg>
													</span>
													<span class="qy-rec-main">
														<span class="qy-rec-title">{job.title || copy('未命名录音', 'Untitled recording')}</span>
														<span class="qy-rec-meta">
															{recordingStateLabel(job.state, lang)}
															{#if job.duration > 0}<i>·</i>{formatDuration(job.duration)}{/if}
															{#if job.createdAt > 0}<i>·</i>{formatRelativeTime(job.createdAt, lang)}{/if}
														</span>
													</span>
													<span class="qy-mat-arrow" aria-hidden="true">
														<svg class="qy-icon"><use href="#qy-i-chevron" /></svg>
													</span>
												</a>
											{/each}
										</div>
									{/if}
								</section>
							{/if}
						</div>

						<aside class="qy-rail" aria-label={copy('笔记', 'Notes')}>
							<section class="qy-note-sheet" data-qy-paper="note" aria-labelledby="qy-notes-heading">
								<div class="qy-rail-head">
									<h2 class="qy-rail-title" id="qy-notes-heading">
										<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-quill" /></svg>
										{copy('笔记', 'Notes')}
									</h2>
									{#if allowNotes}
										<a class="qy-text-link" href={NOTES_HREF}>
											{copy('全部', 'All')}{#if notesLoaded && !notesError && notesTotal > 0}<span class="qy-count">{notesTotal}</span>{/if}
										</a>
									{/if}
								</div>

								{#if allowNotes}
									<form class="qy-capture" on:submit|preventDefault={handleQuickSave}>
										<label class="qy-sr" for="qy-quick-input">{copy('随手记内容', 'Quick note')}</label>
										<textarea
											id="qy-quick-input"
											class="qy-capture-input"
											bind:this={quickInput}
											bind:value={quickContent}
											rows="2"
											disabled={quickSaving}
											placeholder={copy('此刻的想法、疑问，或待查的一句话…', 'An idea, a question, something to look up…')}
										></textarea>
										<div class="qy-capture-foot">
											<small>{quickSaving ? copy('正在存入笔记…', 'Saving…') : copy('存入你的笔记', 'Saved to your notes')}</small>
											<button class="qy-capture-save" type="submit" disabled={quickSaving || !quickContent.trim()}>
												<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-check" /></svg>
												{copy('记下', 'Save')}
											</button>
										</div>
										{#if quickError}
											<p class="qy-inline-error" role="alert">{quickError}</p>
										{/if}
									</form>

									<div class="qy-note-list">
										{#if notesLoading}
											<div class="qy-note-skeletons" aria-hidden="true"><span></span><span></span><span></span></div>
											<span class="qy-sr" role="status">{copy('正在加载笔记', 'Loading notes')}</span>
										{:else if notesError}
											<div class="qy-state qy-state-error" role="alert">
												<p>{notesError}</p>
												<button class="qy-text-link" type="button" on:click={retryAll}>{copy('重试', 'Retry')}</button>
											</div>
										{:else if notes.length === 0}
											<div class="qy-state">
												<p>{copy('还没有笔记。写下第一条，就从上面开始。', 'No notes yet. Start with the box above.')}</p>
												<a class="qy-text-link" href={NEW_NOTE_HREF}>{copy('新建笔记', 'New note')}</a>
											</div>
										{:else}
											{#each notes.slice(0, 5) as note (note.id)}
												<a class="qy-note-row" href={noteHref(note.id)}>
													<span class="qy-note-dot" aria-hidden="true"></span>
													<span class="qy-note-main">
														<span class="qy-note-title">{note.title || copy('未命名笔记', 'Untitled note')}</span>
														{#if note.updatedAt > 0}
															<span class="qy-note-meta">{formatRelativeTime(note.updatedAt, lang)}</span>
														{/if}
													</span>
													<svg class="qy-icon qy-note-chevron" aria-hidden="true"><use href="#qy-i-chevron" /></svg>
												</a>
											{/each}
										{/if}
									</div>
								{:else}
									<div class="qy-state qy-state-locked">
										<p>{copy('当前账号未开启笔记功能，或没有笔记权限。', 'Notes are not enabled or not permitted for this account.')}</p>
									</div>
								{/if}
							</section>
						</aside>
					</div>
				{/if}
			</section>
		</main>

		<!-- 手机单手操作底栏 -->
		<nav class="qy-mobile-nav" aria-label={copy('快捷操作', 'Quick actions')}>
			<a class="qy-nav-item is-active" href="/" aria-current="page">
				<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-ridge" /></svg>
				<span>{copy('空间', 'Home')}</span>
			</a>
			{#if activeUser}
				<button class="qy-nav-item" type="button" on:click={openSearch}>
					<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-search" /></svg>
					<span>{copy('搜索', 'Search')}</span>
				</button>
			{/if}
			{#if allowNotes}
				<button class="qy-nav-capture" type="button" on:click={focusQuickComposer} aria-label={copy('随手记', 'Quick note')}>
					<span class="qy-nav-circle"><svg class="qy-icon" aria-hidden="true"><use href="#qy-i-quill" /></svg></span>
					<span>{copy('随手记', 'Note')}</span>
				</button>
			{/if}
			{#if allowRecordings}
				<a class="qy-nav-item" href={RECORDINGS_HREF}>
					<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-wave" /></svg>
					<span>{copy('录音', 'Record')}</span>
				</a>
			{/if}
			<a class="qy-nav-item" href={NEW_CHAT_HREF}>
				<svg class="qy-icon" aria-hidden="true"><use href="#qy-i-qa" /></svg>
				<span>{copy('新对话', 'Chat')}</span>
			</a>
		</nav>
	</div>
</div>

<style>
	/* ============================================================
	   栖页 · 学习空间（所有样式限定在 #qy-home 内，不污染全局）
	   ============================================================ */
	#qy-home {
		--qyh-serif: 'Songti SC', 'STSong', 'Noto Serif SC', 'Source Han Serif SC', 'SimSun', serif;
		--qyh-sans: 'PingFang SC', 'Hiragino Sans GB', 'Noto Sans SC', 'Microsoft YaHei', sans-serif;
		--qyh-num: 'Avenir Next', 'DIN Alternate', 'Helvetica Neue', Arial, sans-serif;
		--qyh-on-dark: #f4eddd;
		--qyh-on-dark-soft: rgba(239, 243, 231, 0.76);
		--qyh-glass: rgba(7, 38, 39, 0.42);
		--qyh-glass-line: rgba(235, 244, 231, 0.25);
		--qyh-grain: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.86' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.11'/%3E%3C/svg%3E");
		--qyh-scenic-bg: #062a2c;
		--qyh-scene-filter: none;
		--qyh-scene-wash: none;
		--qyh-scene-after: linear-gradient(
				180deg,
				rgba(4, 24, 26, 0.46) 0%,
				rgba(4, 24, 26, 0) 26%,
				rgba(4, 24, 26, 0.08) 52%,
				rgba(5, 30, 31, 0.7) 100%
			),
			linear-gradient(90deg, rgba(4, 24, 26, 0.38) 0%, rgba(4, 24, 26, 0) 56%);
		--qyh-scene-after-mobile: linear-gradient(
			180deg,
			rgba(3, 20, 22, 0.46) 0%,
			rgba(3, 20, 22, 0.04) 26%,
			rgba(3, 20, 22, 0.12) 48%,
			rgba(6, 30, 31, 0.82) 100%
		);
		position: relative;
		width: 100%;
		height: 100%;
		min-height: 100%;
		overflow-y: auto;
		overflow-x: hidden;
		overflow-anchor: none;
		background: #082f30;
		scrollbar-width: thin;
		scrollbar-color: rgba(15, 70, 67, 0.26) transparent;
	}

	#qy-home .qy-sprite {
		position: absolute;
		width: 0;
		height: 0;
		overflow: hidden;
		pointer-events: none;
	}

	#qy-home .qy-icon {
		width: 18px;
		height: 18px;
		display: block;
		flex: 0 0 auto;
	}

	#qy-home .qy-sr {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	#qy-home .qy-frame {
		position: relative;
		width: 100%;
		height: 100%;
		min-height: 100%;
		container-type: inline-size;
		container-name: qyhome;
		isolation: isolate;
	}

	/* ---------- 深青山川场景 ---------- */
	#qy-home .qy-scenic {
		position: absolute;
		top: 0;
		left: 0;
		bottom: 0;
		width: 40%;
		overflow: hidden;
		background-color: var(--qyh-scenic-bg);
		z-index: 1;
		transition: background-color 0.35s;
	}

	#qy-home .qy-scene {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
		z-index: 1;
		filter: var(--qyh-scene-filter);
		transition: filter 0.35s;
	}

	#qy-home .qy-scene-mobile {
		display: none;
	}

	#qy-home .qy-scenic::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: 2;
		pointer-events: none;
		background: var(--qyh-scene-wash);
		transition: background 0.35s;
	}

	#qy-home .qy-scenic::after {
		content: '';
		position: absolute;
		inset: 0;
		z-index: 3;
		pointer-events: none;
		background: var(--qyh-scene-after);
		transition: background 0.35s;
	}

	/* 山景外观：沿用同一幅 SVG 构图，只改色调与雾气。 */
	:global(html[data-qy-scene='mist']) #qy-home .qy-scenic {
		--qyh-scenic-bg: #bcd7d0;
		--qyh-scene-filter: saturate(0.62) brightness(1.1) contrast(0.9) hue-rotate(-8deg);
		--qyh-scene-wash: linear-gradient(
			180deg,
			rgba(218, 237, 231, 0.42),
			rgba(225, 240, 234, 0.08) 40%,
			rgba(8, 40, 41, 0.2) 65%,
			rgba(6, 34, 36, 0.58) 100%
		);
		--qyh-scene-after: linear-gradient(
				180deg,
				rgba(4, 24, 26, 0.5) 0%,
				rgba(4, 24, 26, 0.04) 22%,
				rgba(4, 24, 26, 0) 42%,
				rgba(4, 24, 26, 0.68) 100%
			),
			linear-gradient(90deg, rgba(4, 24, 26, 0.3) 0%, rgba(4, 24, 26, 0) 58%);
		--qyh-scene-after-mobile: linear-gradient(
			180deg,
			rgba(4, 24, 26, 0.5) 0%,
			rgba(4, 24, 26, 0.04) 26%,
			rgba(4, 24, 26, 0.08) 48%,
			rgba(5, 30, 31, 0.8) 100%
		);
	}

	:global(html[data-qy-scene='dusk']) #qy-home .qy-scenic {
		--qyh-scenic-bg: #071126;
		--qyh-scene-filter: saturate(0.82) brightness(0.64) contrast(1.06) hue-rotate(18deg);
		--qyh-scene-wash: linear-gradient(
			180deg,
			rgba(5, 13, 30, 0.44),
			rgba(8, 18, 36, 0.14) 46%,
			rgba(3, 10, 22, 0.56) 100%
		);
		--qyh-scene-after: linear-gradient(
				180deg,
				rgba(2, 8, 20, 0.42) 0%,
				rgba(2, 8, 20, 0) 24%,
				rgba(2, 8, 20, 0.12) 48%,
				rgba(2, 8, 20, 0.72) 100%
			),
			linear-gradient(90deg, rgba(2, 8, 20, 0.32) 0%, rgba(2, 8, 20, 0) 58%);
		--qyh-scene-after-mobile: linear-gradient(
			180deg,
			rgba(2, 8, 20, 0.44) 0%,
			rgba(2, 8, 20, 0.04) 26%,
			rgba(2, 8, 20, 0.14) 48%,
			rgba(2, 8, 20, 0.82) 100%
		);
	}

	:global(html[data-qy-scene='plain']) #qy-home .qy-scenic {
		--qyh-scenic-bg: #0e3f3d;
		--qyh-scene-wash: none;
		--qyh-scene-after: linear-gradient(
				180deg,
				rgba(3, 20, 21, 0.22) 0%,
				rgba(3, 20, 21, 0) 28%,
				rgba(3, 20, 21, 0.4) 100%
			),
			linear-gradient(90deg, rgba(3, 20, 21, 0.24) 0%, rgba(3, 20, 21, 0) 56%);
		--qyh-scene-after-mobile: linear-gradient(
			180deg,
			rgba(3, 20, 21, 0.26) 0%,
			rgba(3, 20, 21, 0) 30%,
			rgba(3, 20, 21, 0.5) 100%
		);
	}

	:global(html[data-qy-scene='plain']) #qy-home .qy-scene {
		display: none;
	}

	:global(html[data-qy-scene='plain']) #qy-home .qy-scenic::before {
		display: none;
	}

	:global(html[data-qy-scene='mist']) #qy-home .qy-hero-title,
	:global(html[data-qy-scene='mist']) #qy-home .qy-rg-title {
		text-shadow: 0 2px 26px rgba(0, 20, 20, 0.72), 0 1px 2px rgba(0, 20, 20, 0.5);
	}

	:global(html[data-qy-scene='mist']) #qy-home .qy-hero-sub {
		color: rgba(248, 244, 232, 0.9);
	}

	#qy-home .qy-cloud-drift {
		animation: qyCloudDrift 22s ease-in-out infinite alternate;
	}

	#qy-home .qy-cloud-drift.is-slow {
		animation-duration: 32s;
		animation-direction: alternate-reverse;
	}

	#qy-home .qy-mist-band {
		animation: qyMistDrift 26s ease-in-out infinite alternate;
	}

	#qy-home .qy-mist-band.is-slow {
		animation-duration: 38s;
		animation-direction: alternate-reverse;
	}

	#qy-home .qy-firefly {
		animation: qyFirefly 5.5s ease-in-out infinite alternate;
	}

	#qy-home .qy-firefly.is-b {
		animation-delay: -2.4s;
		animation-duration: 6.8s;
	}

	@keyframes qyCloudDrift {
		from {
			transform: translateX(-14px);
		}
		to {
			transform: translateX(18px);
		}
	}

	@keyframes qyMistDrift {
		from {
			transform: translateX(-20px);
		}
		to {
			transform: translateX(22px);
		}
	}

	@keyframes qyFirefly {
		0% {
			opacity: 0.25;
		}
		55% {
			opacity: 0.95;
		}
		100% {
			opacity: 0.45;
		}
	}

	/* ---------- 场景前景：品牌与继续阅读 ---------- */
	#qy-home .qy-stage {
		position: absolute;
		inset: 0 auto 0 0;
		width: 40%;
		padding: 26px 44px 24px 34px;
		display: flex;
		flex-direction: column;
		z-index: 2;
		color: var(--qyh-on-dark);
		pointer-events: none;
	}

	#qy-home .qy-stage > * {
		pointer-events: auto;
	}

	#qy-home .qy-brand-row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		flex: 0 0 auto;
	}

	#qy-home .qy-brand-lead {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}

	#qy-home .qy-sidebar-trigger {
		display: none;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 11px 0 10px;
		border: 1px solid rgba(240, 246, 234, 0.32);
		border-radius: 999px;
		background: rgba(7, 38, 39, 0.34);
		color: var(--qyh-on-dark);
		font-family: inherit;
		font-size: 12.5px;
		font-weight: 500;
		line-height: 1;
		letter-spacing: 0.05em;
		white-space: nowrap;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition: background 0.16s ease, border-color 0.16s ease;
	}

	#qy-home .qy-sidebar-trigger .qy-icon {
		width: 16px;
		height: 16px;
	}

	#qy-home .qy-sidebar-trigger:hover {
		background: rgba(248, 231, 198, 0.16);
		border-color: rgba(248, 231, 198, 0.5);
	}

	#qy-home .qy-sidebar-trigger:focus-visible {
		outline: 2px solid #f3d6a7;
		outline-offset: 2px;
	}

	#qy-home .qy-stage-tools {
		display: flex;
		align-items: center;
		gap: 8px;
		flex: 0 0 auto;
	}

	#qy-home .qy-brand {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		color: var(--qyh-on-dark);
		text-align: left;
		text-decoration: none;
	}

	#qy-home .qy-brand-mark {
		width: 38px;
		height: 38px;
		border-radius: 12px 12px 12px 4px;
		display: grid;
		place-items: center;
		border: 1px solid rgba(240, 246, 234, 0.34);
		background: rgba(7, 38, 39, 0.34);
		backdrop-filter: blur(10px);
		-webkit-backdrop-filter: blur(10px);
		color: #f8e7c6;
		transition: background 0.2s;
	}

	#qy-home .qy-brand-mark .qy-icon {
		width: 23px;
		height: 23px;
	}

	#qy-home .qy-brand:hover .qy-brand-mark {
		background: rgba(248, 231, 198, 0.16);
	}

	#qy-home .qy-brand-name {
		font-family: var(--qyh-serif);
		font-size: 21px;
		letter-spacing: 0.18em;
		font-weight: 700;
		line-height: 1;
		display: block;
	}

	#qy-home .qy-brand-sub {
		font-size: 10px;
		letter-spacing: 0.2em;
		color: var(--qyh-on-dark-soft);
		margin-top: 5px;
		display: block;
	}

	#qy-home .qy-stage-main {
		margin-top: auto;
		display: flex;
		flex-direction: column;
		gap: 20px;
		padding-bottom: 8px;
	}

	#qy-home .qy-stage-foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		margin-top: 16px;
		font-size: 10px;
		color: rgba(239, 243, 231, 0.58);
		letter-spacing: 0.07em;
		flex: 0 0 auto;
	}

	#qy-home .qy-hero-copy {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}

	#qy-home .qy-hero-kicker {
		display: flex;
		align-items: center;
		gap: 9px;
		font-size: 11px;
		letter-spacing: 0.16em;
		color: #f3d6a7;
		margin: 0;
		line-height: 1.5;
		overflow-wrap: anywhere;
	}

	#qy-home .qy-hero-kicker::before {
		content: '';
		width: 24px;
		height: 1px;
		background: rgba(243, 214, 167, 0.65);
		flex: 0 0 auto;
	}

	#qy-home .qy-hero-title {
		font-family: var(--qyh-serif);
		font-size: clamp(34px, 3.7cqw, 48px);
		font-weight: 700;
		letter-spacing: 0.05em;
		margin: 0;
		line-height: 1.12;
		text-shadow: 0 2px 26px rgba(0, 20, 20, 0.4);
		color: #fbf4e4;
	}

	#qy-home .qy-hero-sub {
		margin: 10px 0 0;
		font-size: 12.5px;
		color: var(--qyh-on-dark-soft);
		letter-spacing: 0.08em;
		line-height: 1.7;
	}

	/* 桌面只保留案头续读区，避免与舞台玻璃卡重复；手机保留玻璃卡。 */
	#qy-home .qy-resume-glass {
		display: none;
		position: relative;
		width: min(100%, 404px);
		padding: 18px 20px 16px;
		border-radius: 24px 24px 24px 7px;
		background: linear-gradient(148deg, rgba(240, 247, 236, 0.16), rgba(7, 38, 39, 0.44) 62%, rgba(5, 28, 30, 0.58));
		border: 1px solid var(--qyh-glass-line);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.28), 0 26px 60px -26px rgba(0, 12, 14, 0.8);
		backdrop-filter: blur(20px) saturate(120%);
		-webkit-backdrop-filter: blur(20px) saturate(120%);
	}

	#qy-home .qy-rg-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		font-size: 10.5px;
		letter-spacing: 0.1em;
		color: #f0d5a8;
	}

	#qy-home .qy-rg-dot {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	#qy-home .qy-rg-dot::before {
		content: '';
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: #ffbe7d;
		box-shadow: 0 0 0 4px rgba(255, 190, 125, 0.16);
		flex: 0 0 auto;
	}

	#qy-home .qy-rg-pct {
		font-family: var(--qyh-num);
		font-size: 12px;
		letter-spacing: 0.04em;
		color: rgba(250, 240, 222, 0.88);
		flex: 0 0 auto;
	}

	#qy-home .qy-rg-title {
		font-family: var(--qyh-serif);
		font-size: 25px;
		font-weight: 700;
		letter-spacing: 0.03em;
		margin: 9px 0 6px;
		color: #fff7e8;
		line-height: 1.3;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	#qy-home .qy-rg-excerpt {
		font-size: 12.5px;
		line-height: 1.78;
		color: rgba(245, 239, 225, 0.78);
		margin: 0 0 12px;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	#qy-home .qy-rg-meter {
		height: 3px;
		border-radius: 2px;
		background: rgba(248, 241, 228, 0.18);
		position: relative;
		margin: 0 0 14px;
	}

	#qy-home .qy-rg-meter i {
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		border-radius: 2px;
		background: linear-gradient(90deg, #f1c183, #e6965e);
	}

	#qy-home .qy-rg-meter i::after {
		content: '';
		position: absolute;
		right: -4px;
		top: 50%;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: #fff7e8;
		border: 2px solid #e6965e;
		transform: translateY(-50%);
	}

	#qy-home .qy-continue-glass {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 10px;
		width: 100%;
		min-height: 46px;
		padding: 0 7px 0 18px;
		border-radius: 999px;
		background: rgba(250, 245, 233, 0.95);
		color: #082f30;
		font-size: 13.5px;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-decoration: none;
		transition: background 0.22s, transform 0.22s;
		box-shadow: 0 12px 28px -16px rgba(0, 10, 12, 0.6);
	}

	#qy-home .qy-continue-glass .qy-cg-arrow {
		width: 32px;
		height: 32px;
		border-radius: 50%;
		background: #c2542f;
		color: #fff3df;
		display: grid;
		place-items: center;
		transition: transform 0.22s, background 0.22s;
		flex: 0 0 auto;
	}

	#qy-home .qy-continue-glass .qy-cg-arrow .qy-icon {
		width: 17px;
		height: 17px;
	}

	#qy-home .qy-continue-glass:hover {
		background: #fffaf0;
		transform: translateY(-1px);
	}

	#qy-home .qy-continue-glass:hover .qy-cg-arrow {
		transform: translateX(2px);
		background: #9c3f20;
	}

	#qy-home .qy-rg-actions {
		display: flex;
		flex-direction: column;
		gap: 9px;
	}

	#qy-home .qy-continue-compact {
		min-height: 42px;
		font-size: 12.5px;
	}

	#qy-home .qy-continue-compact .qy-cg-arrow {
		width: 30px;
		height: 30px;
	}

	#qy-home .qy-glass-link {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: 40px;
		padding: 0 16px;
		border-radius: 999px;
		border: 1px solid var(--qyh-glass-line);
		background: rgba(7, 38, 39, 0.32);
		color: var(--qyh-on-dark);
		font-size: 12.5px;
		letter-spacing: 0.04em;
		text-decoration: none;
		transition: background 0.2s;
	}

	#qy-home .qy-glass-link:hover {
		background: rgba(240, 247, 236, 0.18);
	}

	#qy-home .qy-glass-loading {
		display: flex;
		flex-direction: column;
		gap: 9px;
		padding: 12px 0 4px;
	}

	#qy-home .qy-glass-loading span {
		display: block;
		height: 11px;
		border-radius: 4px;
		background: rgba(248, 241, 228, 0.16);
		animation: qyPulse 1.4s ease-in-out infinite;
	}

	#qy-home .qy-glass-loading span:nth-child(1) {
		width: 68%;
		height: 20px;
	}

	#qy-home .qy-glass-loading span:nth-child(2) {
		width: 92%;
	}

	#qy-home .qy-glass-loading span:nth-child(3) {
		width: 100%;
		height: 42px;
		border-radius: 999px;
		margin-top: 6px;
	}

	/* ---------- 高对比浅色阅读面（使用 #49 外观变量，带默认回退） ---------- */
	#qy-home .qy-desk {
		position: absolute;
		top: 12px;
		right: 14px;
		bottom: 12px;
		left: calc(40% - 18px);
		z-index: 3;
		background-color: var(--qy-paper, #f6f0e3);
		background-image: var(--qyh-grain);
		background-blend-mode: multiply;
		color: var(--qy-ink, #1b2928);
		border-radius: 28px 22px 22px 24px;
		box-shadow: -22px 24px 64px -24px rgba(0, 10, 12, 0.78), inset 0 0 0 1px rgba(255, 255, 255, 0.42);
		overflow-y: auto;
		overflow-x: hidden;
		overflow-anchor: none;
		scrollbar-width: thin;
		scrollbar-color: var(--qy-muted, #7f8882) transparent;
	}

	#qy-home .qy-desk::-webkit-scrollbar {
		width: 8px;
	}

	#qy-home .qy-desk::-webkit-scrollbar-thumb {
		background: var(--qy-line, rgba(24, 42, 40, 0.22));
		border-radius: 8px;
	}

	#qy-home .qy-home-view {
		position: relative;
		z-index: 1;
		padding: 18px 36px 26px;
		min-height: 100%;
		display: flex;
		flex-direction: column;
	}

	#qy-home .qy-desk-top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		margin-bottom: 14px;
	}

	#qy-home .qy-crumbs {
		font-size: 12px;
		color: var(--qy-muted, #7f8882);
		letter-spacing: 0.06em;
		display: flex;
		gap: 8px;
		align-items: center;
		white-space: nowrap;
		min-width: 0;
	}

	#qy-home .qy-crumbs i {
		font-style: normal;
		opacity: 0.5;
	}

	#qy-home .qy-crumbs b {
		color: var(--qy-ink, #1b2928);
		font-weight: 600;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 14em;
	}

	#qy-home .qy-top-actions {
		display: flex;
		align-items: center;
		gap: 8px;
		justify-content: flex-end;
		flex: 1;
		min-width: 0;
	}

	#qy-home .qy-search-trigger {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 190px;
		max-width: 300px;
		flex: 1;
		height: 38px;
		padding: 0 10px 0 12px;
		border-radius: 999px;
		border: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
		background: var(--qy-panel, rgba(255, 252, 245, 0.6));
		font-size: 12.5px;
		color: var(--qy-muted, #4f5d58);
		transition: border-color 0.2s, background 0.2s;
		text-align: left;
		cursor: pointer;
		font-family: inherit;
	}

	#qy-home .qy-search-trigger .qy-icon {
		width: 16px;
		height: 16px;
		color: var(--qy-ink, #0f4643);
	}

	#qy-home .qy-search-trigger span {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		min-width: 0;
	}

	#qy-home .qy-search-trigger kbd {
		margin-left: auto;
		font-family: var(--qyh-num);
		font-size: 10.5px;
		border: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
		border-radius: 6px;
		padding: 2px 6px;
		background: var(--qy-paper, rgba(255, 255, 255, 0.55));
		color: var(--qy-muted, #7f8882);
		flex: 0 0 auto;
	}

	#qy-home .qy-search-trigger:hover {
		border-color: var(--qy-ink, rgba(24, 42, 40, 0.26));
	}

	#qy-home .qy-ghost-btn {
		height: 38px;
		padding: 0 14px;
		border-radius: 999px;
		border: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
		font-size: 12.5px;
		font-family: inherit;
		color: var(--qy-ink, #0f4643);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		background: transparent;
		transition: background 0.2s, border-color 0.2s;
		white-space: nowrap;
		cursor: pointer;
	}

	#qy-home .qy-ghost-btn .qy-icon {
		width: 16px;
		height: 16px;
	}

	#qy-home .qy-ghost-btn:hover {
		background: var(--qy-panel, rgba(15, 70, 67, 0.07));
		border-color: var(--qy-ink, rgba(24, 42, 40, 0.26));
	}

	#qy-home .qy-primary {
		display: inline-flex;
		align-items: center;
		gap: 12px;
		min-height: 44px;
		padding: 0 8px 0 20px;
		border-radius: 999px;
		background: var(--qy-ink, #0f3c39);
		color: var(--qy-paper, #fbf4e4);
		font-size: 13.5px;
		font-weight: 500;
		letter-spacing: 0.05em;
		text-decoration: none;
		transition: filter 0.22s, transform 0.22s;
		box-shadow: 0 10px 22px -12px rgba(10, 54, 52, 0.65);
		white-space: nowrap;
		cursor: pointer;
		border: 0;
	}

	#qy-home .qy-primary .qy-btn-arrow {
		width: 30px;
		height: 30px;
		border-radius: 50%;
		background: var(--qy-accent, #c2542f);
		display: grid;
		place-items: center;
		color: var(--qy-paper, #fff3df);
		transition: transform 0.22s;
		flex: 0 0 auto;
	}

	#qy-home .qy-primary .qy-btn-arrow .qy-icon {
		width: 16px;
		height: 16px;
	}

	#qy-home .qy-primary:hover {
		filter: brightness(1.06);
		transform: translateY(-1px);
	}

	#qy-home .qy-primary:hover .qy-btn-arrow {
		transform: translateX(2px);
	}

	/* 案头主按钮会被全局 /workspace/ 链接色覆盖，这里在首页内恢复纸面反白字。 */
	#qy-home .qy-desk .qy-primary,
	#qy-home .qy-desk .qy-primary:hover,
	#qy-home .qy-desk .qy-primary:focus-visible {
		color: var(--qy-paper, #fbf4e4) !important;
	}

	#qy-home .qy-desk .qy-primary:hover {
		box-shadow: 0 12px 24px -12px rgba(10, 54, 52, 0.72),
			0 0 0 2px color-mix(in srgb, var(--qy-paper, #fbf4e4) 62%, transparent);
	}

	#qy-home .qy-desk .qy-primary:focus-visible {
		outline: 2px solid var(--qy-accent, #c2542f);
		outline-offset: 3px;
	}

	#qy-home .qy-primary-sm {
		min-height: 38px;
		padding: 0 6px 0 15px;
		gap: 9px;
		font-size: 12.5px;
	}

	#qy-home .qy-primary-sm .qy-btn-arrow {
		width: 26px;
		height: 26px;
	}

	#qy-home .qy-primary-sm .qy-btn-arrow .qy-icon {
		width: 14px;
		height: 14px;
	}

	#qy-home .qy-link-quiet {
		font-size: 11.5px;
		color: var(--qy-muted, #4f5d58);
		text-decoration: underline;
		text-decoration-style: dashed;
		text-underline-offset: 3px;
		transition: color 0.18s;
	}

	#qy-home .qy-link-quiet:hover {
		color: var(--qy-accent, #c2542f);
	}

	#qy-home .qy-home-head {
		display: flex;
		align-items: flex-end;
		justify-content: space-between;
		gap: 24px;
		padding-bottom: 15px;
		border-bottom: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
		margin-bottom: 17px;
	}

	#qy-home .qy-kicker {
		font-family: var(--qyh-num);
		font-size: 11px;
		letter-spacing: 0.14em;
		color: var(--qy-accent, #c2542f);
		margin: 0 0 8px;
		display: flex;
		align-items: center;
		gap: 8px;
		flex-wrap: wrap;
	}

	#qy-home .qy-sep {
		width: 16px;
		height: 1px;
		background: currentColor;
		opacity: 0.5;
	}

	#qy-home .qy-kicker-cn {
		font-family: var(--qyh-sans);
		letter-spacing: 0.1em;
	}

	#qy-home .qy-home-title {
		font-family: var(--qyh-serif);
		font-size: clamp(38px, 3.85cqw, 50px);
		line-height: 1.06;
		margin: 0;
		font-weight: 700;
		letter-spacing: 0.05em;
		position: relative;
		display: inline-block;
		color: var(--qy-ink, #1b2928);
	}

	#qy-home .qy-title-stroke {
		position: absolute;
		left: 2px;
		right: -8px;
		bottom: -10px;
		width: calc(100% + 14px);
		height: 11px;
		color: var(--qy-accent, #c2542f);
		opacity: 0.78;
		display: block;
	}

	#qy-home .qy-head-aside {
		margin: 0 0 5px;
		font-family: var(--qyh-serif);
		font-size: 14.5px;
		line-height: 1.85;
		color: var(--qy-muted, #4f5d58);
		text-align: right;
		max-width: 236px;
	}

	#qy-home .qy-grid {
		display: grid;
		grid-template-columns: minmax(0, 1.55fr) minmax(214px, 0.82fr);
		gap: clamp(24px, 3.2cqw, 44px);
		align-items: start;
		flex: 1;
	}

	#qy-home .qy-main {
		min-width: 0;
	}

	#qy-home .qy-rail {
		min-width: 0;
	}

	/* ---------- 接着读 ---------- */
	#qy-home .qy-resume {
		padding-bottom: 16px;
		margin-bottom: 17px;
		border-bottom: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
	}

	#qy-home .qy-resume-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		margin-bottom: 6px;
	}

	#qy-home .qy-eyebrow {
		font-family: var(--qyh-sans);
		font-size: 11px;
		letter-spacing: 0.16em;
		color: var(--qy-accent, #c2542f);
		font-weight: 600;
	}

	#qy-home .qy-resume-time {
		font-size: 11.5px;
		color: var(--qy-muted, #7f8882);
		letter-spacing: 0.03em;
		white-space: nowrap;
	}

	#qy-home .qy-resume-layout {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 122px;
		gap: 14px;
		align-items: center;
		margin: 2px 0 9px;
	}

	#qy-home .qy-resume-copy {
		min-width: 0;
	}

	#qy-home .qy-resume-h2 {
		font-family: var(--qyh-serif);
		font-size: 25px;
		line-height: 1.3;
		font-weight: 700;
		margin: 0 0 6px;
		letter-spacing: 0.03em;
		color: var(--qy-ink, #1b2928);
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	#qy-home .qy-resume-p {
		font-size: 13px;
		line-height: 1.78;
		color: var(--qy-muted, #4f5d58);
		margin: 0;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	#qy-home .qy-resume-sketch {
		margin: 0;
		background: var(--qy-panel, rgba(15, 70, 67, 0.055));
		border: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
		border-radius: 16px 16px 16px 5px;
		padding: 8px 8px 6px;
		color: var(--qy-ink, #0f4643);
	}

	#qy-home .qy-resume-sketch svg {
		display: block;
		width: 100%;
		height: auto;
	}

	#qy-home .qy-resume-sketch figcaption {
		font-family: var(--qyh-num);
		font-size: 9px;
		color: var(--qy-muted, #7f8882);
		letter-spacing: 0.06em;
		margin-top: 3px;
		text-align: center;
	}

	#qy-home .qy-read-meter {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 12px;
	}

	#qy-home .qy-read-meter-bar {
		flex: 1;
		height: 3px;
		border-radius: 2px;
		background: var(--qy-line, rgba(20, 55, 52, 0.16));
		position: relative;
	}

	#qy-home .qy-read-meter-bar i {
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		background: var(--qy-accent, #c2542f);
		border-radius: 2px;
		transition: width 0.25s;
	}

	#qy-home .qy-read-meter-bar i::after {
		content: '';
		position: absolute;
		right: -4px;
		top: 50%;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		background: var(--qy-paper, #f6f0e3);
		border: 2px solid var(--qy-accent, #c2542f);
		transform: translateY(-50%);
	}

	#qy-home .qy-read-meter-txt {
		font-family: var(--qyh-num);
		font-size: 11px;
		color: var(--qy-muted, #4f5d58);
		letter-spacing: 0.04em;
		white-space: nowrap;
	}

	#qy-home .qy-resume-foot {
		display: flex;
		align-items: center;
		gap: 14px;
		flex-wrap: wrap;
	}

	/* ---------- 区块与资料 ---------- */
	#qy-home .qy-section {
		padding-top: 4px;
	}

	#qy-home .qy-audio {
		margin-top: 20px;
		padding-top: 18px;
		border-top: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
	}

	#qy-home .qy-sec-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
		margin-bottom: 12px;
	}

	#qy-home .qy-sec-title {
		font-family: var(--qyh-serif);
		font-size: 19px;
		font-weight: 700;
		letter-spacing: 0.05em;
		margin: 0;
		color: var(--qy-ink, #1b2928);
		display: flex;
		align-items: center;
		gap: 9px;
	}

	#qy-home .qy-sec-title::before {
		content: '';
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: var(--qy-accent, #c2542f);
		box-shadow: 0 0 0 3px var(--qy-line, rgba(194, 84, 47, 0.14));
		flex: 0 0 auto;
	}

	#qy-home .qy-sec-side {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}

	#qy-home .qy-sec-meta {
		font-size: 11.5px;
		color: var(--qy-muted, #7f8882);
		letter-spacing: 0.04em;
		white-space: nowrap;
	}

	#qy-home .qy-text-link {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		font-size: 11.5px;
		font-family: inherit;
		color: var(--qy-ink, #0f4643);
		border: 0;
		background: none;
		padding: 2px 0;
		border-bottom: 1px dashed var(--qy-line, rgba(15, 70, 67, 0.35));
		text-decoration: none;
		white-space: nowrap;
		cursor: pointer;
		transition: color 0.18s;
	}

	#qy-home .qy-text-link .qy-icon {
		width: 12px;
		height: 12px;
	}

	#qy-home .qy-text-link:hover {
		color: var(--qy-accent, #c2542f);
	}

	#qy-home .qy-count {
		font-family: var(--qyh-num);
		font-size: 10px;
		color: var(--qy-muted, #7f8882);
		margin-left: 4px;
	}

	#qy-home .qy-play-link {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 11.5px;
		color: var(--qy-ink, #0f4643);
		border-bottom: 1px dashed var(--qy-line, rgba(15, 70, 67, 0.4));
		padding-bottom: 1px;
		white-space: nowrap;
		text-decoration: none;
		transition: color 0.18s;
	}

	#qy-home .qy-play-link .qy-icon {
		width: 13px;
		height: 13px;
	}

	#qy-home .qy-play-link:hover {
		color: var(--qy-accent, #c2542f);
	}

	#qy-home .qy-materials {
		display: flex;
		flex-direction: column;
	}

	#qy-home .qy-material-row {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		text-align: left;
		padding: 8px 6px 8px 2px;
		border-bottom: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
		position: relative;
		transition: padding-left 0.2s, background 0.2s;
		text-decoration: none;
		color: inherit;
		box-sizing: border-box;
	}

	#qy-home .qy-material-row:first-of-type {
		border-top: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
	}

	#qy-home .qy-material-row::before {
		content: '';
		position: absolute;
		left: -9px;
		top: 14px;
		bottom: 14px;
		width: 2px;
		background: var(--qy-accent, #c2542f);
		transform: scaleY(0);
		transition: transform 0.2s;
		border-radius: 2px;
	}

	#qy-home .qy-material-row:hover {
		padding-left: 10px;
		background: var(--qy-panel, transparent);
	}

	#qy-home .qy-material-row:hover::before {
		transform: scaleY(1);
	}

	#qy-home .qy-mat-num {
		font-family: var(--qyh-num);
		font-size: 10.5px;
		color: var(--qy-muted, #7f8882);
		width: 21px;
		letter-spacing: 0.04em;
		flex: 0 0 auto;
	}

	#qy-home .qy-mat-ico {
		width: 34px;
		height: 34px;
		border-radius: 11px 11px 11px 4px;
		background: var(--qy-panel, rgba(15, 70, 67, 0.08));
		border: 1px solid var(--qy-line, transparent);
		display: grid;
		place-items: center;
		color: var(--qy-ink, #0f4643);
		flex: 0 0 auto;
	}

	#qy-home .qy-mat-ico .qy-icon {
		width: 18px;
		height: 18px;
	}

	#qy-home .qy-mat-text {
		min-width: 0;
		flex: 1;
		display: flex;
		flex-direction: column;
	}

	#qy-home .qy-mat-title {
		font-family: var(--qyh-serif);
		font-size: 15px;
		font-weight: 700;
		color: var(--qy-ink, #1b2928);
		line-height: 1.45;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	#qy-home .qy-mat-desc {
		font-size: 11.5px;
		color: var(--qy-muted, #4f5d58);
		margin-top: 2px;
		line-height: 1.5;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	#qy-home .qy-mat-meta {
		font-family: var(--qyh-num);
		font-size: 10px;
		color: var(--qy-muted, #7f8882);
		margin-top: 2px;
		letter-spacing: 0.02em;
		line-height: 1.4;
		display: flex;
		align-items: center;
		gap: 5px;
		flex-wrap: wrap;
	}

	#qy-home .qy-mat-meta i,
	#qy-home .qy-rec-meta i {
		font-style: normal;
		opacity: 0.6;
	}

	#qy-home .qy-mat-arrow {
		width: 26px;
		height: 26px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		color: var(--qy-muted, #7f8882);
		border: 1px solid transparent;
		transition: color 0.2s, border-color 0.2s, background 0.2s;
		flex: 0 0 auto;
	}

	#qy-home .qy-mat-arrow .qy-icon {
		width: 15px;
		height: 15px;
	}

	#qy-home .qy-material-row:hover .qy-mat-arrow,
	#qy-home .qy-rec-row:hover .qy-mat-arrow {
		color: var(--qy-accent, #c2542f);
		border-color: var(--qy-line, rgba(24, 42, 40, 0.26));
		background: var(--qy-panel, rgba(255, 255, 255, 0.45));
	}

	/* ---------- 课堂录音 ---------- */
	#qy-home .qy-recordings {
		display: flex;
		flex-direction: column;
	}

	#qy-home .qy-rec-row {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		text-align: left;
		padding: 10px 6px 10px 2px;
		border-bottom: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
		text-decoration: none;
		color: inherit;
		transition: padding-left 0.2s, background 0.2s;
		box-sizing: border-box;
	}

	#qy-home .qy-rec-row:first-of-type {
		border-top: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
	}

	#qy-home .qy-rec-row:hover {
		padding-left: 10px;
		background: var(--qy-panel, transparent);
	}

	#qy-home .qy-rec-play {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		border: 1px solid var(--qy-line, rgba(24, 42, 40, 0.22));
		background: var(--qy-panel, rgba(15, 70, 67, 0.06));
		display: grid;
		place-items: center;
		color: var(--qy-ink, #0f4643);
		flex: 0 0 auto;
	}

	#qy-home .qy-rec-play .qy-icon {
		width: 13px;
		height: 13px;
	}

	#qy-home .qy-rec-main {
		min-width: 0;
		flex: 1;
		display: flex;
		flex-direction: column;
	}

	#qy-home .qy-rec-title {
		font-family: var(--qyh-serif);
		font-size: 14.5px;
		font-weight: 700;
		color: var(--qy-ink, #1b2928);
		line-height: 1.45;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	#qy-home .qy-rec-meta {
		font-family: var(--qyh-num);
		font-size: 10.5px;
		color: var(--qy-muted, #7f8882);
		margin-top: 2px;
		letter-spacing: 0.02em;
		display: flex;
		align-items: center;
		gap: 5px;
		flex-wrap: wrap;
	}

	/* ---------- 状态 / 空态 / 错误 ---------- */
	#qy-home .qy-state {
		padding: 16px 14px;
		border: 1px dashed var(--qy-line, rgba(24, 42, 40, 0.2));
		border-radius: 14px 14px 14px 5px;
		color: var(--qy-muted, #7f8882);
		font-size: 12.5px;
		line-height: 1.8;
		text-align: center;
		background: var(--qy-panel, transparent);
	}

	#qy-home .qy-state p {
		margin: 0;
	}

	#qy-home .qy-state .qy-text-link {
		margin-top: 8px;
	}

	#qy-home .qy-state-error {
		border-color: var(--qy-accent, #c2542f);
		color: var(--qy-ink, #1b2928);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 8px;
	}

	#qy-home .qy-state-error .qy-text-link {
		margin-top: 0;
	}

	#qy-home .qy-state-locked {
		text-align: left;
		padding: 12px 14px;
	}

	#qy-home .qy-inline-error {
		margin: 7px 0 0;
		font-size: 11.5px;
		line-height: 1.6;
		color: var(--qy-accent, #a24322);
	}

	#qy-home .qy-skeleton-rows,
	#qy-home .qy-note-skeletons {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 6px 0;
	}

	#qy-home .qy-skeleton-rows span,
	#qy-home .qy-note-skeletons span {
		display: block;
		height: 42px;
		border-radius: 12px;
		background: var(--qy-panel, rgba(15, 70, 67, 0.07));
		animation: qyPulse 1.4s ease-in-out infinite;
	}

	#qy-home .qy-note-skeletons span {
		height: 34px;
	}

	@keyframes qyPulse {
		0%,
		100% {
			opacity: 0.55;
		}
		50% {
			opacity: 1;
		}
	}

	#qy-home .qy-gate {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		gap: 10px;
		padding: 44px 18px 30px;
		max-width: 440px;
		margin: 12px auto 0;
	}

	#qy-home .qy-gate-ico {
		width: 48px;
		height: 48px;
		border-radius: 15px 15px 15px 5px;
		background: var(--qy-panel, rgba(15, 70, 67, 0.08));
		border: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
		display: grid;
		place-items: center;
		color: var(--qy-ink, #0f4643);
	}

	#qy-home .qy-gate-ico .qy-icon {
		width: 24px;
		height: 24px;
	}

	#qy-home .qy-gate h2 {
		font-family: var(--qyh-serif);
		font-size: 23px;
		margin: 4px 0 0;
		color: var(--qy-ink, #1b2928);
		letter-spacing: 0.03em;
	}

	#qy-home .qy-gate p {
		margin: 0 0 6px;
		font-size: 13px;
		line-height: 1.8;
		color: var(--qy-muted, #4f5d58);
	}

	/* ---------- 笔记纸面（记录与查看均跟随笔记配色） ---------- */
	#qy-home .qy-note-sheet {
		background-color: var(--qy-paper, #fbf7ec);
		background-image: var(--qyh-grain);
		background-blend-mode: multiply;
		color: var(--qy-ink, #1b2928);
		border: 1px solid var(--qy-line, rgba(24, 42, 40, 0.14));
		border-radius: 18px 18px 18px 6px;
		padding: 14px 14px 10px;
		box-shadow: 0 14px 34px -28px rgba(8, 30, 28, 0.55);
	}

	#qy-home .qy-rail-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 10px;
	}

	#qy-home .qy-rail-title {
		font-family: var(--qyh-serif);
		font-size: 16px;
		font-weight: 700;
		letter-spacing: 0.05em;
		margin: 0;
		display: flex;
		align-items: center;
		gap: 7px;
		color: var(--qy-ink, #1b2928);
	}

	#qy-home .qy-rail-title .qy-icon {
		width: 16px;
		height: 16px;
		color: var(--qy-accent, #c2542f);
	}

	#qy-home .qy-capture {
		background: var(--qy-panel, rgba(255, 253, 247, 0.72));
		border: 1px solid var(--qy-line, rgba(24, 42, 40, 0.14));
		border-radius: 16px 16px 16px 5px;
		padding: 10px 12px 8px;
		transition: border-color 0.2s, box-shadow 0.2s;
	}

	#qy-home .qy-capture:focus-within {
		border-color: var(--qy-accent, #0f4643);
		box-shadow: 0 8px 24px -18px rgba(10, 40, 38, 0.6);
	}

	#qy-home .qy-capture-input {
		width: 100%;
		border: 0;
		border-radius: 0;
		background: transparent;
		resize: none;
		font-family: var(--qyh-serif);
		font-size: 14px;
		line-height: 1.75;
		outline: none;
		color: var(--qy-ink, #1b2928);
		min-height: 48px;
		display: block;
		padding: 0;
		box-sizing: border-box;
		box-shadow: none;
	}

	#qy-home .qy-capture-input::placeholder {
		color: var(--qy-muted, #7f8882);
		opacity: 0.85;
	}

	#qy-home .qy-capture-input:focus-visible {
		outline: none;
	}

	#qy-home .qy-capture-foot {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 8px;
		margin-top: 5px;
	}

	#qy-home .qy-capture-foot small {
		font-size: 10px;
		color: var(--qy-muted, #7f8882);
		letter-spacing: 0.03em;
	}

	#qy-home .qy-capture-save {
		display: inline-flex;
		align-items: center;
		gap: 5px;
		font-size: 11.5px;
		font-family: inherit;
		color: var(--qy-ink, #0f4643);
		font-weight: 600;
		padding: 5px 9px;
		border: 0;
		border-radius: 999px;
		background: transparent;
		transition: background 0.18s;
		white-space: nowrap;
		cursor: pointer;
	}

	#qy-home .qy-capture-save .qy-icon {
		width: 13px;
		height: 13px;
	}

	#qy-home .qy-capture-save:hover:not(:disabled) {
		background: var(--qy-line, rgba(15, 70, 67, 0.08));
	}

	#qy-home .qy-capture-save:disabled {
		opacity: 0.45;
		cursor: not-allowed;
	}

	#qy-home .qy-note-list {
		margin-top: 8px;
	}

	#qy-home .qy-note-row {
		display: flex;
		align-items: center;
		gap: 8px;
		width: 100%;
		text-align: left;
		padding: 10px 2px;
		border-top: 1px solid var(--qy-line, rgba(24, 42, 40, 0.13));
		text-decoration: none;
		color: inherit;
		transition: padding-left 0.18s;
		box-sizing: border-box;
	}

	#qy-home .qy-note-row:hover {
		padding-left: 6px;
	}

	#qy-home .qy-note-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--qy-accent, #c9954f);
		flex: 0 0 auto;
	}

	#qy-home .qy-note-main {
		min-width: 0;
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	#qy-home .qy-note-title {
		font-family: var(--qyh-serif);
		font-size: 13.5px;
		font-weight: 600;
		line-height: 1.55;
		color: var(--qy-ink, #1b2928);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}

	#qy-home .qy-note-row:hover .qy-note-title {
		color: var(--qy-accent, #0f4643);
	}

	#qy-home .qy-note-meta {
		font-family: var(--qyh-num);
		font-size: 10px;
		color: var(--qy-muted, #7f8882);
		letter-spacing: 0.03em;
	}

	#qy-home .qy-note-chevron {
		width: 14px;
		height: 14px;
		color: var(--qy-muted, #7f8882);
		flex: 0 0 auto;
	}

	/* ---------- 手机底栏 ---------- */
	#qy-home .qy-mobile-nav {
		display: none;
	}

	#qy-home .qy-nav-item,
	#qy-home .qy-nav-capture {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 3px;
		font-size: 10px;
		letter-spacing: 0.04em;
		font-family: inherit;
		color: rgba(244, 237, 221, 0.78);
		background: transparent;
		border: 0;
		text-decoration: none;
		padding: 6px 2px 2px;
		min-height: 48px;
		cursor: pointer;
		transition: color 0.18s;
	}

	#qy-home .qy-nav-item .qy-icon {
		width: 21px;
		height: 21px;
	}

	#qy-home .qy-nav-item.is-active {
		color: #f3d6a7;
	}

	#qy-home .qy-nav-item.is-active::after {
		content: '';
		position: absolute;
		top: 4px;
		width: 14px;
		height: 2px;
		border-radius: 2px;
		background: #f3d6a7;
	}

	#qy-home .qy-nav-capture {
		justify-content: flex-end;
		gap: 2px;
		padding-bottom: 8px;
		color: #f4eddd;
	}

	#qy-home .qy-nav-circle {
		width: 50px;
		height: 50px;
		border-radius: 50%;
		background: #f4ead6;
		color: #0f3f3d;
		display: grid;
		place-items: center;
		margin-top: -18px;
		box-shadow: 0 8px 18px -8px rgba(0, 12, 14, 0.72), 0 0 0 4px rgba(7, 38, 39, 0.92);
		transition: transform 0.2s, background 0.2s;
	}

	#qy-home .qy-nav-circle .qy-icon {
		width: 22px;
		height: 22px;
	}

	#qy-home .qy-nav-capture:hover .qy-nav-circle,
	#qy-home .qy-nav-capture:active .qy-nav-circle {
		transform: translateY(-2px);
		background: #fff6e4;
	}

	/* 键盘焦点 */
	#qy-home a:focus-visible,
	#qy-home button:focus-visible {
		outline: 2px solid var(--qy-accent, #c2542f);
		outline-offset: 2px;
		border-radius: 6px;
	}

	#qy-home .qy-stage a:focus-visible {
		outline-color: #f3d6a7;
	}

	/* 手机顶栏：侧栏入口与外观按钮并排，不互相遮挡。 */
	@container qyhome (max-width: 900px) {
		#qy-home .qy-sidebar-trigger {
			display: inline-flex;
		}
	}

	/*
	 * 首页限定的折叠侧栏可读性：仅当首页挂载时作用于原版 rail，
	 * 不改变其他页面的侧栏配色；浅/深主题使用同一组高对比墨色与明确 hover/focus。
	 */
	:global(html[data-qy-scene='original']:has(#qy-home) #sidebar.owui-reader-rail),
	:global(html[data-qy-scene='mist']:has(#qy-home) #sidebar.owui-reader-rail),
	:global(html[data-qy-scene='dusk']:has(#qy-home) #sidebar.owui-reader-rail),
	:global(html[data-qy-scene='plain']:has(#qy-home) #sidebar.owui-reader-rail) {
		--qy-home-rail-ink: #eef4ea;
		--qy-home-rail-active: #f3d6a7;
		--qy-home-rail-hover: rgba(240, 247, 236, 0.14);
		--qy-home-rail-active-bg: rgba(243, 214, 167, 0.14);
		--qy-home-rail-focus: #f3d6a7;
		background-color: rgba(7, 38, 39, 0.42) !important;
		border-inline-end-color: rgba(240, 246, 234, 0.16) !important;
		color: var(--qy-home-rail-ink) !important;
		backdrop-filter: blur(12px) saturate(110%);
		-webkit-backdrop-filter: blur(12px) saturate(110%);
	}

	:global(html[data-qy-scene='original'].dark:has(#qy-home) #sidebar.owui-reader-rail),
	:global(html[data-qy-scene='mist'].dark:has(#qy-home) #sidebar.owui-reader-rail),
	:global(html[data-qy-scene='dusk'].dark:has(#qy-home) #sidebar.owui-reader-rail),
	:global(html[data-qy-scene='plain'].dark:has(#qy-home) #sidebar.owui-reader-rail) {
		--qy-home-rail-ink: #f0ebe0;
		--qy-home-rail-active: #f3d6a7;
		--qy-home-rail-hover: rgba(143, 182, 204, 0.18);
		--qy-home-rail-active-bg: rgba(143, 182, 204, 0.18);
		--qy-home-rail-focus: #8fb6cc;
		background-color: rgba(5, 14, 22, 0.58) !important;
		border-inline-end-color: rgba(220, 228, 234, 0.16) !important;
	}

	:global(html[data-qy-scene='original']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button, svg)),
	:global(html[data-qy-scene='mist']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button, svg)),
	:global(html[data-qy-scene='dusk']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button, svg)),
	:global(html[data-qy-scene='plain']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button, svg)) {
		color: var(--qy-home-rail-ink) !important;
	}

	:global(html[data-qy-scene='original']:has(#qy-home) #sidebar.owui-reader-rail a[aria-current='page']),
	:global(html[data-qy-scene='mist']:has(#qy-home) #sidebar.owui-reader-rail a[aria-current='page']),
	:global(html[data-qy-scene='dusk']:has(#qy-home) #sidebar.owui-reader-rail a[aria-current='page']),
	:global(html[data-qy-scene='plain']:has(#qy-home) #sidebar.owui-reader-rail a[aria-current='page']) {
		color: var(--qy-home-rail-active) !important;
	}

	:global(html[data-qy-scene='original']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):hover),
	:global(html[data-qy-scene='mist']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):hover),
	:global(html[data-qy-scene='dusk']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):hover),
	:global(html[data-qy-scene='plain']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):hover),
	:global(html[data-qy-scene='original']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible),
	:global(html[data-qy-scene='mist']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible),
	:global(html[data-qy-scene='dusk']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible),
	:global(html[data-qy-scene='plain']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible) {
		background-color: var(--qy-home-rail-hover) !important;
	}

	:global(html[data-qy-scene='original']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):hover > div),
	:global(html[data-qy-scene='mist']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):hover > div),
	:global(html[data-qy-scene='dusk']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):hover > div),
	:global(html[data-qy-scene='plain']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):hover > div),
	:global(html[data-qy-scene='original']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible > div),
	:global(html[data-qy-scene='mist']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible > div),
	:global(html[data-qy-scene='dusk']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible > div),
	:global(html[data-qy-scene='plain']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible > div) {
		background-color: var(--qy-home-rail-hover) !important;
	}

	:global(html[data-qy-scene='original']:has(#qy-home) #sidebar.owui-reader-rail a[aria-current='page'] > div),
	:global(html[data-qy-scene='mist']:has(#qy-home) #sidebar.owui-reader-rail a[aria-current='page'] > div),
	:global(html[data-qy-scene='dusk']:has(#qy-home) #sidebar.owui-reader-rail a[aria-current='page'] > div),
	:global(html[data-qy-scene='plain']:has(#qy-home) #sidebar.owui-reader-rail a[aria-current='page'] > div) {
		background-color: var(--qy-home-rail-active-bg) !important;
	}

	:global(html[data-qy-scene='original']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible),
	:global(html[data-qy-scene='mist']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible),
	:global(html[data-qy-scene='dusk']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible),
	:global(html[data-qy-scene='plain']:has(#qy-home) #sidebar.owui-reader-rail :where(a, button):focus-visible) {
		outline: 2px solid var(--qy-home-rail-focus) !important;
		outline-offset: 2px !important;
		border-radius: 10px;
	}

	#qy-home .qy-stage a:focus-visible {
		outline-color: #f3d6a7;
	}

	/* ---------- 紧凑桌面 ---------- */
	@container qyhome (max-width: 1280px) {
		#qy-home .qy-scenic,
		#qy-home .qy-stage {
			width: 34%;
		}

		#qy-home .qy-stage {
			padding: 22px 30px 20px 26px;
		}

		#qy-home .qy-desk {
			left: calc(34% - 16px);
			top: 12px;
			right: 12px;
			bottom: 12px;
		}

		#qy-home .qy-hero-title {
			font-size: clamp(30px, 3.3cqw, 40px);
		}

		#qy-home .qy-resume-glass {
			width: 100%;
			padding: 16px 16px 14px;
		}

		#qy-home .qy-rg-title {
			font-size: 22px;
		}

		#qy-home .qy-home-view {
			padding: 20px 28px 32px;
		}

		#qy-home .qy-grid {
			gap: 26px;
			grid-template-columns: minmax(0, 1.55fr) minmax(196px, 0.8fr);
		}

		#qy-home .qy-resume-h2 {
			font-size: 23px;
		}

		#qy-home .qy-search-trigger {
			min-width: 170px;
		}

		#qy-home .qy-home-head {
			gap: 16px;
		}

		#qy-home .qy-head-aside {
			max-width: 200px;
			font-size: 13.5px;
		}
	}

	/* ---------- 手机布局（内容区 ≤ 900px） ---------- */
	@container qyhome (max-width: 900px) {
		#qy-home .qy-frame {
			height: auto;
			min-height: 100%;
		}

		#qy-home .qy-scenic {
			position: absolute;
			top: 0;
			left: 0;
			right: 0;
			bottom: auto;
			width: auto;
			height: 336px;
		}

		#qy-home .qy-scenic::after {
			background: var(--qyh-scene-after-mobile);
		}

		#qy-home .qy-scene-desktop {
			display: none;
		}

		#qy-home .qy-scene-mobile {
			display: block;
		}

		#qy-home .qy-stage {
			position: relative;
			inset: auto;
			width: 100%;
			min-height: 336px;
			padding: 14px 16px 44px;
			box-sizing: border-box;
		}

		#qy-home .qy-brand-mark {
			width: 33px;
			height: 33px;
			border-radius: 11px 11px 11px 4px;
		}

		#qy-home .qy-brand-mark .qy-icon {
			width: 20px;
			height: 20px;
		}

		#qy-home .qy-brand-name {
			font-size: 19px;
		}

		#qy-home .qy-brand-sub {
			font-size: 9px;
			margin-top: 4px;
		}

		#qy-home .qy-stage-main {
			gap: 11px;
			padding-bottom: 0;
		}

		#qy-home .qy-stage-foot {
			display: none;
		}

		#qy-home .qy-hero-copy {
			gap: 11px;
		}

		#qy-home .qy-hero-kicker {
			font-size: 10px;
			letter-spacing: 0.12em;
		}

		#qy-home .qy-hero-kicker::before {
			width: 18px;
		}

		#qy-home .qy-hero-title {
			font-size: 32px;
			letter-spacing: 0.04em;
		}

		#qy-home .qy-hero-sub {
			margin-top: 6px;
			font-size: 11.5px;
			letter-spacing: 0.05em;
		}

		#qy-home .qy-resume-glass {
			width: 100%;
			padding: 13px 14px 12px;
			border-radius: 20px 20px 20px 6px;
		}

		#qy-home .qy-rg-top {
			font-size: 9.5px;
			letter-spacing: 0.06em;
		}

		#qy-home .qy-rg-pct {
			font-size: 11px;
		}

		#qy-home .qy-rg-title {
			font-size: 20px;
			margin: 5px 0 7px;
			display: -webkit-box;
			-webkit-line-clamp: 1;
			-webkit-box-orient: vertical;
			overflow: hidden;
		}

		#qy-home .qy-rg-excerpt {
			display: none;
		}

		#qy-home .qy-rg-meter {
			margin-bottom: 11px;
		}

		#qy-home .qy-continue-glass {
			min-height: 42px;
			padding: 0 6px 0 15px;
			font-size: 12.5px;
		}

		#qy-home .qy-continue-glass .qy-cg-arrow {
			width: 30px;
			height: 30px;
		}

		#qy-home .qy-rg-actions {
			flex-direction: row;
			flex-wrap: wrap;
			gap: 8px;
		}

		#qy-home .qy-rg-actions .qy-glass-link {
			flex: 1 1 0;
			min-width: 104px;
			min-height: 38px;
			font-size: 12px;
			padding: 0 10px;
		}

		#qy-home .qy-rg-actions .qy-continue-compact {
			flex: 1 1 100%;
		}

		#qy-home .qy-desk {
			position: relative;
			inset: auto;
			width: auto;
			margin: -34px 10px 0;
			border-radius: 24px 24px 18px 18px;
			overflow: visible;
			height: auto;
			min-height: calc(100% - 300px);
			box-shadow: 0 14px 40px -26px rgba(0, 12, 14, 0.6), inset 0 0 0 1px rgba(255, 255, 255, 0.4);
		}

		#qy-home .qy-home-view {
			padding: 17px 18px 108px;
			min-height: 0;
		}

		#qy-home .qy-desk-top {
			margin-bottom: 15px;
			gap: 8px;
		}

		#qy-home .qy-crumbs {
			display: none;
		}

		#qy-home .qy-top-actions {
			flex: 1;
			gap: 6px;
		}

		#qy-home .qy-search-trigger {
			min-width: 0;
			max-width: none;
			width: 100%;
			height: 40px;
			font-size: 12.5px;
		}

		#qy-home .qy-search-trigger kbd {
			display: none;
		}

		#qy-home .qy-desk-top .qy-ghost-btn {
			display: none;
		}

		#qy-home .qy-home-head {
			padding-bottom: 15px;
			margin-bottom: 17px;
			gap: 10px;
		}

		#qy-home .qy-kicker {
			font-size: 9.5px;
			margin-bottom: 5px;
			letter-spacing: 0.11em;
		}

		#qy-home .qy-home-title {
			font-size: 35px;
			letter-spacing: 0.04em;
		}

		#qy-home .qy-title-stroke {
			bottom: -7px;
			height: 9px;
		}

		#qy-home .qy-head-aside {
			display: none;
		}

		#qy-home .qy-grid {
			display: block;
		}

		#qy-home .qy-resume {
			display: none;
		}

		#qy-home .qy-resume-glass {
			display: block;
		}

		#qy-home .qy-section {
			padding-top: 0;
		}

		#qy-home .qy-audio {
			padding-top: 20px;
			margin-top: 20px;
		}

		#qy-home .qy-sec-title {
			font-size: 17.5px;
		}

		#qy-home .qy-sec-meta {
			display: none;
		}

		#qy-home .qy-material-row {
			gap: 10px;
			padding: 11px 2px;
		}

		#qy-home .qy-mat-num {
			display: none;
		}

		#qy-home .qy-mat-ico {
			width: 32px;
			height: 32px;
		}

		#qy-home .qy-mat-title {
			font-size: 14.5px;
		}

		#qy-home .qy-mat-desc {
			font-size: 11.5px;
			line-height: 1.55;
		}

		#qy-home .qy-rec-row {
			padding: 11px 2px;
		}

		#qy-home .qy-rail {
			margin-top: 20px;
		}

		#qy-home .qy-note-sheet {
			padding: 13px 13px 8px;
		}

		#qy-home .qy-capture-input {
			font-size: 16px;
			min-height: 54px;
		}

		#qy-home .qy-gate {
			padding: 26px 8px 20px;
		}

		#qy-home .qy-mobile-nav {
			display: grid;
			grid-auto-flow: column;
			grid-auto-columns: minmax(0, 1fr);
			align-items: stretch;
			position: sticky;
			bottom: 0;
			z-index: 20;
			height: calc(64px + env(safe-area-inset-bottom));
			padding: 0 6px env(safe-area-inset-bottom);
			background: rgba(7, 38, 39, 0.92);
			backdrop-filter: blur(18px) saturate(1.12);
			-webkit-backdrop-filter: blur(18px) saturate(1.12);
			border-top: 1px solid rgba(235, 244, 231, 0.16);
			box-shadow: 0 -12px 30px -24px rgba(0, 8, 10, 0.55);
		}
	}

	@media (prefers-reduced-motion: reduce) {
		#qy-home *,
		#qy-home *::before,
		#qy-home *::after {
			animation-duration: 0.001ms !important;
			animation-iteration-count: 1 !important;
			transition-duration: 0.001ms !important;
			scroll-behavior: auto !important;
		}
	}
</style>
