import { useEffect, useRef, useState } from 'react';
import SpeechRecognition, { useSpeechRecognition } from 'react-speech-recognition';

// handles mic recording and appends live speech onto whatever text was already typed
export function useVoiceInput() {
	const [inputVal, setInputVal] = useState<string>('');
	// snapshot of text before starting mic so we don't wipe existing typing
	const baseTextRef = useRef('');

	const {
		transcript,
		listening,
		resetTranscript,
		browserSupportsSpeechRecognition,
	} = useSpeechRecognition();

	useEffect(() => {
		if (!listening) return;
		setInputVal(`${baseTextRef.current}${transcript}`);
	}, [transcript, listening]);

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

	// stop active listening when sending or switching chats
	const stopVoiceInput = () => {
		if (listening) {
			SpeechRecognition.stopListening();
		}
	};

	return {
		inputVal,
		setInputVal,
		listening,
		browserSupportsSpeechRecognition,
		handleToggleMic,
		stopVoiceInput,
	};
}