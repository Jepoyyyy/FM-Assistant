import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import React from 'react';
import { LiveGameSyncButton } from '../components/LiveGameSyncButton';

describe('LiveGameSyncButton UI Component', () => {
  it('renders live connected badge and triggers squad sync on click', async () => {
    const mockSync = vi.fn().mockResolvedValue({ success: true, count: 25 });
    render(<LiveGameSyncButton onSync={mockSync} status="connected" version="24.4.2" isSyncing={false} />);

    expect(screen.getByText(/FM24 Live Connected/i)).toBeInTheDocument();
    expect(screen.getByText(/v24.4.2/i)).toBeInTheDocument();

    const btn = screen.getByRole('button', { name: /Sync Skuad/i });
    expect(btn).toBeInTheDocument();
    fireEvent.click(btn);
    expect(mockSync).toHaveBeenCalledTimes(1);
  });

  it('renders disconnected state when FM24 is not running', () => {
    const mockSync = vi.fn();
    render(<LiveGameSyncButton onSync={mockSync} status="disconnected" isSyncing={false} />);
    expect(screen.getByText(/FM24 Offline/i)).toBeInTheDocument();
  });

  it('shows loading spinner when isSyncing is true', () => {
    const mockSync = vi.fn();
    render(<LiveGameSyncButton onSync={mockSync} status="connected" version="24.4.2" isSyncing={true} />);
    expect(screen.getByText(/Membaca RAM.../i)).toBeInTheDocument();
  });
});
