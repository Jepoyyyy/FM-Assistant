'use client';

import React from 'react';

export interface DynamicSyncModalProps {
  isOpen: boolean;
  percent: number;
  stage?: 'hook' | 'fingerprint' | 'vectors' | 'extract' | 'date' | 'cache' | string;
  message?: string;
  isComplete: boolean;
  inGameDate?: string;
  totalPlayers?: number;
  clubName?: string;
  onClose: () => void;
}

const STAGES = [
  { id: 'hook', label: 'Process Hooking', desc: 'Connecting to live fm.exe process memory' },
  { id: 'fingerprint', label: 'Fingerprint Verification', desc: 'Validating Global Table invariants (Continents == 7)' },
  { id: 'vectors', label: 'Global Vectors Resolution', desc: 'Dereferencing PeopleVector (~235,000 raw entities)' },
  { id: 'extract', label: 'Player Classification & RPA', desc: 'Classifying active players and computing Realistic Potential' },
  { id: 'date', label: 'Calendar & Memory Store', desc: 'Extracting in-game calendar date and populating 0ms cache' },
];

export function DynamicSyncModal({
  isOpen,
  percent,
  stage = 'hook',
  message,
  isComplete,
  inGameDate,
  totalPlayers,
  clubName,
  onClose,
}: DynamicSyncModalProps) {
  if (!isOpen) return null;

  const clampedPercent = Math.max(0, Math.min(100, percent));

  const getStageStatus = (stageId: string, idx: number) => {
    if (isComplete) return 'done';
    const stageOrder = ['hook', 'fingerprint', 'vectors', 'extract', 'date', 'cache'];
    const currentIdx = stageOrder.indexOf(stage);
    if (currentIdx > idx) return 'done';
    if (currentIdx === idx) return 'active';
    return 'pending';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150">
      <div className="bg-[#0d1527] border border-[#1e2d47] rounded-xl w-full max-w-lg p-6 shadow-2xl flex flex-col text-slate-100">
        
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[#1c2a42]">
          <div>
            <h2 className="text-base font-bold text-slate-100">
              {isComplete ? 'Synchronization Complete' : 'FM24 Live Memory Synchronization'}
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {isComplete ? 'Live database synchronized and cached in memory' : 'Executing Stages 1–5 Anchor Filter (Native 64-bit Rust Engine)'}
            </p>
          </div>
          <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[#131e33] border border-[#1e2c45] text-[#38bdf8]">
            {clampedPercent}%
          </span>
        </div>

        {/* Dynamic Progress Bar */}
        <div className="mt-5">
          <div className="w-full bg-[#0a0f1d] border border-[#1e2d47] rounded-full h-2.5 overflow-hidden p-0.5">
            <div
              className="bg-gradient-to-r from-emerald-600 to-emerald-400 h-full rounded-full transition-all duration-300 ease-out"
              style={{ width: `${clampedPercent}%` }}
            />
          </div>
          <p className="text-xs font-mono text-slate-300 mt-2 truncate">
            {message || 'Reading process memory...'}
          </p>
        </div>

        {/* 5-Stage Checklist */}
        <div className="mt-5 space-y-2.5 bg-[#0a0f1d] border border-[#1c2a42] rounded-lg p-3.5">
          {STAGES.map((s, idx) => {
            const status = getStageStatus(s.id, idx);
            return (
              <div key={s.id} className="flex items-start gap-2.5 text-xs">
                <div className="mt-0.5 shrink-0">
                  {status === 'done' ? (
                    <div className="w-4 h-4 rounded-full bg-emerald-950 border border-emerald-500/80 flex items-center justify-center text-[10px] text-emerald-400 font-bold">
                      ✓
                    </div>
                  ) : status === 'active' ? (
                    <div className="w-4 h-4 rounded-full bg-sky-950 border border-sky-400 flex items-center justify-center text-[9px] text-sky-300 font-bold animate-pulse">
                      ●
                    </div>
                  ) : (
                    <div className="w-4 h-4 rounded-full bg-slate-900 border border-slate-800 flex items-center justify-center text-[9px] text-slate-600">
                      ○
                    </div>
                  )}
                </div>
                <div className="flex-1 truncate">
                  <span className={`font-semibold ${status === 'active' ? 'text-sky-300' : status === 'done' ? 'text-slate-200' : 'text-slate-500'}`}>
                    {s.label}
                  </span>
                  <p className="text-[10.5px] text-slate-400 truncate">
                    {s.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Success Card or In-flight info */}
        {isComplete ? (
          <div className="mt-5 p-3.5 rounded-lg bg-[#0e2118] border border-emerald-600/50 flex flex-col gap-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">In-Game Calendar Date:</span>
              <span className="font-bold text-emerald-300 font-mono">{inGameDate || 'Live Calendar'}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Total Valid Players Extracted:</span>
              <span className="font-bold text-emerald-300 font-mono">
                {totalPlayers ? totalPlayers.toLocaleString() : '60,000+'}
              </span>
            </div>
            {clubName && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Active Club:</span>
                <span className="font-bold text-slate-100">{clubName}</span>
              </div>
            )}
            <button
              onClick={onClose}
              className="mt-2 w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs rounded-lg transition-colors shadow-lg cursor-pointer"
            >
              View Squad & Database
            </button>
          </div>
        ) : (
          <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500">
            <span>Memory Reader: Win32 ReadProcessMemory</span>
            <span>Zero subsequent lag · In-memory cache</span>
          </div>
        )}
      </div>
    </div>
  );
}
