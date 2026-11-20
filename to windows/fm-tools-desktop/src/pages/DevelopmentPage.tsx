import React, { useEffect, useState } from 'react';
import { Header } from '../components/Header';
import { getDesktopApi } from '../bridge/tauriDesktopApi';
import { PlayerDevelopmentRecord, MentoringBlueprint } from '../types/assistant';

export default function DevelopmentPage() {
  const [activeTab, setActiveTab] = useState<'radar' | 'mentoring'>('radar');
  const [players, setPlayers] = useState<PlayerDevelopmentRecord[]>([]);
  const [mentoring, setMentoring] = useState<MentoringBlueprint | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [ageFilter, setAgeFilter] = useState<'all' | 'u21' | 'u18'>('all');
  const [error, setError] = useState<string | null>(null);

  const fetchData = async () => {
    setLoading(true);
    setError(null);
    try {
      const api = getDesktopApi();
      const [radarRes, mentoringRes] = await Promise.all([
        api.getSquadDevelopmentRadar(),
        api.getMentoringBlueprint(),
      ]);
      setPlayers(radarRes);
      setMentoring(mentoringRes);
    } catch (err) {
      console.error('Failed to load squad development data:', err);
      setError('Failed to fetch development radar from FM24.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const filteredPlayers = players.filter((p) => {
    if (ageFilter === 'u21') return p.age <= 21;
    if (ageFilter === 'u18') return p.age <= 18;
    return true;
  });

  return (
    <div className="min-h-screen bg-[#0a0f1d] text-slate-100 flex flex-col font-sans">
      <Header />

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {/* Page Banner / Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-300 border border-sky-500/40 text-xs font-semibold uppercase tracking-wider">
                Module 2
              </span>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Squad Development & Mentoring Radar
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Raw precision hidden attributes, deterministic RPA, dynamic mentoring allocation, and playing time loan watchdog.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="bg-slate-900 border border-slate-800 rounded p-1 flex items-center text-xs">
              <button
                onClick={() => setActiveTab('radar')}
                className={`px-3 py-1.5 rounded transition-colors cursor-pointer font-medium ${
                  activeTab === 'radar'
                    ? 'bg-sky-600 text-white font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Wonderkid Radar
              </button>
              <button
                onClick={() => setActiveTab('mentoring')}
                className={`px-3 py-1.5 rounded transition-colors cursor-pointer font-medium ${
                  activeTab === 'mentoring'
                    ? 'bg-sky-600 text-white font-bold'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Mentoring Blueprint
              </button>
            </div>

            <button
              onClick={fetchData}
              disabled={loading}
              className="px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded text-xs font-medium transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <span className={`inline-block w-2 h-2 rounded-full ${loading ? 'bg-sky-400 animate-pulse' : 'bg-emerald-400'}`} />
              {loading ? 'Reading RAM...' : 'Re-Scan Skuad'}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-950/40 border border-red-800/80 rounded text-xs text-red-300">
            {error}
          </div>
        )}

        {loading && players.length === 0 && (
          <div className="py-20 flex flex-col items-center justify-center text-slate-400 gap-3">
            <div className="w-8 h-8 border-2 border-sky-500 border-t-transparent rounded-full animate-spin" />
            <p className="text-sm">Reading raw precision personality & competitive memory bytes...</p>
          </div>
        )}

        {/* Empty State when no players are loaded */}
        {activeTab === 'radar' && players.length === 0 && !loading && (
          <div className="bg-[#111b2e] border border-slate-800 rounded p-8 text-center text-slate-400 my-6">
            <h3 className="font-bold text-white text-base mb-1">No Squad Players Found</h3>
            <p className="text-xs max-w-md mx-auto text-slate-400">
              No players found for your club. Ensure FM24 is running and click "Sync Database" to load squad metrics.
            </p>
          </div>
        )}

        {/* TAB 1: WONDERKID RADAR */}
        {activeTab === 'radar' && players.length > 0 && (
          <div className="space-y-4">
            {/* Filters & KPI Bar */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-[#111b2e] border border-slate-800 rounded p-4">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-400">Filter Umur:</span>
                <button
                  onClick={() => setAgeFilter('all')}
                  className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer transition-colors ${
                    ageFilter === 'all'
                      ? 'bg-slate-700 text-white font-bold border border-slate-600'
                      : 'bg-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  Semua ({players.length})
                </button>
                <button
                  onClick={() => setAgeFilter('u21')}
                  className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer transition-colors ${
                    ageFilter === 'u21'
                      ? 'bg-sky-700 text-white font-bold border border-sky-500'
                      : 'bg-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  U-21 ({players.filter((p) => p.age <= 21).length})
                </button>
                <button
                  onClick={() => setAgeFilter('u18')}
                  className={`px-2.5 py-1 rounded text-xs font-mono cursor-pointer transition-colors ${
                    ageFilter === 'u18'
                      ? 'bg-emerald-700 text-white font-bold border border-emerald-500'
                      : 'bg-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  U-18 Akademi ({players.filter((p) => p.age <= 18).length})
                </button>
              </div>

              <div className="flex items-center gap-4 text-xs font-mono">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                  <span className="text-slate-300">Fast-Track (Prof 15+, Amb 12+)</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                  <span className="text-slate-300">Needs Guidance (11-14)</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400" />
                  <span className="text-slate-300">Danger Slacker (≤10)</span>
                </span>
              </div>
            </div>

            {/* Wonderkid Radar Table */}
            <div className="bg-[#111b2e] border border-slate-800 rounded overflow-hidden shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-950/80 border-b border-slate-800 text-slate-400 font-semibold uppercase tracking-wider text-[11px]">
                      <th className="py-3 px-4">Pemain</th>
                      <th className="py-3 px-2">Umur</th>
                      <th className="py-3 px-2">Pos</th>
                      <th className="py-3 px-3">CA</th>
                      <th className="py-3 px-3">PA</th>
                      <th className="py-3 px-3">RPA</th>
                      <th className="py-3 px-2">Headroom</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-2">Prof</th>
                      <th className="py-3 px-2">Amb</th>
                      <th className="py-3 px-2">Det</th>
                      <th className="py-3 px-2">Cons</th>
                      <th className="py-3 px-2">Imp</th>
                      <th className="py-3 px-2">Inj</th>
                      <th className="py-3 px-4">Training Focus</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-200">
                    {filteredPlayers.map((p) => {
                      const isFastTrack = p.healthCategory === 'fast_track';
                      const isNeedsGuidance = p.healthCategory === 'needs_guidance';
                      const isDanger = p.healthCategory === 'danger_slacker';

                      return (
                        <React.Fragment key={p.uid}>
                          <tr className="hover:bg-slate-800/40 transition-colors">
                            <td className="py-3 px-4 font-bold text-white whitespace-nowrap">
                              {p.name}
                            </td>
                            <td className="py-3 px-2 font-mono text-slate-400">{p.age}</td>
                            <td className="py-3 px-2 font-mono text-slate-300">{p.position}</td>
                            <td className="py-3 px-3 font-mono font-semibold text-slate-200">{p.ca}</td>
                            <td className="py-3 px-3 font-mono font-bold text-emerald-400">{p.pa}</td>
                            <td className="py-3 px-3 font-mono font-black text-sky-400">{p.rpa}</td>
                            <td className="py-3 px-2 font-mono text-slate-400">+{p.headroom}</td>
                            <td className="py-3 px-3">
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                                  isFastTrack
                                    ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-800'
                                    : isNeedsGuidance
                                    ? 'bg-amber-950/70 text-amber-300 border border-amber-800'
                                    : 'bg-red-950/70 text-red-300 border border-red-800'
                                }`}
                              >
                                {p.healthCategory.replace('_', ' ')}
                              </span>
                            </td>
                            <td className="py-3 px-2 font-mono font-semibold text-white">{p.personality?.professionalism ?? '-'}</td>
                            <td className="py-3 px-2 font-mono text-slate-300">{p.personality?.ambition ?? '-'}</td>
                            <td className="py-3 px-2 font-mono text-slate-300">{p.personality?.determination ?? '-'}</td>
                            <td className="py-3 px-2 font-mono text-slate-300">{p.competitiveHidden?.consistency ?? '-'}</td>
                            <td className="py-3 px-2 font-mono text-slate-300">{p.competitiveHidden?.importantMatches ?? '-'}</td>
                            <td
                              className={`py-3 px-2 font-mono ${
                                (p.competitiveHidden?.injuryProneness ?? 0) >= 14
                                  ? 'text-red-400 font-bold'
                                  : 'text-slate-400'
                              }`}
                            >
                              {p.competitiveHidden?.injuryProneness ?? '-'}
                            </td>
                            <td className="py-3 px-4 text-xs text-sky-300 font-medium whitespace-nowrap">
                              {p.recommendedTrainingFocus}
                            </td>
                          </tr>

                          {/* Playing Time Watchdog Loan Alert Banner */}
                          {p.loanAlert && (
                            <tr className="bg-amber-950/20 border-b border-amber-900/40">
                              <td colSpan={15} className="py-2 px-4">
                                <div className="flex items-center gap-2 text-[11px] text-amber-300">
                                  <span className="px-2 py-0.5 bg-amber-500/20 text-amber-400 border border-amber-500/40 rounded font-bold uppercase tracking-wider text-[10px]">
                                    Loan Alert
                                  </span>
                                  <span>{p.loanAlert}</span>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: MENTORING BLUEPRINT */}
        {activeTab === 'mentoring' && mentoring && (
          <div className="space-y-6">
            {/* Contamination Warnings */}
            {mentoring.contaminationWarnings.length > 0 && (
              <div className="bg-red-950/30 border-2 border-red-600/80 rounded p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse" />
                  <h3 className="text-sm font-bold text-red-400 uppercase tracking-wide">
                    Senior Contamination Guard Alert
                  </h3>
                </div>
                <div className="space-y-1 text-xs text-red-200">
                  {mentoring.contaminationWarnings.map((warn, i) => (
                    <p key={i} className="leading-relaxed">
                      ⚠️ {warn}
                    </p>
                  ))}
                </div>
              </div>
            )}

            {/* Squad Mentoring Status Overview */}
            <div className="bg-[#111b2e] border border-slate-800 rounded p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs uppercase font-semibold text-slate-400">
                  Squad Mentoring Structure
                </span>
                <h3 className="text-base font-bold text-white capitalize">
                  Status: {mentoring.squadState.replace('_', ' ')}
                </h3>
              </div>
              <div className="text-xs text-slate-400">
                Rule: 1 Senior Mentor (Prof ≥ 15) : 2-3 Young Mentees (by Positional Unit)
              </div>
            </div>

            {/* Mentoring Groups Grid */}
            {mentoring.groups.length > 0 ? (
              <div>
                <h3 className="text-sm uppercase tracking-wider font-bold text-slate-300 mb-3">
                  Active Mentoring Groups (1:2-3 Allocation)
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {mentoring.groups.map((g, idx) => (
                    <div
                      key={idx}
                      className="bg-[#111b2e] border border-slate-800 rounded p-4 flex flex-col justify-between hover:border-slate-700 transition-colors"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-3 border-b border-slate-800 pb-2">
                          <span className="text-xs font-bold text-sky-400 font-mono">
                            {g.groupName}
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-800 font-mono">
                            Prof: {g.mentorProfessionalism}/20
                          </span>
                        </div>

                        <div className="mb-3">
                          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                            Senior Mentor:
                          </span>
                          <div className="text-sm font-bold text-white mt-0.5">
                            {g.mentorName}
                          </div>
                        </div>

                        <div>
                          <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider">
                            Mentees ({g.menteeNames.length}):
                          </span>
                          <div className="mt-1 space-y-1">
                            {g.menteeNames.map((mName, mIdx) => (
                              <div
                                key={mIdx}
                                className="text-xs text-slate-300 bg-slate-900/60 px-2 py-1 rounded border border-slate-800 flex items-center justify-between"
                              >
                                <span>{mName}</span>
                                <span className="text-[10px] text-emerald-400">Mentee</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 pt-2 border-t border-slate-800 text-[10px] text-slate-500">
                        Matchmaking Unit: Positional proximity aligned
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="bg-amber-950/20 border border-amber-800/80 rounded p-5 text-center text-amber-300">
                <h4 className="font-bold text-sm">No Senior Mentors Available in Squad</h4>
                <p className="text-xs mt-1 text-slate-300">
                  Squad lacks senior players with Professionalism ≥ 15. Recruit one of the veteran targets below.
                </p>
              </div>
            )}

            {/* Veteran Transfer Targets */}
            {mentoring.transferRecommendations.length > 0 && (
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm uppercase tracking-wider font-bold text-slate-300">
                    Recommended Veteran Transfer Targets (Mentoring Catalysts)
                  </h3>
                  <span className="text-xs text-slate-500">
                    Scouted from Database: Age ≥ 30, Professionalism ≥ 17
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {mentoring.transferRecommendations.map((target) => (
                    <div
                      key={target.uid}
                      className="bg-[#111b2e] border border-slate-800 rounded p-4 flex flex-col justify-between hover:border-slate-700 transition-colors"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="text-xs font-mono text-slate-400">
                            Age {target.age} • {target.club}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-950/60 text-emerald-300 border border-emerald-800 text-[10px] font-bold font-mono">
                            Prof: {target.professionalism}/20
                          </span>
                        </div>
                        <h4 className="text-sm font-bold text-white mb-1">{target.name}</h4>
                        <div className="text-xs text-slate-400">
                          Estimated Cost: <strong className="text-slate-200">{target.estimatedValue}</strong>
                        </div>
                      </div>

                      <div className="mt-4 pt-2 border-t border-slate-800 flex items-center justify-between text-[11px]">
                        <span className="text-sky-400 font-semibold">Ideal Emergency Mentor</span>
                        <span className="text-slate-500 font-mono">ID: {target.uid}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
