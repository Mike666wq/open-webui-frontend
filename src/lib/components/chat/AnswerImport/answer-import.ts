/**
 * I1 — official answer import (pure core).
 *
 * The user copies an answer out of ChatGPT / DeepSeek by hand and pastes it
 * here. Nothing in this module fetches, embeds, or reads the clipboard: the
 * only input is the text the user typed or pasted, plus an optional source URL
 * that is validated before it is ever rendered or stored.
 *
 * Two consumers exist:
 *  - the chat input path, which inserts a short answer as a quote the user may
 *    edit and send manually (`buildQuoteBlock` / `appendToInput`);
 *  - the note path, which stores the answer with its provenance
 *    (`buildNoteMarkdown` / `buildAnswerNotePayload`).
 *
 * Keeping this file DOM-free and network-free is deliberate: it is the piece
 * that decides what a "safe" source URL and a "short" answer are, so it must be
 * unit-testable without a browser.
 */

export type AnswerSourceId = 'chatgpt' | 'deepseek' | 'other';

export interface OfficialAnswerSource {
	id: 'chatgpt' | 'deepseek';
	/** Product name; a proper noun, so it is not translated. */
	label: string;
	url: string;
}

/**
 * The two official web pages linked from the chat page. These are plain links
 * the user opens themselves — the import dialog never embeds or prefetches
 * them.
 */
export const OFFICIAL_ANSWER_SOURCES: OfficialAnswerSource[] = [
	{ id: 'chatgpt', label: 'ChatGPT', url: 'https://chatgpt.com/' },
	{ id: 'deepseek', label: 'DeepSeek', url: 'https://chat.deepseek.com/' }
];

/** Hard cap for a source URL; longer input is rejected rather than truncated. */
export const ANSWER_URL_MAX_CHARS = 2048;

/** Hard cap for a pasted answer; keeps one dialog from holding a whole book. */
export const ANSWER_DRAFT_MAX_CHARS = 50000;

/**
 * A quoted answer has to stay short enough to be a message the user can still
 * send. Longer answers belong in a note.
 */
export const ANSWER_QUOTE_MAX_CHARS = 2000;

export const ANSWER_NOTE_TITLE_MAX_CHARS = 120;

export const officialSource = (id: string): OfficialAnswerSource | null =>
	OFFICIAL_ANSWER_SOURCES.find((source) => source.id === id) ?? null;

/**
 * Prefills the URL field when the user picks an official source, without
 * overwriting a URL they already typed.
 */
export const sourceUrlDefault = (sourceId: AnswerSourceId, currentUrl: string): string => {
	if ((currentUrl ?? '').trim() !== '') return currentUrl;
	return officialSource(sourceId)?.url ?? '';
};

/**
 * Where the current URL value came from.
 *
 * - `untouched`: the field is still empty and nobody typed in it;
 * - `auto`: the picker put the current source's homepage there;
 * - `user`: the user typed or cleared it — their text is never rewritten.
 *
 * The distinction matters: a user may deliberately paste `https://chatgpt.com/`
 * as the source of a DeepSeek answer (it happens), and that must survive a
 * source switch even though it looks exactly like an auto-filled homepage.
 */
export type SourceUrlMode = 'untouched' | 'auto' | 'user';

/**
 * URL to show after the user switches the source.
 *
 * Only a picker-filled value follows the new source (or is cleared for
 * "other source"). Anything the user typed — including an official homepage
 * they entered by hand — is kept verbatim.
 */
export function nextSourceUrl(
	next: AnswerSourceId,
	currentUrl: string,
	mode: SourceUrlMode = 'untouched'
): string {
	if (mode === 'user') return currentUrl ?? '';
	return officialSource(next)?.url ?? '';
}

export type SourceUrlFailure =
	| 'empty'
	| 'too-long'
	| 'whitespace'
	| 'malformed'
	| 'scheme'
	| 'credentials';

export type SourceUrlCheck = { ok: true; url: string } | { ok: false; reason: SourceUrlFailure };

/**
 * Validates a user-supplied source URL. Only absolute `http:` / `https:` URLs
 * with a host are accepted: `javascript:`, `data:`, `file:`, protocol-relative
 * and relative strings are all rejected, and so are embedded credentials —
 * a source link must never be able to smuggle something into the page.
 */
export function checkSourceUrl(raw: string): SourceUrlCheck {
	const value = (raw ?? '').trim();

	if (!value) return { ok: false, reason: 'empty' };
	if (value.length > ANSWER_URL_MAX_CHARS) return { ok: false, reason: 'too-long' };
	// Control characters and inner whitespace are not part of a link we are
	// willing to store; rejecting is clearer than silently rewriting.
	if (/[\u0000-\u0020\u007f]/.test(value)) return { ok: false, reason: 'whitespace' };

	let parsed: URL;
	try {
		parsed = new URL(value);
	} catch {
		return { ok: false, reason: 'malformed' };
	}

	if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
		return { ok: false, reason: 'scheme' };
	}

	if (!parsed.hostname) return { ok: false, reason: 'malformed' };

	if (parsed.username || parsed.password) return { ok: false, reason: 'credentials' };

	return { ok: true, url: parsed.toString() };
}

/** `null` when there is no URL to check, so "optional" stays genuinely optional. */
export const checkOptionalSourceUrl = (raw: string): SourceUrlCheck | null =>
	(raw ?? '').trim() === '' ? null : checkSourceUrl(raw);

/** Normalises line endings and trims the edges; inner formatting is kept. */
export function normalizeAnswerText(raw: string): string {
	return (raw ?? '')
		.replace(/\r\n?/g, '\n')
		.replace(/\u0000/g, '')
		.trim();
}

