import koffi from 'koffi';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 23952;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

// Inspect table starting at 0x57fb0044 (reading 2KB contiguous block)
const tableBase = 0x57fb0044n;
const buf = readMemory(tableBase, 2048);

console.log('================================================================================');
console.log('   DEKODING MURNI LIVE RAM SQUAD PERFORMANCE TABLE (ALAMAT 0x57fb0044)          ');
console.log('   (100% REAL MEMORY DARI FM.EXE TANPA HTML!)                                   ');
console.log('================================================================================\n');

let off = 0;
let rowIdx = 1;

while (off < buf.length - 32) {
  // Check if there is a UID (nonzero uint32) followed by a name or float
  const uid = buf.readUInt32LE(off);
  if (uid === 0 || uid > 2147483647) {
    off += 4;
    continue;
  }

  // Look for string length indicators or float
  let firstName = '';
  let lastName = '';
  let floatVal = 0;
  let intVal1 = 0;
  let intVal2 = 0;

  // Pattern check: Nuamah starts with float at off+4, then uint16s
  const fCandidate = buf.readFloatLE(off + 4);
  if (!Number.isNaN(fCandidate) && fCandidate > 0.01 && fCandidate < 10.0) {
    floatVal = fCandidate;
    intVal1 = buf.readUInt16LE(off + 10);
    intVal2 = buf.readUInt16LE(off + 14);
    console.log(`[Pemain #${rowIdx++}] UID: ${uid.toString().padEnd(10)} | Metric Float: ${floatVal.toFixed(4)} | Metric Int: ${intVal1} / ${intVal2} | Offset: +0x${off.toString(16)}`);
    off += 18;
    continue;
  }

  // Check if UID is followed by names (like Moussa Niakhate, Julien Duranville)
  // Check offset +8 or +12 for string length
  let nameFound = false;
  for (let sOff = off + 4; sOff <= off + 24; sOff += 4) {
    const sLen = buf.readUInt32LE(sOff);
    if (sLen >= 2 && sLen <= 25 && sOff + 4 + sLen <= buf.length) {
      const s = buf.subarray(sOff + 4, sOff + 4 + sLen).toString('utf8');
      if (/^[A-Za-z\s\.\-'\(\)\/&]+$/.test(s)) {
        if (!firstName) {
          firstName = s;
          const s2Len = buf.readUInt32LE(sOff + 4 + sLen);
          if (s2Len >= 2 && s2Len <= 25) {
            lastName = buf.subarray(sOff + 8 + sLen, sOff + 8 + sLen + s2Len).toString('utf8');
          }
        }
      }
    }
  }

  if (firstName) {
    // Scan for float in the next 48 bytes
    for (let fOff = off; fOff < off + 64; fOff += 4) {
      const f = buf.readFloatLE(fOff);
      if (!Number.isNaN(f) && f > 0.05 && f < 5.0) {
        floatVal = f;
        intVal1 = buf.readUInt16LE(fOff + 6);
        intVal2 = buf.readUInt16LE(fOff + 10);
        break;
      }
    }
    console.log(`[Pemain #${rowIdx++}] UID: ${uid.toString().padEnd(10)} | Nama: ${(firstName + ' ' + lastName).padEnd(24)} | Metric Float: ${floatVal.toFixed(4)} | Metric Int: ${intVal1} / ${intVal2} | Offset: +0x${off.toString(16)}`);
    off += 48;
    continue;
  }

  off += 4;
}

closeHandle(hProcess);
