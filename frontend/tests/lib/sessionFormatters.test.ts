import { describe, expect, it } from 'vitest';
import {
	AIRMAIL_STRIPE,
	RETRACT_GRACE_MS,
	SEARCH_THRESHOLD,
	formatFullDate,
	formatMonthGroup,
	formatShortDate,
	getSessionPreviewSnippet,
	parseSessionDate,
} from '../../src/lib/sessionFormatters';
import type { ChatSession } from '../../src/types/chat';

describe('sessionFormatters', () => {
	it('exports expected constants', () => {
		expect(SEARCH_THRESHOLD).toBe(5);
		expect(RETRACT_GRACE_MS).toBe(280);
		expect(AIRMAIL_STRIPE).toContain('repeating-linear-gradient');
	});

	it('parses valid timestamps across supported field names', () => {
		expect(
			parseSessionDate({
				session_id: '1',
				session_name: 'Chat 1',
				last_message_at: '2026-12-03T15:00:00Z',
			})?.toISOString()
		).toBe('2026-12-03T15:00:00.000Z');

		expect(
			parseSessionDate({
				session_id: '2',
				session_name: 'Chat 2',
				last_message_at: null,
				updated_at: '2026-11-22T10:30:00Z',
			} as ChatSession)?.toISOString()
		).toBe('2026-11-22T10:30:00.000Z');

		expect(
			parseSessionDate({
				session_id: '3',
				session_name: 'Chat 3',
				last_message_at: null,
				created_at: '2026-11-17T08:00:00Z',
			} as ChatSession)?.toISOString()
		).toBe('2026-11-17T08:00:00.000Z');
	});

	it('returns null for missing or invalid session timestamps', () => {
		expect(
			parseSessionDate({
				session_id: '4',
				session_name: 'No Date',
				last_message_at: null,
			})
		).toBeNull();

		expect(
			parseSessionDate({
				session_id: '5',
				session_name: 'Invalid Date',
				last_message_at: 'not-a-real-date',
			})
		).toBeNull();
	});

	it('formats short and full dates when valid, or uses Nov 1 fallbacks when null', () => {
		const validDate = new Date('2026-12-02T18:00:00Z');
		expect(formatShortDate(validDate, 0)).toMatch(/Dec\s+2/);
		expect(formatFullDate(validDate, 0)).toContain('December 2, 2026');

		expect(formatShortDate(null, 0)).toBe('Nov 1');
		expect(formatShortDate(null, 4)).toBe('Nov 1');
		expect(formatFullDate(null, 0)).toBe('November 1, 2026');
		expect(formatFullDate(null, 3)).toBe('November 1, 2026');
	});

	it('formats month group header or returns null for null date', () => {
		expect(formatMonthGroup(new Date('2026-12-03T12:00:00Z'))).toBe('December 2026');
		expect(formatMonthGroup(null)).toBeNull();
	});

	it('returns preview snippet from preview/last_message/summary or falls back to title prompt', () => {
		expect(getSessionPreviewSnippet(null)).toBe('');
		expect(getSessionPreviewSnippet(undefined)).toBe('');

		expect(
			getSessionPreviewSnippet({
				session_id: '6',
				session_name: 'Greeting',
				last_message_at: null,
				preview: '  Looking forward to catching up.  ',
			} as ChatSession)
		).toBe('Looking forward to catching up.');

		expect(
			getSessionPreviewSnippet({
				session_id: '7',
				session_name: 'Pen Request',
				last_message_at: null,
				last_message: 'Did you find that pen?',
			} as ChatSession)
		).toBe('Did you find that pen?');

		expect(
			getSessionPreviewSnippet({
				session_id: '8',
				session_name: '',
				last_message_at: null,
			})
		).toBe('Remember when we chatted about "this conversation"?');
	});
});