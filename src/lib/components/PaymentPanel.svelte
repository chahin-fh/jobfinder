<script lang="ts">
	import { formatMoney } from '$lib/format';

	/** Held payment for an agreed engagement. Renders nothing until Stripe is set up. */
	let { matchId }: { matchId: string } = $props();

	let data = $state<{
		enabled: boolean;
		role?: 'client' | 'freelancer';
		payeeReady?: boolean;
		payment?: { status: string; amount_cents: number; currency: string } | null;
	} | null>(null);
	let busy = $state(false);
	let error = $state('');
	let confirming = $state(false);

	async function load() {
		try {
			const res = await fetch(`/api/matches/${matchId}/payment`);
			if (res.ok) data = await res.json();
		} catch {
			/* try again on the next tick */
		}
	}

	$effect(() => {
		void matchId;
		load();
		// The webhook marks the money as held a few seconds after Checkout.
		const timer = setInterval(() => {
			if (data?.enabled && data.payment?.status !== 'released') load();
		}, 8000);
		return () => clearInterval(timer);
	});

	async function act(action: 'pay' | 'release') {
		busy = true;
		error = '';
		try {
			const res = await fetch(`/api/matches/${matchId}/payment`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ action })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body.error ?? 'Payment failed');
			if (body.url) window.location.href = body.url;
			else await load();
		} catch (err) {
			error = err instanceof Error ? err.message : 'Payment failed';
		} finally {
			busy = false;
			confirming = false;
		}
	}

	const status = $derived(data?.payment?.status);
	const amount = $derived(
		data?.payment
			? formatMoney(data.payment.amount_cents / 100, data.payment.currency.toUpperCase())
			: ''
	);
</script>

{#if data?.enabled}
	<div class="pay">
		{#if status === 'released'}
			<p class="ok">✓ {amount} released to the freelancer.</p>
		{:else if status === 'held' || status === 'releasing' || status === 'refunding'}
			<p>
				<strong>{amount} is held.</strong>
				{data.role === 'client'
					? 'Release it once the work is delivered.'
					: 'You are paid when the client releases it.'}
			</p>
			{#if data.role === 'client' && status === 'held'}
				{#if confirming}
					<p>This sends the money to the freelancer and can't be undone.</p>
					<button class="btn" onclick={() => (confirming = false)}>Not yet</button>
					<button class="btn btn-gold" disabled={busy} onclick={() => act('release')}>
						Yes, release {amount}
					</button>
				{:else}
					<button class="btn btn-gold" onclick={() => (confirming = true)}>Release payment</button>
				{/if}
			{/if}
		{:else if data.role === 'client'}
			{#if data.payeeReady}
				<p>Pay now and the money is held until you release it.</p>
				<button class="btn btn-gold" disabled={busy} onclick={() => act('pay')}>
					{busy ? 'Opening Stripe…' : 'Pay securely'}
				</button>
			{:else}
				<p>The freelancer needs to set up payouts on their profile before you can pay here.</p>
			{/if}
		{:else}
			<p>
				{data.payeeReady
					? 'Waiting for the client to pay.'
					: 'Set up payouts so the client can pay you here.'}
			</p>
			{#if !data.payeeReady}<a class="btn" href="/profile">Set up payouts</a>{/if}
		{/if}
		{#if error}<p class="err" role="alert">{error}</p>{/if}
	</div>
{/if}

<style>
	.pay {
		margin-top: 0.8rem;
		padding-top: 0.8rem;
		border-top: 1px solid var(--border);
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.6rem;
		font-size: 0.83rem;
		color: var(--text-2);
	}

	p {
		flex: 1 1 100%;
	}

	.ok {
		color: var(--success);
	}

	.err {
		color: var(--danger);
	}
</style>
