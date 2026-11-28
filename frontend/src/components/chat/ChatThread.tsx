import { Fragment, useEffect, useRef, useState, type MouseEvent } from 'react';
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

const SINGLE_SPACER_STYLE = {
	backgroundImage:
		'repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, rgba(168, 148, 122, 0.28) 27px, rgba(168, 148, 122, 0.28) 28px)',
	backgroundPosition: '0 0',
};

function SingleRuledLineSpacer() {
	return (
		<div
			aria-hidden="true"
			style={SINGLE_SPACER_STYLE}
			className="h-7 grid grid-cols-[128px_1fr_128px] sm:grid-cols-[152px_1fr_152px] items-stretch"
		>
			<div className="h-full border-r border-[#dfd2bc] dark:border-slate-800/80" />
			<div className="h-full" />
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

	const showToast = (text: string) => {
		setToast(text);
		window.clearTimeout(toastTimer.current);
		toastTimer.current = window.setTimeout(() => setToast(null), 1800);
	};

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
			className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-8 py-0"
		>
			<div className="min-h-full flex flex-col">
				{messages.map((msg, index) => (
					<Fragment key={msg.id}>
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
				))}

				{isTyping && <AgentThinking name={samName} />}

				{/* Extends full-height ruled lines + left/right sidelines down to the bottom of the thread */}
				<div
					aria-hidden="true"
					style={SINGLE_SPACER_STYLE}
					className="flex-1 min-h-12 grid grid-cols-[128px_1fr_128px] sm:grid-cols-[152px_1fr_152px] items-stretch"
				>
					<div className="h-full border-r border-[#dfd2bc] dark:border-slate-800/80" />
					<div className="h-full" />
					<div className="h-full border-l border-[rgb(223,210,188)] dark:border-slate-800/80" />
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
					className="animate-toast-in fixed bottom-28 left-1/2 z-50 -translate-x-1/2 px-4 py-2 rounded-xs bg-[#231a12] text-[#fcf9f2] dark:bg-slate-100 dark:text-slate-900 text-sm font-medium shadow-lg"
				>
					{toast}
				</div>
			)}
		</div>
	);
}