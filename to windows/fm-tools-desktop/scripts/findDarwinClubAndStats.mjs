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

const darwinUid = 78090138; // 0x04A78F9A

console.log('Searching for Darwin Nunez (UID: 78090138) Club, Contract & Match Stats...\n');

// 1. Scan player struct at 0xb0d9ae30 to find Club pointer
const pBase = 0xb0d9ae30n;
const pBuf = readMemory(pBase, 0x458);

let clubName = 'Unknown Club';
let divName = 'Unknown Division';

for (let off = 0x80; off < 0x250; off += 8) {
  const ptr = pBuf.readBigUInt64LE(off);
  if (ptr > 0x10000000n && ptr < 0x200000000n && (ptr & 3n) === 0n) {
    const tBuf = readMemory(ptr, 128);
    if (!tBuf) continue;
    // Look for string pointers
    for (let j = 0; j < tBuf.length - 8; j += 8) {
      const sPtr = tBuf.readBigUInt64LE(j);
      if (sPtr > 0x10000000n && sPtr < 0x200000000n && (sPtr & 3n) === 0n) {
        const sBuf = readMemory(sPtr, 64);
        if (sBuf) {
          const len = sBuf.readUInt32LE(0);
          if (len >= 3 && len <= 40) {
            const str = sBuf.subarray(4, 4 + len).toString('utf8');
            if (/^[A-Za-z0-9\s\.\-'\(\)\/&]+$/.test(str) && sBuf[4 + len] === 0) {
              if (/Liverpool|Real Madrid|Arsenal|Chelsea|Manchester|PSG|Barcelona|Juventus|Bayern|Al-|Sporting|Benfica/i.test(str)) {
                clubName = str;
              }
              if (/Premier|Division|League|Liga|Serie|Bundesliga/i.test(str)) {
                divName = str;
              }
            }
          }
        }
      }
    }
  }
}

console.log(`Club: ${clubName} | Division: ${divName}`);

// 2. Scan RAM for Darwin's match statistics records across all competitions
let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const statRecords = [];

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
          const recAddr = base + BigInt(cOff + i);
          const slice = buf.subarray(i, Math.min(buf.length, i + 256));
          statRecords.push({ addr: recAddr, buf: slice });
        }
      }
    }
  }
  addr = base + BigInt(size);
}

console.log(`\nFound ${statRecords.length} memory records for Darwin Nunez UID in RAM.`);

closeHandle(hProcess);
