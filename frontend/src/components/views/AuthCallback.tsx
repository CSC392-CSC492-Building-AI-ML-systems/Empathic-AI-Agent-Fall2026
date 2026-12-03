import { useEffect, useState } from 'react';
import { supabase } from '../../lib/supabaseClient';
import { API_BASE_URL } from '../../services/sessionApi';
import type { ChatSession } from '../../types/chat';

export interface AccountSettingsPayload {
    username?: string | null;
    sam_name?: string | null;
    profile_picture?: string | null;
    sam_profile_picture?: string | null;
    dark_mode?: boolean | null;
}

interface AuthCallbackProps {
    onLoginSuccess: (
        userId: string,
        sessions: ChatSession[],
        username?: string,
        accountSettings?: AccountSettingsPayload
    ) => void;
}

export function AuthCallback({ onLoginSuccess }: AuthCallbackProps) {
    const [message, setMessage] = useState('Verifying your email...');

    useEffect(() => {
        let isMounted = true;

        const completeAuthentication = async () => {
            try {
                const { data, error } = await supabase.auth.getSession();

                if (error) throw error;

                const session = data.session;

                if (!session) {
                    if (isMounted) setMessage('Verification failed. Please try again.');
                    return;
                }

                const baseUrl = API_BASE_URL.replace(/\/$/, '');
                let accountSettings: AccountSettingsPayload | undefined;

                try {
                    const settingsRes = await fetch(`${baseUrl}/account/get_settings`, {
                        method: 'GET',
                        headers: {
                            'Content-Type': 'application/json',
                            'Authorization': `Bearer ${session.access_token}`,
                        },
                    });
                    if (settingsRes.ok) {
                        accountSettings = await settingsRes.json();
                    }
                } catch (settingsErr) {
                    console.error('Failed to fetch account settings on callback:', settingsErr);
                }

                const resolvedUsername =
                    accountSettings?.username ||
                    session.user.user_metadata?.username ||
                    session.user.user_metadata?.full_name ||
                    session.user.email?.split('@')[0];

                if (isMounted) {
                    onLoginSuccess(session.user.id, [], resolvedUsername, accountSettings);
                }
            } catch (error) {
                console.error('Authentication callback error:', error);
                if (isMounted) setMessage('Something went wrong verifying your email.');
            }
        };

        completeAuthentication();

        return () => {
            isMounted = false;
        };
    }, [onLoginSuccess]);

    return (
        <div className="flex flex-col items-center justify-center h-full">
            <p className="text-gray-600">{message}</p>
        </div>
    );
}