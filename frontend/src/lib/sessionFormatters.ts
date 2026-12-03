import type { ChatSession } from '../types/chat';

// show search input once the user has enough past chats to filter through
export const SEARCH_THRESHOLD = 5;
// grace delay so moving between a cabinet row and the flying letter doesn't snap shut
export const RETRACT_GRACE_MS = 280;

// airmail border stripe shared by filed letters and the preview card
export const AIRMAIL_STRIPE =
	'repeating-linear-gradient(90deg, #7c3528 0px, #7c3528 10px, var(--color-paper-bg, #f7f1e3) 10px, var(--color-paper-bg, #f7f1e3) 16px, #465a45 16px, #465a45 26px, var(--color-paper-bg, #f7f1e3) 26px, var(--color-paper-bg, #f7f1e3) 32px)';

type SessionWithTimestamps = ChatSession & {
	last_message_at?: string | null;
	last_message_timestamp?: string;
	lastMessageAt?: string;
	lastMessageTimestamp?: string;
	updated_at?: string;
	created_at?: string;
	timestamp?: string;
	preview?: string;
	last_message?: string;
	summary?: string;
};

// check possible timestamp fields from backend/local session objects
export function parseSessionDate(session: ChatSession): Date | null {
	const s = session as SessionWithTimestamps;
	const raw =
		s.last_message_at ??
		s.last_message_timestamp ??
		s.lastMessageAt ??
		s.lastMessageTimestamp ??
		s.updated_at ??
		s.created_at ??
		s.timestamp;
	if (!raw) return null;
	const parsed = new Date(raw);
	return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// compact date label for rows inside the cabinet
export function formatShortDate(date: Date | null, index: number): string {
	if (!date) {
		const fallback = ['Nov 26', 'Nov 23', 'Nov 22', 'Nov 17', 'Nov 12'];
		return fallback[index % fallback.length];
	}
	return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

// full date shown at the top of the previewed letter
export function formatFullDate(date: Date | null, index: number): string {
	if (!date) {
		const fallback = [
			'November 26, 2026',
			'November 23, 2026',
			'November 22, 2026',
			'November 17, 2026',
		];
		return fallback[index % fallback.length];
	}
	return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

// group header label (e.g., "November 2026")
export function formatMonthGroup(date: Date | null): string | null {
	if (!date) return null;
	return date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

// pick a preview snippet if one exists, otherwise fall back to a reflective prompt
export function getSessionPreviewSnippet(session: ChatSession | null | undefined): string {
	if (!session) return '';
	const s = session as SessionWithTimestamps;
	const rawSnippet = s.preview ?? s.last_message ?? s.summary;
	if (rawSnippet && rawSnippet.trim().length > 0) return rawSnippet.trim();
	return `What did you notice when you reflected on "${session.session_name || 'this conversation'}"?`;
}