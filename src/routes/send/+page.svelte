<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { Copy, Upload } from '@lucide/svelte';
	import { resolve } from '$app/paths';
	import { signal } from '$lib/socket';
	import { sendFileChunks } from '$lib/dataTransfer';
	import Header from '$lib/components/header.svelte';

	// Svelte native state variables (No more createSignal)
	let isServerActive = $state(false);
	let serverChecked = $state(false);
	let file: File | null = $state(null);
	let isDragging = $state(false);
	let generatedCode = $state('');
	let peerConnected = $state(false);
	let progress = $state(0);

	let pc: RTCPeerConnection;
	let dataChannel: RTCDataChannel;
	let inputRef: HTMLInputElement | null = $state(null);

	async function initConnection() {
		generatedCode = await signal.generateCode();

		pc = new RTCPeerConnection({
			iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
		});

		dataChannel = pc.createDataChannel('fileTransfer', { ordered: true });
		dataChannel.onopen = () => (peerConnected = true);
		dataChannel.onclose = () => (peerConnected = false);

		pc.onicecandidate = (e) => {
			if (e.candidate) signal.emit('candidate', { code: generatedCode, candidate: e.candidate });
		};

		signal.emit('create-room', { code: generatedCode });

		signal.on('receiver-joined', async () => {
			const offer = await pc.createOffer();
			await pc.setLocalDescription(offer);
			signal.emit('offer', { code: generatedCode, offer });
		});

		signal.on('answer', (data: unknown) => {
			const answer = data as RTCSessionDescriptionInit;
			void pc.setRemoteDescription(new RTCSessionDescription(answer));
		});
		signal.on('candidate', (cand: unknown) => {
			const candidate = cand as RTCIceCandidateInit;
			void pc.addIceCandidate(new RTCIceCandidate(candidate));
		});

		signal.on('receiver-left', () => {
			alert('Receiver canceled the connection.');
			reset();
		});

		dataChannel.onclose = () => reset();

		pc.onconnectionstatechange = () => {
			if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
				reset();
			}
		};
	}

	async function handleSend() {
		if (file && dataChannel?.readyState === 'open') {
			const handleProgressUpdate = (bytesSent: number, totalBytes: number) => {
				let percentage = Math.round((bytesSent / totalBytes) * 100);
				progress = percentage > 100 ? 100 : percentage;

				if (progress === 100) {
					setTimeout(() => (progress = 0), 1000);
				}
			};

			try {
				await sendFileChunks(dataChannel, file, handleProgressUpdate);
				alert('Transfer complete!');
			} catch (error) {
				alert('Transfer interrupted: ' + error);
			}
		}
	}

	function reset() {
		pc?.close();
		dataChannel?.close();
		generatedCode = '';
		peerConnected = false;
		progress = 0;
		file = null;
	}

	onMount(async () => {
		try {
			const response = await fetch('https://meridite.onrender.com/alive');

			isServerActive = response.ok;
		} catch (error) {
			console.error('Error checking server status:', error);
			isServerActive = false;
		} finally {
			serverChecked = true;
		}
	});

	onDestroy(() => pc?.close());
</script>

<Header />
<div
	class="flex h-screen w-full flex-col items-center justify-center bg-white p-6 font-sans text-[#0a0a0a] selection:bg-[#0a0a0a] selection:text-white dark:bg-[#0a0a0a] dark:text-white dark:selection:bg-white dark:selection:text-[#0a0a0a]"
