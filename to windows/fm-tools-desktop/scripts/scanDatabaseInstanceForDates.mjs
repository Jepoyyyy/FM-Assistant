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

const dbInst = 0x146426ca0n;
const buf = readMemory(dbInst, 0x500);

console.log('Inspecting Database Engine Instance at 0x146426ca0 for Dates:\n');

for (let off = 0; off < buf.length - 4; off += 2) {
  const u16 = buf.readUInt16LE(off);
  const u32 = buf.readUInt32LE(off);

  // Year range 2023..2035
  if (u16 >= 2023 && u16 <= 2035) {
    const prev16 = off >= 2 ? buf.readUInt16LE(off - 2) : 0;
    const next16 = off + 4 <= buf.length ? buf.readUInt16LE(off + 2) : 0;
    console.log(`+0x${off.toString(16).padStart(3, '0')}: YEAR = ${u16} | prev = ${prev16}, next = ${next16}`);
  }
}

closeHandle(hProcess);
