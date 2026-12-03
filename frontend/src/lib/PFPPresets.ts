// max chars allowed for sam's custom name so it stays readable in the header/thread
export const MAX_SAM_NAME_LENGTH = 15;

// generate tiny inline svg avatars for quick emoji presets
const makeEmojiAvatar = (emoji: string, bgColor: string) =>
	`data:image/svg+xml;utf8,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="32" fill="${bgColor}"/><text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" font-size="36">${emoji}</text></svg>`
	)}`;

export const INITIAL_PFP_PRESETS = [
	{ id: 'happy', label: 'Happy', src: makeEmojiAvatar('😃', '#fef3c7') },
	{ id: 'smile', label: 'Smile', src: makeEmojiAvatar('😊', '#e0f2fe') },
	{ id: 'muscles', label: 'Muscles', src: makeEmojiAvatar('💪', '#ede9fe') },
];

// only accept safe image urls/data/paths so invalid strings don't turn into broken images
export function isValidAvatarSrc(src: string | null | undefined): src is string {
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

// torn notebook look for the settings popup
export const TORN_NOTEBOOK_CLIP =
	'polygon(0% 10px, 3% 2px, 6% 12px, 10% 3px, 14% 11px, 18% 2px, 22% 12px, 26% 4px, 30% 11px, 34% 2px, 39% 12px, 43% 3px, 48% 11px, 53% 2px, 58% 12px, 63% 3px, 68% 11px, 73% 2px, 78% 12px, 83% 3px, 88% 11px, 93% 2px, 97% 10px, 100% 3px, 100% calc(100% - 10px), 97% calc(100% - 3px), 93% calc(100% - 12px), 88% calc(100% - 3px), 84% calc(100% - 11px), 79% calc(100% - 2px), 74% calc(100% - 12px), 69% calc(100% - 4px), 64% calc(100% - 11px), 59% calc(100% - 2px), 54% calc(100% - 12px), 49% calc(100% - 3px), 44% calc(100% - 11px), 39% calc(100% - 2px), 34% calc(100% - 12px), 29% calc(100% - 3px), 24% calc(100% - 11px), 19% calc(100% - 2px), 14% calc(100% - 12px), 9% calc(100% - 3px), 4% calc(100% - 11px), 0% calc(100% - 4px))';

export const NOTEBOOK_PAPER_STYLE = {
	clipPath: TORN_NOTEBOOK_CLIP,
	backgroundColor: 'var(--color-paper-bg)',
	backgroundImage:
		'linear-gradient(to right, transparent 42px, var(--color-margin-line) 42px, var(--color-margin-line) 43.5px, transparent 43.5px), repeating-linear-gradient(to bottom, transparent 0px, transparent 27px, var(--color-rule-line) 27px, var(--color-rule-line) 28px)',
};

export const SETTINGS_FIELD_CLASS =
	'flex-1 min-w-0 bg-paper-bg border border-paper-border rounded-xs px-4 py-2 text-sm text-ink-primary placeholder:text-ink-secondary/70 focus:outline-none focus:border-accent-terracotta focus:ring-2 focus:ring-accent-terracotta/15 transition';