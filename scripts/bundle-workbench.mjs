import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const METADATA_FILE = 'frontend-manifest.json';
export const ARCHIVE_FILE = 'open-webui-frontend.zip';

export const WORKBENCH_PAGE_ROUTES = [
	'^/$',
	'^/admin/?$',
	'^/admin/settings/?$',
	'^/admin/settings/[^/]+/?$',
	'^/admin/users/?$',
	'^/admin/users/[^/]+/?$',
	'^/auth/?$',
	'^/error/?$',
	'^/notes/?$',
	'^/notes/[^/]+/?$',
	'^/notes/new/?$',
	'^/notes/recordings/?$',
	'^/settings/?$',
	'^/settings/[^/]+/?$',
	'^/workspace/?$',
	'^/workspace/knowledge/?$',
	'^/workspace/knowledge/[^/]+/?$',
	'^/workspace/knowledge/create/?$'
];

const PAGE_FORBIDDEN_ROOTS = new Set([
	'api',
	'ws',
	'socket.io',
	'oauth',
	'ollama',
	'openai',
	'cache',
	'static',
	'health',
	'metrics',
	'docs',
	'redoc',
	'download',
	'downloads'
]);

const ASSET_FORBIDDEN_ROOTS = new Set([
	'api',
	'ws',
	'socket.io',
	'oauth',
	'ollama',
	'openai',
	'cache',
	'health',
	'metrics',
	'docs',
	'redoc',
	'download',
	'downloads'
]);

const mimeTypes = {
	'.html': 'text/html',
	'.js': 'text/javascript',
	'.mjs': 'text/javascript',
	'.css': 'text/css',
	'.json': 'application/json',
	'.map': 'application/json',
	'.wasm': 'application/wasm',
	'.svg': 'image/svg+xml',
	'.png': 'image/png',
	'.jpg': 'image/jpeg',
	'.jpeg': 'image/jpeg',
	'.webp': 'image/webp',
	'.gif': 'image/gif',
	'.ico': 'image/x-icon',
	'.avif': 'image/avif',
	'.woff': 'font/woff',
	'.woff2': 'font/woff2',
	'.ttf': 'font/ttf',
	'.otf': 'font/otf',
	'.mp3': 'audio/mpeg',
	'.wav': 'audio/wav',
	'.ogg': 'audio/ogg',
	'.mp4': 'video/mp4',
	'.webm': 'video/webm',
	'.txt': 'text/plain',
	'.xml': 'application/xml',
	'.webmanifest': 'application/manifest+json'
};

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function assertAssetPath(value) {
	if (
		typeof value !== 'string' ||
		!value ||
		/[\\\0\r\n?#%]/.test(value) ||
		value.split('/').some((part) => !part || part === '.' || part === '..')
	) {
		throw new Error(`Unsafe asset path: ${JSON.stringify(value)}`);
	}
	return value;
}

export function mimeType(file) {
	return mimeTypes[path.posix.extname(file).toLowerCase()] ?? 'application/octet-stream';
}

export function validatePageRoutes(routes) {
	if (!Array.isArray(routes) || routes.length === 0) {
		throw new Error('Workbench pageRoutes must be a nonempty array');
	}
	let hasRoot = false;
	for (const route of routes) {
		if (typeof route !== 'string' || !route.startsWith('^') || !route.endsWith('$')) {
			throw new Error(`Route must be anchored: ${String(route)}`);
		}
		const re = new RegExp(route);
		if (re.test('/')) hasRoot = true;
		for (const root of PAGE_FORBIDDEN_ROOTS) {
			if (
				route.startsWith(`^/${root}/`) ||
				route === `^/${root}$` ||
				route === `^/${root}/?$` ||
				re.test(`/${root}`) ||
				re.test(`/${root}/`) ||
				re.test(`/${root}/test`)
			) {
				throw new Error(`Route shadows backend root /${root}: ${route}`);
			}
		}
	}
	if (!hasRoot) throw new Error('Workbench pageRoutes must include root ^/$');
	return [...new Set(routes)].sort();
}

async function walk(directory, prefix = '') {
	const files = [];
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
		assertAssetPath(relative);
		if (entry.isSymbolicLink()) throw new Error(`Symlinks are not packaged: ${relative}`);
		if (entry.isDirectory()) {
			files.push(...(await walk(path.join(directory, entry.name), relative)));
		} else if (entry.isFile()) {
			files.push(relative);
		} else {
			throw new Error(`Unsupported file type: ${relative}`);
		}
	}
	return files.sort();
}

