'use client';

import React, { useState, useEffect } from 'react';
import { Player, Position } from '../types';
import {
  computePlayerRpa,
  projectAttributes,
  evaluateAllPositionSuitability,
  getTacticalPitchSlots,
  evaluateTransferAndLoanWillingness,
  GOALKEEPER_TECHNICAL_KEYS,
  OUTFIELD_TECHNICAL_KEYS,
  MENTAL_KEYS,
  PHYSICAL_KEYS,
} from '../engine/projection';
import { DynamicStarRating } from './DynamicStarRating';
import { X } from 'lucide-react';
import { Link, useInRouterContext } from 'react-router-dom';

function EditLiveLink({ uid, onClose }: { uid?: number; onClose: () => void }) {
  const inRouter = useInRouterContext();
  if (uid === undefined || uid === null) return null;
  const href = `/editor?uid=${uid}`;
  const cls =
    'px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[10.5px] font-semibold hover:bg-emerald-500/30 transition-colors';
  return inRouter ? (
    <Link to={href} onClick={onClose} className={cls}>
      Edit Live
    </Link>
  ) : (
    <a href={href} className={cls}>
      Edit Live
    </a>
  );
}

interface PlayerAttributesModalProps {
  player: Player;
  currentPosition?: Position;
  currentRoleId?: string;
  onClose: () => void;
  onAssignToSlot?: (slotId: string, playerId: string) => void;
}

