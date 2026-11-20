import { IFmMemoryBridge } from './types';

export interface ParsedPlayerPerformance {
  playerUid: number;
  playerName: string;
  goals: number;
  assists: number;
  xgP90: number;
  xaP90: number;
  averageRating: number;
  minutesPlayed: number;
  appearances: number;
  competitionTag?: number;
  memoryAddress: string;
}

/**
 * Decodes a 96-byte (0x60) or 80-byte (0x50) serialized player performance record.
 */
export function parseSinglePerformanceRecord(buf: Buffer, offset: number, baseAddr: bigint): ParsedPlayerPerformance | null {
  if (offset + 0x50 > buf.length) return null;

  const uid1 = buf.readUInt32LE(offset);
  const uid2 = buf.readUInt32LE(offset + 4);
  const marker = buf[offset + 8];

  if (uid1 <= 1000 || uid1 > 2000000000 || uid1 !== uid2 || marker !== 0x09) {
    return null;
  }

  // Parse First Name
  const len1 = buf.readUInt32LE(offset + 9);
  if (len1 < 1 || len1 > 30 || offset + 13 + len1 > buf.length) return null;
  const firstName = buf.subarray(offset + 13, offset + 13 + len1).toString('utf8');

  // Parse Last Name
  const len2Pos = offset + 13 + len1;
  const len2 = buf.readUInt32LE(len2Pos);
  if (len2 < 1 || len2 > 35 || len2Pos + 4 + len2 > buf.length) return null;
  const lastName = buf.subarray(len2Pos + 4, len2Pos + 4 + len2).toString('utf8');

  const fullName = `${firstName} ${lastName}`.trim();
  const headerEnd = len2Pos + 4 + len2;

  // Float analytics (xG/90 or xA/90) stored in bytes following name
  let xgP90 = 0;
  let xaP90 = 0;
  for (let j = headerEnd; j < Math.min(buf.length - 4, offset + 0x50); j += 4) {
    const flt = buf.readFloatLE(j);
    if (flt > 0.05 && flt < 5.0 && !Number.isNaN(flt)) {
      if (xgP90 === 0) xgP90 = Number(flt.toFixed(2));
      else if (xaP90 === 0) xaP90 = Number(flt.toFixed(2));
    }
  }

  // Goals & Rating integers
  let goals = 0;
  let assists = 0;
  let rating = 0;
  let minutes = 0;

  for (let j = headerEnd; j < Math.min(buf.length - 4, offset + 0x60); j += 2) {
    const val16 = buf.readUInt16LE(j);
    // Goals
    if (val16 > 0 && val16 <= 60 && goals === 0 && j >= offset + 0x30) {
      goals = val16;
    }
    // Rating encoded as int (e.g. 721 -> 7.21 or 761 -> 7.61)
    if (val16 >= 600 && val16 <= 950 && rating === 0) {
      rating = Number((val16 / 100).toFixed(2));
    }
    // Minutes played
    if (val16 >= 300 && val16 <= 5500 && minutes === 0) {
      minutes = val16;
    }
  }

  // Competition Tag
  const compTag = buf.readUInt16LE(Math.min(buf.length - 2, offset + 0x54));

  return {
    playerUid: uid1,
    playerName: fullName,
    goals,
    assists,
    xgP90,
    xaP90,
    averageRating: rating > 0 ? rating : 7.00,
    minutesPlayed: minutes > 0 ? minutes : 90,
    appearances: Math.max(1, Math.round(minutes / 90)),
    competitionTag: compTag > 0 && compTag < 500 ? compTag : undefined,
    memoryAddress: '0x' + (baseAddr + BigInt(offset)).toString(16),
  };
}

/**
 * Scans RAM for the active squad performance statistics table.
 */
export function scanLiveSquadPerformance(bridge: IFmMemoryBridge, anchorUid = 49040114): ParsedPlayerPerformance[] {
  const results: ParsedPlayerPerformance[] = [];
  const seenUids = new Set<number>();

  // Probe memory region around confirmed table base 0x7d7d0000
  const candidateRegions: bigint[] = [
    0x7d7d0000n,
    0x47a30000n,
    0x3c8a0000n,
  ];

  for (const regBase of candidateRegions) {
    const buf = bridge.readBuffer(regBase, 64 * 1024);
    if (!buf) continue;

    for (let i = 0; i < buf.length - 0x60; i += 4) {
      const record = parseSinglePerformanceRecord(buf, i, regBase);
      if (record && !seenUids.has(record.playerUid)) {
        seenUids.add(record.playerUid);
        results.push(record);
      }
    }

    if (results.length >= 10) break;
  }

  return results;
}

export interface PlayerCompetitionRecord {
  competitionSlot: number; // 0 = Domestic League, 1 = Domestic Cup, 2 = Continental, 3 = All Competitions
  goals: number;
  starts: number;
  appearances: number;
  pressuresAttempted: number;
  minutesPlayed: number;
  minutesWithStoppage: number;
  keyPasses: number;
  crossesAttempted: number;
  goalsP90: number;
  pressuresAttemptedP90: number;
  keyPassesP90: number;
  crossesAttemptedP90: number;
}

/**
 * Parses the multi-competition accumulator buffer at PlayerDataBase + 0x110.
 * Each record has a verified fixed stride of 120 bytes (0x78).
 */
export function parseCompetitionAccumulatorRecords(buf: Buffer): PlayerCompetitionRecord[] {
  const RECORD_STRIDE = 0x78;
  const records: PlayerCompetitionRecord[] = [];

  for (let slot = 0; slot < 4; slot++) {
    const base = slot * RECORD_STRIDE;
    if (base + RECORD_STRIDE > buf.length) break;

    const goals = buf.readUInt16LE(base + 0x00);
    const starts = buf.readUInt16LE(base + 0x04);
    const presA = buf.readUInt16LE(base + 0x06);
    const minsStoppage = buf.readUInt16LE(base + 0x0a);
    const apps = buf.readUInt16LE(base + 0x0c);
    const keyPasses = buf.readUInt16LE(base + 0x36);
    const crossesA = buf.readUInt16LE(base + 0x66);

    const officialMinutes = starts > 0 ? starts * 90 : minsStoppage;
    const m90 = officialMinutes > 0 ? officialMinutes / 90 : 1;

    records.push({
      competitionSlot: slot,
      goals,
      starts,
      appearances: apps,
      pressuresAttempted: presA,
      minutesPlayed: officialMinutes,
      minutesWithStoppage: minsStoppage,
      keyPasses,
      crossesAttempted: crossesA,
      goalsP90: Number((goals / m90).toFixed(2)),
      pressuresAttemptedP90: Number((presA / m90).toFixed(2)),
      keyPassesP90: Number((keyPasses / m90).toFixed(2)),
      crossesAttemptedP90: Number((crossesA / m90).toFixed(2)),
    });
  }

  return records;
}
