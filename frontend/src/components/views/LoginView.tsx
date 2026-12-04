import { ChatThread } from '../chat/ChatThread';
import { Input } from '../buttons/Input';
import { TwoOptionButton } from '../buttons/TwoOptionButton';
import { Button } from '../buttons/Button';
import { useStartChat } from '../../hooks/useStartChat';
import type { AccountSettingsPayload } from './AuthCallback';
import type { ChatSession } from '../../types/chat';

// imitate top stripe of a letter
const LETTER_STRIPE_BG =
	'repeating-linear-gradient(90deg, #7c3528 0px, #7c3528 10px, #f7f1e3 10px, #f7f1e3 16px, #465a45 16px, #465a45 26px, #f7f1e3 26px, #f7f1e3 32px)';

interface LoginViewProps {
	onLoginSuccess: (
		userId: string,
		sessions: ChatSession[],
		username?: string,
		accountSettings?: AccountSettingsPayload
	) => void;
	onBackToChat?: () => void;
}

// letter-themed login & signup onboarding screen with sam
export function LoginView({ onLoginSuccess }: LoginViewProps) {
	const {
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
	} = useStartChat({ onLoginSuccess });

	// pick the bottom control based on current step (buttons, status text, or text/password input)
	const renderControls = () => {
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
				{/* stacked paper sheet behind the login card */}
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
							{renderControls()}
						</div>
					</div>
				</section>
			</div>
		</div>
	);
}