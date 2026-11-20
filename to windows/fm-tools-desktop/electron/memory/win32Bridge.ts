import { IFmMemoryBridge } from './types';

// Windows Process Access Rights Constants
const PROCESS_VM_READ = 0x0010;
const PROCESS_QUERY_INFORMATION = 0x0400;

type FfiFunction = (...args: unknown[]) => unknown;
interface FfiLibrary {
  func(name: string, returnType: string, paramTypes: string[]): FfiFunction;
}

export class MockMemoryBridge implements IFmMemoryBridge {
  private memoryMap = new Map<string, Buffer>();
  private moduleBases: Record<string, bigint> = {};
  private isOpen = false;
  private currentPid: number | null = null;
  private mockBuildId: number = 0x1fc423; // Default to FM24.4.2

  isAvailable(): boolean {
    return true;
  }

  setMockMemory(address: bigint, data: Buffer): void {
    this.memoryMap.set(address.toString(), Buffer.from(data));
  }

  setModuleBase(moduleName: string, base: bigint): void {
    this.moduleBases[moduleName.toLowerCase()] = base;
  }

  setMockBuildId(buildId: number): void {
    this.mockBuildId = buildId;
  }

  getMockBuildId(): number {
    return this.mockBuildId;
  }

  findProcess(processName: string): number | null {
    if (processName.toLowerCase() === 'fm.exe') {
      return 1337;
    }
    return null;
  }

  openProcess(pid: number): boolean {
    this.currentPid = pid;
    this.isOpen = true;
    return true;
  }

  closeProcess(): void {
    this.isOpen = false;
    this.currentPid = null;
  }

  getModuleBase(moduleName: string): bigint | null {
    return this.moduleBases[moduleName.toLowerCase()] ?? BigInt('0x7ff700000000');
  }

  readBuffer(address: bigint, size: number): Buffer | null {
    const key = address.toString();
    const exact = this.memoryMap.get(key);
    if (exact && exact.length >= size) {
      return exact.subarray(0, size);
    }

    // Check if address falls within any registered buffer
    for (const [addrStr, buf] of this.memoryMap.entries()) {
      const baseAddr = BigInt(addrStr);
      if (address >= baseAddr && address + BigInt(size) <= baseAddr + BigInt(buf.length)) {
        const offset = Number(address - baseAddr);
        return buf.subarray(offset, offset + size);
      }
    }

    return null;
  }

  readUInt64(address: bigint): bigint | null {
    const buf = this.readBuffer(address, 8);
    if (!buf || buf.length < 8) return null;
    return buf.readBigUInt64LE(0);
  }

  readUInt32(address: bigint): number | null {
    const buf = this.readBuffer(address, 4);
    if (!buf || buf.length < 4) return null;
    return buf.readUInt32LE(0);
  }

  readUInt16(address: bigint): number | null {
    const buf = this.readBuffer(address, 2);
    if (!buf || buf.length < 2) return null;
    return buf.readUInt16LE(0);
  }

  readUInt8(address: bigint): number | null {
    const buf = this.readBuffer(address, 1);
    if (!buf || buf.length < 1) return null;
    return buf.readUInt8(0);
  }

  readString(address: bigint, maxBytes = 256): string | null {
    const buf = this.readBuffer(address, maxBytes);
    if (!buf) return null;
    const nullIdx = buf.indexOf(0);
    const slice = nullIdx !== -1 ? buf.subarray(0, nullIdx) : buf;
    return slice.toString('utf8');
  }
}

export function createMockMemoryBridge(): MockMemoryBridge {
  return new MockMemoryBridge();
}

/**
 * Windows Native FFI Bridge using Koffi.
 * Lazily initializes Win32 API bindings on Windows.
 */
export class Win32MemoryBridge implements IFmMemoryBridge {
  private kernel32: FfiLibrary | null = null;
  private psapi: FfiLibrary | null = null;
  private openProcessFn: FfiFunction | null = null;
  private closeHandleFn: FfiFunction | null = null;
  private readProcessMemoryFn: FfiFunction | null = null;
  private hProcess: unknown = null;

  constructor() {
    this.initKoffi();
  }

