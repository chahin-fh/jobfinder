import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';

export async function POST(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	const { supabase, user } = auth;

	// Signing out keeps "notify me" alerts; cancelling a search removes them.
	const body = await event.request.json().catch(() => ({}));
	let query = supabase
		.from('queue_entries')
		.update({ status: 'cancelled' })
		.eq('user_id', user.id)
		.eq('status', 'waiting');
	if (body.keepAlerts === true) query = query.eq('notify', false);
	const { error } = await query;

	if (error) {
		return json({ error: error.message }, { status: 500 });
	}

	return json({ success: true });
}
