<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { scrollableX } from '$lib/actions/scrollableX';
	// Horizontal settings tab strip: arrows + the shared scrollableX action
	// (wheel pan, mouse drag, edge fades). Vertical (md+) mode is untouched.
	export let previousLabel = 'Previous settings';
	export let nextLabel = 'More settings';
	/** Currently selected tab id; the rail reveals it without moving the page. */
	export let selectedId = '';
	let track: HTMLDivElement;
	let previous = false;
	let next = false;
	let horizontal = true;
	function update() {
		if (!track) return;
		horizontal = getComputedStyle(track).flexDirection === 'row';
		previous = horizontal && track.scrollLeft > 2;
		next = horizontal && track.scrollLeft + track.clientWidth < track.scrollWidth - 2;
	}
	function move(direction: number) {
		track.scrollBy({
			left: direction * Math.max(160, track.clientWidth * 0.7),
			behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
		});
	}
	/**
	 * Keep the active destination visible by scrolling the rail track only.
	 * `Element.scrollIntoView` also scrolled the modal container sideways on
	 * phones, which pushed the whole settings dialog left (the appearance tab
	 * ended up at x=-121) and made the first tap land outside the tab.
	 */
	function revealSelected() {
		if (!track) return;
		const tab = track.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
		if (!tab) return;
		if (horizontal) {
			const left = tab.offsetLeft;
			const right = left + tab.offsetWidth;
			const viewLeft = track.scrollLeft;
			const viewRight = viewLeft + track.clientWidth;
			if (left < viewLeft) track.scrollLeft = Math.max(0, left - 6);
			else if (right > viewRight) track.scrollLeft = right - track.clientWidth + 6;
		} else {
			const top = tab.offsetTop;
			const bottom = top + tab.offsetHeight;
			const viewTop = track.scrollTop;
			const viewBottom = viewTop + track.clientHeight;
			if (top < viewTop) track.scrollTop = Math.max(0, top - 6);
			else if (bottom > viewBottom) track.scrollTop = bottom - track.clientHeight + 6;
		}
		update();
	}
	async function reveal() {
		await tick();
		revealSelected();
	}
	$: if (track && selectedId !== undefined) void reveal();
	onMount(() => {
		const observer = new ResizeObserver(update);
		observer.observe(track);
		const changes = new MutationObserver(() => {
			update();
			revealSelected();
		});
		changes.observe(track, { childList: true, subtree: true });
		track.addEventListener('scroll', update, { passive: true });
		update();
		revealSelected();
		return () => {
			observer.disconnect();
			changes.disconnect();
			track.removeEventListener('scroll', update);
		};
	});
</script>

<div class="settings-rail" class:horizontal>
	{#if horizontal && (previous || next)}
		<button class="rail-arrow" type="button" disabled={!previous} aria-label={previousLabel} title={previousLabel} on:click={() => move(-1)}>‹</button>
	{/if}
	<div
		class="tabs settings-rail__track"
		bind:this={track}
		use:scrollableX
	>
		<slot />
	</div>
	{#if horizontal && (previous || next)}
		<button class="rail-arrow" type="button" disabled={!next} aria-label={nextLabel} title={nextLabel} on:click={() => move(1)}>›</button>
	{/if}
</div>

<style>
	/* Colours follow the Qiyue shell contract; the fallbacks cover the stock palette. */
	.settings-rail { display:flex; min-width:0; min-height:0; flex:1; align-items:stretch; gap:3px; }
	.settings-rail__track {
		display:flex; flex-direction:row; flex:1; min-width:0; min-height:0; gap:3px;
		overflow-x:auto; overflow-y:hidden; padding:5px 2px 8px;
		scrollbar-width:thin;
		scrollbar-color:color-mix(in srgb, var(--qy-shell-muted, #737373) 35%, transparent) transparent;
		overscroll-behavior-x:contain; touch-action:pan-x;
	}
	.horizontal .settings-rail__track { cursor:grab; }
	.horizontal .settings-rail__track:global(.is-dragging-x) { cursor:grabbing; }
	.rail-arrow {
		align-self:center; display:grid; place-items:center; min-width:30px; height:36px;
		border-radius:10px;
		background:color-mix(in srgb, var(--qy-shell-ink, #171717) 6%, transparent);
		color:var(--qy-shell-muted, #737373);
		font-size:24px; flex-shrink:0;
		transition:background-color 75ms ease, color 75ms ease;
	}
	.rail-arrow:hover:not(:disabled) {
		background:color-mix(in srgb, var(--qy-shell-ink, #171717) 10%, transparent);
		color:var(--qy-shell-ink, #171717);
	}
	.rail-arrow:disabled { opacity:.25; }
	.rail-arrow:focus-visible { outline:2px solid var(--qy-shell-accent, #24465e); outline-offset:2px; }
	@media(max-width:767px) {
		/* Touch: keep the paging arrows at the 44px target size. */
		button.rail-arrow[aria-label] { min-width:44px; width:44px; height:44px; }
	}
	@media(min-width:768px) {
		.settings-rail__track {
			flex-direction:column; overflow-y:auto; overflow-x:hidden; touch-action:pan-y; padding:4px;
			scrollbar-color:color-mix(in srgb, var(--qy-shell-muted, #737373) 28%, transparent) transparent;
		}
	}
	@media (prefers-reduced-motion: reduce) { .rail-arrow { transition:none; } }
</style>
