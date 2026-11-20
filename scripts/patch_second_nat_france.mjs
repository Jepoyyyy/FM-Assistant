/**
 * FM24 Second Nationality Modifier (Target: France)
 * UIDs: 28127065, 95081385, 2000225033, 2000254654
 */

import koffi from 'koffi';
import { execSync } from 'child_process';

const kernel32 = koffi.load('kernel32.dll');
const psapi = koffi.load('psapi.dll');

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

function readU64(addr) {
  const buf = Buffer.alloc(8);
  if (!readProcessMemory(hProcess, addr, buf, 8, br)) return 0n;
  return buf.readBigUInt64LE(0);
}
function writeU64(addr, val) {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(val, 0);
  return writeProcessMemory(hProcess, addr, buf, 8, bw) && bw[0] === 8;
}
function readFmString(ptr) {
  if (!ptr || ptr < 0x1000000n || ptr > 0x7fffffffffffn) return "";
  const buf = Buffer.alloc(96);
  if (!readProcessMemory(hProcess, ptr, buf, 96, br)) return "";
  const len = buf.readUInt32LE(0);
  if (len === 0 || len > 80 || 4 + len > buf.length) return "";
  return buf.subarray(4, 4 + len).toString("utf8").trim();
}

const FLAG_2NDNAT = 0xff00506409080000n; // Second nationality 100% citizenship
const francePtr = 0xaaceb8b8n;           // France Nation* pointer

const targetUids = [28127065, 95081385, 2000225033, 2000254654];
const targetSet = new Set(targetUids);

console.log('=======================================================================');
console.log('          FM24 LIVE MODIFIER: SECOND NATIONALITY -> FRANCE             ');
console.log('=======================================================================\n');

console.log(`[INFO] France Nation Pointer: 0x${francePtr.toString(16)} ("${readFmString(readU64(francePtr + 0x18n))}")`);

// Scan PeopleVector
const tableBase = 0x140000000n + 0x642ec80n;
const ptr1 = readU64(tableBase + 0xb8n);
const vecAddr = readU64(ptr1 + 0x80n);
const vStart = readU64(vecAddr);
const count = Number((readU64(vecAddr + 8n) - vStart) / 8n);

console.log(`[INFO] Memindai ${count.toLocaleString()} entitas untuk mencari 4 pemain...`);

const rawBuf = Buffer.alloc(count * 8);
readProcessMemory(hProcess, vStart, rawBuf, count * 8, br);

const report = [];

for (let i = 0; i < count; i++) {
  const pPtr = rawBuf.readBigUInt64LE(i * 8);
  if (!pPtr) continue;

  const buf = Buffer.alloc(0x80);
  readProcessMemory(hProcess, pPtr, buf, 0x80, br);
  const uid = buf.readUInt32LE(0x0c);

  if (targetSet.has(uid)) {
    const name = readFmString(readU64(pPtr + 0x48n)) || `Player ${uid}`;
    const primaryNatPtr = readU64(pPtr + 0x70n);
    const primaryNat = readFmString(readU64(primaryNatPtr + 0x18n));

    const sub80 = readU64(pPtr + 0x80n);
    const vec1Start = readU64(sub80);
    const vec1End = readU64(sub80 + 8n);
    const vec1Cap = readU64(sub80 + 16n);
    const elementCount = Number((vec1End - vec1Start) / 16n);

    const vBuf = Buffer.alloc(elementCount * 16);
    readProcessMemory(hProcess, vec1Start, vBuf, elementCount * 16, br);

    // Check if player already has a 0x0908 slot
    let secNatSlot = -1;
    for (let s = 0; s < elementCount; s++) {
      const flags = vBuf.readBigUInt64LE(s * 16 + 8);
      const relType = Number((flags >> 16n) & 0xFFFFn);
      if (relType === 0x0908) {
        secNatSlot = s;
        break;
      }
    }

    let success = false;
    if (secNatSlot !== -1) {
      // Overwrite existing second nationality slot
      const slotAddr = vec1Start + BigInt(secNatSlot * 16);
      success = writeU64(slotAddr, francePtr) && writeU64(slotAddr + 8n, FLAG_2NDNAT);
    } else {
      // Append a new slot
      if (vec1End + 16n <= vec1Cap) {
        success = writeU64(vec1End, francePtr) && writeU64(vec1End + 8n, FLAG_2NDNAT) && writeU64(sub80 + 8n, vec1End + 16n);
      } else {
        // Recycle dummy 0x4700 slot if cap is reached
        for (let s = 0; s < elementCount; s++) {
          const tPtr = vBuf.readBigUInt64LE(s * 16);
          const flags = vBuf.readBigUInt64LE(s * 16 + 8);
          const relType = Number((flags >> 16n) & 0xFFFFn);
          if (relType === 0x4700 || tPtr === 0n) {
            const slotAddr = vec1Start + BigInt(s * 16);
            success = writeU64(slotAddr, francePtr) && writeU64(slotAddr + 8n, FLAG_2NDNAT);
            break;
          }
        }
      }
    }

    // Verification read-back
    const newVec1End = readU64(sub80 + 8n);
    const newCount = Number((newVec1End - vec1Start) / 16n);
    const checkBuf = Buffer.alloc(newCount * 16);
    readProcessMemory(hProcess, vec1Start, checkBuf, newCount * 16, br);

    let verifiedSecNat = '-';
    for (let s = 0; s < newCount; s++) {
      const fl = checkBuf.readBigUInt64LE(s * 16 + 8);
      const relType = Number((fl >> 16n) & 0xFFFFn);
      if (relType === 0x0908) {
        const pNat = checkBuf.readBigUInt64LE(s * 16);
        verifiedSecNat = readFmString(readU64(pNat + 0x18n));
        break;
      }
    }

    report.push({
      name,
      uid,
      primaryNat,
      secondNat: verifiedSecNat,
      status: success && verifiedSecNat === 'France' ? 'SUCCESS' : 'FAILED'
    });
  }
}

console.log('\n=======================================================================');
console.log('                        HASIL PATCHING SELESAI                         ');
console.log('=======================================================================');
console.table(report);

console.log('\n[SELESAI] Buka game FM24, tekan Spasi / Continue 1x, dan lakukan Save Game!');
closeHandle(hProcess);
