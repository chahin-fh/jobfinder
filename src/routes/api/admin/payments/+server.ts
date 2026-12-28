import { json, type RequestEvent } from '@sveltejs/kit';
import { requireAdmin, adminError } from '$lib/server/admin';
import { paymentsEnabled, serviceClient, stripe } from '$lib/server/payments';
import { namesFor } from '$lib/server/profiles';

export async function GET(event: RequestEvent) {
	const admin = await requireAdmin(event);
	if (!admin) return adminError();

	const { data, error } = await admin.supabase
		.from('payments')
		.select('id, payer_id, payee_id, amount_cents, currency, status, created_at')
		.neq('status', 'pending')
		.order('created_at', { ascending: false })
		.limit(50);
	if (error) return json({ error: error.message }, { status: 500 });

	const rows = data ?? [];
	const names = await namesFor(
		admin.supabase,
		rows.flatMap((p) => [p.payer_id, p.payee_id])
	);

	return json({
		enabled: paymentsEnabled(),
		payments: rows.map((p) => ({
			...p,
			payerName: names.get(p.payer_id) ?? 'User',
			payeeName: names.get(p.payee_id) ?? 'User'
		}))
	});
}

/** Refunds a held payment to the client (for disputes). */
export async function POST(event: RequestEvent) {
	const admin = await requireAdmin(event);
	if (!admin) return adminError();
	if (!paymentsEnabled()) return json({ error: 'Payments are not set up' }, { status: 503 });

	const body = await event.request.json().catch(() => ({}));
	const service = serviceClient();

	// Claim the row first so a refund can't race a release.
	const { data: payment } = await service
		.from('payments')
		.update({ status: 'refunding' })
		.eq('id', String(body.id))
		.eq('status', 'held')
		.select('id, stripe_payment_intent')
		.maybeSingle();
	if (!payment) return json({ error: 'Only held payments can be refunded' }, { status: 409 });

	try {
		await stripe(
			'refunds',
			{ payment_intent: payment.stripe_payment_intent },
			`refund-${payment.id}`
		);
		await service.from('payments').update({ status: 'refunded' }).eq('id', payment.id);
		return json({ success: true });
	} catch (err) {
		await service.from('payments').update({ status: 'held' }).eq('id', payment.id);
		return json({ error: err instanceof Error ? err.message : 'Refund failed' }, { status: 502 });
	}
}
