import { env } from '$env/dynamic/private';
import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';
import { loadMatchForUser, roleInMatch } from '$lib/server/matches';
import { payoutReady, paymentsEnabled, serviceClient, stripe } from '$lib/server/payments';
import { feeCents, toCents } from '$lib/server/stripe-signature';

const CURRENCIES = ['USD', 'EUR', 'GBP'];

export async function GET(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	const { supabase, user } = auth;
	if (!paymentsEnabled()) return json({ enabled: false });

	const match = await loadMatchForUser(supabase, event.params.id, user.id);
	if (!match) return json({ error: 'Match not found' }, { status: 404 });

	const { data: payment } = await supabase
		.from('payments')
		.select('status, amount_cents, currency')
		.eq('match_id', match.id)
		.neq('status', 'refunded')
		.maybeSingle();

	let payeeReady = false;
	try {
		payeeReady = (await payoutReady(serviceClient(), match.freelancer_id)).ready;
	} catch {
		/* shown as not ready */
	}

	return json({
		enabled: true,
		role: roleInMatch(match, user.id),
		payment: payment ?? null,
		payeeReady
	});
}

/** `{ action: 'pay' }` starts Checkout; `{ action: 'release' }` pays the freelancer. */
export async function POST(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	const { supabase, user } = auth;
	if (!paymentsEnabled()) return json({ error: 'Payments are not set up' }, { status: 503 });

	const match = await loadMatchForUser(supabase, event.params.id, user.id);
	if (!match) return json({ error: 'Match not found' }, { status: 404 });
	if (match.client_id !== user.id) {
		return json({ error: 'Only the client can pay or release' }, { status: 403 });
	}

	const body = await event.request.json().catch(() => ({}));
	const admin = serviceClient();

	try {
		if (body.action === 'release') return await release(admin, match.id);

		// The amount always comes from the agreement both sides signed.
		const { data: engagement } = await supabase
			.from('engagements')
			.select('amount, currency, status, scope')
			.eq('match_id', match.id)
			.maybeSingle();

		if (match.status !== 'confirmed' || engagement?.status !== 'agreed') {
			return json({ error: 'Agree on the terms before paying' }, { status: 400 });
		}
		if (!CURRENCIES.includes(engagement.currency) || Number(engagement.amount) < 1) {
			return json({ error: 'This amount cannot be paid online' }, { status: 400 });
		}
		if (!(await payoutReady(admin, match.freelancer_id)).ready) {
			return json({ error: 'The freelancer has not set up payouts yet' }, { status: 400 });
		}

		const amount = toCents(Number(engagement.amount));
		const currency = engagement.currency.toLowerCase();

		// Replace an abandoned checkout, but never a payment that already went through.
		const { data: live } = await admin
			.from('payments')
			.select('id, status, stripe_session_id')
			.eq('match_id', match.id)
			.neq('status', 'refunded')
			.maybeSingle();

		if (live && live.status !== 'pending') {
			return json({ error: 'This engagement is already paid' }, { status: 409 });
		}
		if (live) {
			if (live.stripe_session_id) {
				// Throws if the session was completed, which keeps the row in place.
				await stripe(`checkout/sessions/${live.stripe_session_id}/expire`, {});
			}
			await admin.from('payments').delete().eq('id', live.id).eq('status', 'pending');
		}

		const { data: payment, error } = await admin
			.from('payments')
			.insert({
				match_id: match.id,
				payer_id: match.client_id,
				payee_id: match.freelancer_id,
				amount_cents: amount,
				fee_cents: feeCents(amount, Number(env.STRIPE_FEE_PERCENT ?? 0)),
				currency
			})
			.select('id')
			.single();
		if (error) throw new Error(error.message);

		const back = `${event.url.origin}/messages?match=${match.id}`;
		const session = await stripe('checkout/sessions', {
			mode: 'payment',
			'line_items[0][quantity]': '1',
			'line_items[0][price_data][currency]': currency,
			'line_items[0][price_data][unit_amount]': String(amount),
			'line_items[0][price_data][product_data][name]': `JobFinder: ${engagement.scope.slice(0, 80)}`,
			'metadata[payment_id]': payment.id,
			'payment_intent_data[transfer_group]': payment.id,
			success_url: back,
			cancel_url: back
		});

		await admin.from('payments').update({ stripe_session_id: session.id }).eq('id', payment.id);
		return json({ url: session.url });
	} catch (err) {
		return json({ error: err instanceof Error ? err.message : 'Payment failed' }, { status: 502 });
	}
}

async function release(admin: ReturnType<typeof serviceClient>, matchId: string) {
	// Claim the row first so two clicks can't transfer twice.
	const { data: payment } = await admin
		.from('payments')
		.update({ status: 'releasing', updated_at: new Date().toISOString() })
		.eq('match_id', matchId)
		.eq('status', 'held')
		.select('*')
		.maybeSingle();

	if (!payment) return json({ error: 'There is no held payment to release' }, { status: 409 });

	try {
		const { accountId } = await payoutReady(admin, payment.payee_id);
		const intent = await stripe(`payment_intents/${payment.stripe_payment_intent}`);
		const transfer = await stripe(
			'transfers',
			{
				amount: String(payment.amount_cents - payment.fee_cents),
				currency: payment.currency,
				destination: accountId!,
				source_transaction: intent.latest_charge,
				transfer_group: payment.id
			},
			`release-${payment.id}`
		);
		await admin
			.from('payments')
			.update({
				status: 'released',
				stripe_transfer_id: transfer.id,
				updated_at: new Date().toISOString()
			})
			.eq('id', payment.id);
		return json({ released: true });
	} catch (err) {
		await admin.from('payments').update({ status: 'held' }).eq('id', payment.id);
		throw err;
	}
}