  private initKoffi(): void {
    if (process.platform !== 'win32') return;

    try {
      // Dynamic require to prevent bundling failure on non-windows platforms
      const koffi = require('koffi') as { load(dll: string): FfiLibrary };

      this.kernel32 = koffi.load('kernel32.dll');
      this.psapi = koffi.load('psapi.dll');

      this.openProcessFn = this.kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
      this.closeHandleFn = this.kernel32.func('CloseHandle', 'bool', ['intptr']);
      this.readProcessMemoryFn = this.kernel32.func(
        'ReadProcessMemory',
        'bool',
        ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']
      );
    } catch (err) {
      console.warn('Failed to initialize Win32 FFI bindings via koffi:', err);
    }
  }

  isAvailable(): boolean {
    return process.platform === 'win32' && this.readProcessMemoryFn !== null;
  }

  findProcess(processName: string): number | null {
    try {
      const { execSync } = require('child_process') as { execSync(cmd: string, opt: { encoding: string }): string };
      const stdout = execSync(`tasklist /FI "IMAGENAME eq ${processName}" /FO CSV /NH`, { encoding: 'utf8' });
      const line = stdout.split('\n')[0];
      if (line && line.includes(processName)) {
        const parts = line.split(',');
        if (parts.length >= 2) {
          const pid = parseInt(parts[1].replace(/"/g, '').trim(), 10);
          if (!isNaN(pid)) return pid;
        }
      }
    } catch {
      // Fallback
    }
    return null;
  }

  openProcess(pid: number): boolean {
    if (!this.openProcessFn) return false;
    this.closeProcess();
    const handle = this.openProcessFn(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, false, pid);
    if (!handle || handle === 0) return false;
    this.hProcess = handle;
    return true;
  }

  closeProcess(): void {
    if (this.hProcess && this.closeHandleFn) {
      this.closeHandleFn(this.hProcess);
      this.hProcess = null;
    }
  }

  getModuleBase(moduleName: string): bigint | null {
    if (!this.hProcess || !this.psapi) return null;
    try {
      const koffi = require('koffi') as { sizeof(type: string): number };
      const enumProcessModulesEx = this.psapi.func(
        'EnumProcessModulesEx',
        'bool',
        ['intptr', '_Out_ intptr *', 'uint32', '_Out_ uint32 *', 'uint32']
      );

      const hMods = [0];
      const cbNeeded = [0];
      const result = enumProcessModulesEx(this.hProcess, hMods, koffi.sizeof('intptr'), cbNeeded, 0x03);
      if (Boolean(result) && hMods[0]) {
        return BigInt(hMods[0]);
      }
    } catch (err) {
      console.warn('EnumProcessModulesEx failed:', err);
    }
    return null;
  }

  readBuffer(address: bigint, size: number): Buffer | null {
    if (!this.hProcess || !this.readProcessMemoryFn) return null;

    const outBuf = Buffer.alloc(size);
    const bytesRead = [0];

    const success = Boolean(
      this.readProcessMemoryFn(
        this.hProcess,
        address,
        outBuf,
        size,
        bytesRead
      )
    );

    if (success && bytesRead[0] > 0) {
      return outBuf.subarray(0, bytesRead[0]);
    }
    return null;
  }

  readUInt64(address: bigint): bigint | null {
    const buf = this.readBuffer(address, 8);
    if (!buf || buf.length < 8) return null;
    return buf.readBigUInt64LE(0);
  }

  readUInt32(address: bigint): number | null {
    const buf = this.readBuffer(address, 4);
    if (!buf || buf.length < 4) return null;
    return buf.readUInt32LE(0);
  }

  readUInt16(address: bigint): number | null {
    const buf = this.readBuffer(address, 2);
    if (!buf || buf.length < 2) return null;
    return buf.readUInt16LE(0);
  }

  readUInt8(address: bigint): number | null {
    const buf = this.readBuffer(address, 1);
    if (!buf || buf.length < 1) return null;
    return buf.readUInt8(0);
  }

  readString(address: bigint, maxBytes = 256): string | null {
    const buf = this.readBuffer(address, maxBytes);
    if (!buf) return null;
    const nullIdx = buf.indexOf(0);
    const slice = nullIdx !== -1 ? buf.subarray(0, nullIdx) : buf;
    return slice.toString('utf8');
  }
}

let activeBridge: IFmMemoryBridge | null = null;

export function getMemoryBridge(): IFmMemoryBridge {
  if (!activeBridge) {
    if (process.platform === 'win32') {
      const win32 = new Win32MemoryBridge();
      if (win32.isAvailable()) {
        activeBridge = win32;
        return activeBridge;
      }
    }
    activeBridge = new MockMemoryBridge();
  }
  return activeBridge;
}
