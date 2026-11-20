'use client';

import React, { useMemo, useState } from 'react';
import { Player, TacticSlot, TeamInstructions } from '../types';
import {
  analyzeTacticImplementation,
  TacticImplementationPreview,
  TacticalMovementVector,
  TacticalKeyPosition,
} from '../engine/v2';
import {
  X,
  Compass,
  ArrowRight,
  Shield,
  Zap,
  Target,
  Layers,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

interface TacticImplementationPreviewModalProps {
  slots: TacticSlot[];
  teamInstructions: TeamInstructions;
  players?: Player[];
  onClose: () => void;
}

type PitchViewMode = 'in_possession' | 'out_of_possession' | 'transition';

const MOVEMENT_LABELS: Record<TacticalMovementVector['movementType'], string> = {
  tuck_inside: 'Merapat ke Dalam (Back-3)',
  invert_central: 'Masuk ke Pivot Tengah (IWB)',
  overlap_flank: 'Overlap Sayap Agresif',
  underlap_halfspace: 'Menusuk Half-Space',
  box_arrival: 'Tiba di Kotak Penalti',
  drop_deep: 'Turun Menjemput Bola',
  hold_anchor: 'Menahan Posisi (Anchor)',
  step_up: 'Mendorong Garis Permainan',
  stay_wide: 'Menahan Lebar Lapangan',
};

const KEY_CATEGORY_LABELS: Record<TacticalKeyPosition['category'], { label: string; badge: string }> = {
  primary_playmaker: { label: 'Poros Pengatur Serangan', badge: 'border-cyan-800 bg-cyan-950/40 text-cyan-300' },
  attacking_focal_point: { label: 'Target Penetrasi & Gol', badge: 'border-rose-800 bg-rose-950/40 text-rose-300' },
  defensive_anchor: { label: 'Jangkar Pelindung Struktur', badge: 'border-emerald-800 bg-emerald-950/40 text-emerald-300' },
  flank_dynamo: { label: 'Injektor Lebar & Overload', badge: 'border-amber-800 bg-amber-950/40 text-amber-300' },
};

/**
 * Transforms portrait coordinates (y: 0 top attacking to 100 deep defending, x: 0 left to 100 right)
 * into a landscape broadcast pitch where the attacking direction is strictly to the right:
 * - x_landscape (horizontal depth): 5 (own goal on left) to 95 (opponent goal on right).
 * - y_landscape (lateral touchlines): 4 (left flank / top touchline) to 61 (right flank / bottom touchline).
 */
function toLandscape(coord: { x: number; y: number }): { x: number; y: number } {
  const x = Math.max(5, Math.min(95, 100 - coord.y));
  const y = Math.max(4, Math.min(61, (coord.x / 100) * 65));
  return { x, y };
}

export function TacticImplementationPreviewModal({
  slots,
  teamInstructions,
  players = [],
  onClose,
}: TacticImplementationPreviewModalProps) {
  const [viewMode, setViewMode] = useState<PitchViewMode>('in_possession');
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [isMovementsExpanded, setIsMovementsExpanded] = useState(false);

  const playersMap = useMemo(
    () => Object.fromEntries(players.map(p => [p.id, p])),
    [players]
  );

  const preview: TacticImplementationPreview = useMemo(
    () => analyzeTacticImplementation(slots, teamInstructions, playersMap),
    [slots, teamInstructions, playersMap]
  );

  const selectedVector = useMemo(
    () => preview.movementVectors.find(v => v.slotId === selectedSlotId) || preview.movementVectors[0],
    [preview, selectedSlotId]
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tactic-preview-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-4"
    >
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-2xl">
        {/* Header */}
        <header className="flex items-center justify-between border-b border-slate-800 bg-slate-950/90 p-4 sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/10 p-2 text-emerald-400">
              <Compass className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 id="tactic-preview-modal-title" className="text-base font-bold text-white">
                  Tactic Implementation Preview
                </h3>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-300 border border-slate-700 font-mono">
                  {preview.formationName}
                </span>
                <span className="rounded bg-emerald-950/60 border border-emerald-800/80 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                  In: {preview.inPossessionShape} • Out: {preview.outOfPossessionShape}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-400">
                {preview.summaryNarrative}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Tactic Preview"
            className="rounded-lg bg-slate-800 p-1.5 text-slate-400 transition hover:bg-slate-700 hover:text-white border border-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        {/* Scrollable Container with Landscape Pitch at Top and Information Below */}
        <div className="flex-1 overflow-y-auto">
          {/* Top Section: Landscape Pitch Board */}
          <section aria-label="Visual Lapangan Taktik Landscape" className="border-b border-slate-800 bg-slate-950/80 p-4 sm:p-5">
            {/* View Switcher & Attack Direction Header */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex rounded-lg border border-slate-800 bg-slate-900 p-1 text-xs">
                  <button
                    type="button"
                    onClick={() => setViewMode('in_possession')}
                    className={`rounded px-3 py-1 font-semibold transition cursor-pointer ${
                      viewMode === 'in_possession'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    1. In Possession ({preview.inPossessionShape})
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('out_of_possession')}
                    className={`rounded px-3 py-1 font-semibold transition cursor-pointer ${
                      viewMode === 'out_of_possession'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    2. Out of Possession ({preview.outOfPossessionShape})
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('transition')}
                    className={`rounded px-3 py-1 font-semibold transition cursor-pointer ${
                      viewMode === 'transition'
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    3. Vektor Pergeseran (Shift)
                  </button>
                </div>
              </div>

              {/* Attack Direction Indicator: ALWAYS POINTING RIGHT */}
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5 rounded-lg border border-amber-800/60 bg-amber-950/30 px-3 py-1 text-xs font-bold text-amber-300">
                  <span>Arah Serangan</span>
                  <ArrowRight className="h-4 w-4 animate-pulse text-amber-400" />
                  <span className="text-[10px] uppercase font-semibold text-amber-400/80">(Ke Kanan)</span>
                </div>

                <div className="hidden md:flex items-center gap-2 text-[11px] text-slate-400 font-medium">
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" /> In Possession
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-cyan-400" /> Out of Possession
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-slate-500" /> Base
                  </span>
                </div>
              </div>
            </div>

            {/* Landscape SVG Field Board (Attacking to the Right) */}
            <div className="mx-auto w-full max-w-5xl">
              <div className="relative aspect-[100/62] w-full min-h-[460px] md:min-h-[500px] rounded-xl border border-slate-700/80 bg-[#064e3b]/35 overflow-hidden shadow-2xl">
                <svg className="absolute inset-0 h-full w-full" viewBox="0 0 100 65" preserveAspectRatio="none">
                  <defs>
                    <marker id="arrow" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
                      <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="#34d399" />
                    </marker>
                    <filter id="node-shadow" x="-20%" y="-20%" width="140%" height="140%">
                      <feDropShadow dx="0" dy="0.8" stdDeviation="0.8" floodColor="#000000" floodOpacity="0.6" />
                    </filter>
                  </defs>

                  {/* Alternating Grass Bands for Depth & Contrast */}
                  <g opacity="0.35">
                    <rect x="2" y="2" width="16" height="61" fill="rgba(16, 185, 129, 0.08)" />
                    <rect x="18" y="2" width="16" height="61" fill="rgba(6, 78, 59, 0.18)" />
                    <rect x="34" y="2" width="16" height="61" fill="rgba(16, 185, 129, 0.08)" />
                    <rect x="50" y="2" width="16" height="61" fill="rgba(6, 78, 59, 0.18)" />
                    <rect x="66" y="2" width="16" height="61" fill="rgba(16, 185, 129, 0.08)" />
                    <rect x="82" y="2" width="16" height="61" fill="rgba(6, 78, 59, 0.18)" />
                  </g>

                  {/* White Dashed Dividing Lines (Corridors & Thirds) */}
                  {/* 4 Horizontal Corridor Dividing Lines (5 Tactical Channels) */}
                  <line x1="2" y1="15" x2="98" y2="15" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />
                  <line x1="2" y1="26" x2="98" y2="26" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />
                  <line x1="2" y1="39" x2="98" y2="39" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />
                  <line x1="2" y1="50" x2="98" y2="50" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />

                  {/* 2 Vertical Thirds Dividing Lines (Defensive, Middle, Attacking Thirds) */}
                  <line x1="34" y1="2" x2="34" y2="63" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />
                  <line x1="66" y1="2" x2="66" y2="63" stroke="#ffffff" strokeWidth="0.4" strokeDasharray="2,2" />

                  {/* Standard Pitch Markings */}
                  {/* Outer Boundary */}
                  <rect x="2" y="2" width="96" height="61" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="1.0" rx="2" />
                  {/* Halfway Line */}
                  <line x1="50" y1="2" x2="50" y2="63" stroke="rgba(255,255,255,0.6)" strokeWidth="1.0" />
                  {/* Center Circle & Spot */}
                  <circle cx="50" cy="32.5" r="9.5" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="1.0" />
                  <circle cx="50" cy="32.5" r="0.9" fill="rgba(255,255,255,0.8)" />

                  {/* Goalmouths */}
                  <rect x="0" y="27.5" width="2" height="10" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.6)" strokeWidth="0.8" />
                  <rect x="98" y="27.5" width="2" height="10" fill="rgba(255,255,255,0.12)" stroke="rgba(255,255,255,0.6)" strokeWidth="0.8" />

                  {/* Left Penalty Box (Own Goal / Defence) */}
                  <rect x="2" y="14" width="16" height="37" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="0.9" />
                  <rect x="2" y="22.5" width="6" height="20" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.7" />
                  <path d="M 18,26.5 A 9.5 9.5 0 0 1 18,38.5" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.7" />
                  <circle cx="11" cy="32.5" r="0.8" fill="rgba(255,255,255,0.7)" />

                  {/* Right Penalty Box (Opponent Goal / Attacking Target) */}
                  <rect x="82" y="14" width="16" height="37" fill="none" stroke="rgba(255,255,255,0.55)" strokeWidth="0.9" />
                  <rect x="92" y="22.5" width="6" height="20" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.7" />
                  <path d="M 82,26.5 A 9.5 9.5 0 0 0 82,38.5" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.7" />
                  <circle cx="89" cy="32.5" r="0.8" fill="rgba(255,255,255,0.7)" />

                  {/* In-Field Tactical Zone Watermarks */}
                  <text x="18" y="5.8" textAnchor="middle" fontSize="1.8" fill="rgba(255,255,255,0.5)" fontFamily="sans-serif" fontWeight="bold">
                    SEPERTIGA BERTAHAN
                  </text>
                  <text x="50" y="5.8" textAnchor="middle" fontSize="1.8" fill="rgba(255,255,255,0.5)" fontFamily="sans-serif" fontWeight="bold">
                    LINI TENGAH
                  </text>
                  <text x="82" y="5.8" textAnchor="middle" fontSize="1.8" fill="rgba(245,158,11,0.8)" fontFamily="sans-serif" fontWeight="bold">
                    SEPERTIGA AKHIR (SERANG ➔)
                  </text>

                  {/* Corridor Labels along left edge */}
                  <text x="3.8" y="10" fontSize="1.7" fill="rgba(255,255,255,0.45)" fontFamily="sans-serif" fontWeight="bold">
                    SAYAP KIRI
                  </text>
                  <text x="3.8" y="21" fontSize="1.7" fill="rgba(255,255,255,0.45)" fontFamily="sans-serif" fontWeight="bold">
                    HALF-SPACE KIRI
                  </text>
                  <text x="3.8" y="33" fontSize="1.7" fill="rgba(255,255,255,0.45)" fontFamily="sans-serif" fontWeight="bold">
                    SENTRAL
                  </text>
                  <text x="3.8" y="45" fontSize="1.7" fill="rgba(255,255,255,0.45)" fontFamily="sans-serif" fontWeight="bold">
                    HALF-SPACE KANAN
                  </text>
                  <text x="3.8" y="56" fontSize="1.7" fill="rgba(255,255,255,0.45)" fontFamily="sans-serif" fontWeight="bold">
                    SAYAP KANAN
                  </text>

                  {/* Shift Movement Vectors (Transition Mode) */}
                  {viewMode === 'transition' &&
                    preview.movementVectors.map(v => {
                      const from = toLandscape(v.baseCoord);
                      const to = toLandscape(v.inPossessionCoord);
                      return (
                        <g key={`arrow-${v.slotId}`}>
                          <line
                            x1={from.x}
                            y1={from.y}
                            x2={to.x}
                            y2={to.y}
                            stroke="#34d399"
                            strokeWidth="1.2"
                            strokeDasharray="2,2"
                            markerEnd="url(#arrow)"
                          />
                          <circle cx={from.x} cy={from.y} r="1.4" fill="rgba(148, 163, 184, 0.7)" />
                        </g>
                      );
                    })}

                  {/* Player Nodes */}
                  {preview.movementVectors.map(v => {
                    const rawCoord =
                      viewMode === 'in_possession'
                        ? v.inPossessionCoord
                        : viewMode === 'out_of_possession'
                        ? v.outOfPossessionCoord
                        : v.inPossessionCoord;

                    const targetCoord = toLandscape(rawCoord);
                    const isSelected = selectedVector?.slotId === v.slotId;
                    const nodeFill = isSelected
                      ? '#38bdf8' // Perubahan warna pada pointer pemain yang dihighlight
                      : viewMode === 'out_of_possession'
                      ? '#06b6d4' // cyan
                      : '#10b981'; // emerald

                    return (
                      <g
                        key={`node-${v.slotId}`}
                        onClick={() => setSelectedSlotId(v.slotId)}
                        className="cursor-pointer transition-transform duration-300"
                      >
                        {/* Player Circle - ukuran tetap semula (r="2.8") tanpa garis putus-putus di sekitarnya */}
                        <circle
                          cx={targetCoord.x}
                          cy={targetCoord.y}
                          r="2.8"
                          fill={nodeFill}
                          stroke={isSelected ? '#0284c7' : '#0f172a'}
                          strokeWidth={isSelected ? 0.9 : 0.7}
                        />
                        {/* Position Label Inside Circle */}
                        <text
                          x={targetCoord.x}
                          y={targetCoord.y + 0.9}
                          textAnchor="middle"
                          fontSize="2"
                          fontWeight="bold"
                          fill={isSelected ? '#0f172a' : '#ffffff'}
                          fontFamily="monospace"
                        >
                          {v.position}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>

              {/* Selected Player Quick Card under the Pitch */}
              {selectedVector && (
                <div className="mt-2.5 rounded-lg border-2 border-sky-500 bg-slate-900/95 p-3 shadow-md">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-500/30 pb-1.5">
                    <div>
                      <span className="font-mono text-[10px] font-bold uppercase text-sky-400">
                        {selectedVector.position} · {selectedVector.roleName} ({selectedVector.duty})
                      </span>
                      <h5 className="text-xs font-semibold text-white">
                        {selectedVector.playerName || 'Pemain Slot'}
                      </h5>
                    </div>
                    <span className="rounded bg-sky-950/60 border border-sky-600/60 px-2 py-0.5 text-[9px] font-semibold text-sky-300">
                      {MOVEMENT_LABELS[selectedVector.movementType]}
                    </span>
                  </div>
                  <div className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px] leading-relaxed">
                    <p>
                      <span className="text-emerald-400 font-semibold">Saat Menguasai Bola: </span>
                      <span className="text-slate-300">{selectedVector.inPossessionRoleDescription}</span>
                    </p>
                    <p>
                      <span className="text-cyan-400 font-semibold">Saat Tanpa Bola: </span>
                      <span className="text-slate-300">{selectedVector.outOfPossessionRoleDescription}</span>
                    </p>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Bottom Section: All Information Cards Below the Pitch */}
          <section aria-label="Analisis Skema Taktis" className="space-y-4 p-4 sm:p-5">
            {/* Row 1: Attack and Defensive Schemes */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Card 1: Attack Scheme */}
              <article className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 flex flex-col justify-between">
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                      <Zap className="h-4 w-4 text-amber-400" />
                      Arah & Skema Serangan (Attack Blueprint)
                    </div>
                    <span className="rounded bg-slate-900 border border-slate-800 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                      Fokus: {preview.attackScheme.primaryCorridor === 'left_flank' ? 'Sayap Kiri' : preview.attackScheme.primaryCorridor === 'right_flank' ? 'Sayap Kanan' : preview.attackScheme.primaryCorridor === 'central' ? 'Sentral' : 'Berimbang'}
                    </span>
                  </div>

                  {/* Corridor Distribution Meters */}
                  <div className="mb-3 space-y-1.5 rounded-lg border border-slate-800/80 bg-slate-900/60 p-3">
                    <div className="flex justify-between text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                      <span>Koridor Sayap Kiri ({preview.attackScheme.flankFocusPercentages.left}%)</span>
                      <span>Sentral ({preview.attackScheme.flankFocusPercentages.central}%)</span>
                      <span>Koridor Sayap Kanan ({preview.attackScheme.flankFocusPercentages.right}%)</span>
                    </div>
                    <div className="flex h-2 overflow-hidden rounded-full bg-slate-800">
                      <div className="bg-amber-400" style={{ width: `${preview.attackScheme.flankFocusPercentages.left}%` }} />
                      <div className="bg-emerald-400" style={{ width: `${preview.attackScheme.flankFocusPercentages.central}%` }} />
                      <div className="bg-cyan-400" style={{ width: `${preview.attackScheme.flankFocusPercentages.right}%` }} />
                    </div>
                  </div>

                  <div className="space-y-2 text-xs leading-relaxed text-slate-300">
                    <p>
                      <strong className="text-white">Titik Mula Build-up:</strong> {preview.attackScheme.buildUpOrigin}
                    </p>
                    <p>
                      <strong className="text-white">Metode Progresi:</strong> {preview.attackScheme.progressionMethod}
                    </p>
                    <p>
                      <strong className="text-white">Penciptaan Peluang:</strong> {preview.attackScheme.chanceCreationBlueprint}
                    </p>
                  </div>
                </div>
              </article>

              {/* Card 2: Defensive Scheme */}
              <article className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 flex flex-col justify-between">
                <div>
                  <div className="mb-3 flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                      <Shield className="h-4 w-4 text-cyan-400" />
                      Pola & Struktur Bertahan (Defensive Architecture)
                    </div>
                    <span className="rounded bg-slate-900 border border-slate-800 px-2 py-0.5 font-mono text-[10px] font-bold text-cyan-300">
                      {preview.defensiveScheme.shapeLabel}
                    </span>
                  </div>

                  <div className="space-y-2.5 text-xs leading-relaxed text-slate-300">
                    <p>
                      <strong className="text-white">Lini Pertama Tekanan:</strong> {preview.defensiveScheme.firstPressingLine}
                    </p>
                    <p>
                      <strong className="text-white">Penyaring Lini Tengah:</strong> {preview.defensiveScheme.midfieldScreening}
                    </p>
                    <p>
                      <strong className="text-white">Perlindungan Transisi:</strong> {preview.defensiveScheme.restDefenceStructure}
                    </p>
                  </div>
                </div>
              </article>
            </div>

            {/* Row 2: Key Tactical Positions & Focal Points */}
            <article className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <Target className="h-4 w-4 text-rose-400" />
                  Poros & Pemain Kunci Formasi ({preview.keyPositions.length})
                </div>
                <span className="text-[10px] text-slate-400">Paling Menentukan Sistem</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {preview.keyPositions.map(k => {
                  const meta = KEY_CATEGORY_LABELS[k.category];
                  return (
                    <div key={k.slotId} className="rounded-lg border border-slate-800 bg-slate-900/70 p-3 flex flex-col justify-between">
                      <div>
                        <div className="flex items-start justify-between gap-1.5">
                          <span className={`rounded border px-1.5 py-0.5 text-[9px] font-semibold uppercase ${meta.badge}`}>
                            {k.position} · {k.roleName} ({k.duty})
                          </span>
                          <div className="rounded bg-slate-950 border border-slate-800 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-400">
                            {k.criticalityScore}/100
                          </div>
                        </div>

                        <h6 className="mt-1.5 text-xs font-bold text-white">
                          {k.playerName || k.label}
                        </h6>

                        <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">
                          {k.operationalSignificance}
                        </p>
                      </div>

                      <div className="mt-2.5 border-t border-slate-800/80 pt-2 text-[10px] text-amber-300/90 leading-relaxed">
                        <span className="font-semibold text-amber-400">Risiko Jika Dinetralkan: </span>
                        {k.systemRiskIfNeutralized}
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>

            {/* Row 3: Collapsible 11 Players Dynamic Movement Breakdown */}
            <article className="rounded-xl border border-slate-800 bg-slate-950/60 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsMovementsExpanded(!isMovementsExpanded)}
                className="flex w-full items-center justify-between p-4 text-left transition hover:bg-slate-900/40 cursor-pointer"
              >
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <Layers className="h-4 w-4 text-emerald-400" />
                  Rincian Pergerakan Dinamis 11 Peran Lapangan
                </div>
                {isMovementsExpanded ? <ChevronUp className="h-4 w-4 text-slate-400" /> : <ChevronDown className="h-4 w-4 text-slate-400" />}
              </button>

              {isMovementsExpanded && (
                <div className="border-t border-slate-800 divide-y divide-slate-800/80 p-3 text-xs">
                  {preview.movementVectors.map(v => (
                    <div key={v.slotId} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-xs font-bold text-emerald-400 w-10 shrink-0">{v.position}</span>
                        <div>
                          <span className="font-semibold text-slate-200">{v.roleName} ({v.duty})</span>
                          <span className="block text-[11px] text-slate-400 mt-0.5">{v.inPossessionRoleDescription}</span>
                        </div>
                      </div>
                      <span className="rounded bg-slate-900 border border-slate-800 px-2 py-0.5 text-[10px] font-medium text-slate-300 shrink-0">
                        {MOVEMENT_LABELS[v.movementType]}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </article>
          </section>
        </div>
      </div>
    </div>
  );
}
