import { useState, useEffect, useCallback, useRef } from 'react';
import { Sidebar } from './components/sidebar/Sidebar';
import { IconButton } from './components/buttons/IconButton';
import { HeartIcon, MenuIcon } from './components/buttons/Icons';
import { Letter } from './components/chat/Letter';
import { PastChatsView } from './components/views/PastChatsView';
import { LoginView } from './components/views/LoginView';
import { SettingsView } from './components/views/SettingsView';
import { AuthCallback, type AccountSettingsPayload } from './components/views/AuthCallback';
import { useVoiceInput } from './hooks/useVoiceInput';
import { useAccountPreferences } from './hooks/useAccountPreferences';
import { mapHistoryToMessages, useChatThreads } from './hooks/useChatThreads';
import { getStoredUsername, getPathForRoute, parseRoute } from './lib/storage';
import { fetchSessionHistory, type AuthHeaders } from './services/sessionApi';
import { supabase } from './lib/supabaseClient';
import type { ActiveTab, ChatSession, SidebarTab } from './types/chat';
import './App.css';

// use stored display name first, then fall back to supabase metadata fields
const resolveUserName = (user: { user_metadata?: Record<string, unknown> }): string | null =>
	getStoredUsername() ||
	(typeof user.user_metadata?.username === 'string' ? user.user_metadata.username : null) ||
	(typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null);

