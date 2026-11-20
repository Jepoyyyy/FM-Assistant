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

const clubAddr = 0x5df57100n;
const buf = readMemory(clubAddr, 0x200);

console.log('--- Inspecting Al-Hilal Club Struct at 0x5df57100 ---\n');

let compName = 'Unknown League';
for (let off = 0; off < buf.length - 8; off += 8) {
  const p = buf.readBigUInt64LE(off);
  if (p > 0x10000000n && p < 0x200000000n && (p & 3n) === 0n) {
    const sBuf = readMemory(p, 64);
    if (sBuf) {
      const len = sBuf.readUInt32LE(0);
      if (len >= 3 && len <= 45) {
        const str = sBuf.subarray(4, 4 + len).toString('utf8');
        if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
          console.log(`+0x${off.toString(16)}: "${str}"`);
        }
      }
    }
  }
}

closeHandle(hProcess);
