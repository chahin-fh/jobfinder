<script lang="ts">
	import { formatMoney } from '$lib/format';

	/** The project brief both people entered before being matched. */
	let { matchId }: { matchId: string } = $props();

	let info = $state<{
		budget: number | null;
		deadline: string | null;
		brief: string;
		freelancerNote: string;
	} | null>(null);

	$effect(() => {
		const id = matchId;
		info = null;
		if (!id) return;
		fetch(`/api/matches/${id}`)
			.then((res) => (res.ok ? res.json() : null))
			.then((data) => {
				if (id === matchId) info = data;
			})
			.catch(() => {});
	});

	const formatDate = (value: string) =>
		new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});
</script>

{#if info && (info.budget || info.deadline || info.brief || info.freelancerNote)}
	<div class="brief">
		{#if info.brief}<p><strong>Project:</strong> {info.brief}</p>{/if}
		{#if info.freelancerNote}<p><strong>Freelancer:</strong> {info.freelancerNote}</p>{/if}
		{#if info.budget || info.deadline}
			<p class="facts">
				{#if info.budget}<span>Budget {formatMoney(Number(info.budget))}</span>{/if}
				{#if info.deadline}<span>Due {formatDate(info.deadline)}</span>{/if}
			</p>
		{/if}
	</div>
{/if}

<style>
	.brief {
		width: 100%;
		background: rgba(255, 215, 0, 0.05);
		border: 1px solid rgba(255, 215, 0, 0.18);
		border-radius: var(--radius-sm);
		padding: 0.7rem 0.9rem;
		font-size: 0.82rem;
		line-height: 1.5;
		color: var(--text-2);
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		overflow-wrap: anywhere;
	}

	strong {
		color: var(--text);
	}

	.facts {
		display: flex;
		gap: 1rem;
		color: var(--gold);
		font-weight: 600;
	}
</style>
