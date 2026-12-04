import { useEffect, useRef, useState } from 'react';
import { RETRACT_GRACE_MS } from '../lib/sessionFormatters';
import type { ChatSession } from '../types/chat';

// controls the hover/focus letter slide-out animation and grace timer
export function usePastChatPreview(visibleSessions: ChatSession[]) {
	const [hoveredId, setHoveredId] = useState<string | null>(null);
	const [lastHovered, setLastHovered] = useState<{ session: ChatSession; index: number } | null>(null);
	const [hasLanded, setHasLanded] = useState(false);
	const [confirmingId, setConfirmingId] = useState<string | null>(null);

	// refs so we can cancel pending timers/rAF callbacks cleanly on unmount or re-hover
	const leaveTimerRef = useRef<number | null>(null);
	const rafRef = useRef<number | null>(null);

	const clearTimers = () => {
		if (leaveTimerRef.current !== null) {
			window.clearTimeout(leaveTimerRef.current);
			leaveTimerRef.current = null;
		}
		if (rafRef.current !== null) {
			window.cancelAnimationFrame(rafRef.current);
			rafRef.current = null;
		}
	};

	useEffect(() => {
		return () => clearTimers();
	}, []);

	const activeIndex = visibleSessions.findIndex((s) => s.session_id === hoveredId);
	const activeSession = activeIndex >= 0 ? visibleSessions[activeIndex] : null;
	const currentMatch = activeSession ? { session: activeSession, index: activeIndex } : null;
	const letterData = currentMatch ?? lastHovered;

	// fly out from the cabinet on first open; stay landed when hopping between rows
	const launchLetterFromCabinet = (sessionId: string) => {
		clearTimers();
		const alreadyOpen = hoveredId !== null || hasLanded;
		setHoveredId(sessionId);

		const matchedIndex = visibleSessions.findIndex((s) => s.session_id === sessionId);
		if (matchedIndex >= 0) {
			setLastHovered({ session: visibleSessions[matchedIndex], index: matchedIndex });
		}

		if (alreadyOpen) {
			setHasLanded(true);
			return;
		}

		setHasLanded(false);
		rafRef.current = window.requestAnimationFrame(() => {
			rafRef.current = window.requestAnimationFrame(() => {
				setHasLanded(true);
			});
		});
	};

	const cancelRetract = () => {
		if (leaveTimerRef.current !== null) {
			window.clearTimeout(leaveTimerRef.current);
			leaveTimerRef.current = null;
		}
		if (hoveredId) {
			setHasLanded(true);
		}
	};

	// hold open while delete confirmation is active, otherwise retract after grace ms
	const scheduleRetractToCabinet = () => {
		if (confirmingId) return;
		if (leaveTimerRef.current !== null) {
			window.clearTimeout(leaveTimerRef.current);
		}
		leaveTimerRef.current = window.setTimeout(() => {
			setHasLanded(false);
			setHoveredId(null);
		}, RETRACT_GRACE_MS);
	};

	return {
		hoveredId,
		setHoveredId,
		activeSession,
		hasLanded,
		confirmingId,
		setConfirmingId,
		letterData,
		launchLetterFromCabinet,
		cancelRetract,
		scheduleRetractToCabinet,
	};
}