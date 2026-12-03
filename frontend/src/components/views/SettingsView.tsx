import { useEffect, useState } from 'react';
import type { SyntheticEvent } from 'react';
import type { Theme } from '../../types/chat';
import { Button } from '../buttons/Button';
import { PRESS, FOCUS } from '../buttons/styles';
import { PFPChooser } from './PFPChooser';
import {
	MAX_SAM_NAME_LENGTH,
	NOTEBOOK_PAPER_STYLE,
	SETTINGS_FIELD_CLASS,
	isValidAvatarSrc,
} from '../../lib/PFPPresets';
import {
	saveSamNameToBackend,
	saveSamPfpToBackend,
	saveUserPfpToBackend,
	toggleDarkModeOnBackend,
} from '../../services/accountSettingsApi';

interface SettingsViewProps {
	onBackToChat: () => void;
	theme?: Theme;
	onToggleTheme: () => void;
	samPFP?: string | null;
	onSelectSamPFP?: (src: string | null) => void;
	userPFP?: string | null;
	onSelectUserPFP?: (src: string | null) => void;
	samName?: string;
	onChangeSamName?: (name: string) => void;
}

// torn-notebook settings modal for theme, sam's name, and avatars
export function SettingsView({
	onBackToChat,
	theme = 'light',
	onToggleTheme,
	samPFP = null,
	onSelectSamPFP,
	userPFP = null,
	onSelectUserPFP,
	samName = 'Sam',
	onChangeSamName,
}: SettingsViewProps) {
	const isDark = theme === 'dark';
	const [nameInput, setNameInput] = useState(samName);
	const [savedNotice, setSavedNotice] = useState(false);

	useEffect(() => {
		setNameInput(samName);
	}, [samName]);

	// let esc close the settings popup cleanly
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				onBackToChat();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [onBackToChat]);

	const handleSaveUserPFP = async (userPFPUrl: string | null) => {
		const cleanedUrl = isValidAvatarSrc(userPFPUrl) ? userPFPUrl : null;
		onSelectUserPFP?.(cleanedUrl);
		await saveUserPfpToBackend(cleanedUrl);
	};

	const handleSaveSamPFP = async (samPFPUrl: string | null) => {
		const cleanedUrl = isValidAvatarSrc(samPFPUrl) ? samPFPUrl : null;
		onSelectSamPFP?.(cleanedUrl);
		await saveSamPfpToBackend(cleanedUrl);
	};

	const handleChangeSamName = async (nextName: string) => {
		const cleaned = (nextName.trim() || 'Sam').slice(0, MAX_SAM_NAME_LENGTH);
		onChangeSamName?.(cleaned);
		setNameInput(cleaned);
		await saveSamNameToBackend(cleaned);
	};

	// switch between light and dark mode
	const handleTheme = async () => {
		onToggleTheme?.();
		await toggleDarkModeOnBackend();
	};

	const handleNameSubmit = async (e: SyntheticEvent<HTMLFormElement>) => {
		e.preventDefault();
		await handleChangeSamName(nameInput);
		setSavedNotice(true);
		setTimeout(() => setSavedNotice(false), 2000);
	};

	const handleResetName = async () => {
		await handleChangeSamName('Sam');
	};

	return (
		<div
			role="dialog"
			aria-modal="true"
			aria-labelledby="settings-popup-title"
			onClick={onBackToChat}
			className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[1px] px-4 py-6"
		>
			<div
				onClick={(e) => e.stopPropagation()}
				className="relative w-full max-w-xl drop-shadow-[0_18px_36px_rgba(15,23,42,0.35)]"
			>
				{/* component that looks like a torn notebook page (popup for settings) */}
				<div
					style={NOTEBOOK_PAPER_STYLE}
					className="max-h-[82vh] overflow-y-auto pl-14 pr-6 py-7 sm:pl-16 sm:pr-8 sm:py-8 text-ink-primary transition-colors duration-200"
				>
					{/* header and button to close the popup */}
					<div className="flex items-start justify-between gap-4 border-b border-paper-border pb-3.5 mb-4">
						<h1
							id="settings-popup-title"
							className="font-serif text-2xl sm:text-3xl font-bold tracking-tight text-ink-primary"
						>
							Settings
						</h1>

						<button
							type="button"
							onClick={onBackToChat}
							aria-label="Close settings"
							className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xs border border-paper-border bg-paper-bg text-lg text-ink-primary shadow-[0_0_0_2px_var(--color-paper-bg),0_0_0_3px_var(--color-paper-border)] hover:opacity-90 ${PRESS} ${FOCUS}`}
						>
							×
						</button>
					</div>

					<div className="space-y-4">
						{/* dark light mode toggle */}
						<div className="flex items-center justify-between gap-4 py-1">
							<div>
								<h2 className="font-serif text-base font-semibold text-ink-primary">Dark / Light mode</h2>
								<p className="text-xs text-ink-secondary">
									{isDark ? 'Dark mode enabled.' : 'Light mode enabled.'}
								</p>
							</div>

							<button
								type="button"
								role="switch"
								aria-checked={isDark}
								aria-label="Dark mode"
								onClick={handleTheme}
								className={`relative w-12 h-7 rounded-full shrink-0 cursor-pointer border transition-colors duration-200 motion-reduce:transition-none ${FOCUS} ${
									isDark
										? 'bg-indigo-500/80 border-indigo-400/70'
										: 'bg-[#d6c7b0] border-[#bfa98c]'
								}`}
							>
								<span
									className={`absolute top-0.5 left-0.5 w-5.5 h-5.5 rounded-full bg-[#fcf9f2] shadow-sm transition-transform duration-200 motion-reduce:transition-none ${
										isDark ? 'translate-x-5' : 'translate-x-0'
									}`}
								/>
							</button>
						</div>

						{/* component to choose sam's name */}
						<div className="border-t border-dashed border-paper-border pt-4 space-y-3">
							<div className="flex flex-wrap items-start justify-between gap-2">
								<div>
									<h2 className="font-serif text-base font-semibold text-ink-primary">Sam name</h2>
									<p className="text-xs text-ink-secondary">What would you like to call Sam?</p>
								</div>

								{samName !== 'Sam' && (
									<Button
										variant="ghost"
										size="sm"
										onClick={handleResetName}
										className="rounded-xs! border border-paper-border bg-paper-bg text-xs text-ink-primary hover:opacity-90"
									>
										Reset to default
									</Button>
								)}
							</div>

							<form onSubmit={handleNameSubmit} className="flex items-center gap-2.5">
								<input
									type="text"
									value={nameInput}
									onChange={(e) => setNameInput(e.target.value)}
									maxLength={MAX_SAM_NAME_LENGTH}
									placeholder="Enter Sam's name..."
									aria-label="Sam name"
									className={SETTINGS_FIELD_CLASS}
								/>
								<Button
									type="submit"
									variant="primary"
									size="sm"
									className="rounded-xs! border-[#5d3827]! bg-accent! text-[#fcf9f2]! hover:bg-[#5b3726]! dark:border-slate-500! dark:bg-slate-700! dark:text-slate-100! dark:hover:bg-slate-600!"
								>
									Save
								</Button>
							</form>

							{savedNotice && (
								<p role="status" className="text-xs text-[#465a45] dark:text-emerald-400 font-medium">
									Now chatting with {nameInput}.
								</p>
							)}
						</div>

						{/* sam PFP */}
						<PFPChooser
							title="Sam PFP"
							description="Choose a profile picture for Sam."
							currentPFP={samPFP}
							onSelectPFP={handleSaveSamPFP}
							uploadsStorageKey="empathic_ai_uploaded_sam_pfps"
						/>

						{/* user PFP */}
						<PFPChooser
							title="User PFP"
							description="Choose your profile picture."
							currentPFP={userPFP}
							onSelectPFP={handleSaveUserPFP}
							uploadsStorageKey="empathic_ai_uploaded_user_pfps"
						/>
					</div>
				</div>
			</div>
		</div>
	);
}