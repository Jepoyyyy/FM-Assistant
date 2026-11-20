import koffi from 'koffi';
import fs from 'node:fs';

const kernel32 = koffi.load('kernel32.dll');
const openProcess = kernel32.func('OpenProcess', 'intptr', ['uint32', 'bool', 'uint32']);
const readProcessMemory = kernel32.func('ReadProcessMemory', 'bool', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t', '_Out_ size_t *']);
const closeHandle = kernel32.func('CloseHandle', 'bool', ['intptr']);
const virtualQueryEx = kernel32.func('VirtualQueryEx', 'size_t', ['intptr', 'intptr', '_Out_ uint8_t *', 'size_t']);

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

console.log('Searching RAM for TDateTime double values (range 45000.0 .. 50000.0)...\n');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const dateCounts = new Map();

function delphiDateToJs(d) {
  // Delphi epoch: 1899-12-30
  // JS epoch: 1970-01-01 (difference: 25569 days)
  const daysSince1970 = d - 25569;
  const ms = daysSince1970 * 86400 * 1000;
  return new Date(ms);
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

      for (let i = 0; i < buf.length - 8; i += 8) {
        const d = buf.readDoubleLE(i);
        // 45000 (approx 2023) to 50000 (approx 2036)
        if (d >= 45000 && d <= 50000) {
          const intDay = Math.floor(d);
          dateCounts.set(intDay, (dateCounts.get(intDay) || 0) + 1);
        }
      }
    }
  }
  addr = base + BigInt(size);
}

closeHandle(hProcess);

console.log('Top in-game date occurrences:');
const sorted = Array.from(dateCounts.entries()).sort((a,b) => b[1] - a[1]);
for (const [dayVal, count] of sorted.slice(0, 20)) {
  const dt = delphiDateToJs(dayVal);
  console.log(`  Date: ${dt.toISOString().slice(0, 10)} (Delphi: ${dayVal}) | Count: ${count}`);
}
