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

console.log('--- Inspecting all strings reachable from Darwin Player Struct (0x' + darwinBase.toString(16) + ') ---\n');

for (let off = 0; off < 0x458 - 8; off += 8) {
  const ptr = pBuf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    const tBuf = readMemory(ptr, 0x200);
    if (!tBuf) continue;

    // Direct string check
    const len0 = tBuf.readUInt32LE(0);
    if (len0 >= 3 && len0 <= 40) {
      const s0 = tBuf.subarray(4, 4 + len0).toString('utf8');
      if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(s0) && tBuf[4 + len0] === 0) {
        console.log(`+0x${off.toString(16)} (direct) -> "${s0}"`);
      }
    }

    // Pointers inside tBuf
    for (let j = 0; j < tBuf.length - 8; j += 8) {
      const sPtr = tBuf.readBigUInt64LE(j);
      if (sPtr > 0x10000000n && sPtr < 0x200000000n && (sPtr & 3n) === 0n) {
        const sBuf = readMemory(sPtr, 64);
        if (sBuf) {
          const len = sBuf.readUInt32LE(0);
          if (len >= 3 && len <= 40) {
            const s = sBuf.subarray(4, 4 + len).toString('utf8');
            if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(s) && sBuf[4 + len] === 0) {
              console.log(`+0x${off.toString(16)} -> +0x${j.toString(16)} -> "${s}"`);
            }
          }
        }
      }
    }
  }
}

closeHandle(hProcess);
