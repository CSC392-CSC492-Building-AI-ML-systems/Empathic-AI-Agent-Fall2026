import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import {
	fetchSessionHistory,
	fetchAllSessions,
	requestStartSession,
	requestSendMessage,
	requestDeleteSession,
	type AuthHeaders,
} from '../services/sessionApi';
import { createDraftKey } from '../lib/storage';
import type { ActiveTab, BackendHistoryItem, ChatMessage, ChatSession, Mood } from '../types/chat';

// fallback reply when the backend is unreachable or returns an empty response
const CONNECTION_FALLBACK = "Pardon? I don't think I understood correctly, can you repeat what you said again?";
const SESSIONS_DEDUPE_WINDOW_MS = 3000;

const MOOD_PROMPTS: Record<Mood, string> = {
	terrible: "Oh no, I'm sorry to hear that. What happened today?",
	great: "Glad to hear that! What's on your mind today?",
	good: "Glad to hear that! What's on your mind today?",
	alright: 'Hope your day gets better! How can I assist you?',
};

type ThreadState = {
	messages: ChatMessage[];
	isTyping: boolean;
};

interface UseChatThreadsParams {
	sessionId: string | null;
	inputVal: string;
	setInputVal: (val: string) => void;
	stopVoiceInput: () => void;
	navigateTo: (tab: ActiveTab, nextSessionId?: string | null, replace?: boolean) => void;
	onUnverifiedSession: () => void;
}

// convert backend rows into frontend chat messages
export function mapHistoryToMessages(history: BackendHistoryItem[]): ChatMessage[] {
	return history.map((item) => ({
		id: crypto.randomUUID(),
		sender: item.role === 'assistant' ? 'sam' : 'user',
		text: item.content,
		timestamp: item.created_at,
	}));
}

// small delay so sam's reply feels natural instead of snapping in
const waitOneSecond = () => new Promise((resolve) => setTimeout(resolve, 1000));

// manages chat threads, draft chats, past sessions list, and message sending/branching
export function useChatThreads({
	sessionId,
	inputVal,
	setInputVal,
	stopVoiceInput,
	navigateTo,
	onUnverifiedSession,
}: UseChatThreadsParams) {
	const [threadsByKey, setThreadsByKey] = useState<Record<string, ThreadState>>({});
	const [draftKey, setDraftKey] = useState<string>(createDraftKey);
	const [sessions, setSessions] = useState<ChatSession[]>([]);
	const [isLoadingSessions, setIsLoadingSessions] = useState(false);

	const activeThreadKey = sessionId ?? draftKey;
	// keep ref synced in an effect so async session creation can check the active thread safely
	const activeThreadKeyRef = useRef(activeThreadKey);
	useEffect(() => {
		activeThreadKeyRef.current = activeThreadKey;
	}, [activeThreadKey]);

	// prevent duplicate /session/get_sessions requests from firing simultaneously or back-to-back
	const inflightSessionsRef = useRef<Promise<void> | null>(null);
	const lastSessionsFetchAtRef = useRef<number | null>(null);

	const messages = threadsByKey[activeThreadKey]?.messages ?? [];
	const isTyping = threadsByKey[activeThreadKey]?.isTyping ?? false;

	const setThreadMessages = (key: string, updater: (prev: ChatMessage[]) => ChatMessage[]) => {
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

	// keep the newer timestamp between backend and local state so session ordering doesn't jump back
	const getAllSessions = useCallback(
		async (
			{ showLoading = true, force = false }: { showLoading?: boolean; force?: boolean } = {},
			authHeaders?: AuthHeaders
		): Promise<void> => {
			const now = Date.now();
			if (
				!force &&
				lastSessionsFetchAtRef.current !== null &&
				now - lastSessionsFetchAtRef.current < SESSIONS_DEDUPE_WINDOW_MS
			) {
				return;
			}

			if (inflightSessionsRef.current) {
				return inflightSessionsRef.current;
			}

			const runFetch = async () => {
				if (showLoading) setIsLoadingSessions(true);

				try {
					const incoming = await fetchAllSessions(authHeaders);
					if (!incoming) return;

					lastSessionsFetchAtRef.current = Date.now();

					setSessions((prev) => {
						const prevById = new Map(prev.map((item) => [item.session_id, item]));
						return incoming.map((item) => {
							const existing = prevById.get(item.session_id);
							const incomingTime = item.last_message_at ? Date.parse(item.last_message_at) : NaN;
							const existingTime = existing?.last_message_at ? Date.parse(existing.last_message_at) : NaN;

							const resolvedLastMessageAt =
								!Number.isNaN(incomingTime) && !Number.isNaN(existingTime)
									? incomingTime >= existingTime
										? item.last_message_at
										: existing?.last_message_at
									: item.last_message_at ?? existing?.last_message_at ?? null;

							return {
								...item,
								last_message_at: resolvedLastMessageAt,
							};
						});
					});
				} finally {
					if (showLoading) setIsLoadingSessions(false);
					inflightSessionsRef.current = null;
				}
			};

			const promise = runFetch();
			inflightSessionsRef.current = promise;
			return promise;
		},
		[]
	);

	const startSession = async (
		originDraftKey: string,
		payload: { text: string }
	): Promise<{ response: string | null; createdSessionId: string | null }> => {
		const startedSession = await requestStartSession(payload);
		if (!startedSession) return { response: null, createdSessionId: null };

		if (startedSession.session_id === 'ERROR: unverified cookie') {
			onUnverifiedSession();
			return { response: null, createdSessionId: null };
		}

		const createdId = startedSession.session_id;
		if (!createdId) return { response: startedSession.response ?? null, createdSessionId: null };

		const nowIso = new Date().toISOString();

		// add the newly created session immediately with a valid timestamp so PastChatsView displays today's date
		setSessions((prev) => {
			if (prev.some((s) => s.session_id === createdId)) return prev;
			return [
				{
					session_id: createdId,
					session_name: payload.text.slice(0, 60) || 'New conversation',
					last_message_at: nowIso,
				},
				...prev,
			];
		});

		// carry messages over from the temporary draft key to the real session id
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

		return { response: startedSession.response ?? null, createdSessionId: createdId };
	};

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
				requestSendMessage(originSessionId, payload),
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

	const handleMoodSelect = (mood: Mood) => {
		setThreadMessages(activeThreadKey, () => [
			{ id: Date.now(), sender: 'sam', text: MOOD_PROMPTS[mood] ?? 'How can I help you today?' },
		]);
	};

	const handleNewChat = () => {
		stopVoiceInput();
		setInputVal('');
		setDraftKey(createDraftKey());
		navigateTo('chat', null);
	};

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

		stopVoiceInput();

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
			payload: { text: trimmedInput, sender: 'user', timestamp: nowIso },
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
		} catch (error) {
			console.log(error);
			console.log('error in retrieving past chat with a session');
		}

		navigateTo('chat', chatSession.session_id);
	};

	const handleOpenPastChats = () => {
		void getAllSessions({ showLoading: sessions.length === 0, force: true });
		navigateTo('pastChats');
	};

	const handleDeleteChat = async (sessionIdToDelete: string): Promise<void> => {
		await requestDeleteSession(sessionIdToDelete);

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

	const resetChatState = useCallback(() => {
		setThreadsByKey({});
		setDraftKey(createDraftKey());
		setSessions([]);
		inflightSessionsRef.current = null;
		lastSessionsFetchAtRef.current = null;
	}, []);

	return {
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
	};
}