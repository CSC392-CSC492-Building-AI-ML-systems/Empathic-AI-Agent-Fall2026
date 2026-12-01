import { useState, useEffect, useRef, SyntheticEvent } from 'react';
import { Sidebar } from './components/sidebar/Sidebar';
import { Input } from './components/buttons/Input';
import { IconButton } from './components/buttons/IconButton';
import { HeartIcon, MenuIcon, MicIcon } from './components/buttons/Icons';
import { InitialMood } from './components/chat/InitialMood';
import { ChatThread } from './components/chat/ChatThread';
import { PastChatsView } from './components/views/PastChatsView';
import { LoginView } from './components/views/LoginView';
import { SettingsView } from './components/views/SettingsView';
import { supabase } from './lib/supabaseClient';
import { AuthCallback, type AccountSettingsPayload } from './components/views/AuthCallback';
import SpeechRecognition, { useSpeechRecognition } from 'react-speech-recognition';
import type { ActiveTab, ChatMessage, ChatSession, Mood, SidebarTab, Theme, BackendHistoryItem } from './types/chat';
import './App.css';

const CONNECTION_FALLBACK = "Pardon? I don't think I understood correctly, can you repeat what you said again?";
const USERNAME_STORAGE_KEY = 'empathic_ai_username';
const THEME_STORAGE_KEY = 'empathic_ai_theme';
const SAM_NAME_STORAGE_KEY = 'empathic_ai_sam_name';
const SAM_PFP_STORAGE_KEY = 'empathic_ai_sam_pfp';
const USER_PFP_STORAGE_KEY = 'empathic_ai_user_pfp';

type ThreadState = {
	messages: ChatMessage[];
	isTyping: boolean;
};

function parseRoute(pathname: string): { tab: ActiveTab; sessionId: string | null } {
	if (pathname === '/chats') {
		return { tab: 'pastChats', sessionId: null };
	}
	if (pathname === '/settings') {
		return { tab: 'settings', sessionId: null };
	}
	if (pathname.startsWith('/c/')) {
		const id = pathname.slice(3).trim();
		if (id) {
			return { tab: 'chat', sessionId: id };
		}
	}
	return { tab: 'chat', sessionId: null };
}

function getPathForRoute(tab: ActiveTab, nextSessionId: string | null): string {
	if (tab === 'pastChats') return '/chats';
	if (tab === 'settings') return '/settings';
	if (tab === 'chat' && nextSessionId) return `/c/${nextSessionId}`;
	return '/';
}

