export function AgentThinking({ name = 'Sam' }: { name?: string }) {
	return (
		<div
			role="status"
			aria-live="polite"
			style={{
				backgroundImage:
					'repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, rgba(168, 148, 122, 0.28) 27px, rgba(168, 148, 122, 0.28) 28px)',
				backgroundPosition: '0 0',
			}}
			className="grid grid-cols-[128px_1fr_128px] sm:grid-cols-[152px_1fr_152px] items-stretch min-h-7"
		>
			<div className="h-full flex items-center border-r border-[#dfd2bc] dark:border-slate-800/80 px-3 leading-7">
				<span className="truncate font-handwriting text-sm font-normal py-0.5 leading-7 text-[#231a12] dark:text-slate-100">
					{name}
				</span>
			</div>

			<div className="flex items-center gap-1.5 px-4 h-7">
				<span className="sr-only">{name} is writing</span>
				<span className="h-2 w-2 rounded-full bg-[#6e5f50] dark:bg-slate-300 animate-bounce motion-reduce:animate-none" />
				<span className="h-2 w-2 rounded-full bg-[#6e5f50] dark:bg-slate-300 animate-bounce motion-reduce:animate-none [animation-delay:0.2s]" />
				<span className="h-2 w-2 rounded-full bg-[#6e5f50] dark:bg-slate-300 animate-bounce motion-reduce:animate-none [animation-delay:0.4s]" />
			</div>

			<div className="h-full border-l border-[#dfd2bc] dark:border-slate-800/80 px-3" />
		</div>
	);
}