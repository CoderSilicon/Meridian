<!-- Minimal, unique, monochrome logo for Rove.
     A ring with a single offset dot. Inherits `currentColor`; no hardcoded colors. -->
<script lang="ts">
	let { class: className = 'h-8 w-8' } = $props<{ class?: string }>();
</script>

<svg
	viewBox="0 0 32 32"
	fill="none"
	stroke="currentColor"
	stroke-width="2.6"
	stroke-linecap="round"
	role="img"
	aria-label="Rove"
	class={className}
>
	<circle cx="15" cy="16" r="10" />
	<circle cx="22" cy="9" r="3.4" fill="currentColor" stroke="none" />
</svg>
