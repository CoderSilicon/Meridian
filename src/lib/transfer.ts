import { Crc32 } from './crc32';

/**
 * transfer — a robust, streaming, integrity-checked file transfer engine.
 *
 * Works over a single ordered + reliable `RTCDataChannel`. Control messages are
 * JSON strings; file bytes are raw `ArrayBuffer`s. Because the channel is
 * ordered and reliable, a `file-start` … binary … `file-end` sequence needs no
 * reassembly bookkeeping — but byte counts and a CRC-32 are verified anyway.
 *
 * HEAVY FILES
 *   • The sender **streams** `File` via `file.slice(...).arrayBuffer()`; it never
 *     reads the whole file into memory.
 *   • Chunk size adapts to the SCTP `maxMessageSize`, capped at 256 KiB.
 *   • A **prefetch** pipeline reads the next block while the current one drains.
 *   • **Backpressure**: pause when `bufferedAmount` is high, resume on
 *     `bufferedamountlow`, with a timeout recheck so it can't stall forever.
 *   • CRC-32 is computed incrementally on both ends; a `file-ack` round-trip
 *     confirms the receiver got every byte intact.
 *   • Cancellation via `AbortSignal` and a wire `cancel` message.
 *
 * The receiver emits callbacks; it does not own UI.
 */

export const PROTOCOL_VERSION = 1;

/** Never exceed the transport's real max, and keep a safety margin. */
const MAX_CHUNK = 256 * 1024;
const MIN_CHUNK = 16 * 1024;
/** Pause sending above this many buffered bytes. */
const HIGH_WATER = 8 * 1024 * 1024;
/** Resume threshold handed to the channel. */
const BUFFERED_AMOUNT_LOW = 256 * 1024;
/** Resume draining waits after this long even without an event. */
const DRAIN_RECHECK_MS = 250;
/** Max wait for the receiver to say it's ready. */
const READY_TIMEOUT_MS = 10_000;
/** Max wait for the final integrity ack. */
const ACK_TIMEOUT_MS = 15_000;

// ---------- control messages ----------

export type ControlMessage =
	| {
			v: number;
			type: 'file-start';
			id: string;
			name: string;
			size: number;
			mime: string;
			lastModified: number;
			chunkSize: number;
	  }
	| { v: number; type: 'file-end'; id: string; size: number; checksum: string }
	| { v: number; type: 'file-ready'; id: string }
	| { v: number; type: 'file-ack'; id: string; received: number; checksumOk: boolean }
	| { v: number; type: 'cancel'; id: string };

/** Robustly parse a control frame; returns null for anything unexpected. */
export function parseControl(data: string): ControlMessage | null {
	try {
		const msg = JSON.parse(data);
		if (!msg || typeof msg !== 'object') return null;
		if (typeof msg.type !== 'string') return null;
		if (msg.v !== PROTOCOL_VERSION) return null;
		return msg as ControlMessage;
	} catch {
		return null;
	}
}

function sendControl(channel: RTCDataChannel, msg: ControlMessage): void {
	if (channel.readyState === 'open') channel.send(JSON.stringify(msg));
}

// ---------- sizing ----------

/** Pick a safe chunk size for this channel. */
export function pickChunkSize(pc: RTCPeerConnection | null): number {
	const max = pc?.sctp?.maxMessageSize;
	const transportMax = typeof max === 'number' && Number.isFinite(max) && max > 0 ? max : 64 * 1024;
	const safe = Math.floor(transportMax * 0.75);
	return Math.max(MIN_CHUNK, Math.min(MAX_CHUNK, safe));
}

// ---------- progress ----------

export interface SendProgress {
	sent: number;
	total: number;
	percent: number;
	bytesPerSecond: number;
}

export interface ReceiveProgress {
	received: number;
	total: number;
	percent: number;
}

// ---------- sender ----------

export interface SendOptions {
	/** Abort sending; also emits `cancel` to the peer. */
	signal?: AbortSignal;
	onProgress?: (progress: SendProgress) => void;
}

export interface SendResult {
	id: string;
	total: number;
	checksum: string;
	/** True if the receiver confirmed matching byte count + CRC-32. */
	acknowledged: boolean;
}

