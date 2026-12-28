<script lang="ts">
	type Report = {
		id: string;
		reason: string;
		details: string;
		createdAt: string;
		reportedId: string;
		reportedName: string;
		reporterName: string;
	};

	let { onChange }: { onChange: () => void } = $props();

	let reports = $state<Report[]>([]);
	let loading = $state(true);
	let error = $state('');
	let busy = $state(false);

	async function load() {
		const res = await fetch('/api/admin/reports').catch(() => null);
		const data = await res?.json().catch(() => null);
		loading = false;
		error = res?.ok ? '' : (data?.error ?? 'Could not load reports');
		if (res?.ok) reports = data.reports;
	}

	$effect(() => {
		load();
	});

	async function post(url: string, body: Record<string, unknown>) {
		const res = await fetch(url, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body)
		}).catch(() => null);
		if (!res?.ok) error = (await res?.json().catch(() => null))?.error ?? 'Could not save';
		return Boolean(res?.ok);
	}

	async function close(report: Report, status: 'resolved' | 'dismissed', suspend = false) {
		if (suspend && !confirm(`Suspend ${report.reportedName}?`)) return;
		busy = true;
		error = '';
		const ok = !suspend || (await post('/api/admin/users', { id: report.reportedId, suspended: true }));
		if (ok && (await post('/api/admin/reports', { id: report.id, status }))) {
			await load();
			onChange();
		}
		busy = false;
	}
</script>

{#if error}<p class="err" role="alert">{error}</p>{/if}

<div class="list">
	{#each reports as report (report.id)}
		<article class="panel-card">
			<p>
				<strong>{report.reportedName}</strong> reported for <strong>{report.reason}</strong>
			</p>
			<p class="muted">
				By {report.reporterName} · {new Date(report.createdAt).toLocaleString()}
			</p>
			{#if report.details}<p class="details">{report.details}</p>{/if}
			<div class="actions">
				<button class="btn btn-gold" disabled={busy} onclick={() => close(report, 'resolved', true)}>
					Suspend user
				</button>
				<button class="btn" disabled={busy} onclick={() => close(report, 'resolved')}>Mark resolved</button>
				<button class="btn" disabled={busy} onclick={() => close(report, 'dismissed')}>Dismiss</button>
			</div>
		</article>
	{:else}
		<p class="muted">{loading ? 'Loading…' : 'No open reports.'}</p>
	{/each}
</div>

<style>
	.list {
		display: flex;
		flex-direction: column;
		gap: 0.7rem;
	}

	.muted {
		color: var(--text-3);
		font-size: 0.8rem;
	}

	.details {
		margin-top: 0.5rem;
		color: var(--text-2);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.8rem;
	}

	.err {
		color: var(--danger);
	}
</style>
