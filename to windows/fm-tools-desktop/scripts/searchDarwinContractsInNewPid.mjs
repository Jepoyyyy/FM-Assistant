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

const darwinUid = 78090138;
console.log('Searching for Darwin Nunez (78090138) club and contract in PID ' + pid + '...');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const hits = [];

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

      for (let i = 0; i < buf.length - 128; i += 4) {
        if (buf.readUInt32LE(i) === darwinUid) {
          const hit = base + BigInt(cOff + i);
          const slice = buf.subarray(Math.max(0, i - 32), Math.min(buf.length, i + 96));
          hits.push({ hit, slice });
        }
      }
    }
  }
  addr = base + BigInt(size);
}

console.log('Total hits for Darwin UID in PID ' + pid + ':', hits.length);

for (const h of hits) {
  // Search for string pointers in this window
  for (let j = 0; j < h.slice.length - 8; j += 8) {
    const p = h.slice.readBigUInt64LE(j);
    if (p > 0x10000000n && p < 0x200000000n && (p & 3n) === 0n) {
      const sBuf = readMemory(p, 64);
      if (sBuf) {
        const len = sBuf.readUInt32LE(0);
        if (len >= 3 && len <= 35) {
          const str = sBuf.subarray(4, 4 + len).toString('utf8');
          if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
            if (!/Darwin|Uruguay/i.test(str)) {
              console.log('  Hit at 0x' + h.hit.toString(16) + ' points to: "' + str + '"');
            }
          }
        }
      }
    }
  }
}

closeHandle(hProcess);
