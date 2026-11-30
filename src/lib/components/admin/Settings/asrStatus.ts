import { AsrRequestError, getAsrStatus, startAsr, stopAsr, type AsrStatus } from '$lib/apis/asr';

type AsrAction = 'start' | 'stop';

export type AsrView = {
	status: AsrStatus | null;
	statusError: AsrRequestError | true | null;
	actionError: AsrRequestError | true | null;
	pending: boolean;
	checkingAfterTimeout: boolean;
};

export const initialAsrView: AsrView = {
	status: null,
	statusError: null,
	actionError: null,
	pending: false,
	checkingAfterTimeout: false
};

export function canControlAsr(view: AsrView, action: AsrAction) {
	const { status } = view;
	if (!status?.configured || view.statusError || view.pending || view.checkingAfterTimeout) {
		return false;
	}
	if (action === 'start') {
		return status.state === 'stopped' || (status.state === 'starting' && !status.healthy);
	}
	return status.state === 'running' || status.state === 'starting';
}

export function createAsrMonitor() {
	const pendingTokens = new Set<string>();
	let active: { token: string; reconcile: () => void } | undefined;

	function activate(token: string, publish: (view: AsrView) => void) {
		let view = { ...initialAsrView, pending: pendingTokens.has(token) };
		let statusRequest: AbortController | undefined;
		const session = {
			token,
			reconcile() {
				cancelStatusRequest();
				update({ status: null, statusError: null, pending: false });
				void refresh();
			}
		};
		active = session;

		function update(patch: Partial<AsrView>) {
			view = { ...view, ...patch };
			publish(view);
		}

		function cancelStatusRequest() {
			statusRequest?.abort();
			statusRequest = undefined;
		}

		async function refresh() {
			if (active !== session || statusRequest) return;
			const request = new AbortController();
			statusRequest = request;
			try {
				const status = await getAsrStatus(token, request.signal);
				if (active !== session || request.signal.aborted) return;
				update({
					status,
					statusError: null,
					checkingAfterTimeout:
						view.checkingAfterTimeout && status.configured && status.state === 'unknown'
				});
			} catch (error) {
				if (active !== session || request.signal.aborted) return;
				update({ statusError: error instanceof AsrRequestError ? error : true });
			} finally {
				if (statusRequest === request) statusRequest = undefined;
			}
		}

		async function act(action: AsrAction) {
			if (active !== session || pendingTokens.has(token) || !canControlAsr(view, action)) return;
			pendingTokens.add(token);
			cancelStatusRequest();
			update({ pending: true, actionError: null });
			try {
				const status = await (action === 'start' ? startAsr(token) : stopAsr(token));
				if (active === session) update({ status, statusError: null });
			} catch (error) {
				if (active !== session) return;
				const requestError = error instanceof AsrRequestError ? error : null;
				const timedOut = action === 'start' && requestError?.status === 504;
				update({
					actionError: requestError ?? true,
					checkingAfterTimeout: timedOut,
					...(timedOut && requestError.state === 'starting' && view.status
						? { status: { ...view.status, state: 'starting', healthy: false, since: null } }
						: {})
				});
			} finally {
				pendingTokens.delete(token);
				if (active === session) {
					cancelStatusRequest();
					update({ pending: false });
					if (view.actionError) void refresh();
				} else if (active?.token === token) {
					// A reopened panel needs a fresh read after the old action finishes.
					active.reconcile();
				}
			}
		}

		publish(view);
		void refresh();
		const timer = setInterval(refresh, 10_000);
		return {
			act,
			deactivate() {
				clearInterval(timer);
				cancelStatusRequest();
				if (active === session) active = undefined;
			}
		};
	}

	return { activate };
}
