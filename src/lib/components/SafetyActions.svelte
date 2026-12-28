<script lang="ts">
	/** Skip, block and report for one person. */
	let {
		userId,
		name,
		matchId,
		canSkip = false,
		onClosed
	}: {
		userId: string;
		name: string;
		matchId?: string;
		canSkip?: boolean;
		/** Called after a skip or block, when the conversation is gone. */
		onClosed?: (reason: 'skip' | 'block') => void;
	} = $props();

	let view = $state<'closed' | 'menu' | 'report' | 'block' | 'skip'>('closed');
	let reason = $state('spam');
	let details = $state('');
	let busy = $state(false);
	let message = $state('');

	async function post(url: string, body: Record<string, unknown> = {}) {
		busy = true;
		message = '';
		try {
			const res = await fetch(url, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(body)
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data.error ?? 'Something went wrong');
			return true;
		} catch (err) {
			message = err instanceof Error ? err.message : 'Something went wrong';
			return false;
		} finally {
			busy = false;
		}
	}

	async function skip() {
		if (await post(`/api/matches/${matchId}/skip`)) onClosed?.('skip');
	}

	async function block() {
		if (await post('/api/blocks', { userId })) onClosed?.('block');
	}

	async function report() {
		if (await post('/api/reports', { userId, matchId, reason, details })) {
			view = 'menu';
			details = '';
			message = 'Report sent. An admin will review it.';
		}
	}
</script>

<div class="safety">
	<button
		class="more"
		aria-label="More options"
		aria-expanded={view !== 'closed'}
		onclick={() => (view = view === 'closed' ? 'menu' : 'closed')}
	>
		⋯
	</button>

	{#if view !== 'closed'}
		<div class="pop">
			{#if view === 'menu'}
				{#if canSkip}
					<button class="item" onclick={() => (view = 'skip')}>Skip this match</button>
				{/if}
				<button class="item" onclick={() => (view = 'report')}>Report {name}</button>
				<button class="item danger" onclick={() => (view = 'block')}>Block {name}</button>
			{:else if view === 'report'}
				<select class="input" bind:value={reason} aria-label="Reason">
					<option value="spam">Spam</option>
					<option value="abuse">Abusive behaviour</option>
					<option value="scam">Scam or fraud</option>
					<option value="other">Something else</option>
				</select>
				<textarea
					class="input"
					rows="3"
					maxlength="1000"
					placeholder="What happened?"
					bind:value={details}
				></textarea>
				<button class="btn btn-gold" disabled={busy} onclick={report}>Send report</button>
			{:else}
				<p>
					{view === 'skip'
						? `Close this conversation with ${name}? You won't be matched with each other again.`
						: `Block ${name}? They can't message or match with you, and open conversations close.`}
				</p>
				<div class="row">
					<button class="btn" onclick={() => (view = 'menu')}>Back</button>
					<button class="btn btn-gold" disabled={busy} onclick={view === 'skip' ? skip : block}>
						{view === 'skip' ? 'Skip' : 'Block'}
					</button>
				</div>
			{/if}
			{#if message}<p role="status">{message}</p>{/if}
		</div>
	{/if}
</div>

<style>
	.safety {
		position: relative;
		flex-shrink: 0;
	}

	.more {
		width: 34px;
		height: 34px;
		border-radius: 50%;
		background: var(--surface);
		border: 1px solid var(--border);
		color: var(--text-2);
		cursor: pointer;
		font-size: 1rem;
	}

	.pop {
		position: absolute;
		right: 0;
		top: calc(100% + 0.4rem);
		z-index: 60;
		width: 250px;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0.6rem;
		background: var(--surface-2);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius);
		box-shadow: var(--shadow-card);
		text-align: left;
	}

	.item {
		background: none;
		border: none;
		color: var(--text);
		font: inherit;
		font-size: 0.85rem;
		text-align: left;
		padding: 0.45rem 0.5rem;
		border-radius: var(--radius-sm);
		cursor: pointer;
	}

	.item:hover {
		background: var(--surface);
	}

	.item.danger {
		color: var(--danger);
	}

	p {
		color: var(--text-2);
		font-size: 0.8rem;
		line-height: 1.45;
	}

	.row {
		display: flex;
		justify-content: flex-end;
		gap: 0.5rem;
	}
</style>
