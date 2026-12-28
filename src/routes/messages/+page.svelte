<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { page } from '$app/stores';
	import { messages } from '$lib/stores/messages.svelte';
	import AppNav from '$lib/components/AppNav.svelte';
	import ConversationList from '$lib/components/ConversationList.svelte';
	import MessengerChat from '$lib/components/MessengerChat.svelte';

	// Runs on arrival and when a link changes `?match=`, not when the store changes,
	// so the mobile back button can close a thread.
	$effect(() => {
		const matchId = $page.url.searchParams.get('match');
		const userId = $page.data.user?.id ?? null;
		untrack(async () => {
			// Needed so the store can tell your own messages apart from the other side's.
			messages.currentUserId = userId;
			await messages.loadConversations({ silent: messages.conversations.length > 0 });
			if (
				matchId &&
				messages.activeConversationId !== matchId &&
				messages.conversations.some((c) => c.id === matchId)
			) {
				messages.setActiveConversation(matchId);
			}
		});
	});

	// Polling backs up Realtime.
	onMount(() => {
		const thread = setInterval(() => messages.refreshMessages(), 4000);
		const list = setInterval(() => messages.loadConversations({ silent: true }), 12_000);
		return () => {
			clearInterval(thread);
			clearInterval(list);
			messages.clearActive();
		};
	});
</script>

<svelte:head>
	<title>Messages | JobFinder</title>
</svelte:head>

<div class="messenger-layout">
	<AppNav />

	<!-- Main Messenger Content -->
	<div class="messenger-content">
		<div class="messenger-container" class:has-active={messages.activeConversationId !== null}>
			<!-- Conversation List Sidebar -->
			<div class="sidebar">
				<ConversationList />
			</div>

			<!-- Chat Area -->
			<div class="chat-area">
				<MessengerChat />
			</div>
		</div>
	</div>
</div>

<style>
	.messenger-layout {
		height: 100dvh;
		display: flex;
		flex-direction: column;
		background: var(--bg);
		padding-bottom: var(--tabbar-h);
	}

	.messenger-content {
		flex: 1;
		min-height: 0;
		display: flex;
		justify-content: center;
	}

	.messenger-container {
		width: 100%;
		max-width: 1200px;
		display: flex;
		overflow: hidden;
		border-right: 1px solid var(--border);
	}

	.sidebar {
		width: 360px;
		flex-shrink: 0;
		overflow: hidden;
		border-left: 1px solid var(--border);
	}

	.chat-area {
		flex: 1;
		min-width: 0;
		overflow: hidden;
	}

	@media (max-width: 760px) {
		.sidebar {
			width: 100%;
		}

		.messenger-container.has-active .sidebar,
		.messenger-container:not(.has-active) .chat-area {
			display: none;
		}
	}

	@media (min-width: 761px) and (max-width: 1024px) {
		.sidebar {
			width: 300px;
		}
	}
</style>
