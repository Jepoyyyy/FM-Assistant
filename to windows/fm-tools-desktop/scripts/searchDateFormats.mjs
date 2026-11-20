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

console.log('Searching for date strings in both UTF-8 and UTF-16LE...\n');

let addr = 0n;
const mbiBuf = Buffer.alloc(48);

const utf8Hits = new Set();
const utf16Hits = new Set();

while (addr < 0x200000000n && (utf8Hits.size < 50 || utf16Hits.size < 50)) {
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

      // UTF-8 check
      const str8 = buf.toString('latin1');
      const m8 = str8.match(/(?:\d{1,2}[\/\.-]\d{1,2}[\/\.-]202[4-9])|(?:202[4-9][\/\.-]\d{1,2}[\/\.-]\d{1,2})/g);
      if (m8) {
        for (const m of m8) utf8Hits.add(m);
      }

      // UTF-16LE check
      const str16 = buf.toString('utf16le');
      const m16 = str16.match(/(?:\d{1,2}[\/\.-]\d{1,2}[\/\.-]202[4-9])|(?:202[4-9][\/\.-]\d{1,2}[\/\.-]\d{1,2})/g);
      if (m16) {
        for (const m of m16) utf16Hits.add(m);
      }
    }
  }
  addr = base + BigInt(size);
}

closeHandle(hProcess);

console.log('UTF-8 Date formatted matches:');
console.log(Array.from(utf8Hits).slice(0, 25));

console.log('\nUTF-16LE Date formatted matches:');
console.log(Array.from(utf16Hits).slice(0, 25));
