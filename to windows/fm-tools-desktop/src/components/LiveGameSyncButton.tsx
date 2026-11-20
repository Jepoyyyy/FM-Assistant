'use client';

import React from 'react';
import { Activity, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';

export interface LiveGameSyncButtonProps {
  status: 'connected' | 'disconnected' | 'connecting';
  version?: string;
  isSyncing?: boolean;
  onSync: () => void | Promise<void>;
  className?: string;
}

export function LiveGameSyncButton({
  status,
  version,
  isSyncing = false,
  onSync,
  className = '',
}: LiveGameSyncButtonProps) {
  const isConnected = status === 'connected';

  return (
    <div className={`flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/80 p-1.5 text-xs ${className}`}>
      {/* Status indicator */}
      <div className="flex items-center gap-1.5 px-2 py-0.5">
        <span className="relative flex h-2 w-2">
          {isConnected && (
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          )}
          <span
            className={`relative inline-flex h-2 w-2 rounded-full ${
              isConnected ? 'bg-emerald-500' : 'bg-slate-600'
            }`}
          />
        </span>
        <span className="font-semibold text-slate-200">
          {isConnected ? (
            <span className="flex items-center gap-1 text-emerald-400">
              <CheckCircle2 className="h-3 w-3" />
              FM24 Live Connected
            </span>
          ) : (
            <span className="text-slate-400">FM24 Offline</span>
          )}
        </span>
        {version && isConnected && (
          <span className="rounded bg-slate-800 px-1.5 py-0.2 font-mono text-[10px] text-slate-300">
            v{version}
          </span>
        )}
      </div>

      {/* Sync Action Button */}
      {isConnected && (
        <button
          type="button"
          onClick={onSync}
          disabled={isSyncing}
          className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-emerald-700/60 bg-emerald-950/40 px-2.5 py-1 font-semibold text-emerald-300 transition-all hover:bg-emerald-900/60 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSyncing ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Membaca RAM...</span>
            </>
          ) : (
            <>
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Sync Skuad</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
