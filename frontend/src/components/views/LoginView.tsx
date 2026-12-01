import { useState } from 'react';
import type { SyntheticEvent } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { ChatThread } from '../chat/ChatThread';
import { Input } from '../buttons/Input';
import { TwoOptionButton } from '../buttons/TwoOptionButton';
import { Button } from '../buttons/Button';
import { supabase } from '../../lib/supabaseClient';
import type { AccountSettingsPayload } from './AuthCallback';
import type { ChatMessage, ChatSession, LoginStatus, LoginOrSignup } from '../../types/chat';


// constants used
const API_BASE_URL = 'http://localhost:8000';
const AUTH_CALLBACK_URL = 'http://localhost:5173/auth/callback';
const MAX_PASSWORD_ATTEMPTS = 5;
const TYPING_DELAY_MS = 1000;

// initial msg from sam
const GREETING = "Hi, I'm Sam. would you like to login or create an account?";

// imitate top stripe of a letter
const LETTER_STRIPE_BG =
	'repeating-linear-gradient(90deg, #7c3528 0px, #7c3528 10px, #f7f1e3 10px, #f7f1e3 16px, #465a45 16px, #465a45 26px, #f7f1e3 26px, #f7f1e3 32px)';

// regex checks for username, email, and password
const USERNAME_REGEX = /^\w+$/;
const EMAIL_REGEX =
	/^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;
const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^a-zA-Z0-9]).+$/;

interface LoginViewProps {
	onLoginSuccess: (
		userId: string,
		sessions: ChatSession[],
		username?: string,
		accountSettings?: AccountSettingsPayload
	) => void;
	onBackToChat?: () => void;
}

// reusable function for each of the msgs that are going to be sent and added to the chat thread
function createChatMessage(sender: string, text: string): ChatMessage {
	return {
		id: crypto.randomUUID(),
		sender,
		text,
		timestamp: new Date().toISOString(),
	};
}

// a slight pause to make it seem more empathetic and the other end is thinking a bit before responding
function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

// check if an account with the email exists in the backend
async function checkAccountExists(userEmail: string): Promise<boolean> {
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
	} 
	catch (err) {
		console.error('error in checking if account exists:', err);
		return false;
	}
}

// on success return a string, otherwise null 
function validSignupPassword(value: string): string | null {
	if (value.length < 8) {
		return 'Your password needs at least 8 characters!';
	}
	if (!STRONG_PASSWORD_REGEX.test(value)) {
		return 'Try to use at least one uppercase, one lowercase, one number, and one special character!';
	}
	return null;
}

function extractUserName(user: User | null | undefined, fallbackName: string): string {
	return user?.user_metadata?.name || user?.user_metadata?.full_name || fallbackName || 'User';
}

// retrieve the settings for account from the backend
async function fetchSavedSettings(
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

// loging to account with supabase and return the data if successful, otherwise null
async function loginWithPassword(userEmail: string, pwd: string) {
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
	} 
	catch (error) {
		console.error('Error logging in:', error);
		return null;
	}
}

// create an account with supabase and return the data if successful, otherwise null
async function createAccount(name: string, userEmail: string, pwd: string) {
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
	} 
	catch (error) {
		console.error('Error creating account:', error);
		return null;
	}
}

