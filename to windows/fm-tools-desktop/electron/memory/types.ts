/**
 * Core type declarations for FM24 Memory Bridge.
 */

export interface IFmMemoryBridge {
  /** Checks if the native or mock bridge is operational. */
  isAvailable(): boolean;

  /** Finds a process by executable name (e.g., 'fm.exe'). Returns PID or null. */
  findProcess(processName: string): number | null;

  /** Opens a process with PROCESS_VM_READ | PROCESS_QUERY_INFORMATION rights. */
  openProcess(pid: number): boolean;

  /** Closes the currently held process handle. */
  closeProcess(): void;

  /** Resolves the base virtual address of a module inside the target process (e.g. 'fm.exe'). */
  getModuleBase(moduleName: string): bigint | null;

  /** Reads a raw memory buffer of given byte size at target virtual address. */
  readBuffer(address: bigint, size: number): Buffer | null;

  /** Convenience helper: reads a 64-bit unsigned integer (pointer / RVA) in Little Endian. */
  readUInt64(address: bigint): bigint | null;

  /** Convenience helper: reads a 32-bit unsigned integer in Little Endian. */
  readUInt32(address: bigint): number | null;

  /** Convenience helper: reads a 16-bit unsigned integer (word) in Little Endian. */
  readUInt16(address: bigint): number | null;

  /** Convenience helper: reads an 8-bit unsigned integer (byte). */
  readUInt8(address: bigint): number | null;

  /** Convenience helper: reads a null-terminated UTF-8 or ASCII string. */
  readString(address: bigint, maxBytes?: number): string | null;
}

export interface FmOffsets {
  buildId: number;
  baseAddress: bigint;
  globalTableAddress?: bigint;
  peopleOffset: bigint;
  peopleVectorStart?: bigint;
  peopleCount?: number;
  teamOffset: bigint;
  clubOffset: bigint;
  stadiumOffset: bigint;
  nationOffset: bigint;
  agreementOffset: bigint;
  competitionOffset?: bigint;
  continentOffset?: bigint;
  cityOffset?: bigint;
  injuryOffset?: bigint;
  tacticVectorOffset?: bigint;
  inGameDate?: string;
  inGameSeason?: string;
  inGameYear?: number;
}

export interface FmCompetitionInfo {
  uid: number | null;
  name: string;
  shortName: string;
  code?: string;
  type: 'League' | 'Cup' | 'Other';
  memoryAddress?: string;
  stringPoolPtr?: string;
}
export interface FmProcessStatus {
  running: boolean;
  pid?: number;
  version?: string;
  buildId?: number;
  inGameDate?: string;
  inGameSeason?: string;
  inGameYear?: number;
}
