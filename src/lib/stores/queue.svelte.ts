import type { UserRole, AuthUser, MatchResult, ChatMessage, AppStep, Category } from '$lib/types';
import { invalidateAll } from '$app/navigation';
import { createClient } from '$lib/supabase';
import { messages as messenger } from '$lib/stores/messages.svelte';
import { notifications } from '$lib/stores/notifications.svelte';
import { mergeMessages } from '$lib/merge';
import { subscribeToInserts } from '$lib/realtime';

interface SessionUser {
	id: string;
	email?: string;
	user_metadata?: { name?: string };
}

class QueueStore {
	step = $state<AppStep>('login');
	user = $state<AuthUser | null>(null);
	isAdmin = $state(false);
	role = $state<UserRole | null>(null);
	selectedCategoryIds = $state<string[]>([]);
	matchResult = $state<MatchResult | null>(null);
	messages = $state<ChatMessage[]>([]);
	searchTime = $state(0);
	/** Optional project brief sent with a search. */
	budget = $state<number | null>(null);
	deadline = $state('');
	brief = $state('');
	/** Set while a "notify me" alert is waiting. */
	alertActive = $state(false);
	categories = $state<Category[]>([]);
	loading = $state(false);
	error = $state('');

	private searchTimer: ReturnType<typeof setInterval> | null = null;
	private _pollInterval: ReturnType<typeof setInterval> | null = null;
	private realtimeUnsub: (() => void) | null = null;
	/** Bumped whenever a search starts or stops, so late responses are ignored. */
	private searchId = 0;
	private polling = false;
	private supabase = createClient();

	get selectedCategories() {
		return this.categories.filter((c) => this.selectedCategoryIds.includes(c.id));
	}

	/** Mirrors the server-verified session into the store. */
	syncSession(user: SessionUser | null | undefined, isAdmin: boolean) {
		if (!user) {
			if (this.user) this.clearUserState();
			return;
		}

		this.isAdmin = isAdmin;
		if (this.user?.id !== user.id) {
			this.user = {
				id: user.id,
				name: user.user_metadata?.name ?? user.email?.split('@')[0] ?? 'User',
				email: user.email ?? ''
			};
		} else if (user.user_metadata?.name && user.user_metadata.name !== this.user.name) {
			this.user.name = user.user_metadata.name;
		}
		if (this.step === 'login' || this.step === 'signup') this.step = 'role';
	}

	async loadCategories() {
		const { data, error } = await this.supabase
			.from('categories')
			.select('*')
			.eq('status', 'approved')
			.order('name');
		if (error) {
			this.error = 'Could not load categories. Check your connection and reload.';
			return;
		}
		this.categories = data ?? [];
	}

