/**
 * Knowledge file → "ask about this material" handoff.
 *
 * The handoff reuses the existing chat attachment object (`type: 'file'`) and
 * the canonical root chat hash route (`/?chat=1#qy-ask-file=…`). The hash only
 * carries opaque ids, never prompts, filenames, tokens or material content.
 * The attachment object is staged in memory for the current account only and
 * is consumed once; a same-account reader index is used as a reload fallback.
 */

import {
	knowledgeFileHref,
	readReadingFileOwners,
	type HomeStorage
} from '$lib/components/qiyue/homeData';
import { buildChatHomeHref } from '$lib/utils/workspace-home';

export const MATERIAL_ASK_HASH_PREFIX = '#qy-ask-file=';
export const MATERIAL_ASK_STAGE_TTL_MS = 2 * 60 * 1000;
const MAX_ID_LENGTH = 512;
const MAX_HASH_LENGTH = 2048;

export type MaterialAskRef = {
	knowledgeId: string;
	fileId: string;
	fileName?: string;
};

export type MaterialAskAttachment = Record<string, any> & {
	type: 'file';
	id: string;
	name: string;
	status: 'processed';
};

export type MaterialAskStage = {
	ownerUserId: string;
	knowledgeId: string;
	fileId: string;
	fileName: string;
	attachment: MaterialAskAttachment;
	createdAt: number;
};

export type MaterialAskStagedInput = {
	file?: Record<string, any> | null;
	knowledgeId?: unknown;
	userId?: unknown;
	fileName?: unknown;
	now?: number;
};

export type MaterialAskResolveReason =
	| 'applied'
	| 'none'
	| 'malformed'
	| 'expired'
	| 'account-mismatch'
	| 'reference-mismatch'
	| 'permission-denied';

export type MaterialAskResolution = {
	recognized: boolean;
	applied: boolean;
	reason: MaterialAskResolveReason;
	ref: MaterialAskRef | null;
	attachment: MaterialAskAttachment | null;
};

type MaterialAskPermissionInput = {
	visibleControls?: Record<string, boolean> | null;
	user?: {
		role?: string | null;
		id?: string | null;
		permissions?: { chat?: { file_upload?: boolean | null } | null } | null;
	} | null;
};

type MaterialAskResolveInput = {
	hash?: string | null;
	userId?: unknown;
	canAttach?: boolean;
	storage?: HomeStorage | null;
	now?: number;
	ttlMs?: number;
};

let stagedMaterialAsk: MaterialAskStage | null = null;

const cleanId = (value: unknown): string => {
	if (value === null || value === undefined) return '';
	const raw = String(value);
	if (/[\u0000-\u001f\u007f]/.test(raw)) return '';
	const text = raw.trim();
	if (!text || text.length > MAX_ID_LENGTH) return '';
	return text;
};

const materialFileName = (
	file: Record<string, any> | null | undefined,
	override?: unknown
): string => {
	const explicit = typeof override === 'string' ? override.trim() : '';
	if (explicit) return explicit;
	const metaName = typeof file?.meta?.name === 'string' ? file.meta.name.trim() : '';
	if (metaName) return metaName;
	const name = typeof file?.name === 'string' ? file.name.trim() : '';
	if (name) return name;
	const filename = typeof file?.filename === 'string' ? file.filename.trim() : '';
	if (filename) return filename;
	return 'Untitled';
};

export const normalizeMaterialAskRef = (
	ref: { knowledgeId?: unknown; fileId?: unknown } | null | undefined
): MaterialAskRef | null => {
	const knowledgeId = cleanId(ref?.knowledgeId);
	const fileId = cleanId(ref?.fileId);
	if (!knowledgeId || !fileId) return null;
	return { knowledgeId, fileId };
};

/** Reuses the attachment shape created by InputMenu/Knowledge.svelte. */
export const buildMaterialFileAttachment = (
	file: Record<string, any> | null | undefined,
	fileName?: unknown
): MaterialAskAttachment | null => {
	const id = cleanId(file?.id);
	if (!id || !file || typeof file !== 'object') return null;
	const name = materialFileName(file, fileName);
	const base = { ...file };
	return {
		...base,
		type: 'file',
		name,
		id,
		status: 'processed'
	} as MaterialAskAttachment;
};

export const buildMaterialAskHash = (
	ref: { knowledgeId?: unknown; fileId?: unknown } | null | undefined
): string => {
	const normalized = normalizeMaterialAskRef(ref);
	if (!normalized) return '';
	return `${MATERIAL_ASK_HASH_PREFIX}${encodeURIComponent(normalized.knowledgeId)}:${encodeURIComponent(normalized.fileId)}`;
};

/** Canonical main-chat URL carrying only the two encoded ids in the hash. */
export const materialAskHref = (
	ref: { knowledgeId?: unknown; fileId?: unknown } | null | undefined
): string => {
	const hash = buildMaterialAskHash(ref);
	return hash ? buildChatHomeHref('', hash) : '';
};

/** Existing knowledge file deep link, including the reader's `?file=` target. */
export const materialFileHref = (knowledgeId: unknown, fileId: unknown): string => {
	const normalized = normalizeMaterialAskRef({ knowledgeId, fileId });
	return normalized ? knowledgeFileHref(normalized.knowledgeId, normalized.fileId) : '';
};

export const isMaterialAskHash = (hash: unknown): boolean =>
	typeof hash === 'string' && hash.startsWith(MATERIAL_ASK_HASH_PREFIX);

