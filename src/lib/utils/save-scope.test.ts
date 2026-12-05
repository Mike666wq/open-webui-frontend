import { describe, expect, it } from 'vitest';

import { resolvePointer, sameSaveScope } from './save-scope';

describe('sameSaveScope', () => {
	it('separates chats and baseline generations', () => {
		expect(sameSaveScope({ chatId: 'a', epoch: 1 }, { chatId: 'a', epoch: 1 })).toBe(true);
		expect(sameSaveScope({ chatId: 'a', epoch: 1 }, { chatId: 'b', epoch: 1 })).toBe(false);
		expect(sameSaveScope({ chatId: 'a', epoch: 1 }, { chatId: 'a', epoch: 2 })).toBe(false);
	});

	it('does not revive an older generation after A → B → A', () => {
		const before = { chatId: 'a', epoch: 3 };
		const after = { chatId: 'a', epoch: 5 };
		expect(sameSaveScope(before, after)).toBe(false);
	});
});

describe('resolvePointer', () => {
	it('omitted request sends leave the pointer untouched', () => {
		expect(resolvePointer('server', undefined)).toBeUndefined();
	});

	it('explicit null in the request is a clear', () => {
		expect(resolvePointer(null, null)).toBeNull();
	});

	it('an omitted server value falls back to the sent pointer', () => {
		expect(resolvePointer(undefined, 'm2')).toBe('m2');
		expect(resolvePointer(undefined, null)).toBeNull();
	});

	it('a server value wins when present', () => {
		expect(resolvePointer('srv', 'sent')).toBe('srv');
	});
});
