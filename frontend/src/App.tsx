import { useState, useEffect } from 'react';
import { Sidebar } from './components/sidebar/Sidebar';
import { IconButton } from './components/buttons/IconButton';
import { HeartIcon, MenuIcon } from './components/buttons/Icons';
import { Letter } from './components/chat/Letter';
import { PastChatsView } from './components/views/PastChatsView';
import { LoginView } from './components/views/LoginView';
import { SettingsView } from './components/views/SettingsView';
import { supabase } from './lib/supabaseClient';
import { AuthCallback, type AccountSettingsPayload } from './components/views/AuthCallback';
import { useVoiceInput } from './hooks/useVoiceInput';
import { useAccountPreferences } from './hooks/useAccountPreferences';
import { mapHistoryToMessages, useChatThreads } from './hooks/useChatThreads';
import { getStoredUsername, getPathForRoute, parseRoute } from './lib/storage';
import { fetchSessionHistory, type AuthHeaders } from './services/sessionApi';
import type { ActiveTab, ChatSession, SidebarTab } from './types/chat';
import './App.css';

function App() {
	const initialRoute = parseRoute(window.location.pathname);
	const isAuthCallback = window.location.pathname === '/auth/callback';

	// auth + route state
	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [activeTab, setActiveTab] = useState<ActiveTab>(initialRoute.tab);
	const [sessionId, setSessionId] = useState<string | null>(initialRoute.sessionId);
	const [userId, setUserId] = useState<string | null>(null);
	const [sidebarOpen, setSidebarOpen] = useState(false);

	const {
		inputVal,
		setInputVal,
		listening,
		browserSupportsSpeechRecognition,
		handleToggleMic,
		stopVoiceInput,
	} = useVoiceInput();

	const {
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
	} = useAccountPreferences(activeTab, isAuthCallback);

	// sync active tab + session id with browser history
	const navigateTo = (tab: ActiveTab, nextSessionId: string | null = null, replace = false) => {
		setActiveTab(tab);
		setSessionId(nextSessionId);

		const nextPath = getPathForRoute(tab, nextSessionId);
		if (window.location.pathname !== nextPath) {
			if (replace) {
				window.history.replaceState({}, '', nextPath);
			} else {
				window.history.pushState({}, '', nextPath);
			}
		}
	};

	const {
		messages,
		isTyping,
		sessions,
		setSessions,
		isLoadingSessions,
		setThreadsByKey,
		getAllSessions,
		handleMoodSelect,
		handleNewChat,
		handleBranch,
		handleSubmit,
		handleSelectPastChat,
		handleOpenPastChats,
		handleDeleteChat,
		resetChatState,
	} = useChatThreads({
		sessionId,
		inputVal,
		setInputVal,
		stopVoiceInput,
		navigateTo,
		onUnverifiedSession: () => {
			setUserId(null);
			resetChatState();
			setSessionId(null);
			navigateTo('login', null, true);
		},
	});

	// restore supabase session, route, settings, and active chat on page load
	useEffect(() => {
		if (isAuthCallback) {
			setIsCheckingAuth(false);
			return;
		}

		let isMounted = true;
		const getUserName = (user: { user_metadata?: Record<string, unknown> }) => {
			const resolvedName =
				getStoredUsername() ||
				(typeof user.user_metadata?.username === 'string' ? user.user_metadata.username : null) ||
				(typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null);
			if (resolvedName) {
				applyUsername(resolvedName);
			}
		};

		const restoreSession = async () => {
			const { data, error } = await supabase.auth.getSession();
			if (!isMounted) return;

			if (error || !data.session) {
				setUserId(null);
				setActiveTab('login');
				setIsCheckingAuth(false);
				return;
			}

			setUserId(data.session.user.id);
			getUserName(data.session.user);

			const route = parseRoute(window.location.pathname);
			setActiveTab(route.tab);
			setSessionId(route.sessionId);
			setIsCheckingAuth(false);

			const headers: AuthHeaders = {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${data.session.access_token}`,
			};

			await Promise.all([
				syncSettingsFromBackend(headers),
				getAllSessions({ showLoading: route.tab === 'pastChats' }, headers),
			]);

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
				} catch (error) {
					console.error('Failed to restore active chat:', error);
				}
			}
		};

		restoreSession();

		const handlePopState = () => {
			const route = parseRoute(window.location.pathname);
			setActiveTab(route.tab);
			setSessionId(route.sessionId);
		};
		window.addEventListener('popstate', handlePopState);

		const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
			if (event === 'SIGNED_OUT' || !session) {
				setUserId(null);
				setActiveTab('login');
			} else if (event === 'SIGNED_IN' && isMounted) {
				setUserId(session.user.id);
				getUserName(session.user);
			}
		});

		return () => {
			isMounted = false;
			window.removeEventListener('popstate', handlePopState);
			authListener.subscription.unsubscribe();
		};
	}, [isAuthCallback]);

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
			setInputVal('');
			navigateTo('login', null, true);
		} catch (error) {
			console.error('Error logging out:', error);
		}
	};

	const handleLoginSuccess = (
		loginId: string,
		loginSessions: ChatSession[],
		loginUsername?: string | null,
		accountSettings?: AccountSettingsPayload | null
	) => {
		setUserId(loginId);
		setSessions(loginSessions);
		applyUsername(loginUsername);
		applyAccountSettings(accountSettings);
		void getAllSessions({ showLoading: false });
	};

	const sidebarTabState: SidebarTab =
		activeTab === 'settings'
			? 'settings'
			: activeTab === 'login' || activeTab === 'signup'
			? 'login'
			: activeTab === 'pastChats'
			? 'pastChats'
			: messages.length === 0
			? 'chat_new'
			: 'chat_active';

	const displayName = username && username !== 'User' ? username : '';

	return (
		<div className="flex h-dvh w-full bg-[#f6f7f5] dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-sans transition-colors duration-200 antialiased">
			{isAuthCallback ? (
				<AuthCallback
					onLoginSuccess={(loginId, loginSessions, loginUsername, accountSettings) => {
						handleLoginSuccess(loginId, loginSessions, loginUsername, accountSettings);
						navigateTo('chat', null, true);
					}}
				/>
			) : isCheckingAuth ? (
				<div className="flex-1 flex items-center justify-center bg-desk-bg dark:bg-slate-950" />
			) : activeTab === 'login' ? (
				<LoginView
					onBackToChat={() => navigateTo('chat', sessionId)}
					onLoginSuccess={(loginId, loginSessions, loginUsername, accountSettings) => {
						handleLoginSuccess(loginId, loginSessions, loginUsername, accountSettings);
						window.history.replaceState({}, '', '/');
						setTimeout(() => setActiveTab('chat'), 2000);
					}}
				/>
			) : (
				<>
					<Sidebar
						activeTab={sidebarTabState}
						onNewChat={handleNewChat}
						onOpenPastChats={handleOpenPastChats}
						onOpenSettings={() => navigateTo('settings')}
						isLoggedIn={Boolean(userId)}
						onLogout={handleLogout}
						isOpen={sidebarOpen}
						onClose={() => setSidebarOpen(false)}
						username={username}
						userPFP={userPFP}
					/>

					<main className="flex-1 min-w-0 flex flex-col h-full overflow-hidden relative">
						{/* mobile top bar with drawer toggle */}
						<header className="md:hidden shrink-0 flex items-center gap-2 px-3 py-2 border-b border-gray-200/70 dark:border-slate-800 bg-[#f6f7f5] dark:bg-slate-900">
							<IconButton label="Open menu" onClick={() => setSidebarOpen(true)}>
								<MenuIcon />
							</IconButton>
							<div className="flex items-center gap-2">
								<HeartIcon />
								<span className="font-bold text-lg tracking-tight text-gray-900 dark:text-slate-100">chat</span>
							</div>
						</header>

						{activeTab === 'pastChats' ? (
							<PastChatsView
								onSelectChat={handleSelectPastChat}
								sessions={sessions}
								onDeleteChat={handleDeleteChat}
								isLoading={isLoadingSessions}
							/>
						) : activeTab === 'settings' ? (
							<SettingsView
								onBackToChat={() => navigateTo('chat', sessionId)}
								theme={theme}
								onToggleTheme={handleToggleTheme}
								samPFP={samPFP}
								onSelectSamPFP={handleSelectSamPFP}
								userPFP={userPFP}
								onSelectUserPFP={handleSelectUserPFP}
								samName={samName}
								onChangeSamName={handleChangeSamName}
							/>
						) : (
							<Letter
								samName={samName}
								username={username}
								displayName={displayName}
								samPFP={samPFP}
								userPFP={userPFP}
								messages={messages}
								isTyping={isTyping}
								inputVal={inputVal}
								listening={listening}
								browserSupportsSpeechRecognition={browserSupportsSpeechRecognition}
								onSelectSamPFP={handleSelectSamPFP}
								onMoodSelect={handleMoodSelect}
								onBranch={handleBranch}
								onInputChange={(e) => {
									stopVoiceInput();
									setInputVal(e.target.value);
								}}
								onSubmit={handleSubmit}
								onToggleMic={handleToggleMic}
							/>
						)}
					</main>
				</>
			)}
		</div>
	);
}

export default App;