/**
 * Apply a `message_delta` response to the local view and the persisted
 * baseline — but only to the things the request actually wrote, and only if
 * the chat and baseline it was sent against are still the current ones.
 *
 * Two failure modes this exists to prevent:
 * - a response for chat A arriving after the user switched to chat B (or left
 *   and came back) rewriting the shared baseline of the *current* chat;
 * - copying the whole server history back over local messages, erasing an
 *   unrelated edit the user made while the request was in flight.
 */
import equal from 'fast-deep-equal';

import { resolvePointer } from './save-scope';

export type PersistedBaseline = {
	messages: Record<string, any> | null;
	currentId: string | null;
	epoch: number;
};

export type DeltaBody = {
	messages: Record<string, any>;
	currentId?: string | null;
};

export type DeltaApplyInput = {
	baseline: PersistedBaseline;
	localMessages: Record<string, any>;
	delta: DeltaBody;
	serverMessages: Record<string, any> | null | undefined;
	serverCurrentId?: string | null;
	/** Baseline generation captured before the request was sent. */
	epochAtSend: number;
	chatIdAtSend: string;
	currentChatId: string;
};

/**
 * The rows endpoint omits `parentId` for a root message and may omit
 * `childrenIds`. The local model uses `null` / `[]`, so a raw copy would make
 * the next diff report a phantom `parentId: null` change on every save.
 */
export const normalizeServerMessage = (message: Record<string, any>): Record<string, any> => ({
	...message,
	parentId: message?.parentId ?? null,
	childrenIds: message?.childrenIds ?? []
});

export const normalizeServerMessages = (
	messages: Record<string, any> | null | undefined
): Record<string, any> =>
	Object.fromEntries(
		Object.entries(messages ?? {}).map(([id, message]) => [id, normalizeServerMessage(message)])
	);

/** Server-owned keys a delta never sends and a response cannot usefully echo. */
const NOT_ECHOED = new Set(['id', 'childrenIds', 'user_id', 'chat_id']);

/**
 * Returns true when the response was applied. A stale response is ignored
 * entirely: it must not refresh the baseline, move the pointer or touch local
 * text, because none of it describes the chat now on screen.
 */
export const applyDeltaResponse = (input: DeltaApplyInput): boolean => {
	const { baseline, localMessages, delta, serverMessages } = input;

	if (!serverMessages) return false;
	if (baseline.messages === null) return false;
	if (baseline.epoch !== input.epochAtSend) return false;
	if (input.currentChatId !== input.chatIdAtSend) return false;

	for (const [messageId, patch] of Object.entries(delta.messages ?? {})) {
		const serverMessage = serverMessages[messageId];

		if (!serverMessage) {
			// The server did not keep this message (e.g. an insert it rejected).
			delete baseline.messages[messageId];
			continue;
		}

		baseline.messages[messageId] = structuredClone(normalizeServerMessage(serverMessage));

		const local = localMessages?.[messageId];
		if (!local || !patch) continue;

		for (const [key, sentValue] of Object.entries(patch)) {
			if (NOT_ECHOED.has(key)) continue;
			// Empty string / null are legitimate values, so test presence, not truth.
			if (!(key in serverMessage)) continue;
			// Only adopt the server value if the user has not changed it since:
			// otherwise this response would undo a newer local edit.
			if (!equal(local[key], sentValue)) continue;
			local[key] = serverMessage[key];
		}
	}

	if (delta.currentId !== undefined) {
		// undefined on the server means "not reported"; null means cleared.
		baseline.currentId = resolvePointer(input.serverCurrentId, delta.currentId) ?? null;
	}

	return true;
};
