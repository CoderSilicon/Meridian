<script lang="ts">
	import { resolve } from '$app/paths';
	import { Send, Download, Lock, Server, Zap } from '@lucide/svelte';
</script>

<div class="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-12 sm:px-6">
	<div class="max-w-xl">
		<h1 class="text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl dark:text-zinc-100">
			Share files, straight to the other device.
		</h1>
		<p class="mt-3 text-base leading-relaxed text-zinc-500 dark:text-zinc-400">
			No accounts. No cloud. No size limits. Files travel directly between two devices — nothing is
			ever uploaded to a server.
		</p>

		<div class="mt-8 grid gap-3 sm:grid-cols-2">
			<a
				href={resolve('/send')}
				class="card group flex flex-col gap-3 p-5 transition-colors hover:border-zinc-400 dark:hover:border-zinc-500"
			>
				<span class="flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 text-black">
					<Send size={20} />
				</span>
				<span>
					<span class="block text-base font-semibold text-zinc-900 dark:text-zinc-100">
						Send a file
					</span>
					<span class="mt-1 block text-sm text-zinc-500 dark:text-zinc-400">
						Choose a file, share a code.
					</span>
				</span>
			</a>

			<a
				href={resolve('/receive')}
				class="card group flex flex-col gap-3 p-5 transition-colors hover:border-zinc-400 dark:hover:border-zinc-500"
			>
				<span class="flex h-11 w-11 items-center justify-center rounded-xl bg-zinc-100 text-black">
					<Download size={20} />
				</span>
				<span>
					<span class="block text-base font-semibold text-zinc-900 dark:text-zinc-100">
						Receive a file
					</span>
					<span class="mt-1 block text-sm text-zinc-500 dark:text-zinc-400">
						Enter the code, get the file.
					</span>
				</span>
			</a>
		</div>

		<ul class="mt-10 flex flex-wrap gap-x-6 gap-y-2 text-sm text-zinc-500 dark:text-zinc-400">
			<li class="inline-flex items-center gap-1.5"><Lock size={15} /> End-to-end private</li>
			<li class="inline-flex items-center gap-1.5"><Server size={15} /> No middleman</li>
			<li class="inline-flex items-center gap-1.5"><Zap size={15} /> Big files, streaming</li>
		</ul>
	</div>
</div>
