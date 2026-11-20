'use client';

import React, { useState, useRef } from 'react';
import { TacticSlot, Player, Duty, Position, TacticalIssue } from '../types';
import { getRoleById } from '../engine/roles';
import { calculateRoleSuitability } from '../engine/suitability';

export interface SkeletonPosition {
  id: string;
  label: string;
  position: Position;
  x: number;
  y: number;
}

// 24 Posisi Baku FM24 di Lapangan
export const FM_SKELETON_POSITIONS: SkeletonPosition[] = [
  // Lini Depan (Strikers - y: 14)
  { id: 'STCL', label: 'STCL', position: 'STC', x: 38, y: 14 },
  { id: 'STC', label: 'STC', position: 'STC', x: 50, y: 14 },
  { id: 'STCR', label: 'STCR', position: 'STC', x: 62, y: 14 },

  // Lini Gelandang Serang (Attacking Midfielders - y: 29)
  { id: 'AML', label: 'AML', position: 'AML', x: 16, y: 29 },
  { id: 'AMCL', label: 'AMCL', position: 'AMC', x: 38, y: 29 },
  { id: 'AMC', label: 'AMC', position: 'AMC', x: 50, y: 29 },
  { id: 'AMCR', label: 'AMCR', position: 'AMC', x: 62, y: 29 },
  { id: 'AMR', label: 'AMR', position: 'AMR', x: 84, y: 29 },

  // Lini Gelandang Tengah (Midfielders - y: 44)
  { id: 'ML', label: 'ML', position: 'ML', x: 14, y: 44 },
  { id: 'MCL', label: 'MCL', position: 'MC', x: 38, y: 44 },
  { id: 'MC', label: 'MC', position: 'MC', x: 50, y: 44 },
  { id: 'MCR', label: 'MCR', position: 'MC', x: 62, y: 44 },
  { id: 'MR', label: 'MR', position: 'MR', x: 86, y: 44 },

  // Lini Gelandang Bertahan & Wing-Back (DM & WB - y: 59)
  { id: 'WBL', label: 'WBL', position: 'WBL', x: 14, y: 59 },
  { id: 'DML', label: 'DML', position: 'DM', x: 38, y: 59 },
  { id: 'DM', label: 'DM', position: 'DM', x: 50, y: 59 },
  { id: 'DMR', label: 'DMR', position: 'DM', x: 62, y: 59 },
  { id: 'WBR', label: 'WBR', position: 'WBR', x: 86, y: 59 },

  // Lini Pertahanan (Defenders - y: 74)
  { id: 'DL', label: 'DL', position: 'DL', x: 16, y: 74 },
  { id: 'DCL', label: 'DCL', position: 'DC', x: 38, y: 74 },
  { id: 'DC', label: 'DC', position: 'DC', x: 50, y: 74 },
  { id: 'DCR', label: 'DCR', position: 'DC', x: 62, y: 74 },
  { id: 'DR', label: 'DR', position: 'DR', x: 84, y: 74 },

  // Kiper (Goalkeeper - y: 88)
  { id: 'GK', label: 'GK', position: 'GK', x: 50, y: 88 },
];

interface PitchBoardProps {
  slots: TacticSlot[];
  playersMap: Map<string, Player>;
  selectedSlotId: string | null;
  onSelectSlot: (slotId: string) => void;
  onSwapSlots: (sourceSlotId: string, targetSlotId: string) => void;
  onMoveSlot: (slotId: string, newX: number, newY: number, newPosition?: Position) => void;
  onAssignPlayerToSlot?: (slotId: string, playerId: string) => void;
  issues?: TacticalIssue[];
}

