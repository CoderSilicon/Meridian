/**
 * Incremental CRC-32 (ISO 3309 / ITU-T V.42, polynomial 0xEDB88320).
 *
 * Fast, table-driven, streaming. Used to verify that every byte of a file
 * arrived intact on the other end of the data channel. Not a cryptographic
 * checksum — it detects corruption, not adversarial tampering.
 */

let table: Uint32Array | null = null;

function getTable(): Uint32Array {
	if (table) return table;
	const t = new Uint32Array(256);
	for (let n = 0; n < 256; n++) {
		let c = n;
		for (let k = 0; k < 8; k++) {
			c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		}
		t[n] = c >>> 0;
	}
	table = t;
	return t;
}

export class Crc32 {
	#crc = 0xffffffff;

	/** Feed the next bytes. Order matters; feed every byte exactly once. */
	update(bytes: Uint8Array): void {
		const t = getTable();
		let crc = this.#crc;
		for (let i = 0; i < bytes.length; i++) {
			crc = t[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
		}
		this.#crc = crc >>> 0;
	}

	/** Unsigned 32-bit digest. */
	digest(): number {
		return (this.#crc ^ 0xffffffff) >>> 0;
	}

	/** 8-char lowercase hex digest. */
	hex(): string {
		return this.digest().toString(16).padStart(8, '0');
	}

	reset(): void {
		this.#crc = 0xffffffff;
	}
}
