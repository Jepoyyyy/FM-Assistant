import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { EditorClubOption, LiveTransferState } from '../types';

export interface TransferLoanPanelProps {
  uid: number;
  hintPersonAddress?: number;
  clubs: EditorClubOption[];
  onCompleted?: (message: string) => void;
  onError?: (message: string) => void;
}

type SubMode = 'permanent' | 'loan';

export const TransferLoanPanel: React.FC<TransferLoanPanelProps> = ({
  uid,
  hintPersonAddress,
  clubs,
  onCompleted,
  onError,
}) => {
  const [state, setState] = useState<LiveTransferState | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [subMode, setSubMode] = useState<SubMode>('permanent');

  // Permanent transfer form state
  const [permSearch, setPermSearch] = useState<string>('');
  const [permDestPtr, setPermDestPtr] = useState<number>(0);
  const [transferFee, setTransferFee] = useState<number>(0);

  // Loan deal form state
  const [loanSearch, setLoanSearch] = useState<string>('');
  const [loanDestPtr, setLoanDestPtr] = useState<number>(0);
  const [playingMonthlyFee, setPlayingMonthlyFee] = useState<number>(0);
  const [unusedMonthlyFee, setUnusedMonthlyFee] = useState<number>(0);
  const [agreedPlayingTime, setAgreedPlayingTime] = useState<number>(0);
  const [loanEndOption, setLoanEndOption] = useState<string>('');

  const syncFormDefaults = useCallback(
    (s: LiveTransferState) => {
      const availableClubs = clubs.filter((c) => c.clubPtr !== s.currentClubPtr);
      setPermDestPtr((prev) =>
        prev && prev !== s.currentClubPtr ? prev : availableClubs[0]?.clubPtr ?? 0
      );
      setLoanDestPtr((prev) =>
        prev && prev !== s.currentClubPtr ? prev : availableClubs[0]?.clubPtr ?? 0
      );
      setAgreedPlayingTime((prev) =>
        s.playingTimeOptions.some((o) => o.code === prev)
          ? prev
          : s.playingTimeOptions[0]?.code ?? 0
      );
      setLoanEndOption((prev) =>
        s.loanEndOptions.some((o) => o.id === prev) ? prev : s.loanEndOptions[0]?.id ?? ''
      );
    },
    [clubs]
  );

  const loadState = useCallback(async () => {
    const api = window.desktopAPI;
    if (!api?.getPlayerTransferState) {
      setErrorMsg('Transfer API is unavailable in this environment.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const fresh = await api.getPlayerTransferState(uid, hintPersonAddress);
      setState(fresh);
      syncFormDefaults(fresh);
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      setErrorMsg(msg);
      onError?.(msg);
    } finally {
      setLoading(false);
    }
  }, [uid, hintPersonAddress, syncFormDefaults, onError]);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  useEffect(() => {
    if (state) {
      syncFormDefaults(state);
    }
  }, [clubs, state, syncFormDefaults]);

  const filteredPermClubs = useMemo(() => {
    if (!state) return [];
    const q = permSearch.trim().toLowerCase();
    return clubs.filter(
      (c) => c.clubPtr !== state.currentClubPtr && (!q || c.name.toLowerCase().includes(q))
    );
  }, [clubs, state, permSearch]);

  const filteredLoanClubs = useMemo(() => {
    if (!state) return [];
    const q = loanSearch.trim().toLowerCase();
    return clubs.filter(
      (c) => c.clubPtr !== state.currentClubPtr && (!q || c.name.toLowerCase().includes(q))
    );
  }, [clubs, state, loanSearch]);

  const handlePermanentTransfer = async () => {
    if (!state || !window.desktopAPI?.executePermanentTransfer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await window.desktopAPI.executePermanentTransfer({
        uid: state.uid,
        hintPersonAddress: hintPersonAddress ?? state.personAddress,
        destinationClubPtr: permDestPtr,
        transferFee: Number.isFinite(transferFee) ? transferFee : 0,
      });
      if (res.state) {
        setState(res.state);
        syncFormDefaults(res.state);
      } else {
        await loadState();
      }
      if (res.success) {
        onCompleted?.(res.message);
      } else {
        setErrorMsg(res.message);
        onError?.(res.message);
      }
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      setErrorMsg(msg);
      onError?.(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleLoanTransfer = async () => {
    if (!state || !window.desktopAPI?.executeLoanTransfer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await window.desktopAPI.executeLoanTransfer({
        uid: state.uid,
        hintPersonAddress: hintPersonAddress ?? state.personAddress,
        destinationClubPtr: loanDestPtr,
        playingMonthlyFee: Number.isFinite(playingMonthlyFee) ? playingMonthlyFee : 0,
        unusedMonthlyFee: Number.isFinite(unusedMonthlyFee) ? unusedMonthlyFee : 0,
        agreedPlayingTime,
        loanEndOption,
      });
      if (res.state) {
        setState(res.state);
        syncFormDefaults(res.state);
      } else {
        await loadState();
      }
      if (res.success) {
        onCompleted?.(res.message);
      } else {
        setErrorMsg(res.message);
        onError?.(res.message);
      }
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      setErrorMsg(msg);
      onError?.(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleEndLoan = async () => {
    if (!state || !window.desktopAPI?.terminatePlayerLoan) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await window.desktopAPI.terminatePlayerLoan(state.uid, state.personAddress);
      if (res.state) {
        setState(res.state);
        syncFormDefaults(res.state);
      } else {
        await loadState();
      }
      if (res.success) {
        onCompleted?.(res.message);
      } else {
        setErrorMsg(res.message);
        onError?.(res.message);
      }
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      setErrorMsg(msg);
      onError?.(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleUndo = async () => {
    if (!state || !window.desktopAPI?.revertPlayerTransfer) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await window.desktopAPI.revertPlayerTransfer(state.uid);
      if (res.state) {
        setState(res.state);
        syncFormDefaults(res.state);
      } else {
        await loadState();
      }
      if (res.success) {
        onCompleted?.(res.message);
      } else {
        setErrorMsg(res.message);
        onError?.(res.message);
      }
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      setErrorMsg(msg);
      onError?.(msg);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !state) {
    return (
      <div className="p-4 text-xs text-slate-400">
        Loading live transfer &amp; loan state...
      </div>
    );
  }

  if (!state) {
    return (
      <div className="p-4 rounded-md border border-rose-500/40 bg-rose-500/10 text-xs text-rose-300">
        {errorMsg ?? 'Unable to load transfer state.'}
      </div>
    );
  }

  const isDateUndefined = state.inGameDate === 'dataUndefine' || state.loanEndOptions.length === 0;
  const selectedPermClubName =
    clubs.find((c) => c.clubPtr === permDestPtr)?.name ?? 'Selected Club';

  const permDisabled =
    busy || state.isOnLoan || !permDestPtr || transferFee < 0 || !Number.isFinite(transferFee);
  const loanDisabled =
    busy ||
    state.isOnLoan ||
    !loanDestPtr ||
    playingMonthlyFee < 0 ||
    unusedMonthlyFee < 0 ||
    !Number.isFinite(playingMonthlyFee) ||
    !Number.isFinite(unusedMonthlyFee) ||
    isDateUndefined;

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* Top Status Summary Card */}
      <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs flex-1">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">Parent Club</div>
              <div className="mt-0.5 font-semibold text-slate-100">{state.currentClubName}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">Weekly Salary</div>
              <div className="mt-0.5 font-semibold text-slate-100">
                {state.currentWagePerWeek.toLocaleString()} / wk
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">
                Live In-Game Date
              </div>
              <div className="mt-0.5 flex items-center gap-2">
                {state.inGameDate === 'dataUndefine' ? (
                  <span className="inline-flex items-center rounded bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300 border border-amber-500/40">
                    dataUndefine
                  </span>
                ) : (
                  <span className="font-semibold text-slate-100">{state.inGameDate}</span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={busy || !state.hasTransferUndo}
            onClick={handleUndo}
            className="px-3 py-1.5 rounded-md text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Undo Last Transfer/Loan
          </button>
        </div>

        {state.isOnLoan && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-indigo-500/40 bg-indigo-500/10 px-3 py-2 text-xs">
            <div className="space-y-0.5 text-indigo-200">
              <div className="font-semibold">
                Loaned to {state.loanClubName ?? 'Unknown Club'} &bull; Until{' '}
                {state.loanEndDate ?? 'Unknown'}
              </div>
              <div className="text-[11px] text-indigo-300/80">
                Playing Fee: {(state.loanPlayingMonthlyFee ?? 0).toLocaleString()} / mo &bull;
                Unused Fee: {(state.loanUnusedMonthlyFee ?? 0).toLocaleString()} / mo
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleEndLoan}
              className="px-3 py-1.5 rounded-md text-xs font-semibold bg-rose-500/20 text-rose-200 border border-rose-500/40 hover:bg-rose-500/30 disabled:opacity-40"
            >
              End Active Loan
            </button>
          </div>
        )}
      </div>

      {/* Sub-mode Toggle */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setSubMode('permanent')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors ${
            subMode === 'permanent'
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
              : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200'
          }`}
        >
          Permanent Transfer
        </button>
        <button
          type="button"
          onClick={() => setSubMode('loan')}
          className={`px-3 py-1.5 rounded-md text-xs font-semibold border transition-colors ${
            subMode === 'loan'
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
              : 'bg-slate-900/60 text-slate-400 border-slate-800 hover:text-slate-200'
          }`}
        >
          Loan Deal
        </button>
      </div>

      {/* Permanent Transfer Sub-view */}
      {subMode === 'permanent' && (
        <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4 space-y-4">
          {state.isOnLoan && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
              Player is currently on loan. Click &quot;End Active Loan&quot; above before executing
              a permanent transfer.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="perm-club-search"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Search Destination Club
              </label>
              <input
                id="perm-club-search"
                type="text"
                aria-label="Search destination club"
                placeholder="Filter clubs..."
                value={permSearch}
                onChange={(e) => setPermSearch(e.target.value)}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="perm-club-select"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Destination Club
              </label>
              <select
                id="perm-club-select"
                aria-label="Destination club"
                value={permDestPtr}
                onChange={(e) => setPermDestPtr(Number(e.target.value))}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {filteredPermClubs.map((c) => (
                  <option key={c.clubPtr} value={c.clubPtr}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="perm-transfer-fee"
              className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
            >
              Transfer Fee
            </label>
            <div className="flex items-center gap-3">
              <input
                id="perm-transfer-fee"
                type="number"
                min={0}
                aria-label="Transfer fee"
                value={transferFee}
                onChange={(e) => setTransferFee(Number(e.target.value))}
                className="w-48 rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
              <span className="text-xs text-slate-400">
                Formatted: {Math.max(0, transferFee || 0).toLocaleString('de-DE')}
              </span>
            </div>
          </div>

          <div className="text-xs text-slate-400">
            Moves full registration + squad slot directly to{' '}
            <span className="text-slate-200 font-medium">{selectedPermClubName}</span>; updates Bank
            &amp; Transfer Budget.
          </div>

          <div className="rounded-md border border-sky-500/30 bg-sky-500/10 p-3 space-y-1 text-xs">
            <div className="flex items-center gap-2 font-semibold text-sky-300">
              <span className="inline-block w-2 h-2 rounded-full bg-sky-400"></span>
              Official FFP &amp; History Transaction
            </div>
            <p className="text-slate-300">
              Registered officially in FM accounts and transfer records for Financial Fair Play (FFP) compliance and club transfer history.
            </p>
            <div className="mt-1 pt-1 border-t border-sky-500/20 text-[11px] text-sky-200/80">
              <span className="font-semibold text-sky-200">Mid-Season Stats Reset:</span> Mid-season transfer cleanly separates season stats by resetting active match/season performance counters.
            </div>
          </div>

          <button
            type="button"
            disabled={permDisabled}
            onClick={handlePermanentTransfer}
            className="px-4 py-2 rounded-md text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Execute Permanent Transfer
          </button>
        </div>
      )}

      {/* Loan Deal Sub-view */}
      {subMode === 'loan' && (
        <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4 space-y-4">
          {state.isOnLoan && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-300">
              Player is currently on loan. Click &quot;End Active Loan&quot; above before executing
              a new loan deal.
            </div>
          )}

          {isDateUndefined && (
            <div className="rounded-md border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
              Live in-game calendar date is unavailable (dataUndefine). Loan execution is blocked to
              prevent corrupted expiry dates.
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="loan-club-search"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Search Loan Club
              </label>
              <input
                id="loan-club-search"
                type="text"
                aria-label="Search loan club"
                placeholder="Filter clubs..."
                value={loanSearch}
                onChange={(e) => setLoanSearch(e.target.value)}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="loan-club-select"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Loan Destination Club
              </label>
              <select
                id="loan-club-select"
                aria-label="Loan destination club"
                value={loanDestPtr}
                onChange={(e) => setLoanDestPtr(Number(e.target.value))}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {filteredLoanClubs.map((c) => (
                  <option key={c.clubPtr} value={c.clubPtr}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Locked 100% Salary Block (Read-only) */}
          <div className="rounded-md border border-slate-800 bg-slate-900/70 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">
                Playing Wage Contribution
              </div>
              <div className="mt-0.5 text-slate-200">
                <span className="font-semibold text-emerald-400">100%</span> (
                {state.currentWagePerWeek.toLocaleString()} / wk (locked to actual salary))
              </div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider text-slate-500">
                Unused Wage Contribution
              </div>
              <div className="mt-0.5 text-slate-200">
                <span className="font-semibold text-emerald-400">100%</span> (
                {state.currentWagePerWeek.toLocaleString()} / wk (locked to actual salary))
              </div>
            </div>
          </div>

          {/* Separate Monthly Fees */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="loan-playing-fee"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Playing Monthly Fee
              </label>
              <input
                id="loan-playing-fee"
                type="number"
                min={0}
                aria-label="Playing monthly fee"
                value={playingMonthlyFee}
                onChange={(e) => setPlayingMonthlyFee(Number(e.target.value))}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="loan-unused-fee"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Unused Monthly Fee
              </label>
              <input
                id="loan-unused-fee"
                type="number"
                min={0}
                aria-label="Unused monthly fee"
                value={unusedMonthlyFee}
                onChange={(e) => setUnusedMonthlyFee(Number(e.target.value))}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="loan-playing-time"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Agreed Playing Time
              </label>
              <select
                id="loan-playing-time"
                aria-label="Agreed playing time"
                value={agreedPlayingTime}
                onChange={(e) => setAgreedPlayingTime(Number(e.target.value))}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none"
              >
                {state.playingTimeOptions.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="loan-end-date"
                className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400"
              >
                Loan End Date
              </label>
              <select
                id="loan-end-date"
                aria-label="Loan end date"
                value={loanEndOption}
                onChange={(e) => setLoanEndOption(e.target.value)}
                disabled={state.loanEndOptions.length === 0}
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-emerald-500 focus:outline-none disabled:opacity-40"
              >
                {state.loanEndOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
              {state.loanEndOptions.length === 1 && (
                <p className="text-[11px] text-amber-300">
                  Winter window (30 Jan) has passed; only End of Season is available.
                </p>
              )}
            </div>
          </div>

          <div className="rounded-md border border-sky-500/30 bg-sky-500/10 p-3 space-y-1 text-xs">
            <div className="flex items-center gap-2 font-semibold text-sky-300">
              <span className="inline-block w-2 h-2 rounded-full bg-sky-400"></span>
              Official FFP &amp; History Transaction
            </div>
            <p className="text-slate-300">
              Loan deal is officially registered in FM accounts, recording monthly loan fees and wage contributions for FFP tracking.
            </p>
            <div className="mt-1 pt-1 border-t border-sky-500/20 text-[11px] text-sky-200/80">
              <span className="font-semibold text-sky-200">Mid-Season Stats Reset:</span> Mid-season moves reset active performance statistics counters to isolate destination club stats.
            </div>
          </div>

          <button
            type="button"
            disabled={loanDisabled}
            onClick={handleLoanTransfer}
            className="px-4 py-2 rounded-md text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed"
          >
            Execute Loan Deal
          </button>
        </div>
      )}
    </div>
  );
};
