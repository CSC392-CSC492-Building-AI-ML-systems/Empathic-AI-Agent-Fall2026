import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAccountPreferences } from '../../src/hooks/useAccountPreferences';
import * as sessionApi from '../../src/services/sessionApi';

vi.mock('../../src/services/sessionApi', () => ({
	fetchAccountSettings: vi.fn(),
}));

describe('useAccountPreferences', () => {
	beforeEach(() => {
		localStorage.clear();
		document.documentElement.classList.remove('dark');
		vi.clearAllMocks();
	});

	it('deduplicates concurrent and back-to-back syncSettingsFromBackend calls', async () => {
		vi.mocked(sessionApi.fetchAccountSettings).mockResolvedValue({
			sam_name: 'Sammy',
			dark_mode: true,
		});

		const { result } = renderHook(() => useAccountPreferences('chat', false));

		await act(async () => {
			await Promise.all([
				result.current.syncSettingsFromBackend(),
				result.current.syncSettingsFromBackend(),
			]);
			await result.current.syncSettingsFromBackend();
		});

		expect(sessionApi.fetchAccountSettings).toHaveBeenCalledTimes(1);
		expect(result.current.samName).toBe('Sammy');
		expect(result.current.theme).toBe('dark');
	});

	it('keeps dark class off on login view and resets state on logout', () => {
		const { result, rerender } = renderHook(
			({ tab }: { tab: 'chat' | 'login' }) => useAccountPreferences(tab, false),
			{ initialProps: { tab: 'chat' as const } }
		);

		act(() => {
			result.current.applyUsername('Alice');
			result.current.handleChangeSamName('Sammy');
			result.current.handleToggleTheme();
		});
		expect(document.documentElement.classList.contains('dark')).toBe(true);

		rerender({ tab: 'login' });
		expect(document.documentElement.classList.contains('dark')).toBe(false);

		act(() => {
			result.current.resetPreferencesOnLogout();
		});
		expect(result.current.username).toBe('User');
		expect(result.current.samName).toBe('Sam');
		expect(result.current.theme).toBe('light');
	});
});