/** Stream `file` across `channel`. Resolves once the peer acks integrity. */
export async function sendFile(
	channel: RTCDataChannel,
	file: File,
	pc: RTCPeerConnection | null,
	options: SendOptions = {}
): Promise<SendResult> {
	const { signal, onProgress } = options;
	const total = file.size;
	const id = makeId();
	const chunkSize = pickChunkSize(pc);
	const crc = new Crc32();

	let cancelled = false;
	let readyResolve!: () => void;
	let ackResolve!: (ack: { received: number; checksumOk: boolean } | null) => void;

	const ready = new Promise<void>((res) => (readyResolve = res));
	const acked = new Promise<{ received: number; checksumOk: boolean } | null>(
		(res) => (ackResolve = res)
	);

	const throwIfCancelled = () => {
		if (cancelled || signal?.aborted) throw new TransferCancelledError();
	};

	const onMessage = (event: MessageEvent) => {
		if (typeof event.data !== 'string') return;
		const msg = parseControl(event.data);
		if (!msg || msg.id !== id) return;
		if (msg.type === 'file-ready') readyResolve();
		else if (msg.type === 'file-ack')
			ackResolve({ received: msg.received, checksumOk: msg.checksumOk });
		else if (msg.type === 'cancel') cancel();
	};

	const cancel = () => {
		cancelled = true;
		readyResolve();
		ackResolve(null);
	};

	const onAbort = () => {
		cancel();
		sendControl(channel, { v: PROTOCOL_VERSION, type: 'cancel', id });
	};

	channel.addEventListener('message', onMessage);
	signal?.addEventListener('abort', onAbort);

	try {
		throwIfCancelled();

		// Configure backpressure once.
		if (channel.bufferedAmountLowThreshold !== BUFFERED_AMOUNT_LOW) {
			channel.bufferedAmountLowThreshold = BUFFERED_AMOUNT_LOW;
		}

		sendControl(channel, {
			v: PROTOCOL_VERSION,
			type: 'file-start',
			id,
			name: file.name || 'download',
			size: total,
			mime: file.type || 'application/octet-stream',
			lastModified: file.lastModified || Date.now(),
			chunkSize
		});

		// Wait (briefly) for the receiver to be ready, then stream anyway.
		await withTimeout(ready, READY_TIMEOUT_MS);
		throwIfCancelled();

		let offset = 0;
		let sent = 0;
		let windowStart = now();
		let windowBytes = 0;
		let bytesPerSecond = 0;

		// ---- streaming read with one-block prefetch ----
		let prefetch: Promise<ArrayBuffer> | null = total > 0 ? readBlock(file, 0, chunkSize) : null;

		while (prefetch) {
			const block = await prefetch;
			throwIfCancelled();

			const blockEnd = offset + block.byteLength;
			// Kick off reading the next block while we flush this one.
			prefetch = blockEnd < total ? readBlock(file, blockEnd, chunkSize) : null;

			if (block.byteLength > 0) {
				const bytes = new Uint8Array(block);
				crc.update(bytes);

				// The block is already ≤ chunkSize, but stay safe.
				for (let i = 0; i < bytes.length; i += chunkSize) {
					throwIfCancelled();
					await waitForDrain(channel, () => cancelled || !!signal?.aborted);

					const piece =
						i === 0 && bytes.length <= chunkSize ? block : bytes.slice(i, i + chunkSize).buffer;

					channel.send(piece);
					sent += piece.byteLength;
					windowBytes += piece.byteLength;

					const t = now();
					const elapsed = t - windowStart;
					if (elapsed >= 200) {
						bytesPerSecond = (windowBytes / elapsed) * 1000;
						windowStart = t;
						windowBytes = 0;
					}

					onProgress?.({
						sent,
						total,
						percent: total > 0 ? Math.min(100, (sent / total) * 100) : 100,
						bytesPerSecond
					});
				}
			}

			offset = blockEnd;
		}

		throwIfCancelled();

		// Final progress tick (covers empty files too).
		onProgress?.({
			sent,
			total,
			percent: 100,
			bytesPerSecond
		});

		const checksum = crc.hex();
		sendControl(channel, { v: PROTOCOL_VERSION, type: 'file-end', id, size: total, checksum });

		// Confirm the receiver verified everything.
		const ack = await withTimeout(acked, ACK_TIMEOUT_MS, null);
		const acknowledged = !!ack && ack.checksumOk && ack.received === total;

		return { id, total, checksum, acknowledged };
	} catch (error) {
		if (cancelled || signal?.aborted) throw new TransferCancelledError();
		sendControl(channel, { v: PROTOCOL_VERSION, type: 'cancel', id });
		throw error;
	} finally {
		channel.removeEventListener('message', onMessage);
		signal?.removeEventListener('abort', onAbort);
	}
}

/** Read exactly `[start, start+size)`; short reads at EOF are handled. */
async function readBlock(file: File, start: number, size: number): Promise<ArrayBuffer> {
	const end = Math.min(file.size, start + size);
	const blob = file.slice(start, end);
	return blob.arrayBuffer();
}

/** Backpressure: resolve when the buffer has drained below the high-water mark. */
async function waitForDrain(channel: RTCDataChannel, isCancelled: () => boolean): Promise<void> {
	while (channel.bufferedAmount >= HIGH_WATER) {
		if (isCancelled() || channel.readyState !== 'open') throw new TransferCancelledError();
		await new Promise<void>((resolve) => {
			let done = false;
			const finish = () => {
				if (done) return;
				done = true;
				clearTimeout(timer);
				channel.removeEventListener('bufferedamountlow', finish);
				resolve();
			};
			const timer = setTimeout(finish, DRAIN_RECHECK_MS);
			// `bufferedAmountLowThreshold` is configured on the channel.
			channel.addEventListener('bufferedamountlow', finish);
		});
	}
}

// ---------- receiver ----------

export interface IncomingFile {
	id: string;
	name: string;
	size: number;
	mime: string;
	lastModified: number;
}

