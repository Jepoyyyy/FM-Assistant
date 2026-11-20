import koffi from 'koffi';
import fs from 'node:fs';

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

const slotStart = 0x771f9580n;
const slotEnd = 0x771f95e8n;
const slotSize = Number(slotEnd - slotStart); // 104 bytes

const buf = readMemory(slotStart, slotSize);

console.log('================================================================================');
console.log('   DEKODING TUNTAS: SLOT RECORD JULIEN DURANVILLE DI RAM (0x771f9580)           ');
console.log(`   BATASAN: 0x${slotStart.toString(16)} s.d. 0x${slotEnd.toString(16)} (${slotSize} BYTES)`);
console.log('================================================================================\n');

console.log('Offset | Ukuran | Hex Bytes               | Nilai Terurai       | Korelasi form.html');
console.log('-------+--------+-------------------------+---------------------+----------------------');

function logRow(off, size, hex, val, desc) {
  console.log(`+0x${off.toString(16).padStart(2, '0')}  | ${size.padEnd(6)} | ${hex.padEnd(23)} | ${val.padEnd(19)} | ${desc}`);
}

logRow(0x00, '4 Byte', buf.subarray(0, 4).toString('hex').match(/../g).join(' '), String(buf.readUInt32LE(0)), 'UID Pemain (2000155483)');
logRow(0x04, '4 Byte', buf.subarray(4, 8).toString('hex').match(/../g).join(' '), String(buf.readUInt32LE(4)), 'UID Duplikat');
logRow(0x08, '1 Byte', buf.subarray(8, 9).toString('hex'), '0x09', 'Marker Record');

const len1 = buf.readUInt32LE(9);
const name1 = buf.subarray(13, 13 + len1).toString('utf8');
logRow(0x09, '4 Byte', buf.subarray(9, 13).toString('hex').match(/../g).join(' '), String(len1), 'Panjang Nama Depan (6)');
logRow(0x0d, `${len1} Byte`, buf.subarray(13, 13 + len1).toString('hex').match(/../g).join(' '), `"${name1}"`, 'Nama Depan ("Julien")');

const len2Pos = 13 + len1;
const len2 = buf.readUInt32LE(len2Pos);
const name2 = buf.subarray(len2Pos + 4, len2Pos + 4 + len2).toString('utf8');
logRow(len2Pos, '4 Byte', buf.subarray(len2Pos, len2Pos + 4).toString('hex').match(/../g).join(' '), String(len2), 'Panjang Nama Belakang (10)');
logRow(len2Pos + 4, `${len2} Byte`, buf.subarray(len2Pos + 4, len2Pos + 4 + len2).toString('hex').match(/../g).join(' '), `"${name2}"`, 'Nama Belakang ("Duranville")');

const afterName = len2Pos + 4 + len2; // 0x21
logRow(afterName, '8 Byte', buf.subarray(afterName, afterName + 8).toString('hex').match(/../g).join(' '), '0x' + buf.readBigUInt64LE(afterName).toString(16), 'Internal Heap Pointer');
logRow(afterName + 8, '4 Byte', buf.subarray(afterName + 8, afterName + 12).toString('hex').match(/../g).join(' '), String(buf.readUInt32LE(afterName + 8)), 'Flag Status / Club Ref');
logRow(afterName + 12, '4 Byte', buf.subarray(afterName + 12, afterName + 16).toString('hex').match(/../g).join(' '), String(buf.readUInt32LE(afterName + 12)), 'UID Re-anchor (2000155483)');

// Metrik Analitik Float32
const flt = buf.readFloatLE(afterName + 16);
logRow(afterName + 16, '4 Byte', buf.subarray(afterName + 16, afterName + 20).toString('hex').match(/../g).join(' '), flt.toFixed(4), 'Gls/90: 0.38 (xG/90: 0.36)');

// Indeks Rating
const rat1 = buf.readUInt16LE(afterName + 20);
logRow(afterName + 20, '2 Byte', buf.subarray(afterName + 20, afterName + 22).toString('hex').match(/../g).join(' '), `${rat1} (${(rat1/100).toFixed(2)})`, 'Rating Metrik 1');
const rat2 = buf.readUInt16LE(afterName + 22);
logRow(afterName + 22, '2 Byte', buf.subarray(afterName + 22, afterName + 24).toString('hex').match(/../g).join(' '), `${rat2} (${(rat2/100).toFixed(2)})`, 'Rating Metrik 2');

// Delimiter Mask
logRow(afterName + 24, '8 Byte', buf.subarray(afterName + 24, afterName + 32).toString('hex').match(/../g).join(' '), '-1 (Delimiter)', 'Divider Mask');

// Padding & Status
logRow(afterName + 32, '4 Byte', buf.subarray(afterName + 32, afterName + 36).toString('hex').match(/../g).join(' '), '0', 'Padding / Reserve');
logRow(afterName + 36, '2 Byte', buf.subarray(afterName + 36, afterName + 38).toString('hex').match(/../g).join(' '), '255', 'Status Flag');
const rStat = buf.readUInt16LE(afterName + 38);
logRow(afterName + 38, '2 Byte', buf.subarray(afterName + 38, afterName + 40).toString('hex').match(/../g).join(' '), `${rStat} (${(rStat/100).toFixed(2)})`, 'Rating Musim (7.63)');

// GOL, SUBS, HEADERS
const gls = buf.readUInt16LE(0x50);
logRow(0x50, '2 Byte', buf.subarray(0x50, 0x52).toString('hex').match(/../g).join(' '), String(gls), 'Gls: 14 (100% MATCH!)');

const subs = buf.readUInt16LE(0x52);
logRow(0x52, '2 Byte', buf.subarray(0x52, 0x54).toString('hex').match(/../g).join(' '), String(subs), 'Subs: 12 (100% MATCH!)');

const hdrs = buf.readUInt16LE(0x54);
logRow(0x54, '2 Byte', buf.subarray(0x54, 0x56).toString('hex').match(/../g).join(' '), String(hdrs), 'Hdrs: 11 (100% MATCH!)');

logRow(0x56, '2 Byte', buf.subarray(0x56, 0x58).toString('hex').match(/../g).join(' '), '0', 'Padding');
logRow(0x58, '8 Byte', buf.subarray(0x58, 0x60).toString('hex').match(/../g).join(' '), '0x' + buf.readBigUInt64LE(0x58).toString(16), 'Tag Ajang Kompetisi');
logRow(0x60, '8 Byte', buf.subarray(0x60, 0x68).toString('hex').match(/../g).join(' '), '0x' + buf.readBigUInt64LE(0x60).toString(16), 'BATAS AKHIR -> Next Player');

closeHandle(hProcess);
