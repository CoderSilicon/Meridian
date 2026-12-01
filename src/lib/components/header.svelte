<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import Logo from '$lib/components/logo.svelte';
	import { Moon, Sun } from '@lucide/svelte';

	let isDark = $state(false);

	onMount(() => {
		isDark = document.documentElement.classList.contains('dark');
	});

	function toggleTheme() {
		isDark = !isDark;
		document.documentElement.classList.toggle('dark', isDark);
		try {
			localStorage.setItem('rove-theme', isDark ? 'dark' : 'light');
		} catch {
			/* storage may be unavailable */
		}
	}
</script>

<header class="border-b border-zinc-200 dark:border-zinc-800">
	<div class="mx-auto flex w-full max-w-3xl items-center justify-between px-4 py-3 sm:px-6">
		<a
			href={resolve('/')}
			class="flex items-center gap-2.5 rounded-lg text-zinc-900 dark:text-zinc-100"
			aria-label="Rove home"
		>
			<Logo class="h-8 w-8" />
			<span class="text-base font-semibold tracking-tight">Rove</span>
		</a>

		<button
			type="button"
			onclick={toggleTheme}
			class="btn-ghost h-11 w-11 rounded-xl p-0"
			aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
			title={isDark ? 'Light mode' : 'Dark mode'}
		>
			{#if isDark}
				<Sun size={18} />
			{:else}
				<Moon size={18} />
			{/if}
		</button>
	</div>
</header>
