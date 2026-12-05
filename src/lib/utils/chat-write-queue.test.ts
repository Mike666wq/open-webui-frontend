import { describe, expect, it } from 'vitest';

import { runChatWrite } from './chat-write-queue';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('runChatWrite', () => {
	it('serialises writes for the same chat', async () => {
		const order: string[] = [];
		await Promise.all([
			runChatWrite('chat-1', async () => {
				order.push('a-start');
				await delay(30);
				order.push('a-end');
			}),
			runChatWrite('chat-1', async () => {
				order.push('b-start');
				await delay(1);
				order.push('b-end');
			})
		]);
		expect(order).toEqual(['a-start', 'a-end', 'b-start', 'b-end']);
	});

	it('keeps different chats independent', async () => {
		const order: string[] = [];
		await Promise.all([
			runChatWrite('chat-1', async () => {
				await delay(40);
				order.push('slow');
			}),
			runChatWrite('chat-2', async () => {
				order.push('fast');
			})
		]);
		expect(order).toEqual(['fast', 'slow']);
	});

	it('does not let a failed write block the next one', async () => {
		const order: string[] = [];
		await expect(
			runChatWrite('chat-1', async () => {
				throw new Error('boom');
			})
		).rejects.toThrow('boom');
		await runChatWrite('chat-1', async () => {
			order.push('after-failure');
		});
		expect(order).toEqual(['after-failure']);
	});
});
