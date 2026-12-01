import { useEffect, useState } from 'react';
import type { ChangeEvent, SyntheticEvent } from 'react';
import type { Theme } from '../../types/chat';
import { Button } from '../buttons/Button';
import { PRESS, FOCUS } from '../buttons/styles';
import { supabase } from '../../lib/supabaseClient';

interface PFPChooserProps {
	title: string;
	description?: string;
	currentPFP: string | null;
	onSelectPFP?: (src: string | null) => void;
	resetLabel?: string;
	uploadsStorageKey?: string;
}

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

const makeEmojiAvatar = (emoji: string, bgColor: string) =>
	`data:image/svg+xml;utf8,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="${bgColor}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="36">${emoji}</text></svg>`
	)}`;

const INITIAL_PFP_PRESETS = [
	{ id: 'happy', label: 'Happy', src: makeEmojiAvatar('😃', '#fef3c7') },
	{ id: 'smile', label: 'Smile', src: makeEmojiAvatar('😊', '#e0f2fe') },
	{ id: 'muscles', label: 'Muscles', src: makeEmojiAvatar('💪', '#ede9fe') },
];

function isValidAvatarSrc(src: string | null | undefined): src is string {
	if (typeof src !== 'string') return false;
	const trimmed = src.trim();
	if (!trimmed) return false;
	return (
		trimmed.startsWith('data:image/') ||
		trimmed.startsWith('http://') ||
		trimmed.startsWith('https://') ||
		trimmed.startsWith('/')
	);
}

// torn notebook look
const TORN_NOTEBOOK_CLIP =
	'polygon(0% 10px, 3% 2px, 6% 12px, 10% 3px, 14% 11px, 18% 2px, 22% 12px, 26% 4px, 30% 11px, 34% 2px, 39% 12px, 43% 3px, 48% 11px, 53% 2px, 58% 12px, 63% 3px, 68% 11px, 73% 2px, 78% 12px, 83% 3px, 88% 11px, 93% 2px, 97% 10px, 100% 3px, 100% calc(100% - 10px), 97% calc(100% - 3px), 93% calc(100% - 12px), 88% calc(100% - 3px), 84% calc(100% - 11px), 79% calc(100% - 2px), 74% calc(100% - 12px), 69% calc(100% - 4px), 64% calc(100% - 11px), 59% calc(100% - 2px), 54% calc(100% - 12px), 49% calc(100% - 3px), 44% calc(100% - 11px), 39% calc(100% - 2px), 34% calc(100% - 12px), 29% calc(100% - 3px), 24% calc(100% - 11px), 19% calc(100% - 2px), 14% calc(100% - 12px), 9% calc(100% - 3px), 4% calc(100% - 11px), 0% calc(100% - 4px))';

const NOTEBOOK_PAPER_STYLE = {
	clipPath: TORN_NOTEBOOK_CLIP,
	backgroundColor: 'var(--color-paper-bg)',
	backgroundImage:
		'linear-gradient(to right, transparent 42px, var(--color-margin-line) 42px, var(--color-margin-line) 43.5px, transparent 43.5px), repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, var(--color-rule-line) 27px, var(--color-rule-line) 28px)',
};

const FIELD =
	'flex-1 min-w-0 bg-paper-bg border border-paper-border rounded-xs px-4 py-2 text-sm text-ink-primary placeholder:text-ink-secondary/70 focus:outline-none focus:border-accent-terracotta focus:ring-2 focus:ring-accent-terracotta/15 transition';

function PFPChooser({
	title,
	description,
	currentPFP,
	onSelectPFP,
	resetLabel = 'Reset to default icon',
}: PFPChooserProps) {
	const [presets, setPresets] = useState(INITIAL_PFP_PRESETS);
	const [uploadedPFPs, setUploadedPFPs] = useState<string[]>(() =>
		isValidAvatarSrc(currentPFP) && !INITIAL_PFP_PRESETS.some((p) => p.src === currentPFP)
			? [currentPFP]
			: []
	);

	useEffect(() => {
		if (
			isValidAvatarSrc(currentPFP) &&
			!presets.some((p) => p.src === currentPFP)
		) {
			setUploadedPFPs((prev) => (prev.includes(currentPFP) ? prev : [...prev, currentPFP]));
		}
	}, [currentPFP, presets]);

	const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file || !file.type.startsWith('image/')) return;

		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === 'string' && isValidAvatarSrc(reader.result)) {
				const dataUrl = reader.result;
				setUploadedPFPs((prev) => (prev.includes(dataUrl) ? prev : [...prev, dataUrl]));
				onSelectPFP?.(dataUrl);
			}
		};
		reader.readAsDataURL(file);
		e.target.value = '';
	};

	const allOptions = [
		...presets.map((p) => ({
			id: p.id,
			label: p.label,
			src: p.src,
			kind: 'preset' as const,
		})),
		...uploadedPFPs.map((src, index) => ({
			id: `uploaded-${index}`,
			label: `Uploaded photo ${index + 1}`,
			src,
			kind: 'uploaded' as const,
		})),
	];

	const canDeleteAny = allOptions.length > 1;

	const handleRemoveOption = (optionToRemove: (typeof allOptions)[number]) => {
		if (!canDeleteAny) return;

		const remainingOptions = allOptions.filter((opt) => opt.src !== optionToRemove.src);
		if (remainingOptions.length === 0) return;

		if (optionToRemove.kind === 'preset') {
			setPresets((prev) => prev.filter((p) => p.src !== optionToRemove.src));
		} else {
			setUploadedPFPs((prev) => prev.filter((src) => src !== optionToRemove.src));
		}

		if (currentPFP === optionToRemove.src) {
			onSelectPFP?.(remainingOptions[0].src);
		}
	};

	const activePFP = isValidAvatarSrc(currentPFP) ? currentPFP : null;

	return (
		<div className="border-t border-dashed border-paper-border pt-4 space-y-3">
			<div className="flex flex-wrap items-start justify-between gap-2">
				<div>
					<h2 className="font-serif text-base font-semibold text-ink-primary">{title}</h2>
					{description && <p className="text-xs text-ink-secondary">{description}</p>}
				</div>

				{activePFP && (
					<Button
						variant="ghost"
						size="sm"
						onClick={() => onSelectPFP?.(null)}
						className="rounded-xs! border border-paper-border bg-paper-bg text-xs text-ink-primary hover:opacity-90"
					>
						{resetLabel}
					</Button>
				)}
			</div>

			<div className="flex flex-wrap items-center gap-3 pt-2">
				{allOptions.map((option) => {
					const isSelected = activePFP === option.src;
					return (
						<div key={option.id} className="group relative inline-flex items-center">
							<button
								type="button"
								onClick={() => onSelectPFP?.(option.src)}
								title={option.label}
								aria-label={option.label}
								aria-pressed={isSelected}
								className={`p-0.5 rounded-full border-2 cursor-pointer ${PRESS} ${FOCUS} ${
									isSelected
										? 'border-accent dark:border-indigo-400 scale-105'
										: 'border-transparent hover:border-paper-border'
								}`}
							>
								<img src={option.src} alt={option.label} className="w-10 h-10 rounded-full object-cover" />
							</button>
							{/* x button at mid top of pfp icon so user can delete them */}
							{canDeleteAny && (
								<button
									type="button"
									onClick={(e) => {
										e.stopPropagation();
										handleRemoveOption(option);
									}}
									title={`Remove ${option.label}`}
									aria-label={`Remove ${option.label}`}
									className="absolute left-1/2 -top-1.5 -translate-x-1/2 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-paper-border bg-paper-bg text-[11px] leading-none text-ink-secondary shadow-2xs opacity-85 transition hover:border-[#7c3528] hover:bg-[#7c3528] hover:text-white group-hover:opacity-100 focus:opacity-100 cursor-pointer"
								>
									×
								</button>
							)}
						</div>
					);
				})}

				<label
					className={`px-3.5 py-1.5 rounded-xs text-xs font-medium border border-paper-border bg-paper-bg text-ink-primary hover:opacity-90 cursor-pointer has-focus-visible:ring-2 has-focus-visible:ring-accent-terracotta/50 ${PRESS}`}
				>
					Upload image
					<input type="file" accept="image/*" onChange={handleFileChange} className="sr-only" />
				</label>
			</div>
		</div>
	);
}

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
	const BASE = 'http://localhost:8000';

	useEffect(() => {
		setNameInput(samName);
	}, [samName]);

	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				onBackToChat();
			}
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [onBackToChat]);

	// Get the current Supabase access token and prepare request headers
	const getAuthHeaders = async () => {
		const { data, error } = await supabase.auth.getSession();

		if (error || !data.session) {
			throw new Error('No authenticated Supabase session');
		}

		return {
			'Content-Type': 'application/json',
			'Authorization': `Bearer ${data.session.access_token}`,
		};
	};

	const handleSaveUserPFP = async (userPFPUrl: string | null) => {
		const cleanedUrl = isValidAvatarSrc(userPFPUrl) ? userPFPUrl : null;
		onSelectUserPFP?.(cleanedUrl);
		try {
			const res = await fetch(`${BASE}/account/change_user_pfp`, {
				method: 'POST',
				headers: await getAuthHeaders(),
				body: JSON.stringify({ input: cleanedUrl ?? '' }),
			});
			if (!res.ok) {
				console.log('failed to save user pfp, status:', res.status);
			}
		} catch (error) {
			console.log(error);
			console.log('error in saving pfp');
		}
	};

	const handleSaveSamPFP = async (samPFPUrl: string | null) => {
		const cleanedUrl = isValidAvatarSrc(samPFPUrl) ? samPFPUrl : null;
		onSelectSamPFP?.(cleanedUrl);
		try {
			const res = await fetch(`${BASE}/account/change_sam_pfp`, {
				method: 'POST',
				headers: await getAuthHeaders(),
				body: JSON.stringify({ input: cleanedUrl ?? '' }),
			});
			if (!res.ok) {
				console.log('failed to save sam pfp, status:', res.status);
			}
		} catch (error) {
			console.log(error);
			console.log('error in saving sam pfp');
		}
	};

	const handleChangeSamName = async (nextName: string) => {
		const cleaned = nextName.trim() || 'Sam';
		onChangeSamName?.(cleaned);
		setNameInput(cleaned);
		try {
			const res = await fetch(`${BASE}/account/sam_name`, {
				method: 'POST',
				headers: await getAuthHeaders(),
				body: JSON.stringify({ input: cleaned }),
			});
			if (!res.ok) {
				console.log("failed to save sam's name, status:", res.status);
			}
		} catch (error) {
			console.log(error);
			console.log("error in changing sam's name");
		}
	};

	// switches light/dark
	const handleTheme = async () => {
		onToggleTheme?.();
		try {
			const res = await fetch(`${BASE}/account/dark_mode`, {
				method: 'GET',
				headers: await getAuthHeaders(),
			});
			if (!res.ok) {
				console.log('failed to change theme, status:', res.status);
			}
		} catch (error) {
			console.log(error);
			console.log('error in changing theme');
		}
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
									maxLength={30}
									placeholder="Enter Sam's name..."
									aria-label="Sam name"
									className={FIELD}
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