import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyntheticEvent } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { GREETING, useStartChat } from '../../src/hooks/useStartChat';
import * as authApi from '../../src/services/authApi';

vi.mock('../../src/services/authApi', () => ({
	EMAIL_REGEX: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
	MAX_PASSWORD_ATTEMPTS: 3,
	TYPING_DELAY_MS: 0,
	USERNAME_REGEX: /^[a-zA-Z0-9_]+$/,
	checkAccountExists: vi.fn(),
	createAccount: vi.fn(),
	extractUserName: vi.fn((user: User, fallback: string) =>
		(user.user_metadata?.username as string) || fallback || 'User'
	),
	fetchSavedSettings: vi.fn(),
	loginWithPassword: vi.fn(),
	validSignupPassword: vi.fn((pw: string) =>
		pw.length >= 8 ? null : 'Password must be at least 8 characters.'
	),
}));

const makeFormEvent = () =>
	({ preventDefault: vi.fn() }) as unknown as SyntheticEvent<HTMLFormElement>;

const mockUser = {
	id: 'user-123',
	email: 'alex@example.com',
	user_metadata: { username: 'alex' },
} as unknown as User;

const mockSession = {
	access_token: 'token-abc',
	user: mockUser,
} as unknown as Session;

describe('useStartChat', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.clearAllMocks();
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	async function flushTimers() {
		await vi.runAllTimersAsync();
	}

	it('starts with Sam greeting and steps through signup to email prompt', async () => {
		const { result } = renderHook(() => useStartChat({ onLoginSuccess: vi.fn() }));

		expect(result.current.messages[0]?.text).toBe(GREETING);
		expect(result.current.isSignupOrLogin).toBe(true);

		await act(async () => {
			const promise = result.current.handleSignup();
			await flushTimers();
			await promise;
		});

		expect(result.current.status).toBe('name');
		expect(result.current.isSignupOrLogin).toBe(false);

		// invalid username with spaces sets error without advancing
		act(() => {
			result.current.setInputVal('bad name!');
		});
		await act(async () => {
			await result.current.handleSubmit(makeFormEvent());
		});
		expect(result.current.error).toMatch(/one word/i);
		expect(result.current.status).toBe('name');

		// valid username moves to confirmation
		act(() => {
			result.current.setInputVal('alex');
		});
		await act(async () => {
			const promise = result.current.handleSubmit(makeFormEvent());
			await flushTimers();
			await promise;
		});
		expect(result.current.status).toBe('confirmName');
		expect(result.current.isWaitingForConfirmation).toBe(true);

		// confirming yes moves to email step
		await act(async () => {
			const promise = result.current.handleConfirmYes();
			await flushTimers();
			await promise;
		});
		expect(result.current.status).toBe('email');
	});

	it('switches signup to login flow if email already has an account', async () => {
		vi.mocked(authApi.checkAccountExists).mockResolvedValue(true);
		const { result } = renderHook(() => useStartChat({ onLoginSuccess: vi.fn() }));

		await act(async () => {
			const promise = result.current.handleSignup();
			await flushTimers();
			await promise;
		});

		act(() => {
			result.current.setInputVal('alex');
		});
		await act(async () => {
			const promise = result.current.handleSubmit(makeFormEvent());
			await flushTimers();
			await promise;
		});

		await act(async () => {
			const promise = result.current.handleConfirmYes();
			await flushTimers();
			await promise;
		});

		act(() => {
			result.current.setInputVal('existing@example.com');
		});
		await act(async () => {
			const promise = result.current.handleSubmit(makeFormEvent());
			await flushTimers();
			await promise;
		});

		expect(authApi.checkAccountExists).toHaveBeenCalledWith('existing@example.com');
		expect(result.current.status).toBe('password');
		expect(result.current.isPasswordField).toBe(true);
		expect(
			result.current.messages.some((m) => m.text.includes('already have an account'))
		).toBe(true);
	});

	it('completes login flow and calls onLoginSuccess with saved settings', async () => {
		const onLoginSuccess = vi.fn();
		const savedSettings = { sam_name: 'Sammy', dark_mode: true };
		vi.mocked(authApi.loginWithPassword).mockResolvedValue({
			user: mockUser,
			session: mockSession,
		});
		vi.mocked(authApi.fetchSavedSettings).mockResolvedValue(savedSettings);

		const { result } = renderHook(() => useStartChat({ onLoginSuccess }));

		await act(async () => {
			const promise = result.current.handleLogin();
			await flushTimers();
			await promise;
		});

		act(() => {
			result.current.setInputVal('alex@example.com');
		});
		await act(async () => {
			const promise = result.current.handleSubmit(makeFormEvent());
			await flushTimers();
			await promise;
		});

		act(() => {
			result.current.setInputVal('password123');
		});
		await act(async () => {
			const promise = result.current.handleSubmit(makeFormEvent());
			await flushTimers();
			await promise;
		});

		expect(result.current.status).toBe('done');
		expect(onLoginSuccess).toHaveBeenCalledWith('user-123', [], 'alex', savedSettings);
	});
});