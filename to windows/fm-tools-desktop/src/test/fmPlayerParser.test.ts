import { describe, it, expect } from 'vitest';
import { parseRawPlayerBuffer } from '../../electron/memory/fmPlayerParser';

describe('Player Buffer Parser (0x458 bytes)', () => {
  it('extracts CA, PA, Condition, and attributes at verified offsets', () => {
    const buffer = Buffer.alloc(0x458);

    // Offset +0x14C: Condition = 9800 (98%)
    buffer.writeUInt16LE(9800, 0x14c);
    // Offset +0x14E: Fitness = 9500 (95%)
    buffer.writeUInt16LE(9500, 0x14e);

    // Modern build (0x1fc423) alignment adds +4 bytes
    // Offset +0x1F4: CA = 165
    buffer.writeUInt16LE(165, 0x1f4);
    // Offset +0x1F6: PA = 180
    buffer.writeUInt16LE(180, 0x1f6);

    // Technical attributes block at +0x210
    // Crossing = 16, Dribbling = 18, Finishing = 17, Passing = 15, Tackling = 12
    buffer.writeUInt8(16, 0x210);
    buffer.writeUInt8(18, 0x211);
    buffer.writeUInt8(17, 0x212);
    buffer.writeUInt8(15, 0x217);
    buffer.writeUInt8(12, 0x219);

    // Mental attributes: Decisions = 16, Vision = 17, WorkRate = 15
    buffer.writeUInt8(16, 0x224);
    buffer.writeUInt8(17, 0x225);
    buffer.writeUInt8(15, 0x228);

    // Physical attributes: Acceleration = 18, Pace = 19, Stamina = 16
    buffer.writeUInt8(18, 0x230);
    buffer.writeUInt8(19, 0x231);
    buffer.writeUInt8(16, 0x232);

    // Position familiarity bytes at +0x1B0: STC = 20 (Natural), AML = 16 (Accomplished)
    buffer.writeUInt8(20, 0x1b0); // STC
    buffer.writeUInt8(16, 0x1b1); // AML

    const parsed = parseRawPlayerBuffer(buffer, 0x1fc423, {
      id: 'p-1337',
      name: 'Erling Haaland',
      club: 'Manchester City',
      nationality: 'Norway',
      age: 24,
    });

    expect(parsed.id).toBe('p-1337');
    expect(parsed.name).toBe('Erling Haaland');
    expect(parsed.ca).toBe(165);
    expect(parsed.pa).toBe(180);
    expect(parsed.condition).toBe(98);
    expect(parsed.fitness).toBe(95);

    expect(parsed.attributes['Crossing']).toBe(16);
    expect(parsed.attributes['Dribbling']).toBe(18);
    expect(parsed.attributes['Finishing']).toBe(17);
    expect(parsed.attributes['Pace']).toBe(19);
    expect(parsed.attributes['Acceleration']).toBe(18);

    expect(parsed.positions.length).toBeGreaterThan(0);
    const stc = parsed.positions.find((p) => p.position === 'STC');
    expect(stc?.familiarity).toBe('Natural');
    const aml = parsed.positions.find((p) => p.position === 'AML');
    expect(aml?.familiarity).toBe('Accomplished');
  });

  it('handles older build offsets with 0 padding', () => {
    const buffer = Buffer.alloc(0x458);
    // In legacy build without 4-byte padding: CA is at 0x1F0
    buffer.writeUInt16LE(150, 0x1f0);
    buffer.writeUInt16LE(170, 0x1f2);

    const parsed = parseRawPlayerBuffer(buffer, 0x1dda14, { id: 'p-legacy', name: 'Legacy Star' });
    expect(parsed.ca).toBe(150);
    expect(parsed.pa).toBe(170);
  });
});
