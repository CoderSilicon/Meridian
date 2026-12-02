<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		Copy,
		Check,
		Upload,
		X,
		ArrowLeft,
		Send,
		RotateCcw,
		Link2,
		Wifi,
		WifiOff
	} from '@lucide/svelte';

	import { Signaling, generateCode, displayCode } from '$lib/signaling';
	import { Peer, type PeerStatus } from '$lib/rtc';
	import { sendFile, TransferCancelledError, type SendProgress } from '$lib/transfer';
	import { formatBytes, formatSpeed, clampPercent } from '$lib/format';

	// ---- state ----
	let file = $state<File | null>(null);
	let isDragging = $state(false);
	let inputRef = $state<HTMLInputElement | null>(null);

	let code = $state('');
	let signalingConnected = $state(false);
	let peerStatus = $state<PeerStatus>('connecting');
	let channelOpen = $state(false);

	let sending = $state(false);
	let sent = $state(false);
	let sentBytes = $state(0);
	let totalBytes = $state(0);
	let percent = $state(0);
	let speed = $state(0);
	let error = $state('');

	let copied = $state<'code' | 'link' | null>(null);

	// ---- internals ----
	let signaling: Signaling | null = null;
	let session: Peer | null = null;
	let abort: AbortController | null = null;
	let copyTimer: ReturnType<typeof setTimeout> | null = null;

	const shareLink = $derived(
		code ? `${typeof location !== 'undefined' ? location.origin : ''}/receive?code=${code}` : ''
	);
	const connected = $derived(channelOpen);

	// One file per connection. Auto-send as soon as a file + connected peer are ready.
	$effect(() => {
		if (file && channelOpen && !sending && !sent) {
			void startSend();
		}
	});

	// ---- lifecycle ----
	onMount(() => {
		openSession(generateCode());
	});

	onDestroy(() => {
		teardown();
		if (copyTimer) clearTimeout(copyTimer);
	});

	// ---- session (Option A: fresh, isolated connection per transfer) ----

	/** Tear down any current session completely. */
	function teardown() {
		cancelSend();
		session?.close();
		session = null;
		signaling?.close();
		signaling = null;
		channelOpen = false;
		peerStatus = 'connecting';
	}

	/** Start a brand-new session with a fresh code + fresh connection. */
	function openSession(newCode: string) {
		teardown();

		code = newCode;
		signalingConnected = false;
		channelOpen = false;
		sent = false;
		error = '';

		const sig = new Signaling();
		signaling = sig;
		signalingConnected = sig.connected;
		sig.onConnect(() => (signalingConnected = true));
		sig.onDisconnect(() => (signalingConnected = false));

		session = Peer.sender(sig, newCode, {
			onChannelOpen: () => (channelOpen = true),
			onChannelClose: () => (channelOpen = false),
			onStatus: (status) => (peerStatus = status),
			onError: (e) => console.error('Rove peer error:', e)
		});

		sig.on('receiver-left', () => {
			channelOpen = false;
			if (sending) cancelSend();
		});
	}

	/** After one file, reset BOTH sides; sender gets a NEW code + remembers it. */
	function startNewSession() {
		file = null;
		sent = false;
		sentBytes = 0;
		totalBytes = 0;
		percent = 0;
		speed = 0;
		openSession(generateCode());
	}

	// ---- file selection ----
	function setFile(next: File | null) {
		file = next;
		sent = false;
		error = '';
		percent = 0;
		sentBytes = 0;
		totalBytes = next?.size ?? 0;
		speed = 0;
	}

	function onDrop(event: DragEvent) {
		event.preventDefault();
		isDragging = false;
		const picked = event.dataTransfer?.files?.[0];
		if (picked) setFile(picked);
	}

	function onPick(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const picked = input.files?.[0];
		if (picked) setFile(picked);
		input.value = ''; // allow picking the same file again
	}

	// ---- transfer ----
	async function startSend() {
		const channel = session?.channel;
		const current = file;
		if (!channel || channel.readyState !== 'open' || !current || sending) return;

		sending = true;
		sent = false;
		error = '';
		sentBytes = 0;
		totalBytes = current.size;
		percent = 0;
		speed = 0;
		abort = new AbortController();

		try {
			const result = await sendFile(channel, current, session?.pc ?? null, {
				signal: abort.signal,
				onProgress: (p: SendProgress) => {
					sentBytes = p.sent;
					totalBytes = p.total;
					percent = clampPercent(p.percent);
					speed = p.bytesPerSecond;
				}
			});

			sent = true;
			percent = 100;
			sentBytes = current.size;
			speed = 0;
			if (!result.acknowledged) {
				error = 'Sent, but the other device couldn’t verify the file.';
			}
		} catch (err) {
			if (err instanceof TransferCancelledError) {
				// cancelled — not an error to shout about
			} else {
				error = err instanceof Error ? err.message : 'Something went wrong sending the file.';
			}
			sent = false;
		} finally {
			sending = false;
			abort = null;
		}
	}

	function cancelSend() {
		abort?.abort();
		sending = false;
	}

	// ---- copy ----
	async function copy(text: string, which: 'code' | 'link') {
		try {
			await navigator.clipboard.writeText(text);
			copied = which;
			if (copyTimer) clearTimeout(copyTimer);
			copyTimer = setTimeout(() => (copied = null), 1500);
		} catch {
			/* clipboard unavailable */
		}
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
		Send a file
	</h1>
	<p class="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
		Choose a file, then share the code with the other device.
	</p>

	<!-- connection status -->
	<div class="mt-4 flex items-center gap-2" aria-live="polite">
		<span class="pill">
			{#if signalingConnected}
				<Wifi size={13} class="text-zinc-500" /> Online
			{:else}
				<WifiOff size={13} class="text-zinc-400" /> Connecting…
			{/if}
		</span>
		{#if connected}
			<span class="pill text-zinc-900 dark:text-zinc-100"
				><Check size={13} /> Other device connected</span
			>
		{:else if peerStatus === 'failed'}
			<span class="pill text-zinc-900 dark:text-zinc-100"
				><WifiOff size={13} /> Connection failed</span
			>
		{/if}
	</div>

	<!-- step 1: choose file -->
	<div class="mt-6">
		<button
			type="button"
			onclick={() => inputRef?.click()}
			ondragover={(e) => {
				e.preventDefault();
				isDragging = true;
			}}
			ondragleave={() => (isDragging = false)}
			ondrop={onDrop}
			class="card flex w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-8 text-center transition-colors
				{isDragging
				? 'border-zinc-400 bg-zinc-100 dark:bg-zinc-800'
				: 'hover:border-zinc-400 dark:hover:border-zinc-500'}"
		>
			<span
				class="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400"
			>
				<Upload size={22} />
			</span>
			<span class="text-sm font-medium text-zinc-900 dark:text-zinc-100">
				{file ? 'Choose a different file' : 'Drop a file here, or click to choose'}
			</span>
			<span class="text-xs text-zinc-500 dark:text-zinc-400">Any file type · any size</span>
		</button>

		<input bind:this={inputRef} type="file" class="hidden" onchange={onPick} />
	</div>

	{#if file}
		<div class="card mt-3 flex items-center gap-3 p-4">
			<span
				class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white"
			>
				<Send size={16} />
			</span>
			<div class="min-w-0 flex-1">
				<p class="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{file.name}</p>
				<p class="text-xs text-zinc-500 dark:text-zinc-400">{formatBytes(file.size)}</p>
			</div>
			{#if !sending}
				<button
					type="button"
					onclick={() => setFile(null)}
					class="btn-ghost h-9 w-9 shrink-0 p-0"
					aria-label="Remove file"
				>
					<X size={16} />
				</button>
			{/if}
		</div>
	{/if}

	<!-- step 2: share code -->
	<div class="card mt-6 p-5">
		<div class="flex items-center justify-between gap-3">
			<h2 class="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Share this code</h2>
			<span class="text-xs text-zinc-500 dark:text-zinc-400"
				>{connected ? 'Connected' : 'Waiting for the other device…'}</span
			>
		</div>

		<div
			class="mt-3 flex items-center justify-between gap-3 rounded-xl bg-zinc-100 px-4 py-3 dark:bg-zinc-800"
		>
			<span
				class="font-mono text-2xl font-semibold tracking-[0.15em] text-zinc-900 dark:text-zinc-100"
				>{displayCode(code)}</span
			>
			<button
				type="button"
				onclick={() => copy(code, 'code')}
				class="btn-ghost h-9 w-9 shrink-0 p-0"
				aria-label="Copy code"
			>
				{#if copied === 'code'}<Check size={16} class="text-zinc-500" />{:else}<Copy
						size={16}
					/>{/if}
			</button>
		</div>

		<div class="mt-3 grid grid-cols-2 gap-2">
			<button type="button" onclick={() => copy(code, 'code')} class="btn-secondary">
				{#if copied === 'code'}<Check size={15} class="text-zinc-500" /> Copied{:else}<Copy
						size={15}
					/> Copy code{/if}
			</button>
			<button type="button" onclick={() => copy(shareLink, 'link')} class="btn-secondary">
				{#if copied === 'link'}<Check size={15} class="text-zinc-500" /> Copied{:else}<Link2
						size={15}
					/> Copy link{/if}
			</button>
		</div>
	</div>

	<!-- transfer status -->
	{#if file}
		<div class="mt-6" aria-live="polite">
			{#if sending}
				<div class="card p-5">
					<div class="flex items-center justify-between text-sm">
						<span class="font-medium text-zinc-900 dark:text-zinc-100">Sending…</span>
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
					<div
						class="mt-2 flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400"
					>
						<span>{formatBytes(sentBytes)} of {formatBytes(totalBytes)}</span>
						{#if speed > 0}<span>{formatSpeed(speed)}</span>{/if}
					</div>
					<button type="button" onclick={cancelSend} class="btn-danger mt-4 w-full"
						><X size={15} /> Cancel</button
					>
				</div>
			{:else if sent}
				<div class="card flex items-center gap-3 p-5">
					<span
						class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-zinc-200 text-zinc-900 dark:text-zinc-100"
						><Check size={18} /></span
					>
					<div class="min-w-0 flex-1">
						<p class="text-sm font-medium text-zinc-900 dark:text-zinc-100">Sent!</p>
						<p class="text-xs text-zinc-500 dark:text-zinc-400">
							The other device received {formatBytes(totalBytes)}.
						</p>
					</div>
					<button type="button" onclick={startNewSession} class="btn-secondary shrink-0"
						><RotateCcw size={15} /> Send again</button
					>
				</div>
			{:else if !connected}
				<p class="text-center text-sm text-zinc-500 dark:text-zinc-400">
					Share the code above — sending starts automatically when the other device connects.
				</p>
			{/if}

			{#if error}
				<div
					class="card mt-3 border-zinc-300 p-4 text-sm text-zinc-900 dark:border-zinc-700 dark:text-zinc-100"
					role="alert"
				>
					{error}
					<button type="button" onclick={startNewSession} class="btn-secondary mt-3 w-full"
						><RotateCcw size={15} /> Try again</button
					>
				</div>
			{/if}
		</div>
	{/if}
</div>
