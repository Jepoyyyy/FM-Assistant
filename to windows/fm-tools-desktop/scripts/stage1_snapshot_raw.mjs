import koffi from 'koffi';
import fs from 'node:fs';
import path from 'node:path';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 4048;
const hProcess = openProcess(0x0410, false, pid);

if (!hProcess) {
  console.error('Gagal membuka proses fm.exe');
  process.exit(1);
}

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) return buf;
  return null;
}

function readPrefixedString(ptr) {
  if (!ptr || ptr < 0x10000000n || ptr > 0x200000000n) return null;
  const sBuf = readMemory(ptr, 64);
  if (!sBuf) return null;
  const len = sBuf.readUInt32LE(0);
  if (len >= 1 && len <= 50) {
    const s = sBuf.subarray(4, 4 + len).toString('utf8').trim();
    if (sBuf[4 + len] === 0) return s;
  }
  return null;
}

const targets = [
  { key: 'Owusu-Oduro', pBase: 0xae9a1348n, playingBase: null },
  { key: 'Niakhate', pBase: 0xad66c710n, playingBase: 0xad66c670n },
  { key: 'Buta', pBase: 0xadc13588n, playingBase: 0xadc13588n - 0xa0n }
];

const rawSnapshots = [];

for (const t of targets) {
  const pBuf = readMemory(t.pBase, 0x458);
  if (!pBuf) continue;

  // Direct string pointer at +0xE8
  const nameFromE8 = readPrefixedString(pBuf.readBigUInt64LE(0xe8));

  // Club from +0x1D8
  const clubPtr = pBuf.readBigUInt64LE(0x1d8);
  let clubVarchar = null;
  if (clubPtr > 0x10000000n) {
    const clBuf = readMemory(clubPtr, 0x200);
    if (clBuf) {
      clubVarchar = readPrefixedString(clBuf.readBigUInt64LE(0xc8)) || readPrefixedString(clBuf.readBigUInt64LE(0xc0)) || readPrefixedString(clBuf.readBigUInt64LE(0x38));
    }
  }

  // Nation from +0x110
  const nationPtr = pBuf.readBigUInt64LE(0x110);
  let nationVarchar = null;
  if (nationPtr > 0x10000000n) {
    const nBuf = readMemory(nationPtr, 64);
    if (nBuf) {
      nationVarchar = readPrefixedString(nBuf.readBigUInt64LE(0x18));
    }
  }

  // City from +0x128
  const cityPtr = pBuf.readBigUInt64LE(0x128);
  let cityVarchar = null;
  if (cityPtr > 0x10000000n) {
    const cBuf = readMemory(cityPtr, 64);
    if (cBuf) {
      cityVarchar = readPrefixedString(cBuf.readBigUInt64LE(0x18));
    }
  }

  // Form ratings array from +0x0F8
  const formPtr = pBuf.readBigUInt64LE(0xf8);
  const rawFormEntries = [];
  if (formPtr > 0x10000000n) {
    const fBuf = readMemory(formPtr, 24 * 5);
    if (fBuf) {
      for (let i = 0; i < 5; i++) {
        const rat = fBuf.readUInt16LE(i * 24 + 14);
        const mId = fBuf.readUInt32LE(i * 24 + 8);
        rawFormEntries.push({ matchOrder: i + 1, matchId: mId, rawRatingInt: rat });
      }
    }
  }

  // Playing data buffer snapshot if applicable
  let playingBytes = null;
  if (t.playingBase) {
    const playBuf = readMemory(t.playingBase, 0x80);
    if (playBuf) {
      playingBytes = Array.from(playBuf);
    }
  }

  rawSnapshots.push({
    playerKey: t.key,
    baseAddress: '0x' + t.pBase.toString(16),
    nameHint: t.key,
    nameVarchar: nameFromE8,
    clubVarchar,
    nationVarchar,
    cityVarchar,
    rawFormEntries,
    byteValues: Array.from(pBuf),
    playingBytes
  });
}

closeHandle(hProcess);

const intermediatePath = path.join(process.cwd(), 'raw_players_snapshot.json');
fs.writeFileSync(intermediatePath, JSON.stringify(rawSnapshots, null, 2), 'utf8');

console.log('Stage 1 selesai: data biner dan varchar mentah disimpan ke raw_players_snapshot.json');
