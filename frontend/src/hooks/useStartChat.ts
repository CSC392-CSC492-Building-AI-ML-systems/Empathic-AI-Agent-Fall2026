import { useState, type SyntheticEvent } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
	EMAIL_REGEX,
	MAX_PASSWORD_ATTEMPTS,
	TYPING_DELAY_MS,
	USERNAME_REGEX,
	checkAccountExists,
	createAccount,
	extractUserName,
	fetchSavedSettings,
	loginWithPassword,
	validSignupPassword,
} from '../services/authApi';
import type { AccountSettingsPayload } from '../components/views/AuthCallback';
import type { ChatMessage, ChatSession, LoginOrSignup, LoginStatus } from '../types/chat';

// initial msg from sam
export const GREETING = "Hi, I'm Sam. would you like to login or create an account?";

interface UseStartChatParams {
	onLoginSuccess: (
		userId: string,
		sessions: ChatSession[],
		username?: string,
		accountSettings?: AccountSettingsPayload
	) => void;
}

// reusable helper for each msg added to the onboarding chat thread
function createChatMessage(sender: string, text: string): ChatMessage {
	return {
		id: crypto.randomUUID(),
		sender,
		text,
		timestamp: new Date().toISOString(),
	};
}

// small pause so sam feels like they're thinking before replying
function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

