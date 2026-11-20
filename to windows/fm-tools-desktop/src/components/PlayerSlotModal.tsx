'use client';

import React, { useState } from 'react';
import { TacticSlot, Player, Duty, PlayerInstructionType, TacticalIssue } from '../types';
import { getRoleById, getRolesByPosition } from '../engine/roles';
import { calculateRoleSuitability } from '../engine/suitability';
import { getTailoredPIRecommendations } from '../engine/piEnhancer';
import {
  X,
  Lock,
  Sparkles,
  Check,
  User,
  Sliders,
  Eye,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';

interface PlayerSlotModalProps {
  slot: TacticSlot;
  allSlots: TacticSlot[];
  players: Player[];
  playersMap: Map<string, Player>;
  onClose: () => void;
  onUpdateSlot: (updatedSlot: TacticSlot) => void;
  onOpenPlayerAttributes?: (player: Player) => void;
  issues?: TacticalIssue[];
}

export function PlayerSlotModal({
  slot,
  allSlots,
  players,
  playersMap,
  onClose,
  onUpdateSlot,
  onOpenPlayerAttributes,
  issues = [],
}: PlayerSlotModalProps) {
  const [activeTab, setActiveTab] = useState<'role' | 'instructions'>('role');
  const currentRole = getRoleById(slot.roleId);
  const availableRoles = getRolesByPosition(slot.position);
  const currentPlayer = slot.assignedPlayerId ? playersMap.get(slot.assignedPlayerId) : undefined;
  const slotIssues = issues.filter(issue =>
    issue.severity !== 'info' && (
      issue.affectedSlotIds?.length
        ? issue.affectedSlotIds.includes(slot.slotId)
        : issue.affectedPositions?.includes(slot.position)
    )
  );

  // Hitung suitability
  const suitability = currentPlayer && currentRole
    ? calculateRoleSuitability(currentPlayer, currentRole, slot.position)
    : null;

  // Hitung Tailored PIs
  const tailoredPIs = currentPlayer && currentRole
    ? getTailoredPIRecommendations(currentPlayer, currentRole, slot, allSlots, playersMap)
    : [];

  const handlePlayerChange = (playerId: string) => {
    onUpdateSlot({
      ...slot,
      assignedPlayerId: playerId === 'none' ? undefined : playerId,
    });
  };

  const handleRoleChange = (roleId: string) => {
    const newRole = getRoleById(roleId);
    if (!newRole) return;
    const newDuty = newRole.availableDuties.includes(slot.duty) ? slot.duty : newRole.availableDuties[0];
    onUpdateSlot({
      ...slot,
      roleId,
      duty: newDuty,
    });
  };

  const handleDutyChange = (duty: Duty) => {
    onUpdateSlot({
      ...slot,
      duty,
    });
  };

  // Mutually exclusive pairs
  const MUTUALLY_EXCLUSIVE_PAIRS: Record<string, PlayerInstructionType> = {
    take_more_risks: 'fewer_risky_passes',
    fewer_risky_passes: 'take_more_risks',
    shoot_more_often: 'shoot_less_often',
    shoot_less_often: 'shoot_more_often',
    dribble_more: 'dribble_less',
    dribble_less: 'dribble_more',
    cut_inside_with_ball: 'run_wide_with_ball',
    run_wide_with_ball: 'cut_inside_with_ball',
    cross_more_often: 'cross_less_often',
    cross_less_often: 'cross_more_often',
    stay_wider: 'sit_narrower',
    sit_narrower: 'stay_wider',
    close_down_more: 'close_down_less',
    close_down_less: 'close_down_more',
    tackle_harder: 'ease_off_tackles',
    ease_off_tackles: 'tackle_harder',
    hold_position: 'roam_from_position',
    roam_from_position: 'hold_position',
  };

  const toggleCustomPI = (pi: PlayerInstructionType) => {
    if (currentRole?.hardcodedPIs.includes(pi) || currentRole?.incompatiblePIs.includes(pi)) {
      return;
    }

    const exists = slot.customPIs.includes(pi);
    let updated: PlayerInstructionType[];

    if (exists) {
      updated = slot.customPIs.filter(p => p !== pi);
    } else {
      const conflicting = MUTUALLY_EXCLUSIVE_PAIRS[pi];
      const filtered = conflicting ? slot.customPIs.filter(p => p !== conflicting) : slot.customPIs;
      updated = [...filtered, pi];
    }

    onUpdateSlot({
      ...slot,
      customPIs: updated,
    });
  };

  const renderPIButton = (
    pi: PlayerInstructionType,
    label: string,
    subtitle?: string
  ) => {
    const isHardcoded = currentRole?.hardcodedPIs.includes(pi);
    const isIncompatible = currentRole?.incompatiblePIs.includes(pi);
    const isCustomActive = slot.customPIs.includes(pi);

    if (isIncompatible) {
      return (
        <button
          key={pi}
          type="button"
          disabled
          className="p-2.5 rounded-lg text-xs border bg-slate-950/30 border-slate-800 text-slate-600 line-through cursor-not-allowed flex items-center justify-between opacity-50"
          title={`Tidak kompatibel dengan peran ${currentRole?.name}`}
        >
          <div className="flex items-center gap-1.5 truncate">
            <Lock className="w-3 h-3 text-slate-700 shrink-0" />
            <span className="truncate">{label}</span>
          </div>
          <span className="text-[9px] uppercase font-semibold text-slate-600 bg-slate-900 px-1.5 py-0.5 rounded font-mono">
            Dilarang
          </span>
        </button>
      );
    }

    if (isHardcoded) {
      return (
        <button
          key={pi}
          type="button"
          disabled
          className="p-2.5 rounded-lg text-xs border bg-emerald-950/60 border-emerald-800/80 text-emerald-200 font-medium cursor-not-allowed flex items-center justify-between shadow-xs"
          title={`Instruksi wajib bawaan terkunci dari peran ${currentRole?.name}`}
        >
          <div className="flex items-center gap-1.5 truncate">
            <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="truncate font-semibold">{label}</span>
          </div>
          <span className="text-[9px] uppercase font-bold text-emerald-300 bg-emerald-900/60 px-1.5 py-0.5 rounded border border-emerald-700/60 shrink-0 font-mono">
            Wajib Peran 🔒
          </span>
        </button>
      );
    }

    return (
      <button
        key={pi}
        type="button"
        onClick={() => toggleCustomPI(pi)}
        className={`p-2.5 rounded-lg text-xs font-medium border transition-colors flex items-center justify-between cursor-pointer ${
          isCustomActive
            ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500 shadow-xs'
            : 'bg-slate-800/60 hover:bg-slate-800 text-slate-300 border-slate-700/70 hover:text-white hover:border-slate-600'
        }`}
      >
        <span className="truncate">{label}</span>
        {isCustomActive ? (
          <span className="text-[9px] uppercase font-bold text-white bg-black/25 px-1.5 py-0.5 rounded border border-emerald-400 shrink-0 flex items-center gap-1 font-mono">
            <Check className="w-2.5 h-2.5" />
            Aktif
          </span>
        ) : (
          subtitle && <span className="text-[10px] text-slate-500 font-normal shrink-0">{subtitle}</span>
        )}
      </button>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-150">
      <div className="bg-slate-900 border border-slate-800 rounded-xl w-full max-w-3xl max-h-[92vh] overflow-hidden flex flex-col shadow-xl">
        {/* Header Modal */}
        <div className="p-4 sm:p-5 border-b border-slate-800 flex items-center justify-between bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-emerald-950/80 border border-emerald-800/80 flex items-center justify-center font-bold font-mono text-emerald-300 text-sm shadow-xs">
              {slot.position}
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-slate-100 flex items-center gap-2">
                Konfigurasi Slot {slot.position}
                <span className="text-xs font-semibold text-emerald-400 font-mono">
                  ({currentRole?.name} • {slot.duty})
                </span>
              </h3>
              <p className="text-xs text-slate-400">
                Pilih peran, duty, dan atur instruksi individu (Personal Instructions)
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition-colors cursor-pointer border border-slate-700/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Switcher: Peran & Pemain vs Personal Instructions */}
        <div className="flex border-b border-slate-800 bg-slate-950/40 px-4 text-xs font-semibold gap-2">
          <button
            onClick={() => setActiveTab('role')}
            className={`py-2.5 px-3 border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
              activeTab === 'role'
                ? 'border-emerald-500 text-emerald-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <User className="w-3.5 h-3.5" />
            <span>Pemain &amp; Peran</span>
          </button>

          <button
            onClick={() => setActiveTab('instructions')}
            className={`py-2.5 px-3 border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
              activeTab === 'instructions'
                ? 'border-emerald-500 text-emerald-400'
                : 'border-transparent text-slate-400 hover:text-slate-200'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Personal Instructions</span>
            {slot.customPIs.length > 0 && (
              <span className="text-[9.5px] bg-emerald-600 text-white px-1.5 py-0.2 rounded font-bold font-mono">
                {slot.customPIs.length} Kustom
              </span>
            )}
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 flex-1 text-xs sm:text-sm bg-slate-950/20">
          {/* ======================================================== */}
          {/* TAB 1: PEMAIN & ROLE CONFIGURATION                      */}
          {/* ======================================================== */}
          {activeTab === 'role' && (
            <div className="space-y-4">
              {slotIssues.length > 0 && (
                <section className="rounded-lg border border-rose-800/60 bg-rose-950/20 p-3.5" aria-labelledby="slot-warning-title">
                  <div className="mb-2.5 flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <div>
                      <h3 id="slot-warning-title" className="text-xs font-bold text-rose-200">Mengapa posisi {slot.position} ditandai?</h3>
                      <p className="mt-0.5 text-[10.5px] text-slate-400">Tanda ini menjelaskan masalah struktur taktik, bukan berarti pemainnya selalu buruk.</p>
                    </div>
                  </div>
                  <div className="space-y-2.5">
                    {slotIssues.map(issue => (
                      <article key={issue.id} className="border-l-2 border-rose-600 pl-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-[11px] font-bold text-slate-100">{issue.title}</h4>
                          <span className={`rounded px-1.5 py-0.2 text-[8px] font-bold uppercase tracking-wider font-mono ${issue.severity === 'danger' ? 'bg-rose-900 text-rose-200' : 'bg-amber-900/70 text-amber-200'}`}>{issue.severity === 'danger' ? 'Bahaya' : 'Perhatian'}</span>
                        </div>
                        <p className="mt-1 text-[10.5px] leading-relaxed text-slate-300">{issue.description}</p>
                        <div className="mt-1.5 rounded-md border border-emerald-800/40 bg-emerald-950/20 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-emerald-200">
                          <span className="font-bold">Cara memperbaiki:</span> {issue.suggestedFix}
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              )}

              {/* 1. Pilih Pemain */}
              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                  Pemain yang Ditugaskan
                </label>
                <select
                  value={slot.assignedPlayerId || 'none'}
                  onChange={(e) => handlePlayerChange(e.target.value)}
                  className="w-full bg-slate-800/80 border border-slate-700/70 rounded-lg px-3 py-2 text-slate-100 font-medium focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 focus:outline-none cursor-pointer text-xs"
                >
                  <option value="none">-- Belum Ada Pemain (Kosong) --</option>
                  {players.map((p) => {
                    const isNatural = p.positions.some(
                      pos => pos.position === slot.position && pos.familiarity === 'Natural'
                    );
                    return (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.age} thn) {isNatural ? '★ Natural' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* 2. Pilih Role & Duty */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                    Peran (Role FM24)
                  </label>
                  <select
                    value={slot.roleId}
                    onChange={(e) => handleRoleChange(e.target.value)}
                    className="w-full bg-slate-800/80 border border-slate-700/70 rounded-lg px-3 py-2 text-slate-100 font-medium focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 focus:outline-none cursor-pointer text-xs"
                  >
                    {availableRoles.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name} ({r.code})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1.5">
                    Tugas (Duty)
                  </label>
                  <div className="flex gap-2">
                    {currentRole?.availableDuties.map((duty) => (
                      <button
                        key={duty}
                        onClick={() => handleDutyChange(duty)}
                        className={`flex-1 py-1.5 px-2 rounded-lg font-semibold text-xs uppercase tracking-wide border transition-colors cursor-pointer ${
                          slot.duty === duty
                            ? duty === 'Defend' || duty === 'Stopper' || duty === 'Cover'
                              ? 'bg-sky-600 text-white border-sky-400/80 shadow-xs'
                              : duty === 'Attack'
                              ? 'bg-rose-600 text-white border-rose-400/80 shadow-xs'
                              : 'bg-amber-500 text-slate-950 border-amber-300/80 shadow-xs font-bold'
                            : 'bg-slate-800/70 text-slate-400 border-slate-700/60 hover:text-slate-100'
                        }`}
                      >
                        {duty}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Deskripsi Role */}
              {currentRole && (
                <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-800 text-xs text-slate-400">
                  <span className="font-semibold text-slate-200 mr-1.5">{currentRole.name}:</span>
                  {currentRole.description}
                </div>
              )}

              {/* Suitability Score Box */}
              {suitability && (
                <div className="p-3.5 bg-slate-800/50 rounded-lg border border-slate-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-400 font-medium">Kecocokan Peran (Suitability)</div>
                    <div className="text-base font-bold font-mono text-slate-100 mt-0.5">
                      {suitability.score}%{' '}
                      <span className="text-amber-400 text-xs ml-1.5 font-bold">
                        {'★'.repeat(Math.floor(suitability.stars))}
                        {suitability.stars % 1 !== 0 ? '½' : ''}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-left sm:text-right text-xs text-slate-400 font-mono">
                      <div>Key Attr: <span className="text-emerald-400 font-bold">{suitability.keyScoreAvg}</span></div>
                      <div>Desirable: <span className="text-slate-300 font-bold">{suitability.desirableScoreAvg}</span></div>
                    </div>
                    {currentPlayer && onOpenPlayerAttributes && (
                      <button
                        onClick={() => onOpenPlayerAttributes(currentPlayer)}
                        className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-lg text-xs font-medium border border-slate-700/70 transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
                        title="Buka profil lengkap atribut FM24 pemain"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Profil Atribut</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Quick Link ke Tab Personal Instructions */}
              <div className="p-3 bg-slate-800/40 rounded-lg border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-xs text-slate-100">Instruksi Individu Pemain (PIs)</div>
                  <div className="text-[11px] text-slate-400">
                    {currentRole?.hardcodedPIs.length || 0} instruksi wajib terkunci 🔒 • {slot.customPIs.length} instruksi tambahan aktif
                  </div>
                </div>
                <button
                  onClick={() => setActiveTab('instructions')}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/70 font-medium rounded-lg text-xs transition-colors cursor-pointer"
                >
                  Buka PI Studio
                </button>
              </div>
            </div>
          )}

          {/* ======================================================== */}
          {/* TAB 2: PERSONAL INSTRUCTIONS STUDIO (WITH ROLE LOCKS)   */}
          {/* ======================================================== */}
          {activeTab === 'instructions' && (
            <div className="space-y-4">
              {/* Petunjuk Banner */}
              <div className="p-3 bg-slate-800/50 rounded-lg border border-slate-700/60 flex items-center justify-between text-xs text-slate-300">
                <div className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-[11px] leading-relaxed">
                    Instruksi dengan label <strong className="text-emerald-300">Wajib Peran 🔒</strong> terkunci permanen oleh role <strong>{currentRole?.name}</strong>. Instruksi bebas lainnya dapat diklik untuk diaktifkan (<strong className="text-emerald-400">Hijau</strong>).
                  </span>
                </div>
                {slot.customPIs.length > 0 && (
                  <button
                    onClick={() => onUpdateSlot({ ...slot, customPIs: [] })}
                    className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white text-[11px] rounded-md transition-colors shrink-0 cursor-pointer flex items-center gap-1 border border-slate-700/50"
                    title="Hapus semua instruksi kustom tambahan"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Reset
                  </button>
                )}
              </div>

              {/* 1. Operan & Distribusi (Passing) */}
              <div>
                <h4 className="font-bold text-xs text-slate-200 uppercase tracking-wider mb-1.5">
                  Operan &amp; Risiko Distribusi (Passing)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {renderPIButton('take_more_risks', 'Take More Risks (Lepas Umpan Terobosan Berisiko)')}
                  {renderPIButton('fewer_risky_passes', 'Fewer Risky Passes (Operan Aman Terkendali)')}
                </div>
              </div>

              {/* 2. Tembakan (Shooting) */}
              <div className="pt-2.5 border-t border-slate-800">
                <h4 className="font-bold text-xs text-slate-200 uppercase tracking-wider mb-1.5">
                  Tembakan ke Gawang (Shooting)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {renderPIButton('shoot_more_often', 'Shoot More Often (Sering Menembak Jarak Jauh)')}
                  {renderPIButton('shoot_less_often', 'Shoot Less Often (Tahan Tembakan Spekulatif)')}
                </div>
              </div>

              {/* 3. Dribel & Manuver Bola */}
              <div className="pt-2.5 border-t border-slate-800">
                <h4 className="font-bold text-xs text-slate-200 uppercase tracking-wider mb-1.5">
                  Dribel &amp; Jalur Membawa Bola (Dribbling)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {renderPIButton('dribble_more', 'Dribble More (Aktif Menusuk Melewati Lawan)')}
                  {renderPIButton('dribble_less', 'Dribble Less (Segera Alirkan Bola Tanpa Dribel)')}
                  {renderPIButton('cut_inside_with_ball', 'Cut Inside With Ball (Memotong ke Koridor Dalam)')}
                  {renderPIButton('run_wide_with_ball', 'Run Wide With Ball (Menyusuri Garis Tepi Luar)')}
                </div>
              </div>

              {/* 4. Umpan Silang (Crossing) */}
              <div className="pt-2.5 border-t border-slate-800">
                <h4 className="font-bold text-xs text-slate-200 uppercase tracking-wider mb-1.5">
                  Umpan Silang (Crossing)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {renderPIButton('cross_more_often', 'Cross More Often (Sering Melepaskan Umpan Silang)')}
                  {renderPIButton('cross_less_often', 'Cross Less Often (Jarang Mengumpan Silang)')}
                  {renderPIButton('cross_aim_near_post', 'Cross Aim Near Post (Target Tiang Dekat)')}
                  {renderPIButton('cross_aim_far_post', 'Cross Aim Far Post (Target Tiang Jauh)')}
                  {renderPIButton('cross_aim_target_forward', 'Cross Aim Target Forward (Target ke Penyerang Jangkung)')}
                </div>
              </div>

              {/* 5. Pergerakan Posisi (Positioning & Movement) */}
              <div className="pt-2.5 border-t border-slate-800">
                <h4 className="font-bold text-xs text-slate-200 uppercase tracking-wider mb-1.5">
                  Pergerakan Posisi &amp; Ruang (Movement)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {renderPIButton('stay_wider', 'Stay Wider (Menempel Garis Tepi Lapangan)')}
                  {renderPIButton('sit_narrower', 'Sit Narrower (Menyempit Menjaga Koridor Tengah)')}
                  {renderPIButton('move_into_channels', 'Move Into Channels (Menyusup Antara Bek Lawan)')}
                  {renderPIButton('roam_from_position', 'Roam From Position (Bebas Berkelana Mencari Ruang)')}
                  {renderPIButton('hold_position', 'Hold Position (Disiplin Menjaga Posisi Zonal)')}
                  {renderPIButton('get_further_forward', 'Get Further Forward (Maju Menyerbu Kotak Penalti)')}
                  {renderPIButton('hold_up_ball', 'Hold Up Ball (Menahan Bola Lindungi dengan Badan)')}
                  {renderPIButton('drop_deeper', 'Drop Deeper (Turun Menjemput Bola ke Lini Tengah)')}
                </div>
              </div>

              {/* 6. Bertahan & Pressing (Defending) */}
              <div className="pt-2.5 border-t border-slate-800">
                <h4 className="font-bold text-xs text-slate-200 uppercase tracking-wider mb-1.5">
                  Pressing, Duel, &amp; Tekel (Defending)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {renderPIButton('close_down_more', 'Close Down More (Menekan Pemain Lawan Lebih Rapat)')}
                  {renderPIButton('close_down_less', 'Close Down Less (Menahan Diri Tidak Meninggalkan Barisan)')}
                  {renderPIButton('tackle_harder', 'Tackle Harder (Tekel Keras Agresif Rebut Bola)')}
                  {renderPIButton('ease_off_tackles', 'Ease Off Tackles (Hati-hati Bertahan Tanpa Pelanggaran)')}
                  {renderPIButton('mark_tighter', 'Mark Tighter (Kawal Pemain Lawan Sangat Melekat)')}
                </div>
              </div>

              {/* 7. AI Enhancer Rekomendasi Pintar */}
              {tailoredPIs.length > 0 && (
                <div className="p-3.5 bg-slate-800/40 rounded-lg border border-slate-700/60 mt-3">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400 mb-2">
                    <Sparkles className="w-3.5 h-3.5" />
                    Saran Berdasarkan Atribut Unik {currentPlayer?.name}:
                  </div>
                  <div className="space-y-2">
                    {tailoredPIs.map((rec) => {
                      const isApplied = slot.customPIs.includes(rec.recommendedPI);
                      return (
                        <div
                          key={rec.recommendedPI}
                          className="p-2.5 bg-slate-900/80 rounded-md border border-slate-700/60 flex items-start justify-between gap-3 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-slate-200 capitalize">
                              {rec.recommendedPI.replace(/_/g, ' ')}:
                            </span>{' '}
                            <span className="text-slate-400 text-[11px] leading-relaxed">
                              {rec.tacticalBenefit}
                            </span>
                          </div>
                          <button
                            onClick={() => toggleCustomPI(rec.recommendedPI)}
                            className={`shrink-0 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer flex items-center gap-1 ${
                              isApplied
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700/70'
                            }`}
                          >
                            {isApplied ? 'Aktif' : 'Aktifkan'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-3.5 sm:p-4 border-t border-slate-800 bg-slate-950/60 flex items-center justify-between">
          <div className="text-xs text-slate-400">
            Perubahan langsung tersimpan dan dianalisis secara real-time
          </div>
          <button
            onClick={onClose}
            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold rounded-lg text-xs shadow-xs transition-colors cursor-pointer"
          >
            Selesai &amp; Simpan
          </button>
        </div>
      </div>
    </div>
  );
}
