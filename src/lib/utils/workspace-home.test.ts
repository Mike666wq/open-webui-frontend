import { describe, expect, it } from 'vitest';
import {
	CHAT_HOME_HREF,
	buildChatHomeHref,
	isChatRootUrl,
	isMainChatUrl,
	isWorkspaceHomeUrl,
	updateTemporaryChatSearch,
	withChatHomeParam
} from './workspace-home';

const url = (href: string) => new URL(href, 'https://example.test');

describe('workspace home routing', () => {
	it('uses / for the default workspace home and ?chat=1 for the chat home', () => {
		expect(isWorkspaceHomeUrl(url('/'))).toBe(true);
		expect(isChatRootUrl(url('/'))).toBe(false);
		expect(isChatRootUrl(url(CHAT_HOME_HREF))).toBe(true);
		expect(isWorkspaceHomeUrl(url(CHAT_HOME_HREF))).toBe(false);
	});

	it.each([
		'/?chat=1',
		'/?model=fixture-model',
		'/?models=a,b',
		'/?q=hello',
		'/?temporary-chat=true',
		'/?youtube=abc123',
		'/?load-url=https%3A%2F%2Fexample.test',
		'/?call=true',
		'/?voice=true',
		'/?web-search=true',
		'/?image-generation=true',
		'/?video-generation=true',
		'/?code-interpreter=true',
		'/?tools=a,b',
		'/?tool-ids=a',
		'/?message=m1',
		'/?chat=1&q=hello'
	])('keeps the root chat route for %s', (href) => {
		expect(isChatRootUrl(url(href))).toBe(true);
		expect(isWorkspaceHomeUrl(url(href))).toBe(false);
	});

	it.each([
		'/?settings=general',
		'/?settings=admin%3Aconnections',
		'/?error=expired',
		'/?sync=true'
	])('keeps non-chat root queries on the workspace home for %s', (href) => {
		expect(isWorkspaceHomeUrl(url(href))).toBe(true);
		expect(isChatRootUrl(url(href))).toBe(false);
	});

	it('does not classify nested routes as root chat or home', () => {
		for (const href of [
			'/c/abc',
			'/notes',
			'/notes/recordings',
			'/workspace/knowledge',
			'/admin'
		]) {
			expect(isChatRootUrl(url(href))).toBe(false);
			expect(isWorkspaceHomeUrl(url(href))).toBe(false);
			expect(isMainChatUrl(url(href))).toBe(false);
		}
	});

	it('recognizes both / and /?chat=1 as the main chat URL', () => {
		expect(isMainChatUrl(url('/'))).toBe(true);
		expect(isMainChatUrl(url('/?chat=1'))).toBe(true);
		expect(isMainChatUrl(url('/?chat=1&model=m'))).toBe(true);
		// Model/query deep links retain their own chat tab behaviour.
		expect(isMainChatUrl(url('/?model=m'))).toBe(false);
		expect(isMainChatUrl(url('/?q=hello'))).toBe(false);
		expect(isMainChatUrl(url('/?settings=general'))).toBe(false);
		expect(isMainChatUrl(url('/workspace/knowledge'))).toBe(false);
	});

	it('builds canonical chat home URLs with chat=1 first', () => {
		expect(withChatHomeParam('')).toBe('?chat=1');
		expect(withChatHomeParam('?temporary-chat=true')).toBe('?chat=1&temporary-chat=true');
		expect(withChatHomeParam('?model=m&chat=0')).toBe('?chat=1&model=m');
		expect(buildChatHomeHref()).toBe('/?chat=1');
		expect(buildChatHomeHref('?temporary-chat=true', '#top')).toBe(
			'/?chat=1&temporary-chat=true#top'
		);
	});

	it('updates temporary chat while preserving chat=1 and other root params', () => {
		expect(updateTemporaryChatSearch('/', '?chat=1', true, false)).toBe(
			'?chat=1&temporary-chat=true'
		);
		expect(updateTemporaryChatSearch('/', '?chat=1&temporary-chat=true', false, false)).toBe(
			'?chat=1'
		);
		expect(updateTemporaryChatSearch('/', '?temporary-chat=true&model=m', true, true)).toBe(
			'?chat=1&model=m'
		);
		expect(updateTemporaryChatSearch('/folders/f1', '?temporary-chat=true', false, false)).toBe('');
		expect(updateTemporaryChatSearch('/folders/f1', '', true, false)).toBe('?temporary-chat=true');
	});
});
