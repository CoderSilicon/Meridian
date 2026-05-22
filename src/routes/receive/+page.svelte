<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { resolve } from '$app/paths';
	import { signal } from '$lib/socket';
	import Header from '$lib/components/header.svelte';

	let isServerActive = $state(false);
	let serverChecked = $state(false);
	let handshakeId = $state('');
	let isConnected = $state(false);
	let status = $state('Ready for handshake');
	let progress = $state(0);

	let pc: RTCPeerConnection;
	let receivedChunks: ArrayBuffer[] = [];
	let fileMeta: { name: string; size: number } | null = null;
	let bytesReceived = 0;

	function connectToPeer() {
		const code = handshakeId.toUpperCase();
		pc = new RTCPeerConnection({
			iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
		});

		pc.onicecandidate = (e) => {
			if (e.candidate) signal.emit('candidate', { code, candidate: e.candidate });
		};

		pc.ondatachannel = (event) => {
			const channel = event.channel;
			channel.onopen = () => {
				isConnected = true;
				status = 'Connected! Awaiting payload...';
			};

			channel.onmessage = (e) => {
				if (typeof e.data === 'string') {
					const msg = JSON.parse(e.data);
					if (msg.type === 'metadata') fileMeta = msg;
					if (msg.type === 'eof') downloadFile();
				} else {
					receivedChunks.push(e.data);
					bytesReceived += e.data.byteLength;
					if (fileMeta) progress = Math.round((bytesReceived / fileMeta.size) * 100);
				}
			};
		};

		signal.emit('join-room', { code });

		signal.on('offer', async (data: { sdp: string }) => {
			const offer = new RTCSessionDescription({
				type: 'offer',
				sdp: data.sdp
			}); // Cast inside the block
			await pc.setRemoteDescription(new RTCSessionDescription(offer));
			const answer = await pc.createAnswer();
			await pc.setLocalDescription(answer);
			signal.emit('answer', { code, answer });
		});

		signal.on('candidate', (cand: unknown) => {
			const candidate = cand as RTCIceCandidateInit;
			void pc.addIceCandidate(new RTCIceCandidate(candidate));
		});
	}

	function downloadFile() {
		const blob = new Blob(receivedChunks);
		const url = URL.createObjectURL(blob);
		const a = document.createElement('a');
		a.href = url;
		a.download = fileMeta?.name || 'meridian_transfer';
		a.click();
		status = 'Payload Acquired.';
	}

	function reset() {
		if (handshakeId) signal.emit('leave-room', { code: handshakeId });
		pc?.close();
		isConnected = false;
		handshakeId = '';
		status = 'Connection Severed.';
		progress = 0;
		receivedChunks = [];
		bytesReceived = 0;
	}

	onMount(async () => {
		try {
			const response = await fetch('https://meridite.onrender.com/alive');
			isServerActive = response.status === 200;
		} catch {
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
				Probing Network...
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
						Inbound Link
					</h2>
					<p class="text-sm text-[#666] dark:text-[#aaa]">
						Provide the session handshake code to intercept payload.
					</p>
				</div>

				<div class="space-y-8">
					<input
						type="text"
						bind:value={handshakeId}
						disabled={isConnected}
						placeholder="ENTER IDENTIFIER"
						class="w-full border-b-2 border-[#eaeaea] bg-transparent py-4 text-center font-mono text-2xl tracking-[0.4em] text-[#0a0a0a] transition-colors placeholder:text-[#ccc] focus:border-[#0a0a0a] focus:outline-none disabled:opacity-50 dark:border-[#2a2a2a] dark:text-white dark:placeholder:text-[#444] dark:focus:border-white"
					/>

					{#if isConnected}
						<div class="flex gap-4">
							<button
								disabled
								class="relative w-full bg-[#f5f5f5] py-6 text-[10px] font-bold tracking-[0.2em] text-[#0a0a0a] uppercase dark:bg-[#1a1a1a] dark:text-white"
							>
								<div
									class="absolute inset-y-0 left-0 bg-[#eaeaea] transition-all duration-300 dark:bg-[#2a2a2a]"
									style="width: {progress}%"
								></div>
								<span class="relative z-10">Receiving: {progress}%</span>
							</button>
							<button
								onclick={reset}
								class="w-1/3 border border-[#eaeaea] bg-white py-6 text-[10px] font-bold tracking-[0.2em] text-[#0a0a0a] uppercase transition-colors hover:border-[#0a0a0a] dark:border-[#2a2a2a] dark:bg-[#121212] dark:text-white dark:hover:border-white"
							>
								Server
							</button>
						</div>
					{:else}
						<button
							onclick={connectToPeer}
							disabled={!handshakeId}
							class="w-full bg-[#0a0a0a] py-6 text-[10px] font-bold tracking-[0.2em] text-white uppercase transition-all hover:bg-black disabled:cursor-not-allowed disabled:bg-[#f5f5f5] disabled:text-[#888] dark:bg-white dark:text-[#0a0a0a] dark:hover:bg-[#eaeaea] dark:disabled:bg-[#1a1a1a] dark:disabled:text-[#555]"
						>
							Establish Connection
						</button>
					{/if}
				</div>

				<div
					class="border-t border-[#eaeaea] pt-8 text-center font-mono text-[10px] font-bold tracking-[0.25em] text-[#888] uppercase dark:border-[#2a2a2a] dark:text-[#aaa]"
				>
					{status}
				</div>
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
