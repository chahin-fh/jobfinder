import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';
import { payoutReady, paymentsEnabled, serviceClient, stripe } from '$lib/server/payments';

export async function GET(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	if (!paymentsEnabled()) return json({ enabled: false });

	try {
		const { ready } = await payoutReady(serviceClient(), auth.user.id);
		return json({ enabled: true, ready });
	} catch {
		return json({ enabled: true, ready: false });
	}
}

/** Returns a Stripe-hosted onboarding link; bank details never touch this app. */
export async function POST(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	if (!paymentsEnabled()) return json({ error: 'Payments are not set up' }, { status: 503 });
	const admin = serviceClient();

	try {
		let { accountId } = await payoutReady(admin, auth.user.id);
		if (!accountId) {
			const account = await stripe(
				'accounts',
				{ type: 'express', 'capabilities[transfers][requested]': 'true' },
				`account-${auth.user.id}`
			);
			accountId = account.id as string;
			const { error } = await admin
				.from('payout_accounts')
				.upsert({ user_id: auth.user.id, stripe_account_id: accountId });
			if (error) throw new Error(error.message);
		}

		const profile = `${event.url.origin}/profile`;
		const link = await stripe('account_links', {
			account: accountId,
			type: 'account_onboarding',
			refresh_url: profile,
			return_url: profile
		});
		return json({ url: link.url });
	} catch (err) {
		return json({ error: err instanceof Error ? err.message : 'Stripe error' }, { status: 502 });
	}
}