export interface ReceiveResult extends IncomingFile {
	blob: Blob;
	received: number;
	checksum: string;
	/** True if byte count AND CRC-32 matched. */
	verified: boolean;
}

export interface ReceiverHandlers {
	onStart?: (file: IncomingFile) => void;
	onProgress?: (progress: ReceiveProgress) => void;
	onComplete?: (result: ReceiveResult) => void;
	onCancel?: () => void;
	onError?: (error: unknown) => void;
}

/** Event-driven receiver. Feed it every channel message. */
export class FileReceiver {
	#channel: RTCDataChannel;
	#handlers: ReceiverHandlers;

	#active: IncomingFile | null = null;
	#parts: Uint8Array<ArrayBuffer>[] = [];
	#received = 0;
	#crc = new Crc32();

	constructor(channel: RTCDataChannel, handlers: ReceiverHandlers = {}) {
		this.#channel = channel;
		this.#handlers = handlers;
	}

	get receiving(): boolean {
		return this.#active !== null;
	}

	async handle(data: string | ArrayBuffer | Blob): Promise<void> {
		try {
			if (typeof data === 'string') {
				this.#handleControl(data);
				return;
			}

			const buffer = data instanceof Blob ? await data.arrayBuffer() : (data as ArrayBuffer);
			this.#handleBinary(buffer);
		} catch (error) {
			this.#handlers.onError?.(error);
		}
	}

	/** Cancel an in-progress receive and tell the sender. */
	cancel(): void {
		const active = this.#active;
		this.#reset();
		if (active) sendControl(this.#channel, { v: PROTOCOL_VERSION, type: 'cancel', id: active.id });
		this.#handlers.onCancel?.();
	}

	#handleControl(raw: string): void {
		const msg = parseControl(raw);
		if (!msg) return; // ignore unknown / malformed frames

		switch (msg.type) {
			case 'file-start': {
				this.#reset();
				this.#active = {
					id: msg.id,
					name: sanitizeFileName(msg.name),
					size: msg.size,
					mime: msg.mime || 'application/octet-stream',
					lastModified: msg.lastModified
				};
				sendControl(this.#channel, { v: PROTOCOL_VERSION, type: 'file-ready', id: msg.id });
				this.#handlers.onStart?.(this.#active);
				break;
			}

			case 'file-end': {
				if (!this.#active || this.#active.id !== msg.id) return;
				const meta = this.#active;
				const received = this.#received;
				const computed = this.#crc.hex();
				const verified =
					received === meta.size && received === msg.size && computed === msg.checksum;

				const blob = new Blob(this.#parts, { type: meta.mime });
				const result: ReceiveResult = {
					...meta,
					blob,
					received,
					checksum: computed,
					verified
				};

				sendControl(this.#channel, {
					v: PROTOCOL_VERSION,
					type: 'file-ack',
					id: msg.id,
					received,
					checksumOk: verified
				});

				this.#handlers.onProgress?.({ received, total: meta.size, percent: 100 });

				this.#reset();
				this.#handlers.onComplete?.(result);
				break;
			}

			case 'cancel': {
				this.#reset();
				this.#handlers.onCancel?.();
				break;
			}
		}
	}

	#handleBinary(buffer: ArrayBuffer): void {
		if (!this.#active) return; // stray bytes outside a transfer
		const bytes = new Uint8Array(buffer);
		if (bytes.length === 0) return;

		// Copy defensively; never retain a view onto a reused buffer.
		const copy = bytes.slice();
		this.#parts.push(copy);
		this.#received += copy.byteLength;
		this.#crc.update(copy);

		this.#handlers.onProgress?.({
			received: this.#received,
			total: this.#active.size,
			percent:
				this.#active.size > 0 ? Math.min(100, (this.#received / this.#active.size) * 100) : 100
		});
	}

	#reset(): void {
		this.#active = null;
		this.#parts = [];
		this.#received = 0;
		this.#crc.reset();
	}
}

// ---------- helpers ----------

export class TransferCancelledError extends Error {
	constructor() {
		super('Transfer cancelled');
		this.name = 'TransferCancelledError';
	}
}

function makeId(): string {
	const bytes = new Uint8Array(8);
	crypto.getRandomValues(bytes);
	return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function now(): number {
	return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null>;
function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T | null): Promise<T | null>;
function withTimeout<T>(
	promise: Promise<T>,
	ms: number,
	fallback: T | null = null
): Promise<T | null> {
	return new Promise((resolve) => {
		const timer = setTimeout(() => resolve(fallback), ms);
		promise.then(
			(value) => {
				clearTimeout(timer);
				resolve(value);
			},
			() => {
				clearTimeout(timer);
				resolve(fallback);
			}
		);
	});
}

/** Make a received name safe: no path traversal, no control chars. */
function sanitizeFileName(name: string): string {
	const cleaned = (name || 'download')
		// strip control chars + characters illegal on common filesystems
		// eslint-disable-next-line no-control-regex
		.replace(/[\u0000-\u001f<>:"/\\|?*]/g, '_')
		.replace(/^\.+/, '')
		.trim();
	return cleaned.slice(0, 255) || 'download';
}
