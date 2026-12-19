export type ShellLocationListener = () => void;

type HistoryBridge = {
	listeners: Set<ShellLocationListener>;
	originalPushState: History['pushState'];
	originalReplaceState: History['replaceState'];
	patchedPushState: History['pushState'];
	patchedReplaceState: History['replaceState'];
	scheduled: boolean;
};

const BRIDGE_KEY = '__qyShellHistoryBridge';

type BridgeWindow = Window & {
	[BRIDGE_KEY]?: HistoryBridge;
};

const getBridgeWindow = (): BridgeWindow | null =>
	typeof window === 'undefined' ? null : (window as BridgeWindow);

/**
 * Subscribes to address-bar updates made through the History API.
 *
 * Tabs and Chat update the URL with raw `window.history.replaceState` calls that
 * SvelteKit's navigation events never see, so the shell bridges both methods.
 * The wrapper is a single shared singleton on `window`: mounting the shell
 * again only adds a listener instead of stacking another wrapper, and the last
 * unsubscribe restores the captured originals.
 */
export function subscribeShellHistory(listener: ShellLocationListener): () => void {
	const host = getBridgeWindow();
	if (!host) return () => {};

	const history = host.history;
	let bridge = host[BRIDGE_KEY];

	// If something restored the original methods while a bridge record existed,
	// drop the stale record and install one fresh wrapper.
	if (
		bridge &&
		history.pushState === bridge.originalPushState &&
		history.replaceState === bridge.originalReplaceState
	) {
		delete host[BRIDGE_KEY];
		bridge = undefined;
	}

	if (!bridge) {
		const listeners = new Set<ShellLocationListener>();
		const originalPushState = history.pushState;
		const originalReplaceState = history.replaceState;
		let created: HistoryBridge;
		const notify = () => {
			created.scheduled = false;
			for (const current of [...created.listeners]) {
				try {
					current();
				} catch (error) {
					console.error('Unable to sync shell location', error);
				}
			}
		};
		const scheduleNotify = () => {
			if (created.scheduled || created.listeners.size === 0) return;
			created.scheduled = true;
			queueMicrotask(notify);
		};
		created = {
			listeners,
			originalPushState,
			originalReplaceState,
			patchedPushState: function (
				this: History,
				data: any,
				unused: string,
				url?: string | URL | null
			) {
				const result = originalPushState.call(this, data, unused, url);
				scheduleNotify();
				return result;
			},
			patchedReplaceState: function (
				this: History,
				data: any,
				unused: string,
				url?: string | URL | null
			) {
				const result = originalReplaceState.call(this, data, unused, url);
				scheduleNotify();
				return result;
			},
			scheduled: false
		};
		history.pushState = created.patchedPushState;
		history.replaceState = created.patchedReplaceState;
		host[BRIDGE_KEY] = created;
		bridge = created;
	}

	const activeBridge = bridge;
	activeBridge.listeners.add(listener);

	let active = true;
	return () => {
		if (!active) return;
		active = false;
		activeBridge.listeners.delete(listener);
		if (activeBridge.listeners.size > 0) return;
		if (history.pushState === activeBridge.patchedPushState) {
			history.pushState = activeBridge.originalPushState;
		}
		if (history.replaceState === activeBridge.patchedReplaceState) {
			history.replaceState = activeBridge.originalReplaceState;
		}
		if (host[BRIDGE_KEY] === activeBridge) {
			delete host[BRIDGE_KEY];
		}
	};
}
