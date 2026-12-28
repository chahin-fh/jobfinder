import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';
import { namesFor } from '$lib/server/profiles';

export async function GET(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();

	const { data, error } = await auth.supabase
		.from('blocks')
		.select('blocked_id')
		.eq('blocker_id', auth.user.id);
	if (error) return json({ blocked: [] });

	const ids = (data ?? []).map((b) => b.blocked_id as string);
	const names = await namesFor(auth.supabase, ids);
	return json({ blocked: ids.map((id) => ({ id, name: names.get(id) ?? 'User' })) });
}

export async function DELETE(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();

	const { error } = await auth.supabase
		.from('blocks')
		.delete()
		.eq('blocker_id', auth.user.id)
		.eq('blocked_id', event.url.searchParams.get('userId') ?? '');
	if (error) return json({ error: error.message }, { status: 500 });
	return json({ success: true });
}

export async function POST(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	const { supabase, user } = auth;

	const body = await event.request.json().catch(() => ({}));
	if (typeof body.userId !== 'string' || body.userId === user.id) {
		return json({ error: 'Invalid user' }, { status: 400 });
	}

	const { error } = await supabase.from('blocks').insert({
		blocker_id: user.id,
		blocked_id: body.userId
	});
	// Already blocked counts as success.
	if (error && error.code !== '23505') return json({ error: error.message }, { status: 500 });
	return json({ success: true });
}
