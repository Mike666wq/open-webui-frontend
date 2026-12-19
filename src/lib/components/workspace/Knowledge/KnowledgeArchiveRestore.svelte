<script lang="ts">
	import { getContext } from 'svelte';
	import type { Writable } from 'svelte/store';
	import type { i18n as I18n } from 'i18next';
	import { toast } from 'svelte-sonner';

	import Modal from '$lib/components/common/Modal.svelte';
	import Spinner from '$lib/components/common/Spinner.svelte';
	import XMark from '$lib/components/icons/XMark.svelte';
	import { createBilingual } from '$lib/utils/bilingual';
	import { describeApiError } from '$lib/utils/api-error';
	import {
		buildKnowledgePathIndex,
		defaultFolderImportDeps
	} from './KnowledgeBase/knowledge-import';
	import {
		createPortableRestoreDeps,
		inspectPortableArchive,
		planPortableRestore,
		restorePortableArchive,
		PortableRestoreBlockedError,
		type PortableArchiveInspection,
		type PortableRestoreConflictStrategy,
		type PortableRestoreEntryKind,
		type PortableRestoreIssue,
		type PortableRestoreIssueLevel,
		type PortableRestoreProgress,
		type PortableRestoreReport,
		type PortableRestoreResume
	} from '$lib/documents/portable-restore';

	type KnowledgeTargetItem = {
		id: string;
		name: string;
		write_access?: boolean;
		meta?: { source?: string; document?: unknown; [key: string]: unknown };
	};

	export let items: KnowledgeTargetItem[] | null = null;
	export let onRestored: ((knowledgeId: string, created: boolean) => void | Promise<void>) | null =
		null;

	const i18n = getContext<Writable<I18n>>('i18n');
	$: copy = createBilingual($i18n.language);

	type Mode = 'select' | 'preview' | 'running' | 'report';

	let show = false;
	let mode: Mode = 'select';
	let inspecting = false;
	let inspection: PortableArchiveInspection | null = null;
	let sourceFileName = '';
	let inspectError = '';

	let targetMode: 'new' | 'existing' = 'new';
	let newName = '';
	let existingId = '';
	let strategy: PortableRestoreConflictStrategy = 'skip';
	let existingPaths = new Set<string>();
	let existingFiles = new Map<string, { id?: string | null; has_original?: boolean }>();
	let existingIndexStatus: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
	let existingIndexError = '';

	let running = false;
	let cancelRequested = false;
	let progress: PortableRestoreProgress = {
		phase: 'preparing',
		processed: 0,
		total: 0
	};
	let report: PortableRestoreReport | null = null;
	let restoreError = '';
	let selection = 0;
	let fileInput: HTMLInputElement | null = null;

	$: writableTargets = (items ?? []).filter(
		(item) => item.write_access === true && item.meta?.source !== 'external' && !item.meta?.document
	);

	$: plan =
		inspection && (targetMode === 'new' || existingIndexStatus === 'ready')
			? planPortableRestore(inspection, {
					existingPaths: targetMode === 'existing' ? existingPaths : undefined,
					existingFiles: targetMode === 'existing' ? existingFiles : undefined,
					strategy
				})
			: null;

	$: blockers = plan
		? plan.blockers
		: (inspection?.issues.filter((issue) => issue.level === 'blocker') ?? []);
	$: canStart =
		!!plan &&
		!running &&
		!inspecting &&
		plan.blockers.length === 0 &&
		(targetMode === 'new'
			? newName.trim().length > 0
			: !!existingId && existingIndexStatus === 'ready');

	$: operationsByKey = plan
		? new Map(plan.operations.map((operation) => [operation.key, operation]))
		: new Map();
	$: skippedByKey = plan
		? new Map(plan.skippedOperations.map((operation) => [operation.key, operation]))
		: new Map();
	$: previewRows = inspection
		? inspection.entries.map((entry) => {
				const operation = operationsByKey.get(entry.archivePath);
				const skipped = skippedByKey.get(entry.archivePath);
				const status: 'ready' | 'missing' | 'skipped' | 'renamed' = !entry.available
					? 'missing'
					: skipped
						? 'skipped'
						: operation?.renamedFrom
							? 'renamed'
							: 'ready';
				return {
					key: entry.archivePath,
					path: operation?.targetPath ?? skipped?.targetPath ?? entry.knowledgePath,
					archivePath: entry.archivePath,
					kind: entry.kind,
					status
				};
			})
		: [];

	const resetAll = () => {
		selection++;
		mode = 'select';
		inspecting = false;
		inspection = null;
		sourceFileName = '';
		inspectError = '';
		targetMode = 'new';
		newName = '';
		existingId = '';
		strategy = 'skip';
		existingPaths = new Set<string>();
		existingFiles = new Map();
		existingIndexStatus = 'idle';
		existingIndexError = '';
		running = false;
		cancelRequested = false;
		report = null;
		restoreError = '';
		if (fileInput) fileInput.value = '';
	};

	const requestClose = () => {
		if (running) return;
		show = false;
		resetAll();
	};

	const open = () => {
		resetAll();
		show = true;
	};

	const kindLabel = (kind: PortableRestoreEntryKind): string =>
		kind === 'document'
			? copy('文档', 'Document')
			: kind === 'image'
				? copy('图片', 'Image')
				: copy('文件', 'File');

	const issueLabel = (issue: PortableRestoreIssue): string => {
		switch (issue.code) {
			case 'invalid_zip':
				return copy('ZIP 结构无效', 'Invalid ZIP structure');
			case 'multi_disk_zip':
				return copy('不支持分卷 ZIP', 'Multi-disk ZIP is not supported');
			case 'zip64_unsupported':
				return copy('不支持 ZIP64 归档', 'ZIP64 archives are not supported');
			case 'entry_limit_exceeded':
				return copy('文件数量超过限制', 'Too many archive entries');
			case 'archive_too_large':
				return copy('压缩包过大', 'Archive is too large');
			case 'file_size_limit_exceeded':
				return copy('单个文件过大', 'File exceeds the size limit');
			case 'total_size_limit_exceeded':
				return copy('解压总大小超过限制', 'Uncompressed size limit exceeded');
			case 'compression_ratio_exceeded':
				return copy('压缩比异常（疑似压缩炸弹）', 'Suspicious compression ratio');
			case 'encrypted_entry':
				return copy('不支持加密条目', 'Encrypted entries are not supported');
			case 'unsupported_compression':
				return copy('不支持的压缩方式', 'Unsupported compression method');
			case 'unsafe_path':
				return copy('检测到不安全路径', 'Unsafe archive path');
			case 'duplicate_path':
				return copy('重复或大小写冲突路径', 'Duplicate or case-colliding path');
			case 'path_conflict':
				return copy('文件与目录路径冲突', 'File/directory path conflict');
			case 'manifest_too_large':
				return copy('清单文件过大', 'Manifest is too large');
			case 'missing_manifest':
				return copy('缺少 manifest.json，不是有效导出包', 'Missing manifest.json');
			case 'invalid_manifest':
				return copy('清单格式无效', 'Invalid manifest');
			case 'unsupported_manifest_version':
				return copy('不支持的清单版本', 'Unsupported manifest version');
			case 'reserved_metadata_as_content':
				return copy(
					'清单或离线阅读器被标记为正文，已阻止',
					'Metadata marked as content was blocked'
				);
			case 'manifest_path_outside_scope':
				return copy('清单路径超出允许范围', 'Manifest path is outside the archive scope');
			case 'duplicate_manifest_path':
				return copy('清单内路径重复', 'Duplicate manifest path');
			case 'duplicate_knowledge_path':
				return copy('还原目标路径重复', 'Duplicate target path');
			case 'manifest_metadata_skipped':
				return copy('已跳过清单元数据', 'Manifest metadata skipped');
			case 'offline_reader_skipped':
				return copy('已跳过离线阅读器 index.html', 'Offline reader index.html skipped');
			case 'unreferenced_zip_entry':
				return copy('未在清单引用的文件已跳过', 'Unreferenced ZIP entry skipped');
			case 'existing_conflict_skipped':
				return copy('目标库已有同名路径，已跳过（不覆盖）', 'Existing path skipped (no overwrite)');
			case 'existing_conflict_copied':
				return copy(
					'目标库已有同名路径，将复制重命名',
					'Existing path will be copied with a new name'
				);
			case 'conflicting_image_dependency':
				return copy(
					'引用的图片与目标库同名文件冲突，已跳过该文档（请改用复制重命名或新知识库）',
					'Referenced image conflicts with an existing target file; document skipped'
				);
			case 'missing_manifest_entry':
				return copy('清单引用的文件不在压缩包内', 'Manifest entry is missing from ZIP');
			case 'missing_image_file':
			case 'missing_image':
				return copy('Markdown 图片引用在包内找不到', 'Image reference missing from archive');
			case 'image_not_restored':
				return copy('图片未还原，正文保留原引用', 'Image was not restored; reference kept');
			case 'unsafe_image_reference':
				return copy('不安全或绝对图片引用，正文保留原样', 'Unsafe image reference kept verbatim');
			case 'reserved_metadata_reference':
				return copy('图片引用指向元数据，已保留原样', 'Image reference to metadata kept verbatim');
			case 'external_reference':
				return copy('外链图片保留原地址，不会自动访问', 'External reference kept; not fetched');
			case 'attachment_missing':
				return copy('附件缺失', 'Attachment missing');
			case 'attachment_path_missing':
				return copy('附件缺少包内路径', 'Attachment has no package path');
			case 'attachment_path_adjusted':
				return copy(
					'附件路径冲突，已调整目标文件名',
					'Attachment path adjusted to avoid collision'
				);
			case 'manifest_export_issue':
				return copy('导出清单记录的提示', 'Issue recorded by the exporter');
			default:
				if (issue.code.startsWith('attachment_')) {
					return copy('附件受限，请检查原始引用', 'Attachment limited; check original reference');
				}
				return issue.code;
		}
	};

	const issueTarget = (issue: PortableRestoreIssue): string =>
		[issue.path, issue.ref].filter(Boolean).join(' · ');

	const issuesAt = (
		issues: PortableRestoreIssue[],
		level: PortableRestoreIssueLevel
	): PortableRestoreIssue[] => issues.filter((issue) => issue.level === level);

	const phaseLabel = (phase: PortableRestoreProgress['phase']): string => {
		switch (phase) {
			case 'preparing':
				return copy('准备中', 'Preparing');
			case 'directories':
				return copy('创建目录', 'Creating directories');
			case 'images':
				return copy('还原图片', 'Restoring images');
			case 'files':
				return copy('还原其他文件', 'Restoring files');
			case 'documents':
				return copy('还原文档', 'Restoring documents');
			default:
				return copy('完成', 'Completed');
		}
	};

	const statusLabel = (status: PortableRestoreReport['status']): string =>
		status === 'completed'
			? copy('还原完成', 'Restore completed')
			: status === 'completed_with_errors'
				? copy('还原完成，但有缺失或失败项', 'Completed with issues')
				: status === 'cancelled'
					? copy('已取消，可继续还原', 'Cancelled; can resume')
					: copy('还原失败', 'Restore failed');

	const onFilePicked = async (event: Event) => {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		if (!/\.zip$/i.test(file.name)) {
			toast.error(copy('请选择整库导出的 .zip 文件', 'Please choose an exported .zip archive'));
			return;
		}
		const current = ++selection;
		const stale = () => current !== selection;
		mode = 'preview';
		inspecting = true;
		inspectError = '';
		inspection = null;
		report = null;
		restoreError = '';
		sourceFileName = file.name;
		try {
			const result = await inspectPortableArchive(file);
			if (stale()) return;
			inspection = result;
			newName = result.sourceKnowledgeName
				? `${result.sourceKnowledgeName} ${copy('（还原）', '(restored)')}`
				: copy('还原的知识库', 'Restored library');
		} catch (error) {
			if (stale()) return;
			inspectError = describeApiError(error, copy('无法读取压缩包', 'Could not read the archive'));
			mode = 'select';
		} finally {
			if (!stale()) inspecting = false;
		}
	};

	const loadExistingIndex = async (knowledgeId: string) => {
		if (!knowledgeId) return;
		const current = ++selection;
		const stale = () => current !== selection;
		existingIndexStatus = 'loading';
		existingIndexError = '';
		existingPaths = new Set();
		existingFiles = new Map();
		try {
			const index = await buildKnowledgePathIndex(
				defaultFolderImportDeps,
				localStorage.token,
				knowledgeId
			);
			if (stale()) return;
			existingPaths = new Set(index.keys);
			const files = new Map<string, { id?: string | null; has_original?: boolean }>();
			for (const [path, file] of index.files) {
				const raw = file as unknown as {
					id?: string | null;
					has_original?: boolean;
					meta?: { has_original?: boolean };
				};
				files.set(path, {
					id: raw.id ?? null,
					has_original: raw.has_original ?? raw.meta?.has_original ?? true
				});
			}
			existingFiles = files;
			existingIndexStatus = 'ready';
		} catch (error) {
			if (stale()) return;
			existingIndexStatus = 'error';
			existingIndexError = describeApiError(
				error,
				copy('无法读取目标知识库文件列表', 'Could not read the target library')
			);
		}
	};

	const selectTargetMode = (next: 'new' | 'existing') => {
		if (next === targetMode) return;
		targetMode = next;
		if (next === 'existing') {
			if (!existingId && writableTargets.length > 0) {
				existingId = writableTargets[0].id;
			}
			if (existingId && existingIndexStatus !== 'ready') {
				loadExistingIndex(existingId);
			}
		}
	};

	const onExistingSelect = () => {
		if (existingId) loadExistingIndex(existingId);
	};

	const targetNameOf = (id: string): string =>
		writableTargets.find((item) => item.id === id)?.name ?? id;

	const runRestore = async (resume: PortableRestoreResume | null) => {
		if (!plan || running) return;
		if (!resume && !canStart) return;
		mode = 'running';
		running = true;
		cancelRequested = false;
		restoreError = '';
		progress = { phase: 'preparing', processed: 0, total: plan.operations.length };
		const target = resume
			? {
					mode: 'existing' as const,
					knowledgeId: resume.knowledgeId,
					name: resume.knowledgeName
				}
			: targetMode === 'new'
				? { mode: 'new' as const, name: newName.trim() }
				: {
						mode: 'existing' as const,
						knowledgeId: existingId,
						name: targetNameOf(existingId)
					};
		try {
			const result = await restorePortableArchive({
				plan,
				target,
				deps: createPortableRestoreDeps(localStorage.token),
				resume,
				shouldCancel: () => cancelRequested,
				onProgress: (next) => {
					progress = next;
				}
			});
			report = result;
			mode = 'report';
			if (result.status === 'completed') {
				toast.success(copy('整库还原完成', 'Library restored'));
			} else if (result.status === 'completed_with_errors') {
				toast.warning(
					copy('还原完成，但有缺失或失败项', 'Restored with missing or failed entries')
				);
			} else if (result.status === 'cancelled') {
				toast.warning(copy('已取消，可稍后继续', 'Cancelled; you can resume'));
			} else {
				toast.error(copy('还原失败', 'Restore failed'));
			}
			if (result.knowledgeId && (result.createdKnowledgeBase || result.succeeded.length > 0)) {
				await Promise.resolve(onRestored?.(result.knowledgeId, result.createdKnowledgeBase)).catch(
					() => {}
				);
			}
		} catch (error) {
			restoreError =
				error instanceof PortableRestoreBlockedError
					? copy('压缩包存在阻止项，无法还原', 'The archive has blockers and cannot be restored')
					: describeApiError(error, copy('还原失败', 'Restore failed'));
			mode = 'report';
			toast.error(restoreError);
		} finally {
			running = false;
		}
	};

	const startRestore = () => runRestore(null);
	const retryRestore = () => {
		if (report?.resume) runRestore(report.resume);
	};

	const canResume = (value: PortableRestoreReport | null): boolean =>
		!!value?.resume &&
		(value.failed.length > 0 ||
			value.pending.length > 0 ||
			value.status === 'cancelled' ||
			value.status === 'failed');

	const reportIssueSections = (value: PortableRestoreReport | null) => {
		if (!value) return { blockers: [], warnings: [], missing: [], limited: [], skipped: [] };
		return {
			blockers: issuesAt(value.issues, 'blocker'),
			warnings: issuesAt(value.issues, 'warning'),
			missing: issuesAt(value.issues, 'missing'),
			limited: issuesAt(value.issues, 'limited'),
			skipped: issuesAt(value.issues, 'skipped')
		};
	};
