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

const darwinBase = 0xbbe5dea8n;
const pBuf = readMemory(darwinBase, 0x458);

console.log('--- Inspecting Darwin Struct at 0xbbe5dea8 (PID 23952) ---\n');

// 1. Club Pointer at +0x1D8
const clubPtr = pBuf.readBigUInt64LE(0x1d8);
console.log('Pointer at +0x1D8: 0x' + clubPtr.toString(16));
if (clubPtr > 0x10000000n && clubPtr < 0x200000000n) {
  const cBuf = readMemory(clubPtr, 0x100);
  if (cBuf) {
    for (let j = 0; j < 0x80; j += 8) {
      const sPtr = cBuf.readBigUInt64LE(j);
      if (sPtr > 0x10000000n && sPtr < 0x200000000n && (sPtr & 3n) === 0n) {
        const sBuf = readMemory(sPtr, 48);
        if (sBuf) {
          const len = sBuf.readUInt32LE(0);
          if (len >= 3 && len <= 40) {
            const s = sBuf.subarray(4, 4 + len).toString('utf8');
            if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(s) && sBuf[4 + len] === 0) {
              console.log(`  Club String at +0x${j.toString(16)}: "${s}"`);
            }
          }
        }
      }
    }
  }
}

// 2. Scan all pointers in Darwin Struct to find other Club / Team objects
console.log('\nScanning all pointers in Darwin Struct for Club names:');
for (let off = 0x80; off < 0x250; off += 8) {
  const ptr = pBuf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n && ptr !== clubPtr) {
    const tBuf = readMemory(ptr, 0x100);
    if (!tBuf) continue;
    for (let j = 0; j < 0x80; j += 8) {
      const sPtr = tBuf.readBigUInt64LE(j);
      if (sPtr > 0x10000000n && sPtr < 0x200000000n && (sPtr & 3n) === 0n) {
        const sBuf = readMemory(sPtr, 48);
        if (sBuf) {
          const len = sBuf.readUInt32LE(0);
          if (len >= 3 && len <= 40) {
            const s = sBuf.subarray(4, 4 + len).toString('utf8');
            if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(s) && sBuf[4 + len] === 0) {
              if (!/Darwin|Uruguay/i.test(s)) {
                console.log(`  +0x${off.toString(16)} -> +0x${j.toString(16)}: "${s}"`);
              }
            }
          }
        }
      }
    }
  }
}

closeHandle(hProcess);
