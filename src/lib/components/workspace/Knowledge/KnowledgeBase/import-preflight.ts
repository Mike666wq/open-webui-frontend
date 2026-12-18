import { analyzeMarkdownNote } from '$lib/components/notes/markdown-import';
import type { FolderImportPlan } from './knowledge-import';

export interface ImageCheck {
	file: string;
	missing: string[];
	unsupported: number;
	external: number;
	unreadable: boolean;
}

/** A read-only pass over the selection. Never upload a file or dereference remote URLs. */
export async function inspectImportImages(plan: FolderImportPlan, stale = () => false) {
	const issues: ImageCheck[] = [];
	const paths = [...plan.imagePaths];
	for (const { file, kind, path } of plan.files) {
		if (stale()) return [];
		if (kind !== 'markdown') continue;
		try {
			const analysis = analyzeMarkdownNote(path, await file.text(), paths);
			const missing = Array.from(new Set(analysis.missingRefs.map((item) => item.path)));
			const embedded = analysis.externalRefs.filter((ref) => /^(data|blob):/i.test(ref.dest));
			const unsupported =
				analysis.rejectedRefs.length + analysis.unsupportedRefs.length + embedded.length;
			const external = analysis.externalRefs.length - embedded.length;
			if (missing.length || unsupported || external) {
				issues.push({ file: path, missing, unsupported, external, unreadable: false });
			}
		} catch {
			issues.push({ file: path, missing: [], unsupported: 0, external: 0, unreadable: true });
		}
	}
	return issues;
}
