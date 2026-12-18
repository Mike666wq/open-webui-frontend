export type ImageDestinationForm = 'markdown' | 'html';

export type ImageDestination = {
	start: number;
	end: number;
	rawDest: string;
	form: ImageDestinationForm;
	angle: boolean;
};

export type RewriteResult = {
	content: string;
	rewritten: number;
	skipped: number;
};

export const decodeReference = (raw: string): string => {
	let value = String(raw ?? '').trim();
	if (value.startsWith('<') && value.endsWith('>')) value = value.slice(1, -1).trim();
	// Markdown destinations may escape punctuation with a backslash.
	value = value.replace(/\\([\\()<> ])/g, '$1');
	try {
		value = decodeURIComponent(value);
	} catch {
		/* keep malformed percent-encoding as authored */
	}
	return value.replace(/\\/g, '/');
};

export const normalizeReferenceKey = (raw: string): string => {
	let value = decodeReference(raw);
	value = value.replace(/^\.\//, '');
	return value;
};

export const extractFileIdFromReference = (raw: string): string | null => {
	const rawValue = String(raw ?? '').trim().replace(/^<|>$/g, '');
	const match = rawValue.match(/(?:^|\/)api\/v1\/files\/([^/?#]+)\/(?:content|preview)(?:$|[?#])/) ??
		rawValue.match(/(?:^|\/)files\/([^/?#]+)\/content(?:$|[?#])/);
	if (match) {
		try {
			return decodeURIComponent(match[1]);
		} catch {
			return match[1];
		}
	}
	const decoded = decodeReference(raw);
	const decodedMatch =
		decoded.match(/(?:^|\/)api\/v1\/files\/([^/?#]+)\/(?:content|preview)(?:$|[?#])/) ??
		decoded.match(/(?:^|\/)files\/([^/?#]+)\/content(?:$|[?#])/);
	return decodedMatch ? decodedMatch[1] : null;
};

export const isExternalReference = (raw: string): boolean => {
	const value = String(raw ?? '').trim().replace(/^<|>$/g, '');
	return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value);
};

const isEscaped = (content: string, index: number): boolean => {
	let slashes = 0;
	for (let i = index - 1; i >= 0 && content[i] === '\\'; i--) slashes++;
	return slashes % 2 === 1;
};

const skipInlineCode = (content: string, index: number): number => {
	let run = 0;
	while (content[index + run] === '`') run++;
	const marker = '`'.repeat(run);
	let cursor = index + run;
	while (cursor < content.length) {
		const next = content.indexOf(marker, cursor);
		if (next === -1) return index + run;
		let end = next + run;
		if (content[end] === '`') {
			cursor = end;
			continue;
		}
		const beforeOk = next === index + run || content[next - 1] !== '`';
		if (beforeOk) return end;
		cursor = next + run;
	}
	return index + run;
};

const skipFencedBlock = (content: string, lineStart: number): number | null => {
	let cursor = lineStart;
	let spaces = 0;
	while (cursor < content.length && content[cursor] === ' ' && spaces < 3) {
		cursor++;
		spaces++;
	}
	const char = content[cursor];
	if (char !== '`' && char !== '~') return null;
	let run = 0;
	while (content[cursor + run] === char) run++;
	if (run < 3) return null;
	const rest = content.slice(cursor + run);
	const lineEnd = rest.indexOf('\n');
	const info = (lineEnd === -1 ? rest : rest.slice(0, lineEnd)).trim();
	// Backtick info strings may not contain a backtick (CommonMark).
	if (char === '`' && info.includes('`')) return null;

	let position = lineEnd === -1 ? content.length : cursor + run + lineEnd + 1;
	while (position < content.length) {
		let closing = position;
		let closeSpaces = 0;
		while (content[closing] === ' ' && closeSpaces < 3) {
			closing++;
			closeSpaces++;
		}
		if (content[closing] === char) {
			let closeRun = 0;
			while (content[closing + closeRun] === char) closeRun++;
			if (closeRun >= run) {
				const closeLineEnd = content.indexOf('\n', closing + closeRun);
				const tail = content.slice(closing + closeRun, closeLineEnd === -1 ? content.length : closeLineEnd);
				if (tail.trim() === '') {
					return closeLineEnd === -1 ? content.length : closeLineEnd + 1;
				}
			}
		}
		const nextLine = content.indexOf('\n', position);
		if (nextLine === -1) return content.length;
		position = nextLine + 1;
	}
	return content.length;
};

const findClosingBracket = (content: string, openIndex: number): number => {
	let depth = 0;
	for (let i = openIndex; i < content.length; i++) {
		if (isEscaped(content, i)) continue;
		const ch = content[i];
		if (ch === '[') depth++;
		else if (ch === ']') {
			depth--;
			if (depth === 0) return i;
		}
	}
	return -1;
};

const parseMarkdownImage = (
	content: string,
	start: number
): { destination: ImageDestination; next: number } | null => {
	// start points at '!' of '!['
	if (content[start] !== '!' || content[start + 1] !== '[' || isEscaped(content, start)) return null;
	const altEnd = findClosingBracket(content, start + 1);
	if (altEnd === -1) return null;
	let cursor = altEnd + 1;
	if (content[cursor] !== '(') return null;
	cursor++;
	while (cursor < content.length && (content[cursor] === ' ' || content[cursor] === '\t' || content[cursor] === '\n')) {
		cursor++;
	}
	if (cursor >= content.length) return null;

	let destStart: number;
	let destEnd: number;
	let angle = false;
	if (content[cursor] === '<') {
		angle = true;
		destStart = cursor + 1;
		let end = destStart;
		while (end < content.length && content[end] !== '>') {
			if (content[end] === '\n') return null;
			if (!isEscaped(content, end) && content[end] === '>') break;
			end++;
		}
		if (content[end] !== '>') return null;
		destEnd = end;
		cursor = end + 1;
	} else {
		destStart = cursor;
		let parens = 0;
		while (cursor < content.length) {
			const ch = content[cursor];
			if (isEscaped(content, cursor)) {
				cursor += 2;
				continue;
			}
			if (ch === '(') parens++;
			else if (ch === ')') {
				if (parens === 0) break;
				parens--;
			} else if (/\s/.test(ch) && parens === 0) {
				break;
			}
			cursor++;
		}
		destEnd = cursor;
	}
	if (destEnd <= destStart) return null;

	// Find the closing parenthesis of the image construct (allowing an optional title).
	let close = cursor;
	let quote: string | null = null;
	while (close < content.length) {
		const ch = content[close];
		if (isEscaped(content, close)) {
			close += 2;
			continue;
		}
		if (quote) {
			if (ch === quote) quote = null;
		} else if (ch === '"' || ch === "'") {
			quote = ch;
		} else if (ch === ')') {
			break;
		}
		close++;
	}
	if (content[close] !== ')') return null;

	return {
		destination: {
			start: destStart,
			end: destEnd,
			rawDest: content.slice(destStart, destEnd),
			form: 'markdown',
			angle
		},
		next: close + 1
	};
};

const parseHtmlImage = (
	content: string,
	start: number
): { destination: ImageDestination; next: number } | null => {
	const tag = content.slice(start, start + 5).toLowerCase();
	if (!tag.startsWith('<img') || !/[\s/>]/.test(content[start + 4] ?? '')) return null;
	let cursor = start + 4;
	let end = start + 4;
	while (end < content.length && content[end] !== '>') {
		if (content[end] === '"' || content[end] === "'") {
			const quote = content[end++];
			while (end < content.length && content[end] !== quote) end++;
			if (content[end] !== quote) return null;
		}
		end++;
	}
	if (content[end] !== '>') return null;
	const tagEnd = end;

	while (cursor < tagEnd) {
		while (cursor < tagEnd && /[\s/]/.test(content[cursor])) cursor++;
		const nameStart = cursor;
		while (cursor < tagEnd && /[a-zA-Z0-9_:-]/.test(content[cursor])) cursor++;
		const name = content.slice(nameStart, cursor).toLowerCase();
		while (cursor < tagEnd && /\s/.test(content[cursor])) cursor++;
		if (content[cursor] !== '=') {
			continue;
		}
		cursor++;
		while (cursor < tagEnd && /\s/.test(content[cursor])) cursor++;
		if (content[cursor] === '"' || content[cursor] === "'") {
			const quote = content[cursor++];
			const valueStart = cursor;
			while (cursor < tagEnd && content[cursor] !== quote) cursor++;
			if (content[cursor] !== quote) return null;
			if (name === 'src') {
				return {
					destination: {
						start: valueStart,
						end: cursor,
						rawDest: content.slice(valueStart, cursor),
						form: 'html',
						angle: false
					},
					next: tagEnd + 1
				};
			}
			cursor++;
		} else {
			const valueStart = cursor;
			while (cursor < tagEnd && !/[\s>]/.test(content[cursor])) cursor++;
			if (name === 'src') {
				return {
					destination: {
						start: valueStart,
						end: cursor,
						rawDest: content.slice(valueStart, cursor),
						form: 'html',
						angle: false
					},
					next: tagEnd + 1
				};
			}
		}
	}
	return null;
};

/**
 * Find inline Markdown and HTML image destinations outside code fences, inline
 * code spans, HTML comments and backslash escapes. Reference-style images are
 * intentionally left untouched.
 */
export const scanImageDestinations = (content: string): ImageDestination[] => {
	const destinations: ImageDestination[] = [];
	let i = 0;
	let lineStart = 0;
	while (i < content.length) {
		if (i === lineStart) {
			const fenceEnd = skipFencedBlock(content, i);
			if (fenceEnd !== null) {
				i = fenceEnd;
				lineStart = i;
				continue;
			}
		}
		const ch = content[i];
		if (ch === '\n') {
			lineStart = i + 1;
			i++;
			continue;
		}
		if (ch === '\\') {
			i += 2;
			continue;
		}
		if (ch === '`') {
			i = skipInlineCode(content, i);
			continue;
		}
		if (content.startsWith('<!--', i)) {
			const end = content.indexOf('-->', i + 4);
			i = end === -1 ? content.length : end + 3;
			continue;
		}
		if (ch === '!' && content[i + 1] === '[') {
			const parsed = parseMarkdownImage(content, i);
			if (parsed) {
				destinations.push(parsed.destination);
				i = parsed.next;
				continue;
			}
		}
		if (ch === '<') {
			const lower = content.slice(i, i + 4).toLowerCase();
			if (lower === '<img' && /[\s/>]/.test(content[i + 4] ?? '')) {
				const parsed = parseHtmlImage(content, i);
				if (parsed) {
					destinations.push(parsed.destination);
					i = parsed.next;
					continue;
				}
			}
		}
		i++;
	}
	return destinations;
};

/**
 * Rewrite matched image destinations while leaving everything else verbatim.
 * `resolver` returns the replacement destination or null to keep the original.
 */
export const rewriteImageDestinations = (
	content: string,
	resolver: (destination: ImageDestination) => string | null
): RewriteResult => {
	const destinations = scanImageDestinations(content);
	const edits: Array<{ start: number; end: number; value: string }> = [];
	let skipped = 0;

	for (const destination of destinations) {
		const replacement = resolver(destination);
		if (replacement) {
			edits.push({
				start: destination.start,
				end: destination.end,
				value: destination.form === 'html' ? escapeHtmlAttribute(replacement) : replacement
			});
		} else {
			skipped++;
		}
	}

	let output = content;
	for (let index = edits.length - 1; index >= 0; index--) {
		const edit = edits[index];
		output = `${output.slice(0, edit.start)}${edit.value}${output.slice(edit.end)}`;
	}
	return { content: output, rewritten: edits.length, skipped };
};

const escapeHtmlAttribute = (value: string): string =>
	value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
