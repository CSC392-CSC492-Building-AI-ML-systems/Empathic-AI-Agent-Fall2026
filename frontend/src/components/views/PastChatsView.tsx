import { useMemo, useState } from 'react';
import type { ChatSession } from '../../types/chat';
import { TrashIcon, SearchIcon } from '../buttons/Icons';
import { IconButton } from '../buttons/IconButton';
import { Button } from '../buttons/Button';
import { PRESS, FOCUS } from '../buttons/styles';
import {
	AIRMAIL_STRIPE,
	SEARCH_THRESHOLD,
	formatFullDate,
	formatMonthGroup,
	formatShortDate,
	getSessionPreviewSnippet,
	parseSessionDate,
} from '../../lib/sessionFormatters';
import { usePastChatPreview } from '../../hooks/usePastChatPreview';

interface PastChatsViewProps {
	onSelectChat: (session: ChatSession) => void;
	sessions: ChatSession[];
	onDeleteChat: (sessionId: string) => void;
	isLoading?: boolean;
}

// filing-cabinet archive of past chats with hover letter preview and click-to-open
export function PastChatsView({ onSelectChat, sessions, onDeleteChat, isLoading = false }: PastChatsViewProps) {
	const [query, setQuery] = useState('');

	const cleanedQuery = query.trim().toLowerCase();
	// display past chats from newest to oldest
	const visibleSessions = useMemo(() => {
		const filtered = (sessions ?? []).filter((s) =>
			(s.session_name ?? '').toLowerCase().includes(cleanedQuery)
		);

		return [...filtered].sort((a, b) => {
			const timeA = parseSessionDate(a)?.getTime() ?? Number.NEGATIVE_INFINITY;
			const timeB = parseSessionDate(b)?.getTime() ?? Number.NEGATIVE_INFINITY;
			if (timeA === timeB) return 0;
			return timeB - timeA;
		});
	}, [sessions, cleanedQuery]);

	// compare each session's month label against the prior visible session without mutating during render
	const sessionRows = useMemo(() => {
		const parsedDates = visibleSessions.map((session) => parseSessionDate(session));
		const months = parsedDates.map((dateObj) => formatMonthGroup(dateObj));

		return visibleSessions.map((session, idx) => {
			const dateObj = parsedDates[idx];
			const monthLabel = months[idx];
			const showMonthHeader = Boolean(monthLabel) && (idx === 0 || monthLabel !== months[idx - 1]);
			return { session, idx, dateObj, monthLabel, showMonthHeader };
		});
	}, [visibleSessions]);

	const {
		hoveredId,
		setHoveredId,
		activeSession,
		hasLanded,
		confirmingId,
		setConfirmingId,
		letterData,
		launchLetterFromCabinet,
		cancelRetract,
		scheduleRetractToCabinet,
	} = usePastChatPreview(visibleSessions);

	const previewSnippet = useMemo(
		() => getSessionPreviewSnippet(letterData?.session),
		[letterData]
	);

	const previewDate = useMemo(
		() => (letterData ? parseSessionDate(letterData.session) : null),
		[letterData]
	);

	return (
		<div className="min-h-full w-full bg-desk-bg text-ink-primary px-6 py-7 lg:px-10 transition-colors duration-200">
			<div className="mx-auto max-w-6xl">
				{/* instructions + search filter once there are enough sessions */}
				<div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
					<p className="text-sm text-ink-secondary">
						Hover over a previous conversation to preview it. Click to read.
					</p>

					{!isLoading && sessions && sessions.length >= SEARCH_THRESHOLD && (
						<div className="relative w-full sm:w-64">
							<span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-secondary">
								<SearchIcon />
							</span>
							<input
								type="search"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								placeholder="Find a conversation"
								aria-label="Find a conversation"
								className="w-full rounded-md border border-paper-border bg-paper-bg py-2 pl-10 pr-3.5 text-sm text-ink-primary placeholder:text-ink-secondary/70 shadow-2xs transition focus:border-[#4b5d47] dark:focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-[#4b5d47]/20 dark:focus:ring-indigo-400/20"
							/>
						</div>
					)}
				</div>

				{/* loading skeleton, empty states, or filing cabinet + letter preview */}
				{isLoading ? (
					<div className="grid grid-cols-1 gap-8 lg:grid-cols-12" role="status" aria-busy="true">
						<span className="sr-only">Loading your chats</span>
						<div className="h-105 rounded-xl border-2 border-[#4d311d] dark:border-slate-700 bg-accent-walnut/80 animate-pulse lg:col-span-5" />
						<div className="h-85 rounded-md border border-paper-border bg-paper-bg animate-pulse lg:col-span-7" />
					</div>
				) : !sessions || sessions.length === 0 ? (
					<div className="rounded-xl border border-paper-border bg-paper-bg p-10 text-center shadow-sm">
						<p className="font-serif text-xl font-semibold text-ink-primary">No previous letters yet</p>
						<p className="mt-2 text-sm text-ink-secondary">
							Once you start talking, your conversations will appear here.
						</p>
					</div>
				) : visibleSessions.length === 0 ? (
					<div className="rounded-xl border border-paper-border bg-paper-bg p-8 text-center">
						<p className="text-sm text-ink-secondary">
							No conversations match &ldquo;{query.trim()}&rdquo;. Try another word.
						</p>
					</div>
				) : (
					<div className="relative flex flex-col items-start lg:flex-row lg:items-center">
						{/* wooden filing cabinet holding the past chat letters */}
						<div className="relative z-20 w-full max-w-md shrink-0 rounded-xl border-[3px] border-[#492e1b] dark:border-slate-700 bg-accent-walnut p-3.5 shadow-[0_12px_26px_rgba(43,33,24,0.22),4px_4px_0_#53341e] dark:shadow-[0_12px_26px_rgba(2,6,23,0.5),4px_4px_0_#1e293b]">
							<div className="mb-2.5 flex items-baseline justify-between px-1 text-[#f6eee0] dark:text-slate-100">
								<h1 className="font-serif text-xl font-medium tracking-tight">Filed letters</h1>
								<span className="text-xs text-[#dccab2] dark:text-slate-400">
									{visibleSessions.length}{' '}
									{visibleSessions.length === 1 ? 'conversation' : 'conversations'}
								</span>
							</div>

							<div
								role="listbox"
								aria-label="Filed conversations"
								className="max-h-97.5 space-y-2.5 overflow-y-auto overflow-x-visible rounded-md bg-accent-walnut-dark p-3 pr-2.5 shadow-inner"
							>
								{sessionRows.map(({ session, idx, dateObj, monthLabel, showMonthHeader }) => {
									const isHovered = hoveredId === session.session_id;
									const isConfirming = confirmingId === session.session_id;

									return (
										<div key={session.session_id} className="space-y-1.5">
											{showMonthHeader && (
												<div className="pt-0.5 text-xs font-semibold text-[#dfd0ba] dark:text-slate-400">
													{monthLabel}
												</div>
											)}

											<div
												role="option"
												aria-selected={isHovered}
												tabIndex={0}
												onMouseEnter={() => launchLetterFromCabinet(session.session_id)}
												onMouseLeave={scheduleRetractToCabinet}
												onFocus={() => launchLetterFromCabinet(session.session_id)}
												onBlur={scheduleRetractToCabinet}
												onClick={() => {
													if (isConfirming) return;
													onSelectChat(session);
												}}
												onKeyDown={(e) => {
													if (e.target !== e.currentTarget || isConfirming) return;
													if (e.key === 'Enter' || e.key === ' ') {
														e.preventDefault();
														onSelectChat(session);
													}
												}}
												className={`group relative flex cursor-pointer items-center justify-between gap-3 rounded-sm border px-3.5 py-2.5 text-left transition-transform duration-200 ease-out ${PRESS} ${FOCUS} ${
													isHovered
														? 'z-30 translate-x-2 border-[#b8a68e] dark:border-slate-500 bg-[#78634d]/95 dark:bg-slate-700 text-ink-primary shadow-lg'
														: 'z-10 translate-x-0 border-paper-border bg-paper-bg text-ink-primary hover:border-[#c8b89e] dark:hover:border-slate-500'
												}`}
												style={{
													backgroundImage: isHovered
														? undefined
														: `${AIRMAIL_STRIPE}, linear-gradient(var(--color-paper-bg, #f8f2e4), var(--color-paper-bg, #f8f2e4))`,
													backgroundSize: '100% 6px, 100% 100%',
													backgroundRepeat: 'no-repeat',
												}}
											>
												<span className="min-w-0 flex-1 truncate font-serif text-base font-semibold">
													{session.session_name || 'Untitled conversation'}
												</span>

												<div className="flex shrink-0 items-center gap-2">
													{dateObj && (
														<span
															className={`text-xs ${
																isHovered ? 'text-[#3f3226] dark:text-slate-200' : 'text-ink-secondary'
															}`}
														>
															{formatShortDate(dateObj, idx)}
														</span>
													)}

													<span
														className="opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100"
														onClick={(e) => e.stopPropagation()}
													>
														<IconButton
															label={`Delete chat: ${session.session_name}`}
															tone="danger"
															onClick={() => {
																setHoveredId(session.session_id);
																setConfirmingId(session.session_id);
															}}
														>
															<TrashIcon />
														</IconButton>
													</span>
												</div>
											</div>
										</div>
									);
								})}
							</div>

							{/* brass drawer pull bar along the bottom of the cabinet */}
							<div className="mt-3 flex justify-center">
								<div
									aria-hidden="true"
									className="h-3.5 w-16 rounded-full border border-[#8e6a32] dark:border-slate-500 bg-linear-to-b from-[#d8b46c] via-accent-brass to-[#8d682b] dark:from-slate-400 dark:via-slate-500 dark:to-slate-700 shadow-sm"
								/>
							</div>
						</div>

						{/* idle desk card + sliding letter preview when hovering a row */}
						<div className="relative mt-6 w-full max-w-2xl lg:mt-0 lg:ml-8">
							<div
								aria-hidden={Boolean(activeSession)}
								className={`transition-opacity duration-200 ${
									activeSession ? 'pointer-events-none opacity-0' : 'opacity-100'
								}`}
							>
								<div className="rounded-xs border border-paper-border bg-paper-bg p-3 shadow-[0_8px_22px_rgba(43,33,24,0.08)]">
									<div className="flex h-64 w-full flex-col justify-end overflow-hidden rounded-xs bg-linear-to-br from-[#e7d6be] via-[#d7be9e] to-[#b9966d] dark:from-slate-800 dark:via-slate-800/90 dark:to-slate-900 p-6">
										<div className="rounded-xs border border-paper-border bg-paper-bg/90 px-4 py-2.5 backdrop-blur-2xs">
											<p className="font-serif text-lg text-ink-primary">
												Take a look at your past conversations...
											</p>
										</div>
									</div>
								</div>
							</div>

							<div
								onMouseEnter={cancelRetract}
								onMouseLeave={scheduleRetractToCabinet}
								aria-hidden={!activeSession}
								className={`absolute inset-x-0 top-1/2 z-30 -translate-y-1/2 transition-all duration-300 ease-out ${
									activeSession && hasLanded
										? 'pointer-events-auto translate-x-0 scale-100 opacity-100'
										: activeSession
										? 'pointer-events-auto -translate-x-44 scale-[0.97] opacity-50'
										: 'pointer-events-none -translate-x-44 scale-[0.97] opacity-0'
								}`}
							>
								{letterData && (
									<>
										{/* extra sheet tucked behind the preview letter */}
										<div
											aria-hidden="true"
											className="pointer-events-none absolute inset-x-2 top-2 -bottom-2 rounded-xs border border-paper-border bg-paper-alt shadow-xs"
										/>

										<article
											className="relative overflow-hidden rounded-xs border border-paper-border bg-paper-bg px-7 pb-7 pt-8 shadow-[0_14px_30px_rgba(43,33,24,0.14)] sm:px-9"
											style={{
												backgroundImage: `${AIRMAIL_STRIPE}, linear-gradient(var(--color-paper-bg, #fcf9f2), var(--color-paper-bg, #fcf9f2))`,
												backgroundSize: '100% 6px, 100% 100%',
												backgroundRepeat: 'no-repeat',
											}}
										>
											<div className="mb-6 flex items-center justify-between gap-4">
												<div className="flex items-center gap-3">
													<div
														aria-hidden="true"
														className="flex h-9 w-9 items-center justify-center border border-dashed border-[#465a45] dark:border-emerald-600 bg-[#4b5e49] dark:bg-emerald-950 font-serif text-base italic text-[#f6f1e5] dark:text-emerald-200"
													>
														S
													</div>
													<span className="text-xs font-medium text-ink-secondary">Sam to you</span>
												</div>

												{previewDate && (
													<time className="text-xs text-ink-secondary">
														{formatFullDate(previewDate, letterData.index)}
													</time>
												)}
											</div>

											<h2 className="font-serif text-3xl font-normal leading-tight text-ink-primary sm:text-4xl">
												{letterData.session.session_name || 'Untitled conversation'}
											</h2>

											<p className="mt-4 max-w-xl text-base leading-relaxed text-ink-secondary">
												{previewSnippet}
											</p>

											<div className="mt-7 flex flex-wrap items-center gap-3">
												<Button
													variant="primary"
													onClick={() => onSelectChat(letterData.session)}
													className="rounded-xs! border-[#3f503d]! bg-accent-sage! px-5 py-2.5 text-sm font-medium text-[#f8f5ed]! hover:opacity-90!"
												>
													Read conversation
												</Button>

												{confirmingId === letterData.session.session_id ? (
													<div className="flex flex-wrap items-center gap-2">
														<span className="text-xs text-icon-primary dark:text-red-400">Delete this letter?</span>
														<Button
															variant="primary"
															size="sm"
															className="rounded-xs! border-icon-primary! bg-icon-primary! hover:bg-[#64281d]!"
															onClick={() => {
																onDeleteChat(letterData.session.session_id);
																setConfirmingId(null);
															}}
														>
															Confirm delete
														</Button>
														<Button
															variant="ghost"
															size="sm"
															onClick={() => setConfirmingId(null)}
														>
															Keep
														</Button>
													</div>
												) : (
													<Button
														variant="ghost"
														onClick={() => setConfirmingId(letterData.session.session_id)}
														className="rounded-xs! border border-paper-border bg-paper-alt px-4 py-2.5 text-sm font-medium text-ink-primary hover:opacity-90"
													>
														Put back
													</Button>
												)}
											</div>
										</article>
									</>
								)}
							</div>
						</div>
					</div>
				)}
			</div>
		</div>
	);
}