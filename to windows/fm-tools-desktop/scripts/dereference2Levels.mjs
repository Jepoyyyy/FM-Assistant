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
const buf = readMemory(careerBase, 0x200);

console.log('--- Inspecting 0xe2aa6208 pointers 2 levels deep ---\n');

for (let off = 0; off < buf.length - 8; off += 8) {
  const ptr = buf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    const tBuf = readMemory(ptr, 0x100);
    if (!tBuf) continue;

    // Check if tBuf has name pointers
    for (let j = 0; j < 0x80; j += 8) {
      const sPtr = tBuf.readBigUInt64LE(j);
      if (sPtr > 0x10000000n && sPtr < 0x200000000n && (sPtr & 3n) === 0n) {
        const sBuf = readMemory(sPtr, 48);
        if (sBuf) {
          const len = sBuf.readUInt32LE(0);
          if (len >= 3 && len <= 40) {
            const s = sBuf.subarray(4, 4 + len).toString('utf8');
            if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(s) && sBuf[4 + len] === 0) {
              console.log(`+0x${off.toString(16)} -> 0x${ptr.toString(16)} (+0x${j.toString(16)}): "${s}"`);
            }
          }
        }
      }
    }
  }
}

closeHandle(hProcess);
