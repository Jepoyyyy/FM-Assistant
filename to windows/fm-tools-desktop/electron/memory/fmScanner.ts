import { IFmMemoryBridge, FmOffsets, FmProcessStatus } from './types';
import { MockMemoryBridge } from './win32Bridge';

export interface BuildSpec {
  version: string;
  globalTableRva: bigint;
  vtablePlayerLow16: number;
  vtablePlayerStaffLow16: number;
  vtableStaffLow16: number;
  vtableOfficialLow16: number;
  playerDataSubOffset: bigint;
  playerStaffSubOffset: bigint;
  playingDataOffset: number;
}

export const KNOWN_FM24_BUILDS: Record<number, BuildSpec> = {
  // FM 24.4.2 (Latest official Steam release)
  0x1fc423: {
    version: '24.4.2',
    globalTableRva: BigInt('0x642ec80'),
    vtablePlayerLow16: 0xee78,
    vtablePlayerStaffLow16: 0xecb8,
    vtableStaffLow16: 0xc358,
    vtableOfficialLow16: 0xa388,
    playerDataSubOffset: BigInt(0x278),
    playerStaffSubOffset: BigInt(0x368),
    playingDataOffset: 0x208,
  },
  // FM 24.4.1 variants (Steam, Epic, GamePass)
  0x1f8140: {
    version: '24.4.1',
    globalTableRva: BigInt('0x642ec80'),
    vtablePlayerLow16: 0xee78,
    vtablePlayerStaffLow16: 0xecb8,
    vtableStaffLow16: 0xc358,
    vtableOfficialLow16: 0xa388,
    playerDataSubOffset: BigInt(0x278),
    playerStaffSubOffset: BigInt(0x368),
    playingDataOffset: 0x208,
  },
  0x1f8141: {
    version: '24.4.1',
    globalTableRva: BigInt('0x6458720'),
    vtablePlayerLow16: 0x41d8,
    vtablePlayerStaffLow16: 0x45b8,
    vtableStaffLow16: 0x16b8,
    vtableOfficialLow16: 0xf6f8,
    playerDataSubOffset: BigInt(0x278),
    playerStaffSubOffset: BigInt(0x368),
    playingDataOffset: 0x208,
  },
  0x1f8142: {
    version: '24.4.1',
    globalTableRva: BigInt('0x63c8a60'),
    vtablePlayerLow16: 0x8778,
    vtablePlayerStaffLow16: 0x8138,
    vtableStaffLow16: 0x5c58,
    vtableOfficialLow16: 0x0000,
    playerDataSubOffset: BigInt(0x1d0),
    playerStaffSubOffset: BigInt(0x2c0),
    playingDataOffset: 0x160,
  },
  // FM 24.3.0
  0x1e071b: {
    version: '24.3.0',
    globalTableRva: BigInt('0x642ec80'),
    vtablePlayerLow16: 0xee78,
    vtablePlayerStaffLow16: 0xec98,
    vtableStaffLow16: 0xc358,
    vtableOfficialLow16: 0xa368,
    playerDataSubOffset: BigInt(0x278),
    playerStaffSubOffset: BigInt(0x368),
    playingDataOffset: 0x208,
  },
  0x1e071c: {
    version: '24.3.0',
    globalTableRva: BigInt('0x6458720'),
    vtablePlayerLow16: 0x41d8,
    vtablePlayerStaffLow16: 0x4598,
    vtableStaffLow16: 0x16b8,
    vtableOfficialLow16: 0xf6d8,
    playerDataSubOffset: BigInt(0x278),
    playerStaffSubOffset: BigInt(0x368),
    playingDataOffset: 0x208,
  },
  0x1e071d: {
    version: '24.3.0',
    globalTableRva: BigInt('0x63c7a60'),
    vtablePlayerLow16: 0x7778,
    vtablePlayerStaffLow16: 0x7118,
    vtableStaffLow16: 0x4c58,
    vtableOfficialLow16: 0x0000,
    playerDataSubOffset: BigInt(0x1d0),
    playerStaffSubOffset: BigInt(0x2c0),
    playingDataOffset: 0x160,
  },
  // FM 24.2.0 (Build 1956370)
  0x1dda12: {
    version: '24.2.0',
    globalTableRva: BigInt('0x642cc70'),
    vtablePlayerLow16: 0xce28,
    vtablePlayerStaffLow16: 0xcc08,
    vtableStaffLow16: 0xa308,
    vtableOfficialLow16: 0x8318,
    playerDataSubOffset: BigInt(0x278),
    playerStaffSubOffset: BigInt(0x368),
    playingDataOffset: 0x208,
  },
  0x1dda13: {
    version: '24.2.0',
    globalTableRva: BigInt('0x6455710'),
    vtablePlayerLow16: 0x1188,
    vtablePlayerStaffLow16: 0x1508,
    vtableStaffLow16: 0xe668,
    vtableOfficialLow16: 0xc688,
    playerDataSubOffset: BigInt(0x278),
    playerStaffSubOffset: BigInt(0x368),
    playingDataOffset: 0x208,
  },
  0x1dda14: {
    version: '24.2.0',
    globalTableRva: BigInt('0x63c5a50'),
    vtablePlayerLow16: 0x5728,
    vtablePlayerStaffLow16: 0x5088,
    vtableStaffLow16: 0x2c08,
    vtableOfficialLow16: 0x0000,
    playerDataSubOffset: BigInt(0x1d0),
    playerStaffSubOffset: BigInt(0x2c0),
    playingDataOffset: 0x160,
  },
};

