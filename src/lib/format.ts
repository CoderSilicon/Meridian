/** Human-readable byte size, e.g. 1536 -> "1.5 KB". */
export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';

	const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
	const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
	const value = bytes / Math.pow(1024, exponent);
	const digits = exponent === 0 ? 0 : value >= 100 ? 0 : value >= 10 ? 1 : 2;

	return `${value.toFixed(digits)} ${units[exponent]}`;
}

/** Human-readable transfer speed, e.g. 1048576 -> "1.00 MB/s". */
export function formatSpeed(bytesPerSecond: number): string {
	if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '';
	return `${formatBytes(bytesPerSecond)}/s`;
}

/** Clamp a percentage to a safe 0–100 integer. */
export function clampPercent(value: number): number {
	if (!Number.isFinite(value)) return 0;
	return Math.max(0, Math.min(100, Math.round(value)));
}
