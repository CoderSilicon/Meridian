import { io, type Socket } from 'socket.io-client';

/**
 * Thin wrapper around the signaling server.
 *
 * The signaling server ONLY introduces two peers to each other; it never sees
 * file data. The event names below are the server's public contract.
 */

export const SIGNALING_URL = 'https://meridite.onrender.com';

/** Readable code alphabet: no 0/O, 1/I/L confusion. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;

/** Generate a random, readable, 8-character room code. */
export function generateCode(): string {
	const bytes = new Uint8Array(CODE_LENGTH);
	crypto.getRandomValues(bytes);
	let code = '';
	for (let i = 0; i < CODE_LENGTH; i++) {
		code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
	}
	return code;
}

/** Normalize user-entered codes: uppercase, strip spaces/dashes, cap length. */
export function normalizeCode(raw: string): string {
	return raw
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, '')
		.slice(0, CODE_LENGTH);
}

/** Display form, e.g. "ABCD-1234". */
export function displayCode(code: string): string {
	const c = normalizeCode(code);
	return c.length > 4 ? `${c.slice(0, 4)}-${c.slice(4)}` : c;
}

export class Signaling {
	readonly socket: Socket;

	constructor(url: string = SIGNALING_URL) {
		this.socket = io(url, {
			transports: ['websocket', 'polling'],
			reconnection: true
		});
	}

	get connected(): boolean {
		return this.socket.connected;
	}

	onConnect(cb: () => void): void {
		this.socket.on('connect', cb);
	}

	onDisconnect(cb: (reason: string) => void): void {
		this.socket.on('disconnect', cb);
	}

	onConnectError(cb: (err: Error) => void): void {
		this.socket.on('connect_error', cb);
	}

	on(event: string, cb: (data: unknown) => void): void {
		this.socket.on(event, cb);
	}

	off(event: string, cb?: (data: unknown) => void): void {
		if (cb) this.socket.off(event, cb);
		else this.socket.off(event);
	}

	emit(event: string, data: unknown): void {
		this.socket.emit(event, data);
	}

	close(): void {
		this.socket.removeAllListeners();
		this.socket.close();
	}
}