</script>

<button
	type="button"
	class="qy-knowledge-restore flex h-8 shrink-0 items-center gap-1 rounded-lg px-2 text-xs text-base-500 transition hover:bg-base-1000/[0.04] hover:text-base-800 dark:text-base-400 dark:hover:bg-base-0/[0.06] dark:hover:text-base-100"
	title={copy('从整库导出的 ZIP 还原知识库', 'Restore a library from an exported ZIP')}
	data-testid="knowledge-restore-open"
	on:click={open}
>
	{copy('还原 ZIP', 'Restore ZIP')}
</button>

<Modal
	size="lg"
	bind:show
	ariaLabel={copy('还原知识库 ZIP', 'Restore knowledge library ZIP')}
	onRequestClose={requestClose}
>
	<div class="flex items-start justify-between px-5 pt-4" data-testid="knowledge-restore-modal">
		<div class="text-sm font-medium text-base-900 dark:text-base-100">
			{copy('还原知识库 ZIP', 'Restore knowledge library ZIP')}
		</div>
		<button
			type="button"
			class="self-center p-1 text-base-500 transition hover:text-base-800 disabled:opacity-40 dark:text-base-400 dark:hover:text-base-100"
			disabled={running}
			aria-label={copy('关闭', 'Close')}
			on:click={requestClose}
		>
			<XMark className="size-3.5" />
		</button>
	</div>

	<div class="max-h-[75vh] overflow-y-auto px-5 pb-5 text-sm">
		<input
			bind:this={fileInput}
			type="file"
			accept=".zip,application/zip"
			class="hidden"
			data-testid="knowledge-restore-file-input"
			on:change={onFilePicked}
		/>

		{#if mode === 'select' || (mode === 'preview' && !inspection && !inspectError)}
			<div class="flex flex-col gap-4 pt-2">
				<p class="text-xs leading-5 text-base-500 dark:text-base-400">
					{copy(
						'选择由本应用“导出 ZIP”生成的整库压缩包。将优先还原到新知识库，保留目录、原件、Markdown 以及包内图片引用；清单和离线阅读器不会被当作正文导入，外链图片也不会自动访问。',
						'Choose a whole-library ZIP created by “Export ZIP”. It restores into a new library by default, keeping folders, originals, Markdown and package images. The manifest, offline reader and external URLs are never imported or fetched.'
					)}
				</p>
				<button
					type="button"
					class="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gray-50 text-xs font-medium text-gray-700 transition hover:bg-gray-100 dark:bg-gray-850 dark:text-gray-200 dark:hover:bg-gray-800"
					data-testid="knowledge-restore-choose"
					on:click={() => fileInput?.click()}
				>
					{copy('选择导出 ZIP', 'Choose exported ZIP')}
				</button>
				{#if inspecting}
					<div class="flex items-center justify-center gap-2 py-4 text-xs text-base-500">
						<Spinner className="size-4" />
						{copy('正在检查压缩包…', 'Inspecting archive…')}
					</div>
				{/if}
				{#if inspectError}
					<div
						class="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-300"
					>
						{inspectError}
					</div>
				{/if}
			</div>
		{:else if mode === 'preview' && inspection}
			<div class="flex flex-col gap-3 pt-2">
				<div
					class="flex flex-wrap items-center justify-between gap-2 text-xs text-base-500 dark:text-base-400"
				>
					<span class="min-w-0 truncate" title={sourceFileName}>{sourceFileName}</span>
					<button
						type="button"
						class="rounded-lg px-2 py-1 text-xs underline-offset-2 transition hover:underline"
						data-testid="knowledge-restore-rechoose"
						on:click={() => {
							selection++;
							inspection = null;
							inspectError = '';
							inspecting = false;
							mode = 'select';
							fileInput?.click();
						}}
					>
						{copy('重新选择', 'Choose another')}
					</button>
				</div>

				{#if inspection.sourceKnowledgeName}
					<div class="text-xs text-base-600 dark:text-base-300">
						{copy('来源知识库', 'Source library')}: {inspection.sourceKnowledgeName}
					</div>
				{/if}

				<div class="grid grid-cols-2 gap-2 text-xs md:grid-cols-4">
					<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
						<div class="text-gray-500">{copy('文档', 'Documents')}</div>
						<div class="mt-0.5 font-medium">{inspection.summary.documents}</div>
					</div>
					<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
						<div class="text-gray-500">{copy('图片', 'Images')}</div>
						<div class="mt-0.5 font-medium">{inspection.summary.images}</div>
					</div>
					<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
						<div class="text-gray-500">{copy('其他文件', 'Other files')}</div>
						<div class="mt-0.5 font-medium">{inspection.summary.otherFiles}</div>
					</div>
					<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
						<div class="text-gray-500">{copy('目录', 'Directories')}</div>
						<div class="mt-0.5 font-medium">{inspection.directories.length}</div>
					</div>
					<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
						<div class="text-gray-500">{copy('已跳过元数据', 'Skipped metadata')}</div>
						<div class="mt-0.5 font-medium">
							{inspection.issues.filter(
								(issue) =>
									issue.code === 'manifest_metadata_skipped' ||
									issue.code === 'offline_reader_skipped'
							).length}
						</div>
					</div>
					<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
						<div class="text-gray-500">{copy('缺失', 'Missing')}</div>
						<div class="mt-0.5 font-medium">{inspection.summary.missing}</div>
					</div>
					<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
						<div class="text-gray-500">{copy('受限项', 'Limited')}</div>
						<div class="mt-0.5 font-medium">{inspection.summary.limited}</div>
					</div>
					<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
						<div class="text-gray-500">{copy('阻止项', 'Blockers')}</div>
						<div
							class="mt-0.5 font-medium {blockers.length > 0
								? 'text-red-600 dark:text-red-400'
								: 'text-base-800 dark:text-base-100'}"
						>
							{blockers.length}
						</div>
					</div>
				</div>

				{#if blockers.length > 0}
					<div
						class="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-300"
						data-testid="knowledge-restore-blockers"
					>
						<div class="font-medium">
							{copy('存在阻止项，无法开始还原：', 'Blockers prevent restoring:')}
						</div>
						{#each blockers as issue}
							<div class="mt-1 break-words [overflow-wrap:anywhere]">
								{issueLabel(issue)}{issueTarget(issue) ? ` — ${issueTarget(issue)}` : ''}
								{#if issue.detail}
									({issue.detail}){/if}
							</div>
						{/each}
					</div>
				{/if}

				<div class="flex flex-col gap-2 rounded-xl border border-base-200 p-3 dark:border-base-700">
					<div class="text-xs font-medium text-base-800 dark:text-base-100">
						{copy('还原位置', 'Restore target')}
					</div>
					<label class="flex cursor-pointer items-start gap-2 text-xs">
						<input
							type="radio"
							name="knowledge-restore-target"
							checked={targetMode === 'new'}
							on:change={() => selectTargetMode('new')}
						/>
						<span class="flex min-w-0 flex-1 flex-col gap-1.5">
							<span class="font-medium">
								{copy(
									'还原到新知识库（推荐，不覆盖现有内容）',
									'Restore into a new library (recommended)'
								)}
							</span>
							<input
								type="text"
								bind:value={newName}
								disabled={targetMode !== 'new'}
								class="w-full rounded-lg border border-base-200 bg-transparent px-2 py-1.5 text-xs disabled:opacity-50 dark:border-base-700"
								placeholder={copy('新知识库名称', 'New library name')}
								aria-label={copy('新知识库名称', 'New library name')}
								data-testid="knowledge-restore-new-name"
							/>
						</span>
					</label>

					<label class="flex cursor-pointer items-start gap-2 text-xs">
						<input
							type="radio"
							name="knowledge-restore-target"
							checked={targetMode === 'existing'}
							disabled={writableTargets.length === 0}
							on:change={() => selectTargetMode('existing')}
						/>
						<span class="flex min-w-0 flex-1 flex-col gap-1.5">
							<span class="font-medium">
								{copy(
									'还原到现有知识库（不静默覆盖）',
									'Restore into an existing library (no silent overwrite)'
								)}
							</span>
							<select
								bind:value={existingId}
								disabled={targetMode !== 'existing' || writableTargets.length === 0}
								on:change={onExistingSelect}
								class="w-full rounded-lg border border-base-200 bg-transparent px-2 py-1.5 text-xs disabled:opacity-50 dark:border-base-700"
								aria-label={copy('选择目标知识库', 'Choose target library')}
								data-testid="knowledge-restore-existing-select"
							>
								{#if writableTargets.length === 0}
									<option value="">{copy('没有可写的知识库', 'No writable library')}</option>
								{/if}
								{#each writableTargets as item}
									<option value={item.id}>{item.name}</option>
								{/each}
							</select>
							{#if targetMode === 'existing' && existingIndexStatus === 'loading'}
								<span class="flex items-center gap-1.5 text-base-500">
									<Spinner className="size-3" />
									{copy('正在读取目标库现有文件…', 'Reading existing files…')}
								</span>
							{/if}
							{#if targetMode === 'existing' && existingIndexError}
								<span class="text-red-600 dark:text-red-400">{existingIndexError}</span>
							{/if}
							{#if targetMode === 'existing' && existingIndexStatus === 'ready'}
								<span class="flex flex-col gap-1 pt-1">
									<span class="text-base-500">{copy('同名路径处理', 'Existing path handling')}</span
									>
									<label class="flex cursor-pointer items-center gap-2">
										<input type="radio" bind:group={strategy} value="skip" />
										<span>
											{copy('跳过已有文件，保留原文件（默认）', 'Skip existing files (default)')}
										</span>
									</label>
									<label class="flex cursor-pointer items-center gap-2">
										<input type="radio" bind:group={strategy} value="copy" />
										<span>
											{copy(
												'保留原文件，为新文件加 (copy) 后缀',
												'Keep both and rename new files with (copy)'
											)}
										</span>
									</label>
								</span>
							{/if}
						</span>
					</label>
				</div>

				{#if inspection.directories.length > 0}
					<details class="rounded-xl border border-base-200 px-3 py-2 text-xs dark:border-base-700">
						<summary class="cursor-pointer font-medium">
							{copy('目录结构', 'Folders')} ({inspection.directories.length})
						</summary>
						<div
							class="mt-1 max-h-28 overflow-y-auto font-mono text-[0.6875rem] leading-5 text-base-500 dark:text-base-400"
						>
							{#each inspection.directories as directory}
								<div class="truncate">{directory}/</div>
							{/each}
						</div>
					</details>
				{/if}

				<div class="flex flex-col gap-1">
					<div class="text-xs font-medium text-base-800 dark:text-base-100">
						{copy('还原预览', 'Restore preview')}
					</div>
					{#if !plan && targetMode === 'existing' && existingIndexStatus !== 'ready'}
						<div
							class="rounded-xl border border-base-200 px-3 py-3 text-xs text-base-500 dark:border-base-700 dark:text-base-400"
						>
							{copy(
								'选择目标知识库并读取现有文件后显示冲突预览。',
								'Choose a target library to load conflicts.'
							)}
						</div>
					{:else}
						<div
							class="max-h-48 overflow-y-auto rounded-xl border border-base-200 text-xs dark:border-base-700"
							data-testid="knowledge-restore-preview"
						>
							{#each previewRows as row (row.key)}
								<div
									class="flex items-start gap-2 border-b border-base-100 px-3 py-1.5 last:border-b-0 dark:border-base-800"
								>
									<span
										class="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[0.625rem] text-gray-600 dark:bg-gray-800 dark:text-gray-300"
									>
										{kindLabel(row.kind)}
									</span>
									<span class="min-w-0 flex-1 break-all select-text">
										{row.path}
										{#if row.path !== row.archivePath}
											<span class="block text-[0.625rem] text-base-400">{row.archivePath}</span>
										{/if}
									</span>
									<span
										class="shrink-0 rounded px-1.5 py-0.5 text-[0.625rem] {row.status === 'missing'
											? 'bg-yellow-50 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300'
											: row.status === 'skipped'
												? 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300'
												: row.status === 'renamed'
													? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
													: 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300'}"
									>
										{row.status === 'missing'
											? copy('缺失', 'Missing')
											: row.status === 'skipped'
												? copy('已跳过', 'Skipped')
												: row.status === 'renamed'
													? copy('复制重命名', 'Renamed copy')
													: copy('将还原', 'Will restore')}
									</span>
								</div>
							{/each}
							{#if previewRows.length === 0}
								<div class="px-3 py-3 text-base-500 dark:text-base-400">
									{copy('压缩包内没有可还原的正文文件。', 'No restorable content in this archive.')}
								</div>
							{/if}
						</div>
					{/if}
				</div>

				{#if plan}
					{#if issuesAt(plan.issues, 'missing').length > 0}
						<details
							open
							class="rounded-xl bg-yellow-50 px-3 py-2 text-xs text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200"
							data-testid="knowledge-restore-missing"
						>
							<summary class="cursor-pointer font-medium">
								{copy('缺失项', 'Missing')} ({issuesAt(plan.issues, 'missing').length})
							</summary>
							<div class="mt-1 max-h-32 overflow-y-auto break-words [overflow-wrap:anywhere]">
								{#each issuesAt(plan.issues, 'missing') as issue}
									<div>
										{issueLabel(issue)}{issueTarget(issue) ? ` — ${issueTarget(issue)}` : ''}
									</div>
								{/each}
							</div>
						</details>
					{/if}
					{#if issuesAt(plan.issues, 'limited').length > 0}
						<details
							class="rounded-xl bg-yellow-50 px-3 py-2 text-xs text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200"
							data-testid="knowledge-restore-limited"
						>
							<summary class="cursor-pointer font-medium">
								{copy('受限 / 外链项', 'Limited / external')} ({issuesAt(plan.issues, 'limited')
									.length})
							</summary>
							<div class="mt-1 max-h-32 overflow-y-auto break-words [overflow-wrap:anywhere]">
								{#each issuesAt(plan.issues, 'limited') as issue}
									<div>
										{issueLabel(issue)}{issueTarget(issue) ? ` — ${issueTarget(issue)}` : ''}
									</div>
								{/each}
							</div>
						</details>
					{/if}
					{#if issuesAt(plan.issues, 'skipped').length > 0 || issuesAt(plan.issues, 'warning').length > 0}
						<details
							class="rounded-xl bg-gray-50 px-3 py-2 text-xs dark:bg-gray-850"
							data-testid="knowledge-restore-skipped"
						>
							<summary class="cursor-pointer font-medium">
								{copy('跳过与提示', 'Skipped and notices')}
								({issuesAt(plan.issues, 'skipped').length +
									issuesAt(plan.issues, 'warning').length})
							</summary>
							<div class="mt-1 max-h-36 overflow-y-auto break-words [overflow-wrap:anywhere]">
								{#each [...issuesAt(plan.issues, 'skipped'), ...issuesAt(plan.issues, 'warning')] as issue}
									<div>
										{issueLabel(issue)}{issueTarget(issue) ? ` — ${issueTarget(issue)}` : ''}
									</div>
								{/each}
							</div>
						</details>
					{/if}
				{/if}

				<div class="flex items-center justify-between gap-2 pt-1">
					<button
						type="button"
						class="rounded-lg px-3 py-1.5 text-xs text-base-500 transition hover:text-base-800 dark:text-base-400 dark:hover:text-base-100"
						data-testid="knowledge-restore-back"
						on:click={() => {
							selection++;
							inspection = null;
							inspectError = '';
							inspecting = false;
							mode = 'select';
							fileInput?.click();
						}}
					>
						{copy('重新选择', 'Choose another')}
					</button>
					<button
						type="button"
						class="flex h-8 items-center justify-center rounded-lg bg-gray-900 px-3 text-xs font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:opacity-40 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
						disabled={!canStart}
						data-testid="knowledge-restore-start"
						on:click={startRestore}
					>
						{copy('开始还原', 'Start restore')}
					</button>
				</div>
				{#if blockers.length > 0}
					<div class="text-[0.6875rem] text-red-600 dark:text-red-400">
						{copy('请先处理阻止项后再还原。', 'Resolve blockers before restoring.')}
					</div>
				{/if}
			</div>
		{:else if mode === 'running'}
			<div class="flex flex-col gap-3 pt-2" data-testid="knowledge-restore-running">
				<div class="text-xs text-base-700 dark:text-base-200">
					{phaseLabel(progress.phase)} · {progress.processed}/{progress.total}
				</div>
				<div class="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
					<div
						class="h-full rounded-full bg-gray-900 transition-all dark:bg-gray-100"
						style="width: {progress.total > 0
							? Math.round((progress.processed / progress.total) * 100)
							: 0}%"
					></div>
				</div>
				{#if progress.current}
					<div class="truncate text-xs text-base-500 dark:text-base-400">{progress.current}</div>
				{/if}
				<button
					type="button"
					class="self-start rounded-lg px-3 py-1.5 text-xs text-red-500 transition hover:bg-red-50 hover:text-red-600 disabled:opacity-40 dark:hover:bg-red-900/30"
					disabled={cancelRequested}
					data-testid="knowledge-restore-cancel"
					on:click={() => (cancelRequested = true)}
				>
					{cancelRequested
						? copy('将在当前文件完成后停止…', 'Stopping after the current file…')
						: copy('取消还原', 'Cancel restore')}
				</button>
			</div>
		{:else if mode === 'report'}
			{@const sections = reportIssueSections(report)}
			<div class="flex flex-col gap-3 pt-2" data-testid="knowledge-restore-report">
				{#if restoreError}
					<div
						class="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-300"
					>
						{restoreError}
					</div>
				{/if}
				{#if report}
					<div class="flex flex-wrap items-center gap-2 text-xs">
						<span
							class="rounded-lg px-2 py-1 {report.status === 'completed'
								? 'bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300'
								: report.status === 'completed_with_errors' || report.status === 'cancelled'
									? 'bg-yellow-50 text-yellow-700 dark:bg-yellow-900/30 dark:text-yellow-300'
									: 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300'}"
						>
							{statusLabel(report.status)}
						</span>
						{#if report.knowledgeName}
							<span class="text-base-600 dark:text-base-300">{report.knowledgeName}</span>
						{/if}
						{#if report.knowledgeId}
							<a
								href="/workspace/knowledge/{report.knowledgeId}"
								class="rounded-lg px-2 py-1 text-xs text-blue-600 underline-offset-2 hover:underline dark:text-blue-400"
								data-testid="knowledge-restore-open-library"
							>
								{copy('打开还原后的知识库', 'Open restored library')}
							</a>
						{/if}
					</div>

					{#if report.fatalError}
						<div
							class="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-300"
						>
							{report.fatalError}{report.fatalStage ? ` (${report.fatalStage})` : ''}
						</div>
					{/if}

					<div class="grid grid-cols-2 gap-2 text-xs md:grid-cols-4">
						<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
							<div class="text-gray-500">{copy('已还原', 'Restored')}</div>
							<div class="mt-0.5 font-medium">{report.succeeded.length}</div>
						</div>
						<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
							<div class="text-gray-500">{copy('已跳过', 'Skipped')}</div>
							<div class="mt-0.5 font-medium">{report.skipped.length}</div>
						</div>
						<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
							<div class="text-gray-500">{copy('失败', 'Failed')}</div>
							<div class="mt-0.5 font-medium">{report.failed.length}</div>
						</div>
						<div class="rounded-xl bg-gray-50 px-3 py-2 dark:bg-gray-850">
							<div class="text-gray-500">{copy('待继续', 'Pending')}</div>
							<div class="mt-0.5 font-medium">{report.pending.length}</div>
						</div>
					</div>

					{#if report.failed.length > 0}
						<details
							open
							class="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-300"
							data-testid="knowledge-restore-failed"
						>
							<summary class="cursor-pointer font-medium">
								{copy('失败项', 'Failed')} ({report.failed.length})
							</summary>
							<div
								class="mt-1 max-h-40 overflow-y-auto break-words [overflow-wrap:anywhere] select-text"
							>
								{#each report.failed as item}
									<div class="my-1">
										{item.targetPath} — {item.stage}: {item.reason}
										{#if item.pendingOperationId}
											<span class="opacity-75"> · {item.pendingOperationId}</span>
										{/if}
									</div>
								{/each}
							</div>
						</details>
					{/if}

					{#if report.pending.length > 0}
						<details
							open
							class="rounded-xl bg-yellow-50 px-3 py-2 text-xs text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200"
						>
							<summary class="cursor-pointer font-medium">
								{copy('尚未处理', 'Not yet processed')} ({report.pending.length})
							</summary>
							<div class="mt-1 max-h-32 overflow-y-auto break-all">
								{#each report.pending as path}
									<div>{path}</div>
								{/each}
							</div>
						</details>
					{/if}

					{#if report.skipped.length > 0}
						<details class="rounded-xl bg-gray-50 px-3 py-2 text-xs dark:bg-gray-850">
							<summary class="cursor-pointer font-medium">
								{copy('因重名跳过', 'Skipped existing')} ({report.skipped.length})
							</summary>
							<div class="mt-1 max-h-32 overflow-y-auto break-all">
								{#each report.skipped as item}
									<div>{item.targetPath} — {item.archivePath}</div>
								{/each}
							</div>
						</details>
					{/if}

					{#if sections.missing.length > 0 || sections.limited.length > 0}
						<details
							open
							class="rounded-xl bg-yellow-50 px-3 py-2 text-xs text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-200"
							data-testid="knowledge-restore-report-issues"
						>
							<summary class="cursor-pointer font-medium">
								{copy('缺失与外链/受限项', 'Missing, external and limited')}
								({sections.missing.length + sections.limited.length})
							</summary>
							<div class="mt-1 max-h-40 overflow-y-auto break-words [overflow-wrap:anywhere]">
								{#each [...sections.missing, ...sections.limited] as issue}
									<div>
										{issueLabel(issue)}{issueTarget(issue) ? ` — ${issueTarget(issue)}` : ''}
									</div>
								{/each}
							</div>
						</details>
					{/if}

					{#if sections.skipped.length > 0 || sections.warnings.length > 0}
						<details class="rounded-xl bg-gray-50 px-3 py-2 text-xs dark:bg-gray-850">
							<summary class="cursor-pointer font-medium">
								{copy('跳过与提示', 'Skipped and notices')}
								({sections.skipped.length + sections.warnings.length})
							</summary>
							<div class="mt-1 max-h-40 overflow-y-auto break-words [overflow-wrap:anywhere]">
								{#each [...sections.skipped, ...sections.warnings] as issue}
									<div>
										{issueLabel(issue)}{issueTarget(issue) ? ` — ${issueTarget(issue)}` : ''}
									</div>
								{/each}
							</div>
						</details>
					{/if}

					<div class="flex flex-wrap items-center justify-end gap-2 pt-1">
						<button
							type="button"
							class="rounded-lg px-3 py-1.5 text-xs text-base-500 transition hover:text-base-800 dark:text-base-400 dark:hover:text-base-100"
							on:click={() => {
								resetAll();
								show = true;
							}}
						>
							{copy('还原其他压缩包', 'Restore another archive')}
						</button>
						{#if canResume(report)}
							<button
								type="button"
								class="flex h-8 items-center justify-center rounded-lg bg-gray-900 px-3 text-xs font-medium text-white transition hover:bg-black dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
								data-testid="knowledge-restore-retry"
								on:click={retryRestore}
							>
								{copy('重试未完成项', 'Retry unfinished items')}
							</button>
						{/if}
					</div>
				{/if}
			</div>
		{/if}
	</div>
</Modal>
