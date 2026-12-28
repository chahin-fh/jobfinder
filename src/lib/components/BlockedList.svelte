<script lang="ts">
	let people = $state<{ id: string; name: string }[]>([]);

	$effect(() => {
		fetch('/api/blocks')
			.then((res) => (res.ok ? res.json() : null))
			.then((data) => (people = data?.blocked ?? []))
			.catch(() => {});
	});

	async function unblock(id: string) {
		const res = await fetch(`/api/blocks?userId=${id}`, { method: 'DELETE' });
		if (res.ok) people = people.filter((p) => p.id !== id);
	}
</script>

{#if people.length}
	<div class="panel-card list">
		<h3>Blocked people</h3>
		{#each people as person (person.id)}
			<div>
				<span>{person.name}</span>
				<button class="btn" onclick={() => unblock(person.id)}>Unblock</button>
			</div>
		{/each}
	</div>
{/if}

<style>
	.list {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
		margin-top: 1rem;
	}

	div div {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		font-size: 0.9rem;
	}
</style>
