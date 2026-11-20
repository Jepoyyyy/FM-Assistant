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

const darwinBase = 0xb0d9ae30n;
const pBuf = readMemory(darwinBase, 0x458);

console.log('Inspecting date/year fields in Darwin Player Struct (0xb0d9ae30):\n');

for (let off = 0; off < pBuf.length - 4; off += 2) {
  const u16 = pBuf.readUInt16LE(off);
  // Year range 1990 .. 2035
  if (u16 >= 1990 && u16 <= 2035) {
    const day = pBuf.readUInt16LE(off - 2);
    console.log(`+0x${off.toString(16).padStart(3, '0')}: Year = ${u16} (day/month word before: ${day})`);
  }
}

closeHandle(hProcess);
