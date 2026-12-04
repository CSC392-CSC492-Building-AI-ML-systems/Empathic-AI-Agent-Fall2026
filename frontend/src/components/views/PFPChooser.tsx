import { useMemo, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Button } from '../buttons/Button';
import { PRESS, FOCUS } from '../buttons/styles';
import { INITIAL_PFP_PRESETS, isValidPFPSrc } from '../../lib/PFPPresets';

interface PFPChooserProps {
	title: string;
	description?: string;
	currentPFP: string | null;
	onSelectPFP?: (src: string | null) => void;
	resetLabel?: string;
	uploadsStorageKey?: string;
}

// avatar picker with emoji presets, file upload, and option removal
export function PFPChooser({
	title,
	description,
	currentPFP,
	onSelectPFP,
	resetLabel = 'Reset to default icon',
}: PFPChooserProps) {
	const [presets, setPresets] = useState(INITIAL_PFP_PRESETS);
	const [uploadedPFPs, setUploadedPFPs] = useState<string[]>(() =>
		isValidPFPSrc(currentPFP) && !INITIAL_PFP_PRESETS.some((p) => p.src === currentPFP)
			? [currentPFP]
			: []
	);

	const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
		const file = e.target.files?.[0];
		if (!file || !file.type.startsWith('image/')) return;

		const reader = new FileReader();
		reader.onload = () => {
			if (typeof reader.result === 'string' && isValidPFPSrc(reader.result)) {
				const dataUrl = reader.result;
				setUploadedPFPs((prev) => (prev.includes(dataUrl) ? prev : [...prev, dataUrl]));
				onSelectPFP?.(dataUrl);
			}
		};
		reader.readAsDataURL(file);
		// reset input value so uploading the same file again still triggers onChange
		e.target.value = '';
	};

	const allOptions = useMemo(() => {
		const base = [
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

		// include a saved external avatar if it isn't in presets or uploads yet
		if (isValidPFPSrc(currentPFP) && !base.some((opt) => opt.src === currentPFP)) {
			base.push({
				id: 'current-external',
				label: 'Current photo',
				src: currentPFP,
				kind: 'uploaded' as const,
			});
		}

		return base;
	}, [presets, uploadedPFPs, currentPFP]);

	// keep at least one avatar option around so removing everything doesn't leave an empty row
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
			onSelectPFP?.(remainingOptions[0]?.src ?? null);
		}
	};

	const activePFP = isValidPFPSrc(currentPFP) ? currentPFP : null;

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

							{canDeleteAny && (
								<button
									type="button"
									onClick={(e) => {
										e.stopPropagation();
										handleRemoveOption(option);
									}}
									title={`Remove ${option.label}`}
									aria-label={`Remove ${option.label}`}
									className="absolute left-1/2 -top-1.5 -translate-x-1/2 flex h-4.5 w-4.5 items-center justify-center rounded-full border border-paper-border bg-paper-bg text-[11px] leading-none text-ink-secondary shadow-2xs opacity-85 transition hover:border-icon-primary hover:bg-icon-primary hover:text-white group-hover:opacity-100 focus:opacity-100 cursor-pointer"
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