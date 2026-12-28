import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdminStats } from '$lib/types';

/**
 * Count rows matching a Supabase query (head-only, no data transferred).
 */
async function countRows(query: any): Promise<number> {
	const { count: c, error } = await query;
	if (error) throw new Error(error.message);
	return c ?? 0;
}

/** The last `n` UTC dates as YYYY-MM-DD, oldest first. */
function dayKeys(n: number, now: number = Date.now()): string[] {
	return Array.from({ length: n }, (_, i) =>
		new Date(now - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10)
	);
}

function dailyCounts(
	days: string[],
	users: { created_at: string }[],
	matches: { created_at: string }[]
) {
	const count = (rows: { created_at: string }[], day: string) =>
		rows.filter((r) => r.created_at.startsWith(day)).length;
	return days.map((date) => ({ date, users: count(users, date), matches: count(matches, date) }));
}

/**
 * Load all admin dashboard stats from the database.
 * Shared by the dashboard page server and the /api/admin/stats endpoint.
 */
export async function loadAdminStats(supabase: SupabaseClient): Promise<AdminStats> {
	const [
		profileCount,
		clients,
		freelancers,
		totalMatches,
		confirmedMatches,
		chatMessages,
		waitingQueue,
		pendingCategories
	] = await Promise.all([
		countRows(supabase.from('profiles').select('*', { count: 'exact', head: true })),
		countRows(supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'client')),
		countRows(supabase.from('profiles').select('*', { count: 'exact', head: true }).eq('role', 'freelancer')),
		countRows(supabase.from('matches').select('*', { count: 'exact', head: true })),
		countRows(supabase.from('matches').select('*', { count: 'exact', head: true }).eq('status', 'confirmed')),
		countRows(supabase.from('chat_messages').select('*', { count: 'exact', head: true })),
		countRows(supabase.from('queue_entries').select('*', { count: 'exact', head: true }).eq('status', 'waiting')),
		countRows(supabase.from('categories').select('*', { count: 'exact', head: true }).eq('status', 'pending'))
	]);

	// Real signup count straight from auth.users (admins only, via SECURITY
	// DEFINER). Falls back to the profile count before migration 005 is applied.
	const { data: authUsers, error: authUsersError } = await supabase.rpc('admin_user_count');
	const totalUsers = !authUsersError && authUsers != null ? Number(authUsers) : profileCount;

	const { data: recentMatches } = await supabase
		.from('matches')
		.select(
			'id, status, created_at, client:profiles!client_id(name), freelancer:profiles!freelancer_id(name), category:categories(name)'
		)
		.order('created_at', { ascending: false })
		.limit(5);

	// These need migration 009; before it they simply read as empty.
	const [reports, heldRows] = await Promise.all([
		supabase.from('reports').select('*', { count: 'exact', head: true }).eq('status', 'open'),
		supabase.from('payments').select('amount_cents, currency').eq('status', 'held')
	]);
	const held: Record<string, number> = {};
	for (const row of heldRows.data ?? []) {
		held[row.currency] = (held[row.currency] ?? 0) + Number(row.amount_cents);
	}

	const since = dayKeys(14);
	const [newUsers, newMatches] = await Promise.all(
		['profiles', 'matches'].map((table) =>
			supabase
				.from(table)
				.select('created_at')
				.gte('created_at', `${since[0]}T00:00:00Z`)
				.limit(5000)
		)
	);

	return {
		openReports: reports.count ?? 0,
		held,
		daily: dailyCounts(since, newUsers.data ?? [], newMatches.data ?? []),
		totalUsers,
		clients,
		freelancers,
		totalMatches,
		confirmedMatches,
		chatMessages,
		waitingQueue,
		pendingCategories,
		recentMatches: (recentMatches ?? []).map((m: any) => ({
			id: m.id,
			clientName: m.client?.name ?? 'Unknown',
			freelancerName: m.freelancer?.name ?? 'Unknown',
			category: m.category?.name ?? '—',
			status: m.status,
			createdAt: m.created_at
		}))
	};
}
