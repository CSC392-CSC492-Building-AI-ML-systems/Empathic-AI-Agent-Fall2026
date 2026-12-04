import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SpeechRecognition, { useSpeechRecognition } from 'react-speech-recognition';
import { useVoiceInput } from '../../src/hooks/useVoiceInput';

vi.mock('react-speech-recognition', () => ({
	default: {
		startListening: vi.fn(),
		stopListening: vi.fn(),
		abortListening: vi.fn(),
	},
	useSpeechRecognition: vi.fn(),
}));

describe('useVoiceInput', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(useSpeechRecognition).mockReturnValue({
			transcript: '',
			listening: false,
			resetTranscript: vi.fn(),
			browserSupportsSpeechRecognition: true,
			isMicrophoneAvailable: true,
		} as unknown as ReturnType<typeof useSpeechRecognition>);
	});

	it('starts listening when toggling mic while idle', () => {
		const { result } = renderHook(() => useVoiceInput());

		act(() => {
			result.current.handleToggleMic();
		});

		expect(SpeechRecognition.startListening).toHaveBeenCalledTimes(1);
	});

	it('stops listening when toggling mic while active', () => {
		vi.mocked(useSpeechRecognition).mockReturnValue({
			transcript: 'hello sam',
			listening: true,
			resetTranscript: vi.fn(),
			browserSupportsSpeechRecognition: true,
			isMicrophoneAvailable: true,
		} as unknown as ReturnType<typeof useSpeechRecognition>);

		const { result } = renderHook(() => useVoiceInput());

		act(() => {
			result.current.handleToggleMic();
		});

		expect(SpeechRecognition.stopListening).toHaveBeenCalledTimes(1);
	});

	it('updates and clears inputVal directly', () => {
		const { result } = renderHook(() => useVoiceInput());

		act(() => {
			result.current.setInputVal('Draft note');
		});
		expect(result.current.inputVal).toBe('Draft note');

		act(() => {
			result.current.stopVoiceInput();
			result.current.setInputVal('');
		});
		expect(result.current.inputVal).toBe('');
	});
});