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

// defined constants for app
const API_BASE_URL = 'http://localhost:8000';
// default msg that is sent in case the backend fails to respond or returns an error
const CONNECTION_FALLBACK = "Pardon? I don't think I understood correctly, can you repeat what you said again?";

const STORAGE_KEYS = {
	username: 'empathic_ai_username',
	theme: 'empathic_ai_theme',
	samName: 'empathic_ai_sam_name',
	samPfp: 'empathic_ai_sam_pfp',
	userPfp: 'empathic_ai_user_pfp',
	uploadedSamPfps: 'empathic_ai_uploaded_sam_pfps',
	uploadedUserPfps: 'empathic_ai_uploaded_user_pfps',
} as const;

type ThreadState = {
	messages: ChatMessage[];
	isTyping: boolean;
};

// helpers for parsing and generating routes, as well as localStorage management

function parseRoute(pathname: string): { tab: ActiveTab; sessionId: string | null } {
	if (pathname === '/chats') return { tab: 'pastChats', sessionId: null };
	if (pathname === '/settings') return { tab: 'settings', sessionId: null };

	if (pathname.startsWith('/c/')) {
		const id = pathname.slice(3).trim();
		if (id) return { tab: 'chat', sessionId: id };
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
	} 
	catch {
		// private browsing or blocked storage can throw here—fail quietly
		return null;
	}
}

function writeStoredString(key: string, value: string | null) {
	try {
		if (value === null) {
			localStorage.removeItem(key);
		} 
		else {
			localStorage.setItem(key, value);
		}
	} catch {
		// ignore quota/storage errors so UI actions don't break
	}
}

function getStoredUsername(): string | null {
	const saved = readStoredString(STORAGE_KEYS.username)?.trim();
	return saved && saved !== 'User' ? saved : null;
}

function createDraftKey(): string {
	return `draft-${crypto.randomUUID()}`;
}

function mapHistoryToMessages(history: BackendHistoryItem[]): ChatMessage[] {
	return history.map((item) => ({
		id: crypto.randomUUID(),
		sender: item.role === 'assistant' ? 'sam' : 'user',
		text: item.content,
		timestamp: item.created_at,
	}));
}

const waitOneSecond = () => new Promise((resolve) => setTimeout(resolve, 1000));