// drives the chat-style login and signup flow step by step
export function useStartChat({ onLoginSuccess }: UseStartChatParams) {
	const [messages, setMessages] = useState<ChatMessage[]>(() => [
		createChatMessage('sam', GREETING),
	]);
	const [inputVal, setInputVal] = useState('');
	const [error, setError] = useState('');

	const [status, setStatus] = useState<LoginStatus>('');
	const [loginOrSignup, setLoginOrSignup] = useState<LoginOrSignup>('');

	const [username, setUsername] = useState('');
	const [pendingName, setPendingName] = useState('');

	const [email, setEmail] = useState('');
	const [password, setPassword] = useState('');
	const [showPassword, setShowPassword] = useState(false);
	const [passwordAttempts, setPasswordAttempts] = useState(0);

	// tracks typing dots and blocks input while sam is responding
	const [isTyping, setIsTyping] = useState(false);
	const [, setUserId] = useState('');

	const isWaitingForConfirmation = status === 'confirmName' || status === 'confirmEmail';
	const isSignupOrLogin = status === '' && !isWaitingForConfirmation;
	const isPasswordField = status === 'password' || status === 'confirmPassword';

	// add the user's message to the chat thread
	const userMsg = async (text: string) => {
		const sender = username !== '' ? username : 'user';
		setMessages((prev) => [...prev, createChatMessage(sender, text)]);
	};

	// add sam's message after a short pause to mimic thinking
	const agentMsg = async (text: string) => {
		setInputVal('');
		setIsTyping(true);
		await wait(TYPING_DELAY_MS);
		setIsTyping(false);
		setMessages((prev) => [...prev, createChatMessage('sam', text)]);
	};

	// wipe all form/auth state back to square one
	const resetAllFields = () => {
		setUsername('');
		setPendingName('');
		setEmail('');
		setPassword('');
		setShowPassword(false);
		setPasswordAttempts(0);
		setUserId('');
		setMessages([]);
		setInputVal('');
		setStatus('');
		setError('');
		setLoginOrSignup('');
	};

	// finish login/signup, sync saved settings, and notify parent
	const completeAuthentication = async (
		authenticatedUser: User,
		session: Session,
		successMessage: string
	) => {
		const resolvedName = extractUserName(authenticatedUser, username);
		const accountSettings = await fetchSavedSettings(session);

		setUsername(resolvedName);
		setUserId(authenticatedUser.id);

		await agentMsg(successMessage);
		setStatus('done');

		onLoginSuccess(authenticatedUser.id, [], resolvedName, accountSettings);
	};

	// validate username -> move to name confirmation or show error above input
	const submitNameStep = async (trimmedInput: string) => {
		if (!USERNAME_REGEX.test(trimmedInput)) {
			setError(
				'Sorry, your username must be one word and should not contain any special characters. Please try again'
			);
			return;
		}

		setError('');
		setPendingName(trimmedInput);
		await userMsg(trimmedInput);
		await agentMsg(`I will call you ${trimmedInput} from now on. Is that okay with you?`);
		setStatus('confirmName');
	};

	// validate email -> redirect to login if account exists during signup, else ask for password
	const submitEmailStep = async (trimmedInput: string) => {
		if (!EMAIL_REGEX.test(trimmedInput)) {
			setError('Sorry, the format of your email is incorrect. Please try again');
			return;
		}

		setError('');
		setEmail(trimmedInput);
		await userMsg(trimmedInput);

		if (loginOrSignup === 'signup') {
			const accountExists = await checkAccountExists(trimmedInput);
			// already has an account -> switch flow to login so they don't hit duplicate signup issues
			if (accountExists) {
				setLoginOrSignup('login');
				setPasswordAttempts(0);
				await agentMsg(
					"Looks like you already have an account with that email! Let's log you in instead."
				);
				await agentMsg('Please enter your password so I can help you login.');
				setStatus('password');
				return;
			}
		}

		await agentMsg('Thanks for sharing your email with me!');

		if (loginOrSignup === 'login') {
			await agentMsg('Okay :) Please enter in your password so I can help you login');
		} else if (loginOrSignup === 'signup') {
			await agentMsg('Got it! Now please choose a password that is at least 8 characters');
		}

		setStatus('password');
	};

	// validate signup password -> move to confirm password step
	const submitSignupPasswordStep = async (trimmedInput: string) => {
		const validationError = validSignupPassword(trimmedInput);
		if (validationError) {
			setError(validationError);
			return;
		}

		setError('');
		setShowPassword(false);
		setPassword(trimmedInput);
		setStatus('confirmPassword');
		await agentMsg(
			'Please enter in your password again to double check that you entered it correctly!'
		);
	};

	// verify login password -> log in or bump attempt count (resetting after too many tries)
	const submitLoginPasswordStep = async (trimmedInput: string) => {
		if (passwordAttempts + 1 >= MAX_PASSWORD_ATTEMPTS) {
			await agentMsg(
				'you have tried too many times, disabling and bringing you back to the start now'
			);
			resetAllFields();
			await agentMsg(GREETING);
			return;
		}

		const loginData = await loginWithPassword(email, trimmedInput);
		if (!loginData?.user || !loginData.session) {
			setShowPassword(false);
			await agentMsg(
				"Hey, I think you entered the wrong password, or your account doesn't exist. Please try again!"
			);
			setPasswordAttempts((prev) => prev + 1);
			return;
		}

		await completeAuthentication(
			loginData.user,
			loginData.session,
			'Ok :D I have all the info I need now. You are all logged in now!'
		);
	};

	// confirm signup password -> create supabase account and handle email verification vs immediate login
	const submitConfirmPasswordStep = async (trimmedInput: string) => {
		if (trimmedInput !== password) {
			await agentMsg("Sorry, your passwords don't match. Please try again!");
			await agentMsg('Please choose a password that is at least 8 characters');
			setStatus('password');
			return;
		}

		setPassword(trimmedInput);
		const signupData = await createAccount(username, email, trimmedInput);

		if (!signupData?.user) {
			await agentMsg(
				'Hmm, something went wrong creating your account. Please try a different password or try again later.'
			);
			return;
		}

		// no session yet means email confirmation link is required first
		if (!signupData.session) {
			await agentMsg(
				"I've sent you a verification email! Please check your inbox and click the link to finish creating your account."
			);
			setStatus('awaitingVerification');
			return;
		}

		await completeAuthentication(
			signupData.user,
			signupData.session,
			`Ok :D I have all the info I need now. It was a pleasure to meet you ${username}!`
		);
	};

	const handleSubmit = async (e: SyntheticEvent<HTMLFormElement>) => {
		e.preventDefault();
		if (isTyping) return;

		const trimmedInput = inputVal.trim();
		if (!trimmedInput) return;

		switch (status) {
			case 'name':
				await submitNameStep(trimmedInput);
				break;
			case 'email':
				await submitEmailStep(trimmedInput);
				break;
			case 'password':
				if (loginOrSignup === 'signup') {
					await submitSignupPasswordStep(trimmedInput);
				} else if (loginOrSignup === 'login') {
					await submitLoginPasswordStep(trimmedInput);
				}
				break;
			case 'confirmPassword':
				await submitConfirmPasswordStep(trimmedInput);
				break;
			default:
				await agentMsg("I'm sorry, I didn't quite catch that. Could you please try again?");
				break;
		}
	};

	const handleConfirmYes = async () => {
		if (isTyping) return;

		if (status === 'confirmName') {
			await userMsg('Yes');
			await wait(TYPING_DELAY_MS);
			await agentMsg(`Nice to meet you ${pendingName}. What's your email?`);
			setUsername(pendingName);
			setStatus('email');
		}
	};

	const handleConfirmNo = async () => {
		if (isTyping) return;

		await userMsg('No');

		if (status === 'confirmName') {
			await agentMsg("Oops, maybe I misread that. What's your name again?");
			setIsTyping(false);
			setStatus('name');
		} else if (status === 'confirmEmail') {
			await agentMsg("No worries, maybe I misread that. What's your email again?");
			setIsTyping(false);
			setStatus('email');
		}
	};

	const handleLogin = async () => {
		if (isTyping) return;

		await userMsg('Log in');
		await agentMsg('Ok :) Please enter your email so I can help you log in.');
		setStatus('email');
		setLoginOrSignup('login');
	};

	const handleSignup = async () => {
		if (isTyping) return;

		await userMsg('Sign up');
		await agentMsg('Ok :) I will help you create an account');
		await agentMsg('To start off, what would you like me to call you?');
		setStatus('name');
		setLoginOrSignup('signup');
	};

	const handleRestart = async () => {
		if (isTyping) return;
		resetAllFields();
		await agentMsg(GREETING);
	};

	return {
		messages,
		inputVal,
		setInputVal,
		error,
		setError,
		status,
		isTyping,
		showPassword,
		setShowPassword,
		isWaitingForConfirmation,
		isSignupOrLogin,
		isPasswordField,
		handleSubmit,
		handleConfirmYes,
		handleConfirmNo,
		handleLogin,
		handleSignup,
		handleRestart,
	};
}