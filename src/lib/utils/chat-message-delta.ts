/**
 * Explicit per-message write plans for `POST /api/v1/chats/{id}`.
 *
 * A chat whose messages are row-authoritative (marked `messages_normalized_at`
 * by the backfill) ignores a whole `history` snapshot: only `message_delta` is
 * applied. These helpers turn a local change into that delta — the changed
 * fields of the named messages, the messages that are genuinely new, and the
 * active pointer — and classify a whole-history save so a caller can skip it,
 * send it as a delta, or fall back to the legacy write on purpose.
 *
 * Keep this module pure: the components own the network calls.
 */
import equal from 'fast-deep-equal';

/** Server-owned per message; a delta never sends them for an existing row. */
export const DELTA_PROTECTED_KEYS = ['id', 'childrenIds', 'user_id', 'role', 'timestamp'];

/**
 * Insert-only: the server owns the id, the owner and the child list (it derives
 * `childrenIds` from `parentId`), so those are never sent. `parentId` *is*
 * sent — it is the tree edge the new message must be attached to.
 */
export const DELTA_INSERT_PROTECTED_KEYS = ['id', 'childrenIds', 'user_id', 'chat_id'];

export type MessageDeltaBody = {
	messages: Record<string, Record<string, unknown>>;
	currentId?: string | null;
	base_updated_at?: number;
};

type Message = Record<string, any>;

/** Only opt into delta writes when the server explicitly advertises support. */
export const supportsChatMessageDelta = (config: unknown): boolean => {
	const features = (config as { features?: { chat_message_delta?: unknown } } | null)?.features;
	return features?.chat_message_delta === true;
};

/**
 * Fields that differ between the stored copy and the local one, minus the keys
 * the server owns.
 */
export const diffMessageFields = (previous: Message | undefined, next: Message): Message => {
	if (!previous) return insertMessagePayload(next);
	const patch: Message = {};
	const keys = new Set([...Object.keys(previous), ...Object.keys(next)]);
	for (const key of keys) {
		if (DELTA_PROTECTED_KEYS.includes(key)) continue;
		if (!equal(previous[key], next[key])) patch[key] = deltaValue(next[key]);
	}
	return patch;
};

/**
 * `undefined` is how the frontend clears a field (`files`, `originalContent`),
 * but JSON drops an `undefined` value — the key would silently vanish and the
 * server would keep the old value. Send `null`, which the server stores as
 * "no value", so the clear actually reaches the row.
 */
export const deltaValue = (value: unknown): unknown => (value === undefined ? null : value);

/** Payload for a message the server does not have yet (copy, voice insert, new branch). */
export const insertMessagePayload = (message: Message): Message => {
	const payload: Message = {};
	for (const [key, value] of Object.entries(message)) {
		if (DELTA_INSERT_PROTECTED_KEYS.includes(key)) continue;
		payload[key] = value;
	}
	return payload;
};

export const hasFields = (patch: Message | null | undefined): boolean =>
	!!patch && Object.keys(patch).length > 0;

/** A message the server already created and is still filling in. */
export const isGeneratingPlaceholder = (message: Message | undefined): boolean =>
	!!message &&
	message.role === 'assistant' &&
	message.done === false &&
	!message.content &&
	!message.output?.length &&
	!message.files?.length;

export const buildDelta = (
	messages: Record<string, Message>,
	currentId?: string | null
): MessageDeltaBody | null => {
	const present = Object.fromEntries(
		Object.entries(messages).filter(([, patch]) => hasFields(patch))
	);
	if (!Object.keys(present).length && currentId === undefined) return null;
	return currentId === undefined ? { messages: present } : { messages: present, currentId };
};

/**
 * Patch built from the operation, not from a diff: the fields the user just
 * edited are always sent. A diff against a baseline that has not caught up yet
 * would report "no change" and silently drop the second edit (A→B→A).
 */
export const explicitMessagePatch = (
	messageId: string,
	fields: Record<string, unknown>
): MessageDeltaBody => ({
	messages: {
		[messageId]: Object.fromEntries(
			Object.entries(fields).map(([key, value]) => [key, deltaValue(value)])
		)
	}
});

/** Delta for one message whose fields changed locally. */
export const deltaForUpdatedMessage = (
	messageId: string,
	previous: Message | undefined,
	next: Message
): MessageDeltaBody | null => {
	const patch = diffMessageFields(previous, next);
	return hasFields(patch) ? { messages: { [messageId]: patch } } : null;
};

