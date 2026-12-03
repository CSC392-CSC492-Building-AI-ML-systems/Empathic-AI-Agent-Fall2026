import { useEffect, useState } from 'react';
import { fetchAccountSettings, type AuthHeaders } from '../services/sessionApi';
import {
	STORAGE_KEYS,
	getStoredUsername,
	normalizePfpUrl,
	readStoredString,
	writeStoredString,
} from '../lib/storage';
import type { AccountSettingsPayload } from '../components/views/AuthCallback';
import type { ActiveTab, Theme } from '../types/chat';

// manages user display name, theme, sam's name, and profile pictures
export function useAccountPreferences(activeTab: ActiveTab, isAuthCallback: boolean) {
	const [username, setUsername] = useState<string>(() => getStoredUsername() ?? 'User');
	const [theme, setTheme] = useState<Theme>(() =>
		readStoredString(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light'
	);
	const [samPFP, setSamPFP] = useState<string | null>(() => normalizePfpUrl(readStoredString(STORAGE_KEYS.samPfp)));
	const [userPFP, setUserPFP] = useState<string | null>(() => normalizePfpUrl(readStoredString(STORAGE_KEYS.userPfp)));
	const [samName, setSamName] = useState<string>(() => readStoredString(STORAGE_KEYS.samName)?.trim() || 'Sam');

	// keep light mode on login / auth callback so dark tokens don't clash with the cream card
	useEffect(() => {
		const shouldUseDark = theme === 'dark' && activeTab !== 'login' && !isAuthCallback;
		document.documentElement.classList.toggle('dark', shouldUseDark);
	}, [theme, activeTab, isAuthCallback]);

	const applyUsername = (nextName?: string | null) => {
		const cleaned = nextName?.trim();
		if (cleaned) {
			setUsername(cleaned);
			writeStoredString(STORAGE_KEYS.username, cleaned);
		}
	};

	const applyAccountSettings = (data?: AccountSettingsPayload | null) => {
		if (!data) return;

		if (typeof data.sam_name === 'string' && data.sam_name.trim()) {
			const cleanedSam = data.sam_name.trim();
			setSamName(cleanedSam);
			writeStoredString(STORAGE_KEYS.samName, cleanedSam);
		}

		if ('profile_picture' in data) {
			const nextUserPfp = normalizePfpUrl(data.profile_picture);
			setUserPFP(nextUserPfp);
			writeStoredString(STORAGE_KEYS.userPfp, nextUserPfp);
		}

		if ('sam_profile_picture' in data) {
			const nextSamPfp = normalizePfpUrl(data.sam_profile_picture);
			setSamPFP(nextSamPfp);
			writeStoredString(STORAGE_KEYS.samPfp, nextSamPfp);
		}

		if (typeof data.dark_mode === 'boolean') {
			const nextTheme: Theme = data.dark_mode ? 'dark' : 'light';
			setTheme(nextTheme);
			writeStoredString(STORAGE_KEYS.theme, nextTheme);
		}
	};

	const handleSelectSamPFP = (src: string | null) => {
		const resolved = normalizePfpUrl(src);
		setSamPFP(resolved);
		writeStoredString(STORAGE_KEYS.samPfp, resolved);
	};

	const handleSelectUserPFP = (src: string | null) => {
		const resolved = normalizePfpUrl(src);
		setUserPFP(resolved);
		writeStoredString(STORAGE_KEYS.userPfp, resolved);
	};

	const handleChangeSamName = (name: string) => {
		const cleaned = name.trim() || 'Sam';
		setSamName(cleaned);
		writeStoredString(STORAGE_KEYS.samName, cleaned);
	};

	const handleToggleTheme = () => {
		setTheme((prev) => {
			const next = prev === 'light' ? 'dark' : 'light';
			writeStoredString(STORAGE_KEYS.theme, next);
			return next;
		});
	};

	const syncSettingsFromBackend = async (authHeaders?: AuthHeaders) => {
		const data = await fetchAccountSettings(authHeaders);
		if (data) applyAccountSettings(data);
	};

	const resetPreferencesOnLogout = () => {
		setUsername('User');
		setSamName('Sam');
		setSamPFP(null);
		setUserPFP(null);
		setTheme('light');

		for (const key of Object.values(STORAGE_KEYS)) {
			writeStoredString(key, null);
		}
	};

	return {
		username,
		theme,
		samPFP,
		userPFP,
		samName,
		applyUsername,
		applyAccountSettings,
		handleSelectSamPFP,
		handleSelectUserPFP,
		handleChangeSamName,
		handleToggleTheme,
		syncSettingsFromBackend,
		resetPreferencesOnLogout,
	};
}