/** Counts code points, so an emoji is one character to the user as well. */
export const answerTextLength = (text: string): number => Array.from(text ?? '').length;

export type QuoteCheck =
	| { ok: true; chars: number }
	| { ok: false; reason: 'empty' | 'too-long'; chars: number };

export function checkQuoteText(raw: string): QuoteCheck {
	const chars = answerTextLength(normalizeAnswerText(raw));

	if (chars === 0) return { ok: false, reason: 'empty', chars };
	if (chars > ANSWER_QUOTE_MAX_CHARS) return { ok: false, reason: 'too-long', chars };

	return { ok: true, chars };
}

export type DraftCheck =
	| { ok: true; chars: number }
	| { ok: false; reason: 'empty' | 'too-long'; chars: number };

export function checkDraftText(raw: string): DraftCheck {
	const chars = answerTextLength(normalizeAnswerText(raw));

	if (chars === 0) return { ok: false, reason: 'empty', chars };
	if (chars > ANSWER_DRAFT_MAX_CHARS) return { ok: false, reason: 'too-long', chars };

	return { ok: true, chars };
}

export interface QuoteLabels {
	/**
	 * One localized sentence telling the model and the reader where the text
	 * came from and that it is reference material, not an instruction.
	 */
	disclaimer: string;
	/** Localized label for the source line, e.g. "Source". */
	source: string;
}

/**
 * Builds the text inserted into the chat input.
 *
 * Shape: a plain sentence, an optional source line, then the answer as a
 * Markdown blockquote. Everything the user pasted stays inside the quote, so a
 * pasted answer cannot silently turn into chat-level instructions, and the
 * user's own follow-up question is appended after the block as normal text.
 */
export function buildQuoteBlock(
	raw: string,
	labels: QuoteLabels,
	sourceUrl?: string | null
): string {
	const body = normalizeAnswerText(raw);
	if (!body) return '';

	const quoted = body
		.split('\n')
		.map((line) => (line.trim() === '' ? '>' : `> ${line}`))
		.join('\n');

	const header = [labels.disclaimer];
	const url = (sourceUrl ?? '').trim();
	if (url) header.push(`${labels.source}: ${url}`);

	return `${header.join('\n')}\n\n${quoted}`;
}

/**
 * Appends the quote after whatever the user already typed. The user can then
 * write the follow-up below it and send the message themselves; nothing is
 * submitted from here.
 */
export function appendToInput(existing: string, block: string): string {
	const base = (existing ?? '').trimEnd();
	if (!base) return block;
	if (!block) return base;
	return `${base}\n\n${block}`;
}

/**
 * Note title: `<source> · <date>`. The separator is language-neutral on
 * purpose, because the title also becomes a knowledge-base file name.
 */
export function defaultNoteTitle(sourceLabel: string, dateLabel: string): string {
	const label = (sourceLabel ?? '').trim() || 'AI';
	const date = (dateLabel ?? '').trim();
	const title = date ? `${label} · ${date}` : label;
	return title.slice(0, ANSWER_NOTE_TITLE_MAX_CHARS);
}

export interface NoteProvenanceLabels {
	/** Localized sentence explaining where the note came from. */
	disclaimer: string;
	source: string;
	importedAt: string;
}

export interface NoteProvenanceInput {
	sourceLabel: string;
	sourceUrl?: string | null;
	importedAtLabel: string;
	labels: NoteProvenanceLabels;
}

/**
 * Markdown stored in the note. The provenance block is part of the content,
 * not only of `meta`, so the source stays readable even if a later edit (or
 * another client) rewrites the note's metadata.
 */
export function buildNoteMarkdown(raw: string, input: NoteProvenanceInput): string {
	const body = normalizeAnswerText(raw);
	const url = (input.sourceUrl ?? '').trim();
	const sourceLine = url
		? `- ${input.labels.source}: ${input.sourceLabel} — ${url}`
		: `- ${input.labels.source}: ${input.sourceLabel}`;
	const importedLine = `- ${input.labels.importedAt}: ${input.importedAtLabel}`;

	return `${input.labels.disclaimer}\n\n${sourceLine}\n${importedLine}\n\n---\n\n${body}`;
}

export interface AnswerNotePayload {
	title: string;
	data: {
		content: {
			json: null;
			html: string;
			md: string;
		};
	};
	meta: {
		answer_import: {
			source_id: AnswerSourceId;
			source_label: string;
			source_url: string | null;
			imported_at: string;
		};
	};
	access_grants: [];
}

export interface AnswerNoteInput {
	title: string;
	markdown: string;
	/** Sanitised by the caller; this function must never inject raw HTML. */
	html: string;
	sourceId: AnswerSourceId;
	sourceLabel: string;
	sourceUrl?: string | null;
	/** ISO timestamp of the import, recorded for traceability. */
	importedAt: string;
}

/**
 * Payload for `createNewNote`. `meta.answer_import` is namespaced so it cannot
 * collide with the note↔knowledge mapping the server keeps in `meta`.
 */
export function buildAnswerNotePayload(input: AnswerNoteInput): AnswerNotePayload {
	return {
		title: (input.title ?? '').trim().slice(0, ANSWER_NOTE_TITLE_MAX_CHARS) || 'AI answer',
		data: {
			content: {
				json: null,
				html: input.html ?? '',
				md: input.markdown ?? ''
			}
		},
		meta: {
			answer_import: {
				source_id: input.sourceId,
				source_label: input.sourceLabel,
				source_url: (input.sourceUrl ?? '').trim() || null,
				imported_at: input.importedAt
			}
		},
		access_grants: []
	};
}

/** True when the answer is short enough to be quoted into the chat input. */
export const quoteFitsInput = (raw: string): boolean => checkQuoteText(raw).ok;
