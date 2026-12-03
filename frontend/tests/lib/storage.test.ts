import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	STORAGE_KEYS,
	createDraftKey,
	getPathForRoute,
	getStoredUsername,
	normalizePfpUrl,
	parseRoute,
	readStoredString,
	writeStoredString,
} from '../../src/lib/storage';

describe('storage', () => {
	beforeEach(() => {
		localStorage.clear();
		vi.restoreAllMocks();
	});

	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('parses and formats routes for chat, past chats, settings, and session paths', () => {
		expect(parseRoute('/')).toEqual({ tab: 'chat', sessionId: null });
		expect(parseRoute('/chats')).toEqual({ tab: 'pastChats', sessionId: null });
		expect(parseRoute('/settings')).toEqual({ tab: 'settings', sessionId: null });
		expect(parseRoute('/c/abc-123')).toEqual({ tab: 'chat', sessionId: 'abc-123' });
		expect(parseRoute('/c/  spaced-id  ')).toEqual({ tab: 'chat', sessionId: 'spaced-id' });
		expect(parseRoute('/c/')).toEqual({ tab: 'chat', sessionId: null });

		expect(getPathForRoute('pastChats', null)).toBe('/chats');
		expect(getPathForRoute('settings', null)).toBe('/settings');
		expect(getPathForRoute('chat', 'abc-123')).toBe('/c/abc-123');
		expect(getPathForRoute('chat', null)).toBe('/');
	});

	it('reads, writes, and deletes localStorage strings without throwing on storage errors', () => {
		writeStoredString(STORAGE_KEYS.theme, 'dark');
		expect(readStoredString(STORAGE_KEYS.theme)).toBe('dark');

		writeStoredString(STORAGE_KEYS.theme, null);
		expect(readStoredString(STORAGE_KEYS.theme)).toBeNull();

		vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
			throw new Error('Storage blocked');
		});
		vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
			throw new Error('Quota exceeded');
		});

		expect(readStoredString(STORAGE_KEYS.theme)).toBeNull();
		expect(() => writeStoredString(STORAGE_KEYS.theme, 'light')).not.toThrow();
	});

	it('normalizes valid image/url schemes and rejects sentinel or unsafe values', () => {
		expect(normalizePfpUrl(null)).toBeNull();
		expect(normalizePfpUrl(undefined)).toBeNull();
		expect(normalizePfpUrl('')).toBeNull();
		expect(normalizePfpUrl('   ')).toBeNull();
		expect(normalizePfpUrl('null')).toBeNull();
		expect(normalizePfpUrl('UNDEFINED')).toBeNull();
		expect(normalizePfpUrl('none')).toBeNull();
		expect(normalizePfpUrl('default')).toBeNull();
		expect(normalizePfpUrl('javascript:alert(1)')).toBeNull();
		expect(normalizePfpUrl('/local/path.png')).toBeNull();

		expect(normalizePfpUrl('  https://example.com/pfp.png  ')).toBe('https://example.com/pfp.png');
		expect(normalizePfpUrl('http://localhost:8000/avatar.jpg')).toBe('http://localhost:8000/avatar.jpg');
		expect(normalizePfpUrl('data:image/png;base64,iVBORw0KGgo=')).toBe('data:image/png;base64,iVBORw0KGgo=');
		expect(normalizePfpUrl('blob:http://localhost:5173/1234-5678')).toBe('blob:http://localhost:5173/1234-5678');
	});

	it('treats missing, whitespace, or placeholder "User" names as null', () => {
		expect(getStoredUsername()).toBeNull();

		writeStoredString(STORAGE_KEYS.username, 'User');
		expect(getStoredUsername()).toBeNull();

		writeStoredString(STORAGE_KEYS.username, '   ');
		expect(getStoredUsername()).toBeNull();

		writeStoredString(STORAGE_KEYS.username, '  Alex  ');
		expect(getStoredUsername()).toBe('Alex');
	});

	it('creates unique draft keys prefixed with draft-', () => {
		const first = createDraftKey();
		const second = createDraftKey();

		expect(first).toMatch(/^draft-/);
		expect(second).toMatch(/^draft-/);
		expect(first).not.toBe(second);
	});
});