export interface ResolvedGlobalVector {
  vecAddr: bigint;
  vStart: bigint;
  vEnd: bigint;
  count: number;
}

/**
 * Replicates FMGenieScoutProxy_x64.exe 0x447480 & 0x447500:
 * Dereferences *(tableBase + offset) -> ptr1 -> *(ptr1 + 0x80) -> vecAddr -> [vStart, vEnd]
 */
export function resolveGlobalVector(
  bridge: IFmMemoryBridge,
  tableBase: bigint,
  offset: bigint
): ResolvedGlobalVector | null {
  const ptr1 = bridge.readUInt64(tableBase + offset);
  if (!ptr1 || ptr1 < BigInt('0x10000') || ptr1 > BigInt('0x7fffffffffff')) {
    return null;
  }
  const vecAddr = bridge.readUInt64(ptr1 + BigInt(0x80));
  if (!vecAddr || vecAddr < BigInt('0x10000') || vecAddr > BigInt('0x7fffffffffff')) {
    return null;
  }
  const vStart = bridge.readUInt64(vecAddr);
  const vEnd = bridge.readUInt64(vecAddr + BigInt(8));
  if (!vStart || !vEnd || vEnd < vStart || (vEnd - vStart) % BigInt(8) !== BigInt(0)) {
    return null;
  }
  const count = Number((vEnd - vStart) / BigInt(8));
  return { vecAddr, vStart, vEnd, count };
}
export interface InGameDateInfo {
  date: string;
  season: string;
  year: number;
  dayOfYear: number;
}

