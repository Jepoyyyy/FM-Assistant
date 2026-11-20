import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TacticImplementationPreviewModal } from '../components/TacticImplementationPreviewModal';
import { TacticSlot, DEFAULT_TEAM_INSTRUCTIONS, Player } from '../types';

describe('Task 3: TacticImplementationPreviewModal Component', () => {
  const sampleSlots: TacticSlot[] = [
    { slotId: 'gk', position: 'GK', roleId: 'sk', duty: 'Support', x: 50, y: 88, customPIs: [] },
    { slotId: 'dr', position: 'DR', roleId: 'ifb', duty: 'Defend', x: 85, y: 72, customPIs: [] },
    { slotId: 'dc1', position: 'DC', roleId: 'bpd', duty: 'Defend', x: 62, y: 75, customPIs: [] },
    { slotId: 'dc2', position: 'DC', roleId: 'cd', duty: 'Defend', x: 38, y: 75, customPIs: [] },
    { slotId: 'dl', position: 'DL', roleId: 'wb', duty: 'Attack', x: 15, y: 72, customPIs: [] },
    { slotId: 'dm', position: 'DM', roleId: 'dlp_dm', duty: 'Defend', x: 50, y: 58, customPIs: [] },
    { slotId: 'mc1', position: 'MC', roleId: 'mezzala', duty: 'Attack', x: 62, y: 44, customPIs: [] },
    { slotId: 'mc2', position: 'MC', roleId: 'bbm', duty: 'Support', x: 38, y: 44, customPIs: [] },
    { slotId: 'amr', position: 'AMR', roleId: 'w', duty: 'Support', x: 85, y: 25, customPIs: [] },
    { slotId: 'aml', position: 'AML', roleId: 'inside_forward', duty: 'Attack', x: 15, y: 25, customPIs: [] },
    { slotId: 'st', position: 'STC', roleId: 'af', duty: 'Attack', x: 50, y: 15, customPIs: [] },
  ];

  const samplePlayers: Player[] = [
    { id: 'p1', name: 'Bukayo Saka', age: 22, positions: [{ position: 'AMR', familiarity: 'Natural' }], attributes: {} },
    { id: 'p2', name: 'Declan Rice', age: 25, positions: [{ position: 'DM', familiarity: 'Natural' }], attributes: {} },
  ];

  it('renders modal header, shapes, and tactical narrative', () => {
    const onClose = vi.fn();
    render(
      <TacticImplementationPreviewModal
        slots={sampleSlots}
        teamInstructions={DEFAULT_TEAM_INSTRUCTIONS}
        players={samplePlayers}
        onClose={onClose}
      />
    );

    expect(screen.getByText(/Tactic Implementation Preview/i)).toBeDefined();
    expect(screen.getAllByText(/In Possession/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Out of Possession/i).length).toBeGreaterThan(0);
  });

  it('renders attack inception and corridor percentages', () => {
    render(
      <TacticImplementationPreviewModal
        slots={sampleSlots}
        teamInstructions={DEFAULT_TEAM_INSTRUCTIONS}
        players={samplePlayers}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText(/Arah & Skema Serangan/i)).toBeDefined();
    expect(screen.getByText(/Koridor Sayap Kiri/i)).toBeDefined();
    expect(screen.getByText(/Koridor Sayap Kanan/i)).toBeDefined();
  });

  it('renders defensive scheme and key focal positions', () => {
    render(
      <TacticImplementationPreviewModal
        slots={sampleSlots}
        teamInstructions={DEFAULT_TEAM_INSTRUCTIONS}
        players={samplePlayers}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByText(/Pola & Struktur Bertahan/i)).toBeDefined();
    expect(screen.getByText(/Poros & Pemain Kunci/i)).toBeDefined();
  });

  it('toggles pitch view between In Possession and Out of Possession', () => {
    render(
      <TacticImplementationPreviewModal
        slots={sampleSlots}
        teamInstructions={DEFAULT_TEAM_INSTRUCTIONS}
        players={samplePlayers}
        onClose={vi.fn()}
      />
    );

    const outOfPossessionTab = screen.getByRole('button', { name: /Out of Possession/i });
    fireEvent.click(outOfPossessionTab);
    expect(outOfPossessionTab.className).toContain('bg-emerald-600');
    expect(screen.getAllByText(/Pola & Struktur Bertahan/i).length).toBeGreaterThan(0);
  });
});
