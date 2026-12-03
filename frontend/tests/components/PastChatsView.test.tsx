import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PastChatsView } from '../../src/components/views/PastChatsView';
import type { ChatSession } from '../../src/types/chat';

const sampleSessions: ChatSession[] = [
  { session_id: 'old', session_name: 'Initial Greeting', last_message_at: '2026-11-17T12:00:00Z' },
  { session_id: 'new', session_name: 'Pen Request', last_message_at: '2026-12-02T12:00:00Z' },
];

describe('PastChatsView', () => {
  it('displays sessions newest-first with dates and month headers', () => {
    render(
      <PastChatsView
        sessions={sampleSessions}
        onSelectChat={vi.fn()}
        onDeleteChat={vi.fn()}
      />
    );

    const options = screen.getAllByRole('option');
    expect(options[0]).toHaveTextContent('Pen Request');
    expect(options[1]).toHaveTextContent('Initial Greeting');
    expect(screen.getByText('December 2026')).toBeInTheDocument();
    expect(screen.getByText('November 2026')).toBeInTheDocument();
  });

  it('opens preview letter on hover and calls onSelectChat when clicked', () => {
    const onSelectChat = vi.fn();
    render(
      <PastChatsView
        sessions={sampleSessions}
        onSelectChat={onSelectChat}
        onDeleteChat={vi.fn()}
      />
    );

    const firstOption = screen.getAllByRole('option')[0];
    fireEvent.mouseEnter(firstOption);
    expect(screen.getByRole('button', { name: /read conversation/i })).toBeInTheDocument();

    fireEvent.click(firstOption);
    expect(onSelectChat).toHaveBeenCalledWith(sampleSessions[1]);
  });
});