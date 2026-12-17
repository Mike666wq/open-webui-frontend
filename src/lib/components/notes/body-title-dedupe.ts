/**
 * Detect whether a note's first non-empty body block is a plain-text H1.
 *
 * This is used only for visual de-duplication in reading mode. It never edits
 * the ProseMirror document or persisted Markdown.
 */
export type NoteBodyHeadingMatch = {
	pos: number;
	text: string;
};

type ProseMirrorNodeLike = {
	type?: { name?: string };
	attrs?: { level?: number };
	textContent?: string | null;
	content?: {
		size?: number;
		forEach?: (callback: (node: ProseMirrorNodeLike) => void) => void;
	};
	forEach?: (callback: (node: ProseMirrorNodeLike, offset: number) => void) => void;
	descendants?: (callback: (node: ProseMirrorNodeLike) => void) => void;
	isLeaf?: boolean;
	isText?: boolean;
};

const isDiscardedLeafBreak = (node: ProseMirrorNodeLike) =>
	node.isLeaf && node.type?.name === 'hardBreak';

const blockHasVisibleContent = (node: ProseMirrorNodeLike): boolean => {
	if (String(node.textContent ?? '').trim().length > 0) return true;
	if (node.type?.name === 'horizontalRule') return true;
	if (node.isLeaf && !node.isText && !isDiscardedLeafBreak(node)) return true;
	let hasNonTextContent = false;
	node.descendants?.((child) => {
		if (child === node) return;
		if (child.isLeaf && !child.isText && !isDiscardedLeafBreak(child)) {
			hasNonTextContent = true;
		}
	});
	return hasNonTextContent;
};

const isPlainTextH1 = (node: ProseMirrorNodeLike): boolean => {
	if (node.type?.name !== 'heading' || node.attrs?.level !== 1) return false;
	let hasText = false;
	let onlyText = true;
	node.content?.forEach?.((child) => {
		if (child.isText) hasText = true;
		else onlyText = false;
	});
	return hasText && onlyText;
};

/** Return the first body block that actually has content, skipping blank paragraphs. */
export const findFirstContentBlockHeading = (
	doc: ProseMirrorNodeLike | null | undefined
): NoteBodyHeadingMatch | null => {
	if (!doc || typeof doc.forEach !== 'function') return null;
	let resolved = false;
	let match: NoteBodyHeadingMatch | null = null;
	doc.forEach((node, offset) => {
		if (resolved) return;
		if (!blockHasVisibleContent(node)) return;
		resolved = true;
		if (!isPlainTextH1(node)) return;
		const text = String(node.textContent ?? '').trim();
		if (!text) return;
		match = { pos: offset, text };
	});
	return match;
};

/** Visible de-duplication is allowed only when the H1 matches the outer title exactly. */
export const titleMatchesBodyHeading = (
	heading: NoteBodyHeadingMatch | null | undefined,
	title: string | null | undefined
): boolean => {
	const normalizedTitle = String(title ?? '').trim();
	return !!heading && normalizedTitle.length > 0 && heading.text === normalizedTitle;
};

export const findDuplicateTitleHeading = (
	doc: ProseMirrorNodeLike | null | undefined,
	title: string | null | undefined
): NoteBodyHeadingMatch | null => {
	const heading = findFirstContentBlockHeading(doc);
	return titleMatchesBodyHeading(heading, title) ? heading : null;
};
