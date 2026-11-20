import { describe, it, expect } from 'vitest';
import {
  diffTacticSnapshots,
  extractTacticSlotsFromMemory,
  mapRawMentality,
} from '../../electron/memory/fmTacticScanner';

describe('Tactic Memory Differential Scanner', () => {
  it('isolates changed slot roles between two memory snapshots', () => {
    const before = Buffer.alloc(512);
    const after = Buffer.alloc(512);

    // Baseline: slot 0 is role 1 (GK Defend)
    before.writeUInt8(1, 0x80);
    after.writeUInt8(1, 0x80);

    // Simulate change: slot 1 changed from role 5 (CM Support) to 8 (Mezzala Attack)
    before.writeUInt8(5, 0x81);
    after.writeUInt8(8, 0x81);

    const diff = diffTacticSnapshots(before, after);
    expect(diff.modifiedOffsets.length).toBe(1);
    expect(diff.modifiedOffsets[0].offset).toBe(0x81);
    expect(diff.modifiedOffsets[0].oldValue).toBe(5);
    expect(diff.modifiedOffsets[0].newValue).toBe(8);
  });

  it('maps raw mentality integers to FM Tools Mentality strings', () => {
    expect(mapRawMentality(0)).toBe('very_defensive');
    expect(mapRawMentality(1)).toBe('defensive');
    expect(mapRawMentality(2)).toBe('cautious');
    expect(mapRawMentality(3)).toBe('balanced');
    expect(mapRawMentality(4)).toBe('positive');
    expect(mapRawMentality(5)).toBe('attacking');
    expect(mapRawMentality(6)).toBe('very_attacking');
    // Fallback on unknown
    expect(mapRawMentality(99)).toBe('positive');
  });

  it('extracts tactical slot configurations from binary buffer', () => {
    const buffer = Buffer.alloc(1024);
    // Write 11 slot records starting at 0x100
    // Each slot = 16 bytes: [x: uint8, y: uint8, roleId: uint8, dutyId: uint8, ... 4-byte player_id]
    for (let i = 0; i < 11; i++) {
      const slotOffset = 0x100 + i * 16;
      buffer.writeUInt8(50, slotOffset); // x
      buffer.writeUInt8(10 + i * 8, slotOffset + 1); // y
      buffer.writeUInt8(i === 0 ? 1 : 14, slotOffset + 2); // roleId (1=gk, 14=iw)
      buffer.writeUInt8(i === 0 ? 0 : 2, slotOffset + 3); // dutyId (0=defend, 2=attack)
      buffer.writeUInt32LE(1000 + i, slotOffset + 4); // assignedPlayerId
    }

    const slots = extractTacticSlotsFromMemory(buffer, 0x100);
    expect(slots.length).toBe(11);
    expect(slots[0].roleId).toBe('gk');
    expect(slots[0].duty).toBe('Defend');
    expect(slots[0].assignedPlayerId).toBe('1000');
    expect(slots[1].assignedPlayerId).toBe('1001');
  });
});
