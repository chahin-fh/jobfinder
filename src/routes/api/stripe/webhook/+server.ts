import { env } from '$env/dynamic/private';
import { json, type RequestEvent } from '@sveltejs/kit';
import { paymentsEnabled, serviceClient } from '$lib/server/payments';
import { verifyStripeSignature } from '$lib/server/stripe-signature';

/** Stripe tells us here that money actually arrived. */
export async function POST(event: RequestEvent) {
	if (!paymentsEnabled()) return json({ error: 'Not configured' }, { status: 503 });

	const payload = await event.request.text();
	const signature = event.request.headers.get('stripe-signature');
	if (!(await verifyStripeSignature(payload, signature, env.STRIPE_WEBHOOK_SECRET!))) {
		return json({ error: 'Bad signature' }, { status: 400 });
	}

	const { type, data } = JSON.parse(payload);
	const session = data?.object;
	const paid =
		(type === 'checkout.session.completed' ||
			type === 'checkout.session.async_payment_succeeded') &&
		session?.payment_status === 'paid';

	if (paid && session.metadata?.payment_id) {
		const { error } = await serviceClient()
			.from('payments')
			.update({
				status: 'held',
				stripe_payment_intent: session.payment_intent,
				updated_at: new Date().toISOString()
			})
			.eq('id', session.metadata.payment_id)
			.eq('status', 'pending')
			.eq('amount_cents', session.amount_total);
		// A non-2xx answer makes Stripe retry.
		if (error) return json({ error: error.message }, { status: 500 });
	}

	return json({ received: true });
}
