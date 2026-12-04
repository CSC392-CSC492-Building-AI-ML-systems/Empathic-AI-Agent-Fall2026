import { useCallback, useEffect, useRef, useState } from 'react';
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

const SETTINGS_DEDUPE_WINDOW_MS = 3000;

// manages user display name, theme, sam's name, and profile pictures
export function useAccountPreferences(activeTab: ActiveTab, isAuthCallback: boolean) {
	const [username, setUsername] = useState<string>(() => getStoredUsername() ?? 'User');
	const [theme, setTheme] = useState<Theme>(() =>
		readStoredString(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light'
	);
	const [samPFP, setSamPFP] = useState<string | null>(() => normalizePfpUrl(readStoredString(STORAGE_KEYS.samPfp)));
	const [userPFP, setUserPFP] = useState<string | null>(() => normalizePfpUrl(readStoredString(STORAGE_KEYS.userPfp)));
	const [samName, setSamName] = useState<string>(() => readStoredString(STORAGE_KEYS.samName)?.trim() || 'Sam');

	const inflightSettingsRef = useRef<Promise<void> | null>(null);
	const lastSettingsFetchAtRef = useRef<number | null>(null);

	// keep light mode on login / auth callback so dark tokens don't clash with the cream card
	useEffect(() => {
		const shouldUseDark = theme === 'dark' && activeTab !== 'login' && !isAuthCallback;
		document.documentElement.classList.toggle('dark', shouldUseDark);
	}, [theme, activeTab, isAuthCallback]);

	const applyUsername = useCallback((nextName?: string | null) => {
		const cleaned = nextName?.trim();
		if (cleaned) {
			setUsername(cleaned);
			writeStoredString(STORAGE_KEYS.username, cleaned);
		}
	}, []);

	const applyAccountSettings = useCallback((data?: AccountSettingsPayload | null) => {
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
	}, []);

	const handleSelectSamPFP = useCallback((src: string | null) => {
		const resolved = normalizePfpUrl(src);
		setSamPFP(resolved);
		writeStoredString(STORAGE_KEYS.samPfp, resolved);
	}, []);

	const handleSelectUserPFP = useCallback((src: string | null) => {
		const resolved = normalizePfpUrl(src);
		setUserPFP(resolved);
		writeStoredString(STORAGE_KEYS.userPfp, resolved);
	}, []);

	const handleChangeSamName = useCallback((name: string) => {
		const cleaned = name.trim() || 'Sam';
		setSamName(cleaned);
		writeStoredString(STORAGE_KEYS.samName, cleaned);
	}, []);

	const handleToggleTheme = useCallback(() => {
		setTheme((prev) => {
			const next = prev === 'light' ? 'dark' : 'light';
			writeStoredString(STORAGE_KEYS.theme, next);
			return next;
		});
	}, []);

	const syncSettingsFromBackend = useCallback(
		async (authHeaders?: AuthHeaders, { force = false }: { force?: boolean } = {}): Promise<void> => {
			const now = Date.now();
			if (
				!force &&
				lastSettingsFetchAtRef.current !== null &&
				now - lastSettingsFetchAtRef.current < SETTINGS_DEDUPE_WINDOW_MS
			) {
				return;
			}

			if (inflightSettingsRef.current) {
				return inflightSettingsRef.current;
			}

			const runFetch = async () => {
				try {
					const data = await fetchAccountSettings(authHeaders);
					if (data) {
						lastSettingsFetchAtRef.current = Date.now();
						applyAccountSettings(data);
					}
				} finally {
					inflightSettingsRef.current = null;
				}
			};

			const promise = runFetch();
			inflightSettingsRef.current = promise;
			return promise;
		},
		[applyAccountSettings]
	);

	const resetPreferencesOnLogout = useCallback(() => {
		setUsername('User');
		setSamName('Sam');
		setSamPFP(null);
		setUserPFP(null);
		setTheme('light');
		inflightSettingsRef.current = null;
		lastSettingsFetchAtRef.current = null;

		for (const key of Object.values(STORAGE_KEYS)) {
			writeStoredString(key, null);
		}
	}, []);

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