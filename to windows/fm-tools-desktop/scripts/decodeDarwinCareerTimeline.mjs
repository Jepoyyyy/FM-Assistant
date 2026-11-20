import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);

const pid = 23912;
const hProcess = openProcess(0x0410, false, pid);

function readMemory(addr, size) {
  const buf = Buffer.alloc(size);
  const read = [0];
  if (readProcessMemory(hProcess, BigInt(addr), buf, size, read)) {
    return buf;
  }
  return null;
}

const careerBase = 0xe2aa6208n;
const buf = readMemory(careerBase, 0x400);

console.log('--- Decoding Darwin Nunez Season-by-Season History at 0xe2aa6208 ---\n');

// Each season block is around 0x30 to 0x40 bytes
for (let off = 0; off < buf.length - 0x30; off += 8) {
  const ptr = buf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    // Check if this pointer is a Competition or Club
    const sBuf = readMemory(ptr, 64);
    if (sBuf) {
      const len = sBuf.readUInt32LE(0);
      if (len >= 3 && len <= 45) {
        const str = sBuf.subarray(4, 4 + len).toString('utf8');
        if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
          // Read surrounding integers
          const u32_before = off >= 4 ? buf.readUInt32LE(off - 4) : 0;
          const u16_before = off >= 2 ? buf.readUInt16LE(off - 2) : 0;
          const u32_after = buf.readUInt32LE(off + 8);
          const u16_after = buf.readUInt16LE(off + 8);
          console.log(`Offset +0x${off.toString(16)} (ptr 0x${ptr.toString(16)}): "${str}" | before: [u32:${u32_before}, u16:${u16_before}] | after: [u32:${u32_after}, u16:${u16_after}]`);
        }
      }
    }
  }
}

closeHandle(hProcess);