export function LoginView({ onLoginSuccess }: LoginViewProps) {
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

	// to determine if the ... needs to be displayed and to prevent user from entering input before receiving a response
	const [isTyping, setIsTyping] = useState(false);
	const [, setUserId] = useState('');

	const isWaitingForConfirmation = status === 'confirmName' || status === 'confirmEmail';
	const isSignupOrLogin = status === '' && !isWaitingForConfirmation;
	const isPasswordField = status === 'password' || status === 'confirmPassword';

	// adds the user's message to the chat thread
	const userMsg = async (text: string) => {
		const sender = username !== '' ? username : 'user';
		setMessages((prev) => [...prev, createChatMessage(sender, text)]);
	};

	// adds sam's message to the chat thread with the slight delay 
	// with wait to imitate thinking
	const agentMsg = async (text: string) => {
		setInputVal('');
		setIsTyping(true);
		await wait(TYPING_DELAY_MS);
		setIsTyping(false);
		setMessages((prev) => [...prev, createChatMessage('sam', text)]);
	};

	// clear all fields and reset everything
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

	// finish the authenitcation and set all the fields correctly
	// username, userid, account setting, and msgs added to chat thread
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

	// check if the user chose a valid username
	// yes -> go to the confirming name step
	// no -> show error msg on top of input bar and ask for username again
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

	// check if the user entered a valid email address
	// yes -> go to the password step
	// no -> show error msg on top of input bar and ask for email again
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
			// if account exists and user is trying to signup
			// bring them to the login step and ask for their password instead of creating a new account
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

		// choose different messages based on whether th user is logging in or signing up
		if (loginOrSignup === 'login') {
			await agentMsg('Okay :) Please enter in your password so I can help you login');
		} 
		else if (loginOrSignup === 'signup') {
			await agentMsg('Got it! Now please choose a password that is at least 8 characters');
		}

		setStatus('password');
	};

	// check if the user entered a valid password
	// yes -> go to the confirm password step
	// no -> show error msg on top of input bar and ask for password again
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

	// check if the user entered the correct password for their account
	// yes -> complete the authentication and log them in
	// no -> show error msg on top of input bar and ask for password again
	// if user has tried too many times, reset everything and bring them back to the start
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

	// ask the user to re-enter their password to confirm that they entered it correctly
	// yes -> create the account and complete the authentication
	// no -> show msg that the passwords dont match and bring user back to choose password step
	const submitConfirmPasswordStep = async (trimmedInput: string) => {
		if (trimmedInput !== password) {
			await agentMsg("Sorry, your passwords don't match. Please try again!");
			await agentMsg('Please choose a password that is at least 8 characters');
			setStatus('password');
			return;
		}

		setPassword(trimmedInput);
		const signupData = await createAccount(username, email, trimmedInput);

		// check if the account was created successfully
		if (!signupData?.user) {
			await agentMsg(
				'Hmm, something went wrong creating your account. Please try a different password or try again later.'
			);
			return;
		}

		// if the account was created successfully but the user needs to verify their email, show a message and wait for verification
		if (!signupData.session) {
			await agentMsg(
				"I've sent you a verification email! Please check your inbox and click the link to finish creating your account."
			);
			setStatus('awaitingVerification');
			return;
		}

		// if the account was created successfully and the user is logged in, complete the authentication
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

		// choose the next step based on the current status of the login/signup process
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
		} 
		else if (status === 'confirmEmail') {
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

	// show the yes/no buttons
	// show the signup/login buttons
	// show the input bar for the user to type in their response
	// show a message to the user to verify their email
	const renderTips = () => {
		if (isWaitingForConfirmation) {
			return (
				<TwoOptionButton
					onOption1={handleConfirmYes}
					onOption2={handleConfirmNo}
					option1Text="Yes"
					option2Text="No"
					option1Variant="primary"
					option2Variant="primary"
					disabled={isTyping}
				/>
			);
		}

		if (isSignupOrLogin) {
			return (
				<TwoOptionButton
					onOption1={handleSignup}
					onOption2={handleLogin}
					option1Text="Signup"
					option2Text="Login"
					option1Variant="primary"
					option2Variant="primary"
					disabled={isTyping}
				/>
			);
		}

		if (status === 'awaitingVerification') {
			return (
				<p className="text-center text-sm text-gray-500">
					Please verify your email to continue!
				</p>
			);
		}

		if (status === 'done') {
			return <p className="text-center text-sm text-gray-500">Completed Login</p>;
		}

		return (
			<div className="relative flex items-center w-full">
				<Input
					value={inputVal}
					onChange={(e) => {
						setInputVal(e.target.value);
						if (error) setError('');
					}}
					onSubmit={handleSubmit}
					placeholder={status === 'password' ? 'Enter your password...' : 'Type your response...'}
					type={isPasswordField && !showPassword ? 'password' : 'text'}
				>
					{isPasswordField && (
						<button
							type="button"
							onClick={() => setShowPassword((prev) => !prev)}
							className="text-xs text-gray-500 hover:text-gray-800 font-medium py-1 px-2 focus:outline-none"
						>
							{showPassword ? 'Hide' : 'Show'}
						</button>
					)}
				</Input>
			</div>
		);
	};

	return (
		<div style={{ colorScheme: 'light' }} className="flex min-h-full w-full flex-1 items-center justify-center bg-linear-to-b from-[#f6f1e4] via-[#f2ead8] to-[#ede2ca] px-4 py-8 text-[#2b2118]">
			<div className="relative w-full max-w-2xl">
				<div
					aria-hidden="true"
					className="pointer-events-none absolute inset-x-2 top-2.5 -bottom-2.5 rounded-sm border border-paccent-paper-border bg-paper-alt shadow-xs"
				/>

				<section
					aria-label="sam sign in"
					className="relative flex max-h-[82vh] flex-col overflow-hidden rounded-sm border border-paper-border bg-[#fcf9f2] shadow-[0_14px_34px_rgba(43,33,24,0.12)]"
					style={{
						backgroundImage: `${LETTER_STRIPE_BG}, linear-gradient(#fcf9f2, #fcf9f2)`,
						backgroundSize: '100% 6px, 100% 100%',
						backgroundRepeat: 'no-repeat',
					}}
				>
					<header className="flex shrink-0 items-center justify-between gap-4 border-b border-dashed border-[#dfd3be] px-6 pb-4 pt-6 sm:px-7">
						<div className="flex items-center gap-3.5">
							<div
								aria-hidden="true"
								className="flex h-11 w-11 items-center justify-center border border-dashed border-[#b69d7e] bg-[#f4ead7] text-[#6d4634]"
							>
								<svg
									viewBox="0 0 24 24"
									fill="none"
									stroke="currentColor"
									strokeWidth="1.75"
									className="h-5 w-5"
								>
									<rect x="3" y="5" width="18" height="14" rx="1.5" />
									<path d="m3.5 6 8.5 7 8.5-7" />
								</svg>
							</div>

							<div>
								<h1 className="font-serif text-lg font-semibold leading-tight text-ink-primary">
									Sam
								</h1>
								<p className="text-xs text-ink-secondary">your new friend...</p>
							</div>
						</div>

						{status !== '' && status !== 'done' ? (
							<Button
								variant="ghost"
								size="sm"
								onClick={handleRestart}
								disabled={isTyping}
								className="text-xs text-gray-500 hover:text-gray-800 font-medium py-1 px-3 rounded-full border border-gray-200 bg-white transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
							>
								Start over
							</Button>
						) : (
							<span className="text-xs text-ink-secondary">Get started</span>
						)}
					</header>

					<div className="flex-1 flex flex-col h-full justify-between overflow-hidden">
						<ChatThread messages={messages} isTyping={isTyping} onBranch={undefined} />

						<div className="p-6 max-w-4xl w-full mx-auto">
							{error && <p className="text-red-500 text-xs mb-2 px-1">{error}</p>}
							{renderTips()}
						</div>
					</div>
				</section>
			</div>
		</div>
	);
}