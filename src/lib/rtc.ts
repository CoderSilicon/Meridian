import type { Signaling } from './signaling';

/**
 * Peer — a tiny, well-behaved wrapper around RTCPeerConnection.
 *
 * Handles the WebRTC signaling dance over `Signaling`, a classic trickle-ICE
 * **candidate queue** (candidates that arrive before the remote description is
 * set are buffered, not dropped), connection-state reporting, and one `close`.
 *
 * No file data flows through `Signaling`; only SDP + ICE.
 */

export const ICE_SERVERS: RTCIceServer[] = [
	{ urls: 'stun:stun.l.google.com:19302' },
	{ urls: 'stun:stun.cloudflare.com:3478' }
];

export type PeerStatus = 'connecting' | 'connected' | 'disconnected' | 'failed';

export interface PeerHandlers {
	onChannelOpen?: () => void;
	onChannelClose?: () => void;
	onMessage?: (data: string | ArrayBuffer) => void;
	onStatus?: (status: PeerStatus) => void;
	onError?: (error: unknown) => void;
}

const CHANNEL_NAME = 'file';
/** Stop flooding the send buffer; resume when it drains. */
export const BUFFERED_AMOUNT_LOW = 256 * 1024;

export class Peer {
	readonly pc: RTCPeerConnection;
	channel: RTCDataChannel | null = null;

	#signaling: Signaling;
	#code: string;
	#handlers: PeerHandlers;
	#role: 'sender' | 'receiver';

	#pendingCandidates: RTCIceCandidateInit[] = [];
	#remoteReady = false;
	#closed = false;
	#restarted = false;

	#onCandidate = (raw: unknown) => void this.#addCandidate(raw);
	#onReceiverJoined = () => void this.#makeOffer();
	#onOffer = (raw: unknown) => void this.#answerOffer(raw);
	#onAnswer = (raw: unknown) => void this.#acceptAnswer(raw);
	#onRoomNotFound = (raw: unknown) => this.#emitRoomError('room-not-found', raw);
	#onRoomFull = (raw: unknown) => this.#emitRoomError('room-full', raw);

	private constructor(
		signaling: Signaling,
		code: string,
		handlers: PeerHandlers,
		role: 'sender' | 'receiver'
	) {
		this.#signaling = signaling;
		this.#code = code;
		this.#handlers = handlers;
		this.#role = role;

		this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
		this.pc.onicecandidate = (event) => {
			if (event.candidate) {
				this.#signaling.emit('candidate', {
					code: this.#code,
					candidate: event.candidate.toJSON()
				});
			}
		};
		this.pc.onicecandidateerror = () => {
			/* individual STUN failures are non-fatal */
		};
		this.pc.onconnectionstatechange = () => this.#reportState();

		// ICE candidates can arrive at any time, including before the remote
		// description is known — queue them.
		this.#signaling.on('candidate', this.#onCandidate);
	}

	/** Create the sending peer: creates a room, makes the offer when a receiver joins. */
	static sender(signaling: Signaling, code: string, handlers: PeerHandlers): Peer {
		const peer = new Peer(signaling, code, handlers, 'sender');
		const channel = peer.pc.createDataChannel(CHANNEL_NAME, { ordered: true });
		peer.#attachChannel(channel);
		peer.#signaling.on('receiver-joined', peer.#onReceiverJoined);
		peer.#signaling.on('answer', peer.#onAnswer);
		peer.#signaling.emit('create-room', { code });
		peer.#handlers.onStatus?.('connecting');
		return peer;
	}

	/** Create the receiving peer: joins a room, answers the sender's offer. */
	static receiver(signaling: Signaling, code: string, handlers: PeerHandlers): Peer {
		const peer = new Peer(signaling, code, handlers, 'receiver');
		peer.pc.ondatachannel = (event) => peer.#attachChannel(event.channel);
		peer.#signaling.on('offer', peer.#onOffer);
		peer.#signaling.on('room-not-found', peer.#onRoomNotFound);
		peer.#signaling.on('room-full', peer.#onRoomFull);
		peer.#signaling.emit('join-room', { code });
		peer.#handlers.onStatus?.('connecting');
		return peer;
	}

	get role(): 'sender' | 'receiver' {
		return this.#role;
	}

	get connected(): boolean {
		return this.channel?.readyState === 'open';
	}

	send(data: string | ArrayBuffer): void {
		if (this.channel?.readyState !== 'open') return;
		if (typeof data === 'string') this.channel.send(data);
		else this.channel.send(data);
	}

	close(): void {
		if (this.#closed) return;
		this.#closed = true;

		if (this.#role === 'receiver' && this.#code) {
			this.#signaling.emit('leave-room', { code: this.#code });
		}

		this.#signaling.off('candidate', this.#onCandidate);
		this.#signaling.off('receiver-joined', this.#onReceiverJoined);
		this.#signaling.off('offer', this.#onOffer);
		this.#signaling.off('answer', this.#onAnswer);
		this.#signaling.off('room-not-found', this.#onRoomNotFound);
		this.#signaling.off('room-full', this.#onRoomFull);

		try {
			this.channel?.close();
		} catch {
			/* already closed */
		}
		try {
			this.pc.close();
		} catch {
			/* already closed */
		}
		this.channel = null;
		this.#pendingCandidates = [];
	}

	// ---- internals ----

	#attachChannel(channel: RTCDataChannel): void {
		this.channel = channel;
		channel.binaryType = 'arraybuffer';
		channel.bufferedAmountLowThreshold = BUFFERED_AMOUNT_LOW;
		channel.onopen = () => this.#handlers.onChannelOpen?.();
		channel.onclose = () => this.#handlers.onChannelClose?.();
		channel.onerror = (event) => this.#handlers.onError?.(event);
		channel.onmessage = (event: MessageEvent) => {
			const data = event.data;
			if (typeof data === 'string' || data instanceof ArrayBuffer) {
				this.#handlers.onMessage?.(data);
			} else if (data instanceof Blob) {
				// Defensive: binaryType should be 'arraybuffer', but never crash.
				void data.arrayBuffer().then((buf) => this.#handlers.onMessage?.(buf));
			}
		};
	}

	async #makeOffer(): Promise<void> {
		if (this.#closed) return;
		try {
			const offer = await this.pc.createOffer();
			await this.pc.setLocalDescription(offer);
			this.#signaling.emit('offer', { code: this.#code, offer: this.pc.localDescription });
		} catch (error) {
			this.#handlers.onError?.(error);
		}
	}

	async #answerOffer(raw: unknown): Promise<void> {
		if (this.#closed) return;
		try {
			const description = extractDescription(raw, 'offer');
			if (!description) return;
			await this.pc.setRemoteDescription(description);
			await this.#flushCandidates();
			const answer = await this.pc.createAnswer();
			await this.pc.setLocalDescription(answer);
			this.#signaling.emit('answer', { code: this.#code, answer: this.pc.localDescription });
		} catch (error) {
			this.#handlers.onError?.(error);
		}
	}

	async #acceptAnswer(raw: unknown): Promise<void> {
		if (this.#closed) return;
		try {
			const description = extractDescription(raw, 'answer');
			if (!description) return;
			await this.pc.setRemoteDescription(description);
			await this.#flushCandidates();
		} catch (error) {
			this.#handlers.onError?.(error);
		}
	}

	#emitRoomError(kind: 'room-not-found' | 'room-full', raw: unknown): void {
		const code = (raw as { code?: string } | null)?.code;
		this.#handlers.onError?.(new RoomError(kind, code));
	}

	async #addCandidate(raw: unknown): Promise<void> {
		if (this.#closed) return;
		const init = extractCandidate(raw);
		if (!init) return; // end-of-candidates / empty

		if (!this.#remoteReady || !this.pc.remoteDescription) {
			this.#pendingCandidates.push(init);
			return;
		}
		try {
			await this.pc.addIceCandidate(new RTCIceCandidate(init));
		} catch {
			/* candidate raced with teardown; ignore */
		}
	}

	async #flushCandidates(): Promise<void> {
		this.#remoteReady = true;
		const pending = this.#pendingCandidates;
		this.#pendingCandidates = [];
		for (const init of pending) {
			if (this.#closed) return;
			try {
				await this.pc.addIceCandidate(new RTCIceCandidate(init));
			} catch {
				/* ignore */
			}
		}
	}

	#reportState(): void {
		if (this.#closed) return;
		switch (this.pc.connectionState) {
			case 'connected':
				this.#restarted = false;
				this.#handlers.onStatus?.('connected');
				break;
			case 'disconnected':
				this.#handlers.onStatus?.('disconnected');
				break;
			case 'failed':
				if (!this.#restarted && typeof this.pc.restartIce === 'function') {
					this.#restarted = true;
					try {
						this.pc.restartIce();
						this.#handlers.onStatus?.('connecting');
						return;
					} catch {
						/* fall through */
					}
				}
				this.#handlers.onStatus?.('failed');
				break;
		}
	}
}

