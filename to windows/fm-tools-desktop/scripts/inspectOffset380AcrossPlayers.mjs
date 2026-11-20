import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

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

// 1. Locate multiple player structs by UID
const targetPlayers = [
  { name: 'Ernest Nuamah', uid: 2000156783 },
  { name: 'Enzo Le Fée', uid: 49040114 },
  { name: 'Rome-Jayden Owusu-Oduro', uid: 2000014080 },
  { name: 'Julien Duranville', uid: 2000155483 },
  { name: 'Darwin Núñez', uid: 78090138 }
];

console.log('================================================================================');
console.log('   INVESTIGASI POINTER STRUCT STATISTIK +0x380 PADA 5 PEMAIN (PID ' + pid + ')  ');
console.log('================================================================================\n');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const playerStructs = new Map();

while (addr < 0x200000000n && playerStructs.size < targetPlayers.length) {
  const res = virtualQueryEx(hProcess, addr, mbiBuf, 48);
  if (!res) break;

  const base = mbiBuf.readBigUInt64LE(0);
  const size = Number(mbiBuf.readBigUInt64LE(24));
  const state = mbiBuf.readUInt32LE(32);
  const protect = mbiBuf.readUInt32LE(36);

  if (state === 0x1000 && !(protect & 0x100) && (protect & 0x0e) && size >= 64 * 1024 && size <= 32 * 1024 * 1024) {
    const chunkSize = 2 * 1024 * 1024;
    for (let cOff = 0; cOff < size; cOff += chunkSize) {
      const curSize = Math.min(chunkSize, size - cOff);
      const buf = readMemory(base + BigInt(cOff), curSize);
      if (!buf) continue;

      for (let i = 0; i < buf.length - 0x100; i += 4) {
        const u = buf.readUInt32LE(i);
        for (const tp of targetPlayers) {
          if (u === tp.uid && !playerStructs.has(tp.name)) {
            const testBase = base + BigInt(cOff + i - 0xac);
            const pBuf = readMemory(testBase, 0x100);
            if (pBuf) {
              const ca = pBuf.readUInt16LE(0x28);
              const pa = pBuf.readUInt16LE(0x2a);
              if (ca >= 100 && ca <= 200 && pa >= ca && pa <= 200) {
                playerStructs.set(tp.name, { pBase: testBase, ca, pa });
                console.log(`✅ Ditemukan ${tp.name.padEnd(26)} di 0x${testBase.toString(16)} (CA: ${ca}, PA: ${pa})`);
              }
            }
          }
        }
      }
    }
  }
  addr = base + BigInt(size);
}

console.log('\n--- Memeriksa Nilai Pointer di Offset +0x380 Setiap Pemain ---\n');

for (const [pName, info] of playerStructs.entries()) {
  const pBuf = readMemory(info.pBase, 0x458);
  if (!pBuf) continue;

  const ptr380 = pBuf.readBigUInt64LE(0x380);
  console.log(`[${pName}] Struct Base: 0x${info.pBase.toString(16)}`);
  console.log(`   Pointer +0x380: 0x${ptr380.toString(16)}`);

  if (ptr380 > 0x10000000n && ptr380 < 0x200000000n && (ptr380 & 3n) === 0n) {
    const tBuf = readMemory(ptr380, 128);
    if (tBuf) {
      console.log(`   Hex Dump Awal 64B: ${tBuf.subarray(0, 64).toString('hex').match(/../g).join(' ')}`);
      console.log(`   Text Printable   : ${tBuf.subarray(0, 64).toString('latin1').replace(/[^\x20-\x7E]/g, '.')}`);
    }
  } else {
    console.log(`   Pointer +0x380 null atau invalid.`);
  }
  console.log('');
}

closeHandle(hProcess);
