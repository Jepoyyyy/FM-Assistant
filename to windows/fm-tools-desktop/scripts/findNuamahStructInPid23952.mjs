import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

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

const targetUid = 2000156783; // Nuamah

console.log('Finding Ernest Nuamah Person struct in PID ' + pid + '...');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
let nuamahBase = null;

while (addr < 0x200000000n && !nuamahBase) {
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
        if (buf.readUInt32LE(i) === targetUid) {
          const testBase = base + BigInt(cOff + i - 0xac);
          const pBuf = readMemory(testBase, 0x120);
          if (pBuf) {
            const ca = pBuf.readUInt16LE(0x28);
            const pa = pBuf.readUInt16LE(0x2a);
            if (ca >= 100 && ca <= 200 && pa >= ca && pa <= 200) {
              const namePtr = pBuf.readBigUInt64LE(0xe8);
              if (namePtr > 0x10000000n && namePtr < 0x200000000n) {
                const nBuf = readMemory(namePtr, 64);
                if (nBuf && nBuf.subarray(4, 10).toString('utf8') === 'Ernest') {
                  nuamahBase = testBase;
                  console.log('🎯 Found Nuamah Person Struct at 0x' + nuamahBase.toString(16) + ' | CA: ' + ca + ' | PA: ' + pa);
                  break;
                }
              }
            }
          }
        }
      }
      if (nuamahBase) break;
    }
  }
  addr = base + BigInt(size);
}

if (!nuamahBase) {
  console.error('Nuamah not found in this PID.');
  closeHandle(hProcess);
  process.exit(1);
}

// Now trace all pointers in Nuamah's struct (0x00 to 0x458)
console.log('\nTracing pointers from Nuamah Struct for Year / Season objects:');
const pBuf = readMemory(nuamahBase, 0x458);

let seasonHits = [];

for (let off = 0; off < 0x458 - 8; off += 8) {
  const ptr = pBuf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    const tBuf = readMemory(ptr, 256);
    if (!tBuf) continue;

    // Check if tBuf has string containing year
    const str = tBuf.toString('latin1');
    if (/202[4-9]|Season|2026/i.test(str)) {
      seasonHits.push({ off, ptr, type: 'String Match', text: str.slice(0, 50).replace(/[^\x20-\x7E]/g, '.'), buf: tBuf });
    }

    // Check if tBuf has uint16 year: 2025, 2026, 2027
    for (let j = 0; j < tBuf.length - 4; j += 2) {
      const u16 = tBuf.readUInt16LE(j);
      if (u16 === 2025 || u16 === 2026 || u16 === 2027) {
        seasonHits.push({ off, ptr, type: `Year Integer ${u16} at +0x${j.toString(16)}`, buf: tBuf });
      }
    }
  }
}

console.log(`Total Season / Year hits from Nuamah: ${seasonHits.length}\n`);
for (const hit of seasonHits) {
  console.log(`🎯 Hit at +0x${hit.off.toString(16)} -> Pointer 0x${hit.ptr.toString(16)} [${hit.type}]`);
  if (hit.text) console.log(`   Text: "${hit.text}"`);
  console.log('   Hex preview: ' + hit.buf.subarray(0, 32).toString('hex').match(/../g).join(' '));
  console.log('   Text preview: ' + hit.buf.subarray(0, 32).toString('latin1').replace(/[^\x20-\x7E]/g, '.'));
  console.log('');
}

closeHandle(hProcess);
