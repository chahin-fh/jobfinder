<script lang="ts">
	import { messages } from '$lib/stores/messages.svelte';
	import { initials } from '$lib/utils';
	import EngagementPanel from '$lib/components/EngagementPanel.svelte';
	import SafetyActions from '$lib/components/SafetyActions.svelte';
	import MatchBrief from '$lib/components/MatchBrief.svelte';
	import ReviewForm from '$lib/components/ReviewForm.svelte';
	import { tick } from 'svelte';

	let inputText = $state('');
	let messagesEl: HTMLDivElement | null = $state(null);
	let showEmoji = $state(false);
	let toggled = $state<{ id: string; open: boolean } | null>(null);

	const conversation = $derived(messages.activeConversation);
	// Terms start open until agreed; the header button overrides per conversation.
	const showDetails = $derived(
		toggled && toggled.id === conversation?.id
			? toggled.open
			: conversation?.status !== 'confirmed'
	);
	const emojis = ['😊', '😂', '👍', '🙏', '🎉', '🔥', '✅', '👀', '💡', '🤝', '❤️', '🚀'];

	function handleSend() {
		if (!inputText.trim()) return;
		messages.sendMessage(inputText);
		inputText = '';
		showEmoji = false;
	}

	// Drafts belong to one conversation.
	$effect(() => {
		void messages.activeConversationId;
		inputText = '';
		showEmoji = false;
	});

	function handleKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			handleSend();
		}
	}

	function formatTime(date: Date) {
		return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
	}

	function formatDay(date: Date) {
		const today = new Date();
		const d = new Date(date);
		if (d.toDateString() === today.toDateString()) return 'Today';
		const yesterday = new Date(today);
		yesterday.setDate(yesterday.getDate() - 1);
		if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
		return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
	}

	function shouldShowDate(index: number): boolean {
		if (index === 0) return true;
		const prev = messages.messages[index - 1];
		const curr = messages.messages[index];
		return new Date(prev.timestamp).toDateString() !== new Date(curr.timestamp).toDateString();
	}

	function handleBack() {
		messages.clearActive();
	}

	$effect(() => {
		void messages.messages.length;
		tick().then(() => {
			if (messagesEl) messagesEl.scrollTop = messagesEl.scrollHeight;
		});
	});
</script>

