import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params }) => {
	const { user } = await locals.safeGetSession();
	if (!user) redirect(303, '/app');
	const db = locals.supabase;
	const id = params.id;

	const { data: person } = await db
		.from('public_profiles')
		.select('*')
		.eq('id', id)
		.eq('role', 'freelancer')
		.maybeSingle();
	if (!person) error(404, 'This profile is not available');

	const [skills, portfolio, languages, reviews, categories] = await Promise.all([
		db.from('public_skills').select('name, icon, level').eq('profile_id', id).order('sort_order'),
		db
			.from('public_portfolio')
			.select('title, category, icon, year, blurb')
			.eq('profile_id', id)
			.order('sort_order'),
		db.from('public_languages').select('name').eq('profile_id', id).order('sort_order'),
		db
			.from('public_reviews')
			.select('reviewer_name, rating, text, created_at')
			.eq('profile_id', id)
			.order('created_at', { ascending: false })
			.limit(50),
		db.from('categories').select('id, name, icon').eq('status', 'approved').order('name')
	]);

	return {
		person,
		skills: skills.data ?? [],
		portfolio: portfolio.data ?? [],
		languages: (languages.data ?? []).map((l) => l.name as string),
		reviews: reviews.data ?? [],
		categories: categories.data ?? []
	};
};
