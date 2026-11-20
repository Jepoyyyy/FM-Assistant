/**
 * FM24 Live Modifier:
 * - UID 2000184652 (Tommaso Ravaglioli): Single nationality Gibraltar + Eligibility Europa FC (HGC) & Gibraltar (HGN)
 * - UID 2000136577 (Hugo Gonçalves): Gibraltar / Malta (hapus Portugal)
 */

import koffi from 'koffi';
import { execSync } from 'child_process';

const kernel32 = koffi.load('kernel32.dll');

const PROCESS_VM_READ = 0x0010;
const PROCESS_VM_WRITE = 0x0020;
const PROCESS_VM_OPERATION = 0x0008;
const PROCESS_QUERY_INFORMATION = 0x0400;

const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const writeProcessMemory = kernel32.func('WriteProcessMemory', 'bool', ['intptr', 'intptr', 'uint8_t *', 'size_t', '_Out_ size_t *']);

function findFmProcess() {
  try {
    const stdout = execSync('tasklist /FI "IMAGENAME eq fm.exe" /FO CSV /NH', { encoding: 'utf8' });
    const lines = stdout.split('\n').filter(l => l.includes('fm.exe'));
    if (lines.length > 0) {
      const parts = lines[0].split(',');
      if (parts.length >= 2) {
        const pid = parseInt(parts[1].replace(/"/g, '').trim(), 10);
        if (!isNaN(pid)) return pid;
      }
    }
  } catch (err) {}
  return null;
}

const pid = findFmProcess();
if (!pid) {
  console.error('[ERROR] Proses fm.exe tidak ditemukan!');
  process.exit(1);
}

const hProcess = openProcess(PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_VM_OPERATION | PROCESS_QUERY_INFORMATION, false, pid);
if (!hProcess) {
  console.error('[ERROR] Gagal membuka handle proses fm.exe');
  process.exit(1);
}

const br = [0];
const bw = [0];

function readBuf(addr, size) {
  const buf = Buffer.alloc(size);
  return readProcessMemory(hProcess, addr, buf, size, br) ? buf : null;
}
function writeBuf(addr, buf) {
  return writeProcessMemory(hProcess, addr, buf, buf.length, bw) && bw[0] === buf.length;
}
function readU64(addr) {
  const b = readBuf(addr, 8);
  return b ? b.readBigUInt64LE(0) : 0n;
}
function writeU64(addr, val) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(val, 0);
  return writeBuf(addr, b);
}
function readFmString(ptr) {
  if (!ptr || ptr < 0x1000000n || ptr > 0x7fffffffffffn) return '';
  const buf = readBuf(ptr, 96);
  if (!buf) return '';
  const len = buf.readUInt32LE(0);
  if (len === 0 || len > 80 || 4 + len > buf.length) return '';
  return buf.subarray(4, 4 + len).toString('utf8').trim();
}

const FLAG_HGN = 0xff00ff0146080000n;
const FLAG_HGC = 0xff00ff0148010000n;
const FLAG_2NDNAT = 0xff00506409080000n;

const tableBase = 0x140000000n + 0x642ec80n;

// Resolve Nations (+0x78)
const natVecAddr = readU64(readU64(tableBase + 0x78n) + 0x80n);
const natStart = readU64(natVecAddr);
const natCount = Number((readU64(natVecAddr + 8n) - natStart) / 8n);
const natRaw = readBuf(natStart, natCount * 8);

let gibraltarPtr = 0n;
let maltaPtr = 0n;
let portugalPtr = 0n;
for (let i = 0; i < natCount; i++) {
  const nPtr = natRaw.readBigUInt64LE(i * 8);
  if (!nPtr) continue;
  const name = readFmString(readU64(nPtr + 0x18n));
  if (name === 'Gibraltar') gibraltarPtr = nPtr;
  else if (name === 'Malta') maltaPtr = nPtr;
  else if (name === 'Portugal') portugalPtr = nPtr;
}

// Resolve Europa FC (+0x60)
const clubVecAddr = readU64(readU64(tableBase + 0x60n) + 0x80n);
const clubStart = readU64(clubVecAddr);
const clubCount = Number((readU64(clubVecAddr + 8n) - clubStart) / 8n);
const clubRaw = readBuf(clubStart, clubCount * 8);

let europaClubPtr = 0n;
for (let i = 0; i < clubCount; i++) {
  const cPtr = clubRaw.readBigUInt64LE(i * 8);
  if (!cPtr) continue;
  if (readFmString(readU64(cPtr + 0xc0n)) === 'Europa FC') {
    europaClubPtr = cPtr;
    break;
  }
}

console.log(`[INFO] Gibraltar* = 0x${gibraltarPtr.toString(16)}`);
console.log(`[INFO] Malta*     = 0x${maltaPtr.toString(16)}`);
console.log(`[INFO] Portugal*  = 0x${portugalPtr.toString(16)}`);
console.log(`[INFO] Europa FC* = 0x${europaClubPtr.toString(16)}\n`);

if (!gibraltarPtr || !maltaPtr || !europaClubPtr) {
  console.error('[ERROR] Gagal resolve pointer target!');
  closeHandle(hProcess);
  process.exit(1);
}

// Scan PeopleVector (+0xb8)
const pVecAddr = readU64(readU64(tableBase + 0xb8n) + 0x80n);
const pStart = readU64(pVecAddr);
const pCount = Number((readU64(pVecAddr + 8n) - pStart) / 8n);
const pRaw = readBuf(pStart, pCount * 8);

const UID_RAVAGLIOLI = 2000184652;
const UID_HUGO = 2000136577;
const targets = new Set([UID_RAVAGLIOLI, UID_HUGO]);

const results = [];

for (let i = 0; i < pCount; i++) {
  const pPtr = pRaw.readBigUInt64LE(i * 8);
  if (!pPtr) continue;
  const pBuf = readBuf(pPtr, 0x16c);
  if (!pBuf) continue;
  const uid = pBuf.readUInt32LE(0x0c);
  if (!targets.has(uid)) continue;

  const first = readFmString(readU64(pBuf.readBigUInt64LE(0x58)));
  const last = readFmString(readU64(pBuf.readBigUInt64LE(0x60)));
  const name = `${first} ${last}`.trim() || `UID ${uid}`;

  const sub80 = pBuf.readBigUInt64LE(0x80);
  const v1Start = readU64(sub80);
  const v1End = readU64(sub80 + 8n);
  const v1Cap = readU64(sub80 + 16n);
  const elemCount = Number((v1End - v1Start) / 16n);
  const vBuf = readBuf(v1Start, elemCount * 16);

  // Set Primary Nationality -> Gibraltar
  writeU64(pPtr + 0x70n, gibraltarPtr);

  if (uid === UID_RAVAGLIOLI) {
    // Single nationality Gibraltar + Europa FC (HGC) & Gibraltar (HGN)
    const kept = [];
    let hasHgn = false;
    let hasHgc = false;

    for (let s = 0; s < elemCount; s++) {
      const ptr = vBuf.readBigUInt64LE(s * 16);
      const flags = vBuf.readBigUInt64LE(s * 16 + 8);
      const relType = Number((flags >> 16n) & 0xffffn);

      // Remove all Second Nationalities (0x0908)
      if (relType === 0x0908) continue;

      // Replace foreign HGN (0x4608) with Gibraltar
      if (relType === 0x4608) {
        if (!hasHgn) {
          hasHgn = true;
          kept.push({ ptr: gibraltarPtr, flags: FLAG_HGN });
        }
        continue;
      }

      // Replace HGC (0x4801) with Europa FC
      if (relType === 0x4801) {
        if (!hasHgc) {
          hasHgc = true;
          kept.push({ ptr: europaClubPtr, flags: FLAG_HGC });
        }
        continue;
      }

      // Remove foreign nation references (e.g. England)
      if (ptr > 0x10000000n && ptr !== gibraltarPtr && ptr !== europaClubPtr) {
        const natStr = readFmString(readU64(ptr + 0x18n));
        const natCode = readFmString(readU64(ptr + 0x28n));
        if (natStr && natCode && natCode.length === 3) continue;
      }

      kept.push({ ptr, flags });
    }

    if (!hasHgn) kept.push({ ptr: gibraltarPtr, flags: FLAG_HGN });
    if (!hasHgc) kept.push({ ptr: europaClubPtr, flags: FLAG_HGC });

    const outBuf = Buffer.alloc(kept.length * 16);
    for (let k = 0; k < kept.length; k++) {
      outBuf.writeBigUInt64LE(kept[k].ptr, k * 16);
      outBuf.writeBigUInt64LE(kept[k].flags, k * 16 + 8);
    }
    writeBuf(v1Start, outBuf);
    if (elemCount > kept.length) {
      writeBuf(v1Start + BigInt(kept.length * 16), Buffer.alloc((elemCount - kept.length) * 16, 0));
    }
    writeU64(sub80 + 8n, v1Start + BigInt(kept.length * 16));
  } else if (uid === UID_HUGO) {
    // Gibraltar + Malta, remove Portugal if any
    const kept = [];
    let hasMalta2nd = false;
    for (let s = 0; s < elemCount; s++) {
      const ptr = vBuf.readBigUInt64LE(s * 16);
      const flags = vBuf.readBigUInt64LE(s * 16 + 8);
      const relType = Number((flags >> 16n) & 0xffffn);

      if (ptr === portugalPtr) continue;
      if (relType === 0x0908) {
        if (!hasMalta2nd) {
          hasMalta2nd = true;
          kept.push({ ptr: maltaPtr, flags: FLAG_2NDNAT });
        }
        continue;
      }
      kept.push({ ptr, flags });
    }
    if (!hasMalta2nd) {
      kept.push({ ptr: maltaPtr, flags: FLAG_2NDNAT });
    }

    const outBuf = Buffer.alloc(kept.length * 16);
    for (let k = 0; k < kept.length; k++) {
      outBuf.writeBigUInt64LE(kept[k].ptr, k * 16);
      outBuf.writeBigUInt64LE(kept[k].flags, k * 16 + 8);
    }
    writeBuf(v1Start, outBuf);
    if (elemCount > kept.length) {
      writeBuf(v1Start + BigInt(kept.length * 16), Buffer.alloc((elemCount - kept.length) * 16, 0));
    }
    writeU64(sub80 + 8n, v1Start + BigInt(kept.length * 16));
  }

  // Verification read-back
  const vPrimary = readFmString(readU64(readU64(pPtr + 0x70n) + 0x18n));
  const nvEnd = readU64(sub80 + 8n);
  const nvCnt = Number((nvEnd - v1Start) / 16n);
  const chk = readBuf(v1Start, nvCnt * 16);
  const secNats = [];
  const hgns = [];
  const hgcs = [];
  for (let s = 0; s < nvCnt; s++) {
    const ptr = chk.readBigUInt64LE(s * 16);
    const fl = chk.readBigUInt64LE(s * 16 + 8);
    const rt = Number((fl >> 16n) & 0xffffn);
    if (rt === 0x0908) secNats.push(readFmString(readU64(ptr + 0x18n)));
    if (rt === 0x4608) hgns.push(readFmString(readU64(ptr + 0x18n)));
    if (rt === 0x4801) hgcs.push(readFmString(readU64(ptr + 0xc0n)));
  }

  results.push({
    uid,
    name,
    primaryNat: vPrimary,
    secondNat: secNats.join(', ') || '(None - Single)',
    hgn: hgns.join(', ') || '-',
    hgc: hgcs.join(', ') || '-',
  });
}

console.table(results);
console.log('[SELESAI] Pindah layar di FM24, tekan Continue (Spasi) 1x, lalu Save Game.');
closeHandle(hProcess);