export function formatFmDateHelper(dayOfYear: number, year: number): { dateStr: string; month: number; day: number } | null {
  if (!dayOfYear || dayOfYear <= 0 || dayOfYear > 366 || !year || year < 1900 || year > 2100) return null;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const monthDays = isLeap
    ? [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    : [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let rem = dayOfYear;
  let month = 1;
  for (const md of monthDays) {
    if (rem <= md) break;
    rem -= md;
    month++;
  }
  return {
    dateStr: `${year}-${String(Math.min(12, month)).padStart(2, '0')}-${String(Math.max(1, rem)).padStart(2, '0')}`,
    month,
    day: rem,
  };
}

export function detectInGameDateAndSeason(
  bridge: IFmMemoryBridge,
  baseAddress: bigint
): InGameDateInfo | null {
  const probeBases: bigint[] = [
    BigInt('0x53790000'),
    BigInt('0xc7610000'),
    BigInt('0x72b90000'),
    BigInt('0x7ccbe000'),
    BigInt('0x3d880000'),
  ];

  const monthMap: Record<string, number> = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
  };

  for (const pBase of probeBases) {
    const buf = bridge.readBuffer(pBase, 128 * 1024);
    if (!buf) continue;

    // 1. Scan UI Schedule/widget strings (e.g. "4 Aug 2027")
    const text = buf.toString('latin1');
    const m = text.match(/\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(202\d)\b/i);
    if (m && !m[0].includes('23 Oct 2023') && !m[0].includes('Nov 2026')) {
      const day = parseInt(m[1], 10);
      const mStr = m[2].toLowerCase().slice(0, 3);
      const month = monthMap[mStr] || 8;
      const year = parseInt(m[3], 10);
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      const season = month >= 7 ? `${year}/${year + 1}` : `${year - 1}/${year}`;
      return { date: dateStr, season, year, dayOfYear: day };
    }

    // 2. Fallback: Scan for 4-byte DateStruct [uint16 dayOfYear, uint16 year]
    for (let i = 0; i <= buf.length - 4; i += 2) {
      const yr = buf.readUInt16LE(i + 2);
      if (yr >= 2024 && yr <= 2035) {
        const day = buf.readUInt16LE(i);
        if (day >= 1 && day <= 366) {
          const formatted = formatFmDateHelper(day, yr);
          if (formatted) {
            const season = formatted.month >= 7 ? `${yr}/${yr + 1}` : `${yr - 1}/${yr}`;
            return { date: formatted.dateStr, season, year: yr, dayOfYear: day };
          }
        }
      }
    }
  }

  return null;
}

export function detectFmProcess(bridge: IFmMemoryBridge): FmProcessStatus {
  if (bridge instanceof MockMemoryBridge) {
    const buildId = bridge.getMockBuildId();
    const buildSpec = KNOWN_FM24_BUILDS[buildId];
    return {
      running: true,
      pid: 1337,
      buildId,
      version: buildSpec?.version ?? '24.4.2',
    };
  }

  const pid = bridge.findProcess('fm.exe');
  if (!pid) {
    return { running: false };
  }

  const opened = bridge.openProcess(pid);
  if (!opened) {
    return { running: false, pid };
  }

  const base = bridge.getModuleBase('fm.exe');
  if (!base) {
    bridge.closeProcess();
    return { running: true, pid };
  }

  // 1. Exact Genie Scout Proxy validation: Continents (+0x70) == 7 && Injuries (+0xC8) == 28
  for (const [buildIdStr, spec] of Object.entries(KNOWN_FM24_BUILDS)) {
    const buildId = Number(buildIdStr);
    const tableBase = base + spec.globalTableRva;
    const cont = resolveGlobalVector(bridge, tableBase, BigInt(-0xc0 + 0x130));
    const inj = resolveGlobalVector(bridge, tableBase, BigInt(-0xc0 + 0x188));
    if (cont?.count === 7 && inj?.count === 28) {
      const dateInfo = detectInGameDateAndSeason(bridge, base);
      return {
        running: true,
        pid,
        buildId,
        version: spec.version,
        inGameDate: dateInfo?.date,
        inGameSeason: dateInfo?.season,
        inGameYear: dateInfo?.year,
      };
    }
  }

  // 2. Fallback check for uninitialized save or mock environments
  for (const [buildIdStr, spec] of Object.entries(KNOWN_FM24_BUILDS)) {
    const buildId = Number(buildIdStr);
    const tablePtrAddress = base + spec.globalTableRva;
    const tableStructPtr = bridge.readUInt64(tablePtrAddress);
    if (tableStructPtr && tableStructPtr > BigInt('0x10000')) {
      return {
        running: true,
        pid,
        buildId,
        version: spec.version,
      };
    }
  }

  return { running: true, pid, version: 'Unknown FM24' };
}

export function resolveFmOffsets(bridge: IFmMemoryBridge): FmOffsets | null {
  const status = detectFmProcess(bridge);
  if (!status.running || !status.buildId) {
    return null;
  }

  const spec = KNOWN_FM24_BUILDS[status.buildId];
  if (!spec) {
    return null;
  }

  const baseAddress = bridge.getModuleBase('fm.exe');
  if (!baseAddress) {
    return null;
  }

  // Handle Mock Bridge
  if (bridge instanceof MockMemoryBridge) {
    const globalTableAddress = baseAddress + spec.globalTableRva;
    const tableStructAddress = bridge.readUInt64(globalTableAddress);
    if (!tableStructAddress || tableStructAddress === BigInt(0)) {
      return null;
    }

    return {
      buildId: status.buildId,
      baseAddress,
      peopleOffset: bridge.readUInt64(tableStructAddress + BigInt(0x50)) ?? BigInt(0),
      teamOffset: bridge.readUInt64(tableStructAddress + BigInt(0x68)) ?? BigInt(0),
      clubOffset: bridge.readUInt64(tableStructAddress + BigInt(0x90)) ?? BigInt(0),
      stadiumOffset: bridge.readUInt64(tableStructAddress + BigInt(0xa0)) ?? BigInt(0),
      nationOffset: bridge.readUInt64(tableStructAddress + BigInt(0x58)) ?? BigInt(0),
      agreementOffset: bridge.readUInt64(tableStructAddress + BigInt(0x60)) ?? BigInt(0),
    };
  }

  // Live Windows Memory Vector Resolution (Verified from FMGenieScoutProxy_x64.exe 0x4475A0)
  const tableBase = baseAddress + spec.globalTableRva;
  const rbx = BigInt(-0xc0);

  const citiesVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x118));
  const clubsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x128));
  const continentsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x130));
  const nationsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x138));
  const competitionsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x140));
  const peopleVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x178));
  const injuriesVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x188));
  const stadiumsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x190));
  const teamsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x1a8));
  const agreementsVec = resolveGlobalVector(bridge, tableBase, rbx + BigInt(0x1c8));

  const dateInfo = detectInGameDateAndSeason(bridge, baseAddress);

  return {
    buildId: status.buildId,
    baseAddress,
    globalTableAddress: tableBase,
    inGameDate: dateInfo?.date,
    inGameSeason: dateInfo?.season,
    inGameYear: dateInfo?.year,
    peopleOffset: peopleVec?.vecAddr ?? (tableBase + BigInt(0xb8)),
    peopleVectorStart: peopleVec?.vStart ?? BigInt(0),
    peopleCount: peopleVec?.count ?? 0,
    teamOffset: teamsVec?.vecAddr ?? (tableBase + BigInt(0xe8)),
    clubOffset: clubsVec?.vecAddr ?? (tableBase + BigInt(0x68)),
    stadiumOffset: stadiumsVec?.vecAddr ?? (tableBase + BigInt(0xd0)),
    nationOffset: nationsVec?.vecAddr ?? (tableBase + BigInt(0x78)),
    agreementOffset: agreementsVec?.vecAddr ?? (tableBase + BigInt(0x108)),
    competitionOffset: competitionsVec?.vecAddr ?? (tableBase + BigInt(0x80)),
    continentOffset: continentsVec?.vecAddr ?? (tableBase + BigInt(0x70)),
    cityOffset: citiesVec?.vecAddr ?? (tableBase + BigInt(0x58)),
    injuryOffset: injuriesVec?.vecAddr ?? (tableBase + BigInt(0xc8)),
    tacticVectorOffset: tableBase - BigInt(0x70),
  };
}
