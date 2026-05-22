<script lang="ts">
	import { onMount } from 'svelte';
	import logo from '$lib/assets/favicon.svg';
	import { Moon, Sun } from '@lucide/svelte';

	// Safe reactive boolean for state evaluation
	let isDarkState = $state(false);

	onMount(() => {
		// This block is completely safe from SSR execution
		isDarkState = document.documentElement.classList.contains('dark');
	});

	function toggleTheme() {
		isDarkState = !isDarkState;
		if (isDarkState) {
			document.documentElement.classList.add('dark');
		} else {
			document.documentElement.classList.remove('dark');
		}
	}
</script>

<header
	class="relative z-10 flex w-full items-center justify-between border-b border-zinc-200 px-8 py-6 transition-colors duration-500 dark:border-zinc-900 "
>
	<div class="flex items-center gap-4">
		<img
			src={logo}
			alt="Mêridian"
			class="h-12 w-12 opacity-100 transition-all duration-500 dark:opacity-90 dark:invert"
		/>
	</div>

	<div class="flex items-center gap-6">
		<button
			onclick={toggleTheme}
			class="group flex h-9 w-9 items-center justify-center text-zinc-500 transition-all duration-300 hover:scale-105 hover:text-black hover:shadow-sm dark:text-zinc-400 dark:hover:text-white dark:hover:shadow-none"
			aria-label="Toggle Theme"
		>
			{#if isDarkState}
				<Sun size={19} class="transition-transform group-hover:rotate-45" />
			{:else}
				<Moon size={19} class="transition-transform group-hover:-rotate-12" />
			{/if}
		</button>
	</div>
</header>