>
	<main class="relative z-10 w-full max-w-md space-y-16">
		{#if !serverChecked}
			<div
				class="flex h-64 items-center justify-center font-mono text-[10px] tracking-[0.3em] text-[#888] uppercase dark:text-[#aaa]"
			>
				Loading...
			</div>
		{:else if isServerActive}
			<div class="space-y-12">
				<div class="space-y-6 text-center">
					<a
						href={resolve('/')}
						class="inline-block text-[10px] font-bold tracking-[0.2em] text-[#888] uppercase transition-colors hover:text-[#0a0a0a] dark:hover:text-white"
					>
						← Back
					</a>
					<h2 class="text-4xl font-light tracking-tight text-[#0a0a0a] dark:text-white">
						Send File
					</h2>
					<p class="text-sm text-[#666] dark:text-[#aaa]">Upload the file here to send it.</p>
				</div>

				<div class="space-y-6">
					<button
						type="button"
						onclick={() => inputRef?.click()}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								inputRef?.click();
							}
						}}
						ondragover={(e) => {
							e.preventDefault();
							isDragging = true;
						}}
						ondragleave={() => {
							isDragging = false;
						}}
						ondrop={(e) => {
							e.preventDefault();
							isDragging = false;
							if (e.dataTransfer?.files?.[0]) {
								file = e.dataTransfer.files[0];
							}
						}}
						class="group flex w-full cursor-pointer flex-col items-center justify-center gap-4 border border-dashed p-12 transition-all {isDragging
							? 'border-[#0a0a0a] bg-black/5 dark:border-white dark:bg-white/5'
							: 'border-[#ccc] hover:border-[#0a0a0a] dark:border-[#333] dark:hover:border-white'}"
					>
						<Upload
							size={20}
							strokeWidth={1.5}
							class="text-[#888] transition-colors group-hover:text-[#0a0a0a] dark:group-hover:text-white"
						/>
						<div class="text-center">
							<p class="text-sm font-medium text-[#0a0a0a] dark:text-white">
								{file ? 'Overwrite selection' : 'Mount file for transfer'}
							</p>
							<p class="mt-2 text-[10px] tracking-[0.2em] text-[#888] uppercase dark:text-[#aaa]">
								Max allocation: ∞
							</p>
						</div>
					</button>

					<input
						bind:this={inputRef}
						type="file"
						class="hidden"
						onchange={(e) => {
							if (e.currentTarget.files?.[0]) file = e.currentTarget.files[0];
						}}
					/>

					{#if file}
						<div
							class="flex items-center justify-between border border-[#eaeaea] bg-white p-5 dark:border-[#2a2a2a] dark:bg-[#121212]"
						>
							<div class="min-w-0 flex-1">
								<p class="truncate font-mono text-sm dark:text-white">{file.name}</p>
								<p
									class="mt-1 font-mono text-[10px] tracking-[0.2em] text-[#888] uppercase dark:text-[#aaa]"
								>
									{(file.size / (1024 * 1024)).toFixed(2)} MB
								</p>
							</div>
							<button
								onclick={() => (file = null)}
								class="p-2 text-[10px] font-bold tracking-[0.2em] text-[#0a0a0a] uppercase transition-colors hover:text-red-600 dark:text-white dark:hover:text-red-400"
							>
								Drop
							</button>
						</div>
					{/if}
				</div>

				{#if generatedCode}
					<div
						class="space-y-4 border border-[#eaeaea] bg-white p-8 text-center dark:border-[#2a2a2a] dark:bg-[#121212]"
					>
						<div
							class="flex items-center justify-between border-b border-[#eaeaea] pb-4 dark:border-[#2a2a2a]"
						>
							<span
								class="text-[10px] font-bold tracking-[0.2em] text-[#888] uppercase dark:text-[#aaa]"
							>
								Session Handshake
							</span>
							<button
								onclick={() => navigator.clipboard.writeText(generatedCode)}
								class="text-[#888] transition-colors hover:text-[#0a0a0a] dark:hover:text-white"
							>
								<Copy size={16} strokeWidth={1.5} />
							</button>
						</div>
						<div class="pt-2 font-mono text-4xl tracking-[0.3em] text-[#0a0a0a] dark:text-white">
							{generatedCode}
						</div>
					</div>
				{/if}

				{#if file}
					<button
						onclick={!generatedCode ? initConnection : handleSend}
						disabled={!!generatedCode && !peerConnected}
						class="relative w-full bg-[#0a0a0a] py-6 text-[10px] font-bold tracking-[0.2em] text-white uppercase transition-all hover:bg-black disabled:cursor-not-allowed disabled:bg-[#f5f5f5] disabled:text-[#888] dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-[#eaeaea] dark:disabled:bg-[#1a1a1a] dark:disabled:text-[#555]"
					>
						{#if progress > 0}
							<div
								class="absolute inset-y-0 left-0 bg-black/10 transition-all duration-300 dark:bg-white/20"
								style="width: {progress}%"
							></div>
							<span class="relative z-10">Transmitting: {progress}%</span>
						{:else if !generatedCode}
							Generate Handshake
						{:else if peerConnected}
							Execute Transfer
						{:else}
							Awaiting Remote Peer...
						{/if}
					</button>
				{/if}
			</div>
		{:else}
			<div
				class="flex flex-col items-center justify-center space-y-6 py-12 text-center text-[#0a0a0a] dark:text-white"
			>
				<div class="font-mono text-5xl font-light">:)</div>
				<div>
					<h2 class="text-2xl font-light tracking-tight">Signal Server Offline</h2>
					<p class="mt-2 text-sm text-[#888] dark:text-[#aaa]">
						The infrastructure is currently cycling. Hold tight.
					</p>
				</div>
			</div>
		{/if}
	</main>
</div>
