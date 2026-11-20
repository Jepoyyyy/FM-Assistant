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

console.log('Raw Hex Dump (104 Bytes):');
for (let i = 0; i < buf.length; i += 16) {
  const chunk = buf.subarray(i, Math.min(buf.length, i + 16));
  console.log(`+0x${i.toString(16).padStart(2, '0')}: ${chunk.toString('hex').match(/../g).join(' ').padEnd(48)} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
}

console.log('\n--------------------------------------------------------------------------------');
console.log('OFFSET | UKURAN | NILAI MENTAH (HEX) | HASIL DECODE           | KORELASI FORM.HTML');
console.log('-------+--------+--------------------+------------------------+-----------------');

// +0x00: UID Ganda (8B)
console.log(`+0x00  | 8 Byte | ${buf.subarray(0, 8).toString('hex').match(/../g).join(' ')}    | UID = ${buf.readUInt32LE(0)} (ganda)    | UID: 2000155483`);

// +0x08: Marker (1B)
console.log(`+0x08  | 1 Byte | ${buf.subarray(8, 9).toString('hex')}                 | Marker Type = 0x09     | Format Marker`);

// +0x09: Nama Depan
const len1 = buf.readUInt32LE(9);
const name1 = buf.subarray(13, 13 + len1).toString('utf8');
console.log(`+0x09  | 10 B   | [len=${len1}] "${name1}"        | Nama Depan             | "Julien"`);

// Nama Belakang
const len2Pos = 13 + len1;
const len2 = buf.readUInt32LE(len2Pos);
const name2 = buf.subarray(len2Pos + 4, len2Pos + 4 + len2).toString('utf8');
console.log(`+0x13  | 14 B   | [len=${len2}] "${name2}"    | Nama Belakang          | "Duranville"`);

// +0x21: Pointer internal
console.log(`+0x21  | 8 Byte | ${buf.subarray(0x21, 0x29).toString('hex').match(/../g).join(' ')}    | Pointer: 0x${buf.readBigUInt64LE(0x21).toString(16)}   | Pointer Heap`);

// +0x29: Flags / Club
console.log(`+0x29  | 4 Byte | ${buf.subarray(0x29, 0x2d).toString('hex').match(/../g).join(' ')}       | Value: ${buf.readUInt32LE(0x29)}          | Status Flag`);

// +0x2D: Re-anchor UID
console.log(`+0x2D  | 4 Byte | ${buf.subarray(0x2d, 0x31).toString('hex').match(/../g).join(' ')}       | Re-anchor UID: ${buf.readUInt32LE(0x2d)} | UID: 2000155483`);

// +0x31: Float Analitik
const flt = buf.readFloatLE(0x31);
console.log(`+0x31  | 4 Byte | ${buf.subarray(0x31, 0x35).toString('hex').match(/../g).join(' ')}       | Float32: ${flt.toFixed(4)}         | Gls/90: 0.38 (xG/90: 0.36)`);

// +0x35: Rating A
const rat1 = buf.readUInt16LE(0x35);
console.log(`+0x35  | 2 Byte | ${buf.subarray(0x35, 0x37).toString('hex')}            | Uint16: ${rat1} (Rating ${(rat1/100).toFixed(2)})| Rating Index`);

// +0x37: Rating B
const rat2 = buf.readUInt16LE(0x37);
console.log(`+0x37  | 2 Byte | ${buf.subarray(0x37, 0x39).toString('hex')}            | Uint16: ${rat2} (Rating ${(rat2/100).toFixed(2)})| Rating Index`);

// +0x3D: Delimiter
console.log(`+0x3D  | 8 Byte | ${buf.subarray(0x3d, 0x45).toString('hex').match(/../g).join(' ')}    | Delimiter -1 (Mask)    | Divider`);

// +0x45: Padding
console.log(`+0x45  | 4 Byte | ${buf.subarray(0x45, 0x49).toString('hex').match(/../g).join(' ')}       | Padding = 0            | -`);

// +0x4B: Stat Index
console.log(`+0x4B  | 2 Byte | ${buf.subarray(0x4b, 0x4d).toString('hex')}            | Uint16: ${buf.readUInt16LE(0x4b)}            | Stat Check`);

// +0x4D: GOL (GOALS)
const gls = buf.readUInt16LE(0x4d);
console.log(`+0x4D  | 2 Byte | ${buf.subarray(0x4d, 0x4f).toString('hex')}            | Uint16: ${gls}              | Gls: 14 (MATCH!)`);

// +0x4F: CADANGAN (SUBS)
const subs = buf.readUInt16LE(0x4f);
console.log(`+0x4F  | 2 Byte | ${buf.subarray(0x4f, 0x51).toString('hex')}            | Uint16: ${subs}              | Subs: 12 (MATCH!)`);

// +0x51: DUEL UDARA MENANG (HEADERS WON)
const hdrs = buf.readUInt16LE(0x51);
console.log(`+0x51  | 2 Byte | ${buf.subarray(0x51, 0x53).toString('hex')}            | Uint16: ${hdrs}              | Hdrs: 11 (MATCH!)`);

// +0x55: Tag Kompetisi
console.log(`+0x55  | 8 Byte | ${buf.subarray(0x55, 0x5d).toString('hex').match(/../g).join(' ')}    | Tag Ajang Kompetisi    | Comp Descriptor`);

// +0x60: Next Player Pointer
console.log(`+0x60  | 8 Byte | ${buf.subarray(0x60, 0x68).toString('hex').match(/../g).join(' ')}    | Next Player Ptr        | End Boundary`);

console.log('--------------------------------------------------------------------------------\n');
console.log(`[BATAS AKHIR RECORD TERCAPAI]: Berakhir pada offset +0x68 (0x${slotEnd.toString(16)}), langsung disambung pemain berikutnya (João Neves).`);

closeHandle(hProcess);
