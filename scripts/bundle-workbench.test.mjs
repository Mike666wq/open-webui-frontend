import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
	WORKBENCH_PAGE_ROUTES,
	createWorkbenchManifest,
	validatePageRoutes
} from './bundle-workbench.mjs';

test('workbench page routes cover MCP deep links and never shadow backend roots', () => {
	const validated = validatePageRoutes(WORKBENCH_PAGE_ROUTES);
	const matches = (url) => validated.some((pattern) => new RegExp(pattern).test(url));
	assert.equal(matches('/'), true);
	assert.equal(matches('/notes/abc-123'), true);
	assert.equal(matches('/notes/recordings'), true);
	assert.equal(matches('/workspace/knowledge/kb-1'), true);
	assert.equal(matches('/settings/models'), true);
	assert.equal(matches('/api/v1/notes'), false);
	assert.equal(matches('/static/logo.png'), false);
	assert.throws(() => validatePageRoutes(['^/$', '^/api/foo$']));
});

test('createWorkbenchManifest emits schema 1 manifest conforming to BundledFrontendPolicy', async () => {
	const dir = await mkdtemp(path.join(tmpdir(), 'wb-bundle-test-'));
	try {
		await mkdir(path.join(dir, 'assets'), { recursive: true });
		await writeFile(path.join(dir, 'index.html'), '<!doctype html><html><body>ok</body></html>');
		await writeFile(path.join(dir, 'assets/app.js'), 'console.log("ok");');
		const manifest = await createWorkbenchManifest(dir, {
			schema: 1,
			sourceRepository: 'Mike666wq/open-webui-frontend',
			sourceCommit: 'a'.repeat(40),
			upstreamVersion: '0.13.5',
			upstreamCommit: 'b'.repeat(40)
		});
		assert.equal(manifest.schema, 1);
		assert.equal(manifest.entry, 'index.html');
		assert.equal(manifest.files.length, 2);
		assert.equal(manifest.files.find((f) => f.path === 'index.html').mime, 'text/html');
		assert.equal(manifest.files.find((f) => f.path === 'assets/app.js').mime, 'text/javascript');
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
