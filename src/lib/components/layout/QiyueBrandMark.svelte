<script lang="ts">
	/**
	 * 栖页标记：与首页手绘书本/枝叶标记同源，用于全局外壳的品牌区与移动顶栏。
	 * 颜色继承 currentColor，尺寸由使用方样式控制。
	 */
	export let className = '';
</script>

<svg
	class={className}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width="1.6"
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	focusable="false"
>
	<path d="M3.6 7.1c3.3-.7 5.9 0 8.4 1.9 2.5-1.9 5.1-2.6 8.4-1.9v9.4c-3.3-.5-6 .2-8.4 2.1-2.4-1.9-5.1-2.6-8.4-2.1V7.1Z" />
	<path d="M12 9v9.5" />
	<path d="M12.4 7.4C12.2 5.4 13.4 4 15.3 3.6c.1 1.9-.9 3.2-2.9 3.8Z" />
	<path d="M8 10.9c1.1-.1 2.1.1 3 .6M15.8 10.8c1.1-.1 2.1 0 3 .5" />
</svg>
