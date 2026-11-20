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

const tableStart = 0x8eb99800n;
const buf = readMemory(tableStart, 1024);

console.log('================================================================================');
console.log('   PARSED NESTED RECORD ARRAY OUTPUT (DARI AWAL SAMPAI ARRAY BERAKHIR)           ');
console.log('================================================================================\n');

// 1. Identify record boundaries
const records = [];
let offset = 0;

while (offset < buf.length - 30 && records.length < 10) {
  const marker = buf[offset + 4];
  if (marker === 0x09) {
    const len1 = buf.readUInt32LE(offset + 5);
    if (len1 >= 2 && len1 <= 25 && offset + 9 + len1 + 4 < buf.length) {
      const s1 = buf.subarray(offset + 9, offset + 9 + len1).toString('utf8');
      const len2 = buf.readUInt32LE(offset + 9 + len1);
      if (len2 >= 2 && len2 <= 25 && offset + 9 + len1 + 4 + len2 < buf.length) {
        const s2 = buf.subarray(offset + 9 + len1 + 4, offset + 9 + len1 + 4 + len2).toString('utf8');
        const headerEnd = offset + 9 + len1 + 4 + len2;

        let nextOffset = -1;
        for (let k = headerEnd; k < Math.min(buf.length - 12, offset + 180); k++) {
          if (buf[k + 4] === 0x09) {
            const nl1 = buf.readUInt32LE(k + 5);
            if (nl1 >= 2 && nl1 <= 20) {
              nextOffset = k;
              break;
            }
          }
        }

        const slotSize = nextOffset !== -1 ? (nextOffset - offset) : 80;
        records.push({
          index: records.length + 1,
          startAbs: '0x' + (tableStart + BigInt(offset)).toString(16),
          size: slotSize,
          uid: buf.readUInt32LE(offset),
          fullName: `${s1} ${s2}`,
          slice: buf.subarray(offset, offset + slotSize)
        });

        if (nextOffset !== -1) {
          offset = nextOffset;
          continue;
        } else {
          offset += slotSize;
          continue;
        }
      }
    }
  }
  offset += 1;
}

closeHandle(hProcess);

// 2. Print every record and all its parsed fields
for (const r of records) {
  console.log(`================================================================================`);
  console.log(`RECORD #${r.index} | MULAI: ${r.startAbs} | UKURAN: ${r.size} BYTES`);
  console.log(`PEMAIN : ${r.fullName} (UID: ${r.uid})`);
  console.log(`HEX    : ${r.slice.toString('hex').match(/../g).join(' ')}`);
  console.log(`================================================================================`);
  console.log('OFFSET | RAW BYTES (HEX) | UINT16 | UINT32       | FLOAT32     | INTERPRETASI BINER');
  console.log('-------+-----------------+--------+--------------+-------------+-------------------');

  const s = r.slice;
  for (let j = 0; j < s.length; j += 4) {
    const offStr = `+0x${j.toString(16).padStart(2, '0')}`.padEnd(6);
    const hexChunk = s.subarray(j, Math.min(s.length, j + 4)).toString('hex').match(/../g)?.join(' ') || '';
    const hexStr = hexChunk.padEnd(15);

    const u16_1 = s.readUInt16LE(j);
    const u16_2 = j + 2 < s.length ? s.readUInt16LE(j + 2) : 0;
    const u16Str = `${u16_1}, ${u16_2}`.padEnd(8);

    const u32 = j + 4 <= s.length ? s.readUInt32LE(j) : s.readUInt16LE(j);
    const u32Str = String(u32).padEnd(12);

    let fltStr = '-'.padEnd(11);
    if (j + 4 <= s.length) {
      const flt = s.readFloatLE(j);
      if (!Number.isNaN(flt) && Math.abs(flt) >= 0.0001 && Math.abs(flt) <= 100000) {
        fltStr = flt.toFixed(4).padEnd(11);
      }
    }

    // Check if string characters
    const txtChunk = s.subarray(j, Math.min(s.length, j + 4)).toString('latin1').replace(/[^\x20-\x7E]/g, '.');

    console.log(`${offStr} | ${hexStr} | ${u16Str} | ${u32Str} | ${fltStr} | "${txtChunk}"`);
  }
  console.log('\n');
}

console.log(`[BATAS AKHIR NESTED ARRAY TERCAPAI] Total ${records.length} record berhasil diparsing tuntas.`);