function App() {
	const isAuthCallback = window.location.pathname === '/auth/callback';
	const initialRoute = parseRoute(window.location.pathname);

	const [isCheckingAuth, setIsCheckingAuth] = useState(!isAuthCallback);
	const [activeTab, setActiveTab] = useState<ActiveTab>(initialRoute.tab);
	const [sessionId, setSessionId] = useState<string | null>(initialRoute.sessionId);
	const [userId, setUserId] = useState<string | null>(null);
	const [sidebarOpen, setSidebarOpen] = useState(false);

	// keep latest user id in a ref so auth listeners don't re-run or re-trigger on token refresh
	const userIdRef = useRef<string | null>(null);
	useEffect(() => {
		userIdRef.current = userId;
	}, [userId]);

	const voice = useVoiceInput();
	const prefs = useAccountPreferences(activeTab, isAuthCallback);
	const {
		applyUsername,
		applyAccountSettings,
		syncSettingsFromBackend,
		resetPreferencesOnLogout,
	} = prefs;

	// sync active tab/session state with browser history
	const navigateTo = useCallback((tab: ActiveTab, nextSessionId: string | null = null, replace = false) => {
		setActiveTab(tab);
		setSessionId(nextSessionId);
		const nextPath = getPathForRoute(tab, nextSessionId);
		if (window.location.pathname !== nextPath) {
			window.history[replace ? 'replaceState' : 'pushState']({}, '', nextPath);
		}
	}, []);

	// store resetChatState in a ref to break the circular init order between handleUnverifiedSession and useChatThreads
	const resetChatStateRef = useRef<() => void>(() => {});

	const handleUnverifiedSession = useCallback(() => {
		setUserId(null);
		resetChatStateRef.current();
		setSessionId(null);
		navigateTo('login', null, true);
	}, [navigateTo]);

	const threads = useChatThreads({
		sessionId,
		inputVal: voice.inputVal,
		setInputVal: voice.setInputVal,
		stopVoiceInput: voice.stopVoiceInput,
		navigateTo,
		onUnverifiedSession: handleUnverifiedSession,
	});
	const { setSessions, setThreadsByKey, getAllSessions, resetChatState } = threads;

	useEffect(() => {
		resetChatStateRef.current = resetChatState;
	}, [resetChatState]);

	// user identity, sessions, and preferences after login or oauth callback
	const handleLoginSuccess = useCallback(
		(
			loginId: string,
			loginSessions: ChatSession[],
			loginUsername?: string | null,
			accountSettings?: AccountSettingsPayload | null
		) => {
			setUserId(loginId);
			if (loginSessions.length > 0) {
				setSessions(loginSessions);
			}
			const cleanedName = loginUsername?.trim();
			if (cleanedName) applyUsername(cleanedName);
			applyAccountSettings(accountSettings);
			void getAllSessions({ showLoading: false });
		},
		[applyAccountSettings, applyUsername, getAllSessions, setSessions]
	);

	// restore supabase session on mount, sync initial data, and listen for back/forward + auth changes
	useEffect(() => {
		if (isAuthCallback) return;

		let isMounted = true;

		const restoreSession = async () => {
			const { data, error } = await supabase.auth.getSession();
			if (!isMounted) return;

			if (error || !data.session) {
				setUserId(null);
				setActiveTab('login');
				setIsCheckingAuth(false);
				return;
			}

			const currentUserId = data.session.user.id;
			setUserId(currentUserId);
			const resolvedName = resolveUserName(data.session.user);
			if (resolvedName) applyUsername(resolvedName);

			const route = parseRoute(window.location.pathname);
			setActiveTab(route.tab);
			setSessionId(route.sessionId);
			setIsCheckingAuth(false);

			const headers: AuthHeaders = {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${data.session.access_token}`,
			};

			// fetch settings and session list in parallel after initial paint
			await Promise.all([
				syncSettingsFromBackend(headers),
				getAllSessions({ showLoading: route.tab === 'pastChats' }, headers),
			]);

			// if landing directly on a /chat/:id route, load that conversation's history
			if (route.tab === 'chat' && route.sessionId) {
				try {
					const pastChats = await fetchSessionHistory(route.sessionId, headers);
					if (!isMounted) return;

					if (pastChats) {
						setThreadsByKey((prev) => ({
							...prev,
							[route.sessionId!]: {
								messages: mapHistoryToMessages(pastChats),
								isTyping: prev[route.sessionId!]?.isTyping ?? false,
							},
						}));
					} else {
						navigateTo('chat', null, true);
					}
				} catch (err) {
					console.error('Failed to restore active chat:', err);
				}
			}
		};

		void restoreSession();

		const onPopState = () => {
			const route = parseRoute(window.location.pathname);
			setActiveTab(route.tab);
			setSessionId(route.sessionId);
		};
		window.addEventListener('popstate', onPopState);

		const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
			if (!isMounted) return;
			if (event === 'SIGNED_OUT' || !session) {
				setUserId(null);
				setActiveTab('login');
			} else if (event === 'SIGNED_IN' && userIdRef.current !== session.user.id) {
				setUserId(session.user.id);
				const resolvedName = resolveUserName(session.user);
				if (resolvedName) applyUsername(resolvedName);
			}
		});

		return () => {
			isMounted = false;
			window.removeEventListener('popstate', onPopState);
			authListener.subscription.unsubscribe();
		};
	}, [
		isAuthCallback,
		navigateTo,
		applyUsername,
		syncSettingsFromBackend,
		getAllSessions,
		setThreadsByKey,
	]);

	// clear local state and storage on sign-out so preferences don't bleed across accounts
	const handleLogout = async () => {
		try {
			const { error } = await supabase.auth.signOut();
			if (error) {
				console.error('Logout failed:', error);
				return;
			}
			setUserId(null);
			resetPreferencesOnLogout();
			resetChatState();
			voice.setInputVal('');
			navigateTo('login', null, true);
		} catch (err) {
			console.error('Error logging out:', err);
		}
	};

	const sidebarTabState: SidebarTab =
		activeTab === 'settings'
			? 'settings'
			: activeTab === 'login' || activeTab === 'signup'
			? 'login'
			: activeTab === 'pastChats'
			? 'pastChats'
			: threads.messages.length === 0
			? 'chat_new'
			: 'chat_active';

	const displayName = prefs.username && prefs.username !== 'User' ? prefs.username : '';

	if (isAuthCallback) {
		return (
			<div className="flex h-dvh w-full bg-[#f6f7f5] dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-sans antialiased">
				<AuthCallback
					onLoginSuccess={(loginId, loginSessions, loginUsername, accountSettings) => {
						handleLoginSuccess(loginId, loginSessions, loginUsername, accountSettings);
						navigateTo('chat', null, true);
					}}
				/>
			</div>
		);
	}

	if (isCheckingAuth) {
		return <div className="flex h-dvh w-full items-center justify-center bg-desk-bg dark:bg-slate-950" />;
	}

	if (activeTab === 'login') {
		return (
			<div className="flex h-dvh w-full bg-[#f6f7f5] dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-sans antialiased">
				<LoginView
					onBackToChat={() => navigateTo('chat', sessionId)}
					onLoginSuccess={(loginId, loginSessions, loginUsername, accountSettings) => {
						handleLoginSuccess(loginId, loginSessions, loginUsername, accountSettings);
						window.history.replaceState({}, '', '/');
						setTimeout(() => setActiveTab('chat'), 2000);
					}}
				/>
			</div>
		);
	}

	return (
		<div className="flex h-dvh w-full bg-[#f6f7f5] dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-sans transition-colors duration-200 antialiased">
			<Sidebar
				activeTab={sidebarTabState}
				onNewChat={threads.handleNewChat}
				onOpenPastChats={threads.handleOpenPastChats}
				onOpenSettings={() => navigateTo('settings')}
				isLoggedIn={Boolean(userId)}
				onLogout={handleLogout}
				isOpen={sidebarOpen}
				onClose={() => setSidebarOpen(false)}
				username={prefs.username}
				userPFP={prefs.userPFP}
			/>

			<main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden relative">
				{/* mobile top bar for drawer toggle */}
				<header className="md:hidden shrink-0 flex items-center gap-2 px-3 py-2 border-b border-gray-200/70 dark:border-slate-800 bg-[#f6f7f5] dark:bg-slate-900">
					<IconButton label="Open menu" onClick={() => setSidebarOpen(true)}>
						<MenuIcon />
					</IconButton>
					<div className="flex items-center gap-2">
						<HeartIcon />
						<span className="font-bold text-lg tracking-tight text-gray-900 dark:text-slate-100">chat</span>
					</div>
				</header>

				{/* route main workspace between past chats cabinet, settings, and active letter */}
				{activeTab === 'pastChats' ? (
					<PastChatsView
						onSelectChat={threads.handleSelectPastChat}
						sessions={threads.sessions}
						onDeleteChat={threads.handleDeleteChat}
						isLoading={threads.isLoadingSessions}
					/>
				) : activeTab === 'settings' ? (
					<SettingsView
						onBackToChat={() => navigateTo('chat', sessionId)}
						theme={prefs.theme}
						onToggleTheme={prefs.handleToggleTheme}
						samPFP={prefs.samPFP}
						onSelectSamPFP={prefs.handleSelectSamPFP}
						userPFP={prefs.userPFP}
						onSelectUserPFP={prefs.handleSelectUserPFP}
						samName={prefs.samName}
						onChangeSamName={prefs.handleChangeSamName}
					/>
				) : (
					<Letter
						samName={prefs.samName}
						username={prefs.username}
						displayName={displayName}
						samPFP={prefs.samPFP}
						userPFP={prefs.userPFP}
						messages={threads.messages}
						isTyping={threads.isTyping}
						inputVal={voice.inputVal}
						listening={voice.listening}
						browserSupportsSpeechRecognition={voice.browserSupportsSpeechRecognition}
						onSelectSamPFP={prefs.handleSelectSamPFP}
						onMoodSelect={threads.handleMoodSelect}
						onBranch={threads.handleBranch}
						onInputChange={(e) => {
							voice.stopVoiceInput();
							voice.setInputVal(e.target.value);
						}}
						onSubmit={threads.handleSubmit}
						onToggleMic={voice.handleToggleMic}
					/>
				)}
			</main>
		</div>
	);
}

export default App;