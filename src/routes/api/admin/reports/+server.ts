import { json, type RequestEvent } from '@sveltejs/kit';
import { requireAdmin, adminError } from '$lib/server/admin';
import { namesFor } from '$lib/server/profiles';

export async function GET(event: RequestEvent) {
	const admin = await requireAdmin(event);
	if (!admin) return adminError();

	const { data, error } = await admin.supabase
		.from('reports')
		.select('*')
		.eq('status', 'open')
		.order('created_at', { ascending: true })
		.limit(100);
	if (error) return json({ error: error.message }, { status: 500 });

	const rows = data ?? [];
	const names = await namesFor(
		admin.supabase,
		rows.flatMap((r) => [r.reporter_id, r.reported_id])
	);

	return json({
		reports: rows.map((r) => ({
			id: r.id,
			reason: r.reason,
			details: r.details,
			createdAt: r.created_at,
			reportedId: r.reported_id,
			reportedName: names.get(r.reported_id) ?? 'Suspended user',
			reporterName: names.get(r.reporter_id) ?? 'Suspended user'
		}))
	});
}

export async function POST(event: RequestEvent) {
	const admin = await requireAdmin(event);
	if (!admin) return adminError();

	const body = await event.request.json().catch(() => ({}));
	if (typeof body.id !== 'string' || !['resolved', 'dismissed'].includes(body.status)) {
		return json({ error: 'Invalid action' }, { status: 400 });
	}

	const { error } = await admin.supabase
		.from('reports')
		.update({ status: body.status, resolved_at: new Date().toISOString() })
		.eq('id', body.id);
	if (error) return json({ error: error.message }, { status: 500 });
	return json({ success: true });
}