	async createCategory(input: { name: string; icon?: string; description?: string }) {
		const res = await fetch('/api/categories', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ ...input, role: this.role })
		});

		const data = await res.json();

		if (!res.ok) {
			throw new Error(data.error || 'Failed to create category');
		}

		const created = data.category as Category;
		// The category is submitted for admin approval - do NOT add it to the
		// selectable list yet; it only appears once the admin approves it.
		return created;
	}

	setRole(role: UserRole) {
		this.role = role;
		this.step = 'categories';
	}

	toggleCategory(categoryId: string) {
		if (this.selectedCategoryIds.includes(categoryId)) {
			this.selectedCategoryIds = this.selectedCategoryIds.filter((id) => id !== categoryId);
		} else {
			this.selectedCategoryIds = [...this.selectedCategoryIds, categoryId];
		}
	}

	async startSearch() {
		if (this.selectedCategoryIds.length === 0 || !this.role) return;

		this.clearTimers();
		const searchId = this.searchId;
		this.error = '';
		this.step = 'searching';
		this.alertActive = false;
		this.searchTime = 0;

		this.searchTimer = setInterval(() => {
			this.searchTime += 1;
		}, 1000);

		try {
			const res = await fetch('/api/queue/join', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					role: this.role,
					category_ids: this.selectedCategoryIds,
					...this.briefPayload()
				})
			});

			const data = await res.json().catch(() => ({}));

			if (searchId !== this.searchId) {
				// Cancelled while joining: make sure we don't stay in the queue.
				if (this.step !== 'searching') void this.leaveQueue();
				return;
			}

			if (!res.ok) {
				this.failSearch(data.error ?? 'Could not start the search. Please try again.');
				return;
			}

			if (data.matched) {
				this.foundMatch(data.match);
				return;
			}

			this.beginPolling();
		} catch {
			if (searchId === this.searchId) {
				this.failSearch('Could not reach the server. Check your connection and try again.');
			}
		}
	}

	private briefPayload() {
		return {
			budget: this.budget,
			deadline: this.role === 'client' ? this.deadline : '',
			brief: this.brief
		};
	}

	/** Stays in the queue for a week; a match arrives as a notification and email. */
	async notifyMe() {
		if (this.selectedCategoryIds.length === 0 || !this.role) return;
		this.clearTimers();
		this.error = '';

		try {
			const res = await fetch('/api/queue/join', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					role: this.role,
					category_ids: this.selectedCategoryIds,
					notify: true,
					...this.briefPayload()
				})
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok) throw new Error(data.error ?? 'Could not set up the alert');
			if (data.matched) {
				this.foundMatch(data.match);
				return;
			}
			this.alertActive = true;
			this.step = 'role';
		} catch (err) {
			this.failSearch(err instanceof Error ? err.message : 'Could not set up the alert');
		}
	}

	async loadAlert() {
		try {
			const res = await fetch('/api/queue/status');
			if (!res.ok) return;
			const data = await res.json();
			this.alertActive = Boolean(data.queueEntry?.notify);
		} catch {
			/* the banner is optional */
		}
	}

	async cancelAlert() {
		this.alertActive = false;
		await this.leaveQueue();
	}

	/** Closes the current match and looks for someone else. */
	async searchAgain() {
		this.matchResult = null;
		this.messages = [];
		if (this.selectedCategoryIds.length) await this.startSearch();
		else this.reset();
	}

	/** Stops every timer/subscription and returns to the category picker. */
	private failSearch(message: string) {
		this.clearTimers();
		this.error = message;
		this.step = 'categories';
	}

	private clearTimers() {
		this.searchId += 1;
		if (this.searchTimer) {
			clearInterval(this.searchTimer);
			this.searchTimer = null;
		}
		if (this._pollInterval) {
			clearInterval(this._pollInterval);
			this._pollInterval = null;
		}
		if (this.realtimeUnsub) {
			this.realtimeUnsub();
			this.realtimeUnsub = null;
		}
	}

	/**
	 * Polls the match endpoint (authoritative, creates the match atomically) and
	 * also listens on Realtime so the other side's join is picked up instantly
	 * instead of waiting for the next tick.
	 */
	private beginPolling() {
		this._pollInterval = setInterval(() => void this.pollOnce(), 2000);
		this.realtimeUnsub = subscribeToInserts('matches', undefined, () => void this.pollOnce());
	}

	private async pollOnce(): Promise<void> {
		if (this.step !== 'searching' || this.polling) return;
		this.polling = true;
		const searchId = this.searchId;

		try {
			const res = await fetch('/api/queue/match', { method: 'POST' });
			const data = await res.json().catch(() => ({}));
			if (searchId !== this.searchId) return;

			if (res.status === 401) {
				this.failSearch('Your session expired. Please sign in again.');
			} else if (data.matched && data.match) {
				this.foundMatch(data.match);
			} else if (data.expired) {
				this.failSearch('Your search timed out. Start it again to rejoin the queue.');
			}
		} catch {
			/* keep polling */
		} finally {
			this.polling = false;
		}
	}

	private foundMatch(matchData: MatchResult) {
		this.clearTimers();
		this.matchResult = matchData;
		this.messages = [];
		this.step = 'matched';
	}

	async startChat() {
		if (!this.matchResult) return;
		this.error = '';
		this.step = 'chatting';
		await this.refreshChat();
	}

	/** Re-reads the thread; the fallback for when Realtime is unavailable. */
	async refreshChat() {
		const chatId = this.matchResult?.chatId;
		if (!chatId) return;

		try {
			const res = await fetch(`/api/matches/${chatId}/messages`);
			if (!res.ok) return;
			const data = await res.json();
			if (this.matchResult?.chatId !== chatId) return;

			const server: ChatMessage[] = (data.messages ?? []).map((m: any) => ({
				id: m.id,
				sender: m.sender_id === this.user?.id ? 'me' : 'them',
				text: m.text,
				timestamp: new Date(m.created_at)
			}));
			this.messages = mergeMessages(this.messages, server);
		} catch {
			/* next tick retries */
		}
	}

	/** Resolves to false when the message could not be sent. */
	async sendMessage(text: string): Promise<boolean> {
		const trimmed = text.trim();
		if (!trimmed || !this.matchResult) return false;

		const optimistic: ChatMessage = {
			id: `pending-${crypto.randomUUID()}`,
			sender: 'me',
			text: trimmed,
			timestamp: new Date()
		};
		this.error = '';
		this.messages = [...this.messages, optimistic];

		try {
			const res = await fetch(`/api/matches/${this.matchResult.chatId}/messages`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ text: trimmed })
			});
			const data = await res.json().catch(() => ({}));
			if (!res.ok || !data.message) throw new Error(data.error ?? 'Message failed to send');

			const persisted: ChatMessage = {
				id: data.message.id,
				sender: 'me',
				text: data.message.text,
				timestamp: new Date(data.message.created_at)
			};
			// Realtime may have delivered it already.
			this.messages = this.messages.some((m) => m.id === persisted.id)
				? this.messages.filter((m) => m.id !== optimistic.id)
				: this.messages.map((m) => (m.id === optimistic.id ? persisted : m));
			return true;
		} catch (err) {
			this.error = err instanceof Error ? err.message : 'Message failed to send';
			this.messages = this.messages.filter((message) => message.id !== optimistic.id);
			return false;
		}
	}

	private async leaveQueue(keepAlerts = false) {
		try {
			await fetch('/api/queue/leave', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ keepAlerts })
			});
		} catch {
			/* the entry expires on its own */
		}
	}

	async cancelSearch() {
		this.clearTimers();
		this.step = 'categories';
		await this.leaveQueue();
	}

	async logout() {
		this.clearTimers();
		await this.leaveQueue(true);
		await this.supabase.auth.signOut();
		this.clearUserState();
		// Drop the server-provided session, or the page would sign us straight back in.
		await invalidateAll();
	}

	private clearUserState() {
		this.reset();
		this.user = null;
		this.isAdmin = false;
		this.step = 'login';
		messenger.reset();
		notifications.reset();
	}

	goToSignup() {
		this.step = 'signup';
	}

	goToLogin() {
		this.step = 'login';
	}

	reset() {
		this.clearTimers();
		this.step = 'role';
		this.role = null;
		this.budget = null;
		this.deadline = '';
		this.brief = '';
		this.alertActive = false;
		this.selectedCategoryIds = [];
		this.matchResult = null;
		this.messages = [];
		this.searchTime = 0;
		this.error = '';
	}
}

export const queue = new QueueStore();
