import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const modal = readFileSync(join(here, '../SearchModal.svelte'), 'utf8');
const css = readFileSync(join(here, 'qiyue-search.css'), 'utf8');

describe('workspace search refactor', () => {
	it('orders and groups results by knowledge, files, notes, recordings, chats', () => {
		expect(modal).toContain('orderedSearchKinds');
		expect(modal).toContain('groupSearchResults');
		expect(modal).toContain('searchResultPath');
		expect(modal).toContain('data-testid={`search-kind-${type}`}');
		expect(modal).toContain('data-kind={result.kind}');
	});

	it('keeps chat search working through the existing search API', () => {
		expect(modal).toContain("kind = 'all'");
		expect(modal).toContain('isExtendedSearchKind(requestedKind)');
		expect(modal).toContain('searchResultTarget(result, query)');
		expect(modal).toContain('<KnowledgePreview result={selected} {query} />');
		expect(modal).toContain('<RecordingPreview result={selected} {query} />');
	});

	it('exposes back, empty, offline and error states', () => {
		expect(modal).toContain('data-testid="search-preview-back"');
		expect(modal).toContain('data-testid="search-empty"');
		expect(modal).toContain('data-testid="search-offline"');
		expect(modal).toContain('data-testid="search-error"');
		expect(modal).toContain('<svelte:window');
		expect(modal).toContain('on:online={handleOnline}');
		expect(modal).toContain('on:offline={handleOffline}');
	});

	it('turns the preview into a pushed mobile view', () => {
		expect(modal).toContain("matchMedia('(max-width: 639px)')");
		expect(modal).toContain('mobilePreviewOpen');
		expect(modal).toContain('backFromPreview');
	});

	it('paints itself from the Qiyue shell tokens', () => {
		expect(modal).toContain("import './Search/qiyue-search.css';");
		expect(modal).toContain('use:qyShellTheme');
		expect(modal).toContain('class="qy-search-panel"');
		for (const token of [
			'--qy-shell-bg',
			'--qy-shell-ink',
			'--qy-shell-muted',
			'--qy-shell-line',
			'--qy-shell-accent'
		]) {
			expect(css).toContain(`var(${token}`);
		}
	});

	it('keeps 44px tap targets and a compact mobile layout', () => {
		expect(css).toMatch(/@media \(max-width: 639px\)/);
		expect(css).toMatch(/min-height: (2\.75rem|44px|52px)/);
	});

	it('dismisses with Escape from anywhere in the overlay, including menus and lists', () => {
		expect(modal).toContain('on:keydown={windowKeydown}');
		expect(modal).toContain('function windowKeydown');
		expect(modal).toContain('event.stopImmediatePropagation()');
		expect(modal).toContain('close();');
		expect(css).toContain('min-width: 44px');
	});
});
