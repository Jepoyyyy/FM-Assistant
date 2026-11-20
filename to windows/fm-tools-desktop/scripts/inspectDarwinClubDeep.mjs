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

const darwinBase = 0xb0d9ae30n;
const pBuf = readMemory(darwinBase, 0x458);

console.log('--- Inspecting all Club candidates in Darwin Nunez Struct ---\n');

for (let off = 0x80; off < 0x200; off += 8) {
  const ptr = pBuf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    const tBuf = readMemory(ptr, 0x150);
    if (!tBuf) continue;

    // Scan for name pointers inside this target object
    for (let j = 0; j < tBuf.length - 8; j += 8) {
      const sPtr = tBuf.readBigUInt64LE(j);
      if (sPtr > 0x10000000n && sPtr < 0x200000000n && (sPtr & 3n) === 0n) {
        const sBuf = readMemory(sPtr, 64);
        if (sBuf) {
          const len = sBuf.readUInt32LE(0);
          if (len >= 3 && len <= 35) {
            const str = sBuf.subarray(4, 4 + len).toString('utf8');
            if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
              if (!/Darwin|Uruguay|South America|English|Spanish|French|German|Italian/i.test(str)) {
                console.log(`+0x${off.toString(16)} -> +0x${j.toString(16)} (ptr 0x${ptr.toString(16)}): "${str}"`);
              }
            }
          }
        }
      }
    }
  }
}

closeHandle(hProcess);
