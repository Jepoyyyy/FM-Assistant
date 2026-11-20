import '../bridge/tauriDesktopApi';

import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Player, Position, DatabaseQueryOptions, DatabaseQueryResult } from '../types';
import { PlayerAttributesModal } from '../components/PlayerAttributesModal';
import { DynamicSyncModal } from '../components/DynamicSyncModal';
import { FooterStatusBar } from '../components/FooterStatusBar';
import {
  Search,
  SlidersHorizontal,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
  LayoutGrid,
  Sparkles,
  Zap,
} from 'lucide-react';

const POSITIONS: Array<{ code: Position | 'ALL'; label: string }> = [
  { code: 'ALL', label: 'All Positions' },
  { code: 'GK', label: 'GK' },
  { code: 'DC', label: 'DC' },
  { code: 'DR', label: 'DR' },
  { code: 'DL', label: 'DL' },
  { code: 'WBR', label: 'WBR' },
  { code: 'WBL', label: 'WBL' },
  { code: 'DM', label: 'DM' },
  { code: 'MC', label: 'MC' },
  { code: 'MR', label: 'MR' },
  { code: 'ML', label: 'ML' },
  { code: 'AMC', label: 'AMC' },
  { code: 'AML', label: 'AML' },
  { code: 'AMR', label: 'AMR' },
  { code: 'STC', label: 'ST' },
];

