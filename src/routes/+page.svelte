<script lang="ts">
	import { ArrowRight, Download } from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import Header from '$lib/components/header.svelte';
</script>

<div
	class="relative flex min-h-screen flex-col bg-[#FAFAFA] font-sans text-zinc-900 transition-colors duration-500 selection:bg-black selection:text-white dark:bg-[#050505] dark:text-zinc-100 dark:selection:bg-white dark:selection:text-black"
>
	<div
		class="pointer-events-none absolute inset-0 z-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] mask-[linear-gradient(to_bottom,white,transparent_80%)] bg-size-[24px_24px]"
	></div>
<Header />

	<main class="relative z-10 flex flex-1 flex-col items-center justify-center px-6 text-center">
		<div class="max-w-2xl">
			<h1 class="text-5xl font-light tracking-tight text-black md:text-7xl dark:text-white">
				Seamless.<br />
				<span class="text-zinc-400 dark:text-zinc-600">Unmediated.</span>
			</h1>

			<p class="mx-auto mt-8 max-w-md text-sm leading-relaxed text-zinc-500 dark:text-zinc-400">
				A direct, high-performance tunnel between peers. No intermediary servers, zero friction.
				Experience absolute data transfer.
			</p>

			<div class="mt-12 flex flex-col items-center justify-center gap-4 sm:flex-row">
				<a
					href={resolve('/send')}
					class="group flex h-14 w-full items-center justify-between border border-transparent bg-black px-6 text-sm font-semibold text-white transition-all hover:bg-zinc-800 hover:shadow-md sm:w-48 dark:bg-white dark:text-black dark:hover:bg-zinc-200 dark:hover:shadow-none"
				>
					<span>Send</span>
					<ArrowRight size={16} class="transition-transform group-hover:translate-x-1" />
				</a>

				<a
					href={resolve('/receive')}
					class="group flex h-14 w-full items-center justify-between border border-zinc-200 bg-transparent px-6 text-sm font-medium text-black transition-all hover:border-zinc-400 hover:bg-zinc-50 sm:w-48 dark:border-zinc-800 dark:text-white dark:hover:border-zinc-500 dark:hover:bg-zinc-900"
				>
					<span>Receive</span>
					<Download
						size={16}
						class="text-zinc-400 transition-colors group-hover:text-black dark:text-zinc-500 dark:group-hover:text-white"
					/>
				</a>
			</div>
		</div>
	</main>

	<footer
		class="relative z-10 border-t border-zinc-200 p-8 text-center text-[10px] tracking-[0.2em] text-zinc-400 uppercase transition-colors duration-500 dark:border-zinc-900 dark:text-zinc-700"
	>
		Made with ❤︎ by @codersilicon
	</footer>
</div>