function App() {
	const initialRoute = parseRoute(window.location.pathname);
	const isAuthCallback = window.location.pathname === '/auth/callback';

	// authentication, active tab, and session id
	const [isCheckingAuth, setIsCheckingAuth] = useState(true);
	const [activeTab, setActiveTab] = useState<ActiveTab>(initialRoute.tab);
	const [sessionId, setSessionId] = useState<string | null>(initialRoute.sessionId);
	const [userId, setUserId] = useState<string | null>(null);
	const [sidebarOpen, setSidebarOpen] = useState(false);

	// chat & session state
	const [threadsByKey, setThreadsByKey] = useState<Record<string, ThreadState>>({});
	const [draftKey, setDraftKey] = useState<string>(createDraftKey);
	const [inputVal, setInputVal] = useState<string>('');
	const [sessions, setSessions] = useState<ChatSession[]>([]);
	const [isLoadingSessions, setIsLoadingSessions] = useState(false);

	// customization to be more empathetic
	const [username, setUsername] = useState<string>(() => getStoredUsername() ?? 'User');
	const [theme, setTheme] = useState<Theme>(() =>
		readStoredString(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light'
	);
	const [samPFP, setSamPFP] = useState<string | null>(() => readStoredString(STORAGE_KEYS.samPfp));
	const [userPFP, setUserPFP] = useState<string | null>(() => readStoredString(STORAGE_KEYS.userPfp));
	const [samName, setSamName] = useState<string>(() => readStoredString(STORAGE_KEYS.samName)?.trim() || 'Sam');

	const activeThreadKey = sessionId ?? draftKey;
	const activeThreadKeyRef = useRef(activeThreadKey);
	activeThreadKeyRef.current = activeThreadKey;
	const baseTextRef = useRef('');

	const messages = threadsByKey[activeThreadKey]?.messages ?? [];
	const isTyping = threadsByKey[activeThreadKey]?.isTyping ?? false;

	// helpers for thread or session state
	// update the messages for a thread
	const setThreadMessages = (key: string, updater: (prev: ChatMessage[]) => ChatMessage[]) => {
		setThreadsByKey((prev) => {
			const current = prev[key] ?? { messages: [], isTyping: false };
			return {
				...prev,
				[key]: { ...current, messages: updater(current.messages) },
			};
		});
	};

	// update the typing state for a thread
	const setThreadTyping = (key: string, typing: boolean) => {
		setThreadsByKey((prev) => {
			const current = prev[key] ?? { messages: [], isTyping: false };
			return {
				...prev,
				[key]: { ...current, isTyping: typing },
			};
		});
	};

	// add a reply to a thread, creating the thread if it doesn't exist yet
	const appendReplyToThread = (targetKey: string, replyText: string | null, replyIso: string) => {
		setThreadsByKey((prev) => {
			const current = prev[targetKey] ?? { messages: [], isTyping: false };
			return {
				...prev,
				[targetKey]: {
					messages: [
						...current.messages,
						{
							id: Date.now() + 1,
							sender: 'sam',
							text: replyText ?? CONNECTION_FALLBACK,
							timestamp: replyIso,
						},
					],
					isTyping: false,
				},
			};
		});
	};

	const updateSessionLastMessageAt = (targetSessionId: string | null, isoTimestamp: string) => {
		if (!targetSessionId) return;
		setSessions((prev) =>
			prev.map((s) => (s.session_id === targetSessionId ? { ...s, last_message_at: isoTimestamp } : s))
		);
	};

	// navigate to a different page
	const navigateTo = (tab: ActiveTab, nextSessionId: string | null = null, replace = false) => {
		setActiveTab(tab);
		setSessionId(nextSessionId);

		const nextPath = getPathForRoute(tab, nextSessionId);
		if (window.location.pathname !== nextPath) {
			if (replace) {
				window.history.replaceState({}, '', nextPath);
			} 
			else {
				window.history.pushState({}, '', nextPath);
			}
		}
	};

	// customization and account settings

	const applyUsername = (nextName?: string | null) => {
		const cleaned = nextName?.trim();
		if (cleaned) {
			setUsername(cleaned);
			writeStoredString(STORAGE_KEYS.username, cleaned);
		}
	};

	// apply account settings from the backend to the local state and storage
	const applyAccountSettings = (data?: AccountSettingsPayload | null) => {
		if (!data) return;

		if (typeof data.sam_name === 'string' && data.sam_name.trim()) {
			const cleanedSam = data.sam_name.trim();
			setSamName(cleanedSam);
			writeStoredString(STORAGE_KEYS.samName, cleanedSam);
		}

		if (typeof data.profile_picture === 'string') {
			setUserPFP(data.profile_picture || null);
			writeStoredString(STORAGE_KEYS.userPfp, null);
		}

		if (typeof data.sam_profile_picture === 'string') {
			setSamPFP(data.sam_profile_picture || null);
			writeStoredString(STORAGE_KEYS.samPfp, null);
		}

		if (typeof data.dark_mode === 'boolean') {
			const nextTheme: Theme = data.dark_mode ? 'dark' : 'light';
			setTheme(nextTheme);
			writeStoredString(STORAGE_KEYS.theme, nextTheme);
		}
	};

	// write to localStorage and update state for PFPs and Sam's name
	const handleSelectSamPFP = (src: string | null) => {
		setSamPFP(src);
		writeStoredString(STORAGE_KEYS.samPfp, null);
	};

	const handleSelectUserPFP = (src: string | null) => {
		setUserPFP(src);
		writeStoredString(STORAGE_KEYS.userPfp, null);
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

	useEffect(() => {
		document.documentElement.classList.toggle('dark', theme === 'dark');
	}, [theme]);

	// voice input

	const {
		transcript,
		listening,
		resetTranscript,
		browserSupportsSpeechRecognition,
	} = useSpeechRecognition();

	// update the input value with the transcript when listening is active
	useEffect(() => {
		if (!listening) return;
		setInputVal(`${baseTextRef.current}${transcript}`);
	}, [transcript, listening]);

	// start/stop listening and reset the transcript when starting a new session
	const handleToggleMic = () => {
		if (listening) {
			SpeechRecognition.stopListening();
			return;
		}

		const trimmedBase = inputVal.trim();
		baseTextRef.current = trimmedBase ? `${trimmedBase} ` : '';
		resetTranscript();
		SpeechRecognition.startListening({
			continuous: true,
			language: 'en-US',
		});
	};

	// backend and auth calls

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

	// retrieve account settings from the backend and apply them to local state
	const syncSettingsFromBackend = async (authHeaders?: Record<string, string>) => {
		try {
			const headers = authHeaders ?? (await getAuthHeaders());
			const res = await fetch(`${API_BASE_URL}/account/get_settings`, {
				method: 'GET',
				headers,
			});
			if (!res.ok) return;
			const data: AccountSettingsPayload = await res.json();
			applyAccountSettings(data);
		} 
		catch (error) {
			console.log('Error syncing account settings:', error);
		}
	};

	// fetch the message history for a given session from the backend
	const fetchSessionHistory = async (
		targetSessionId: string,
		headers?: Record<string, string>
	): Promise<BackendHistoryItem[] | null> => {
		try {
			const resolvedHeaders = headers ?? (await getAuthHeaders());
			const res = await fetch(`${API_BASE_URL}/session/${targetSessionId}`, {
				method: 'POST',
				headers: resolvedHeaders,
			});
			if (!res.ok) return null;
			return (await res.json()) as BackendHistoryItem[];
		} 
		catch {
			return null;
		}
	};

	// get all sessions for the current user from the backend and update local state
	const getAllSessions = async (
		{ showLoading = true }: { showLoading?: boolean } = {},
		authHeaders?: Record<string, string>
	): Promise<void> => {
		if (showLoading) setIsLoadingSessions(true);

		try {
			const headers = authHeaders ?? (await getAuthHeaders());
			const sessionsResponse = await fetch(`${API_BASE_URL}/session/get_sessions`, {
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

			if (showLoading) setIsLoadingSessions(false);

			// fill missing timestamps in the background without blocking the list
			await Promise.allSettled(
				incoming.map(async (session) => {
					const history = await fetchSessionHistory(session.session_id, headers);
					const latestCreatedAt = history?.[history.length - 1]?.created_at ?? null;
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
		} 
		catch (error) {
			console.log(error);
			console.log('error in retrieving all sessions');
		} 
		finally {
			if (showLoading) setIsLoadingSessions(false);
		}
	};

	const startSession = async (
		originDraftKey: string,
		payload: { text: string }
	): Promise<{ response: string | null; createdSessionId: string | null }> => {
		try {
			const startSessionResponse = await fetch(`${API_BASE_URL}/session/`, {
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

			// move messages from the temporary draft key over to the new backend session ID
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
		} 
		catch (error) {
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
			const response = await fetch(`${API_BASE_URL}/session/${targetSessionId}/message`, {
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
		} 
		catch (error) {
			console.log('Error in sending msg to backend', error);
			return null;
		}
	};

	// send messages to the backend and append the reply to the thread, creating a new session if necessary
	const sendMessageAndAppendReply = async ({
		originSessionId,
		originKey,
		payload,
	}: {
		originSessionId: string | null;
		originKey: string;
		payload: { text: string; sender?: string; timestamp?: string };
	}) => {
		if (originSessionId) {
			const [agentResponse] = await Promise.all([
				sendToBackend(originSessionId, payload),
				waitOneSecond(),
			]);

			const replyIso = new Date().toISOString();
			appendReplyToThread(originSessionId, agentResponse, replyIso);
			updateSessionLastMessageAt(originSessionId, replyIso);
			return;
		}

		const [{ response: agentResponse, createdSessionId }] = await Promise.all([
			startSession(originKey, payload),
			waitOneSecond(),
		]);

		const replyIso = new Date().toISOString();
		const resolvedKey = createdSessionId ?? originKey;
		appendReplyToThread(resolvedKey, agentResponse, replyIso);

		if (createdSessionId) {
			updateSessionLastMessageAt(createdSessionId, replyIso);
		}
	};

	// auth and session restoration
	// used so that the app can restore the user's session and state when they refresh the page or return to the app
	// will not return to login state everytime

	useEffect(() => {
		if (isAuthCallback) {
			setIsCheckingAuth(false);
			return;
		}

		let isMounted = true;
		// get the username from localStorage or from the Supabase user metadata and apply it to state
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
					} 
					else {
						navigateTo('chat', null, true);
					}
				} 
				catch (error) {
					console.error('Failed to restore active chat:', error);
				}
			}
		};

		restoreSession();

		// listen for popstate events to handle browser back/forward navigation and update the active tab and session ID accordingly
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
			} 
			else if (event === 'SIGNED_IN' && isMounted) {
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

	// initial mood selection and new chat creation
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
		// stop listening when the user creates a new chat
		if (listening) SpeechRecognition.stopListening();
		setInputVal('');
		setDraftKey(createDraftKey());
		navigateTo('chat', null);
	};

	// branching off to a new chat from a msg
	const handleBranch = async (index: number) => {
		const msg = messages[index];
		if (!msg || isTyping) return;

		const branchTime = new Date().toISOString();
		const newDraftKey = createDraftKey();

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

		// branching off sam's message starts a fresh chat without auto-sending
		if (msg.sender === 'sam') return;

		await sendMessageAndAppendReply({
			originSessionId: null,
			originKey: newDraftKey,
			payload: { text: msg.text },
		});
	};

	const handleSubmit = async (e: SyntheticEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (isTyping) return;

		const trimmedInput = inputVal.trim();
		if (!trimmedInput) return;

		if (listening) SpeechRecognition.stopListening();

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
		setInputVal('');
		setThreadTyping(originKey, true);

		await sendMessageAndAppendReply({
			originSessionId,
			originKey,
			payload: {
				text: trimmedInput,
				sender: 'user',
				timestamp: nowIso,
			},
		});
	};

	const handleSelectPastChat = async (chatSession: ChatSession) => {
		try {
			const pastChats = await fetchSessionHistory(chatSession.session_id);
			if (!pastChats) {
				console.log('failed to load convo history');
				return;
			}

			const lastItem = pastChats[pastChats.length - 1];
			if (lastItem?.created_at) {
				updateSessionLastMessageAt(chatSession.session_id, lastItem.created_at);
			}

			setThreadsByKey((prev) => ({
				...prev,
				[chatSession.session_id]: {
					messages: mapHistoryToMessages(pastChats),
					isTyping: prev[chatSession.session_id]?.isTyping ?? false,
				},
			}));
		} 
		catch (error) {
			console.log(error);
			console.log('error in retrieving past chat with a session');
		}

		navigateTo('chat', chatSession.session_id);
	};

	const handleOpenPastChats = () => {
		getAllSessions({ showLoading: sessions.length === 0 });
		navigateTo('pastChats');
	};

	const handleDeleteChat = async (sessionIdToDelete: string): Promise<void> => {
		try {
			const deleteResponse = await fetch(`${API_BASE_URL}/session/${sessionIdToDelete}/delete`, {
				method: 'POST',
				headers: await getAuthHeaders(),
			});

			if (!deleteResponse.ok) {
				console.log('failed to delete session');
				return;
			}
		} 
		catch (error) {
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
			setDraftKey(createDraftKey());
			navigateTo('chat', null, true);
		}
	};

	const handleLogout = async () => {
		try {
			const { error } = await supabase.auth.signOut();
			if (error) {
				console.error('Logout failed:', error);
				return;
			}
			// clear all user-related state and localStorage on logout
			setUserId(null);
			setUsername('User');
			setSamName('Sam');
			setSamPFP(null);
			setUserPFP(null);
			setTheme('light');

			for (const key of Object.values(STORAGE_KEYS)) {
				writeStoredString(key, null);
			}

			// clear chat state and navigate to login
			setThreadsByKey({});
			setDraftKey(createDraftKey());
			setSessions([]);
			setInputVal('');
			navigateTo('login', null, true);
		} 
		catch (error) {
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
						{/* mobile top bar */}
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
									{/* paper effect */}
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

											{/* stamp like portion to show sam's pfp */}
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
												<p role="status" className="pb-2 text-xs text-icon-primary dark:text-red-400">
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
												placeholder="Write a message..."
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