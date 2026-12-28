import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';
import { counterpartId, loadMatchForUser, roleInMatch } from '$lib/server/matches';

/** The project brief and state of one match. */
export async function GET(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	const { supabase, user } = auth;

	const match = await loadMatchForUser(supabase, event.params.id, user.id);
	if (!match) return json({ error: 'Match not found' }, { status: 404 });

	const { data } = await supabase
		.from('matches')
		.select('budget, deadline, brief, freelancer_note')
		.eq('id', match.id)
		.maybeSingle();

	return json({
		status: match.status,
		role: roleInMatch(match, user.id),
		otherId: counterpartId(match, user.id),
		budget: data?.budget ?? null,
		deadline: data?.deadline ?? null,
		brief: data?.brief ?? '',
		freelancerNote: data?.freelancer_note ?? ''
	});
}
