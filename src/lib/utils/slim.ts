export type SlimCapabilityConfig =
	| { features?: { minimal?: boolean; slim?: boolean } }
	| null
	| undefined;

/** Minimal images omit optional routers. Older servers only advertised slim. */
export const isSlimBackend = (config: SlimCapabilityConfig): boolean =>
	(config?.features?.minimal ?? config?.features?.slim) === true;

export const supportsChatArchive = (config: SlimCapabilityConfig): boolean => !isSlimBackend(config);
