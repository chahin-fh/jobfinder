import { env } from '$env/dynamic/private';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Held payments with Stripe Connect ("separate charges and transfers"): the
 * client pays the platform, and the money is transferred to the freelancer only
 * when the client releases it.
 *
 * Off unless all three secrets are set. The service-role key is needed because
 * users must never be able to write payment rows themselves.
 */
export function paymentsEnabled(): boolean {
	return Boolean(
		env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.SUPABASE_SERVICE_ROLE_KEY
	);
}

/** Bypasses RLS. Only use after the caller has been authorised. */
export function serviceClient(): SupabaseClient {
	return createClient(import.meta.env.VITE_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!, {
		auth: { persistSession: false, autoRefreshToken: false }
	});
}

/** Minimal Stripe REST call, so no SDK dependency is needed. */
export async function stripe<T = any>(
	path: string,
	params?: Record<string, string>,
	idempotencyKey?: string
): Promise<T> {
	const res = await fetch(`https://api.stripe.com/v1/${path}`, {
		method: params ? 'POST' : 'GET',
		headers: {
			Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
			...(params ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
			...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {})
		},
		body: params ? new URLSearchParams(params).toString() : undefined
	});
	const data = await res.json();
	if (!res.ok) throw new Error(data?.error?.message ?? 'Stripe request failed');
	return data as T;
}

/** True once Stripe will accept transfers to this person's account. */
export async function payoutReady(admin: SupabaseClient, userId: string) {
	const { data } = await admin
		.from('payout_accounts')
		.select('stripe_account_id')
		.eq('user_id', userId)
		.maybeSingle();
	if (!data) return { ready: false, accountId: null as string | null };

	const account = await stripe(`accounts/${data.stripe_account_id}`);
	return {
		ready: account.capabilities?.transfers === 'active',
		accountId: data.stripe_account_id as string
	};
}
