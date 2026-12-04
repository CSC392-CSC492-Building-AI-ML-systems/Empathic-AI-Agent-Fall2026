import type { Session, User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabaseClient';
import type { AccountSettingsPayload } from '../components/views/AuthCallback';

// constants used for auth endpoints and password rules
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;
export const AUTH_CALLBACK_URL = '[https://www.empathic-sam.ca/auth/callback](https://www.empathic-sam.ca/auth/callback)';
export const MAX_PASSWORD_ATTEMPTS = 5;
export const TYPING_DELAY_MS = 1000;

// regex checks for username, email, and password
export const USERNAME_REGEX = /^\w+$/;
export const EMAIL_REGEX =
	/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
export const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^a-zA-Z0-9]).+$/;

// check if an account with this email already exists in the backend
export async function checkAccountExists(userEmail: string): Promise<boolean> {
	try {
		const res = await fetch(`${API_BASE_URL}/account/verify_email`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
			},
			body: JSON.stringify({ email: userEmail }),
		});
		if (!res.ok) return false;
		const data: { verified?: boolean } = await res.json();
		return Boolean(data.verified);
	} catch (err) {
		console.error('error in checking if account exists:', err);
		return false;
	}
}

// return an error message if signup password is weak, or null when valid
export function validSignupPassword(value: string): string | null {
	if (value.length < 8) {
		return 'Your password needs at least 8 characters!';
	}
	if (!STRONG_PASSWORD_REGEX.test(value)) {
		return 'Try to use at least one uppercase, one lowercase, one number, and one special character!';
	}
	return null;
}

export function extractUserName(
    user: User | null | undefined,
    fallbackName: string | null = null,
    settings?: AccountSettingsPayload,
): string {
    const metadata = user?.user_metadata;
    const candidates = [
        settings?.username,
        settings?.username,
        metadata?.name,
        metadata?.username,
        metadata?.full_name,
        fallbackName,
    ];

    for (const candidate of candidates) {
        if (typeof candidate !== 'string') continue;
        const name = candidate.trim();
        if (name && name !== 'User') return name;
    }

    return 'User';
}

// pull saved settings from the backend once we have a session token
export async function fetchSavedSettings(
	session: Session | null | undefined
): Promise<AccountSettingsPayload | undefined> {
	if (!session?.access_token) return undefined;

	try {
		const res = await fetch(`${API_BASE_URL}/account/get_settings`, {
			method: 'GET',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${session.access_token}`,
			},
		});
		if (!res.ok) return undefined;
		return await res.json();
	} catch (err) {
		console.error('Failed to load saved account settings:', err);
		return undefined;
	}
}

// log into account with supabase and return data if it worked, otherwise null
export async function loginWithPassword(userEmail: string, pwd: string) {
	try {
		const { data, error: authError } = await supabase.auth.signInWithPassword({
			email: userEmail,
			password: pwd,
		});

		if (authError) {
			console.error('Login error:', authError.message);
			return null;
		}

		return data;
	} catch (error) {
		console.error('Error logging in:', error);
		return null;
	}
}

// create an account with supabase and return data if it worked, otherwise null
export async function createAccount(name: string, userEmail: string, pwd: string) {
	try {
		const { data, error: signUpError } = await supabase.auth.signUp({
			email: userEmail,
			password: pwd,
			options: {
				data: { name },
				emailRedirectTo: AUTH_CALLBACK_URL,
			},
		});

		if (signUpError) {
			console.error('error in creating an account:', signUpError.message);
			return null;
		}

		return data;
	} catch (error) {
		console.error('Error creating account:', error);
		return null;
	}
}