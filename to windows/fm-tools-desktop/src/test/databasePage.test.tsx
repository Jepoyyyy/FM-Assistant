import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import DatabaseScoutPage from '../app/database/page';
import { Player } from '../types';

describe('DatabaseScoutPage Component', () => {
  const mockPlayer: Player = {
    id: 'p-1',
    uid: 101,
    name: 'Erling Haaland',
    age: 23,
    ca: 185,
    pa: 195,
    rpa: 192,
    club: 'Manchester City',
    nationality: 'Norway',
    positions: [{ position: 'STC', familiarity: 'Natural' }],
    attributes: { finishing: 19, pace: 18 },
  };

  beforeEach(() => {
    (window as any).desktopAPI = {
      checkFmStatus: vi.fn().mockResolvedValue({ running: true, pid: 5492, version: '24.4.2' }),
      getAllDatabasePlayers: vi.fn().mockResolvedValue({
        total: 1,
        totalDatabase: 62844,
        offset: 0,
        limit: 100,
        players: [mockPlayer],
        inGameDate: '11 Jun 2028',
      }),
      startStreamingSync: vi.fn().mockResolvedValue({
        success: true,
        inGameDate: '11 Jun 2028',
        totalWorldPlayers: 62844,
      }),
      onSyncProgress: vi.fn().mockReturnValue(() => {}),
    };
  });

  it('renders database explorer header, search bar, and player row', async () => {
    render(<DatabaseScoutPage />);

    expect(screen.getByText(/FM24 Global Database & Potential Scout/i)).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Search by name/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Erling Haaland')).toBeInTheDocument();
      expect(screen.getByText('185')).toBeInTheDocument(); // CA
      expect(screen.getByText('195')).toBeInTheDocument(); // PA
      expect(screen.getByText('192')).toBeInTheDocument(); // RPA
    });
  });

  it('opens FigCraft PlayerAttributesModal when clicking a player row', async () => {
    render(<DatabaseScoutPage />);

    await waitFor(() => {
      expect(screen.getByText('Erling Haaland')).toBeInTheDocument();
    });

    const playerRow = screen.getByText('Erling Haaland');
    fireEvent.click(playerRow);

    await waitFor(() => {
      // Modal should appear with player name
      expect(screen.getAllByText('Erling Haaland').length).toBeGreaterThan(1);
      expect(screen.getByText(/Attributes & Profile/i)).toBeInTheDocument();
    });
  });
});
