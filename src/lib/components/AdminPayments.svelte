<script lang="ts">
	import { formatMoney } from '$lib/format';

	type Payment = {
		id: string;
		amount_cents: number;
		currency: string;
		status: string;
		created_at: string;
		payerName: string;
		payeeName: string;
	};

	let { onChange }: { onChange: () => void } = $props();

	let payments = $state<Payment[]>([]);
	let enabled = $state(true);
	let loading = $state(true);
	let error = $state('');
	let busy = $state(false);

	const money = (p: Payment) => formatMoney(p.amount_cents / 100, p.currency.toUpperCase());

	async function load() {
		const res = await fetch('/api/admin/payments').catch(() => null);
		const data = await res?.json().catch(() => null);
		loading = false;
		error = res?.ok ? '' : (data?.error ?? 'Could not load payments');
		if (res?.ok) {
			payments = data.payments;
			enabled = data.enabled;
		}
	}

	$effect(() => {
		load();
	});

	async function refund(payment: Payment) {
		if (!confirm(`Refund ${money(payment)} to ${payment.payerName}? This can't be undone.`)) return;
		busy = true;
		const res = await fetch('/api/admin/payments', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: payment.id })
		}).catch(() => null);
		if (res?.ok) {
			await load();
			onChange();
		} else {
			error = (await res?.json().catch(() => null))?.error ?? 'Refund failed';
		}
		busy = false;
	}
</script>

{#if !enabled}
	<p class="muted">Payments are off until the Stripe and service-role keys are set on the server.</p>
{/if}
{#if error}<p class="err" role="alert">{error}</p>{/if}

<div class="list">
	{#each payments as payment (payment.id)}
		<div class="panel-card row">
			<div class="info">
				<span>{payment.payerName} → {payment.payeeName}</span>
				<span class="muted">{new Date(payment.created_at).toLocaleDateString()}</span>
			</div>
			<strong>{money(payment)}</strong>
			<span class="muted">{payment.status}</span>
			{#if payment.status === 'held'}
				<button class="btn" disabled={busy} onclick={() => refund(payment)}>Refund client</button>
			{/if}
		</div>
	{:else}
		<p class="muted">{loading ? 'Loading…' : 'No payments yet.'}</p>
	{/each}
</div>

<style>
	.list {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.8rem;
		padding: 0.8rem 1rem;
	}

	.info {
		flex: 1;
		min-width: 180px;
		display: flex;
		flex-direction: column;
	}

	.muted {
		color: var(--text-3);
		font-size: 0.8rem;
	}

	.err {
		color: var(--danger);
	}
</style>
