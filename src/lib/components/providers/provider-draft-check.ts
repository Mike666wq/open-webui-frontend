import type { ProviderError } from '$lib/utils/provider-errors';
import { serviceDeclaration, type ProviderServiceTemplate, type ServicePurpose } from '$lib/utils/provider-services';

type DraftServiceResult = { status?: string; error?: ProviderError | null };

type DraftResult = {
	ok?: boolean;
	status?: string;
	models?: unknown[];
	error?: ProviderError | null;
	services?: Partial<Record<ServicePurpose, DraftServiceResult>>;
};

export type DraftIssue = DraftServiceResult & { purpose?: ServicePurpose };

export function shouldSkipMediaCatalog(
	template: ProviderServiceTemplate | undefined,
	enabled: ServicePurpose[]
) {
	// The shared remote catalog can use the chat URL. Keep it out of media-only setup.
	return !enabled.includes('chat') && enabled.some(
		(purpose) => serviceDeclaration(template, purpose).discovery === 'remote'
	);
}

export function isMissingCatalog(error: ProviderError | null | undefined) {
	const status = error?.upstream_http_status ?? error?.upstream_status;
	return error?.stage === 'catalog' && (
		status === 404 || status === 405 ||
		(error.category === 'upstream' && [
			'catalog_empty', 'catalog_unsupported', 'catalog_malformed'
		].includes(error.reason ?? ''))
	);
}

export function checkDraftResult(result: DraftResult | null | undefined, enabled: ServicePurpose[]) {
	const issues: DraftIssue[] = enabled.flatMap((purpose) => {
		const service = result?.services?.[purpose];
		return service?.error || service?.status === 'failed' ? [{ ...service, purpose }] : [];
	});
	if (result?.error && !issues.some(({ error }) => JSON.stringify(error) === JSON.stringify(result.error))) {
		issues.push({ error: result.error, status: result.status });
	}
	if (issues.length) {
		const missingChatCatalog = enabled.includes('chat') &&
			issues.some(({ purpose, error }) => (purpose ?? error?.purpose ?? 'chat') === 'chat') &&
			issues.every(({ error }) => isMissingCatalog(error));
		return { kind: missingChatCatalog ? 'manual' : 'failed', issues } as const;
	}

	const chat = result?.services?.chat;
	const chatEnabled = enabled.includes('chat');
	const manual = chatEnabled && (
		result?.status === 'manual' || result?.status === 'empty' ||
		chat?.status === 'manual' || chat?.status === 'empty'
	);
	const noProbe = result?.status === 'not_applicable' &&
		enabled.every((purpose) => result?.services?.[purpose]?.status === 'not_applicable');
	if (result?.status === 'failed' || (result?.ok !== true && !manual && !noProbe)) {
		issues.push({ status: result?.status });
		return { kind: 'failed', issues } as const;
	}
	if (manual || (chatEnabled && !result?.models?.length)) {
		return { kind: 'manual', issues } as const;
	}
	return { kind: 'ready', issues } as const;
}
