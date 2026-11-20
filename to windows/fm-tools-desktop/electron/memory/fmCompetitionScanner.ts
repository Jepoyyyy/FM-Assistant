import { IFmMemoryBridge, FmCompetitionInfo } from './types';

const COMP_REGION_BASE = 0x817b3000n;
const COMP_CHUNK_SIZE = 64 * 1024;
const COMP_TOTAL_CHUNKS = 125; // 7.86 MB

const CUP_REGEX = /(?:Cup|Coupe|Pokal|Copa|Trophy|Shield|Supercup|Tournament|Trofeo|Vase|Platte)/i;
const LEAGUE_REGEX = /(?:League|Division|Championship|Serie|Bundesliga|Liga|Ligue|Premiership|Eredivisie|Allsvenskan|Pro League|Superettan|Veikkausliiga)/i;

/**
 * Reads a null-terminated UTF-8 string with a 4-byte length prefix.
 */
function readPrefixedString(bridge: IFmMemoryBridge, ptr: bigint): string | null {
  if (!ptr || ptr < 0x10000000n || ptr > 0x200000000n) return null;
  const sBuf = bridge.readBuffer(ptr, 64);
  if (!sBuf) return null;

  const len = sBuf.readUInt32LE(0);
  if (len < 1 || len > 60) return null;

  const str = sBuf.subarray(4, 4 + len).toString('utf8').trim();
  if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
    return str;
  }
  return null;
}

/**
 * Scans live memory for all active Football Manager 2024 competitions (Leagues and Cups).
 */
export function scanLiveCompetitions(bridge: IFmMemoryBridge): FmCompetitionInfo[] {
  const competitions: FmCompetitionInfo[] = [];
  const seenKeys = new Set<string>();

  for (let c = 0; c < COMP_TOTAL_CHUNKS; c++) {
    const chunkAddr = COMP_REGION_BASE + BigInt(c * COMP_CHUNK_SIZE);
    const buf = bridge.readBuffer(chunkAddr, COMP_CHUNK_SIZE);
    if (!buf) break;

    for (let i = 0x40; i < buf.length - 0x30; i += 8) {
      const fullNamePtr = buf.readBigUInt64LE(i);
      // Valid string pool bounds in FM24
      if (fullNamePtr >= 0xbb2b0000n && fullNamePtr <= 0xbb450000n) {
        const fullName = readPrefixedString(bridge, fullNamePtr);
        if (!fullName) continue;

        const shortNamePtr = buf.readBigUInt64LE(i + 8);
        const shortName = readPrefixedString(bridge, shortNamePtr) || fullName;

        const codePtr = buf.readBigUInt64LE(i + 16);
        const code = readPrefixedString(bridge, codePtr) || undefined;

        // Deduce UID from struct prefix offsets (-0x38 or -0x3c)
        const uid1 = buf.readUInt32LE(i - 0x38);
        const uid2 = buf.readUInt32LE(i - 0x3c);
        const uid = (uid1 > 0 && uid1 < 100000000) ? uid1 : ((uid2 > 0 && uid2 < 100000000) ? uid2 : null);

        const key = `${fullName}-${shortName}`;
        if (!seenKeys.has(key)) {
          seenKeys.add(key);

          const isCup = CUP_REGEX.test(fullName) || CUP_REGEX.test(shortName);
          const isLeague = LEAGUE_REGEX.test(fullName) || LEAGUE_REGEX.test(shortName);
          const type = isCup ? 'Cup' : (isLeague ? 'League' : 'Other');

          competitions.push({
            uid,
            name: fullName,
            shortName,
            code,
            type,
            memoryAddress: '0x' + (chunkAddr + BigInt(i)).toString(16),
            stringPoolPtr: '0x' + fullNamePtr.toString(16),
          });
        }
      }
    }
  }

  return competitions;
}