{#if conversation}
	<div class="messenger-chat">
		<!-- Chat Header -->
		<div class="chat-header">
			<button class="back-btn" onclick={handleBack} aria-label="Back to conversations">
				<span class="back-arrow">←</span>
			</button>

			<div class="header-avatar-wrap">
				{#if conversation.participantAvatar}
					<img class="header-avatar" src={conversation.participantAvatar} alt="" />
				{:else}
					<div class="header-avatar">{initials(conversation.participantName)}</div>
				{/if}
			</div>

			<div class="header-info">
				<h3 class="header-name">{conversation.participantName}</h3>
				<span class="header-status">
					{conversation.categoryIcon}
					{conversation.category} · {conversation.status === 'confirmed'
						? 'Agreed'
						: 'Terms pending'}
				</span>
			</div>

			<div class="header-actions">
				<button
					class="action-btn"
					class:action-active={showDetails}
					aria-expanded={showDetails}
					onclick={() => (toggled = { id: conversation.id, open: !showDetails })}
				>
					📝 {showDetails ? 'Hide terms' : 'Terms'}
				</button>
				{#key conversation.id}
					<SafetyActions
						userId={conversation.participantId}
						name={conversation.participantName}
						matchId={conversation.id}
						canSkip={conversation.status !== 'confirmed'}
						onClosed={() => messages.removeConversation(conversation.id)}
					/>
				{/key}
			</div>
		</div>

		{#if showDetails}
			{#key conversation.id}
				<div class="details">
					<MatchBrief matchId={conversation.id} />
					<EngagementPanel
						matchId={conversation.id}
						onStatusChange={(status) => messages.setConversationStatus(conversation.id, status)}
					/>
					{#if conversation.status === 'confirmed'}
						<ReviewForm matchId={conversation.id} partnerName={conversation.participantName} />
					{/if}
				</div>
			{/key}
		{/if}

		<!-- Messages Area -->
		<div class="messages-area" bind:this={messagesEl}>
			{#each messages.messages as msg, i (msg.id)}
				{#if shouldShowDate(i)}
					<div class="date-divider">
						<span class="date-label">{formatDay(msg.timestamp)}</span>
					</div>
				{/if}

				<div class="message-row" class:sent={msg.isMe} class:received={!msg.isMe}>
					{#if !msg.isMe}
						<div class="msg-avatar">
							{initials(conversation.participantName)}
						</div>
					{/if}

					<div class="msg-content">
						<div class="msg-bubble" class:sent-bubble={msg.isMe} class:received-bubble={!msg.isMe}>
							<p class="msg-text">{msg.text}</p>
						</div>
						{#if msg.id.startsWith('failed-')}
							<button class="retry" onclick={() => messages.retry(msg.id)}>
								Not sent. Tap to retry
							</button>
						{:else}
							<span class="msg-time" class:time-sent={msg.isMe}>{formatTime(msg.timestamp)}</span>
						{/if}
					</div>
				</div>
			{/each}
			{#if messages.messages.length === 0 && !messages.error}
				<p class="thread-empty">No messages yet. Say hello and discuss the scope.</p>
			{/if}
			{#if messages.error}
				<p class="message-error" role="alert">{messages.error}</p>
			{/if}
		</div>

<!-- Input Area -->
		{#if showEmoji}
			<div class="emoji-picker">
				{#each emojis as emoji}
					<button onclick={() => (inputText += emoji)}>{emoji}</button>
				{/each}
			</div>
		{/if}
		<div class="chat-input-area">
			<div class="input-wrap">
				<input
					type="text"
					class="message-input"
					placeholder="Write a message…"
					bind:value={inputText}
					onkeydown={handleKeydown}
					aria-label="Type a message"
					maxlength="4000"
				/>
				<button
					class="emoji-btn"
					aria-label="Emoji"
					aria-expanded={showEmoji}
					onclick={() => (showEmoji = !showEmoji)}
				>
					😊
				</button>
			</div>

			{#if inputText.trim()}
				<button class="send-btn" onclick={handleSend} aria-label="Send message">
					<span class="send-icon">➤</span>
				</button>
			{:else}
				<button
					class="input-action-btn"
					aria-label="Send a thumbs up"
					onclick={() => messages.sendMessage('👍')}
				>
					👍
				</button>
			{/if}
		</div>
	</div>
{:else}
	<div class="no-conversation">
		<div class="no-chat-illustration">
			<span class="big-icon">💬</span>
		</div>
		<h3 class="no-chat-title">Your Messages</h3>
		<p class="no-chat-desc">Pick a match to discuss the work and agree the terms</p>
	</div>
{/if}

<style>
	.messenger-chat {
		display: flex;
		flex-direction: column;
		height: 100%;
		background: var(--bg);
	}

	/* Header */
	.chat-header {
		position: relative;
		z-index: 5;
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.75rem 1rem;
		border-bottom: 1px solid var(--border);
		background: rgba(11, 17, 34, 0.8);
		backdrop-filter: blur(12px);
		flex-shrink: 0;
	}

	.back-btn {
		display: none;
		align-items: center;
		justify-content: center;
		width: 34px;
		height: 34px;
		border-radius: 50%;
		background: var(--surface);
		border: 1px solid var(--border);
		color: var(--text);
		cursor: pointer;
		font-size: 1rem;
		transition: all 0.2s ease;
		flex-shrink: 0;
	}

	.back-btn:hover {
		background: var(--surface-2);
		border-color: var(--gold);
	}

	.back-arrow {
		transition: transform 0.2s ease;
	}

	.back-btn:hover .back-arrow {
		transform: translateX(-2px);
	}

	.header-avatar-wrap {
		position: relative;
		flex-shrink: 0;
	}

	.header-avatar {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: linear-gradient(135deg, #5b8cff, #4a75e0);
		color: #fff;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.85rem;
		font-weight: 700;
		font-family: var(--font-display);
	}

	.header-info {
		flex: 1;
		min-width: 0;
	}

	.header-name {
		font-size: 0.95rem;
		font-weight: 600;
		color: var(--text);
		font-family: var(--font-display);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}

	.header-status {
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		font-size: 0.72rem;
		color: var(--text-3);
		display: block;
	}

	.header-actions {
		display: flex;
		gap: 0.35rem;
		flex-shrink: 0;
	}

	.action-btn {
		height: 36px;
		padding: 0 0.9rem;
		border-radius: 999px;
		background: var(--surface);
		border: 1px solid var(--border);
		color: var(--text-2);
		cursor: pointer;
		gap: 0.3rem;
		font-size: 0.8rem;
		font-weight: 600;
		white-space: nowrap;
		display: flex;
		align-items: center;
		justify-content: center;
		transition: all 0.2s ease;
	}

	.action-btn:hover {
		background: var(--surface-2);
		border-color: rgba(91, 140, 255, 0.4);
	}

	.action-btn.action-active {
		border-color: rgba(255, 215, 0, 0.45);
		background: rgba(255, 215, 0, 0.1);
	}

	.details {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding: 0.9rem 1.25rem;
		flex-shrink: 0;
		max-height: 55%;
		overflow-y: auto;
		border-bottom: 1px solid var(--border);
	}

	/* Messages Area */
	.messages-area {
		flex: 1;
		overflow-y: auto;
		padding: 1rem 1.5rem;
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}

	.message-error {
		color: #fca5a5;
		font-size: 0.8rem;
		padding: 0.5rem 0.7rem;
		background: rgba(127, 29, 29, 0.25);
		border-radius: 0.5rem;
	}

	.messages-area::-webkit-scrollbar {
		width: 5px;
	}

	.messages-area::-webkit-scrollbar-track {
		background: transparent;
	}

	.messages-area::-webkit-scrollbar-thumb {
		background: #1c2747;
		border-radius: 4px;
	}

	.date-divider {
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 0.75rem 0;
	}

	.date-label {
		font-size: 0.68rem;
		font-weight: 600;
		color: var(--text-3);
		background: var(--surface);
		padding: 0.25rem 0.85rem;
		border-radius: 999px;
		border: 1px solid var(--border);
	}

	.message-row {
		display: flex;
		align-items: flex-end;
		gap: 0.5rem;
		max-width: 70%;
		animation: msgIn 0.25s ease both;
	}

	.message-row.sent {
		align-self: flex-end;
		flex-direction: row-reverse;
	}

	.message-row.received {
		align-self: flex-start;
	}

	.msg-avatar {
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: linear-gradient(135deg, #5b8cff, #4a75e0);
		color: #fff;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.6rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.msg-content {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.msg-bubble {
		padding: 0.6rem 0.85rem;
		border-radius: 1.15rem;
		position: relative;
		word-wrap: break-word;
		overflow-wrap: break-word;
	}

	.received-bubble {
		background: var(--surface-2);
		color: var(--text);
		border: 1px solid var(--border);
		border-bottom-left-radius: 0.35rem;
	}

	.sent-bubble {
		background: linear-gradient(135deg, #5b8cff, #4a75e0);
		color: #fff;
		border-bottom-right-radius: 0.35rem;
		box-shadow: 0 4px 14px -4px rgba(91, 140, 255, 0.35);
	}

	.msg-text {
		font-size: 0.9rem;
		line-height: 1.45;
		margin: 0;
	}

	.msg-time {
		font-size: 0.62rem;
		color: var(--text-3);
		padding: 0 0.3rem;
	}

	.time-sent {
		text-align: right;
	}

	/* Input Area */
	.chat-input-area {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.75rem 1rem;
		border-top: 1px solid var(--border);
		background: rgba(11, 17, 34, 0.8);
		backdrop-filter: blur(12px);
		flex-shrink: 0;
	}

	.input-action-btn {
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: transparent;
		border: none;
		cursor: pointer;
		font-size: 1.1rem;
		display: flex;
		align-items: center;
		justify-content: center;
		transition: background 0.15s ease;
		flex-shrink: 0;
	}

	.input-action-btn:hover {
		background: var(--surface);
	}

	.input-wrap {
		flex: 1;
		position: relative;
		display: flex;
		align-items: center;
	}

	.message-input {
		width: 100%;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: 999px;
		padding: 0.6rem 2.5rem 0.6rem 1rem;
		color: var(--text);
		font-size: 0.9rem;
		font-family: inherit;
		outline: none;
		transition: border-color 0.2s ease, box-shadow 0.2s ease;
	}

	.message-input:focus {
		border-color: #5b8cff;
		box-shadow: 0 0 0 3px rgba(91, 140, 255, 0.12);
	}

	.message-input::placeholder {
		color: var(--text-3);
	}

	.emoji-btn {
		position: absolute;
		right: 0.5rem;
		top: 50%;
		transform: translateY(-50%);
		background: none;
		border: none;
		cursor: pointer;
		font-size: 1.1rem;
		opacity: 0.6;
		transition: opacity 0.2s ease;
	}

	.emoji-btn:hover {
		opacity: 1;
	}

	.send-btn {
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: linear-gradient(135deg, #5b8cff, #4a75e0);
		border: none;
		color: #fff;
		cursor: pointer;
		display: flex;
		align-items: center;
		justify-content: center;
		transition: all 0.2s ease;
		box-shadow: 0 4px 14px -4px rgba(91, 140, 255, 0.5);
		flex-shrink: 0;
		animation: fadeIn 0.2s ease;
	}

	.send-btn:hover {
		transform: translateY(-1px);
		box-shadow: 0 6px 20px -4px rgba(91, 140, 255, 0.6);
	}

	.send-icon {
		font-size: 0.9rem;
		transform: rotate(-45deg);
		margin-left: 1px;
	}

	/* No conversation state */
	.no-conversation {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		height: 100%;
		text-align: center;
		padding: 2rem;
	}

	.no-chat-illustration {
		margin-bottom: 1rem;
	}

	.big-icon {
		font-size: 4rem;
		opacity: 0.7;
	}

	.no-chat-title {
		font-family: var(--font-display);
		font-size: 1.35rem;
		font-weight: 700;
		color: var(--text);
		margin-bottom: 0.4rem;
	}

	.no-chat-desc {
		font-size: 0.9rem;
		color: var(--text-3);
	}

	@keyframes msgIn {
		from { opacity: 0; transform: translateY(8px); }
		to { opacity: 1; transform: translateY(0); }
	}

	@keyframes fadeIn {
		from { opacity: 0; transform: scale(0.9); }
		to { opacity: 1; transform: scale(1); }
	}

	img.header-avatar {
		object-fit: cover;
	}

	.msg-text {
		white-space: pre-wrap;
	}

	.thread-empty {
		margin: auto;
		color: var(--text-3);
		font-size: 0.85rem;
		text-align: center;
	}

	.retry {
		background: none;
		border: none;
		color: var(--danger);
		font-size: 0.7rem;
		cursor: pointer;
		text-align: right;
	}

	.emoji-picker {
		display: flex;
		flex-wrap: wrap;
		gap: 0.2rem;
		padding: 0.5rem 1rem;
		border-top: 1px solid var(--border);
	}

	.emoji-picker button {
		background: none;
		border: none;
		font-size: 1.3rem;
		padding: 0.25rem 0.35rem;
		cursor: pointer;
		border-radius: 0.5rem;
	}

	.emoji-picker button:hover {
		background: var(--surface);
	}

	@media (max-width: 760px) {
		.back-btn {
			display: flex;
		}

	.message-row {
			max-width: 85%;
		}

		.messages-area {
			padding: 0.75rem 0.75rem;
		}
	}
</style>
