import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { MouseEvent } from 'react';
import { HeartIcon, UserIcon, MoreIcon } from '../buttons/Icons';
import { IconButton } from '../buttons/IconButton';
import type { Sender } from '../../types/chat';

const RULE_HEIGHT = 28;

const LINED_PAPER_STYLE = {
	backgroundImage:
		'repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, rgba(168, 148, 122, 0.28) 27px, rgba(168, 148, 122, 0.28) 28px)',
	backgroundPosition: '0 0',
};

const MARKDOWN_COMPONENTS: Components = {
	p: ({ children }) => <p className="m-0 leading-7">{children}</p>,
	h1: ({ children }) => <h3 className="m-0 text-lg font-semibold leading-7">{children}</h3>,
	h2: ({ children }) => <h3 className="m-0 text-base font-semibold leading-7">{children}</h3>,
	h3: ({ children }) => <h4 className="m-0 text-base font-semibold leading-7">{children}</h4>,
	strong: ({ children }) => (
		<strong className="font-semibold text-[#1f1710] dark:text-slate-100">{children}</strong>
	),
	em: ({ children }) => <em className="italic">{children}</em>,
	ul: ({ children }) => <ul className="m-0 list-disc pl-5 leading-7">{children}</ul>,
	ol: ({ children }) => <ol className="m-0 list-decimal pl-5 leading-7">{children}</ol>,
	blockquote: ({ children }) => (
		<blockquote className="m-0 border-l-2 border-[#b59d7e] dark:border-slate-600 pl-3 text-[#5b4c3e] dark:text-slate-300 leading-7">
			{children}
		</blockquote>
	),
	hr: () => <hr className="my-0 border-[#dfd2bc] dark:border-slate-700" />,
	table: ({ children }) => (
		<div className="overflow-x-auto my-0">
			<table className="text-sm leading-7 border-collapse">{children}</table>
		</div>
	),
	th: ({ children }) => (
		<th className="border border-[#dfd2bc] dark:border-slate-700 px-3 py-0.5 text-left font-semibold">
			{children}
		</th>
	),
	td: ({ children }) => (
		<td className="border border-[#dfd2bc] dark:border-slate-700 px-3 py-0.5">{children}</td>
	),
	pre: ({ children }) => (
		<pre className="m-0 px-3 py-1 rounded-xs bg-[#f3ecdc]/80 dark:bg-slate-900 overflow-x-auto text-sm leading-7 font-mono">
			{children}
		</pre>
	),
	code: ({ children, ...props }) => (
		<code
			className="px-1.5 py-0.5 rounded-xs bg-[#f3ecdc]/80 dark:bg-slate-800 text-sm font-mono"
			{...props}
		>
			{children}
		</code>
	),
	a: ({ href, children }) => (
		<a
			href={href}
			target="_blank"
			rel="noopener noreferrer"
			className="text-[#495c47] dark:text-indigo-300 underline underline-offset-2 hover:opacity-80"
		>
			{children}
		</a>
	),
};

interface StampAvatarProps {
	src: string | null;
	alt: string;
	isBot: boolean;
}

function StampAvatar({ src, alt, isBot }: StampAvatarProps) {
	return (
		<span
			className={`inline-flex h-15 w-15 shrink-0 rotate-9 items-center justify-center rounded-2xs border p-0.75 shadow-2xs ${
				isBot
					? 'border-[#8fa38c] bg-[#f4f7f2] text-[#465a45] dark:border-emerald-700/70 dark:bg-slate-800 dark:text-emerald-300'
					: 'border-[#c3ae90] bg-[#fbf7ee] text-[#6d4634] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
			}`}
		>
			<span className="flex h-full w-full items-center justify-center overflow-hidden border border-dashed border-current/60">
				{src ? (
					<img src={src} alt={alt} className="h-full w-full object-cover" />
				) : isBot ? (
					<HeartIcon />
				) : (
					<UserIcon />
				)}
			</span>
		</span>
	);
}

