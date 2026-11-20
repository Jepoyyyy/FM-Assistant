import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { PlayerAttributesModal } from '../components/PlayerAttributesModal';
import { Player } from '../types';

describe('PlayerAttributesModal Senior UI/UX Redesign', () => {
  const mockPlayer: Player = {
    id: 'p-gauna',
    name: 'Nicolas Gauna',
    age: 19,
    ca: 124,
    pa: 172,
    rpa: 158,
    nationality: 'Argentina (ARG)',
    club: 'Europa FC',
    heightCm: 182,
    weightKg: 74,
    leftFoot: 17,
    rightFoot: 20,
    positions: [
      { position: 'STC', familiarity: 'Natural', rawScore: 20 },
      { position: 'AML', familiarity: 'Accomplished', rawScore: 17 },
      { position: 'AMC', familiarity: 'Unconvincing', rawScore: 14 },
    ],
    personality: {
      ambition: 16,
      professionalism: 17,
      loyalty: 12,
      pressure: 14,
      sportsmanship: 14,
      temperament: 12,
      controversy: 4,
      adaptability: 13,
    },
    hiddenPlaying: {
      consistency: 15,
      importantMatches: 14,
      injuryProneness: 5,
      versatility: 12,
      dirtiness: 6,
    },
    attributes: {
      finishing: 13,
      firstTouch: 12,
      dribbling: 13,
      technique: 12,
      heading: 11,
      passing: 11,
      longShots: 10,
      composure: 12,
      offTheBall: 13,
      anticipation: 12,
      decisions: 11,
      workRate: 13,
      determination: 16,
      acceleration: 14,
      pace: 14,
      agility: 13,
      balance: 12,
      stamina: 13,
      strength: 11,
      jumpingReach: 10,
      naturalFitness: 15,
      tackling: 5,
      marking: 4,
    },
  };

  it('renders modal header with triad CA/PA/RPA chips and English metadata', () => {
    const onClose = vi.fn();
    render(<PlayerAttributesModal player={mockPlayer} onClose={onClose} />);

    expect(screen.getByText('Nicolas Gauna')).toBeInTheDocument();
    expect(screen.getByText('124')).toBeInTheDocument(); // CA
    expect(screen.getByText('172')).toBeInTheDocument(); // PA
    expect(screen.getByText('158')).toBeInTheDocument(); // RPA
    expect(screen.getByText(/Europa FC/i)).toBeInTheDocument();
  });

  it('renders biometrics under physical column and hidden attributes in Tab 1', () => {
    const onClose = vi.fn();
    render(<PlayerAttributesModal player={mockPlayer} onClose={onClose} />);

    // Biometrics under physical column
    expect(screen.getByText(/Height: 182 cm/i)).toBeInTheDocument();
    expect(screen.getByText(/Weight: 74 kg/i)).toBeInTheDocument();

    // Hidden attributes panel
    expect(screen.getByText(/HIDDEN ATTRIBUTES & PERSONALITY PROFILE/i)).toBeInTheDocument();
    expect(screen.getByText('Ambition')).toBeInTheDocument();
    expect(screen.getByText('Professionalism')).toBeInTheDocument();
    expect(screen.getAllByText('16').length).toBeGreaterThan(0);
    expect(screen.getAllByText('17').length).toBeGreaterThan(0);
  });

  it('switches to Positions & Roles Lab tab and renders 1-5 star ratings with DC(BPD) 90%', () => {
    const onClose = vi.fn();
    render(<PlayerAttributesModal player={mockPlayer} onClose={onClose} />);

    // Click on Positions & Roles Lab tab
    const posTab = screen.getByRole('button', { name: /Positions & Roles Lab/i });
    expect(posTab).toBeInTheDocument();
    fireEvent.click(posTab);

    // Verify 1-5 Star Ratings rendered (90% = 4.5 stars)
    expect(screen.getAllByText(/Ball Playing Defender/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/4\.5/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Advanced Forward/i).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/\(90%\)/).length).toBeGreaterThan(0);
  });

  it('switches to Goalkeeping attributes layout when player is a goalkeeper', () => {
    const gkPlayer: Player = {
      ...mockPlayer,
      positions: [{ position: 'GK', familiarity: 'Natural', rawScore: 20 }],
    };
    render(<PlayerAttributesModal player={gkPlayer} onClose={vi.fn()} />);
    expect(screen.getByText('Goalkeeping Attributes')).toBeInTheDocument();
    expect(screen.getByText('Reflexes')).toBeInTheDocument();
    expect(screen.getByText('Handling')).toBeInTheDocument();
  });

  it('copies full legal name to clipboard when name is clicked', () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: { writeText: writeTextMock },
    });
    const playerWithLegalName: Player = {
      ...mockPlayer,
      legalFullName: 'Nicolás Alberto Gauna',
    };
    render(<PlayerAttributesModal player={playerWithLegalName} onClose={vi.fn()} />);
    const nameElement = screen.getByText('Nicolas Gauna');
    fireEvent.click(nameElement);
    expect(writeTextMock).toHaveBeenCalledWith('Nicolás Alberto Gauna');
    expect(screen.getByText('Full Name Copied!')).toBeInTheDocument();
  });

  it('closes modal when Escape key is pressed', () => {
    const onClose = vi.fn();
    render(<PlayerAttributesModal player={mockPlayer} onClose={onClose} />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders Permanent and Loan transfer willingness badges in player profile', () => {
    render(<PlayerAttributesModal player={mockPlayer} onClose={vi.fn()} />);
    expect(screen.getByText(/Permanent:/i)).toBeInTheDocument();
    expect(screen.getByText(/Loan:/i)).toBeInTheDocument();
  });
});
