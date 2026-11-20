'use client';

import React, { useMemo, useState } from 'react';
import { Player, TacticSlot, TeamInstructions } from '../types';
import {
  analyzeTacticalMatchupV2, createSimulationSnapshot, executeSimulationWithFallback,
  getOpponentProfileV2, isSnapshotStale, MatchupPhaseScoreV2, ScenarioResultV2,
  SimulationResultV2, SimulationSnapshotV2, TacticalMatchupV2, AdaptiveSuggestion,
  derive4PhaseShape,
} from '../engine/v2';
import { SANDBOX_OPPONENTS } from '../engine/sandbox';
import { Activity, AlertTriangle, ArrowRight, CheckCircle2, FlaskConical, Play, RotateCcw, Shield, Swords, X, Zap, Sparkles } from 'lucide-react';
import { VulnerabilityMap } from './VulnerabilityMap';

interface SandboxModalProps {
  slots: TacticSlot[];
  teamInstructions: TeamInstructions;
  formationId: string;
  players: Player[];
  savedResult?: SimulationResultV2 | null;
  savedSnapshot?: SimulationSnapshotV2 | null;
  onSaveSimulation?: (result: SimulationResultV2, snapshot: SimulationSnapshotV2) => void;
  onApplyTweak?: (newSlots: TacticSlot[], newInstructions: TeamInstructions) => void;
  onClose: () => void;
}

const verdictLabels: Record<TacticalMatchupV2['verdict'], string> = {
  favourable: 'Favourable',
  slight_edge: 'Slight Edge',
  balanced: 'Balanced',
  unfavourable: 'Unfavourable',
  severe_risk: 'Severe Risk',
};

function scoreTone(score: number) {
  if (score >= 65) return 'text-emerald-300 border-emerald-800/60 bg-emerald-950/20';
  if (score >= 45) return 'text-amber-300 border-amber-800/60 bg-amber-950/20';
  return 'text-rose-300 border-rose-800/60 bg-rose-950/20';
}

function phaseBar(score: number) {
  if (score >= 65) return 'bg-emerald-400';
  if (score >= 45) return 'bg-amber-400';
  return 'bg-rose-500';
}

function PhaseCard({ phase }: { phase: MatchupPhaseScoreV2 }) {
  return (
    <article className={`rounded-lg border p-3.5 ${scoreTone(phase.score)}`}>
      <div className="mb-2 flex items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider opacity-75">{phase.verdict}</div>
          <h5 className="mt-0.5 text-xs font-semibold text-white">{phase.label}</h5>
        </div>
        <div className="font-mono text-base font-bold">{phase.score}</div>
      </div>
      <div className="mb-2.5 h-1.5 overflow-hidden rounded-full bg-slate-950">
        <div className={`h-full ${phaseBar(phase.score)}`} style={{ width: `${phase.score}%` }} />
      </div>
      <p className="text-[11px] leading-relaxed text-slate-300">{phase.summary}</p>
      <div className="mt-2.5 space-y-1 border-t border-slate-800/80 pt-2 text-[10px] leading-relaxed text-slate-400">
        <p><span className="text-slate-300 font-medium">Our Structure:</span> {phase.userEdge}</p>
        <p><span className="text-slate-300 font-medium">Opponent Threat:</span> {phase.opponentThreat}</p>
      </div>
    </article>
  );
}

function toLandscape(coord: { x: number; y: number }): { x: number; y: number } {
  const x = Math.max(7, Math.min(93, 100 - coord.y));
  const y = Math.max(6, Math.min(58, (coord.x / 100) * 64));
  return { x, y };
}

