<script lang="ts">
	type User = {
		id: string;
		name: string;
		email: string | null;
		role: string;
		verified: boolean;
		is_admin: boolean;
		suspended_at: string | null;
		jobs_done: number;
	};

	let q = $state('');
	let users = $state<User[]>([]);
	let loading = $state(true);
	let error = $state('');
	let busy = $state<string | null>(null);
	let request = 0;

	async function load(term: string) {
		const id = ++request;
		loading = true;
		const res = await fetch(`/api/admin/users?q=${encodeURIComponent(term)}`).catch(() => null);
		const data = await res?.json().catch(() => null);
		if (id !== request) return;
		loading = false;
		error = res?.ok ? '' : (data?.error ?? 'Could not load users');
		if (res?.ok) users = data.users;
	}

	$effect(() => {
		const term = q;
		const timer = setTimeout(() => load(term), 250);
		return () => clearTimeout(timer);
	});

	async function change(user: User, update: { suspended?: boolean; verified?: boolean }) {
		if (update.suspended && !confirm(`Suspend ${user.name}? They won't be able to search, chat or appear in the directory.`)) {
			return;
		}
		busy = user.id;
		const res = await fetch('/api/admin/users', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id: user.id, ...update })
		}).catch(() => null);
		if (res?.ok) await load(q);
		else error = (await res?.json().catch(() => null))?.error ?? 'Could not save';
		busy = null;
	}
</script>

<input class="input search" type="search" placeholder="Search by name or email" bind:value={q} />
{#if error}<p class="err" role="alert">{error}</p>{/if}

<div class="list">
	{#each users as user (user.id)}
		<div class="panel-card row">
			<div class="info">
				<a href="/freelancers/{user.id}" class:plain={user.role !== 'freelancer'}>{user.name}</a>
				<span class="muted">{user.email ?? 'No email'} · {user.role} · {user.jobs_done} jobs</span>
			</div>
			{#if user.is_admin}<span class="tag">Admin</span>{/if}
			{#if user.verified}<span class="tag ok">✓ Verified</span>{/if}
			{#if user.suspended_at}<span class="tag bad">⛔ Suspended</span>{/if}
			<button class="btn" disabled={busy === user.id} onclick={() => change(user, { verified: !user.verified })}>
				{user.verified ? 'Unverify' : 'Verify'}
			</button>
			{#if !user.is_admin}
				<button class="btn" disabled={busy === user.id} onclick={() => change(user, { suspended: !user.suspended_at })}>
					{user.suspended_at ? 'Restore' : 'Suspend'}
				</button>
			{/if}
		</div>
	{:else}
		<p class="muted">{loading ? 'Loading…' : 'No users found.'}</p>
	{/each}
</div>

<style>
	.search {
		max-width: 360px;
		margin-bottom: 1rem;
	}

	.list {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.6rem;
		padding: 0.8rem 1rem;
	}

	.info {
		flex: 1;
		min-width: 200px;
		display: flex;
		flex-direction: column;
	}

	a {
		color: var(--text);
		font-weight: 600;
		text-decoration: none;
	}

	a.plain {
		pointer-events: none;
	}

	.muted {
		color: var(--text-3);
		font-size: 0.8rem;
	}

	.tag {
		font-size: 0.72rem;
		font-weight: 700;
		color: var(--gold);
	}

	.tag.ok {
		color: var(--success);
	}

	.tag.bad,
	.err {
		color: var(--danger);
	}
</style>