export default function DatabaseScoutPage() {
  const [players, setPlayers] = useState<Player[]>([]);
  const [totalDatabase, setTotalDatabase] = useState(0);
  const [totalFiltered, setTotalFiltered] = useState(0);
  const [inGameDate, setInGameDate] = useState<string>('Live Calendar');
  const [isLiveConnected, setIsLiveConnected] = useState(false);
  const [livePid, setLivePid] = useState(5492);
  const [lastSyncTime, setLastSyncTime] = useState<string | undefined>();

  // Filter States
  const [search, setSearch] = useState('');
  const [selectedPos, setSelectedPos] = useState<Position | 'ALL'>('ALL');
  const [minCa, setMinCa] = useState<number>(0);
  const [minPa, setMinPa] = useState<number>(0);
  const [minRpa, setMinRpa] = useState<number>(0);
  const [maxAge, setMaxAge] = useState<number>(40);
  const [minHeadroom, setMinHeadroom] = useState<number>(0);
  const [foot, setFoot] = useState<'any' | 'left' | 'right' | 'both'>('any');
  const [wonderkidsOnly, setWonderkidsOnly] = useState(false);
  const [minPace, setMinPace] = useState<number>(0);
  const [minFinishing, setMinFinishing] = useState<number>(0);
  const [minTackling, setMinTackling] = useState<number>(0);
  const [minPassing, setMinPassing] = useState<number>(0);
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [transferTypeFilter, setTransferTypeFilter] = useState<'all' | 'permanent' | 'loan'>('all');

  const [sortBy, setSortBy] = useState<DatabaseQueryOptions['sortBy']>('rpa');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 100;

  // Selected Player for Modal
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null);

  // Sync Modal States
  const [isSyncModalOpen, setIsSyncModalOpen] = useState(false);
  const [syncPercent, setSyncPercent] = useState(0);
  const [syncStage, setSyncStage] = useState('hook');
  const [syncMessage, setSyncMessage] = useState('');
  const [isSyncComplete, setIsSyncComplete] = useState(false);
  const [syncedClubName, setSyncedClubName] = useState<string | undefined>();

  // Load Database Players via Desktop API
  const fetchPlayers = useCallback(async () => {
    if (typeof window === 'undefined' || !window.desktopAPI?.getAllDatabasePlayers) return;

    try {
      const res: DatabaseQueryResult = await window.desktopAPI.getAllDatabasePlayers({
        search: search.trim() || undefined,
        position: selectedPos === 'ALL' ? undefined : selectedPos,
        minCa: minCa > 0 ? minCa : undefined,
        minPa: minPa > 0 ? minPa : undefined,
        minRpa: minRpa > 0 ? minRpa : undefined,
        maxAge: maxAge < 40 ? maxAge : undefined,
        minHeadroom: minHeadroom > 0 ? minHeadroom : undefined,
        foot: foot !== 'any' ? foot : undefined,
        wonderkidsOnly: wonderkidsOnly || undefined,
        minPace: minPace > 0 ? minPace : undefined,
        minFinishing: minFinishing > 0 ? minFinishing : undefined,
        minTackling: minTackling > 0 ? minTackling : undefined,
        minPassing: minPassing > 0 ? minPassing : undefined,
        sortBy,
        sortDirection,
        transferType: transferTypeFilter !== 'all' ? transferTypeFilter : undefined,
        offset: (page - 1) * pageSize,
        limit: pageSize,
      });

      setPlayers(res.players || []);
      setTotalFiltered(res.totalFiltered ?? res.total ?? 0);
      setTotalDatabase(res.totalDatabase || 0);
      if (res.inGameDate) setInGameDate(res.inGameDate);
    } catch (err) {
      console.error('Failed to load database players:', err);
    }
  }, [
    search,
    selectedPos,
    minCa,
    minPa,
    minRpa,
    maxAge,
    minHeadroom,
    foot,
    wonderkidsOnly,
    minPace,
    minFinishing,
    minTackling,
    minPassing,
    sortBy,
    transferTypeFilter,
    sortDirection,
    page,
  ]);

  // Initial status check
  useEffect(() => {
    if (typeof window === 'undefined' || !window.desktopAPI?.checkFmStatus) return;
    const check = async () => {
      try {
        const status = await window.desktopAPI?.checkFmStatus();
        setIsLiveConnected(Boolean(status?.running));
        if (status?.pid) setLivePid(status.pid);
      } catch {
        setIsLiveConnected(false);
      }
    };
    check();
    fetchPlayers();
  }, [fetchPlayers]);

  // Handle Sync Button Click
  const handleStartSync = async () => {
    if (typeof window === 'undefined' || !window.desktopAPI?.startStreamingSync) return;

    setIsSyncModalOpen(true);
    setIsSyncComplete(false);
    setSyncPercent(5);
    setSyncStage('hook');
    setSyncMessage('Connecting to live fm.exe...');

    const unsubscribe = window.desktopAPI.onSyncProgress?.((progress) => {
      setSyncPercent(progress.percent);
      if (progress.stage) setSyncStage(progress.stage);
      if (progress.message) setSyncMessage(progress.message);
    });

    try {
      const res = await window.desktopAPI.startStreamingSync();
      if (res.success) {
        setInGameDate(res.inGameDate || 'Live Calendar');
        setSyncedClubName(res.clubName);
        setLastSyncTime(res.syncedAt);
        setSyncPercent(100);
        setIsSyncComplete(true);
        fetchPlayers();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setSyncMessage(`Sync failed: ${msg}`);
    } finally {
      unsubscribe?.();
    }
  };

  const totalPages = Math.max(1, Math.ceil(totalFiltered / pageSize));

  // Quick toggle sorting
  const handleSort = (col: DatabaseQueryOptions['sortBy']) => {
    if (sortBy === col) {
      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDirection('desc');
    }
    setPage(1);
  };

  // Quick Presets
  const applyWonderkidPreset = () => {
    setWonderkidsOnly(true);
    setMaxAge(21);
    setMinRpa(150);
    setMinHeadroom(25);
    setPage(1);
  };

  const clearAllFilters = () => {
    setSearch('');
    setSelectedPos('ALL');
    setMinCa(0);
    setMinPa(0);
    setMinRpa(0);
    setMaxAge(40);
    setMinHeadroom(0);
    setFoot('any');
    setWonderkidsOnly(false);
    setTransferTypeFilter('all');
    setMinPace(0);
    setMinFinishing(0);
    setMinTackling(0);
    setMinPassing(0);
    setSortBy('rpa');
    setSortDirection('desc');
    setPage(1);
  };

  return (
    <div className="min-h-screen bg-[#0a0f1d] text-slate-100 flex flex-col font-sans pb-12">
      {/* Top Application Header */}
      <header className="h-14 bg-[#0d1527] border-b border-[#1c283f] px-6 flex items-center justify-between z-30 select-none">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-[#059669] flex items-center justify-center font-bold text-white text-sm shadow-sm">
            FM
          </div>
          <div>
            <h1 className="text-sm font-bold text-slate-100 flex items-center gap-2">
              FM24 Global Database & Potential Scout
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#10b981]/15 text-[#34d399] border border-[#10b981]/30">
                64-bit Native
              </span>
            </h1>
            <p className="text-[11px] text-slate-400">
              Full in-game database explorer · Live memory sync · Sub-5ms query latency
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111b2e] border border-[#1e2d47] text-slate-300 hover:text-white hover:border-slate-500 text-xs transition-colors"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#38bdf8]" />
            <span>Tactical Workbench</span>
          </Link>

          <button
            onClick={handleStartSync}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#10b981] text-white text-xs font-bold transition-all shadow-md cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Sync Live FM24</span>
          </button>
        </div>
      </header>

      {/* Control & Filter Ribbon */}
      <div className="bg-[#0f172a] border-b border-[#1e2d47] p-4 flex flex-col gap-3">
        {/* Row 1: Search, Sliders & Quick Presets */}
        <div className="flex flex-wrap items-center gap-3">
          {/* Search Box */}
          <div className="relative flex-1 min-w-[260px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search by name, club, nationality, or division..."
              className="w-full pl-9 pr-3 py-1.5 rounded-lg bg-[#0b1120] border border-[#1e2d47] text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-[#38bdf8]"
            />
          </div>

          {/* Ability Range Filters */}
          <div className="flex items-center gap-1.5 text-xs bg-[#111b2e] border border-[#1e2d47] px-2.5 py-1 rounded-lg">
            <span className="text-[#38bdf8] font-bold">Min CA:</span>
            <input
              type="number"
              min={0}
              max={200}
              value={minCa || ''}
              onChange={(e) => {
                setMinCa(Number(e.target.value) || 0);
                setPage(1);
              }}
              placeholder="0"
              className="w-11 bg-[#090d16] border border-[#1e2c45] rounded px-1 py-0.5 text-center text-xs font-mono"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs bg-[#111b2e] border border-[#1e2d47] px-2.5 py-1 rounded-lg">
            <span className="text-[#f59e0b] font-bold">Min PA:</span>
            <input
              type="number"
              min={0}
              max={200}
              value={minPa || ''}
              onChange={(e) => {
                setMinPa(Number(e.target.value) || 0);
                setPage(1);
              }}
              placeholder="0"
              className="w-11 bg-[#090d16] border border-[#1e2c45] rounded px-1 py-0.5 text-center text-xs font-mono"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs bg-[#111b2e] border border-[#1e2d47] px-2.5 py-1 rounded-lg">
            <span className="text-[#34d399] font-bold">Min RPA:</span>
            <input
              type="number"
              min={0}
              max={200}
              value={minRpa || ''}
              onChange={(e) => {
                setMinRpa(Number(e.target.value) || 0);
                setPage(1);
              }}
              placeholder="0"
              className="w-11 bg-[#090d16] border border-[#1e2c45] rounded px-1 py-0.5 text-center text-xs font-mono"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs bg-[#111b2e] border border-[#1e2d47] px-2.5 py-1 rounded-lg">
            <span className="text-slate-300 font-medium">Max Age:</span>
            <input
              type="number"
              min={15}
              max={45}
              value={maxAge || ''}
              onChange={(e) => {
                setMaxAge(Number(e.target.value) || 40);
                setPage(1);
              }}
              className="w-11 bg-[#090d16] border border-[#1e2c45] rounded px-1 py-0.5 text-center text-xs font-mono"
            />
          </div>

          {/* Quick Preset: Wonderkids */}
          <button
            onClick={applyWonderkidPreset}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
              wonderkidsOnly
                ? 'bg-[#042f2e] border-[#10b981] text-[#34d399]'
                : 'bg-[#111b2e] border-[#1e2d47] text-slate-300 hover:border-slate-500'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#34d399]" />
            <span>U-21 Wonderkids</span>
          </button>
          {/* Quick Preset: Realistic Permanent Signings */}
          <button
            onClick={() => {
              setTransferTypeFilter((prev) => (prev === 'permanent' ? 'all' : 'permanent'));
              setPage(1);
            }}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
              transferTypeFilter === 'permanent'
                ? 'bg-[#042f2e] border-[#10b981] text-[#34d399]'
                : 'bg-[#111b2e] border-[#1e2d47] text-slate-300 hover:border-slate-500'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-[#34d399]" />
            <span>Realistic Permanent</span>
          </button>

          {/* Quick Preset: Realistic Loan Targets */}
          <button
            onClick={() => {
              setTransferTypeFilter((prev) => (prev === 'loan' ? 'all' : 'loan'));
              setPage(1);
            }}
            className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer border ${
              transferTypeFilter === 'loan'
                ? 'bg-[#0284c7]/25 border-[#38bdf8] text-[#38bdf8]'
                : 'bg-[#111b2e] border-[#1e2d47] text-slate-300 hover:border-slate-500'
            }`}
          >
            <Zap className="w-3.5 h-3.5 text-[#38bdf8]" />
            <span>Realistic Loan Targets</span>
          </button>

          {/* Advanced Filters Toggle */}
          <button
            onClick={() => setIsAdvancedOpen((prev) => !prev)}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#111b2e] border border-[#1e2d47] text-xs font-medium text-slate-300 hover:text-white transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#38bdf8]" />
            <span>Advanced Filters</span>
          </button>

          {/* Quick Sort Selector */}
          <div className="flex items-center gap-1.5 text-xs bg-[#111b2e] border border-[#1e2d47] px-2.5 py-1 rounded-lg ml-auto">
            <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
            <select
              value={sortBy}
              onChange={(e) => handleSort(e.target.value as DatabaseQueryOptions['sortBy'])}
              className="bg-transparent text-slate-200 text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="rpa" className="bg-[#0f172a]">
                Sort: Highest Realistic (RPA)
              </option>
              <option value="pa" className="bg-[#0f172a]">
                Sort: Highest Potential (PA)
              </option>
              <option value="ca" className="bg-[#0f172a]">
                Sort: Highest Current (CA)
              </option>
              <option value="headroom" className="bg-[#0f172a]">
                Sort: Largest Headroom (+N)
              </option>
              <option value="value" className="bg-[#0f172a]">
                Sort: Highest Market Value
              </option>
              <option value="age" className="bg-[#0f172a]">
                Sort: Youngest Prodigy
              </option>
            </select>
          </div>
        </div>

        {/* Row 2: Position Filter Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold text-slate-400 uppercase tracking-wider mr-1">Position:</span>
          {POSITIONS.map((pos) => {
            const isSelected = selectedPos === pos.code;
            return (
              <button
                key={pos.code}
                onClick={() => {
                  setSelectedPos(pos.code);
                  setPage(1);
                }}
                className={`px-2.5 py-0.5 rounded-md text-xs font-mono font-semibold transition-colors cursor-pointer border ${
                  isSelected
                    ? 'bg-[#059669] text-white border-[#10b981]'
                    : 'bg-[#111b2e] text-slate-300 border-[#1e2d47] hover:border-slate-500'
                }`}
              >
                {pos.label}
              </button>
            );
          })}

          <button
            onClick={clearAllFilters}
            className="ml-auto text-xs text-slate-500 hover:text-slate-300 underline cursor-pointer"
          >
            Clear all filters
          </button>
        </div>

        {/* Row 3: Collapsible Advanced Filters (Footedness, Headroom, Key Attribute thresholds) */}
        {isAdvancedOpen && (
          <div className="p-3 bg-[#0b1120] border border-[#1e2d47] rounded-xl flex flex-wrap items-center gap-4 text-xs animate-in fade-in duration-100">
            {/* Footedness */}
            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-medium">Preferred Foot:</span>
              <div className="flex items-center bg-[#111b2e] border border-[#1e2d47] rounded-md p-0.5">
                {(['any', 'left', 'right', 'both'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => {
                      setFoot(f);
                      setPage(1);
                    }}
                    className={`px-2 py-0.5 rounded text-[11px] capitalize cursor-pointer ${
                      foot === f ? 'bg-[#0284c7] text-white font-bold' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {f === 'both' ? 'Both (Either)' : f}
                  </button>
                ))}
              </div>
            </div>

            {/* Min Headroom */}
            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-medium">Min Headroom (+N CA):</span>
              <input
                type="number"
                min={0}
                max={100}
                value={minHeadroom || ''}
                onChange={(e) => {
                  setMinHeadroom(Number(e.target.value) || 0);
                  setPage(1);
                }}
                placeholder="+0"
                className="w-14 bg-[#111b2e] border border-[#1e2c45] rounded px-2 py-0.5 text-center text-xs font-mono text-[#34d399]"
              />
            </div>

            {/* Key Attribute Minimums */}
            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-medium">Min Pace:</span>
              <input
                type="number"
                min={0}
                max={20}
                value={minPace || ''}
                onChange={(e) => {
                  setMinPace(Number(e.target.value) || 0);
                  setPage(1);
                }}
                placeholder="1-20"
                className="w-12 bg-[#111b2e] border border-[#1e2c45] rounded px-1.5 py-0.5 text-center text-xs font-mono"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-medium">Min Finishing:</span>
              <input
                type="number"
                min={0}
                max={20}
                value={minFinishing || ''}
                onChange={(e) => {
                  setMinFinishing(Number(e.target.value) || 0);
                  setPage(1);
                }}
                placeholder="1-20"
                className="w-12 bg-[#111b2e] border border-[#1e2c45] rounded px-1.5 py-0.5 text-center text-xs font-mono"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-medium">Min Tackling:</span>
              <input
                type="number"
                min={0}
                max={20}
                value={minTackling || ''}
                onChange={(e) => {
                  setMinTackling(Number(e.target.value) || 0);
                  setPage(1);
                }}
                placeholder="1-20"
                className="w-12 bg-[#111b2e] border border-[#1e2c45] rounded px-1.5 py-0.5 text-center text-xs font-mono"
              />
            </div>

            <div className="flex items-center gap-2">
              <span className="text-slate-400 font-medium">Min Passing:</span>
              <input
                type="number"
                min={0}
                max={20}
                value={minPassing || ''}
                onChange={(e) => {
                  setMinPassing(Number(e.target.value) || 0);
                  setPage(1);
                }}
                placeholder="1-20"
                className="w-12 bg-[#111b2e] border border-[#1e2c45] rounded px-1.5 py-0.5 text-center text-xs font-mono"
              />
            </div>
          </div>
        )}
      </div>

      {/* Main Database Table Content */}
      <div className="flex-1 overflow-x-auto p-4 flex flex-col">
        <div className="w-full bg-[#0d1527] border border-[#1c283f] rounded-xl overflow-hidden shadow-xl flex flex-col flex-1">
          {/* Table Header Bar */}
          <div className="grid grid-cols-12 bg-[#090d16] border-b border-[#1c2a42] px-4 py-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-400 select-none">
            <span className="col-span-1">#</span>
            <span
              className="col-span-3 cursor-pointer hover:text-white"
              onClick={() => handleSort('name')}
            >
              Player Name
            </span>
            <span
              className="col-span-1 text-center cursor-pointer hover:text-white"
              onClick={() => handleSort('age')}
            >
              Age / Pos
            </span>
            <span className="col-span-3">Club & Division</span>
            <span
              className="col-span-1 text-center cursor-pointer hover:text-white text-[#38bdf8]"
              onClick={() => handleSort('ca')}
            >
              CA
            </span>
            <span
              className="col-span-1 text-center cursor-pointer hover:text-white text-[#f59e0b]"
              onClick={() => handleSort('pa')}
            >
              PA
            </span>
            <span
              className="col-span-1 text-center cursor-pointer hover:text-white text-[#34d399]"
              onClick={() => handleSort('rpa')}
            >
              ★ RPA
            </span>
            <span
              className="col-span-1 text-right cursor-pointer hover:text-white"
              onClick={() => handleSort('value')}
            >
              Value
            </span>
          </div>

          {/* Table Body Rows */}
          <div className="divide-y divide-[#182338] overflow-y-auto flex-1">
            {players.length > 0 ? (
              players.map((p, idx) => {
                const rank = (page - 1) * pageSize + idx + 1;
                const naturalPos = p.positions?.[0]?.position || 'STC';
                const caVal = p.ca ?? 0;
                const paVal = p.pa ?? caVal;
                const rpaVal = p.rpa ?? caVal;
                const headroom = Math.max(0, paVal - caVal);

                return (
                  <div
                    key={p.id}
                    onClick={() => setSelectedPlayer(p)}
                    className="grid grid-cols-12 items-center px-4 py-2.5 text-xs hover:bg-[#131f36] transition-colors cursor-pointer group"
                  >
                    <span className="col-span-1 text-slate-500 font-mono text-[11px]">{rank}</span>
                    <div className="col-span-3 truncate pr-2">
                      <span className="font-bold text-slate-100 group-hover:text-[#38bdf8] transition-colors">
                        {p.name}
                      </span>
                      {p.nationality && (
                        <span className="ml-2 text-[10px] text-slate-400 font-mono">{p.nationality}</span>
                      )}
                    </div>
                    <div className="col-span-1 flex items-center justify-center gap-1.5 font-mono">
                      <span className="text-slate-300">{p.age}</span>
                      <span className="px-1.5 py-0.2 rounded bg-[#0b1322] border border-[#1e2d47] text-[10px] text-[#34d399] font-bold">
                        {naturalPos}
                      </span>
                    </div>
                    <div className="col-span-3 truncate text-slate-300 text-[11px] pr-2">
                      <span>{p.club || 'Free Agent'}</span>
                      {p.division && (
                        <span className="text-slate-500 text-[10px] ml-1.5 truncate">({p.division})</span>
                      )}
                    </div>
                    <span className="col-span-1 text-center font-mono font-bold text-[#38bdf8]">{caVal}</span>
                    <span className="col-span-1 text-center font-mono font-bold text-[#f59e0b]">{paVal}</span>
                    <div className="col-span-1 text-center font-mono">
                      <span className="font-bold text-[#34d399]">{rpaVal}</span>
                      {headroom > 0 && <span className="text-[9.5px] text-slate-500 ml-1">(+{headroom})</span>}
                    </div>
                    <span className="col-span-1 text-right font-mono text-slate-300">
                      {p.displayValue ? `€${(p.displayValue / 1_000_000).toFixed(1)}M` : '-'}
                    </span>
                  </div>
                );
              })
            ) : (
              <div className="p-12 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                <SlidersHorizontal className="w-8 h-8 text-slate-600 mb-1" />
                <p className="font-semibold text-slate-300">No players match the active filter criteria.</p>
                <p className="text-xs text-slate-500">
                  {totalDatabase === 0
                    ? 'Database is currently empty. Click "Sync Live FM24" to extract all 62,844+ players from memory.'
                    : 'Try clearing search filters or broadening CA / PA criteria.'}
                </p>
              </div>
            )}
          </div>

          {/* Pagination Toolbar */}
          <div className="bg-[#090d16] border-t border-[#1c2a42] px-4 py-2.5 flex items-center justify-between text-xs text-slate-400 select-none">
            <span>
              Showing <strong className="text-slate-200">{players.length > 0 ? (page - 1) * pageSize + 1 : 0}</strong>{' '}
              to <strong className="text-slate-200">{Math.min(totalFiltered, page * pageSize)}</strong> of{' '}
              <strong className="text-slate-200">{totalFiltered.toLocaleString()}</strong> filtered players (Database:{' '}
              {totalDatabase.toLocaleString()})
            </span>

            <div className="flex items-center gap-2">
              <button
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded bg-[#111b2e] border border-[#1e2d47] text-slate-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" /> Previous
              </button>
              <span className="font-mono text-slate-300">
                Page {page} of {totalPages}
              </span>
              <button
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded bg-[#111b2e] border border-[#1e2d47] text-slate-300 hover:text-white disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 cursor-pointer"
              >
                Next <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Selected Player Attributes Modal (FigCraft Senior UI/UX Redesign) */}
      {selectedPlayer && (
        <PlayerAttributesModal player={selectedPlayer} onClose={() => setSelectedPlayer(null)} />
      )}

      {/* Progressive Live Sync Modal */}
      <DynamicSyncModal
        isOpen={isSyncModalOpen}
        percent={syncPercent}
        stage={syncStage}
        message={syncMessage}
        isComplete={isSyncComplete}
        inGameDate={inGameDate}
        totalPlayers={totalDatabase}
        clubName={syncedClubName}
        onClose={() => setIsSyncModalOpen(false)}
      />

      {/* Persistent In-Game Calendar Footer */}
      <FooterStatusBar
        isConnected={isLiveConnected}
        pid={livePid}
        inGameDate={inGameDate}
        totalPlayers={totalDatabase}
        lastSyncTime={lastSyncTime}
      />
    </div>
  );
}