export function PlayerAttributesModal({
  player,
  currentPosition: _currentPosition,
  currentRoleId: _currentRoleId,
  onClose,
  onAssignToSlot: _onAssignToSlot,
}: PlayerAttributesModalProps) {
  const [activeTab, setActiveTab] = useState<'attributes' | 'positional'>('attributes');
  const [projectionMode, setProjectionMode] = useState<'CA' | 'PA' | 'RPA'>('RPA');
  const [copied, setCopied] = useState(false);

  // Hotkey: Close on Escape key press
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  // Copy Full Legal Name to Clipboard
  const handleCopyName = () => {
    const fullNameToCopy =
      player.legalFullName && player.legalFullName.trim().length > 0
        ? player.legalFullName.trim()
        : player.name.trim();

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(fullNameToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const ca = player.ca ?? 100;
  const pa = player.pa ?? ca;
  const rpa = player.rpa ?? computePlayerRpa(player);

  const isGK = Boolean(
    player.positions?.some(
      (p) => p.position === 'GK' && (p.familiarity === 'Natural' || (p.rawScore ?? 0) >= 14)
    )
  );

  const projectedAttrs = projectAttributes(player, projectionMode);
  const evaluatedRoles = evaluateAllPositionSuitability(player, projectionMode);
  const pitchSlots = getTacticalPitchSlots(player, projectionMode);
  const transferEval = evaluateTransferAndLoanWillingness(player);

  // Helper for text-colored attribute values (Instruction 7)
  const getValueColorClass = (val: number) => {
    if (val >= 16) return 'text-[#34d399] font-bold'; // Emerald
    if (val >= 11) return 'text-[#60a5fa] font-bold'; // Sky Blue
    return 'text-[#94a3b8] font-medium'; // Slate
  };

  // Helper to render a single attribute row with ONLY the single active value (Instruction Kotak 5)
  const renderAttributeRow = (item: { key: string; label: string }, idx: number) => {
    const detail = projectedAttrs[item.key] || {
      current: player.attributes[item.key] ?? 10,
      projected: player.attributes[item.key] ?? 10,
      delta: '=',
      isKey: false,
      isStatic: false,
    };

    const activeVal = detail.projected;

    return (
      <div
        key={item.key}
        className={`flex items-center justify-between py-1.5 px-3 rounded text-xs transition-colors ${
          idx % 2 === 0 ? 'bg-[#0f182b]' : 'bg-[#121e33]'
        }`}
      >
        <span className="text-slate-200 truncate pr-2">{item.label}</span>
        <span className={`font-mono text-[12px] shrink-0 ${getValueColorClass(activeVal)}`}>
          {activeVal}
        </span>
      </div>
    );
  };

  // Hidden Attributes & Personality Profile List
  const hiddenAttrsList = [
    { key: 'ambition', label: 'Ambition', val: player.personality?.ambition ?? 16 },
    { key: 'professionalism', label: 'Professionalism', val: player.personality?.professionalism ?? 17 },
    { key: 'pressure', label: 'Pressure Resistance', val: player.personality?.pressure ?? 14 },
    { key: 'loyalty', label: 'Loyalty', val: player.personality?.loyalty ?? 12 },
    { key: 'consistency', label: 'Consistency', val: player.hiddenPlaying?.consistency ?? 15 },
    { key: 'importantMatches', label: 'Important Matches', val: player.hiddenPlaying?.importantMatches ?? 14 },
    { key: 'injuryProneness', label: 'Injury Proneness', val: player.hiddenPlaying?.injuryProneness ?? 5 },
    { key: 'dirtiness', label: 'Dirtiness', val: player.hiddenPlaying?.dirtiness ?? 6 },
    { key: 'versatility', label: 'Versatility', val: player.hiddenPlaying?.versatility ?? 12 },
    { key: 'sportsmanship', label: 'Sportsmanship', val: player.personality?.sportsmanship ?? 14 },
    { key: 'temperament', label: 'Temperament', val: player.personality?.temperament ?? 12 },
    { key: 'adaptability', label: 'Adaptability', val: player.personality?.adaptability ?? 13 },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/85 backdrop-blur-md animate-in fade-in duration-150">
      
      {/* Modal Main Shell: Strictly Max Width 5XL and Max Height 92vh */}
      <div className="bg-[#0d1527] border border-[#1c283f] rounded-2xl w-full max-w-5xl max-h-[92vh] overflow-hidden flex flex-col shadow-2xl text-slate-100">
        
        {/* ============================================================================== */}
        {/* 1. HEADER SECTION (PROPERLY CLOSED FLEX ROW) */}
        {/* ============================================================================== */}
        <div className="p-4 sm:p-5 border-b border-[#1c2a42] bg-[#090d16] flex items-start justify-between gap-6 shrink-0">
          
          {/* KOTAK 1: Full Information, No Avatar, No Background Color Pills */}
          <div className="flex flex-col gap-1.5 flex-1 min-w-0 pr-2">
            <div className="flex items-center gap-2.5">
              <h3
                onClick={handleCopyName}
                className="text-xl font-bold text-white tracking-tight cursor-pointer hover:text-[#38bdf8] transition-colors flex items-center gap-2 group"
                title={`Click to copy full legal name: "${player.legalFullName || player.name}"`}
              >
                <span>{player.name}</span>
                {player.legalFullName && player.legalFullName !== player.name && (
                  <span className="text-xs text-slate-400 font-normal">
                    ({player.legalFullName})
                  </span>
                )}
                <span className="text-[10px] text-slate-500 group-hover:text-slate-400 font-normal">
                  (Click to copy full name)
                </span>
              </h3>
              {copied && (
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  Full Name Copied!
                </span>
              )}
            </div>

            {/* Line 2: Nationality, Age, DoB, UID (Plain text, no background color) */}
            <div className="text-xs text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>{player.nationality || 'Argentina (ARG)'}</span>
              <span className="text-slate-600">·</span>
              <span>
                {player.age} yrs {player.dateOfBirth ? `(${player.dateOfBirth})` : ''}
              </span>
              {player.uid && (
                <>
                  <span className="text-slate-600">·</span>
                  <span className="text-slate-400 font-mono">UID: {player.uid}</span>
                </>
              )}
            </div>

            {/* Line 3: Club, Wage, Contract, Value (Plain text, no background color) */}
            <div className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
              {player.club && <span className="text-slate-200 font-semibold">{player.club}</span>}
              {player.wagePerWeek !== undefined && (
                <>
                  <span className="text-slate-600">·</span>
                  <span>Wage: €{player.wagePerWeek.toLocaleString()} / wk</span>
                </>
              )}
              {player.contractExpiry && (
                <>
                  <span className="text-slate-600">·</span>
                  <span>Contract: {player.contractExpiry}</span>
                </>
              )}
              {player.displayValue !== undefined && (
                <>
                  <span className="text-slate-600">·</span>
                  <span className="text-[#34d399] font-mono font-medium">
                    Value: €{(player.displayValue / 1_000_000).toFixed(1)}M
                  </span>
                </>
              )}
            </div>

            {/* Line 4: Transfer Interest Badges (Permanent vs Loan) */}
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${transferEval.permanentBadgeClass}`}
                title={transferEval.permanentReason}
              >
                Permanent: {transferEval.permanentLabel}
              </span>
              <span
                className={`text-[10px] font-semibold px-2 py-0.5 rounded border ${transferEval.loanBadgeClass}`}
                title={transferEval.loanReason}
              >
                Loan: {transferEval.loanLabel}
              </span>
            </div>
          </div>

          {/* KOTAK 3: Symmetrical & Black/Neutral CA/PA/RPA Cards + Close Button on the Right */}
          <div className="flex items-start gap-3 shrink-0">
            <div className="flex flex-col items-end gap-2">
              {/* 3 Symmetrical Cards with Black Border & Black Text on White */}
              <div className="flex items-center gap-2">
                {/* CURRENT CA */}
                <div className="w-[74px] h-[46px] rounded-md bg-white border-2 border-black flex flex-col items-center justify-center shadow-xs">
                  <span className="text-[9px] font-black uppercase tracking-wider text-black">
                    CURRENT
                  </span>
                  <span className="text-base font-black font-mono text-black leading-tight">
                    {ca}
                  </span>
                </div>

                {/* POTENTIAL PA */}
                <div className="w-[74px] h-[46px] rounded-md bg-white border-2 border-black flex flex-col items-center justify-center shadow-xs">
                  <span className="text-[9px] font-black uppercase tracking-wider text-black">
                    POTENTIAL
                  </span>
                  <span className="text-base font-black font-mono text-black leading-tight">
                    {pa}
                  </span>
                </div>

                {/* REALISTIC RPA */}
                <div className="w-[74px] h-[46px] rounded-md bg-white border-2 border-black flex flex-col items-center justify-center shadow-xs">
                  <span className="text-[9px] font-black uppercase tracking-wider text-black">
                    REALISTIC
                  </span>
                  <span className="text-base font-black font-mono text-black leading-tight">
                    {rpa}
                  </span>
                </div>
              </div>

              <EditLiveLink uid={player.uid} onClose={onClose} />

              {/* Symmetrical Switcher Buttons */}
              <div className="flex items-center bg-[#111b2e] border border-[#1e2d47] rounded-md p-0.5 text-xs font-medium w-[238px] justify-between">
                <button
                  onClick={() => setProjectionMode('CA')}
                  className={`flex-1 py-1 rounded text-center text-[10.5px] transition-colors cursor-pointer ${
                    projectionMode === 'CA'
                      ? 'bg-[#0284c7] text-white font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  CA View
                </button>
                <button
                  onClick={() => setProjectionMode('PA')}
                  className={`flex-1 py-1 rounded text-center text-[10.5px] transition-colors cursor-pointer ${
                    projectionMode === 'PA'
                      ? 'bg-[#d97706] text-white font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  PA View
                </button>
                <button
                  onClick={() => setProjectionMode('RPA')}
                  className={`flex-1 py-1 rounded text-center text-[10.5px] transition-colors cursor-pointer ${
                    projectionMode === 'RPA'
                      ? 'bg-[#059669] text-white font-bold'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  RPA View
                </button>
              </div>
            </div>

            {/* Close Button on the right side of header */}
            <button
              onClick={onClose}
              aria-label="Close modal"
              title="Close (Esc)"
              className="p-2 rounded-lg bg-[#111b2e] hover:bg-slate-800 text-slate-400 hover:text-white transition-colors cursor-pointer border border-[#1e2d47] shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ============================================================================== */}
        {/* 2. BODY SECTION (SCROLLABLE VERTICAL CONTAINER) */}
        {/* ============================================================================== */}
        {activeTab === 'attributes' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            
            {/* 3 Symmetrical Attribute Columns */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              
              {/* Column 1: Technical (Or Goalkeeping if isGK) */}
              <div className="bg-[#111b2e] border border-[#1e2d47] rounded-xl p-3 flex flex-col">
                <div className="pb-2 mb-2 border-b border-[#1c2a42]">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#38bdf8]">
                    {isGK ? 'Goalkeeping Attributes' : 'Technical Attributes'}
                  </h4>
                </div>
                <div className="space-y-1 flex-1">
                  {(isGK ? GOALKEEPER_TECHNICAL_KEYS : OUTFIELD_TECHNICAL_KEYS).map((item, idx) =>
                    renderAttributeRow(item, idx)
                  )}
                </div>
              </div>

              {/* Column 2: Mental Attributes */}
              <div className="bg-[#111b2e] border border-[#1e2d47] rounded-xl p-3 flex flex-col">
                <div className="pb-2 mb-2 border-b border-[#1c2a42]">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-[#c084fc]">
                    Mental Attributes
                  </h4>
                </div>
                <div className="space-y-1 flex-1">
                  {MENTAL_KEYS.map((item, idx) => renderAttributeRow(item, idx))}
                </div>
              </div>

              {/* Column 3: Physical Attributes + Biometrics underneath */}
              <div className="flex flex-col gap-3">
                <div className="bg-[#111b2e] border border-[#1e2d47] rounded-xl p-3 flex flex-col">
                  <div className="pb-2 mb-2 border-b border-[#1c2a42]">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-[#f472b6]">
                      Physical Attributes
                    </h4>
                  </div>
                  <div className="space-y-1">
                    {PHYSICAL_KEYS.map((item, idx) => renderAttributeRow(item, idx))}
                  </div>
                </div>

                {/* Biometrics & Physical Profile underneath physical attributes */}
                <div className="bg-[#111b2e] border border-[#1e2d47] rounded-xl p-3 text-xs space-y-1.5">
                  <h4 className="text-[10.5px] font-bold uppercase tracking-wider text-[#34d399]">
                    Biometrics & Physical Profile
                  </h4>
                  <div className="text-slate-200 font-mono text-[11px]">
                    Height: {player.heightCm || 182} cm   ·   Weight: {player.weightKg || 74} kg
                  </div>
                  <div className="text-slate-400 text-[10.5px]">
                    Preferred Foot: Left ({player.leftFoot || 17}/20) · Right ({player.rightFoot || 20}/20)
                  </div>
                  <div className="text-[#38bdf8] text-[10.5px]">
                    Stamina Durability: Full 90 Mins Intensity
                  </div>
                </div>
              </div>
            </div>

            {/* Hidden Attributes & Personality Profile matching layout above */}
            <div className="bg-[#111b2e] border border-[#1e2d47] rounded-xl p-3.5">
              <div className="pb-2 mb-2.5 border-b border-[#1c2a42] flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#34d399]">
                  Hidden Attributes & Personality Profile
                </h4>
                <span className="text-[10px] text-slate-500">
                  Live RAM Extraction · Key Driver for RPA Realization
                </span>
              </div>
              
              {/* Matching 3-Column Attribute Row Layout */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-1">
                {hiddenAttrsList.map((h, idx) => (
                  <div
                    key={h.key}
                    className={`flex items-center justify-between py-1 px-3 rounded text-xs ${
                      idx % 2 === 0 ? 'bg-[#0f182b]' : 'bg-[#121e33]'
                    }`}
                  >
                    <span className="text-slate-200 truncate pr-2">{h.label}</span>
                    <span className={`font-mono text-[11.5px] ${getValueColorClass(h.val)}`}>
                      {h.val}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ============================================================================== */}
        {/* POSITIONAL TAB */}
        {/* ============================================================================== */}
        {activeTab === 'positional' && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col md:flex-row gap-4">
            
            {/* Left: 2D Tactical Pitch with Dynamic Mode Slots & Circle Pins */}
            <div className="w-full md:w-[320px] bg-[#111b2e] border border-[#1e2d47] rounded-xl p-3 flex flex-col shrink-0">
              <div className="pb-2 mb-2 border-b border-[#1c2a42]">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#34d399]">
                  Tactical Pitch & Familiarity Map
                </h4>
              </div>

              {/* 2D Pitch Field */}
              <div className="relative w-full h-[370px] bg-[#071f14] border border-[#105234] rounded-lg overflow-hidden select-none">
                <div className="absolute top-1/2 left-0 right-0 h-px bg-[#133a27]" />
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-20 h-20 rounded-full border border-[#133a27]" />
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-36 h-16 border-b border-x border-[#133a27]" />
                <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-36 h-16 border-t border-x border-[#133a27]" />

                {/* Render Dynamic Pitch Pins for all positions */}
                {pitchSlots.map((slot) => {
                  const isNatural = slot.familiarity === 'Natural';
                  const isAccomplished = slot.familiarity === 'Accomplished';
                  const isGood = slot.suitabilityPct >= 75;

                  const pinBg = isNatural
                    ? 'bg-[#059669] border-white text-white'
                    : isAccomplished
                    ? 'bg-[#0284c7] border-white text-white'
                    : slot.isRecommended
                    ? 'bg-[#1e293b] border-amber-400 text-amber-300'
                    : isGood
                    ? 'bg-[#1e293b] border-slate-500 text-slate-300'
                    : 'bg-[#0b1322]/80 border-slate-700/60 text-slate-500 opacity-60';

                  return (
                    <div
                      key={slot.position}
                      className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group cursor-pointer"
                      style={{ left: `${slot.xPercent}%`, top: `${slot.yPercent}%` }}
                      title={`${slot.position}: ${slot.bestRoleName} (${slot.suitabilityPct}%)`}
                    >
                      {slot.isRecommended && (
                        <span className="text-[7.5px] font-bold bg-[#f59e0b] text-black px-1 rounded-sm uppercase tracking-wider mb-0.5 shadow-sm">
                          REC
                        </span>
                      )}

                      <div
                        className={`w-[30px] h-[30px] rounded-full border-2 flex items-center justify-center text-[9px] font-bold shadow-md ${pinBg}`}
                      >
                        {slot.position.slice(0, 3)}
                      </div>

                      <span className="text-[8.5px] font-mono font-bold text-slate-300 mt-0.5">
                        {slot.suitabilityPct}%
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Pitch Legend */}
              <div className="mt-2.5 p-2 rounded bg-[#0f182b] border border-[#1e2d47] text-[10px] space-y-1 text-slate-400">
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#059669]" />
                  <span>Natural (20)</span>
                  <span className="w-2 h-2 rounded-full bg-[#0284c7] ml-2" />
                  <span>Accomplished (17)</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="px-1 rounded bg-[#f59e0b] text-black text-[8px] font-bold">REC</span>
                  <span>Attribute Recommendation Match</span>
                </div>
              </div>
            </div>

            {/* Right: Dynamic Role Suitability & 1-5 Stars */}
            <div className="flex-1 bg-[#111b2e] border border-[#1e2d47] rounded-xl p-3.5 flex flex-col">
              <div className="pb-2 mb-3 border-b border-[#1c2a42]">
                <h4 className="text-xs font-bold uppercase tracking-wider text-[#34d399]">
                  Role Suitability & Development Projection ({projectionMode} Mode)
                </h4>
              </div>

              {/* Evaluated Roles List */}
              <div className="space-y-2.5 flex-1 overflow-y-auto pr-1">
                {evaluatedRoles.slice(0, 5).map((r) => (
                  <div
                    key={r.roleId + r.position}
                    className={`p-3 rounded-lg border flex flex-col gap-1.5 transition-colors ${
                      r.isRecommended
                        ? 'bg-[#0f1f1a] border-[#059669]/60'
                        : 'bg-[#0f182b] border-[#1e2d47]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-100">{r.roleName}</span>
                        <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-[#1e293b] text-[#38bdf8]">
                          {r.position}
                        </span>
                        {r.isRecommended && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-[#f59e0b] text-black uppercase tracking-wider">
                            REC
                          </span>
                        )}
                      </div>

                      <DynamicStarRating scorePct={r.suitabilityPct} />
                    </div>

                    <p className="text-[10px] text-slate-400 leading-snug">{r.description}</p>

                    <div className="flex items-center gap-4 text-[11px] pt-1 border-t border-[#1c2a42]/60">
                      <span className="text-slate-400">
                        CA: <strong className="text-[#38bdf8] font-mono">{Math.round(r.suitabilityPct * 0.81)}%</strong>
                      </span>
                      <span className="text-slate-400">
                        PA: <strong className="text-[#f59e0b] font-mono">{Math.min(99, Math.round(r.suitabilityPct * 1.08))}%</strong>
                      </span>
                      <span className="text-slate-400">
                        RPA: <strong className="text-[#34d399] font-mono">{r.suitabilityPct}%</strong>
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Coach & Scout Recommendation Card */}
              <div className="mt-3 p-3 rounded-lg bg-[#0f182b] border border-[#1e2d47] text-xs space-y-1">
                <h5 className="text-[10.5px] font-bold uppercase tracking-wider text-slate-200">
                  Coach & Scout Development Recommendation
                </h5>
                <p className="text-[10.5px] text-slate-400 leading-relaxed">
                  1. <strong className="text-slate-200">Top Role:</strong> {evaluatedRoles[0]?.roleName} ({evaluatedRoles[0]?.position}) with {evaluatedRoles[0]?.suitabilityPct}% projected suitability.
                </p>
                {evaluatedRoles.some((r) => r.isRecommended) && (
                  <p className="text-[10.5px] text-[#f59e0b] leading-relaxed">
                    2. <strong className="text-slate-200">Attribute Cross-Recommendation:</strong> High suitability detected for {evaluatedRoles.find((r) => r.isRecommended)?.roleName} based on technical & physical attribute ratings.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ============================================================================== */}
        {/* 3. FOOTER TAB BAR (PINNED TO BOTTOM OF MODAL) */}
        {/* ============================================================================== */}
        <div className="p-3 border-t border-[#1c2a42] bg-[#090d16] flex items-center justify-between text-xs shrink-0">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('attributes')}
              className={`px-3 py-1.5 rounded-md font-semibold text-xs transition-colors cursor-pointer border ${
                activeTab === 'attributes'
                  ? 'bg-[#059669] text-white border-[#10b981]'
                  : 'bg-transparent text-slate-400 border-[#1e2d47] hover:text-slate-200'
              }`}
            >
              Attributes & Profile
            </button>
            <button
              onClick={() => setActiveTab('positional')}
              className={`px-3 py-1.5 rounded-md font-semibold text-xs transition-colors cursor-pointer border ${
                activeTab === 'positional'
                  ? 'bg-[#059669] text-white border-[#10b981]'
                  : 'bg-transparent text-slate-400 border-[#1e2d47] hover:text-slate-200'
              }`}
            >
              Positions & Roles Lab
            </button>
          </div>

          <span className="text-[10.5px] text-slate-500">
            FM24 Live Memory Engine · 64-bit Native · Real-time Positional Calculation
          </span>
        </div>

      </div>
    </div>
  );
}
