<script lang="ts">
	import { page } from '$app/stores';
	import { queue } from '$lib/stores/queue.svelte';
	import LoginForm from '$lib/components/LoginForm.svelte';
	import SignupForm from '$lib/components/SignupForm.svelte';
	import RoleSelector from '$lib/components/RoleSelector.svelte';
	import CategorySelector from '$lib/components/CategorySelector.svelte';
	import QueueSearch from '$lib/components/QueueSearch.svelte';
	import MatchFound from '$lib/components/MatchFound.svelte';
	import ChatInterface from '$lib/components/ChatInterface.svelte';
	import AppNav from '$lib/components/AppNav.svelte';
	import { untrack } from 'svelte';

	$effect(() => {
		const user = $page.data.user;
		const isAdmin = $page.data.isAdmin === true;
		untrack(() => queue.syncSession(user, isAdmin));
	});

	$effect(() => {
		if (queue.step === 'role' && queue.user) untrack(() => queue.loadAlert());
	});

	// Refetched on each visit so newly approved categories show up.
	$effect(() => {
		if (queue.step === 'categories') untrack(() => queue.loadCategories());
	});
</script>

<div class="app">
	<AppNav />

	<main class="main-content" class:full={queue.step === 'chatting'}>
		{#if queue.alertActive && queue.step === 'role'}
			<div class="alert-banner" role="status">
				<span>🔔 You're on the waiting list. We'll notify you when there's a match.</span>
				<button class="btn" onclick={() => queue.cancelAlert()}>Stop</button>
			</div>
		{/if}
		{#if queue.step === 'login'}
			<LoginForm />
		{:else if queue.step === 'signup'}
			<SignupForm />
		{:else if queue.step === 'role'}
			<RoleSelector />
		{:else if queue.step === 'categories'}
			<CategorySelector />
		{:else if queue.step === 'searching'}
			<QueueSearch />
		{:else if queue.step === 'matched'}
			<MatchFound />
		{:else if queue.step === 'chatting'}
			<ChatInterface />
		{/if}
	</main>
</div>

<style>
	.alert-banner {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-bottom: 1.5rem;
		padding: 0.8rem 1rem;
		border: 1px solid rgba(52, 211, 153, 0.35);
		border-radius: var(--radius);
		color: var(--text-2);
		font-size: 0.85rem;
	}

	.app {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		padding-bottom: var(--tabbar-h);
	}

	.main-content {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: 3rem 1rem;
		max-width: 820px;
		width: 100%;
		margin: 0 auto;
	}

	.main-content.full {
		max-width: none;
		padding-top: 1rem;
		padding-bottom: 1rem;
	}
</style>
