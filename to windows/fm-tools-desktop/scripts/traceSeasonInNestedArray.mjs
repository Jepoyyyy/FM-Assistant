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

// Inspect 2 verified nested array slots:
// 1. Nuamah at 0x8eb99800
// 2. Duranville at 0x771f9580
const targets = [
  { name: 'Ernest Nuamah', addr: 0x8eb99800n },
  { name: 'Julien Duranville', addr: 0x771f9580n }
];

console.log('================================================================================');
console.log('   TRACING TAHUN & MUSIM DI DALAM NESTED ARRAY PEMAIN OL (PID 23952)           ');
console.log('================================================================================\n');

for (const t of targets) {
  console.log(`>>> Memeriksa Slot ${t.name} di 0x${t.addr.toString(16)} (Membaca 256 Bytes)...`);
  const buf = readMemory(t.addr, 256);
  if (!buf) {
    console.log('Gagal membaca memori.');
    continue;
  }

  // 1. Scan for direct year values (uint16 / uint32: 2024 .. 2030)
  for (let off = 0; off < buf.length - 4; off += 2) {
    const u16 = buf.readUInt16LE(off);
    const u32 = buf.readUInt32LE(off);
    if ((u16 >= 2024 && u16 <= 2030) || (u32 >= 2024 && u32 <= 2030)) {
      console.log(`  🎯 DIRECT YEAR VALUE di offset +0x${off.toString(16)}: ${u16 === 2026 ? u16 : u32}`);
    }
  }

  // 2. Scan all 64-bit pointers in the slot to see if any points to a Season / Year struct or string
  for (let off = 0; off < buf.length - 8; off += 8) {
    const ptr = buf.readBigUInt64LE(off);
    if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
      const pBuf = readMemory(ptr, 128);
      if (!pBuf) continue;

      // Check if pBuf contains year strings or date patterns
      const str = pBuf.toString('latin1');
      if (/202[4-9]|203[0-5]|Season|Musim|Aug|Aug 2026/i.test(str)) {
        console.log(`  🎯 POINTER ke Objek Musim/Tahun di offset +0x${off.toString(16)} (ptr 0x${ptr.toString(16)}):`);
        console.log(`     Isi Teks: "${str.slice(0, 60).replace(/[^\x20-\x7E]/g, '.')}"`);
        
        // Dump the entire pointed block
        console.log(`     --- Dump Blok Memori di 0x${ptr.toString(16)} ---`);
        for (let k = 0; k < Math.min(pBuf.length, 64); k += 16) {
          const chunk = pBuf.subarray(k, k + 16);
          console.log(`     +0x${k.toString(16).padStart(2, '0')}: ${chunk.toString('hex').match(/../g).join(' ')} | ${chunk.toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
        }
      }

      // Check if pBuf has date struct [uint16 days, uint16 year]
      for (let j = 0; j < pBuf.length - 4; j += 2) {
        const y16 = pBuf.readUInt16LE(j + 2);
        if (y16 >= 2024 && y16 <= 2030) {
          const d16 = pBuf.readUInt16LE(j) & 0x01ff;
          console.log(`  🎯 DATE STRUCT di ptr 0x${ptr.toString(16)} (+0x${j.toString(16)}): Year = ${y16}, Day = ${d16}`);
        }
      }
    }
  }
  console.log('');
}

closeHandle(hProcess);