export const parseMaterialAskHash = (hash: unknown): MaterialAskRef | null => {
	if (!isMaterialAskHash(hash)) return null;
	const raw = String(hash).slice(MATERIAL_ASK_HASH_PREFIX.length);
	if (!raw || raw.length > MAX_HASH_LENGTH) return null;
	const separator = raw.indexOf(':');
	if (separator <= 0 || separator !== raw.lastIndexOf(':')) return null;
	const left = raw.slice(0, separator);
	const right = raw.slice(separator + 1);
	if (!left || !right) return null;
	try {
		return normalizeMaterialAskRef({
			knowledgeId: decodeURIComponent(left),
			fileId: decodeURIComponent(right)
		});
	} catch {
		return null;
	}
};

export const canAttachMaterialFile = ({
	visibleControls,
	user
}: MaterialAskPermissionInput): boolean =>
	!!visibleControls?.['chat.attach_knowledge'] &&
	(user?.role === 'admin' || !!user?.permissions?.chat?.file_upload);

export const peekStagedMaterialAsk = (): MaterialAskStage | null => stagedMaterialAsk;

export const clearStagedMaterialAsk = (): void => {
	stagedMaterialAsk = null;
};

export const discardStagedMaterialAskForOtherUser = (userId: unknown): void => {
	const uid = String(userId ?? '').trim();
	if (!stagedMaterialAsk) return;
	if (!uid || stagedMaterialAsk.ownerUserId !== uid) stagedMaterialAsk = null;
};

export const stageMaterialAskRequest = ({
	file,
	knowledgeId,
	userId,
	fileName,
	now = Date.now()
}: MaterialAskStagedInput): { ref: MaterialAskRef; attachment: MaterialAskAttachment } | null => {
	const ownerUserId = String(userId ?? '').trim();
	const ref = normalizeMaterialAskRef({ knowledgeId, fileId: file?.id });
	const attachment = buildMaterialFileAttachment(file, fileName);
	if (!ownerUserId || !ref || !attachment) return null;
	stagedMaterialAsk = {
		ownerUserId,
		knowledgeId: ref.knowledgeId,
		fileId: ref.fileId,
		fileName: attachment.name,
		attachment,
		createdAt: now
	};
	return {
		ref: { ...ref, fileName: attachment.name },
		attachment
	};
};

/**
 * Resolves and consumes a material-ask hash for the current account.
 *
 * With a staged request, the owner, reference ids and TTL must all match.
 * Without one (for example a reload), the existing per-user reader index must
 * locate the same knowledge base for the current account. The pending stage is
 * always consumed by a valid hash so account switches cannot replay it.
 */
export const resolveMaterialAskRequest = (
	input: MaterialAskResolveInput
): MaterialAskResolution => {
	const empty = (
		reason: MaterialAskResolveReason,
		recognized = false,
		ref: MaterialAskRef | null = null
	): MaterialAskResolution => ({ recognized, applied: false, reason, ref, attachment: null });

	const hash = input?.hash;
	if (!isMaterialAskHash(hash)) return empty('none');
	const parsed = parseMaterialAskHash(hash);
	if (!parsed) {
		stagedMaterialAsk = null;
		return empty('malformed', true);
	}

	const stage = stagedMaterialAsk;
	stagedMaterialAsk = null;
	const userId = String(input?.userId ?? '').trim();
	const now = typeof input?.now === 'number' ? input.now : Date.now();
	const ttlMs = typeof input?.ttlMs === 'number' ? input.ttlMs : MATERIAL_ASK_STAGE_TTL_MS;

	if (stage) {
		if (!userId || stage.ownerUserId !== userId) {
			return empty('account-mismatch', true, parsed);
		}
		if (stage.knowledgeId !== parsed.knowledgeId || stage.fileId !== parsed.fileId) {
			return empty('reference-mismatch', true, parsed);
		}
		const elapsed = now - stage.createdAt;
		if (!Number.isFinite(elapsed) || elapsed < -ttlMs || elapsed > ttlMs) {
			return empty('expired', true, parsed);
		}
		if (input?.canAttach !== true) return empty('permission-denied', true, parsed);
		return {
			recognized: true,
			applied: true,
			reason: 'applied',
			ref: {
				knowledgeId: stage.knowledgeId,
				fileId: stage.fileId,
				fileName: stage.fileName
			},
			attachment: stage.attachment
		};
	}

	// Reload fallback: only the current account's own reader index can confirm
	// which knowledge base the file belongs to. No shared/cross-account lookup.
	if (input?.canAttach !== true) return empty('permission-denied', true, parsed);
	const owners = readReadingFileOwners(input?.storage, userId);
	const owner = owners[parsed.fileId];
	if (!owner || String(owner.knowledgeId) !== parsed.knowledgeId) {
		return empty('reference-mismatch', true, parsed);
	}
	const fileName = String(owner.fileName ?? '').trim();
	const attachment = buildMaterialFileAttachment(
		{ id: parsed.fileId, filename: fileName || parsed.fileId, name: fileName || parsed.fileId },
		fileName
	);
	if (!attachment) return empty('malformed', true, parsed);
	return {
		recognized: true,
		applied: true,
		reason: 'applied',
		ref: { knowledgeId: parsed.knowledgeId, fileId: parsed.fileId, fileName: attachment.name },
		attachment
	};
};

export const isMaterialAskFile = (
	file: Record<string, any> | null | undefined,
	ref: { fileId?: unknown } | null | undefined
): boolean => {
	const fileId = cleanId(ref?.fileId);
	if (!file || !fileId || file.type !== 'file') return false;
	return cleanId(file.id) === fileId;
};
