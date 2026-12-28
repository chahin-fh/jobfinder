/** Hex HMAC-SHA256 using Web Crypto, available in Node and at the edge. */
export async function hmacHex(secret: string, message: string): Promise<string> {
	const encoder = new TextEncoder();
	const key = await crypto.subtle.importKey(
		'raw',
		encoder.encode(secret),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const mac = await crypto.subtle.sign('HMAC', key, encoder.encode(message));
	return Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compares without stopping at the first difference. */
function sameText(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}

/** Checks Stripe's `Stripe-Signature` header against the raw request body. */
export async function verifyStripeSignature(
	payload: string,
	header: string | null,
	secret: string,
	nowSeconds: number = Math.floor(Date.now() / 1000)
): Promise<boolean> {
	if (!header || !secret) return false;

	let timestamp = '';
	const signatures: string[] = [];
	for (const part of header.split(',')) {
		const [key, value] = part.split('=');
		if (key === 't') timestamp = value;
		if (key === 'v1' && value) signatures.push(value);
	}

	// Old signatures are rejected so a captured request can't be replayed later.
	if (!timestamp || Math.abs(nowSeconds - Number(timestamp)) > 300) return false;

	const expected = await hmacHex(secret, `${timestamp}.${payload}`);
	return signatures.some((signature) => sameText(signature, expected));
}

/** Whole cents for a two-decimal currency. */
export function toCents(amount: number): number {
	return Math.round(amount * 100);
}

/** Platform fee, clamped to 0-30% so a typo in the setting can't take everything. */
export function feeCents(amountCents: number, percent: number): number {
	const safe = Number.isFinite(percent) ? Math.min(30, Math.max(0, percent)) : 0;
	return Math.round((amountCents * safe) / 100);
}
