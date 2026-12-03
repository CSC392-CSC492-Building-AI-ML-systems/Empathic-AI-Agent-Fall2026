import ReactMarkdown from 'react-markdown';
import type { Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useEffect, useState, type MouseEvent } from 'react';
import { HeartIcon, MoreIcon } from '../buttons/Icons';
import { IconButton } from '../buttons/IconButton';
import type { Sender } from '../../types/chat';

const RULE_HEIGHT = 28;

const LINED_PAPER_STYLE = {
	backgroundImage:
		'repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, rgba(168, 148, 122, 0.28) 27px, rgba(168, 148, 122, 0.28) 28px)',
	backgroundPosition: '0 0',
};

// for rendering markdown portions within the backend's response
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
	hr: () => <div aria-hidden="true" className="h-7 flex items-center"><hr className="w-full border-[#dfd2bc] dark:border-slate-700" /></div>,
	table: ({ children }) => (
		<div className="overflow-x-auto my-0">
			<table className="w-full text-sm leading-6.75 border-collapse">{children}</table>
		</div>
	),
	th: ({ children }) => (
		<th className="h-7 box-border border border-[#dfd2bc] dark:border-slate-700 px-3 py-0 text-left font-semibold leading-6.75">
			{children}
		</th>
	),
	td: ({ children }) => (
		<td className="h-7 box-border border border-[#dfd2bc] dark:border-slate-700 px-3 py-0 leading-6.75">
			{children}
		</td>
	),
	pre: ({ children }) => (
		<pre className="m-0 px-3 py-3.5 rounded-xs bg-[#f3ecdc]/80 dark:bg-slate-900 overflow-x-auto text-sm leading-7 font-mono">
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
			className="text-accent-sage underline underline-offset-2 hover:opacity-80"
		>
			{children}
		</a>
	),
};

interface StampPFPProps {
	src: string | null;
	alt: string;
	isBot: boolean;
}

// the user/sam's pfp in the form of a stamp
// which is a square slightly rotated
function StampPFP({ src, alt, isBot }: StampPFPProps) {
	const [imgFailed, setImgFailed] = useState(false);

	useEffect(() => {
		setImgFailed(false);
	}, [src]);

	const showImage = Boolean(src) && !imgFailed;

	return (
		<span
			className={`inline-flex h-15 w-15 shrink-0 rotate-9 items-center justify-center rounded-2xs border p-0.75 shadow-2xs ${
				isBot
					? 'border-[#8fa38c] bg-[#f4f7f2] text-[#465a45] dark:border-emerald-700/70 dark:bg-slate-800 dark:text-emerald-300'
					: 'border-[#c3ae90] bg-[#fbf7ee] text-[#6d4634] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200'
			}`}
		>
			<span className="flex h-full w-full items-center justify-center overflow-hidden border border-dashed border-current/60">
				{showImage ? (
					<img
						src={src!}
						alt={alt}
						onError={() => setImgFailed(true)}
						className="h-full w-full object-cover"
					/>
				) : (
					<HeartIcon />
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
			// when clicked show the menu that include copy msg and branch off to new chat
			onContextMenu={onContextMenu}
			style={LINED_PAPER_STYLE}
			className="animate-message-in group grid grid-cols-[128px_minmax(0,1fr)_128px] sm:grid-cols-[152px_minmax(0,1fr)_152px] items-stretch transition-colors hover:bg-[#f7f1e3]/45 dark:hover:bg-slate-800/25"
		>
			{/* leftmost part that contains sam's name and pfp */}
			<div className="h-full flex flex-col justify-start border-r border-[#dfd2bc] dark:border-slate-800/80 px-3 pt-1">
				{isBot && (
					<>
						<div className="flex flex-col items-start gap-1">
							<StampPFP src={samPFP} alt={speakerLabel} isBot={true} />
							<span className="w-full wrap-break-word font-handwriting text-sm font-normal leading-6 text-ink-primary">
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

			{/* middle part that will contain all the chat bubbles in letter form */}
			<div
				className={`min-w-0 px-4 py-0 font-serif text-[17px] leading-7 text-ink-primary ${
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

			{/* right part that contains the user's name and pfp */}
			<div className="h-full flex flex-col items-end justify-start border-l border-[#dfd2bc] dark:border-slate-800/80 px-3 pt-1 text-right">
				{!isBot && (
					<>
						<div className="flex items-center justify-end gap-2 leading-7">
							<span className="truncate font-handwriting text-sm font-normal py-0.5 leading-7 text-ink-primary">
								{speakerLabel}
							</span>
							<StampPFP src={userPFP} alt={speakerLabel} isBot={false} />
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