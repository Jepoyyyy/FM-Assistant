'use client';

import React, { useState, useMemo } from 'react';
import { Player, TacticSlot, Position } from '../types';
import { getRoleById } from '../engine/roles';
import { calculateRoleSuitability } from '../engine/suitability';

interface SquadListPanelProps {
  players: Player[];
  slots: TacticSlot[];
  onOpenPlayerAttributes: (player: Player) => void;
  onAssignPlayerToSlot: (slotId: string, playerId: string) => void;
  onSelectSlot: (slotId: string) => void;
}

export function SquadListPanel({
  players,
  slots,
  onOpenPlayerAttributes,
  onAssignPlayerToSlot,
  onSelectSlot,
}: SquadListPanelProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'starter' | 'sub' | 'GK' | 'DEF' | 'MID' | 'ATT'>('all');

  // Map slot yang ditempati oleh setiap pemain
  const playerSlotMap = useMemo(() => {
    const map = new Map<string, TacticSlot>();
    slots.forEach(slot => {
      if (slot.assignedPlayerId) {
        map.set(slot.assignedPlayerId, slot);
      }
    });
    return map;
  }, [slots]);

  // Kategorisasi Posisi Pemain
  const isPositionInGroup = (pos: Position, group: 'GK' | 'DEF' | 'MID' | 'ATT') => {
    if (group === 'GK') return pos === 'GK';
    if (group === 'DEF') return ['DR', 'DL', 'DC', 'WBR', 'WBL'].includes(pos);
    if (group === 'MID') return ['DM', 'MC', 'MR', 'ML'].includes(pos);
    if (group === 'ATT') return ['AMR', 'AML', 'AMC', 'STC'].includes(pos);
    return false;
  };

  // Filter Pemain
  const filteredPlayers = useMemo(() => {
    return players.filter(player => {
      // 1. Filter Search
      if (searchTerm) {
        const query = searchTerm.toLowerCase();
        const matchesName = player.name.toLowerCase().includes(query);
        const matchesPos = player.positions.some(p => p.position.toLowerCase().includes(query));
        if (!matchesName && !matchesPos) return false;
      }

      // 2. Filter Kategori
      const assignedSlot = playerSlotMap.get(player.id);
      if (categoryFilter === 'starter') return !!assignedSlot;
      if (categoryFilter === 'sub') return !assignedSlot;
      if (categoryFilter === 'GK' || categoryFilter === 'DEF' || categoryFilter === 'MID' || categoryFilter === 'ATT') {
        return player.positions.some(p => isPositionInGroup(p.position, categoryFilter));
      }

      return true;
    });
  }, [players, searchTerm, categoryFilter, playerSlotMap]);

  const handleDragStart = (e: React.DragEvent, playerId: string) => {
    e.dataTransfer.setData('text/squad-player-id', playerId);
    e.dataTransfer.setData('text/plain', playerId);
    e.dataTransfer.effectAllowed = 'move';
  };

  return (
    <div className="bg-slate-900/80 border border-slate-800 rounded-xl flex flex-col h-full overflow-hidden shadow-sm">
      {/* Header Panel */}
      <div className="p-3.5 border-b border-slate-800 bg-slate-950/60 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm text-slate-100">Daftar Skuad Pemain</span>
          </div>
          <span className="text-[11px] bg-slate-800 text-slate-300 px-2 py-0.5 rounded font-mono font-medium border border-slate-700/60">
            {filteredPlayers.length} / {players.length} Pemain
          </span>
        </div>

        {/* Input Pencarian */}
        <div className="relative">
          <input
            type="text"
            placeholder="Cari nama atau posisi (contoh: Saka, DC, MC)..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full bg-slate-800/80 border border-slate-700/60 rounded-lg px-3 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500 transition-colors"
          />
        </div>

        {/* Filter Tabs */}
        <div className="flex flex-wrap gap-1 text-[11px]">
          {(
            [
              { key: 'all', label: 'Semua' },
              { key: 'starter', label: 'XI Starter' },
              { key: 'sub', label: 'Cadangan' },
              { key: 'GK', label: 'GK' },
              { key: 'DEF', label: 'DEF' },
              { key: 'MID', label: 'MID' },
              { key: 'ATT', label: 'ATT' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setCategoryFilter(tab.key)}
              className={`px-2.5 py-0.5 rounded-md font-medium transition-colors cursor-pointer ${
                categoryFilter === tab.key
                  ? 'bg-slate-800 text-emerald-400 font-semibold border border-slate-700/70 shadow-xs'
                  : 'bg-slate-800/50 text-slate-400 hover:text-slate-200 hover:bg-slate-800/80'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* List Pemain */}
      <div className="p-3 overflow-y-auto flex-1 space-y-1.5">
        {filteredPlayers.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            Tidak ada pemain yang sesuai dengan filter pencarian.
          </div>
        ) : (
          filteredPlayers.map((player) => {
            const assignedSlot = playerSlotMap.get(player.id);
            const assignedRole = assignedSlot ? getRoleById(assignedSlot.roleId) : undefined;
            const suitability = assignedSlot && assignedRole
              ? calculateRoleSuitability(player, assignedRole, assignedSlot.position)
              : null;

            return (
              <div
                key={player.id}
                draggable={true}
                onDragStart={(e) => handleDragStart(e, player.id)}
                className={`p-2 rounded-lg border transition-all flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing group ${
                  assignedSlot
                    ? 'bg-slate-800/70 border-slate-700/80 hover:border-emerald-500/50'
                    : 'bg-slate-900/50 border-slate-800/80 hover:border-slate-700 opacity-80 hover:opacity-100'
                }`}
              >
                {/* Drag Handle & Info Pemain */}
                <div className="flex items-center gap-2 truncate flex-1 min-w-0">

                  {/* Status Starter / Cadangan Badge */}
                  {assignedSlot ? (
                    <button
                      onClick={() => onSelectSlot(assignedSlot.slotId)}
                      className="shrink-0 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-emerald-950/70 text-emerald-300 border border-emerald-800/60 hover:bg-emerald-900/60 transition-colors flex items-center gap-0.5 font-mono cursor-pointer"
                      title="Klik untuk buka slot di lapangan"
                    >
                      XI • {assignedSlot.position}
                    </button>
                  ) : (
                    <span className="shrink-0 px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-slate-800 text-slate-400 border border-slate-700/60 font-mono">
                      SUB
                    </span>
                  )}

                  <div className="truncate min-w-0">
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="text-xs font-semibold text-slate-100 truncate">
                        {player.name}
                      </span>
                      <span className="text-[10px] text-slate-400 shrink-0 font-mono">
                        ({player.age} thn)
                      </span>
                      {typeof player.ca === 'number' && typeof player.pa === 'number' && (
                        <span className="text-[9.5px] px-1.5 py-0.2 rounded bg-emerald-950/70 text-emerald-300 border border-emerald-800/60 font-mono shrink-0">
                          CA {player.ca} / PA {player.pa}
                        </span>
                      )}
                    </div>
                    {/* Posisi Alami */}
                    <div className="flex items-center gap-1 mt-0.5 truncate text-[10px]">
                      {player.positions.slice(0, 2).map((pos) => (
                        <span
                          key={pos.position}
                          className={`font-medium ${
                            pos.familiarity === 'Natural'
                              ? 'text-emerald-400'
                              : 'text-slate-400'
                          }`}
                        >
                          {pos.position}
                        </span>
                      ))}
                      {assignedRole && (
                        <span className="text-slate-500 ml-1">
                          • {assignedRole.code} ({assignedSlot?.duty.slice(0, 2)})
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Bagian Kanan: Suitability & Action */}
                <div className="flex items-center gap-1.5 shrink-0">
                  {suitability && (
                    <span
                      className={`text-[9.5px] font-bold px-1.5 py-0.5 rounded font-mono ${
                        suitability.score >= 75
                          ? 'bg-emerald-950/70 text-emerald-300 border border-emerald-800/60'
                          : suitability.score >= 60
                          ? 'bg-amber-950/70 text-amber-300 border border-amber-800/60'
                          : 'bg-rose-950/70 text-rose-300 border border-rose-800/60'
                      }`}
                    >
                      {suitability.score}%
                    </span>
                  )}

                  {/* Tombol Lihat Atribut */}
                  <button
                    onClick={() => onOpenPlayerAttributes(player)}
                    className="px-2 py-1 rounded-md bg-slate-800/80 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors cursor-pointer border border-slate-700/50 text-[10px] font-medium"
                    title="Lihat seluruh atribut pemain FM24"
                  >
                    Atribut
                  </button>

                  {/* Quick Slot Assign Selector */}
                  <select
                    value={assignedSlot?.slotId || 'bench'}
                    onChange={(e) => {
                      if (e.target.value !== 'bench') {
                        onAssignPlayerToSlot(e.target.value, player.id);
                      }
                    }}
                    className="bg-slate-800/80 border border-slate-700/60 text-[10px] text-slate-300 rounded-md px-1.5 py-1 focus:outline-none cursor-pointer"
                    title="Tugaskan pemain ke posisi di lapangan"
                  >
                    <option value="bench">Cadangan</option>
                    {slots.map((s) => (
                      <option key={s.slotId} value={s.slotId}>
                        {s.position} ({getRoleById(s.roleId)?.code})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Info */}
      <div className="p-2.5 bg-slate-950/70 border-t border-slate-800 text-[11px] text-slate-400 flex items-center justify-between">
        <span>💡 Tarik pemain ke lapangan untuk memasang langsung ke formasi</span>
      </div>
    </div>
  );
}
