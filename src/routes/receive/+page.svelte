<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		ArrowLeft,
		Download,
		Check,
		X,
		RotateCcw,
		Wifi,
		WifiOff,
		FileDown,
		ShieldCheck,
		ShieldAlert
	} from '@lucide/svelte';

	import { Signaling, normalizeCode } from '$lib/signaling';
	import { Peer } from '$lib/rtc';
	import {
		FileReceiver,
		type IncomingFile,
		type ReceiveResult,
		type ReceiveProgress
	} from '$lib/transfer';
	import { formatBytes, clampPercent } from '$lib/format';

	// ---- state ----
	let code = $state('');
	let joined = $state(false);
	let connected = $state(false);
	let signalingConnected = $state(false);

	let incoming = $state<IncomingFile | null>(null);
	let percent = $state(0);
	let received = $state(0);
	let total = $state(0);

	let lastResult = $state<ReceiveResult | null>(null);
	let error = $state('');

	// ---- internals ----
	let signaling: Signaling | null = null;
	let session: Peer | null = null;
	let receiver: FileReceiver | null = null;
	let joinTimer: ReturnType<typeof setTimeout> | null = null;

	const canJoin = $derived(normalizeCode(code).length === 8 && !joined);

	// ---- lifecycle ----
	onMount(() => {
		signaling = new Signaling();
		signalingConnected = signaling.connected;
		signaling.onConnect(() => (signalingConnected = true));
		signaling.onDisconnect(() => (signalingConnected = false));

		// Deep-link support: /receive?code=XXXX-XXXX
		const params = new URLSearchParams(location.search);
		const fromUrl = params.get('code');
		if (fromUrl) {
			code = normalizeCode(fromUrl);
			join();
		}
	});

	onDestroy(() => {
		if (joinTimer) clearTimeout(joinTimer);
		session?.close();
		signaling?.close();
	});

	// ---- actions ----
	function join() {
		const normalized = normalizeCode(code);
		if (normalized.length !== 8 || !signaling) return;

		code = normalized;
		joined = true;
		connected = false;
		error = '';
		lastResult = null;
		incoming = null;

		session = Peer.receiver(signaling, normalized, {
			onChannelOpen: () => {
				connected = true;
				if (joinTimer) clearTimeout(joinTimer);
				const channel = session?.channel;
				if (channel) {
					receiver = new FileReceiver(channel, {
						onStart: (file) => {
							incoming = file;
							total = file.size;
							received = 0;
							percent = 0;
							lastResult = null;
							error = '';
						},
						onProgress: (p: ReceiveProgress) => {
							received = p.received;
							total = p.total;
							percent = clampPercent(p.percent);
						},
						onComplete: (result) => {
							incoming = null;
							lastResult = result;
							percent = 100;
							download(result);
						},
						onCancel: () => {
							incoming = null;
							percent = 0;
						},
						onError: (err) => {
							error = err instanceof Error ? err.message : 'Receiving failed.';
						}
					});
				}
			},
			onChannelClose: () => (connected = false),
			onMessage: (data) => void receiver?.handle(data),
			onError: (e) => console.error('Rove peer error:', e)
		});

		// Friendly timeout if nothing connects.
		if (joinTimer) clearTimeout(joinTimer);
		joinTimer = setTimeout(() => {
			if (!connected) {
				error =
					'Couldn’t connect. Check the code, make sure the other device is still sharing, and try again.';
			}
		}, 15000);
	}

	function cancelReceive() {
		receiver?.cancel();
		incoming = null;
		percent = 0;
	}

	function resetForAnother() {
		lastResult = null;
		incoming = null;
		percent = 0;
		error = '';
	}

	function download(result: ReceiveResult) {
		const url = URL.createObjectURL(result.blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = result.name || 'download';
		document.body.appendChild(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	function leave() {
		if (joinTimer) clearTimeout(joinTimer);
		session?.close();
		session = null;
		receiver = null;
		joined = false;
		connected = false;
		code = '';
		incoming = null;
		lastResult = null;
		error = '';
		percent = 0;
	}
</script>

<div class="mx-auto w-full max-w-xl flex-1 px-4 py-8 sm:px-6">
	<a
		href={resolve('/')}
		class="mb-6 inline-flex items-center gap-1.5 text-sm font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
	>
		<ArrowLeft size={16} /> Back
	</a>

	<h1 class="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
		Receive a file
	</h1>
	<p class="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
		Enter the code from the other device to get the file.
	</p>

	<!-- connection status -->
	<div class="mt-4 flex items-center gap-2" aria-live="polite">
		<span class="pill">
			{#if signalingConnected}
				<Wifi size={13} class="text-green-500" /> Online
			{:else}
				<WifiOff size={13} class="text-zinc-400" /> Connecting…
			{/if}
		</span>
		{#if connected}
			<span class="pill text-zinc-900 dark:text-zinc-100"><Check size={13} /> Connected</span>
		{/if}
	</div>

	{#if !joined}
		<!-- step 1: enter code -->
		<div class="card mt-6 p-5">
			<label for="code" class="block text-sm font-semibold text-zinc-900 dark:text-zinc-100">
				Enter the code
			</label>
			<input
				id="code"
				type="text"
				value={code}
				oninput={(e) => (code = normalizeCode(e.currentTarget.value))}
				onkeydown={(e) => {
					if (e.key === 'Enter' && canJoin) join();
				}}
				placeholder="XXXX-XXXX"
				autocomplete="off"
				autocapitalize="characters"
				spellcheck={false}
				maxlength={9}
				class="input mt-3 text-center font-mono text-xl tracking-[0.15em] uppercase"
			/>
			<button type="button" onclick={join} disabled={!canJoin} class="btn-primary mt-4 w-full">
				<Download size={16} /> Join
			</button>
			<p class="mt-3 text-center text-xs text-zinc-500 dark:text-zinc-400">
				8 letters or numbers. Case doesn’t matter.
			</p>
		</div>
	{:else}
		<!-- connected: incoming / progress / done -->
		<div class="mt-6" aria-live="polite">
			{#if incoming}
				<div class="card p-5">
					<div class="flex items-center gap-3">
						<span
							class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white"
						>
							<FileDown size={16} />
						</span>
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
								{incoming.name}
							</p>
							<p class="text-xs text-zinc-500 dark:text-zinc-400">{formatBytes(incoming.size)}</p>
						</div>
					</div>

					<div class="mt-4 flex items-center justify-between text-sm">
						<span class="font-medium text-zinc-900 dark:text-zinc-100">Receiving…</span>
						<span class="text-zinc-500 dark:text-zinc-400">{percent}%</span>
					</div>
					<div
						class="progress-track mt-3"
						role="progressbar"
						aria-valuenow={percent}
						aria-valuemin={0}
						aria-valuemax={100}
					>
						<div class="progress-fill" style="width: {percent}%"></div>
					</div>
					<div class="mt-2 text-xs text-zinc-500 dark:text-zinc-400">
						{formatBytes(received)} of {formatBytes(total)}
					</div>

					<button type="button" onclick={cancelReceive} class="btn-danger mt-4 w-full">
						<X size={15} /> Cancel
					</button>
				</div>
			{:else if lastResult}
				<div class="card p-5">
					<div class="flex items-center gap-3">
						<span
							class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-200 text-zinc-900 dark:text-zinc-100"
						>
							<Check size={18} />
						</span>
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">
								{lastResult.name}
							</p>
							<p class="text-xs text-zinc-500 dark:text-zinc-400">
								{formatBytes(lastResult.received)}
							</p>
						</div>
					</div>

					<div
						class="mt-3 flex items-center gap-1.5 text-xs
						{lastResult.verified ? 'text-zinc-900 dark:text-zinc-100' : 'text-zinc-900 dark:text-zinc-100'}"
					>
						{#if lastResult.verified}
							<ShieldCheck size={14} /> Verified — every byte arrived intact
						{:else}
							<ShieldAlert size={14} /> Received, but integrity check failed
						{/if}
					</div>

					<div class="mt-4 grid grid-cols-2 gap-2">
						<button
							type="button"
							onclick={() => lastResult && download(lastResult)}
							class="btn-secondary"
						>
							<Download size={15} /> Save again
						</button>
						<button type="button" onclick={resetForAnother} class="btn-secondary">
							<RotateCcw size={15} /> Receive another
						</button>
					</div>
				</div>
			{:else}
				<div class="card p-8 text-center">
					<span
						class="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
					>
						<FileDown size={22} />
					</span>
					<p class="mt-3 text-sm font-medium text-zinc-900 dark:text-zinc-100">
						{connected ? 'Waiting for a file…' : 'Connecting…'}
					</p>
					<p class="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
						The other device can send now. It downloads automatically when it arrives.
					</p>
				</div>
			{/if}

			{#if error}
				<div
					class="card mt-3 border-zinc-300 p-4 text-sm text-zinc-900 dark:border-zinc-700 dark:text-zinc-100"
					role="alert"
				>
					{error}
					<button type="button" onclick={leave} class="btn-secondary mt-3 w-full">
						<RotateCcw size={15} /> Try again
					</button>
				</div>
			{/if}

			<button type="button" onclick={leave} class="btn-ghost mt-4 w-full text-zinc-500">
				<X size={15} /> Stop
			</button>
		</div>
	{/if}

	{#if !joined && error}
		<div
			class="card mt-3 border-zinc-300 p-4 text-sm text-zinc-900 dark:border-zinc-700 dark:text-zinc-100"
			role="alert"
		>
			{error}
		</div>
	{/if}
</div>
