/**
 * A save operation (refresh → recompute → request → write-back) belongs to one
 * chat and one baseline generation. Anything that lands after either changed
 * describes a conversation that is no longer on screen, so it must be dropped:
 * not applied to the baseline, not copied onto local messages, and not shown as
 * an error for a save the user did not make.
 *
 * `epoch` is monotonic and never reused, so leaving a chat and coming back
 * (A → B → A) produces a different scope even though the chat id matches again.
 */
export type SaveScope = {
	chatId: string;
	epoch: number;
};

export const sameSaveScope = (a: SaveScope, b: SaveScope): boolean =>
	a.chatId === b.chatId && a.epoch === b.epoch;

/**
 * Pointer semantics for a delta:
 * - `undefined` → the request did not touch `currentId`; leave it alone.
 * - `null` → the pointer was explicitly cleared; store `null`.
 * - string → move to that message.
 *
 * A response that omits the pointer must not be read as "clear it", which is
 * why this is not `??`.
 */
export const resolvePointer = <T extends string | null>(
	serverValue: T | undefined,
	sentValue: string | null | undefined
): string | null | undefined => {
	if (sentValue === undefined) return undefined;
	if (serverValue === undefined) return sentValue;
	return serverValue;
};
