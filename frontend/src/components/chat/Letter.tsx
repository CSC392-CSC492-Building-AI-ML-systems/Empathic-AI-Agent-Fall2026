import type { ChangeEvent, SyntheticEvent } from 'react';
import { Input } from '../buttons/Input';
import { IconButton } from '../buttons/IconButton';
import { HeartIcon, MicIcon } from '../buttons/Icons';
import { InitialMood } from './InitialMood';
import { ChatThread } from './ChatThread';
import type { ChatMessage, Mood } from '../../types/chat';

interface LetterProps {
	samName: string;
	username: string;
	displayName: string;
	samPFP: string | null;
	userPFP: string | null;
	messages: ChatMessage[];
	isTyping: boolean;
	inputVal: string;
	listening: boolean;
	browserSupportsSpeechRecognition: boolean;
	onSelectSamPFP: (src: string | null) => void;
	onMoodSelect: (mood: Mood) => void;
	onBranch: (index: number) => void;
	onInputChange: (e: ChangeEvent<HTMLInputElement>) => void;
	onSubmit: (e: SyntheticEvent<HTMLFormElement>) => void;
	onToggleMic: () => void;
}

// main letter sheet with header stamp, mood or message thread, and bottom input
export function Letter({
	samName,
	username,
	displayName,
	samPFP,
	userPFP,
	messages,
	isTyping,
	inputVal,
	listening,
	browserSupportsSpeechRecognition,
	onSelectSamPFP,
	onMoodSelect,
	onBranch,
	onInputChange,
	onSubmit,
	onToggleMic,
}: LetterProps) {
	return (
		<div className="flex-1 min-h-0 h-full flex flex-col overflow-hidden bg-desk-bg dark:bg-slate-950 px-4 py-6 sm:px-8 sm:py-8">
			<div className="relative mx-auto flex h-full min-h-0 w-full max-w-4xl flex-col">
				{/* stacked page layer behind the main letter card */}
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-2 top-2.5 -bottom-2.5 rounded-2xs border border-paper-border bg-paper-alt"
				/>

				<section
					aria-label="Letter conversation"
					className="relative flex flex-1 h-full min-h-0 flex-col justify-between overflow-hidden rounded-2xs border border-paper-border bg-paper-bg shadow-[0_12px_30px_rgba(43,33,24,0.1)]"
				>
					<header className="flex shrink-0 items-start justify-between gap-4 border-b border-[#dfd2bc] dark:border-slate-800 px-6 pt-6 pb-5 sm:px-8">
						<div>
							<p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7c6d5d] dark:text-slate-400">
								FROM {samName.toUpperCase()}
							</p>
							<h1 className="mt-1 font-serif text-3xl sm:text-4xl font-normal tracking-tight text-ink-primary">
								TO {username.toUpperCase()}
							</h1>
						</div>

						{/* stamp frame for sam's pfp (falls back to heart icon if broken/empty) */}
						<div
							aria-hidden="true"
							className="flex h-20 w-20 shrink-0 rotate-2 items-center justify-center rounded-2xs border border-[#8fa38c] dark:border-emerald-800 bg-[#f3f6f1] dark:bg-slate-800 p-0.75 text-[#465a45] dark:text-emerald-300 shadow-2xs"
						>
							<div className="flex h-full w-full items-center justify-center border border-dashed border-[#6d826b]/70">
								{samPFP ? (
									<img
										src={samPFP}
										alt=""
										onError={() => onSelectSamPFP(null)}
										className="h-full w-full object-cover"
									/>
								) : (
									<HeartIcon />
								)}
							</div>
						</div>
					</header>

					{/* show mood check-in on empty chats, otherwise render the conversation */}
					{messages.length === 0 ? (
						<div className="flex flex-1 min-h-0 flex-col items-center justify-center gap-6 px-6 py-8 text-center">
							<div className="space-y-2">
								<h2 className="font-serif text-2xl sm:text-3xl text-ink-primary">
									{displayName ? `Welcome, ${displayName}` : `Whenever you're ready, ${username || 'friend'}.`}
								</h2>
								<p className="font-serif text-lg sm:text-xl text-ink-secondary">
									How was your day?
								</p>
							</div>
							<InitialMood onSelectMood={onMoodSelect} />
						</div>
					) : (
						<ChatThread
							messages={messages}
							isTyping={isTyping}
							onBranch={onBranch}
							canBranch={!isTyping}
							samPFP={samPFP}
							userPFP={userPFP}
							samName={samName}
							username={username}
						/>
					)}

					<div className="shrink-0 border-t border-[#dfd2bc] dark:border-slate-800 px-6 pt-4 pb-6 sm:px-8">
						{listening && (
							<p role="status" className="pb-2 text-xs text-icon-primary dark:text-red-400">
								Listening... tap the microphone when you&apos;re done.
							</p>
						)}

						<Input
							value={inputVal}
							onChange={onInputChange}
							onSubmit={onSubmit}
							disabled={false}
							submitDisabled={isTyping}
							placeholder="Write a message..."
						>
							{browserSupportsSpeechRecognition && (
								<IconButton
									label={listening ? 'Stop voice input' : 'Speak to type'}
									onClick={onToggleMic}
									disabled={isTyping}
									tone={listening ? 'active' : 'default'}
									className={listening ? 'animate-pulse motion-reduce:animate-none' : ''}
								>
									<MicIcon />
								</IconButton>
							)}
						</Input>
					</div>
				</section>
			</div>
		</div>
	);
}