interface ChatBubbleProps {
	sender: Sender;
	text: string;
	timestamp?: string;
	samPFP?: string | null;
	userPFP?: string | null;
	samName?: string;
	username?: string;
	onContextMenu?: (e: MouseEvent<HTMLDivElement>) => void;
	onMenuClick?: (e: MouseEvent<HTMLButtonElement>) => void;
}

export function ChatBubble({
	sender,
	text,
	timestamp,
	samPFP = null,
	userPFP = null,
	samName = 'Sam',
	username = 'You',
	onContextMenu,
	onMenuClick,
}: ChatBubbleProps) {
	const isBot = sender === 'sam';
	const speakerLabel = isBot ? samName : username;

	const formattedTime = timestamp
		? new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
		: '';

	return (
		<div
			onContextMenu={onContextMenu}
			style={LINED_PAPER_STYLE}
			className="animate-message-in group grid grid-cols-[128px_1fr_128px] sm:grid-cols-[152px_1fr_152px] items-stretch transition-colors hover:bg-[#f7f1e3]/45 dark:hover:bg-slate-800/25"
		>
			{/* Left Column: Full-height sideline + Sam Stamp & Name */}
			<div className="h-full flex flex-col justify-start border-r border-[#dfd2bc] dark:border-slate-800/80 px-3 pt-1">
				{isBot && (
					<>
						<div className="flex items-center gap-2 leading-7">
							<StampAvatar src={samPFP} alt={speakerLabel} isBot={true} />
							<span className="truncate font-handwriting text-sm font-normal py-0.5 leading-7 text-[#231a12] dark:text-slate-100">
								{speakerLabel}
							</span>
						</div>
						<div className="flex items-center justify-between gap-1 text-xs leading-7 text-[#7c6d5d] dark:text-slate-400">
							{formattedTime && <span>{formattedTime}</span>}
							{onMenuClick && (
								<span className="opacity-75 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
									<IconButton label="Message options" size="sm" onClick={onMenuClick}>
										<MoreIcon />
									</IconButton>
								</span>
							)}
						</div>
					</>
				)}
			</div>

			{/* Center Column: Equal 28px Ruled Line Cadence */}
			<div
				className={`min-w-0 px-4 py-0 font-serif text-[17px] leading-7 text-[#231a12] dark:text-slate-100 ${
					isBot ? 'text-left' : 'text-right'
				}`}
			>
				{isBot ? (
					<div className="space-y-0 leading-7">
						<ReactMarkdown remarkPlugins={[remarkGfm]} components={MARKDOWN_COMPONENTS}>
							{text}
						</ReactMarkdown>
					</div>
				) : (
					<p className="m-0 whitespace-pre-wrap leading-7">{text}</p>
				)}
			</div>

			{/* Right Column: Full-height sideline + User Name & Stamp */}
			<div className="h-full flex flex-col items-end justify-start border-l border-[#dfd2bc] dark:border-slate-800/80 px-3 pt-1 text-right">
				{!isBot && (
					<>
						<div className="flex items-center justify-end gap-2 leading-7">
							<span className="truncate font-handwriting text-sm font-normal py-0.5 leading-7 text-[#231a12] dark:text-slate-100">
								{speakerLabel}
							</span>
							<StampAvatar src={userPFP} alt={speakerLabel} isBot={false} />
						</div>
						<div className="flex items-center justify-end gap-1 text-xs leading-7 text-[#7c6d5d] dark:text-slate-400">
							{formattedTime && <span>{formattedTime}</span>}
							{onMenuClick && (
								<span className="opacity-75 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
									<IconButton label="Message options" size="sm" onClick={onMenuClick}>
										<MoreIcon />
									</IconButton>
								</span>
							)}
						</div>
					</>
				)}
			</div>
		</div>
	);
}

export { RULE_HEIGHT };