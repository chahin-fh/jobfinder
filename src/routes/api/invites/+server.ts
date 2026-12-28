import { json, type RequestEvent } from '@sveltejs/kit';
import { requireUser, unauthorized } from '$lib/server/auth';
import { emailMatchPartner } from '$lib/server/email';

/** A client opens a conversation with a freelancer from the directory. */
export async function POST(event: RequestEvent) {
	const auth = await requireUser(event);
	if (!auth) return unauthorized();
	const { supabase, user } = auth;

	const body = await event.request.json().catch(() => ({}));
	const message = typeof body.message === 'string' ? body.message.trim().slice(0, 300) : '';
	if (typeof body.freelancerId !== 'string' || typeof body.categoryId !== 'string' || !message) {
		return json({ error: 'Pick a category and write a short message' }, { status: 400 });
	}

	const { data: matchId, error } = await supabase.rpc('invite_freelancer', {
		p_freelancer_id: body.freelancerId,
		p_category_id: body.categoryId,
		p_brief: message
	});
	if (error) return json({ error: error.message }, { status: 400 });

	const { error: messageError } = await supabase
		.from('chat_messages')
		.insert({ match_id: matchId, sender_id: user.id, text: message });
	if (messageError) return json({ error: messageError.message }, { status: 500 });

	await emailMatchPartner(supabase, matchId, {
		subject: 'You have an invitation on JobFinder',
		text: `${user.user_metadata?.name ?? 'A client'} invited you to chat:\n\n"${message}"\n\n${event.url.origin}/messages?match=${matchId}`
	});

	return json({ matchId });
}
