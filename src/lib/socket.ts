import { io } from 'socket.io-client';

const socket = io('https://meridite.onrender.com'); // Point to your server

class Signal {
	generateCode = async (): Promise<string> => {
		// 1. Capture high-precision time + random salt
		const time = Date.now().toString();
		const perf = performance.now().toString();
		const salt = Math.random().toString(36);
		const input = `${time}-${perf}-${salt}`;

		// 2. Generate SHA-256 Hash
		const msgUint8 = new TextEncoder().encode(input);
		const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8);
		const hashArray = Array.from(new Uint8Array(hashBuffer));
		const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

		// 3. Extract the first 8 hex digits
		// Since SHA-256 entropy is uniformly distributed, the first 8 chars are perfectly fine.
		return hashHex.substring(0, 8).toUpperCase();
	};

	emit<T>(eventName: string, code: T): void {
		socket.emit(eventName, code);
	}

	on<T>(eventName: string, callback: (code: T) => void): void {
		socket.on(eventName, callback);
	}

	off(eventName: string): void {
		socket.off(eventName);
	}

	disconnect(): void {
		socket.disconnect();
	}
}

export const signal = new Signal();
