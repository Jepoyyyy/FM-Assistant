import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

const pid = 23912;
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

console.log('Searching for current in-game date in RAM...\n');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);

const datePattern = /(?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),\s*)?(?:\d{1,2}(?:st|nd|rd|th)?\s+(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+202[6-9])/i;

const dateHits = new Map();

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
      let idx = 0;
      while ((idx = str.indexOf('202', idx)) !== -1) {
        const yearChar = str[idx + 3];
        if (yearChar >= '7' && yearChar <= '9') {
          const slice = str.substring(Math.max(0, idx - 25), Math.min(str.length, idx + 25));
          const match = slice.match(datePattern);
          if (match) {
            const dateStr = match[0].trim();
            dateHits.set(dateStr, (dateHits.get(dateStr) || 0) + 1);
          }
        }
        idx += 4;
      }
    }
  }
  addr = base + BigInt(size);
}

closeHandle(hProcess);

console.log('Date strings found in RAM (with frequency count):');
const sorted = Array.from(dateHits.entries()).sort((a,b) => b[1] - a[1]);
for (const [d, count] of sorted.slice(0, 30)) {
  console.log(`  Count: ${String(count).padStart(4)} | "${d}"`);
}
