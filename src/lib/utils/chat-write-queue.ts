/**
 * One browser, one chat: message writes must reach the server in the order the
 * user made them.
 *
 * Two edits to the same message (A → B → A) are otherwise free to overlap: the
 * second delta could be computed from a baseline that the first write has not
 * updated yet, or an older response could land after a newer local value. The
 * queue serialises every write for a chat id across components, so each write
 * starts only after the previous response has been applied.
 */
const queues = new Map<string, Promise<unknown>>();

export const runChatWrite = <T>(chatId: string, task: () => Promise<T>): Promise<T> => {
	const previous = queues.get(chatId) ?? Promise.resolve();
	// Run regardless of whether the previous write resolved or rejected: one
	// failed save must not block the next one.
	const next = previous.then(task, task);
	queues.set(
		chatId,
		next.then(
			() => undefined,
			() => undefined
		)
	);
	return next;
};
