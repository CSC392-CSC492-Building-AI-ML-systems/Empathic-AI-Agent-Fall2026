import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyntheticEvent } from 'react';
import { useChatThreads } from '../../src/hooks/useChatThreads';
import * as sessionApi from '../../src/services/sessionApi';

vi.mock('../../src/services/sessionApi', () => ({
	fetchSessionHistory: vi.fn(),
	fetchAllSessions: vi.fn(),
	requestStartSession: vi.fn(),
	requestSendMessage: vi.fn(),
	requestDeleteSession: vi.fn(),
}));

describe('useChatThreads', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('deduplicates concurrent getAllSessions calls', async () => {
		vi.mocked(sessionApi.fetchAllSessions).mockResolvedValue([
			{ session_id: '1', session_name: 'First', last_message_at: '2026-12-03T10:00:00Z' },
		]);

		const { result } = renderHook(() =>
			useChatThreads({
				sessionId: null,
				inputVal: '',
				setInputVal: vi.fn(),
				stopVoiceInput: vi.fn(),
				navigateTo: vi.fn(),
				onUnverifiedSession: vi.fn(),
			})
		);

		await act(async () => {
			await Promise.all([
				result.current.getAllSessions({ showLoading: false }),
				result.current.getAllSessions({ showLoading: false }),
			]);
		});

		expect(sessionApi.fetchAllSessions).toHaveBeenCalledTimes(1);
		expect(result.current.sessions).toHaveLength(1);
	});

	it('triggers onUnverifiedSession when backend returns unverified cookie error', async () => {
		const onUnverifiedSession = vi.fn();
		vi.mocked(sessionApi.requestStartSession).mockResolvedValue({
			session_id: 'ERROR: unverified cookie',
		});

		const { result } = renderHook(() =>
			useChatThreads({
				sessionId: null,
				inputVal: 'Hello Sam',
				setInputVal: vi.fn(),
				stopVoiceInput: vi.fn(),
				navigateTo: vi.fn(),
				onUnverifiedSession,
			})
		);

		await act(async () => {
			await result.current.handleSubmit({
				preventDefault: vi.fn(),
			} as unknown as SyntheticEvent<HTMLFormElement>);
		});

		expect(onUnverifiedSession).toHaveBeenCalledTimes(1);
	});
});