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

const darwinUid = 78090138;
const darwinPerson = 0xb0d9aed0n;

console.log('Searching for all Club and Contract references for Darwin Nunez...');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const clubHits = [];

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

      for (let i = 0; i < buf.length - 16; i += 8) {
        if (buf.readBigUInt64LE(i) === darwinPerson) {
          // Look in window [-64 .. +128] for string pointers (names of clubs)
          const winStart = Math.max(0, i - 64);
          const winEnd = Math.min(buf.length, i + 128);
          const win = buf.subarray(winStart, winEnd);

          for (let k = 0; k < win.length - 8; k += 8) {
            const ptr = win.readBigUInt64LE(k);
            if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
              const sBuf = readMemory(ptr, 48);
              if (sBuf) {
                const len = sBuf.readUInt32LE(0);
                if (len >= 3 && len <= 35) {
                  const str = sBuf.subarray(4, 4 + len).toString('utf8');
                  if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
                    if (!/Darwin|Nunez|Uruguay|South America/i.test(str)) {
                      clubHits.push({
                        holderAddr: '0x' + (base + BigInt(cOff + i)).toString(16),
                        str: str
                      });
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  addr = base + BigInt(size);
}

console.log('Total Club/Entity string hits:', clubHits.length);
const uniqueClubs = new Map();
for (const h of clubHits) {
  uniqueClubs.set(h.str, (uniqueClubs.get(h.str) || 0) + 1);
}

for (const [c, count] of uniqueClubs.entries()) {
  console.log(`  "${c}" (count: ${count})`);
}

closeHandle(hProcess);
