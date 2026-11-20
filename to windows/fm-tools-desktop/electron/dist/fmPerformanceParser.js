// electron/memory/fmPerformanceParser.ts
function parseSinglePerformanceRecord(buf, offset, baseAddr) {
  if (offset + 80 > buf.length)
    return null;
  const uid1 = buf.readUInt32LE(offset);
  const uid2 = buf.readUInt32LE(offset + 4);
  const marker = buf[offset + 8];
  if (uid1 <= 1000 || uid1 > 2000000000 || uid1 !== uid2 || marker !== 9) {
    return null;
  }
  const len1 = buf.readUInt32LE(offset + 9);
  if (len1 < 1 || len1 > 30 || offset + 13 + len1 > buf.length)
    return null;
  const firstName = buf.subarray(offset + 13, offset + 13 + len1).toString("utf8");
  const len2Pos = offset + 13 + len1;
  const len2 = buf.readUInt32LE(len2Pos);
  if (len2 < 1 || len2 > 35 || len2Pos + 4 + len2 > buf.length)
    return null;
  const lastName = buf.subarray(len2Pos + 4, len2Pos + 4 + len2).toString("utf8");
  const fullName = `${firstName} ${lastName}`.trim();
  const headerEnd = len2Pos + 4 + len2;
  let xgP90 = 0;
  let xaP90 = 0;
  for (let j = headerEnd;j < Math.min(buf.length - 4, offset + 80); j += 4) {
    const flt = buf.readFloatLE(j);
    if (flt > 0.05 && flt < 5 && !Number.isNaN(flt)) {
      if (xgP90 === 0)
        xgP90 = Number(flt.toFixed(2));
      else if (xaP90 === 0)
        xaP90 = Number(flt.toFixed(2));
    }
  }
  let goals = 0;
  let assists = 0;
  let rating = 0;
  let minutes = 0;
  for (let j = headerEnd;j < Math.min(buf.length - 4, offset + 96); j += 2) {
    const val16 = buf.readUInt16LE(j);
    if (val16 > 0 && val16 <= 60 && goals === 0 && j >= offset + 48) {
      goals = val16;
    }
    if (val16 >= 600 && val16 <= 950 && rating === 0) {
      rating = Number((val16 / 100).toFixed(2));
    }
    if (val16 >= 300 && val16 <= 5500 && minutes === 0) {
      minutes = val16;
    }
  }
  const compTag = buf.readUInt16LE(Math.min(buf.length - 2, offset + 84));
  return {
    playerUid: uid1,
    playerName: fullName,
    goals,
    assists,
    xgP90,
    xaP90,
    averageRating: rating > 0 ? rating : 7,
    minutesPlayed: minutes > 0 ? minutes : 90,
    appearances: Math.max(1, Math.round(minutes / 90)),
    competitionTag: compTag > 0 && compTag < 500 ? compTag : undefined,
    memoryAddress: "0x" + (baseAddr + BigInt(offset)).toString(16)
  };
}
function scanLiveSquadPerformance(bridge, anchorUid = 49040114) {
  const results = [];
  const seenUids = new Set;
  const candidateRegions = [
    0x7d7d0000n,
    0x47a30000n,
    0x3c8a0000n
  ];
  for (const regBase of candidateRegions) {
    const buf = bridge.readBuffer(regBase, 64 * 1024);
    if (!buf)
      continue;
    for (let i = 0;i < buf.length - 96; i += 4) {
      const record = parseSinglePerformanceRecord(buf, i, regBase);
      if (record && !seenUids.has(record.playerUid)) {
        seenUids.add(record.playerUid);
        results.push(record);
      }
    }
    if (results.length >= 10)
      break;
  }
  return results;
}
function parseCompetitionAccumulatorRecords(buf) {
  const RECORD_STRIDE = 120;
  const records = [];
  for (let slot = 0;slot < 4; slot++) {
    const base = slot * RECORD_STRIDE;
    if (base + RECORD_STRIDE > buf.length)
      break;
    const goals = buf.readUInt16LE(base + 0);
    const starts = buf.readUInt16LE(base + 4);
    const presA = buf.readUInt16LE(base + 6);
    const minsStoppage = buf.readUInt16LE(base + 10);
    const apps = buf.readUInt16LE(base + 12);
    const keyPasses = buf.readUInt16LE(base + 54);
    const crossesA = buf.readUInt16LE(base + 102);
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
      crossesAttemptedP90: Number((crossesA / m90).toFixed(2))
    });
  }
  return records;
}
export {
  parseCompetitionAccumulatorRecords,
  parseSinglePerformanceRecord,
  scanLiveSquadPerformance
};
