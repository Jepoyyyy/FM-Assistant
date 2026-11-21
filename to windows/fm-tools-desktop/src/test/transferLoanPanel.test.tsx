import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { TransferLoanPanel } from '../components/TransferLoanPanel';
import EditorPage from '../pages/EditorPage';
import { createTauriDesktopApi } from '../bridge/tauriDesktopApi';
import type { EditorClubOption, FmDesktopAPI, LiveTransferState } from '../types';

const CLUBS: EditorClubOption[] = [
  { clubPtr: 0x200001, name: 'Real Madrid' },
  { clubPtr: 0x200002, name: 'Barcelona' },
  { clubPtr: 0x200003, name: 'Manchester City' },
  { clubPtr: 0x200004, name: 'Arsenal' },
];

const OUTFIELD_OPTIONS = [
  { code: 0x01, label: 'Star Player', category: 'outfield' },
  { code: 0x02, label: 'Important Player', category: 'outfield' },
  { code: 0x03, label: 'Regular Starter', category: 'outfield' },
  { code: 0x04, label: 'Squad Player', category: 'outfield' },
];

const GK_OPTIONS = [
  { code: 0x01, label: 'Star Player', category: 'goalkeeper' },
  { code: 0x0F, label: 'First-Choice Goalkeeper', category: 'goalkeeper' },
  { code: 0x14, label: 'Cup Goalkeeper', category: 'goalkeeper' },
  { code: 0x15, label: 'Backup Goalkeeper', category: 'goalkeeper' },
];

function makeBaseState(overrides: Partial<LiveTransferState> = {}): LiveTransferState {
  return {
    uid: 4242,
    personAddress: 0x12345678,
    playerDataBase: 0x23456789,
    fullName: 'Test Player',
    primaryPosition: 'MC',
    isGoalkeeper: false,
    currentClubPtr: 0x200004,
    currentClubId: 4,
    currentClubName: 'Arsenal',
    currentTeamPtr: 0x300004,
    currentWagePerWeek: 150000,
    contractExpiry: '2032-06-30',
    isOnLoan: false,
    loanClubPtr: null,
    loanClubName: null,
    loanEndDate: null,
    loanPlayingMonthlyFee: null,
    loanUnusedMonthlyFee: null,
    loanAgreedPlayingTime: null,
    inGameDate: '24 Aug 2030',
    inGameIsoDate: '2030-08-24',
    loanEndOptions: [
      {
        id: 'winter_window',
        label: 'Next Transfer Window (30 Jan 2031)',
        dayOfYear: 30,
        year: 2031,
        isoDate: '2031-01-30',
        displayDate: '30 Jan 2031',
      },
      {
        id: 'end_of_season',
        label: 'End of Season (30 Jun 2031)',
        dayOfYear: 181,
        year: 2031,
        isoDate: '2031-06-30',
        displayDate: '30 Jun 2031',
      },
    ],
    playingTimeOptions: OUTFIELD_OPTIONS,
    hasTransferUndo: false,
    ...overrides,
  };
}

function setDesktopApi(partial: Partial<FmDesktopAPI>) {
  (window as unknown as { desktopAPI: Partial<FmDesktopAPI> }).desktopAPI = partial;
}

