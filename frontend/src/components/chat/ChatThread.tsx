import { Fragment, useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { ChatBubble } from './ChatBubble';
import { AgentThinking } from './AgentThinking';
import { MessageMenu } from './MessageMenu';
import type { ChatMessage, MenuItem } from '../../types/chat';

interface ChatThreadProps {
	messages: ChatMessage[];
	isTyping: boolean;
	onBranch?: (index: number) => void;
	canBranch?: boolean;
	samPFP?: string | null;
	userPFP?: string | null;
	samName?: string;
	username?: string;
}

interface MenuState { x: number; y: number; index: number }

const MENU_WIDTH = 192;

const THREAD_GRID_COLS =
	'grid-cols-[128px_minmax(0,1fr)_128px] sm:grid-cols-[152px_minmax(0,1fr)_152px]';

const SINGLE_SPACER_STYLE = {
	backgroundImage:
		'repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, var(--color-rule-line) 27px, var(--color-rule-line) 28px)',
	backgroundPosition: '0 0',
};

function parseMessageDate(timestamp?: string): Date | null {
	if (!timestamp) return null;
	const parsed = new Date(timestamp);
	return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isSameCalendarDay(a: Date, b: Date): boolean {
	return (
		a.getFullYear() === b.getFullYear() &&
		a.getMonth() === b.getMonth() &&
		a.getDate() === b.getDate()
	);
}

// for the date dividing similar to what discord does
function formatDayDividerLabel(date: Date): string {
	return date.toLocaleDateString('en-US', {
		month: 'long',
		day: 'numeric',
		year: 'numeric',
	});
}

function DateDivider({ label }: { label: string }) {
	return (
		<div
			role="separator"
			aria-label={label}
			style={SINGLE_SPACER_STYLE}
			className={`h-7 w-full grid ${THREAD_GRID_COLS} items-stretch`}
		>
			<div className="h-full border-r border-[#dfd2bc] dark:border-slate-800/80" />

			<div className="relative flex h-full min-w-0 w-full items-center justify-center border-b border-[#dfd2bc] dark:border-slate-800/80 px-4">
				<span className="bg-paper-bg px-2 text-[11px] font-semibold leading-none tracking-wide text-[#7c6d5d] dark:text-slate-400">
					{label}
				</span>
			</div>

			<div className="h-full border-l border-[#dfd2bc] dark:border-slate-800/80" />
		</div>
	);
}

// have a single space between each of the msgs so it's not too crowded
function SingleRuledLineSpacer() {
	return (
		<div
			aria-hidden="true"
			style={SINGLE_SPACER_STYLE}
			className={`h-7 w-full grid ${THREAD_GRID_COLS} items-stretch`}
		>
			<div className="h-full border-r border-[#dfd2bc] dark:border-slate-800/80" />
			<div className="h-full min-w-0 w-full" />
			<div className="h-full border-l border-[#dfd2bc] dark:border-slate-800/80" />
		</div>
	);
}

export function ChatThread({
	messages,
	isTyping,
	onBranch,
	canBranch = false,
	samPFP = null,
	userPFP = null,
	samName = 'Sam',
	username = 'You',
}: ChatThreadProps) {
	const containerRef = useRef<HTMLDivElement>(null);
	const [menu, setMenu] = useState<MenuState | null>(null);

	const [toast, setToast] = useState<string | null>(null);
	const toastTimer = useRef<number | undefined>(undefined);

	// memoized callback so event menu builders never pass a ref-touching helper during render
	const showToast = useCallback((text: string) => {
		setToast(text);
		window.clearTimeout(toastTimer.current);
		toastTimer.current = window.setTimeout(() => setToast(null), 1800);
	}, []);

	useEffect(() => () => window.clearTimeout(toastTimer.current), []);

	const scrollToBottom = () => {
		const el = containerRef.current;
		if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
	};

	useEffect(() => {
		scrollToBottom();
	}, [messages, isTyping]);

	const openMenu = (e: MouseEvent<HTMLElement>, index: number) => {
		e.preventDefault();
		if (e.type === 'contextmenu') {
			setMenu({ x: e.clientX, y: e.clientY, index });
		} else {
			const rect = e.currentTarget.getBoundingClientRect();
			setMenu({ x: rect.right - MENU_WIDTH, y: rect.bottom + 4, index });
		}
	};

	const buildMenuItems = (index: number): MenuItem[] => {
		const msg = messages[index];

		return [
			{
				label: 'Copy message',
				onSelect: () => {
					if (!navigator.clipboard) {
						showToast("Copying isn't available here");
						return;
					}
					navigator.clipboard
						.writeText(msg.text)
						.then(() => showToast('Copied to clipboard'))
						.catch(() => showToast("Couldn't copy that"));
				},
			},
			{
				label: 'Start a new chat from here',
				onSelect: () => onBranch?.(index),
				disabled: !canBranch,
				hint: 'Wait for the reply to finish first',
			},
		];
	};

	return (
		<div
			ref={containerRef}
			role="log"
			aria-live="polite"
			className="flex-1 min-h-0 w-full overflow-y-auto px-5 sm:px-8 py-0"
		>
			<div className="min-h-full w-full flex flex-col">
				{messages.map((msg, index) => {
					const currentDate = parseMessageDate(msg.timestamp);
					const prevDate =
						index > 0 ? parseMessageDate(messages[index - 1].timestamp) : null;

					const showDayDivider =
						Boolean(currentDate) &&
						(index === 0 || !prevDate || !isSameCalendarDay(currentDate!, prevDate));

					return (
						<Fragment key={msg.id}>
							{showDayDivider && currentDate && (
								<DateDivider label={formatDayDividerLabel(currentDate)} />
							)}
							<ChatBubble
								sender={msg.sender}
								text={msg.text}
								timestamp={msg.timestamp}
								samPFP={samPFP}
								userPFP={userPFP}
								samName={samName}
								username={username}
								onContextMenu={onBranch ? (e) => openMenu(e, index) : undefined}
								onMenuClick={onBranch ? (e) => openMenu(e, index) : undefined}
							/>
							{(index < messages.length - 1 || isTyping) && <SingleRuledLineSpacer />}
						</Fragment>
					);
				})}

				{isTyping && <AgentThinking name={samName} />}

				<div
					aria-hidden="true"
					style={SINGLE_SPACER_STYLE}
					className={`flex-1 min-h-12 w-full grid ${THREAD_GRID_COLS} items-stretch`}
				>
					<div className="h-full border-r border-[#dfd2bc] dark:border-slate-800/80" />
					<div className="h-full min-w-0 w-full" />
					<div className="h-full border-l border-[#dfd2bc] dark:border-slate-800/80" />
				</div>
			</div>

			{menu && messages[menu.index] && (
				<MessageMenu
					x={menu.x}
					y={menu.y}
					items={buildMenuItems(menu.index)}
					onClose={() => setMenu(null)}
				/>
			)}

			{toast && (
				<div
					role="status"
					className="animate-toast-in fixed bottom-28 left-1/2 z-50 -translate-x-1/2 px-4 py-2 rounded-xs bg-ink-primary text-paper-bg dark:bg-slate-100 dark:text-slate-900 text-sm font-medium shadow-lg"
				>
					{toast}
				</div>
			)}
		</div>
	);
}