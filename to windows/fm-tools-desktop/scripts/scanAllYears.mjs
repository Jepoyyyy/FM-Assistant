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

console.log('Scanning all committed heap for years (2023..2040)...\n');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const yearCounts = new Map();

for (let y = 2023; y <= 2040; y++) {
  yearCounts.set(String(y), 0);
}

while (addr < 0x200000000n) {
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

      const str = buf.toString('latin1');
      for (let y = 2023; y <= 2040; y++) {
        const yStr = String(y);
        let idx = 0;
        while ((idx = str.indexOf(yStr, idx)) !== -1) {
          // Check if boundary is non-digit
          const prev = idx > 0 ? str[idx - 1] : ' ';
          const next = idx + 4 < str.length ? str[idx + 4] : ' ';
          if (!/\d/.test(prev) && !/\d/.test(next)) {
            yearCounts.set(yStr, yearCounts.get(yStr) + 1);
          }
          idx += 4;
        }
      }
    }
  }
  addr = base + BigInt(size);
}

closeHandle(hProcess);

console.log('Year occurrences across RAM:');
for (const [y, count] of yearCounts.entries()) {
  if (count > 0) {
    console.log(`  Year ${y}: ${String(count).padStart(6)} occurrences`);
  }
}