describe('TransferLoanPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('executes Permanent Transfer happy path, updates club, and enables Undo', async () => {
    const initial = makeBaseState();
    const afterTransfer = makeBaseState({
      currentClubPtr: 0x200001,
      currentClubId: 1,
      currentClubName: 'Real Madrid',
      hasTransferUndo: true,
    });

    const getPlayerTransferState = vi.fn().mockResolvedValue(initial);
    const executePermanentTransfer = vi.fn().mockResolvedValue({
      success: true,
      action: 'permanent_transfer',
      message: 'Transferred Test Player to Real Madrid for 25000000.',
      state: afterTransfer,
    });
    const onCompleted = vi.fn();

    setDesktopApi({ getPlayerTransferState, executePermanentTransfer });

    render(
      <TransferLoanPanel
        uid={4242}
        hintPersonAddress={0x12345678}
        clubs={CLUBS}
        onCompleted={onCompleted}
      />
    );

    await screen.findByText('Arsenal');

    const clubSelect = screen.getByLabelText('Destination club');
    fireEvent.change(clubSelect, { target: { value: String(0x200001) } });

    const feeInput = screen.getByLabelText('Transfer fee');
    fireEvent.change(feeInput, { target: { value: '25000000' } });

    const submitBtn = screen.getByRole('button', { name: /Execute Permanent Transfer/i });
    expect(submitBtn).not.toBeDisabled();

    // Verify Official FFP & History Transaction and Mid-Season Stats Reset indicators
    expect(screen.getAllByText(/Official FFP & History Transaction/i)[0]).toBeInTheDocument();
    expect(screen.getAllByText(/Mid-Season Stats Reset:/i)[0]).toBeInTheDocument();

    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(executePermanentTransfer).toHaveBeenCalledWith({
        uid: 4242,
        hintPersonAddress: 0x12345678,
        destinationClubPtr: 0x200001,
        transferFee: 25000000,
      });
    });

    await screen.findByText('Real Madrid');
    expect(screen.getByRole('button', { name: /Undo Last Transfer\/Loan/i })).not.toBeDisabled();
    expect(onCompleted).toHaveBeenCalled();
  });

  it('disables Permanent Transfer & Loan Deal when on loan and allows End Active Loan', async () => {
    const onLoan = makeBaseState({
      isOnLoan: true,
      loanClubPtr: 0x200002,
      loanClubName: 'Barcelona',
      loanEndDate: '30 Jun 2031',
      loanPlayingMonthlyFee: 50000,
      loanUnusedMonthlyFee: 100000,
    });
    const afterEnd = makeBaseState({ isOnLoan: false, hasTransferUndo: true });

    const getPlayerTransferState = vi.fn().mockResolvedValue(onLoan);
    const terminatePlayerLoan = vi.fn().mockResolvedValue({
      success: true,
      action: 'terminate_loan',
      message: 'Active loan terminated.',
      state: afterEnd,
    });

    setDesktopApi({ getPlayerTransferState, terminatePlayerLoan });

    render(<TransferLoanPanel uid={4242} clubs={CLUBS} />);

    await screen.findByText(/Loaned to Barcelona/i);

    expect(screen.getByRole('button', { name: /Execute Permanent Transfer/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /Loan Deal/i }));
    expect(screen.getByRole('button', { name: /Execute Loan Deal/i })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: /End Active Loan/i }));
    await waitFor(() => {
      expect(terminatePlayerLoan).toHaveBeenCalledWith(4242, 0x12345678);
    });

    await waitFor(() => {
      expect(screen.queryByText(/Loaned to Barcelona/i)).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Execute Loan Deal/i })).not.toBeDisabled();
  });

  it('submits Loan Deal with separate monthly fees, locked 100% salary, and GK playing time', async () => {
    const gkState = makeBaseState({
      primaryPosition: 'GK',
      isGoalkeeper: true,
      currentWagePerWeek: 85000,
      playingTimeOptions: GK_OPTIONS,
    });
    const afterLoan = makeBaseState({
      ...gkState,
      isOnLoan: true,
      loanClubPtr: 0x200003,
      loanClubName: 'Manchester City',
      loanEndDate: '30 Jun 2031',
      loanPlayingMonthlyFee: 50000,
      loanUnusedMonthlyFee: 120000,
      loanAgreedPlayingTime: 0x0F,
      hasTransferUndo: true,
    });

    const getPlayerTransferState = vi.fn().mockResolvedValue(gkState);
    const executeLoanTransfer = vi.fn().mockResolvedValue({
      success: true,
      action: 'loan_transfer',
      message: 'Loaned Test Player to Manchester City.',
      state: afterLoan,
    });

    setDesktopApi({ getPlayerTransferState, executeLoanTransfer });

    render(<TransferLoanPanel uid={4242} clubs={CLUBS} />);

    await screen.findByText('Arsenal');
    fireEvent.click(screen.getByRole('button', { name: /Loan Deal/i }));

    // Locked 100% salary displayed for both playing and unused, with no wage % slider/input
    const lockedSalaryTexts = screen.getAllByText(/locked to actual salary/i);
    expect(lockedSalaryTexts).toHaveLength(2);
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();

    // Verify Official FFP & History Transaction and Mid-Season Stats Reset indicators in Loan Deal view
    expect(screen.getByText(/Loan deal is officially registered in FM accounts/i)).toBeInTheDocument();
    expect(screen.getByText(/Mid-Season Stats Reset:/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Loan destination club'), {
      target: { value: String(0x200003) },
    });
    fireEvent.change(screen.getByLabelText('Playing monthly fee'), {
      target: { value: '50000' },
    });
    fireEvent.change(screen.getByLabelText('Unused monthly fee'), {
      target: { value: '120000' },
    });
    fireEvent.change(screen.getByLabelText('Agreed playing time'), {
      target: { value: String(0x0F) },
    });
    fireEvent.change(screen.getByLabelText('Loan end date'), {
      target: { value: 'end_of_season' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Execute Loan Deal/i }));

    await waitFor(() => {
      expect(executeLoanTransfer).toHaveBeenCalledWith({
        uid: 4242,
        hintPersonAddress: 0x12345678,
        destinationClubPtr: 0x200003,
        playingMonthlyFee: 50000,
        unusedMonthlyFee: 120000,
        agreedPlayingTime: 0x0F,
        loanEndOption: 'end_of_season',
      });
    });

    await screen.findByText(/Loaned to Manchester City/i);
  });

  it('enforces Winter Cutoff UI (2 options before 30 Jan, 1 option after 30 Jan) and blocks dataUndefine', async () => {
    // 1) Before 30 Jan: 2 options
    const beforeJan = makeBaseState();
    const getPlayerTransferState = vi.fn().mockResolvedValueOnce(beforeJan);
    setDesktopApi({ getPlayerTransferState });

    const { unmount } = render(<TransferLoanPanel uid={4242} clubs={CLUBS} />);
    await screen.findByText('Arsenal');
    fireEvent.click(screen.getByRole('button', { name: /Loan Deal/i }));

    const endSelect1 = screen.getByLabelText('Loan end date') as HTMLSelectElement;
    expect(endSelect1.options).toHaveLength(2);
    unmount();

    // 2) After 30 Jan: 1 option + winter cutoff notice
    const afterJan = makeBaseState({
      inGameDate: '02 Feb 2031',
      loanEndOptions: [
        {
          id: 'end_of_season',
          label: 'End of Season (30 Jun 2031)',
          dayOfYear: 181,
          year: 2031,
          isoDate: '2031-06-30',
          displayDate: '30 Jun 2031',
        },
      ],
    });
    setDesktopApi({ getPlayerTransferState: vi.fn().mockResolvedValueOnce(afterJan) });

    const r2 = render(<TransferLoanPanel uid={4242} clubs={CLUBS} />);
    await screen.findByText('Arsenal');
    fireEvent.click(screen.getByRole('button', { name: /Loan Deal/i }));

    const endSelect2 = screen.getByLabelText('Loan end date') as HTMLSelectElement;
    expect(endSelect2.options).toHaveLength(1);
    expect(screen.getByText(/Winter window \(30 Jan\) has passed; only End of Season is available\./i)).toBeInTheDocument();
    r2.unmount();

    // 3) dataUndefine: hard-blocked
    const undefState = makeBaseState({
      inGameDate: 'dataUndefine',
      loanEndOptions: [],
    });
    setDesktopApi({ getPlayerTransferState: vi.fn().mockResolvedValueOnce(undefState) });

    render(<TransferLoanPanel uid={4242} clubs={CLUBS} />);
    await screen.findByText('dataUndefine');
    fireEvent.click(screen.getByRole('button', { name: /Loan Deal/i }));

    expect(
      screen.getByText(/Live in-game calendar date is unavailable \(dataUndefine\)/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Execute Loan Deal/i })).toBeDisabled();
  });

  it('invokes revertPlayerTransfer on Undo Last Transfer/Loan and disables Undo', async () => {
    const canUndo = makeBaseState({
      currentClubPtr: 0x200001,
      currentClubName: 'Real Madrid',
      hasTransferUndo: true,
    });
    const reverted = makeBaseState({
      currentClubPtr: 0x200004,
      currentClubName: 'Arsenal',
      hasTransferUndo: false,
    });

    const getPlayerTransferState = vi.fn().mockResolvedValue(canUndo);
    const revertPlayerTransfer = vi.fn().mockResolvedValue({
      success: true,
      action: 'revert_transfer',
      message: 'Reverted last transfer.',
      state: reverted,
    });

    setDesktopApi({ getPlayerTransferState, revertPlayerTransfer });

    render(<TransferLoanPanel uid={4242} clubs={CLUBS} />);
    await screen.findByText('Real Madrid');

    const undoBtn = screen.getByRole('button', { name: /Undo Last Transfer\/Loan/i });
    expect(undoBtn).not.toBeDisabled();
    fireEvent.click(undoBtn);

    await waitFor(() => {
      expect(revertPlayerTransfer).toHaveBeenCalledWith(4242);
    });
    await screen.findByText('Arsenal');
    expect(screen.getByRole('button', { name: /Undo Last Transfer\/Loan/i })).toBeDisabled();
  });

  it('integrates Transfer & Loan tab inside EditorPage', async () => {
    const api = createTauriDesktopApi();
    (window as unknown as { desktopAPI: FmDesktopAPI }).desktopAPI = api;

    render(
      <MemoryRouter initialEntries={['/editor?uid=4242']}>
        <Routes>
          <Route path="/editor" element={<EditorPage />} />
        </Routes>
      </MemoryRouter>
    );

    const transferTab = await screen.findByRole('tab', { name: /Transfer & Loan/i });
    fireEvent.click(transferTab);

    await screen.findByRole('button', { name: /Execute Permanent Transfer/i });
  });
});
