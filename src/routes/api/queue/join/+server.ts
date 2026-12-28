import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';
import {
	alertExpiry,
	cleanBrief,
	cleanCategoryIds,
	firstRow,
	matchPayload,
	queueExpiry,
	type TryMatchRow
} from '$lib/server/matching';
import { announceMatch } from '$lib/server/email';

export async function POST(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	const { supabase, user } = auth;

	const body = await event.request.json().catch(() => ({}));
	const role = body.role === 'client' || body.role === 'freelancer' ? body.role : null;
	const categoryIds = cleanCategoryIds(body.category_ids);

	// "Notify me": the entry waits for days without the tab being open.
	const notify = body.notify === true;

	if (!role || categoryIds.length === 0) {
		return json({ error: 'Role and category_ids are required' }, { status: 400 });
	}

	// Keep the stored role in sync without overwriting a name edited on the profile.
	const { data: profile } = await supabase
		.from('profiles')
		.select('id, role, suspended_at')
		.eq('id', user.id)
		.maybeSingle();

	if (profile?.suspended_at) {
		return json({ error: 'Your account is suspended' }, { status: 403 });
	}

	const { error: profileError } = !profile
		? await supabase.from('profiles').insert({
				id: user.id,
				name: user.user_metadata?.name ?? user.email?.split('@')[0] ?? 'User',
				role
			})
		: profile.role !== role
			? await supabase.from('profiles').update({ role }).eq('id', user.id)
			: { error: null };

	if (profileError) {
		return json({ error: profileError.message }, { status: 500 });
	}

	// A new search replaces any earlier one (which may hold other categories).
	const { error: staleError } = await supabase
		.from('queue_entries')
		.update({ status: 'cancelled' })
		.eq('user_id', user.id)
		.eq('status', 'waiting');

	if (staleError) {
		return json({ error: staleError.message }, { status: 500 });
	}

	const { data: queueEntry, error: queueError } = await supabase
		.from('queue_entries')
		.insert({
			user_id: user.id,
			role,
			category_ids: categoryIds,
			expires_at: notify ? alertExpiry() : queueExpiry(),
			notify,
			...cleanBrief(body)
		})
		.select()
		.single();

	if (queueError) {
		return json({ error: queueError.message }, { status: 500 });
	}

	// All matching happens inside one atomic, server-side function: it respects
	// RLS-safe privacy (no cross-user reads) and can't create a duplicate match
	// for the same pair + category.
	const { data: rows, error: matchError } = await supabase.rpc('try_match', {
		p_user_id: user.id,
		p_role: role,
		p_category_ids: categoryIds
	});

	if (matchError) {
		return json({ error: matchError.message }, { status: 500 });
	}

	const matched = firstRow<TryMatchRow>(rows);
	if (matched) {
		await announceMatch(supabase, matched.match_id, event.url.origin);
		return json({ matched: true, match: matchPayload(matched, role) });
	}

	return json({ matched: false, queueEntry });
}
