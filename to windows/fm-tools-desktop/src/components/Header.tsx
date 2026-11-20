'use client';

import React from 'react';
import { Link } from 'react-router-dom';
import { LiveGameSyncButton } from './LiveGameSyncButton';
export type WorkspaceStage = 'build' | 'diagnose' | 'improve' | 'compare';

interface HeaderProps {
  activeStage?: WorkspaceStage;
  onSelectStage?: (stage: WorkspaceStage) => void;
  onOpenRecommender?: () => void;
  onOpenSandbox?: () => void;
  onOpenImporter?: () => void;
  onOpenTacticPreview?: () => void;
  liveStatus?: 'connected' | 'disconnected' | 'connecting';
  fmVersion?: string;
  isLiveSyncing?: boolean;
  onLiveSync?: () => void | Promise<void>;
}
export function Header({
  activeStage = 'build',
  onSelectStage,
  onOpenRecommender = () => {},
  onOpenSandbox = () => {},
  onOpenImporter = () => {},
  onOpenTacticPreview,
  liveStatus,
  fmVersion,
  isLiveSyncing = false,
  onLiveSync,
}: HeaderProps) {
  return (
    <header className="bg-slate-900/90 border-b border-slate-800/80 backdrop-blur-md sticky top-0 z-40 px-4 sm:px-6 py-2.5">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-3">
        {/* Brand Logo & Title */}
        <div className="flex items-center justify-between w-full md:w-auto gap-3">
          <div className="flex items-center gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <Link to="/" className="font-bold text-sm text-slate-100 tracking-tight hover:text-emerald-400 transition-colors">
                  Tactical Builder
                </Link>
                <Link
                  to="/database"
                  className="ml-1 px-2 py-0.5 rounded-md bg-[#059669]/20 text-[#34d399] border border-[#059669]/40 text-xs font-semibold hover:bg-[#059669]/30 transition-colors flex items-center gap-1"
                >
                  <span>Database</span>
                </Link>
                <Link
                  to="/match-intel"
                  className="px-2 py-0.5 rounded-md bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-semibold hover:bg-amber-500/30 transition-colors flex items-center gap-1"
                >
                  <span>Match Intel</span>
                </Link>
                <Link
                  to="/development"
                  className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-500/40 text-xs font-semibold hover:bg-sky-500/30 transition-colors flex items-center gap-1"
                >
                  <span>Development</span>
                </Link>
                <Link
                  to="/editor"
                  className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-xs font-semibold hover:bg-emerald-500/30 transition-colors flex items-center gap-1"
                >
                  <span>Editor</span>
                </Link>
              </div>
            </div>
          </div>

          {/* Quick Import Mobile */}
          <button
            onClick={onOpenImporter}
            className="md:hidden px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs flex items-center transition-colors cursor-pointer"
          >
            <span>Import</span>
          </button>
        </div>

        {/* 4-Stage Workflow Tabs */}
        {onSelectStage && (
          <nav
            aria-label="Alur Taktis"
            className="flex w-full md:w-auto items-center overflow-x-auto bg-slate-950/70 p-1 rounded-xl border border-slate-800/80 text-xs font-medium text-slate-400"
          >
            <button
              onClick={() => onSelectStage('build')}
              className={`px-3 py-1.5 rounded-lg transition-all flex shrink-0 items-center gap-1.5 cursor-pointer ${
                activeStage === 'build'
                  ? 'bg-slate-800/90 text-emerald-400 font-semibold shadow-xs border border-slate-700/50'
                  : 'hover:text-slate-200'
              }`}
            >
              <span>Build</span>
            </button>
            <Link
              to="/player-matrix"
              className="px-3 py-1.5 rounded-lg transition-all flex shrink-0 items-center gap-1.5 cursor-pointer hover:text-slate-200"
            >
              <span>Player Lab</span>
            </Link>
            <button
              onClick={() => onSelectStage('diagnose')}
              className={`px-3 py-1.5 rounded-lg transition-all flex shrink-0 items-center gap-1.5 cursor-pointer ${
                activeStage === 'diagnose'
                  ? 'bg-slate-800/90 text-emerald-400 font-semibold shadow-xs border border-slate-700/50'
                  : 'hover:text-slate-200'
              }`}
            >
              <span>Diagnose</span>
            </button>
            <button
              onClick={() => {
                onSelectStage('improve');
                onOpenRecommender();
              }}
              className={`px-3 py-1.5 rounded-lg transition-all flex shrink-0 items-center gap-1.5 cursor-pointer ${
                activeStage === 'improve'
                  ? 'bg-slate-800/90 text-emerald-400 font-semibold shadow-xs border border-slate-700/50'
                  : 'hover:text-slate-200'
              }`}
            >
              <span>Improve</span>
            </button>
            <button
              onClick={() => {
                onSelectStage('compare');
                onOpenSandbox();
              }}
              className={`px-3 py-1.5 rounded-lg transition-all flex shrink-0 items-center gap-1.5 cursor-pointer ${
                activeStage === 'compare'
                  ? 'bg-slate-800/90 text-emerald-400 font-semibold shadow-xs border border-slate-700/50'
                  : 'hover:text-slate-200'
              }`}
            >
              <span>Compare</span>
            </button>
          </nav>
        )}

        {/* Action Buttons: Live Sync, Import Skuad (Primary), Kecocokan Skuad, Sandbox */}
        <div className="hidden md:flex items-center gap-2 shrink-0">
          {liveStatus && onLiveSync && (
            <LiveGameSyncButton
              status={liveStatus}
              version={fmVersion}
              isSyncing={isLiveSyncing}
              onSync={onLiveSync}
            />
          )}

          <button
            onClick={onOpenImporter}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs shadow-sm flex items-center shrink-0 transition-colors cursor-pointer"
            title="Impor data skuad pemain FM24 (HTML)"
          >
            <span>Import Skuad</span>
          </button>

          <button
            onClick={onOpenRecommender}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-medium text-xs border border-slate-700/70 shadow-xs flex items-center shrink-0 transition-colors cursor-pointer"
            title="Dapatkan rekomendasi 3 formasi terbaik sesuai kecocokan skuad"
          >
            <span>Kecocokan Skuad</span>
          </button>

          <button
            onClick={onOpenSandbox}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-medium text-xs border border-slate-700/70 shadow-xs flex items-center shrink-0 transition-colors cursor-pointer"
            title="Stress-test taktik Anda melawan 8 lawan pada 3 kapasitas berbeda"
          >
            <span>Sandbox Tanding</span>
          </button>

          {onOpenTacticPreview && (
            <button
              onClick={onOpenTacticPreview}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white font-medium text-xs border border-slate-700/70 shadow-xs flex items-center shrink-0 transition-colors cursor-pointer"
              title="Lihat skema implementasi taktis, pergerakan In/Out of Possession, dan pemain kunci"
            >
              <span>Tactic Preview</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
