export type SlimCapabilityConfig = { features?: { slim?: boolean } } | null | undefined;

/** The minimal backend advertises `features.slim: true`; fuller deployments omit or false it. */
export const isSlimBackend = (config: SlimCapabilityConfig): boolean =>
	config?.features?.slim === true;

/** Archive routes are not part of the minimal deploy; leave full deployments unchanged. */
export const supportsChatArchive = (config: SlimCapabilityConfig): boolean => !isSlimBackend(config);
