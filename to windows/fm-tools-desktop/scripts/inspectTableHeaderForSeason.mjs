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

const tableStart = 0x771f9000n;
const buf = readMemory(tableStart - 0x400n, 0x400);

console.log('--- Inspecting Table Header Object at 0x' + (tableStart - 0x400n).toString(16) + ' to 0x771f9000 ---\n');

// 1. Look for year integers (2024..2030)
for (let off = 0; off < buf.length - 4; off += 2) {
  const u16 = buf.readUInt16LE(off);
  const u32 = buf.readUInt32LE(off);
  if (u16 >= 2024 && u16 <= 2030) {
    console.log(`🎯 Year u16: ${u16} at -0x${(0x400 - off).toString(16)} (0x${(tableStart - 0x400n + BigInt(off)).toString(16)})`);
  }
}

// 2. Look for pointers pointing to Season / Year or League strings
for (let off = 0; off < buf.length - 8; off += 8) {
  const ptr = buf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    const sBuf = readMemory(ptr, 64);
    if (sBuf) {
      const len = sBuf.readUInt32LE(0);
      if (len >= 3 && len <= 45) {
        const str = sBuf.subarray(4, 4 + len).toString('utf8');
        if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
          console.log(`🎯 Pointer at -0x${(0x400 - off).toString(16)} points to: "${str}" (0x${ptr.toString(16)})`);
        }
      }
    }
  }
}

closeHandle(hProcess);