export async function createWorkbenchManifest(buildDirectory, provenance, routes = WORKBENCH_PAGE_ROUTES) {
	if (
		!/^[0-9a-f]{40}$/.test(provenance.sourceCommit) ||
		!/^[0-9a-f]{40}$/.test(provenance.upstreamCommit) ||
		provenance.sourceRepository !== 'Mike666wq/open-webui-frontend' ||
		!/^\d+\.\d+\.\d+$/.test(provenance.upstreamVersion)
	) {
		throw new Error('Invalid or unsupported frontend provenance');
	}
	const pageRoutes = validatePageRoutes(routes);
	const files = [];
	for (const file of await walk(buildDirectory)) {
		if (file === METADATA_FILE) {
			throw new Error('Build directory already contains frontend-manifest.json');
		}
		const top = file.split('/')[0];
		if (ASSET_FORBIDDEN_ROOTS.has(top)) {
			throw new Error(`Asset would shadow backend root /${top}: ${file}`);
		}
		const bytes = await readFile(path.join(buildDirectory, file));
		files.push({
			path: file,
			sha256: sha256(bytes),
			size: bytes.length,
			mime: mimeType(file)
		});
	}
	if (!files.some((f) => f.path === 'index.html' && f.size > 0 && f.mime === 'text/html')) {
		throw new Error('Workbench build has no nonempty index.html entry');
	}
	return {
		schema: 1,
		...provenance,
		entry: 'index.html',
		pageRoutes,
		files
	};
}

const zipScript = `
import hashlib, json, pathlib, sys, zipfile
build, metadata, output = map(pathlib.Path, sys.argv[1:])
manifest_bytes = metadata.read_bytes()
manifest = json.loads(manifest_bytes)
def add(archive, name, data):
    info = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    info.compress_type = zipfile.ZIP_DEFLATED
    info.external_attr = 0o100644 << 16
    archive.writestr(info, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=6)
with zipfile.ZipFile(output, 'w', allowZip64=True) as archive:
    add(archive, 'frontend-manifest.json', manifest_bytes)
    for item in manifest['files']:
        data = (build / item['path']).read_bytes()
        if len(data) != item['size'] or hashlib.sha256(data).hexdigest() != item['sha256']:
            raise RuntimeError('Asset changed while packaging: ' + item['path'])
        add(archive, item['path'], data)
with zipfile.ZipFile(output) as archive:
    if archive.testzip() is not None:
        raise RuntimeError('ZIP integrity verification failed')
`;

export async function bundleWorkbench(rootDirectory) {
	const buildDirectory = path.join(rootDirectory, 'apps/web/dist');
	const outputDirectory = path.join(rootDirectory, 'dist');
	const provenance = JSON.parse(await readFile(path.join(rootDirectory, 'frontend.upstream.json'), 'utf8'));
	const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], {
		cwd: rootDirectory,
		encoding: 'utf8'
	}).trim();
	const manifest = await createWorkbenchManifest(buildDirectory, { ...provenance, sourceCommit });
	await mkdir(outputDirectory, { recursive: true });
	const metadata = path.join(outputDirectory, METADATA_FILE);
	const archive = path.join(outputDirectory, ARCHIVE_FILE);
	await writeFile(metadata, JSON.stringify(manifest, null, 2) + '\n');
	execFileSync('python3', ['-c', zipScript, buildDirectory, metadata, archive], { stdio: 'inherit' });
	const archiveBytes = await readFile(archive);
	const metadataBytes = await readFile(metadata);
	await writeFile(
		path.join(outputDirectory, 'SHA256SUMS'),
		`${sha256(archiveBytes)}  ${ARCHIVE_FILE}\n${sha256(metadataBytes)}  ${METADATA_FILE}\n`
	);
	console.log(
		JSON.stringify({
			archive,
			archiveSha256: sha256(archiveBytes),
			manifestSha256: sha256(metadataBytes),
			bytes: archiveBytes.length,
			sourceCommit,
			pageRoutes: manifest.pageRoutes.length,
			files: manifest.files.length
		})
	);
	return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	await bundleWorkbench(path.resolve(fileURLToPath(new URL('..', import.meta.url))));
}
