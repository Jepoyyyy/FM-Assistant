import { describe, it, expect } from 'vitest';
import { createMockMemoryBridge } from '../../electron/memory/win32Bridge';
import { resolveFmOffsets, KNOWN_FM24_BUILDS, detectFmProcess } from '../../electron/memory/fmScanner';

describe('FM Process Detector & Offset Resolver', () => {
  it('detects FM24 process and identifies known build', () => {
    const bridge = createMockMemoryBridge();
    const status = detectFmProcess(bridge);
    expect(status.running).toBe(true);
    expect(status.pid).toBe(1337);
    expect(status.buildId).toBe(0x1fc423);
    expect(status.version).toBe('24.4.2');
  });

  it('resolves correct base table pointer for FM24.4.2 (build 0x1fc423)', () => {
    const bridge = createMockMemoryBridge();
    const mockBase = 0x7ff700000000n;
    bridge.setModuleBase('fm.exe', mockBase);
    bridge.setMockBuildId(0x1fc423);

    // Mock the table pointer chain at RVA 0x642ec80
    const globalTablePointerRva = 0x642ec80n;
    const globalTableAddress = mockBase + globalTablePointerRva;

    // Simulate pointer to table structure
    const tableStructAddress = 0x8ff700001000n;
    const ptrBuf = Buffer.alloc(8);
    ptrBuf.writeBigUInt64LE(tableStructAddress, 0);
    bridge.setMockMemory(globalTableAddress, ptrBuf);

    // In tableStructAddress, simulate offset pointers:
    // +0x50: peopleOffset
    // +0x68: teamOffset
    // +0x90: clubOffset
    const structBuf = Buffer.alloc(0x100);
    structBuf.writeBigUInt64LE(0x8ff700050000n, 0x50); // People
    structBuf.writeBigUInt64LE(0x8ff700068000n, 0x68); // Team
    structBuf.writeBigUInt64LE(0x8ff700090000n, 0x90); // Club
    bridge.setMockMemory(tableStructAddress, structBuf);

    const offsets = resolveFmOffsets(bridge);
    expect(offsets).not.toBeNull();
    expect(offsets?.buildId).toBe(0x1fc423);
    expect(offsets?.baseAddress).toBe(mockBase);
    expect(offsets?.peopleOffset).toBe(0x8ff700050000n);
    expect(offsets?.teamOffset).toBe(0x8ff700068000n);
    expect(offsets?.clubOffset).toBe(0x8ff700090000n);
  });

  it('returns null if process is not running or build is unrecognized', () => {
    const bridge = createMockMemoryBridge();
    bridge.setMockBuildId(0x999999); // Unknown build
    const offsets = resolveFmOffsets(bridge);
    expect(offsets).toBeNull();
  });
});
