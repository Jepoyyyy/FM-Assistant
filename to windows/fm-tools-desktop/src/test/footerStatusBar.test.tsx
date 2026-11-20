import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { FooterStatusBar } from '../components/FooterStatusBar';

describe('FooterStatusBar UI Component', () => {
  it('renders in-game date from FM, player count, and live status', () => {
    render(
      <FooterStatusBar
        isConnected={true}
        pid={5492}
        inGameDate="3 Jun 2028"
        totalPlayers={63158}
        lastSyncTime="05:18:00"
      />
    );

    expect(screen.getByText(/3 Jun 2028/i)).toBeInTheDocument();
    expect(screen.getByText((63158).toLocaleString())).toBeInTheDocument();
    expect(screen.getByText(/Live Connected/i)).toBeInTheDocument();
    expect(screen.getByText(/PID 5492/i)).toBeInTheDocument();
  });

  it('renders offline message when disconnected', () => {
    render(
      <FooterStatusBar
        isConnected={false}
        inGameDate={undefined}
        totalPlayers={0}
      />
    );

    expect(screen.getByText(/FM24 Offline/i)).toBeInTheDocument();
  });
});
