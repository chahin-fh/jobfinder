import { describe, expect, it } from 'vitest';
import { feeCents, hmacHex, toCents, verifyStripeSignature } from './stripe-signature';

const sign = async (body: string, t: number, secret = 'whsec_test') =>
	`t=${t},v1=${await hmacHex(secret, `${t}.${body}`)}`;

describe('verifyStripeSignature', () => {
	it('accepts a fresh, correct signature', async () => {
		const header = await sign('{}', 1000);
		expect(await verifyStripeSignature('{}', header, 'whsec_test', 1010)).toBe(true);
	});

	it('rejects a changed body, wrong secret, old timestamp or missing header', async () => {
		const check = (body: string, header: string | null, now = 1000) =>
			verifyStripeSignature(body, header, 'whsec_test', now);
		expect(await check('{"a":1}', await sign('{}', 1000))).toBe(false);
		expect(await check('{}', await sign('{}', 1000, 'other'))).toBe(false);
		expect(await check('{}', await sign('{}', 1000), 2000)).toBe(false);
		expect(await check('{}', null)).toBe(false);
	});
});

describe('money', () => {
	it('converts to cents without float drift', () => {
		expect(toCents(19.99)).toBe(1999);
	});

	it('clamps the platform fee', () => {
		expect(feeCents(10_000, 10)).toBe(1000);
		expect(feeCents(10_000, 500)).toBe(3000);
		expect(feeCents(10_000, NaN)).toBe(0);
	});
});