export function SandboxModal({
  slots,
  teamInstructions,
  formationId,
  players,
  savedResult,
  savedSnapshot,
  onSaveSimulation,
  onApplyTweak,
  onClose,
}: SandboxModalProps) {
  const playersMap = useMemo(() => Object.fromEntries(players.map(player => [player.id, player])), [players]);
  const currentSnapshot = useMemo(() => createSimulationSnapshot(formationId, slots, teamInstructions, playersMap), [formationId, slots, teamInstructions, playersMap]);
  const [activeSnapshot, setActiveSnapshot] = useState<SimulationSnapshotV2 | null>(savedSnapshot || null);
  const [simulationResult, setSimulationResult] = useState<SimulationResultV2 | null>(savedResult || null);
  const [isSimulating, setIsSimulating] = useState(false);
  const [simulationError, setSimulationError] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [completedScenarios, setCompletedScenarios] = useState(0);
  const [selectedOpponentId, setSelectedOpponentId] = useState(SANDBOX_OPPONENTS[0].id);
  const [selectedTier, setSelectedTier] = useState<'below' | 'equal' | 'above'>('equal');
  // What-If Tweak State
  const [activeTweak, setActiveTweak] = useState<AdaptiveSuggestion | null>(null);
  const [selectedBlindSpotId, setSelectedBlindSpotId] = useState<string | undefined>(undefined);
  const [clashViewMode, setClashViewMode] = useState<'blind_spots' | 'root_causes' | 'rest_defence'>('blind_spots');
  const [selectedRootCauseId, setSelectedRootCauseId] = useState<string | null>(null);

  const effectiveSlots = useMemo(() => {
    if (!activeTweak) return slots;
    return slots.map(slot => {
      const slotTweak = activeTweak.applyTweak.slotTweaks?.find(t => t.slotId === slot.slotId);
      if (!slotTweak) return slot;
      return {
        ...slot,
        roleId: slotTweak.roleId || slot.roleId,
        duty: slotTweak.duty || slot.duty,
      };
    });
  }, [slots, activeTweak]);

  const effectiveInstructions = useMemo(() => {
    if (!activeTweak) return teamInstructions;
    return {
      ...teamInstructions,
      ...(activeTweak.applyTweak.instructionTweaks || {}),
    };
  }, [teamInstructions, activeTweak]);

  const effectiveSnapshot = useMemo(() => {
    return createSimulationSnapshot(formationId, effectiveSlots, effectiveInstructions, playersMap);
  }, [formationId, effectiveSlots, effectiveInstructions, playersMap]);

  const baselineMatchupByOpponent = useMemo(() => Object.fromEntries(SANDBOX_OPPONENTS.map(opponent => {
    const profile = getOpponentProfileV2(opponent.id);
    return [opponent.id, analyzeTacticalMatchupV2(currentSnapshot, profile, playersMap)];
  })), [currentSnapshot, playersMap]);

  const effectiveMatchupByOpponent = useMemo(() => Object.fromEntries(SANDBOX_OPPONENTS.map(opponent => {
    const profile = getOpponentProfileV2(opponent.id);
    return [opponent.id, analyzeTacticalMatchupV2(effectiveSnapshot, profile, playersMap)];
  })), [effectiveSnapshot, playersMap]);

  const activeMatchup = baselineMatchupByOpponent[selectedOpponentId];
  const displayMatchup = effectiveMatchupByOpponent[selectedOpponentId];

  const userPhaseShape = useMemo(
    () => derive4PhaseShape(effectiveSlots, effectiveInstructions),
    [effectiveSlots, effectiveInstructions]
  );
  const userPhaseBySlot = useMemo(
    () => Object.fromEntries(userPhaseShape.playerCoords.map(p => [p.slotId, p])),
    [userPhaseShape]
  );

  const activeBlindSpot = useMemo(() => {
    const list = displayMatchup.vulnerabilities?.blindSpots || [];
    return list.find(b => b.id === selectedBlindSpotId) || list[0];
  }, [displayMatchup, selectedBlindSpotId]);

  const activeRootCause = useMemo(() => {
    const list = displayMatchup.rootCauses || [];
    return list.find(c => c.id === selectedRootCauseId) || list[0];
  }, [displayMatchup, selectedRootCauseId]);

  const handleApplyTweakToMain = () => {
    if (!activeTweak || !onApplyTweak) return;
    onApplyTweak(effectiveSlots, effectiveInstructions);
    onClose();
  };

  const isStale = useMemo(() => !!activeSnapshot && !!simulationResult && isSnapshotStale(currentSnapshot, activeSnapshot), [currentSnapshot, activeSnapshot, simulationResult]);
  const activeScenario: ScenarioResultV2 | undefined = useMemo(() => {
    if (!simulationResult || isStale) return undefined;
    return simulationResult.scenarios.find(scenario => scenario.opponentId === selectedOpponentId && scenario.capacityTier === selectedTier);
  }, [simulationResult, selectedOpponentId, selectedTier, isStale]);

  const handleStartSimulation = () => {
    setIsSimulating(true); setSimulationError(null); setProgress(0); setCompletedScenarios(0);
    const snapshotToRun = currentSnapshot;
    executeSimulationWithFallback(snapshotToRun, playersMap, { matchesPerScenario: 750 },
      (percentage, current) => { setProgress(percentage); setCompletedScenarios(current); },
      result => { setIsSimulating(false); setSimulationResult(result); setActiveSnapshot(snapshotToRun); onSaveSimulation?.(result, snapshotToRun); },
      error => { setIsSimulating(false); setSimulationError(error.message || 'Outcome simulation could not be completed.'); }
    );
  };

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !isSimulating) onClose(); };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, isSimulating]);

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="sandbox-modal-title" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-800 bg-slate-950/90 p-4 sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2 text-emerald-400">
              <Swords className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="sandbox-modal-title" className="text-base font-bold text-white">Tactical Matchup Lab</h3>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300 border border-slate-700">
                  4-phase engine
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-400">Structural diagnosis first. Match simulation is optional.</p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSimulating}
            aria-label="Close Matchup Lab"
            className="rounded-lg bg-slate-800 p-1.5 text-slate-400 transition hover:bg-slate-700 hover:text-white disabled:opacity-40 border border-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        {activeTweak && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-800/80 bg-emerald-950/40 px-4 py-2.5 text-xs text-emerald-200">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>
                <strong>What-If Testing Mode:</strong> {activeTweak.title}
              </span>
              <span className="rounded bg-slate-900 border border-slate-700 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                Matchup Score: {activeMatchup.overallScore} ➔ {displayMatchup.overallScore} (
                {displayMatchup.overallScore >= activeMatchup.overallScore ? '+' : ''}
                {displayMatchup.overallScore - activeMatchup.overallScore})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTweak(null)}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700 hover:text-white transition cursor-pointer"
              >
                Reset Test
              </button>
              {onApplyTweak && (
                <button
                  type="button"
                  onClick={handleApplyTweakToMain}
                  className="rounded bg-emerald-600 px-3 py-1 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-500 transition cursor-pointer"
                >
                  Apply to Main Tactic
                </button>
              )}
            </div>
          </div>
        )}

        {isStale && (
          <div className="flex items-center justify-between gap-3 border-b border-amber-800/60 bg-amber-950/40 px-4 py-2 text-xs text-amber-200">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Tactic modified. Tactical diagnosis updated; previous probabilistic simulation hidden.
            </span>
            <button onClick={handleStartSimulation} className="shrink-0 font-bold text-amber-300 hover:text-white">
              Update Simulation
            </button>
          </div>
        )}

        {isSimulating && (
          <div className="border-b border-slate-800 bg-slate-950 px-4 py-3">
            <div className="mb-2 flex justify-between text-xs font-semibold text-slate-300">
              <span>Simulating outcome variations from tactical diagnosis…</span>
              <span>{progress}% · {completedScenarios}/24</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full bg-emerald-500 transition-all" style={{ width: `${progress}%` }} />
            </div>
          </div>
        )}

        {simulationError && (
          <div className="flex items-center justify-between border-b border-rose-900 bg-rose-950/40 px-4 py-2 text-xs text-rose-200">
            <span>{simulationError}</span>
            <button onClick={handleStartSimulation} className="font-bold text-rose-300 hover:text-white">
              Retry
            </button>
          </div>
        )}
        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-slate-800 overflow-hidden md:grid-cols-[250px_1fr] md:divide-x md:divide-y-0">
          <aside className="overflow-y-auto bg-slate-950/40 p-3.5 space-y-2">
            <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Select Opponent Archetype</div>
            <div className="space-y-1.5">
              {SANDBOX_OPPONENTS.map(opponent => {
                const matchup = effectiveMatchupByOpponent[opponent.id];
                const selected = selectedOpponentId === opponent.id;
                return (
                  <button
                    key={opponent.id}
                    onClick={() => setSelectedOpponentId(opponent.id)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left transition cursor-pointer ${
                      selected
                        ? 'border-emerald-500/80 bg-slate-800 ring-1 ring-emerald-500/30'
                        : 'border-slate-800 bg-slate-900/60 hover:border-slate-700'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-semibold text-white">{opponent.name}</span>
                      <span className="mt-0.5 block text-[10px] text-slate-400">{opponent.formation}</span>
                    </span>
                    <span className={`font-mono text-sm font-bold ${
                      matchup.overallScore >= 65 ? 'text-emerald-400' : matchup.overallScore >= 45 ? 'text-amber-400' : 'text-rose-400'
                    }`}>
                      {matchup.overallScore}
                    </span>
                  </button>
                );
              })}
            </div>
          </aside>

          <main className="overflow-y-auto bg-slate-900 p-4 text-xs sm:p-5">
            <section className="mb-5 grid gap-4 border-b border-slate-800 pb-5 lg:grid-cols-[1fr_auto] lg:items-start">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className={`rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider border ${scoreTone(displayMatchup.overallScore)}`}>
                    {verdictLabels[displayMatchup.verdict]}
                  </span>
                  <span className="text-[10px] text-slate-400">Diagnosis Confidence {displayMatchup.confidence}%</span>
                </div>
                <h4 className="max-w-2xl text-base font-bold leading-tight text-white">{displayMatchup.headline}</h4>
                <p className="mt-1.5 max-w-2xl text-[11px] leading-relaxed text-slate-400">
                  Score {displayMatchup.overallScore}/100 derived from 4-phase structural interactions, not win rate.
                </p>
              </div>
              <div className="flex items-center gap-3 rounded-lg border border-slate-800 bg-slate-950 p-3">
                <div className={`font-mono text-3xl font-bold ${
                  displayMatchup.overallScore >= 65 ? 'text-emerald-400' : displayMatchup.overallScore >= 45 ? 'text-amber-400' : 'text-rose-400'
                }`}>
                  {displayMatchup.overallScore}
                </div>
                <div className="text-[9px] uppercase leading-tight tracking-wider text-slate-400 font-semibold">
                  Tactical<br />matchup
                </div>
              </div>
            </section>

            <section className="mb-5">
              <div className="mb-2.5 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                <Activity className="h-3.5 w-3.5 text-emerald-400" />
                4-Phase Tactical Map
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                {displayMatchup.phases.map(phase => <PhaseCard key={phase.id} phase={phase} />)}
              </div>
            </section>

            {/* TACTICAL SPATIAL CLASH & PREVIEW */}
            <section aria-label="Tactical Spatial Clash Preview" className="mb-5 rounded-xl border border-slate-800 bg-slate-950 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
                <div className="flex items-center gap-2">
                  <div className="rounded border border-emerald-500/20 bg-emerald-500/10 p-1.5 text-emerald-400">
                    <Swords className="h-4 w-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-white">
                      Tactical Execution &amp; Spatial Clash Preview
                    </h4>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Visual simulation of tactical shape, active blind spots, and opponent exploitation vectors.
                    </p>
                  </div>
                </div>

                {/* Perspective Switcher */}
                <div className="flex rounded-lg border border-slate-800 bg-slate-900 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setClashViewMode('blind_spots')}
                    className={`rounded px-2.5 py-1 font-semibold transition cursor-pointer ${
                      clashViewMode === 'blind_spots'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    1. Blind Spots &amp; Exploitation
                  </button>
                  <button
                    type="button"
                    onClick={() => setClashViewMode('root_causes')}
                    className={`rounded px-2.5 py-1 font-semibold transition cursor-pointer ${
                      clashViewMode === 'root_causes'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    2. Root Causes &amp; Mismatch
                  </button>
                  <button
                    type="button"
                    onClick={() => setClashViewMode('rest_defence')}
                    className={`rounded px-2.5 py-1 font-semibold transition cursor-pointer ${
                      clashViewMode === 'rest_defence'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    3. Rest Defence vs Counter
                  </button>
                </div>
              </div>

              {/* Landscape Tactical Pitch Board */}
              <div className="relative aspect-[100/62] w-full max-h-[360px] rounded-xl border border-slate-800 bg-[#064e3b]/30 overflow-hidden shadow-inner">
                <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 65" preserveAspectRatio="none">
                  <defs>
                    <marker id="opp-arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
                      <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#f43f5e" />
                    </marker>
                    <marker id="opp-arrow-amber" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
                      <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#f59e0b" />
                    </marker>
                  </defs>

                  {/* Pitch Field Markings with White Dashed Lines */}
                  <rect x="2" y="2" width="96" height="61" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="0.8" rx="2" />
                  <line x1="50" y1="2" x2="50" y2="63" stroke="rgba(255,255,255,0.5)" strokeWidth="0.8" />
                  <circle cx="50" cy="32.5" r="9.5" fill="none" stroke="rgba(255,255,255,0.5)" strokeWidth="0.8" />
                  <circle cx="50" cy="32.5" r="0.8" fill="rgba(255,255,255,0.7)" />

                  {/* 4 Horizontal White Dashed Dividing Lines */}
                  <line x1="2" y1="15" x2="98" y2="15" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />
                  <line x1="2" y1="26" x2="98" y2="26" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />
                  <line x1="2" y1="39" x2="98" y2="39" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />
                  <line x1="2" y1="50" x2="98" y2="50" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />

                  {/* 2 Vertical Thirds Dividing Lines */}
                  <line x1="34" y1="2" x2="34" y2="63" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />
                  <line x1="66" y1="2" x2="66" y2="63" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />

                  {/* Goal Boxes */}
                  <rect x="2" y="14" width="16" height="37" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.8" />
                  <rect x="82" y="14" width="16" height="37" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.8" />
                  <path d="M 18,26.5 A 9.5 9.5 0 0 1 18,38.5" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="0.6" />
                  <path d="M 82,26.5 A 9.5 9.5 0 0 0 82,38.5" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="0.6" />

                  {/* Zone Watermarks */}
                  <text x="18" y="5.8" textAnchor="middle" fontSize="1.8" fill="rgba(255,255,255,0.4)" fontFamily="sans-serif" fontWeight="bold">DEFENSIVE THIRD</text>
                  <text x="50" y="5.8" textAnchor="middle" fontSize="1.8" fill="rgba(255,255,255,0.4)" fontFamily="sans-serif" fontWeight="bold">MIDDLE THIRD</text>
                  <text x="82" y="5.8" textAnchor="middle" fontSize="1.8" fill="rgba(245,158,11,0.7)" fontFamily="sans-serif" fontWeight="bold">ATTACKING THIRD ➔</text>

                  {/* MODE 1: Blind Spots & Exploitation Targets Overlay */}
                  {clashViewMode === 'blind_spots' && (
                    <g>
                      {displayMatchup.vulnerabilities?.blindSpots.map(spot => {
                        const isFocused = selectedBlindSpotId === spot.id;
                        if (spot.zone === 'left_flank') {
                          return (
                            <g key={spot.id}>
                              <rect x="2" y="2" width="96" height="13" fill={isFocused ? 'rgba(244,63,94,0.25)' : 'rgba(244,63,94,0.12)'} stroke="rgba(244,63,94,0.4)" strokeWidth="0.6" strokeDasharray="2,2" />
                              <line x1="60" y1="8" x2="22" y2="8" stroke="#f43f5e" strokeWidth="1.2" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                              <text x="62" y="9" fontSize="1.8" fontWeight="bold" fill="#f43f5e">Opponent Flank Exploitation Vector ➔</text>
                            </g>
                          );
                        }
                        if (spot.zone === 'right_flank') {
                          return (
                            <g key={spot.id}>
                              <rect x="2" y="50" width="96" height="13" fill={isFocused ? 'rgba(244,63,94,0.25)' : 'rgba(244,63,94,0.12)'} stroke="rgba(244,63,94,0.4)" strokeWidth="0.6" strokeDasharray="2,2" />
                              <line x1="60" y1="56" x2="22" y2="56" stroke="#f43f5e" strokeWidth="1.2" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                              <text x="62" y="57" fontSize="1.8" fontWeight="bold" fill="#f43f5e">Opponent Flank Exploitation Vector ➔</text>
                            </g>
                          );
                        }
                        if (spot.zone === 'deep_central') {
                          return (
                            <g key={spot.id}>
                              <rect x="22" y="24" width="26" height="17" fill={isFocused ? 'rgba(245,158,11,0.28)' : 'rgba(245,158,11,0.14)'} stroke="rgba(245,158,11,0.5)" strokeWidth="0.6" strokeDasharray="2,2" />
                              <line x1="56" y1="32.5" x2="36" y2="32.5" stroke="#f59e0b" strokeWidth="1.2" strokeDasharray="2,2" markerEnd="url(#opp-arrow-amber)" />
                              <text x="35" y="28" textAnchor="middle" fontSize="1.8" fontWeight="bold" fill="#f59e0b">Zone 14 Vacuum</text>
                            </g>
                          );
                        }
                        if (spot.zone === 'behind_high_line') {
                          return (
                            <g key={spot.id}>
                              <rect x="2" y="14" width="22" height="37" fill={isFocused ? 'rgba(244,63,94,0.22)' : 'rgba(244,63,94,0.12)'} stroke="rgba(244,63,94,0.4)" strokeWidth="0.6" strokeDasharray="2,2" />
                              <path d="M 52,32.5 Q 32,16 12,32.5" fill="none" stroke="#f43f5e" strokeWidth="1.2" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                              <text x="32" y="15" textAnchor="middle" fontSize="1.8" fontWeight="bold" fill="#f43f5e">Over-the-Top Through Ball ➔</text>
                            </g>
                          );
                        }
                        return null;
                      })}
                    </g>
                  )}

                  {/* MODE 2: Root Causes & Structural Mismatch */}
                  {clashViewMode === 'root_causes' && (
                    <g>
                      {activeRootCause && activeRootCause.id === 'pressing-trap' && (
                        <g>
                          <rect x="2" y="12" width="34" height="41" fill="rgba(244,63,94,0.14)" stroke="rgba(244,63,94,0.4)" strokeWidth="0.6" strokeDasharray="2,2" />
                          <line x1="42" y1="20" x2="26" y2="20" stroke="#f43f5e" strokeWidth="1" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                          <line x1="42" y1="32.5" x2="26" y2="32.5" stroke="#f43f5e" strokeWidth="1" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                          <line x1="42" y1="45" x2="26" y2="45" stroke="#f43f5e" strokeWidth="1" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                          <text x="18" y="10" textAnchor="middle" fontSize="1.8" fontWeight="bold" fill="#f43f5e">Opponent High Press Trap</text>
                        </g>
                      )}
                      {activeRootCause && activeRootCause.id === 'stretched-block' && (
                        <g>
                          <rect x="25" y="15" width="22" height="35" fill="rgba(245,158,11,0.18)" stroke="rgba(245,158,11,0.5)" strokeWidth="0.6" strokeDasharray="2,2" />
                          <text x="36" y="32.5" textAnchor="middle" fontSize="1.8" fontWeight="bold" fill="#f59e0b">Stretched Inter-line Space</text>
                        </g>
                      )}
                      {activeRootCause && activeRootCause.id === 'rest-defence-overload' && (
                        <g>
                          <line x1="50" y1="12" x2="20" y2="12" stroke="#f43f5e" strokeWidth="1.2" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                          <line x1="50" y1="53" x2="20" y2="53" stroke="#f43f5e" strokeWidth="1.2" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                          <text x="35" y="10" textAnchor="middle" fontSize="1.8" fontWeight="bold" fill="#f43f5e">Direct Counter Runner Channel</text>
                        </g>
                      )}
                    </g>
                  )}

                  {/* MODE 3: Rest Defence vs Counter */}
                  {clashViewMode === 'rest_defence' && (
                    <g>
                      <rect x="2" y="10" width="36" height="45" fill="rgba(16,185,129,0.12)" stroke="rgba(16,185,129,0.4)" strokeWidth="0.6" strokeDasharray="2,2" />
                      <text x="20" y="8" textAnchor="middle" fontSize="1.8" fontWeight="bold" fill="#10b981">
                        {userPhaseShape.restDefenceShape} Rest Defence ({userPhaseShape.restDefenceCount} Cover Players)
                      </text>
                      <line x1="60" y1="16" x2="38" y2="16" stroke="#f43f5e" strokeWidth="1" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                      <line x1="60" y1="49" x2="38" y2="49" stroke="#f43f5e" strokeWidth="1" strokeDasharray="2,2" markerEnd="url(#opp-arrow)" />
                    </g>
                  )}

                  {/* User Players Rendered on Field */}
                  {effectiveSlots.map(slot => {
                    const phaseCoord = userPhaseBySlot[slot.slotId]?.inPossession || { x: slot.x, y: slot.y };
                    const targetCoord = toLandscape(phaseCoord);
                    const isRestDef = userPhaseBySlot[slot.slotId]?.isRestDefence;
                    const isVulnerable =
                      clashViewMode === 'blind_spots' &&
                      activeBlindSpot?.affectedSlots.includes(slot.slotId);
                    const isRootCauseAffected =
                      clashViewMode === 'root_causes' &&
                      activeRootCause?.affectedSlots.includes(slot.slotId);

                    return (
                      <g key={slot.slotId}>
                        {(isVulnerable || isRootCauseAffected) && (
                          <circle cx={targetCoord.x} cy={targetCoord.y} r="4.4" fill="none" stroke="#f43f5e" strokeWidth="1.0" strokeDasharray="1,1" />
                        )}
                        {clashViewMode === 'rest_defence' && isRestDef && (
                          <circle cx={targetCoord.x} cy={targetCoord.y} r="4.2" fill="none" stroke="#10b981" strokeWidth="1.0" />
                        )}

                        <circle
                          cx={targetCoord.x}
                          cy={targetCoord.y}
                          r="2.8"
                          fill={isVulnerable ? '#f43f5e' : isRootCauseAffected ? '#f59e0b' : '#10b981'}
                          stroke="#0f172a"
                          strokeWidth="0.7"
                        />
                        <text
                          x={targetCoord.x}
                          y={targetCoord.y + 0.9}
                          textAnchor="middle"
                          fontSize="2"
                          fontWeight="bold"
                          fill="#ffffff"
                          fontFamily="monospace"
                        >
                          {slot.position}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Pitch Mode Caption */}
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-emerald-400">
                    {clashViewMode === 'blind_spots'
                      ? 'Active Blind Spot Vector:'
                      : clashViewMode === 'root_causes'
                      ? 'Structural Clash Diagnosis:'
                      : 'Rest Defence Balance:'}
                  </span>
                  <span className="text-slate-200">
                    {clashViewMode === 'blind_spots'
                      ? (activeBlindSpot?.title || 'No active blind spots detected.')
                      : clashViewMode === 'root_causes'
                      ? (activeRootCause?.title || 'No dominant structural root cause.')
                      : `${userPhaseShape.restDefenceShape} structure holding ${userPhaseShape.restDefenceCount} cover players vs opponent counterattack.`}
                  </span>
                </div>
                {clashViewMode === 'blind_spots' && activeBlindSpot && (
                  <span className="rounded bg-rose-950/60 border border-rose-800/80 px-2 py-0.5 font-mono text-[10px] font-bold text-rose-300">
                    Risk: {activeBlindSpot.exploitProbability}% [{activeBlindSpot.confidenceInterval[0]}%–{activeBlindSpot.confidenceInterval[1]}%]
                  </span>
                )}
              </div>
            </section>

            {displayMatchup.vulnerabilities && (
              <VulnerabilityMap
                spacing={displayMatchup.vulnerabilities.lineSpacing}
                blindSpots={displayMatchup.vulnerabilities.blindSpots}
                reinforcements={displayMatchup.vulnerabilities.reinforcements}
                selectedBlindSpotId={selectedBlindSpotId}
                onSelectBlindSpot={(id) => {
                  setSelectedBlindSpotId(id);
                  setClashViewMode('blind_spots');
                }}
                className="mb-5"
              />
            )}
            <section className="mb-5 grid gap-3.5 lg:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
                <div className="mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  <Shield className="h-3.5 w-3.5 text-rose-400" />
                  Root Causes &amp; Evidence ({displayMatchup.rootCauses.length})
                </div>
                <div className="space-y-3">
                  {displayMatchup.rootCauses.map(cause => (
                    <article
                      key={cause.id}
                      onClick={() => {
                        setSelectedRootCauseId(cause.id);
                        setClashViewMode('root_causes');
                      }}
                      className={`border-l-2 p-2 rounded-r-md transition cursor-pointer ${
                        selectedRootCauseId === cause.id
                          ? 'border-rose-500 bg-slate-900 ring-1 ring-rose-500/30'
                          : 'border-slate-700 bg-slate-900/30 hover:border-slate-500 hover:bg-slate-900/60'
                      }`}
                    >
                      <div className={`text-xs font-semibold ${
                        cause.severity === 'critical' ? 'text-rose-300' : cause.severity === 'warning' ? 'text-amber-300' : 'text-emerald-300'
                      }`}>
                        {cause.title}
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-slate-300">{cause.explanation}</p>
                      <div className="mt-2 flex flex-wrap gap-1">
                        {cause.evidence.map(item => (
                          <span key={item} className="rounded bg-slate-900 border border-slate-800 px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
                            {item}
                          </span>
                        ))}
                      </div>
                    </article>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-slate-800 bg-slate-950 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    <Zap className="h-3.5 w-3.5 text-amber-400" />
                    Adaptive Recommendations &amp; What-If Sandbox
                  </div>
                  {activeTweak && (
                    <span className="rounded bg-emerald-950/60 border border-emerald-800/80 px-2 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                      What-If Active
                    </span>
                  )}
                </div>

                {displayMatchup.vulnerabilities?.adaptiveSuggestions.length ? (
                  <div className="space-y-3">
                    {displayMatchup.vulnerabilities.adaptiveSuggestions.map(suggestion => {
                      const isTesting = activeTweak?.id === suggestion.id;
                      return (
                        <article
                          key={suggestion.id}
                          className={`p-3 rounded-md border transition ${
                            isTesting
                              ? 'border-emerald-500/80 bg-slate-900 ring-1 ring-emerald-500/40'
                              : 'bg-slate-900/60 border-slate-800/80'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-semibold leading-relaxed text-white">
                                {suggestion.title}
                              </p>
                              <p className="mt-0.5 text-[11px] text-slate-300 leading-relaxed">
                                {suggestion.actionSummary}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (isTesting) {
                                  setActiveTweak(null);
                                 } else {
                                  setActiveTweak(suggestion);
                                }
                              }}
                              className={`shrink-0 rounded px-2.5 py-1 text-[10px] font-bold transition cursor-pointer ${
                                isTesting
                                  ? 'bg-rose-900/60 text-rose-200 border border-rose-700/80 hover:bg-rose-800/80'
                                  : 'bg-emerald-600 text-white hover:bg-emerald-500 shadow-sm'
                              }`}
                            >
                              {isTesting ? 'Reset Test' : 'Test Tweak (What-If)'}
                            </button>
                          </div>

                          <div className="mt-2.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-[10px] leading-relaxed border-t border-slate-800/60 pt-2">
                            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-emerald-400" />
                            <span className="text-slate-300">
                              Risk reduction {suggestion.predictedImpact.riskReduction}%, Conceded xG {suggestion.predictedImpact.xgConcededDelta} xG, Transition stability +{suggestion.predictedImpact.transitionStabilityBoost}%
                            </span>
                            <ArrowRight className="mt-0.5 h-3.5 w-3.5 text-amber-400" />
                            <span className="text-slate-400">Trade-off: {suggestion.predictedImpact.tradeOffDescription}</span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : displayMatchup.adjustments.length ? (
                  <div className="space-y-3">
                    {displayMatchup.adjustments.map(adjustment => (
                      <article key={adjustment.id} className="p-2.5 rounded-md bg-slate-900/60 border border-slate-800/80">
                        <p className="text-xs font-semibold leading-relaxed text-white">{adjustment.action}</p>
                        <div className="mt-1.5 grid grid-cols-[auto_1fr] gap-x-2 gap-y-1 text-[10px] leading-relaxed">
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 text-emerald-400" />
                          <span className="text-slate-300">{adjustment.expectedBenefit}</span>
                          <ArrowRight className="mt-0.5 h-3.5 w-3.5 text-amber-400" />
                          <span className="text-slate-400">Trade-off: {adjustment.tradeOff}</span>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] leading-relaxed text-slate-400">
                    No urgent structural adjustments required. Adjust based on player quality and game state.
                  </p>
                )}
              </div>

            </section>

            <section className="rounded-lg border border-slate-800 bg-slate-950 p-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <FlaskConical className="h-4 w-4 text-emerald-400" />
                    Outcome Simulation
                    <span className="rounded bg-slate-800 border border-slate-700 px-1.5 py-0.5 text-[9px] uppercase tracking-wider text-slate-400">
                      Optional
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">
                    18,000 seeded rollouts for box entries, turnovers, xG, and scorelines. This is an outcome distribution, not diagnosis.
                  </p>
                </div>
                <button
                  onClick={handleStartSimulation}
                  disabled={isSimulating}
                  className="flex shrink-0 items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-50 cursor-pointer shadow-sm"
                >
                  {simulationResult && !isStale ? <RotateCcw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-white" />}
                  {simulationResult && !isStale ? 'Rerun Outcomes' : 'Simulate Outcomes'}
                </button>
              </div>

              {activeScenario && (
                <div className="mt-4 border-t border-slate-800 pt-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex rounded-lg border border-slate-800 bg-slate-900 p-1">
                      {(['below', 'equal', 'above'] as const).map(tier => (
                        <button
                          key={tier}
                          onClick={() => setSelectedTier(tier)}
                          className={`rounded px-2.5 py-1 text-[10px] font-semibold transition ${
                            selectedTier === tier ? 'bg-slate-800 text-white shadow-sm' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          {tier === 'below' ? 'Below Tier' : tier === 'equal' ? 'Equal Tier' : 'Above Tier'}
                        </button>
                      ))}
                    </div>
                    <span className="text-[10px] text-slate-400">750 rollouts/scenario · empirical sampling interval, not model certainty</span>
                  </div>

                  <div className="mb-3 flex h-2 overflow-hidden rounded-full bg-slate-800">
                    <div className="bg-emerald-500" style={{ width: `${activeScenario.winRate}%` }} />
                    <div className="bg-amber-500" style={{ width: `${activeScenario.drawRate}%` }} />
                    <div className="bg-rose-500" style={{ width: `${activeScenario.lossRate}%` }} />
                  </div>

                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {[
                      ['W/D/L', `${activeScenario.winRate}/${activeScenario.drawRate}/${activeScenario.lossRate}%`],
                      ['xG', `${activeScenario.avgXGFor}–${activeScenario.avgXGAgainst}`],
                      ['Box Entries', `${activeScenario.avgBoxEntriesFor ?? '—'}–${activeScenario.avgBoxEntriesAgainst ?? '—'}`],
                      ['Dangerous Turnovers', `${activeScenario.avgDangerousTurnovers ?? '—'}`],
                      ['Possession', `${activeScenario.avgPossession}%`],
                      ['Avg Goals', `${activeScenario.avgGoalsFor}–${activeScenario.avgGoalsAgainst}`],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-lg border border-slate-800 bg-slate-900 p-2.5">
                        <div className="text-[9px] text-slate-400 uppercase tracking-wider font-semibold">{label}</div>
                        <div className="mt-0.5 font-mono text-xs font-bold text-white">{value}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </main>
        </div>
      </div>
    </div>
  );
}
