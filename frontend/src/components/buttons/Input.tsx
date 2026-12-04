import type { ChangeEvent, SyntheticEvent, ReactNode } from 'react';
import { SendIcon } from './Icons';
import { PRESS, FOCUS } from './styles';

interface InputProps {
	value: string;
	onChange: (e: ChangeEvent<HTMLInputElement>) => void;
	onSubmit: (e: SyntheticEvent<HTMLFormElement>) => void;
	placeholder?: string;
	type?: 'text' | 'password';
	disabled?: boolean;
	submitDisabled?: boolean;
	children?: ReactNode;
	ariaLabel?: string;
	autoComplete?: string;
}

export function Input({
	value,
	onChange,
	onSubmit,
	placeholder,
	type = 'text',
	disabled = false,
	submitDisabled = false,
	children,
	ariaLabel,
	autoComplete,
}: InputProps) {

	const isSendDisabled = disabled || submitDisabled || !value.trim();

	return (
		<form onSubmit={onSubmit} className="relative flex items-center w-full">
			<input
				type={type}
				value={value}
				onChange={onChange}
				placeholder={placeholder}
				disabled={disabled}
				aria-label={ariaLabel ?? placeholder}
				autoComplete={autoComplete}
				className={`w-full bg-paper-bg dark:bg-slate-800 border border-paper-border dark:border-slate-700 rounded-full py-3.5 sm:py-4 pl-5 sm:pl-6 ${
					children ? 'pr-28 sm:pr-32' : 'pr-14 sm:pr-16'
				} text-base text-ink-primary dark:text-slate-100 placeholder-ink-secondary/75 dark:placeholder-slate-400 shadow-[0_2px_8px_rgba(60,36,20,0.06)] transition focus:outline-none focus:border-accent-walnut focus:ring-4 focus:ring-accent-walnut/15 dark:focus:border-amber-400/80 dark:focus:ring-amber-400/15 disabled:opacity-60`}
			/>

			{/* for the optional mic / hide-show button */}
			{children && <div className="absolute right-13 sm:right-14 flex items-center gap-1">{children}</div>}

			<button
				type="submit"
				disabled={isSendDisabled}
				aria-label="Send message"
				title="Send"
				className={`absolute right-1.5 sm:right-2 w-10 h-10 flex items-center justify-center rounded-full bg-accent-walnut text-paper-bg dark:bg-indigo-500 hover:bg-accent-walnut-dark dark:hover:bg-indigo-400 cursor-pointer disabled:bg-[#ebe1ce] disabled:text-[#a1917d] dark:disabled:bg-slate-700 dark:disabled:text-slate-500 disabled:cursor-not-allowed ${PRESS} ${FOCUS}`}
			>
				<SendIcon />
			</button>
		</form>
	);
}