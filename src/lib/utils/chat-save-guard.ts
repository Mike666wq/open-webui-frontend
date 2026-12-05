/**
 * Keeps a late save response from repainting a chat the user has moved on from.
 *
 * Upstream 0.13.5 saves the whole history and lets the server diff it, so there
 * is no client baseline to desync. The remaining race is in the UI: a POST sent
 * before navigating away (or before a refresh) can arrive afterwards and assign
 * its stale `history` back over the fresh copy. Two saves for the same chat can
 * also return out of order.
 *
 * A ticket is taken when the request starts. It can be applied only when the
 * chat is still the displayed one, its epoch has not moved (loadChat applied new
 * server data), and no newer save for that chat has started.
 */
export type SaveTicket = {
	chatId: string;
	epoch: number;
	seq: number;
};

export class ChatSaveGuard {
	private epochs = new Map<string, number>();
	private sequences = new Map<string, number>();

	/** Called when fresh server data is applied to a chat. */
	bumpEpoch(chatId: string): void {
		this.epochs.set(chatId, (this.epochs.get(chatId) ?? 0) + 1);
	}

	begin(chatId: string): SaveTicket {
		const seq = (this.sequences.get(chatId) ?? 0) + 1;
		this.sequences.set(chatId, seq);
		return { chatId, epoch: this.epochs.get(chatId) ?? 0, seq };
	}

	canApply(ticket: SaveTicket, currentChatId: string | null | undefined): boolean {
		return (
			currentChatId === ticket.chatId &&
			(this.epochs.get(ticket.chatId) ?? 0) === ticket.epoch &&
			(this.sequences.get(ticket.chatId) ?? 0) === ticket.seq
		);
	}
}

/** One instance per page load: Chat and Messages must share epoch/seq. */
export const chatSaveGuard = new ChatSaveGuard();
