import { json, type RequestEvent } from '@sveltejs/kit';
import { requireAdmin, adminError } from '$lib/server/admin';

export async function GET(event: RequestEvent) {
	const admin = await requireAdmin(event);
	if (!admin) return adminError();

	const q = (event.url.searchParams.get('q') ?? '')
		.trim()
		.slice(0, 60)
		.replace(/[,()"*]/g, ' ')
		.replace(/[%_\\]/g, '\\$&');

	let query = admin.supabase
		.from('profiles')
		.select('id, name, email, role, verified, is_admin, suspended_at, jobs_done, created_at')
		.order('created_at', { ascending: false })
		.limit(50);
	if (q) query = query.or(`name.ilike.%${q}%,email.ilike.%${q}%`);

	const { data, error } = await query;
	if (error) return json({ error: error.message }, { status: 500 });
	return json({ users: data ?? [] });
}

export async function POST(event: RequestEvent) {
	const admin = await requireAdmin(event);
	if (!admin) return adminError();

	const body = await event.request.json().catch(() => ({}));
	if (typeof body.id !== 'string') return json({ error: 'Invalid user' }, { status: 400 });

	const { error } = await admin.supabase.rpc('admin_set_user', {
		p_user_id: body.id,
		p_suspended: typeof body.suspended === 'boolean' ? body.suspended : null,
		p_verified: typeof body.verified === 'boolean' ? body.verified : null
	});
	if (error) return json({ error: error.message }, { status: 400 });
	return json({ success: true });
}
