import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 23952;
const hProcess = openProcess(0x0410, false, pid);

if (!hProcess) {
  console.error('Gagal membuka handle proses fm.exe');
  process.exit(1);
}

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

// Target verified array starting point in PID 23952
// Record #1 of Nuamah at 0x780237fc
const arrayStart = 0x780237fcn;
const targetUid = 2000156783;

console.log('================================================================================');
console.log(`   FULL STRUCTURAL PARSING: NESTED RECORD ARRAY AT 0x${arrayStart.toString(16)}   `);
console.log('================================================================================\n');

// Read up to 2KB to cover the entire contiguous array
const arrayBuf = readMemory(arrayStart, 2048);
if (!arrayBuf) {
  console.error('Gagal membaca memori di alamat target.');
  process.exit(1);
}

let currOffset = 0;
let recordIndex = 0;
const parsedRecords = [];

while (currOffset < arrayBuf.length - 32) {
  const uid1 = arrayBuf.readUInt32LE(currOffset);
  const uid2 = arrayBuf.readUInt32LE(currOffset + 4);
  const marker = arrayBuf[currOffset + 8];

  // Check if still within this player's nested record array
  if (uid1 !== targetUid || uid2 !== targetUid || marker !== 0x09) {
    console.log(`[BOUNDARY REACHED] Array berhenti pada offset +0x${currOffset.toString(16)} (Alamat: 0x${(arrayStart + BigInt(currOffset)).toString(16)}).`);
    console.log(`Marker selanjutnya: UID1=${uid1}, UID2=${uid2}, Byte[8]=0x${marker?.toString(16) || 'EOF'}\n`);
    break;
  }

  // Parse Name header
  const len1 = arrayBuf.readUInt32LE(currOffset + 9);
  const firstName = arrayBuf.subarray(currOffset + 13, currOffset + 13 + len1).toString('utf8');
  const len2Pos = currOffset + 13 + len1;
  const len2 = arrayBuf.readUInt32LE(len2Pos);
  const lastName = arrayBuf.subarray(len2Pos + 4, len2Pos + 4 + len2).toString('utf8');
  const headerEnd = len2Pos + 4 + len2;

  // Search where next record begins to determine exact slot size
  let nextRecOffset = -1;
  for (let k = headerEnd; k < Math.min(arrayBuf.length - 8, currOffset + 160); k++) {
    const u1 = arrayBuf.readUInt32LE(k);
    const u2 = arrayBuf.readUInt32LE(k + 4);
    const m = arrayBuf[k + 8];
    if (u1 === targetUid && u2 === targetUid && m === 0x09) {
      nextRecOffset = k;
      break;
    }
  }

  const slotSize = nextRecOffset !== -1 ? (nextRecOffset - currOffset) : 96;
  const slotBuf = arrayBuf.subarray(currOffset, currOffset + slotSize);

  // Parse all fields in this entry
  const entryFields = {
    recordIndex: recordIndex + 1,
    startAddress: '0x' + (arrayStart + BigInt(currOffset)).toString(16),
    slotSize: `${slotSize} Bytes`,
    playerUid: uid1,
    name: `${firstName} ${lastName}`,
    rawHex: slotBuf.toString('hex').match(/../g).join(' '),
    fields: []
  };

  // Decode every 2-byte, 4-byte, 8-byte, and float value systematically
  for (let j = 0; j < slotBuf.length; j += 2) {
    const u16 = slotBuf.readUInt16LE(j);
    let u32 = null;
    let flt = null;
    let ptr64 = null;

    if (j + 4 <= slotBuf.length && j % 4 === 0) {
      u32 = slotBuf.readUInt32LE(j);
      flt = slotBuf.readFloatLE(j);
    }
    if (j + 8 <= slotBuf.length && j % 8 === 0) {
      ptr64 = slotBuf.readBigUInt64LE(j);
    }

    entryFields.fields.push({
      relOffset: `+0x${j.toString(16).padStart(2, '0')}`,
      u16,
      u32,
      flt: (flt !== null && !Number.isNaN(flt) && Math.abs(flt) < 100000) ? Number(flt.toFixed(4)) : null,
      ptr64: (ptr64 !== null && ptr64 > 0x10000000n && ptr64 < 0x200000000n) ? `0x${ptr64.toString(16)}` : null,
    });
  }

  parsedRecords.push(entryFields);
  recordIndex++;

  if (nextRecOffset !== -1) {
    currOffset = nextRecOffset;
  } else {
    currOffset += slotSize;
  }
}

closeHandle(hProcess);

// Print Output
console.log(`================================================================================`);
console.log(`TOTAL SUB-RECORD DALAM NESTED ARRAY: ${parsedRecords.length} RECORD`);
console.log(`================================================================================\n`);

for (const rec of parsedRecords) {
  console.log(`--------------------------------------------------------------------------------`);
  console.log(`[SUB-RECORD #${rec.recordIndex}] Alamat: ${rec.startAddress} | Ukuran: ${rec.slotSize}`);
  console.log(`Pemain: ${rec.name} (UID: ${rec.playerUid})`);
  console.log(`Raw Hex: ${rec.rawHex}`);
  console.log(`--------------------------------------------------------------------------------`);
  console.log('Offset | Uint16   | Uint32       | Float32     | Pointer 64-bit');
  console.log('-------+----------+--------------+-------------+-------------------');

  for (const f of rec.fields) {
    const offStr = f.relOffset.padEnd(6);
    const u16Str = String(f.u16).padEnd(8);
    const u32Str = f.u32 !== null ? String(f.u32).padEnd(12) : '-'.padEnd(12);
    const fltStr = f.flt !== null ? String(f.flt).padEnd(11) : '-'.padEnd(11);
    const ptrStr = f.ptr64 ? f.ptr64 : '-';

    // Only display rows with non-zero or interesting values to keep readable
    if (f.u16 !== 0 || f.u32 !== 0 || f.ptr64) {
      console.log(`${offStr} | ${u16Str} | ${u32Str} | ${fltStr} | ${ptrStr}`);
    }
  }
  console.log('');
}
