<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/stores';
	import AppNav from '$lib/components/AppNav.svelte';
	import SafetyActions from '$lib/components/SafetyActions.svelte';
	import { formatMoney } from '$lib/format';
	import { initials } from '$lib/utils';

	let { data } = $props();
	const person = $derived(data.person);
	const isMe = $derived(person.id === $page.data.user?.id);
	const rating = $derived(
		data.reviews.length
			? (data.reviews.reduce((sum, r) => sum + r.rating, 0) / data.reviews.length).toFixed(1)
			: null
	);

	let categoryId = $state('');
	let message = $state('');
	let busy = $state(false);
	let error = $state('');

	async function invite() {
		busy = true;
		error = '';
		try {
			const res = await fetch('/api/invites', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ freelancerId: person.id, categoryId, message })
			});
			const body = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(body.error ?? 'Could not send the invite');
			await goto(`/messages?match=${body.matchId}`);
		} catch (err) {
			error = err instanceof Error ? err.message : 'Could not send the invite';
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>{person.name} | JobFinder</title>
</svelte:head>

<AppNav />

<main>
	<a class="back" href="/freelancers">← All freelancers</a>

	<header class="panel-card head">
		{#if person.avatar_url}
			<img class="avatar" src={person.avatar_url} alt="" />
		{:else}
			<div class="avatar">{initials(person.name)}</div>
		{/if}
		<div class="who">
			<h1>
				{person.name}
				{#if person.verified}<span class="verified" title="Verified">✓</span>{/if}
			</h1>
			<p>{person.title || 'Freelancer'}</p>
			<p class="muted">
				{#if person.location}📍 {person.location} ·{/if}
				{person.availability ?? 'Availability not set'}
			</p>
		</div>
		{#if !isMe}
			<SafetyActions userId={person.id} name={person.name} onClosed={() => goto('/freelancers')} />
		{/if}
	</header>

	<div class="stats">
		<div class="panel-card">
			<strong>{person.hourly_rate > 0 ? `${formatMoney(person.hourly_rate)}/hr` : '—'}</strong>
			<span>Rate</span>
		</div>
		<div class="panel-card">
			<strong>{person.jobs_done ?? 0}</strong><span>Jobs done</span>
		</div>
		<div class="panel-card">
			<strong>{rating ? `${rating}★` : '—'}</strong>
			<span>{data.reviews.length} review{data.reviews.length === 1 ? '' : 's'}</span>
		</div>
	</div>

	{#if !isMe}
		<section class="panel-card">
			<h2>Invite to chat</h2>
			<form
				onsubmit={(e) => {
					e.preventDefault();
					invite();
				}}
			>
				<select class="input" bind:value={categoryId} required aria-label="Category">
					<option value="" disabled>What kind of work?</option>
					{#each data.categories as category}
						<option value={category.id}>{category.icon} {category.name}</option>
					{/each}
				</select>
				<textarea
					class="input"
					rows="3"
					maxlength="300"
					required
					placeholder="Describe your project in a couple of lines"
					bind:value={message}
				></textarea>
				{#if error}<p class="err" role="alert">{error}</p>{/if}
				<button class="btn btn-gold" disabled={busy || !categoryId || !message.trim()}>
					{busy ? 'Sending…' : 'Send invite'}
				</button>
			</form>
		</section>
	{/if}

	{#if person.bio}
		<section class="panel-card">
			<h2>About</h2>
			<p class="body">{person.bio}</p>
			{#if data.languages.length}<p class="muted">Speaks {data.languages.join(', ')}</p>{/if}
		</section>
	{/if}

	{#if data.skills.length}
		<section class="panel-card">
			<h2>Skills</h2>
			<div class="chips">
				{#each data.skills as skill}
					<span>{skill.icon} {skill.name} · {skill.level}%</span>
				{/each}
			</div>
		</section>
	{/if}

	{#if data.portfolio.length}
		<section class="panel-card">
			<h2>Portfolio</h2>
			<div class="work">
				{#each data.portfolio as item}
					<article>
						<span class="work-icon">{item.icon}</span>
						<h3>{item.title}</h3>
						<p class="muted">{item.category}{item.year ? ` · ${item.year}` : ''}</p>
						<p class="body">{item.blurb}</p>
					</article>
				{/each}
			</div>
		</section>
	{/if}

	<section class="panel-card">
		<h2>Reviews</h2>
		{#each data.reviews as review}
			<div class="review">
				<p>
					<strong>{review.reviewer_name}</strong>
					<span class="gold">{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>
				</p>
				{#if review.text}<p class="body">{review.text}</p>{/if}
			</div>
		{:else}
			<p class="muted">No reviews yet.</p>
		{/each}
	</section>
</main>

<style>
	main {
		max-width: 760px;
		margin: 0 auto;
		padding: 1.5rem 1rem calc(3rem + var(--tabbar-h));
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.back {
		color: var(--text-2);
		font-size: 0.85rem;
		text-decoration: none;
	}

	.head {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.avatar {
		width: 72px;
		height: 72px;
		border-radius: 50%;
		object-fit: cover;
		flex-shrink: 0;
		display: grid;
		place-items: center;
		background: linear-gradient(135deg, var(--gold), var(--gold-2));
		color: #0a0e1a;
		font-weight: 700;
		font-size: 1.3rem;
	}

	.who {
		flex: 1;
		min-width: 0;
		color: var(--text-2);
		line-height: 1.6;
	}

	h1 {
		font-size: 1.5rem;
		color: var(--text);
	}

	h2 {
		font-size: 1rem;
		margin-bottom: 0.7rem;
	}

	h3 {
		font-size: 0.9rem;
	}

	.verified {
		color: var(--success);
	}

	.muted {
		color: var(--text-3);
		font-size: 0.82rem;
	}

	.body {
		color: var(--text-2);
		font-size: 0.9rem;
		line-height: 1.6;
		white-space: pre-wrap;
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.75rem;
	}

	.stats div {
		text-align: center;
		padding: 0.9rem 0.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
	}

	.stats strong {
		font-family: var(--font-display);
		font-size: 1.2rem;
		color: var(--gold);
	}

	.stats span {
		font-size: 0.72rem;
		color: var(--text-3);
	}

	form {
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}

	.err {
		color: var(--danger);
		font-size: 0.82rem;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.chips span {
		font-size: 0.8rem;
		border: 1px solid var(--border-strong);
		border-radius: 999px;
		padding: 0.25rem 0.7rem;
		color: var(--text-2);
	}

	.work {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
		gap: 0.75rem;
	}

	.work article {
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
		padding: 0.8rem;
	}

	.work-icon {
		font-size: 1.5rem;
	}

	.review {
		padding: 0.6rem 0;
		border-top: 1px solid var(--border);
	}

	.gold {
		color: var(--gold);
		margin-left: 0.5rem;
	}
</style>
