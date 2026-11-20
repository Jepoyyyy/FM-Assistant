import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import DevelopmentPage from '../pages/DevelopmentPage';

describe('DevelopmentPage Component', () => {
  it('renders Wonderkid Radar table with exact attributes and health badges', async () => {
    render(
      <MemoryRouter>
        <DevelopmentPage />
      </MemoryRouter>
    );

    expect(screen.getByText(/Squad Development & Mentoring Radar/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Ethan Nwaneri')).toBeInTheDocument();
    });

    // Check exact integer metrics
    expect(screen.getByText('124')).toBeInTheDocument(); // CA
    expect(screen.getByText('176')).toBeInTheDocument(); // PA
    expect(screen.getAllByText('168').length).toBeGreaterThanOrEqual(1); // RPA / PA
    expect(screen.getByText('fast track')).toBeInTheDocument();

    // Check Loan Alert watchdog badge
    expect(screen.getAllByText(/Loan Alert/i).length).toBeGreaterThan(0);
  });

  it('filters players by age category', async () => {
    render(
      <MemoryRouter>
        <DevelopmentPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Ethan Nwaneri')).toBeInTheDocument();
    });

    // Click U-18 filter
    const u18Btn = screen.getByRole('button', { name: /U-18 Akademi/i });
    fireEvent.click(u18Btn);

    // Wonderkids aged 17 and 18 should be shown
    expect(screen.getByText('Ethan Nwaneri')).toBeInTheDocument();
    expect(screen.getByText('Myles Lewis-Skelly')).toBeInTheDocument();
  });

  it('switches to Mentoring Blueprint tab and renders groups and warnings', async () => {
    render(
      <MemoryRouter>
        <DevelopmentPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Ethan Nwaneri')).toBeInTheDocument();
    });

    const mentoringTabBtn = screen.getByRole('button', { name: /Mentoring Blueprint/i });
    fireEvent.click(mentoringTabBtn);

    // Contamination alert
    await waitFor(() => {
      expect(screen.getByText(/Senior Contamination Guard Alert/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Moody Veteran/i)).toBeInTheDocument();

    // Mentoring Groups
    expect(screen.getByText(/Active Mentoring Groups/i)).toBeInTheDocument();
    expect(screen.getByText('Martin Ødegaard')).toBeInTheDocument();

    // Veteran Transfer Targets
    expect(screen.getByText(/Recommended Veteran Transfer Targets/i)).toBeInTheDocument();
    expect(screen.getByText('James Milner')).toBeInTheDocument();
    expect(screen.getByText('Luka Modrić')).toBeInTheDocument();
  });

  it('renders empty-state UI when players list is empty and not loading', async () => {
    // Mock getDesktopApi to return empty array
    const api = (await import('../bridge/tauriDesktopApi')).getDesktopApi();
    const spy = vi.spyOn(api, 'getSquadDevelopmentRadar').mockResolvedValue([]);

    render(
      <MemoryRouter>
        <DevelopmentPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/No Squad Players Found/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Ensure FM24 is running and click "Sync Database"/i)).toBeInTheDocument();

    spy.mockRestore();
  });
});
