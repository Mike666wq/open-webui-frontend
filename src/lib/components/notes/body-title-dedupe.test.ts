import { describe, expect, it } from 'vitest';
import {
	findDuplicateTitleHeading,
	findFirstContentBlockHeading,
	titleMatchesBodyHeading
} from './body-title-dedupe';

type FakeNode = {
	type: { name: string };
	attrs?: Record<string, unknown>;
	text?: string;
	isText?: boolean;
	isLeaf?: boolean;
	nodeSize?: number;
	children?: FakeNode[];
	textContent?: string;
	content?: {
		size: number;
		forEach: (callback: (node: FakeNode) => void) => void;
	};
	descendants?: (callback: (node: FakeNode) => void) => void;
};

const text = (value: string): FakeNode => ({
	type: { name: 'text' },
	isText: true,
	isLeaf: true,
	text: value,
	textContent: value,
	nodeSize: value.length
});

const image = (): FakeNode => ({
	type: { name: 'image' },
	isLeaf: true,
	textContent: '',
	nodeSize: 1
});

const block = (name: string, children: FakeNode[] = [], attrs = {}): FakeNode => {
	const node: FakeNode = {
		type: { name },
		attrs,
		children
	};
	const ownText = (child: FakeNode): string =>
		child.textContent ??
		(child.isText ? (child.text ?? '') : '') +
			(child.children ?? []).map((nested) => nested.textContent ?? '').join('');
	node.textContent = children.map(ownText).join('');
	node.nodeSize =
		name === 'doc'
			? children.reduce((sum, child) => sum + (child.nodeSize ?? 1), 0)
			: 2 + children.reduce((sum, child) => sum + (child.nodeSize ?? 1), 0);
	const descendants: FakeNode[] = [];
	const walk = (entry: FakeNode) => {
		descendants.push(entry);
		for (const child of entry.children ?? []) walk(child);
	};
	for (const child of children) walk(child);
	node.content = {
		size: children.length,
		forEach: (callback) => children.forEach(callback)
	};
	node.descendants = (callback) => descendants.forEach(callback);
	(
		node as FakeNode & {
			forEach: (callback: (node: FakeNode, offset: number) => void) => void;
		}
	).forEach = (callback) => {
		let offset = 0;
		for (const child of children) {
			callback(child, offset);
			offset += child.nodeSize ?? 1;
		}
	};
	return node;
};

const doc = (...blocks: FakeNode[]) => {
	const node = block('doc', blocks);
	return node;
};

describe('note body title de-duplication', () => {
	it('matches a leading plain-text H1 that equals the outer title', () => {
		const document = doc(
			block('heading', [text('课程标题')], { level: 1 }),
			block('paragraph', [text('正文第一段。')])
		);
		expect(findFirstContentBlockHeading(document)).toEqual({ pos: 0, text: '课程标题' });
		expect(findDuplicateTitleHeading(document, '课程标题')).toEqual({
			pos: 0,
			text: '课程标题'
		});
		expect(findDuplicateTitleHeading(document, '  课程标题  ')).not.toBeNull();
	});

	it('skips empty paragraphs before the leading H1 and keeps the heading position', () => {
		const document = doc(
			block('paragraph', []),
			block('paragraph', [text('   ')]),
			block('heading', [text('同名标题')], { level: 1 }),
			block('paragraph', [text('正文。')])
		);
		expect(findFirstContentBlockHeading(document)).toEqual({ pos: 7, text: '同名标题' });
	});

	it('allows inline text marks inside an otherwise plain-text H1', () => {
		const bold = { ...text('同名'), marks: [{ type: { name: 'bold' } }] };
		const document = doc(block('heading', [bold, text('标题')], { level: 1 }));
		expect(findDuplicateTitleHeading(document, '同名标题')).not.toBeNull();
	});

	it('does not dedupe when the titles differ or the title/heading is empty', () => {
		const document = doc(block('heading', [text('正文标题')], { level: 1 }));
		expect(findDuplicateTitleHeading(document, '另一个标题')).toBeNull();
		expect(findDuplicateTitleHeading(document, '')).toBeNull();
		expect(findDuplicateTitleHeading(document, '   ')).toBeNull();
		expect(titleMatchesBodyHeading(null, '正文标题')).toBe(false);
	});

	it('does not dedupe when content precedes the H1 or the first block is not an H1', () => {
		expect(
			findDuplicateTitleHeading(
				doc(
					block('paragraph', [text('引言段落')]),
					block('heading', [text('同名标题')], { level: 1 })
				),
				'同名标题'
			)
		).toBeNull();
		expect(
			findDuplicateTitleHeading(doc(block('heading', [text('同名标题')], { level: 2 })), '同名标题')
		).toBeNull();
		expect(findDuplicateTitleHeading(doc(block('horizontalRule')), '同名标题')).toBeNull();
	});

	it('does not dedupe when the first block contains an image or the H1 contains an image', () => {
		expect(
			findDuplicateTitleHeading(
				doc(block('paragraph', [image()]), block('heading', [text('同名标题')], { level: 1 })),
				'同名标题'
			)
		).toBeNull();
		expect(
			findDuplicateTitleHeading(
				doc(image(), block('heading', [text('同名标题')], { level: 1 })),
				'同名标题'
			)
		).toBeNull();
		expect(
			findDuplicateTitleHeading(
				doc(block('heading', [text('同名标题'), image()], { level: 1 })),
				'同名标题'
			)
		).toBeNull();
		expect(
			findDuplicateTitleHeading(doc(block('paragraph', [text('   '), image()])), '同名标题')
		).toBeNull();
	});
});
