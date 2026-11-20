import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { DynamicSyncModal } from '../components/DynamicSyncModal';

describe('DynamicSyncModal UI Component', () => {
  it('renders progress bar with percentage and current stage message', () => {
    const onClose = vi.fn();
    render(
      <DynamicSyncModal
        isOpen={true}
        percent={55}
        stage="vectors"
        message="Resolving 10 Global Vectors (235,756 people in database)..."
        isComplete={false}
        onClose={onClose}
      />
    );

    expect(screen.getByText('55%')).toBeInTheDocument();
    expect(screen.getByText(/Resolving 10 Global Vectors/i)).toBeInTheDocument();
    expect(screen.getByText('FM24 Live Memory Synchronization')).toBeInTheDocument();
  });

  it('renders completed success state with in-game date and completion button', () => {
    const onClose = vi.fn();
    render(
      <DynamicSyncModal
        isOpen={true}
        percent={100}
        stage="cache"
        message="Session database successfully written to memory cache"
        isComplete={true}
        inGameDate="3 Jun 2028"
        totalPlayers={63158}
        clubName="Europa FC"
        onClose={onClose}
      />
    );

    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.getByText(/Synchronization Complete/i)).toBeInTheDocument();
    expect(screen.getByText(/3 Jun 2028/i)).toBeInTheDocument();
    expect(screen.getByText((63158).toLocaleString())).toBeInTheDocument();

    const continueBtn = screen.getByRole('button', { name: /View Squad & Database/i });
    expect(continueBtn).toBeInTheDocument();
    fireEvent.click(continueBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
