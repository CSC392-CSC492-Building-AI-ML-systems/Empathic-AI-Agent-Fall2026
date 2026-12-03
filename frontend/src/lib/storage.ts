import type { ActiveTab } from '../types/chat';

// localStorage keys for saving user prefs and customisation
export const STORAGE_KEYS = {
	username: 'empathic_ai_username',
	theme: 'empathic_ai_theme',
	samName: 'empathic_ai_sam_name',
	samPfp: 'empathic_ai_sam_pfp',
	userPfp: 'empathic_ai_user_pfp',
	uploadedSamPfps: 'empathic_ai_uploaded_sam_pfps',
	uploadedUserPfps: 'empathic_ai_uploaded_user_pfps',
} as const;

// figure out which tab and chat session id match the current url path
export function parseRoute(pathname: string): { tab: ActiveTab; sessionId: string | null } {
	if (pathname === '/chats') return { tab: 'pastChats', sessionId: null };
	if (pathname === '/settings') return { tab: 'settings', sessionId: null };

	if (pathname.startsWith('/c/')) {
		const id = pathname.slice(3).trim();
		if (id) return { tab: 'chat', sessionId: id };
	}

	return { tab: 'chat', sessionId: null };
}

// build the url path for a given tab/session so refreshes stay in the right spot
export function getPathForRoute(tab: ActiveTab, nextSessionId: string | null): string {
	if (tab === 'pastChats') return '/chats';
	if (tab === 'settings') return '/settings';
	if (tab === 'chat' && nextSessionId) return `/c/${nextSessionId}`;
	return '/';
}

export function readStoredString(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		// private browsing or blocked storage can throw here—fail quietly
		return null;
	}
}

export function writeStoredString(key: string, value: string | null) {
	try {
		if (value === null) {
			localStorage.removeItem(key);
		} else {
			localStorage.setItem(key, value);
		}
	} catch {
		// ignore quota/storage errors so UI actions don't break
	}
}

// for default pfp in case it's null or default or none or undefined
export function normalizePfpUrl(raw?: string | null): string | null {
	if (typeof raw !== 'string') return null;
	const trimmed = raw.trim();
	if (!trimmed) return null;

	const lower = trimmed.toLowerCase();
	if (lower === 'null' || lower === 'undefined' || lower === 'none' || lower === 'default') {
		return null;
	}

	// only keep safe image/url schemes so bad strings don't turn into broken imgs
	if (
		trimmed.startsWith('data:image/') ||
		trimmed.startsWith('http://') ||
		trimmed.startsWith('https://') ||
		trimmed.startsWith('blob:')
	) {
		return trimmed;
	}

	return null;
}

// treat placeholder "User" as unset so we don't overwrite a real name later
export function getStoredUsername(): string | null {
	const saved = readStoredString(STORAGE_KEYS.username)?.trim();
	return saved && saved !== 'User' ? saved : null;
}

// unique key for an unsaved chat before the backend assigns a real session_id
export function createDraftKey(): string {
	return `draft-${crypto.randomUUID()}`;
}