/** A room can't be used: it doesn't exist, or it's already full. */
export class RoomError extends Error {
	constructor(
		readonly kind: 'room-not-found' | 'room-full',
		readonly code?: string
	) {
		super(
			kind === 'room-full'
				? 'That code is already in use. Ask for a fresh code.'
				: 'That code isn’t active. Check it and try again.'
		);
		this.name = 'RoomError';
	}
}

/** Accept `{...}` RTCSessionDescriptionInit, `{offer}`/`{answer}` wrappers, or bare SDP strings. */
function extractDescription(
	raw: unknown,
	type: 'offer' | 'answer'
): RTCSessionDescriptionInit | null {
	if (!raw) return null;
	if (typeof raw === 'string') return { type, sdp: raw };
	if (typeof raw !== 'object') return null;

	const obj = raw as Record<string, unknown>;
	const inner =
		(obj.offer as Record<string, unknown> | undefined) ??
		(obj.answer as Record<string, unknown> | undefined) ??
		obj;

	if (typeof inner === 'string') return { type, sdp: inner };
	const sdp = inner.sdp;
	if (typeof sdp !== 'string') return null;
	return { type: (inner.type as RTCSdpType) ?? type, sdp };
}

/** Accept RTCIceCandidateInit, `{candidate}` wrappers, or bare candidate strings. */
function extractCandidate(raw: unknown): RTCIceCandidateInit | null {
	if (!raw) return null;
	if (typeof raw === 'string') return raw ? { candidate: raw } : null;
	if (typeof raw !== 'object') return null;

	const obj = raw as Record<string, unknown>;
	const inner =
		obj.candidate && typeof obj.candidate === 'object'
			? (obj.candidate as Record<string, unknown>)
			: obj;

	if (typeof inner === 'string') return inner ? { candidate: inner } : null;

	const candidate = inner.candidate;
	if (typeof candidate !== 'string' || candidate === '') return null; // end-of-candidates

	return {
		candidate,
		sdpMid: (inner.sdpMid as string | null) ?? null,
		sdpMLineIndex: (inner.sdpMLineIndex as number | null) ?? null,
		usernameFragment: (inner.usernameFragment as string | null | undefined) ?? undefined
	};
}
