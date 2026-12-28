import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';
import { firstRow, matchPayload, queueExpiry, type TryMatchRow } from '$lib/server/matching';
import { announceMatch } from '$lib/server/email';
import { namesFor } from '$lib/server/profiles';

export async function POST(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	const { supabase, user } = auth;

	// maybeSingle + explicit ordering: a user can legitimately have more than one
	// historical entry, and `.single()` would error on that.
	const { data: myEntry } = await supabase
		.from('queue_entries')
		.select('id, role, category_ids, status, created_at')
		.eq('user_id', user.id)
		.order('created_at', { ascending: false })
		.limit(1)
		.maybeSingle();

	if (!myEntry || myEntry.status === 'cancelled') {
		return json({ matched: false, expired: true });
	}

	const mySide = myEntry.role === 'client' ? 'client_id' : 'freelancer_id';

	// Someone else's search claimed this entry: find the thread it created.
	if (myEntry.status === 'matched') {
		const { data: match, error } = await supabase
			.from('matches')
			.select('id, client_id, freelancer_id, category:categories(*)')
			.eq(mySide, user.id)
			.neq('status', 'cancelled')
			.gte('created_at', myEntry.created_at)
			.order('created_at', { ascending: false })
			.limit(1)
			.maybeSingle();

		if (error) {
			return json({ error: error.message }, { status: 500 });
		}
		if (!match) return json({ matched: false, expired: true });

		const otherId = myEntry.role === 'client' ? match.freelancer_id : match.client_id;
		const names = await namesFor(supabase, [otherId]);
		const category = Array.isArray(match.category) ? match.category[0] : match.category;

		return json({
			matched: true,
			match: {
				matchedUserId: otherId,
				matchedName: names.get(otherId) ?? 'User',
				role: myEntry.role === 'client' ? 'freelancer' : 'client',
				category,
				chatId: match.id
			}
		});
	}

	// Heartbeat: keep this search alive while the tab is still polling.
	await supabase
		.from('queue_entries')
		.update({ expires_at: queueExpiry() })
		.eq('id', myEntry.id)
		.eq('status', 'waiting')
		.eq('notify', false);

	const { data: rows, error } = await supabase.rpc('try_match', {
		p_user_id: user.id,
		p_role: myEntry.role,
		p_category_ids: myEntry.category_ids
	});

	if (error) {
		return json({ error: error.message }, { status: 500 });
	}

	const matched = firstRow<TryMatchRow>(rows);
	if (matched) {
		await announceMatch(supabase, matched.match_id, event.url.origin);
		return json({ matched: true, match: matchPayload(matched, myEntry.role) });
	}

	return json({ matched: false });
}
