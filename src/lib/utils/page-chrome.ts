import { get, writable } from 'svelte/store';
import { showSidebar } from '$lib/stores';
import { completeReadingLayerChange, prepareReadingLayerChange } from '$lib/reading/anchor';

export type PageChromeState = {
	topHidden: boolean;
	sideHidden: boolean;
};

export const pageChromeState = writable<PageChromeState>({
	topHidden: false,
	sideHidden: false
});

let previousSidebar = false;
let ready = false;
let reposition = () => {};

export function setPageChromeReposition(callback: () => void) {
	reposition = callback;
}

function persist() {
	if (!ready || typeof localStorage === 'undefined') return;
	localStorage.setItem(
		'owui:page-chrome',
		JSON.stringify({ ...get(pageChromeState), previousSidebar })
	);
}

function apply() {
	if (typeof document === 'undefined') return;
	const state = get(pageChromeState);
	document.documentElement.toggleAttribute('data-topbar-hidden', state.topHidden);
	document.documentElement.toggleAttribute('data-sidebar-hidden', state.sideHidden);
	reposition();
	persist();
}

export function initPageChrome() {
	if (ready || typeof localStorage === 'undefined') return;
	previousSidebar = get(showSidebar);
	try {
		const saved = JSON.parse(localStorage.getItem('owui:page-chrome') || '{}');
		if (typeof saved.previousSidebar === 'boolean') previousSidebar = saved.previousSidebar;
		const state = {
			topHidden: saved.topHidden === true,
			sideHidden: saved.sideHidden === true
		};
		pageChromeState.set(state);
		if (state.sideHidden) showSidebar.set(false);
	} catch {
		// Ignore malformed storage and keep defaults.
	}
	ready = true;
	apply();
}

function changeLayout(mutate: () => void) {
	prepareReadingLayerChange();
	mutate();
	apply();
	completeReadingLayerChange();
}

export function togglePageTopbar() {
	changeLayout(() => {
		pageChromeState.update((state) => ({ ...state, topHidden: !state.topHidden }));
	});
}

export function togglePageNavigation() {
	changeLayout(() => {
		const state = get(pageChromeState);
		if (!state.sideHidden) {
			previousSidebar = get(showSidebar);
			showSidebar.set(false);
		} else {
			showSidebar.set(previousSidebar);
		}
		pageChromeState.set({ ...state, sideHidden: !state.sideHidden });
	});
}

export function restorePageChrome() {
	changeLayout(() => {
		const state = get(pageChromeState);
		if (state.sideHidden) showSidebar.set(previousSidebar);
		pageChromeState.set({ topHidden: false, sideHidden: false });
	});
}

export function detachPageChrome() {
	reposition = () => {};
	if (typeof document !== 'undefined') {
		document.documentElement.removeAttribute('data-topbar-hidden');
		document.documentElement.removeAttribute('data-sidebar-hidden');
	}
}
