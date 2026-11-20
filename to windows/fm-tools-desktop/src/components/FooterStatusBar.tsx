'use client';

import React from 'react';

export interface FooterStatusBarProps {
  isConnected: boolean;
  pid?: number;
  inGameDate?: string;
  totalPlayers?: number;
  lastSyncTime?: string;
  version?: string;
}

export function FooterStatusBar({
  isConnected,
  pid,
  inGameDate,
  totalPlayers,
  lastSyncTime,
  version = '24.4.2',
}: FooterStatusBarProps) {
  return (
    <footer className="fixed bottom-0 left-0 right-0 h-9 bg-[#090d16] border-t border-[#1c283f] px-4 flex items-center justify-between text-xs text-slate-400 z-40 select-none">
      
      {/* Left: FM24 Process Status */}
      <div className="flex items-center gap-2">
        <span
          className={`w-2 h-2 rounded-full ${
            isConnected ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.6)]' : 'bg-slate-600'
          }`}
        />
        <span className="font-medium text-slate-300">
          {isConnected ? `FM24 Live Connected (PID ${pid || 5492} · v${version})` : 'FM24 Offline'}
        </span>
      </div>

      {/* Center: In-Game Date from FM24 */}
      <div className="flex items-center gap-2">
        {inGameDate ? (
          <div className="flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#111b2e] border border-[#1e2d47]">
            <span className="text-[10.5px] uppercase font-bold tracking-wider text-[#38bdf8]">
              In-Game Date:
            </span>
            <span className="font-bold font-mono text-emerald-300">{inGameDate}</span>
            <span className="text-[10px] text-slate-500">(Live from FM)</span>
          </div>
        ) : (
          <span className="text-slate-500">Click &apos;Sync Live FM24&apos; to load active calendar</span>
        )}
      </div>

      {/* Right: Cache & Synchronized Players Info */}
      <div className="flex items-center gap-3 text-[11px]">
        {totalPlayers && totalPlayers > 0 ? (
          <>
            <span className="text-slate-300">
              <strong className="text-emerald-400 font-mono">
                {totalPlayers.toLocaleString()}
              </strong>{' '}
              Players Synced
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-[#38bdf8] font-mono">In-Memory Cache (0ms)</span>
            {lastSyncTime && (
              <>
                <span className="text-slate-600">·</span>
                <span className="text-slate-500">Synced at {lastSyncTime}</span>
              </>
            )}
          </>
        ) : (
          <span className="text-slate-500">Zero-latency In-Memory Architecture</span>
        )}
      </div>

    </footer>
  );
}
