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

console.log('================================================================================');
console.log('   DEKODING BLOK MUSIM 2026/2027 DARI POINTER PEMAIN OL (NUAMAH)               ');
console.log('================================================================================\n');

// 1. Pointer +0x168 -> 0xba0ed9a0 (Contains 2026 and 2027)
const ptr1 = 0xba0ed9a0n;
const buf1 = readMemory(ptr1, 300);

console.log('================================================================================');
console.log(`BLOK #1 (DARI POINTER +0x168): ALAMAT 0x${ptr1.toString(16)} (MEMUAT 2026 & 2027)`);
console.log('================================================================================');

console.log('\nRaw Hex Dump:');
for (let i = 0; i < buf1.length; i += 16) {
  const chunk = buf1.subarray(i, Math.min(buf1.length, i + 16));
  console.log(`+0x${i.toString(16).padStart(3, '0')}: ${chunk.toString('hex').match(/../g).join(' ').padEnd(48)} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
}

console.log('\nDecoded Fields in Blok #1:');
for (let off = 0; off < buf1.length - 4; off += 2) {
  const u16 = buf1.readUInt16LE(off);
  const u32 = buf1.readUInt32LE(off);
  if (u16 >= 2020 && u16 <= 2035) {
    console.log(`  +0x${off.toString(16).padStart(3, '0')}: TAHUN = ${u16} (u32: ${u32})`);
  }
}

// 2. Pointer +0x380 -> 0xb7510c10 (Contains repeated 2026 entries)
const ptr2 = 0xb7510c10n;
const buf2 = readMemory(ptr2, 300);

console.log('\n================================================================================');
console.log(`BLOK #2 (DARI POINTER +0x380): ALAMAT 0x${ptr2.toString(16)} (TIMELINE MUSIM 2025-2026)`);
console.log('================================================================================');

console.log('\nRaw Hex Dump:');
for (let i = 0; i < buf2.length; i += 16) {
  const chunk = buf2.subarray(i, Math.min(buf2.length, i + 16));
  console.log(`+0x${i.toString(16).padStart(3, '0')}: ${chunk.toString('hex').match(/../g).join(' ').padEnd(48)} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
}

console.log('\nDecoded Fields in Blok #2:');
for (let off = 0; off < buf2.length - 4; off += 2) {
  const u16 = buf2.readUInt16LE(off);
  const u32 = buf2.readUInt32LE(off);
  if (u16 >= 2020 && u16 <= 2035) {
    console.log(`  +0x${off.toString(16).padStart(3, '0')}: TAHUN = ${u16} (u32: ${u32})`);
  }
}

// Check for any strings referenced inside these blocks
console.log('\n--- String Pointers Referenced Inside Blok #1 & #2 ---');
for (const [bName, b] of [['Blok #1', buf1], ['Blok #2', buf2]]) {
  for (let off = 0; off < b.length - 8; off += 8) {
    const p = b.readBigUInt64LE(off);
    if (p > 0x10000000n && p < 0x200000000n && (p & 3n) === 0n) {
      const sBuf = readMemory(p, 48);
      if (sBuf) {
        const len = sBuf.readUInt32LE(0);
        if (len >= 2 && len <= 40) {
          const s = sBuf.subarray(4, 4 + len).toString('utf8');
          if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(s) && sBuf[4 + len] === 0) {
            console.log(`  ${bName} +0x${off.toString(16)} -> 0x${p.toString(16)}: "${s}"`);
          }
        }
      }
    }
  }
}

closeHandle(hProcess);
