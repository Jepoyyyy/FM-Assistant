import React, { useEffect, useMemo, useState } from 'react';
import { Header } from '../components/Header';
import { getDesktopApi } from '../bridge/tauriDesktopApi';
import { ClubSummary, MatchIntelQueryOptions, OpponentExploits } from '../types/assistant';

const FORMATION_PRESETS = [
  '4-3-3 DM Wide',
  '4-2-3-1 Gegenpress',
  '4-4-2 Narrow Diamond',
  '4-3-1-2 Narrow',
  '3-4-2-1 Box',
  '5-3-2 Wing-Backs',
  '4-4-2 Classic',
  '3-5-2',
];

export default function MatchIntelPage() {
  const [data, setData] = useState<OpponentExploits | null>(null);
  const [clubs, setClubs] = useState<ClubSummary[]>([]);
  const [clubSearch, setClubSearch] = useState<string>('');
  const [selectedClubId, setSelectedClubId] = useState<number | undefined>(undefined);
  const [selectedFormation, setSelectedFormation] = useState<string>('4-3-3 DM Wide');
  const [formationTouched, setFormationTouched] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [copied, setCopied] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const filteredClubs = useMemo(() => {
    const q = clubSearch.trim().toLowerCase();
    if (!q) return clubs;
    return clubs.filter(
      (c) => c.clubName.toLowerCase().includes(q) || c.division.toLowerCase().includes(q)
    );
  }, [clubs, clubSearch]);

  const loadClubs = async () => {
    try {
      const api = getDesktopApi();
      if (api.listScoutClubs) {
        const list = await api.listScoutClubs(true);
        setClubs(list);
      }
    } catch (err) {
      console.warn('Failed to load scout clubs:', err);
    }
  };

  const fetchIntel = async (overrideOpts?: MatchIntelQueryOptions) => {
    setLoading(true);
    setError(null);
    try {
      const api = getDesktopApi();
      const hasClub = overrideOpts?.opponentClubId !== undefined || selectedClubId !== undefined;
      const queryOpts: MatchIntelQueryOptions | undefined =
        overrideOpts ??
        (hasClub || formationTouched
          ? { opponentClubId: selectedClubId, opponentFormation: selectedFormation }
          : undefined);
      const res = await api.getNextMatchIntel(queryOpts);
      setData(res);
    } catch (err) {
      console.error('Failed to load match intel:', err);
      setError('Failed to fetch opponent match intel from database.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadClubs();
    fetchIntel();
  }, []);

  const handleClubChange = (rawVal: string) => {
    const parsed = rawVal ? Number(rawVal) : undefined;
    const nextClubId = parsed && Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
    setSelectedClubId(nextClubId);
    fetchIntel(
      nextClubId || formationTouched
        ? { opponentClubId: nextClubId, opponentFormation: formationTouched || nextClubId ? selectedFormation : undefined }
        : undefined
    );
  };

  const handleFormationChange = (nextFormation: string) => {
    setSelectedFormation(nextFormation);
    setFormationTouched(true);
    fetchIntel({
      opponentClubId: selectedClubId,
      opponentFormation: nextFormation,
    });
  };

  const handleRescan = async () => {
    await loadClubs();
    await fetchIntel();
  };

  const handleCopyToClipboard = async () => {
    if (!data || !data.oppositionInstructions) return;
    const lines = [
      `=== FM24 OPPOSITION INSTRUCTIONS: vs ${data.clubName} (${data.formationName}) ===`,
      `Danger Rating: ${data.dangerRating}/100`,
      '',
      ...data.oppositionInstructions.map((oi) => {
        const details = [];
        if (oi.tightMarking !== 'Default') details.push(`Marking: ${oi.tightMarking}`);
        if (oi.triggerPress !== 'Default') details.push(`Press: ${oi.triggerPress}`);
        if (oi.tackling !== 'Default') details.push(`Tackling: ${oi.tackling}`);
        if (oi.showOntoFoot !== 'None' && oi.showOntoFoot !== 'Default') details.push(`Foot: Show Onto ${oi.showOntoFoot}`);
        const instructionStr = details.length > 0 ? details.join(' | ') : 'Default coverage';
        return `[${oi.position}] ${oi.playerName}: ${instructionStr} (${oi.reasoning})`;
      }),
      '',
      `=== RECOMMENDED TEAM INSTRUCTIONS ===`,
      ...data.tacticalTweak.recommendedTeamInstructions.map((ti) => `- ${ti}`),
    ];
    const text = lines.join('\n');

    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.left = '-999999px';
        textArea.style.top = '-999999px';
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.warn('Clipboard write failed:', err);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0f1d] text-slate-100 flex flex-col font-sans">
      <Header />

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* Page Banner / Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-xs font-semibold uppercase tracking-wider">
                Module 1
              </span>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Next Match Scouting & Opponent Intel
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Select opponent club &amp; expected formation from synced SQLite scouting data for 5-vector vulnerability extraction and Opposition Instructions.
            </p>
          </div>

          <button
            onClick={handleRescan}
            disabled={loading}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded text-xs font-medium transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <span className={`inline-block w-2 h-2 rounded-full ${loading ? 'bg-amber-400 animate-pulse' : 'bg-emerald-400'}`} />
            {loading ? 'Scanning RAM...' : 'Re-Scan Opponent'}
          </button>
        </div>

        {/* Opponent Selector Controls */}
        <div className="bg-[#111b2e] border border-slate-800 rounded p-4 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <div>
            <label htmlFor="opponent-club-search" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Filter Opponent Club
            </label>
            <input
              id="opponent-club-search"
              aria-label="Search opponent club"
              type="text"
              value={clubSearch}
              onChange={(e) => setClubSearch(e.target.value)}
              placeholder="Filter club or league..."
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label htmlFor="opponent-club-select" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Opponent Club ({filteredClubs.length} available)
            </label>
            <select
              id="opponent-club-select"
              aria-label="Select opponent club"
              value={selectedClubId ?? ''}
              onChange={(e) => handleClubChange(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="">-- Pilih Klub Lawan --</option>
              {filteredClubs.map((c) => (
                <option key={c.clubId} value={c.clubId}>
                  {c.clubName}
                  {c.division ? ` (${c.division})` : ''} — Avg CA {Math.round(c.avgCa)} ({c.playerCount})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="opponent-formation-select" className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Expected Opponent Formation
            </label>
            <select
              id="opponent-formation-select"
              aria-label="Select opponent formation"
              value={selectedFormation}
              onChange={(e) => handleFormationChange(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-700 rounded text-xs text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              {FORMATION_PRESETS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-950/40 border border-red-800/80 rounded text-xs text-red-300">
            {error}
          </div>
        )}

        {loading && !data && (
          <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
            <div className="w-8 h-8 border-2 border-amber-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm">Hooking into FM24 process and decoding opponent tactics...</p>
          </div>
        )}

        {data && (
          <>
            {/* 1. Opponent Overview Card */}
            <div className="bg-[#111b2e] border border-slate-800 rounded p-5 flex flex-col md:flex-row items-start md:items-center justify-between gap-6 shadow-sm">
              <div className="space-y-1">
                <span className="text-xs uppercase tracking-wider font-semibold text-slate-400">
                  Upcoming Match Fixture
                </span>
                <div className="flex items-baseline gap-3">
                  <h2 className="text-2xl font-extrabold text-white tracking-tight">
                    {data.clubName}
                  </h2>
                  <span className="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 font-mono">
                    ID: {data.clubId}
                  </span>
                </div>
                <p className="text-sm text-slate-300">
                  Formation: <span className="font-semibold text-emerald-400">{data.formationName}</span>
                </p>
              </div>

              {/* Danger Score Gauge */}
              <div className="flex items-center gap-4 bg-slate-900/80 px-5 py-3 rounded border border-slate-800">
                <div className="text-right">
                  <div className="text-xs text-slate-400 uppercase font-semibold">Danger Score</div>
                  <div className="text-xs text-slate-500">Based on Squad CA</div>
                </div>
                <div
                  className={`text-2xl font-black font-mono px-3 py-1 rounded border ${
                    data.dangerRating >= 80
                      ? 'bg-red-950/60 text-red-400 border-red-800/80'
                      : data.dangerRating >= 60
                      ? 'bg-amber-950/60 text-amber-400 border-amber-800/80'
                      : 'bg-emerald-950/60 text-emerald-400 border-emerald-800/80'
                  }`}
                >
                  {data.dangerRating}<span className="text-xs font-normal text-slate-400">/100</span>
                </div>
              </div>
            </div>

            {/* Unselected / Empty DB Honest Guidance */}
            {data.clubId === 0 ? (
              <div className="bg-[#111b2e] border border-slate-800 rounded p-6 text-center space-y-2">
                <h3 className="text-sm font-bold text-amber-300 uppercase tracking-wider">
                  {clubs.length === 0 ? 'Synced Scouting Database Kosong' : 'Pilih Klub Lawan Untuk Dianalisis'}
                </h3>
                <p className="text-xs text-slate-300 max-w-2xl mx-auto leading-relaxed">
                  {clubs.length === 0
                    ? 'Jalankan Sync Live RAM Database terlebih dahulu di Tactical Builder atau Database Scout agar daftar klub lawan dari FM24 tersedia untuk analisis.'
                    : 'Pilih klub lawan dan formasi yang diperkirakan pada dropdown di atas untuk menghasilkan 5-vector vulnerability analysis dan Opposition Instructions.'}
                </p>
              </div>
            ) : (
              <>
            {/* 2. Tactical Recommendation: Structural Overhaul Alert vs Surgical Tweaks */}
            {data.tacticalTweak.isOverhaulRecommended ? (
              <div className="bg-amber-950/30 border-2 border-amber-500/80 rounded p-5 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-amber-500 animate-ping" />
                    <h3 className="text-base font-bold text-amber-400 uppercase tracking-wide">
                      Structural Overhaul Alert (High Tactical Risk)
                    </h3>
                  </div>
                  <div className="flex items-center gap-3 text-xs font-mono">
                    <span className="text-slate-400">Current Tactic: <strong className="text-slate-200">{Math.round(data.tacticalTweak.currentTacticWinProb * 100)}%</strong></span>
                    <span className="text-slate-400">Surgical Tweak: <strong className="text-slate-200">{Math.round(data.tacticalTweak.tweakTacticWinProb * 100)}%</strong></span>
                    <span className="text-emerald-400 font-bold bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-800">
                      Overhaul: {data.tacticalTweak.overhaulWinProb ? Math.round(data.tacticalTweak.overhaulWinProb * 100) : 0}% (+{Math.round(((data.tacticalTweak.overhaulWinProb || 0) - data.tacticalTweak.tweakTacticWinProb) * 100)}% Δ)
                    </span>
                  </div>
                </div>

                <p className="text-sm text-amber-200/90 leading-relaxed">
                  {data.tacticalTweak.overhaulReasoning}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2 text-xs">
                  <span className="text-slate-300 font-semibold">Recommended Shape Shift:</span>
                  <span className="px-3 py-1 bg-amber-500/20 text-amber-300 border border-amber-500/40 rounded font-bold font-mono">
                    {data.tacticalTweak.overhaulFormationName}
                  </span>
                  <span className="text-slate-400">
                    Team Instructions: {data.tacticalTweak.recommendedTeamInstructions.join(' • ')}
                  </span>
                </div>
              </div>
            ) : (
              <div className="bg-emerald-950/30 border border-emerald-500/50 rounded p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                    <h3 className="text-sm font-bold text-emerald-400 uppercase tracking-wide">
                      Surgical Micro-Tweaks (Tactical Familiarity 100% Preserved)
                    </h3>
                  </div>
                  <p className="text-xs text-slate-300 mt-1">
                    Your base formation is sound against {data.clubName}. Apply the targeted Opposition Instructions and Team Instructions below without changing shape.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs font-mono shrink-0">
                  <span className="px-2.5 py-1 bg-slate-900 text-slate-300 rounded border border-slate-800">
                    Projected Win: {Math.round(data.tacticalTweak.tweakTacticWinProb * 100)}%
                  </span>
                  <span className="px-2.5 py-1 bg-emerald-900/60 text-emerald-300 rounded border border-emerald-700">
                    TIs: {data.tacticalTweak.recommendedTeamInstructions.join(', ')}
                  </span>
                </div>
              </div>
            )}

            {/* 3. Top 3 Vulnerability Vectors */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm uppercase tracking-wider font-bold text-slate-300">
                  Top 3 Exploitable Vulnerabilities
                </h3>
                <span className="text-xs text-slate-500">Evaluated from 5 Tactical Vectors</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {data.top3Weaknesses.map((w, idx) => (
                  <div
                    key={idx}
                    className="bg-[#111b2e] border border-slate-800 rounded p-4 flex flex-col justify-between hover:border-slate-700 transition-colors"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="px-2 py-0.5 text-[10px] uppercase font-bold tracking-wider rounded bg-slate-800 text-slate-400 border border-slate-700 font-mono">
                          Vector {idx + 1}: {w.category.replace('_', ' ')}
                        </span>
                        {w.targetPlayerName && (
                          <span className="text-[11px] font-semibold text-amber-400 truncate max-w-[180px]" title={w.targetPlayerName}>
                            Target: {w.targetPlayerName}
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-white mb-1.5">{w.title}</h4>
                      <p className="text-xs text-slate-300 leading-relaxed">{w.description}</p>
                    </div>

                    <div className="mt-4 pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
                      <span>Action: Target with high pressing & balls behind</span>
                      <span className="text-emerald-400 font-semibold">Priority High</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* 4. Opposition Instructions (OIs) Cheatsheet Table */}
            <div className="bg-[#111b2e] border border-slate-800 rounded overflow-hidden shadow-sm">
              <div className="p-4 border-b border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-900/60">
                <div>
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">
                    Automated Opposition Instructions (OIs) Cheatsheet
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Ready-to-input instructions calculated against opponent starter attributes.
                  </p>
                </div>

                <button
                  onClick={handleCopyToClipboard}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-xs font-semibold transition-all flex items-center gap-1.5 shadow-sm cursor-pointer"
                  title="Copy formatted Opposition Instructions to clipboard"
                >
                  <span>{copied ? '✓ Copied to Clipboard!' : '📋 Copy All OIs'}</span>
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-950/70 border-b border-slate-800 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-4">Player & Pos</th>
                      <th className="py-3 px-3">Tight Marking</th>
                      <th className="py-3 px-3">Trigger Press</th>
                      <th className="py-3 px-3">Tackling</th>
                      <th className="py-3 px-3">Show Onto Foot</th>
                      <th className="py-3 px-4">Tactical Reasoning</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-200">
                    {data.oppositionInstructions.map((oi) => (
                      <tr key={oi.playerUid} className="hover:bg-slate-800/40 transition-colors">
                        <td className="py-3 px-4">
                          <div className="font-bold text-white">{oi.playerName}</div>
                          <span className="text-[10px] text-slate-400 font-mono">{oi.position}</span>
                        </td>
                        <td className="py-3 px-3 font-mono">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] ${
                              oi.tightMarking === 'Always'
                                ? 'bg-amber-950/60 text-amber-300 border border-amber-800 font-bold'
                                : 'text-slate-400'
                            }`}
                          >
                            {oi.tightMarking}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] ${
                              oi.triggerPress === 'Always'
                                ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800 font-bold'
                                : 'text-slate-400'
                            }`}
                          >
                            {oi.triggerPress}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] ${
                              oi.tackling === 'Harder'
                                ? 'bg-red-950/60 text-red-300 border border-red-800 font-bold'
                                : 'text-slate-400'
                            }`}
                          >
                            {oi.tackling}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono">
                          <span
                            className={`px-2 py-0.5 rounded text-[11px] ${
                              oi.showOntoFoot !== 'None' && oi.showOntoFoot !== 'Default'
                                ? 'bg-sky-950/60 text-sky-300 border border-sky-800 font-bold'
                                : 'text-slate-500'
                            }`}
                          >
                            {oi.showOntoFoot}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-slate-300 text-[11px] leading-relaxed max-w-md">
                          {oi.reasoning}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}
