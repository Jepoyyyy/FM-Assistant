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

const darwinPerson = 0xb0d9aed0n;

console.log('Finding all clubs/teams whose squad vector contains Darwin Nunez (0x' + darwinPerson.toString(16) + ')...\n');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);
const squadHolders = [];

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
        if (buf.readBigUInt64LE(i) === darwinPerson) {
          const hitAddr = base + BigInt(cOff + i);
          squadHolders.push(hitAddr);
        }
      }
    }
  }
  addr = base + BigInt(size);
}

console.log('Total raw pointer occurrences:', squadHolders.length);

// Inspect which of these pointers are inside a std::vector of players (step of 8 bytes with other player pointers)
for (const h of squadHolders) {
  // Read +- 32 bytes
  const buf = readMemory(h - 32n, 72);
  if (!buf) continue;

  let playerPtrCount = 0;
  for (let k = 0; k < buf.length - 8; k += 8) {
    const ptr = buf.readBigUInt64LE(k);
    if (ptr > 0xa0000000n && ptr < 0xd5000000n && (ptr & 7n) === 0n) {
      playerPtrCount++;
    }
  }

  // If surrounded by other player pointers, it is a squad/lineup vector!
  if (playerPtrCount >= 4) {
    console.log('🎯 Squad vector entry at 0x' + h.toString(16) + ' (surrounding player pointers: ' + playerPtrCount + ')');
    // Find what points to this vector
    findVectorOwner(h);
  }
}

function findVectorOwner(vecElementAddr) {
  // Search RAM for pointer pointing to near vecElementAddr
  // The vector start pointer is <= vecElementAddr
}

closeHandle(hProcess);
