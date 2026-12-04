import { supabase } from '../lib/supabaseClient';
import type { AccountSettingsPayload } from '../components/views/AuthCallback';
import type { BackendHistoryItem, ChatSession } from '../types/chat';

// backend base url for session and account endpoints
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

export type AuthHeaders = Record<string, string>;

// grab the current supabase bearer token so protected backend routes accept the request
export async function getAuthHeaders(): Promise<AuthHeaders> {
	const { data, error } = await supabase.auth.getSession();

	if (error || !data.session) {
		throw new Error('No authenticated Supabase session');
	}

	return {
		'Content-Type': 'application/json',
		'Authorization': `Bearer ${data.session.access_token}`,
	};
}

// pull saved settings (sam name, pfps, dark mode) from the backend
export async function fetchAccountSettings(
	authHeaders?: AuthHeaders
): Promise<AccountSettingsPayload | null> {
	try {
		const headers = authHeaders ?? (await getAuthHeaders());
		const res = await fetch(`${API_BASE_URL}/account/get_settings`, {
			method: 'GET',
			headers,
		});
		if (!res.ok) return null;
		return (await res.json()) as AccountSettingsPayload;
	} catch (error) {
		console.log('Error syncing account settings:', error);
		return null;
	}
}

// load past messages for one chat session
export async function fetchSessionHistory(
	targetSessionId: string,
	headers?: AuthHeaders
): Promise<BackendHistoryItem[] | null> {
	try {
		const resolvedHeaders = headers ?? (await getAuthHeaders());
		const res = await fetch(`${API_BASE_URL}/session/${targetSessionId}`, {
			method: 'POST',
			headers: resolvedHeaders,
		});
		if (!res.ok) return null;
		return (await res.json()) as BackendHistoryItem[];
	} catch {
		return null;
	}
}

// fetch all chat sessions for the past chats view
export async function fetchAllSessions(authHeaders?: AuthHeaders): Promise<ChatSession[] | null> {
	try {
		const headers = authHeaders ?? (await getAuthHeaders());
		const sessionsResponse = await fetch(`${API_BASE_URL}/session/get_sessions`, {
			method: 'GET',
			headers,
		});

		if (!sessionsResponse.ok) {
			console.log('failed to retrieve all sessions');
			return null;
		}

		const allSessions = await sessionsResponse.json();
		return (allSessions.sessions ?? []) as ChatSession[];
	} catch (error) {
		console.log(error);
		console.log('error in retrieving all sessions');
		return null;
	}
}

// start a brand-new backend session with the first message
export async function requestStartSession(
	payload: { text: string }
): Promise<{ session_id?: string; response?: string | null } | null> {
	try {
		const startSessionResponse = await fetch(`${API_BASE_URL}/session/`, {
			method: 'POST',
			headers: await getAuthHeaders(),
			body: JSON.stringify({ message: payload.text }),
		});

		if (!startSessionResponse.ok) {
			console.log('failed to create session, status:', startSessionResponse.status);
			return null;
		}

		return await startSessionResponse.json();
	} catch (error) {
		console.log(error);
		console.log('error in starting a new session');
		return null;
	}
}

// send a follow-up message inside an existing session
export async function requestSendMessage(
	targetSessionId: string,
	payload: { text: string }
): Promise<string | null> {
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
		return backendResponse.response ?? null;
	} catch (error) {
		console.log('Error in sending msg to backend', error);
		return null;
	}
}

// delete a past chat session on the backend
export async function requestDeleteSession(sessionIdToDelete: string): Promise<boolean> {
	try {
		const deleteResponse = await fetch(`${API_BASE_URL}/session/${sessionIdToDelete}/delete`, {
			method: 'POST',
			headers: await getAuthHeaders(),
		});

		if (!deleteResponse.ok) {
			console.log('failed to delete session');
			return false;
		}

		return true;
	} catch (error) {
		console.log(error);
		console.log('error in deleting session');
		return false;
	}
}