/**
 * Delta for a handful of messages the caller touched directly (a voice reply
 * plus the user message it was inserted before, a freshly created pair).
 * Messages the server already has are diffed; the rest are inserted as-is.
 */
export const deltaForChangedMessages = (
	messages: Record<string, Message>,
	persisted: Record<string, Message> | null | undefined,
	currentId?: string | null
): MessageDeltaBody | null => {
	const patches: Record<string, Message> = {};
	for (const [messageId, message] of Object.entries(messages ?? {})) {
		if (!message) continue;
		const previous = persisted?.[messageId];
		const patch = previous ? diffMessageFields(previous, message) : insertMessagePayload(message);
		if (hasFields(patch)) patches[messageId] = patch;
	}
	return buildDelta(patches, currentId);
};

export type HistoryWritePlan =
	| { mode: 'skip'; reason: string }
	| { mode: 'delta'; delta: MessageDeltaBody; reason: string }
	| { mode: 'legacy'; reason: string; removed: string[] };

/**
 * Decide how to persist a whole-history save.
 *
 * `delta`     every difference is a field edit, a genuine new message or the
 *             pointer — send exactly those, never the snapshot.
 * `skip`      nothing the server does not already own has changed.
 * `legacy`    the snapshot carries something a delta cannot express (a
 *             removal, a message the server is still generating, or no
 *             baseline at all). The caller keeps the old whole-history write;
 *             on a marked chat that write is ignored by the server, which is
 *             the documented gap.
 *
 * `allowInserts: false` restricts the plan to field edits of messages the
 * baseline already has (plus the pointer). Use it where new messages are
 * written by their own explicit delta and a stale baseline must not turn into
 * a re-insertion.
 */
export const planHistoryWrite = (
	persisted: Record<string, Message> | null | undefined,
	history: { messages?: Record<string, Message>; currentId?: string | null } | null | undefined,
	options: {
		baseUpdatedAt?: number;
		persistedCurrentId?: string | null;
		allowInserts?: boolean;
		/**
		 * The removals were already applied server-side by their own request
		 * (``DELETE /chats/{id}/messages/{message_id}``). Drop them from the
		 * baseline instead of falling back to a whole-history write.
		 */
		removalsAppliedExternally?: boolean;
	} = {}
): HistoryWritePlan => {
	const nextMessages = history?.messages ?? {};
	if (!persisted) return { mode: 'legacy', reason: 'no persisted baseline', removed: [] };

	const removed = Object.keys(persisted).filter((messageId) => !nextMessages[messageId]);
	if (removed.length && !options.removalsAppliedExternally) {
		return { mode: 'legacy', reason: 'snapshot removes messages', removed };
	}
	const baseline = removed.length
		? Object.fromEntries(
				Object.entries(persisted).filter(([messageId]) => !removed.includes(messageId))
			)
		: persisted;

	const changed: Record<string, Message> = {};
	for (const [messageId, previous] of Object.entries(baseline)) {
		const next = nextMessages[messageId];
		if (!next) continue;
		if (previous.role === 'assistant' && previous.done === false && next.done === false) {
			// Still generating: the server owns this row until it completes.
			continue;
		}
		const patch = diffMessageFields(previous, next);
		if (hasFields(patch)) changed[messageId] = patch;
	}

	const inserted: Record<string, Message> = {};
	if (options.allowInserts !== false) {
		for (const [messageId, next] of Object.entries(nextMessages)) {
			if (baseline[messageId]) continue;
			// An assistant row the server is still generating is the server's to
			// write: never re-insert it from a snapshot, even once it has text.
			if (next.role === 'assistant' && next.done === false) continue;
			if (isGeneratingPlaceholder(next)) continue;
			inserted[messageId] = insertMessagePayload(next);
		}
	}

	const currentId = history?.currentId ?? null;
	// The pointer is cheap to send and the server ignores an id it does not
	// have, so it only needs to be omitted when the caller sent no history at all.
	const pointerMoved =
		history?.currentId !== undefined && (options.persistedCurrentId ?? null) !== currentId;

	const delta = buildDelta({ ...changed, ...inserted }, pointerMoved ? currentId : undefined);
	if (!delta) return { mode: 'skip', reason: 'nothing changed' };
	if (options.baseUpdatedAt !== undefined) delta.base_updated_at = options.baseUpdatedAt;
	return { mode: 'delta', delta, reason: 'field edits and new messages only' };
};
