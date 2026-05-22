<script lang="ts">
	import './layout.css';
	import favicon from '$lib/assets/favicon.svg';

	let { children } = $props();
</script>

<svelte:head>
	<title>Mêridian</title>
	<link rel="icon" href={favicon} />
</svelte:head>

<main
	class="bg-white text-[#0a0a0a] selection:bg-[#0a0a0a] selection:text-white dark:bg-[#0a0a0a] dark:text-white dark:selection:bg-white dark:selection:text-[#0a0a0a]"
>
	{@render children()}
</main>
