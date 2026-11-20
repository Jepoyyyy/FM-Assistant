import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import MatchIntelPage from '../pages/MatchIntelPage';

describe('MatchIntelPage Component', () => {
  beforeEach(() => {
    // Mock navigator.clipboard
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockImplementation(() => Promise.resolve()),
      },
    });
  });

  it('renders opponent card, vulnerability cards, and OIs table', async () => {
    render(
      <MemoryRouter>
        <MatchIntelPage />
      </MemoryRouter>
    );

    // Page title
    expect(screen.getByText(/Next Match Scouting & Opponent Intel/i)).toBeInTheDocument();

    // Wait for mock data to load
    await waitFor(() => {
      expect(screen.getByText('Manchester Blue')).toBeInTheDocument();
    });

    // Formation & Danger Score
    expect(screen.getAllByText(/4-4-2 Narrow Diamond/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Danger Score/i)).toBeInTheDocument();

    // Vulnerability Cards
    expect(screen.getByText(/Top 3 Exploitable Vulnerabilities/i)).toBeInTheDocument();
    expect(screen.getByText(/Slow Defender: Harry Maguire/i)).toBeInTheDocument();
    expect(screen.getByText(/Flank Vacuum \(Narrow Shape\)/i)).toBeInTheDocument();

    // OIs Cheatsheet Table
    expect(screen.getByText(/Automated Opposition Instructions \(OIs\) Cheatsheet/i)).toBeInTheDocument();
    expect(screen.getByText('Harry Maguire')).toBeInTheDocument();
    expect(screen.getByText('Kevin De Bruyne')).toBeInTheDocument();
    expect(screen.getByText('Jack Grealish')).toBeInTheDocument();

    // Structural Overhaul Alert Banner
    expect(screen.getByText(/Structural Overhaul Alert/i)).toBeInTheDocument();
    expect(screen.getByText(/3-4-2-1 Box Midfield/i)).toBeInTheDocument();
  });

  it('copies OIs to clipboard when button is clicked', async () => {
    render(
      <MemoryRouter>
        <MatchIntelPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Manchester Blue')).toBeInTheDocument();
    });

    const copyBtn = screen.getByTitle(/Copy formatted Opposition Instructions to clipboard/i);
    expect(copyBtn).toBeInTheDocument();

    fireEvent.click(copyBtn);

    expect(navigator.clipboard.writeText).toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.getByText(/Copied to Clipboard!/i)).toBeInTheDocument();
    });
  });

  it('uses fallback execCommand when navigator.clipboard.writeText is unavailable', async () => {
    // Simulate non-secure or sandbox context where navigator.clipboard is undefined
    const originalClipboard = navigator.clipboard;
    // @ts-expect-error test undefined clipboard
    delete (navigator as any).clipboard;

    const execMock = vi.fn().mockReturnValue(true);
    document.execCommand = execMock;

    render(
      <MemoryRouter>
        <MatchIntelPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Manchester Blue')).toBeInTheDocument();
    });

    const copyBtn = screen.getByTitle(/Copy formatted Opposition Instructions to clipboard/i);
    fireEvent.click(copyBtn);

    expect(execMock).toHaveBeenCalledWith('copy');
    await waitFor(() => {
      expect(screen.getByText(/Copied to Clipboard!/i)).toBeInTheDocument();
    });

    Object.assign(navigator, { clipboard: originalClipboard });
  });

  it('renders opponent club and formation selectors and updates formation on change', async () => {
    render(
      <MemoryRouter>
        <MatchIntelPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Manchester Blue')).toBeInTheDocument();
    });

    const clubSelect = screen.getByLabelText('Select opponent club') as HTMLSelectElement;
    const formationSelect = screen.getByLabelText('Select opponent formation') as HTMLSelectElement;
    expect(clubSelect).toBeInTheDocument();
    expect(formationSelect).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Liverpool Red/i })).toBeInTheDocument();

    fireEvent.change(formationSelect, { target: { value: '4-2-3-1 Gegenpress' } });

    await waitFor(() => {
      const formationTexts = screen.getAllByText(/4-2-3-1 Gegenpress/i);
      expect(formationTexts.length).toBeGreaterThanOrEqual(2);
    });
  });
});
