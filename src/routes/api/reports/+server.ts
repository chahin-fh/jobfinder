import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';

const REASONS = ['spam', 'abuse', 'scam', 'other'];

export async function POST(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	const { supabase, user } = auth;

	const body = await event.request.json().catch(() => ({}));
	if (typeof body.userId !== 'string' || body.userId === user.id || !REASONS.includes(body.reason)) {
		return json({ error: 'Pick a reason' }, { status: 400 });
	}

	const { error } = await supabase.from('reports').insert({
		reporter_id: user.id,
		reported_id: body.userId,
		match_id: typeof body.matchId === 'string' ? body.matchId : null,
		reason: body.reason,
		details: typeof body.details === 'string' ? body.details.trim().slice(0, 1000) : ''
	});
	if (error) return json({ error: error.message }, { status: 500 });
	return json({ success: true }, { status: 201 });
}