function readStoredString(key: string): string | null {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writeStoredString(key: string, value: string | null) {
	try {
		if (value === null) {
			localStorage.removeItem(key);
		} else {
			localStorage.setItem(key, value);
		}
	} catch {
		// ignore quota/storage errors
	}
}

function getStoredUsername(): string | null {
	const saved = readStoredString(USERNAME_STORAGE_KEY)?.trim();
	return saved && saved !== 'User' ? saved : null;
}

function App() {
	const initialRoute = parseRoute(window.location.pathname);

	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [activeTab, setActiveTab] = useState<ActiveTab>(initialRoute.tab);
	const [threadsByKey, setThreadsByKey] = useState<Record<string, ThreadState>>({});
	const [draftKey, setDraftKey] = useState<string>(() => `draft-${crypto.randomUUID()}`);
	const [inputVal, setInputVal] = useState<string>('');
	const [sessionId, setSessionId] = useState<string | null>(initialRoute.sessionId);
	const [sessions, setSessions] = useState<ChatSession[]>([]);
	const [userId, setUserId] = useState<string | null>(null);
	const [username, setUsername] = useState<string>(() => getStoredUsername() ?? 'User');
	const baseTextRef = useRef('');

	const activeThreadKey = sessionId ?? draftKey;
	const activeThreadKeyRef = useRef(activeThreadKey);
	activeThreadKeyRef.current = activeThreadKey;

	const messages = threadsByKey[activeThreadKey]?.messages ?? [];
	const isTyping = threadsByKey[activeThreadKey]?.isTyping ?? false;

	const waitOneSecond = () => new Promise((resolve) => setTimeout(resolve, 1000));
	const [isLoadingSessions, setIsLoadingSessions] = useState(false);

	const [sidebarOpen, setSidebarOpen] = useState(false);

	const isAuthCallback = window.location.pathname === '/auth/callback';

	const BASE = 'http://localhost:8000';

	const [theme, setTheme] = useState<Theme>(() =>
		readStoredString(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light'
	);
	const [samPFP, setSamPFP] = useState<null | string>(() => readStoredString(SAM_PFP_STORAGE_KEY));
	const [userPFP, setUserPFP] = useState<null | string>(() => readStoredString(USER_PFP_STORAGE_KEY));
	const [samName, setSamName] = useState<string>(() => readStoredString(SAM_NAME_STORAGE_KEY)?.trim() || 'Sam');

	const applyUsername = (nextName?: string | null) => {
		const cleaned = nextName?.trim();
		if (cleaned) {
			setUsername(cleaned);
			writeStoredString(USERNAME_STORAGE_KEY, cleaned);
		}
	};

	const applyAccountSettings = (data?: AccountSettingsPayload | null) => {
		if (!data) return;

		if (typeof data.sam_name === 'string' && data.sam_name.trim()) {
			const cleanedSam = data.sam_name.trim();
			setSamName(cleanedSam);
			writeStoredString(SAM_NAME_STORAGE_KEY, cleanedSam);
		}

		if (typeof data.profile_picture === 'string') {
			const nextUserPFP = data.profile_picture || null;
			setUserPFP(nextUserPFP);
			writeStoredString(USER_PFP_STORAGE_KEY, null);
		}

		if (typeof data.sam_profile_picture === 'string') {
			const nextSamPFP = data.sam_profile_picture || null;
			setSamPFP(nextSamPFP);
			writeStoredString(SAM_PFP_STORAGE_KEY, null);
		}

		if (typeof data.dark_mode === 'boolean') {
			const nextTheme: Theme = data.dark_mode ? 'dark' : 'light';
			setTheme(nextTheme);
			writeStoredString(THEME_STORAGE_KEY, nextTheme);
		}
	};

	const handleSelectSamPFP = (src: string | null) => {
		setSamPFP(src);
		writeStoredString(SAM_PFP_STORAGE_KEY, null);
	};

	const handleSelectUserPFP = (src: string | null) => {
		setUserPFP(src);
		writeStoredString(USER_PFP_STORAGE_KEY, null);
	};

	const handleChangeSamName = (name: string) => {
		const cleaned = name.trim() || 'Sam';
		setSamName(cleaned);
		writeStoredString(SAM_NAME_STORAGE_KEY, cleaned);
	};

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

	const updateSessionLastMessageAt = (targetSessionId: string | null, isoTimestamp: string) => {
		if (!targetSessionId) return;
		setSessions((prev) =>
			prev.map((s) =>
				s.session_id === targetSessionId
					? { ...s, last_message_at: isoTimestamp }
					: s
			)
		);
	};

	const setThreadMessages = (
		key: string,
		updater: (prev: ChatMessage[]) => ChatMessage[]
	) => {
		setThreadsByKey((prev) => {
			const current = prev[key] ?? { messages: [], isTyping: false };
			return {
				...prev,
				[key]: { ...current, messages: updater(current.messages) },
			};
		});
	};

	const setThreadTyping = (key: string, typing: boolean) => {
		setThreadsByKey((prev) => {
			const current = prev[key] ?? { messages: [], isTyping: false };
			return {
				...prev,
				[key]: { ...current, isTyping: typing },
			};
		});
	};

	const {
		listening,
		resetTranscript,
		browserSupportsSpeechRecognition,
	} = useSpeechRecognition();

	const handleToggleMic = () => {
		if (listening) {
			SpeechRecognition.stopListening();
		} else {
			const trimmedBase = inputVal.trim();
			baseTextRef.current = trimmedBase ? `${trimmedBase} ` : '';
			resetTranscript();
			SpeechRecognition.startListening({
				continuous: true,
				language: 'en-US',
				onResult: (result: string) => {
					setInputVal(`${baseTextRef.current}${result}`);
				},
			});
		}
	};

	useEffect(() => {
		document.documentElement.classList.toggle('dark', theme === 'dark');
	}, [theme]);

	const handleToggleTheme = () => {
		setTheme((prev) => {
			const next = prev === 'light' ? 'dark' : 'light';
			writeStoredString(THEME_STORAGE_KEY, next);
			return next;
		});
	};

	const getAuthHeaders = async () => {
		const { data, error } = await supabase.auth.getSession();

		if (error || !data.session) {
			throw new Error('No authenticated Supabase session');
		}

		return {
			'Content-Type': 'application/json',
			'Authorization': `Bearer ${data.session.access_token}`,
		};
	};

	const syncSettingsFromBackend = async (authHeaders?: Record<string, string>) => {
		try {
			const headers = authHeaders ?? (await getAuthHeaders());
			const res = await fetch(`${BASE}/account/get_settings`, {
				method: 'GET',
				headers,
			});
			if (!res.ok) return;
			const data: AccountSettingsPayload = await res.json();
			applyAccountSettings(data);
		} catch (error) {
			console.log('Error syncing account settings:', error);
		}
	};

	const fetchLastMessageAtForSession = async (
		targetSessionId: string,
		headers: Record<string, string>
	): Promise<string | null> => {
		try {
			const res = await fetch(`${BASE}/session/${targetSessionId}`, {
				method: 'POST',
				headers,
			});
			if (!res.ok) return null;
			const history: BackendHistoryItem[] = await res.json();
			const lastItem = history[history.length - 1];
			return lastItem?.created_at ?? null;
		} catch {
			return null;
		}
	};

	const getAllSessions = async (
		{ showLoading = true }: { showLoading?: boolean } = {},
		authHeaders?: Record<string, string>
	): Promise<void> => {
		if (showLoading) {
			setIsLoadingSessions(true);
		}
		try {
			const headers = authHeaders ?? (await getAuthHeaders());
			const sessionsResponse = await fetch(`${BASE}/session/get_sessions`, {
				method: 'GET',
				headers,
			});

			if (!sessionsResponse.ok) {
				console.log('failed to retrieve all sessions');
				return;
			}

			const allSessions = await sessionsResponse.json();
			const incoming: ChatSession[] = allSessions.sessions ?? [];

			setSessions((prev) => {
				const prevById = new Map(prev.map((item) => [item.session_id, item]));
				return incoming.map((item) => {
					const existing = prevById.get(item.session_id);
					return {
						...item,
						last_message_at: item.last_message_at ?? existing?.last_message_at ?? null,
					};
				});
			});

			if (showLoading) {
				setIsLoadingSessions(false);
			}

			await Promise.allSettled(
				incoming.map(async (session) => {
					const latestCreatedAt = await fetchLastMessageAtForSession(session.session_id, headers);
					if (!latestCreatedAt) return;

					setSessions((prev) =>
						prev.map((item) =>
							item.session_id === session.session_id
								? { ...item, last_message_at: item.last_message_at ?? latestCreatedAt }
								: item
						)
					);
				})
			);
		} catch (error) {
			console.log(error);
			console.log('error in retrieving all sessions');
		} finally {
			if (showLoading) {
				setIsLoadingSessions(false);
			}
		}
	};

	useEffect(() => {
		if (isAuthCallback) {
			setIsCheckingAuth(false);
			return;
		}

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

			const user = data.session.user;
			setUserId(user.id);

			const resolvedName =
				getStoredUsername() ||
				user.user_metadata?.username ||
				user.user_metadata?.full_name;
			if (resolvedName) {
				applyUsername(resolvedName);
			}

			const route = parseRoute(window.location.pathname);
			setActiveTab(route.tab);
			setSessionId(route.sessionId);
			setIsCheckingAuth(false);

			const headers = {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${data.session.access_token}`,
			};

			await Promise.all([
				syncSettingsFromBackend(headers),
				getAllSessions({ showLoading: route.tab === 'pastChats' }, headers),
			]);

			if (route.tab === 'chat' && route.sessionId) {
				try {
					const res = await fetch(`${BASE}/session/${route.sessionId}`, {
						method: 'POST',
						headers,
					});

					if (res.ok && isMounted) {
						const pastChats: BackendHistoryItem[] = await res.json();
						const convoHistory: ChatMessage[] = pastChats.map((item) => ({
							id: crypto.randomUUID(),
							sender: item.role === 'assistant' ? 'sam' : 'user',
							text: item.content,
							timestamp: item.created_at,
						}));

						setThreadsByKey((prev) => ({
							...prev,
							[route.sessionId!]: {
								messages: convoHistory,
								isTyping: prev[route.sessionId!]?.isTyping ?? false,
							},
						}));
					} else if (isMounted) {
						navigateTo('chat', null, true);
					}
				} catch (err) {
					console.error('Failed to restore active chat:', err);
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
				const resolvedName =
					getStoredUsername() ||
					session.user.user_metadata?.username ||
					session.user.user_metadata?.full_name;
				if (resolvedName) {
					applyUsername(resolvedName);
				}
			}
		});

		return () => {
			isMounted = false;
			window.removeEventListener('popstate', handlePopState);
			authListener.subscription.unsubscribe();
		};
	}, [isAuthCallback]);

	const startSession = async (
		originDraftKey: string,
		payload: { text: string }
	): Promise<{ response: string | null; createdSessionId: string | null }> => {
		try {
			const startSessionResponse = await fetch(`${BASE}/session/`, {
				method: 'POST',
				headers: await getAuthHeaders(),
				body: JSON.stringify({ message: payload.text }),
			});

			if (!startSessionResponse.ok) {
				console.log('failed to create session, status:', startSessionResponse.status);
				return { response: null, createdSessionId: null };
			}

			const startedSession = await startSessionResponse.json();

			if (startedSession.session_id === 'ERROR: unverified cookie') {
				setUserId(null);
				setThreadsByKey({});
				setSessionId(null);
				navigateTo('login', null, true);
				return { response: null, createdSessionId: null };
			}

			const createdId: string = startedSession.session_id;

			setThreadsByKey((prev) => {
				const draftThread = prev[originDraftKey] ?? { messages: [], isTyping: false };
				const existingTarget = prev[createdId] ?? { messages: [], isTyping: false };
				const next = { ...prev };
				delete next[originDraftKey];
				next[createdId] = {
					messages: [...existingTarget.messages, ...draftThread.messages],
					isTyping: draftThread.isTyping,
				};
				return next;
			});

			if (activeThreadKeyRef.current === originDraftKey) {
				navigateTo('chat', createdId, true);
			}

			return { response: startedSession.response, createdSessionId: createdId };
		} catch (error) {
			console.log(error);
			console.log('error in starting a new session');
			return { response: null, createdSessionId: null };
		}
	};

	const sendToBackend = async (
		targetSessionId: string,
		payload: { text: string }
	): Promise<string | null> => {
		try {
			const response = await fetch(`${BASE}/session/${targetSessionId}/message`, {
				method: 'POST',
				headers: await getAuthHeaders(),
				body: JSON.stringify({ message: payload.text }),
			});

			if (!response.ok) {
				console.log('Backend error, status:', response.status);
				return null;
			}

			const backendResponse = await response.json();
			return backendResponse.response;
		} catch (error) {
			console.log('Error in sending msg to backend', error);
			return null;
		}
	};

	const handleMoodSelect = (mood: Mood) => {
		let initialResponse = 'How can I help you today?';
		if (mood === 'terrible') {
			initialResponse = "Oh no, I'm sorry to hear that. What happened today?";
		} else if (mood === 'great' || mood === 'good') {
			initialResponse = "Glad to hear that! What's on your mind today?";
		} else if (mood === 'alright') {
			initialResponse = 'Hope your day gets better! How can I assist you?';
		}

		setThreadMessages(activeThreadKey, () => [
			{ id: Date.now(), sender: 'sam', text: initialResponse },
		]);
	};

	const handleNewChat = () => {
		if (listening) {
			SpeechRecognition.stopListening();
		}
		saveCurrentSession();
		setInputVal('');
		setDraftKey(`draft-${crypto.randomUUID()}`);
		navigateTo('chat', null);
	};

	const handleBranch = async (index: number) => {
		const msg = messages[index];
		if (!msg || isTyping) return;

		const branchTime = new Date().toISOString();
		const newDraftKey = `draft-${crypto.randomUUID()}`;

		setDraftKey(newDraftKey);
		setInputVal('');
		navigateTo('chat', null);
		setThreadsByKey((prev) => ({
			...prev,
			[newDraftKey]: {
				messages: [{ ...msg, id: Date.now(), timestamp: branchTime }],
				isTyping: msg.sender !== 'sam',
			},
		}));

		if (msg.sender === 'sam') return;

		const [{ response: agentResponse, createdSessionId }] = await Promise.all([
			startSession(newDraftKey, { text: msg.text }),
			waitOneSecond(),
		]);

		const replyTime = new Date().toISOString();
		const resolvedKey = createdSessionId ?? newDraftKey;

		setThreadsByKey((prev) => {
			const current = prev[resolvedKey] ?? { messages: [], isTyping: false };
			return {
				...prev,
				[resolvedKey]: {
					messages: [
						...current.messages,
						{
							id: Date.now() + 1,
							sender: 'sam',
							text: agentResponse ?? CONNECTION_FALLBACK,
							timestamp: replyTime,
						},
					],
					isTyping: false,
				},
			};
		});

		if (createdSessionId) {
			updateSessionLastMessageAt(createdSessionId, replyTime);
		}
	};

	const handleSubmit = async (e: SyntheticEvent<HTMLFormElement>) => {
		e.preventDefault();

		if (isTyping) return;

		const trimmedInput = inputVal.trim();
		if (!trimmedInput) return;

		if (listening) {
			SpeechRecognition.stopListening();
		}

		const originSessionId = sessionId;
		const originKey = originSessionId ?? draftKey;
		const nowIso = new Date().toISOString();

		const userMsg: ChatMessage = {
			id: Date.now(),
			sender: 'user',
			text: trimmedInput,
			timestamp: nowIso,
		};

		setThreadMessages(originKey, (prev) => [...prev, userMsg]);
		updateSessionLastMessageAt(originSessionId, nowIso);

		const userMessagePayload = {
			text: trimmedInput,
			sender: 'user',
			timestamp: nowIso,
		};

		setInputVal('');
		setThreadTyping(originKey, true);

		if (originSessionId) {
			const [agentResponse] = await Promise.all([
				sendToBackend(originSessionId, userMessagePayload),
				waitOneSecond(),
			]);

			const replyIso = new Date().toISOString();
			const agentMsg: ChatMessage = {
				id: Date.now() + 1,
				sender: 'sam',
				text: agentResponse ?? CONNECTION_FALLBACK,
				timestamp: replyIso,
			};

			setThreadsByKey((prev) => {
				const current = prev[originSessionId] ?? { messages: [], isTyping: false };
				return {
					...prev,
					[originSessionId]: {
						messages: [...current.messages, agentMsg],
						isTyping: false,
					},
				};
			});
			updateSessionLastMessageAt(originSessionId, replyIso);
		} else {
			const [{ response: agentResponse, createdSessionId }] = await Promise.all([
				startSession(originKey, userMessagePayload),
				waitOneSecond(),
			]);

			const replyIso = new Date().toISOString();
			const resolvedKey = createdSessionId ?? originKey;
			const agentMsg: ChatMessage = {
				id: Date.now() + 1,
				sender: 'sam',
				text: agentResponse ?? CONNECTION_FALLBACK,
				timestamp: replyIso,
			};

			setThreadsByKey((prev) => {
				const current = prev[resolvedKey] ?? { messages: [], isTyping: false };
				return {
					...prev,
					[resolvedKey]: {
						messages: [...current.messages, agentMsg],
						isTyping: false,
					},
				};
			});

			if (createdSessionId) {
				updateSessionLastMessageAt(createdSessionId, replyIso);
			}
		}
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

	const handleSelectPastChat = async (chatSession: ChatSession) => {
		try {
			const pastChatResponse = await fetch(`${BASE}/session/${chatSession.session_id}`, {
				method: 'POST',
				headers: await getAuthHeaders(),
			});

			if (!pastChatResponse.ok) {
				console.log('failed to load convo history');
				return;
			}

			const pastChats: BackendHistoryItem[] = await pastChatResponse.json();

			const convoHistory = pastChats.map((pastChatHistory: BackendHistoryItem): ChatMessage => ({
				id: crypto.randomUUID(),
				sender: pastChatHistory.role === 'assistant' ? 'sam' : 'user',
				text: pastChatHistory.content,
				timestamp: pastChatHistory.created_at,
			}));

			const lastItem = pastChats[pastChats.length - 1];
			if (lastItem?.created_at) {
				updateSessionLastMessageAt(chatSession.session_id, lastItem.created_at);
			}

			setThreadsByKey((prev) => ({
				...prev,
				[chatSession.session_id]: {
					messages: convoHistory,
					isTyping: prev[chatSession.session_id]?.isTyping ?? false,
				},
			}));
		} catch (error) {
			console.log(error);
			console.log('error in retrieving past chat with a session');
		}

		navigateTo('chat', chatSession.session_id);
	};

	const handleOpenPastChats = () => {
		getAllSessions({ showLoading: sessions.length === 0 });
		navigateTo('pastChats');
	};

	const handleLogout = async () => {
		try {
			const { error } = await supabase.auth.signOut();

			if (error) {
				console.error('Logout failed:', error);
				return;
			}

			setUserId(null);
			setUsername('User');
			setSamName('Sam');
			setSamPFP(null);
			setUserPFP(null);
			setTheme('light');

			for (const key of [
				USERNAME_STORAGE_KEY,
				SAM_NAME_STORAGE_KEY,
				THEME_STORAGE_KEY,
				SAM_PFP_STORAGE_KEY,
				USER_PFP_STORAGE_KEY,
				'empathic_ai_uploaded_sam_pfps',
				'empathic_ai_uploaded_user_pfps',
			]) {
				writeStoredString(key, null);
			}

			setThreadsByKey({});
			setDraftKey(`draft-${crypto.randomUUID()}`);
			setSessions([]);
			setInputVal('');
			navigateTo('login', null, true);
		} catch (error) {
			console.error('Error logging out:', error);
		}
	};

	const saveCurrentSession = () => {
		return;
	};

	const handleDeleteChat = async (sessionIdToDelete: string): Promise<void> => {
		try {
			const deleteResponse = await fetch(`${BASE}/session/${sessionIdToDelete}/delete`, {
				method: 'POST',
				headers: await getAuthHeaders(),
			});

			if (!deleteResponse.ok) {
				console.log('failed to delete session');
				return;
			}
		} catch (error) {
			console.log(error);
			console.log('error in deleting session');
		}

		setSessions((prevSessions) =>
			prevSessions.filter((session) => session.session_id !== sessionIdToDelete)
		);
		setThreadsByKey((prev) => {
			const next = { ...prev };
			delete next[sessionIdToDelete];
			return next;
		});
		if (sessionId === sessionIdToDelete) {
			setDraftKey(`draft-${crypto.randomUUID()}`);
			navigateTo('chat', null, true);
		}
	};

	const displayName = username && username !== 'User' ? username : '';

	return (
		<div className="flex h-dvh w-full bg-[#f6f7f5] dark:bg-slate-900 text-gray-800 dark:text-slate-100 font-sans transition-colors duration-200 antialiased">
			{isAuthCallback ? (
				<AuthCallback
					onLoginSuccess={(loginId, loginSessions, loginUsername, accountSettings) => {
						setUserId(loginId);
						setSessions(loginSessions);
						applyUsername(loginUsername);
						applyAccountSettings(accountSettings);
						void getAllSessions({ showLoading: false });
						navigateTo('chat', null, true);
					}}
				/>
			) : isCheckingAuth ? (
				<div className="flex-1 flex items-center justify-center bg-desk-bg dark:bg-slate-950" />
			) : activeTab === 'login' ? (
				<LoginView
					onBackToChat={() => navigateTo('chat', sessionId)}
					onLoginSuccess={(loginId, loginSessions, loginUsername, accountSettings) => {
						setUserId(loginId);
						setSessions(loginSessions);
						applyUsername(loginUsername);
						applyAccountSettings(accountSettings);
						void getAllSessions({ showLoading: false });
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
							<div className="flex-1 min-h-0 h-full flex flex-col overflow-hidden bg-desk-bg dark:bg-slate-950 px-4 py-6 sm:px-8 sm:py-8">
								<div className="relative mx-auto flex h-full min-h-0 w-full max-w-4xl flex-col">
									<div
										aria-hidden="true"
										className="pointer-events-none absolute inset-x-2 top-2.5 -bottom-2.5 rounded-2xs border border-paper-border bg-paper-alt"
									/>

									<section
										aria-label="Letter conversation"
										className="relative flex flex-1 h-full min-h-0 flex-col justify-between overflow-hidden rounded-2xs border border-paper-border bg-paper-bg shadow-[0_12px_30px_rgba(43,33,24,0.1)]"
									>
										<header className="flex shrink-0 items-start justify-between gap-4 border-b border-[#dfd2bc] dark:border-slate-800 px-6 pt-6 pb-5 sm:px-8">
											<div>
												<p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#7c6d5d] dark:text-slate-400">
													FROM {samName.toUpperCase()}
												</p>
												<h1 className="mt-1 font-serif text-3xl sm:text-4xl font-normal tracking-tight text-ink-primary">
													TO {username.toUpperCase()}
												</h1>
											</div>

											<div
												aria-hidden="true"
												className="flex h-20 w-20 shrink-0 rotate-2 items-center justify-center rounded-2xs border border-[#8fa38c] dark:border-emerald-800 bg-[#f3f6f1] dark:bg-slate-800 p-0.75 text-[#465a45] dark:text-emerald-300 shadow-2xs"
											>
												<div className="flex h-full w-full items-center justify-center border border-dashed border-[#6d826b]/70">
													{samPFP ? (
														<img src={samPFP} alt="" className="h-full w-full object-cover" />
													) : (
														<svg
															viewBox="0 0 24 24"
															fill="none"
															stroke="currentColor"
															strokeWidth="1.75"
															className="h-5 w-5"
														>
															<path d="M6 18C6 11 11 6 18 6c0 7-5 12-12 12Z" />
															<path d="M6 18l6-6" />
														</svg>
													)}
												</div>
											</div>
										</header>

										{messages.length === 0 ? (
											<div className="flex flex-1 min-h-0 flex-col items-center justify-center gap-6 px-6 py-8 text-center">
												<div className="space-y-2">
													<h2 className="font-serif text-2xl sm:text-3xl text-ink-primary">
														{displayName ? `Welcome, ${displayName}` : `Whenever you're ready, ${username || 'friend'}.`}
													</h2>
													<p className="font-serif text-lg sm:text-xl text-ink-secondary">
														How was your day?
													</p>
												</div>
												<InitialMood onSelectMood={handleMoodSelect} />
											</div>
										) : (
											<ChatThread
												messages={messages}
												isTyping={isTyping}
												onBranch={handleBranch}
												canBranch={!isTyping}
												samPFP={samPFP}
												userPFP={userPFP}
												samName={samName}
												username={username}
											/>
										)}

										<div className="shrink-0 border-t border-[#dfd2bc] dark:border-slate-800 px-6 pt-4 pb-6 sm:px-8">
											{listening && (
												<p role="status" className="pb-2 text-xs text-[#7c3528] dark:text-red-400">
													Listening... tap the microphone when you&apos;re done.
												</p>
											)}

											<Input
												value={inputVal}
												onChange={(e) => {
													if (listening) SpeechRecognition.stopListening();
													setInputVal(e.target.value);
												}}
												onSubmit={handleSubmit}
												disabled={false}
												submitDisabled={isTyping}
												placeholder={messages.length === 0 ? 'Write a message...' : 'Write a message...'}
											>
												{browserSupportsSpeechRecognition && (
													<IconButton
														label={listening ? 'Stop voice input' : 'Speak to type'}
														onClick={handleToggleMic}
														disabled={isTyping}
														tone={listening ? 'active' : 'default'}
														className={listening ? 'animate-pulse motion-reduce:animate-none' : ''}
													>
														<MicIcon />
													</IconButton>
												)}
											</Input>
										</div>
									</section>
								</div>
							</div>
						)}
					</main>
				</>
			)}
		</div>
	);
}

export default App;