/**
 * Combines the server's message list with what is on screen. Server rows win;
 * local bubbles that aren't stored yet (`pending-…` / `failed-…`) and rows that
 * arrived after the request was made are kept.
 */
export function mergeMessages<T extends { id: string; text: string; timestamp: Date }>(
	local: T[],
	server: T[]
): T[] {
	const known = new Set(server.map((m) => m.id));
	const extras = local.filter((m) => {
		if (known.has(m.id)) return false;
		if (!m.id.startsWith('pending-')) return true;
		// The stored copy of an in-flight message may already be in the response.
		return !server.some(
			(s) => s.text === m.text && Math.abs(s.timestamp.getTime() - m.timestamp.getTime()) < 15_000
		);
	});
	return [...server, ...extras].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
}
