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

// Check Nuamah Struct in PID 23952 (0xbacee2c0)
const nuamahBase = 0xbacee2c0n;
const pBuf = readMemory(nuamahBase, 0x458);

console.log('================================================================================');
console.log('   INVESTIGASI DATA FORM & PERTANDINGAN MUSIM BERJALAN (2026/2027)              ');
console.log('================================================================================\n');

// 1. Cek pointer-pointer di Player Struct Nuamah untuk mencari data pertandingan terakhir
console.log('Pointers di Nuamah Struct:');
for (let off = 0; off < 0x458 - 8; off += 8) {
  const p = pBuf.readBigUInt64LE(off);
  if (p > 0x10000000n && p < 0x200000000n && (p & 3n) === 0n) {
    const tBuf = readMemory(p, 64);
    if (!tBuf) continue;

    // Scan for ratings in float (e.g. 6.0 - 10.0) or match ratings (600 - 1000)
    for (let j = 0; j < 32; j += 4) {
      const f = tBuf.readFloatLE(j);
      if (f >= 6.0 && f <= 10.0 && !Number.isNaN(f)) {
        console.log(`  🎯 Float Rating at +0x${off.toString(16)} -> +0x${j.toString(16)}: ${f.toFixed(2)} (Alamat: 0x${p.toString(16)})`);
      }
    }

    for (let j = 0; j < 32; j += 2) {
      const u = tBuf.readUInt16LE(j);
      if (u >= 600 && u <= 990) {
        console.log(`  🎯 Int100 Rating at +0x${off.toString(16)} -> +0x${j.toString(16)}: ${(u / 100).toFixed(2)} (Val: ${u}, Alamat: 0x${p.toString(16)})`);
      }
    }
  }
}

closeHandle(hProcess);
