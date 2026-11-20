// electron/memory/fmCompetitionScanner.ts
var COMP_REGION_BASE = 0x817b3000n;
var COMP_CHUNK_SIZE = 64 * 1024;
var COMP_TOTAL_CHUNKS = 125;
var CUP_REGEX = /(?:Cup|Coupe|Pokal|Copa|Trophy|Shield|Supercup|Tournament|Trofeo|Vase|Platte)/i;
var LEAGUE_REGEX = /(?:League|Division|Championship|Serie|Bundesliga|Liga|Ligue|Premiership|Eredivisie|Allsvenskan|Pro League|Superettan|Veikkausliiga)/i;
function readPrefixedString(bridge, ptr) {
  if (!ptr || ptr < 0x10000000n || ptr > 0x200000000n)
    return null;
  const sBuf = bridge.readBuffer(ptr, 64);
  if (!sBuf)
    return null;
  const len = sBuf.readUInt32LE(0);
  if (len < 1 || len > 60)
    return null;
  const str = sBuf.subarray(4, 4 + len).toString("utf8").trim();
  if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
    return str;
  }
  return null;
}
function scanLiveCompetitions(bridge) {
  const competitions = [];
  const seenKeys = new Set;
  for (let c = 0;c < COMP_TOTAL_CHUNKS; c++) {
    const chunkAddr = COMP_REGION_BASE + BigInt(c * COMP_CHUNK_SIZE);
    const buf = bridge.readBuffer(chunkAddr, COMP_CHUNK_SIZE);
    if (!buf)
      break;
    for (let i = 64;i < buf.length - 48; i += 8) {
      const fullNamePtr = buf.readBigUInt64LE(i);
      if (fullNamePtr >= 0xbb2b0000n && fullNamePtr <= 0xbb450000n) {
        const fullName = readPrefixedString(bridge, fullNamePtr);
        if (!fullName)
          continue;
        const shortNamePtr = buf.readBigUInt64LE(i + 8);
        const shortName = readPrefixedString(bridge, shortNamePtr) || fullName;
        const codePtr = buf.readBigUInt64LE(i + 16);
        const code = readPrefixedString(bridge, codePtr) || undefined;
        const uid1 = buf.readUInt32LE(i - 56);
        const uid2 = buf.readUInt32LE(i - 60);
        const uid = uid1 > 0 && uid1 < 1e8 ? uid1 : uid2 > 0 && uid2 < 1e8 ? uid2 : null;
        const key = `${fullName}-${shortName}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          const isCup = CUP_REGEX.test(fullName) || CUP_REGEX.test(shortName);
          const isLeague = LEAGUE_REGEX.test(fullName) || LEAGUE_REGEX.test(shortName);
          const type = isCup ? "Cup" : isLeague ? "League" : "Other";
          competitions.push({
            uid,
            name: fullName,
            shortName,
            code,
            type,
            memoryAddress: "0x" + (chunkAddr + BigInt(i)).toString(16),
            stringPoolPtr: "0x" + fullNamePtr.toString(16)
          });
        }
      }
    }
  }
  return competitions;
}
export {
  scanLiveCompetitions
};
