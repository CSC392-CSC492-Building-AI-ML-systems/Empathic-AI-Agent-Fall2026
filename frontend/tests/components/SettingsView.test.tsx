import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SettingsView } from '../../src/components/views/SettingsView';
import {
	saveSamNameToBackend,
	saveSamPfpToBackend,
	saveUserPfpToBackend,
	toggleDarkModeOnBackend,
} from '../../src/services/accountSettingsApi';

vi.mock('../../src/services/accountSettingsApi', () => ({
	saveUserPfpToBackend: vi.fn().mockResolvedValue(undefined),
	saveSamPfpToBackend: vi.fn().mockResolvedValue(undefined),
	saveSamNameToBackend: vi.fn().mockResolvedValue(undefined),
	toggleDarkModeOnBackend: vi.fn().mockResolvedValue(undefined),
}));

const defaultProps = {
	onBackToChat: vi.fn(),
	theme: 'light' as const,
	onToggleTheme: vi.fn(),
	samPFP: null,
	onSelectSamPFP: vi.fn(),
	userPFP: null,
	onSelectUserPFP: vi.fn(),
	samName: 'Sam',
	onChangeSamName: vi.fn(),
};

describe('SettingsView', () => {
	beforeEach(() => {
		localStorage.clear();
		vi.clearAllMocks();
	});

	it('renders settings modal with theme switch, Sam name form, and PFP choosers', () => {
		render(<SettingsView {...defaultProps} />);

		expect(screen.getByRole('dialog', { name: /settings/i })).toBeInTheDocument();
		expect(screen.getByRole('switch', { name: /dark mode/i })).toHaveAttribute(
			'aria-checked',
			'false'
		);
		expect(screen.getByText('Light mode enabled.')).toBeInTheDocument();
		expect(screen.getByLabelText('Sam name')).toHaveValue('Sam');
		expect(screen.getByText('Sam PFP')).toBeInTheDocument();
		expect(screen.getByText('User PFP')).toBeInTheDocument();
		expect(screen.queryByRole('button', { name: /reset to default/i })).not.toBeInTheDocument();
	});

	it('toggles theme switch and calls onToggleTheme + toggleDarkModeOnBackend', async () => {
		const onToggleTheme = vi.fn();
		render(<SettingsView {...defaultProps} theme="dark" onToggleTheme={onToggleTheme} />);

		const toggle = screen.getByRole('switch', { name: /dark mode/i });
		expect(toggle).toHaveAttribute('aria-checked', 'true');
		expect(screen.getByText('Dark mode enabled.')).toBeInTheDocument();

		fireEvent.click(toggle);

		expect(onToggleTheme).toHaveBeenCalledTimes(1);
		await waitFor(() => {
			expect(toggleDarkModeOnBackend).toHaveBeenCalledTimes(1);
		});
	});

	it('updates and saves Sam custom name and displays confirmation status', async () => {
		const onChangeSamName = vi.fn();
		render(<SettingsView {...defaultProps} onChangeSamName={onChangeSamName} />);

		const input = screen.getByLabelText('Sam name');
		fireEvent.change(input, { target: { value: '  Sammy  ' } });
		expect(input).toHaveValue('  Sammy  ');

		fireEvent.click(screen.getByRole('button', { name: /^save$/i }));

		await waitFor(() => {
			expect(onChangeSamName).toHaveBeenCalledWith('Sammy');
			expect(saveSamNameToBackend).toHaveBeenCalledWith('Sammy');
			expect(screen.getByRole('status')).toHaveTextContent(/now chatting with sammy/i);
		});
	});

	it('shows and handles Reset to default when samName differs from Sam', async () => {
		const onChangeSamName = vi.fn();
		render(<SettingsView {...defaultProps} samName="Mochi" onChangeSamName={onChangeSamName} />);

		const resetBtn = screen.getByRole('button', { name: /reset to default/i });
		fireEvent.click(resetBtn);

		await waitFor(() => {
			expect(screen.getByLabelText('Sam name')).toHaveValue('Sam');
			expect(onChangeSamName).toHaveBeenCalledWith('Sam');
			expect(saveSamNameToBackend).toHaveBeenCalledWith('Sam');
		});
	});

	it('closes on Escape key, close button, or backdrop click', () => {
		const onBackToChat = vi.fn();
		render(<SettingsView {...defaultProps} onBackToChat={onBackToChat} />);

		fireEvent.keyDown(window, { key: 'Escape' });
		expect(onBackToChat).toHaveBeenCalledTimes(1);

		fireEvent.click(screen.getByRole('button', { name: /close settings/i }));
		expect(onBackToChat).toHaveBeenCalledTimes(2);

		fireEvent.click(screen.getByRole('dialog', { name: /settings/i }));
		expect(onBackToChat).toHaveBeenCalledTimes(3);
	});

	it('keeps PFP backend save helpers available when mocked', () => {
		expect(saveSamPfpToBackend).toBeDefined();
		expect(saveUserPfpToBackend).toBeDefined();
	});
});