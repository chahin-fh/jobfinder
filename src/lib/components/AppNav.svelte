<script lang="ts">
	import { page } from '$app/stores';
	import { goto } from '$app/navigation';
	import { queue } from '$lib/stores/queue.svelte';
	import NotificationBell from '$lib/components/NotificationBell.svelte';
	import { initials } from '$lib/utils';

	const user = $derived($page.data.user);
	const path = $derived($page.url.pathname);
	const name = $derived(user?.user_metadata?.name ?? user?.email?.split('@')[0] ?? 'User');

	// 24x24 stroke icons.
	const links = [
		{ href: '/app', label: 'Match', icon: 'M13 2 4 14h7l-1 8 9-12h-7z' },
		{
			href: '/messages',
			label: 'Messages',
			icon: 'M21 11.5a8.4 8.4 0 0 1-12 7.6L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5z'
		},
		{
			href: '/freelancers',
			label: 'Freelancers',
			icon: 'M17 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9.500 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.870M16 3.130a4 4 0 0 1 0 7.750'
		},
		{
			href: '/profile',
			label: 'Profile',
			icon: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'
		}
	];

	async function signOut() {
		await queue.logout();
		await goto('/app');
	}
</script>

<header class="bar">
	<div class="bar-inner">
		<a class="brand" href="/" title="JobFinder home">
			<span class="brand-mark" aria-hidden="true">
				<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
			</span>
			<span class="brand-name">JobFinder</span>
		</a>

		{#if user}
			<nav class="links" aria-label="Main">
				{#each links as link}
					<a
						class="link"
						class:active={path === link.href}
						aria-current={path === link.href ? 'page' : undefined}
						href={link.href}
					>
						<svg viewBox="0 0 24 24" aria-hidden="true"><path d={link.icon} /></svg>
						<span>{link.label}</span>
					</a>
				{/each}
			</nav>

			<div class="end">
				{#if $page.data.isAdmin}
					<a class="round" href="/dashboard" title="Admin dashboard" aria-label="Admin dashboard">
						<svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /></svg>
					</a>
				{/if}
				<NotificationBell />
				<a class="avatar" href="/profile" title={name} aria-label="Your profile">{initials(name)}</a>
				<button class="round danger" onclick={signOut} title="Sign out" aria-label="Sign out">
					<svg viewBox="0 0 24 24"
						><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg
					>
				</button>
			</div>
		{/if}
	</div>
</header>

<style>
	.bar {
		position: sticky;
		top: 0;
		z-index: 50;
		background: rgba(6, 10, 23, 0.82);
		border-bottom: 1px solid var(--border);
		backdrop-filter: blur(16px);
		-webkit-backdrop-filter: blur(16px);
	}

	.bar-inner {
		max-width: 1200px;
		height: var(--nav-h);
		margin: 0 auto;
		padding: 0 1.25rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
	}

	svg {
		width: 18px;
		height: 18px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.9;
		stroke-linecap: round;
		stroke-linejoin: round;
		flex-shrink: 0;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		text-decoration: none;
		color: var(--text);
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 1.1rem;
	}

	.brand-mark {
		width: 34px;
		height: 34px;
		border-radius: 10px;
		display: grid;
		place-items: center;
		color: #0a0e1a;
		background: linear-gradient(135deg, var(--gold), #ff9d2e);
	}

	.links {
		display: flex;
		gap: 0.25rem;
	}

	.link {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		padding: 0.5rem 0.9rem;
		border-radius: 999px;
		text-decoration: none;
		color: var(--text-3);
		font-size: 0.85rem;
		font-weight: 500;
		transition:
			color 0.2s ease,
			background 0.2s ease;
	}

	.link:hover {
		color: var(--text);
		background: var(--surface);
	}

	.link.active {
		color: var(--gold);
		background: rgba(255, 215, 0, 0.1);
		font-weight: 600;
	}

	.end {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.round,
	.avatar {
		width: 36px;
		height: 36px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		text-decoration: none;
		cursor: pointer;
	}

	.round {
		background: var(--surface);
		border: 1px solid var(--border);
		color: var(--text-2);
	}

	.round:hover {
		color: var(--gold);
		border-color: var(--border-strong);
	}

	.round.danger:hover {
		color: var(--danger);
	}

	.avatar {
		background: linear-gradient(135deg, var(--gold), var(--gold-2));
		color: #0a0e1a;
		font-size: 0.72rem;
		font-weight: 700;
	}

	/* Phones: the page links move to a bottom tab bar. */
	@media (max-width: 760px) {
		/* backdrop-filter would trap the fixed tab bar inside the header. */
		.bar {
			backdrop-filter: none;
			-webkit-backdrop-filter: none;
			background: var(--bg);
		}

		.bar-inner {
			padding: 0 0.75rem;
		}

		.links {
			position: fixed;
			left: 0;
			right: 0;
			bottom: 0;
			height: var(--tabbar-h);
			justify-content: space-around;
			align-items: center;
			background: var(--bg-elevated);
			border-top: 1px solid var(--border);
			padding-bottom: env(safe-area-inset-bottom);
		}

		.link {
			flex-direction: column;
			gap: 0.2rem;
			padding: 0.3rem 0.6rem;
			font-size: 0.68rem;
			border-radius: var(--radius-sm);
		}

		.avatar {
			display: none;
		}
	}
</style>
