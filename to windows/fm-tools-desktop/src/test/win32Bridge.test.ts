import { describe, it, expect } from 'vitest';
import { createMockMemoryBridge } from '../../electron/memory/win32Bridge';

describe('Win32Bridge Interface & Mock', () => {
  it('returns valid buffer on mocked memory reads', () => {
    const bridge = createMockMemoryBridge();
    expect(bridge.isAvailable()).toBe(true);
    bridge.setMockMemory(0x1000n, Buffer.from([0x01, 0x02, 0x03, 0x04]));
    const data = bridge.readBuffer(0x1000n, 4);
    expect(data).toBeDefined();
    expect(data?.[0]).toBe(0x01);
    expect(data?.[1]).toBe(0x02);
    expect(data?.[2]).toBe(0x03);
    expect(data?.[3]).toBe(0x04);
  });

  it('reads numeric primitives correctly', () => {
    const bridge = createMockMemoryBridge();
    const buf = Buffer.alloc(8);
    buf.writeBigUInt64LE(0x1234567890abcdefn, 0);
    bridge.setMockMemory(0x2000n, buf);

    expect(bridge.readUInt64(0x2000n)).toBe(0x1234567890abcdefn);
    expect(bridge.readUInt32(0x2000n)).toBe(0x90abcdef);
  });

  it('handles out of bounds memory reads by returning null', () => {
    const bridge = createMockMemoryBridge();
    expect(bridge.readBuffer(0x99999n, 8)).toBeNull();
    expect(bridge.readUInt64(0x99999n)).toBeNull();
    expect(bridge.readUInt32(0x99999n)).toBeNull();
  });
});
