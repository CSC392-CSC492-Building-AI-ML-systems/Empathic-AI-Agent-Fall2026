import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginView } from '../../src/components/views/LoginView';
import { useStartChat } from '../../src/hooks/useStartChat';

vi.mock('../../src/hooks/useStartChat', () => ({
	useStartChat: vi.fn(),
}));

function buildStartChatState(overrides: Partial<ReturnType<typeof useStartChat>> = {}) {
	return {
		messages: [{ id: '1', sender: 'sam', text: 'Welcome! Would you like to sign up or log in?' }],
		inputVal: '',
		setInputVal: vi.fn(),
		error: '',
		setError: vi.fn(),
		status: '',
		isTyping: false,
		showPassword: false,
		setShowPassword: vi.fn(),
		isWaitingForConfirmation: false,
		isSignupOrLogin: true,
		isPasswordField: false,
		handleSubmit: vi.fn(),
		handleConfirmYes: vi.fn(),
		handleConfirmNo: vi.fn(),
		handleLogin: vi.fn(),
		handleSignup: vi.fn(),
		handleRestart: vi.fn(),
		...overrides,
	} as ReturnType<typeof useStartChat>;
}

describe('LoginView', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('renders Signup and Login buttons at initial onboarding step', () => {
		const state = buildStartChatState({ isSignupOrLogin: true });
		vi.mocked(useStartChat).mockReturnValue(state);

		render(<LoginView onLoginSuccess={vi.fn()} />);

		expect(screen.getByRole('region', { name: /sam sign in/i })).toBeInTheDocument();
		expect(screen.getByText('Get started')).toBeInTheDocument();

		fireEvent.click(screen.getByRole('button', { name: 'Signup' }));
		expect(state.handleSignup).toHaveBeenCalledTimes(1);

		fireEvent.click(screen.getByRole('button', { name: 'Login' }));
		expect(state.handleLogin).toHaveBeenCalledTimes(1);
	});

	it('renders Yes and No confirmation buttons when waiting for confirmation', () => {
		const state = buildStartChatState({
			isSignupOrLogin: false,
			isWaitingForConfirmation: true,
			status: 'confirmName',
		});
		vi.mocked(useStartChat).mockReturnValue(state);

		render(<LoginView onLoginSuccess={vi.fn()} />);

		fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
		expect(state.handleConfirmYes).toHaveBeenCalledTimes(1);

		fireEvent.click(screen.getByRole('button', { name: 'No' }));
		expect(state.handleConfirmNo).toHaveBeenCalledTimes(1);

		fireEvent.click(screen.getByRole('button', { name: /start over/i }));
		expect(state.handleRestart).toHaveBeenCalledTimes(1);
	});

	it('renders password input with Show/Hide toggle and clears error on typing', () => {
		const state = buildStartChatState({
			isSignupOrLogin: false,
			isPasswordField: true,
			status: 'password',
			inputVal: 'secret',
			error: 'Invalid password',
			showPassword: false,
		});
		vi.mocked(useStartChat).mockReturnValue(state);

		render(<LoginView onLoginSuccess={vi.fn()} />);

		expect(screen.getByText('Invalid password')).toBeInTheDocument();
		const input = screen.getByPlaceholderText('Enter your password...');
		expect(input).toHaveAttribute('type', 'password');

		fireEvent.click(screen.getByRole('button', { name: 'Show' }));
		expect(state.setShowPassword).toHaveBeenCalledTimes(1);

		fireEvent.change(input, { target: { value: 'secret123' } });
		expect(state.setInputVal).toHaveBeenCalledWith('secret123');
		expect(state.setError).toHaveBeenCalledWith('');
	});

	it('renders verification and completed login status messages', () => {
		vi.mocked(useStartChat).mockReturnValue(
			buildStartChatState({ isSignupOrLogin: false, status: 'awaitingVerification' })
		);
		const { rerender } = render(<LoginView onLoginSuccess={vi.fn()} />);
		expect(screen.getByText('Please verify your email to continue!')).toBeInTheDocument();

		vi.mocked(useStartChat).mockReturnValue(
			buildStartChatState({ isSignupOrLogin: false, status: 'done' })
		);
		rerender(<LoginView onLoginSuccess={vi.fn()} />);
		expect(screen.getByText('Completed Login')).toBeInTheDocument();
		expect(screen.getByText('Get started')).toBeInTheDocument();
	});
});