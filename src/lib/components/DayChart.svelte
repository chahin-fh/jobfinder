<script lang="ts">
	/** One daily count as bars. A single series, so the title is the legend. */
	let { title, points }: { title: string; points: { date: string; value: number }[] } = $props();

	let active = $state<number | null>(null);
	const max = $derived(Math.max(1, ...points.map((p) => p.value)));
	const total = $derived(points.reduce((sum, p) => sum + p.value, 0));

	const label = (date: string) =>
		new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
</script>

<figure class="panel-card">
	<figcaption>
		<strong>{title}</strong>
		<span>
			{active === null
				? `${total} in the last ${points.length} days`
				: `${label(points[active].date)}: ${points[active].value}`}
		</span>
	</figcaption>

	<div class="plot" role="group" aria-label="{title} per day">
		<span class="max">{max}</span>
		{#each points as point, i}
			<button
				class="slot"
				aria-label="{label(point.date)}: {point.value}"
				onpointerenter={() => (active = i)}
				onpointerleave={() => (active = null)}
				onfocus={() => (active = i)}
				onblur={() => (active = null)}
			>
				<span class="bar" style="height: {(point.value / max) * 100}%"></span>
			</button>
		{/each}
	</div>

	<div class="axis">
		<span>{points.length ? label(points[0].date) : ''}</span>
		<span>{points.length ? label(points[points.length - 1].date) : ''}</span>
	</div>

	<details>
		<summary>Show as table</summary>
		<table>
			<tbody>
				{#each points as point}
					<tr><th>{label(point.date)}</th><td>{point.value}</td></tr>
				{/each}
			</tbody>
		</table>
	</details>
</figure>

<style>
	figure {
		margin: 0;
	}

	figcaption {
		display: flex;
		justify-content: space-between;
		gap: 0.8rem;
		margin-bottom: 0.9rem;
		font-size: 0.85rem;
	}

	figcaption span,
	.axis,
	.max,
	details {
		color: var(--text-3);
		font-size: 0.75rem;
	}

	.plot {
		position: relative;
		display: flex;
		align-items: stretch;
		gap: 2px;
		height: 120px;
		margin-top: 1.5rem;
		border-top: 1px solid var(--border);
		border-bottom: 1px solid var(--border-strong);
	}

	.max {
		position: absolute;
		top: -1.1rem;
		left: 0;
	}

	.slot {
		flex: 1;
		display: flex;
		align-items: flex-end;
		justify-content: center;
		background: none;
		border: none;
		padding: 0;
		cursor: default;
	}

	.bar {
		width: 100%;
		max-width: 22px;
		background: #c98500;
		border-radius: 4px 4px 0 0;
	}

	.slot:hover .bar,
	.slot:focus-visible .bar {
		background: var(--gold);
	}

	.axis {
		display: flex;
		justify-content: space-between;
		margin: 0.35rem 0 0.5rem;
	}

	summary {
		cursor: pointer;
	}

	table {
		width: 100%;
		margin-top: 0.4rem;
		text-align: left;
	}

	td {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}
</style>
