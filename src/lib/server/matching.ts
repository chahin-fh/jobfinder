import type { MatchResult, UserRole } from '$lib/types';

/** Row shape returned by the `try_match` SQL function. */
export interface TryMatchRow {
	match_id: string;
	counterpart_id: string;
	counterpart_name: string | null;
	category_id: string;
	category_name: string | null;
	category_icon: string | null;
	category_description: string | null;
}

/**
 * A search stays open only while its owner keeps polling, so a closed tab can't
 * leave a ghost in the queue. Generous enough for throttled background tabs.
 */
export function queueExpiry(now: number = Date.now()): string {
	return new Date(now + 3 * 60_000).toISOString();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How long a "notify me" alert stays in the queue. */
export function alertExpiry(now: number = Date.now()): string {
	return new Date(now + 7 * 24 * 60 * 60_000).toISOString();
}

/** The optional project brief (budget, deadline, two lines). */
export function cleanBrief(body: { budget?: unknown; deadline?: unknown; brief?: unknown }) {
	const budget = Number(body.budget);
	const deadline = typeof body.deadline === 'string' ? body.deadline : '';
	const valid =
		/^\d{4}-\d{2}-\d{2}$/.test(deadline) &&
		new Date(`${deadline}T00:00:00Z`).toJSON()?.startsWith(deadline);
	return {
		budget: Number.isFinite(budget) && budget > 0 ? Math.min(budget, 1_000_000) : null,
		deadline: valid ? deadline : null,
		brief: typeof body.brief === 'string' ? body.brief.trim().slice(0, 300) : ''
	};
}

/** Unique, well-formed category ids only (anything else would fail in Postgres). */
export function cleanCategoryIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const ids = value.filter((id): id is string => typeof id === 'string' && UUID.test(id));
	return [...new Set(ids)].slice(0, 20);
}

/** `supabase.rpc()` returns a set function's rows as an array. */
export function firstRow<T>(data: T[] | T | null): T | null {
	if (Array.isArray(data)) return (data[0] as T) ?? null;
	return (data as T) ?? null;
}

/** Maps a `try_match` row into the payload the queue store expects. */
export function matchPayload(row: TryMatchRow, myRole: UserRole): MatchResult {
	return {
		matchedUserId: row.counterpart_id,
		matchedName: row.counterpart_name ?? 'User',
		role: myRole === 'client' ? 'freelancer' : 'client',
		category: {
			id: row.category_id,
			name: row.category_name ?? 'General',
			icon: row.category_icon ?? '💬',
			description: row.category_description ?? ''
		},
		chatId: row.match_id
	};
}
