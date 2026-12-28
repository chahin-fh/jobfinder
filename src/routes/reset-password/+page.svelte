<script lang="ts">
	import { page } from '$app/stores';
	import { goto, invalidateAll } from '$app/navigation';
	import { createClient } from '$lib/supabase';

	let password = $state('');
	let confirm = $state('');
	let error = $state('');
	let busy = $state(false);

	const signedIn = $derived(Boolean($page.data.user));

	async function save() {
		error = '';
		if (password.length < 6) return void (error = 'Use at least 6 characters');
		if (password !== confirm) return void (error = 'Passwords do not match');

		busy = true;
		const { error: updateError } = await createClient().auth.updateUser({ password });
		busy = false;
		if (updateError) return void (error = updateError.message);

		await invalidateAll();
		await goto('/app');
	}
</script>

<svelte:head>
	<title>New password | JobFinder</title>
</svelte:head>

<main>
	<div class="panel-card box">
		<h1>Choose a new password</h1>
		{#if !signedIn || $page.url.searchParams.has('expired')}
			<p>
				This reset link is no longer valid. Request a new one from the sign-in screen, and open it
				in the same browser.
			</p>
			<a class="btn btn-gold" href="/app">Back to sign in</a>
		{:else}
			<form
				onsubmit={(e) => {
					e.preventDefault();
					save();
				}}
			>
				<label>
					<span>New password</span>
					<input class="input" type="password" autocomplete="new-password" bind:value={password} />
				</label>
				<label>
					<span>Repeat it</span>
					<input class="input" type="password" autocomplete="new-password" bind:value={confirm} />
				</label>
				{#if error}<p class="error" role="alert">{error}</p>{/if}
				<button class="btn btn-gold" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
			</form>
		{/if}
	</div>
</main>

<style>
	main {
		min-height: 100vh;
		display: grid;
		place-items: center;
		padding: 1rem;
	}

	.box {
		width: 100%;
		max-width: 400px;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	h1 {
		font-size: 1.4rem;
	}

	p {
		color: var(--text-2);
		font-size: 0.9rem;
		line-height: 1.5;
	}

	form,
	label {
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	form {
		gap: 0.9rem;
	}

	label span {
		font-size: 0.8rem;
		color: var(--text-2);
	}

	.error {
		color: var(--danger);
	}
</style>
