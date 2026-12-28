import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';

/** Closes a match that hasn't been agreed, freeing both sides. */
export async function POST(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();

	const { error } = await auth.supabase.rpc('skip_match', { p_match_id: event.params.id });
	if (error) return json({ error: error.message }, { status: 400 });
	return json({ success: true });
}