export function PitchBoard({
  slots,
  playersMap,
  selectedSlotId,
  onSelectSlot,
  onSwapSlots,
  onMoveSlot,
  onAssignPlayerToSlot,
  issues = [],
}: PitchBoardProps) {
  const pitchRef = useRef<HTMLDivElement>(null);
  const [draggedSlotId, setDraggedSlotId] = useState<string | null>(null);
  const [hoveredSlotId, setHoveredSlotId] = useState<string | null>(null);
  const [hoveredSkeletonId, setHoveredSkeletonId] = useState<string | null>(null);
  const [isDraggingOverPitch, setIsDraggingOverPitch] = useState<boolean>(false);

  // Skeleton grid default OFF: hanya muncul saat state ngedrag slot atau pemain
  const isDragging = !!draggedSlotId || isDraggingOverPitch;

  const getDutyColor = (duty: Duty) => {
    switch (duty) {
      case 'Defend':
      case 'Stopper':
      case 'Cover':
        return 'bg-sky-600/90 text-white border-sky-400/40';
      case 'Support':
      case 'Automatic':
        return 'bg-amber-500/95 text-slate-950 font-bold border-amber-300/40';
      case 'Attack':
        return 'bg-rose-600/90 text-white border-rose-400/40';
      default:
        return 'bg-slate-700 text-slate-200 border-slate-600';
    }
  };

  // Drag Handlers
  const handleDragStart = (e: React.DragEvent, slotId: string) => {
    e.dataTransfer.setData('text/slot-id', slotId);
    e.dataTransfer.setData('text/plain', slotId);
    e.dataTransfer.effectAllowed = 'move';
    setDraggedSlotId(slotId);
  };

  const handleDragOverPitch = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (!isDraggingOverPitch) setIsDraggingOverPitch(true);
  };

  // Handle Drop di Skeleton Posisi
  const handleDropOnSkeleton = (e: React.DragEvent, skeleton: SkeletonPosition) => {
    e.preventDefault();
    e.stopPropagation();

    const sourceSlotId = e.dataTransfer.getData('text/slot-id') || draggedSlotId;
    const squadPlayerId = e.dataTransfer.getData('text/squad-player-id');

    // 1. Jika memindahkan slot yang sudah ada ke skeleton posisi baru
    if (sourceSlotId) {
      onMoveSlot(sourceSlotId, skeleton.x, skeleton.y, skeleton.position);
    }
    // 2. Jika drag pemain dari squad list ke skeleton yang sudah ada slotnya
    else if (squadPlayerId && onAssignPlayerToSlot) {
      const nearbySlot = slots.find(
        s => Math.abs(s.x - skeleton.x) <= 5 && Math.abs(s.y - skeleton.y) <= 5
      );
      if (nearbySlot) {
        onAssignPlayerToSlot(nearbySlot.slotId, squadPlayerId);
      }
    }

    setDraggedSlotId(null);
    setHoveredSlotId(null);
    setHoveredSkeletonId(null);
    setIsDraggingOverPitch(false);
  };

  // Handle Drop di Atas Slot Pemain
  const handleDropOnSlot = (e: React.DragEvent, targetSlotId: string) => {
    e.preventDefault();
    e.stopPropagation();

    const sourceSlotId = e.dataTransfer.getData('text/slot-id') || draggedSlotId;
    const squadPlayerId = e.dataTransfer.getData('text/squad-player-id');

    if (sourceSlotId && sourceSlotId !== targetSlotId) {
      onSwapSlots(sourceSlotId, targetSlotId);
    } else if (squadPlayerId && onAssignPlayerToSlot) {
      onAssignPlayerToSlot(targetSlotId, squadPlayerId);
    }

    setDraggedSlotId(null);
    setHoveredSlotId(null);
    setHoveredSkeletonId(null);
    setIsDraggingOverPitch(false);
  };

  const handleDragEnd = () => {
    setDraggedSlotId(null);
    setHoveredSlotId(null);
    setHoveredSkeletonId(null);
    setIsDraggingOverPitch(false);
  };

  // Cek apakah koordinat skeleton ditempati oleh salah satu slot
  const isSkeletonOccupied = (sk: SkeletonPosition) => {
    return slots.some(s => Math.abs(s.x - sk.x) <= 4 && Math.abs(s.y - sk.y) <= 4);
  };

  return (
    <div className="w-full flex flex-col items-center">
      {/* 2D Pitch Container */}
      <div
        ref={pitchRef}
        onDragOver={handleDragOverPitch}
        onDragLeave={() => setIsDraggingOverPitch(false)}
        className="relative w-full aspect-[3/4] max-w-[620px] mx-auto rounded-2xl overflow-hidden shadow-xl border border-emerald-900/60 bg-gradient-to-b from-[#062419] via-[#051f15] to-[#041a12] select-none ring-1 ring-white/5"
      >
        {/* Rumput Garis-Garis Halus FM */}
        <div className="absolute inset-0 opacity-[0.07] pointer-events-none bg-[repeating-linear-gradient(0deg,#fff_0px,#fff_28px,transparent_28px,transparent_56px)]" />

        {/* Garis-Garis Lapangan Sepak Bola */}
        <div className="absolute inset-4 border border-emerald-200/20 rounded-md pointer-events-none">
          {/* Garis Tengah & Lingkaran Tengah */}
          <div className="absolute top-1/2 left-0 right-0 h-[1.5px] bg-emerald-200/20" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-28 h-28 border border-emerald-200/20 rounded-full" />
          <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-1.5 h-1.5 bg-emerald-200/30 rounded-full" />

          {/* Kotak Penalti Atas (Gawang Lawan) */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-56 h-28 border-b border-x border-emerald-200/20 rounded-b" />
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-28 h-12 border-b border-x border-emerald-200/20" />
          <div className="absolute top-20 left-1/2 -translate-x-1/2 w-20 h-10 border-b border-emerald-200/20 rounded-b-full" />

          {/* Kotak Penalti Bawah (Gawang Kita) */}
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-56 h-28 border-t border-x border-emerald-200/20 rounded-t" />
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-28 h-12 border-t border-x border-emerald-200/20" />
          <div className="absolute bottom-20 left-1/2 -translate-x-1/2 w-20 h-10 border-t border-emerald-200/20 rounded-t-full" />
        </div>

        {/* Watermark FM Vibe */}
        <div className="absolute bottom-5 right-5 text-emerald-300/[0.06] text-3xl font-black italic tracking-widest pointer-events-none select-none">
          FM TACTICS
        </div>

        {/* ======================================================== */}
        {/* RENDER SKELETON DROPZONES (Hanya Muncul Saat Dragging)    */}
        {/* ======================================================== */}
        {isDragging &&
          FM_SKELETON_POSITIONS.map((skeleton) => {
            const occupied = isSkeletonOccupied(skeleton);
            const isHovered = hoveredSkeletonId === skeleton.id;

            // Jangan render skeleton jika posisinya sudah ditempati kartu pemain
            if (occupied) return null;

            return (
              <div
                key={skeleton.id}
                onDragOver={(e) => {
                  e.preventDefault();
                  setHoveredSkeletonId(skeleton.id);
                }}
                onDragLeave={() => {
                  if (hoveredSkeletonId === skeleton.id) setHoveredSkeletonId(null);
                }}
                onDrop={(e) => handleDropOnSkeleton(e, skeleton)}
                style={{
                  left: `${skeleton.x}%`,
                  top: `${skeleton.y}%`,
                }}
                className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full flex flex-col items-center justify-center transition-all duration-150 z-0 cursor-pointer ${
                  isHovered
                    ? 'w-13 h-13 bg-emerald-500/25 border-2 border-dashed border-emerald-400 scale-125 shadow-md shadow-emerald-500/30'
                    : 'w-11 h-11 bg-slate-950/50 border border-dashed border-emerald-400/40 hover:border-emerald-300 hover:bg-emerald-950/40'
                }`}
                title={`Drop di sini untuk mengubah posisi menjadi ${skeleton.label}`}
              >
                <span
                  className={`text-[9px] font-bold tracking-wider ${
                    isHovered ? 'text-emerald-200 font-black' : 'text-emerald-300/80'
                  }`}
                >
                  {skeleton.label}
                </span>

                {/* Tooltip Keterangan Drop Target */}
                {isHovered && (
                  <div className="absolute -top-7 whitespace-nowrap bg-emerald-600 text-white font-bold text-[9px] px-2 py-0.5 rounded-full shadow-md pointer-events-none">
                    Pindah ke {skeleton.label}
                  </div>
                )}
              </div>
            );
          })}

        {/* ======================================================== */}
        {/* RENDER 11 PLAYER SLOTS                                   */}
        {/* ======================================================== */}
        {slots.map((slot) => {
          const role = getRoleById(slot.roleId);
          const player = slot.assignedPlayerId ? playersMap.get(slot.assignedPlayerId) : undefined;
          const isSelected = selectedSlotId === slot.slotId;
          const isBeingDragged = draggedSlotId === slot.slotId;
          const isHoveredTarget = hoveredSlotId === slot.slotId && draggedSlotId !== slot.slotId;
          const slotIssues = issues.filter(issue =>
            issue.severity !== 'info' && (
              issue.affectedSlotIds?.length
                ? issue.affectedSlotIds.includes(slot.slotId)
                : issue.affectedPositions?.includes(slot.position)
            )
          );
          const hasWarning = slotIssues.length > 0;
          const hasDanger = slotIssues.some(issue => issue.severity === 'danger');

          let suitabilityScore = 0;
          if (player && role) {
            const res = calculateRoleSuitability(player, role, slot.position);
            suitabilityScore = res.score;
          }

          return (
            <div
              key={slot.slotId}
              draggable={true}
              onDragStart={(e) => handleDragStart(e, slot.slotId)}
              onDragEnd={handleDragEnd}
              onDragOver={(e) => {
                e.preventDefault();
                setHoveredSlotId(slot.slotId);
              }}
              onDragLeave={() => {
                if (hoveredSlotId === slot.slotId) setHoveredSlotId(null);
              }}
              onDrop={(e) => handleDropOnSlot(e, slot.slotId)}
              style={{
                left: `${slot.x}%`,
                top: `${slot.y}%`,
              }}
              onClick={() => onSelectSlot(slot.slotId)}
              className={`absolute -translate-x-1/2 -translate-y-1/2 cursor-grab active:cursor-grabbing transition-all duration-150 group z-10 ${
                isBeingDragged ? 'opacity-30 scale-90' : 'opacity-100'
              }`}
            >
              {/* Lingkaran Kaos / Kartu Slot */}
              <div className="flex flex-col items-center">
                {/* Badge Icon Slot */}
                <div
                  className={`relative w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center shadow-md border transition-all ${
                    isHoveredTarget
                      ? 'ring-3 ring-emerald-400 border-white bg-emerald-950 scale-120 shadow-emerald-500/50'
                      : isSelected
                      ? 'ring-3 ring-emerald-400 border-emerald-300 bg-slate-900 scale-110 shadow-lg'
                      : hasWarning
                      ? hasDanger
                        ? 'border-rose-500 bg-slate-900 ring-2 ring-rose-500/60'
                        : 'border-amber-400 bg-slate-900 ring-2 ring-amber-400/50'
                      : 'border-slate-600 bg-slate-900/95 group-hover:scale-105 group-hover:border-emerald-400/80'
                  }`}
                >
                  {player ? (
                    <span className="font-extrabold text-xs sm:text-sm text-slate-100 tracking-tight">
                      {slot.position}
                    </span>
                  ) : (
                    <span className="font-bold text-xs text-slate-500 font-mono">+</span>
                  )}

                  {/* Duty Badge Bulat Kecil di Pojok Kanan Atas */}
                  <div
                    className={`absolute -top-1 -right-1 px-1.5 py-0.2 rounded-full text-[8.5px] font-bold border shadow-xs uppercase ${getDutyColor(
                      slot.duty
                    )}`}
                  >
                    {slot.duty.slice(0, 2)}
                  </div>

                  {/* Warning Alert Icon jika ada clash */}
                  {hasWarning && (
                    <div
                      className={`absolute -bottom-1 -left-1 rounded-full p-0.5 text-white shadow-xs ${hasDanger ? 'bg-rose-600' : 'bg-amber-500'}`}
                      title={`${slotIssues.length} isu pada posisi ${slot.position}: ${slotIssues.map(issue => issue.title).join('; ')}. Klik pemain untuk melihat detail dan solusi.`}
                      aria-label={`${slotIssues.length} isu taktis. Klik pemain untuk melihat detail.`}
                    >
                      <span className="block text-[8px] font-black px-1 leading-none">!</span>
                    </div>
                  )}

                  {/* Hover Tag saat drag over untuk swap */}
                  {isHoveredTarget && (
                    <div className="absolute -top-6 whitespace-nowrap bg-emerald-600 text-white font-bold text-[9px] px-2 py-0.5 rounded-full shadow-md pointer-events-none">
                      Tukar / Pasang
                    </div>
                  )}
                </div>

                {/* Box Nama Pemain & Role */}
                <div className="mt-1 flex flex-col items-center pointer-events-none">
                  {/* Nama Pemain */}
                  <div className="bg-slate-950/90 text-slate-100 px-2 py-0.5 rounded-md text-[11px] font-medium border border-slate-700/60 shadow-xs max-w-[95px] sm:max-w-[110px] truncate text-center">
                    {player ? player.name.split(' ').pop() : 'Empty'}
                  </div>

                  {/* Role Code & Suitability % */}
                  <div className="flex items-center gap-1 mt-0.5">
                    <span className="text-[10px] font-semibold text-slate-300 bg-slate-900 px-1 py-0.2 rounded border border-slate-700/60 font-mono">
                      {role?.code || slot.roleId.toUpperCase()}
                    </span>
                    {player && (
                      <span
                        className={`text-[9.5px] font-bold px-1 py-0.2 rounded font-mono ${
                          suitabilityScore >= 75
                            ? 'text-emerald-400 bg-emerald-950/70 border border-emerald-800/60'
                            : suitabilityScore >= 60
                            ? 'text-amber-400 bg-amber-950/70 border border-amber-800/60'
                            : 'text-rose-400 bg-rose-950/70 border border-rose-800/60'
                        }`}
                      >
                        {suitabilityScore}%
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
