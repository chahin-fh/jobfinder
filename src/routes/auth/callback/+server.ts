import { redirect, type RequestEvent } from '@sveltejs/kit';

/** Turns the code in an emailed link into a session. */
export async function GET(event: RequestEvent) {
	const code = event.url.searchParams.get('code');
	const next = event.url.searchParams.get('next');
	// Only same-site paths, so the link can't bounce people elsewhere.
	const target = next && /^\/[a-z0-9/-]*$/i.test(next) ? next : '/app';

	if (code) {
		const { error } = await event.locals.supabase.auth.exchangeCodeForSession(code);
		if (!error) redirect(303, target);
	}
	redirect(303, '/reset-password?expired=1');
}
