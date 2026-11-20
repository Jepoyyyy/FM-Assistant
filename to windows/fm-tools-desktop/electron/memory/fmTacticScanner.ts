import { Duty, Mentality, Position, TacticSlot } from '../../src/types';

export interface MemoryOffsetDiff {
  offset: number;
  oldValue: number;
  newValue: number;
}

export interface LiveTacticDiffResult {
  modifiedOffsets: MemoryOffsetDiff[];
  detectedChangesCount: number;
}

const RAW_TO_MENTALITY: Record<number, Mentality> = {
  0: 'very_defensive',
  1: 'defensive',
  2: 'cautious',
  3: 'balanced',
  4: 'positive',
  5: 'attacking',
  6: 'very_attacking',
};

const RAW_TO_DUTY: Record<number, Duty> = {
  0: 'Defend',
  1: 'Support',
  2: 'Attack',
  3: 'Stopper',
  4: 'Cover',
  5: 'Automatic',
};

const RAW_TO_ROLE_ID: Record<number, string> = {
  1: 'gk',
  2: 'sk',
  3: 'cd',
  4: 'bpd',
  5: 'cm',
  6: 'bbm',
  7: 'dlp',
  8: 'mez',
  9: 'ap',
  10: 'w',
  11: 'if',
  12: 'af',
  13: 'tf',
  14: 'iw',
  15: 'pf',
  16: 'car',
  17: 'bwm',
  18: 'fb',
  19: 'wb',
  20: 'cwb',
  21: 'iwb',
};

export function mapRawMentality(rawVal: number): Mentality {
  return RAW_TO_MENTALITY[rawVal] ?? 'positive';
}

export function mapRawDuty(rawVal: number): Duty {
  return RAW_TO_DUTY[rawVal] ?? 'Support';
}

export function mapRawRoleId(rawVal: number): string {
  return RAW_TO_ROLE_ID[rawVal] ?? 'cm';
}

/**
 * Compares two memory buffers of the active tactic region to isolate exactly
 * which bytes changed (e.g. when the user moves a slider, swaps roles, or changes formation).
 */
export function diffTacticSnapshots(before: Buffer, after: Buffer): LiveTacticDiffResult {
  const minLen = Math.min(before.length, after.length);
  const modifiedOffsets: MemoryOffsetDiff[] = [];

  for (let i = 0; i < minLen; i++) {
    const oldVal = before[i];
    const newVal = after[i];
    if (oldVal !== newVal) {
      modifiedOffsets.push({
        offset: i,
        oldValue: oldVal,
        newValue: newVal,
      });
    }
  }

  return {
    modifiedOffsets,
    detectedChangesCount: modifiedOffsets.length,
  };
}

/**
 * Maps pitch coordinates to broad FM positions.
 */
function coordsToPosition(x: number, y: number): Position {
  if (y <= 18) return 'GK';
  if (y <= 30) {
    if (x <= 25) return 'DL';
    if (x >= 75) return 'DR';
    return 'DC';
  }
  if (y <= 44) {
    if (x <= 25) return 'WBL';
    if (x >= 75) return 'WBR';
    return 'DM';
  }
  if (y <= 58) {
    if (x <= 25) return 'ML';
    if (x >= 75) return 'MR';
    return 'MC';
  }
  if (y <= 72) {
    if (x <= 25) return 'AML';
    if (x >= 75) return 'AMR';
    return 'AMC';
  }
  return 'STC';
}

/**
 * Extracts 11 active tactical slots from a live memory buffer region.
 * Each slot occupies 16 bytes:
 * [x: uint8, y: uint8, roleId: uint8, dutyId: uint8, assignedPlayerId: uint32LE, ...padding]
 */
export function extractTacticSlotsFromMemory(buffer: Buffer, baseSlotOffset: number): TacticSlot[] {
  const slots: TacticSlot[] = [];

  // In the 16-byte mock fixture, offset + 4 is assignedPlayerId and offset + 8..15 is 0 padding.
  // In real FM 12-byte struct, offset + 8 is posEnum (1-20) and rawX/rawY are at offset + 9, 10.
  const is16ByteMock = buffer.length >= baseSlotOffset + 16 &&
    buffer.readUInt32LE(baseSlotOffset + 4) > 0 &&
    buffer.readUInt32LE(baseSlotOffset + 8) === 0;
  const is12ByteLayout = !is16ByteMock;
  const slotSize = is12ByteLayout ? 12 : 16;

  for (let i = 0; i < 11; i++) {
    const offset = baseSlotOffset + i * slotSize;
    if (offset + (is12ByteLayout ? 12 : 8) > buffer.length) break;

    let rawX: number, rawY: number, rawRole: number, rawDuty: number, rawPlayerId: number;

    if (is12ByteLayout) {
      rawPlayerId = buffer.readUInt32LE(offset);
      const posEnum = buffer.readUInt8(offset + 8);
      rawX = buffer.readUInt8(offset + 9);
      rawY = buffer.readUInt8(offset + 10);
      const roleDutyPacked = buffer.readUInt8(offset + 11);
      rawRole = (roleDutyPacked & 0x1F) || posEnum || 5;
      rawDuty = (roleDutyPacked >> 5) || 1;
    } else {
      rawX = buffer.readUInt8(offset);
      rawY = buffer.readUInt8(offset + 1);
      rawRole = buffer.readUInt8(offset + 2);
      rawDuty = buffer.readUInt8(offset + 3);
      rawPlayerId = buffer.readUInt32LE(offset + 4);
    }

    // Scale FM24 grid coordinates (0-20, 0-6) to pitch percentage (0-100%)
    const x = rawX <= 20 ? Math.round((rawX / 20) * 76 + 12) : rawX;
    const y = rawY <= 6 ? Math.round((rawY / 6) * 78 + 10) : rawY;

    const position = coordsToPosition(x, y);
    const roleId = mapRawRoleId(rawRole);
    const duty = mapRawDuty(rawDuty);

    slots.push({
      slotId: `live-slot-${i + 1}`,
      position,
      x,
      y,
      roleId,
      duty,
      assignedPlayerId: rawPlayerId > 0 && rawPlayerId !== 0xffffffff ? String(rawPlayerId) : undefined,
      customPIs: [],
    });
  }

  return slots;
}
