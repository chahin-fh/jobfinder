<script lang="ts">
	let payout = $state<{ enabled: boolean; ready?: boolean } | null>(null);
	let busy = $state(false);
	let error = $state('');

	$effect(() => {
		fetch('/api/payouts')
			.then((res) => (res.ok ? res.json() : null))
			.then((data) => (payout = data))
			.catch(() => {});
	});

	async function setup() {
		busy = true;
		error = '';
		const res = await fetch('/api/payouts', { method: 'POST' }).catch(() => null);
		const data = await res?.json().catch(() => ({}));
		if (res?.ok && data.url) window.location.href = data.url;
		else {
			error = data?.error ?? 'Could not reach Stripe';
			busy = false;
		}
	}
</script>

{#if payout?.enabled}
	<div class="panel-card payouts">
		<div>
			<h3>Payouts</h3>
			<p>
				{payout.ready
					? '✓ Ready to receive payments.'
					: 'Connect a Stripe account so clients can pay you through JobFinder.'}
			</p>
			{#if error}<p class="err">{error}</p>{/if}
		</div>
		{#if !payout.ready}
			<button class="btn btn-gold" disabled={busy} onclick={setup}>
				{busy ? 'Opening Stripe…' : 'Set up payouts'}
			</button>
		{/if}
	</div>
{/if}

<style>
	.payouts {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 0.8rem;
		margin-top: 1rem;
	}

	p {
		color: var(--text-2);
		font-size: 0.85rem;
		margin-top: 0.25rem;
	}

	.err {
		color: var(--danger);
	}
</style>
